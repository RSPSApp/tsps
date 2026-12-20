// Run after `yarn build`: node --test tests/equipment-repair.test.cjs
//
// One repair menu for the degrading families at Bob, Aneirin, Dunstan, Tindel Marchant, the Void Knights' smith squire
// and the house armour repair stand. Recorded (rsprox 2600, 2601): "What would you like to do?" with "Repair that item:
// N coins." / "Repair all items: N coins." / "Cancel.", inventory pieces only, Bob's three lines and their chathead
// animations, and at the stand each item's cost rounded up on its own and 25 Smithing experience per item. Barrows
// pieces used to get "Repair all Barrows equipment for N coins?" for every piece, worn ones too, a floored stand total
// and no experience; Dunstan and Tindel repaired on Talk-to.
// Real engine: every plugin loaded, a real Player, real NPCs and dialogue_continue packets.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const BOB_TILE = [3232, 3202];
const MENU = "What would you like to do?";

let core, I, N, Barrows, House, next = 9800;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  N = core.NpcIdentifiers;
  core.RegionManager.init(); // loads the loc definitions the stand's name is read from
  Barrows = require("../plugins/items/BarrowsEquipment.plugin")._test;
  House = require("../plugins/skills/construction/House.Construction");
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("repair" + p.getIndex()); p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(...BOB_TILE, 0)); p.needsPlacement = false;
  const c = new ClientConnection(channel);
  c.player = p;
  const messages = [];
  const lines = [];
  const sendMessage = p.sendMessage.bind(p);
  t.mock.method(p, "sendMessage", (text, ...rest) => { messages.push(String(text)); return sendMessage(text, ...rest); });
  const send = core.NpcDialogue.prototype.send;
  t.mock.method(core.NpcDialogue.prototype, "send", function (player) {
    if (player === p) lines.push({ npcId: this.getNpcId(), text: this.getText(), seq: this.expression });
    return send.call(this, player);
  });
  t.after(() => { core.TaskManager.cancelTasks(p); p.setRegistered(false); });
  return { p, c, messages, lines };
}

/** A Barrows piece with `remaining` durability in inventory slot `slot`. */
function carry(f, slot, id, remaining) {
  const item = new core.Item(id, 1);
  if (remaining != null) Barrows.setDurability(item, remaining);
  f.p.getInventory().setItem(slot, item);
  return item;
}
function wear(f, slot, id, remaining) {
  const item = new core.Item(id, 1);
  Barrows.setDurability(item, remaining);
  f.p.getEquipment().setItem(slot, item);
  return item;
}
const coins = (f) => f.p.getInventory().getAmount(I.COINS);
const pending = (f) => core.MultiChatboxPrompt.getPending(f.p);
async function choose(f, n) {
  await f.c.dispatch([{ type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: n }]);
  f.c.processTurnPackets();
}
function npc(id) {
  return core.NPC.create(id, new core.Location(BOB_TILE[0], BOB_TILE[1] - 1, 0));
}
function option(f, npcId, clickType) {
  const target = npc(npcId);
  return PM.emitNpcInteraction({ player: f.p, npc: target, npcId, clickType, handled: false });
}
function use(f, npcId, item) {
  const target = npc(npcId);
  const slot = f.p.getInventory().getItems().indexOf(item);
  return PM.emitItemOnNpc({ player: f.p, target, definition: target.getCurrentDefinition(f.p), npcId,
    targetIndex: target.getIndex(), interfaceId: 149 << 16, item, itemId: item.getId(), slot, handled: false });
}
const seq = (name) => core.CacheDefinitions.getSeqId(name);

test("Bob's Repair: one menu for the pack, worn pieces left out, Repair all and his thank-you line", async (t) => {
  const f = actor(t);
  const helm = carry(f, 0, I.DHAROKS_HELM, 990); // 10 points x 60
  const body = carry(f, 1, I.DHAROKS_PLATEBODY, 995); // 5 points x 90
  const legs = wear(f, core.Equipment.LEG_SLOT, I.DHAROKS_PLATELEGS, 900);
  f.p.getInventory().setItem(5, new core.Item(I.COINS, 10000));

  assert.equal(option(f, N.BOB_15, 4), true);
  assert.deepEqual(pending(f), { title: MENU, options: ["Repair that item: 600 coins.", "Repair all items: 1,050 coins.", "Cancel."] });
  await choose(f, 2);
  assert.equal(coins(f), 8950);
  assert.equal(helm.getId(), I.DHAROKS_HELM);
  assert.equal(body.getId(), I.DHAROKS_PLATEBODY);
  assert.equal(helm.getMetaValue("barrows"), undefined);
  assert.equal(Barrows.durability(legs), 900, "the worn platelegs are not repaired");
  assert.deepEqual(f.lines.at(-1), { npcId: N.BOB_15, text: "There you go, happy doing business with you!", seq: seq("chathap1") });
  assert.equal(seq("chathap1"), 567, "recorded chathead animation");

  // Only the worn piece is damaged now: nothing in the pack to repair.
  assert.equal(option(f, N.BOB_15, 4), true);
  assert.equal(pending(f), null);
  assert.deepEqual(f.lines.at(-1), { npcId: N.BOB_15, text: "You don't have anything I can repair.", seq: 575 });
});

test("Repair that item repairs the first damaged piece only; Cancel repairs nothing", async (t) => {
  const f = actor(t);
  carry(f, 0, I.ABYSSAL_WHIP);
  const axe = carry(f, 1, I.DHAROKS_GREATAXE, 999);
  const helm = carry(f, 2, I.DHAROKS_HELM, 999);
  f.p.getInventory().setItem(5, new core.Item(I.COINS, 1000));
  option(f, N.BOB_15, 4);
  assert.deepEqual(pending(f).options, ["Repair that item: 100 coins.", "Repair all items: 160 coins.", "Cancel."]);
  await choose(f, 3);
  assert.equal(coins(f), 1000);
  assert.equal(Barrows.durability(axe), 999);
  option(f, N.BOB_15, 4);
  await choose(f, 1);
  assert.equal(coins(f), 900);
  assert.equal(axe.getId(), I.DHAROKS_GREATAXE);
  assert.equal(Barrows.durability(helm), 999, "the other piece waits");
});

test("too few coins for that item: Bob's line and no menu; for all items: the menu, then his line", async (t) => {
  const f = actor(t);
  carry(f, 0, I.DHAROKS_HELM, 990);
  carry(f, 1, I.DHAROKS_PLATEBODY, 995);
  option(f, N.BOB_15, 4);
  assert.equal(pending(f), null);
  assert.deepEqual(f.lines.at(-1), { npcId: N.BOB_15, text: "I'll need 600 coins to repair that.", seq: seq("chatsad1") });
  assert.equal(seq("chatsad1"), 610);

  f.p.getInventory().setItem(5, new core.Item(I.COINS, 700));
  option(f, N.BOB_15, 4);
  await choose(f, 2);
  assert.equal(coins(f), 700, "nothing charged");
  assert.deepEqual(f.lines.at(-1), { npcId: N.BOB_15, text: "I'll need 1,050 coins to repair that.", seq: 610 });
});

test("a price that changed while the menu was open repairs nothing and takes nothing (Ours)", async (t) => {
  const f = actor(t);
  const helm = carry(f, 0, I.DHAROKS_HELM, 990);
  f.p.getInventory().setItem(5, new core.Item(I.COINS, 10000));
  option(f, N.BOB_15, 4);
  assert.deepEqual(pending(f).options, ["Repair that item: 600 coins.", "Cancel."]);
  Barrows.setDurability(helm, 980); // worn further while the menu stayed open: 1,200 coins now
  await choose(f, 1);
  assert.equal(coins(f), 10000);
  assert.equal(Barrows.durability(helm), 980);
});

test("an Echo Ahrim's piece repairs to its Echo form", async (t) => {
  const f = actor(t);
  const hood = carry(f, 0, I.ECHO_AHRIMS_HOOD, 999);
  assert.equal(hood.getId(), I.ECHO_AHRIMS_HOOD_100);
  f.p.getInventory().setItem(5, new core.Item(I.COINS, 1000));
  option(f, N.BOB_15, 4);
  assert.deepEqual(pending(f).options, ["Repair that item: 60 coins.", "Cancel."]);
  await choose(f, 1);
  assert.equal(hood.getId(), I.ECHO_AHRIMS_HOOD, "not the plain Ahrim's hood");
});

test("Aneirin's Repair is the same menu", (t) => {
  const f = actor(t);
  carry(f, 0, I.KARILS_COIF, 999);
  f.p.getInventory().setItem(5, new core.Item(I.COINS, 1000));
  assert.equal(option(f, N.ANEIRIN, 4), true);
  assert.deepEqual(pending(f), { title: MENU, options: ["Repair that item: 60 coins.", "Cancel."] });
});

test("an item used on Bob, Dunstan, Tindel Marchant or the smith squire offers that item; Talk-to does not repair", async (t) => {
  for (const npcId of [N.BOB_15, N.DUNSTAN, N.TINDEL_MARCHANT, N.SQUIRE_7]) {
    const f = actor(t);
    carry(f, 0, I.DHAROKS_HELM, 990);
    const axe = carry(f, 1, I.DHAROKS_GREATAXE, 999);
    f.p.getInventory().setItem(5, new core.Item(I.COINS, 1000));
    assert.equal(use(f, npcId, axe), true, `npc ${npcId}`);
    assert.deepEqual(pending(f).options, ["Repair that item: 100 coins.", "Repair all items: 700 coins.", "Cancel."], `npc ${npcId}`);
    await choose(f, 1);
    assert.equal(axe.getId(), I.DHAROKS_GREATAXE, `npc ${npcId}`);
    assert.equal(f.lines.at(-1).text, "There you go, happy doing business with you!");
    assert.equal(f.lines.at(-1).npcId, npcId);
  }
  // Dunstan's and Tindel's Talk-to used to open the Barrows repair.
  for (const npcId of [N.DUNSTAN, N.TINDEL_MARCHANT]) {
    const f = actor(t);
    carry(f, 0, I.DHAROKS_HELM, 990);
    f.p.getInventory().setItem(5, new core.Item(I.COINS, 1000));
    option(f, npcId, 1);
    assert.ok(!String(pending(f)?.options ?? "").includes("Repair"), `npc ${npcId}`);
    assert.ok(!f.messages.some((message) => /Barrows equipment/.test(message)), f.messages.join(" | "));
  }
});

test("the other squires are left alone; an undamaged piece gets no menu", (t) => {
  const f = actor(t);
  const pristine = carry(f, 0, I.DHAROKS_HELM);
  const damaged = carry(f, 1, I.DHAROKS_GREATAXE, 999);
  f.p.getInventory().setItem(5, new core.Item(I.COINS, 1000));
  assert.equal(core.NpcDefinition.forId(N.SQUIRE_8).getName(), "Squire", "the Void Knights' rune shop squire");
  assert.equal(use(f, N.SQUIRE_8, damaged), false);
  use(f, N.BOB_15, pristine);
  assert.equal(pending(f), null);
  assert.equal(pristine.getId(), I.DHAROKS_HELM);
});

// rsprox 2600 tick 3411: a banner used on Bob; Wiki transcripts: Aneirin (any item), Dunstan and the squire.
test("an item a repairer cannot repair gets his refusal, after every other handler", (t) => {
  for (const npcId of [N.BOB_15, N.ANEIRIN, N.DUNSTAN, N.SQUIRE_7]) {
    const f = actor(t);
    const banner = carry(f, 0, I.BANNER_12);
    assert.equal(use(f, npcId, banner), true, `npc ${npcId}`);
    assert.deepEqual(f.lines.at(-1), { npcId, text: "Sorry friend, but I can't do anything with that.", seq: seq("chatcon1") });
  }
  // Aneirin repairs on her Repair option only: a damaged piece used on her is refused too.
  const g = actor(t);
  const axe = carry(g, 0, I.DHAROKS_GREATAXE, 999);
  use(g, N.ANEIRIN, axe);
  assert.equal(pending(g), null);
  assert.equal(g.lines.at(-1).text, "Sorry friend, but I can't do anything with that.");
  // Tindel's transcript has no such line.
  const h = actor(t);
  assert.equal(use(h, N.TINDEL_MARCHANT, carry(h, 0, I.BANNER_12)), false);
  assert.equal(h.lines.length, 0);
});

test("a quest's item on Bob still goes to the quest: One Small Favour's blunt axe", (t) => {
  const f = actor(t);
  const axe = carry(f, 0, I.BLUNT_AXE);
  assert.equal(use(f, N.BOB_15, axe), true);
  assert.ok(!f.lines.some((line) => /Sorry friend/.test(line.text)), JSON.stringify(f.lines));
  assert.ok(f.p.getDialogueManager().getCurrent(), "the quest's transcript plays");
});

function standFixture(t) {
  const f = actor(t);
  t.mock.method(House, "houseFor", () => ({}));
  f.p.getSkillManager().setMaxLevel(core.Skill.SMITHING, 99);
  f.p.getSkillManager().setCurrentLevel(core.Skill.SMITHING, 99);
  const stand = { getId: () => core.ObjectIdentifiers.ARMOUR_REPAIR_STAND,
    getDefinition: () => core.ObjectDefinition.forId(core.ObjectIdentifiers.ARMOUR_REPAIR_STAND) };
  f.useOnStand = (item) => PM.emitItemOnObject({ player: f.p, object: stand, objectId: core.ObjectIdentifiers.ARMOUR_REPAIR_STAND,
    item, itemId: item.getId(), itemSlot: f.p.getInventory().getItems().indexOf(item), interfaceType: 3214, location: { x: 0, y: 0, z: 0 }, handled: false });
  return f;
}

test("the armour repair stand rounds each item up on its own and gives 25 Smithing experience per item", async (t) => {
  const f = standFixture(t);
  // One point off each weapon: 100 coins at Bob, 50.5 at Smithing 99, so 51 each and 102 for both (rsprox 2601 tick
  // 8722: "Repair that item: 51 coins.|Repair all items: 102 coins.|Cancel.").
  const axe = carry(f, 0, I.DHAROKS_GREATAXE, 999);
  const hammers = carry(f, 1, I.TORAGS_HAMMERS, 999);
  const worn = wear(f, core.Equipment.HEAD_SLOT, I.DHAROKS_HELM, 990);
  f.p.getInventory().setItem(5, new core.Item(I.COINS, 1000));
  const before = f.p.getSkillManager().getExperience(core.Skill.SMITHING);
  assert.equal(f.useOnStand(hammers), true);
  assert.deepEqual(pending(f), { title: MENU, options: ["Repair that item: 51 coins.", "Repair all items: 102 coins.", "Cancel."] });
  await choose(f, 2);
  assert.equal(coins(f), 898, "51 + 51, not the floored 101");
  assert.equal(axe.getId(), I.DHAROKS_GREATAXE);
  assert.equal(hammers.getId(), I.TORAGS_HAMMERS);
  assert.equal(Barrows.durability(worn), 990, "worn pieces are not repaired");
  assert.equal(f.p.getSkillManager().getExperience(core.Skill.SMITHING) - before, 50);
  assert.equal(f.lines.length, 0, "the stand says nothing");
});

test("the stand rounds up, not to the nearest coin, and counts a boost: one point off Dharok's helm is 31 coins at Smithing 99", (t) => {
  const f = standFixture(t);
  // Boosted from 90 ("Stat boosts do affect the price"): at 90 it would be 60 x 110 / 200 = 33.
  f.p.getSkillManager().setMaxLevel(core.Skill.SMITHING, 90);
  f.p.getSkillManager().setCurrentLevel(core.Skill.SMITHING, 99);
  const helm = carry(f, 0, I.DHAROKS_HELM, 999); // 60 x 101 / 200 = 30.3 (Module:Moons item repair calculator, math.ceil)
  f.p.getInventory().setItem(5, new core.Item(I.COINS, 1000));
  f.useOnStand(helm);
  assert.deepEqual(pending(f).options, ["Repair that item: 31 coins.", "Cancel."]);
});

test("the stand without the coins sends a game message", (t) => {
  const f = standFixture(t);
  const helm = carry(f, 0, I.DHAROKS_HELM, 0); // 1,000 points x 60, 30,300 at Smithing 99
  f.p.getInventory().setItem(5, new core.Item(I.COINS, 100));
  f.useOnStand(helm);
  assert.equal(pending(f), null);
  assert.equal(f.messages.at(-1), "You need 30,300 coins to repair that.");
  assert.equal(helm.getId(), core.Barrows.stageItemIdFor(I.DHAROKS_HELM, 4));
});
