import { Track } from "../entities/Track";
import { PlaybackState } from "../entities/PlaybackState";
import { RoomQueue } from "../entities/RoomQueue";
import { Playlist } from "../entities/Playlist";

export class RoomPlaybackManager {
    private playbackState: PlaybackState;
    private queue: RoomQueue;
    private userPlaylists: Map<string, Playlist>;

    constructor(maxCapacity: number = 50) {
        this.playbackState = new PlaybackState();
        this.queue = new RoomQueue(maxCapacity);
        this.userPlaylists = new Map();
    }

    get state(): PlaybackState { return this.playbackState; }
    get djQueue(): RoomQueue { return this.queue; }

    public registerUserPlaylist(userId: string, playlist: Playlist): void {
        this.userPlaylists.set(userId, playlist);
    }

    public joinDjQueue(userId: string): void {
        if (!this.userPlaylists.has(userId)) {
            throw new Error("User must have an active playlist to join DJ queue");
        }
        this.queue.join(userId);
    }

    public leaveDjQueue(userId: string): void {
        this.queue.leave(userId);
        if (this.playbackState.djId === userId) {
            // If the current DJ leaves, we should skip their turn
            this.handleNextTurn(Date.now());
        }
    }

    public tick(currentServerTimeMs: number): void {
        if (!this.playbackState.hasEnded(currentServerTimeMs)) {
            this.handleNextTurn(currentServerTimeMs);
        }
    }

    public skipCurrentTrack(currentServerTimeMs: number): void {
        this.handleNextTurn(currentServerTimeMs);
    }

    private handleNextTurn(currentServerTimeMs: number): void {
        // Find next DJ who has tracks
        let nextDjId: string | null = null;
        let nextTrack: Track | null = null;

        const startingDj = this.queue.peekCurrentDj();

        while (this.queue.length > 0) {
            const potentialDj = this.queue.rotateTime(); // gets DJ at [0], moves to back

            if (potentialDj) {
                const playlist = this.userPlaylists.get(potentialDj);
                const track = playlist?.getNextTrack();

                if (track) {
                    nextDjId = potentialDj;
                    nextTrack = track;

                    // Rotate the track cyclically inside their playlist
                    playlist!.rotateTrack();
                    break;
                } else {
                    // DJ has empty active playlist, remove them from queue
                    this.queue.leave(potentialDj);

                    // Break if we rotated back to start and no one has tracks
                    if (this.queue.peekCurrentDj() === startingDj) {
                        break;
                    }
                }
            }
        }

        if (nextDjId && nextTrack) {
            this.playbackState.play(nextTrack, nextDjId, currentServerTimeMs);
        } else {
            this.playbackState.stop();
        }
    }
}
