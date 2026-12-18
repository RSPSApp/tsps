import { hdpsCacheOffer, hdpsCacheReady } from "../../../game/plugins/hdps/src/HdpsCacheOffer";
import { fetchHubRelease, type ListingDetails } from "./hubRelease";
import { readHubState } from "../config/ConfigManager";
import { defaultConfigStorage } from "../config/ConfigStorage";
import { Plugin, type PluginClass } from "./Plugin";

// Presence means installed. The value is the initial switch.
const starterPlugins = new Map([
    ["game-frame317", true], ["ground-marker", true], ["npc-indicators", true], ["clue-scroll", true],
    ["menu-swapper", false], ["gpu", false], ["hd", false], ["tile-markers", false],
    ["ground-items", false], ["idle-notifier", false],
    ["anti-drag", false], ["entity-hider", false],
]);

export const hubDetails = new Map<string, ListingDetails>();
export let hubRevision = "";
export let packageBase = "";

function listing(item: ListingDetails, load: () => Promise<PluginClass>): PluginClass {
    return class Listing extends Plugin {
        static descriptor = {
            ...(item.id === "hdps" ? {
                assetPackId: "hdps", assetPack: hdpsCacheOffer(), requiresAssets: true,
                assetsReady: hdpsCacheReady, conflicts: ["117 HD"],
            } : {}),
            name: item.name,
            description: item.description,
            configKey: item.configKey,
            tags: item.tags,
            enabledByDefault: starterPlugins.get(item.id) ?? false,
        };
        static installedByDefault = starterPlugins.has(item.id);
        static hasConfig = item.hasConfig;
        static requiresRendererInit = item.id === "hd" || item.id === "hdps";
        static load = load;
    };
}

export const HUB_PLUGINS: PluginClass[] = [];

export function registerHubRelease(release: Awaited<ReturnType<typeof fetchHubRelease>>): void {
    // Older catalogues still offer the built-in mobile layout.
    const plugins = release.plugins.filter(item => item.id !== "portrait-mode");
    const classes = plugins.map(item => listing(item, () => release.load(item)));
    HUB_PLUGINS.splice(0, HUB_PLUGINS.length, ...classes);
    hubDetails.clear();
    for (const item of plugins) hubDetails.set(item.configKey, item);
    hubRevision = release.revision;
    packageBase = release.base;
}

// Load saved implementations in parallel, then construct them in catalogue order.
// Renderer and input hooks need to be available during client construction.
export async function prepareHubPlugins(): Promise<void> {
    try {
        registerHubRelease(await fetchHubRelease());
    } catch (error) {
        console.warn("Plugin hub unavailable", error);
        return;
    }
    const storage = defaultConfigStorage();
    await Promise.all(HUB_PLUGINS.map(async listing => {
        try {
            const key = listing.descriptor.configKey!;
            const saved = readHubState(storage, key);
            if (saved === undefined ? !listing.descriptor.enabledByDefault : saved !== "true") return;
            listing.implementation = await listing.load!();
            listing.config = listing.implementation.config;
        } catch {
            // The manager retries on startup and exposes failures in Configuration.
        }
    }));
}
