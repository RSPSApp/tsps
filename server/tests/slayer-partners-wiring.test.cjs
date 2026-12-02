// Run after `yarn build`: node --test tests/slayer-partners-wiring.test.cjs
//
// Slayer Partners through the real engine (PR #6971 review finding 4): every plugin loaded, real
// Players, so the entry points are driven the way the network layer drives them — the gem and the
// helmet through `PluginManager.emitItemAction`, the worn ring through it too (which is what makes
// `Jewellery` emit `jewellery:action`), and the offer answered through a real `DialogueManager`.
// Also covers the three review findings that are about behaviour: a busy target is refused instead
// of having their dialogue replaced (1), an offer closed without an answer ends and clears the
// inviter's held box (2), and the panel shows a partner's current display name (3).
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { before, after, beforeEach, test } = require("node:test");

require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { World } = require("../dist/game/World");
const { PlayerSession } = require("../dist/net/PlayerSession");

const FILE = path.join(os.tmpdir(), "tsps-slayer-partners-wiring.json");
/** The equipped-items interface (NetworkBuilder's worn-item emit uses it). */
const EQUIPPED = 1688;

let core, Partner, Store;

before(async () => {
  process.env.TSPS_SLAYER_PARTNERS_FILE = FILE;
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
  core = PM.getCoreApi();
  Partner = require("../plugins/skills/slayer/Partner.Slayer");
  Store = require("../plugins/skills/slayer/PartnerStore.Slayer");
});
after(() => PM.emitServerShutdown({}));

beforeEach(() => {
  try { fs.unlinkSync(FILE); } catch {}
  Store.reset();
  Partner._test.offers.clear();
  Partner._test.waiting.clear();
});

let next = 9860;
function player(name) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername(name);
  p.setLongUsername(core.Misc.stringToLongBigInt(name));
  p.setDisplayName(name);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(3222, 3218, 0));
  // In the world as a login would put them: `partnerName` reads the online partner from there.
  assert.equal(World.getPlayers().add(p), true);
  p.needsPlacement = false;
  p.setRegistered(true);
  return p;
}

/** Every string a player's sender wrote to a component, so the panel's own text can be read. */
function spyStrings(p) {
  const sent = [];
  const sender = p.getPacketSender();
  const original = sender.sendString.bind(sender);
  sender.sendString = (text, uid, owned) => {
    sent.push([uid, String(text)]);
    return original(text, uid, owned);
  };
  return sent;
}

const itemIn = (p, itemId) => {
  p.getInventory().adds(itemId, 1);
  return p.getInventory().getItems().find((item) => item?.getId?.() === itemId) ?? null;
};

test("the gem's Partner op, through the item-action hook, opens the panel", () => {
  const a = player("wggem");
  const item = itemIn(a, core.ItemIdentifiers.ENCHANTED_GEM);
  assert.ok(item, "the gem is in the inventory");
  a.setInterfaceId(-1);
  const handled = PM.emitItemAction({
    player: a, item, itemId: core.ItemIdentifiers.ENCHANTED_GEM, slot: 0, clickType: 3, handled: false,
  });
  assert.equal(handled, true, "the click is claimed");
  assert.equal(a.getInterfaceId(), 68);
});

test("the worn helmet's Partner op opens the panel", () => {
  const a = player("wghelm");
  const helmet = core.ItemIdentifiers.SLAYER_HELMET;
  const worn = new core.Item(helmet, 1);
  a.getEquipment().getItems()[0] = worn;
  a.setInterfaceId(-1);
  const handled = PM.emitItemAction({
    player: a, interfaceId: EQUIPPED, item: worn, itemId: helmet, slot: 0, clickType: 5, handled: false,
  });
  assert.equal(handled, true);
  assert.equal(a.getInterfaceId(), 68, "the helmet's fifth worn op is Partner");
});

test("the worn slayer ring's Partner op reaches the panel through Jewellery", () => {
  const a = player("wgring");
  const ring = core.ItemIdentifiers.SLAYER_RING_8_;
  const worn = new core.Item(ring, 1);
  a.getEquipment().getItems()[9] = worn;
  a.setInterfaceId(-1);
  const handled = PM.emitItemAction({
    player: a, interfaceId: EQUIPPED, item: worn, itemId: ring, slot: 9, clickType: 5, handled: false,
  });
  assert.equal(handled, true);
  assert.equal(a.getInterfaceId(), 68, "Jewellery forwards the worn row as jewellery:action");
});

test("the offer is answered through the real DialogueManager", () => {
  const a = player("wginvi");
  const b = player("wgtarg");
  assert.equal(Partner.offer(a, b), true);
  const current = b.getDialogueManager().getCurrent();
  assert.equal(current?.constructor?.name, "OptionDialogue");
  assert.equal(current.getTitle(), "Slayer Partner offer: wginvi (3)");
  b.getDialogueManager().handleResume(core.OptionDialogue.OPTIONS_WIDGET_ID, 1);
  assert.equal(Partner.partnerOf(b)?.name, "wginvi");
  assert.equal(Partner.partnerOf(a)?.name, "wgtarg");
});

test("review 1: a target in a dialogue is refused, and their dialogue is left alone", () => {
  const a = player("wgbusyinv");
  const b = player("wgbusytgt");
  const first = new core.OptionDialogue(0, { executeOption: () => {} }, "Quest option.", "Nothing.");
  first.setTitle("Quest question");
  b.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(first));

  assert.equal(Partner.offer(a, b), false);
  assert.equal(b.getDialogueManager().getCurrent().getTitle(), "Quest question", "the target keeps their dialogue");
  assert.equal(Partner.MESSAGE.TARGET_BUSY, "That player is currently busy.");
  assert.ok(a.getPacketSender?.() !== undefined);
});

test("review 2: a target who closes the offer ends it and clears the inviter's box", () => {
  const a = player("wgclosedi");
  const b = player("wgclosedt");
  assert.equal(Partner.offer(a, b), true);
  assert.equal(a.getPacketSender().isChatboxInterface(core.StatementDialogue.GROUP_ID), true);
  assert.equal(Partner._test.waiting.size, 1);

  // The client's own close, exactly as NetworkBuilder routes an IF_CLOSE: the event, then the
  // interfaces go and the dialogue is reset with them. The answer's own callback would have
  // dropped the offer already, so this is the walked-away path.
  PM.emitCustomEvent("interface:close", { player: b, handled: false });
  b.getDialogueManager().reset();
  b.getPacketSender().closeInterruptibleInterfaces();
  for (let tick = 0; tick < 3; tick++) core.TaskManager.process();

  assert.equal(Partner._test.offers.size, 0, "the offer is gone");
  assert.equal(Partner._test.waiting.size, 0);
  assert.equal(a.getPacketSender().isChatboxInterface(core.StatementDialogue.GROUP_ID), false, "the inviter's box is cleared");
});

test("review 3: the panel shows the partner's current display name", () => {
  const a = player("wgrenam1");
  const b = player("wgrenam2");
  b.setDisplayName("New Name");
  Store.pair({ key: Partner.identity(a), name: "wgrenam1" }, { key: Partner.identity(b), name: "wgrenam2" });
  const sent = spyStrings(a);
  Partner.open({ player: a });
  const line = sent.find(([uid]) => uid === Partner.PARTNER_LINE);
  assert.equal(line[1], "Current partner: <col=ffffff>New Name</col>", "the online partner's name is read now, not the stored one");
});

/** A chain of two plain statements, the inviter's unrelated dialogue in BeefBeefs' repro. */
function statementChain(p) {
  p.getDialogueManager().startDialogues(new core.DialogueChainBuilder()
    .add(new core.StatementDialogue(0, "First of mine."))
    .add(new core.StatementDialogue(1, "Second of mine.")));
}

test("BeefBeefs 1: B's answer leaves the inviter's own later dialogue alone", () => {
  const a = player("wgownerai");
  const b = player("wgownerbt");
  assert.equal(Partner.offer(a, b), true);
  // A clicks away and starts a chain of their own.
  a.getPacketSender().sendInterfaceRemoval(true);
  statementChain(a);
  assert.equal(a.getDialogueManager().isActive(), true);

  b.getDialogueManager().handleResume(core.OptionDialogue.OPTIONS_WIDGET_ID, 2);
  assert.equal(Partner.partnerOf(a), null, "declined");
  assert.equal(a.getDialogueManager().isActive(), true, "A's chain survives B's answer");
  assert.equal(a.getPacketSender().isChatboxInterface(core.StatementDialogue.GROUP_ID), true, "and its box is still up");
});

test("BeefBeefs 2: inviting C closes B's menu, and C's offer survives", () => {
  const a = player("wgrepla");
  const b = player("wgreplb");
  const c = player("wgreplc");
  assert.equal(Partner.offer(a, b), true);
  a.getPacketSender().sendInterfaceRemoval(true);
  assert.equal(Partner.offer(a, c), true);
  assert.equal(b.getDialogueManager().isActive(), false, "B's Accept/Decline is gone");
  assert.equal(b.getPacketSender().getChatboxGroupId(), -1);
  for (let tick = 0; tick < 3; tick++) core.TaskManager.process();
  assert.equal(Partner._test.offers.size, 1, "only C's offer is pending");
  assert.equal(a.getPacketSender().isChatboxInterface(core.StatementDialogue.GROUP_ID), true, "A's box for C stays");
  c.getDialogueManager().handleResume(core.OptionDialogue.OPTIONS_WIDGET_ID, 1);
  assert.equal(Partner.partnerOf(a)?.name, "wgreplc");
});

test("BeefBeefs 5: Mortimer's real roll ends a partnership with an offline partner and keeps an online one", () => {
  const Choice = require("../plugins/skills/slayer/Choice.Slayer");
  const Data = require("../plugins/skills/slayer/Data.Slayer");
  const master = Data.get().masters.get(Data.MORTIMER);
  assert.ok(master, "Mortimer is a master");

  const a = player("wgrolla");
  const b = player("wgrollb");
  // Every stat at 99, as the slayer suite's Mortimer players have, so his pool is not empty.
  for (const skill of core.Skill.values()) {
    a.getSkillManager().setMaxLevels(skill, 99, false);
    a.getSkillManager().setCurrentLevels(skill, 99, false);
  }
  Store.pair({ key: Partner.identity(a), name: "wgrolla" }, { key: Partner.identity(b), name: "wgrollb" });
  assert.ok(Choice.roll(a, master) > 0, "the roll offers something");
  assert.equal(Partner.partnerOf(a)?.name, "wgrollb", "an online partner stays");
  Choice.clearRoll(a);

  World.getPlayers().remove(b);
  assert.ok(Choice.roll(a, master) > 0);
  assert.equal(Partner.partnerOf(a), null, "an offline partner is no longer one");
  assert.equal(Store.entryOf(Partner.identity(b)), null);
  Choice.clearRoll(a);
});
