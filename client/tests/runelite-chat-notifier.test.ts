import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ChatMessageType } from "@runelite/api/ChatMessageType";
import { ScriptCallbackEvent, type ChatMessage } from "@runelite/api/events";
import { WorldPoint } from "@runelite/api/coords/WorldPoint";
import * as VarbitID from "@runelite/api/gameval/VarbitID";
import * as VarPlayerID from "@runelite/api/gameval/VarPlayerID";
import { Color } from "@runelite/awt/Color";
import { ChatColorType } from "@runelite/client/chat/ChatColorType";
import { ChatMessageBuilder } from "@runelite/client/chat/ChatMessageBuilder";
import { ChatMessageManager } from "@runelite/client/chat/ChatMessageManager";
import { QueuedMessage } from "@runelite/client/chat/QueuedMessage";
import { ConfigGroup, ConfigItem } from "@runelite/client/config/ConfigItem";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { Notification } from "@runelite/client/config/Notification";
import { notificationMessage, Notifier } from "@runelite/client/Notifier";
import { PluginConfigView } from "@runelite/client/ui/plugin/PluginConfigView";
import { getTransmitCycles } from "../game/TransmitCycles";
import { chatHistory } from "../rs/cs2/ChatHistory";
import { Cs2Vm } from "../rs/cs2/Cs2Vm";
import { assembleRs2asm } from "../rs/cs2/rs2asm";
import { bindChatEvents } from "../runelite/impl/ChatEventSource";
import { ClientImpl } from "../runelite/impl/ClientImpl";

// Chat messages and notifications from plugins, through the client's own chat history and script VM.

const { CLAN_CHAT, CLAN_GIM_CHAT, CLAN_GIM_MESSAGE, CLAN_MESSAGE, CONSOLE, FRIENDSCHAT, GAMEMESSAGE, PRIVATECHAT, PUBLICCHAT } = ChatMessageType;

/** RuneLite's chatbox script around "chatMessageBuilding": it builds the line of message `uid` and prints it. */
const buildLine = assembleRs2asm(`.id 84
.int_arg_count 2
.long_arg_count 0
.obj_arg_count 0
   iload 1
   iload 0
   iload 0
   chat_gethistoryex_byuid
   pop_int
   pop_object
   pop_int
   ostore 2
   ostore 1
   ostore 0
   pop_int
   pop_int
   oload 1
   oload 0
   oload 2
   sconst "time"
   sconst "chatMessageBuilding"
   runelite_callback
   pop_int
   pop_int
   pop_object
   writeconsole
   pop_object
   pop_object
   return`);

let vm: Cs2Vm, api: ClientImpl, manager: ChatMessageManager, varps: Map<number, number>;
let transparent: boolean, resized: boolean, tile: WorldPoint | null;

beforeEach(() => {
    chatHistory.clear();
    chatHistory.addedListeners.clear();
    chatHistory.beforeInsertListeners.clear();
    [varps, transparent, resized, tile] = [new Map(), false, true, new WorldPoint(3222, 3222, 0)];
    vm = new Cs2Vm({ widgetManager: { beginBatch() {}, endBatch() {} }, friendList: [], ignoreList: [] } as never);
    api = new ClientImpl({ cs2Vm: vm } as never);
    Object.assign(api, {
        isResized: () => resized,
        getVarbitValue: (id: number) => (id === VarbitID.CHATBOX_TRANSPARENCY && transparent ? 1 : 0),
        getVarpValue: (id: number) => varps.get(id) ?? 0,
        getLocalPlayer: () => tile && { getWorldLocation: () => tile },
    });
    manager = new ChatMessageManager(api);
    vm.scriptCallbackListeners.add((_script, name) => manager.onScriptCallback(name));
});

/** What the chatbox shows for a message. */
function line(uid: number, splitPrivate = 0): string {
    const { log } = console;
    let shown = "";
    // The script's writeconsole.
    console.log = (text: string) => void (shown = text);
    try {
        vm.run(buildLine, [uid, splitPrivate]);
    } finally {
        console.log = log;
    }
    return shown;
}

const messages = () => [...api.getMessages()].map((node) => [node.getType(), node.getName(), node.getValue(), node.getSender()]);

function events(): ChatMessage[] {
    const seen: ChatMessage[] = [];
    bindChatEvents(chatHistory, (event) => seen.push(event));
    return seen;
}

test("addChatMessage puts a line in the chatbox and posts it", () => {
    const seen = events();
    const node = api.addChatMessage(FRIENDSCHAT, "Zezima", "hello", "Lobby");
    assert.deepEqual(messages(), [[FRIENDSCHAT, "Zezima", "hello", "Lobby"]]);
    assert.equal(line(node.getId()), "hello");
    const [event] = seen;
    assert.deepEqual([event.getType(), event.getName(), event.getMessage(), event.getSender()], [FRIENDSCHAT, "Zezima", "hello", "Lobby"]);
    assert.equal(event.getMessageNode(), node, "the same node");
    assert.ok(Math.abs(event.getTimestamp() - Date.now() / 1000) < 5, "in seconds");
    assert.equal(event.getTimestamp(), node.getTimestamp());

    assert.equal(api.addChatMessage(GAMEMESSAGE, "", "quiet", null, false).getSender(), null);
    assert.equal(seen.length, 1, "postEvent false");
    chatHistory.addMessage("game", "from the server");
    assert.equal(seen.length, 2);
    assert.equal(seen[1].getSender(), null, "no sender");
});

test("an event's message is in the chatbox by then, and can be changed", () => {
    let count = 0;
    bindChatEvents(chatHistory, (event) => {
        assert.equal(api.getMessages().get(event.getMessageNode().getId()), event.getMessageNode());
        event.getMessageNode().setValue(`${event.getMessage()} (${++count})`);
    });
    const id = chatHistory.addMessage("game", "Well done");
    assert.equal(line(id), "Well done (1)");
});

test("a message node changes the line", () => {
    const node = api.addChatMessage(PUBLICCHAT, "Bob", "hi", null);
    node.setName("Alice");
    node.setSender("Cave");
    node.setTimestamp(1000);
    assert.deepEqual(messages(), [[PUBLICCHAT, "Alice", "hi", "Cave"]]);
    assert.equal(node.getTimestamp(), 1000);
    assert.equal(chatHistory.getByUid(node.getId())!.timestamp, 1_000_000, "the engine keeps milliseconds");
    node.setSender(null);
    assert.equal(node.getSender(), null);
    assert.equal(node.getRuneLiteFormatMessage(), null);
    node.setRuneLiteFormatMessage("<colHIGHLIGHT>hey");
    assert.equal(node.getValue(), "hi");
    assert.equal(line(node.getId()), "<col=000000>hey");

    const cycles = getTransmitCycles();
    cycles.cycleCntr = 700;
    api.refreshChat();
    assert.ok(cycles.chatCycle >= 700, "refreshChat runs the chatbox's scripts again");
});

test("Group Ironman chat is clan chat with a mark", () => {
    const seen = events();
    const node = api.addChatMessage(CLAN_GIM_CHAT, "Bob", "tick", "Group");
    assert.deepEqual([chatHistory.getByUid(node.getId())!.type, chatHistory.getByUid(node.getId())!.text], [CLAN_CHAT, "|tick"]);
    assert.deepEqual([seen[0].getType(), seen[0].getMessage(), node.getType(), node.getValue()], [CLAN_GIM_CHAT, "tick", CLAN_GIM_CHAT, "tick"]);
    node.setValue("tock");
    assert.equal(line(node.getId()), "|tock");
    node.setRuneLiteFormatMessage("<colNORMAL>tock");
    assert.equal(line(node.getId()), "|<col=7f0000>tock", "the script takes the mark off");
    chatHistory.addMessage(CLAN_MESSAGE, "|joined");
    assert.deepEqual([seen[1].getType(), seen[1].getMessage()], [CLAN_GIM_MESSAGE, "joined"]);
    chatHistory.addMessage(CLAN_CHAT, "plain", "Bob");
    assert.deepEqual([seen[2].getType(), seen[2].getMessage()], [CLAN_CHAT, "plain"]);
    chatHistory.addMessage(PUBLICCHAT, "|plain", "Bob");
    assert.deepEqual([seen[3].getType(), seen[3].getMessage()], [PUBLICCHAT, "|plain"]);
});

test("a group line keeps its mark in the history, whoever formats it", () => {
    // The published Chat Notifications plugin writes the whole line, mark and all, as it comes in.
    chatHistory.beforeInsertListeners.add((message) => (message.text = message.runeLiteFormatMessage = "|<u>hey</u>"));
    const id = chatHistory.addMessage(CLAN_CHAT, "|hey", "Bob");
    assert.equal(line(id), "|<u>hey</u>");
    const node = api.getMessages().get(id)!;
    assert.equal(node.getRuneLiteFormatMessage(), "<u>hey</u>");
    node.setRuneLiteFormatMessage("<colNORMAL>ho");
    assert.equal(chatHistory.getByTypeAndLine(CLAN_CHAT, 0), "|<colNORMAL>ho");
    node.setRuneLiteFormatMessage(null);
    assert.equal(chatHistory.getByTypeAndLine(CLAN_CHAT, 0), "|<u>hey</u>", "the text again");
});

test("an event has the text as it came, when another plugin has rewritten the line", () => {
    const seen = events();
    chatHistory.beforeInsertListeners.add((message) => { message.text = `<col=ff0000>${message.text}</col>`; message.from = "x"; });
    chatHistory.addMessage("game", "You win.");
    assert.deepEqual([seen[0].getMessage(), seen[0].getName(), seen[0].getMessageNode().getValue()], ["You win.", "", "<col=ff0000>You win.</col>"]);
});

test("a full chat history is trimmed before the event", () => {
    const first = api.addChatMessage(GAMEMESSAGE, "", "0", null).getId();
    let count = 0;
    bindChatEvents(chatHistory, () => (count = [...api.getMessages()].length, assert.equal(api.getMessages().get(first) === null, count === 100 && added > 100)));
    let added = 1;
    while (added < 103) { added++; api.addChatMessage(GAMEMESSAGE, "", String(added), null); }
    assert.equal(count, 100);
    chatHistory.addedListeners.clear();
    chatHistory.addedListeners.add((message) => message.text === "last" && chatHistory.clear());
    assert.equal(api.addChatMessage(GAMEMESSAGE, "", "last", null).getValue(), "last", "also when it is gone by then");
});

test("getMessages finds and keeps messages by id", () => {
    const first = api.addChatMessage(PUBLICCHAT, "a", "1", null), second = api.addChatMessage(GAMEMESSAGE, "", "2", null);
    assert.deepEqual([...api.getMessages()], [first, second], "oldest first");
    assert.equal(api.getMessages().get(second.getId()), second);
    assert.equal(api.getMessages().get(99_999), null);
    api.getMessages().put(first, 99_999);
    assert.equal(api.getMessages().get(99_999), first);
});

test("ChatMessageBuilder escapes text and names colours", () => {
    const text = new ChatMessageBuilder().append(ChatColorType.NORMAL).append("a <b> @c\r\nd").append(ChatColorType.HIGHLIGHT)
        .append(new Color(255, 0, 16), "red").img(3).build();
    assert.equal(text, "<colNORMAL>a <lt>b<gt> <at>c<br>d<colHIGHLIGHT><col=ff0010>red</col><img=3>");
});

test("queued messages are added on the next client tick, in order", () => {
    const seen = events();
    manager.queue(QueuedMessage.builder().type(CONSOLE).name("Plugin").value("one").build());
    manager.queue(QueuedMessage.builder().type(CONSOLE).sender("s").runeLiteFormattedMessage("<colHIGHLIGHT>two").timestamp(1234).build());
    assert.equal(seen.length, 0);
    manager.process();
    manager.process();
    assert.deepEqual(messages(), [[CONSOLE, "Plugin", "one", null], [CONSOLE, "", "<colHIGHLIGHT>two", "s"]]);
    const [one, two] = api.getMessages();
    assert.equal(two.getTimestamp(), 1234);
    assert.ok(one.getTimestamp() > 1234, "0 is the moment it is added");
    assert.equal(one.getRuneLiteFormatMessage(), null);
    assert.equal(line(two.getId()), "<col=ef1020>two");
    assert.throws(() => QueuedMessage.builder().value("x").build(), /type/);

    const again = QueuedMessage.builder().type(CONSOLE).value("reply").build();
    bindChatEvents(chatHistory, () => manager.queue(again));
    manager.queue(again);
    manager.process();
    assert.equal(messages().length, 3, "an answer to a message waits, so two plugins can't hang the client");
    manager.process();
    assert.equal(messages().length, 4);
});

test("a listener's error doesn't lose the other queued messages", (t) => {
    const errors = t.mock.method(console, "error", () => {});
    chatHistory.beforeInsertListeners.add((message) => { if (message.text === "one") throw new Error("plugin"); });
    for (const value of ["one", "two", "three"]) manager.queue(QueuedMessage.builder().type(CONSOLE).value(value).build());
    manager.process();
    assert.deepEqual([messages().map(([, , value]) => value), errors.mock.callCount()], [["two", "three"], 1]);
});

test("no plugin messages on Tutorial Island", () => {
    const message = QueuedMessage.builder().type(CONSOLE).value("x").build();
    tile = new WorldPoint(3094, 3107, 0);
    manager.queue(message);
    manager.process();
    assert.deepEqual(messages(), []);
    tile = null;
    manager.queue(message);
    manager.process();
    assert.equal(messages().length, 1, "without a player it is added");
});

test("a line's colours follow its type, the chatbox and the game's settings", () => {
    const show = (type: ChatMessageType, split = 0) => {
        const node = api.addChatMessage(type, "", "", null);
        node.setRuneLiteFormatMessage("<colNORMAL>a<colHIGHLIGHT>b<colNORMAL>c");
        return line(node.getId(), split);
    };
    assert.equal(show(PUBLICCHAT), "<col=0000ff>a<col=000000>b<col=0000ff>c");
    varps.set(VarPlayerID.OPTION_CHAT_COLOUR_PUBLIC_OPAQUE, 0x123456 + 1);
    assert.equal(show(PUBLICCHAT), "<col=123456>a<col=000000>b<col=123456>c", "chosen in the settings");
    transparent = true;
    assert.equal(show(PUBLICCHAT), "<col=9090ff>a<col=ffffff>b<col=9090ff>c");
    assert.equal(show(CONSOLE), "<col=ffffff>a<col=ef1020>b<col=ffffff>c");
    resized = false;
    assert.equal(show(CONSOLE), "<col=000000>a<col=ef1020>b<col=000000>c", "the fixed layout's chatbox is opaque");
    assert.equal(show(PRIVATECHAT), "<col=7f0000>a<col=002783>b<col=7f0000>c");
    assert.equal(show(PRIVATECHAT, 1), "</col>a<col=002783>b</col>c", "split private chat has a colour of its own");
    assert.equal(show(GAMEMESSAGE), "<colNORMAL>a<colHIGHLIGHT>b<colNORMAL>c", "a type without colours: the text renderer skips the tags");
});

test("every type has RuneLite's colours", () => {
    const V = VarPlayerID, T = ChatMessageType;
    const channel = ["7f0000", "ef5050", "000000", "ffffff"], info = ["000000", "ffffff", "ff0000", "ff0000"], examine = ["000000", "ffffff", "0000ff", "00ff00"];
    const publicChat = ["0000ff", "9090ff", "000000", "ffffff", V.OPTION_CHAT_COLOUR_PUBLIC_OPAQUE, V.OPTION_CHAT_COLOUR_PUBLIC_TRANSPARENT];
    const privateChat = ["7f0000", "bf2020", "002783", "ffffff", V.OPTION_CHAT_COLOUR_PRIVATE_OPAQUE, V.OPTION_CHAT_COLOUR_PRIVATE_TRANSPARENT];
    const expected: [ChatMessageType, (string | number)[]][] = [
        [T.PUBLICCHAT, publicChat], [T.MODCHAT, publicChat], [T.PRIVATECHAT, privateChat], [T.PRIVATECHATOUT, privateChat], [T.MODPRIVATECHAT, privateChat],
        [T.FRIENDSCHAT, [...channel, V.OPTION_CHAT_COLOUR_FRIENDSCHAT_OPAQUE, V.OPTION_CHAT_COLOUR_FRIENDSCHAT_TRANSPARENT]],
        [T.CLAN_CHAT, [...channel, V.OPTION_CHAT_COLOUR_CLANCHAT_OPAQUE, V.OPTION_CHAT_COLOUR_CLANCHAT_TRANSPARENT]],
        [T.CLAN_GUEST_CHAT, [...channel, V.OPTION_CHAT_COLOUR_GUESTCLAN_OPAQUE, V.OPTION_CHAT_COLOUR_GUESTCLAN_TRANSPARENT]],
        [T.CLAN_GIM_CHAT, [...channel, V.OPTION_CHAT_COLOUR_GIMCHAT_OPAQUE, V.OPTION_CHAT_COLOUR_GIMCHAT_TRANSPARENT]],
        [T.FRIENDSCHATNOTIFICATION, info], [T.CLAN_GUEST_MESSAGE, info],
        [T.CLAN_MESSAGE, [...info, V.OPTION_CHAT_COLOUR_CLANBROADCAST_OPAQUE, V.OPTION_CHAT_COLOUR_CLANBROADCAST_TRANSPARENT]],
        [T.CLAN_GIM_MESSAGE, [...info, V.OPTION_CHAT_COLOUR_GIMBROADCAST_OPAQUE, V.OPTION_CHAT_COLOUR_GIMBROADCAST_TRANSPARENT]],
        [T.CONSOLE, ["000000", "ffffff", "ef1020", "ef1020"]], [T.ITEM_EXAMINE, examine], [T.NPC_EXAMINE, examine], [T.OBJECT_EXAMINE, examine],
    ];
    for (const [type, [opaque, clear, highOpaque, highClear, ...settings]] of expected) {
        for (const background of [0, 1]) {
            transparent = background === 1;
            varps.clear();
            const show = () => manager.formatRuneLiteMessage("<colNORMAL>a<colHIGHLIGHT>b", type, false);
            const high = [highOpaque, highClear][background];
            assert.equal(show(), `<col=${[opaque, clear][background]}>a<col=${high}>b`, `type ${type}`);
            if (!settings.length) continue;
            varps.set(settings[background] as number, 0xabcdef + 1);
            assert.equal(show(), `<col=abcdef>a<col=${high}>b`, `type ${type}'s own colour`);
        }
    }
});

test("other lines and callbacks are left alone", () => {
    const node = api.addChatMessage(PUBLICCHAT, "Bob", "<colNORMAL>typed", null);
    assert.equal(line(node.getId()), "<colNORMAL>typed", "only a RuneLite format has colours");
    node.setRuneLiteFormatMessage("x");
    manager.onScriptCallback("chatFilterCheck");
    assert.equal(node.getValue(), "<colNORMAL>typed");
});

test("the notifier's setting decides, and it writes a highlighted line", () => {
    const chat: string[] = [], game: string[] = [];
    const notifier = new Notifier({ addGameMessage: (text) => game.push(text) }, (text) => chat.push(text));
    notifier.notify("one");
    notifier.notify(Notification.ON, "two");
    notifier.notify(Notification.OFF, "three");
    assert.deepEqual([chat, game], [["one", "two"], []]);
    new Notifier({ addGameMessage: (text) => game.push(text) }).notify("old");
    assert.deepEqual(game, ["<col=ff0000>old</col>"], "published plugins make their own");

    manager.queue(notificationMessage("HP < 10"));
    manager.process();
    const [node] = api.getMessages();
    assert.deepEqual([node.getType(), node.getName(), line(node.getId())], [CONSOLE, "RuneLite", "<col=ef1020>HP <lt> 10"]);
});

test("a Notification setting is a checkbox stored as RuneLite's", () => {
    const stored = new Map<string, string>();
    const configManager = new ConfigManager(undefined, {
        get length() { return stored.size; },
        key: (index: number) => [...stored.keys()][index] ?? null,
        getItem: (key: string) => stored.get(key) ?? null,
        setItem: (key: string, value: string) => void stored.set(key, value),
        removeItem: (key: string) => void stored.delete(key),
    } as never);
    const descriptor = ConfigGroup("notices", {
        on: ConfigItem<Notification>({ name: "On", default: Notification.ON }),
        off: ConfigItem<Notification>({ name: "Off", default: Notification.OFF }),
    });
    const config = configManager.getConfig(descriptor);
    const state = () => [config.on().isEnabled(), config.off().isEnabled()];
    const boxes = () => renderToStaticMarkup(createElement(PluginConfigView, { name: "N", descriptor, configManager, onBack: () => {} } as never))
        .match(/<input type="checkbox"[^>]*>/g)!.map((box) => box.includes("checked"));
    assert.deepEqual([state(), boxes()], [[true, false], [true, false]]);
    configManager.setConfigValue(descriptor, "on", false);
    configManager.setConfigValue(descriptor, "off", Notification.ON);
    assert.deepEqual([state(), boxes()], [[false, true], [false, true]]);
    assert.deepEqual([configManager.getConfiguration("notices", "on"), configManager.getConfiguration("notices", "off")], ["false", "true"]);
    const read = (raw: string) => { for (const key of ["on", "off"]) configManager.setConfiguration("notices", key, raw); return state(); };
    assert.deepEqual(read('{"enabled":true,"initialized":true,"volume":100}'), [true, true], "from a RuneLite profile");
    assert.deepEqual(read('{"enabled":false,"initialized":true}'), [false, false]);
    assert.deepEqual(read("nonsense"), [true, false], "the default");
});

test("the client provides both and adds queued messages each tick", async () => {
    (globalThis as any).self = globalThis;
    for (const extension of [".glsl", ".wgsl", ".vert", ".frag", ".css", ".png", ".jpg", ".webp", ".wasm", ".cs2"]) {
        require.extensions[extension] = (module: any) => { module.exports = ""; };
    }
    const { RuneLite } = await import("../runelite/client/RuneLite");
    const { GroundItemStore } = await import("../game/data/ground/GroundItemStore");
    const { GameState } = await import("../game/login/GameState");
    const { PlayerEcs } = await import("../game/ecs/PlayerEcs");
    const { createNpcEcs } = await import("../game/ecs/createNpcEcs");
    const { WorldViewManager } = await import("../game/worldview/WorldViewManager");
    const client: any = { loginState: {}, stateMachine: { subscribe: () => () => {} }, clientPlugins: { add() {} }, groundItems: new GroundItemStore(),
        gameState: GameState.LOGIN_SCREEN, playerEcs: new PlayerEcs(), npcEcs: createNpcEcs(() => undefined, () => {}),
        worldViewManager: new WorldViewManager(), cs2Vm: vm, addGameMessage: () => assert.fail("not a game message") };
    const runeLite = RuneLite.start(client, false);
    const seen: string[] = [];
    vm.scriptCallbackListeners.clear();
    (runeLite as any).boundVm = undefined;
    runeLite.bindScriptSources();
    const injector = runeLite.pluginManager.getInjector();
    assert.equal(injector.get(ChatMessageManager), runeLite.chatMessageManager);
    const notifier = injector.get(Notifier);
    bindChatEvents(chatHistory, (event) => seen.push(event.getMessage()));
    notifier.notify("at the login screen");
    runeLite.postClientTick();
    assert.deepEqual(seen, []);
    client.gameState = GameState.LOGGED_IN;
    notifier.notify("idle");
    runeLite.postClientTick();
    assert.deepEqual(seen, ["<colHIGHLIGHT>idle"]);
    const seenByPlugin: unknown[] = [];
    runeLite.eventBus.subscribe(ScriptCallbackEvent, (event) => {
        if (event.getEventName() !== "chatMessageBuilding") return;
        const stack = api.getObjectStack(), at = api.getObjectStackSize() - 2;
        seenByPlugin.push(stack[at]);
        stack[at] = `12:00 ${stack[at]}`;
    });
    Object.assign(client, { widgetManager: { rootInterface: 548 }, varManager: { getVarbit: () => 0, getVarp: () => 0 } });
    const [node] = api.getMessages();
    assert.equal(line(node.getId()), "12:00 <col=ef1020>idle", "the client's own scripts show the colour");
    assert.deepEqual(seenByPlugin, ["<col=ef1020>idle"], "a plugin changes the line after that");
});

test("hub plugins share the client's chat classes", () => {
    const modules = readFileSync(join(__dirname, "../runelite/client/plugins/releaseApi.js"), "utf8");
    for (const name of ["chat/ChatColorType", "chat/ChatMessageBuilder", "chat/ChatMessageManager", "chat/QueuedMessage", "config/Notification"]) {
        assert.ok(modules.includes(`"runelite/client/${name}": `), name);
    }
});
