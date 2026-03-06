import { InvalidDomainError } from "../errors/InvalidDomainError";

export class Wallet {
    constructor(
        public readonly userId: string,
        private _balance: number = 0
    ) {
        if (_balance < 0) throw new InvalidDomainError("Wallet balance cannot be negative");
    }

    get balance(): number { return this._balance; }

    credit(amount: number): void {
        if (amount <= 0) throw new InvalidDomainError("Credit amount must be positive");
        this._balance += amount;
    }

    debit(amount: number): void {
        if (amount <= 0) throw new InvalidDomainError("Debit amount must be positive");
        if (amount > this._balance) throw new InvalidDomainError("Insufficient balance");
        this._balance -= amount;
    }
}
