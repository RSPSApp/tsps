import assert from "node:assert/strict";

import { ClueScrollPlugin } from "../game/plugins/cluescrolls/ClueScrollPlugin";
import { FairyRingPlugin } from "../game/plugins/fairyring/FairyRingPlugin";
import { GroundItemsPlugin } from "../game/plugins/grounditems/GroundItemsPlugin";
import { ImplingsPlugin } from "../game/plugins/implings/ImplingsPlugin";
import { ItemStatsPlugin } from "../game/plugins/itemstats/ItemStatsPlugin";
import { LootTrackerPlugin } from "../game/plugins/loottracker/LootTrackerPlugin";
import { NotesPlugin } from "../game/plugins/notes/NotesPlugin";
import { NpcIndicatorsPlugin } from "../game/plugins/npcindicators/NpcIndicatorsPlugin";
import { PlayerIndicatorsPlugin } from "../game/plugins/playerindicators/PlayerIndicatorsPlugin";
import { PuzzleSolverPlugin } from "../game/plugins/puzzlesolver/PuzzleSolverPlugin";
import { XpTrackerPlugin } from "../game/plugins/xptracker/XpTrackerPlugin";

/**
 * A fresh profile starts with the plugins RuneLite starts with (its PluginDescriptor
 * enabledByDefault at commit 3bcd3ce). A saved choice is kept either way.
 */
const on = (plugin: { descriptor: { name: string; enabledByDefault?: boolean } }) =>
    assert.notEqual(plugin.descriptor.enabledByDefault, false, `${plugin.descriptor.name} is on by default, as RuneLite`);

// On in RuneLite; these started off here.
for (const plugin of [
    XpTrackerPlugin, LootTrackerPlugin, ItemStatsPlugin, NpcIndicatorsPlugin, PlayerIndicatorsPlugin,
    ClueScrollPlugin, FairyRingPlugin, ImplingsPlugin, PuzzleSolverPlugin, NotesPlugin,
]) on(plugin);

assert.equal(GroundItemsPlugin.descriptor.enabledByDefault, false, "Ground Items is opt-in on TSPS");

console.log("runelite-plugin-defaults: ok");
