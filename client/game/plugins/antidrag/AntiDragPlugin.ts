import { ConfigGroup, ConfigItem } from "@runelite/client/config/ConfigItem";
import { Plugin } from "@runelite/client/plugins/Plugin";
import { inject } from "@runelite/client/plugins/PluginInjector";
import { antiDragHoldCycles } from "../../antiDrag";

export class AntiDragPlugin extends Plugin {
    static descriptor = {
        name: "Anti-Drag",
        description: "Require a longer hold before dragging an item.",
        configKey: "antidragplugin",
        enabledByDefault: false,
    };

    static config = ConfigGroup("antidrag", {
        delay: ConfigItem({
            name: "Drag delay",
            description: "Minimum hold in 20 ms steps. The longer of this and the game delay applies.",
            default: 15, range: { min: 0, max: 250 },
        }),
        bypass: ConfigItem({
            name: "Bypass key",
            description: "Hold this key to use only the game's drag delay.",
            enum: { None: 0, Shift: 81, Ctrl: 82 }, default: 0,
        }),
    });

    private readonly config = inject(AntiDragPlugin.config);

    itemDragDelay(keys: readonly number[]): number {
        return antiDragHoldCycles(1, this.config.delay(), 0, this.config.bypass(), code => keys.includes(code));
    }
}
