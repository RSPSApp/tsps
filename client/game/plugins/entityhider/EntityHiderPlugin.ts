import type { ConfigChanged } from "@runelite/api/events";
import { ConfigGroup, ConfigItem } from "@runelite/client/config/ConfigItem";
import { Plugin } from "@runelite/client/plugins/Plugin";
import { CLIENT_TOKEN, inject } from "@runelite/client/plugins/PluginInjector";
import type { OsrsClient } from "../../OsrsClient";

export class EntityHiderPlugin extends Plugin {
    static descriptor = {
        name: "Entity Hider",
        description: "Hide other players, your own character or NPCs in the scene.",
        configKey: "entityhiderplugin",
        enabledByDefault: false,
    };

    static config = ConfigGroup("entityhider", {
        hidePlayers: ConfigItem({ name: "Hide other players", default: true }),
        hideSelf: ConfigItem({ name: "Hide local player", default: false }),
        hideNPCs: ConfigItem({ name: "Hide NPCs", default: false }),
    });

    private readonly client = inject<OsrsClient>(CLIENT_TOKEN);
    private readonly config = inject(EntityHiderPlugin.config);
    private hidePlayers = false;
    private hideSelf = false;
    private hideNPCs = false;

    protected override async startUp(): Promise<void> {
        this.readConfig();
    }

    onConfigChanged(event: ConfigChanged): void {
        if (event.getGroup() === EntityHiderPlugin.config.group) this.readConfig();
    }

    private readConfig(): void {
        this.hidePlayers = this.config.hidePlayers();
        this.hideSelf = this.config.hideSelf();
        this.hideNPCs = this.config.hideNPCs();
    }

    hideActor(kind: "player" | "npc", index: number): boolean {
        if (kind === "npc") return this.hideNPCs;
        const self = this.client.playerEcs.getIndexForServerId(this.client.controlledPlayerServerId);
        return index === self ? this.hideSelf : this.hidePlayers;
    }
}
