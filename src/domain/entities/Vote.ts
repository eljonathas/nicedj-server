export type VoteType = "woot" | "meh" | "grab";

export class Vote {
    constructor(
        public readonly userId: string,
        public readonly roomId: string,
        public readonly trackId: string,
        public readonly type: VoteType,
        public readonly createdAt: Date = new Date()
    ) { }

    static create(props: { userId: string; roomId: string; trackId: string; type: VoteType }): Vote {
        return new Vote(props.userId, props.roomId, props.trackId, props.type);
    }
}
