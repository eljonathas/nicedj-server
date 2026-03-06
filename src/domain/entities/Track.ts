import { InvalidDomainError } from "../errors/InvalidDomainError";

export type MediaSource = "youtube" | "soundcloud";

export interface TrackProps {
    id: string; // our internal ID
    sourceId: string; // Youtube video id or SC track id
    source: MediaSource;
    title: string;
    artist: string;
    durationMs: number;
    thumbnailUrl: string;
}

export interface CreateTrackProps {
    sourceId: string;
    source: MediaSource;
    title: string;
    artist: string;
    durationMs: number;
    thumbnailUrl: string;
}

export class Track {
    private props: TrackProps;

    constructor(props: TrackProps) {
        this.props = props;
    }

    static create(props: CreateTrackProps): Track {
        if (props.durationMs <= 0) {
            throw new InvalidDomainError("Track duration must be greater than zero");
        }

        if (props.title.trim() === "") {
            throw new InvalidDomainError("Track title cannot be empty");
        }

        return new Track({
            id: crypto.randomUUID(),
            sourceId: props.sourceId,
            source: props.source,
            title: props.title.trim(),
            artist: props.artist.trim(),
            durationMs: props.durationMs,
            thumbnailUrl: props.thumbnailUrl,
        });
    }

    get id() { return this.props.id; }
    get sourceId() { return this.props.sourceId; }
    get source() { return this.props.source; }
    get title() { return this.props.title; }
    get artist() { return this.props.artist; }
    get durationMs() { return this.props.durationMs; }
    get thumbnailUrl() { return this.props.thumbnailUrl; }
}
