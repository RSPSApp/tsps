/**
 * Build-time client config from CRA `REACT_APP_*` env vars.
 * IMPORTANT: CRA only inlines env vars referenced as static property access
 * (`process.env.REACT_APP_FOO`). Dynamic `process.env[key]` is left undefined.
 */

function read(value: string | undefined): string | undefined {
    // Strip BOM + whitespace; Windows/PowerShell env writes often include U+FEFF.
    const trimmed = value?.replace(/^\uFEFF/, "").trim();
    return trimmed ? trimmed : undefined;
}

export type ConfiguredServer = {
    name: string;
    address: string;
    secure: boolean;
    maxPlayers: number;
    transport?: "websocket" | "webrtc";
    signalUrl?: string;
    worldId?: string;
    iceServers?: RTCIceServer[];
};

declare global {
    interface Window {
        __RSPS_DESKTOP_PROFILE__?: Readonly<ConfiguredServer>;
        __TAURI__?: { core: { invoke(command: string): Promise<unknown> } };
    }
}

export type WebRtcRelayConfig = {
    signalUrl: string;
    iceServers: RTCIceServer[];
};

export type BrowserHostWorldConfig = WebRtcRelayConfig & { worldId: string };

const DEFAULT_WEBRTC_SIGNAL_URL = "wss://worlds.rsps.app";
const DEFAULT_WEBRTC_ICE_SERVERS: RTCIceServer[] = [{ urls: "stun:stun.rsps.app:3478" }];

function readBoolean(value: unknown, fallback: boolean): boolean {
    if (typeof value === "boolean") return value;
    if (typeof value === "string") {
        const normalized = value.trim().toLowerCase();
        if (normalized === "true" || normalized === "1") return true;
        if (normalized === "false" || normalized === "0") return false;
    }
    return fallback;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

function isIceServer(value: unknown): value is RTCIceServer {
    if (!isRecord(value)) return false;
    return typeof value.urls === "string"
        || (Array.isArray(value.urls) && value.urls.every((url) => typeof url === "string"));
}

/** The wrapper supplies this before loading the client bundle. */
export function getDesktopProfile(): Readonly<ConfiguredServer> | undefined {
    if (typeof window === "undefined" || typeof window.__TAURI__?.core?.invoke !== "function") return;
    return window.__RSPS_DESKTOP_PROFILE__;
}

/** A private deployment uses its own direct WebSocket world, not the public directory. */
export function isSelfHostedClient(): boolean {
    const configured = read(process.env.REACT_APP_SELF_HOSTED);
    if (configured !== undefined) return readBoolean(configured, false);
    // A manually started development browser must be private too, even if .env predates the flag.
    const host = typeof window === "undefined" ? "" : window.location?.hostname ?? "";
    return !getDesktopProfile() && /^(localhost|127\.0\.0\.1|\[::1\]|::1)$/i.test(host);
}

/** Resolve build defaults and the launch profile at the configuration boundary. */
export function getClientConfig() {
    const selfHosted = isSelfHostedClient();
    const profile = selfHosted ? undefined : getDesktopProfile();
    const envAddress = read(process.env.REACT_APP_DEFAULT_SERVER_ADDRESS);
    const defaultWsUrl = profile
        ? `${profile.secure ? "wss" : "ws"}://${profile.address}`
        : withPageHost(read(process.env.REACT_APP_DEFAULT_WS_URL) ?? (selfHosted ? "ws://127.0.0.1:43594" : "ws://localhost:43594"));
    const defaultServer: Readonly<ConfiguredServer> = profile ?? {
        name: read(process.env.REACT_APP_DEFAULT_SERVER_NAME) ?? (selfHosted ? "RSPSProject Local" : "Local Development"),
        address: withPageHost(envAddress ?? (selfHosted ? "127.0.0.1:43594" : "localhost:43594")),
        secure: readBoolean(read(process.env.REACT_APP_DEFAULT_SERVER_SECURE), defaultWsUrl.startsWith("wss://")),
        maxPlayers: 2047,
    };
    const publicUrl = (process.env.PUBLIC_URL ?? "").replace(/\/$/, "");
    const cacheUrl = read(process.env.REACT_APP_CACHE_BASE_URL)
        ?? (profile ? "https://rsps.app/play/caches/" : `${publicUrl}/caches/`);
    const cacheBaseUrl = cacheUrl.endsWith("/") ? cacheUrl : `${cacheUrl}/`;

    return {
        defaultServer,
        defaultWsUrl,
        configuredDefaultServer: selfHosted || profile || envAddress ? defaultServer : undefined,
        restoreLastServer: !selfHosted && !profile,
        useServiceWorker: !profile,
        cacheBaseUrl,
        cacheListUrl: profile ? `${publicUrl}/caches/caches.json` : `${cacheBaseUrl}caches.json`,
    };
}

/** Base URL for OSRS cache files. Trailing slash always present. */
export function getCacheBaseUrl(): string {
    return getClientConfig().cacheBaseUrl;
}

/** Cache metadata can stay local while cache data is hosted remotely. */
export function getCacheListUrl(): string {
    return getClientConfig().cacheListUrl;
}

const LOOPBACK_HOST = /^(localhost|127\.0\.0\.1|\[::1\])$/i;

/**
 * A localhost default only means "this machine" when the page is too. Opened from another
 * device (a tablet at http://192.168.x.x:3000), it must point at the host serving the page.
 */
function withPageHost(address: string): string {
    const pageHost = typeof window !== "undefined" ? window.location?.hostname : "";
    if (!pageHost || LOOPBACK_HOST.test(pageHost)) return address;
    return address.replace(/^(wss?:\/\/)?(localhost|127\.0\.0\.1|\[::1\])(?=[:/]|$)/i, `$1${pageHost}`);
}

/** Default WebSocket URL used before the player picks a server. */
export function getDefaultWsUrl(): string {
    return getClientConfig().defaultWsUrl;
}

export function getDefaultServerAddress(): string {
    return getClientConfig().defaultServer.address;
}

export function getDefaultServerName(): string {
    return getClientConfig().defaultServer.name;
}

export function getDefaultServerSecure(): boolean {
    return getClientConfig().defaultServer.secure;
}

/** The explicitly configured starting server, if one was provided. */
export function getConfiguredDefaultServer(): Readonly<ConfiguredServer> | undefined {
    return getClientConfig().configuredDefaultServer;
}

/**
 * Debug "ID:" labels on examine/menu targets (object ids and tile coords).
 * Enabled by default in development; set `REACT_APP_DISABLE_DEBUG_ID=true`
 * to turn them off (production builds do this) or `=false` to force them on.
 */
export function isDebugIdEnabled(): boolean {
    const override = read(process.env.REACT_APP_DISABLE_DEBUG_ID);
    if (override !== undefined) return !readBoolean(override, false);
    return process.env.NODE_ENV !== "production";
}

/**
 * Optional full server list baked in at build time (JSON array).
 * When set, this takes precedence over fetching `/servers.json`.
 */
export function getConfiguredServers(): ConfiguredServer[] | undefined {
    if (isSelfHostedClient()) return [{ ...getClientConfig().defaultServer }];
    const raw = read(process.env.REACT_APP_SERVERS_JSON);
    if (!raw) return undefined;
    try {
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return undefined;
        return parsed.map((entry): ConfiguredServer => {
            const server = isRecord(entry) ? entry : {};
            const transport = server.transport === "webrtc" ? "webrtc" : "websocket";
            const signalUrl = typeof server.signalUrl === "string" ? server.signalUrl : undefined;
            return {
                name: typeof server.name === "string" ? server.name : "Server",
                address:
                    typeof server.address === "string"
                        ? server.address
                        : transport === "webrtc" && signalUrl
                          ? new URL(signalUrl).host
                          : "localhost:43594",
                secure: readBoolean(server.secure, false),
                maxPlayers: typeof server.maxPlayers === "number" ? server.maxPlayers : 2047,
                transport,
                signalUrl,
                worldId: typeof server.worldId === "string" ? server.worldId : undefined,
                iceServers: Array.isArray(server.iceServers)
                    ? server.iceServers.filter(isIceServer)
                    : [],
            };
        });
    } catch {
        console.warn("[clientEnv] Failed to parse REACT_APP_SERVERS_JSON");
        return undefined;
    }
}

/** Public relay directory used to discover WebRTC worlds. */
export function getPublicWebRtcRelayConfig(): WebRtcRelayConfig {
    return { signalUrl: DEFAULT_WEBRTC_SIGNAL_URL, iceServers: DEFAULT_WEBRTC_ICE_SERVERS };
}

let iceCache: { signalUrl: string; iceServers: RTCIceServer[]; expiresAt: number } | undefined;

// Set after a direct (non-relay) WebRTC connection fails, so the next attempt
// forces TURN (iceTransportPolicy: "relay") for clients behind symmetric NAT.
let relayFallbackPreferred = false;

export function preferWebRtcRelay(): void {
    relayFallbackPreferred = true;
}

export function shouldPreferWebRtcRelay(): boolean {
    return relayFallbackPreferred;
}

/**
 * ICE servers for connecting to a relay, including short-lived TURN credentials
 * fetched from the relay's `/turn` endpoint. Falls back to `fallback` (STUN)
 * when TURN is unavailable, so P2P still works on non-symmetric NATs.
 */
export async function resolveIceServers(signalUrl: string, fallback: RTCIceServer[]): Promise<RTCIceServer[]> {
    const now = Date.now();
    if (iceCache && iceCache.signalUrl === signalUrl && iceCache.expiresAt > now + 30_000) {
        return iceCache.iceServers;
    }
    try {
        const url = new URL(signalUrl);
        url.protocol = url.protocol === "wss:" ? "https:" : "http:";
        url.pathname = "/turn";
        const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
        if (response.ok) {
            const data = await response.json();
            const iceServers = Array.isArray(data?.iceServers) ? data.iceServers.filter(isIceServer) : [];
            if (iceServers.length > 0) {
                const ttlSeconds = Number.isFinite(data?.ttlSeconds) ? data.ttlSeconds : 0;
                iceCache = { signalUrl, iceServers, expiresAt: now + Math.max(60, ttlSeconds) * 1000 };
                return iceServers;
            }
        }
    } catch {
        // TURN is optional; fall back to the configured ICE servers.
    }
    return fallback;
}

// The live client is mounted at /play (package.json homepage). The dev server is
// served from the root (PUBLIC_URL "/"), but host links still carry the /play mount.
const WORLD_PATH_MOUNT = "/play";

/** Strip the app mount from a pathname, then take the next segment as the world id. */
export function parseWorldIdFromPath(pathname: string, publicUrl: string): string | undefined {
    const base = publicUrl.replace(/\/+$/, "");
    let path = pathname;
    const mount = base || WORLD_PATH_MOUNT;
    if (path === mount) path = "/";
    else if (path.startsWith(`${mount}/`)) path = path.slice(mount.length);
    const segment = path.replace(/^\/+/, "").split("/")[0];
    return segment && /^[A-Za-z0-9._-]{1,64}$/.test(segment) ? segment : undefined;
}

/** World id from the URL path, e.g. /play/world-1 -> "world-1". */
function worldIdFromPath(): string | undefined {
    if (typeof window === "undefined") return undefined;
    return parseWorldIdFromPath(window.location.pathname ?? "", process.env.PUBLIC_URL ?? "");
}

/**
 * The standalone map editor lives behind an opt-in URL flag. `?edit` is the
 * canonical form (`?edit=1` also works); `?editor` is accepted as an alias.
 */
export function isMapEditorUrl(): boolean {
    if (typeof window === "undefined") return false;
    const params = new URLSearchParams(window.location.search);
    return params.has("edit") || params.has("editor");
}

/**
 * True when the client was launched by a browser host (the /host page) and may
 * use the host control channel. Signalled by `browser-host-origin`, with the
 * legacy `browser-host-client=1` still accepted.
 */
export function isBrowserHostClient(): boolean {
    if (isSelfHostedClient() || typeof window === "undefined") return false;
    const params = new URLSearchParams(window.location.search);
    return params.get("browser-host-client") === "1" || params.has("browser-host-origin");
}

export function getBrowserHostWorldConfig(): BrowserHostWorldConfig | undefined {
    if (isSelfHostedClient() || typeof window === "undefined") return undefined;
    const params = new URLSearchParams(window.location.search);
    const worldId = worldIdFromPath() ?? params.get("browser-host-world");
    if (!worldId || !/^[A-Za-z0-9._-]{1,64}$/.test(worldId)) return undefined;
    return { ...getPublicWebRtcRelayConfig(), worldId };
}

/** Public relay directory used to discover WebRTC worlds. */
export function getWebRtcRelayConfig(): WebRtcRelayConfig | undefined {
    if (isSelfHostedClient()) return undefined;
    if (typeof window !== "undefined" && (isBrowserHostClient() || worldIdFromPath())) {
        return getPublicWebRtcRelayConfig();
    }

    const signalUrl = read(process.env.REACT_APP_WEBRTC_SIGNAL_URL) ?? DEFAULT_WEBRTC_SIGNAL_URL;

    const rawIceServers = read(process.env.REACT_APP_WEBRTC_ICE_SERVERS);
    if (!rawIceServers) return { signalUrl, iceServers: DEFAULT_WEBRTC_ICE_SERVERS };
    try {
        const parsed = JSON.parse(rawIceServers);
        return {
            signalUrl,
            iceServers: Array.isArray(parsed) ? parsed.filter(isIceServer) : [],
        };
    } catch {
        console.warn("[clientEnv] Failed to parse REACT_APP_WEBRTC_ICE_SERVERS");
        return { signalUrl, iceServers: DEFAULT_WEBRTC_ICE_SERVERS };
    }
}

/** Optional override for the remote server-list URL. */
export function getServerListUrl(): string {
    const publicUrl = (process.env.PUBLIC_URL ?? "").replace(/\/$/, "");
    return (
        read(process.env.REACT_APP_SERVER_LIST_URL) ??
        `${publicUrl}/servers.json`
    );
}
