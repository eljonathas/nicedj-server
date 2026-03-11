export const ALLOWED_ORIGINS = [
    "https://nicedj.jonathas.link",
    "https://www.nicedj.jonathas.link",
    "http://localhost:3000",
];

export function isAllowedOrigin(origin: string | null | undefined) {
    if (!origin) {
        return false;
    }

    return ALLOWED_ORIGINS.includes(origin);
}

