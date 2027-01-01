import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { FontID } from "@runelite/api/FontID";
import { GameState } from "@runelite/api/GameState";
import { MenuAction } from "@runelite/api/MenuAction";
import { GameStateChanged, MenuOptionClicked, PluginMessage } from "@runelite/api/events";
import { InputType } from "@runelite/api/vars/InputType";
import { Color } from "@runelite/awt/Color";
import { Rectangle } from "@runelite/awt/Shapes";
import { AudioPlayer } from "@runelite/client/audio/AudioPlayer";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { MenuManager } from "@runelite/client/menus/MenuManager";
import { Plugin } from "@runelite/client/plugins/Plugin";
import { PluginManager } from "@runelite/client/plugins/PluginManager";
import { ProgressBarComponent } from "@runelite/client/ui/overlay/components/ProgressBarComponent";
import { SplitComponent } from "@runelite/client/ui/overlay/components/SplitComponent";
import { ChronoUnit } from "@runelite/client/ui/overlay/infobox/Timer";
import { ImageUtil } from "@runelite/client/util/ImageUtil";
import { OSType } from "@runelite/client/util/OSType";
import { RSTimeUnit } from "@runelite/client/util/RSTimeUnit";
import { chatRequestSlot } from "../game/chatRequests";
import { setAudioSuspended } from "../game/audio/audioContext";
import { ClientState } from "../game/ClientState";
import { handleInboundWorld } from "../network/serverConnection/handlers/inboundWorld";
import { buildPlayerActionEntries } from "../render/render/interact/playerMenu";
import { ClientImpl } from "../runelite/impl/ClientImpl";
import { MenuEventSource } from "../runelite/impl/MenuEventSource";
import { worldEntriesToSimple } from "../ui/menu/MenuBridge";
import { chooseDefaultMenuEntry } from "../ui/menu/MenuEngine";
import { MenuState } from "../ui/menu/MenuState";
import { setMenuEventHooks } from "../ui/menu/menuEvents";

// The RuneLite helpers that are too small for a test file each.

afterEach(() => {
    mock.restoreAll();
    ClientState.playerOptions.clear();
    ClientState.reset();
});

test("RuneLite's numbers", () => {
    assert.deepEqual([InputType.NONE, InputType.SEARCH, FontID.PLAIN_12, FontID.BARBARIAN], [0, 11, 495, 764]);
    assert.equal(5 * RSTimeUnit.GAME_TICKS, 3 * ChronoUnit.SECONDS);
    assert.equal(30 * RSTimeUnit.CLIENT_TICKS, RSTimeUnit.GAME_TICKS);
});

test("the player's weight", () => {
    assert.equal(new ClientImpl({ cs2Vm: { context: { getWeight: () => -12 } } } as any).getWeight(), -12);
    assert.equal(new ClientImpl({} as any).getWeight(), 0, "not in the game yet");
});

test("all experience at once, and the canvas", () => {
    const api = new ClientImpl({ cs2Vm: { context: { getStatXp: (skill: number) => skill * 10 } }, renderer: { canvas: { width: 800, height: 600 } } } as any);
    const xp = api.getSkillExperiences();
    assert.deepEqual([xp.length, xp[0], xp[23]], [24, 0, 230]);
    assert.deepEqual(api.getRealDimensions(), { width: 800, height: 600 });
});

test("a message between plugins, by RuneLite's names", () => {
    const message = new PluginMessage("shortestpath", "path", { target: 5 });
    assert.deepEqual([message.getNamespace(), message.getName(), message.getData()], ["shortestpath", "path", { target: 5 }]);
});

test("the system the browser says it runs on", () => {
    const agents: [string, OSType][] = [
        ["Mozilla/5.0 (Windows NT 10.0; Win64; x64)", OSType.Windows], ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", OSType.MacOS],
        ["Mozilla/5.0 (X11; Linux x86_64)", OSType.Linux], ["Mozilla/5.0 (Linux; Android 10; K)", OSType.Other], ["Darwin", OSType.MacOS],
    ];
    const before = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    try {
        for (const [userAgent, type] of agents) {
            Object.defineProperty(globalThis, "navigator", { value: { userAgent }, configurable: true });
            assert.equal(OSType.getOSType(), type, userAgent);
        }
        Object.defineProperty(globalThis, "navigator", { value: undefined, configurable: true });
        assert.equal(OSType.getOSType(), OSType.Other);
    } finally {
        if (before) Object.defineProperty(globalThis, "navigator", before);
        else delete (globalThis as any).navigator;
    }
});

test("an event a plugin makes, and the older names of a menu click", () => {
    const event = new GameStateChanged();
    event.setGameState(GameState.LOGIN_SCREEN);
    assert.equal(event.getGameState(), GameState.LOGIN_SCREEN);
    const click = new MenuOptionClicked({ getParam0: () => 3, getParam1: () => 9 } as any);
    assert.deepEqual([click.getActionParam(), click.getWidgetId()], [3, 9]);
});

// --- Players' menus --------------------------------------------------------------------------------

const sent: string[] = [];
const playerMenu = () => buildPlayerActionEntries({
    sid: 42, playerLabel: "Bob", targetCombatLevel: 3, localCombatLevel: 3, targetTeam: 0, localTeam: 0, targetIsClanMember: false,
    canAttackPlayers: false, localX: 10, localY: 12,
    actions: { option: (_, slot) => sent.push(`option ${slot}`), follow: () => sent.push("follow"), trade: () => sent.push("trade"), attack() {} },
});
const fromServer = (slot: number, option: string | null) => handleInboundWorld({ type: "player_option", payload: { slot, option, priority: false } });

test("a plugin's option on players' menus", () => {
    const menus = new MenuManager(), api = new ClientImpl({} as any), clicks: unknown[] = [];
    menus.addPlayerMenuItem("Inspect");
    assert.deepEqual(api.getPlayerOptions(), [null, null, null, null, "Inspect", null, null, null]);

    class Inspector extends Plugin {
        static subscribe = { onMenuOptionClicked: {} };
        onMenuOptionClicked(event: MenuOptionClicked) {
            clicks.push(event.getMenuOption(), event.getMenuAction(), event.getId());
        }
    }
    const bus = new EventBus();
    bus.register(new Inspector());
    const hooks = new MenuEventSource({ widgetManager: {}, menuActiveSimpleEntries: [] } as any, bus);
    setMenuEventHooks(hooks);
    const state = new MenuState();
    const rows = worldEntriesToSimple([{ option: "Walk here", targetType: 0, targetId: -1, targetName: "", targetLevel: -1 } as any, ...playerMenu()], { menuState: state });
    assert.equal(chooseDefaultMenuEntry(rows, {})?.option, "Walk here", "never the left click");
    state.invoke(rows.find((row) => row.option === "Inspect")!.menuStateIndex!);
    assert.deepEqual([clicks, sent], [["Inspect", MenuAction.RUNELITE_PLAYER, 42], []], "the server hears nothing of it");
    setMenuEventHooks(undefined as any);

    assert.equal(chatRequestSlot("Inspect"), undefined, "nor does it answer a request in the chat");
    menus.removePlayerMenuItem("inspect");
    assert.deepEqual(api.getPlayerOptions(), new Array(8).fill(null));
});

test("a plugin's option moves when the server needs its place", () => {
    const menus = new MenuManager(), options = () => new ClientImpl({} as any).getPlayerOptions().slice(4);
    menus.addPlayerMenuItem("Inspect");
    menus.addPlayerMenuItem("Lookup");
    fromServer(5, "Report");
    assert.deepEqual(options(), ["Report", "Lookup", "Inspect", null]);
    ClientState.reset();
    assert.deepEqual(options(), [null, "Lookup", "Inspect", null], "a login clears only the server's");
    menus.addPlayerMenuItem("One");
    menus.addPlayerMenuItem("Two");
    menus.addPlayerMenuItem("Three");
    assert.deepEqual(options(), ["One", "Lookup", "Inspect", "Two"], "no fifth place");
    menus.removePlayerMenuItem("Two");
    assert.deepEqual(options(), ["One", "Lookup", "Inspect", "Three"], "it waited for one");
    fromServer(8, "Challenge");
    menus.removePlayerMenuItem("Three");
    assert.deepEqual(options(), ["One", "Lookup", "Inspect", "Challenge"], "the server's own stays");
    fromServer(7, "Duel");
    assert.deepEqual(options(), ["One", "Lookup", "Duel", "Challenge"]);
    menus.addPlayerMenuItem("Four");
    fromServer(8, null);
    assert.deepEqual(options(), ["One", "Lookup", "Duel", "Inspect"], "also in another place, the oldest first");
    ClientState.reset();
    assert.deepEqual(options(), ["One", "Lookup", "Four", "Inspect"], "a login brings back the ones without a place");
});

// --- Tasks -----------------------------------------------------------------------------------------

test("a running plugin's scheduled methods", async () => {
    let now = 1000;
    mock.method(performance, "now", () => now);
    const warned = mock.method(console, "warn", () => {});
    const ran: string[] = [];
    class Watcher extends Plugin {
        static descriptor = { name: "Watcher" };
        static schedule = { look: { period: 5, unit: ChronoUnit.SECONDS }, fail: { period: 600, unit: ChronoUnit.MILLIS }, failLater: { period: 600, unit: ChronoUnit.MILLIS } };
        look() { ran.push(`look ${this instanceof Watcher}`); }
        fail() { throw new Error("one task"); }
        async failLater() { throw new Error("another"); }
    }
    const plugins = new PluginManager(new EventBus(), new ConfigManager(undefined));
    const after = (ms: number) => { now += ms; plugins.scheduler.tick(); return ran.splice(0); };
    plugins.loadCorePlugins([Watcher as any]);
    await new Promise(setImmediate);
    assert.deepEqual([after(5000), after(1), after(5000), after(1)], [[], ["look true"], [], ["look true"]], "once more than a period has gone by");
    await new Promise(setImmediate);
    assert.ok(warned.mock.callCount() >= 2, "a failing task is told of, and stops no other");
    await plugins.setPluginEnabled(Watcher as any, false);
    assert.deepEqual(after(60_000), []);
    await plugins.setPluginEnabled(Watcher as any, true);
    assert.deepEqual([after(10), after(5000)], [[], ["look true"]], "counted from its new start");
});

test("the client's own tick runs them", async () => {
    for (const extension of [".css", ".png", ".jpg", ".webp", ".wasm", ".cs2"]) require.extensions[extension] = (module: any) => { module.exports = ""; };
    const { RuneLite } = await import("../runelite/client/RuneLite");
    const runeLite = RuneLite.start({ loginState: {}, stateMachine: { subscribe: () => () => {} }, clientPlugins: { add() {} } } as any, false);
    let now = 1000, ran = 0;
    mock.method(performance, "now", () => now);
    runeLite.pluginManager.scheduler.register(new (class { static schedule = { look: { period: 1, unit: ChronoUnit.SECONDS } }; look() { ran++; } })());
    now += 1001;
    runeLite.postClientTick();
    assert.equal(ran, 1);
});

// --- Sounds ----------------------------------------------------------------------------------------

test("a plugin's own sound, louder or softer", async () => {
    const played: unknown[] = [];
    let state = "suspended", starts = true, opened = 0;
    (globalThis as any).window = {
        AudioContext: class {
            destination = "speakers";
            constructor() { opened++; }
            get state() { return state; }
            resume = async () => {};
            addEventListener(_: string, done: () => void) { if (starts) setImmediate(() => { state = "running"; done(); }); }
            async decodeAudioData(data: ArrayBuffer) {
                const text = `decoded ${[...new Uint8Array(data)]}`;
                structuredClone(data, { transfer: [data] });
                return text;
            }
            createGain = () => ({ gain: { value: 1 }, connect: (to: unknown) => played.push(to) });
            createBufferSource = () => {
                let volume: any;
                return { buffer: null as unknown, connect: (to: any) => (volume = to), start() { played.push(this.buffer, Number(volume.gain.value.toFixed(3))); } };
            };
        },
    };
    const loaded = mock.method(globalThis, "fetch", async (url: string) => ({ ok: url === "ding.mp3", status: 404, arrayBuffer: async () => new Uint8Array([7]).buffer }) as any);
    try {
        const player = new AudioPlayer(), bytes = new Uint8Array([1, 2]).buffer;
        await player.play("ding.mp3");
        await player.play(bytes, -20);
        await player.play(new Blob([new Uint8Array([3])]), 6);
        assert.deepEqual(played.splice(0), ["speakers", "decoded 7", 1, "speakers", "decoded 1,2", 0.1, "speakers", "decoded 3", 1.995]);
        assert.deepEqual([opened, loaded.mock.callCount()], [1, 1]);
        await assert.rejects(player.play("gone.mp3"), /gone\.mp3 did not load \(404\)/);
        setAudioSuspended(true);
        await player.play(bytes);
        setAudioSuspended(false);
        assert.deepEqual(played, [], "Edit mode is silent");
        state = "suspended";
        starts = false;
        await player.play(bytes);
        assert.deepEqual(played, [], "not later, when the page may play");
    } finally {
        delete (globalThis as any).window;
    }
    await new AudioPlayer().play("ding.mp3");
});

// --- Drawing ---------------------------------------------------------------------------------------

test("a progress bar", () => {
    const rects: unknown[] = [], texts: unknown[] = [];
    let color: Color;
    const graphics: any = {
        getFontMetrics: () => ({ stringWidth: (text: string) => text.length * 6, getHeight: () => 12 }),
        setColor: (to: Color) => void (color = to),
        fillRect: (...rect: number[]) => rects.push([...rect, color.getGreen()]),
        drawString: (text: string, x: number, y: number) => color !== Color.BLACK && texts.push([text, x, y]),
    };
    const bar = new ProgressBarComponent(), { LabelDisplayMode } = ProgressBarComponent;
    const draw = () => { rects.length = texts.length = 0; return bar.render(graphics); };
    bar.setPreferredLocation({ x: 10, y: 20 });
    bar.setMinimum(100);
    bar.setMaximum(200);
    bar.setValue(150.7);
    assert.deepEqual(draw(), { width: 129, height: 16 });
    assert.deepEqual(rects, [[75, 20, 64, 16, 255], [10, 20, 65, 16, 161]]);
    assert.deepEqual(texts, [["50.7%", 10 + 49, 34]]);
    assert.deepEqual(bar.getBounds(), new Rectangle(10, 20, 129, 16));

    bar.setPreferredSize({ width: 100, height: 20 });
    bar.setLabelDisplayMode(LabelDisplayMode.BOTH);
    bar.setCenterLabel("done");
    bar.setLeftLabel("0");
    bar.setRightLabel("99");
    draw();
    assert.deepEqual(texts, [["50/200 (50.7%) done", 10 - 7, 36], ["0", 14, 36], ["99", 10 + 100 - 12 - 4, 36]]);
    bar.setLabelDisplayMode(LabelDisplayMode.TEXT_ONLY);
    bar.setValue(900);
    draw();
    assert.deepEqual([texts[0], rects], [["done", 48, 36], [[110, 20, 0, 20, 255], [10, 20, 100, 20, 161]]], "never more than full");

    bar.setValue(20);
    draw();
    assert.deepEqual(rects, [[10, 20, 100, 20, 255], [10, 20, 0, 20, 161]], "nothing below the minimum");
    bar.setMaximum(100);
    bar.setValue(100);
    draw();
    assert.deepEqual(rects, [[10, 20, 100, 20, 255], [10, 20, 0, 20, 161]], "nor without a range");

    const text = (value: number) => { bar.setMinimum(0); bar.setMaximum(100); bar.setCenterLabel(null); bar.setLabelDisplayMode(LabelDisplayMode.PERCENTAGE); bar.setValue(value); draw(); return (texts[0] as string[])[0]; };
    assert.deepEqual([12.25, 12.75, 0.35, 33.333].map(text), ["12.2%", "12.8%", "0.3%", "33.3%"], "rounded as Java does");
});

test("a picture as an image to change", () => {
    const before = (globalThis as any).document, drawn: unknown[] = [];
    (globalThis as any).document = { createElement: () => ({ getContext: () => ({ drawImage: (...args: unknown[]) => drawn.push(args) }) }) };
    try {
        // An <img> shown smaller than it is.
        const picture = { width: 10, height: 10, naturalWidth: 32, naturalHeight: 24 };
        const image = ImageUtil.bufferedImageFromImage(picture as any);
        assert.deepEqual([image.width, image.height, drawn], [32, 24, [[picture, 0, 0]]]);
        class Canvas {}
        (globalThis as any).HTMLCanvasElement = Canvas;
        const canvas = new Canvas() as any;
        assert.equal(ImageUtil.bufferedImageFromImage(canvas), canvas);
    } finally {
        (globalThis as any).document = before;
        delete (globalThis as any).HTMLCanvasElement;
    }
});

test("two components, one under or beside the other", () => {
    const asked: unknown[] = [];
    const part = (width: number, height: number): any => ({
        setPreferredLocation: (at: object) => asked.push(at), setPreferredSize: (size: object) => asked.push(size),
        render: () => width ? { width, height } : null,
    });
    const split = SplitComponent.builder().first(part(50, 20)).second(part(70, 10)).preferredLocation({ x: 5, y: 6 })
        .preferredSize({ width: 129, height: 0 }).gap({ x: 3, y: 4 }).build();
    assert.deepEqual(split.render({} as any), { width: 70, height: 34 });
    assert.deepEqual(asked.splice(0), [{ x: 5, y: 6 }, { width: 129, height: 0 }, { x: 5, y: 30 }, { width: 129, height: -24 }]);
    assert.deepEqual(split.getBounds(), new Rectangle(5, 6, 70, 34));

    split.setOrientation("HORIZONTAL");
    assert.deepEqual(split.render({} as any), { width: 123, height: 20 });
    assert.deepEqual(asked.splice(2), [{ x: 58, y: 6 }, { width: 76, height: 0 }]);
    split.setFirst(part(0, 0));
    assert.deepEqual(split.render({} as any), { width: 73, height: 10 }, "one that draws nothing");
});
