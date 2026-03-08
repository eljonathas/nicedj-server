import { beforeEach, describe, expect, it } from "bun:test";
import { Hono } from "hono";
import { SignJWT } from "jose";
import { JwtService } from "../../../infra/auth/JwtService";
import { authMiddleware } from "./authMiddleware";

describe("authMiddleware", () => {
    const jwtService = new JwtService("middleware-secret");
    const legacySecret = new TextEncoder().encode("middleware-secret");
    let app: Hono;

    beforeEach(() => {
        process.env.JWT_SECRET = "middleware-secret";
        app = new Hono();
        app.get("/private", authMiddleware, (c) => {
            const context = c as any;
            return c.json({
                userId: context.get("userId"),
                username: context.get("username"),
            });
        });
    });

    it("allows access tokens", async () => {
        const accessToken = await jwtService.signAccessToken({
            userId: "user-1",
            username: "alice",
        });

        const response = await app.request("http://localhost/private", {
            headers: {
                Authorization: `Bearer ${accessToken}`,
            },
        });

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({
            userId: "user-1",
            username: "alice",
        });
    });

    it("rejects refresh tokens", async () => {
        const refreshToken = await jwtService.signRefreshToken({
            userId: "user-1",
        });

        const response = await app.request("http://localhost/private", {
            headers: {
                Authorization: `Bearer ${refreshToken}`,
            },
        });

        expect(response.status).toBe(401);
        expect(await response.json()).toEqual({
            error: "Invalid or expired token",
        });
    });

    it("rejects legacy access tokens without the required claims", async () => {
        const accessToken = await new SignJWT({
            userId: "user-1",
            username: "alice",
        })
            .setProtectedHeader({ alg: "HS256" })
            .setIssuedAt()
            .setExpirationTime("15m")
            .sign(legacySecret);

        const response = await app.request("http://localhost/private", {
            headers: {
                Authorization: `Bearer ${accessToken}`,
            },
        });

        expect(response.status).toBe(401);
        expect(await response.json()).toEqual({
            error: "Invalid or expired token",
        });
    });
});
