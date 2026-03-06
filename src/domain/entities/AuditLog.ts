export class AuditLog {
    constructor(
        public readonly id: string,
        public readonly roomId: string,
        public readonly actorId: string,
        public readonly action: string,
        public readonly targetId: string | null,
        public readonly details: Record<string, unknown>,
        public readonly createdAt: Date = new Date()
    ) { }

    static create(props: {
        roomId: string;
        actorId: string;
        action: string;
        targetId?: string | null;
        details?: Record<string, unknown>;
    }): AuditLog {
        return new AuditLog(
            crypto.randomUUID(),
            props.roomId,
            props.actorId,
            props.action,
            props.targetId ?? null,
            props.details ?? {}
        );
    }
}
