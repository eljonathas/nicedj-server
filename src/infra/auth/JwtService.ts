import { SignJWT, jwtVerify, type JWTPayload } from "jose";

const JWT_SECRET = new TextEncoder().encode(process.env.JWT_SECRET || "nicedj-dev-secret-change-me");
const ACCESS_TOKEN_EXPIRY = "15m";
const REFRESH_TOKEN_EXPIRY = "7d";

export interface TokenPayload extends JWTPayload {
    userId: string;
    username: string;
}

export class JwtService {
    async signAccessToken(payload: { userId: string; username: string }): Promise<string> {
        return new SignJWT({ userId: payload.userId, username: payload.username })
            .setProtectedHeader({ alg: "HS256" })
            .setIssuedAt()
            .setExpirationTime(ACCESS_TOKEN_EXPIRY)
            .sign(JWT_SECRET);
    }

    async signRefreshToken(payload: { userId: string }): Promise<string> {
        return new SignJWT({ userId: payload.userId })
            .setProtectedHeader({ alg: "HS256" })
            .setIssuedAt()
            .setExpirationTime(REFRESH_TOKEN_EXPIRY)
            .sign(JWT_SECRET);
    }

    async verifyToken(token: string): Promise<TokenPayload> {
        const { payload } = await jwtVerify(token, JWT_SECRET);
        return payload as TokenPayload;
    }
}
