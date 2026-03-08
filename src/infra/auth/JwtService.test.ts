import { describe, expect, it } from "bun:test";
import { JwtService } from "./JwtService";

describe("JwtService", () => {
    const service = new JwtService("audit-secret");

    it("accepts access tokens for resource authentication", async () => {
        const token = await service.signAccessToken({
            userId: "user-1",
            username: "alice",
        });

        const payload = await service.verifyAccessToken(token);

        expect(payload.userId).toBe("user-1");
        expect(payload.username).toBe("alice");
        expect(payload.tokenType).toBe("access");
    });

    it("rejects refresh tokens when validating resource access", async () => {
        const refreshToken = await service.signRefreshToken({
            userId: "user-1",
        });

        await expect(service.verifyAccessToken(refreshToken)).rejects.toThrow(
            "Invalid access token",
        );
    });

    it("accepts refresh tokens only through refresh validation", async () => {
        const refreshToken = await service.signRefreshToken({
            userId: "user-1",
        });

        const payload = await service.verifyRefreshToken(refreshToken);

        expect(payload.userId).toBe("user-1");
        expect(payload.tokenType).toBe("refresh");
    });
});
