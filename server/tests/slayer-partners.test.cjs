// Run after `yarn build`: node --test tests/slayer-partners.test.cjs
//
// Slayer Partners (docs/slayer.md, #6960): the `slayer_partner` panel's captured strings, the
// invitation (uncaptured, so its shape is the devblog's), the persisted partnership both ways, and
// the refusal conditions the Wiki and the update post give.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { before, beforeEach, test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");

const Data = require("../plugins/skills/slayer/Data.Slayer");
const State = require("../plugins/skills/slayer/State.Slayer");
const Tasks = require("../plugins/skills/slayer/Tasks.Slayer");
const Choice = require("../plugins/skills/slayer/Choice.Slayer");
const Partner = require("../plugins/skills/slayer/Partner.Slayer");
const Store = require("../plugins/skills/slayer/PartnerStore.Slayer");

const FILE = path.join(os.tmpdir(), "tsps-slayer-partners-test.json");

let api;

before(async () => {
  process.env[Store.FILE_ENV] = FILE;
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  api = PluginManager.createApi("SlayerPartnerTest");
  Data.init(api);
  State.init(api);
  Tasks.init(api);
  Choice.init(api);
  Partner.attach(api);
  // The two mode questions the refusals ask, answered from the fake players themselves.
  api.onCustomEvent("ironman:mode", (query) => { query.mode = query.player.ironMode ?? "none"; });
  api.onCustomEvent("grouping:get", (query) => { query.group = query.player.group ?? null; });
});

beforeEach(() => {
  try { fs.unlinkSync(FILE); } catch {}
  Store.reset();
  Partner._test.offers.clear();
  Partner._test.waiting.clear();
});

/** A player with everything these paths touch: the packet sender, the varps and the dialogue manager. */
function player(username, { profile = "main", combat = 99 } = {}) {
  const sent = [];
  const messages = [];
  const dialogues = [];
  const attributes = new Map();
  const varps = new Map();
  const varbits = new Map();
  const state = { interfaceId: -1, chatbox: -1 };
  const sender = {
    sendInterface: (id) => { sent.push(["interface", id]); state.interfaceId = id; return sender; },
    sendString: (text, uid) => { sent.push(["string", uid, text]); return sender; },
    sendClientScript: (script, ...args) => { sent.push(["script", script, ...args]); return sender; },
    sendInterfaceFlagsRange: (uid, from, to, flags) => { sent.push(["flags", uid, from, to, flags]); return sender; },
    sendInterfaceRemoval: () => { sent.push(["close"]); state.interfaceId = -1; return sender; },
    sendChatboxInterface: (id) => { sent.push(["chatbox", id]); state.chatbox = id; return sender; },
    isChatboxInterface: (id) => state.chatbox === id,
    closeInterface: (id) => { sent.push(["closeinterface", id]); if (state.chatbox === id) state.chatbox = -1; return sender; },
    sendTypedMessage: (type, text) => { sent.push(["typed", type, text]); return sender; },
    sendMessage: (text) => { messages.push(text); return sender; },
    getVarp: (id) => varps.get(id) ?? 0,
    getVarbit: (id) => varbits.get(id) ?? 0,
  };
  const self = {
    sent, messages, dialogues, attributes, varps, varbits,
    getUsername: () => username,
    getDisplayName: () => username,
    getProfile: () => profile,
    isPlayerBot: () => false,
    isRegistered: () => true,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getPacketSender: () => sender,
    getInterfaceId: () => state.interfaceId,
    getSkillManager: () => ({ getCombatLevel: () => combat, getMaxLevel: () => 99, getExperience: () => 0, addExperiences: () => {} }),
    getDialogueManager: () => ({ startDialogues: (chain) => { dialogues.push(chain); }, isActive: () => dialogues.length > 0 }),
    setEnteredSyntaxAction: (action) => { self.syntaxAction = action; },
  };
  return self;
}

/** Gives the player a task as the varps hold it (Tasks.current reads slayer_count). */
function giveTask(who, count = 20) {
  who.varps.set(api.core.CacheDefinitions.getVarpId("slayer_count"), count);
}

/** Gives the player Mortimer's unselected roll (Choice.pending reads slayer_choose_rolled_master). */
function giveMortimerRoll(who) {
  who.varbits.set(api.core.CacheDefinitions.getVarbitId("slayer_choose_rolled_master"), 1);
}

/** The one OptionDialogue the offer opened on this player, with its title and options. */
function offeredDialogue(who) {
  const chain = who.dialogues[who.dialogues.length - 1];
  return [...chain.getDialogues().values()].find((dialogue) => typeof dialogue.getOptions === "function");
}

test("the panel with no partner sends the captured line, rules, button and op", () => {
  const a = player("alpha");
  assert.equal(Partner.open({ player: a }), true);
  const strings = a.sent.filter(([kind]) => kind === "string");
  assert.deepEqual(strings[0], ["string", Partner.PARTNER_LINE, "Current partner: <col=ff0000>(none)</col>"]);
  assert.deepEqual(strings[1], ["string", Partner.RULES_LINE, `${Partner.USE_BUTTON}<br><br>${Partner.RULES}`]);
  // Live runs the cache's own script 746 with the label, so the button's text and op are data.
  assert.deepEqual(a.sent.find(([kind]) => kind === "script"), ["script", Partner.LABEL_SCRIPT, "New partner"]);
  assert.deepEqual(a.sent.find(([kind]) => kind === "flags"), ["flags", Partner.BUTTON, -1, -1, Partner.BUTTON_EVENTS]);
  assert.deepEqual(a.sent[0], ["interface", Partner.PANEL]);
});

test("the panel with a partner says who, drops the button line, and offers to dismiss", () => {
  const a = player("alpha");
  const b = player("beta");
  Partner._test.offers.clear();
  Partner.offer(a, b);
  Partner.accept(Partner._test.offers.get(Partner.identity(b)));
  a.sent.length = 0;
  Partner.open({ player: a });
  const strings = a.sent.filter(([kind]) => kind === "string");
  assert.equal(strings[0][2], "Current partner: beta");
  assert.equal(strings[1][2], Partner.RULES);
  assert.deepEqual(a.sent.find(([kind]) => kind === "script"), ["script", Partner.LABEL_SCRIPT, "Dismiss partner"]);
});

test("an invite tells the inviter it is sending, and offers the target Accept. or Decline.", () => {
  const a = player("alpha", { combat: 126 });
  const b = player("beta");
  assert.equal(Partner.offer(a, b), true);
  const statement = a.sent.find(([kind]) => kind === "typed");
  assert.equal(statement[2], "Sending partnership offer...");
  const menu = offeredDialogue(b);
  assert.equal(menu.getTitle(), "Slayer Partner offer: alpha (126)");
  assert.deepEqual(menu.getOptions(), ["Accept.", "Decline."]);
});

test("accepting makes the partnership both ways and tells both players", () => {
  const a = player("alpha");
  const b = player("beta");
  Partner.offer(a, b);
  const offer = Partner._test.offers.get(Partner.identity(b));
  Partner.accept(offer);
  assert.equal(Partner.partnerOf(a).name, "beta");
  assert.equal(Partner.partnerOf(b).name, "alpha");
  assert.equal([...Store.all()].length, 2);
  // Ours: no source has a line for this, so the wording is the plugin's own (docs/slayer.md).
  assert.deepEqual(a.messages, ["beta accepted your partnership offer."]);
  assert.deepEqual(b.messages, ["You accepted alpha's partnership offer."]);
  assert.equal(Partner._test.offers.size, 0);
  // "Sending partnership offer..." goes once the offer is answered.
  assert.deepEqual(a.sent.filter(([kind]) => kind === "closeinterface"), [["closeinterface", 229]]);
});

test("declining tells both players and leaves no partnership", () => {
  const a = player("alpha");
  const b = player("beta");
  Partner.offer(a, b);
  Partner.decline(Partner._test.offers.get(Partner.identity(b)));
  assert.deepEqual(a.messages, ["beta declined your partnership offer."]);
  assert.deepEqual(b.messages, ["You declined alpha's partnership offer."]);
  assert.equal(Partner.partnerOf(a), null);
  assert.equal([...Store.all()].length, 0);
});

test("answering the dialogue's first option accepts it", () => {
  const a = player("alpha");
  const b = player("beta");
  Partner.offer(a, b);
  const menu = offeredDialogue(b);
  menu.execute(1);
  assert.equal(Partner.partnerOf(b).name, "alpha");
});

test("dismissing from the panel ends it for both, including the offline partner's entry", () => {
  const a = player("alpha");
  const b = player("beta");
  Partner.offer(a, b);
  Partner.accept(Partner._test.offers.get(Partner.identity(b)));
  const bKey = Partner.identity(b);
  assert.equal(Partner.dismiss(a), true);
  assert.equal(Store.entryOf(bKey), null, "the partner's entry goes with the dismissal");
  assert.equal(Partner.partnerOf(a), null);
  assert.equal([...Store.all()].length, 0);
});

test("a partnership survives a restart: it is in the file, not in memory", () => {
  const a = player("alpha");
  const b = player("beta");
  Partner.offer(a, b);
  Partner.accept(Partner._test.offers.get(Partner.identity(b)));
  Store.reset();
  assert.equal(Partner.partnerOf(player("alpha")).name, "beta");
  assert.equal(Partner.partnerOf(player("beta")).name, "alpha");
  const saved = JSON.parse(fs.readFileSync(FILE, "utf8"));
  assert.equal(saved.partners.length, 2);
  assert.equal(saved.partners[0].name, "beta");
});

test("the button only answers while the panel is open", () => {
  const a = player("alpha");
  const b = player("beta");
  Partner.offer(a, b);
  Partner.accept(Partner._test.offers.get(Partner.identity(b)));
  // A stray op packet with the panel closed must not dismiss anything.
  Partner.buttonClick({ player: a, slot: 0 });
  assert.equal(Partner.partnerOf(a).name, "beta");
});

test("every precondition refuses with its own line and never makes a partnership", () => {
  const a = player("alpha");
  const b = player("beta");
  assert.equal(Partner.refusal(a, a), Partner.MESSAGE.SELF);

  const withTask = player("gamma");
  giveTask(withTask);
  assert.equal(Partner.refusal(a, withTask), Partner.MESSAGE.TASK);

  const rolling = player("delta");
  giveMortimerRoll(rolling);
  assert.equal(Partner.refusal(a, rolling), Partner.MESSAGE.CHOICE);

  const iron = player("epsilon");
  iron.ironMode = "ironman";
  assert.equal(Partner.refusal(a, iron), Partner.MESSAGE.IRONMAN);

  // And an offer to any of them sends nothing.
  assert.equal(Partner.offer(a, withTask), false);
  assert.equal(b.dialogues.length, 0);
  assert.deepEqual(a.messages, [Partner.MESSAGE.TASK]);
  assert.equal([...Store.all()].length, 0);
});

test("Group Ironmen may partner with their own group and no one else", () => {
  const a = player("alpha");
  const b = player("beta");
  const outsider = player("omega");
  a.ironMode = "group";
  b.ironMode = "group-hardcore";
  a.group = { id: 7 };
  b.group = { id: 7 };
  outsider.ironMode = "none";
  assert.equal(Partner.refusal(a, b), null);
  assert.equal(Partner.refusal(a, outsider), Partner.MESSAGE.IRONMAN);
  b.group = { id: 8 };
  assert.equal(Partner.refusal(a, b), Partner.MESSAGE.IRONMAN);
});

test("an offer from a player who has gone does not stand, and says so", () => {
  const a = player("alpha");
  const b = player("beta");
  Partner.offer(a, b);
  const offer = Partner._test.offers.get(Partner.identity(b));
  a.isRegistered = () => false;
  Partner.accept(offer);
  assert.deepEqual(b.messages, [Partner.MESSAGE.OFFER_GONE]);
  assert.equal(Partner.partnerOf(b), null);
});

test("an offer answered after the inviter took a task makes nothing", () => {
  const a = player("alpha");
  const b = player("beta");
  Partner.offer(a, b);
  const offer = Partner._test.offers.get(Partner.identity(b));
  giveTask(a);
  Partner.accept(offer);
  assert.equal(Partner.partnerOf(a), null);
});

test("a second offer replaces the first rather than queueing", () => {
  const a = player("alpha");
  const c = player("gamma");
  const b = player("beta");
  Partner.offer(a, b);
  const first = Partner._test.offers.get(Partner.identity(b));
  Partner.offer(c, b);
  assert.notEqual(Partner._test.offers.get(Partner.identity(b)), first);
  // The replaced offer no longer stands: answering it declines into nothing.
  Partner.accept(first);
  assert.equal(Partner.partnerOf(b), null);
  Partner.accept(Partner._test.offers.get(Partner.identity(b)));
  assert.equal(Partner.partnerOf(b).name, "gamma");
});

test("a logout ends the offer it was part of", () => {
  const a = player("alpha");
  const b = player("beta");
  Partner.offer(a, b);
  Partner.logout({ player: a });
  assert.equal(Partner._test.offers.size, 0);
  assert.equal(Partner._test.waiting.size, 0);
});
