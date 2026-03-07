import { createEvent } from "./protocol";
import type { ProgressionUpdate } from "../../application/services/ProgressionService";
import type { WsStateStore } from "./WsStateStore";

export type WsPublisherLike = {
    publishToRoom(roomId: string, message: string): void;
    publishToUser(userId: string, message: string): void;
    publishSystemMessage(roomId: string, content: string): void;
    publishProgressionUpdate(update: ProgressionUpdate | null): void;
};

export class WsPublisher implements WsPublisherLike {
    constructor(private readonly state: WsStateStore) { }

    publishToRoom(roomId: string, message: string) {
        for (const socket of this.state.getSockets()) {
            if (socket.data.roomId === roomId) {
                socket.send(message);
            }
        }
    }

    publishToUser(userId: string, message: string) {
        for (const socket of this.state.getSockets()) {
            if (socket.data.userId === userId) {
                socket.send(message);
            }
        }
    }

    publishSystemMessage(roomId: string, content: string) {
        this.publishToRoom(
            roomId,
            createEvent("message_created", {
                id: `system-${crypto.randomUUID()}`,
                roomId,
                userId: "system",
                username: "Sistema",
                avatar: null,
                role: "host",
                platformRole: "none",
                content,
                timestamp: new Date().toISOString(),
                system: true,
            }),
        );
    }

    publishProgressionUpdate(update: ProgressionUpdate | null) {
        if (!update) {
            return;
        }

        this.publishToUser(
            update.userId,
            createEvent("xp_updated", {
                action: update.action,
                xpGained: update.xpGained,
                xp: update.xp,
                level: update.level,
            }),
        );

        if (update.coinsGained > 0) {
            this.publishToUser(
                update.userId,
                createEvent("wallet_updated", {
                    action: update.action,
                    coinsGained: update.coinsGained,
                    levelUpCoinsGained: update.levelUpCoinsGained,
                    coins: update.coins,
                    diamonds: update.diamonds,
                }),
            );
        }

        if (update.leveledUp) {
            this.publishToUser(
                update.userId,
                createEvent("level_up", {
                    action: update.action,
                    xpGained: update.xpGained,
                    coinsGained: update.coinsGained,
                    xp: update.xp,
                    level: update.level,
                    previousLevel: update.previousLevel,
                }),
            );
        }
    }
}
