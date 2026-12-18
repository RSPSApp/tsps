import { strict as assert } from "node:assert";
import { TOA_NEXUS_CRONDIS_DOOR } from "@runelite/api/gameval/ObjectID";
import { KephriWaves, apmekenWarning, prioritizeQuickProceed } from "../game/plugins/toa/ToaEncounter";
import { MenuTargetType } from "../rs/MenuEntry";
import { chooseDefaultMenuEntry, type SimpleMenuEntry } from "../ui/menu/MenuEngine";

const door = { targetType: MenuTargetType.LOC, targetId: TOA_NEXUS_CRONDIS_DOOR, mapX: 55, mapY: 66 };
const menu: SimpleMenuEntry[] = [
    { ...door, option: "Enter", actionIndex: 0 },
    { ...door, option: "Quick-Enter", actionIndex: 1 },
];
assert.equal(chooseDefaultMenuEntry(prioritizeQuickProceed(menu, false))?.option, "Quick-Enter");
assert.equal(prioritizeQuickProceed(menu, true), menu);
assert.equal(menu[0].deprioritized, undefined);
assert.equal(prioritizeQuickProceed([menu[0], { ...menu[1], mapX: 56 }], false)[0], menu[0]);

const waves = new KephriWaves();
waves.update(true, false, [1]);
assert.equal(waves.visible.size, 0, "don't guess wave numbers when enabling mid-phase");
waves.update(false, false, []);
waves.update(true, true, [11, 12]);
assert.deepEqual([...waves.visible], [[11, 1], [12, 1]]);
waves.update(true, false, [12, 13]);
assert.deepEqual([...waves.visible], [[12, 1], [13, 2]]);
waves.update(false, false, [13]);
assert.equal(waves.visible.size, 0);
waves.update(true, true, [14]);
assert.equal(waves.visible.get(14), 1);
assert.equal(apmekenWarning("<col=ff00ff>You sense an issue with the roof supports.</col>"), "Repair the roof supports");
assert.equal(apmekenWarning("You take some potions."), undefined);
