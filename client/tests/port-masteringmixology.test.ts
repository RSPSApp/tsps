import assert from "node:assert/strict";
import { MM_OVERLAY } from "../runelite/api/gameval/InterfaceID";
import * as Var from "../runelite/api/gameval/VarbitID";
import { VFX_MACHINERY_ALCHEMY01_ALEMBIC01 } from "../runelite/api/gameval/SpotanimID";
import { ConfigManager } from "../runelite/client/config/ConfigManager";
import { CLIENT_TOKEN, PluginInjector } from "../runelite/client/plugins/PluginInjector";
import { MasteringMixologyPlugin, neededLevers } from "../game/plugins/masteringmixology/MasteringMixologyPlugin";
import { setClientCycleProvider } from "../network/serverConnection/timing";
import { state } from "../network/serverConnection/state";
import { createCacheVm } from "../scripts/cache/cs2-sweep";

async function test() {
    assert.deepEqual(neededLevers("MMA", "M", [20, 10, 0]), ["M", "A"]);
    assert.deepEqual(neededLevers("MAL", "LA", [10, 10, 10]), ["M"]);
    assert.deepEqual(neededLevers("AAM", "AL", [30, 30, 30]), []);
    assert.deepEqual(neededLevers("MMA", "A", [19, 10, 0]), []);

    const { vm } = createCacheVm();
    const vars = new Map<number, number>([
        [Var.MM_LAB_ORDER_1_TYPE, 5], [Var.MM_LAB_ORDER_1_MODIFIER, 3],
        [Var.MM_AVAILABLE_MOX, 10], [Var.MM_AVAILABLE_AGA, 20], [Var.MM_HERB_READY_1, 1],
        [Var.MM_LAB_ALEMBIC_POTION, 5],
    ]);
    let x = 1392;
    let cycle = 100;
    setClientCycleProvider(() => cycle);
    const client = {
        isLoggedIn: () => true,
        controlledPlayerServerId: 1,
        playerEcs: { getIndexForServerId: () => 0, getX: () => x * 128, getY: () => 9325 * 128, getLevel: () => 0 },
        varManager: { getVarbit: (id: number) => vars.get(id) ?? 0 },
        cs2Vm: { context: { getStatBoosted: () => 75 } },
        enumTypeLoader: vm.context.enumTypeLoader,
        objTypeLoader: vm.context.objTypeLoader,
        sceneGeometry: {
            locsAtTile: (tileX: number, tileY: number, plane: number) => {
                const id = new Map([[1399, 55396], [1395, 54868], [1394, 54867], [1391, 55391]]).get(tileX);
                return id ? [{ id, tileX, tileY, plane, shape: 10, rotation: 0 }] : [];
            },
        },
    };
    const plugin = new PluginInjector(new ConfigManager(undefined)).provide(CLIENT_TOKEN, client).runWith(() => new MasteringMixologyPlugin());
    const listeners = state.spotListeners.size;
    await plugin.start();
    assert.match(plugin.widgetOverlay.signature(), /Azure aura mix · AAM · Alembic/);
    assert.match(plugin.widgetOverlay.signature(), /Digweed · north-east/);
    assert.deepEqual(plugin.locOutlines().map(({loc}) => loc.id), [54867, 54868, 55391, 55396]);
    const text = {
        text: "Azure aura mix", parentUid: (882 << 16) | 2, groupId: MM_OVERLAY, width: 150, height: 15,
        lineHeight: 15, font: { measure: (value: string) => value.length * 5, lineHeight: 15, ascent: 10 },
    };
    assert.equal(plugin.widgetDisplayText(text)?.text, "Azure aura mix [AAM]");
    assert.equal(plugin.widgetDisplayText({ ...text, width: 20 }), undefined);
    const cue = { spotId: VFX_MACHINERY_ALCHEMY01_ALEMBIC01, tile: { x: 1391, y: 9326 }, delay: 30 };
    for (const listener of state.spotListeners) listener(cue);
    assert.doesNotMatch(plugin.widgetOverlay.signature(), /Quick action/);
    cycle = 130;
    assert.match(plugin.widgetOverlay.signature(), /Quick action · Alembic/);
    assert.equal(plugin.locOutlines().find(({loc}) => loc.id === 55391)?.color, 0x68e7ff);
    cycle = 160;
    assert.doesNotMatch(plugin.widgetOverlay.signature(), /Quick action/);
    x = 1370;
    assert.equal(plugin.widgetOverlay.signature(), "");
    assert.deepEqual(plugin.locOutlines(), []);
    await plugin.stop();
    assert.equal(state.spotListeners.size, listeners);
    setClientCycleProvider(undefined);
}

void test();
