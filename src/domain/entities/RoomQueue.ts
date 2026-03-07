import { InvalidDomainError } from "../errors/InvalidDomainError";

export class RoomQueue {
    private djIds: string[];
    private maxCapacity: number;

    constructor(maxCapacity: number = 50, initialDjs: string[] = []) {
        this.maxCapacity = maxCapacity;
        this.djIds = [...initialDjs];
    }

    get queue(): string[] {
        return [...this.djIds];
    }

    get isFull(): boolean {
        return this.djIds.length >= this.maxCapacity;
    }

    get length(): number {
        return this.djIds.length;
    }

    public join(userId: string): void {
        if (this.djIds.includes(userId)) {
            throw new InvalidDomainError("User is already in the DJ queue");
        }

        if (this.isFull) {
            throw new InvalidDomainError("DJ queue is full");
        }

        this.djIds.push(userId);
    }

    public leave(userId: string): void {
        const i = this.djIds.indexOf(userId);
        if (i !== -1) {
            this.djIds.splice(i, 1);
        }
    }

    public rotateTime(): string | null {
        if (this.djIds.length === 0) return null;
        const currentDj = this.djIds.shift()!;
        this.djIds.push(currentDj); // Move current DJ to the end of the line
        return currentDj;
    }

    public peekCurrentDj(): string | null {
        if (this.djIds.length === 0) return null;
        return this.djIds[0] ?? null;
    }

    public moveUser(userId: string, newPosition: number): void {
        const idx = this.djIds.indexOf(userId);
        if (idx === -1) throw new InvalidDomainError("User is not in the queue");

        let targetPos = newPosition;
        if (targetPos < 0) targetPos = 0;
        if (targetPos >= this.djIds.length) targetPos = this.djIds.length - 1;

        this.djIds.splice(idx, 1);
        this.djIds.splice(targetPos, 0, userId);
    }
}
