import { beforeAll, describe, expect, it, mock } from "bun:test";

describe("handleRequest", () => {
    beforeAll(() => {
        process.env.JWT_SECRET = "server-test-secret";
        process.env.DATABASE_URL =
            "postgres://postgres:postgres@localhost:5432/nicedj";
    });

    it("does not return a response after a successful websocket upgrade", async () => {
        const { handleRequest } = await import("./server");
        const server = {
            upgrade: mock(() => true),
        };

        const response = await handleRequest(
            new Request("http://localhost/ws"),
            server,
        );

        expect(response).toBeUndefined();
        expect(server.upgrade.mock.calls).toHaveLength(1);
    });

    it("accepts websocket upgrades even when the browser does not request a subprotocol", async () => {
        const { handleRequest } = await import("./server");
        const server = {
            upgrade: mock(() => true),
        };

        const response = await handleRequest(
            new Request("http://localhost/ws"),
            server,
        );

        expect(response).toBeUndefined();
        expect(server.upgrade.mock.calls).toHaveLength(1);
    });
});
