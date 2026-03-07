import { ApplicationError } from "../errors/ApplicationError";
import type { MediaSearchGateway } from "../ports/MediaSearchGateway";

export class MediaSearchService {
    constructor(private readonly mediaGateway: MediaSearchGateway) {}

    async search(source: string, query: string, limit: number) {
        if (source !== "youtube") {
            throw new ApplicationError(
                "Only YouTube search is currently supported",
            );
        }

        return this.mediaGateway.searchYouTube(query, limit);
    }
}
