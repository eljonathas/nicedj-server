import type { IUserRepository } from "../../../domain/repositories/IUserRepository";
import { User } from "../../../domain/entities/User";
import { ConflictError } from "../../errors/ApplicationError";

export interface RegisterUserRequest {
    username: string;
    email: string;
    password: string;
    avatar?: string;
}

export interface RegisterUserResponse {
    id: string;
    username: string;
    email: string;
    platformRole: string | null;
    level: number;
    xp: number;
}

export class RegisterUserUseCase {
    private static readonly CONFLICT_MESSAGE =
        "Registration is unavailable";

    constructor(private userRepository: IUserRepository) {}

    async execute(request: RegisterUserRequest): Promise<RegisterUserResponse> {
        const existingEmail = await this.userRepository.findByEmail(
            request.email,
        );
        if (existingEmail) {
            throw new ConflictError(RegisterUserUseCase.CONFLICT_MESSAGE);
        }

        const existingUsername = await this.userRepository.findByUsername(
            request.username,
        );
        if (existingUsername) {
            throw new ConflictError(RegisterUserUseCase.CONFLICT_MESSAGE);
        }

        const user = await User.create({
            username: request.username,
            email: request.email,
            password: request.password,
        });

        await this.userRepository.save(user);

        return {
            id: user.id,
            username: user.username,
            email: user.email,
            platformRole: user.platformRole,
            level: user.level,
            xp: user.xp,
        };
    }
}
