import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { ApplicationError } from "../../application/errors/ApplicationError";
import type {
    SpotifyPlaylistGateway,
    SpotifyPlaylistSnapshot,
    SpotifyPlaylistTrack,
} from "../../application/ports/SpotifyPlaylistGateway";
import { InvalidDomainError } from "../../domain/errors/InvalidDomainError";
import { logger } from "../observability/logger";

const SPOTIFY_ACCOUNTS_URL = "https://accounts.spotify.com/api/token";
const SPOTIFY_API_BASE_URL = "https://api.spotify.com/v1";
const DEFAULT_TIMEOUT_MS = 15000;
const SPOTIFY_PLAYLIST_ID_PATTERN = /^[A-Za-z0-9]{22}$/;
const DEFAULT_SPOTIFY_MARKETS = ["BR", "US"];

type SpotifyTokenResponse = {
    access_token?: string;
    token_type?: string;
    expires_in?: number;
};

type SpotifyPlaylistMetadataResponse = {
    id?: string;
    name?: string;
    tracks?: {
        total?: number;
    };
};

type SpotifyPlaylistTrackPageResponse = {
    items?: Array<{
        track?: {
            id?: string | null;
            name?: string;
            duration_ms?: number;
            is_local?: boolean;
            type?: string;
            artists?: Array<{ name?: string }>;
        } | null;
    }>;
    next?: string | null;
};

type SpotifyPlaylistTrackPageItem =
    NonNullable<SpotifyPlaylistTrackPageResponse["items"]>[number];

type AccessTokenCache = {
    token: string;
    expiresAt: number;
};

type SpotifyGatewayLogContext = {
    jobId?: string;
    spotifyPlaylistId?: string;
    resource: string;
    market?: string;
};

class SpotifyApiResponseError extends Error {
    constructor(
        message: string,
        readonly status: number,
        readonly resource: string,
        readonly market?: string,
    ) {
        super(message);
        this.name = "SpotifyApiResponseError";
    }
}

function parseSpotifyPlaylistId(input: string) {
    const trimmed = input.trim();
    if (!trimmed) {
        return null;
    }

    if (SPOTIFY_PLAYLIST_ID_PATTERN.test(trimmed)) {
        return trimmed;
    }

    if (trimmed.startsWith("spotify:playlist:")) {
        const playlistId = trimmed.slice("spotify:playlist:".length).trim();
        return SPOTIFY_PLAYLIST_ID_PATTERN.test(playlistId) ? playlistId : null;
    }

    try {
        const url = new URL(
            /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`,
        );
        const hostname = url.hostname.toLowerCase().replace(/^www\./, "");
        if (hostname !== "open.spotify.com") {
            return null;
        }

        const segments = url.pathname.split("/").filter(Boolean);
        if (segments[0] !== "playlist" || !segments[1]) {
            return null;
        }

        return SPOTIFY_PLAYLIST_ID_PATTERN.test(segments[1])
            ? segments[1]
            : null;
    } catch {
        return null;
    }
}

function buildFingerprint(track: SpotifyPlaylistTrack) {
    return createHash("sha256")
        .update(`${track.title}\n${track.artists.join(",")}\n${track.durationMs}`)
        .digest("hex");
}

export class SpotifyPlaylistGatewayService implements SpotifyPlaylistGateway {
    private accessTokenCache: AccessTokenCache | null = null;
    private readonly logger = logger.child({
        component: "spotify_gateway",
    });

    constructor(
        private readonly fetchImpl: typeof fetch = fetch,
        private readonly requestTimeoutMs = DEFAULT_TIMEOUT_MS,
    ) {}

    async fetchPlaylist(input: {
        url: string;
        maxTracks: number;
        jobId?: string;
    }): Promise<SpotifyPlaylistSnapshot> {
        const playlistId = parseSpotifyPlaylistId(input.url);
        if (!playlistId) {
            this.logger.warn("spotify.gateway.invalid_playlist_url", {
                jobId: input.jobId || null,
                sourceUrl: input.url,
            });
            throw new ApplicationError("URL de playlist do Spotify inválida");
        }

        const markets = this.getConfiguredMarkets();
        let lastResponseError: SpotifyApiResponseError | null = null;

        for (const market of markets) {
            try {
                return await this.fetchPlaylistForMarket(
                    playlistId,
                    input.maxTracks,
                    input.jobId,
                    market,
                );
            } catch (error) {
                if (error instanceof SpotifyApiResponseError) {
                    lastResponseError = error;
                    this.logger.warn("spotify.gateway.market_attempt_failed", {
                        jobId: input.jobId || null,
                        spotifyPlaylistId: playlistId,
                        market,
                        resource: error.resource,
                        status: error.status,
                    });
                    continue;
                }

                throw error;
            }
        }

        if (lastResponseError?.resource === "playlist_items") {
            throw new InvalidDomainError(
                "O Spotify não disponibilizou as faixas dessa playlist via API",
            );
        }

        throw new InvalidDomainError(
            "Playlist do Spotify não encontrada ou indisponível nos mercados configurados",
        );
    }

    private async fetchPlaylistForMarket(
        playlistId: string,
        maxTracks: number,
        jobId: string | undefined,
        market: string,
    ): Promise<SpotifyPlaylistSnapshot> {
        const metadataContext = {
            jobId,
            spotifyPlaylistId: playlistId,
            resource: "playlist_metadata",
            market,
        } satisfies SpotifyGatewayLogContext;
        const metadata = await this.fetchSpotifyJson<SpotifyPlaylistMetadataResponse>(
            this.buildSpotifyUrl(`/playlists/${playlistId}`, {
                fields: "id,name,tracks(total)",
                market,
            }),
            metadataContext,
        );

        const name = metadata.name?.trim();
        if (!metadata.id || !name) {
            throw new InvalidDomainError(
                "Playlist do Spotify não encontrada ou indisponível",
            );
        }

        const tracks: SpotifyPlaylistTrack[] = [];
        const seenFingerprints = new Set<string>();
        let nextUrl: string | null = this.buildSpotifyUrl(
            `/playlists/${playlistId}/items`,
            {
                limit: "100",
                offset: "0",
                fields:
                    "items(track(id,name,duration_ms,is_local,type,artists(name))),next",
                market,
            },
        );
        const trackContext = {
            jobId,
            spotifyPlaylistId: playlistId,
            resource: "playlist_items",
            market,
        } satisfies SpotifyGatewayLogContext;

        while (nextUrl && tracks.length < maxTracks) {
            const page: SpotifyPlaylistTrackPageResponse =
                await this.fetchSpotifyJson<SpotifyPlaylistTrackPageResponse>(
                    nextUrl,
                    trackContext,
                );

            const normalizedTracks = (page.items || [])
                .flatMap((item: SpotifyPlaylistTrackPageItem) =>
                    this.normalizeTrack(item?.track),
                )
                .filter(Boolean);

            for (const track of normalizedTracks) {
                const fingerprint = buildFingerprint(track);
                if (seenFingerprints.has(fingerprint)) {
                    continue;
                }

                seenFingerprints.add(fingerprint);
                tracks.push(track);

                if (tracks.length >= maxTracks) {
                    break;
                }
            }

            nextUrl = page.next || null;
        }

        if (tracks.length === 0) {
            throw new InvalidDomainError(
                "A playlist do Spotify não possui faixas compatíveis para importar",
            );
        }

        return {
            id: metadata.id,
            name,
            totalTracks: Number(metadata.tracks?.total || tracks.length),
            tracks,
        };
    }

    private getConfiguredMarkets() {
        const rawMarkets =
            process.env.SPOTIFY_MARKETS || process.env.SPOTIFY_MARKET || "";
        const configured = rawMarkets
            .split(",")
            .map((market) => market.trim().toUpperCase())
            .filter((market) => /^[A-Z]{2}$/.test(market));

        return [...new Set(configured.length > 0 ? configured : DEFAULT_SPOTIFY_MARKETS)];
    }

    private buildSpotifyUrl(
        path: string,
        searchParams: Record<string, string>,
    ) {
        const url = new URL(`${SPOTIFY_API_BASE_URL}${path}`);
        for (const [key, value] of Object.entries(searchParams)) {
            url.searchParams.set(key, value);
        }
        return url.toString();
    }

    private normalizeTrack(
        track: SpotifyPlaylistTrackPageItem["track"],
    ) {
        if (
            !track ||
            track.is_local ||
            track.type !== "track" ||
            !track.name?.trim() ||
            !track.duration_ms ||
            track.duration_ms <= 0
        ) {
            return [];
        }

        const artists = (track.artists || [])
            .map((artist: { name?: string }) => artist.name?.trim() || "")
            .filter((artist: string) => artist.length > 0);

        if (artists.length === 0) {
            return [];
        }

        return [
            {
                id: track.id?.trim() || null,
                title: track.name.trim(),
                artists,
                durationMs: track.duration_ms,
            } satisfies SpotifyPlaylistTrack,
        ];
    }

    private async fetchSpotifyJson<T>(
        url: string,
        logContext: SpotifyGatewayLogContext,
    ) {
        const accessToken = await this.getAccessToken(logContext);
        const response = await this.fetchWithTimeout(
            url,
            {
                headers: {
                    Authorization: `Bearer ${accessToken}`,
                    Accept: "application/json",
                },
            },
            logContext,
        );

        if (!response.ok) {
            if (response.status === 401) {
                this.accessTokenCache = null;
            }

            this.logger.warn("spotify.gateway.request_failed", {
                ...logContext,
                endpoint: new URL(url).pathname,
                status: response.status,
            });

            if (
                response.status === 401 ||
                response.status === 403 ||
                response.status === 404
            ) {
                throw new SpotifyApiResponseError(
                    "Spotify playlist resource unavailable",
                    response.status,
                    logContext.resource,
                    logContext.market,
                );
            }

            throw new InvalidDomainError("Não foi possível consultar a API do Spotify");
        }

        return (await response.json()) as T;
    }

    private async getAccessToken(logContext: SpotifyGatewayLogContext) {
        const now = Date.now();
        if (
            this.accessTokenCache &&
            this.accessTokenCache.expiresAt - 15_000 > now
        ) {
            return this.accessTokenCache.token;
        }

        const clientId = process.env.SPOTIFY_CLIENT_ID?.trim();
        const clientSecret = process.env.SPOTIFY_CLIENT_SECRET?.trim();

        if (!clientId || !clientSecret) {
            this.logger.error("spotify.gateway.misconfigured", {
                ...logContext,
                hasClientId: Boolean(clientId),
                hasClientSecret: Boolean(clientSecret),
            });
            throw new Error(
                "SPOTIFY_CLIENT_ID e SPOTIFY_CLIENT_SECRET são obrigatórios para importar playlists do Spotify",
            );
        }

        const authHeader = Buffer.from(`${clientId}:${clientSecret}`).toString(
            "base64",
        );
        const response = await this.fetchWithTimeout(
            SPOTIFY_ACCOUNTS_URL,
            {
                method: "POST",
                headers: {
                    Authorization: `Basic ${authHeader}`,
                    "Content-Type": "application/x-www-form-urlencoded",
                    Accept: "application/json",
                },
                body: "grant_type=client_credentials",
            },
            {
                ...logContext,
                resource: "token",
            },
        );

        if (!response.ok) {
            this.logger.error("spotify.gateway.auth_failed", {
                ...logContext,
                resource: "token",
                status: response.status,
            });
            throw new InvalidDomainError(
                "Não foi possível autenticar na API do Spotify",
            );
        }

        const payload = (await response.json()) as SpotifyTokenResponse;
        const accessToken = payload.access_token?.trim();
        const expiresIn = Number(payload.expires_in || 0);
        if (!accessToken || !expiresIn) {
            this.logger.error("spotify.gateway.auth_invalid_payload", {
                ...logContext,
                resource: "token",
            });
            throw new InvalidDomainError(
                "Não foi possível autenticar na API do Spotify",
            );
        }

        this.accessTokenCache = {
            token: accessToken,
            expiresAt: Date.now() + expiresIn * 1000,
        };

        return accessToken;
    }

    private async fetchWithTimeout(
        url: string,
        init: RequestInit,
        logContext: SpotifyGatewayLogContext,
    ): Promise<Response> {
        const controller = new AbortController();
        const timeoutHandle = setTimeout(
            () => controller.abort(),
            this.requestTimeoutMs,
        );

        try {
            return await this.fetchImpl(url, {
                ...init,
                signal: controller.signal,
            });
        } catch (error: any) {
            if (error?.name === "AbortError") {
                this.logger.error("spotify.gateway.timeout", {
                    ...logContext,
                    endpoint: new URL(url).pathname,
                    timeoutMs: this.requestTimeoutMs,
                });
                throw new InvalidDomainError(
                    `Spotify API timed out after ${this.requestTimeoutMs}ms`,
                );
            }

            this.logger.error("spotify.gateway.network_error", {
                ...logContext,
                endpoint: new URL(url).pathname,
                error,
            });
            throw new InvalidDomainError("Could not reach Spotify API");
        } finally {
            clearTimeout(timeoutHandle);
        }
    }
}
