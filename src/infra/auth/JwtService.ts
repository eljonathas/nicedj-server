import { SignJWT, jwtVerify, type JWTPayload } from "jose";

const ACCESS_TOKEN_EXPIRY = "15m";
const REFRESH_TOKEN_EXPIRY = "7d";

export interface TokenPayload extends JWTPayload {
    userId: string;
    username: string;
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
        return new SignJWT({ userId: payload.userId, username: payload.username })
            .setProtectedHeader({ alg: "HS256" })
            .setIssuedAt()
            .setExpirationTime(ACCESS_TOKEN_EXPIRY)
            .sign(this.secret);
    }

    async signRefreshToken(payload: { userId: string }): Promise<string> {
        return new SignJWT({ userId: payload.userId })
            .setProtectedHeader({ alg: "HS256" })
            .setIssuedAt()
            .setExpirationTime(REFRESH_TOKEN_EXPIRY)
            .sign(this.secret);
    }

    async verifyToken(token: string): Promise<TokenPayload> {
        const { payload } = await jwtVerify(token, this.secret);
        return payload as TokenPayload;
    }
}
