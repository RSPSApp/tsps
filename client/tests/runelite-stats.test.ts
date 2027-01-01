import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { EquipmentInventorySlot } from "@runelite/api/EquipmentInventorySlot";
import { WorldPoint } from "@runelite/api/coords/WorldPoint";
import { GRACEFUL_HOOD, GRACEFUL_HOOD_WORN } from "@runelite/api/gameval/ItemID";
import { ClientThread } from "@runelite/client/callback/ClientThread";
import { ItemEquipmentStats } from "@runelite/client/game/ItemEquipmentStats";
import { ItemManager } from "@runelite/client/game/ItemManager";
import { NPCManager } from "@runelite/client/game/NPCManager";
import { CacheSystem } from "../rs/cache/CacheSystem";
import { PostProcessedObjTypeLoader } from "../rs/config/objtype/ObjTypeLoader";
import { getCacheLoaderFactory } from "../rs/cache/loader/CacheLoaderFactory";
import { WorldMapState } from "../rs/map/WorldMapArea";
import { ClientImpl } from "../runelite/impl/ClientImpl";
import { loadCache, loadCacheInfos, loadCacheList } from "../scripts/cache/load-util";

// Item stats, NPC health and the world map, from the installed cache.

const noCache = !fs.existsSync(path.resolve(__dirname, "../../server/caches/caches.json")) && "no server/caches";
const WHIP = 4151, NOTED_WHIP = 4152, WHIP_PLACEHOLDER = 14032, RUNITE_LIMBS = 9431, HELD_CAKE = 23108, CHISEL = 1755, ARROWS = 892, ANGUISH = 19547, AHRIMS_TOP = 4712, BLOWPIPE = 12926, SWAMP_LIZARD = 10149, UNKNOWN = 999_999;

let files: CacheSystem | undefined;
function cache() {
    const info = loadCacheList(loadCacheInfos()).latest;
    files ??= CacheSystem.fromFiles(info, loadCache(info).files);
    return { files, factory: getCacheLoaderFactory(info, files) as any };
}

function itemManager() {
    const { factory } = cache(), objTypeLoader = factory.getObjTypeLoader();
    const api = new ClientImpl({ loaderFactory: factory, objTypeLoader } as any);
    return new ItemManager(api, new ClientThread(), () => undefined, () => undefined, () => "", (id) => objTypeLoader.load(id));
}

test("what an item gives while worn", { skip: noCache }, () => {
    const items = itemManager(), worn = (id: number) => items.getItemStats(id)!.getEquipment()!;
    const whip = items.getItemStats(WHIP)!;
    assert.deepEqual([whip.isEquipable(), whip.getWeight(), whip.getGeLimit()], [true, 0.453, 0]);
    assert.deepEqual([worn(WHIP).getSlot(), worn(WHIP).getAslash(), worn(WHIP).getStr(), worn(WHIP).getAspeed(), worn(WHIP).isTwoHanded()],
        [EquipmentInventorySlot.WEAPON, 82, 82, 4, false]);
    assert.ok(worn(BLOWPIPE).isTwoHanded());
    assert.ok(!worn(AHRIMS_TOP).isTwoHanded(), "a body that covers the arms is not");
    // Ammunition and other worn items keep their ranged strength in different places. A salamander's is its tar's.
    assert.deepEqual([ARROWS, ANGUISH, BLOWPIPE, SWAMP_LIZARD].map((id) => worn(id).getRstr()), [49, 5, 20, 0]);
    assert.deepEqual([worn(AHRIMS_TOP).getMdmg(), worn(AHRIMS_TOP).getAspeed()], [1, 0], "in percent, and no weapon");
    assert.deepEqual([items.getItemStats(CHISEL)!.isEquipable(), items.getItemStats(CHISEL)!.getEquipment()], [false, null]);
    assert.deepEqual([RUNITE_LIMBS, HELD_CAKE].map((id) => items.getItemStats(id)!.isEquipable()), [false, true], "a slot, but no way to wear it");
    assert.deepEqual([worn(WHIP_PLACEHOLDER).getStr(), items.getItemStats(GRACEFUL_HOOD_WORN)], [82, items.getItemStats(GRACEFUL_HOOD)]);
    assert.deepEqual([NOTED_WHIP, UNKNOWN, -1].map((id) => items.getItemStats(id)), [null, null, null]);
});

test("a free world still tells what members wear", { skip: noCache }, () => {
    const loader = cache().factory.getObjTypeLoader();
    try {
        PostProcessedObjTypeLoader.membersWorld = false;
        loader.clearCache();
        assert.equal(itemManager().getItemStats(WHIP)?.getEquipment()?.getStr(), 82);
    } finally {
        PostProcessedObjTypeLoader.membersWorld = true;
        loader.clearCache();
    }
});

test("the cache agrees with the server's own list of weapons", { skip: noCache }, () => {
    const items = itemManager();
    const list: Record<string, { attack_speed: number; bonuses: Record<string, number> }> =
        JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../server/data/definitions/weapon-stats.json"), "utf8"));
    const fields = {
        attack_stab: "getAstab", attack_slash: "getAslash", attack_crush: "getAcrush", attack_magic: "getAmagic", attack_ranged: "getArange",
        defence_stab: "getDstab", defence_slash: "getDslash", defence_crush: "getDcrush", defence_magic: "getDmagic", defence_ranged: "getDrange",
        melee_strength: "getStr", ranged_strength: "getRstr", magic_damage: "getMdmg", prayer: "getPrayer",
    } as const;
    const wrong: Record<string, number> = {};
    for (const [id, { attack_speed, bonuses }] of Object.entries(list)) {
        const worn = items.getItemStats(Number(id))?.getEquipment();
        const differs = !worn ? ["worn"] : Object.entries(fields).filter(([name, get]) => worn[get]() !== (bonuses[name] ?? 0)).map(([name]) => name);
        if (worn && attack_speed !== undefined && worn.getAspeed() !== attack_speed) differs.push("attack_speed");
        for (const name of differs) wrong[name] = (wrong[name] ?? 0) + 1;
    }
    // Broken tools, retired items and event costumes differ. A swapped or missing param differs for hundreds.
    for (const [name, count] of Object.entries(wrong)) assert.ok(count < 100, `${name}: ${count} of ${Object.keys(list).length} differ`);
});

test("the stats a plugin puts together", () => {
    const builder = ItemEquipmentStats.builder().str(5).aspeed(4).isTwoHanded(true), first = builder.build();
    builder.str(6);
    assert.deepEqual([first.getStr(), first.getAspeed(), first.isTwoHanded(), first.getPrayer(), builder.build().getStr()], [5, 4, true, 0, 6]);
});

test("an NPC's health", { skip: noCache }, () => {
    const CORP = 319, VORKATH = 8060, BANKER = 1613;
    const npcs = new NPCManager({ npcTypeLoader: cache().factory.getNpcTypeLoader() });
    assert.deepEqual([CORP, VORKATH, BANKER, -1, UNKNOWN].map((id) => npcs.getHealth(id)), [2000, 460, null, null, null]);
    assert.equal(new NPCManager({} as any).getHealth(CORP), null, "while the cache loads");
});

test("the world map's place, zoom and area", { skip: noCache }, () => {
    const state = WorldMapState.load(cache().files), client: any = { worldMapState: state }, map = new ClientImpl(client).getWorldMap();
    const at = () => [map.getWorldMapPosition().getX(), map.getWorldMapPosition().getY()];
    state.setCurrentMapAreaId(state.mainArea!.id);
    state.setDisplayPosition(3200, 3200);
    state.setZoomPercentage(100, true);
    assert.deepEqual([at(), map.getWorldMapZoom()], [[3200, 3200], 4]);
    state.setZoomPercentage(200);
    state.cycle();
    assert.ok(map.getWorldMapZoom() > 4 && map.getWorldMapZoom() < 8, "what is drawn, while it zooms");
    assert.deepEqual([map.getWorldMapData().surfaceContainsPosition(3222, 3218), map.getWorldMapData().surfaceContainsPosition(3222, 9618)], [true, false]);
    map.setWorldMapPositionTarget(new WorldPoint(3222, 9618, 0));
    for (let i = 0; i < 50; i++) state.cycle();
    assert.deepEqual(at(), [3200, 3200]);
    map.setWorldMapPositionTarget(new WorldPoint(3222, 3218, 0));
    for (let i = 0; i < 50; i++) state.cycle();
    assert.deepEqual(at(), [3222, 3218]);
    client.worldMapState = WorldMapState.empty();
    assert.deepEqual(at(), [0, 0], "another cache, another map");
    const none = new ClientImpl({ worldMapState: WorldMapState.empty() } as any).getWorldMap();
    assert.equal(none.getWorldMapData().surfaceContainsPosition(3222, 3218), false, "before the map has loaded");
});
