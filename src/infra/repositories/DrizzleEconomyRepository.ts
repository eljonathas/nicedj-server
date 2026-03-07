import { and, eq } from "drizzle-orm";
import { ApplicationError, ConflictError } from "../../application/errors/ApplicationError";
import type { EconomyRepository } from "../../application/ports/EconomyRepository";
import { STARTER_COINS } from "../../application/services/ProgressionService";
import { db } from "../db";
import { inventoryTable, storeItemsTable, transactionsTable, usersTable, walletsTable } from "../db/schema";

export class DrizzleEconomyRepository implements EconomyRepository {
    async ensureWallet(userId: string) {
        const wallet = {
            userId,
            balance: STARTER_COINS,
            diamonds: 0,
            updatedAt: new Date(),
        };

        await db.insert(walletsTable).values(wallet).onConflictDoNothing();

        const wallets = await db
            .select()
            .from(walletsTable)
            .where(eq(walletsTable.userId, userId));

        return wallets[0] ?? wallet;
    }

    async syncStoreItems(items: Parameters<EconomyRepository["syncStoreItems"]>[0]) {
        await db
            .insert(storeItemsTable)
            .values(items.map((item) => ({
                id: item.id,
                name: item.name,
                type: item.type,
                price: item.price,
                imageUrl: item.url,
                isAvailable: true,
            })))
            .onConflictDoNothing();
    }

    async hasProcessedTransaction(idempotencyKey: string) {
        const transaction = await db
            .select({ id: transactionsTable.id })
            .from(transactionsTable)
            .where(eq(transactionsTable.idempotencyKey, idempotencyKey));

        return Boolean(transaction[0]);
    }

    async userOwnsItem(userId: string, itemId: string) {
        const inventory = await db
            .select({ id: inventoryTable.id })
            .from(inventoryTable)
            .where(and(eq(inventoryTable.userId, userId), eq(inventoryTable.storeItemId, itemId)));

        return Boolean(inventory[0]);
    }

    async getUserLevel(userId: string) {
        const user = await db
            .select({ level: usersTable.level })
            .from(usersTable)
            .where(eq(usersTable.id, userId));

        return user[0]?.level ?? null;
    }

    async purchaseItem(input: Parameters<EconomyRepository["purchaseItem"]>[0]) {
        return db.transaction(async (tx) => {
            await tx.insert(walletsTable).values({
                userId: input.userId,
                balance: STARTER_COINS,
                diamonds: 0,
                updatedAt: new Date(),
            }).onConflictDoNothing();

            const lockedWallet = await tx
                .select()
                .from(walletsTable)
                .where(eq(walletsTable.userId, input.userId))
                .for("update");

            const wallet = lockedWallet[0];
            if (!wallet) {
                throw new Error("Wallet not found");
            }

            const existingTx = await tx
                .select({ id: transactionsTable.id })
                .from(transactionsTable)
                .where(eq(transactionsTable.idempotencyKey, input.idempotencyKey));

            if (existingTx[0]) {
                throw new ConflictError("Transaction already processed");
            }

            const ownedInventory = await tx
                .select({ id: inventoryTable.id })
                .from(inventoryTable)
                .where(and(eq(inventoryTable.userId, input.userId), eq(inventoryTable.storeItemId, input.item.id)));

            if (ownedInventory[0]) {
                throw new ConflictError("Avatar already owned");
            }

            const hasBalance = input.item.currency === "diamonds"
                ? wallet.diamonds >= input.item.price
                : wallet.balance >= input.item.price;

            if (!hasBalance) {
                throw new ApplicationError(`Insufficient ${input.item.currency}`);
            }

            const nextWallet = {
                coins: input.item.currency === "coins" ? wallet.balance - input.item.price : wallet.balance,
                diamonds: input.item.currency === "diamonds" ? wallet.diamonds - input.item.price : wallet.diamonds,
            };

            await tx
                .update(walletsTable)
                .set({
                    balance: nextWallet.coins,
                    diamonds: nextWallet.diamonds,
                    updatedAt: new Date(),
                })
                .where(eq(walletsTable.userId, input.userId));

            await tx.insert(inventoryTable).values({
                id: crypto.randomUUID(),
                userId: input.userId,
                storeItemId: input.item.id,
            });

            await tx.insert(transactionsTable).values({
                id: crypto.randomUUID(),
                idempotencyKey: input.idempotencyKey,
                userId: input.userId,
                type: "purchase",
                amount: -input.item.price,
                storeItemId: input.item.id,
                description: `Purchased ${input.item.name}`,
            });

            return nextWallet;
        });
    }

    async equipItem(userId: string, itemId: string, isFree: boolean) {
        await db
            .update(usersTable)
            .set({
                avatar: itemId,
                updatedAt: new Date(),
            })
            .where(eq(usersTable.id, userId));

        await db
            .update(inventoryTable)
            .set({ equippedAt: null })
            .where(eq(inventoryTable.userId, userId));

        if (!isFree) {
            await db
                .update(inventoryTable)
                .set({ equippedAt: new Date() })
                .where(and(eq(inventoryTable.userId, userId), eq(inventoryTable.storeItemId, itemId)));
        }
    }

    async getInventorySnapshot(userId: string) {
        const [inventory, users] = await Promise.all([
            db
                .select({ storeItemId: inventoryTable.storeItemId })
                .from(inventoryTable)
                .where(eq(inventoryTable.userId, userId)),
            db
                .select({ avatar: usersTable.avatar })
                .from(usersTable)
                .where(eq(usersTable.id, userId)),
        ]);

        return {
            ownedAvatarIds: inventory.map((entry) => entry.storeItemId),
            equippedAvatarId: users[0]?.avatar ?? null,
        };
    }
}
