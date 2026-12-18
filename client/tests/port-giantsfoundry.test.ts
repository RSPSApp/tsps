import assert from "node:assert/strict";
import { GIANTS_FOUNDRY_HUD, GIANTS_FOUNDRY_MOULD } from "../runelite/api/gameval/InterfaceID";
import { GIANTS_FOUNDRY_PREFORM } from "../runelite/api/gameval/ItemID";
import * as Var from "../runelite/api/gameval/VarbitID";
import { ConfigManager } from "../runelite/client/config/ConfigManager";
import { CLIENT_TOKEN, PluginInjector } from "../runelite/client/plugins/PluginInjector";
import { GiantsFoundryPlugin, alloyScore, foundryStage, mouldScore } from "../game/plugins/giantsfoundry/GiantsFoundryPlugin";
import { createCacheVm } from "../scripts/cache/cs2-sweep";

async function test() {
    assert.equal(alloyScore([0, 0, 0, 0, 14, 14]), 130);
    assert.equal(mouldScore(new Map([[1625, -4], [1626, 2]]), [1, 5]), 6);
    assert.equal(mouldScore(new Map([[1625, -4], [1626, 2]]), [4, 2]), 0);
    assert.equal(foundryStage(90, 166, 900, () => 1)?.tool.name, "Trip hammer");
    assert.equal(foundryStage(90, 167, 499, () => 1)?.tool.name, "Grindstone");
    assert.equal(foundryStage(90, 167, 750, () => 1)?.state, "hot");
    assert.equal(foundryStage(90, 167, 200, () => 1)?.state, "cold");

    const { vm } = createCacheVm();
    const vars = new Map<number, number>([
        [Var.SLEEPING_GIANTS, 30],
        [Var.GIANTS_FOUNDRY_COMMISSION_WORD_1, 1], [Var.GIANTS_FOUNDRY_COMMISSION_WORD_2, 5],
        [Var.GIANTS_FOUNDRY_ADAMANT_COUNT, 14], [Var.GIANTS_FOUNDRY_RUNE_COUNT, 14],
        [Var.GIANTS_FOUNDRY_PREFORM_DIFICULTY, 90], [Var.GIANTS_FOUNDRY_PREFORM_QUALITY, 60],
        [Var.GIANTS_FOUNDRY_PREFORM_TEMPERATURE, 500],
    ]);
    let worn = false;
    let mounted = GIANTS_FOUNDRY_MOULD;
    let x = 3367;
    const client = {
        isLoggedIn: () => true,
        controlledPlayerServerId: 1,
        playerEcs: { getIndexForServerId: () => 0, getX: () => x * 128, getY: () => 11490 * 128, getLevel: () => 0 },
        varManager: { getVarbit: (id: number) => vars.get(id) ?? 0 },
        cs2Vm: { context: { getStatBoosted: () => 60 } },
        equipment: { findSlotWithItem: (id: number) => worn && id === GIANTS_FOUNDRY_PREFORM ? 3 : undefined },
        widgetManager: { getContainerUidForGroup: (id: number) => id === mounted ? 1 : undefined },
        loaderFactory: {
            getStructTypeLoader: () => vm.context.structTypeLoader,
            getEnumTypeLoader: () => vm.context.enumTypeLoader,
        },
        sceneGeometry: { locsAtTile: (tileX: number, tileY: number, plane: number) =>
            [{ id: tileX === 3372 ? 44631 : 44619, tileX, tileY, plane, shape: 10, rotation: 0 }] },
    };
    const plugin = new PluginInjector(new ConfigManager(undefined)).provide(CLIENT_TOKEN, client).runWith(() => new GiantsFoundryPlugin());
    await plugin.start();
    assert.match(plugin.widgetOverlay.signature(), /Crucible 28\/28 bars · Alloy score 130/);
    assert.match(plugin.widgetOverlay.signature(), /Narrow \+ Heavy/);
    assert.match(plugin.widgetOverlay.signature(), /Forte · .+ \(\+\d+\)/);
    worn = true;
    mounted = GIANTS_FOUNDRY_HUD;
    assert.match(plugin.widgetOverlay.signature(), /Heat the preform at the lava pool/);
    assert.equal(plugin.locOutlines()[0]?.loc.id, 44631);
    vars.set(Var.GIANTS_FOUNDRY_PREFORM_TEMPERATURE, 832);
    assert.match(plugin.widgetOverlay.signature(), /Use the trip hammer/);
    plugin.onScriptPreFired(6122, undefined, [1]);
    assert.match(plugin.widgetOverlay.signature(), /Sweet spot/);
    plugin.onScriptPreFired(6122, undefined, [0]);
    assert.doesNotMatch(plugin.widgetOverlay.signature(), /Sweet spot/);
    x = 3200;
    assert.equal(plugin.widgetOverlay.signature(), "");
    assert.deepEqual(plugin.locOutlines(), []);
    await plugin.stop();
}

void test();
