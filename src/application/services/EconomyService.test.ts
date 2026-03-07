import { beforeEach, describe, expect, it, mock } from "bun:test";
import { ApplicationError, ForbiddenError } from "../errors/ApplicationError";
import type {
    AvatarCatalogGateway,
    AvatarCatalogItem,
} from "../ports/AvatarCatalogGateway";
import type { EconomyRepository } from "../ports/EconomyRepository";
import { EconomyService } from "./EconomyService";

describe("EconomyService", () => {
    let repository: EconomyRepository;
    let catalog: AvatarCatalogGateway;
    let service: EconomyService;

    beforeEach(() => {
        const freeItem: AvatarCatalogItem = {
            id: "base01",
            name: "Base 01",
            collection: "free",
            type: "free",
            status: "active",
            unlockLevel: null,
            price: 0,
            currency: "free",
            url: "/free.png",
            frameWidth: 150,
            frameCount: 24,
        };
        const premiumItem: AvatarCatalogItem = {
            id: "premium-1",
            name: "Premium 1",
            collection: "premium",
            type: "premium",
            status: "active",
            unlockLevel: null,
            price: 90,
            currency: "diamonds",
            url: "/premium.png",
            frameWidth: 150,
            frameCount: 24,
        };

        repository = {
            ensureWallet: mock(async () => ({ balance: 200, diamonds: 0 })),
            syncStoreItems: mock(async () => {}),
            hasProcessedTransaction: mock(async () => false),
            userOwnsItem: mock(async () => false),
            getUserLevel: mock(async () => 5),
            purchaseItem: mock(async () => ({ coins: 100, diamonds: 0 })),
            equipItem: mock(async () => {}),
            getInventorySnapshot: mock(async () => ({
                ownedAvatarIds: ["premium-1"],
                equippedAvatarId: "premium-1",
            })),
        };

        catalog = {
            getAllItems: mock(async () => [freeItem, premiumItem]),
            getStoreSections: () => [],
            getItemById: mock(async (itemId: string) =>
                itemId === "premium-1" ? premiumItem : freeItem,
            ),
            getDefaultAvatarId: () => "base01",
        };

        service = new EconomyService(repository, catalog);
    });

    it("rejects purchase requests without mandatory identifiers", async () => {
        await expect(service.purchase("user-1", {})).rejects.toThrow(
            ApplicationError,
        );
    });

    it("rejects level-locked avatars when the user level is too low", async () => {
        const lockedItem: AvatarCatalogItem = {
            id: "level-10",
            name: "Level 10",
            collection: "level",
            type: "level",
            status: "active",
            unlockLevel: 10,
            price: 100,
            currency: "coins",
            url: "/level.png",
            frameWidth: 150,
            frameCount: 24,
        };
        (catalog.getItemById as ReturnType<typeof mock>).mockResolvedValueOnce(
            lockedItem,
        );

        await expect(
            service.purchase("user-1", {
                itemId: "level-10",
                idempotencyKey: "tx-1",
            }),
        ).rejects.toThrow(ForbiddenError);
    });

    it("returns the updated inventory snapshot after purchase", async () => {
        const result = await service.purchase("user-1", {
            itemId: "premium-1",
            idempotencyKey: "tx-1",
        });

        expect(result.success).toBeTrue();
        expect(result.inventory.ownedAvatarIds).toContain("base01");
        expect(result.inventory.ownedAvatarIds).toContain("premium-1");
    });

    it("blocks equipping paid avatars that are not owned", async () => {
        (
            repository.userOwnsItem as ReturnType<typeof mock>
        ).mockResolvedValueOnce(false);
        await expect(
            service.equip("user-1", { itemId: "premium-1" }),
        ).rejects.toThrow(ForbiddenError);
    });
});
