import { describe, it, expect, beforeEach, mock } from "bun:test";
import { CreateRoomUseCase } from "./CreateRoomUseCase";
import type { IRoomRepository } from "../../../domain/repositories/IRoomRepository";
import type { IUserRepository } from "../../../domain/repositories/IUserRepository";
import { Room } from "../../../domain/entities/Room";
import { User } from "../../../domain/entities/User";
import { NotFoundError, ConflictError } from "../../errors/ApplicationError";

describe("CreateRoomUseCase", () => {
    let mockRoomRepository: IRoomRepository;
    let mockUserRepository: IUserRepository;
    let useCase: CreateRoomUseCase;

    beforeEach(() => {
        mockRoomRepository = {
            findById: mock(async () => null),
            findBySlug: mock(async () => null),
            findAll: mock(async () => []),
            save: mock(async () => {}),
            update: mock(async () => {}),
            delete: mock(async () => {}),
        } as unknown as IRoomRepository;

        mockUserRepository = {
            findById: mock(async () => null),
            findByEmail: mock(async () => null),
            findByUsername: mock(async () => null),
            save: mock(async () => {}),
            update: mock(async () => {}),
        } as unknown as IUserRepository;

        useCase = new CreateRoomUseCase(mockRoomRepository, mockUserRepository);
    });

    it("should create a room successfully", async () => {
        const defaultUser = await User.create({
            username: "owner_dj",
            email: "owner@test.com",
            password: "secret123",
        });
        (mockUserRepository.findById as any).mockResolvedValueOnce(defaultUser);

        const request = {
            name: "Chill Beats",
            slug: "chill-beats",
            description: "A room to chill",
            ownerId: "user-123",
            capacity: 100,
        };

        const response = await useCase.execute(request);

        expect(response.id).toBeDefined();
        expect(response.name).toBe("Chill Beats");
        expect(response.slug).toBe("chill-beats");
        expect((mockRoomRepository.save as any).mock.calls.length).toBe(1);
    });

    it("should throw NotFoundError if owner does not exist", async () => {
        const request = {
            name: "Chill Beats",
            slug: "chill-beats",
            description: "A room to chill",
            ownerId: "nonexistent-user",
            capacity: 100,
        };

        await expect(useCase.execute(request)).rejects.toThrow(NotFoundError);
        expect((mockRoomRepository.save as any).mock.calls.length).toBe(0);
    });

    it("should throw ConflictError if slug is already taken", async () => {
        const defaultUser = await User.create({
            username: "owner_dj",
            email: "owner@test.com",
            password: "secret123",
        });
        (mockUserRepository.findById as any).mockResolvedValueOnce(defaultUser);

        (mockRoomRepository.findBySlug as any).mockResolvedValueOnce(
            Room.create({
                name: "Existing Room",
                slug: "chill-beats",
                description: "old room",
                ownerId: "user-999",
                capacity: 50,
            }),
        );

        const request = {
            name: "Chill Beats",
            slug: "chill-beats",
            description: "A room to chill",
            ownerId: "user-123",
            capacity: 100,
        };

        await expect(useCase.execute(request)).rejects.toThrow(ConflictError);
        expect((mockRoomRepository.save as any).mock.calls.length).toBe(0);
    });
});
