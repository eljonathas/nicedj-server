import { Vote } from "../entities/Vote";

export class VoteSnapshot {
    private reactionVotes: Map<string, Vote> = new Map();
    private grabVotes: Map<string, { playlistId: string | null }> = new Map();

    addVote(vote: Vote): void {
        if (vote.type === "grab") {
            this.setGrab(vote.userId);
            return;
        }

        this.setReactionVote(vote);
    }

    removeVote(userId: string): void {
        this.reactionVotes.delete(userId);
        this.grabVotes.delete(userId);
    }

    setReactionVote(vote: Vote): void {
        if (vote.type === "grab") {
            throw new Error("Grab votes must be managed through setGrab");
        }

        this.reactionVotes.set(vote.userId, vote);
    }

    getReactionVote(userId: string): Vote | undefined {
        return this.reactionVotes.get(userId);
    }

    setGrab(userId: string, playlistId: string | null = null): void {
        this.grabVotes.set(userId, { playlistId });
    }

    clearGrab(userId: string): void {
        this.grabVotes.delete(userId);
    }

    hasGrab(userId: string): boolean {
        return this.grabVotes.has(userId);
    }

    getGrab(userId: string) {
        return this.grabVotes.get(userId);
    }

    get woots(): number {
        return [...this.reactionVotes.values()].filter((v) => v.type === "woot")
            .length;
    }

    get mehs(): number {
        return [...this.reactionVotes.values()].filter((v) => v.type === "meh")
            .length;
    }

    get grabs(): number {
        return this.grabVotes.size;
    }

    getWootUserIds(): string[] {
        return [...this.reactionVotes.values()]
            .filter((vote) => vote.type === "woot")
            .map((vote) => vote.userId);
    }

    getMehUserIds(): string[] {
        return [...this.reactionVotes.values()]
            .filter((vote) => vote.type === "meh")
            .map((vote) => vote.userId);
    }

    getGrabUserIds(): string[] {
        return [...this.grabVotes.keys()];
    }

    get totalVotes(): number {
        return this.reactionVotes.size + this.grabVotes.size;
    }

    getUserVote(userId: string): Vote | undefined {
        return this.reactionVotes.get(userId);
    }

    reset(): void {
        this.reactionVotes.clear();
        this.grabVotes.clear();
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
