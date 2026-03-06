import { describe, it, expect } from "bun:test";
import { AuditLog } from "./AuditLog";

describe("AuditLog", () => {
    it("should create an audit log entry", () => {
        const log = AuditLog.create({
            roomId: "r1",
            actorId: "mod1",
            action: "ban_user",
            targetId: "user1",
            details: { reason: "Spam", durationMs: 3600000 },
        });

        expect(log.id).toBeDefined();
        expect(log.action).toBe("ban_user");
        expect(log.details.reason).toBe("Spam");
    });
});
