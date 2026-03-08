export const WS_PROTOCOL = "nicedj.v1";

function parseProtocols(header: string | null) {
    if (!header) {
        return [];
    }

    return header
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean);
}

export function hasWebSocketProtocol(protocolHeader: string | null) {
    return parseProtocols(protocolHeader).includes(WS_PROTOCOL);
}

export function getWebSocketUpgradeHeaders(protocolHeader: string | null) {
    return hasWebSocketProtocol(protocolHeader)
        ? { "Sec-WebSocket-Protocol": WS_PROTOCOL }
        : undefined;
}
