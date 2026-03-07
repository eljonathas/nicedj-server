import { beforeEach, describe, expect, it, mock } from "bun:test";
import { NotFoundError } from "../../errors/ApplicationError";
import type { IUserRepository } from "../../../domain/repositories/IUserRepository";
import { User } from "../../../domain/entities/User";
import { GetCurrentUserUseCase } from "./GetCurrentUserUseCase";

describe("GetCurrentUserUseCase", () => {
    let repository: IUserRepository;
    let useCase: GetCurrentUserUseCase;

    beforeEach(() => {
        repository = {
            findById: mock(async () => null),
            findByEmail: mock(async () => null),
            findByUsername: mock(async () => null),
            save: mock(async () => {}),
            update: mock(async () => {}),
        } as IUserRepository;

        useCase = new GetCurrentUserUseCase(repository);
    });

    it("returns the authenticated user snapshot", async () => {
        const user = await User.create({
            username: "dj1",
            email: "dj@test.com",
            password: "secret123",
        });
        (repository.findById as ReturnType<typeof mock>).mockResolvedValueOnce(
            user,
        );

        const result = await useCase.execute(user.id);

        expect(result.userId).toBe(user.id);
        expect(result.username).toBe("dj1");
    });

    it("throws when the user does not exist", async () => {
        await expect(useCase.execute("missing")).rejects.toThrow(NotFoundError);
    });
});
