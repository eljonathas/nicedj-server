import { beforeEach, describe, expect, it, mock } from "bun:test";
import { JwtService } from "../../infra/auth/JwtService";
import { WsGateway } from "./WsGateway";
import { WS_PROTOCOL } from "./auth";

function buildCommand(event: string, payload: Record<string, unknown> = {}) {
    return JSON.stringify({
        type: "command",
        event,
        version: "v1",
        timestamp: new Date().toISOString(),
        payload,
    });
}

describe("WsGateway", () => {
    let jwtService: JwtService;
    let gateway: WsGateway;

    beforeEach(() => {
        jwtService = new JwtService("ws-secret");
        gateway = new WsGateway(
            {
                execute: mock(async () => ({
                    id: "message-1",
                    roomId: "room-1",
                    userId: "user-1",
                    content: "hello",
                    timestamp: new Date("2026-03-07T00:00:00.000Z"),
                })),
            } as any,
            jwtService,
            {
                startTicker: false,
                maxMessageBytes: 512,
                maxMessagesPerWindow: 2,
                messageWindowMs: 60_000,
            },
        );
    });

    it("rejects refresh tokens during websocket upgrade", async () => {
        const refreshToken = await jwtService.signRefreshToken({
            userId: "user-1",
        });
        const server = {
            upgrade: mock(() => true),
        };

        const upgraded = await gateway.authenticateAndUpgrade(
            new Request("http://localhost/ws", {
                headers: {
                    "sec-websocket-protocol": `${WS_PROTOCOL}, bearer.${refreshToken}`,
                },
            }),
            server as any,
        );

        expect(upgraded).toBeFalse();
        expect(server.upgrade.mock.calls).toHaveLength(0);
    });

    it("rejects oversized websocket frames", async () => {
        const socket = {
            data: {
                userId: "user-1",
                username: "alice",
            },
            send: mock(() => {}),
        } as any;

        await gateway.onMessage(
            socket,
            buildCommand("ping", { content: "x".repeat(1_000) }),
        );

        expect(socket.send.mock.calls).toHaveLength(1);
        expect(socket.send.mock.calls[0]?.[0]).toContain("Message too large");
    });

    it("rate limits repeated websocket commands", async () => {
        const socket = {
            data: {
                userId: "user-1",
                username: "alice",
            },
            send: mock(() => {}),
        } as any;

        await gateway.onMessage(socket, buildCommand("ping"));
        await gateway.onMessage(socket, buildCommand("ping"));
        await gateway.onMessage(socket, buildCommand("ping"));

        expect(socket.send.mock.calls).toHaveLength(3);
        expect(socket.send.mock.calls[2]?.[0]).toContain("Rate limit exceeded");
    });
});
