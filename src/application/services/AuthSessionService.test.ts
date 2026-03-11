import { beforeEach, describe, expect, it, mock } from "bun:test";
import { AuthSessionService } from "./AuthSessionService";

describe("AuthSessionService", () => {
    let repository: {
        create: ReturnType<typeof mock>;
        findById: ReturnType<typeof mock>;
        revoke: ReturnType<typeof mock>;
    };
    let service: AuthSessionService;

    beforeEach(() => {
        repository = {
            create: mock(async () => {}),
            findById: mock(async () => null),
            revoke: mock(async () => {}),
        };
        service = new AuthSessionService(repository as any);
    });

    it("creates opaque revocable sessions", async () => {
        const result = await service.createSession({
            userId: "user-1",
            username: "alice",
        });

        expect(result.sessionToken).toContain(".");
        expect(result.csrfToken.length).toBeGreaterThan(20);
        expect(repository.create).toHaveBeenCalledTimes(1);
    });

    it("authenticates valid session tokens", async () => {
        const created = await service.createSession({
            userId: "user-1",
            username: "alice",
        });
        const [sessionId, secret] = created.sessionToken.split(".") as [
            string,
            string,
        ];
        const hashModule = await import("../../infra/auth/authSession");

        repository.findById.mockResolvedValueOnce({
            id: sessionId,
            userId: "user-1",
            username: "alice",
            tokenHash: hashModule.hashToken(secret!),
            csrfTokenHash: hashModule.hashToken(created.csrfToken),
            userAgent: null,
            ipAddress: null,
            expiresAt: new Date("2099-01-01T00:00:00.000Z"),
            revokedAt: null,
            createdAt: new Date("2026-01-01T00:00:00.000Z"),
            updatedAt: new Date("2026-01-01T00:00:00.000Z"),
            lastUsedAt: new Date("2026-01-01T00:00:00.000Z"),
        });

        const session = await service.authenticate(created.sessionToken);

        expect(session).toEqual({
            id: sessionId,
            userId: "user-1",
            username: "alice",
            csrfTokenHash: hashModule.hashToken(created.csrfToken),
            expiresAt: new Date("2099-01-01T00:00:00.000Z"),
        });
    });

    it("rejects expired sessions and revokes them", async () => {
        const hashModule = await import("../../infra/auth/authSession");
        repository.findById.mockResolvedValueOnce({
            id: "session-1",
            userId: "user-1",
            username: "alice",
            tokenHash: hashModule.hashToken("secret"),
            csrfTokenHash: hashModule.hashToken("csrf"),
            userAgent: null,
            ipAddress: null,
            expiresAt: new Date("2026-01-01T00:00:00.000Z"),
            revokedAt: null,
            createdAt: new Date("2026-01-01T00:00:00.000Z"),
            updatedAt: new Date("2026-01-01T00:00:00.000Z"),
            lastUsedAt: new Date("2026-01-01T00:00:00.000Z"),
        });

        const session = await service.authenticate(
            "session-1.secret",
            new Date("2026-02-01T00:00:00.000Z"),
        );

        expect(session).toBeNull();
        expect(repository.revoke).toHaveBeenCalledWith(
            "session-1",
            new Date("2026-02-01T00:00:00.000Z"),
        );
    });
});
