import { describe, it, expect, beforeEach, mock } from "bun:test";
import { RegisterUserUseCase } from "./RegisterUserUseCase";
import type { IUserRepository } from "../../../domain/repositories/IUserRepository";
import { User } from "../../../domain/entities/User";
import { ConflictError } from "../../errors/ApplicationError";

describe("RegisterUserUseCase", () => {
    let mockUserRepository: IUserRepository;
    let useCase: RegisterUserUseCase;

    beforeEach(() => {
        mockUserRepository = {
            findById: mock(async () => null),
            findByEmail: mock(async () => null),
            findByUsername: mock(async () => null),
            save: mock(async () => {}),
            update: mock(async () => {}),
        } as unknown as IUserRepository;

        useCase = new RegisterUserUseCase(mockUserRepository);
    });

    it("should register a new user successfully", async () => {
        const response = await useCase.execute({
            username: "new_dj",
            email: "newdj@test.com",
            password: "secret123",
        });

        expect(response.id).toBeDefined();
        expect(response.username).toBe("new_dj");
        expect(response.email).toBe("newdj@test.com");
        expect(response.level).toBe(1);
        expect(response.xp).toBe(0);
        expect((mockUserRepository.save as any).mock.calls.length).toBe(1);
    });

    it("should throw ConflictError if email is already in use", async () => {
        const existing = await User.create({
            username: "other_dj",
            email: "existing@test.com",
            password: "secret123",
        });
        (mockUserRepository.findByEmail as any).mockResolvedValueOnce(existing);

        await expect(
            useCase.execute({
                username: "new_dj",
                email: "existing@test.com",
                password: "secret123",
            }),
        ).rejects.toThrow("Registration is unavailable");
        expect((mockUserRepository.save as any).mock.calls.length).toBe(0);
    });

    it("should throw ConflictError if username is already in use", async () => {
        const existing = await User.create({
            username: "existing_dj",
            email: "other@test.com",
            password: "secret123",
        });
        (mockUserRepository.findByUsername as any).mockResolvedValueOnce(
            existing,
        );

        await expect(
            useCase.execute({
                username: "existing_dj",
                email: "newdj@test.com",
                password: "secret123",
            }),
        ).rejects.toThrow("Registration is unavailable");
        expect((mockUserRepository.save as any).mock.calls.length).toBe(0);
    });
});
