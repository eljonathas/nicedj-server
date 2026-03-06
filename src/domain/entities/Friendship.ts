export type FriendshipStatus = "pending" | "accepted" | "rejected";

export class Friendship {
    constructor(
        public readonly id: string,
        public readonly requesterId: string,
        public readonly receiverId: string,
        private _status: FriendshipStatus,
        public readonly createdAt: Date = new Date(),
        private _updatedAt: Date = new Date()
    ) { }

    static create(props: { requesterId: string; receiverId: string }): Friendship {
        if (props.requesterId === props.receiverId) {
            throw new Error("Cannot send a friend request to yourself");
        }
        return new Friendship(
            crypto.randomUUID(),
            props.requesterId,
            props.receiverId,
            "pending"
        );
    }

    get status(): FriendshipStatus { return this._status; }
    get updatedAt(): Date { return this._updatedAt; }

    accept(): void {
        if (this._status !== "pending") {
            throw new Error("Can only accept a pending request");
        }
        this._status = "accepted";
        this._updatedAt = new Date();
    }

    reject(): void {
        if (this._status !== "pending") {
            throw new Error("Can only reject a pending request");
        }
        this._status = "rejected";
        this._updatedAt = new Date();
    }

    get isActive(): boolean {
        return this._status === "accepted";
    }
}
