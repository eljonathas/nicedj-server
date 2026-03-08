import { beforeEach, describe, expect, it, mock } from "bun:test";
import { User } from "../../domain/entities/User";
import { type IUserRepository } from "../../domain/repositories/IUserRepository";
import {
    type ProgressionCooldownGateway,
    type ProgressionPersistenceGateway,
    ProgressionService,
} from "./ProgressionService";

describe("ProgressionService", () => {
    let repository: IUserRepository;
    let service: ProgressionService;
    let savedUser: User;
    let coins = 200;
    let persistenceGateway: ProgressionPersistenceGateway;
    let cooldownGateway: ProgressionCooldownGateway;

    beforeEach(async () => {
        savedUser = await User.create({
            username: "dj_andrade",
            email: "dj@test.com",
            password: "secret123",
        });

        repository = {
            findById: mock(async () => savedUser),
            findByEmail: mock(async () => null),
            findByUsername: mock(async () => null),
            save: mock(async () => {}),
            update: mock(async () => {}),
        };

        persistenceGateway = {
            persist: mock(async (user, payload) => {
                savedUser = user;
                coins += payload.coinsGained;
                return {
                    coins,
                    diamonds: 0,
                };
            }),
        };

        cooldownGateway = {
            acquire: mock(async () => true),
        };

        service = new ProgressionService(
            repository,
            persistenceGateway,
            cooldownGateway,
        );
    });

    it("should award xp and keep the new total", async () => {
        const update = await service.awardXp(
            savedUser.id,
            "playlist_track_added",
        );

        expect(update).not.toBeNull();
        expect(update?.xpGained).toBe(8);
        expect(update?.coinsGained).toBe(4);
        expect(update?.xp).toBe(8);
        expect(update?.level).toBe(1);
        expect(update?.coins).toBe(204);
        expect((repository.update as ReturnType<typeof mock>).mock.calls).toHaveLength(0);
    });

    it("should level up the user when crossing the threshold", async () => {
        savedUser.addXp(98);

        const update = await service.awardXp(savedUser.id, "vote_woot");

        expect(update?.xp).toBe(100);
        expect(update?.level).toBe(2);
        expect(update?.previousLevel).toBe(1);
        expect(update?.leveledUp).toBeTrue();
        expect(update?.coinsGained).toBe(81);
        expect(update?.levelUpCoinsGained).toBe(80);
    });

    it("should not grant the same unique action twice inside the cooldown", async () => {
        (
            cooldownGateway.acquire as ReturnType<typeof mock>
        ).mockResolvedValueOnce(true).mockResolvedValueOnce(false);

        const first = await service.awardXp(savedUser.id, "vote_grab", {
            uniqueKey: "vote:grab:track-1",
            cooldownMs: 60000,
        });
        const second = await service.awardXp(savedUser.id, "vote_grab", {
            uniqueKey: "vote:grab:track-1",
            cooldownMs: 60000,
        });

        expect(first?.xp).toBe(3);
        expect(second).toBeNull();
    });

    it("delegates cooldown acquisition to the shared gateway", async () => {
        await service.awardXp(savedUser.id, "vote_woot", {
            uniqueKey: "vote:woot:track-1",
            cooldownMs: 30_000,
        });

        expect(
            (cooldownGateway.acquire as ReturnType<typeof mock>).mock.calls[0],
        ).toEqual([savedUser.id, "vote:woot:track-1", 30_000]);
    });
});
