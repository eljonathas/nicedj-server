import { describe, it, expect } from "bun:test";
import { StoreItem } from "./StoreItem";
import { InvalidDomainError } from "../errors/InvalidDomainError";

describe("StoreItem", () => {
    it("should create a valid store item", () => {
        const item = StoreItem.create({ name: "Cool Avatar", type: "avatar", price: 100, imageUrl: "url" });
        expect(item.id).toBeDefined();
        expect(item.name).toBe("Cool Avatar");
        expect(item.isAvailable).toBeTrue();
    });

    it("should throw on negative price", () => {
        expect(() => StoreItem.create({ name: "Bad", type: "avatar", price: -1, imageUrl: "url" }))
            .toThrow(InvalidDomainError);
    });

    it("should throw on empty name", () => {
        expect(() => StoreItem.create({ name: "  ", type: "avatar", price: 100, imageUrl: "url" }))
            .toThrow(InvalidDomainError);
    });
});
