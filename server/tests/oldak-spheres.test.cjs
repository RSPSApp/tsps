// Run after `yarn build`: node --test tests/oldak-spheres.test.cjs
// Oldak's moving-over-distance spheres: Buy-sphere and Talk-to's "Can I buy a teleport sphere please?" ask where to,
// offer the destinations the player has unlocked, and make as many spheres as asked for (Transcript:Oldak; rsprox
// 3191, revision 232, for the lines the Wiki lacks, the chathead animations, the count prompt and the item box).
// Real engine: every plugin loaded, a real Player, Inventory and NPC, and the client's packets through
// ClientConnection.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, afterEach, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");

let core;
let I;
let index = 9700;
const cleanups = [];
const OLDAK = 11384;
const LAB = [2705, 5366, 0];
const TEXT_UIDS = new Set([(231 << 16) | 6, (217 << 16) | 6, (193 << 16) | 2]);
const ANIMATIONS = { 554: "chatquiz1", 567: "chathap1", 568: "chathap2", 575: "chatcon1", 588: "chatneu1", 589: "chatneu2" };

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));
afterEach(() => {
  while (cleanups.length) cleanups.pop()();
});

/** A player in Oldak's lab with `items` in order, at the given Land of the Goblins and Another Slice of H.A.M. stages. */
function actor({ lotg = 0, slice = 0, items = [] } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel), new core.Location(...LAB));
  p.setIndex(index++);
  p.setUsername("oldak" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setAttribute("quest.land_of_the_goblins.stage", lotg);
  p.setAttribute("quest.another_slice_of_ham.stage", slice);
  items.forEach((item, slot) => p.getInventory().setItem(slot, item));
  const connection = new ClientConnection(channel);
  connection.player = p;
  const npc = core.NPC.create(OLDAK, new core.Location(LAB[0] - 3, LAB[1], 0));
  // Every chat text with the chathead animation sent before it, every menu, prompt and item box, in order.
  const shown = [];
  const messages = [];
  let animation = null;
  const sender = p.getPacketSender();
  const wrap = (name, record) => {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { record(...args); return original(...args); };
  };
  wrap("sendInterfaceAnimation", (_uid, id) => { animation = ANIMATIONS[id] ?? id; });
  wrap("sendString", (text, uid) => {
    if (!TEXT_UIDS.has(uid)) return;
    shown.push((uid >>> 16) === 193 ? `box ${text}` : `${(uid >>> 16) === 217 ? "player" : "oldak"} ${animation}: ${text}`);
  });
  wrap("sendClientScript", (id, ...args) => { if (id === 58) shown.push(`menu ${args[0]}: ${args[1]}`); });
  wrap("sendEnterAmountPrompt", (title) => shown.push(`prompt ${title}`));
  wrap("sendItemOnInterfaces", (_uid, itemId) => shown.push(`item ${itemId}`));
  wrap("sendMessage", (text) => messages.push(String(text)));
  cleanups.push(() => { p.closeInterruptibleInterfaces(); p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  const send = async (packet) => { await connection.dispatch([packet]); connection.processTurnPackets(); };
  const next = () => send({ type: "dialogue_continue", widgetId: (sender.getChatboxGroupId() << 16) | 5, childIndex: -1 });
  /** Continues until the menu, a prompt or the end. */
  async function proceed() {
    for (let n = 0; n < 30 && p.getDialogueManager().getCurrent() && !MultiChatboxPrompt.getPending(p) && !p.getEnteredAmountAction(); n++) {
      await next();
    }
  }
  async function choose(text) {
    await proceed();
    const prompt = MultiChatboxPrompt.getPending(p);
    assert.ok(prompt?.options.includes(text), `"${text}" offered: ${JSON.stringify(prompt?.options)} (shown ${JSON.stringify(shown)})`);
    await send({ type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: prompt.options.indexOf(text) + 1 });
  }
  /** Continues until the last thing shown contains `fragment`. */
  async function to(fragment) {
    for (let n = 0; n < 30 && !shown.at(-1)?.includes(fragment); n++) {
      assert.ok(p.getDialogueManager().getCurrent() && !MultiChatboxPrompt.getPending(p) && !p.getEnteredAmountAction(),
        `stopped before "${fragment}" (shown ${JSON.stringify(shown)})`);
      await next();
    }
    assert.ok(shown.at(-1)?.includes(fragment), `"${fragment}" (shown ${JSON.stringify(shown)})`);
  }
  const amount = async (value) => {
    assert.ok(p.getEnteredAmountAction(), `a count prompt is open (shown ${JSON.stringify(shown)})`);
    await send({ type: "dialogue_amount", amount: value });
  };
  const buySphere = async () => {
    const actions = core.CacheDefinitions.getNpc(OLDAK).actions;
    PM.emitNpcInteraction({ player: p, npc, npcId: OLDAK, clickType: actions.indexOf("Buy-sphere") + 1, handled: false,
      definition: { getActions: () => actions, getName: () => "Oldak", getId: () => OLDAK } });
    await proceed();
  };
  const talkTo = async () => {
    PM.emitNpcInteraction({ player: p, npc, npcId: OLDAK, action: "Talk-to", clickType: 1, handled: false });
    await proceed();
  };
  return { p, inv: p.getInventory(), shown, messages, next, proceed, to, choose, amount, buySphere, talkTo, count: (id) => p.getInventory().getAmount(id) };
}

const item = (id, amount) => new core.Item(id, amount);
const glass = (n) => Array.from({ length: n }, () => item(I.MOLTEN_GLASS, 1));
const filler = (n) => Array.from({ length: n }, () => item(I.BRONZE_BAR, 1));
const menu = (options) => `menu Select an option: ${options.join("|")}`;
const ended = (f) => {
  assert.equal(f.p.getDialogueManager().getCurrent(), undefined, `the chat ends (shown ${JSON.stringify(f.shown)})`);
  assert.equal(f.p.getPacketSender().getChatboxGroupId(), -1, "the chatbox is closed");
};

test("Buy-sphere: Oldak asks where to, and before either quest offers only Dorgesh-Kaan", async () => {
  const f = actor();
  await f.buySphere();
  assert.deepEqual(f.shown, ["oldak chatquiz1: Where do you want a sphere to?", menu(["Dorgesh-Kaan.", "Nowhere."])]);
});

test("Goblin Village is offered once Oldak has teleported the player in Another Slice of H.A.M. (stage 5), and after it", async () => {
  for (const [slice, offered] of [[4, false], [5, true], [11, true]]) {
    const f = actor({ slice });
    await f.buySphere();
    assert.equal(f.shown.at(-1), menu(offered ? ["Dorgesh-Kaan.", "Goblin Village.", "Nowhere."] : ["Dorgesh-Kaan.", "Nowhere."]), `stage ${slice}`);
  }
});

test("The Plain of Mud is offered once Land of the Goblins is complete, with the captured period", async () => {
  const during = actor({ lotg: 54 });
  await during.buySphere();
  assert.equal(during.shown.at(-1), menu(["Dorgesh-Kaan.", "Nowhere."]));
  const done = actor({ lotg: 56, slice: 11 });
  await done.buySphere();
  assert.equal(done.shown.at(-1), menu(["Dorgesh-Kaan.", "Goblin Village.", "The Plain of Mud.", "Nowhere."]));
});

test("more than one sphere's materials: the counts held, the most Oldak can make, the prompt, then the box (rsprox 3191 tick 1719-1733)", async () => {
  const f = actor({ items: [item(I.LAW_RUNE, 499), ...glass(20)] });
  await f.buySphere();
  await f.choose("Dorgesh-Kaan.");
  await f.to("prompt");
  assert.deepEqual(f.shown.slice(2), [
    "player chatneu1: Dorgesh-Kaan.",
    "oldak chatneu2: You'll need to get me two law runes and a piece of molten glass.",
    "player chathap2: I have 499 law runes and 20 pieces of molten glass here!",
    "oldak chathap2: Excellent! I can make you 20 moving-over-distance spheres with them! How many do you want?",
    "prompt How many do you want? (0 - 20)",
  ]);
  assert.equal(f.p.getPacketSender().getChatboxGroupId(), -1, "Oldak's line closes as the prompt opens (rsprox 3191 tick 1725)");
  await f.amount(3);
  assert.equal(f.shown.at(-1), "oldak chathap1: Excellent! Now, just a minute...");
  assert.equal(f.count(I.LAW_RUNE), 499, "nothing is taken before the box");
  await f.next();
  assert.deepEqual(f.shown.slice(-2), [`item ${I.DORGESH_KAAN_SPHERE}`, "box Oldak makes you 3 moving-over-distance spheres."]);
  assert.equal(f.count(I.DORGESH_KAAN_SPHERE), 3);
  assert.equal(f.count(I.LAW_RUNE), 493);
  assert.equal(f.count(I.MOLTEN_GLASS), 17);
  await f.next();
  await f.next();
  assert.deepEqual(f.shown.slice(-2), ["player chathap1: Thank you!", "oldak chathap1: You're quite welcome! Now, where was I..."]);
  await f.next();
  ended(f);
});

test("a counts line that fits on one line gets chathap1 (rsprox 3191 tick 2510)", async () => {
  const f = actor({ items: [item(I.LAW_RUNE, 471), ...glass(6)] });
  await f.buySphere();
  await f.choose("Dorgesh-Kaan.");
  await f.to("prompt");
  assert.deepEqual(f.shown.slice(-3), [
    "player chathap1: I have 471 law runes and 6 pieces of molten glass here!",
    "oldak chathap2: Excellent! I can make you 6 moving-over-distance spheres with them! How many do you want?",
    "prompt How many do you want? (0 - 6)",
  ]);
});

test("the law runes can be the fewer: 9 law runes and 6 glass make at most 4", async () => {
  const f = actor({ items: [item(I.LAW_RUNE, 9), ...glass(6)] });
  await f.buySphere();
  await f.choose("Dorgesh-Kaan.");
  await f.to("prompt");
  assert.equal(f.shown.at(-1), "prompt How many do you want? (0 - 4)");
});

test("an answer of 0 makes nothing: Oldak goes back to his work (rsprox 3191 tick 2434)", async () => {
  const f = actor({ items: [item(I.LAW_RUNE, 493), ...glass(17)] });
  await f.buySphere();
  await f.choose("Dorgesh-Kaan.");
  await f.to("prompt");
  await f.amount(0);
  assert.equal(f.shown.at(-1), "oldak chathap1: Alright, now where was I...");
  await f.next();
  ended(f);
  assert.equal(f.count(I.LAW_RUNE), 493);
  assert.equal(f.count(I.MOLTEN_GLASS), 17);
  assert.equal(f.count(I.DORGESH_KAAN_SPHERE), 0);
});

test("an answer above the most Oldak can make makes that many", async () => {
  const f = actor({ items: [item(I.LAW_RUNE, 10), ...glass(3)] });
  await f.buySphere();
  await f.choose("Dorgesh-Kaan.");
  await f.to("prompt");
  await f.amount(99);
  await f.next();
  assert.equal(f.shown.at(-1), "box Oldak makes you 3 moving-over-distance spheres.");
  assert.equal(f.count(I.DORGESH_KAAN_SPHERE), 3);
  assert.equal(f.count(I.LAW_RUNE), 4);
  assert.equal(f.count(I.MOLTEN_GLASS), 0);
});

test("one sphere's materials, extra law runes or not: no prompt, and \"Thank you!\" after the box (rsprox 3191 tick 2518-2528)", async () => {
  const f = actor({ items: [item(I.LAW_RUNE, 461), ...glass(1)] });
  await f.buySphere();
  await f.choose("Dorgesh-Kaan.");
  await f.to("Excellent! Now, just a minute...");
  assert.deepEqual(f.shown.slice(2), [
    "player chatneu1: Dorgesh-Kaan.",
    "oldak chatneu2: You'll need to get me two law runes and a piece of molten glass.",
    "player chathap1: I have the right materials here!",
    "oldak chathap1: Excellent! Now, just a minute...",
  ]);
  assert.equal(f.count(I.LAW_RUNE), 461, "nothing is taken before the box");
  await f.next();
  assert.deepEqual(f.shown.slice(-2), [`item ${I.DORGESH_KAAN_SPHERE}`, "box Oldak makes you a moving-over-distance sphere."]);
  await f.to("where was I");
  assert.deepEqual(f.shown.slice(-2), ["player chathap1: Thank you!", "oldak chathap1: You're quite welcome! Now, where was I..."]);
  await f.next();
  ended(f);
  assert.equal(f.count(I.DORGESH_KAAN_SPHERE), 1);
  assert.equal(f.count(I.LAW_RUNE), 459);
  assert.equal(f.count(I.MOLTEN_GLASS), 0);
});

test("without the materials the player goes to get some, and the chat ends (rsprox 3191 tick 607-610)", async () => {
  for (const items of [[], [item(I.LAW_RUNE, 1), ...glass(1)], [item(I.LAW_RUNE, 4)]]) {
    const f = actor({ items });
    await f.buySphere();
    await f.choose("Dorgesh-Kaan.");
    await f.to("get some then");
    assert.deepEqual(f.shown.slice(-2), [
      "oldak chatneu2: You'll need to get me two law runes and a piece of molten glass.",
      "player chatneu1: I'll have to go and get some then.",
    ]);
    await f.next();
    ended(f);
    assert.equal(f.count(I.DORGESH_KAAN_SPHERE), 0);
  }
});

test("each destination's sphere, in its item box (rsprox 3191: 11060 at tick 2485, 26577 at tick 2500)", async () => {
  for (const [option, sphere] of [["Goblin Village.", I.GOBLIN_VILLAGE_SPHERE], ["The Plain of Mud.", I.PLAIN_OF_MUD_SPHERE]]) {
    const f = actor({ lotg: 56, slice: 11, items: [item(I.LAW_RUNE, 4), ...glass(2)] });
    await f.buySphere();
    await f.choose(option);
    await f.to("prompt");
    await f.amount(2);
    await f.next();
    assert.deepEqual(f.shown.slice(-2), [`item ${sphere}`, "box Oldak makes you 2 moving-over-distance spheres."], option);
    assert.equal(f.count(sphere), 2);
    assert.equal(f.count(I.DORGESH_KAAN_SPHERE), 0);
  }
});

test("noted molten glass counts too (Wiki: Oldak), and the unnoted glass is used first", async () => {
  const f = actor({ items: [item(I.LAW_RUNE, 20), ...glass(2), item(I.MOLTEN_GLASS_2, 5)] });
  await f.buySphere();
  await f.choose("Dorgesh-Kaan.");
  await f.to("prompt");
  assert.deepEqual(f.shown.slice(-3, -1), [
    "player chathap1: I have 20 law runes and 7 pieces of molten glass here!",
    "oldak chathap2: Excellent! I can make you 7 moving-over-distance spheres with them! How many do you want?",
  ]);
  await f.amount(4);
  await f.next();
  assert.equal(f.count(I.DORGESH_KAAN_SPHERE), 4);
  assert.equal(f.count(I.MOLTEN_GLASS), 0, "both unnoted pieces went first");
  assert.equal(f.count(I.MOLTEN_GLASS_2), 3);
  assert.equal(f.count(I.LAW_RUNE), 12);
});

test("\"Nowhere.\" ends it (rsprox 3191 tick 914-916)", async () => {
  const f = actor({ items: [item(I.LAW_RUNE, 2), ...glass(1)] });
  await f.buySphere();
  await f.choose("Nowhere.");
  await f.to("Fair enough");
  assert.deepEqual(f.shown.slice(-2), ["player chatneu1: Nowhere.", "oldak chatcon1: Oh... Fair enough."]);
  await f.next();
  ended(f);
  assert.equal(f.count(I.LAW_RUNE), 2);
});

test("Talk-to's \"Can I buy a teleport sphere please?\" leads to the same menu (rsprox 3191 tick 488-490)", async () => {
  const f = actor({ lotg: 56, slice: 11, items: [item(I.LAW_RUNE, 2), ...glass(1)] });
  await f.talkTo();
  await f.choose("Can I buy a teleport sphere please?");
  await f.proceed();
  const from = f.shown.indexOf("player chatquiz1: Can I buy a teleport sphere please?");
  assert.ok(from >= 0, JSON.stringify(f.shown));
  assert.deepEqual(f.shown.slice(from + 1), [
    "oldak chatneu1: Of course. Where would you like one to?",
    menu(["Dorgesh-Kaan.", "Goblin Village.", "The Plain of Mud.", "Nowhere."]),
  ]);
  await f.choose("Goblin Village.");
  await f.to("Excellent! Now, just a minute...");
  await f.next();
  assert.equal(f.count(I.GOBLIN_VILLAGE_SPHERE), 1);
  assert.equal(f.count(I.LAW_RUNE), 0);
});

test("materials gone by the box: Oldak makes what is left, or nothing", async () => {
  const f = actor({ items: [item(I.LAW_RUNE, 10), ...glass(5)] });
  await f.buySphere();
  await f.choose("Dorgesh-Kaan.");
  await f.to("prompt");
  await f.amount(5);
  f.inv.delete(I.LAW_RUNE, 6);
  await f.next();
  assert.equal(f.shown.at(-1), "box Oldak makes you 2 moving-over-distance spheres.");
  assert.equal(f.count(I.DORGESH_KAAN_SPHERE), 2);
  assert.equal(f.count(I.MOLTEN_GLASS), 3);
  const g = actor({ items: [item(I.LAW_RUNE, 2), ...glass(1)] });
  await g.buySphere();
  await g.choose("Dorgesh-Kaan.");
  await g.to("Excellent! Now, just a minute...");
  g.inv.delete(I.LAW_RUNE, 2);
  await g.next();
  assert.equal(g.count(I.DORGESH_KAAN_SPHERE), 0);
  assert.equal(g.count(I.MOLTEN_GLASS), 1);
  ended(g);
});

test("a full inventory: unnoted glass makes room, and so does a stack used up, but leftover noted glass and law runes do not", async () => {
  const buy = async (items, count) => {
    const f = actor({ items });
    await f.buySphere();
    await f.choose("Dorgesh-Kaan.");
    await f.to("prompt");
    await f.amount(count);
    await f.next();
    return f;
  };
  const f = await buy([item(I.LAW_RUNE, 10), item(I.MOLTEN_GLASS_2, 5), ...filler(26)], 2);
  assert.equal(f.messages.at(-1), "You don't have enough inventory space.");
  assert.equal(f.count(I.LAW_RUNE), 10);
  assert.equal(f.count(I.MOLTEN_GLASS_2), 5);
  assert.equal(f.count(I.DORGESH_KAAN_SPHERE), 0);
  ended(f);
  const g = await buy([item(I.LAW_RUNE, 10), ...glass(2), item(I.MOLTEN_GLASS_2, 5), ...filler(24)], 1);
  assert.equal(g.count(I.DORGESH_KAAN_SPHERE), 1, "the unnoted glass used frees its slot");
  assert.equal(g.count(I.MOLTEN_GLASS_2), 5);
  const h = await buy([item(I.LAW_RUNE, 4), item(I.MOLTEN_GLASS_2, 5), ...filler(26)], 2);
  assert.equal(h.count(I.DORGESH_KAAN_SPHERE), 2, "the law runes used up free their slot");
  const k = await buy([item(I.LAW_RUNE, 10), item(I.MOLTEN_GLASS_2, 2), ...filler(26)], 2);
  assert.equal(k.count(I.DORGESH_KAAN_SPHERE), 2, "the noted glass used up frees its slot");
});

test("a sphere stack already held takes only what fits under the stack limit, whatever slots the materials free", async () => {
  const buy = async (items, count) => {
    const f = actor({ items });
    await f.buySphere();
    await f.choose("Dorgesh-Kaan.");
    await f.to("prompt");
    await f.amount(count);
    await f.next();
    return f;
  };
  const full = 2147483647;
  const m = await buy([item(I.DORGESH_KAAN_SPHERE, full - 1), item(I.LAW_RUNE, 10), ...glass(2)], 2);
  assert.equal(m.messages.at(-1), "You don't have enough inventory space.");
  assert.equal(m.count(I.DORGESH_KAAN_SPHERE), full - 1);
  assert.equal(m.count(I.LAW_RUNE), 10);
  assert.equal(m.count(I.MOLTEN_GLASS), 2);
  ended(m);
  const n = await buy([item(I.DORGESH_KAAN_SPHERE, full - 1), item(I.LAW_RUNE, 10), ...glass(2)], 1);
  assert.equal(n.count(I.DORGESH_KAAN_SPHERE), full, "one more fits under the limit");
});

// Preset copies (Presets.PvpMode tags them untradeable, unbankable and preset) never pay: only plain ones count.
function preset(copy) {
  copy.setMetaValue(core.Item.UNTRADEABLE_META, true);
  copy.setMetaValue(core.Item.UNBANKABLE_META, true);
  copy.setMetaValue(core.Item.PRESET_META, true);
  return copy;
}
const PRESET_TEXT = "Preset items cannot be used for this.";
const held = (inv, id, wantPreset) => inv.getItems()
  .filter((copy) => copy?.getId() === id && copy.isPresetItem() === wantPreset)
  .reduce((total, copy) => total + copy.getAmount(), 0);

test("preset law runes cannot buy a sphere: the preset line, as the player is not sent for more; plain ones still do", async () => {
  const f = actor({ items: [preset(item(I.LAW_RUNE, 20)), ...glass(1)] });
  await f.buySphere();
  await f.choose("Dorgesh-Kaan.");
  await f.to("molten glass.");
  await f.next();
  assert.equal(f.messages.at(-1), PRESET_TEXT);
  ended(f);
  assert.ok(!f.shown.some((line) => line.includes("get some then")));
  assert.equal(f.count(I.DORGESH_KAAN_SPHERE), 0);
  assert.equal(held(f.inv, I.LAW_RUNE, true), 20);
  f.inv.setItem(2, item(I.LAW_RUNE, 2));
  await f.buySphere();
  await f.choose("Dorgesh-Kaan.");
  await f.to("Excellent! Now, just a minute...");
  await f.next();
  assert.equal(held(f.inv, I.DORGESH_KAAN_SPHERE, false), 1);
  assert.equal(held(f.inv, I.LAW_RUNE, false), 0, "the plain runes paid");
  assert.equal(held(f.inv, I.LAW_RUNE, true), 20, "the preset stack is left alone");
});

test("a preset molten glass cannot pay for a sphere, noted or not", async () => {
  for (const id of [I.MOLTEN_GLASS, I.MOLTEN_GLASS_2]) {
    const f = actor({ items: [item(I.LAW_RUNE, 2), preset(item(id, 1))] });
    await f.buySphere();
    await f.choose("Dorgesh-Kaan.");
    await f.to("molten glass.");
    await f.next();
    assert.equal(f.messages.at(-1), PRESET_TEXT);
    assert.equal(f.count(I.DORGESH_KAAN_SPHERE), 0);
    assert.equal(held(f.inv, I.LAW_RUNE, false), 2);
    assert.equal(held(f.inv, id, true), 1);
  }
});

test("only plain copies are counted, and a plain molten glass pays when a preset one sits first", async () => {
  const f = actor({ items: [preset(item(I.MOLTEN_GLASS, 1)), item(I.LAW_RUNE, 6), preset(item(I.LAW_RUNE, 10)), ...glass(2)] });
  await f.buySphere();
  await f.choose("Dorgesh-Kaan.");
  await f.to("prompt");
  assert.equal(f.shown.at(-3), "player chathap1: I have 6 law runes and 2 pieces of molten glass here!");
  assert.equal(f.shown.at(-1), "prompt How many do you want? (0 - 2)");
  await f.amount(2);
  await f.next();
  assert.equal(held(f.inv, I.DORGESH_KAAN_SPHERE, false), 2);
  assert.equal(held(f.inv, I.MOLTEN_GLASS, true), 1, "the preset glass is left alone");
  assert.equal(held(f.inv, I.MOLTEN_GLASS, false), 0);
  assert.equal(held(f.inv, I.LAW_RUNE, true), 10, "the preset runes are left alone");
  assert.equal(held(f.inv, I.LAW_RUNE, false), 2);
});
