import { InvalidDomainError } from "../errors/InvalidDomainError";

export const DEFAULT_AVATAR_ID = "base01";

export interface UserProps {
    id: string;
    username: string;
    email: string;
    passwordHash: string;
    avatar: string | null;
    platformRole: string | null;
    level: number;
    xp: number;
    createdAt: Date;
    updatedAt: Date;
}

export interface CreateUserProps {
    username: string;
    email: string;
    password: string;
    avatar?: string;
    platformRole?: string | null;
}

export class User {
    private props: UserProps;

    constructor(props: UserProps) {
        this.props = props;
    }

    static async create(props: CreateUserProps): Promise<User> {
        if (props.username.length < 3) {
            throw new InvalidDomainError("Username must be at least 3 characters long");
        }

        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(props.email)) {
            throw new InvalidDomainError("Invalid email format");
        }

        if (props.password.length < 6) {
            throw new InvalidDomainError("Password must be at least 6 characters long");
        }

        const passwordHash = await Bun.password.hash(props.password, { algorithm: "bcrypt", cost: 10 });

        return new User({
            id: crypto.randomUUID(),
            username: props.username,
            email: props.email,
            passwordHash,
            avatar: props.avatar || DEFAULT_AVATAR_ID,
            platformRole: props.platformRole ?? null,
            level: 1,
            xp: 0,
            createdAt: new Date(),
            updatedAt: new Date(),
        });
    }

    async verifyPassword(plainPassword: string): Promise<boolean> {
        return Bun.password.verify(plainPassword, this.props.passwordHash);
    }

    get id() { return this.props.id; }
    get username() { return this.props.username; }
    get email() { return this.props.email; }
    get passwordHash() { return this.props.passwordHash; }
    get avatar() { return this.props.avatar; }
    get platformRole() { return this.props.platformRole; }
    get level() { return this.props.level; }
    get xp() { return this.props.xp; }
    get createdAt() { return this.props.createdAt; }
    get updatedAt() { return this.props.updatedAt; }

    public addXp(amount: number): void {
        if (amount < 0) return;
        this.props.xp += amount;
        this.calculateLevel();
    }

    private calculateLevel(): void {
        const requiredXpPerLevel = 100;
        this.props.level = Math.floor(this.props.xp / requiredXpPerLevel) + 1;
    }
}
