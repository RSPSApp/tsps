import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { SoundEffectID } from "@runelite/api/SoundEffectID";
import { WidgetModalMode } from "@runelite/api/widgets/WidgetModalMode";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { Plugin } from "@runelite/client/plugins/Plugin";
import { PluginManager } from "@runelite/client/plugins/PluginManager";
import { SoundEffectSystem } from "../game/audio/SoundEffectSystem";
import { ClientState } from "../game/ClientState";
import { createNpcEcs } from "../game/ecs/createNpcEcs";
import { PlayerEcs } from "../game/ecs/PlayerEcs";
import { dispatchGfxFrameSounds } from "../render/gfx/GfxFrameSounds";
import { Cs2Vm } from "../rs/cs2/Cs2Vm";
import { Opcodes } from "../rs/cs2/Opcodes";
import { Script } from "../rs/cs2/Script";
import { ClientImpl } from "../runelite/impl/ClientImpl";
import { bindWidgetEvents } from "../runelite/impl/ContainerEventSource";
import { bindScriptEvents } from "../runelite/impl/ScriptEventSource";
import { SizeEventSource } from "../runelite/impl/SizeEventSource";
import { bindSoundEvents } from "../runelite/impl/SoundEventSource";
import { GroundItemStore } from "../game/data/ground/GroundItemStore";
import { WidgetInteractionController } from "../game/widgets/WidgetInteractionController";
import { WorldViewManager } from "../game/worldview/WorldViewManager";
import { WidgetManager } from "../widgets/WidgetManager";

// The interface, sound, XP drop, size and profile events, from the client's own sources of them.

const FIXED = 548, RESIZABLE = 161, BANK = 12, SIDE = 15, POPUP = 289;
const CHOP = 2735;
let bus: EventBus, client: any, api: ClientImpl, sounds: any;
let played: { id: number; gain: number; delayMs: number; area: boolean; own: boolean }[];

beforeEach(() => {
    Object.assign(ClientState, { baseX: 3200, baseY: 3200, plane: 0 });
    bus = new EventBus();
    played = [];
    sounds = new SoundEffectSystem({ available: () => true } as never);
    let playing = -1;
    sounds.ensureContext = () => ({ state: "running", currentTime: 0 });
    sounds.decode = (id: number) => ((playing = id), { onsetSec: 0, channelData: new Float32Array([1]), sampleRate: 22050 });
    sounds.startOneShot = (_sound: unknown, _ctx: unknown, gain: number, delayMs: number, _loops: number, area: boolean, own = false) =>
        played.push({ id: playing, gain, delayMs, area, own });
    sounds.updateListenerPosition(3222 * 128 + 64, 3222 * 128 + 64, 0);
    client = {
        soundEffectSystem: sounds, _sfxVolume: 1, _ambientVolume: 1, masterVolume: 1, controlledPlayerServerId: 7,
        npcEcs: createNpcEcs(() => undefined, () => {}), playerEcs: new PlayerEcs(),
        renderer: { canvas: { width: 1000, height: 600 } }, camera: { viewportXOffset: 4, viewportYOffset: 5, viewportWidth: 512, viewportHeight: 334 },
        widgetManager: { rootInterface: FIXED },
        cs2Vm: { context: { getStatXp: (skill: number) => skill * 100 } },
        spotAnimTypeLoader: { load: () => ({ sequenceId: 1 }) },
        seqTypeLoader: { load: () => ({ frameSounds: new Map([[0, [{ id: CHOP, loops: 1, location: 5 }]]]) }) },
        handleSeqFrameSounds: (seq: any, frame: number, context: object) => sounds.handleSeqFrameSounds(seq.frameSounds.get(frame), context),
    };
    api = new ClientImpl(client);
});

/** A plugin that notes what `describe` makes of each event. It throws what a handler threw, which the event bus only logs. */
function watch(describe: Record<string, (event: any) => unknown>) {
    const seen: unknown[] = [], errors: unknown[] = [];
    class TestPlugin extends Plugin {
        static subscribe = Object.fromEntries(Object.keys(describe).map((name) => [`on${name}`, {}]));
    }
    const plugin: any = new TestPlugin();
    for (const [name, note] of Object.entries(describe)) {
        plugin[`on${name}`] = (event: any) => {
            try {
                seen.push(note(event));
            } catch (error) {
                errors.push(error);
            }
        };
    }
    bus.register(plugin);
    return () => {
        if (errors.length > 0) throw errors[0];
        return seen.splice(0);
    };
}

function widgets(): WidgetManager {
    const node = (group: number, file: number, parentUid = -1): any => ({
        uid: (group << 16) | file, groupId: group, fileId: file, parentUid, type: 0, rawX: 0, rawY: 0, rawWidth: 0, rawHeight: 0, text: `${group}`,
    });
    return new WidgetManager({} as never, {
        loadWidgetGroup(group: number) {
            const nodes = [node(group, 0), node(group, 1, group << 16), node(group, 2, group << 16)];
            return { root: nodes[0], widgets: new Map(nodes.map((one) => [one.uid, one])) };
        },
        unloadGroup() {}, clearCache() {}, getAvailableGroups: () => [],
    } as never);
}

test("WidgetClosed comes while the interface can still be read", () => {
    const manager = widgets();
    bindWidgetEvents({ widgetManager: manager }, (event) => bus.post(event));
    const seen = watch({
        WidgetClosed: (event) => [event.getGroupId(), event.getModalMode(), event.isUnload(), manager.getWidgetByUid(event.getGroupId() << 16)?.text],
    });
    const main = (RESIZABLE << 16) | 1, side = (RESIZABLE << 16) | 2;
    manager.setRootInterface(RESIZABLE);
    manager.openSubInterface(main, BANK, WidgetModalMode.MODAL_NOCLICKTHROUGH);
    manager.openSubInterface(side, SIDE, WidgetModalMode.MODAL_CLICKTHROUGH);
    assert.deepEqual(seen(), []);

    manager.closeSubInterface(side);
    assert.deepEqual(seen(), [[SIDE, 3, true, `${SIDE}`]]);
    manager.closeSubInterface(side);
    assert.deepEqual(seen(), [], "nothing was open there");

    manager.openSubInterface(main, BANK, WidgetModalMode.NON_MODAL);
    assert.deepEqual(seen(), [[BANK, 0, false, `${BANK}`]], "the same interface again");
    manager.openSubInterface(main, SIDE, WidgetModalMode.NON_MODAL);
    assert.deepEqual(seen(), [[BANK, 1, true, `${BANK}`]], "another one in its place");

    manager.openSubInterface((SIDE << 16) | 1, POPUP, WidgetModalMode.NON_MODAL);
    manager.closeSubInterface(main);
    assert.deepEqual(seen(), [[SIDE, 1, true, `${SIDE}`], [POPUP, 1, true, `${POPUP}`]], "one mounted inside it closes too");
});

test("a WidgetClosed handler may close the interface itself, or open another", () => {
    const manager = widgets();
    bindWidgetEvents({ widgetManager: manager }, (event) => bus.post(event));
    const main = (RESIZABLE << 16) | 1;
    manager.setRootInterface(RESIZABLE);
    let react = () => manager.closeSubInterface(main);
    const seen = watch({ WidgetClosed: (event) => (event.getGroupId() === BANK && react(), event.getGroupId()) });
    manager.openSubInterface(main, BANK, 0);
    manager.closeSubInterface(main);
    assert.deepEqual([seen(), manager.interfaceParents.size, manager.loadedGroups[BANK]], [[BANK], 0, false]);

    react = () => manager.openSubInterface(main, SIDE, 0);
    manager.openSubInterface(main, BANK, 0);
    manager.closeSubInterface(main);
    assert.deepEqual([seen(), manager.interfaceParents.get(main)?.group], [[BANK], SIDE]);
    assert.ok(manager.getWidgetByUid(SIDE << 16));
});

test("a layout change closes what it does not take along, and a logout everything", () => {
    const manager = widgets();
    bindWidgetEvents({ widgetManager: manager }, (event) => bus.post(event));
    const seen = watch({ WidgetClosed: (event) => [event.getGroupId(), event.getModalMode(), event.isUnload()] });
    const main = (RESIZABLE << 16) | 1, side = (RESIZABLE << 16) | 2;
    manager.setRootInterface(RESIZABLE);
    manager.openSubInterface(main, BANK, 0);
    manager.openSubInterface(side, SIDE, 3);
    manager.setRootInterface(FIXED, new Map([[main, (FIXED << 16) | 1]]));
    assert.deepEqual(seen(), [[SIDE, 3, false]]);
    manager.clear();
    assert.deepEqual(seen(), [[BANK, 0, true]], "the layout itself is no closed interface");
});

test("SoundEffectPlayed and AreaSoundEffectPlayed say what plays, where and for whom", () => {
    bindSoundEvents(client, sounds, bus);
    client.playerEcs.teleport(client.playerEcs.allocatePlayer(7), 3222, 3222, 0);
    const slot = client.npcEcs.createNpc(50, 50, 1, 1, 21 * 128 + 64, 22 * 128 + 64, 0, 0, 0, 0, 0);
    client.npcEcs.setServerMapping(slot, 55);
    const me = api.getLocalPlayer(), npc = api.getNpcByIndex(55);
    assert.ok(me && npc);
    const who = (source: unknown) => source === me ? "me" : source === npc ? "npc" : source;
    const seen = watch({
        SoundEffectPlayed: (event) => ["at me", event.getSoundId(), event.getDelay(), who(event.getSource())],
        AreaSoundEffectPlayed: (event) => ["area", event.getSoundId(), event.getSceneX(), event.getSceneY(), event.getRange(), event.getDelay(), who(event.getSource())],
    });
    sounds.playSoundEffect(SoundEffectID.UI_BOOP, { delayMs: 200 });
    assert.deepEqual(seen(), [["at me", 2266, 10, null]]);
    sounds.playSoundEffect(CHOP, { position: { x: 3220 * 128 + 64, y: 3221 * 128 + 64 }, radius: 640, delayMs: 20 });
    assert.deepEqual(seen(), [["area", CHOP, 20, 21, 5, 1, null]]);

    sounds.playSoundEffect(CHOP, { position: { x: 3221 * 128, y: 3222 * 128 }, radius: 640 });
    assert.deepEqual(seen(), [["area", CHOP, 20, 21, 5, 0, null]], "the middle of a 2x2 object at 20, 21");

    for (const [x, y] of [[3199, 3221], [3304, 3221], [3220, 3199], [3220, 3304]]) sounds.playSoundEffect(CHOP, { position: { x: x * 128 + 64, y: y * 128 + 64 }, radius: 640 });
    assert.deepEqual(seen(), [], "scenery is drawn beyond the scene");
    client.worldViewManager = new WorldViewManager();
    client.worldViewManager.createWorldView(3, 104, 104, { baseX: 6352, baseY: 752, regionX: 800, regionY: 100, sizeXEntity: 8, sizeZEntity: 16 });
    sounds.playSoundEffect(CHOP, { position: { x: 6402 * 128 + 64, y: 803 * 128 + 64 }, radius: 640 });
    assert.deepEqual(seen(), [["area", CHOP, 2, 3, 5, 0, null]], "on a boat, from its deck's corner");

    // An animation's sound without a range is for the player who makes it, wherever that is.
    const effects = [{ id: CHOP, loops: 1, location: 0 }] as never;
    sounds.handleSeqFrameSounds(effects, { position: { x: 0, y: 0 }, isLocalPlayer: true, source: { player: 7 } });
    assert.deepEqual(seen(), [["at me", CHOP, 0, "me"]]);
    dispatchGfxFrameSounds(client, { spotId: 1 } as never, 0, { pid: client.playerEcs.getIndexForServerId(7) });
    assert.deepEqual(seen(), [["area", CHOP, 22, 22, 5, 0, "me"]], "a player's graphic");
    dispatchGfxFrameSounds(client, { spotId: 1 } as never, 0, { ecsId: slot });
    assert.deepEqual(seen(), [["area", CHOP, 21, 22, 5, 0, "npc"]], "an NPC's graphic");
    dispatchGfxFrameSounds(client, { spotId: 1, world: { tileX: 3222, tileY: 3222, level: 0 } } as never, 0);
    assert.deepEqual(seen(), [["area", CHOP, 22, 22, 5, 0, null]], "a graphic on a tile is nobody's");
});

test("a consumed sound doesn't play, and a muted one posts nothing", () => {
    bindSoundEvents(client, sounds, bus);
    const seen = watch({
        SoundEffectPlayed: (event) => event.getSoundId() === CHOP && (event.consume(), event.isConsumed()),
        AreaSoundEffectPlayed: () => "area",
    });
    sounds.playSoundEffect(CHOP);
    sounds.playSoundEffect(60);
    assert.deepEqual(seen(), [true, false]);
    assert.deepEqual(played.map(({ id }) => id), [60]);
    const near = { position: { x: 3222 * 128 + 64, y: 3222 * 128 + 64 }, radius: 640 };
    sounds.setVolume(0);
    sounds.playSoundEffect(60);
    sounds.playSoundEffect(60, near);
    assert.deepEqual(seen(), ["area"], "sound effects muted");
    sounds.setVolume(1);
    sounds.setAmbientVolume(0);
    sounds.playSoundEffect(60);
    sounds.playSoundEffect(60, near);
    assert.deepEqual(seen(), [false], "area sounds muted");
});

test("client.playSoundEffect plays at the player, on a tile, or at a volume of its own", () => {
    bindSoundEvents(client, sounds, bus);
    const seen = watch({
        SoundEffectPlayed: (event) => event.getSoundId(),
        AreaSoundEffectPlayed: (event) => [event.getSoundId(), event.getSceneX(), event.getSceneY(), event.getRange(), event.getDelay()],
    });
    api.playSoundEffect(60);
    api.playSoundEffect(62, 22, 22, 10);
    api.playSoundEffect(62, 20, 21, 10, 0);
    assert.deepEqual(played, [
        { id: 60, gain: 1, delayMs: 0, area: false, own: false },
        { id: 62, gain: 1, delayMs: 0, area: true, own: false },
        { id: 62, gain: 0.8, delayMs: 0, area: true, own: false },
    ]);
    assert.deepEqual(seen(), [60, [62, 22, 22, 10, 0], [62, 20, 21, 10, 0]]);

    played = [];
    client._sfxVolume = 0;
    client.masterVolume = 0.5;
    api.playSoundEffect(60, 127);
    client._sfxVolume = 0.25;
    api.playSoundEffect(60, 127);
    assert.deepEqual(played.map(({ gain, own }) => [gain, own]), [[0.5, true], [0.125, true]], "the given volume only counts when muted");
    assert.deepEqual(seen(), []);

    // Such a sound goes past the sound effects volume, which is 0 for a muted player.
    const heardThrough: unknown[] = [];
    const part = () => ({ gain: {}, connect: (to: unknown) => heardThrough.push(to), start() {}, addEventListener() {} });
    const audio = { state: "running", currentTime: 0, destination: "speakers", createBufferSource: part, createGain: part };
    const real = new SoundEffectSystem({ available: () => true } as never) as any;
    Object.assign(real, { ensureContext: () => audio, prepareBuffer: () => ({}), ensureSfxBus: () => "effects", decode: sounds.decode });
    real.playSoundEffect(60);
    real.playSoundEffect(60, { volume: 1 });
    assert.deepEqual(heardThrough, ["effects", "speakers"]);
});

test("the sound volumes can be read and set as RuneLite counts them", () => {
    const options: number[][] = [];
    client.cs2Vm.context.setGameOption = (option: number, value: number) => options.push([option, value]);
    client._sfxVolume = 64 / 127;
    client._ambientVolume = 0;
    const preferences = api.getPreferences();
    assert.deepEqual([preferences.getSoundEffectVolume(), preferences.getAreaSoundEffectVolume()], [64, 0]);
    preferences.setSoundEffectVolume(127);
    preferences.setAreaSoundEffectVolume(0);
    assert.deepEqual(options, [[8, 100], [9, 0]]);
});

test("FakeXpDrop carries what the server told the script", () => {
    const script = (id: number, instructions: number[], ints: number[]) => Object.assign(new Script(), {
        id, instructions: Int32Array.from(instructions), intOperands: Int32Array.from(ints), stringOperands: instructions.map(() => null),
        intArgCount: 2, localIntCount: 2, localObjCount: 0,
    });
    const drop = script(2091, [Opcodes.RETURN], [0]), other = script(2092, [Opcodes.RETURN], [0]);
    const vm = new Cs2Vm({ widgetManager: { beginBatch() {}, endBatch() {} }, loadScript: () => drop } as never);
    bindScriptEvents(vm, () => ({}) as never, bus);
    const seen = watch({ FakeXpDrop: (event) => [event.getSkill(), event.getXp()] });
    vm.run(drop, [3, 45]);
    vm.run(other, [3, 45]);
    assert.deepEqual(seen(), [[3, 45]]);
});

test("ResizeableChanged and CanvasSizeChanged come once per change", () => {
    const source = new SizeEventSource(api, bus);
    const seen = watch({ ResizeableChanged: (event) => event.isResized(), CanvasSizeChanged: () => [api.getCanvasWidth(), api.getCanvasHeight()] });
    source.tick();
    source.tick();
    assert.deepEqual(seen(), [[1000, 600]], "the client starts in fixed mode");
    client.widgetManager.rootInterface = RESIZABLE;
    client.renderer.canvas.height = 700;
    source.tick();
    source.tick();
    assert.deepEqual(seen(), [[1000, 700], true]);
    client.widgetManager.rootInterface = FIXED;
    source.tick();
    assert.deepEqual(seen(), [false]);
    for (const root of [-1, FIXED]) {
        client.widgetManager.rootInterface = root;
        source.tick();
    }
    assert.deepEqual(seen(), [], "the login screen is not a layout");
    assert.deepEqual([api.getViewportXOffset(), api.getViewportYOffset(), api.getViewportWidth(), api.getViewportHeight()], [4, 5, 512, 334]);
    assert.equal(api.getSkillExperience(8), 800);
});

test("ProfileChanged follows the settings that differ and reaches a plugin once it runs again", async () => {
    const stored = new Map<string, string>();
    const config = new ConfigManager(bus, {
        get length() { return stored.size; },
        key: (index: number) => [...stored.keys()][index] ?? null,
        getItem: (key: string) => stored.get(key) ?? null,
        setItem: (key: string, value: string) => void stored.set(key, value),
        removeItem: (key: string) => void stored.delete(key),
    } as never);
    config.setConfiguration("menus", "colour", "red");
    const log: string[] = [];
    class Settings extends Plugin {
        static descriptor = { name: "Settings", enabledByDefault: true };
        static subscribe = { onProfileChanged: {} };
        startUp() { log.push("start"); }
        shutDown() { log.push("stop"); }
        onProfileChanged() { log.push(`profile: ${config.getConfiguration("menus", "colour") ?? "none"}`); }
    }
    bus.register(new (class extends Plugin { onConfigChanged() { log.push("setting"); } })());
    const manager = new PluginManager(bus, config);
    manager.loadCorePlugins([Settings]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    log.length = 0;
    await manager.switchProfile(config.profiles.create("Other"));
    assert.deepEqual(log, ["stop", "setting", "start", "profile: none"]);
});

test("the client hands the events over", async () => {
    (globalThis as any).self = globalThis;
    for (const extension of [".glsl", ".wgsl", ".vert", ".frag", ".css", ".png", ".jpg", ".webp", ".wasm", ".cs2"]) {
        require.extensions[extension] = (module: any) => { module.exports = ""; };
    }
    const { RuneLite } = await import("../runelite/client/RuneLite");
    const page = new EventTarget();
    Object.assign(client, { loginState: {}, stateMachine: { subscribe: () => () => {} }, clientPlugins: { add() {} }, groundItems: new GroundItemStore(),
        cs2Vm: undefined, widgetManager: undefined });
    (globalThis as any).window = page;
    try {
        const runeLite = RuneLite.start(client, false);
        runeLite.bindSoundSources();
        bus = runeLite.eventBus;
        const seen = watch({
            WidgetDrag: () => "drag", ClientShutdown: () => "shutdown", CanvasSizeChanged: () => "size", SoundEffectPlayed: () => "sound",
        });
        for (const released of [false, true]) for (const listener of WidgetInteractionController.dragListeners) listener({ released });
        assert.deepEqual(seen(), ["drag", "drag"], "also for the drop");
        runeLite.postClientTick();
        sounds.playSoundEffect(60);
        page.dispatchEvent(new Event("pagehide"));
        assert.deepEqual(seen(), ["size", "sound", "shutdown"]);
    } finally {
        delete (globalThis as any).window;
    }
});
