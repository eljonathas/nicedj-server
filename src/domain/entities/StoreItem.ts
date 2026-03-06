import { InvalidDomainError } from "../errors/InvalidDomainError";

export type StoreItemType = "avatar" | "cosmetic" | "badge_frame";

export class StoreItem {
    constructor(
        public readonly id: string,
        public readonly name: string,
        public readonly type: StoreItemType,
        public readonly price: number,
        public readonly imageUrl: string,
        public readonly isAvailable: boolean = true
    ) { }

    static create(props: {
        name: string;
        type: StoreItemType;
        price: number;
        imageUrl: string;
    }): StoreItem {
        if (props.price < 0) throw new InvalidDomainError("Price cannot be negative");
        if (props.name.trim() === "") throw new InvalidDomainError("Item name cannot be empty");
        return new StoreItem(crypto.randomUUID(), props.name, props.type, props.price, props.imageUrl);
    }
}
