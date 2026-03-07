import type { Context } from "hono";
import {
  ApplicationError,
  ConflictError,
  NotFoundError,
} from "../../../application/errors/ApplicationError";
import { SocialService } from "../../../application/services/SocialService";
import { presentUserAvatarList } from "../../shared/avatarPresenter";

export class SocialController {
  constructor(private readonly socialService: SocialService) {}

  async follow(c: Context) {
    const followerId = c.get("userId") as string;
    const followeeId = c.req.param("userId") || "";

    try {
      await this.socialService.follow(followerId, followeeId);
      return c.json({ success: true }, 201);
    } catch (error) {
      return this.handleError(c, error);
    }
  }

  async unfollow(c: Context) {
    const followerId = c.get("userId") as string;
    const followeeId = c.req.param("userId") || "";

    await this.socialService.unfollow(followerId, followeeId);
    return c.json({ success: true });
  }

  async getFollowers(c: Context) {
    const userId = c.get("userId") as string;
    return c.json(
      await presentUserAvatarList(
        await this.socialService.getFollowers(userId),
      ),
    );
  }

  async getFollowing(c: Context) {
    const userId = c.get("userId") as string;
    return c.json(
      await presentUserAvatarList(
        await this.socialService.getFollowing(userId),
      ),
    );
  }

  async sendFriendRequest(c: Context) {
    const requesterId = c.get("userId") as string;
    const receiverId = c.req.param("userId") || "";

    try {
      const result = await this.socialService.sendFriendRequest(
        requesterId,
        receiverId,
      );
      return c.json(result, 201);
    } catch (error) {
      return this.handleError(c, error);
    }
  }

  async acceptFriendRequest(c: Context) {
    const userId = c.get("userId") as string;
    const requestId = c.req.param("requestId") || "";

    try {
      await this.socialService.acceptFriendRequest(userId, requestId);
      return c.json({ success: true });
    } catch (error) {
      return this.handleError(c, error);
    }
  }

  async rejectFriendRequest(c: Context) {
    const userId = c.get("userId") as string;
    const requestId = c.req.param("requestId") || "";

    try {
      await this.socialService.rejectFriendRequest(userId, requestId);
      return c.json({ success: true });
    } catch (error) {
      return this.handleError(c, error);
    }
  }

  async removeFriend(c: Context) {
    const userId = c.get("userId") as string;
    const friendshipId = c.req.param("friendshipId") || "";

    try {
      await this.socialService.removeFriend(userId, friendshipId);
      return c.json({ success: true });
    } catch (error) {
      return this.handleError(c, error);
    }
  }

  async listFriends(c: Context) {
    const userId = c.get("userId") as string;
    return c.json(
      await presentUserAvatarList(await this.socialService.listFriends(userId)),
    );
  }

  async listPendingRequests(c: Context) {
    const userId = c.get("userId") as string;
    return c.json(
      await presentUserAvatarList(
        await this.socialService.listPendingRequests(userId),
      ),
    );
  }

  private handleError(c: Context, error: unknown) {
    if (error instanceof ConflictError) {
      return c.json({ error: error.message }, 409);
    }

    if (error instanceof NotFoundError) {
      return c.json({ error: error.message }, 404);
    }

    if (error instanceof ApplicationError) {
      return c.json({ error: error.message }, 400);
    }

    return c.json({ error: "Internal server error" }, 500);
  }
}
