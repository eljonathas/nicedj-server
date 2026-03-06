import { Vote } from "../entities/Vote";

export class VoteSnapshot {
    private votes: Map<string, Vote> = new Map();

    addVote(vote: Vote): void {
        this.votes.set(vote.userId, vote);
    }

    removeVote(userId: string): void {
        this.votes.delete(userId);
    }

    get woots(): number {
        return [...this.votes.values()].filter((v) => v.type === "woot").length;
    }

    get mehs(): number {
        return [...this.votes.values()].filter((v) => v.type === "meh").length;
    }

    get grabs(): number {
        return [...this.votes.values()].filter((v) => v.type === "grab").length;
    }

    getWootUserIds(): string[] {
        return [...this.votes.values()]
            .filter((vote) => vote.type === "woot")
            .map((vote) => vote.userId);
    }

    get totalVotes(): number {
        return this.votes.size;
    }

    getUserVote(userId: string): Vote | undefined {
        return this.votes.get(userId);
    }

    reset(): void {
        this.votes.clear();
    }

    toJSON() {
        return {
            woots: this.woots,
            mehs: this.mehs,
            grabs: this.grabs,
            wootUserIds: this.getWootUserIds(),
        };
    }
}
