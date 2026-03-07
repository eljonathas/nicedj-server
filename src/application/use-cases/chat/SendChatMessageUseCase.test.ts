import { describe, it, expect, beforeEach, mock } from "bun:test";
import { SendChatMessageUseCase } from "./SendChatMessageUseCase";
import type { IRoomRepository } from "../../../domain/repositories/IRoomRepository";
import type { IUserRepository } from "../../../domain/repositories/IUserRepository";
import { Room } from "../../../domain/entities/Room";
import { User } from "../../../domain/entities/User";
import { NotFoundError, ApplicationError } from "../../errors/ApplicationError";

describe("SendChatMessageUseCase", () => {
    let mockRoomRepository: IRoomRepository;
    let mockUserRepository: IUserRepository;
    let useCase: SendChatMessageUseCase;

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

        useCase = new SendChatMessageUseCase(
            mockRoomRepository,
            mockUserRepository,
        );
    });

    it("should send a message if user is in the room", async () => {
        const user = await User.create({
            username: "dj_test",
            email: "dj@test.com",
            password: "secret123",
        });
        const room = Room.create({
            name: "Chill",
            slug: "chill",
            description: "vibes",
            ownerId: "admin",
            capacity: 50,
        });
        room.joinUser(user.id);

        (mockUserRepository.findById as any).mockResolvedValueOnce(user);
        (mockRoomRepository.findById as any).mockResolvedValueOnce(room);

        const result = await useCase.execute({
            roomId: room.id,
            userId: user.id,
            content: "Hello everyone!",
        });

        expect(result.id).toBeDefined();
        expect(result.content).toBe("Hello everyone!");
    });

    it("should throw ApplicationError if user is not in the room", async () => {
        const user = await User.create({
            username: "dj_test",
            email: "dj@t.com",
            password: "secret123",
        });
        const room = Room.create({
            name: "Chill",
            slug: "chill",
            description: "vibes",
            ownerId: "admin",
            capacity: 50,
        });

        (mockUserRepository.findById as any).mockResolvedValueOnce(user);
        (mockRoomRepository.findById as any).mockResolvedValueOnce(room);

        await expect(
            useCase.execute({
                roomId: room.id,
                userId: user.id,
                content: "Hello everyone!",
            }),
        ).rejects.toThrow(ApplicationError);
    });
});
