export type AvatarCurrency = "free" | "coins" | "diamonds";
export type AvatarCatalogType = "free" | "level" | "premium";

export type AvatarCatalogItem = {
    id: string;
    name: string;
    collection: string;
    type: AvatarCatalogType;
    status: string;
    unlockLevel: number | null;
    price: number;
    currency: AvatarCurrency;
    url: string;
    frameWidth: number;
    frameCount: number;
};

export type StoreSection = {
    id: AvatarCatalogType;
    label: string;
    marker: string;
};

export interface AvatarCatalogGateway {
    getAllItems(): Promise<AvatarCatalogItem[]>;
    getStoreSections(): StoreSection[];
    getItemById(itemId: string): Promise<AvatarCatalogItem | null>;
    getDefaultAvatarId(): string;
}
