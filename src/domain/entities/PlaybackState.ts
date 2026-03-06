import { InvalidDomainError } from "../errors/InvalidDomainError";
import { Track } from "./Track";

export interface PlaybackStateProps {
    track: Track | null;
    djId: string | null;
    startedAtServerMs: number | null;
    isPaused: boolean;
    pauseOffsetMs: number;
}

export class PlaybackState {
    private props: PlaybackStateProps;

    constructor(props?: PlaybackStateProps) {
        this.props = props || {
            track: null,
            djId: null,
            startedAtServerMs: null,
            isPaused: false,
            pauseOffsetMs: 0,
        };
    }

    get track() { return this.props.track; }
    get djId() { return this.props.djId; }
    get isPaused() { return this.props.isPaused; }
    get startedAtServerMs() { return this.props.startedAtServerMs; }
    get pauseOffsetMs() { return this.props.pauseOffsetMs; }

    public play(track: Track, djId: string, currentServerTimeMs: number): void {
        this.props.track = track;
        this.props.djId = djId;
        this.props.startedAtServerMs = currentServerTimeMs;
        this.props.isPaused = false;
        this.props.pauseOffsetMs = 0;
    }

    public pause(currentServerTimeMs: number): void {
        if (!this.props.track || this.props.isPaused || !this.props.startedAtServerMs) {
            throw new InvalidDomainError("Cannot pause an empty or already paused playback");
        }

        const elapsedBeforePause = currentServerTimeMs - this.props.startedAtServerMs;
        this.props.pauseOffsetMs += elapsedBeforePause;
        this.props.isPaused = true;
        this.props.startedAtServerMs = null;
    }

    public resume(currentServerTimeMs: number): void {
        if (!this.props.track || !this.props.isPaused) {
            throw new InvalidDomainError("Cannot resume an empty or already playing playback");
        }

        this.props.startedAtServerMs = currentServerTimeMs;
        this.props.isPaused = false;
    }

    public stop(): void {
        this.props.track = null;
        this.props.djId = null;
        this.props.startedAtServerMs = null;
        this.props.isPaused = false;
        this.props.pauseOffsetMs = 0;
    }

    public getCurrentPositionMs(currentServerTimeMs: number): number {
        if (!this.props.track) return 0;

        if (this.props.isPaused) {
            return this.props.pauseOffsetMs;
        }

        if (!this.props.startedAtServerMs) return 0;

        const currentSessionElapsed = currentServerTimeMs - this.props.startedAtServerMs;
        const totalElapsed = this.props.pauseOffsetMs + currentSessionElapsed;

        return Math.min(totalElapsed, this.props.track.durationMs);
    }

    public hasEnded(currentServerTimeMs: number): boolean {
        if (!this.props.track) return false;
        return this.getCurrentPositionMs(currentServerTimeMs) >= this.props.track.durationMs;
    }
}
