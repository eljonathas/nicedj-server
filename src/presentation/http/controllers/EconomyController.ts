import type { Context } from "hono";
import { and, eq } from "drizzle-orm";
import { STARTER_COINS } from "../../../application/services/ProgressionService";
import { AvatarCatalogService, type AvatarCatalogItem } from "../../../infra/catalog/AvatarCatalogService";
import { db } from "../../../infra/db";
import {
    inventoryTable,
    storeItemsTable,
    transactionsTable,
    usersTable,
    walletsTable,
} from "../../../infra/db/schema";
import { resolveUserAvatar } from "../../shared/avatarPresenter";

type WalletRow = typeof walletsTable.$inferSelect;

class PurchaseError extends Error {
    constructor(message: string, public readonly status: 400 | 409 | 500) {
        super(message);
    }
}

export class EconomyController {
    private avatarCatalog = new AvatarCatalogService();
    private storeSyncPromise: Promise<void> | null = null;

    async getBalance(c: Context) {
        const userId = c.get("userId") as string;
        const wallet = await this.ensureWallet(userId);

        return c.json({
            coins: wallet.balance,
            diamonds: wallet.diamonds,
        });
    }

    async listStore(c: Context) {
        await this.ensureStoreItemsSynced();

        const items = await this.avatarCatalog.getAllItems();
        const sections = this.avatarCatalog.getStoreSections().map((section) => ({
            ...section,
            items: items
                .filter((item) => item.type === section.id)
                .sort((left, right) => this.compareCatalogItems(left, right)),
        }));

        return c.json({ sections });
    }

    async purchase(c: Context) {
        const userId = c.get("userId") as string;
        const { itemId, idempotencyKey } = await c.req.json<{ itemId: string; idempotencyKey: string }>();

        if (!itemId || !idempotencyKey) {
            return c.json({ error: "itemId and idempotencyKey are required" }, 400);
        }

        await this.ensureStoreItemsSynced();

        const item = await this.avatarCatalog.getItemById(this.normalizeItemId(itemId));
        if (!item) {
            return c.json({ error: "Item not found" }, 404);
        }

        if (item.currency === "free") {
            return c.json({ error: "Free avatars can be equipped directly" }, 400);
        }

        const existingTx = await db
            .select()
            .from(transactionsTable)
            .where(eq(transactionsTable.idempotencyKey, idempotencyKey));

        if (existingTx.length > 0) {
            return c.json({ error: "Transaction already processed" }, 409);
        }

        const owned = await this.userOwnsItem(userId, item.id);
        if (owned) {
            return c.json({ error: "Avatar already owned" }, 409);
        }

        const users = await db
            .select({
                level: usersTable.level,
            })
            .from(usersTable)
            .where(eq(usersTable.id, userId));

        if (!users[0]) {
            return c.json({ error: "User not found" }, 404);
        }

        if (item.type === "level" && users[0].level < (item.unlockLevel ?? 1)) {
            return c.json({ error: `Level ${item.unlockLevel} required` }, 403);
        }

        try {
            const wallet = await db.transaction(async (tx) => {
                await tx.insert(walletsTable).values({
                    userId,
                    balance: STARTER_COINS,
                    diamonds: 0,
                    updatedAt: new Date(),
                }).onConflictDoNothing();

                const lockedWallet = await tx
                    .select()
                    .from(walletsTable)
                    .where(eq(walletsTable.userId, userId))
                    .for("update");

                const wallet = lockedWallet[0];
                if (!wallet) {
                    throw new PurchaseError("Wallet not found", 500);
                }

                const existingTx = await tx
                    .select({ id: transactionsTable.id })
                    .from(transactionsTable)
                    .where(eq(transactionsTable.idempotencyKey, idempotencyKey));

                if (existingTx[0]) {
                    throw new PurchaseError("Transaction already processed", 409);
                }

                const ownedInventory = await tx
                    .select({ id: inventoryTable.id })
                    .from(inventoryTable)
                    .where(and(eq(inventoryTable.userId, userId), eq(inventoryTable.storeItemId, item.id)));

                if (ownedInventory[0]) {
                    throw new PurchaseError("Avatar already owned", 409);
                }

                const hasBalance = item.currency === "diamonds"
                    ? wallet.diamonds >= item.price
                    : wallet.balance >= item.price;

                if (!hasBalance) {
                    throw new PurchaseError(`Insufficient ${item.currency}`, 400);
                }

                const nextWallet = {
                    coins: item.currency === "coins" ? wallet.balance - item.price : wallet.balance,
                    diamonds: item.currency === "diamonds" ? wallet.diamonds - item.price : wallet.diamonds,
                };

                await tx
                    .update(walletsTable)
                    .set({
                        balance: nextWallet.coins,
                        diamonds: nextWallet.diamonds,
                        updatedAt: new Date(),
                    })
                    .where(eq(walletsTable.userId, userId));

                await tx.insert(inventoryTable).values({
                    id: crypto.randomUUID(),
                    userId,
                    storeItemId: item.id,
                });

                await tx.insert(transactionsTable).values({
                    id: crypto.randomUUID(),
                    idempotencyKey,
                    userId,
                    type: "purchase",
                    amount: -item.price,
                    storeItemId: item.id,
                    description: `Purchased ${item.name}`,
                });

                return nextWallet;
            });

            return c.json({
                success: true,
                purchasedItemId: item.id,
                wallet,
                inventory: await this.buildInventoryState(userId),
            });
        } catch (error) {
            if (error instanceof PurchaseError) {
                return c.json({ error: error.message }, error.status);
            }

            return c.json({ error: "Internal server error" }, 500);
        }
    }

    async equip(c: Context) {
        const userId = c.get("userId") as string;
        const { itemId } = await c.req.json<{ itemId: string }>();

        if (!itemId) {
            return c.json({ error: "itemId is required" }, 400);
        }

        const item = await this.avatarCatalog.getItemById(this.normalizeItemId(itemId));
        if (!item) {
            return c.json({ error: "Item not found" }, 404);
        }

        if (item.type !== "free" && !(await this.userOwnsItem(userId, item.id))) {
            return c.json({ error: "Avatar not owned" }, 403);
        }

        await db
            .update(usersTable)
            .set({
                avatar: item.id,
                updatedAt: new Date(),
            })
            .where(eq(usersTable.id, userId));

        await db
            .update(inventoryTable)
            .set({ equippedAt: null })
            .where(eq(inventoryTable.userId, userId));

        if (item.type !== "free") {
            await db
                .update(inventoryTable)
                .set({ equippedAt: new Date() })
                .where(and(eq(inventoryTable.userId, userId), eq(inventoryTable.storeItemId, item.id)));
        }

        return c.json({
            success: true,
            avatarId: item.id,
            avatar: await resolveUserAvatar(item.id),
            inventory: await this.buildInventoryState(userId),
        });
    }

    async getInventory(c: Context) {
        const userId = c.get("userId") as string;
        return c.json(await this.buildInventoryState(userId));
    }

    private async buildInventoryState(userId: string) {
        const [inventory, users, catalogItems] = await Promise.all([
            db
                .select({
                    storeItemId: inventoryTable.storeItemId,
                })
                .from(inventoryTable)
                .where(eq(inventoryTable.userId, userId)),
            db
                .select({
                    avatar: usersTable.avatar,
                })
                .from(usersTable)
                .where(eq(usersTable.id, userId)),
            this.avatarCatalog.getAllItems(),
        ]);

        const freeAvatarIds = catalogItems
            .filter((item) => item.type === "free")
            .map((item) => item.id);
        const ownedAvatarIds = Array.from(new Set([
            ...freeAvatarIds,
            ...inventory.map((entry) => entry.storeItemId.toLowerCase()),
        ]));

        return {
            ownedAvatarIds,
            equippedAvatarId: this.normalizeSelectedAvatarId(users[0]?.avatar),
        };
    }

    private async userOwnsItem(userId: string, itemId: string) {
        const inventory = await db
            .select({ id: inventoryTable.id })
            .from(inventoryTable)
            .where(and(eq(inventoryTable.userId, userId), eq(inventoryTable.storeItemId, itemId)));

        return inventory.length > 0;
    }

    private async ensureWallet(userId: string): Promise<WalletRow> {
        const wallet: WalletRow = {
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

    private async ensureStoreItemsSynced() {
        if (!this.storeSyncPromise) {
            this.storeSyncPromise = this.syncStoreItems().catch((error) => {
                this.storeSyncPromise = null;
                throw error;
            });
        }

        await this.storeSyncPromise;
    }

    private async syncStoreItems() {
        const items = await this.avatarCatalog.getAllItems();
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

    private normalizeItemId(itemId: string) {
        return itemId.trim().toLowerCase();
    }

    private normalizeSelectedAvatarId(avatar: string | null | undefined) {
        if (!avatar || avatar.startsWith("/")) {
            return this.avatarCatalog.getDefaultAvatarId();
        }

        return avatar.toLowerCase();
    }

    private compareCatalogItems(left: AvatarCatalogItem, right: AvatarCatalogItem) {
        const leftLevel = left.unlockLevel ?? 0;
        const rightLevel = right.unlockLevel ?? 0;
        if (leftLevel !== rightLevel) {
            return leftLevel - rightLevel;
        }

        const collectionOrder = left.collection.localeCompare(right.collection);
        if (collectionOrder !== 0) {
            return collectionOrder;
        }

        return left.name.localeCompare(right.name);
    }
}
