import type { PluginDescriptor } from "@runelite/client/plugins/Plugin";
import catalogue from "../hub-catalogue.json";

const listing = catalogue.plugins.find(plugin => plugin.id === "optimal-quest-guide")!;

export const GuideDescriptor: PluginDescriptor = {
    name: listing.name,
    description: listing.description,
    tags: ["quest", "guide", "optimal", listing.author, listing.category],
    enabledByDefault: false,
    configKey: listing.configKey,
};
