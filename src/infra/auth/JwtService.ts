import { SignJWT, jwtVerify, type JWTPayload } from "jose";

const ACCESS_TOKEN_EXPIRY = "15m";
const REFRESH_TOKEN_EXPIRY = "7d";
const TOKEN_ISSUER = "nicedj";
const TOKEN_AUDIENCE = "nicedj-api";

type TokenType = "access" | "refresh";

export interface TokenPayload extends JWTPayload {
    userId: string;
    username: string;
    tokenType: "access";
}

export interface RefreshTokenPayload extends JWTPayload {
    userId: string;
    tokenType: "refresh";
}

export class JwtService {
    private readonly secret: Uint8Array;

    constructor(secret = process.env.JWT_SECRET) {
        if (!secret?.trim()) {
            throw new Error("JWT_SECRET environment variable is required");
        }

        this.secret = new TextEncoder().encode(secret.trim());
    }

    async signAccessToken(payload: { userId: string; username: string }): Promise<string> {
        return new SignJWT({
            userId: payload.userId,
            username: payload.username,
            tokenType: "access",
        })
            .setProtectedHeader({ alg: "HS256" })
            .setIssuer(TOKEN_ISSUER)
            .setAudience(TOKEN_AUDIENCE)
            .setIssuedAt()
            .setExpirationTime(ACCESS_TOKEN_EXPIRY)
            .sign(this.secret);
    }

    async signRefreshToken(payload: { userId: string }): Promise<string> {
        return new SignJWT({
            userId: payload.userId,
            tokenType: "refresh",
        })
            .setProtectedHeader({ alg: "HS256" })
            .setIssuer(TOKEN_ISSUER)
            .setAudience(TOKEN_AUDIENCE)
            .setIssuedAt()
            .setExpirationTime(REFRESH_TOKEN_EXPIRY)
            .sign(this.secret);
    }

    async verifyAccessToken(token: string): Promise<TokenPayload> {
        try {
            const payload = await this.verifyTypedToken(token, "access");
            return this.assertAccessPayload(payload);
        } catch {
            throw new Error("Invalid access token");
        }
    }

    async verifyRefreshToken(token: string): Promise<RefreshTokenPayload> {
        try {
            const payload = await this.verifyTypedToken(token, "refresh");
            if (typeof payload.userId !== "string" || !payload.userId.trim()) {
                throw new Error("Invalid refresh token");
            }

            return payload as RefreshTokenPayload;
        } catch {
            throw new Error("Invalid refresh token");
        }
    }

    private async verifyTypedToken(
        token: string,
        tokenType: TokenType,
    ): Promise<JWTPayload> {
        const { payload } = await jwtVerify(token, this.secret, {
            issuer: TOKEN_ISSUER,
            audience: TOKEN_AUDIENCE,
        });

        if (payload.tokenType !== tokenType) {
            throw new Error(
                tokenType === "access"
                    ? "Invalid access token"
                    : "Invalid refresh token",
            );
        }

        return payload;
    }
    private assertAccessPayload(payload: JWTPayload): TokenPayload {
        if (
            typeof payload.userId !== "string" ||
            !payload.userId.trim() ||
            typeof payload.username !== "string" ||
            !payload.username.trim()
        ) {
            throw new Error("Invalid access token");
        }

        return {
            ...payload,
            tokenType: "access",
        } as TokenPayload;
    }
}
