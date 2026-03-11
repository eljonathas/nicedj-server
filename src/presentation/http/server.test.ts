import { beforeAll, describe, expect, it, mock } from "bun:test";
import { AuthSessionService } from "../../application/services/AuthSessionService";
import { hashToken } from "../../infra/auth/authSession";
import { setAuthSessionServiceForTests } from "../../infra/auth/authSessionRuntime";

describe("handleRequest", () => {
    beforeAll(() => {
        process.env.DATABASE_URL =
            "postgres://postgres:postgres@localhost:5432/nicedj";

        setAuthSessionServiceForTests(
            new AuthSessionService({
                create: mock(async () => {}),
                findById: mock(async (id: string) =>
                    id === "session-1"
                        ? {
                              id,
                              userId: "user-1",
                              username: "alice",
                              tokenHash: hashToken("secret"),
                              csrfTokenHash: hashToken("csrf-token"),
                              userAgent: null,
                              ipAddress: null,
                              expiresAt: new Date("2099-01-01T00:00:00.000Z"),
                              revokedAt: null,
                              createdAt: new Date("2026-01-01T00:00:00.000Z"),
                              updatedAt: new Date("2026-01-01T00:00:00.000Z"),
                              lastUsedAt: new Date("2026-01-01T00:00:00.000Z"),
                          }
                        : null,
                ),
                revoke: mock(async () => {}),
            }),
        );
    });

    it("does not return a response after a successful websocket upgrade", async () => {
        const { handleRequest } = await import("./server");
        const server = {
            upgrade: mock(() => true),
        };

        const response = await handleRequest(
            new Request("http://localhost/ws?csrf=csrf-token", {
                headers: {
                    Origin: "http://localhost:3000",
                    Cookie: "nicedj_session=session-1.secret",
                },
            }),
            server,
        );

        expect(response).toBeUndefined();
        expect(server.upgrade.mock.calls).toHaveLength(1);
    });

    it("rejects websocket upgrades when the session cookie is missing", async () => {
        const { handleRequest } = await import("./server");
        const server = {
            upgrade: mock(() => true),
        };

        const response = await handleRequest(
            new Request("http://localhost/ws?csrf=csrf-token", {
                headers: {
                    Origin: "http://localhost:3000",
                },
            }),
            server,
        );

        expect(response?.status).toBe(401);
        expect(server.upgrade.mock.calls).toHaveLength(0);
    });
});
