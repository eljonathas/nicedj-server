import type { IUserRepository } from "../../../domain/repositories/IUserRepository";
import { JwtService } from "../../../infra/auth/JwtService";
import { ApplicationError, NotFoundError } from "../../errors/ApplicationError";
import {
    normalizePlatformRoleName,
    type PlatformRoleName,
} from "../../../domain/entities/PlatformRole";

export interface LoginRequest {
    email: string;
    password: string;
}

export interface LoginResponse {
    accessToken: string;
    refreshToken: string;
    user: {
        id: string;
        username: string;
        email: string;
        avatar: string | null;
        platformRole: PlatformRoleName;
        level: number;
        xp: number;
    };
}

export class LoginUseCase {
    constructor(
        private userRepository: IUserRepository,
        private jwtService: JwtService,
    ) {}

    async execute(request: LoginRequest): Promise<LoginResponse> {
        const user = await this.userRepository.findByEmail(request.email);
        if (!user) {
            throw new NotFoundError("Invalid email or password");
        }

        const isValidPassword = await user.verifyPassword(request.password);
        if (!isValidPassword) {
            throw new ApplicationError("Invalid email or password");
        }

        const [accessToken, refreshToken] = await Promise.all([
            this.jwtService.signAccessToken({
                userId: user.id,
                username: user.username,
            }),
            this.jwtService.signRefreshToken({ userId: user.id }),
        ]);

        return {
            accessToken,
            refreshToken,
            user: {
                id: user.id,
                username: user.username,
                email: user.email,
                avatar: user.avatar,
                platformRole: normalizePlatformRoleName(user.platformRole),
                level: user.level,
                xp: user.xp,
            },
        };
    }
}
