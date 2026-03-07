import {
    ApplicationError,
    ConflictError,
    ForbiddenError,
    NotFoundError,
} from "../errors/ApplicationError";
import type {
    AvatarCatalogGateway,
    AvatarCatalogItem,
} from "../ports/AvatarCatalogGateway";
import type { EconomyRepository } from "../ports/EconomyRepository";

export class EconomyService {
    private storeSyncPromise: Promise<void> | null = null;

    constructor(
        private readonly economyRepository: EconomyRepository,
        private readonly avatarCatalog: AvatarCatalogGateway,
    ) {}

    async getBalance(userId: string) {
        const wallet = await this.economyRepository.ensureWallet(userId);
        return {
            coins: wallet.balance,
            diamonds: wallet.diamonds,
        };
    }

    async listStore() {
        await this.ensureStoreItemsSynced();

        const items = await this.avatarCatalog.getAllItems();
        return {
            sections: this.avatarCatalog.getStoreSections().map((section) => ({
                ...section,
                items: items
                    .filter((item) => item.type === section.id)
                    .sort((left, right) =>
                        this.compareCatalogItems(left, right),
                    ),
            })),
        };
    }

    async purchase(
        userId: string,
        input: { itemId?: string; idempotencyKey?: string },
    ) {
        if (!input.itemId || !input.idempotencyKey) {
            throw new ApplicationError(
                "itemId and idempotencyKey are required",
            );
        }

        await this.ensureStoreItemsSynced();

        const item = await this.avatarCatalog.getItemById(
            this.normalizeItemId(input.itemId),
        );
        if (!item) {
            throw new NotFoundError("Item not found");
        }

        if (item.currency === "free") {
            throw new ApplicationError("Free avatars can be equipped directly");
        }

        if (
            await this.economyRepository.hasProcessedTransaction(
                input.idempotencyKey,
            )
        ) {
            throw new ConflictError("Transaction already processed");
        }

        if (await this.economyRepository.userOwnsItem(userId, item.id)) {
            throw new ConflictError("Avatar already owned");
        }

        const userLevel = await this.economyRepository.getUserLevel(userId);
        if (userLevel === null) {
            throw new NotFoundError("User not found");
        }

        if (item.type === "level" && userLevel < (item.unlockLevel ?? 1)) {
            throw new ForbiddenError(`Level ${item.unlockLevel} required`);
        }

        const wallet = await this.economyRepository.purchaseItem({
            userId,
            item,
            idempotencyKey: input.idempotencyKey,
        });

        return {
            success: true,
            purchasedItemId: item.id,
            wallet,
            inventory: await this.buildInventoryState(userId),
        };
    }

    async equip(userId: string, input: { itemId?: string }) {
        if (!input.itemId) {
            throw new ApplicationError("itemId is required");
        }

        const item = await this.avatarCatalog.getItemById(
            this.normalizeItemId(input.itemId),
        );
        if (!item) {
            throw new NotFoundError("Item not found");
        }

        if (
            item.type !== "free" &&
            !(await this.economyRepository.userOwnsItem(userId, item.id))
        ) {
            throw new ForbiddenError("Avatar not owned");
        }

        await this.economyRepository.equipItem(
            userId,
            item.id,
            item.type === "free",
        );

        return {
            success: true,
            avatarId: item.id,
            inventory: await this.buildInventoryState(userId),
        };
    }

    getInventory(userId: string) {
        return this.buildInventoryState(userId);
    }

    private async buildInventoryState(userId: string) {
        const [inventory, catalogItems] = await Promise.all([
            this.economyRepository.getInventorySnapshot(userId),
            this.avatarCatalog.getAllItems(),
        ]);

        const freeAvatarIds = catalogItems
            .filter((item) => item.type === "free")
            .map((item) => item.id);

        return {
            ownedAvatarIds: Array.from(
                new Set([
                    ...freeAvatarIds,
                    ...inventory.ownedAvatarIds.map((avatarId) =>
                        avatarId.toLowerCase(),
                    ),
                ]),
            ),
            equippedAvatarId: this.normalizeSelectedAvatarId(
                inventory.equippedAvatarId,
            ),
        };
    }

    private async ensureStoreItemsSynced() {
        if (!this.storeSyncPromise) {
            this.storeSyncPromise = this.avatarCatalog
                .getAllItems()
                .then((items) => this.economyRepository.syncStoreItems(items))
                .catch((error) => {
                    this.storeSyncPromise = null;
                    throw error;
                });
        }

        await this.storeSyncPromise;
    }

    private normalizeSelectedAvatarId(avatarId: string | null | undefined) {
        if (!avatarId || avatarId.startsWith("/")) {
            return this.avatarCatalog.getDefaultAvatarId();
        }

        return avatarId.toLowerCase();
    }

    private normalizeItemId(itemId: string) {
        return itemId.trim().toLowerCase();
    }

    private compareCatalogItems(
        left: AvatarCatalogItem,
        right: AvatarCatalogItem,
    ) {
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
