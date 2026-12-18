import type { ConfigChanged, PluginChanged } from "@runelite/api/events";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { ChatboxPanelManager } from "@runelite/client/game/chatbox/ChatboxPanelManager";
import { Plugin, type PluginDescriptor } from "@runelite/client/plugins/Plugin";
import { CLIENT_TOKEN, inject } from "@runelite/client/plugins/PluginInjector";
import { PluginManager } from "@runelite/client/plugins/PluginManager";
import { CHAT_LINE_REDRAW_SCRIPT } from "../../input/WasdCamera";
import type { OsrsClient } from "../../OsrsClient";
import type { ClientPlugin } from "../ClientPluginManager";
import { FirstPersonPlugin } from "../firstperson/FirstPersonPlugin";
import { WasdCameraPlugin } from "../wasdcamera/WasdCameraPlugin";
import { KeyRemapping } from "./KeyRemapping";
import { KeyRemappingConfig } from "./KeyRemappingConfig";

/** RuneLite's Key Remapping. While it is on, All Settings' WASD Camera does nothing. */
export class KeyRemappingPlugin extends Plugin implements ClientPlugin {
    static descriptor: PluginDescriptor = {
        name: "Key Remapping",
        description: "Allows use of WASD keys for camera movement with 'Press Enter to Chat', and remapping number keys to F-keys. " +
            "Replaces WASD Camera in All Settings while on",
        tags: ["enter", "chat", "wasd", "camera"],
        enabledByDefault: false,
        configKey: "keyremappingplugin",
    };

    static config = KeyRemappingConfig;

    private readonly plugins = inject(PluginManager);
    readonly remapping: KeyRemapping;

    constructor() {
        super();
        const chatbox = inject(ChatboxPanelManager);
        this.remapping = new KeyRemapping(
            inject<OsrsClient>(CLIENT_TOKEN),
            inject(ConfigManager).getConfig(KeyRemappingConfig),
            () => this.plugins.getPlugin(FirstPersonPlugin)?.isActive() === true || chatbox.getCurrentInput() !== undefined,
        );
    }

    protected override async startUp(): Promise<void> {
        this.plugins.getPlugin(WasdCameraPlugin)?.setOverridden(true);
        this.remapping.attach();
    }

    protected override async shutDown(): Promise<void> {
        this.remapping.detach();
        this.plugins.getPlugin(WasdCameraPlugin)?.setOverridden(false);
    }

    onPluginChanged(event: PluginChanged): void {
        const plugin = event.getPlugin();
        if (plugin instanceof WasdCameraPlugin && event.isEnabled()) plugin.setOverridden(true);
    }

    onConfigChanged(event: ConfigChanged): void {
        if (event.getGroup() === KeyRemappingConfig.group) this.remapping.releaseHeld();
    }

    onScriptFinished(scriptId: number): void {
        if (this.isStarted() && scriptId === CHAT_LINE_REDRAW_SCRIPT) this.remapping.chatLineRedrawn();
    }
}
