// Run after `yarn build`: node --test tests/deadman-death-rules.test.cjs
//
// Permanent Deadman's death rules and protection entry gates (Wiki: Deadman_Mode#Death, #Beginning_protection,
// #Risk; Blood_money), on a world with DeadmanMode:enabled: real players, the real PlayerDeathTask.dropItems and
// Gravestones, every plugin loaded. The ordinary-world counterpart is tests/deadman-death-rules-off.test.cjs.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { PlayerDeathTask } = require("../dist/game/task/impl/PlayerDeath");
const Gates = require("../plugins/modes/deadman/Gates.DeadmanMode");

const PROTECTION_END = "deadman:protection-end-online";
const BLOOD_MONEY = 13307;
const RUNE_SCIMITAR = 1333; // tradeable
const FIRE_CAPE = 6570; // untradeable; a PvP death turns it into coins and a broken cape (its own death hook)
const FIRE_CAPE_BROKEN = 20445;
const TOKKUL = 6529; // untradeable, no death conversion
const WILDERNESS = [3100, 3600, 0];
const LUMBRIDGE = [3222, 3218, 0];
let core, next = 9900;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.pluginConfigCache = { "DeadmanMode:enabled": true };
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** A real character; Deadman ones have used up their protection unless `protectedStill`. */
function character(t, { profile = "deadman", protectedStill = false, at = LUMBRIDGE } = {}) {
  const messages = [];
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`dmmdeath${next}`);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(...at));
  player.setProfile(profile);
  if (!protectedStill && profile === "deadman") player.setAttribute(PROTECTION_END, 0);
  const send = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => { messages.push(text); return send(text, ...rest); };
  player.messages = messages;
  t.after(() => { player.setRegistered(false); core.TaskManager.cancelTasks(player); });
  return player;
}

function giveAll(player, ...ids) {
  ids.forEach((id, slot) => player.getInventory().setItem(slot, new core.Item(id, 1)));
}

/** The victim dies at its location to `killer` (null: PvM): what hit the floor for whom, and what the grave holds. */
function die(t, victim, killer, { skulled = true } = {}) {
  const floor = [];
  t.mock.method(core.ItemOnGroundManager, "registerLocation", (owner, item) => { floor.push([owner, item.getId(), item.getAmount()]); return null; });
  if (skulled) core.CombatFactory.skull(victim, core.SkullType.WHITE_SKULL, core.CombatFactory.PVP_SKULL_SECONDS);
  const kept = PlayerDeathTask.dropItems(victim, killer, victim.getLocation());
  PlayerDeathTask.returnKeptItems(victim, kept);
  PM.emitPlayerDefeated(killer, victim);
  const grave = (victim.getAttribute("gravestones:grave")?.items ?? []).map((item) => item.id);
  return { floor, grave, kept: kept.map((item) => item.getId()) };
}

/** The Items Kept on Death screen's marker of each item it lists, opened by its button. */
function screenMarkers(t, player) {
  let markers;
  const sender = player.getPacketSender();
  const send = sender.sendInterfaceScript;
  t.mock.method(sender, "sendInterfaceScript", function (id, args, varps, varbits, inventories) {
    if (id === 972) markers = inventories[468].slots.map((slot) => slot.itemId);
    return send.apply(this, arguments);
  });
  PM.emitInterfaceActionClick({ player, buttonId: (387 << 16) | 5, action: 1, opId: 1, slot: -1, handled: false });
  return markers;
}

test("the kept count: PvM three, none skulled, PvP none, and Protect Item adds nothing", (t) => {
  const p = character(t);
  p.getSkillManager().setMaxLevel(core.Skill.PRAYER, 70);
  p.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 70);
  p.getPrayerActive()[core.PrayerHandler.PROTECT_ITEM] = true;
  assert.equal(PlayerDeathTask.getAmountToKeep(p), 3, "PvM, unskulled, Protect Item is on");
  assert.equal(PlayerDeathTask.getAmountToKeep(p, character(t)), 0, "killed by a player");
  core.CombatFactory.skull(p, core.SkullType.WHITE_SKULL, core.CombatFactory.PVP_SKULL_SECONDS);
  assert.equal(PlayerDeathTask.getAmountToKeep(p), 0, "skulled");
  // The Items Kept on Death preview passes its own Skull toggle.
  for (const [skulled, count] of [[true, 0], [false, 3]]) {
    const rule = { player: p, killer: null, playerKill: false, skulled, count: 4 };
    PM.emitCustomEvent("player-death:kept-count", rule);
    assert.equal(rule.count, count, `preview skull ${skulled}`);
  }
  // Another profile on the world keeps the usual count (three, one more with Protect Item).
  const main = character(t, { profile: "main" });
  main.getSkillManager().setMaxLevel(core.Skill.PRAYER, 70);
  main.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 70);
  main.getPrayerActive()[core.PrayerHandler.PROTECT_ITEM] = true;
  assert.equal(PlayerDeathTask.getAmountToKeep(main), 4);
  assert.equal(PlayerDeathTask.getAmountToKeep(main, character(t)), 4);
});

test("Protect Item cannot be turned on by a Deadman character", (t) => {
  const p = character(t);
  p.getSkillManager().setMaxLevel(core.Skill.PRAYER, 70);
  p.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 70);
  assert.equal(core.PrayerHandler.canUse(p, core.PrayerData.PROTECT_ITEM, false), false);
  assert.equal(core.PrayerHandler.canUse(p, core.PrayerData.RUINOUS_PROTECT_ITEM, false), false);
  assert.equal(core.PrayerHandler.canUse(p, core.PrayerData.THICK_SKIN, false), true, "other prayers are untouched");
  const main = character(t, { profile: "main" });
  main.getSkillManager().setMaxLevel(core.Skill.PRAYER, 70);
  main.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 70);
  assert.equal(core.PrayerHandler.canUse(main, core.PrayerData.PROTECT_ITEM, false), true);
});

test("a PvM death keeps the three best and floors the tradeable rest; the untradeable ones go to the grave", (t) => {
  const p = character(t);
  giveAll(p, 11802, 4151, 4153, RUNE_SCIMITAR, FIRE_CAPE);
  const { floor, grave, kept } = die(t, p, null, { skulled: false });
  assert.deepEqual(kept.sort((a, b) => a - b), [4151, 4153, 11802], "the three most valuable");
  assert.deepEqual(floor.filter(([, id]) => id !== core.ItemIdentifiers.BONES).map(([owner, id]) => [owner, id]), [[p, RUNE_SCIMITAR]]);
  assert.deepEqual(grave, [FIRE_CAPE], "the untradeable cape is in the grave, the scimitar is not");
});

test("a skulled PvM death keeps nothing", (t) => {
  const p = character(t);
  giveAll(p, 11802, 4151, FIRE_CAPE);
  const { floor, grave, kept } = die(t, p, null);
  assert.deepEqual(kept, []);
  assert.deepEqual(floor.filter(([, id]) => id !== core.ItemIdentifiers.BONES).map(([, id]) => id).sort((a, b) => a - b), [4151, 11802]);
  assert.deepEqual(grave, [FIRE_CAPE]);
});

test("the mode's grave takes the Dizana's quiver a monster breaks, and the screen says so; another profile keeps it", (t) => {
  const { DIZANAS_QUIVER, DIZANAS_QUIVER_BROKEN_ } = core.ItemIdentifiers;
  const GRAVE = 367, DOWNGRADED = 343;
  for (const [profile, marker, held, inGrave] of [["deadman", GRAVE, [], [DIZANAS_QUIVER_BROKEN_]], ["main", DOWNGRADED, [DIZANAS_QUIVER_BROKEN_], []]]) {
    const p = character(t, { at: [3100, 3560, 0], profile });
    giveAll(p, DIZANAS_QUIVER);
    core.CombatFactory.skull(p, core.SkullType.WHITE_SKULL, core.CombatFactory.PVP_SKULL_SECONDS);
    assert.deepEqual(screenMarkers(t, p), [marker], profile);
    const { grave, kept } = die(t, p, null);
    assert.deepEqual([kept, grave], [held, inGrave], profile);
  }
});

test("an instance death takes everything to the grave, as usual", (t) => {
  const p = character(t);
  p.getPrivateArea = () => ({ countsAsMainWorld: () => false });
  giveAll(p, RUNE_SCIMITAR, FIRE_CAPE);
  const { floor, grave } = die(t, p, null);
  assert.deepEqual(floor.filter(([, id]) => id !== core.ItemIdentifiers.BONES), []);
  assert.deepEqual(grave.sort((a, b) => a - b), [RUNE_SCIMITAR, FIRE_CAPE]);
});

test("a PvP death keeps nothing, drops the tradeable items for the killer and graves the untradeable ones", (t) => {
  const victim = character(t, { at: WILDERNESS });
  const killer = character(t, { at: WILDERNESS });
  giveAll(victim, 11802, RUNE_SCIMITAR, TOKKUL);
  const { floor, grave, kept } = die(t, victim, killer, { skulled: false });
  assert.deepEqual(kept, [], "nothing is protected even unskulled");
  assert.deepEqual(floor.filter(([, id]) => id !== core.ItemIdentifiers.BONES && id !== BLOOD_MONEY).map(([owner, id]) => [owner, id]).sort((a, b) => a[1] - b[1]),
    [[killer, RUNE_SCIMITAR], [killer, 11802]]);
  assert.deepEqual(grave, [TOKKUL]);
});

test("a monster's kill in the Revenant Caves keeps three, breaks the untradeable ones and graves them", (t) => {
  const p = character(t, { at: [3240, 10170, 0] });
  giveAll(p, 11802, 4151, 4153, RUNE_SCIMITAR, FIRE_CAPE);
  // The Items Kept on Death screen asks this of each item.
  const inGrave = p.getInventory().getItems().filter((item) => {
    const query = { player: p, item, playerKill: true, makesGrave: false };
    PM.emitCustomEvent("gravestones:makes-grave", query);
    return query.makesGrave;
  });
  assert.deepEqual(inGrave.map((item) => item.getId()).filter((id) => id > 0), [FIRE_CAPE]);
  PM.emitCustomEvent("player:death-began", { player: p, killer: null });
  const { floor, grave, kept } = die(t, p, null, { skulled: false });
  assert.deepEqual(kept.sort((a, b) => a - b), [4151, 4153, 11802]);
  assert.deepEqual(floor.map(([owner, id]) => [owner, id]).sort((a, b) => a[1] - b[1]), [[p, 995], [p, RUNE_SCIMITAR]]);
  assert.deepEqual(grave, [FIRE_CAPE_BROKEN]);
});

test("the Items Kept on Death screen marks what a PvP death leaves the killer as lost, and the other untradeables for the grave", (t) => {
  const { BLACK_MASK_I_, BARROWS_GLOVES, RUNE_POUCH, NEITIZNOT_FACEGUARD } = core.ItemIdentifiers;
  const p = character(t, { at: [3200, 10060, 0] });
  giveAll(p, BLACK_MASK_I_, BARROWS_GLOVES, RUNE_POUCH, NEITIZNOT_FACEGUARD, FIRE_CAPE, TOKKUL);
  core.CombatFactory.skull(p, core.SkullType.WHITE_SKULL, core.CombatFactory.PVP_SKULL_SECONDS);
  const LOST = 1991, GRAVE = 367;
  assert.deepEqual(screenMarkers(t, p), [LOST, LOST, LOST, LOST, GRAVE, GRAVE]);
  PM.emitCustomEvent("player:death-began", { player: p, killer: null });
  assert.deepEqual(die(t, p, null).grave.sort((a, b) => a - b), [TOKKUL, FIRE_CAPE_BROKEN]);
});

test("an untradeable that reverts on a PvP death (a fire cape) drops as its tradeable form and graves the rest", (t) => {
  const victim = character(t, { at: WILDERNESS });
  const killer = character(t, { at: WILDERNESS });
  giveAll(victim, FIRE_CAPE);
  const { floor, grave } = die(t, victim, killer);
  assert.ok(floor.some(([owner, id]) => owner === killer && id === 995), "coins for the killer");
  assert.deepEqual(grave, [FIRE_CAPE_BROKEN]);
});

test("a kill of one Deadman character by another drops exactly one blood money for the killer", (t) => {
  const victim = character(t, { at: WILDERNESS });
  const killer = character(t, { at: WILDERNESS });
  giveAll(victim, RUNE_SCIMITAR);
  const { floor } = die(t, victim, killer);
  assert.deepEqual(floor.filter(([, id]) => id === BLOOD_MONEY), [[killer, BLOOD_MONEY, 1]]);
  // Nothing for a death with no killer, a suicide, or a killer or victim of another profile.
  for (const [k, v] of [[null, character(t)], [killer, killer], [character(t, { profile: "main" }), character(t)], [character(t), character(t, { profile: "main" })]]) {
    const out = die(t, v, k);
    assert.deepEqual(out.floor.filter(([, id]) => id === BLOOD_MONEY), []);
  }
});

test("no blood money for a repeat kill, a kill from the killer's own connection, or one whose loot is refused", (t) => {
  const paid = (victim, killer) => die(t, victim, killer).floor.filter(([, id]) => id === BLOOD_MONEY).length;
  const target = (host) => {
    const victim = character(t, { at: WILDERNESS });
    victim.getHostAddress = () => host;
    return victim;
  };
  const killer = character(t, { at: WILDERNESS });
  killer.getHostAddress = () => "10.0.0.1";
  assert.equal(paid(target("10.0.0.2"), killer), 1);
  assert.equal(paid(target("10.0.0.2"), killer), 0, "the same target again");
  assert.equal(paid(target("10.0.0.1"), killer), 0, "the killer's own connection");
  t.mock.method(PlayerDeathTask, "allowsLoot", (_victim, _killer, itemId) => itemId !== BLOOD_MONEY);
  assert.equal(paid(target("10.0.0.3"), killer), 0, "loot refused");
});

function click(player, { objectId, name, option, at }) {
  const event = {
    player, objectId, clickType: 1, option, handled: false,
    location: { x: at[0], y: at[1], z: at[2] },
    object: { getDefinition: () => ({ getName: () => name, getInteractions: () => [option] }) },
  };
  return PM.emitObjectInteraction(event);
}
const CALLISTO = { objectId: 47140, name: "Cave Entrance", option: "Enter", at: [3291, 3849, 0] };
const ARMADYL_DOOR = { objectId: 26502, name: "Big door", option: "Open", at: [2839, 5295, 2] };
const REVENANT = { objectId: 31555, name: "Cavern", option: "Enter", at: [3124, 3831, 0] };
const COX = { objectId: 29789, name: "Chambers of Xeric", option: "Enter", at: [1235, 3573, 0] };

test("protection keeps a character out of the lairs, the Revenant Caves, the generals' doors and the raids, before any fee", (t) => {
  const p = character(t, { protectedStill: true });
  p.getInventory().setItem(0, new core.Item(995, 1_000_000));
  for (const gate of [CALLISTO, ARMADYL_DOOR, REVENANT]) {
    p.messages.length = 0;
    assert.equal(click(p, gate), true, gate.name);
    assert.deepEqual(p.messages, ["You can't go in there while you have PvP protection."]);
  }
  p.messages.length = 0;
  assert.equal(click(p, COX), true);
  assert.deepEqual(p.messages, ["You can't have protection remaining and must be risking at least 1,000,000 in alchemy value to enter this area."]);
  assert.equal(p.getInventory().getAmount(995), 1_000_000, "no fee was taken");
});

test("peeking into a lair or a general's door is refused for every Deadman character", (t) => {
  const p = character(t);
  for (const gate of [{ ...CALLISTO, option: "Peek" }, { ...ARMADYL_DOOR, option: "Peek" }]) {
    p.messages.length = 0;
    assert.equal(click(p, gate), true);
    assert.deepEqual(p.messages, ["No Peeking! It's Deadman."]);
  }
});

test("without protection a lair is open; a raid also needs 1,000,000 of risk", (t) => {
  const p = character(t);
  assert.equal(Gates._test.gateOf({ ...CALLISTO, location: { x: 3291, y: 3849, z: 0 }, definition: { getName: () => "Cave Entrance" } }), "protection");
  const refuse = (gate) => {
    const event = { player: p, objectId: gate.objectId, option: gate.option, handled: false, location: { x: gate.at[0], y: gate.at[1], z: gate.at[2] }, definition: { getName: () => gate.name } };
    Gates._test.refuse(event);
    return event.handled;
  };
  assert.equal(refuse(CALLISTO), false, "no protection left: the usual lair rules apply");
  assert.equal(refuse(COX), true, "a raid wants risk");
  assert.match(p.messages.at(-1), /risking at least 1,000,000/);
  giveAll(p, 11802, 11802, 11802); // 3 x Armadyl godsword
  assert.equal(refuse(COX), false, "enough risk");
  const main = character(t, { profile: "main", protectedStill: true });
  const event = { player: main, objectId: CALLISTO.objectId, option: "Peek", handled: false, location: { x: 3291, y: 3849, z: 0 }, definition: { getName: () => "Cave Entrance" } };
  Gates._test.refuse(event);
  assert.equal(event.handled, false, "another profile is not gated");
});

test("flag off: the death and gate units register nothing", () => {
  const calls = [];
  const api = new Proxy({ getPluginConfig: (_key, fallback) => fallback }, {
    get: (target, name) => name in target ? target[name] : (...args) => { calls.push(String(name)); },
  });
  require("../plugins/modes/deadman/Death.DeadmanMode")(api);
  require("../plugins/modes/deadman/Gates.DeadmanMode")(api);
  assert.deepEqual(calls, []);
});
