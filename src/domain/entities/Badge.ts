import { InvalidDomainError } from "../errors/InvalidDomainError";

export class Badge {
    constructor(
        public readonly id: string,
        public readonly name: string,
        public readonly description: string,
        public readonly imageUrl: string,
        public readonly triggerCondition: string,
        public readonly triggerThreshold: number
    ) { }

    static create(props: {
        name: string;
        description: string;
        imageUrl: string;
        triggerCondition: string;
        triggerThreshold: number;
    }): Badge {
        if (props.name.trim() === "") throw new InvalidDomainError("Badge name cannot be empty");
        if (props.triggerThreshold <= 0) throw new InvalidDomainError("Trigger threshold must be positive");

        return new Badge(
            crypto.randomUUID(),
            props.name.trim(),
            props.description,
            props.imageUrl,
            props.triggerCondition,
            props.triggerThreshold
        );
    }
}
