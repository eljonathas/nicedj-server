type ManifestAvatarItem = {
    id: string;
    name: string;
    category: string;
    collection: string;
    type: "free" | "level" | "subscription";
    status: string;
    unlocked: boolean;
    unlockLevel: number | null;
    url: string;
};

type ManifestPayload = {
    items: ManifestAvatarItem[];
};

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

type StoreSection = {
    id: AvatarCatalogType;
    label: string;
    marker: string;
};

const DEFAULT_AVATAR_ID = "base01";
const DEFAULT_AVATAR_URL = "/sprites/free_15/free/base01.png";
const SPRITE_FRAME_WIDTH = 150;
const SPRITE_FRAME_COUNT = 24;
const PREMIUM_BASE_PRICE = 90;
const LEVEL_BASE_PRICE = 140;
const LEVEL_STEP_PRICE = 65;

const manifestFiles = [
    { path: "../../../../app/public/manifests/free.json", type: "free" as const },
    { path: "../../../../app/public/manifests/level.json", type: "level" as const },
    { path: "../../../../app/public/manifests/subscription.json", type: "premium" as const },
] as const;

const STORE_SECTIONS: StoreSection[] = [
    { id: "free", label: "Free", marker: "Liberados desde o inicio" },
    { id: "level", label: "Level", marker: "Compre com coins" },
    { id: "premium", label: "Premium", marker: "Exclusivo em diamonds" },
];

export class AvatarCatalogService {
    private static itemsPromise: Promise<AvatarCatalogItem[]> | null = null;

    getStoreSections() {
        return STORE_SECTIONS;
    }

    async getAllItems() {
        if (!AvatarCatalogService.itemsPromise) {
            AvatarCatalogService.itemsPromise = this.loadItems();
        }

        return AvatarCatalogService.itemsPromise;
    }

    async getItemById(itemId: string) {
        const items = await this.getAllItems();
        const normalizedId = itemId.toLowerCase();
        return items.find((item) => item.id === normalizedId) ?? null;
    }

    async resolveAvatarUrl(avatarId: string | null | undefined) {
        if (!avatarId) {
            return DEFAULT_AVATAR_URL;
        }

        if (avatarId.startsWith("/")) {
            return avatarId;
        }

        const item = await this.getItemById(avatarId);
        return item?.url ?? DEFAULT_AVATAR_URL;
    }

    getDefaultAvatarId() {
        return DEFAULT_AVATAR_ID;
    }

    getDefaultAvatarUrl() {
        return DEFAULT_AVATAR_URL;
    }

    private async loadItems() {
        const payloads = await Promise.all(
            manifestFiles.map(async (manifest) => {
                const file = Bun.file(new URL(manifest.path, import.meta.url));
                const payload = JSON.parse(await file.text()) as ManifestPayload;
                return payload.items.map((item) => this.mapManifestItem(item, manifest.type));
            })
        );

        return payloads.flat();
    }

    private mapManifestItem(item: ManifestAvatarItem, type: AvatarCatalogType): AvatarCatalogItem {
        const unlockLevel = item.unlockLevel ?? (type === "level" ? 1 : null);

        return {
            id: item.id.toLowerCase(),
            name: this.formatDisplayName(item.name),
            collection: item.collection,
            type,
            status: item.status,
            unlockLevel,
            price: this.getPrice(type, unlockLevel),
            currency: this.getCurrency(type),
            url: item.url,
            frameWidth: SPRITE_FRAME_WIDTH,
            frameCount: SPRITE_FRAME_COUNT,
        };
    }

    private getCurrency(type: AvatarCatalogType): AvatarCurrency {
        if (type === "premium") {
            return "diamonds";
        }

        if (type === "level") {
            return "coins";
        }

        return "free";
    }

    private getPrice(type: AvatarCatalogType, unlockLevel: number | null) {
        if (type === "free") {
            return 0;
        }

        if (type === "premium") {
            return PREMIUM_BASE_PRICE;
        }

        return LEVEL_BASE_PRICE + Math.max(0, (unlockLevel ?? 1) - 1) * LEVEL_STEP_PRICE;
    }

    private formatDisplayName(value: string) {
        return value
            .replace(/[-_]/g, " ")
            .replace(/([a-zA-Z])(\d+)/g, "$1 $2")
            .replace(/\b([a-z])/g, (match) => match.toUpperCase());
    }
}
