import { Track } from "../../domain/entities/Track";
import { InvalidDomainError } from "../../domain/errors/InvalidDomainError";
import { fileURLToPath } from "node:url";

type YouTubeVideoItem = {
  id?: string;
  snippet?: {
    title?: string;
    channelTitle?: string;
    thumbnails?: {
      default?: { url?: string };
      medium?: { url?: string };
      high?: { url?: string };
      standard?: { url?: string };
      maxres?: { url?: string };
    };
  };
  contentDetails?: {
    duration?: string;
  };
  status?: {
    privacyStatus?: string;
    uploadStatus?: string;
    embeddable?: boolean;
  };
};

type YouTubeVideoResponse = {
  items?: YouTubeVideoItem[];
  error?: {
    message?: string;
  };
};

type YouTubeSearchResponse = {
  items?: Array<{
    id?: {
      videoId?: string;
    };
    snippet?: {
      title?: string;
      channelTitle?: string;
      thumbnails?: {
        default?: { url?: string };
        medium?: { url?: string };
        high?: { url?: string };
      };
    };
  }>;
  error?: {
    message?: string;
  };
};

type SoundCloudTrackResponse = {
  kind?: string;
  id?: number;
  title?: string;
  duration?: number;
  artwork_url?: string | null;
  user?: {
    username?: string;
    avatar_url?: string | null;
  };
};

export interface IMediaResolver {
  resolveUrl(url: string): Promise<Track>;
}

export interface MediaSearchResult {
  sourceId: string;
  source: "youtube";
  title: string;
  artist: string;
  thumbnailUrl: string | null;
}

export class MediaResolverService implements IMediaResolver {
  private static readonly YOUTUBE_API_BASE_URL =
    "https://www.googleapis.com/youtube/v3";
  private static readonly WORKER_PATH = fileURLToPath(
    new URL("./fetchJsonWorker.ts", import.meta.url),
  );

  constructor(
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly requestTimeoutMs: number = Number(
      process.env.MEDIA_REQUEST_TIMEOUT_MS || 45000,
    ),
  ) {}

  async resolveUrl(url: string): Promise<Track> {
    const normalizedUrl = this.normalizeUrl(url);

    if (this.isYouTubeUrl(normalizedUrl)) {
      return this.resolveYoutube(normalizedUrl);
    }
    if (this.isSoundCloudUrl(normalizedUrl)) {
      return this.resolveSoundCloud(normalizedUrl);
    }
    throw new InvalidDomainError("Unsupported media URL");
  }

  async resolveYouTubeId(videoId: string): Promise<Track> {
    if (!videoId?.trim()) {
      throw new InvalidDomainError("Invalid YouTube video ID");
    }

    const tracks = await this.fetchYouTubeTracks([videoId.trim()]);
    const track = tracks[0];

    if (!track) {
      throw new InvalidDomainError("YouTube video not found or unavailable");
    }

    return track;
  }

  async searchYouTube(
    query: string,
    maxResults: number = 8,
  ): Promise<MediaSearchResult[]> {
    const normalizedQuery = query.trim();
    if (!normalizedQuery) {
      throw new InvalidDomainError("Search query is required");
    }

    if (this.isYouTubeUrl(normalizedQuery)) {
      const track = await this.resolveYoutube(
        this.normalizeUrl(normalizedQuery),
      );
      return [this.mapTrackToSearchResult(track)];
    }

    const payload = await this.fetchYouTubeApi<YouTubeSearchResponse>(
      "/search",
      {
        part: "snippet",
        q: normalizedQuery,
        type: "video",
        videoEmbeddable: "true",
        maxResults: String(this.clamp(maxResults, 1, 10)),
      },
    );

    return (payload.items || [])
      .map((item) => this.mapYouTubeSearchItem(item))
      .filter((item): item is MediaSearchResult => Boolean(item));
  }

  private async resolveYoutube(url: string): Promise<Track> {
    const videoId = this.extractYoutubeId(url);
    if (!videoId) throw new InvalidDomainError("Invalid YouTube URL");

    return this.resolveYouTubeId(videoId);
  }

  private async fetchYouTubeTracks(videoIds: string[]): Promise<Track[]> {
    if (videoIds.length === 0) {
      return [];
    }

    const payload = await this.fetchYouTubeApi<YouTubeVideoResponse>(
      "/videos",
      {
        id: videoIds.join(","),
        part: "snippet,contentDetails,status",
      },
    );

    return (payload.items || [])
      .map((item) => this.mapYouTubeItemToTrack(item))
      .filter((track): track is Track => Boolean(track));
  }

  private mapYouTubeItemToTrack(item: YouTubeVideoItem): Track | null {
    try {
      const videoId = item.id?.trim();

      if (!videoId) {
        return null;
      }

      if (
        item.status?.privacyStatus &&
        item.status.privacyStatus !== "public"
      ) {
        return null;
      }

      if (item.status?.embeddable === false) {
        return null;
      }

      const title = item.snippet?.title?.trim();
      const artist = item.snippet?.channelTitle?.trim();
      const durationMs = this.parseYouTubeDuration(
        item.contentDetails?.duration,
      );
      const thumbnailUrl =
        item.snippet?.thumbnails?.maxres?.url ||
        item.snippet?.thumbnails?.standard?.url ||
        item.snippet?.thumbnails?.high?.url ||
        item.snippet?.thumbnails?.medium?.url ||
        item.snippet?.thumbnails?.default?.url ||
        `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`;

      if (!title || !artist) {
        return null;
      }

      return Track.create({
        sourceId: videoId,
        source: "youtube",
        title,
        artist,
        durationMs,
        thumbnailUrl,
      });
    } catch {
      return null;
    }
  }

  private mapYouTubeSearchItem(
    item: NonNullable<YouTubeSearchResponse["items"]>[number],
  ): MediaSearchResult | null {
    const sourceId = item.id?.videoId?.trim() || null;
    const title = item.snippet?.title?.trim();
    const artist = item.snippet?.channelTitle?.trim();

    if (!this.isValidYouTubeId(sourceId) || !title || !artist) {
      return null;
    }

    const thumbnailUrl =
      item.snippet?.thumbnails?.high?.url ||
      item.snippet?.thumbnails?.medium?.url ||
      item.snippet?.thumbnails?.default?.url ||
      `https://img.youtube.com/vi/${sourceId}/hqdefault.jpg`;

    return {
      sourceId,
      source: "youtube",
      title,
      artist,
      thumbnailUrl,
    };
  }

  private mapTrackToSearchResult(track: Track): MediaSearchResult {
    return {
      sourceId: track.sourceId,
      source: "youtube",
      title: track.title,
      artist: track.artist,
      thumbnailUrl: track.thumbnailUrl || null,
    };
  }

  private async resolveSoundCloud(url: string): Promise<Track> {
    const clientId = this.requireApiKey("SOUNDCLOUD_CLIENT_ID", "SoundCloud");

    const endpoint = new URL("https://api.soundcloud.com/resolve");
    endpoint.searchParams.set("url", url);
    endpoint.searchParams.set("client_id", clientId);

    const payload = await this.fetchJson<SoundCloudTrackResponse>(
      endpoint.toString(),
      "SoundCloud",
    );

    if (
      payload.kind !== "track" ||
      !payload.id ||
      !payload.title?.trim() ||
      !payload.duration
    ) {
      throw new InvalidDomainError("SoundCloud track not found or unavailable");
    }

    return Track.create({
      sourceId: String(payload.id),
      source: "soundcloud",
      title: payload.title.trim(),
      artist: payload.user?.username?.trim() || "SoundCloud",
      durationMs: payload.duration,
      thumbnailUrl: payload.artwork_url || payload.user?.avatar_url || "",
    });
  }

  private requireApiKey(envKey: string, providerName: string): string {
    const apiKey = process.env[envKey];

    if (!apiKey?.trim()) {
      throw new InvalidDomainError(
        `${envKey} is required to use ${providerName} media`,
      );
    }

    return apiKey.trim();
  }

  private async fetchYouTubeApi<T>(
    path: string,
    params: Record<string, string>,
  ): Promise<T> {
    const apiKey = this.requireApiKey("YOUTUBE_API_KEY", "YouTube");
    const endpoint = new URL(
      `${MediaResolverService.YOUTUBE_API_BASE_URL}${path}`,
    );
    endpoint.searchParams.set("key", apiKey);

    Object.entries(params).forEach(([key, value]) => {
      endpoint.searchParams.set(key, value);
    });

    return this.fetchJson<T>(endpoint.toString(), "YouTube");
  }

  private async fetchJson<T>(url: string, providerName: string): Promise<T> {
    if (this.shouldUseWorkerTransport()) {
      return this.fetchJsonViaWorker<T>(url, providerName);
    }

    let lastError: unknown = null;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const controller = new AbortController();
      const timeoutHandle = setTimeout(
        () => controller.abort(),
        this.requestTimeoutMs,
      );

      try {
        const response = await this.fetchImpl(url, {
          signal: controller.signal,
          headers: {
            Accept: "application/json",
          },
        });

        clearTimeout(timeoutHandle);

        if (!response.ok) {
          let details = "";

          try {
            const body = (await response.json()) as {
              error?: { message?: string };
            };
            details = body.error?.message || "";
          } catch {
            details = "";
          }

          throw new InvalidDomainError(
            `${providerName} API request failed${details ? `: ${details}` : ""}`,
          );
        }

        return (await response.json()) as T;
      } catch (error: any) {
        clearTimeout(timeoutHandle);
        lastError = error;

        if (error instanceof InvalidDomainError) {
          throw error;
        }

        const isAbortError = error?.name === "AbortError";
        const isFinalAttempt = attempt === 1;

        if (isAbortError && isFinalAttempt) {
          throw new InvalidDomainError(
            `${providerName} API timed out after ${this.requestTimeoutMs}ms`,
          );
        }

        if (isFinalAttempt) {
          throw new InvalidDomainError(`Could not reach ${providerName} API`);
        }
      }
    }

    throw new InvalidDomainError(
      lastError instanceof Error
        ? lastError.message
        : `Could not reach ${providerName} API`,
    );
  }

  private shouldUseWorkerTransport() {
    const transport = (
      process.env.MEDIA_FETCH_TRANSPORT || "worker"
    ).toLowerCase();
    return transport === "worker" && this.fetchImpl === fetch;
  }

  private async fetchJsonViaWorker<T>(
    url: string,
    providerName: string,
  ): Promise<T> {
    const worker = Bun.spawn(
      [
        process.execPath,
        MediaResolverService.WORKER_PATH,
        url,
        String(this.requestTimeoutMs),
      ],
      {
        stdout: "pipe",
        stderr: "pipe",
      },
    );

    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(worker.stdout).text(),
      new Response(worker.stderr).text(),
      worker.exited,
    ]);

    if (exitCode !== 0) {
      if (stderr.startsWith("TIMEOUT:")) {
        throw new InvalidDomainError(
          `${providerName} API timed out after ${this.requestTimeoutMs}ms`,
        );
      }

      throw new InvalidDomainError(`Could not reach ${providerName} API`);
    }

    const payload = JSON.parse(stdout) as {
      status: number;
      bodyText: string;
    };

    if (payload.status < 200 || payload.status >= 300) {
      let details = "";

      try {
        const body = JSON.parse(payload.bodyText) as {
          error?: { message?: string };
        };
        details = body.error?.message || "";
      } catch {
        details = "";
      }

      throw new InvalidDomainError(
        `${providerName} API request failed${details ? `: ${details}` : ""}`,
      );
    }

    return JSON.parse(payload.bodyText) as T;
  }

  private parseYouTubeDuration(duration: string | undefined): number {
    if (!duration) {
      throw new InvalidDomainError("YouTube duration is unavailable");
    }

    const match = duration.match(/^P(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)$/);
    if (!match) {
      throw new InvalidDomainError("Unsupported YouTube duration format");
    }

    const hours = Number(match[1] || 0);
    const minutes = Number(match[2] || 0);
    const seconds = Number(match[3] || 0);
    const durationMs = (hours * 60 * 60 + minutes * 60 + seconds) * 1000;

    if (durationMs <= 0) {
      throw new InvalidDomainError(
        "Live streams or zero-duration videos are not supported",
      );
    }

    return durationMs;
  }

  private extractYoutubeId(url: string): string | null {
    try {
      const parsedUrl = new URL(this.normalizeUrl(url));
      const hostname = parsedUrl.hostname.toLowerCase().replace(/^www\./, "");
      const pathname = parsedUrl.pathname.replace(/\/+$/, "");

      let videoId =
        parsedUrl.searchParams.get("v") ||
        parsedUrl.searchParams.get("vi") ||
        null;

      if (!videoId && hostname === "youtu.be") {
        videoId = pathname.split("/").filter(Boolean)[0] ?? null;
      }

      if (!videoId && hostname.endsWith("youtube.com")) {
        const segments = pathname.split("/").filter(Boolean);
        const scopedPrefix = segments[0];

        if (
          scopedPrefix === "shorts" ||
          scopedPrefix === "embed" ||
          scopedPrefix === "live" ||
          scopedPrefix === "v"
        ) {
          videoId = segments[1] ?? null;
        }
      }

      return this.isValidYouTubeId(videoId) ? videoId : null;
    } catch {
      return null;
    }
  }

  private normalizeUrl(value: string): string {
    const trimmed = value.trim();

    if (!trimmed) {
      return trimmed;
    }

    if (/^[a-z][a-z\d+\-.]*:\/\//i.test(trimmed)) {
      return trimmed;
    }

    return `https://${trimmed}`;
  }

  private isYouTubeUrl(value: string): boolean {
    try {
      const hostname = new URL(value).hostname
        .toLowerCase()
        .replace(/^www\./, "");
      return (
        hostname === "youtu.be" ||
        hostname === "youtube.com" ||
        hostname.endsWith(".youtube.com")
      );
    } catch {
      return false;
    }
  }

  private isSoundCloudUrl(value: string): boolean {
    try {
      const hostname = new URL(value).hostname
        .toLowerCase()
        .replace(/^www\./, "");
      return (
        hostname === "soundcloud.com" || hostname.endsWith(".soundcloud.com")
      );
    } catch {
      return false;
    }
  }

  private isValidYouTubeId(videoId: string | null): videoId is string {
    return Boolean(videoId && /^[A-Za-z0-9_-]{11}$/.test(videoId));
  }

  private clamp(value: number, min: number, max: number) {
    return Math.min(max, Math.max(min, value));
  }
}
