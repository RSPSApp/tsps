import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ChatMessageType } from "@runelite/api/ChatMessageType";
import type { ChatMessage } from "@runelite/api/events";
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
    const client: any = { stateMachine: { subscribe: () => () => {} }, clientPlugins: { add() {} }, groundItems: new GroundItemStore(),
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
    Object.assign(client, { widgetManager: { rootInterface: 548 }, varManager: { getVarbit: () => 0, getVarp: () => 0 } });
    const [node] = api.getMessages();
    assert.equal(line(node.getId()), "<col=ef1020>idle", "the client's own scripts show the colour");
});
