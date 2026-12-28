// Run after `yarn build`: node --test tests/banker-unnote.test.cjs
//
// A banknote used on a banker, against rsprox_transcripts/226/01645.txt (a normal world, Varrock west bank):
// "Un-note the banknotes?" Yes|No; 3 wool notes with 2 free slots all come back (the note's slot is reused), with
// "The bank exchanges your banknotes for items."; 10 anglerfish notes with 1 free slot give one, with "...your
// banknote for an item."; with no room the banker says "You don't have any inventory space." and asks nothing.
// Real plugins, a real Player and Inventory, native packets through ClientConnection.dispatch.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const HOME = [3185, 3444];
let core, I, next = 9940;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...HOME);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("unnote" + p.getIndex()); p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(HOME[0], HOME[1], 0)); p.needsPlacement = false;
  const lines = [];
  const sender = p.getPacketSender(), sendString = sender.sendString.bind(sender);
  t.mock.method(sender, "sendString", (text, ...rest) => { lines.push(String(text)); return sendString(text, ...rest); });
  const anims = [];
  const sendAnim = sender.sendInterfaceAnimation.bind(sender);
  t.mock.method(sender, "sendInterfaceAnimation", (uid, anim, ...rest) => { anims.push(anim); return sendAnim(uid, anim, ...rest); });
  const c = new ClientConnection(channel); c.player = p;
  const banker = core.NPC.create(core.CacheDefinitions.getNpcId("banker1_new"), new core.Location(HOME[0] + 2, HOME[1], 0));
  core.World.getNpcs().add(banker);
  t.after(() => {
    core.World.getNpcs().remove(banker);
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  return { p, c, banker, inv: p.getInventory(), lines, anims };
}

async function send(f, packet) { await f.c.dispatch([packet]); f.c.processTurnPackets(); }
function drain(f) {
  for (let i = 0; i < 6; i++) { core.TaskManager.processWalkTo(f.p.getIndex()); f.p.getMovementQueue().process(); core.TaskManager.process(); }
}
const pending = (f) => core.MultiChatboxPrompt.getPending(f.p);
const answer = (f, option) => send(f, { type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: option });
const note = (id) => core.ItemDefinition.forId(id).getNoteId();

/** Fills every slot but `free`, with the notes in `slot`. */
function setUp(f, id, amount, slot, free) {
  for (let i = 0; i < f.inv.capacity(); i++) f.inv.setItem(i, new core.Item(I.RAKE, 1));
  f.inv.setItem(slot, new core.Item(note(id), amount));
  for (let i = 0; i < free; i++) f.inv.setItem(f.inv.capacity() - 1 - i, new core.Item(-1, 0));
  f.inv.refreshItems();
}
async function use(f, slot) {
  await send(f, { type: "item_on_npc", targetIndex: f.banker.getIndex(), itemId: f.inv.getItems()[slot].getId(), slot, widgetId: 149 << 16 });
  drain(f);
}

test("3 wool notes, 2 free slots: Yes un-notes all three (the note's slot too), plural line", async (t) => {
  const f = actor(t);
  setUp(f, I.WOOL, 3, 16, 2);
  await use(f, 16);
  assert.equal(pending(f)?.title, "Un-note the banknotes?");
  assert.deepEqual(pending(f).options, ["Yes", "No"]);
  await answer(f, 1);
  drain(f);
  assert.equal(f.inv.getAmount(I.WOOL), 3);
  assert.equal(f.inv.getAmount(note(I.WOOL)), 0);
  assert.equal(f.inv.getItems()[16].getId(), I.WOOL, "the note's slot takes one");
  assert.ok(f.lines.includes("The bank exchanges your banknotes for items."), f.lines.join(" / "));
});

test("10 anglerfish notes, 1 free slot: one comes back, singular line; No changes nothing", async (t) => {
  const f = actor(t);
  setUp(f, I.ANGLERFISH, 10, 26, 1);
  await use(f, 26);
  await answer(f, 1);
  drain(f);
  assert.equal(f.inv.getAmount(I.ANGLERFISH), 1);
  assert.equal(f.inv.getAmount(note(I.ANGLERFISH)), 9);
  assert.ok(f.lines.includes("The bank exchanges your banknote for an item."), f.lines.join(" / "));

  const no = actor(t);
  setUp(no, I.ANGLERFISH, 10, 26, 1);
  await use(no, 26);
  await answer(no, 2);
  drain(no);
  assert.equal(no.inv.getAmount(note(I.ANGLERFISH)), 10);
  assert.equal(no.inv.getAmount(I.ANGLERFISH), 0);
});

test("no room: the banker says so and asks nothing", async (t) => {
  const f = actor(t);
  setUp(f, I.ANGLERFISH, 9, 26, 0);
  await use(f, 26);
  assert.equal(pending(f), null);
  assert.ok(f.lines.includes("You don't have any inventory space."), f.lines.join(" / "));
  assert.ok(f.anims.includes(610), `chatsad1, as recorded: ${f.anims}`);
  assert.equal(f.inv.getAmount(note(I.ANGLERFISH)), 9);
});

test("an unnoted item that isn't currency: the banker's line, nothing taken (tick 4882, a Mort myre pear)", async (t) => {
  const f = actor(t);
  for (let i = 0; i < f.inv.capacity(); i++) f.inv.setItem(i, new core.Item(-1, 0));
  f.inv.setItem(0, new core.Item(I.RAKE, 1));
  f.inv.refreshItems();
  await use(f, 0);
  assert.equal(pending(f), null);
  assert.ok(f.lines.includes("Hand me a banknote, and I'll try to convert it to an item."), f.lines.join(" / "));
  assert.ok(f.anims.includes(611), `chatsad2, as recorded: ${f.anims}`);
  assert.equal(f.inv.getAmount(I.RAKE), 1);
});

/** Puts another NPC in the banker's place. */
function serveBy(t, f, id) {
  const npc = core.NPC.create(id, new core.Location(HOME[0] + 2, HOME[1], 0));
  core.World.getNpcs().remove(f.banker);
  core.World.getNpcs().add(npc);
  t.after(() => core.World.getNpcs().remove(npc));
  f.banker = npc;
  return npc.getDefinition().getName();
}

test("the bankers with a name of their own do as a banker does, and speak under it", async (t) => {
  // Wiki (Bank note): a note used on a banker becomes its item. Each of these has a banker's Bank and Collect.
  for (const [obj, name] of [["ahoy_ghost_banker", "Ghost banker"], ["elid_banker", "Nardah Banker"], ["gnomebanker", "Gnome banker"], ["swan_arnold", "Arnold Lydspor"],
    ["roguesden_banker", "Emerald Benedict"], ["magearena_banker", "Gundai"], ["duel_fadli", "Fadli"], ["tzhaar_banker2", "TzHaar-Ket-Yil"], ["warguild_banker", "Jade"],
    ["lunar_moonclan_monk_man", "Sirsal Banker"], ["pest_squire_bank_2", "Squire"]]) {
    const id = core.CacheDefinitions.getNpcId(obj);
    const f = actor(t);
    assert.equal(serveBy(t, f, id), name, obj);
    setUp(f, I.WOOL, 3, 16, 2);
    await use(f, 16);
    assert.equal(pending(f)?.title, "Un-note the banknotes?", name);
    await answer(f, 1);
    drain(f);
    assert.equal(f.inv.getAmount(I.WOOL), 3, name);

    const money = actor(t);
    serveBy(t, money, id);
    setUp(money, I.WOOL, 1, 16, 2);
    money.inv.setItem(16, new core.Item(I.COINS, 3000));
    await use(money, 16);
    assert.equal(money.p.getDialogueManager().getCurrent()?.getTitle?.(), "Exchange your coins for platinum tokens?", name);

    const other = actor(t);
    serveBy(t, other, id);
    setUp(other, I.WOOL, 1, 16, 2);
    await use(other, 0);
    assert.ok(other.lines.includes("Hand me a banknote, and I'll try to convert it to an item."), `${name}: ${other.lines.join(" / ")}`);
    assert.ok(other.lines.includes(name), `the line is ${name}'s`);
    assert.equal(other.inv.getAmount(I.RAKE), 25);
  }
});

test("Arnold Lydspor takes and gives nothing while Swan Song has his bank shut", async (t) => {
  const { questNamed } = require("../plugins/quests/QuestRuntime");
  const id = core.CacheDefinitions.getNpcId("swan_arnold");
  for (const item of ["note", "coins", "rake"]) {
    const f = actor(t);
    serveBy(t, f, id);
    questNamed("Swan Song").setStage(f.p, 65);
    setUp(f, I.WOOL, 3, 16, 2);
    if (item === "coins") f.inv.setItem(16, new core.Item(I.COINS, 3000));
    await use(f, item === "rake" ? 0 : 16);
    assert.equal(pending(f), null, item);
    assert.equal(f.p.getDialogueManager().getCurrent()?.getTitle?.() ?? null, null, item);
    assert.ok(!f.lines.includes("Hand me a banknote, and I'll try to convert it to an item."), `${item}: ${f.lines.join(" / ")}`);
    assert.equal(f.inv.getItems()[16].getId(), item === "coins" ? I.COINS : note(I.WOOL), item);
  }
});

test("the bankers who charge, and the group storage tutor, are left alone", async (t) => {
  for (const obj of ["rc_zmi_banker", "lotr_banker", "gim_tutor_shared_storage"]) {
    const f = actor(t);
    serveBy(t, f, core.CacheDefinitions.getNpcId(obj));
    setUp(f, I.WOOL, 3, 16, 2);
    await use(f, 16);
    assert.equal(pending(f), null, obj);
    assert.equal(f.inv.getAmount(note(I.WOOL)), 3, obj);
  }
});

// Booths and chests. Wiki (Bank note): "'using' it on a bank booth, bank chest, or banker will convert the note to its
// item equivalent"; 1645 tick 107 uses a wool note on this booth, but walks off before it answers.
const BOOTH = { id: 10583, x: 3186, y: 3444 };
async function useOn(f, slot, { id, x, y } = BOOTH) {
  await send(f, { type: "item_on_object", objectId: id, x, y, itemId: f.inv.getItems()[slot].getId(), slot, widgetId: 149 << 16 });
  drain(f);
}

test("notes on a bank booth: the banker's question and lines, for an Ultimate Ironman too, and bank:unnoted for the items", async (t) => {
  const events = [];
  const emit = PM.emitCustomEvent.bind(PM);
  t.mock.method(PM, "emitCustomEvent", (name, event) => { if (name === "bank:unnoted") events.push([event.itemId, event.count]); return emit(name, event); });
  for (const mode of ["none", "ultimate"]) {
    events.length = 0;
    const f = actor(t);
    f.p.setAttribute("ironman:mode", mode);
    setUp(f, I.WOOL, 3, 16, 1);
    await useOn(f, 16);
    assert.equal(pending(f)?.title, "Un-note the banknotes?", mode);
    assert.equal(f.inv.getAmount(note(I.WOOL)), 3, "nothing before Yes");
    await answer(f, 1);
    drain(f);
    assert.equal(f.inv.getAmount(I.WOOL), 1, "as many as fit");
    assert.equal(f.inv.getAmount(note(I.WOOL)), 2);
    assert.ok(f.lines.includes("The bank exchanges your banknote for an item."), f.lines.join(" / "));
    assert.deepEqual(events, [[I.WOOL, 1]]);
  }
});

test("a booth with no room says so and asks nothing; an ordinary item gets the recorded box (1647 tick 21)", async (t) => {
  const f = actor(t);
  setUp(f, I.ANGLERFISH, 9, 26, 0);
  await useOn(f, 26);
  assert.equal(pending(f), null);
  assert.ok(f.lines.includes("You don't have any inventory space."), f.lines.join(" / "));
  assert.equal(f.inv.getAmount(note(I.ANGLERFISH)), 9);
  await useOn(f, 0);
  assert.equal(pending(f), null);
  assert.ok(f.lines.includes("Use a banknote on the bank to convert it to an item."), f.lines.join(" / "));
  assert.equal(f.inv.getAmount(I.RAKE), 27);
});

/** Uses `slot`'s item on a loc of this id put on a tile, as the packet listener hands it on. */
function useOnPlaced(t, f, id, slot, at = [HOME[0], HOME[1] + 1]) {
  const object = new core.GameObject(id, new core.Location(at[0], at[1], 0), 10, 0, null);
  core.MapObjects.add(object);
  t.after(() => core.MapObjects.remove(object));
  const item = f.inv.getItems()[slot];
  const handled = PM.emitItemOnObject({ player: f.p, object, objectId: id, definition: core.ObjectDefinition.forPlayer(id, f.p) ?? undefined,
    item, itemId: item.getId(), itemSlot: slot, location: { x: at[0], y: at[1], z: 0 }, handled: false });
  return { object, handled };
}

test("every loc that opens the bank takes notes, whatever its name; other locs do not", async (t) => {
  for (const [id, name, banks] of [[10356, "an unnamed booth", true], [20127, "Bank counter", true], [51515, "Bank table", true], [43697, "Bank Chest", true],
    [26707, "Bank chest", true], [43866, "Big chest", true], [12309, "the culinaromancer's Chest", true], [6948, "Bank deposit box", false]]) {
    const f = actor(t);
    setUp(f, I.WOOL, 1, 3, 0);
    useOnPlaced(t, f, id, 3);
    // rsprox_transcripts/229/910944.txt tick 187: a single note's question.
    assert.equal(pending(f)?.title === "Un-note the banknote?", banks, name);
    if (banks) {
      await answer(f, 1);
      drain(f);
      assert.equal(f.inv.getItems()[3].getId(), I.WOOL, `${name}: the last note's own slot`);
    }
  }
});

test("a shut bank chest doesn't exchange notes, nor does a booth without options", async (t) => {
  for (const id of [10527, 12800, 14382, 16695, 16696, 63274]) {
    const f = actor(t);
    assert.match(core.ObjectDefinition.forId(id).getName(), /^bank (booth|chest)$/i);
    for (const item of [note(I.WOOL), I.COINS, I.RAKE]) {
      setUp(f, I.WOOL, 3, 3, 2);
      f.inv.setItem(3, new core.Item(item, 5000));
      assert.equal(useOnPlaced(t, f, id, 3).handled, false, `${id}: left alone`);
      assert.equal(pending(f), null, `${id}: nothing is asked`);
      assert.equal(f.inv.getAmount(item) >= 5000, true, `${id}: nothing is taken`);
    }
  }
});

test("a bank that turns the player away refuses notes and items in its own words, and takes them once it serves", async (t) => {
  const Shared = require("../plugins/minigames/colosseum/Shared.Colosseum");
  const { EXPERIENCED_ATTRIBUTE } = require("../plugins/modes/groupironman/Variants.GroupIronman");
  const crafting = (f, level) => f.p.getSkillManager().setMaxLevels(core.Skill.CRAFTING, level, false);
  const COOKS_BOOTH = [3147, 3449];
  let members = true;
  t.mock.method(core.WorldDefinition, "isMembersWorld", () => members);
  const banks = [
    // rsprox_transcripts/237/04108.txt tick 266: a box trap used on it.
    { id: Shared.OBJECT.BANK_CHEST, line: /^Oi, get yer hands off that! It's reserved for survivors/, open: (f) => f.p.setAttribute(Shared.ATTR.GLORY, Shared.BANK_GLORY) },
    { id: core.CacheDefinitions.getLocId("diary_guild_bankchest"), line: /^Only those who have completed the hard Falador Diary or have 99 Crafting/, shut: (f) => crafting(f, 98), open: (f) => crafting(f, 99) },
    { id: core.CacheDefinitions.getLocId("gim_bank_chest"), line: /^This bank is for new adventurers only/, shut: (f) => f.p.setAttribute(EXPERIENCED_ATTRIBUTE, true), open: (f) => f.p.setAttribute(EXPERIENCED_ATTRIBUTE, false) },
    { id: BOOTH.id, at: COOKS_BOOTH, line: /^You need to be on a members' world to enter the bank\./, shut: () => { members = false; }, open: () => { members = true; } },
  ];
  for (const { id, at, line, shut, open } of banks) {
    for (const item of [note(I.WOOL), I.COINS, I.RAKE]) {
      const f = actor(t);
      const said = [];
      const send = f.p.sendMessage.bind(f.p);
      f.p.sendMessage = (text, ...rest) => { said.push(String(text)); return send(text, ...rest); };
      shut?.(f);
      setUp(f, I.WOOL, 3, 3, 3);
      f.inv.setItem(3, new core.Item(item, 5000));
      const held = () => JSON.stringify(f.inv.getItems().map((entry) => [entry.getId(), entry.getAmount()]));
      const before = held();
      assert.equal(useOnPlaced(t, f, id, 3, at).handled, true);
      assert.equal(pending(f), null, `${id}: nothing is asked`);
      assert.equal(f.p.getDialogueManager().getCurrent()?.constructor === core.OptionDialogue, false, `${id}: nor of coins`);
      assert.equal([...said, ...f.lines].filter((text) => line.test(text.replaceAll("<br>", " "))).length, 1, `${id}: ${[...said, ...f.lines].join(" / ")}`);
      assert.equal(said.includes("Nothing interesting happens."), false);
      assert.equal(held(), before);

      open(f);
      f.p.getPacketSender().sendInterfaceRemoval();
      useOnPlaced(t, f, id, 3, at);
      if (item === note(I.WOOL)) assert.equal(pending(f)?.title, "Un-note the banknotes?", `${id} serves`);
      else if (item === I.COINS) assert.equal(f.p.getDialogueManager().getCurrent()?.constructor === core.OptionDialogue, true, `${id} serves`);
      else assert.ok(f.lines.includes("Use a banknote on the bank to convert it to an item."), `${id} serves`);
    }
  }
});

test("fewer than 1,000 coins: a box at a booth (1647 tick 15), the banker's own words at a banker (1646 tick 24)", async (t) => {
  const line = /^You need at least 1,000 coins to exchange them for( |<br>)platinum tokens\.$/;
  for (const banker of [false, true]) {
    const f = actor(t);
    setUp(f, I.WOOL, 1, 3, 1);
    f.inv.setItem(3, new core.Item(I.COINS, 999));
    await (banker ? use(f, 3) : useOn(f, 3));
    assert.ok(f.lines.some((text) => line.test(text)), f.lines.join(" / "));
    assert.equal(f.anims.includes(611), banker, `chatsad2 at the banker only: ${f.anims}`);
    assert.equal(f.inv.getAmount(I.COINS), 999);
    assert.equal(f.inv.getAmount(I.PLATINUM_TOKEN), 0);
  }
});

test("the answer counts only at the bank that asked: the distance is checked when answering", async (t) => {
  const away = () => new core.Location(HOME[0], HOME[1] - 10, 0);
  for (const banker of [false, true]) for (const coins of [false, true]) for (const moved of [true, false]) {
    const f = actor(t);
    setUp(f, I.WOOL, 3, 3, 3);
    if (coins) f.inv.setItem(3, new core.Item(I.COINS, 5000));
    await (banker ? use(f, 3) : useOn(f, 3));
    const name = `${banker ? "banker" : "booth"}, ${coins ? "coins" : "notes"}, ${moved ? "moved" : "still there"}`;
    if (!coins) assert.ok(pending(f), name);
    if (moved) f.p.moveTo(away());
    await answer(f, 1);
    drain(f);
    if (coins) assert.deepEqual([f.inv.getAmount(I.COINS), f.inv.getAmount(I.PLATINUM_TOKEN)], moved ? [5000, 0] : [0, 5], name);
    else assert.deepEqual([f.inv.getAmount(note(I.WOOL)), f.inv.getAmount(I.WOOL)], moved ? [3, 0] : [0, 3], name);
  }
  // A chest that is gone by the time of the answer.
  const f = actor(t);
  setUp(f, I.WOOL, 3, 3, 3);
  const { object } = useOnPlaced(t, f, 26707, 3);
  assert.ok(pending(f));
  core.MapObjects.remove(object);
  await answer(f, 1);
  drain(f);
  assert.deepEqual([f.inv.getAmount(note(I.WOOL)), f.inv.getAmount(I.WOOL)], [3, 0]);
});

test("notes used on the booth from a few tiles off: the player walks there, and the answer counts", async (t) => {
  const f = actor(t);
  f.p.setLocation(new core.Location(HOME[0], HOME[1] - 4, 0));
  setUp(f, I.WOOL, 3, 3, 3);
  await useOn(f, 3);
  assert.equal(pending(f)?.title, "Un-note the banknotes?");
  await answer(f, 1);
  drain(f);
  assert.deepEqual([f.inv.getAmount(note(I.WOOL)), f.inv.getAmount(I.WOOL)], [0, 3]);
});
