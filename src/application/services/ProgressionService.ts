import { XpCooldownTracker } from "../../domain/services/XpCooldownTracker";
import type { IUserRepository } from "../../domain/repositories/IUserRepository";
import { db } from "../../infra/db";
import { transactionsTable, walletsTable } from "../../infra/db/schema";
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

export interface ProgressionWalletGateway {
    credit(
        userId: string,
        payload: {
            action: ProgressionAction;
            coinsGained: number;
            levelUpCoinsGained: number;
            level: number;
        },
    ): Promise<WalletSnapshot>;
}

class DbProgressionWalletGateway implements ProgressionWalletGateway {
    async credit(
        userId: string,
        payload: {
            action: ProgressionAction;
            coinsGained: number;
            levelUpCoinsGained: number;
            level: number;
        },
    ): Promise<WalletSnapshot> {
        const wallet = await this.ensureWallet(userId);
        const coins = wallet.balance + payload.coinsGained;

        if (payload.coinsGained > 0) {
            await db
                .update(walletsTable)
                .set({ balance: coins, updatedAt: new Date() })
                .where(eq(walletsTable.userId, userId));

            await db.insert(transactionsTable).values({
                id: crypto.randomUUID(),
                idempotencyKey: crypto.randomUUID(),
                userId,
                type: "reward",
                amount: payload.coinsGained,
                description: this.buildRewardDescription(
                    payload.action,
                    payload.coinsGained - payload.levelUpCoinsGained,
                    payload.levelUpCoinsGained,
                    payload.level,
                ),
            });
        }

        return {
            coins,
            diamonds: wallet.diamonds,
        };
    }

    private async ensureWallet(userId: string) {
        const wallets = await db
            .select()
            .from(walletsTable)
            .where(eq(walletsTable.userId, userId));

        if (wallets[0]) {
            return wallets[0];
        }

        const wallet = {
            userId,
            balance: STARTER_COINS,
            diamonds: 0,
            updatedAt: new Date(),
        };

        await db.insert(walletsTable).values(wallet);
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

export class ProgressionService {
    private cooldownTrackers = new Map<number, XpCooldownTracker>();

    constructor(
        private userRepository: IUserRepository,
        private walletGateway: ProgressionWalletGateway = new DbProgressionWalletGateway(),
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

        const trackerKey = options.uniqueKey
            ? `${userId}:${options.uniqueKey}`
            : null;
        const tracker = trackerKey
            ? this.getCooldownTracker(options.cooldownMs ?? 600000)
            : null;

        if (tracker && trackerKey && !tracker.canGainXp(trackerKey)) {
            return null;
        }

        const previousLevel = user.level;
        user.addXp(xpGained);
        const levelUpCoinsGained = this.getLevelUpBonus(
            previousLevel,
            user.level,
        );
        await this.userRepository.update(user);

        const coinsGained = baseCoinsGained + levelUpCoinsGained;
        const wallet = await this.walletGateway.credit(userId, {
            action,
            coinsGained,
            levelUpCoinsGained,
            level: user.level,
        });

        if (tracker && trackerKey) {
            tracker.recordXpGain(trackerKey);
        }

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

    private getCooldownTracker(cooldownMs: number) {
        const existing = this.cooldownTrackers.get(cooldownMs);
        if (existing) {
            return existing;
        }

        const tracker = new XpCooldownTracker(cooldownMs);
        this.cooldownTrackers.set(cooldownMs, tracker);
        return tracker;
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
