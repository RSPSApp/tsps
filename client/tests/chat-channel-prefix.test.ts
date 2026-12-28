import { strict as assert } from "node:assert";

import { decodeClientPacket } from "../../server/src/main/typescript/elvarg/net/protocol/ClientProtocol";
import { state } from "../network/serverConnection/state";
import { Opcodes } from "../rs/cs2/Opcodes";
import { registerChatOps } from "../rs/cs2/handlers/ChatOps";
import type { HandlerMap } from "../rs/cs2/handlers/HandlerTypes";
import { InputManager } from "../game/InputManager";
import { processWidgetKeyboardInput } from "../game/widgets/input/widgetKeyboardInput";
import { setPacketSocket, flushPackets } from "../network/packet";
import { WidgetInputController } from "../game/widgets/WidgetInputController";
import { ClientScriptLoader } from "../game/cs2/ClientScriptLoader";
import { CacheSystem } from "../rs/cache/CacheSystem";
import { Cs2Vm } from "../rs/cs2/Cs2Vm";
import { Script } from "../rs/cs2/Script";
import { loadCache, loadCacheInfos, loadCacheList } from "../scripts/cache/load-util";
import { handleCommandShortcut } from "../game/chat/commandShortcuts";

let sentPacket: Uint8Array | undefined;
(globalThis as any).WebSocket = { OPEN: 1 };
state.socket = {
    readyState: 1,
    send: (packet: Uint8Array) => {
        sentPacket = packet;
    },
} as any;

// Shortcuts send the same command packets as typed ::commands, without changing chat input.
const shortcut = (key: string, overrides: Partial<KeyboardEvent> = {}, loggedIn = true) => {
    sentPacket = undefined;
    let prevented = false, stopped = false;
    const handled = handleCommandShortcut({
        key, ctrlKey: true, altKey: false, shiftKey: false, metaKey: false, repeat: false,
        isComposing: false, target: null,
        preventDefault: () => { prevented = true; },
        stopImmediatePropagation: () => { stopped = true; },
        ...overrides,
    } as KeyboardEvent, loggedIn);
    return { handled, prevented, stopped };
};
for (const [key, command] of [[";", "teleports"], ["/", "commands"]]) {
    assert.deepEqual(shortcut(key), { handled: true, prevented: true, stopped: true });
    assert.ok(sentPacket);
    assert.deepEqual(decodeClientPacket(Buffer.from(sentPacket!)), {
        type: "chat", text: `::${command}`, messageType: "public",
    });
}
assert.ok(shortcut("/", { repeat: true }).handled);
assert.equal(sentPacket, undefined, "holding a shortcut does not send more commands");
for (const overrides of [{ ctrlKey: false }, { altKey: true }, { shiftKey: true }, { metaKey: true },
    { isComposing: true }, { target: { closest: () => ({}) } as unknown as EventTarget }]) {
    assert.equal(shortcut("/", overrides).handled, false);
    assert.equal(sentPacket, undefined);
}
assert.equal(shortcut("/", {}, false).handled, false, "no shortcut before login");
for (const key of ["t", "c", "a", "; "]) {
    assert.equal(shortcut(key).handled, false, "browser and ordinary keys keep their behavior");
}

const handlers: HandlerMap = new Map();
registerChatOps(handlers);
const sendPublic = handlers.get(Opcodes.CHAT_SENDPUBLIC);
const sendClan = handlers.get(Opcodes.CHAT_SENDCLAN);
const sendPrivate = handlers.get(Opcodes.CHAT_SENDPRIVATE);
const setFilter = handlers.get(Opcodes.CHAT_SETFILTER);
assert.ok(sendPublic);
assert.ok(sendClan);
assert.ok(sendPrivate);
assert.ok(setFilter);

const clearedVarcs: Array<[number, string]> = [];
sendPublic(
    {
        stringStack: ["/hello channel"],
        stringStackSize: 1,
        intStack: Int32Array.from([2]),
        intStackSize: 1,
        varManager: {
            setVarcString: (id: number, value: string) => clearedVarcs.push([id, value]),
        },
    } as any,
    0,
    null,
);

assert.ok(sentPacket);
assert.deepEqual(decodeClientPacket(Buffer.from(sentPacket)), {
    type: "chat",
    text: "hello channel",
    messageType: "friends_chat",
});
assert.deepEqual(clearedVarcs, [[335, ""]]);

sentPacket = undefined;
sendPublic(
    {
        stringStack: ["hello public"],
        stringStackSize: 1,
        intStack: Int32Array.from([0]),
        intStackSize: 1,
        varManager: { setVarcString: () => {} },
    } as any,
    0,
    null,
);
assert.ok(sentPacket);
assert.deepEqual(decodeClientPacket(Buffer.from(sentPacket)), {
    type: "chat",
    text: "hello public",
    messageType: "public",
});

sentPacket = undefined;
sendClan(
    {
        stringStack: ["legacy channel must not use this opcode"],
        stringStackSize: 1,
        intStack: Int32Array.from([2, -1]),
        intStackSize: 2,
        varManager: { setVarcString: () => {} },
    } as any,
    0,
    null,
);
assert.equal(sentPacket, undefined);

// chat_send's call for `//`: chat type 3, the player's own clan (rsprox 322).
const clearedClanVarcs: Array<[number, string]> = [];
sendClan(
    {
        stringStack: ["hello clan"],
        stringStackSize: 1,
        intStack: Int32Array.from([3, 0]),
        intStackSize: 2,
        varManager: {
            setVarcString: (id: number, value: string) => clearedClanVarcs.push([id, value]),
        },
    } as any,
    0,
    null,
);
assert.ok(sentPacket);
assert.deepEqual(decodeClientPacket(Buffer.from(sentPacket)), {
    type: "clan_chat",
    clanType: 0,
    text: "hello clan",
});
assert.deepEqual(clearedClanVarcs, [[335, ""]]);

sendPrivate(
    {
        stringStack: ["Alice", "Meet me in Lumbridge."],
        stringStackSize: 2,
    } as any,
    0,
    null,
);
assert.ok(sentPacket);
assert.deepEqual(decodeClientPacket(Buffer.from(sentPacket)), {
    type: "private_message",
    recipient: "Alice",
    text: "Meet me in Lumbridge.",
});

setFilter(
    {
        intStack: Int32Array.from([1, 2, 0]),
        intStackSize: 3,
    } as any,
    0,
    null,
);
assert.ok(sentPacket);
assert.deepEqual(decodeClientPacket(Buffer.from(sentPacket)), {
    type: "chat_filter",
    publicMode: 1,
    privateMode: 2,
    tradeMode: 0,
});

// Execute the real cache's bank/command branch: ::bank must reach DOCHEAT,
// rather than sending the stock "something very silly" public chat line.
const cacheInfo = loadCacheList(loadCacheInfos()).latest;
const cache = CacheSystem.fromFiles(cacheInfo, loadCache(cacheInfo).files);
const scripts = new ClientScriptLoader({ getCacheSystem: () => cache });

// Native chat_send adds a slash for Friends Chat; the input script has already
// removed the user's Clan/Guest/Group routing prefix before calling it.
const nativeChatVm = new Cs2Vm({
    loadScript: (id: number) => scripts.load(id),
    varManager: {
        getVarbit: () => 0, getVarcInt: () => 0,
        setVarcInt() {}, setVarcString() {},
    },
    widgetManager: { beginBatch() {}, endBatch() {}, flushBatch() {} },
} as any);
const chatSend = scripts.load(5517);
assert.ok(chatSend);
for (const [type, clan, text, expected] of [
    [2, -1, "hello channel", { type: "chat", text: "hello channel", messageType: "friends_chat" }],
    [3, 0, "hello clan", { type: "clan_chat", text: "hello clan", clanType: 0 }],
    [4, 0, "hello guest", { type: "clan_chat", text: "hello guest", clanType: -1 }],
    [0, -1, "/literal slash", { type: "chat", text: "/literal slash", messageType: "public" }],
] as const) {
    sentPacket = undefined;
    nativeChatVm.execute(chatSend, [type, clan, 0, -1], [text]);
    assert.ok(sentPacket);
    assert.deepEqual(decodeClientPacket(Buffer.from(sentPacket)), expected);
}
sentPacket = undefined;
nativeChatVm.execute(chatSend, [3, 1, 0, -1], ["unsupported group chat"]);
assert.equal(sentPacket, undefined, "unavailable Group Ironman must not fall back to public or clan chat");

let commandBuffer = "";
const commandVm = new Cs2Vm({
    loadScript: (id: number) => scripts.load(id),
    varManager: {
        getVarcString: () => commandBuffer,
        setVarcString: (_id: number, value: string) => { commandBuffer = value; },
    },
    widgetManager: { beginBatch() {}, endBatch() {}, flushBatch() {} },
} as any);
for (const load of [() => scripts.load(73), () => scripts.loadIfExists(73)]) {
    scripts.clear();
    const chatScript = load();
    assert.ok(chatScript);
    const bankCheck = chatScript.stringOperands.indexOf("::bank");
    assert.ok(bankCheck >= 0, "the cache still contains the bank command check");
    const start = bankCheck - 1;
    const end = chatScript.instructions.indexOf(Opcodes.DOCHEAT, start) + 1;
    assert.ok(end > start, "the command branch ends at DOCHEAT");
    const commandScript = Object.assign(new Script(), chatScript, {
        instructions: Int32Array.from([...chatScript.instructions.slice(start, end), Opcodes.RETURN]),
        intOperands: Int32Array.from([...chatScript.intOperands.slice(start, end), 0]),
        stringOperands: [...chatScript.stringOperands.slice(start, end), null],
    });
    for (const text of ["::bank", "::bank ", "::BANK", "::bank 1", "::banker", "::players"]) {
        sentPacket = undefined;
        commandBuffer = text;
        commandVm.execute(commandScript);
        assert.ok(sentPacket, `${text} must send a command packet`);
        assert.deepEqual(decodeClientPacket(Buffer.from(sentPacket)), {
            type: "chat", text: text.trim(), messageType: "public",
        });
        assert.equal(commandVm.intStackSize, 0, "the command branch balances its integer stack");
        assert.equal(commandVm.stringStackSize, 0, "the command branch balances its string stack");
    }
}

// Construction must accept raw keys even when a plugin consumes keyboard input,
// chat widgets are hidden, and a stale dialog/search still claims focus.
const input = new InputManager();
input.addKeyHandler({ onKeyDown: () => true });
const rawKey = (key: string, keyCode: number) => ({
    key, keyCode, code: key, preventDefault() {},
} as KeyboardEvent);
input.onKeyDown(rawKey("x", 88));
assert.equal(input.keyEvents.length, 0);
for (const [key, code] of [["h", 72], ["i", 73], [" ", 32], ["1", 49], ["!", 49], ["Backspace", 8]] as const) {
    input.onKeyDown(rawKey(key, code), true);
}
let buffer = "";
let closed = 0;
const inputVm = { inputDialogType: 3, inputDialogWidgetId: 458 << 16, inputDialogString: "old", deferIfClose: () => closed++ };
const keyboardDeps = {
    getVarManager: () => ({ getVarcString: () => buffer, setVarcString: (_id: number, text: string) => buffer = text }),
    getCs2Vm: () => inputVm,
    getPendingInputDialogAction: () => null,
    getPendingTradeQuantityAction: () => null,
    setPendingInputDialogAction: (action: unknown) => assert.equal(action, null),
    setPendingTradeQuantityAction: (action: unknown) => assert.equal(action, null),
    getCustomInterfaces: () => assert.fail("construction must not reach search input"),
    executeScriptListener: (_widget: unknown, listener: number[]) => assert.deepEqual(listener, [223], "only the chat redraw script may run"),
} as any;
const widgetManager = { rootInterface: 161, interfaceParents: new Map([[1, { group: 458, type: 0 }]]), findWidget: () => ({ hidden: true }),
    getActiveShortcutWidgets: () => [] } as any;
const dispatch = () => {
    processWidgetKeyboardInput(keyboardDeps, { input } as any, widgetManager);
    input.keyEvents.length = 0;
};
dispatch();
assert.equal(buffer, "hi 1", "space must be inserted once, and Backspace must edit the standard buffer");
assert.equal(inputVm.inputDialogType, 0);
assert.equal(inputVm.inputDialogWidgetId, -1);
input.onKeyDown(rawKey("Enter", 13), true);
dispatch();
assert.deepEqual(decodeClientPacket(Buffer.from(sentPacket!)), { type: "chat", text: "hi 1", messageType: "public" });
assert.equal(buffer, "");
buffer = "/hello";
input.onKeyDown(rawKey("Enter", 13), true);
dispatch();
assert.deepEqual(decodeClientPacket(Buffer.from(sentPacket!)), { type: "chat", text: "hello", messageType: "friends_chat" });
buffer = "a".repeat(80);
input.onKeyDown(rawKey("b", 66), true);
dispatch();
assert.equal(buffer.length, 80);
widgetManager.rootInterface = 458;
widgetManager.interfaceParents.clear();
setPacketSocket(state.socket);
input.onKeyDown(rawKey("Escape", 27), true);
dispatch();
flushPackets();
assert.equal(closed, 1, "Escape must close a root build interface without the close-key varbit");
assert.deepEqual(decodeClientPacket(Buffer.from(sentPacket!)), { type: "interface_close" });

buffer = "";
const controller = new WidgetInputController({
    ...keyboardDeps, getInputManager: () => input, getWidgetManager: () => widgetManager,
    getWidgetInteraction: () => assert.fail("raw construction typing must not depend on UI picking"),
});
input.onKeyDown(rawKey("z", 90), true);
controller.handleConstructionKeyboardInput();
assert.equal(buffer, "z", "the raw key must reach the buffer immediately");
assert.equal(input.keyEvents.length, 0, "the frame dispatcher must not repeat raw input");
dispatch();
assert.equal(buffer, "z");

// Closing the build menu must restore the native onKey listener removed by
// cache script 2157, rather than relying on the construction-only fallback.
const chat: any = { uid: 162 << 16, hidden: false, onKey: null };
let chatLocked = 1;
let nativeKeys = 0;
const closeDeps: any = {
    ...keyboardDeps,
    getWidgetManager: () => widgetManager,
    getVarManager: () => ({ getVarbit: () => 0, getVarcInt: () => 0, setVarcInt: (id: number, value: number) => { assert.equal(id, 11); chatLocked = value; } }),
    getPendingInputDialogAction: () => null,
    getPendingTradeQuantityAction: () => null,
    getCustomInterfaces: () => ({ handleSearchKeyEvents: () => false }),
    executeScriptListener: (_widget: unknown, listener: number[], event: any) => {
        if (listener[0] === 927) {
            assert.equal(listener[1], 1);
            chat.onKey = [73, -2147483640, -2147483639];
        } else if (listener[0] === 73) {
            nativeKeys++;
            buffer += String.fromCharCode(event.keyPressed);
        } else assert.deepEqual(listener, [223]);
    },
};
widgetManager.rootInterface = 161;
widgetManager.findWidget = () => chat;
const closeController = new WidgetInputController(closeDeps);
closeController.onInterfaceClosed(458);
assert.equal(chatLocked, 0);
assert.ok(chat.onKey);
assert.equal(buffer, "z", "closing must preserve the chat draft");
input.keyEvents.push({ keyTyped: -1, keyPressed: "a".charCodeAt(0), code: "KeyA" });
processWidgetKeyboardInput(closeDeps, {
    input, mx: 0, my: 0, allRoots: [chat], visibleMap: new Map(), getStaticChildren: () => [],
} as any, widgetManager);
input.keyEvents.length = 0;
assert.equal(nativeKeys, 1, "normal chat must receive the first key after close exactly once");
assert.equal(buffer, "za");
chat.onKey = null;
closeController.onInterfaceClosed(12);
assert.equal(chat.onKey, null, "closing unrelated dialogs must not override their focus");

setPacketSocket(null);
state.socket = null;
console.log("chat-channel-prefix.test.ts: all tests passed");
