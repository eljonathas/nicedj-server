import { Track } from "./Track";
import { InvalidDomainError } from "../errors/InvalidDomainError";

export class Playlist {
    private props: {
        id: string;
        userId: string;
        name: string;
        tracks: Track[];
        isActive: boolean;
    };

    constructor(id: string, userId: string, name: string, isActive: boolean = false, initialTracks: Track[] = []) {
        if (name.trim() === "") {
            throw new InvalidDomainError("Playlist name cannot be empty");
        }

        this.props = {
            id,
            userId,
            name: name.trim(),
            isActive,
            tracks: [...initialTracks]
        };
    }

    get id() { return this.props.id; }
    get userId() { return this.props.userId; }
    get name() { return this.props.name; }
    get isActive() { return this.props.isActive; }
    get tracks() { return [...this.props.tracks]; }

    public addTrack(track: Track): void {
        this.props.tracks.push(track);
    }

    public removeTrack(trackId: string): void {
        this.props.tracks = this.props.tracks.filter(t => t.id !== trackId);
    }

    public getNextTrack(): Track | null {
        if (this.props.tracks.length === 0) return null;
        return this.props.tracks[0] ?? null;
    }

    // Mimics Plug.dj cyclical behavior where played track goes to bottom of active playlist
    public rotateTrack(): void {
        if (this.props.tracks.length > 0) {
            const track = this.props.tracks.shift()!;
            this.props.tracks.push(track);
        }
    }

    public activate(): void {
        this.props.isActive = true;
    }

    public deactivate(): void {
        this.props.isActive = false;
    }
}
