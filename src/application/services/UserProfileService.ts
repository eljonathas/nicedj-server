import { NotFoundError } from "../errors/ApplicationError";
import type { UserProfileRepository } from "../ports/UserProfileRepository";

export class UserProfileService {
    constructor(
        private readonly userProfileRepository: UserProfileRepository,
    ) {}

    async getProfile(userId: string) {
        const [profile, fanCount, badges] = await Promise.all([
            this.userProfileRepository.findProfileById(userId),
            this.userProfileRepository.countFans(userId),
            this.userProfileRepository.listUserBadges(userId),
        ]);

        if (!profile) {
            throw new NotFoundError("User not found");
        }

        return {
            ...profile,
            fanCount,
            badges,
        };
    }

    getUserBadges(userId: string) {
        return this.userProfileRepository.listUserBadges(userId);
    }

    listAllBadges() {
        return this.userProfileRepository.listAllBadges();
    }
}
