import { beforeEach, describe, expect, it, mock } from "bun:test";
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
    let authSessionService: {
        authenticate: ReturnType<typeof mock>;
        verifyCsrf: ReturnType<typeof mock>;
    };
    let gateway: WsGateway;

    beforeEach(() => {
        authSessionService = {
            authenticate: mock(async (token: string) =>
                token === "session-1.secret"
                    ? {
                          id: "session-1",
                          userId: "user-1",
                          username: "alice",
                          csrfTokenHash: "csrf-hash",
                          expiresAt: new Date("2099-01-01T00:00:00.000Z"),
                      }
                    : null,
            ),
            verifyCsrf: mock(
                (_session: unknown, csrfToken: string | null | undefined) =>
                    csrfToken === "csrf-token",
            ),
        };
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
            authSessionService as any,
            {
                startTicker: false,
                maxMessageBytes: 512,
                maxMessagesPerWindow: 2,
                messageWindowMs: 60_000,
            },
        );
    });

    it("accepts websocket upgrades from authenticated session cookies", async () => {
        const server = {
            upgrade: mock(() => true),
        };

        const upgraded = await gateway.authenticateAndUpgrade(
            new Request("http://localhost/ws?csrf=csrf-token", {
                headers: {
                    Origin: "http://localhost:3000",
                    Cookie: "nicedj_session=session-1.secret",
                },
            }),
            server as any,
        );

        expect(upgraded).toBeTrue();
        expect(server.upgrade.mock.calls).toHaveLength(1);
    });

    it("rejects websocket upgrades without allowed origin", async () => {
        const server = {
            upgrade: mock(() => true),
        };

        const upgraded = await gateway.authenticateAndUpgrade(
            new Request("http://localhost/ws?csrf=csrf-token", {
                headers: {
                    Origin: "https://attacker.example",
                    Cookie: "nicedj_session=session-1.secret",
                },
            }),
            server as any,
        );

        expect(upgraded).toBeFalse();
        expect(server.upgrade.mock.calls).toHaveLength(0);
    });

    it("rejects websocket upgrades without a valid session cookie", async () => {
        const server = {
            upgrade: mock(() => true),
        };

        const upgraded = await gateway.authenticateAndUpgrade(
            new Request("http://localhost/ws?csrf=csrf-token", {
                headers: {
                    Origin: "http://localhost:3000",
                },
            }),
            server as any,
        );

        expect(upgraded).toBeFalse();
        expect(server.upgrade.mock.calls).toHaveLength(0);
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

    it("acknowledges authenticate when the socket is already authenticated", async () => {
        const socket = {
            data: {
                sessionId: "session-1",
                userId: "user-1",
                username: "alice",
                authenticated: true,
            },
            send: mock(() => {}),
        } as any;

        await gateway.onMessage(socket, buildCommand("authenticate"));

        expect(socket.send.mock.calls).toHaveLength(1);
        expect(socket.send.mock.calls[0]?.[0]).toContain("\"authenticate\"");
    });

    it("disconnects sockets for revoked sessions", () => {
        const socket = {
            data: {
                sessionId: "session-1",
                userId: "user-1",
                username: "alice",
                authenticated: true,
            },
            send: mock(() => {}),
            close: mock(() => {}),
        } as any;

        gateway.onOpen(socket);
        gateway.disconnectSession("session-1");

        expect(socket.close.mock.calls).toHaveLength(1);
    });

    it("rejects oversized websocket frames", async () => {
        const socket = {
            data: {
                sessionId: "session-1",
                userId: "user-1",
                username: "alice",
                authenticated: true,
            },
            send: mock(() => {}),
        } as any;

        await gateway.onMessage(
            socket,
            JSON.stringify({
                type: "command",
                event: "send_chat",
                version: "v1",
                timestamp: new Date().toISOString(),
                payload: {
                    content: "x".repeat(2048),
                },
            }),
        );

        expect(socket.send.mock.calls).toHaveLength(1);
        expect(socket.send.mock.calls[0]?.[0]).toContain("Message too large");
    });

    it("rate limits repeated websocket commands", async () => {
        const socket = {
            data: {
                sessionId: "session-1",
                userId: "user-1",
                username: "alice",
                authenticated: true,
            },
            send: mock(() => {}),
        } as any;

        await gateway.onMessage(socket, buildCommand("ping"));
        await gateway.onMessage(socket, buildCommand("ping"));
        await gateway.onMessage(socket, buildCommand("ping"));

        expect(socket.send.mock.calls[socket.send.mock.calls.length - 1]?.[0]).toContain(
            "Rate limit exceeded",
        );
    });
});

