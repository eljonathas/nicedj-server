export class XpCooldownTracker {
    private lastXpGainTimestamps: Map<string, number> = new Map();
    private cooldownMs: number;

    constructor(cooldownMs: number = 60000) {
        this.cooldownMs = cooldownMs;
    }

    canGainXp(userId: string, now: number = Date.now()): boolean {
        const lastGain = this.lastXpGainTimestamps.get(userId);
        if (!lastGain) return true;
        return (now - lastGain) >= this.cooldownMs;
    }

    recordXpGain(userId: string, now: number = Date.now()): void {
        this.lastXpGainTimestamps.set(userId, now);
    }
}
