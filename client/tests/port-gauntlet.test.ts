import { strict as assert } from "node:assert";
import * as ItemID from "@runelite/api/gameval/ItemID";
import { gauntletInventory, gauntletTime } from "../game/plugins/gauntlet/GauntletPlugin";

assert.equal(gauntletTime(1000, true), "10:00");
assert.equal(gauntletTime(750, true), "7:30");
assert.equal(gauntletTime(1, true), "0:01");
assert.equal(gauntletTime(1), "0:00");
assert.equal(gauntletTime(-1, true), "0:00");
assert.equal(gauntletTime(101), "1:00");

const counts = new Map(gauntletInventory([
    { itemId: ItemID.GAUNTLET_CRYSTAL_SHARD_HM, quantity: 120 },
    { itemId: ItemID.GAUNTLET_ORE_HM, quantity: 1 },
    { itemId: ItemID.GAUNTLET_ORE_HM, quantity: 1 },
    { itemId: ItemID.GAUNTLET_RAW_FOOD, quantity: 2 },
    { itemId: ItemID.GAUNTLET_FOOD, quantity: 3 },
    { itemId: 995, quantity: 1000 },
]));
assert.equal(counts.get("Shards"), "120");
assert.equal(counts.get("Ore"), "2");
assert.equal(counts.get("Bark"), "0");
assert.equal(counts.get("Paddlefish"), "5");
