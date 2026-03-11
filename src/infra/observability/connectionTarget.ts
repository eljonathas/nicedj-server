export type ConnectionTargetLogFields = {
    protocol: string;
    host: string | null;
    port: number | null;
    resource: string | null;
};

type DescribeConnectionTargetOptions = {
    defaultProtocol: string;
};

export function describeConnectionTarget(
    rawUrl: string,
    options: DescribeConnectionTargetOptions,
): ConnectionTargetLogFields {
    try {
        const url = new URL(rawUrl);
        const resource = url.pathname.replace(/^\/+/, "") || null;

        return {
            protocol: url.protocol.replace(/:$/, "") || options.defaultProtocol,
            host: url.hostname || null,
            port: url.port ? Number(url.port) : null,
            resource,
        };
    } catch {
        return {
            protocol: options.defaultProtocol,
            host: null,
            port: null,
            resource: null,
        };
    }
}
