import type { AuthSessionService } from "../../application/services/AuthSessionService";
import { DrizzleUserRepository } from "../../infra/repositories/DrizzleUserRepository";
import { ProgressionService } from "../../application/services/ProgressionService";
import type { SendChatMessageUseCase } from "../../application/use-cases/chat/SendChatMessageUseCase";
import {
    assertRoomPermission,
    getRoomAccessContext,
    hasQueueRestriction,
} from "../shared/roomAccess";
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
import { readSessionTokenFromRequest } from "../../infra/auth/authSession";
import { getWebSocketUpgradeHeaders } from "./auth";
import { isAllowedOrigin } from "../http/security/allowedOrigins";
import type {
    AuthenticatedBunWS,
    BunWS,
    PublicRoomState,
    WSData,
} from "./types";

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
    authenticationTimeoutMs?: number;
    startTicker?: boolean;
    maxMessageBytes?: number;
    maxMessagesPerWindow?: number;
    messageWindowMs?: number;
};

export class WsGateway {
    private readonly authSessionService: AuthSessionService;
    private readonly state: WsStateStore;
    private readonly commandService: WsCommandService;
    private readonly authenticationTimeoutMs: number;
    private readonly maxMessageBytes: number;
    private readonly maxMessagesPerWindow: number;
    private readonly messageWindowMs: number;
    private readonly authenticationTimers = new WeakMap<
        BunWS,
        ReturnType<typeof setTimeout>
    >();
    private readonly messageRateLimiter = new Map<
        string,
        { count: number; resetAt: number }
    >();
    private readonly socketRateLimitKeys = new WeakMap<BunWS, string>();
    private nextSocketKey = 0;
    private readonly commandHandlers: Partial<
        Record<ClientCommand, CommandHandler>
    >;

    constructor(
        sendChatMessageUseCase: SendChatMessageUseCase,
        authSessionService: AuthSessionService,
        options: WsGatewayOptions = {},
    ) {
        this.authSessionService = authSessionService;
        this.state = new WsStateStore();
        this.authenticationTimeoutMs = options.authenticationTimeoutMs ?? 5_000;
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
                hasQueueRestriction,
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
            authenticate: (ws, payload, requestId) =>
                this.handleAuthenticate(
                    ws,
                    payload as { token?: string },
                    requestId,
                ),
            join_room: (ws, payload, requestId) =>
                this.commandService.handleJoinRoom(
                    this.asAuthenticatedSocket(ws),
                    payload as { roomId: string },
                    requestId,
                ),
            leave_room: (ws, _payload, requestId) =>
                this.commandService.handleLeaveRoom(
                    this.asAuthenticatedSocket(ws),
                    requestId,
                ),
            send_chat: (ws, payload, requestId) =>
                this.commandService.handleSendChat(
                    this.asAuthenticatedSocket(ws),
                    payload as { content: string },
                    requestId,
                ),
            join_queue: (ws, _payload, requestId) =>
                this.commandService.handleJoinQueue(
                    this.asAuthenticatedSocket(ws),
                    requestId,
                ),
            leave_queue: (ws, _payload, requestId) =>
                this.commandService.handleLeaveQueue(
                    this.asAuthenticatedSocket(ws),
                    requestId,
                ),
            reorder_queue: (ws, payload, requestId) =>
                this.commandService.handleReorderQueue(
                    this.asAuthenticatedSocket(ws),
                    payload as { targetUserId: string; toPosition: number },
                    requestId,
                ),
            vote: (ws, payload, requestId) =>
                this.commandService.handleVote(
                    this.asAuthenticatedSocket(ws),
                    payload as {
                        type: "woot" | "meh" | "grab";
                        active?: boolean;
                        playlistId?: string | null;
                    },
                    requestId,
                ),
            mute_user: (ws, payload, requestId) =>
                this.commandService.handleMuteUser(
                    this.asAuthenticatedSocket(ws),
                    payload as {
                        targetUserId: string;
                        reason?: string;
                        durationMs?: number;
                    },
                    requestId,
                ),
            kick_user: (ws, payload, requestId) =>
                this.commandService.handleKickUser(
                    this.asAuthenticatedSocket(ws),
                    payload as { targetUserId: string; reason?: string },
                    requestId,
                ),
            ban_user: (ws, payload, requestId) =>
                this.commandService.handleBanUser(
                    this.asAuthenticatedSocket(ws),
                    payload as {
                        targetUserId: string;
                        reason?: string;
                        durationMs?: number;
                    },
                    requestId,
                ),
            clear_chat: (ws, _payload, requestId) =>
                this.commandService.handleClearChat(
                    this.asAuthenticatedSocket(ws),
                    requestId,
                ),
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
        if (!isAllowedOrigin(req.headers.get("Origin"))) {
            return false;
        }

        const sessionToken = readSessionTokenFromRequest(req);
        const csrfToken = new URL(req.url).searchParams.get("csrf");
        if (!sessionToken || !csrfToken) {
            return false;
        }

        const session = await this.authSessionService.authenticate(sessionToken);
        if (!session || !this.authSessionService.verifyCsrf(session, csrfToken)) {
            return false;
        }

        return server.upgrade(req, {
            headers: getWebSocketUpgradeHeaders(
                req.headers.get("Sec-WebSocket-Protocol"),
            ),
            data: {
                authenticated: true,
                sessionId: session.id,
                userId: session.userId,
                username: session.username,
            },
        });
    }

    onOpen(ws: BunWS) {
        this.socketRateLimitKeys.set(ws, `socket-${++this.nextSocketKey}`);
        if (this.isAuthenticated(ws)) {
            this.state.registerSocket(this.asAuthenticatedSocket(ws));
        } else {
            this.scheduleAuthenticationTimeout(ws);
        }
        ws.send(
            createAck("connected", "", {
                authenticated: this.isAuthenticated(ws),
                userId: ws.data.userId,
                username: ws.data.username,
            }),
        );
    }

    onClose(ws: BunWS) {
        this.clearAuthenticationTimeout(ws);

        if (!this.isAuthenticated(ws)) {
            return;
        }

        void this.commandService.handleSocketClose(
            this.asAuthenticatedSocket(ws),
        );
    }

    disconnectSession(sessionId: string) {
        for (const socket of this.state.getSockets()) {
            if (socket.data.sessionId !== sessionId) {
                continue;
            }

            socket.close(4401, "Session revoked");
        }
    }

    getPublicRoomState(roomId: string): PublicRoomState {
        return this.state.getPublicRoomState(roomId);
    }

    async syncRoomSnapshot(roomId: string) {
        await this.commandService.syncRoomSnapshot(roomId);
    }

    async syncUserPresence(roomId: string, userId: string) {
        await this.commandService.syncUserPresence(roomId, userId);
    }

    async enforceQueueRestriction(roomId: string, userId: string) {
        await this.commandService.enforceQueueRestriction(roomId, userId);
    }

    async onMessage(ws: BunWS, raw: string | Buffer) {
        const message = typeof raw === "string" ? raw : raw.toString();
        const messageSize = Buffer.byteLength(message, "utf8");

        if (messageSize > this.maxMessageBytes) {
            ws.send(createError("Message too large"));
            return;
        }

        if (!this.allowMessage(this.getRateLimitKey(ws))) {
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

        if (!this.isAuthenticated(ws) && command !== "authenticate") {
            ws.send(createError("Authentication required", parsed.requestId));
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

    private async handleAuthenticate(
        ws: BunWS,
        _payload: { token?: string },
        requestId?: string,
    ) {
        if (this.isAuthenticated(ws)) {
            ws.send(
                createAck("authenticate", requestId || "", {
                    sessionId: ws.data.sessionId,
                    userId: ws.data.userId,
                    username: ws.data.username,
                }),
            );
            return;
        }

        ws.send(createError("Authentication required", requestId));
        ws.close(4401, "Unauthorized");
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

    private allowMessage(rateLimitKey: string, now = Date.now()) {
        const existing = this.messageRateLimiter.get(rateLimitKey);
        if (!existing || existing.resetAt <= now) {
            this.messageRateLimiter.set(rateLimitKey, {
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

    private getRateLimitKey(ws: BunWS) {
        if (ws.data.userId) {
            return ws.data.userId;
        }

        return this.socketRateLimitKeys.get(ws) ?? `socket-anonymous`;
    }

    private isAuthenticated(ws: BunWS) {
        return Boolean(
            ws.data.authenticated &&
                ws.data.sessionId &&
                ws.data.userId &&
                ws.data.username,
        );
    }

    private asAuthenticatedSocket(ws: BunWS): AuthenticatedBunWS {
        if (!this.isAuthenticated(ws)) {
            throw new Error("Authentication required");
        }

        return ws as AuthenticatedBunWS;
    }

    private scheduleAuthenticationTimeout(ws: BunWS) {
        const timeout = setTimeout(() => {
            this.authenticationTimers.delete(ws);
            if (!this.isAuthenticated(ws)) {
                ws.close(4401, "Authentication timeout");
            }
        }, this.authenticationTimeoutMs);

        this.authenticationTimers.set(ws, timeout);
    }

    private clearAuthenticationTimeout(ws: BunWS) {
        const timeout = this.authenticationTimers.get(ws);
        if (!timeout) {
            return;
        }

        clearTimeout(timeout);
        this.authenticationTimers.delete(ws);
    }
}
