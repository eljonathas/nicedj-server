import type { AvatarCatalogItem } from "./AvatarCatalogGateway";

export type WalletSnapshot = {
    coins: number;
    diamonds: number;
};

export type InventorySnapshot = {
    ownedAvatarIds: string[];
    equippedAvatarId: string | null;
};

export interface EconomyRepository {
    ensureWallet(
        userId: string,
    ): Promise<{ balance: number; diamonds: number }>;
    syncStoreItems(items: AvatarCatalogItem[]): Promise<void>;
    hasProcessedTransaction(idempotencyKey: string): Promise<boolean>;
    userOwnsItem(userId: string, itemId: string): Promise<boolean>;
    getUserLevel(userId: string): Promise<number | null>;
    purchaseItem(input: {
        userId: string;
        item: Pick<AvatarCatalogItem, "id" | "name" | "price" | "currency">;
        idempotencyKey: string;
    }): Promise<WalletSnapshot>;
    equipItem(userId: string, itemId: string, isFree: boolean): Promise<void>;
    getInventorySnapshot(userId: string): Promise<InventorySnapshot>;
}
