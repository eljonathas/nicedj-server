export class Ban {
    constructor(
        public readonly id: string,
        public readonly roomId: string,
        public readonly userId: string,
        public readonly moderatorId: string,
        public readonly reason: string,
        public readonly expiresAt: Date | null,
        public readonly createdAt: Date = new Date()
    ) { }

    static create(props: {
        roomId: string;
        userId: string;
        moderatorId: string;
        reason: string;
        durationMs?: number | null;
    }): Ban {
        const expiresAt = props.durationMs
            ? new Date(Date.now() + props.durationMs)
            : null;

        return new Ban(
            crypto.randomUUID(),
            props.roomId,
            props.userId,
            props.moderatorId,
            props.reason,
            expiresAt
        );
    }

    isActive(now: Date = new Date()): boolean {
        if (!this.expiresAt) return true;
        return now < this.expiresAt;
    }
}
