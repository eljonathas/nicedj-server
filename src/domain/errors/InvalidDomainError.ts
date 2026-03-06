export class InvalidDomainError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "InvalidDomainError";
    }
}
