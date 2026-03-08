import { describe, expect, it } from "bun:test";
import { getWebSocketUpgradeHeaders, hasWebSocketProtocol, WS_PROTOCOL } from "./auth";

describe("ws auth helpers", () => {
    it("detects when the websocket application protocol was requested", () => {
        expect(hasWebSocketProtocol(`${WS_PROTOCOL}, ignored.protocol`)).toBeTrue();
        expect(hasWebSocketProtocol(null)).toBeFalse();
    });

    it("returns the negotiated protocol header only when requested", () => {
        expect(getWebSocketUpgradeHeaders(`${WS_PROTOCOL}, ignored.protocol`)).toEqual({
            "Sec-WebSocket-Protocol": WS_PROTOCOL,
        });
        expect(getWebSocketUpgradeHeaders("ignored.protocol")).toBeUndefined();
    });
});
