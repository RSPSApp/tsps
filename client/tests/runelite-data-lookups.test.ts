import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { afterEach, test } from "node:test";
import { HintArrowType } from "@runelite/api/HintArrowType";
import * as ParamID from "@runelite/api/ParamID";
import { Prayer } from "@runelite/api/Prayer";
import { LocalPoint } from "@runelite/api/coords/LocalPoint";
import { WorldPoint } from "@runelite/api/coords/WorldPoint";
import * as DBTableID from "@runelite/api/gameval/DBTableID";
import * as ItemID from "@runelite/api/gameval/ItemID";
import * as VarbitID from "@runelite/api/gameval/VarbitID";
import { ItemStack } from "@runelite/client/game/ItemStack";
import { ItemVariationMapping } from "@runelite/client/game/ItemVariationMapping";
import { SkillIconManager } from "@runelite/client/game/SkillIconManager";
import { asyncBufferedImage } from "@runelite/client/util/AsyncBufferedImage";
import { clearWorldOverlays, loadFromPayload } from "../common/gamemode/GamemodeContentStore";
import { ClientState } from "../game/ClientState";
import { clearHintArrow, hintArrow, setHintArrowNpc, setHintArrowPlayer, setHintArrowTile } from "../game/HintArrow";
import { CacheSystem } from "../rs/cache/CacheSystem";
import { getCacheLoaderFactory } from "../rs/cache/loader/CacheLoaderFactory";
import { DbRepository } from "../rs/config/db/DbRepository";
import { DbRow } from "../rs/config/db/DbRow";
import { DbTableDefinition } from "../rs/config/db/DbTableDefinition";
import { ScriptVarTypeId } from "../rs/config/db/ScriptVarType";
import { SkillId } from "../rs/skill/skills";
import { npcComposition } from "../runelite/impl/ActorImpl";
import { ClientImpl } from "../runelite/impl/ClientImpl";
import { loadCache, loadCacheInfos, loadCacheList } from "../scripts/cache/load-util";

// What plugins look up in the game's data: params, structs, the database, prayers, the hint arrow
// and the minimap. The last tests read the installed cache, and are skipped without one (CI).

const { INTEGER, STRING } = ScriptVarTypeId;

afterEach(() => {
    clearWorldOverlays();
    clearHintArrow();
    Object.assign(ClientState, { destinationX: 0, destinationY: 0, destinationWorldX: 0, destinationWorldY: 0 });
});

// --- Params and structs ----------------------------------------------------------------------------

const params: Record<number, object> = { 1: { defaultInt: 0 }, 2: { defaultInt: -1 }, 3: { defaultString: "none" }, 4: { defaultInt: 7 } };
const loaderFactory = {
    getParamTypeLoader: () => ({ load: (id: number) => params[id] }),
    getStructTypeLoader: () => ({ load: (id: number) => (id === 1136 ? { params: new Map<number, number | string>([[2, 600], [3, "Tier 2"]]) } : undefined) }),
};
const held = { params: new Map<number, number | string>([[1, 50], [3, "here"]]) };

test("a definition's param is its own value, or the param's default", () => {
    const client: any = { loaderFactory, objTypeLoader: { load: (id: number) => ({ id, ...held }) }, locTypeLoader: { load: (id: number) => ({ id, ...held }) } };
    const api = new ClientImpl(client);
    for (const of of [api.getItemDefinition(5)!, api.getObjectDefinition(5)!, npcComposition(client, held as any)]) {
        assert.deepEqual([1, 2, 4].map((id) => of.getIntValue(id)), [50, -1, 7]);
        assert.equal(of.getStringValue(3), "here");
    }
    const bare = npcComposition(client, {} as any);
    assert.equal(bare.getIntValue(1), 0, "not -1: the param says 0");
    assert.equal(bare.getStringValue(3), "none");
});

test("a struct's params are those the scripts read, the server's first", () => {
    const api = new ClientImpl({ loaderFactory } as any);
    assert.equal(api.getStructComposition(1136).getId(), 1136);
    assert.equal(api.getStructComposition(1136).getIntValue(2), 600);
    loadFromPayload({ gamemodeId: "test", datasets: [{ key: "structOverrides", rows: [{ structId: 1136, params: { 2: 500 } }, { structId: 300001, params: { 3: "Sorcerer" } }] }] });
    const struct = api.getStructComposition(1136);
    assert.equal(struct.getIntValue(2), 500, "the server's");
    assert.equal(struct.getStringValue(3), "Tier 2", "the cache's, which the server left");
    assert.equal(struct.getIntValue(4), 7, "the param's default");
    assert.equal(api.getStructComposition(300001).getStringValue(3), "Sorcerer", "a struct only the server has");
});

test("a struct looked up before the cache has loaded is an empty one", () => {
    const struct = new ClientImpl({} as any).getStructComposition(5);
    assert.deepEqual([struct.getId(), struct.getIntValue(2), struct.getStringValue(3)], [5, -1, ""]);
});

// --- The database -----------------------------------------------------------------------------------

/** Table 9: a name, then pairs of (item, how many) that are (995, 1) unless a row says otherwise, then a column without a default. */
function database() {
    const table = new DbTableDefinition(9);
    table.setColumn({ columnId: 0, types: [STRING] });
    table.setColumn({ columnId: 1, types: [INTEGER, INTEGER], defaultValues: [995, 1] });
    const row = (id: number, name: string, pairs?: number[]) => {
        const made = new DbRow(id);
        made.tableId = 9;
        made.setColumn({ columnId: 0, types: [STRING], values: [name] });
        if (pairs) made.setColumn({ columnId: 1, types: [INTEGER, INTEGER], values: pairs });
        return made;
    };
    const db = new DbRepository({} as any);
    Object.assign(db, { ensureLoaded: () => {} });
    Object.assign(db, { tables: new Map([[9, table]]), rowsByTable: new Map([[9, [row(70, "one", [379, 3, 385, 4]), row(71, "two")]]]) });
    (db as any).rowsById = new Map(db.getRows(9).map((held) => [held.id, held]));
    return new ClientImpl({ cs2Vm: { context: { dbRepository: db } } } as any);
}

test("a database field is one part of every value its column holds", () => {
    const api = database();
    assert.deepEqual(api.getDBTableField(70, 0, 0), ["one"]);
    assert.deepEqual(api.getDBTableField(70, 1, 0), [379, 385]);
    assert.deepEqual(api.getDBTableField(70, 1, 1), [3, 4]);
    assert.deepEqual(api.getDBTableField(71, 1, 0), [995], "the table's default");
    assert.deepEqual(api.getDBTableField(70, 5, 0), [], "no such column");
    assert.throws(() => api.getDBTableField(70, 1, 2), /no part 2/);
    assert.throws(() => api.getDBTableField(12345, 0, 0), /no database row 12345/);
});

test("database rows are found by one part of a value", () => {
    const api = database();
    assert.deepEqual(api.getDBTableRows(9), [70, 71]);
    assert.deepEqual(api.getDBTableRows(10), []);
    assert.deepEqual(api.getDBRowsByValue(9, 0, 0, "two"), [71]);
    assert.deepEqual(api.getDBRowsByValue(9, 1, 0, 385), [70], "in any of the values");
    assert.deepEqual(api.getDBRowsByValue(9, 1, 1, 385), [], "but not in another part");
    assert.deepEqual(api.getDBRowsByValue(9, 1, 0, 995), [71], "a default counts");
    for (const part of [-1, 2]) assert.throws(() => api.getDBRowsByValue(9, 1, part, 385), /no part/);
});

test("a row the server sent is read in place of the cache's", () => {
    const api = database();
    loadFromPayload({ gamemodeId: "test", datasets: [{ key: "dbRowOverrides", rows: [{ rowId: 70, tableId: 9, columns: { 0: ["sent"] } }, { rowId: 340000, tableId: 9, columns: { 1: [1, 2, 3, 4] } }] }] });
    assert.deepEqual(api.getDBTableField(70, 0, 0), ["sent"]);
    assert.deepEqual(api.getDBTableField(70, 1, 0), [995], "a column it lacks has the default, not the cache row's");
    assert.deepEqual(api.getDBTableField(340000, 1, 1), [2, 4], "a row only the server has");
});

// --- The player's state ----------------------------------------------------------------------------

test("a prayer is on while its varbit is 1", () => {
    const varbits = new Map<number, number>([[VarbitID.PRAYER_PROTECTFROMMELEE, 1]]);
    const api = new ClientImpl({ varManager: { getVarbit: (id: number) => varbits.get(id) ?? 0 } } as any);
    assert.ok(api.isPrayerActive(Prayer.PROTECT_FROM_MELEE));
    assert.ok(!api.isPrayerActive(Prayer.PIETY));
    assert.equal(new Set(Object.values(Prayer)).size, Object.keys(Prayer).length, "each has its own");
});

test("the destination is the red flag's tile, or nothing", () => {
    const api = new ClientImpl({ playerEcs: { getIndexForServerId: () => undefined } } as any);
    assert.equal(api.getLocalDestinationLocation(), null);
    ClientState.baseX = ClientState.baseY = 3200;
    ClientState.setDestination(50, 40);
    const scene = () => [api.getLocalDestinationLocation()?.getSceneX(), api.getLocalDestinationLocation()?.getSceneY()];
    assert.deepEqual(scene(), [50, 40]);
    assert.ok(api.getLocalDestinationLocation()!.equals(api.getLocalDestinationLocation()), "plugins compare it with the last one");
    ClientState.baseX = 3240;
    assert.deepEqual(scene(), [10, 40], "the scene moved during the walk");
    ClientState.baseX = 3256;
    assert.equal(api.getLocalDestinationLocation(), null, "out of the scene");
});

test("the hint arrow tells what it points at", () => {
    ClientState.baseX = ClientState.baseY = 3200;
    const player = { getId: () => 12 };
    const client: any = { playerEcs: { getIndexForServerId: () => undefined }, npcEcs: undefined };
    const api = new ClientImpl(client);
    const state = () => [api.hasHintArrow(), api.getHintArrowType(), api.getHintArrowPoint()];
    assert.deepEqual(state(), [false, HintArrowType.NONE, null]);

    setHintArrowTile(3210, 3211, 100, (2 << 2) | 1);
    assert.deepEqual(state(), [true, HintArrowType.COORDINATE, new WorldPoint(3210, 3211, 1)], "the server's arrow too");
    setHintArrowNpc(4);
    assert.deepEqual(state(), [true, HintArrowType.NPC, null], "the tile is the last arrow's");
    setHintArrowPlayer(4);
    assert.deepEqual(state(), [true, HintArrowType.PLAYER, null]);

    api.setHintArrow(player as any);
    assert.deepEqual([hintArrow.type, hintArrow.playerId], [HintArrowType.PLAYER, 12]);
    assert.equal(api.getHintArrowNpc(), null);
    api.setHintArrow(LocalPoint.fromScene(20, 30));
    assert.deepEqual(api.getHintArrowPoint(), new WorldPoint(3220, 3230, ClientState.plane));
});

test("the camera's yaw counts 16384 to a turn, and the minimap tells its zoom", () => {
    const camera = { yaw: 0 }, api = new ClientImpl({ camera, minimapZoom: 5.5 } as any);
    const yaws = [0, 512, 1024, 1536].map((yaw) => {
        camera.yaw = yaw;
        return [api.getCameraYaw(), api.getCameraYawTarget()];
    });
    // Within a few units: the minimap's own sum is that rough.
    const near = [0, 12288, 8192, 4096];
    yaws.forEach((both, at) => both.forEach((yaw) => assert.ok(Math.min(Math.abs(yaw - near[at]), 16384 - Math.abs(yaw - near[at])) <= 8, `${yaw} is about ${near[at]}`)));
    assert.equal(api.getMinimapZoom(), 5.5);
});

test("a script event's own widgets are at hand", () => {
    const active = { uid: 5, isHidden: false }, dot = { uid: 6, isHidden: false };
    const api = new ClientImpl({ widgetManager: {}, cs2Vm: { activeWidget: active, dotWidget: dot } } as any);
    assert.equal(api.getScriptActiveWidget()!.getId(), 5);
    assert.equal(api.getScriptDotWidget()!.getId(), 6);
    assert.equal(new ClientImpl({ cs2Vm: { activeWidget: null, dotWidget: null } } as any).getScriptActiveWidget(), null);
});

// --- Client classes --------------------------------------------------------------------------------

test("an item stack, and the variations of an item", () => {
    const stack = new ItemStack(995, 12);
    assert.deepEqual([stack.getId(), stack.getQuantity()], [995, 12]);
    const base = ItemVariationMapping.map(ItemID._1DOSE1ATTACK);
    assert.equal(base, ItemVariationMapping.map(ItemID._4DOSE1ATTACK));
    assert.ok(ItemVariationMapping.getVariations(base).includes(ItemID._1DOSE1ATTACK));
    assert.deepEqual(ItemVariationMapping.getVariations(123456), [123456]);
});

/** Canvases that remember what was drawn onto them. */
async function withCanvases(run: () => void | Promise<void>): Promise<void> {
    const before = (globalThis as any).document;
    (globalThis as any).document = {
        createElement: () => {
            const drawn: unknown[][] = [];
            return { width: 0, height: 0, drawn, toDataURL: () => `data:${drawn.length}`, getContext: () => ({ drawImage: (...args: unknown[]) => void drawn.push(args) }) };
        },
    };
    try {
        await run();
    } finally {
        (globalThis as any).document = before;
    }
}

test("a skill's icon is the game's, 25 pixels or 16, and one image for everyone", () => withCanvases(async () => {
    const asked: [number, number, (icon: any) => void][] = [];
    const icons = new SkillIconManager({ getSpriteAsync: (...args: any) => void asked.push(args) } as any);
    const small: any = icons.getSkillImage(SkillId.Slayer, true), big: any = icons.getSkillImage(SkillId.Slayer);
    assert.deepEqual([small.width, small.height, big.width, big.height], [16, 16, 25, 25]);
    assert.deepEqual(asked.map(([sprite, frame]) => [sprite, frame]), [[216, 0]], "one sprite for both");
    assert.equal(big.drawn.length + small.drawn.length, 0, "empty until it loads");
    const icon = { width: 23, height: 21 };
    asked[0][2](icon);
    assert.deepEqual(big.drawn, [[icon, 1, 2]], "in the middle");
    await Promise.resolve();
    assert.equal(small.drawn.length, 1);
    assert.equal(icons.getSkillImage(SkillId.Slayer), big);
    assert.equal(icons.getSkillImage(SkillId.Slayer, true), small);
    const shown: any = {}, later: any = icons.getSkillImage(SkillId.Slayer, true);
    later.addTo(shown);
    assert.equal(shown.src, "data:1", "the small one can be shown after it loaded, too");
    const first: any = icons.getSkillImage(SkillId.Attack), after: any = icons.getSkillImage(SkillId.Attack, true);
    asked[1][2](icon);
    await Promise.resolve();
    assert.ok(first.isLoaded() && after.isLoaded());
}));

test("addTo fills an <img> now or once the image is there", () => withCanvases(() => {
    const image = asyncBufferedImage(3, 3), early: any = {}, late: any = {};
    image.addTo(early);
    assert.equal(early.src, undefined);
    image.loaded();
    image.addTo(late);
    assert.deepEqual([early.src, late.src], ["data:0", "data:0"]);
}));

// --- The installed cache ----------------------------------------------------------------------------

const noCache = !fs.existsSync(path.resolve(__dirname, "../../server/caches/caches.json")) && "no server/caches";

test("the installed cache answers as plugins ask it", { skip: noCache }, () => {
    const info = loadCacheList(loadCacheInfos()).latest, files = CacheSystem.fromFiles(info, loadCache(info).files);
    const factory: any = getCacheLoaderFactory(info, files), dbRepository = new DbRepository(files);
    const api = new ClientImpl({ loaderFactory: factory, objTypeLoader: factory.getObjTypeLoader(), cs2Vm: { context: { dbRepository } } } as any);

    const { Quest, SlayerTask } = DBTableID;
    const [cook] = api.getDBRowsByValue(Quest.ID, Quest.COL_DISPLAYNAME, 0, "Cook's Assistant");
    assert.deepEqual(api.getDBTableField(cook, Quest.COL_DISPLAYNAME, 0), ["Cook's Assistant"]);
    assert.ok(api.getDBTableRows(Quest.ID).includes(cook));
    // Max Hit: the player's Slayer task, by its number.
    const [task] = api.getDBRowsByValue(SlayerTask.ID, SlayerTask.COL_ID, 0, 1);
    assert.equal(api.getDBTableField(task, SlayerTask.COL_NAME_UPPERCASE, 0)[0], "Monkeys");

    assert.ok(api.getItemCount() > 30_000);
    assert.equal(api.getItemDefinition(ItemID.SPADE)!.getIntValue(ParamID.CLUE_SCROLL), -1);
    assert.ok([...Array(8000).keys()].some((id) => api.getStructComposition(id).getStringValue(ParamID.ATTACK_STYLE_NAME) === "Accurate"));
});
