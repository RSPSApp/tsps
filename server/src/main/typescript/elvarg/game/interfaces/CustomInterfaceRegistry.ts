import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import { pluginAliases } from "../cache/PluginAliases";
import { PluginContext } from "../../plugins/PluginContext";
import { ContentApi } from "../../net/http/ContentApi";

/**
 * Interfaces that do not exist in the game cache, defined entirely by the server.
 *
 * A definition is the widget group plus the behaviour the client needs to drive it - which
 * component takes typing, where its rows come from, how they are laid out. Definitions are
 * addressable resources rather than something pushed down the socket on every open: they
 * are static, identical for every player, and tens of kilobytes each, so they are served
 * at /api/interfaces/<groupId> where the browser can revalidate them with an ETag.
 */
export type CustomInterfaceDefinition = {
    groupId: number;
    widgets: unknown[];
    /** Preserve this main panel during world interactions; explicit close/replacement still wins. */
    lifecycle?: { persistOnWorldInteraction?: boolean; blocksGameplay?: boolean };
    [key: string]: unknown;
};

export class CustomInterfaceRegistry {
    private static readonly definitions = new Map<number, CustomInterfaceDefinition>();
    private static readonly owners = new Map<number, string>();
    private static endpointRegistered = false;

    private static pack?: { hash: string; data: string } | null;

    /** One public snapshot per registration cycle. Oversized worlds keep individual lookups. */
    public static preloadHash(): string | undefined {
        if (this.pack === undefined && this.definitions.size) {
            this.pack = null;
            try {
                const body = JSON.stringify([...this.definitions.values()]);
                if (Buffer.byteLength(body) > 16 * 1024 * 1024) return;
                const bytes = deflateSync(body);
                const data = bytes.toString("base64");
                if (data.length + 2 <= 3_000_000) { // WebRTC content response limit
                    this.pack = { hash: createHash("sha256").update(bytes).digest("hex"), data };
                }
            } catch (error) {
                console.warn("[interfaces] Cannot prepare login preload", error);
            }
        }
        return this.pack?.hash;
    }

    public static register(definition: CustomInterfaceDefinition): void {
        const groupId = definition?.groupId | 0;
        if (!groupId || !Array.isArray(definition?.widgets)) {
            throw new Error("A custom interface needs a groupId and its widgets");
        }
        const owner = PluginContext.current() ?? "server";
        pluginAliases.assertOwner("interface", groupId);
        const previous = this.owners.get(groupId);
        if (previous && previous !== owner) throw new Error(`Interface ${groupId} belongs to ${previous}, rejected ${owner}`);
        this.owners.set(groupId, owner);
        this.pack = undefined;
        this.definitions.set(groupId, definition);
        this.ensureEndpoint();
    }

    public static get(groupId: number): CustomInterfaceDefinition | undefined {
        return this.definitions.get(groupId | 0);
    }

    public static clear(): void {
        this.pack = undefined;
        this.definitions.clear();
        this.owners.clear();
    }

    /** GET /api/interfaces/<groupId>, registered once the first definition appears. */
    private static ensureEndpoint(): void {
        if (this.endpointRegistered) {
            return;
        }
        ContentApi.register("interfaces", (_query, segments) => {
            if (segments[0] === "preload") return this.pack?.hash === segments[1] ? this.pack?.data : undefined;
            const groupId = Number.parseInt(segments[0] ?? "", 10);
            if (!Number.isInteger(groupId)) {
                return undefined;
            }
            return this.get(groupId);
        });
        this.endpointRegistered = true;
    }
}
