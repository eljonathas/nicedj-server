import { beforeEach, describe, expect, it, mock } from "bun:test";
import { User } from "../../domain/entities/User";
import { type IUserRepository } from "../../domain/repositories/IUserRepository";
import {
    ProgressionService,
    type ProgressionWalletGateway,
} from "./ProgressionService";

describe("ProgressionService", () => {
    let repository: IUserRepository;
    let service: ProgressionService;
    let savedUser: User;
    let coins = 200;
    let walletGateway: ProgressionWalletGateway;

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
            update: mock(async (user: User) => {
                savedUser = user;
            }),
        };

        walletGateway = {
            credit: mock(async (_userId, payload) => {
                coins += payload.coinsGained;
                return {
                    coins,
                    diamonds: 0,
                };
            }),
        };

        service = new ProgressionService(repository, walletGateway);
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
});
