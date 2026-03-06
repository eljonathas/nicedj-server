import { Context } from "hono";
import { db } from "../../../infra/db";
import { walletsTable, storeItemsTable, inventoryTable, transactionsTable } from "../../../infra/db/schema";
import { eq, and } from "drizzle-orm";

export class EconomyController {
    async getBalance(c: Context) {
        const userId = c.get("userId") as string;

        const wallets = await db
            .select()
            .from(walletsTable)
            .where(eq(walletsTable.userId, userId));

        if (wallets.length === 0) {
            await db.insert(walletsTable).values({ userId, balance: 100 });
            return c.json({ balance: 100 });
        }

        return c.json({ balance: wallets[0].balance });
    }

    async listStore(c: Context) {
        const items = await db
            .select()
            .from(storeItemsTable)
            .where(eq(storeItemsTable.isAvailable, true));

        return c.json(items);
    }

    async purchase(c: Context) {
        const userId = c.get("userId") as string;
        const { itemId, idempotencyKey } = await c.req.json<{ itemId: string; idempotencyKey: string }>();

        if (!itemId || !idempotencyKey) {
            return c.json({ error: "itemId and idempotencyKey are required" }, 400);
        }

        const existingTx = await db
            .select()
            .from(transactionsTable)
            .where(eq(transactionsTable.idempotencyKey, idempotencyKey));

        if (existingTx.length > 0) {
            return c.json({ error: "Transaction already processed" }, 409);
        }

        const items = await db
            .select()
            .from(storeItemsTable)
            .where(eq(storeItemsTable.id, itemId));

        if (items.length === 0) {
            return c.json({ error: "Item not found" }, 404);
        }

        const item = items[0];

        const wallets = await db
            .select()
            .from(walletsTable)
            .where(eq(walletsTable.userId, userId));

        if (wallets.length === 0 || wallets[0].balance < item.price) {
            return c.json({ error: "Insufficient balance" }, 400);
        }

        await db
            .update(walletsTable)
            .set({ balance: wallets[0].balance - item.price, updatedAt: new Date() })
            .where(eq(walletsTable.userId, userId));

        await db.insert(inventoryTable).values({
            id: crypto.randomUUID(),
            userId,
            storeItemId: itemId,
        });

        await db.insert(transactionsTable).values({
            id: crypto.randomUUID(),
            idempotencyKey,
            userId,
            type: "purchase",
            amount: -item.price,
            storeItemId: itemId,
            description: `Purchased ${item.name}`,
        });

        return c.json({ success: true, newBalance: wallets[0].balance - item.price });
    }

    async getInventory(c: Context) {
        const userId = c.get("userId") as string;

        const items = await db
            .select({
                id: inventoryTable.id,
                storeItemId: inventoryTable.storeItemId,
                equippedAt: inventoryTable.equippedAt,
                purchasedAt: inventoryTable.purchasedAt,
                name: storeItemsTable.name,
                type: storeItemsTable.type,
                imageUrl: storeItemsTable.imageUrl,
            })
            .from(inventoryTable)
            .innerJoin(storeItemsTable, eq(inventoryTable.storeItemId, storeItemsTable.id))
            .where(eq(inventoryTable.userId, userId));

        return c.json(items);
    }
}
