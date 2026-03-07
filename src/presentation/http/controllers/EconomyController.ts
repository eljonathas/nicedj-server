import type { Context } from "hono";
import { ApplicationError, ConflictError, ForbiddenError, NotFoundError } from "../../../application/errors/ApplicationError";
import { EconomyService } from "../../../application/services/EconomyService";
import { resolveUserAvatar } from "../../shared/avatarPresenter";

export class EconomyController {
    constructor(private readonly economyService: EconomyService) { }

    async getBalance(c: Context) {
        const userId = c.get("userId") as string;
        return c.json(await this.economyService.getBalance(userId));
    }

    async listStore(c: Context) {
        return c.json(await this.economyService.listStore());
    }

    async purchase(c: Context) {
        const userId = c.get("userId") as string;
        const body = await c.req.json<{ itemId?: string; idempotencyKey?: string }>();

        try {
            return c.json(await this.economyService.purchase(userId, body));
        } catch (error) {
            return this.handleError(c, error);
        }
    }

    async equip(c: Context) {
        const userId = c.get("userId") as string;
        const body = await c.req.json<{ itemId?: string }>();

        try {
            const result = await this.economyService.equip(userId, body);
            return c.json({
                ...result,
                avatar: await resolveUserAvatar(result.avatarId),
            });
        } catch (error) {
            return this.handleError(c, error);
        }
    }

    async getInventory(c: Context) {
        const userId = c.get("userId") as string;
        return c.json(await this.economyService.getInventory(userId));
    }

    private handleError(c: Context, error: unknown) {
        if (error instanceof ConflictError) {
            return c.json({ error: error.message }, 409);
        }

        if (error instanceof ForbiddenError) {
            return c.json({ error: error.message }, 403);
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
