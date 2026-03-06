export type ModerationActionType = "ban" | "mute" | "kick" | "clear_chat" | "role_change";

export class ModerationAction {
    constructor(
        public readonly id: string,
        public readonly roomId: string,
        public readonly moderatorId: string,
        public readonly targetUserId: string,
        public readonly action: ModerationActionType,
        public readonly reason: string,
        public readonly durationMs: number | null,
        public readonly createdAt: Date = new Date()
    ) { }

    static create(props: {
        roomId: string;
        moderatorId: string;
        targetUserId: string;
        action: ModerationActionType;
        reason: string;
        durationMs?: number | null;
    }): ModerationAction {
        return new ModerationAction(
            crypto.randomUUID(),
            props.roomId,
            props.moderatorId,
            props.targetUserId,
            props.action,
            props.reason,
            props.durationMs ?? null
        );
    }

    get isPermanent(): boolean {
        return this.durationMs === null;
    }

    isExpired(currentTimeMs: number): boolean {
        if (this.isPermanent) return false;
        return currentTimeMs > this.createdAt.getTime() + this.durationMs!;
    }
}
