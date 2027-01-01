import { Plugin, type PluginClass } from "./Plugin";
import { releaseApi } from "./releaseApi";
import unifiedPublicKey from "./unifiedReleaseKey.json";

export const RAW_HUB = "https://raw.githubusercontent.com/RSPSApp/tsps-plugins";
export interface ListingDetails {
    mode?: "standalone" | "required" | "optional";
    id: string;
    name: string;
    description: string;
    configKey: string;
    directory: string;
    entry: string;
    author: string;
    version: string;
    tags: string[];
    keywords?: string[];
    icon: boolean;
    hasConfig: boolean;
}
type Package = ListingDetails & { sha256: string; deps: string[] };
type Release = { api: number; revision: string; build: string; plugins: Package[] };
type SignedRelease = { data: Release; signature: string };
type Module = Record<string, PluginClass>;
const api: Record<string, () => Promise<unknown>> = releaseApi;

async function download(url: string, timeout: number, immutable = false): Promise<Response> {
    const response = await fetch(url, {
        signal: AbortSignal.timeout(timeout), credentials: "omit",
        cache: immutable ? "force-cache" : "no-store",
    });
    if (!response.ok) throw new Error("Plugin hub HTTP " + response.status);
    return response;
}

export async function verifyRelease(data: Release, signature: string, key: JsonWebKey): Promise<void> {
    const verifier = await crypto.subtle.importKey("jwk", key, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    const valid = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, verifier,
        Uint8Array.from(atob(signature), c => c.charCodeAt(0)), new TextEncoder().encode(JSON.stringify(data)));
    if (!valid || !/^[a-f0-9]{40}$/.test(data.build) || !/^[a-f0-9]{40}$/.test(data.revision))
        throw new Error("Invalid plugin release signature or revision");
}

export async function verifyPackage(bytes: ArrayBuffer, expected: string): Promise<void> {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    if (Array.from(digest, n => n.toString(16).padStart(2, "0")).join("") !== expected)
        throw new Error("Plugin package hash mismatch");
}

const PACKAGE_CACHE = "tsps-plugin-packages-v1";
// Cache Storage identifiers only. Changing these would strand existing offline installs.
// Network requests and signature verification always use the unified Hub.
const CACHE_PREFIX = "https://raw.githubusercontent.com/RSPSApp/tsps-client-plugins";
const RELEASE_CACHE_KEY = CACHE_PREFIX + "/packages-v1/release.json";

// Cache keys are independent of GitHub's per-release download URLs.
const packageKey = (hash: string) => CACHE_PREFIX + "/sha256/" + hash + ".mjs";

async function openPackageCache(): Promise<Cache | undefined> {
    try {
        return await caches.open(PACKAGE_CACHE);
    } catch {
        // Private browsing or storage policy may block Cache Storage.
        return undefined;
    }
}

export async function fetchPackage(url: string, hash: string, preview: boolean, cache?: Cache): Promise<ArrayBuffer> {
    return verifiedDownload(packageKey(hash), hash, cache, async () => (await download(url, 12000, !preview)).arrayBuffer());
}

export async function verifiedDownload(key: string, hash: string, cache: Cache | undefined, read: () => Promise<ArrayBuffer>): Promise<ArrayBuffer> {
    if (cache) {
        try {
            const hit = await cache.match(key);
            if (hit) {
                const bytes = await hit.arrayBuffer();
                await verifyPackage(bytes, hash);
                return bytes;
            }
        } catch {
            // Replace unreadable or corrupt entries with a verified download.
        }
    }
    const bytes = await read();
    await verifyPackage(bytes, hash);
    if (cache) {
        // A storage quota failure must not prevent a verified plugin from starting.
        await cache.put(key, new Response(bytes)).catch(() => {});
    }
    return bytes;
}

// The release is fixed for this page lifetime. Shared entries (e.g. Bank Tags)
// must have the same class identity wherever another plugin imports them.
export function packageLoader(packages: Package[], base: string, preview: boolean) {
    const byId = new Map(packages.map(p => [p.id, p]));
    const loaded = new Map<string, Promise<Module>>();
    const keys = new Set<string>();
    for (const p of packages) {
        if (!/^[a-z][a-z0-9-]{0,63}$/.test(p.id) || !p.configKey || keys.has(p.configKey) ||
            !/^[a-f0-9]{64}$/.test(p.sha256) || !Array.isArray(p.tags) || !Array.isArray(p.deps) ||
            !p.name || !p.entry || !p.directory || byId.size !== packages.length) throw new Error("Invalid plugin catalogue");
        keys.add(p.configKey);
        for (const dep of p.deps) {
            if (dep.startsWith("plugin:") ? !byId.has(dep.slice(7)) : !Object.hasOwn(api, dep))
                throw new Error("Unsupported plugin dependency " + dep);
        }
    }
    const cache = preview ? undefined : openPackageCache();
    function load(p: Package, parents: string[]): Promise<Module> {
        if (parents.includes(p.id)) throw new Error("Circular plugin dependency");
        const existing = loaded.get(p.id);
        if (existing) return existing;
        const pending = instantiate(p, [...parents, p.id]).catch(error => {
            loaded.delete(p.id);
            throw error;
        });
        loaded.set(p.id, pending);
        return pending;
    }
    async function instantiate(p: Package, parents: string[]): Promise<Module> {
        const [bytes, dependencies] = await Promise.all([
            fetchPackage(base + "/" + p.id + ".mjs", p.sha256, preview, await cache),
            Promise.all(p.deps.map(name => name.startsWith("plugin:")
                ? load(byId.get(name.slice(7))!, parents) : api[name]())),
        ]);
        const url = URL.createObjectURL(new Blob([bytes], { type: "text/javascript" }));
        try {
            const factory = (await import(/* webpackIgnore: true */ url)).default;
            const modules = new Map(p.deps.map((dep, index) => [dep, dependencies[index]]));
            const exports: Module = factory((dep: string) => modules.get(dep), base);
            const entry = exports[p.entry];
            if (!(entry?.prototype instanceof Plugin) || entry.descriptor.configKey !== p.configKey)
                throw new Error("Invalid plugin entry " + p.id);
            return exports;
        } finally {
            URL.revokeObjectURL(url);
        }
    }
    return async (p: Package) => (await load(p, []))[p.entry];
}

function openRelease(data: Release, base: string, preview: boolean) {
    if (data.api !== 1 || !data.plugins?.length) throw new Error("Unsupported plugin release");
    return { ...data, base, preview, load: packageLoader(data.plugins, base, preview),
        keep: async (_complete: boolean): Promise<void> => {} };
}

async function openSignedRelease(signed: SignedRelease, key: JsonWebKey) {
    await verifyRelease(signed.data, signed.signature, key);
    return openRelease(signed.data, RAW_HUB + "/" + signed.data.build, false);
}

/**
 * Saves a downloaded catalogue and drops the packages it no longer lists. When an enabled plugin of it could not be
 * loaded, an older saved catalogue and its packages stay: those still work without a connection.
 */
async function keepRelease(signed: SignedRelease, complete: boolean): Promise<void> {
    try {
        const cache = await caches.open(PACKAGE_CACHE);
        if (!complete && await cache.match(RELEASE_CACHE_KEY)) return;
        await cache.put(RELEASE_CACHE_KEY, new Response(JSON.stringify({ ...signed, unified: true })));
        const current = new Set([RELEASE_CACHE_KEY, ...signed.data.plugins.map(p => packageKey(p.sha256))]);
        for (const request of await cache.keys()) {
            if (!current.has(request.url)) await cache.delete(request);
        }
    } catch {
        // Without browser storage the hub needs a connection at every start.
    }
}

async function readSavedRelease(): Promise<SignedRelease | undefined> {
    try {
        const cache = await caches.open(PACKAGE_CACHE);
        return await (await cache.match(RELEASE_CACHE_KEY))?.json();
    } catch {
        return undefined;
    }
}

let localPreview = false;
let watchingPreview = false;

function localDevelopment(): boolean {
    return process.env.NODE_ENV === "development" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);
}

async function watchPreview() {
    const status = async () => {
        const response = await fetch("/plugin-preview/status", { cache: "no-store", signal: AbortSignal.timeout(2000) });
        if (!response.ok) throw new Error("Preview status unavailable");
        return response.json();
    };
    const initial = await status().catch(() => null);
    localPreview = !!initial;
    if (watchingPreview) return;
    watchingPreview = true;
    setInterval(async () => {
        if (await status().catch(() => initial) !== initial) window.location.reload();
    }, 2000);
}

export function isPluginPreview(): boolean {
    return localDevelopment() && (localPreview || new URLSearchParams(window.location.search).has("plugin-preview"));
}

export async function fetchHubRelease(key: JsonWebKey = unifiedPublicKey) {
    if (localDevelopment()) await watchPreview();
    if (isPluginPreview()) {
        const local = window.location.origin + "/plugin-preview";
        return openRelease(await (await download(local + "/catalogue.json", 3000)).json(), local, true);
    }
    try {
        const response = await download(RAW_HUB + "/packages-v1/release.json", 3000);
        const signed: SignedRelease = await response.json();
        const release = await openSignedRelease(signed, key);
        return { ...release, keep: (complete: boolean) => keepRelease(signed, complete) };
    } catch (error) {
        // Keep installed plugins working while GitHub is unreachable. A saved
        // catalogue passes the same signature check as a fresh one.
        const saved = await readSavedRelease();
        if (!saved) throw error;
        const release = await openSignedRelease(saved, key);
        console.warn("Plugin hub unavailable, using the saved catalogue", error);
        return release;
    }
}
