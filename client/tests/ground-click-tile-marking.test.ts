import assert from "node:assert/strict";
import { createCacheVm } from "../scripts/cache/cs2-sweep";
import { createScriptEvent } from "../rs/cs2/Cs2Vm";
import { ClientState } from "../game/ClientState";
import { appendNpcClientOps, appendTileClientOps, clientOwnedOps } from "../game/menu/ClientOwnedOps";
import { MenuTargetType, type OsrsMenuEntry } from "../rs/MenuEntry";
import { worldEntriesToSimple } from "../ui/menu/MenuBridge";
import { chooseDefaultMenuEntry } from "../ui/menu/MenuEngine";

// Desktop has its own "Tile highlighting" (All Settings row 112, varbit 12342 = disabled), on by
// default: login script 876 installs Mark tile for everyone (scripts 4743 and 6681). The cache's
// text for it is "hold shift and right-click the ground", and row 416 says the same for Tag. A left
// click on the ground must keep walking (#11691).

const DESKTOP_ROOT = 161;
const MOBILE_ROOT = 601;
const SHIFT_KEYBIND = 81;

clientOwnedOps.reset();
const { vm } = createCacheVm();
const manager = vm.context.widgetManager;
const vars = vm.context.varManager;
const client: any = {
    minimenuBlockModes: [] as number[],
    settings: { tapToDrop: false },
    varManager: vars,
    widgetManager: manager,
    npcTypeLoader: vm.context.npcTypeLoader,
};
(manager as any).osrsClient = client;

const run = (scriptId: number, ints: number[] = []) => {
    vm.runScriptEvent(createScriptEvent({ args: [scriptId, ...ints] }), 200000);
    assert.equal(vm.lastError, null, `script ${scriptId} failed: ${vm.lastError}`);
};
const base = (option: string): OsrsMenuEntry => ({
    option,
    targetId: -1,
    targetType: MenuTargetType.NONE,
    targetName: "",
    targetLevel: -1,
});
/** The ground's menu, or an optionless NPC's, built in the order the interaction pass builds it. */
const menu = (npc = false) => {
    const entries = [base("Cancel"), base("Walk here")];
    appendTileClientOps(entries, { tileX: 3222, tileY: 3218, plane: 0 }, { osrsClient: client });
    if (npc) {
        appendNpcClientOps(
            entries,
            {
                uid: 42, typeId: 3105, name: "Hans", combatLevel: 0,
                localX: 0, localY: 0, tileX: 3222, tileY: 3218, plane: 0,
            },
            { osrsClient: client },
        );
    }
    const simple = worldEntriesToSimple(entries, { blockModes: client.minimenuBlockModes });
    return { options: simple.map((entry) => entry.option), leftClick: chooseDefaultMenuEntry(simple)?.option };
};

try {
    manager.setRootInterface(DESKTOP_ROOT);
    run(876, [0, 0]);
    assert.equal(vars.getVarbit(12342), 0, "a new player has desktop tile highlighting on");
    assert.deepEqual(
        clientOwnedOps.list("tile").map((op) => op.label),
        ["Mark tile"],
        "the desktop login installs Mark tile",
    );
    assert.equal(menu().leftClick, "Walk here", "a left click on the ground walks");
    assert.deepEqual(menu().options, ["Walk here", "Cancel"], "Mark tile needs shift on desktop");

    vars.setVarbit(11518, 1);
    run(7581);
    assert.deepEqual(menu(true).options, ["Walk here", "Cancel"], "Tag and Tag-All need shift on desktop");

    ClientState.setKeybindState(SHIFT_KEYBIND, true);
    const shifted = menu(true);
    assert.deepEqual([...shifted.options].sort(), ["Cancel", "Mark tile", "Tag", "Tag-All", "Walk here"], "shift adds them");
    assert.equal(shifted.leftClick, "Walk here", "a shift-click still walks: they are right-click options");
    ClientState.setKeybindState(SHIFT_KEYBIND, false);

    // The mobile layout needs no shift: a tap marks while its own mode is on, and walks again once off.
    manager.setRootInterface(MOBILE_ROOT);
    vars.setVarbit(16112, 1);
    run(7587);
    assert.equal(menu().leftClick, "Mark tile", "a tap marks while mobile tile highlighting is on");
    assert.ok(!menu().options.includes("Walk here"), "and does not walk");
    vars.setVarbit(16112, 0);
    run(7587);
    assert.deepEqual(menu().options, ["Walk here", "Cancel"], "switching it off brings Walk here back");
    assert.equal(menu(true).leftClick, "Walk here", "a tap never tags: Tag is a long-press option");
    assert.ok(menu(true).options.includes("Tag"), "and stays in the mobile menu");
} finally {
    ClientState.setKeybindState(SHIFT_KEYBIND, false);
    clientOwnedOps.reset();
}
console.log("desktop tile marking and tagging stay behind shift: ok");
