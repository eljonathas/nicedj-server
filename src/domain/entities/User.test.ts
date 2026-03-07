import { describe, it, expect } from "bun:test";
import { User } from "./User";
import { InvalidDomainError } from "../errors/InvalidDomainError";

describe("User Entity", () => {
    it("should create a new user successfully with password hash", async () => {
        const user = await User.create({
            username: "dj_andrade",
            email: "test@domain.com",
            password: "secret123",
        });

        expect(user.id).toBeDefined();
        expect(user.username).toBe("dj_andrade");
        expect(user.email).toBe("test@domain.com");
        expect(user.passwordHash).toBeDefined();
        expect(user.passwordHash).not.toBe("secret123");
        expect(user.avatar).toBe("base01");
        expect(user.level).toBe(1);
        expect(user.xp).toBe(0);
    });

    it("should verify correct password", async () => {
        const user = await User.create({
            username: "dj_andrade",
            email: "test@domain.com",
            password: "secret123",
        });

        expect(await user.verifyPassword("secret123")).toBeTrue();
        expect(await user.verifyPassword("wrong")).toBeFalse();
    });

    it("should throw if password is too short", async () => {
        await expect(
            User.create({ username: "dj_andrade", email: "test@domain.com", password: "12345" })
        ).rejects.toThrow(InvalidDomainError);
    });

    it("should throw an error if username is too short", async () => {
        await expect(
            User.create({ username: "dj", email: "test@domain.com", password: "secret123" })
        ).rejects.toThrow(InvalidDomainError);
    });

    it("should throw an error if email is invalid", async () => {
        await expect(
            User.create({ username: "valid_dj", email: "invalid-email", password: "secret123" })
        ).rejects.toThrow(InvalidDomainError);
    });

    it("should gain XP and level up correctly", async () => {
        const user = await User.create({
            username: "dj_tester",
            email: "test@domain.com",
            password: "secret123",
        });

        user.addXp(50);
        expect(user.xp).toBe(50);
        expect(user.level).toBe(1);

        user.addXp(60);
        expect(user.xp).toBe(110);
        expect(user.level).toBe(2);
    });

    it("should reconstruct an existing user from primitive database values", () => {
        const existingDate = new Date();
        const user = new User({
            id: "123-uuid",
            username: "old_dj",
            email: "old@domain.com",
            passwordHash: "$2b$10$fakehashvalue",
            avatar: "avatar.png",
            platformRole: null,
            level: 5,
            xp: 450,
            createdAt: existingDate,
            updatedAt: existingDate,
        });

        expect(user.id).toBe("123-uuid");
        expect(user.level).toBe(5);
        expect(user.xp).toBe(450);
    });
});
