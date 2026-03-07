import { describe, it, expect, beforeEach, mock } from "bun:test";
import { JoinRoomUseCase } from "./JoinRoomUseCase";
import type { IRoomRepository } from "../../../domain/repositories/IRoomRepository";
import type { IUserRepository } from "../../../domain/repositories/IUserRepository";
import { Room } from "../../../domain/entities/Room";
import { User } from "../../../domain/entities/User";
import { NotFoundError } from "../../errors/ApplicationError";

describe("JoinRoomUseCase", () => {
    let mockRoomRepository: IRoomRepository;
    let mockUserRepository: IUserRepository;
    let useCase: JoinRoomUseCase;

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

        useCase = new JoinRoomUseCase(mockRoomRepository, mockUserRepository);
    });

    it("should allow an existing user to join an existing room", async () => {
        const defaultUser = await User.create({
            username: "listener",
            email: "list@test.com",
            password: "secret123",
        });
        const defaultRoom = Room.create({
            name: "Chill Beats",
            slug: "chill-beats",
            description: "A room to chill",
            ownerId: "owner-123",
            capacity: 100,
        });

        (mockUserRepository.findById as any).mockResolvedValueOnce(defaultUser);
        (mockRoomRepository.findById as any).mockResolvedValueOnce(defaultRoom);

        await useCase.execute({
            roomId: defaultRoom.id,
            userId: defaultUser.id,
        });

        expect(defaultRoom.activeUsersCount).toBe(1);
        expect((mockRoomRepository.update as any).mock.calls.length).toBe(1);
    });

    it("should throw NotFoundError if room does not exist", async () => {
        const defaultUser = await User.create({
            username: "listener",
            email: "list@test.com",
            password: "secret123",
        });
        (mockUserRepository.findById as any).mockResolvedValueOnce(defaultUser);

        await expect(
            useCase.execute({ roomId: "invalid-room", userId: defaultUser.id }),
        ).rejects.toThrow(NotFoundError);
        expect((mockRoomRepository.update as any).mock.calls.length).toBe(0);
    });

    it("should throw NotFoundError if user does not exist", async () => {
        const defaultRoom = Room.create({
            name: "Chill Beats",
            slug: "chill-beats",
            description: "A room to chill",
            ownerId: "owner-123",
            capacity: 100,
        });

        (mockRoomRepository.findById as any).mockResolvedValueOnce(defaultRoom);

        await expect(
            useCase.execute({ roomId: defaultRoom.id, userId: "invalid-user" }),
        ).rejects.toThrow(NotFoundError);
        expect((mockRoomRepository.update as any).mock.calls.length).toBe(0);
    });
});
