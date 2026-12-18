import type { PluginDescriptor } from "@runelite/client/plugins/Plugin";
import catalogue from "../hub-catalogue.json";

const listing = catalogue.plugins.find(plugin => plugin.id === "isometric-camera")!;

export const IsometricDescriptor: PluginDescriptor = {
    name: listing.name,
    description: listing.description,
    tags: listing.tags,
    enabledByDefault: false,
    configKey: listing.configKey,
};
