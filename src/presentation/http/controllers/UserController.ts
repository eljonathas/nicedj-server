import type { Context } from "hono";
import { NotFoundError } from "../../../application/errors/ApplicationError";
import { UserProfileService } from "../../../application/services/UserProfileService";
import { presentUserAvatar } from "../../shared/avatarPresenter";
import { normalizePlatformRoleName } from "../../../domain/entities/PlatformRole";

export class UserController {
    constructor(private readonly userProfileService: UserProfileService) { }

    async getProfile(c: Context) {
        const userId = c.req.param("id") || "";

        try {
            const profile = await this.userProfileService.getProfile(userId);

            return c.json({
                ...(await presentUserAvatar(profile)),
                platformRole: normalizePlatformRoleName(profile.platformRole),
                fanCount: profile.fanCount,
                badges: profile.badges,
            });
        } catch (error) {
            if (error instanceof NotFoundError) {
                return c.json({ error: error.message }, 404);
            }

            return c.json({ error: "Internal server error" }, 500);
        }
    }

    async getUserBadges(c: Context) {
        const userId = c.req.param("id") || "";
        return c.json(await this.userProfileService.getUserBadges(userId));
    }

    async listAllBadges(c: Context) {
        return c.json(await this.userProfileService.listAllBadges());
    }
}
