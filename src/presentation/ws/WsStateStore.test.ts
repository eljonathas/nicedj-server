import { describe, expect, it } from "bun:test";
import { WsStateStore } from "./WsStateStore";

describe("WsStateStore", () => {
    it("tracks sockets and public room presence", () => {
        const store = new WsStateStore();
        const socket = {
            data: {
                userId: "user-1",
                username: "alice",
            },
            send() { },
            subscribe() { },
            unsubscribe() { },
        } as any;

        store.registerSocket(socket);
        store.addPresence("room-1", "user-1", {
            username: "alice",
            avatar: "/avatar.png",
            role: "host",
            platformRole: "developer",
        });

        const state = store.getPublicRoomState("room-1");
        expect(store.getUserSocket("user-1")).toBe(socket);
        expect(state.activeUsersCount).toBe(1);
        expect(state.activeUsers).toEqual([
            { id: "user-1", username: "alice", avatar: "/avatar.png" },
        ]);
    });

    it("decrements, defers and removes presence connections in order", () => {
        const store = new WsStateStore();

        expect(
            store.addPresence("room-1", "user-1", {
                username: "alice",
                avatar: null,
                role: "host",
                platformRole: "none",
            }),
        ).toBeTrue();
        expect(
            store.addPresence("room-1", "user-1", {
                username: "alice",
                avatar: null,
                role: "host",
                platformRole: "none",
            }),
        ).toBeFalse();

        expect(store.releasePresence("room-1", "user-1")).toBe("decremented");
        expect(store.releasePresence("room-1", "user-1", { defer: true })).toBe("deferred");
        expect(store.removeDeferredPresence("room-1", "user-1")).toBeTrue();
        expect(store.getRoomMember("room-1", "user-1")).toBeNull();
    });
});
