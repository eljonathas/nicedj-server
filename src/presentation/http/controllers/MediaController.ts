import type { Context } from "hono";
import { ApplicationError } from "../../../application/errors/ApplicationError";
import { MediaSearchService } from "../../../application/services/MediaSearchService";
import { InvalidDomainError } from "../../../domain/errors/InvalidDomainError";

export class MediaController {
  constructor(private readonly mediaSearchService: MediaSearchService) { }

  async search(c: Context) {
    const source = (c.req.query("source") || "youtube").toLowerCase();
    const query = c.req.query("q") || "";
    const limit = Number(c.req.query("limit") || 8);

    try {
      const tracks = await this.mediaSearchService.search(source, query, limit);

      return c.json(
        tracks.map((track) => ({
          sourceId: track.sourceId,
          source: track.source,
          title: track.title,
          artist: track.artist,
          thumbnailUrl: track.thumbnailUrl,
        })),
      );
    } catch (error: any) {
      if (error instanceof ApplicationError) {
        return c.json({ error: error.message }, 400);
      }

      if (error instanceof InvalidDomainError) {
        const status = this.getMediaErrorStatus(error);
        return c.json({ error: error.message }, status);
      }

      return c.json({ error: "Internal server error" }, 500);
    }
  }

  private getMediaErrorStatus(error: InvalidDomainError) {
    if (error.message.includes("timed out")) {
      return 504;
    }

    if (error.message.includes("Could not reach")) {
      return 502;
    }

    return 400;
  }
}
