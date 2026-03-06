import { describe, it, expect } from "bun:test";
import { Transaction } from "./Transaction";

describe("Transaction", () => {
    it("should create a purchase transaction with idempotency key", () => {
        const tx = Transaction.createPurchase({
            idempotencyKey: "key-123",
            userId: "u1",
            amount: 100,
            storeItemId: "item-1",
        });

        expect(tx.idempotencyKey).toBe("key-123");
        expect(tx.type).toBe("purchase");
        expect(tx.amount).toBe(100);
    });

    it("should create an earning transaction", () => {
        const tx = Transaction.createEarning({
            userId: "u1",
            amount: 50,
            description: "XP bonus for DJ session",
        });

        expect(tx.type).toBe("earn");
        expect(tx.storeItemId).toBeNull();
    });
});
