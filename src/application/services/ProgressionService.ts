import { User } from "../../domain/entities/User";
import type { IUserRepository } from "../../domain/repositories/IUserRepository";
import { db } from "../../infra/db";
import {
    progressionCooldownsTable,
    transactionsTable,
    usersTable,
    walletsTable,
} from "../../infra/db/schema";
import { eq } from "drizzle-orm";

export const XP_REWARDS = {
    playlist_track_added: 8,
    vote_woot: 2,
    vote_grab: 3,
    dj_track_played: 18,
} as const;

export const COIN_REWARDS = {
    playlist_track_added: 4,
    vote_woot: 1,
    vote_grab: 2,
    dj_track_played: 10,
} as const;

export const STARTER_COINS = 200;
const LEVEL_UP_BONUS_BASE = 80;
const LEVEL_UP_BONUS_STEP = 20;

export type ProgressionAction = keyof typeof XP_REWARDS;

export interface ProgressionUpdate {
    userId: string;
    action: ProgressionAction;
    xpGained: number;
    coinsGained: number;
    levelUpCoinsGained: number;
    xp: number;
    level: number;
    previousLevel: number;
    leveledUp: boolean;
    coins: number;
    diamonds: number;
}

interface AwardXpOptions {
    uniqueKey?: string;
    cooldownMs?: number;
}

type WalletSnapshot = {
    coins: number;
    diamonds: number;
};

export interface ProgressionPersistenceGateway {
    persist(
        user: User,
        payload: {
            action: ProgressionAction;
            coinsGained: number;
            levelUpCoinsGained: number;
        },
    ): Promise<WalletSnapshot>;
}

export interface ProgressionCooldownGateway {
    acquire(
        userId: string,
        uniqueKey: string,
        cooldownMs: number,
    ): Promise<boolean>;
}

class DbProgressionPersistenceGateway implements ProgressionPersistenceGateway {
    async persist(
        user: User,
        payload: {
            action: ProgressionAction;
            coinsGained: number;
            levelUpCoinsGained: number;
        },
    ): Promise<WalletSnapshot> {
        return db.transaction(async (tx) => {
            await tx
                .update(usersTable)
                .set({
                    level: user.level,
                    xp: user.xp,
                    updatedAt: new Date(),
                })
                .where(eq(usersTable.id, user.id));

            const wallet = await this.ensureWallet(tx, user.id);
            const coins = wallet.balance + payload.coinsGained;

            if (payload.coinsGained > 0) {
                await tx
                    .update(walletsTable)
                    .set({ balance: coins, updatedAt: new Date() })
                    .where(eq(walletsTable.userId, user.id));

                await tx.insert(transactionsTable).values({
                    id: crypto.randomUUID(),
                    idempotencyKey: crypto.randomUUID(),
                    userId: user.id,
                    type: "reward",
                    amount: payload.coinsGained,
                    description: this.buildRewardDescription(
                        payload.action,
                        payload.coinsGained - payload.levelUpCoinsGained,
                        payload.levelUpCoinsGained,
                        user.level,
                    ),
                });
            }

            return {
                coins,
                diamonds: wallet.diamonds,
            };
        });
    }

    private async ensureWallet(tx: any, userId: string) {
        await tx
            .insert(walletsTable)
            .values({
                userId,
                balance: STARTER_COINS,
                diamonds: 0,
                updatedAt: new Date(),
            })
            .onConflictDoNothing();

        const wallets = await tx
            .select()
            .from(walletsTable)
            .where(eq(walletsTable.userId, userId));
        const wallet = wallets[0];
        if (!wallet) {
            throw new Error("Wallet not found");
        }

        return wallet;
    }

    private buildRewardDescription(
        action: ProgressionAction,
        baseCoinsGained: number,
        levelUpCoinsGained: number,
        level: number,
    ) {
        if (levelUpCoinsGained > 0 && baseCoinsGained > 0) {
            return `Reward for ${action} + level ${level} bonus`;
        }

        if (levelUpCoinsGained > 0) {
            return `Level ${level} bonus`;
        }

        return `Reward for ${action}`;
    }
}

class DbProgressionCooldownGateway implements ProgressionCooldownGateway {
    async acquire(userId: string, uniqueKey: string, cooldownMs: number) {
        const now = new Date();
        const expiresAt = new Date(now.getTime() + cooldownMs);
        const cooldownKey = `${userId}:${uniqueKey}`;

        return db.transaction(async (tx) => {
            const existing = await tx
                .select()
                .from(progressionCooldownsTable)
                .where(eq(progressionCooldownsTable.id, cooldownKey))
                .for("update");

            const current = existing[0];
            if (!current) {
                await tx.insert(progressionCooldownsTable).values({
                    id: cooldownKey,
                    userId,
                    uniqueKey,
                    expiresAt,
                    updatedAt: now,
                });
                return true;
            }

            if (current.expiresAt > now) {
                return false;
            }

            await tx
                .update(progressionCooldownsTable)
                .set({
                    expiresAt,
                    updatedAt: now,
                })
                .where(eq(progressionCooldownsTable.id, cooldownKey));

            return true;
        });
    }
}

export class ProgressionService {
    constructor(
        private userRepository: IUserRepository,
        private persistenceGateway: ProgressionPersistenceGateway = new DbProgressionPersistenceGateway(),
        private cooldownGateway: ProgressionCooldownGateway = new DbProgressionCooldownGateway(),
    ) {}

    async awardXp(
        userId: string,
        action: ProgressionAction,
        options: AwardXpOptions = {},
    ): Promise<ProgressionUpdate | null> {
        const xpGained = XP_REWARDS[action];
        if (!xpGained) {
            return null;
        }

        const baseCoinsGained = COIN_REWARDS[action] ?? 0;

        const user = await this.userRepository.findById(userId);
        if (!user) {
            return null;
        }

        if (options.uniqueKey) {
            const acquired = await this.cooldownGateway.acquire(
                userId,
                options.uniqueKey,
                options.cooldownMs ?? 600000,
            );
            if (!acquired) {
                return null;
            }
        }

        const previousLevel = user.level;
        user.addXp(xpGained);
        const levelUpCoinsGained = this.getLevelUpBonus(
            previousLevel,
            user.level,
        );

        const coinsGained = baseCoinsGained + levelUpCoinsGained;
        const wallet = await this.persistenceGateway.persist(user, {
            action,
            coinsGained,
            levelUpCoinsGained,
        });

        return {
            userId,
            action,
            xpGained,
            coinsGained,
            levelUpCoinsGained,
            xp: user.xp,
            level: user.level,
            previousLevel,
            leveledUp: user.level > previousLevel,
            coins: wallet.coins,
            diamonds: wallet.diamonds,
        };
    }

    private getLevelUpBonus(previousLevel: number, nextLevel: number) {
        if (nextLevel <= previousLevel) {
            return 0;
        }

        let total = 0;
        for (let level = previousLevel + 1; level <= nextLevel; level += 1) {
            total +=
                LEVEL_UP_BONUS_BASE +
                Math.max(0, level - 2) * LEVEL_UP_BONUS_STEP;
        }

        return total;
    }
}
