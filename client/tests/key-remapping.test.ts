import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EventBus } from "@runelite/client/eventbus/EventBus";

import { CHATINPUT, DISPLAYNAME_INPUT_LISTENING, WORLDMAP_SEARCHING } from "@runelite/api/gameval/VarClientID";
import { ConfigManager, parseConfigValue, serializeConfigValue } from "@runelite/client/config/ConfigManager";
import { ConfigChanged } from "@runelite/api/events";
import { ChatboxPanelManager } from "@runelite/client/game/chatbox/ChatboxPanelManager";
import { CLIENT_TOKEN, PluginInjector } from "@runelite/client/plugins/PluginInjector";
import { PluginManager } from "@runelite/client/plugins/PluginManager";
import { Keybind, keybindLike, ModifierlessKeybind } from "@runelite/client/config/Keybind";
import { ClientState } from "../game/ClientState";
import { InputManager } from "../game/InputManager";
import { CHAT_LINE_REDRAW_SCRIPT } from "../game/input/WasdCamera";
import { KeyRemapping, type KeyRemappingClient } from "../game/plugins/keyremapping/KeyRemapping";
import { KeyRemappingPlugin } from "../game/plugins/keyremapping/KeyRemappingPlugin";
import { KeyRemappingConfig } from "../game/plugins/keyremapping/KeyRemappingConfig";
import { WASD_CAMERA_CHANNEL, WasdCameraPlugin } from "../game/plugins/wasdcamera/WasdCameraPlugin";

// RuneLite's Key Remapping: camera keys, F-keys, Esc, Space and Control, with "Press Enter to Chat".

const CHATBOX = 162 << 16, CHAT_HIDE = CHATBOX | 56, CHAT_DISPLAY = CHATBOX | 57, CHAT_LINE = CHATBOX | 58;
const canvas = {} as HTMLElement;
const key = (code: string, name: string, keyCode: number, extra: object = {}) => ({
    code, key: name, keyCode, repeat: false, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, target: canvas,
    preventDefault() {}, stopImmediatePropagation() {}, getModifierState: () => false, ...extra,
}) as unknown as KeyboardEvent;
const W = key("KeyW", "w", 87), X = key("KeyX", "x", 88), ONE = key("Digit1", "1", 49), MINUS = key("Minus", "-", 189);
const ENTER = key("Enter", "Enter", 13), ESCAPE = key("Escape", "Escape", 27), BACKSPACE = key("Backspace", "Backspace", 8);
const SLASH = key("Slash", "/", 191), UP = key("ArrowUp", "ArrowUp", 38), F1 = key("F1", "F1", 112);

const varcs = new Map<number, number | string>();
const varbits = new Map<number, number>([[4675, 1]]);
const state = { prompt: false, elsewhere: false };
const values: Record<string, unknown> = {};
const config = Object.fromEntries(Object.entries(KeyRemappingConfig.items)
    .map(([name, item]) => [name, () => values[name] ?? item.default])) as any;
const line = { uid: CHAT_LINE, text: "" };
const chatbox: any = { uid: CHATBOX, onKey: [73] };
const parts = [{ uid: CHAT_HIDE, hidden: false }, { uid: CHAT_DISPLAY, hidden: false }];
const widgets = new Map<number, any>([line, chatbox, ...parts].map((widget) => [widget.uid, widget]));
const interfaceParents = new Map<number, { group: number }>();
const input = new InputManager();
input.element = canvas;
const tabs: number[] = [];

// The real hotkey handlers, on a client with only what they read.
const client: any = {};
Object.assign(client, {
    inputManager: input,
    isLoggedIn: () => true,
    isWidgetTextInputActive: () => state.prompt,
    followPlayerCamera: true,
    varManager: {
        getVarcInt: (id: number) => varcs.get(id) ?? 0,
        getVarcString: (id: number) => varcs.get(id) ?? "",
        setVarcString: (id: number, value: string) => varcs.set(id, value),
        getVarbit: (id: number) => varbits.get(id) ?? 0,
    },
    widgetManager: {
        rootInterface: 161, interfaceParents,
        getWidgetByUid: (uid: number) => widgets.get(uid),
        findWidget: (group: number, child: number) => widgets.get((group << 16) | child),
        isEffectivelyHidden: () => false, getGroup: () => undefined, invalidateWidgetRender() {},
    },
    executeScriptListener: (_widget: unknown, listener: number[]) => {
        if (listener[0] !== CHAT_LINE_REDRAW_SCRIPT) return;
        line.text = `tester: ${varcs.get(CHATINPUT) ?? ""}*`;
        remapping.chatLineRedrawn();
        wasd.onScriptFinished(CHAT_LINE_REDRAW_SCRIPT);
    },
    switchToTab: (tab: number) => tabs.push(tab),
});
input.onRemappedHotkey = (event) => client.handleHotkeys(event);
const remapping = new KeyRemapping(client as KeyRemappingClient, config, () => state.elsewhere);

/** A key press as the page delivers it: the document's hotkeys first, then the game. */
function press(event: KeyboardEvent) {
    const taken = !input.remapsBeforeHotkeys(event) && client.handleHotkeys(event);
    if (!taken && event.target === canvas) input.onKeyDown(event);
    return { events: input.keyEvents.splice(0), held: [...input.keys.keys()], tabs: tabs.splice(0) };
}
const release = (event: KeyboardEvent) => void (input as any).onKeyUp(event);
const tap = (event: KeyboardEvent) => {
    const result = press(event);
    release(event);
    return result;
};
const frame = () => input.onFrameEnd();

const preference = { on: true, listeners: new Set<() => void>() };
const wasd = new WasdCameraPlugin({
    client,
    preference: {
        isEnabled: () => preference.on,
        subscribe: (listener: () => void) => (preference.listeners.add(listener), () => void preference.listeners.delete(listener)),
    } as any,
    pluginManager: { getPlugin: () => undefined } as any,
    chatbox: { getCurrentInput: () => undefined } as any,
});

async function main() {
    (globalThis as any).self ??= globalThis;
    require.extensions[".glsl"] = (module, file) => { module.exports = readFileSync(file, "utf8"); };
    for (const extension of [".css", ".png", ".jpg", ".webp"]) require.extensions[extension] = (module, file) => { module.exports = file; };
    const { OsrsClient } = await import("../game/OsrsClient");
    Object.setPrototypeOf(client, OsrsClient.prototype);
    remapping.attach();
    frame();
    assert.equal(line.text, "tester: Press Enter to Chat...");

    // Camera keys, with any modifier; the arrow keys keep working.
    assert.deepEqual(tap(W).held, ["ArrowUp"]);
    assert.deepEqual(tap(key("KeyW", "W", 87, { shiftKey: true })).held, ["ArrowUp"], "Shift held: still the camera");
    assert.deepEqual(tap(UP).held, ["ArrowUp"]);
    assert.equal(input.keys.size, 0);
    values.cameraRemap = false;
    assert.deepEqual(tap(W).events, [{ keyTyped: -1, keyPressed: 119, code: "KeyW", chatBlocked: true }]);
    delete values.cameraRemap;

    // F-keys: off by default, then 1 is F1, which opens its tab once and types nothing.
    assert.deepEqual(tap(ONE).tabs, []);
    values.fkeyRemap = true;
    const f1 = tap(F1);
    assert.equal(f1.tabs.length, 1, "F1 itself still opens its tab, once");
    assert.deepEqual(tap(ONE), f1);
    assert.deepEqual(press({ ...ONE, target: {} } as any), { events: [], held: [], tabs: [] }, "typed in the sidebar: no hotkey");
    varbits.set(4675, 11);
    assert.equal(tap(MINUS).tabs.length, 1, "- is F11");
    assert.equal(tap(key("Minus", "-", 173)).tabs.length, 1, "and in Firefox");
    varbits.set(4675, 1);
    values.esc = new ModifierlessKeybind(88);
    assert.deepEqual(tap(X).tabs, tap(ESCAPE).tabs, "X is Esc");
    delete values.esc;

    // A dialogue: numbers answer it, the camera still turns, and the Space key applies.
    values.space = new ModifierlessKeybind(88);
    assert.equal(tap(X).events[0].keyPressed, 120, "no dialogue: X is X");
    parts[0].hidden = true;
    assert.deepEqual(tap(ONE).events.map((event) => event.keyPressed), [49]);
    assert.deepEqual(tap(W).held, ["ArrowUp"]);
    assert.deepEqual(tap(X).events.map((event) => [event.keyTyped, event.keyPressed]), [[83, 0]], "X continues");
    interfaceParents.set(1, { group: 219 });
    assert.equal(tap(X).events[0].keyPressed, 120, "not with options open");
    interfaceParents.clear();
    parts[0].hidden = false;
    delete values.space;
    interfaceParents.set(1, { group: 213 });
    assert.deepEqual(tap(ONE).tabs, [], "the bank PIN keeps its numbers");
    interfaceParents.clear();

    // Control: held like the real key, and let go when a setting changes.
    values.control = new ModifierlessKeybind(88);
    press(X);
    assert.equal(ClientState.isCtrlPressed(), true);
    release(X);
    assert.equal(ClientState.isCtrlPressed(), false);
    press(X);
    remapping.releaseHeld();
    assert.equal(ClientState.isCtrlPressed(), false);
    release(X);
    values.control = ModifierlessKeybind.parse("0:64");
    const SHIFT = key("ShiftLeft", "Shift", 16, { shiftKey: true });
    press(SHIFT);
    assert.equal(ClientState.isCtrlPressed(), true);
    release({ ...SHIFT, shiftKey: false } as any);
    assert.deepEqual([ClientState.isCtrlPressed(), ClientState.isShiftPressed()], [false, false]);
    delete values.control;
    assert.equal(tap(key("KeyD", "d", 68, { metaKey: true })).held.includes("ArrowRight"), false, "Cmd+D isn't remapped");

    // Enter opens the line; keys type; a key held since before is released as the camera key.
    press(W);
    const opened = tap(ENTER);
    assert.ok(remapping.isTyping() && opened.events.every((event) => event.chatBlocked), "the opening Enter sends nothing");
    press({ ...W, repeat: true } as any);
    release(W);
    assert.equal(input.keys.size, 0, "neither ArrowUp nor the KeyW its repeats held");
    assert.deepEqual(tap(ONE).events, [{ keyTyped: -1, keyPressed: 49, code: "Digit1" }]);
    frame();
    assert.equal(line.text, "tester: *");
    varcs.set(CHATINPUT, "hello");
    tap(BACKSPACE);
    assert.equal(remapping.isTyping(), true, "Backspace with text only deletes");
    assert.deepEqual(tap(ESCAPE), { events: [], held: [], tabs: [] }, "Esc leaves the message and opens no tab");
    tap(ENTER);
    press(ESCAPE);
    assert.deepEqual(press({ ...ESCAPE, repeat: true } as any).events, [], "nor does holding it close anything");
    release(ESCAPE);
    assert.equal(tap(ESCAPE).events[0].keyTyped, 13, "the next Esc is Esc again");
    frame();
    assert.deepEqual([varcs.get(CHATINPUT), line.text], ["", "tester: Press Enter to Chat..."]);
    // "/" opens the line and is typed into it.
    assert.deepEqual(tap(SLASH).events, [{ keyTyped: -1, keyPressed: 47, code: "Slash" }]);
    tap(BACKSPACE);
    assert.equal(remapping.isTyping(), false, "Backspace on an empty line locks it");
    tap(ENTER);
    assert.equal(tap(ENTER).events[0].chatBlocked, undefined, "the closing Enter reaches the chatbox, which sends");
    assert.equal(remapping.isTyping(), false);

    // Nothing is remapped while something else has the keys.
    const typesW = (why: string) => assert.deepEqual(tap(W).events, [{ keyTyped: -1, keyPressed: 119, code: "KeyW" }], why);
    state.prompt = true; typesW("an amount"); state.prompt = false;
    state.elsewhere = true; typesW("First Person"); state.elsewhere = false;
    chatbox.onKey = null; typesW("a chatbox prompt"); chatbox.onKey = [73];
    for (const [varc, group] of [[WORLDMAP_SEARCHING, 595], [DISPLAYNAME_INPUT_LISTENING, 980]]) {
        varcs.set(varc, 1);
        assert.deepEqual(tap(W).held, ["ArrowUp"], `${group} closed with its input focused`);
        interfaceParents.set(1, { group });
        typesW(`${group}'s input`);
        interfaceParents.clear();
        varcs.set(varc, 0);
    }
    interfaceParents.set(1, { group: 134 });
    assert.deepEqual(tap(W).held, ["ArrowUp"], "All Settings open, search not focused");
    varbits.set(16073, 1);
    assert.deepEqual(tap(W).held, ["ArrowUp"], "script 1701 needs both varbits");
    varbits.set(16074, 1); typesW("All Settings search"); varbits.set(16073, 0); varbits.set(16074, 0);
    interfaceParents.set(1, { group: 458 }); typesW("the build menu");
    interfaceParents.clear();

    // WASD Camera does nothing while Key Remapping is on, and works again after.
    remapping.detach();
    await wasd.start();
    wasd.onPluginMessage({ channel: WASD_CAMERA_CHANNEL, data: { available: true } } as any);
    assert.equal(wasd.isEnabled(), true);
    assert.deepEqual(tap(UP).held, [], "WASD Camera: the arrows are off");
    wasd.setOverridden(true);
    remapping.attach();
    assert.deepEqual(tap(UP).held, ["ArrowUp"]);
    tap(ENTER);
    frame();
    assert.equal(line.text, "tester: *", "WASD Camera doesn't lock the line Key Remapping opened");
    remapping.detach();
    wasd.setOverridden(false);
    assert.deepEqual(tap(UP).held, []);
    assert.deepEqual(tap(W).held, ["ArrowUp"]);

    // The plugin itself, as the plugin manager builds it.
    const storage = new Map<string, string>();
    const bus = new EventBus();
    const configManager = new ConfigManager(bus, {
        getItem: (name: string) => storage.get(name) ?? null,
        setItem: (name: string, value: string) => void storage.set(name, value),
        removeItem: (name: string) => void storage.delete(name),
    } as any);
    const plugin = new PluginInjector(configManager)
        .provide(CLIENT_TOKEN, client)
        .provide(ConfigManager, configManager)
        .provide(ChatboxPanelManager, { getCurrentInput: () => undefined } as any)
        .provide(PluginManager, { getPlugin: (type: unknown) => (type === WasdCameraPlugin ? wasd : undefined) } as any)
        .runWith(() => new KeyRemappingPlugin());
    assert.equal(KeyRemappingPlugin.descriptor.enabledByDefault, false);
    await plugin.start();
    assert.deepEqual([input.keyRemapping, wasd.isEnabled()], [plugin.remapping, false]);
    line.text = "tester: *";
    plugin.onScriptFinished(CHAT_LINE_REDRAW_SCRIPT);
    assert.equal(line.text, "tester: Press Enter to Chat...");
    configManager.setConfiguration("keyremapping", "control", "88:0");
    press(X);
    assert.equal(ClientState.isCtrlPressed(), true);
    plugin.onConfigChanged(new ConfigChanged("keyremapping", "control", "88:0", "0:128"));
    assert.equal(ClientState.isCtrlPressed(), false);
    release(X);
    await plugin.stop();
    assert.deepEqual([input.keyRemapping, wasd.isEnabled()], [undefined, true]);

    // Keybind settings: stored and read back as modifierless, with names for the keys.
    const item = KeyRemappingConfig.items.up;
    const bound = keybindLike(item.default, Keybind.fromEvent(key("Minus", "_", 173, { shiftKey: true })));
    assert.equal(bound.describe(), "-");
    const read = parseConfigValue(item, serializeConfigValue(item, bound));
    assert.ok(read instanceof ModifierlessKeybind && read.equals(bound));
    assert.equal(Keybind.parse("173:0").describe(), "-", "saved in Firefox before");
    assert.ok(config.control().matches(key("ControlLeft", "Control", 17, { ctrlKey: true })));
    assert.equal(config.control().matches(key("ShiftLeft", "Shift", 16, { shiftKey: true })), false);
    console.log("key remapping ok");
}

main().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
