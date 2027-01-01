import { ClientPluginManager, type ClientPlugin } from "../game/plugins/ClientPluginManager";
import assert from "node:assert/strict";
import { actorMove } from "../content/ActorMove";
import { setCombatLevel, varbitForScript } from "../content/CombatLevel";
import { follow, followedPlace, isRaised, placeOf, raisedDeck } from "../content/Hooks";
import { windows } from "../content/Windows";
import { pluginOrbs } from "../content/Orb";
import { loadPluginContent } from "../content/PluginContent";
import { addQuestRows } from "../content/Quests";
import { buttons } from "../content/Buttons";
import { seatedAction, withSeatedActions } from "../content/Seats";
import { prepareShot } from "../content/Shots";
import { skillsTab } from "../content/SkillsTab";
import { keepsNpcs, minimapView, viewCorner, viewRange } from "../content/Views";
import { VARBIT_COMBATLEVEL_TRANSMIT, VARC_COMBAT_LEVEL } from "../common/vars";
import { VarManager } from "../rs/config/vartype/VarManager";

// What the client makes of plugins' rows (client/content/).

const manager = new ClientPluginManager();
const client: any = ((globalThis as any).__osrsClient = { clientPlugins: manager });

// A quest has the number that the server gave it.
{
    loadPluginContent([{ kind: "reset" }, { kind: "quest", rowId: 70000, id: 226, name: "Testing", endState: 2, varp: 4000, points: 1, members: true, difficulty: 0, length: 0 }]);
    const table: any[] = [{ id: 1 }];
    addQuestRows(new Map([[0, table]]));
    assert.deepEqual([table[1].id, table[1].getColumn(0).values], [70000, [226]]);
}

// The copies for somebody who sits go when the client reads its sequences again.
{
    const POSE = 900, SHOT = 426, ACTION = 711;
    let known = new Map<number, any>(), length = 2;
    const load = (id: number) => {
        if (!known.has(id)) known.set(id, { frameIds: [1], frameLengths: [length], masks: id === SHOT ? [1] : undefined });
        return known.get(id);
    };
    const source = { load, clearCache() {}, getCount: () => 1000 };
    client.seqTypeLoader = withSeatedActions(source as any);
    assert.equal(seatedAction(ACTION, POSE, -1), ACTION, "nobody says that this is a seat");
    manager.add({ seatedPoses: { is: (pose) => pose === POSE } });
    const seated = seatedAction(ACTION, POSE, -1);
    assert.notEqual(seated, ACTION);
    assert.equal(source.load, load);
    assert.deepEqual([client.seqTypeLoader.load(seated).frameLengths, client.seqTypeLoader.load(seated).masks], [[2], [1]]);
    assert.equal(client.seqTypeLoader.load(seated), client.seqTypeLoader.load(seated));
    known = new Map();
    length = 5;
    assert.deepEqual(client.seqTypeLoader.load(seated).frameLengths, [5]);
    manager.replace([]);
    assert.equal(seatedAction(ACTION, POSE, -1), ACTION);
}

// The total level is right after each level, also when the game's own new total is what the text already said.
{
    const TOTAL_TEXT = (320 << 16) | 32, widgets = new Map<number, any>();
    const widget = (uid: number) => widgets.get(uid) ?? widgets.set(uid, { uid, children: [], text: "" }).get(uid);
    client.widgetManager = { getWidgetByUid: widget, isEffectivelyHidden: (uid: number) => uid >> 16 !== 320, allocateDynamicUid: () => 1 };
    client.widgetManager = new Proxy(client.widgetManager, { get: (own, name) => own[name] ?? (() => undefined) });
    client.skillsMap = new Map(Array.from({ length: 24 }, (_, id) => [id, { currentLevel: 2, baseLevel: 2, xp: 0 }]));
    client.skillsMap.set(60, { currentLevel: 1, baseLevel: 1, xp: 0 });
    loadPluginContent([{ kind: "reset" }, { kind: "skill", clientId: 60, name: "Testing", icon: 1 }]);
    const shows = (written: string) => {
        widget(TOTAL_TEXT).text = written;
        skillsTab.widgetOverlay!.signature!({} as any);
        return widget(TOTAL_TEXT).text;
    };
    assert.equal(shows("Total level: 48"), "Total level: 49");
    client.skillsMap.set(0, { currentLevel: 3, baseLevel: 3, xp: 0 });
    assert.equal(shows("Total level: 49"), "Total level: 50");
    assert.equal(shows("Total level: 50"), "Total level: 50");
}

// The game's scripts get the whole combat level, also when the varbit is too small for it, and hear of each new one.
{
    const PACKED = 2, OTHER = 2000, vars = new VarManager({ load: (id: number) => (id === VARBIT_COMBATLEVEL_TRANSMIT ? { baseVar: 1, startBit: PACKED, endBit: PACKED + 6 } : undefined) } as any);
    let heard = 0;
    vars.setVarp(1, OTHER << 16 | 1);
    vars.onVarpChange = (id) => { heard += Number(id === 1); };
    loadPluginContent([{ kind: "reset" }, { kind: "combatSkill", clientId: 60 }]);
    for (const [level, packed] of [[126, 126], [127, 127], [128, 127], [137, 127], [138, 127], [126, 126]]) {
        const before = heard;
        setCombatLevel(vars, level);
        assert.equal(varbitForScript(vars, VARBIT_COMBATLEVEL_TRANSMIT), level);
        assert.equal(vars.getVarcInt(VARC_COMBAT_LEVEL), level);
        assert.equal(vars.getVarbit(VARBIT_COMBATLEVEL_TRANSMIT), packed);
        assert.equal(vars.getVarp(1) & ~(127 << PACKED), OTHER << 16 | 1, "its neighbours are left alone");
        assert.equal(heard, before + 1, `level ${level} is heard once`);
        setCombatLevel(vars, level);
        assert.equal(heard, before + 1, "the same level again is no news");
    }
    // Without such a skill the varbit is all there is.
    loadPluginContent([{ kind: "reset" }]);
    vars.setVarcInt(VARC_COMBAT_LEVEL, 50);
    assert.equal(varbitForScript(vars, VARBIT_COMBATLEVEL_TRANSMIT), 126);
}

// ---- What a client plugin takes part in (Hooks.ts) ----

const STILL = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
/** Two decks, a quarter of the world apart, with players 0 and 1 on the first one, player 2 on the second and player 3 ashore. NPC 0 is on the first. */
function world() {
    const at = [[4.5, 4.5, 7], [6.5, 4.5, 7], [4.5, 4.5, 8], [50.5, 50.5, -1]], moved = [...STILL];
    moved[12] = 100;
    moved[14] = 200;
    const actors = { getX: (i: number) => at[i][0] * 128, getY: (i: number) => at[i][1] * 128, getLevel: () => 0, getWorldViewId: (i: number) => at[i][2] };
    const osrsClient: any = {
        clientPlugins: manager,
        playerEcs: { ...actors, getIndexForServerId: (id: number) => (id < at.length ? id : undefined) }, controlledPlayerServerId: 0,
        npcEcs: { ...actors, getMapId: () => 0, getRotation: () => 0, getEcsIdForServer: (id: number) => (id < 1 ? id : undefined) },
        camera: { viewMatrix: STILL }, camFollowHeight: 10,
    };
    return { osrsClient, worldEntityAnimator: { getTransform: () => moved, getMovement: () => moved }, sampleHeightAtExactPlane: () => 0 } as any;
}
const deck = (up: number) => ({ up, over: up, x: 0, z: 0, deckX: 0, deckY: 0 });
const decks = (entity: number, up: number): ClientPlugin["raisedDecks"] => ({ owns: (config) => config === entity * 100, update: () => {}, at: (index) => (index === entity ? deck(up) : undefined), all: () => [deck(up)] });
/** Player 0 sits a tile up and two tiles to the side. */
const seat = [...STILL];
seat[12] = 2;
seat[13] = -1;
const sits: ClientPlugin["actorTransform"] = (_host, { kind, index }) => (kind === "player" && index === 0 ? { body: seat, feet: seat } : undefined);
const round = (move: ArrayLike<number> | undefined) => move && [move[12], move[13], move[14]].map((value) => Math.round(value * 100) / 100);

// Two on one deck, one of them in a seat: each has the move of their own, for their model and for what is drawn on them.
{
    const host = world(), player = (index: number) => ({ kind: "player" as const, index }), npc = { kind: "npc" as const, index: 0 };
    for (const point of ["body", "feet"] as const) assert.equal(actorMove(host, player(0), point), undefined, "without a plugin everybody has the move of the deck, as the renderer gives it");
    manager.add({ raisedDecks: decks(7, 5), actorTransform: sits });
    for (const point of ["body", "feet"] as const) {
        assert.deepEqual(round(actorMove(host, player(0), point)), [102, -1, 200]);
        assert.deepEqual(round(actorMove(host, player(1), point)), [100, 0, 200], "who isn't in the seat only has the move of the deck");
        assert.deepEqual(round(actorMove(host, npc, point)), [100, 0, 200]);
        assert.equal(actorMove(host, player(2), point), undefined, "on another deck");
        assert.equal(actorMove(host, player(3), point), undefined, "ashore");
    }
    assert.deepEqual(placeOf(host, player(0)), { x: 106.5, z: 204.5, up: 6 });
    assert.deepEqual(placeOf(host, player(1)), { x: 106.5, z: 204.5, up: 5 });
    // A shot leaves from who fires it, and from nobody else that is near.
    const projectileManager: any = { renderer: host, projectiles: new Map(), getGroundHeight: () => 0, resolveEndpointPosition: () => ({ x: 0, y: 0, ground: 0 }) };
    const shot = (source: any, target: any) => prepareShot(projectileManager, { projectileId: 1, sourceHeight: 0, endHeight: 0, source: { tileX: 1, tileY: 1, plane: 0, actor: source }, target: { tileX: 1, tileY: 1, plane: 0, actor: target } } as any).shot;
    assert.deepEqual([shot({ kind: "player", serverId: 0 }, undefined)].map(({ source, sourceHeight }) => [source.tileX, source.tileY, sourceHeight]), [[106, 204, 6 * 128]]);
    assert.deepEqual([shot({ kind: "player", serverId: 3 }, { kind: "player", serverId: 1 })].map(({ source, endHeight }) => [source.tileX, endHeight]), [[1, 5 * 128]]);
    assert.equal(shot(undefined, undefined).source.tileX, 1, "nobody is guessed from the tile");
    manager.replace([]);
    assert.equal(actorMove(host, player(0), "body"), undefined);
    assert.equal(shot({ kind: "player", serverId: 0 }, undefined).source.tileX, 1);
}

// Two plugins, in either order: each has its own decks and seats, and the first that answers has the camera and the view until it goes.
for (const order of [[0, 1], [1, 0]]) {
    const host = world(), wants = [false, false];
    const plugins: ClientPlugin[] = [0, 1].map((i) => ({
        raisedDecks: decks(7 + i, 5 + i), cameraFollowTarget: () => (wants[i] ? { x: i, y: i, level: 0, up: 2, away: true } : undefined),
        remoteView: () => (wants[i] ? { at: { x: 1000 * (i + 1), y: 1000 }, high: true, minimap: { marks: [], press: () => {} } } : undefined),
    }));
    const looks = () => { let height = 0; follow(host, 0, -1, () => { height = host.osrsClient.camFollowHeight; }); return [followedPlace()?.x, height]; };
    manager.replace(order.map(i => plugins[i]));
    assert.deepEqual([raisedDeck(7)?.at.up, raisedDeck(8)?.at.up, raisedDeck(9), isRaised(700), isRaised(900)], [5, 6, undefined, true, false]);
    assert.deepEqual([looks(), viewCorner(), viewRange(25), keepsNpcs(), minimapView()], [[undefined, 10], undefined, 25, false, undefined]);
    wants[1] = true;
    assert.deepEqual([looks(), viewCorner()?.x, viewRange(25), keepsNpcs()], [[1, 10 + 256], 1952, 40, true]);
    wants[0] = true;
    assert.deepEqual(looks(), [order[0], 10 + 256]);
    // What the game itself follows goes first.
    host.osrsClient.cameraTarget = { x: 1, y: 1, level: 0 };
    assert.deepEqual(looks(), [undefined, 10]);
    host.osrsClient.cameraTarget = undefined;
    manager.replace([plugins[order[1]]]);
    assert.deepEqual([looks()[0], raisedDeck(7 + order[0]), raisedDeck(7 + order[1])?.at.up], [order[1], undefined, 5 + order[1]]);
    manager.replace([]);
    assert.deepEqual([looks(), viewCorner(), viewRange(25), keepsNpcs(), minimapView(), raisedDeck(7), raisedDeck(8)], [[undefined, 10], undefined, 25, false, undefined, undefined, undefined]);
}

// One that fails doesn't take the others with it.
{
    const error = console.error;
    console.error = () => {};
    const host = world();
    manager.replace([{ cameraFollowTarget() { throw new Error("broken"); } }, { cameraFollowTarget: () => ({ x: 9, y: 9, level: 0, away: true }) }]);
    follow(host, 0, -1, () => {});
    assert.equal(followedPlace()?.x, 9);
    manager.replace([]);
    console.error = error;
}

// Orbs arrive separately, wrap at the canvas edge and leave with their world.
{
    manager.replace([pluginOrbs]);
    client.widgetManager = {
        canvasWidth: 600, canvasHeight: 190,
        getWidgetByUid: () => ({ _absX: 400, _absY: 100, width: 57, height: 34, _absWidth: 57, _absHeight: 34 }),
        isEffectivelyHidden: () => false,
    };
    const rows = Array.from({ length: 5 }, (_, skill) => ({
        kind: "orb", name: "demo:orb-" + skill, skill, ball: 1, empty: 2, icon: 3,
        press: "::press" + skill, target: "Target" + skill, options: [["Choose", "::choose" + skill]],
    }));
    client.skillsMap = new Map(rows.map(({ skill }) => [skill, { currentLevel: 5, baseLevel: 10 }]));
    loadPluginContent([{ kind: "reset" }, ...rows.slice(0, 3)]);
    const first = manager.widgetOverlays()[0];
    assert.equal(manager.screenButtons().length, 3);
    loadPluginContent(rows.slice(3));
    const overlays = manager.widgetOverlays();
    assert.equal(overlays[0], first);
    assert.equal(new Set(overlays.map(o => o.movable?.name)).size, 5);
    assert.equal(overlays[4].menuEntries!()[0].target, "Target4");
    for (const overlay of overlays) {
        overlay.draw({ sprite: () => undefined, fontLoader: () => undefined, renderer: {}, place: () => overlay.movable!.place!() } as any);
    }
    assert.deepEqual(manager.screenButtons().map(button => button.area()), [
        [436, 122], [436, 156], [379, 122], [379, 156], [322, 122],
    ].map(([x, y]) => ({ x, y, w: 57, h: 34 })));
    loadPluginContent([{ kind: "reset" }, { ...rows[4] }]);
    assert.equal(manager.widgetOverlays().length, 1);
    assert.equal(manager.widgetOverlays()[0].movable?.name, overlays[4].movable?.name);
    loadPluginContent([rows[4], { ...rows[0], options: null }]);
    assert.equal(manager.widgetOverlays().length, 1);
    assert.equal(manager.screenButtons()[0].area(), undefined);
    loadPluginContent([{ kind: "reset" }]);
    assert.deepEqual(manager.widgetOverlays(), []);
    assert.deepEqual(manager.screenButtons(), []);
}

// Separate slots retain their own icons in each gameframe and restore on reset.
for (const [root, first, second] of [[161, 50, 51], [548, 55, 56], [164, 44, 45], [601, 81, 83]]) {
    const icons = new Map([[first, { spriteId: 904 }], [second, { spriteId: 1709 }]]);
    client.widgetManager = {
        rootInterface: root, getWidgetByUid: (uid: number) => icons.get(uid & 65535),
        invalidateWidget() {}, invalidateWidgetRender() {},
    };
    client.sideTabGroup = (slot: number) => 31000 + slot;
    loadPluginContent([{ kind: "reset" }, { kind: "sideTab", slot: 7, groups: [31007], icon: 91 },
        { kind: "sideTab", slot: 8, groups: [31008], icon: 92 }]);
    const update = () => {
        windows.widgetOverlay!.signature!({} as any);
        return [...icons.values()].map(widget => widget.spriteId);
    };
    assert.deepEqual(update(), [91, 92]);
    loadPluginContent([{ kind: "reset" }]);
    assert.deepEqual(update(), [904, 1709]);
}
console.log("plugin content: ok");

// Releasing over a menu or with Alt down must not swallow subsequent game input.
{
    let filter: any;
    const input = {
        element: { width: 400, height: 400, getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 200 }) },
        addInputFilter(run: any) { filter = run; return () => { filter = undefined; }; },
    };
    const button = { area: () => ({ x: 0, y: 0, w: 100, h: 100 }), press() {} };
    manager.replace([{ screenButton: button }]);
    buttons.start(input as any);
    const mouse = { button: 0, clientX: 24, clientY: 24 };
    for (const reason of ["alt", "menu", "blur", "removed"]) {
        manager.replace([{ screenButton: button }]);
        assert.equal(filter("mousePressed", mouse), true);
        if (reason === "blur") buttons.reset();
        else if (reason === "removed") manager.replace([]);
        else {
            client.menuOpen = reason === "menu";
            assert.equal(filter("mouseReleased", { ...mouse, altKey: reason === "alt" }), true);
            client.menuOpen = false;
        }
        assert.equal(filter("mouseMoved", { ...mouse, clientX: 160 }), false);
    }
    buttons.stop();
    assert.equal(filter, undefined);
    manager.replace([]);
}
