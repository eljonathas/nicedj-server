export const WS_PROTOCOL = "nicedj.v1";
const WS_AUTH_PROTOCOL_PREFIX = "bearer.";

function parseProtocols(header: string | null) {
    if (!header) {
        return [];
    }

    return header
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean);
}

export function extractWebSocketToken(protocolHeader: string | null) {
    for (const protocol of parseProtocols(protocolHeader)) {
        if (protocol.startsWith(WS_AUTH_PROTOCOL_PREFIX)) {
            return protocol.slice(WS_AUTH_PROTOCOL_PREFIX.length);
        }
    }

    return null;
}

export function getWebSocketUpgradeHeaders(protocolHeader: string | null) {
    return parseProtocols(protocolHeader).includes(WS_PROTOCOL)
        ? { "Sec-WebSocket-Protocol": WS_PROTOCOL }
        : undefined;
}
