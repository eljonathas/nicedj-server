import { beforeEach, describe, expect, it, mock } from "bun:test";
import { Hono } from "hono";
import { AuthController } from "./AuthController";

function getSetCookies(response: Response) {
    const getSetCookie = (response.headers as Headers & {
        getSetCookie?: () => string[];
    }).getSetCookie;

    if (typeof getSetCookie === "function") {
        return getSetCookie.call(response.headers);
    }

    const header = response.headers.get("set-cookie");
    return header ? [header] : [];
}

describe("AuthController", () => {
    let app: Hono;
    let controller: AuthController;
    let loginUseCase: { execute: ReturnType<typeof mock> };
    let authSessionService: {
        createSession: ReturnType<typeof mock>;
        revokeSession: ReturnType<typeof mock>;
    };
    const onSessionRevoked = mock(() => {});

    beforeEach(() => {
        onSessionRevoked.mockReset();

        loginUseCase = {
            execute: mock(async () => ({
                user: {
                    id: "user-1",
                    username: "alice",
                    email: "alice@example.com",
                    avatar: null,
                    platformRole: "user",
                    level: 3,
                    xp: 120,
                },
            })),
        };
        authSessionService = {
            createSession: mock(async () => ({
                session: {
                    id: "session-1",
                    userId: "user-1",
                    username: "alice",
                    csrfTokenHash: "hash",
                    expiresAt: new Date("2026-12-31T00:00:00.000Z"),
                },
                sessionToken: "session-1.secret",
                csrfToken: "csrf-token",
                expiresAt: new Date("2026-12-31T00:00:00.000Z"),
            })),
            revokeSession: mock(async () => {}),
        };

        controller = new AuthController(
            { execute: mock(async () => ({})) } as any,
            loginUseCase as any,
            { execute: mock(async () => ({})) } as any,
            authSessionService as any,
            onSessionRevoked,
        );

        app = new Hono();
        app.post("/api/auth/login", (c) => controller.login(c));
        app.get("/api/auth/session", (c) => controller.session(c));
        app.post("/api/auth/logout", (c) => {
            (c as any).set("sessionId", "session-1");
            return controller.logout(c);
        });
    });

    it("sets secure session cookies on login without exposing secrets", async () => {
        const response = await app.request("https://nicedj.jonathas.link/api/auth/login", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                email: "alice@example.com",
                password: "secret123",
            }),
        });

        const payload = (await response.json()) as {
            user: {
                id: string;
                username: string;
                email: string;
            };
            sessionToken?: string;
            csrfToken?: string;
        };
        const cookies = getSetCookies(response);

        expect(response.status).toBe(200);
        expect(payload.user).toEqual(expect.objectContaining({
            id: "user-1",
            username: "alice",
            email: "alice@example.com",
        }));
        expect(payload.sessionToken).toBeUndefined();
        expect(payload.csrfToken).toBeUndefined();
        expect(authSessionService.createSession).toHaveBeenCalledTimes(1);
        expect(cookies).toHaveLength(2);
        expect(cookies[0]).toContain("nicedj_session=session-1.secret");
        expect(cookies[0]).toContain("HttpOnly");
        expect(cookies[0]).toContain("Secure");
        expect(cookies[1]).toContain("nicedj_csrf_token=csrf-token");
        expect(cookies[1]).not.toContain("HttpOnly");
        expect(cookies[1]).toContain("Secure");
    });

    it("exposes a lightweight authenticated session probe", async () => {
        const response = await app.request("http://localhost/api/auth/session");

        expect(response.status).toBe(204);
    });

    it("revokes the current session and clears auth cookies on logout", async () => {
        const response = await app.request("https://nicedj.jonathas.link/api/auth/logout", {
            method: "POST",
        });

        const cookies = getSetCookies(response);

        expect(response.status).toBe(204);
        expect(authSessionService.revokeSession).toHaveBeenCalledWith("session-1");
        expect(onSessionRevoked).toHaveBeenCalledWith("session-1");
        expect(cookies).toHaveLength(2);
        expect(cookies[0]).toContain("nicedj_session=");
        expect(cookies[0]).toContain("Max-Age=0");
        expect(cookies[1]).toContain("nicedj_csrf_token=");
        expect(cookies[1]).toContain("Max-Age=0");
    });
});
