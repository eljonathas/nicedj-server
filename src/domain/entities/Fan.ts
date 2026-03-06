export class Fan {
    constructor(
        public readonly id: string,
        public readonly followerId: string,
        public readonly followeeId: string,
        public readonly createdAt: Date = new Date()
    ) { }

    static create(props: { followerId: string; followeeId: string }): Fan {
        if (props.followerId === props.followeeId) {
            throw new Error("Cannot follow yourself");
        }
        return new Fan(crypto.randomUUID(), props.followerId, props.followeeId);
    }
}
