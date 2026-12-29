// Run after `yarn build`: node --test tests/set-skill-level.test.cjs
//
// SetSkillLevel and SkillGuide on the Skills tab (interface 320), through the real PluginManager
// hooks, a real Player and the IF_BUTTON handler (InterfaceActionClickOpcode). On PvP worlds
// (presets enabled) a stat the player may set keeps the level prompt on its left click (op 2,
// as since #418), and its ops are relabelled so the hover text matches: "Set <skill> level" first,
// then View guide as op 3. Elsewhere the stat keeps the cache's ops and View guide is the left
// click. The client's hover text and left click are a component's first non-blank op (#779 item 9).
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/pvp-mode-on.cjs");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { PlayerRights } = require("../dist/game/model/rights/PlayerRights");
const { InterfaceActionClickOpcode } = require("../dist/net/packet/impl/InterfaceActionClickOpcode");
const { MOBILE_CLIENT_ATTRIBUTE } = require("../dist/net/protocol/ClientProtocol");
const Presets = require("../plugins/modes/pvp/Presets.PvpMode");
const SkillGuide = require("../plugins/interface/SkillGuide.plugin");

const STATS = 320;
const GUIDE_GROUPS = new Set([860, 214]);
/** The cache's stat events (ops 1 and 2) with op 3's, the moved View guide. */
const STAT_EVENTS = 0b1110;
const WELCOME_PLAY_BUTTON = (378 << 16) | 72;
const COMBAT_STATS = [1, 2, 3, 4, 5, 6, 9];

let core;
let next = 4100;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PluginManager.getCoreApi();
});

const stat = (childId) => (STATS << 16) | childId;

/** A real player at Lumbridge, recording the Skills tab ops, prompts and mounts sent to it. */
function actor(t, { rights = PlayerRights.NONE, mobile = false } = {}) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername("setlevel" + player.getIndex());
  player.setRegistered(true);
  player.setLocation(new core.Location(3222, 3218, 0));
  player.needsPlacement = false;
  player.setRights(rights);
  if (mobile) player.setAttribute(MOBILE_CLIENT_ATTRIBUTE, true);
  const out = player.getPacketSender();
  const sent = { ops: new Map(), flags: new Map(), prompts: [], guides: [], messages: [] };
  const actions = out.sendInterfaceActions.bind(out);
  t.mock.method(out, "sendInterfaceActions", (uid, ops, ...rest) => {
    if (uid >>> 16 === STATS) sent.ops.set(uid, [...ops]);
    return actions(uid, ops, ...rest);
  });
  const flags = out.sendInterfaceFlags.bind(out);
  t.mock.method(out, "sendInterfaceFlags", (uid, value) => {
    if (uid >>> 16 === STATS) sent.flags.set(uid, value);
    return flags(uid, value);
  });
  const prompt = out.sendEnterAmountPrompt.bind(out);
  t.mock.method(out, "sendEnterAmountPrompt", (title, ...rest) => {
    sent.prompts.push(title);
    return prompt(title, ...rest);
  });
  const mount = out.sendSubInterface.bind(out);
  t.mock.method(out, "sendSubInterface", (target, group, ...rest) => {
    if (GUIDE_GROUPS.has(group)) sent.guides.push(group);
    return mount(target, group, ...rest);
  });
  t.mock.method(out, "sendMessage", (message) => {
    sent.messages.push(message);
    return out;
  });
  t.after(() => player.setRegistered(false));
  return { player, sent };
}

/** What the client shows for a stat: the ops the server sent, or else the ones script 393 draws. */
function opsOf(account, childId) {
  return account.sent.ops.get(stat(childId)) ?? SkillGuide.statOps(core, account.player, childId);
}

/** The hover text and the left click: the first op with a label, and its number. */
function leftClick(account, childId) {
  const ops = opsOf(account, childId);
  const index = ops.findIndex((label) => label);
  return { op: index + 1, label: ops[index].replace(/<\/?col[^>]*>/g, "") };
}

/** The op labelled `label` (colour tags dropped), as the right-click menu offers it. */
function opNamed(account, childId, label) {
  const index = opsOf(account, childId).findIndex((op) => op.replace(/<\/?col[^>]*>/g, "") === label);
  assert.notEqual(index, -1, `no "${label}" on stat ${childId}`);
  return index + 1;
}

/** The IF_BUTTON packet for `op` on a component, as the client sends it. */
function press(account, childId, op, groupId = STATS) {
  return InterfaceActionClickOpcode.handle(account.player, (groupId << 16) | childId, op, { groupId, childId, opId: op });
}

/** Lets the login and play-button hooks' queued sends run. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

async function login(account) {
  PluginManager.emitPlayerLogin({ player: account.player, username: account.player.getUsername(), isNewAccount: false });
  await settle();
}

test("PvP world, regular player: Attack's hover says Set level, the left click prompts, View guide opens the guide", async (t) => {
  assert.equal(Presets.isEnabled(), true, "the Presets plugin is registered");
  const regular = actor(t);
  await login(regular);

  assert.deepEqual(leftClick(regular, 1), { op: 2, label: "Set Attack level" });
  assert.deepEqual(opsOf(regular, 1), ["", "Set <col=ff981f>Attack</col> level", "View <col=ff981f>Attack</col> guide"]);
  assert.equal(regular.sent.flags.get(stat(1)), STAT_EVENTS);

  assert.equal(press(regular, 1, leftClick(regular, 1).op), true);
  assert.deepEqual(regular.sent.prompts, ["Set Attack Level (1-99)"]);
  assert.deepEqual(regular.sent.guides, []);
  regular.player.getEnteredAmountAction().execute(40);
  assert.equal(regular.player.getSkillManager().getMaxLevel(core.Skill.ATTACK), 40);

  assert.equal(press(regular, 1, opNamed(regular, 1, "View Attack guide")), true);
  assert.equal(regular.sent.guides.length, 1, "View guide opens the guide");
  assert.deepEqual(regular.sent.prompts, ["Set Attack Level (1-99)"], "and no second prompt");
});

test("PvP world, regular player: only the combat stats are relabelled; Cooking's left click is still View guide", async (t) => {
  const regular = actor(t);
  await login(regular);

  assert.deepEqual([...regular.sent.ops.keys()].sort((a, b) => a - b), COMBAT_STATS.map(stat));
  assert.deepEqual(leftClick(regular, 9), { op: 2, label: "Set Hitpoints level" });
  assert.deepEqual(leftClick(regular, 20), { op: 2, label: "View Cooking guide" });
  assert.equal(press(regular, 20, 2), true);
  assert.equal(regular.sent.guides.length, 1);
  assert.deepEqual(regular.sent.prompts, []);
});

test("PvP world, developer: every stat's hover says Set level, named as the cache names it", async (t) => {
  const developer = actor(t, { rights: PlayerRights.DEVELOPER });
  await login(developer);

  assert.equal(developer.sent.ops.size, 24);
  assert.deepEqual(leftClick(developer, 20), { op: 2, label: "Set Cooking level" });
  assert.deepEqual(leftClick(developer, 7), { op: 2, label: "Set Runecraft level" });
  assert.deepEqual(leftClick(developer, 24), { op: 2, label: "Set Sailing level" });
  assert.equal(developer.sent.flags.get(stat(20)), STAT_EVENTS);

  assert.equal(press(developer, 20, 2), true);
  assert.deepEqual(developer.sent.prompts, ["Set Cooking Level (1-99)"]);
  assert.equal(press(developer, 20, opNamed(developer, 20, "View Cooking guide")), true);
  assert.equal(developer.sent.guides.length, 1);
});

test("normal world: nothing is relabelled, the hover and left click are View guide, and it opens the guide", async (t) => {
  t.mock.method(Presets, "isEnabled", () => false);
  for (const rights of [PlayerRights.NONE, PlayerRights.DEVELOPER]) {
    const account = actor(t, { rights });
    await login(account);
    press(account, 60, 1, 161);
    assert.equal(account.sent.ops.size, 0);
    assert.equal(account.sent.flags.size, 0);
    for (const childId of [1, 20]) {
      const { op, label } = leftClick(account, childId);
      assert.equal(op, 2);
      assert.match(label, /^View (Attack|Cooking) guide$/);
      assert.equal(press(account, childId, op), true);
    }
    assert.equal(account.sent.guides.length, 2);
    assert.deepEqual(account.sent.prompts, []);
    assert.deepEqual(account.sent.messages, []);
  }
});

test("op 1 keeps the cache's Toggle XP where script 393 shows it (mobile), above Set level", async (t) => {
  const mobile = actor(t, { mobile: true });
  await login(mobile);
  assert.deepEqual(opsOf(mobile, 2), [
    "Toggle <col=ff981f>Strength</col> XP",
    "Set <col=ff981f>Strength</col> level",
    "View <col=ff981f>Strength</col> guide",
  ]);
});

test("the labels are sent after the login's gameframe, the Welcome Screen, a remounted Skills tab and a Skills tab click", async (t) => {
  const early = actor(t);
  PluginManager.emitPlayerLogin({ player: early.player, username: early.player.getUsername(), isNewAccount: false });
  assert.equal(early.sent.ops.size, 0, "not before the login's gameframe");
  await settle();
  assert.equal(early.sent.ops.size, COMBAT_STATS.length);

  const played = actor(t);
  press(played, WELCOME_PLAY_BUTTON & 0xffff, 1, WELCOME_PLAY_BUTTON >>> 16);
  await settle();
  assert.equal(played.sent.ops.size, COMBAT_STATS.length);

  const remounted = actor(t);
  PluginManager.emitCustomEvent("gameframe:tab-mounted", { player: remounted.player, group: 216 });
  await settle();
  assert.equal(remounted.sent.ops.size, 0, "another tab's remount leaves the stats alone");
  PluginManager.emitCustomEvent("gameframe:tab-mounted", { player: remounted.player, group: STATS });
  await settle();
  assert.equal(remounted.sent.ops.size, COMBAT_STATS.length);

  // The Skills tab button on each gameframe: script 393 may have run again since.
  for (const [groupId, childId] of [[161, 60], [548, 65], [164, 53]]) {
    const opened = actor(t);
    press(opened, childId, 1, groupId);
    assert.equal(opened.sent.ops.size, COMBAT_STATS.length, `${groupId}:${childId}`);
  }
});

test("hitpoints uses the 10-99 range", (t) => {
  const regular = actor(t);
  press(regular, 9, 2);
  assert.deepEqual(regular.sent.prompts, ["Set Hitpoints Level (10-99)"]);
  regular.player.getEnteredAmountAction().execute(5);
  assert.deepEqual(regular.sent.messages, ["Invalid level. Please enter a level from 10 to 99."]);
});

test("gear blocks a regular player's Set level but not a developer's", (t) => {
  const geared = actor(t);
  geared.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(4151, 1));
  assert.equal(press(geared, 1, 2), true);
  assert.deepEqual(geared.sent.prompts, []);
  assert.deepEqual(geared.sent.messages, ["You must remove all of your gear to set stats."]);
  assert.deepEqual(geared.sent.guides, []);

  const developer = actor(t, { rights: PlayerRights.DEVELOPER });
  developer.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(4151, 1));
  press(developer, 1, 2);
  assert.deepEqual(developer.sent.prompts, ["Set Attack Level (1-99)"]);
});

test("a pending skilling prompt cannot outlive developer permission, and an open prompt rechecks presets", (t) => {
  const developer = actor(t, { rights: PlayerRights.DEVELOPER });
  press(developer, 8, 2);
  developer.player.setRights(PlayerRights.ADMINISTRATOR);
  developer.player.getEnteredAmountAction().execute(99);
  assert.equal(developer.player.getSkillManager().getMaxLevel(core.Skill.CONSTRUCTION) < 99, true);
  assert.deepEqual(developer.sent.messages, ["Only Developers can set non-combat skill levels."]);

  const regular = actor(t);
  press(regular, 1, 2);
  t.mock.method(Presets, "isEnabled", () => false);
  regular.player.getEnteredAmountAction().execute(99);
  assert.deepEqual(regular.sent.messages, ["Setting skill levels requires enabled presets."]);
});

test("a scene remount restores the PvP Set level labels", async t => {
  const f = actor(t);
  await login(f);
  f.sent.ops.clear();
  const scenes = require("../plugins/quests/QuestScenes");
  scenes.createQuestScenes(PluginManager.createApi("SceneSetLevelTest"));
  scenes.hideSideTabs(f.player, [77]);
  scenes.restoreSideTabs(f.player, [77]);
  await settle();
  assert.equal(f.sent.ops.size, COMBAT_STATS.length);
  assert.match(opsOf(f, 1).join("|"), /Set .*Attack.* level/);
});
