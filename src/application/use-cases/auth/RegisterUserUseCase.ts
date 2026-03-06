import { IUserRepository } from "../../../domain/repositories/IUserRepository";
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
}

export class RegisterUserUseCase {
    constructor(private userRepository: IUserRepository) { }

    async execute(request: RegisterUserRequest): Promise<RegisterUserResponse> {
        const existingEmail = await this.userRepository.findByEmail(request.email);
        if (existingEmail) {
            throw new ConflictError("Email already in use");
        }

        const existingUsername = await this.userRepository.findByUsername(request.username);
        if (existingUsername) {
            throw new ConflictError("Username already in use");
        }

        const user = await User.create({
            username: request.username,
            email: request.email,
            password: request.password,
            avatar: request.avatar,
        });

        await this.userRepository.save(user);

        return {
            id: user.id,
            username: user.username,
            email: user.email,
        };
    }
}
