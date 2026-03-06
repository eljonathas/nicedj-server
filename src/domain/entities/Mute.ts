export class Mute {
    constructor(
        public readonly id: string,
        public readonly roomId: string,
        public readonly userId: string,
        public readonly moderatorId: string,
        public readonly reason: string,
        public readonly expiresAt: Date,
        public readonly createdAt: Date = new Date()
    ) { }

    static create(props: {
        roomId: string;
        userId: string;
        moderatorId: string;
        reason: string;
        durationMs: number;
    }): Mute {
        return new Mute(
            crypto.randomUUID(),
            props.roomId,
            props.userId,
            props.moderatorId,
            props.reason,
            new Date(Date.now() + props.durationMs)
        );
    }

    isActive(now: Date = new Date()): boolean {
        return now < this.expiresAt;
    }
}
