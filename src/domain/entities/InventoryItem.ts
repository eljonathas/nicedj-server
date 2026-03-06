export class InventoryItem {
    constructor(
        public readonly id: string,
        public readonly userId: string,
        public readonly storeItemId: string,
        public readonly equippedAt: Date | null = null,
        public readonly purchasedAt: Date = new Date()
    ) { }

    get isEquipped(): boolean { return this.equippedAt !== null; }
}
