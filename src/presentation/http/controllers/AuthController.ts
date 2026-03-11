import type { Context } from 'hono';
import { ApplicationError } from '../../../application/errors/ApplicationError';
import { normalizePlatformRoleName } from '../../../domain/entities/PlatformRole';
import { InvalidDomainError } from '../../../domain/errors/InvalidDomainError';
import { presentUserAvatar } from '../../shared/avatarPresenter';
import { RegisterUserUseCase } from '../../../application/use-cases/auth/RegisterUserUseCase';
import { LoginUseCase } from '../../../application/use-cases/auth/LoginUseCase';
import { GetCurrentUserUseCase } from '../../../application/use-cases/auth/GetCurrentUserUseCase';
import { AuthSessionService } from '../../../application/services/AuthSessionService';
import {
    clearAuthCookies,
    setAuthCookies,
} from '../../../infra/auth/authSession';

function getRequestIp(c: Context) {
    const forwardedFor = c.req.header('X-Forwarded-For')?.split(',')[0]?.trim()
    if (forwardedFor) {
        return forwardedFor
    }

    return c.req.header('X-Real-IP')?.trim() || null
}

export class AuthController {
    constructor(
        private readonly registerUserUseCase: RegisterUserUseCase,
        private readonly loginUseCase: LoginUseCase,
        private readonly getCurrentUserUseCase: GetCurrentUserUseCase,
        private readonly authSessionService: AuthSessionService,
        private readonly onSessionRevoked?: (sessionId: string) => void
    ) { }

    async register(c: Context) {
        try {
            const body = await c.req.json();
            const result = await this.registerUserUseCase.execute({
                username: body.username,
                email: body.email,
                password: body.password,
            });

            return c.json(result, 201);
        } catch (error: any) {
            if (error instanceof ApplicationError || error instanceof InvalidDomainError) {
                return c.json({ error: error.message }, 400);
            }
            return c.json({ error: "Internal server error" }, 500);
        }
    }

    async login(c: Context) {
        try {
            const body = await c.req.json();
            const result = await this.loginUseCase.execute({
                email: body.email,
                password: body.password,
            });

            const session = await this.authSessionService.createSession({
                userId: result.user.id,
                username: result.user.username,
                userAgent: c.req.header('User-Agent') ?? null,
                ipAddress: getRequestIp(c),
            });

            setAuthCookies(c, session);

            return c.json({
                user: await presentUserAvatar(result.user),
            }, 200);
        } catch (error: any) {
            if (error instanceof ApplicationError || error instanceof InvalidDomainError) {
                return c.json({ error: error.message }, 401);
            }
            return c.json({ error: "Internal server error" }, 500);
        }
    }

    async session(c: Context) {
        return c.body(null, 204);
    }

    async logout(c: Context) {
        const sessionId = c.get('sessionId') as string | undefined
        if (sessionId) {
            await this.authSessionService.revokeSession(sessionId)
            this.onSessionRevoked?.(sessionId)
        }
        clearAuthCookies(c);
        return c.body(null, 204);
    }

    async me(c: Context) {
        try {
            const userId = c.get("userId");
            const user = await this.getCurrentUserUseCase.execute(userId);

            return c.json({
                userId: user.userId,
                username: user.username,
                email: user.email,
                ...(await presentUserAvatar({ avatar: user.avatar })),
                platformRole: normalizePlatformRoleName(user.platformRole),
                level: user.level,
                xp: user.xp,
            });
        } catch (error: any) {
            if (error instanceof ApplicationError || error instanceof InvalidDomainError) {
                return c.json({ error: error.message }, 404);
            }

            return c.json({ error: "Internal server error" }, 500);
        }
    }
}
