import { InvalidDomainError } from "../errors/InvalidDomainError";

export interface RoomProps {
    id: string;
    name: string;
    slug: string;
    description: string;
    ownerId: string;
    capacity: number;
    isPrivate: boolean;
    userIds: Set<string>;
    createdAt: Date;
    updatedAt: Date;
}

export interface CreateRoomProps {
    name: string;
    slug: string;
    description: string;
    ownerId: string;
    capacity: number;
    isPrivate?: boolean;
}

export class Room {
    private props: RoomProps;

    constructor(props: RoomProps) {
        this.props = props;
    }

    static create(props: CreateRoomProps): Room {
        if (props.name.trim().length < 3) {
            throw new InvalidDomainError("Room name must be at least 3 characters long");
        }

        if (props.capacity < 2) {
            throw new InvalidDomainError("Room capacity must be at least 2");
        }

        return new Room({
            id: crypto.randomUUID(),
            name: props.name.trim(),
            slug: props.slug.trim(),
            description: props.description.trim(),
            ownerId: props.ownerId,
            capacity: props.capacity,
            isPrivate: props.isPrivate ?? false,
            userIds: new Set<string>(),
            createdAt: new Date(),
            updatedAt: new Date(),
        });
    }

    get id() { return this.props.id; }
    get name() { return this.props.name; }
    get slug() { return this.props.slug; }
    get description() { return this.props.description; }
    get ownerId() { return this.props.ownerId; }
    get capacity() { return this.props.capacity; }
    get isPrivate() { return this.props.isPrivate; }
    get activeUsersCount() { return this.props.userIds.size; }
    get createdAt() { return this.props.createdAt; }
    get updatedAt() { return this.props.updatedAt; }

    public joinUser(userId: string): void {
        if (this.props.userIds.has(userId)) {
            throw new InvalidDomainError("User is already in the room");
        }

        if (this.props.userIds.size >= this.props.capacity) {
            throw new InvalidDomainError("Room is at full capacity");
        }

        this.props.userIds.add(userId);
    }

    public leaveUser(userId: string): void {
        this.props.userIds.delete(userId);
    }

    public hasUser(userId: string): boolean {
        return this.props.userIds.has(userId);
    }
}
