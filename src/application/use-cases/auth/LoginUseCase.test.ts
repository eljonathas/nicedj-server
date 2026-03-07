import { describe, it, expect, beforeEach, mock } from "bun:test";
import { LoginUseCase } from "./LoginUseCase";
import type { IUserRepository } from "../../../domain/repositories/IUserRepository";
import { User } from "../../../domain/entities/User";
import { ApplicationError, NotFoundError } from "../../errors/ApplicationError";

describe("LoginUseCase", () => {
    let mockUserRepository: IUserRepository;
    let mockJwtService: any;
    let useCase: LoginUseCase;

    beforeEach(() => {
        mockUserRepository = {
            findById: mock(async () => null),
            findByEmail: mock(async () => null),
            findByUsername: mock(async () => null),
            save: mock(async () => {}),
            update: mock(async () => {}),
        } as unknown as IUserRepository;

        mockJwtService = {
            signAccessToken: mock(async () => "mock-access-token"),
            signRefreshToken: mock(async () => "mock-refresh-token"),
            verifyToken: mock(async () => ({})),
        };

        useCase = new LoginUseCase(mockUserRepository, mockJwtService);
    });

    it("should login successfully with correct credentials", async () => {
        const user = await User.create({
            username: "dj_test",
            email: "test@test.com",
            password: "secret123",
        });
        (mockUserRepository.findByEmail as any).mockResolvedValueOnce(user);

        const result = await useCase.execute({
            email: "test@test.com",
            password: "secret123",
        });

        expect(result.accessToken).toBe("mock-access-token");
        expect(result.refreshToken).toBe("mock-refresh-token");
        expect(result.user.username).toBe("dj_test");
        expect(result.user.level).toBe(1);
        expect(result.user.xp).toBe(0);
    });

    it("should throw NotFoundError if email does not exist", async () => {
        await expect(
            useCase.execute({
                email: "notfound@test.com",
                password: "secret123",
            }),
        ).rejects.toThrow(NotFoundError);
    });

    it("should throw ApplicationError if password is wrong", async () => {
        const user = await User.create({
            username: "dj_test",
            email: "test@test.com",
            password: "secret123",
        });
        (mockUserRepository.findByEmail as any).mockResolvedValueOnce(user);

        await expect(
            useCase.execute({
                email: "test@test.com",
                password: "wrongpassword",
            }),
        ).rejects.toThrow(ApplicationError);
    });
});
