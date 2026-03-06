export class UserBadge {
    constructor(
        public readonly userId: string,
        public readonly badgeId: string,
        public readonly awardedAt: Date = new Date()
    ) { }
}
