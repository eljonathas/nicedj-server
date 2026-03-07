import type { Context } from 'hono';
import { ApplicationError } from '../../../application/errors/ApplicationError';
import { normalizePlatformRoleName } from '../../../domain/entities/PlatformRole';
import { InvalidDomainError } from '../../../domain/errors/InvalidDomainError';
import { presentUserAvatar } from '../../shared/avatarPresenter';
import { RegisterUserUseCase } from '../../../application/use-cases/auth/RegisterUserUseCase';
import { LoginUseCase } from '../../../application/use-cases/auth/LoginUseCase';
import { GetCurrentUserUseCase } from '../../../application/use-cases/auth/GetCurrentUserUseCase';

export class AuthController {
    constructor(
        private readonly registerUserUseCase: RegisterUserUseCase,
        private readonly loginUseCase: LoginUseCase,
        private readonly getCurrentUserUseCase: GetCurrentUserUseCase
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

            return c.json({
                ...result,
                user: await presentUserAvatar(result.user),
            }, 200);
        } catch (error: any) {
            if (error instanceof ApplicationError || error instanceof InvalidDomainError) {
                return c.json({ error: error.message }, 401);
            }
            return c.json({ error: "Internal server error" }, 500);
        }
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
