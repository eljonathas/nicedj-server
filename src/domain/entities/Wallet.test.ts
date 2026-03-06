import { describe, it, expect } from "bun:test";
import { Wallet } from "./Wallet";
import { InvalidDomainError } from "../errors/InvalidDomainError";

describe("Wallet", () => {
    it("should create a wallet with 0 balance", () => {
        const wallet = new Wallet("u1");
        expect(wallet.balance).toBe(0);
    });

    it("should credit and debit correctly", () => {
        const wallet = new Wallet("u1");
        wallet.credit(500);
        expect(wallet.balance).toBe(500);

        wallet.debit(200);
        expect(wallet.balance).toBe(300);
    });

    it("should throw on insufficient balance", () => {
        const wallet = new Wallet("u1", 100);
        expect(() => wallet.debit(200)).toThrow(InvalidDomainError);
    });

    it("should throw on zero or negative credit/debit", () => {
        const wallet = new Wallet("u1", 100);
        expect(() => wallet.credit(0)).toThrow(InvalidDomainError);
        expect(() => wallet.credit(-10)).toThrow(InvalidDomainError);
        expect(() => wallet.debit(0)).toThrow(InvalidDomainError);
    });
});
