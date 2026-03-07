export type PlatformRoleName = "none" | "developer" | "ambassador";

export function normalizePlatformRoleName(value: string | null | undefined): PlatformRoleName {
    const normalized = value?.trim().toLowerCase();

    if (normalized === "developer" || normalized === "ambassador") {
        return normalized;
    }

    return "none";
}
