export type BadgeTriggerCondition =
    | "fans_count"
    | "friends_count"
    | "minutes_played"
    | "tracks_played"
    | "woots_received"
    | "rooms_joined"
    | "messages_sent"
    | "hours_listened";

export interface BadgeTriggerDefinition {
    badgeId: string;
    condition: BadgeTriggerCondition;
    threshold: number;
}

export class BadgeTriggerEvaluator {
    private triggers: BadgeTriggerDefinition[] = [];

    register(trigger: BadgeTriggerDefinition): void {
        this.triggers.push(trigger);
    }

    registerAll(triggers: BadgeTriggerDefinition[]): void {
        this.triggers.push(...triggers);
    }

    evaluate(
        condition: BadgeTriggerCondition,
        currentValue: number,
        alreadyAwarded: Set<string>
    ): string[] {
        return this.triggers
            .filter((t) => t.condition === condition)
            .filter((t) => currentValue >= t.threshold)
            .filter((t) => !alreadyAwarded.has(t.badgeId))
            .map((t) => t.badgeId);
    }
}
