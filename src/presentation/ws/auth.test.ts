import { describe, expect, it } from "bun:test";
import { extractWebSocketToken, getWebSocketUpgradeHeaders, WS_PROTOCOL } from "./auth";

describe("ws auth helpers", () => {
    it("extracts the bearer token from websocket protocols", () => {
        expect(extractWebSocketToken(`${WS_PROTOCOL}, bearer.header.payload`)).toBe("header.payload");
        expect(extractWebSocketToken(null)).toBeNull();
    });

    it("returns the negotiated protocol header only when requested", () => {
        expect(getWebSocketUpgradeHeaders(`${WS_PROTOCOL}, bearer.token`)).toEqual({
            "Sec-WebSocket-Protocol": WS_PROTOCOL,
        });
        expect(getWebSocketUpgradeHeaders("bearer.token")).toBeUndefined();
    });
});
