import { AuthSessionService } from "../../application/services/AuthSessionService";
import { RedisAuthSessionRepository } from "../repositories/RedisAuthSessionRepository";

let testOverride: AuthSessionService | null = null;
let defaultAuthSessionService: AuthSessionService | null = null;

export function getAuthSessionService() {
    if (testOverride) {
        return testOverride;
    }

    if (!defaultAuthSessionService) {
        defaultAuthSessionService = new AuthSessionService(
            new RedisAuthSessionRepository(),
        );
    }

    return defaultAuthSessionService;
}

export function setAuthSessionServiceForTests(
    authSessionService: AuthSessionService | null,
) {
    testOverride = authSessionService;
}
