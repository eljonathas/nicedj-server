import { NotFoundError } from "../../errors/ApplicationError";
import type { IUserRepository } from "../../../domain/repositories/IUserRepository";

export class GetCurrentUserUseCase {
    constructor(private readonly userRepository: IUserRepository) {}

    async execute(userId: string) {
        const user = await this.userRepository.findById(userId);
        if (!user) {
            throw new NotFoundError("User not found");
        }

        return {
            userId: user.id,
            username: user.username,
            email: user.email,
            avatar: user.avatar,
            platformRole: user.platformRole,
            level: user.level,
            xp: user.xp,
        };
    }
}
