import { beforeEach, describe, expect, it } from "bun:test";
import { InvalidDomainError } from "../../domain/errors/InvalidDomainError";
import { MediaResolverService } from "./MediaResolverService";

describe("MediaResolverService", () => {
  beforeEach(() => {
    process.env.YOUTUBE_API_KEY = "test-youtube-key";
    process.env.SOUNDCLOUD_CLIENT_ID = "test-soundcloud-key";
  });

  it("should resolve a valid YouTube URL", async () => {
    const resolver = new MediaResolverService(
      mockFetch([
        {
          items: [
            {
              id: "dQw4w9WgXcQ",
              snippet: {
                title: "Never Gonna Give You Up",
                channelTitle: "Rick Astley",
                thumbnails: {
                  high: { url: "https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg" },
                },
              },
              contentDetails: {
                duration: "PT3M33S",
              },
              status: {
                privacyStatus: "public",
                embeddable: true,
              },
            },
          ],
        },
      ]),
    );

    const track = await resolver.resolveUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ");

    expect(track.sourceId).toBe("dQw4w9WgXcQ");
    expect(track.source).toBe("youtube");
    expect(track.title).toBe("Never Gonna Give You Up");
    expect(track.artist).toBe("Rick Astley");
    expect(track.durationMs).toBe(213000);
  });

  it("should resolve a YouTube Shorts URL", async () => {
    const resolver = new MediaResolverService(
      mockFetch([
        {
          items: [
            {
              id: "dQw4w9WgXcQ",
              snippet: {
                title: "Never Gonna Give You Up",
                channelTitle: "Rick Astley",
              },
              contentDetails: {
                duration: "PT3M33S",
              },
              status: {
                privacyStatus: "public",
                embeddable: true,
              },
            },
          ],
        },
      ]),
    );

    const track = await resolver.resolveUrl("https://www.youtube.com/shorts/dQw4w9WgXcQ?feature=share");

    expect(track.sourceId).toBe("dQw4w9WgXcQ");
  });

  it("should resolve a YouTube Music URL", async () => {
    const resolver = new MediaResolverService(
      mockFetch([
        {
          items: [
            {
              id: "dQw4w9WgXcQ",
              snippet: {
                title: "Never Gonna Give You Up",
                channelTitle: "Rick Astley",
              },
              contentDetails: {
                duration: "PT3M33S",
              },
              status: {
                privacyStatus: "public",
                embeddable: true,
              },
            },
          ],
        },
      ]),
    );

    const track = await resolver.resolveUrl("music.youtube.com/watch?v=dQw4w9WgXcQ&si=abc123");

    expect(track.sourceId).toBe("dQw4w9WgXcQ");
  });

  it("should search YouTube videos", async () => {
    const resolver = new MediaResolverService(
      mockFetch([
        {
          items: [
            {
              id: { videoId: "abc123def45" },
              snippet: {
                title: "Track One",
                channelTitle: "Channel One",
                thumbnails: {
                  high: { url: "https://img.youtube.com/vi/abc123def45/hqdefault.jpg" },
                },
              },
            },
            {
              id: { videoId: "xyz987uvw65" },
              snippet: {
                title: "Track Two",
                channelTitle: "Channel Two",
                thumbnails: {
                  high: { url: "https://img.youtube.com/vi/xyz987uvw65/hqdefault.jpg" },
                },
              },
            },
          ],
        },
      ]),
    );

    const results = await resolver.searchYouTube("house mix");

    expect(results).toHaveLength(2);
    expect(results[0]?.title).toBe("Track One");
    expect(results[1]?.title).toBe("Track Two");
  });

  it("should resolve a pasted YouTube URL through search", async () => {
    const resolver = new MediaResolverService(
      mockFetch([
        {
          items: [
            {
              id: "dQw4w9WgXcQ",
              snippet: {
                title: "Never Gonna Give You Up",
                channelTitle: "Rick Astley",
              },
              contentDetails: { duration: "PT3M33S" },
              status: { privacyStatus: "public", embeddable: true },
            },
          ],
        },
      ]),
    );

    const results = await resolver.searchYouTube("https://youtu.be/dQw4w9WgXcQ");

    expect(results).toHaveLength(1);
    expect(results[0]?.sourceId).toBe("dQw4w9WgXcQ");
  });

  it("should resolve a valid SoundCloud URL", async () => {
    const resolver = new MediaResolverService(
      mockFetch([
        {
          kind: "track",
          id: 123456,
          title: "Epic Song",
          duration: 180000,
          artwork_url: "https://soundcloud.com/artwork.jpg",
          user: {
            username: "Artist",
          },
        },
      ]),
    );

    const track = await resolver.resolveUrl("https://soundcloud.com/artist/epic-song");

    expect(track.sourceId).toBe("123456");
    expect(track.source).toBe("soundcloud");
    expect(track.artist).toBe("Artist");
  });

  it("should throw error on unknown URL", async () => {
    const resolver = new MediaResolverService(mockFetch([]));
    await expect(resolver.resolveUrl("https://spotify.com/track/123")).rejects.toThrow(InvalidDomainError);
  });

  it("should throw error on invalid YouTube format", async () => {
    const resolver = new MediaResolverService(mockFetch([]));
    await expect(resolver.resolveUrl("https://youtube.com/invalid")).rejects.toThrow(InvalidDomainError);
  });

  it("should require a YouTube API key", async () => {
    delete process.env.YOUTUBE_API_KEY;

    const resolver = new MediaResolverService(mockFetch([]));
    await expect(resolver.resolveUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).rejects.toThrow(
      "YOUTUBE_API_KEY is required",
    );
  });

  it("should surface timeout errors from provider APIs", async () => {
    const resolver = new MediaResolverService(
      ((_: string | URL | Request, init?: RequestInit | BunFetchRequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
          });
        })) as unknown as typeof fetch,
      5,
    );

    await expect(resolver.resolveYouTubeId("dQw4w9WgXcQ")).rejects.toThrow("timed out");
  });

  it("should make a single YouTube API request for video resolution", async () => {
    let index = 0;
    const resolver = new MediaResolverService(
      (async () => {
        index += 1;

        return new Response(
          JSON.stringify({
            items: [
              {
                id: "dQw4w9WgXcQ",
                snippet: {
                  title: "Never Gonna Give You Up",
                  channelTitle: "Rick Astley",
                },
                contentDetails: { duration: "PT3M33S" },
                status: { privacyStatus: "public", embeddable: true },
              },
            ],
          }),
          { status: 200 },
        );
      }) as unknown as typeof fetch,
    );

    const track = await resolver.resolveYouTubeId("dQw4w9WgXcQ");

    expect(track.sourceId).toBe("dQw4w9WgXcQ");
    expect(index).toBe(1);
  });
});

function mockFetch(payloads: unknown[]): typeof fetch {
  let index = 0;

  return (async () => {
    const payload = payloads[index] ?? payloads[payloads.length - 1] ?? {};
    index += 1;
    return new Response(JSON.stringify(payload), { status: 200 });
  }) as unknown as typeof fetch;
}
