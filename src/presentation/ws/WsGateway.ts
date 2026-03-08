import { JwtService } from "../../infra/auth/JwtService";
import { DrizzleUserRepository } from "../../infra/repositories/DrizzleUserRepository";
import { ProgressionService } from "../../application/services/ProgressionService";
import type { SendChatMessageUseCase } from "../../application/use-cases/chat/SendChatMessageUseCase";
import {
    getRoomAccessContext,
    assertRoomPermission,
} from "../shared/roomAccess";
import { extractWebSocketToken, getWebSocketUpgradeHeaders } from "./auth";
import { WsCommandService } from "./WsCommandService";
import {
    createAck,
    createError,
    type ClientCommand,
    type WsMessage,
} from "./protocol";
import { WsPublisher } from "./WsPublisher";
import { WsRoomDataService } from "./WsRoomDataService";
import { WsStateStore } from "./WsStateStore";
import type { BunWS, PublicRoomState, WSData } from "./types";

type UpgradeServer = {
    upgrade: (
        req: Request,
        options: { headers?: Record<string, string>; data: WSData },
    ) => boolean;
};

type CommandHandler = (
    ws: BunWS,
    payload: Record<string, unknown>,
    requestId?: string,
) => Promise<void>;

export { type WSData } from "./types";

type WsGatewayOptions = {
    startTicker?: boolean;
    maxMessageBytes?: number;
    maxMessagesPerWindow?: number;
    messageWindowMs?: number;
};

export class WsGateway {
    private readonly jwtService: JwtService;
    private readonly state: WsStateStore;
    private readonly commandService: WsCommandService;
    private readonly maxMessageBytes: number;
    private readonly maxMessagesPerWindow: number;
    private readonly messageWindowMs: number;
    private readonly messageRateLimiter = new Map<
        string,
        { count: number; resetAt: number }
    >();
    private readonly commandHandlers: Partial<
        Record<ClientCommand, CommandHandler>
    >;

    constructor(
        sendChatMessageUseCase: SendChatMessageUseCase,
        jwtService?: JwtService,
        options: WsGatewayOptions = {},
    ) {
        this.jwtService = jwtService ?? new JwtService();
        this.state = new WsStateStore();
        this.maxMessageBytes = options.maxMessageBytes ?? 4_096;
        this.maxMessagesPerWindow = options.maxMessagesPerWindow ?? 40;
        this.messageWindowMs = options.messageWindowMs ?? 10_000;

        const publisher = new WsPublisher(this.state);
        const commandService = new WsCommandService({
            disconnectGraceMs: this.resolveDisconnectGraceMs(),
            publisher,
            roomAccess: {
                getRoomAccessContext,
                assertRoomPermission,
            },
            roomData: new WsRoomDataService(),
            sendChatMessageUseCase,
            progressionService: new ProgressionService(
                new DrizzleUserRepository(),
            ),
            state: this.state,
        });

        this.commandService = commandService;
        this.commandHandlers = {
            join_room: (ws, payload, requestId) =>
                this.commandService.handleJoinRoom(
                    ws,
                    payload as { roomId: string },
                    requestId,
                ),
            leave_room: (ws, _payload, requestId) =>
                this.commandService.handleLeaveRoom(ws, requestId),
            send_chat: (ws, payload, requestId) =>
                this.commandService.handleSendChat(
                    ws,
                    payload as { content: string },
                    requestId,
                ),
            join_queue: (ws, _payload, requestId) =>
                this.commandService.handleJoinQueue(ws, requestId),
            leave_queue: (ws, _payload, requestId) =>
                this.commandService.handleLeaveQueue(ws, requestId),
            reorder_queue: (ws, payload, requestId) =>
                this.commandService.handleReorderQueue(
                    ws,
                    payload as { targetUserId: string; toPosition: number },
                    requestId,
                ),
            vote: (ws, payload, requestId) =>
                this.commandService.handleVote(
                    ws,
                    payload as { type: "woot" | "meh" | "grab" },
                    requestId,
                ),
            mute_user: (ws, payload, requestId) =>
                this.commandService.handleMuteUser(
                    ws,
                    payload as {
                        targetUserId: string;
                        reason?: string;
                        durationMs?: number;
                    },
                    requestId,
                ),
            kick_user: (ws, payload, requestId) =>
                this.commandService.handleKickUser(
                    ws,
                    payload as { targetUserId: string; reason?: string },
                    requestId,
                ),
            ban_user: (ws, payload, requestId) =>
                this.commandService.handleBanUser(
                    ws,
                    payload as {
                        targetUserId: string;
                        reason?: string;
                        durationMs?: number;
                    },
                    requestId,
                ),
            clear_chat: (ws, _payload, requestId) =>
                this.commandService.handleClearChat(ws, requestId),
        };

        if (options.startTicker !== false) {
            setInterval(() => {
                void this.commandService.tickRooms();
            }, 1000);
        }
    }

    async authenticateAndUpgrade(
        req: Request,
        server: UpgradeServer,
    ): Promise<boolean> {
        const protocolHeader = req.headers.get("sec-websocket-protocol");
        const token = extractWebSocketToken(protocolHeader);
        if (!token) {
            return false;
        }

        try {
            const payload = await this.jwtService.verifyAccessToken(token);
            return server.upgrade(req, {
                headers: getWebSocketUpgradeHeaders(protocolHeader),
                data: {
                    userId: payload.userId,
                    username: payload.username,
                },
            });
        } catch {
            return false;
        }
    }

    onOpen(ws: BunWS) {
        this.state.registerSocket(ws);
        ws.send(
            createAck("connected", "", {
                userId: ws.data.userId,
                username: ws.data.username,
            }),
        );
    }

    onClose(ws: BunWS) {
        void this.commandService.handleSocketClose(ws);
    }

    getPublicRoomState(roomId: string): PublicRoomState {
        return this.state.getPublicRoomState(roomId);
    }

    async onMessage(ws: BunWS, raw: string | Buffer) {
        const message = typeof raw === "string" ? raw : raw.toString();
        const messageSize = Buffer.byteLength(message, "utf8");

        if (messageSize > this.maxMessageBytes) {
            ws.send(createError("Message too large"));
            return;
        }

        if (!this.allowMessage(ws.data.userId)) {
            ws.send(createError("Rate limit exceeded"));
            return;
        }

        let parsed: WsMessage;
        try {
            parsed = JSON.parse(message) as WsMessage;
        } catch {
            ws.send(createError("Invalid JSON"));
            return;
        }

        if (parsed.version !== "v1") {
            ws.send(
                createError("Unsupported protocol version", parsed.requestId),
            );
            return;
        }

        const command = parsed.event as ClientCommand;

        if (command === "ping") {
            ws.send(createAck("pong", parsed.requestId || ""));
            return;
        }

        const handler = this.commandHandlers[command];
        if (!handler) {
            ws.send(
                createError(`Unknown command: ${command}`, parsed.requestId),
            );
            return;
        }

        try {
            await handler(ws, parsed.payload, parsed.requestId);
        } catch (error: any) {
            ws.send(createError(error.message, parsed.requestId));
        }
    }

    private resolveDisconnectGraceMs() {
        const configured = Number(
            process.env.WS_DISCONNECT_GRACE_MS ?? "15000",
        );
        if (!Number.isFinite(configured)) {
            return 15000;
        }

        return Math.max(3000, configured);
    }

    private allowMessage(userId: string, now = Date.now()) {
        const existing = this.messageRateLimiter.get(userId);
        if (!existing || existing.resetAt <= now) {
            this.messageRateLimiter.set(userId, {
                count: 1,
                resetAt: now + this.messageWindowMs,
            });
            return true;
        }

        if (existing.count >= this.maxMessagesPerWindow) {
            return false;
        }

        existing.count += 1;
        return true;
    }
}
