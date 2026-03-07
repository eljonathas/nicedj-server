import { describe, expect, it } from "bun:test";
import { AvatarCatalogService } from "./AvatarCatalogService";

describe("AvatarCatalogService", () => {
    const service = new AvatarCatalogService();

    it("loads the private catalog payload and resolves known avatars", async () => {
        const items = await service.getAllItems();

        expect(items.length).toBeGreaterThan(200);
        expect(items.every((item) => item.url.startsWith("/sprites/"))).toBeTrue();
        expect(items.some((item) => item.id === "base01" && item.type === "free")).toBeTrue();
        expect(await service.resolveAvatarUrl("base01")).toBe("/sprites/free_15/free/base01.png");
    });

    it("falls back to the default avatar when the id is missing or unknown", async () => {
        expect(await service.resolveAvatarUrl(null)).toBe(service.getDefaultAvatarUrl());
        expect(await service.resolveAvatarUrl("missing-avatar")).toBe(service.getDefaultAvatarUrl());
    });
});
