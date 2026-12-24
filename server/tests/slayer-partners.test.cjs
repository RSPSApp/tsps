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
  api.onCustomEvent("player:can-answer", require("../plugins/bots/Spawn.Bots").answerForBot);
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
  const state = { interfaceId: -1, chatbox: -1, owner: undefined, presenting: undefined, prompt: false };
  // The chatbox owner as PacketSender keeps it: a mount records whoever is presenting, and
  // closeChatboxFor closes only that owner's box.
  const sender = {
    sendInterface: (id) => { sent.push(["interface", id]); state.interfaceId = id; return sender; },
    sendString: (text, uid) => { sent.push(["string", uid, text]); return sender; },
    sendClientScript: (script, ...args) => { sent.push(["script", script, ...args]); return sender; },
    sendInterfaceFlagsRange: (uid, from, to, flags) => { sent.push(["flags", uid, from, to, flags]); return sender; },
    sendInterfaceRemoval: () => { sent.push(["close"]); state.interfaceId = -1; state.chatbox = -1; state.owner = undefined; return sender; },
    sendChatboxInterface: (id) => { sent.push(["chatbox", id]); state.chatbox = id; state.owner = state.presenting; return sender; },
    isChatboxInterface: (id) => state.chatbox === id,
    withChatboxOwner: (owner, present) => {
      const previous = state.presenting;
      state.presenting = owner;
      try { return present(); } finally { state.presenting = previous; }
    },
    closeChatboxFor: (owner) => {
      if (state.chatbox < 0 || state.owner !== owner) return false;
      sent.push(["closechatbox", state.chatbox]);
      state.chatbox = -1;
      state.owner = undefined;
      return true;
    },
    hasInputPrompt: () => state.prompt,
    closeInterface: (id) => { sent.push(["closeinterface", id]); if (state.chatbox === id) state.chatbox = -1; return sender; },
    sendTypedMessage: (type, text) => { sent.push(["typed", type, text]); return sender; },
    sendMessage: (text) => { messages.push(text); return sender; },
    getVarp: (id) => varps.get(id) ?? 0,
    getVarbit: (id) => varbits.get(id) ?? 0,
  };
  const self = {
    sent, messages, dialogues, attributes, varps, varbits, state,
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
    // A started chain mounts its chatbox under the owner it was started with, as DialogueManager does.
    getDialogueManager: () => ({
      startDialogues: (chain, owner) => { dialogues.push(chain); sender.withChatboxOwner(owner, () => sender.sendChatboxInterface(219)); },
      isActive: () => dialogues.length > 0,
    }),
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
  assert.deepEqual(a.sent.find(([kind, id]) => kind === "script" && id === Partner.LABEL_SCRIPT), ["script", Partner.LABEL_SCRIPT, "New partner"]);
  assert.deepEqual(a.sent.find(([kind]) => kind === "flags"), ["flags", Partner.BUTTON, -1, -1, Partner.BUTTON_EVENTS]);
  // Both recordings run 2524 [-1,-1] before the if_opensub (BeefBeefs' review 4, PR #6971).
  assert.deepEqual(a.sent[0], ["script", Partner.MODAL_SCRIPT, -1, -1]);
  assert.equal(Partner.MODAL_SCRIPT, 2524);
  assert.deepEqual(a.sent[1], ["interface", Partner.PANEL]);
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
  // The devblog's screenshot: the name in white after the orange label (BeefBeefs' review 3).
  assert.equal(strings[0][2], "Current partner: <col=ffffff>beta</col>");
  assert.equal(strings[1][2], Partner.RULES);
  assert.deepEqual(a.sent.find(([kind, id]) => kind === "script" && id === Partner.LABEL_SCRIPT), ["script", Partner.LABEL_SCRIPT, "Dismiss partner"]);
});

test("a bot is not offered a partnership: nothing opens on it", () => {
  const a = player("alpha");
  const b = player("beta");
  b.isPlayerBot = () => true;
  assert.equal(Partner.offer(a, b), false);
  assert.equal(b.dialogues.length, 0);
  assert.ok(a.messages.includes("That player is currently busy."), JSON.stringify(a.messages));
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
  // "Sending partnership offer..." goes once the offer is answered, closed as the offer's own box.
  assert.deepEqual(a.sent.filter(([kind]) => kind === "closechatbox"), [["closechatbox", 229]]);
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

test("BeefBeefs 2: a replaced offer's menu goes, and answering it touches neither the inviter nor the new offer", () => {
  const a = player("alpha");
  const b = player("beta");
  const c = player("gamma");
  Partner.offer(a, b);
  const toB = Partner._test.offers.get(Partner.identity(b));
  Partner.offer(a, c);
  const toC = Partner._test.offers.get(Partner.identity(c));
  assert.equal(b.state.chatbox, -1, "B's Accept/Decline closes when A invites someone else");
  assert.deepEqual(b.sent.filter(([kind]) => kind === "closechatbox"), [["closechatbox", 219]]);

  a.sent.length = 0;
  assert.equal(Partner.decline(toB), false);
  assert.equal(Partner.accept(toB), false);
  assert.deepEqual(b.messages, [Partner.MESSAGE.OFFER_GONE, Partner.MESSAGE.OFFER_GONE]);
  assert.deepEqual(a.messages, [], "the inviter hears nothing about the dead offer");
  assert.deepEqual(a.sent, [], "and the box for C's offer stays");
  assert.equal(Partner._test.offers.get(Partner.identity(c)), toC, "C's offer is still pending");
  Partner.accept(toC);
  assert.equal(Partner.partnerOf(a).name, "gamma");
});

test("BeefBeefs 1: an answer closes only the offer's own box, not a dialogue the inviter opened since", () => {
  const a = player("alpha");
  const b = player("beta");
  Partner.offer(a, b);
  // A clicks away and something else takes A's chatbox, under its own owner.
  const other = {};
  a.getPacketSender().sendInterfaceRemoval();
  a.getPacketSender().withChatboxOwner(other, () => a.getPacketSender().sendChatboxInterface(229));
  Partner.decline(Partner._test.offers.get(Partner.identity(b)));
  assert.equal(a.state.chatbox, 229, "A's own dialogue stays up");
  assert.equal(a.state.owner, other);
  assert.deepEqual(a.sent.filter(([kind]) => kind === "closechatbox"), []);
});

test("a target typing into a chatbox prompt is busy", () => {
  const a = player("alpha");
  const b = player("beta");
  b.state.prompt = true;
  assert.equal(Partner.refusal(a, b), Partner.MESSAGE.TARGET_BUSY);
  assert.equal(Partner.offer(a, b), false);
  assert.equal(b.dialogues.length, 0);
});

test("BeefBeefs 5: Mortimer rolling with the partner offline ends the partnership", () => {
  const a = player("alpha");
  const b = player("beta");
  Store.pair({ key: Partner.identity(a), name: "alpha" }, { key: Partner.identity(b), name: "beta" });
  // Neither fake is in World, so B is offline as far as the roll is concerned.
  api.emitCustomEvent("slayer:tasks-rolled", { player: a, master: 7663 });
  assert.equal(Partner.partnerOf(a), null);
  assert.equal(Store.entryOf(Partner.identity(b)), null, "both sides go");
  assert.deepEqual(a.messages, [Partner.MESSAGE.ENDED_OFFLINE]);
  // Unpartnered, a roll says nothing.
  api.emitCustomEvent("slayer:tasks-rolled", { player: a, master: 7663 });
  assert.deepEqual(a.messages, [Partner.MESSAGE.ENDED_OFFLINE]);
});
