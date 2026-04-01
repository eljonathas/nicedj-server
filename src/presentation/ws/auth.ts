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
    return parseProtocols(protocolHeader).length > 0;
}

export function getWebSocketUpgradeHeaders(protocolHeader: string | null) {
    return hasWebSocketProtocol(protocolHeader)
        ? { "Sec-WebSocket-Protocol": WS_PROTOCOL }
        : undefined;
}
