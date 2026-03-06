export type TransactionType = "purchase" | "earn" | "refund";

export class Transaction {
    constructor(
        public readonly id: string,
        public readonly idempotencyKey: string,
        public readonly userId: string,
        public readonly type: TransactionType,
        public readonly amount: number,
        public readonly storeItemId: string | null,
        public readonly description: string,
        public readonly createdAt: Date = new Date()
    ) { }

    static createPurchase(props: {
        idempotencyKey: string;
        userId: string;
        amount: number;
        storeItemId: string;
    }): Transaction {
        return new Transaction(
            crypto.randomUUID(),
            props.idempotencyKey,
            props.userId,
            "purchase",
            props.amount,
            props.storeItemId,
            `Purchase of item ${props.storeItemId}`
        );
    }

    static createEarning(props: {
        userId: string;
        amount: number;
        description: string;
    }): Transaction {
        return new Transaction(
            crypto.randomUUID(),
            `earn-${Date.now()}-${Math.random()}`,
            props.userId,
            "earn",
            props.amount,
            null,
            props.description
        );
    }
}
