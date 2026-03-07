import type { Context } from 'hono';
import { RegisterUserUseCase } from '../../../application/use-cases/auth/RegisterUserUseCase';
import { LoginUseCase } from '../../../application/use-cases/auth/LoginUseCase';
import { DrizzleUserRepository } from '../../../infra/repositories/DrizzleUserRepository';
import { JwtService } from '../../../infra/auth/JwtService';
import { ApplicationError } from '../../../application/errors/ApplicationError';
import { InvalidDomainError } from '../../../domain/errors/InvalidDomainError';
import { presentUserAvatar } from '../../shared/avatarPresenter';
import { normalizePlatformRoleName } from '../../../domain/entities/PlatformRole';

export class AuthController {
    private registerUserUseCase: RegisterUserUseCase;
    private loginUseCase: LoginUseCase;
    private userRepository: DrizzleUserRepository;

    constructor() {
        const userRepository = new DrizzleUserRepository();
        const jwtService = new JwtService();
        this.userRepository = userRepository;
        this.registerUserUseCase = new RegisterUserUseCase(userRepository);
        this.loginUseCase = new LoginUseCase(userRepository, jwtService);
    }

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
        const userId = c.get("userId");
        const user = await this.userRepository.findById(userId);

        if (!user) {
            return c.json({ error: "User not found" }, 404);
        }

        return c.json({
            userId: user.id,
            username: user.username,
            email: user.email,
            ...(await presentUserAvatar({ avatar: user.avatar })),
            platformRole: normalizePlatformRoleName(user.platformRole),
            level: user.level,
            xp: user.xp,
        });
    }
}
