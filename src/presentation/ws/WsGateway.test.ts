import { beforeEach, describe, expect, it, mock } from "bun:test";
import { JwtService } from "../../infra/auth/JwtService";
import { WsGateway } from "./WsGateway";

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

    it("accepts websocket upgrades without requiring subprotocol negotiation", async () => {
        const server = {
            upgrade: mock(() => true),
        };

        const upgraded = await gateway.authenticateAndUpgrade(
            new Request("http://localhost/ws"),
            server as any,
        );

        expect(upgraded).toBeTrue();
        expect(server.upgrade.mock.calls).toHaveLength(1);
    });

    it("rejects commands before websocket authentication", async () => {
        const socket = {
            data: {},
            send: mock(() => {}),
        } as any;

        await gateway.onMessage(socket, buildCommand("join_room", { roomId: "room-1" }));

        expect(socket.send.mock.calls).toHaveLength(1);
        expect(socket.send.mock.calls[0]?.[0]).toContain("Authentication required");
    });

    it("authenticates a websocket connection with an access token", async () => {
        const socket = {
            data: {},
            send: mock(() => {}),
        } as any;
        const accessToken = await jwtService.signAccessToken({
            userId: "user-1",
            username: "alice",
        });

        await gateway.onMessage(
            socket,
            buildCommand("authenticate", { token: accessToken }),
        );

        expect(socket.data.userId).toBe("user-1");
        expect(socket.data.username).toBe("alice");
        expect(socket.data.authenticated).toBeTrue();
        expect(socket.send.mock.calls).toHaveLength(1);
        expect(socket.send.mock.calls[0]?.[0]).toContain("\"authenticate\"");
    });

    it("rejects refresh tokens during websocket authentication", async () => {
        const socket = {
            data: {},
            send: mock(() => {}),
            close: mock(() => {}),
        } as any;
        const refreshToken = await jwtService.signRefreshToken({
            userId: "user-1",
        });

        await gateway.onMessage(
            socket,
            buildCommand("authenticate", { token: refreshToken }),
        );

        expect(socket.send.mock.calls).toHaveLength(1);
        expect(socket.send.mock.calls[0]?.[0]).toContain("Invalid access token");
        expect(socket.close.mock.calls).toHaveLength(1);
    });

    it("rejects oversized websocket frames", async () => {
        const socket = {
            data: {
                userId: "user-1",
                username: "alice",
                authenticated: true,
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
                authenticated: true,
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
