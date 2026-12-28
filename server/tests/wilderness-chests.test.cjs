process.env.DISABLE_PLAYER_BOTS = "1"; // no player bots in the world while the chests are clicked
// Run after `yarn build`: node --test tests/wilderness-chests.test.cjs
//
// The Wilderness diary's Muddy chest (Medium) and Rogues' chest (Elite), through real object clicks: a real
// Player, the real plugins (the diary, the chests), and chest objects placed in the Wilderness on the real map.
//
// Rogues' chest, rsprox 462 and 463 (rev 233), by loc id 26757/26758: Open (oploc1) gives "You have activated a
// trap on the chest." with animation 537, sound 2400, then a hit and sound 518; Search for traps (oploc2) gives,
// on the click tick, "You search the chest for traps." and "You find a trap on the chest." with animation 537, 2
// ticks later "You disable the trap." (sound 2402), 4 ticks later "You open the chest." (animation 537, sound 52),
// 6 ticks later "You find some <item> inside." (animation 536), the chest turning 26758 and 702 Thieving XP,
// and the chest back to 26757 34 ticks after that. The loot tables are the Wiki's (no capture shows the Muddy
// chest, which has the diary journal, rsprox 1185, only).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

// A Wilderness tile with no NPC spawns within 30 tiles, so nothing attacks during the clicks.
const WILD = [2990, 3800];
const MUDDY_CHEST = 170;
const ROGUES_CHEST = 26757;
const ROGUES_CHEST_OPEN = 26758;
const MUDDY_TASK = "open-the-muddy-chest-in-the-lava-maze";
const ROGUES_TASK = "steal-from-the-rogues-chest";
let core;
let I;
let next = 6400;
let clock = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...WILD);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/**
 * One game cycle in World.process's order: the tasks first (a task a handler scheduled last cycle is ticked now,
 * so a 2-tick countdown fires two cycles after the handler), then the player's turn (movement, then the walk-to
 * that runs the interaction).
 */
function tick(f) {
  clock++;
  core.TaskManager.process();
  f.player.getMovementQueue().process();
  core.TaskManager.processWalkTo(f.player.getIndex());
}
const ticks = (f, n) => { for (let i = 0; i < n; i++) tick(f); };

function actor(t, { thieving = 99, at = [WILD[0] - 1, WILD[1]] } = {}) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername("wchest" + player.getIndex());
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(at[0], at[1], 0));
  player.needsPlacement = false;
  player.getSkillManager().setMaxLevels(core.Skill.THIEVING, thieving, false).setCurrentLevels(core.Skill.THIEVING, thieving, false);
  const connection = new ClientConnection(channel);
  connection.player = player;
  const f = { player, connection, inv: player.getInventory(), messages: [], sounds: [], animations: [] };
  const sender = player.getPacketSender();
  const sendMessage = sender.sendMessage.bind(sender);
  sender.sendMessage = (message) => { f.messages.push([clock, message]); return sendMessage(message); };
  const sendSound = sender.sendSound.bind(sender);
  sender.sendSound = (id, volume, delay) => { f.sounds.push([clock, id, delay]); return sendSound(id, volume, delay); };
  // Every inventory the client is shown, as the ids it holds (an inventory copy used for planning must never be).
  f.shown = [];
  const sendItemContainer = sender.sendItemContainer.bind(sender);
  sender.sendItemContainer = (container, interfaceId, ...rest) => {
    if (interfaceId === core.Inventory.INTERFACE_ID) f.shown.push(container.getItems().map((item) => item?.getId?.() ?? -1));
    return sendItemContainer(container, interfaceId, ...rest);
  };
  const perform = player.performAnimation.bind(player);
  player.performAnimation = (animation) => { f.animations.push([clock, animation.getId()]); return perform(animation); };
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
  });
  return f;
}

/** A chest on the map beside the player; the click is a real object_option packet. */
function chestAt(t, id, at = [WILD[0] + 1, WILD[1]]) {
  const object = new core.GameObject(id, new core.Location(at[0], at[1], 0), 10, 0, null);
  core.ObjectManager.register(object, true);
  t.after(() => {
    try { core.ObjectManager.deregister(object, true); } catch { /* already swapped out */ }
    for (const shown of core.ObjectManager.objectsAt(object.getLocation())) {
      try { core.ObjectManager.deregister(shown, true); } catch { /* gone */ }
    }
  });
  return object;
}

async function click(f, object, option) {
  const type = core.CacheDefinitions.getObject(object.getId());
  const index = [...(type.actions ?? [])].indexOf(option);
  assert.ok(index >= 0, `${option} in ${JSON.stringify([...(type.actions ?? [])])} for ${object.getId()}`);
  const at = object.getLocation();
  await f.connection.dispatch([{ type: "object_option", id: object.getId(), x: at.getX(), y: at.getY(), clickType: index + 1 }]);
  f.connection.processTurnPackets();
}

const credited = (f, task) => {
  const query = { player: f.player, diary: "wilderness", task, done: false };
  PM.emitCustomEvent("diary:has-task", query);
  return query.done === true;
};

function completeTier(f, tier) {
  const data = require("../plugins/achievements/diaries/data/achievement-diaries.json").diaries.find((d) => d.key === "wilderness");
  for (const task of data.tiers[tier].tasks) PM.emitCustomEvent("diary:task", { player: f.player, diary: "wilderness", task: task.key });
}

const noted = (id) => core.ItemDefinition.forId(id).getNoteId();
const count = (f, id) => f.inv.getAmount(id);
const shownIds = (object) => core.ObjectManager.objectsAt(object.getLocation()).map((o) => o.getId());
const fill = (f, free) => {
  for (let slot = 0; slot < 28; slot++) f.inv.setItem(slot, slot < 28 - free ? new core.Item(I.TINDERBOX, 1) : new core.Item(-1, 0));
};
const textAt = (f, text) => f.messages.find(([, message]) => message === text)?.[0];

// ------------------------------------------------------------------ Muddy chest

test("the Muddy chest takes a muddy key, gives its guaranteed loot and credits the diary task", async (t) => {
  const f = actor(t);
  f.inv.add(new core.Item(I.MUDDY_KEY, 2), false);
  await click(f, chestAt(t, MUDDY_CHEST), "Open");
  ticks(f, 12);
  assert.equal(count(f, I.MUDDY_KEY), 1, "one key is used up");
  assert.equal(count(f, I.UNCUT_RUBY), 1);
  assert.equal(count(f, noted(I.MITHRIL_BAR)), 2, "two mithril bars, noted");
  assert.equal(count(f, I.LAW_RUNE), 5);
  assert.equal(count(f, I.DEATH_RUNE), 5);
  assert.equal(count(f, I.CHAOS_RUNE), 15);
  assert.ok(credited(f, MUDDY_TASK), "the diary task is credited");
});

test("the Muddy chest without a key gives nothing and credits nothing", async (t) => {
  const f = actor(t);
  await click(f, chestAt(t, MUDDY_CHEST), "Open");
  ticks(f, 12);
  assert.equal(count(f, I.UNCUT_RUBY), 0);
  assert.equal(credited(f, MUDDY_TASK), false);
});

test("the Muddy chest decides room before it rolls: a refusal never depends on the extra roll", async (t) => {
  // Five guaranteed items need five free slots and the extra roll one more, whatever it turns out to be; using
  // the last key up frees its own slot. So 5 free plus the key opens, 4 free plus the key refuses, on any roll.
  const outcome = async (free, roll, y) => {
    const f = actor(t);
    t.mock.method(Math, "random", () => roll);
    fill(f, free);
    f.inv.setItem(0, new core.Item(I.MUDDY_KEY, 1));
    f.player.setLocation(new core.Location(WILD[0], WILD[1] + y, 0));
    await click(f, chestAt(t, MUDDY_CHEST, [WILD[0] + 1, WILD[1] + y]), "Open");
    ticks(f, 12);
    t.mock.restoreAll();
    return count(f, I.UNCUT_RUBY) === 1;
  };
  assert.equal(await outcome(5, 0.0, 0), true, "5 free + the key opens when the extra rolls");
  assert.equal(await outcome(5, 0.99, 2), true, "and when it does not");
  assert.equal(await outcome(4, 0.0, 4), false, "4 free + the key refuses when the extra rolls");
  assert.equal(await outcome(4, 0.99, 6), false, "and when it does not: the refusal reveals nothing");
});

test("the Muddy chest opens with exactly the room it needs and keeps the key when there is one slot less", async (t) => {
  const open = actor(t);
  open.inv.add(new core.Item(I.MUDDY_KEY, 1), false);
  fill(open, 5);
  open.inv.setItem(0, new core.Item(I.MUDDY_KEY, 1)); // the key is the only slot it frees
  await click(open, chestAt(t, MUDDY_CHEST), "Open");
  ticks(open, 12);
  assert.equal(count(open, I.UNCUT_RUBY), 1, "five free slots plus the key's own is enough");

  const full = actor(t);
  fill(full, 3);
  full.inv.setItem(0, new core.Item(I.MUDDY_KEY, 1));
  await click(full, chestAt(t, MUDDY_CHEST, [WILD[0] + 1, WILD[1] + 3]), "Open");
  ticks(full, 12);
  assert.equal(count(full, I.UNCUT_RUBY), 0);
  assert.equal(count(full, I.MUDDY_KEY), 1, "the key is kept");
  assert.equal(credited(full, MUDDY_TASK), false);
});

test("a full pack keeps the key on the client too: the refusal shows no inventory without it (issue 4684)", async (t) => {
  // The room check plans on a copy of the inventory with the key taken out; that copy was sent to the client, so
  // the key looked used up although the refusal kept it.
  const f = actor(t);
  fill(f, 2);
  f.inv.setItem(0, new core.Item(I.MUDDY_KEY, 1));
  f.shown.length = 0;
  await click(f, chestAt(t, MUDDY_CHEST), "Open");
  ticks(f, 12);
  assert.ok(f.messages.some(([, message]) => message === "You need more inventory space to open the chest."));
  assert.equal(count(f, I.MUDDY_KEY), 1, "the key is kept");
  assert.deepEqual(f.shown.filter((ids) => !ids.includes(I.MUDDY_KEY)), [], "the client is never shown the pack without the key");
  assert.equal(credited(f, MUDDY_TASK), false);
});

test("the Muddy chest plans its room on the real stacks: a preset rune stack needs a slot of its own and the key is kept", async (t) => {
  // Slot 0 the key, slot 1 a preset law rune stack (the same id, a different stack), 22 tinderboxes: 4 free.
  // The key frees one, so 5 are there; the five guaranteed items need five new slots (the preset stack cannot
  // take the plain runes) and the extra roll one more.
  const f = actor(t);
  f.inv.setItem(0, new core.Item(I.MUDDY_KEY, 1));
  const preset = new core.Item(I.LAW_RUNE, 100);
  preset.setMetaValue(core.Item.PRESET_META, true);
  f.inv.setItem(1, preset);
  for (let slot = 2; slot < 24; slot++) f.inv.setItem(slot, new core.Item(I.TINDERBOX, 1));
  for (let slot = 24; slot < 28; slot++) f.inv.setItem(slot, new core.Item(-1, 0));
  await click(f, chestAt(t, MUDDY_CHEST), "Open");
  ticks(f, 12);
  assert.equal(count(f, I.MUDDY_KEY), 1, "the key is kept");
  assert.equal(count(f, I.UNCUT_RUBY), 0, "and nothing was half given");
  assert.equal(count(f, I.LAW_RUNE), 100, "the preset stack is untouched");
  assert.equal(credited(f, MUDDY_TASK), false);
});

test("the Muddy chest keeps the key when a rune stack is too full to take the loot", async (t) => {
  const f = actor(t);
  f.inv.setItem(0, new core.Item(I.MUDDY_KEY, 1));
  f.inv.setItem(1, new core.Item(I.LAW_RUNE, 2147483647 - 2)); // 2 more fit, 5 are owed
  await click(f, chestAt(t, MUDDY_CHEST), "Open");
  ticks(f, 12);
  assert.equal(count(f, I.MUDDY_KEY), 1, "the key is kept");
  assert.equal(count(f, I.UNCUT_RUBY), 0);
  assert.equal(count(f, I.LAW_RUNE), 2147483647 - 2, "and the stack loses nothing");
});

test("the Muddy chest is not members-only; only its extra roll and the Rogues' chest are (Wiki)", () => {
  const plugin = require("../plugins/items/WildernessChests.plugin");
  assert.notEqual(plugin.members, true, "the plugin loads on a free-to-play world");
  assert.equal(plugin._test.muddyLoot(() => 0, false).length, 5, "no extra roll on a free world, even on the luckiest roll");
  assert.equal(plugin._test.muddyLoot(() => 0, true).length, 6);
});

test("the Muddy chest's extra roll is 3/40 of openings, one item by weight (Wiki)", () => {
  const Chests = require("../plugins/items/WildernessChests.plugin")._test;
  assert.equal(Chests.muddyLoot(() => 0.5, true).length, 5, "the five guaranteed items and no extra");
  let step = 0;
  const rolls = [0.01, 0.0];
  const lucky = Chests.muddyLoot(() => rolls[step++] ?? 0, true);
  assert.equal(lucky.length, 6);
  assert.equal(lucky[5].getId(), noted(I.BLIGHTED_MANTA_RAY));
  assert.equal(lucky[5].getAmount(), 25);
  const values = [0.01, 0.999];
  assert.equal(Chests.muddyLoot(() => values.shift() ?? 0.999, true)[5].getId(), I.LARRANS_KEY_2);
});

// ------------------------------------------------------------------ Rogues' chest

test("Search for traps plays the captured sequence and gives the loot on the sixth tick", async (t) => {
  const f = actor(t, { thieving: 99 });
  completeTier(f, "medium");
  t.mock.method(Math, "random", () => 0.001); // the first row: nature runes
  const object = chestAt(t, ROGUES_CHEST);
  const xp = f.player.getSkillManager().getExperience(core.Skill.THIEVING);
  await click(f, object, "Search for traps");
  ticks(f, 3);
  const start = textAt(f, "You search the chest for traps.");
  assert.ok(start !== undefined, `the search begins: ${JSON.stringify(f.messages)}`);
  ticks(f, 8);
  assert.equal(textAt(f, "You find a trap on the chest."), start, "both on the click tick");
  assert.equal(textAt(f, "You disable the trap."), start + 2);
  assert.equal(textAt(f, "You open the chest."), start + 4);
  assert.equal(textAt(f, "You find some nature runes inside."), start + 6);
  assert.deepEqual(f.animations.map(([tickNo, id]) => [tickNo - start, id]), [[0, 537], [4, 537], [6, 536]]);
  assert.deepEqual(f.sounds.map(([tickNo, id]) => [tickNo - start, id]), [[2, 2402], [4, 52]]);
  assert.equal(count(f, I.NATURE_RUNE), 40, "the Medium table's first row");
  assert.ok(f.player.getSkillManager().getExperience(core.Skill.THIEVING) - xp >= 701, "701.7 Thieving experience");
  assert.ok(credited(f, ROGUES_TASK), "the Elite task is credited on the loot tick");
  assert.ok(shownIds(object).includes(ROGUES_CHEST_OPEN), "the chest shows open");
  const looted = start + 6;
  while (clock < looted + 33) tick(f);
  assert.ok(shownIds(object).includes(ROGUES_CHEST_OPEN), "still open 33 ticks after the loot");
  tick(f);
  assert.ok(shownIds(object).includes(ROGUES_CHEST), `restocked 34 ticks after the loot (capture 462: 184 to 218): ${shownIds(object)}`);
});

// rsprox 462 (rev 233, world 367) ticks 184-185 and 463 ticks 20-21: on the loot tick every castle rogue
// (wilderness_rogue) within five tiles of the thief says the line and does nothing else; the next tick they face the
// thief. The plain rogues (526) and the castle rogues further off do not react.
test("the castle rogues near the thief shout as the chest is looted and come for them the next tick", async (t) => {
  const f = actor(t, { thieving: 99 });
  completeTier(f, "medium");
  t.mock.method(Math, "random", () => 0.001);
  const object = chestAt(t, ROGUES_CHEST);
  const said = [];
  const spawn = (name, x, y) => {
    const npc = new core.NPC(core.CacheDefinitions.getNpcId(name), new core.Location(x, y, 0));
    core.World.getNpcs().add(npc);
    t.after(() => core.World.getNpcs().remove(npc));
    const forceChat = npc.forceChat.bind(npc);
    npc.forceChat = (text) => { said.push({ clock, npc, text }); return forceChat(text); };
    return npc;
  };
  const near = spawn("wilderness_rogue", WILD[0] + 3, WILD[1] + 2);
  const far = spawn("wilderness_rogue", WILD[0] + 6, WILD[1]);
  const plain = spawn("rogue", WILD[0], WILD[1] + 1);
  await click(f, object, "Search for traps");
  ticks(f, 3);
  const start = textAt(f, "You search the chest for traps.");
  assert.ok(start !== undefined, `the search begins: ${JSON.stringify(f.messages)}`);
  while (clock < start + 6) tick(f);
  assert.equal(textAt(f, "You find some nature runes inside."), start + 6);
  assert.equal(said.length, 1, "one rogue shouts");
  assert.ok(said[0].npc === near, "the rogue within five tiles shouts");
  assert.deepEqual([said[0].clock, said[0].text], [start + 6, "Someone's stealing from us, get them!"]);
  assert.ok(near.getCombat().getTarget() === null, "on the loot tick the rogue only shouts");
  tick(f);
  assert.ok(near.getCombat().getTarget() === f.player, "the next tick the rogue comes for the thief");
  assert.ok(far.getCombat().getTarget() === null && plain.getCombat().getTarget() === null, "the others stay put");
  assert.equal(said.length, 1, "no second shout");
});

test("the Rogues' chest uses the Hard table once the Hard diary is done, and for Elite completers", async (t) => {
  for (const tiers of [["medium", "hard"], ["medium", "elite"]]) {
    const f = actor(t, { thieving: 99 });
    for (const tier of tiers) completeTier(f, tier);
    t.mock.method(Math, "random", () => 0.001);
    await click(f, chestAt(t, ROGUES_CHEST, [WILD[0] + 1, WILD[1] + tiers.length * 2]), "Search for traps");
    ticks(f, 14);
    assert.equal(count(f, I.NATURE_RUNE), 50, `the Hard table's first row with ${tiers}`);
    t.mock.restoreAll();
  }
});

test("the Rogues' chest gives nothing below 84 Thieving, without the Medium diary, or free-to-play", async (t) => {
  const low = actor(t, { thieving: 83 });
  completeTier(low, "medium");
  await click(low, chestAt(t, ROGUES_CHEST), "Search for traps");
  ticks(low, 14);
  assert.equal(count(low, I.NATURE_RUNE), 0);
  assert.equal(credited(low, ROGUES_TASK), false);

  const noDiary = actor(t, { thieving: 99 });
  t.mock.method(Math, "random", () => 0.001);
  await click(noDiary, chestAt(t, ROGUES_CHEST, [WILD[0] + 1, WILD[1] + 2]), "Search for traps");
  ticks(noDiary, 14);
  assert.equal(count(noDiary, I.NATURE_RUNE), 0, "since 28 January 2026 the Wiki needs the Medium diary for any loot");
  assert.equal(credited(noDiary, ROGUES_TASK), false);
  t.mock.restoreAll();

  const free = actor(t, { thieving: 99 });
  completeTier(free, "medium");
  t.mock.method(core.WorldDefinition, "isMembersWorld", () => false);
  await click(free, chestAt(t, ROGUES_CHEST, [WILD[0] + 1, WILD[1] + 4]), "Search for traps");
  ticks(free, 14);
  assert.equal(count(free, I.NATURE_RUNE), 0, "a free-to-play world has no Rogues' chest");
});

test("the Rogues' chest decides room before it rolls: one free slot starts nothing, two start it", async (t) => {
  const tight = actor(t, { thieving: 99 });
  completeTier(tight, "medium");
  fill(tight, 1);
  const object = chestAt(t, ROGUES_CHEST);
  const xp = tight.player.getSkillManager().getExperience(core.Skill.THIEVING);
  await click(tight, object, "Search for traps");
  ticks(tight, 14);
  assert.equal(textAt(tight, "You search the chest for traps."), undefined, "no sequence, so no free peek at the roll");
  assert.equal(tight.player.getSkillManager().getExperience(core.Skill.THIEVING), xp, "and no experience");
  assert.ok(shownIds(object).includes(ROGUES_CHEST), "the chest stays closed");

  const roomy = actor(t, { thieving: 99 });
  completeTier(roomy, "medium");
  fill(roomy, 2);
  t.mock.method(Math, "random", () => 0.001);
  await click(roomy, chestAt(t, ROGUES_CHEST, [WILD[0] + 1, WILD[1] + 2]), "Search for traps");
  ticks(roomy, 14);
  assert.equal(count(roomy, I.NATURE_RUNE), 40);
});

test("the Rogues' chest gives nothing when the room goes during the search, or the player walks off or dies", async (t) => {
  const cases = {
    "the inventory fills": (f) => fill(f, 0),
    "the player walks off": (f) => f.player.setLocation(new core.Location(WILD[0] - 3, WILD[1], 0)),
    "the player dies": (f) => f.player.setHitpoints(0),
  };
  let row = 0;
  for (const [label, interrupt] of Object.entries(cases)) {
    const f = actor(t, { thieving: 99 });
    completeTier(f, "medium");
    t.mock.method(Math, "random", () => 0.001);
    const object = chestAt(t, ROGUES_CHEST, [WILD[0] + 1, WILD[1] + 2 * (++row)]);
    f.player.setLocation(new core.Location(WILD[0], WILD[1] + 2 * row, 0));
    const xp = f.player.getSkillManager().getExperience(core.Skill.THIEVING);
    await click(f, object, "Search for traps");
    ticks(f, 2);
    interrupt(f);
    ticks(f, 14);
    assert.equal(count(f, I.NATURE_RUNE), 0, `nothing when ${label}`);
    assert.equal(f.player.getSkillManager().getExperience(core.Skill.THIEVING), xp, `no experience when ${label}`);
    assert.equal(credited(f, ROGUES_TASK), false, `no credit when ${label}`);
    assert.ok(shownIds(object).includes(ROGUES_CHEST), `the chest stays closed when ${label}`);
    t.mock.restoreAll();
  }
});

test("two players searching the same chest: the first to finish takes it, the second gets nothing", async (t) => {
  const first = actor(t, { thieving: 99 });
  const second = actor(t, { thieving: 99, at: [WILD[0] + 1, WILD[1] + 1] });
  completeTier(first, "medium");
  completeTier(second, "medium");
  t.mock.method(Math, "random", () => 0.001);
  const object = chestAt(t, ROGUES_CHEST, [WILD[0], WILD[1] + 1]);
  second.player.setLocation(new core.Location(WILD[0] + 1, WILD[1] + 1, 0));
  first.player.setLocation(new core.Location(WILD[0] - 1, WILD[1] + 1, 0));
  await click(first, object, "Search for traps");
  await click(second, object, "Search for traps");
  ticks(first, 14);
  assert.equal(count(first, I.NATURE_RUNE) + count(second, I.NATURE_RUNE), 40, "one player's loot, not two");
});

test("the plain Open option springs the trap: its message, animation, sound and a hit of 16 to 43", async (t) => {
  const f = actor(t, { thieving: 99 });
  const damage = [];
  const queue = f.player.getCombat().getHitQueue();
  const add = queue.addPendingDamage.bind(queue);
  queue.addPendingDamage = (hits) => { damage.push(...hits.map((hit) => hit.getDamage())); return add(hits); };
  const object = chestAt(t, ROGUES_CHEST);
  await click(f, object, "Open");
  ticks(f, 3);
  const at = textAt(f, "You have activated a trap on the chest.");
  assert.ok(at !== undefined, "the trap message");
  assert.deepEqual(f.animations.map(([n, id]) => [n - at, id]), [[0, 537]]);
  assert.deepEqual(f.sounds.map(([n, id, delay]) => [n - at, id, delay]), [[0, 2400, 0], [1, 518, 20]]);
  assert.equal(damage.length, 1);
  assert.ok(damage[0] >= 16 && damage[0] <= 43, `a hit of ${damage[0]}`);
  assert.equal(count(f, I.NATURE_RUNE), 0, "Open gives no loot");
  assert.ok(shownIds(object).includes(ROGUES_CHEST), "and the chest stays closed");
});

test("the Rogues' chest table is the Wiki's: 66 parts, the cut dragonstone, two diamond rows", () => {
  const Chests = require("../plugins/items/WildernessChests.plugin")._test;
  const table = Chests.roguesTable();
  assert.equal(table.reduce((sum, row) => sum + row[3], 0), 66, "rarities are out of 66");
  assert.equal(table.length, 18);
  assert.deepEqual(table.find((row) => row[0] === I.COINS).slice(1, 4), [4500, 5625, 6]);
  // The Wiki's row is "Dragonstone (noted)", worth 6,000 to alch: the cut gem, not the uncut one.
  const stone = table.find((row) => row[4] === "dragonstones");
  assert.equal(stone[0], noted(I.DRAGONSTONE));
  assert.notEqual(stone[0], noted(I.UNCUT_DRAGONSTONE));
  assert.equal(table.filter((row) => row[0] === noted(I.UNCUT_DIAMOND)).length, 2);
});

// Temple of Ikov: actual cache producers and decoded inputs, with supplied starts.
// Wiki quest oldid15363124 permits 1..5 arrows and consecutive same-chest stock.
// The older chest page's all-six-open advice differs; this tests the quest procedure.
// Logout events and area-exit relocation below are explicit lifecycle fixtures,
// not authenticated relog, natural dungeon traversal or OSRS stock-reset evidence.
const IKOV_CHESTS = [[2710, 9850], [2719, 9838], [2729, 9850], [2747, 9848], [2738, 9835], [2745, 9821]];
const ikovAt = object => [object.getLocation().getX(), object.getLocation().getY(), object.getLocation().getZ()];
const ikovItems = player => structuredClone([player.getInventory(), player.getEquipment()].map(container =>
  container.getItems().map(item => ({ id: item.getId(), amount: item.getAmount(), meta: item.getMeta() }))));
let ikovSerial = 0, ikovSetupDone = false, ikovSubmit, ikovWarn, ikovError, ikovLog;
const ikovTasks = new Set(), ikovErrors = [];
function ikovSetup() {
  if (ikovSetupDone) return;
  ikovSetupDone = true;
  ikovWarn = console.warn; ikovError = console.error; ikovLog = console.log;
  console.warn = (...args) => {
    if (/\[plugins\].*hook.*(?:threw|failed)/.test(args.map(String).join(' '))) ikovErrors.push(args.map(String).join(' '));
    ikovWarn(...args);
  };
  console.error = (...args) => { ikovErrors.push(args.map(String).join(' ')); ikovError(...args); };
  console.log = (...args) => {
    if (args.some(value => value instanceof Error)) ikovErrors.push(args.map(String).join(' '));
    ikovLog(...args);
  };
  const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
  new NpcDefinitionLoader().load();
  ikovSubmit = core.TaskManager.submit;
  core.TaskManager.submit = function(task, ...args) { ikovTasks.add(task); return ikovSubmit.call(this, task, ...args); };
  for (const tile of IKOV_CHESTS) core.RegionManager.loadMapFiles(...tile);
}
after(() => {
  if (!ikovSetupDone) return;
  try {
    for (const task of ikovTasks) if (task.isRunning()) task.stop();
    assert.deepEqual(ikovErrors, [], 'no swallowed Ikov plugin/engine errors');
  } finally {
    console.warn = ikovWarn; console.error = ikovError; console.log = ikovLog;
    core.TaskManager.submit = ikovSubmit;
  }
});
function ikovFixture(t) {
  ikovSetup();
  let worldTurn = 0;
  // Only a Doors walkOver crossing (the trap-lever door) may hold movement:ignore-clipping, and only that opener.
  let walkingOver = null;
  const fixtures = new Map(), tuples = new Map(), events = [];
  const regionChange = core.ObjectManager.onRegionChange;
  t.mock.method(core.ObjectManager, 'onRegionChange', function(...args) {
    // Capture actual PlayerSession scene tuples; replay never fabricates a base.
    tuples.set(args[0], args);
    return Reflect.apply(regionChange, this, args);
  });
  const emit = PM.emitObjectInteraction;
  t.mock.method(PM, 'emitObjectInteraction', function(event) {
    const result = Reflect.apply(emit, this, [event]);
    if (fixtures.has(event.player)) { event.turn = worldTurn; events.push(event); }
    return result;
  });
  function turns(n = 1) {
    for (let turn = 0; turn < n; turn++) {
      worldTurn++;
      core.World.process();
      for (const { player } of fixtures.values()) {
        assert.equal(player.isRegistered(), true); assert.ok(player.getHitpoints() > 0);
        if (player !== walkingOver) assert.equal(player.hasFlag('movement:ignore-clipping'), false);
        assert.equal(player.getPrivateArea(), null, 'ordinary shared dungeon, not a private-instance claim');
      }
    }
  }
  const base = index => {
    const [x, y] = IKOV_CHESTS[index];
    const object = core.MapObjects.get(103, new core.Location(x, y, 0), null);
    assert.ok(object, `actual closed cache chest103@${x},${y}`);
    assert.equal(object.getOwner(), null);
    assert.deepEqual(core.ObjectDefinition.forId(103).getInteractions().filter(Boolean), ['Open']);
    return object;
  };
  const opened = (f, index) => core.ObjectManager.objectsAt(base(index).getLocation())
    .find(object => object.getId() === 104 && object.getOwner() === f.player);
  function replay(f) {
    const tuple = tuples.get(f.player);
    assert.ok(tuple && tuple[0] === f.player, 'actual PlayerSession region tuple captured');
    const items = ikovItems(f.player), count = events.length, feedback = ikovFeedback(f);
    f.shown.length = 0; f.removed.length = 0;
    Reflect.apply(regionChange, core.ObjectManager, tuple);
    assert.deepEqual(ikovItems(f.player), items); assert.equal(events.length, count, 'scene replay performs no chest operation');
    assert.deepEqual(ikovFeedback(f), feedback, 'replay emits no loot feedback');
    assert.ok(f.shown.every(object => !object.getOwner() || object.getOwner() === f.player), 'no foreign owner loc replay');
  }
  function actor(index = 0, initialObject = null, startOnTrapLever = false, initial = {}) {
    const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true,
      close() {}, onData() {}, onError() {}, onClose() {} };
    const session = new PlayerSession(channel), player = new Player(session), connection = new ClientConnection(channel);
    connection.player = player; session.setPlayer(player); session.setTurnPacketProcessor(() => connection.processTurnPackets());
    player.setUsername(`ikovchest${++ikovSerial}`); player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
    player.setAttribute('bot-skip-persistence', true);
    const f = { player, connection, shown: [], removed: [], shownAt: [], removedAt: [], boxes: [], boxItems: [], strings: [], sounds: [], effects: [], typed: [], plain: [], overhead: [], animations: [] };
    fixtures.set(player, f);
    const forceChat = player.forceChat.bind(player), performAnimation = player.performAnimation.bind(player);
    player.forceChat = text => { f.overhead.push({ text, turn: worldTurn }); return forceChat(text); };
    player.performAnimation = animation => { f.animations.push({ id: animation.getId(), turn: worldTurn }); return performAnimation(animation); };
    const sender = player.getPacketSender(), sendObject = sender.sendObject.bind(sender), sendRemoval = sender.sendObjectRemoval.bind(sender);
    sender.sendObject = object => { f.shown.push(object); f.shownAt.push({ object, turn: worldTurn }); return sendObject(object); };
    sender.sendObjectRemoval = object => { f.removed.push(object); f.removedAt.push({ object, turn: worldTurn }); return sendRemoval(object); };
    for (const [method, rows] of [['sendChatboxInterface', f.boxes], ['sendItemOnInterfaces', f.boxItems],
      ['sendString', f.strings], ['sendSound', f.sounds], ['sendSoundEffect', f.effects], ['sendTypedMessage', f.typed], ['sendMessage', f.plain]]) {
      const original = sender[method].bind(sender);
      sender[method] = (...args) => { rows.push({ args, turn: worldTurn }); return original(...args); };
    }
    assert.equal(core.World.getPlayers().add(player), true);
    const ClimbLinks = require('../plugins/objects/ClimbLinks');
    const object = initialObject ?? base(index), at = object.getLocation();
    let stand;
    if (initial.stand) {
      // Supplied, independently cache-checked bridge bank. Never used after input.
      stand = initial.stand.clone();
      assert.equal(core.RegionManager.blocked(stand, null), false, 'initial bank is unblocked');
    } else if (startOnTrapLever) {
      // Explicit initial fixture for real91 only: type4 reaches from its own
      // footprint. This is not a general fallback or an operation-time rescue.
      assert.ok(initialObject);
      assert.deepEqual([object.getId(), at.getX(), at.getY(), at.getZ(), object.getType(), object.getFace()],
        [91, 2665, 9855, 0, 4, 1]);
      assert.equal(object.getOwner(), null); assert.equal(object.getPrivateArea(), null);
      assert.equal(core.MapObjects.getPrivateArea(player, 91, at), object);
      const def = object.getDefinition();
      assert.equal(def.getSizeX(), 1); assert.equal(def.getSizeY(), 1);
      stand = at.clone();
      assert.equal(core.RegionManager.blocked(stand, null), false, 'supplied own-tile start is unblocked');
      const standIn = { getLocation: () => stand, getSize: () => 1, getPrivateArea: () => null };
      assert.equal(core.PathFinder.reachedObject(standIn, at.getX(), at.getY(), def.getSizeX(), def.getSizeY(),
        object.getFace(), object.getType(), def.getBlockingMask()), true, 'actual engine reaches91 from this footprint');
    } else {
      stand = ClimbLinks.landingTile(object, { x: at.getX(), y: at.getY() - 1 }, null);
      assert.ok(stand, 'cache geometry supplies initial adjacent stand');
    }
    player.moveTo(stand); // disclosed initial fixture only; operations never relocate to rescue a route
    const quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(q => q.key === 'temple_of_ikov');
    assert.ok(quest); quest.setStage(player, 10);
    if (initial.hitpoints != null) {
      player.getSkillManager().setMaxLevel(core.Skill.HITPOINTS, initial.hitpoints);
      player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, initial.hitpoints, false);
      player.setHitpoints(initial.hitpoints);
    }
    turns(4);
    assert.equal(player.isNeedsPlacement(), false);
    assert.equal(player.getArea()?.constructor.name, 'TempleOfIkovIceChests', 'real registered chest lifecycle area selected');
    assert.ok(tuples.has(player));
    t.after(() => {
      PM.emitPlayerLogout({ player, username: player.getUsername() });
      assert.ok([...ikovTasks].filter(task => task.key instanceof core.GameObject && task.key.getId() === 104 && task.key.getOwner() === player).every(task => !task.isRunning()), 'fixture logout stops all its chest timers');
      assert.ok(!core.ObjectManager.objectsAt(new core.Location(2671, 9804, 0)).some(object => object.getOwner() === player && [87, 88].includes(object.getId())), 'fixture logout removes its bracket overlay');
      assert.ok([...ikovTasks].filter(task => task.key?.player === player && task.key?.object?.getId?.() === 91)
        .every(task => !task.isRunning()), 'fixture logout stops every exact owner trap task');
      player.closeInterruptibleInterfaces(); player.getMovementQueue().reset(); player.getMovementQueue().walkToReset();
      const index = player.getIndex();
      core.TaskManager.cancelTasks(player); core.TaskManager.cancelTasks(index);
      core.World.getPlayers().remove(player); fixtures.delete(player);
      assert.equal(player.isRegistered(), false);
      assert.equal(core.TaskManager.hasActiveTask(player), false); assert.equal(core.TaskManager.hasActiveTask(index), false);
    });
    return f;
  }
  async function operate(f, object, option, handled = true, settle = true) {
    const actions = [...(core.CacheDefinitions.getObject(object.getId()).actions ?? [])], clickType = actions.indexOf(option) + 1;
    assert.ok(clickType > 0, `real cache ${object.getId()} option ${option}: ${JSON.stringify(actions)}`);
    const before = events.length, start = ikovAt(f.player), area = f.player.getArea(), items = ikovItems(f.player), trace = [];
    const at = object.getLocation();
    await f.connection.dispatch([{ type: 'object_option', id: object.getId(), x: at.getX(), y: at.getY(), clickType }]);
    for (let turn = 1; turn <= (handled ? 64 : 8); turn++) {
      turns();
      assert.equal(f.player.isNeedsPlacement(), false); assert.equal(f.player.getArea(), area);
      assert.equal(f.player.getLocation().getZ(), start[2]);
      if (!events.slice(before).some(event => event.player === f.player && event.object === object && event.handled === true)) {
        assert.deepEqual(ikovItems(f.player), items, 'walking to the operation grants or consumes no held items');
      }
      trace.push(ikovAt(f.player));
      if (events.slice(before).some(event => event.player === f.player && event.object === object && event.clickType === clickType && event.handled === true)) break;
    }
    const actual = events.slice(before).filter(event => event.player === f.player && event.object === object && event.clickType === clickType);
    if (handled) assert.ok(actual.some(event => event.handled === true && event.definition?.id === object.getId()), 'same real object handled after decoded input');
    else assert.equal(actual.length, 0, 'foreign owner loc is rejected before plugin dispatch');
    // A closed chest opens a tick after its Open is handled (rsprox_transcripts/242/912156.txt 796-797).
    if (handled && settle && option === 'Open' && object.getId() === 103) turns();
    console.log('IKOV_CHEST_OPERATION', JSON.stringify({ username: f.player.getUsername(), object: object.getId(), at: ikovAt(object), option,
      start, end: ikovAt(f.player), turns: trace.length, trace, positiveDisplacement: trace.some(tile => tile.some((v, i) => v !== start[i])), handled }));
  }
  function shared(index, original, blocked) {
    assert.equal(base(index), original, 'shared cache producer never replaced or deregistered');
    assert.equal(core.RegionManager.blocked(original.getLocation(), null), blocked, 'shared clipping conserved');
    assert.ok(!core.World.getRemovedObjects().includes(original), 'shared base never enters removal replay');
  }
  function timer(object) {
    const tasks = [...ikovTasks].filter(task => task.key === object);
    assert.equal(tasks.length, 1, 'one actual scheduler task keyed to this opened object');
    return tasks[0];
  }
  return { actor, base, opened, operate, replay, turns, shared, timer, events, now: () => worldTurn,
    walkOver: player => { walkingOver = player; } };
}

// The user's rev 243 capture TempleOfIkov: "some ice arrows" for several, "an ice arrow" for one (tick 1012).
const IKOV_FOUND = ['You found some ice arrows!', 'You found an ice arrow!'];
function ikovFeedback(f) {
  const found = text => IKOV_FOUND.includes(text);
  return {
    boxes: f.boxes.filter(row => row.args[0] === 193).length,
    items: f.boxItems.filter(row => row.args[0] === ((193 << 16) | 1) && row.args[1] === I.ICE_ARROWS).length,
    text: f.strings.filter(row => found(row.args[0]) && row.args[1] === ((193 << 16) | 2)).length,
    mesbox: f.typed.filter(row => row.args[0] === core.ChatType.MESBOX && found(row.args[1])).length,
    extraPlain: f.plain.filter(row => found(row.args[0])).length
      + f.typed.filter(row => row.args[0] !== core.ChatType.MESBOX && found(row.args[1])).length,
    sound: f.sounds.filter(row => row.args[0] === 1628).length,
  };
}
function ikovFeedbackCount(f, count) {
  assert.deepEqual(ikovFeedback(f), { boxes: count, items: count, text: count, mesbox: count, extraPlain: 0, sound: count },
    'one real OBJECTBOX193/item/text/MESBOX and found-arrow sound per successful loot, no duplicate plain message');
}

test('Ikov real six cache chests support unforced stock search, owner isolation, replay and Shut restoration', async t => {
  const h = ikovFixture(t), a = h.actor(), b = h.actor();
  const originals = IKOV_CHESTS.map((_, index) => h.base(index));
  assert.equal(new Set(originals).size, 6);
  const actual = [...core.MapObjects.mapObjects.values()].flat().filter(object => object.getId() === 103
    && object.getLocation().getZ() === 0 && object.getLocation().getX() >= 2700 && object.getLocation().getX() <= 2753
    && object.getLocation().getY() >= 9815 && object.getLocation().getY() <= 9855);
  assert.deepEqual(actual.map(object => ikovAt(object)).sort(), IKOV_CHESTS.map(([x, y]) => [x, y, 0]).sort(), 'complete six actual cache producers in chest-room bounds');
  const original = originals[0], blocked = core.RegionManager.blocked(original.getLocation(), null);
  await h.operate(a, original, 'Open');
  const own = h.opened(a, 0); assert.ok(own); assert.equal(h.opened(b, 0), undefined);
  assert.equal(core.MapObjects.getPrivateArea(a.player, 104, own.getLocation()), own);
  const bItems = ikovItems(b.player);
  await h.operate(b, own, 'Search', false); assert.deepEqual(ikovItems(b.player), bItems); ikovFeedbackCount(b, 0);
  await h.operate(a, original, 'Open'); assert.equal(h.opened(a, 0), own, 'stale base Open does not reset stock or duplicate overlay');
  h.replay(a); assert.ok(a.shown.includes(own)); assert.ok(a.removed.includes(original));
  h.replay(b); assert.ok(!b.shown.includes(own)); assert.ok(!b.removed.includes(original));
  await h.operate(b, original, 'Open'); const other = h.opened(b, 0); assert.ok(other); assert.notEqual(other, own);
  h.replay(a); assert.ok(!a.shown.includes(other));
  // One ordinary unforced search per real chest, stopping at the single selected stock.
  for (let index = 0; index < 6 && a.player.getInventory().getAmount(I.ICE_ARROWS) === 0; index++) {
    if (!h.opened(a, index)) await h.operate(a, originals[index], 'Open');
    await h.operate(a, h.opened(a, index), 'Search');
    ikovFeedbackCount(a, a.player.getInventory().getAmount(I.ICE_ARROWS) > 0 ? 1 : 0);
  }
  const amount = a.player.getInventory().getAmount(I.ICE_ARROWS);
  assert.ok(amount >= 1 && amount <= 5, 'ordinary stock, not an injected arrow reward');
  assert.equal(b.player.getInventory().getAmount(I.ICE_ARROWS), 0);
  a.shown.length = 0;
  await h.operate(a, own, 'Shut'); assert.equal(h.opened(a, 0), undefined); assert.ok(a.shown.includes(original));
  h.replay(a); assert.ok(!a.shown.includes(own)); assert.ok(!a.removed.includes(original));
  assert.equal(h.opened(b, 0), other); h.shared(0, original, blocked);
});

// rsprox_transcripts/242/912156.txt: Open on chest 103 at 2710,9850 (oploc1 tick 795, already adjacent): tick 796
// human_openchest (536) and chest_open (52), tick 797 the open loc 104. Walking first (2719,9838, ticks 826-829) keeps the
// same animation-then-open tick.
test('Ikov Open plays the open-chest animation and sound, and the open chest appears a tick later', async t => {
  const h = ikovFixture(t), f = h.actor(), base = h.base(0);
  await h.operate(f, base, 'Open', true, false);
  const handled = h.events.filter(event => event.player === f.player && event.object === base && event.handled === true).at(-1).turn;
  assert.deepEqual(f.animations.filter(row => row.id === 536).map(row => row.turn), [handled], 'human_openchest on the handled turn');
  assert.deepEqual(f.sounds.filter(row => row.args[0] === 52).map(row => row.turn), [handled], 'chest_open on the handled turn');
  assert.equal(h.opened(f, 0), undefined, 'still closed on the handled turn');
  await h.operate(f, base, 'Open', true, false);
  assert.equal(f.animations.filter(row => row.id === 536).length, 1, 'a second Open does not replay the animation');
  const own = h.opened(f, 0) ?? (h.turns(), h.opened(f, 0));
  assert.ok(own, 'the open loc');
  assert.equal(f.shownAt.find(row => row.object === own).turn, handled + 1, 'shown one turn after the handled turn');
  assert.equal(h.timer(own).isRunning(), true);
});

test('Ikov logout while a chest is opening leaves it closed', async t => {
  const h = ikovFixture(t), f = h.actor(), base = h.base(0);
  await h.operate(f, base, 'Open', true, false);
  PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  h.turns(2);
  assert.equal(h.opened(f, 0), undefined);
  assert.ok(!core.ObjectManager.objectsAt(base.getLocation()).some(object => object.getOwner() === f.player));
});

test('Ikov capacity refusal remembers sampled quantity across Shut and rerolls only after successful loot including same-chest reselection', async t => {
  const h = ikovFixture(t), f = h.actor(), limit = 2147483647;
  let selections = 0, samples = 0;
  const random = core.Misc.random;
  t.mock.method(core.Misc, 'random', function(min, max, ...args) {
    if (min === 0 && max === 5) { selections++; return 0; }
    if (min === 1 && max === 5) return ++samples === 1 ? 5 : 3;
    return Reflect.apply(random, this, [min, max, ...args]);
  });
  f.player.getInventory().adds(I.ICE_ARROWS, limit - 2); // explicit capacity/state fixture, no natural stock claim
  const before = ikovItems(f.player), base = h.base(0);
  await h.operate(f, base, 'Open'); await h.operate(f, h.opened(f, 0), 'Search');
  assert.deepEqual(ikovItems(f.player), before); assert.equal(selections, 1); assert.equal(samples, 1); ikovFeedbackCount(f, 0);
  h.replay(f); assert.equal(selections, 1); assert.equal(samples, 1);
  await h.operate(f, h.opened(f, 0), 'Shut'); await h.operate(f, base, 'Open');
  await h.operate(f, h.opened(f, 0), 'Search');
  assert.deepEqual(ikovItems(f.player), before); assert.equal(selections, 1); assert.equal(samples, 1); ikovFeedbackCount(f, 0);
  await h.operate(f, h.base(1), 'Open'); await h.operate(f, h.opened(f, 1), 'Search');
  assert.deepEqual(ikovItems(f.player), before); ikovFeedbackCount(f, 0);
  assert.equal(selections, 1); assert.equal(samples, 1, 'controlled wrong stock changes neither stored sample nor selection');
  await h.operate(f, h.opened(f, 1), 'Shut');
  f.player.getInventory().deleteNumber(I.ICE_ARROWS, 10);
  await h.operate(f, h.opened(f, 0), 'Search');
  assert.equal(f.player.getInventory().getAmount(I.ICE_ARROWS), limit - 7); assert.equal(samples, 1); assert.equal(selections, 2); ikovFeedbackCount(f, 1);
  await h.operate(f, h.opened(f, 0), 'Search');
  assert.equal(f.player.getInventory().getAmount(I.ICE_ARROWS), limit - 4); assert.equal(samples, 2); assert.equal(selections, 3); ikovFeedbackCount(f, 2);
});

test('Ikov explicit logout hook cleans only its owner and restores closed visibility before the next ordinary Open', async t => {
  const h = ikovFixture(t), a = h.actor(), b = h.actor(), base = h.base(0);
  await h.operate(a, base, 'Open'); await h.operate(b, base, 'Open');
  const own = h.opened(a, 0), other = h.opened(b, 0), items = ikovItems(a.player);
  a.shown.length = 0;
  PM.emitPlayerLogout({ player: a.player, username: a.player.getUsername() }); // explicit hook fixture, actor remains registered
  assert.equal(h.opened(a, 0), undefined); assert.equal(h.opened(b, 0), other); assert.ok(a.shown.includes(base));
  assert.equal(h.timer(own).isRunning(), false); assert.equal(h.timer(other).isRunning(), true);
  assert.equal(core.MapObjects.getPrivateArea(a.player, 104, base.getLocation()), null);
  assert.deepEqual(ikovItems(a.player), items);
  h.replay(a); assert.ok(!a.shown.includes(own)); assert.ok(!a.removed.includes(base));
  h.replay(b); assert.ok(b.shown.includes(other));
  PM.emitPlayerLogout({ player: a.player, username: a.player.getUsername() }); // idempotent
  await h.operate(a, base, 'Open'); assert.ok(h.opened(a, 0)); assert.notEqual(h.opened(a, 0), own);
  assert.equal(h.timer(own).isRunning(), false); assert.equal(h.timer(h.opened(a, 0)).isRunning(), true);
  await h.operate(a, h.opened(a, 0), 'Search');
  const amount = a.player.getInventory().getAmount(I.ICE_ARROWS); assert.ok(amount >= 0 && amount <= 5);
});

test('Ikov actual AreaManager leave cleans its owner overlays and return replay allows a new ordinary Open', async t => {
  const h = ikovFixture(t), a = h.actor(), b = h.actor(), base = h.base(0);
  await h.operate(a, base, 'Open'); await h.operate(b, base, 'Open');
  const own = h.opened(a, 0), other = h.opened(b, 0), start = a.player.getLocation().clone(), area = a.player.getArea(), items = ikovItems(a.player);
  // Explicit lifecycle relocations, never fallback placement for a failed operation/route.
  a.player.moveTo(new core.Location(2649, 9805, 0)); h.turns(4);
  assert.equal(a.player.getArea(), area, 'staying elsewhere inside dungeon does not clear stock');
  assert.equal(h.opened(a, 0), own);
  a.player.moveTo(new core.Location(2664, 3420, 0)); h.turns(4);
  assert.notEqual(a.player.getArea(), area); assert.equal(h.opened(a, 0), undefined); assert.equal(h.opened(b, 0), other);
  assert.equal(h.timer(own).isRunning(), false); assert.equal(h.timer(other).isRunning(), true);
  assert.deepEqual(ikovItems(a.player), items);
  a.player.moveTo(start); h.turns(4);
  assert.equal(a.player.getArea(), area); assert.equal(a.player.isNeedsPlacement(), false);
  h.replay(a); assert.ok(!a.shown.includes(own)); assert.ok(!a.removed.includes(base));
  h.replay(b); assert.ok(b.shown.includes(other));
  await h.operate(a, base, 'Open'); assert.ok(h.opened(a, 0)); assert.notEqual(h.opened(a, 0), own);
  assert.equal(h.timer(own).isRunning(), false); assert.equal(h.timer(h.opened(a, 0)).isRunning(), true);
  await h.operate(a, h.opened(a, 0), 'Search');
  const amount = a.player.getInventory().getAmount(I.ICE_ARROWS); assert.ok(amount >= 0 && amount <= 5);
});

test('Ikov owner overlay closes on its 300th actual World turn and keeps the selected sampled stock', async t => {
  const h = ikovFixture(t), a = h.actor(), b = h.actor(), base = h.base(0), limit = 2147483647;
  let selections = 0, samples = 0;
  const random = core.Misc.random;
  t.mock.method(core.Misc, 'random', function(min, max, ...args) {
    if (min === 0 && max === 5) { selections++; return 0; }
    if (min === 1 && max === 5) { samples++; return 5; }
    return Reflect.apply(random, this, [min, max, ...args]);
  });
  a.player.getInventory().adds(I.ICE_ARROWS, limit - 2); // explicit capacity fixture
  const items = ikovItems(a.player), blocked = core.RegionManager.blocked(base.getLocation(), null);
  await h.operate(a, base, 'Open'); const own = h.opened(a, 0), timer = h.timer(own);
  const openedTurn = a.shownAt.find(row => row.object === own).turn;
  await h.operate(a, own, 'Search'); ikovFeedbackCount(a, 0);
  await h.operate(b, base, 'Open'); const other = h.opened(b, 0);
  assert.equal(selections, 2); assert.equal(samples, 1);
  assert.ok(h.now() < openedTurn + 299);
  h.turns(openedTurn + 299 - h.now());
  assert.equal(h.opened(a, 0), own); assert.equal(timer.isRunning(), true);
  assert.deepEqual(ikovItems(a.player), items); ikovFeedbackCount(a, 0);
  h.turns();
  assert.equal(h.opened(a, 0), undefined); assert.equal(timer.isRunning(), false);
  const closedTurn = a.shownAt.find(row => row.object === base && row.turn > openedTurn).turn;
  assert.equal(closedTurn - openedTurn, 300, 'measured scheduler expiry, not just the authored delay constant');
  assert.equal(h.opened(b, 0), other, 'later owner overlay is unchanged at this owner deadline');
  assert.equal(h.timer(other).isRunning(), true);
  assert.deepEqual(ikovItems(a.player), items); ikovFeedbackCount(a, 0);
  assert.equal(selections, 2); assert.equal(samples, 1, 'timeout neither reselects nor resamples');
  h.replay(a); assert.ok(!a.shown.includes(own)); assert.ok(!a.removed.includes(base)); h.shared(0, base, blocked);
  await h.operate(a, base, 'Open'); await h.operate(a, h.opened(a, 0), 'Search');
  assert.deepEqual(ikovItems(a.player), items); ikovFeedbackCount(a, 0);
  assert.equal(selections, 2); assert.equal(samples, 1);
  a.player.getInventory().deleteNumber(I.ICE_ARROWS, 10);
  await h.operate(a, h.opened(a, 0), 'Search');
  assert.equal(a.player.getInventory().getAmount(I.ICE_ARROWS), limit - 7);
  assert.equal(selections, 3); assert.equal(samples, 1); ikovFeedbackCount(a, 1);
  console.log('IKOV_CHEST_CLOSE_TIMING', JSON.stringify({ kind: 'capacity-timeout', openedTurn, closedTurn,
    elapsedTurns: closedTurn - openedTurn, sampleCallsAfterSuccess: samples, selectionsAfterSuccess: selections }));
});

test('Ikov Shut cancels only its overlay timer and a reopened chest survives the old deadline', async t => {
  const h = ikovFixture(t), f = h.actor(), base = h.base(0);
  let unrelatedCompleted = false;
  const unrelated = new core.CountdownTask(f.player, 900, () => { unrelatedCompleted = true; });
  core.TaskManager.submit(unrelated); t.after(() => unrelated.stop());
  await h.operate(f, base, 'Open'); const old = h.opened(f, 0), oldTimer = h.timer(old);
  const oldOpenedTurn = f.shownAt.find(row => row.object === old).turn;
  h.turns(100); await h.operate(f, old, 'Shut');
  assert.equal(oldTimer.isRunning(), false); assert.equal(unrelated.isRunning(), true);
  await h.operate(f, base, 'Open'); const replacement = h.opened(f, 0), newTimer = h.timer(replacement);
  assert.notEqual(replacement, old);
  const reopenedTurn = f.shownAt.find(row => row.object === replacement).turn;
  h.turns(oldOpenedTurn + 300 - h.now());
  assert.equal(h.opened(f, 0), replacement); assert.equal(newTimer.isRunning(), true);
  assert.ok(!f.shownAt.some(row => row.object === base && row.turn > reopenedTurn), 'old deadline never closes the replacement');
  h.turns(reopenedTurn + 299 - h.now()); assert.equal(h.opened(f, 0), replacement);
  h.turns(); assert.equal(h.opened(f, 0), undefined); assert.equal(newTimer.isRunning(), false);
  const closedTurn = f.shownAt.find(row => row.object === base && row.turn > reopenedTurn).turn;
  assert.equal(closedTurn - reopenedTurn, 300);
  assert.equal(unrelated.isRunning(), true); assert.equal(unrelatedCompleted, false);
  ikovFeedbackCount(f, 0); h.replay(f); assert.ok(!f.shown.includes(replacement)); assert.ok(!f.removed.includes(base));
  console.log('IKOV_CHEST_CLOSE_TIMING', JSON.stringify({ kind: 'shut-reopen', oldOpenedTurn, oldDeadlineTurn: oldOpenedTurn + 300,
    reopenedTurn, closedTurn, replacementElapsedTurns: closedTurn - reopenedTurn, oldTimerStopped: !oldTimer.isRunning(),
    unrelatedTimerStillRunning: unrelated.isRunning() }));
});

// Wiki Temple of Ikov oldid15363124: fit the recovered lever, then Pull to unlock
// the southern gate. Leaving before Pull loses the fitted lever. These tests use
// supplied stage10/items/starts and explicit lifecycle exits; no natural bridge,
// authenticated relog, recorded feedback or per-owner walking isolation claim.
const IKOV_BRACKET = [2671, 9804];
const IKOV_UNLOCK = 'temple-of-ikov:ice-gate-unlocked';
function ikovLeverFixture(t) {
  const h = ikovFixture(t);
  const base = core.MapObjects.get(86, new core.Location(...IKOV_BRACKET, 0), null);
  assert.ok(base, 'actual cache bracket86');
  assert.equal(base.getType(), 7); assert.equal(base.getFace(), 1);
  assert.equal(core.CacheDefinitions.getObject(86).name, 'Lever bracket');
  assert.deepEqual(core.CacheDefinitions.getObject(87).actions.filter(Boolean), ['Pull']);
  assert.equal(core.CacheDefinitions.getObject(88).actions.filter(Boolean).length, 0);
  const overlay = f => core.ObjectManager.objectsAt(base.getLocation()).find(o =>
    o.getOwner() === f.player && (o.getId() === 87 || o.getId() === 88));
  const actor = () => h.actor(0, base);
  const fitBoxes = new Map();
  async function use(f, itemId = I.LEVER, target = base) {
    const start = ikovAt(f.player), before = ikovItems(f.player), events = [], trace = [];
    const emit = PM.emitItemOnObject;
    const capture = t.mock.method(PM, 'emitItemOnObject', function(event) {
      const result = Reflect.apply(emit, this, [event]); events.push(event); return result;
    });
    try {
      await f.connection.dispatch([{ type: 'item_on_object', widgetId: core.Inventory.INTERFACE_ID,
        objectId: target.getId(), x: target.getLocation().getX(), y: target.getLocation().getY(), itemId,
        slot: f.player.getInventory().getSlotForItemId(itemId) }]);
      for (let turn = 0; turn < 32; turn++) {
        h.turns(); trace.push(ikovAt(f.player));
        if (events.some(e => e.player === f.player)) break;
        assert.deepEqual(ikovItems(f.player), before, 'approach consumes nothing');
      }
      assert.ok(events.some(e => e.player === f.player && e.object === target && e.itemId === itemId),
        'validated decoded item-on-object reaches actual shared bracket');
      console.log('IKOV_LEVER_USE', JSON.stringify({ itemId, start, end: ikovAt(f.player), trace,
        handled: events.at(-1).handled }));
      // The user's rev 243 capture ticks 708-711: the box first; the lever goes in as it is continued.
      const fitBox = f.strings.filter(row => row.args[0] === 'You fit the lever into the bracket.'
        && row.args[1] === ((229 << 16) | 3)).length;
      if (f.player.getDialogueManager().isActive() && fitBox > (fitBoxes.get(f.player) ?? 0)) {
        fitBoxes.set(f.player, fitBox);
        assert.deepEqual(ikovItems(f.player), before, 'the lever is still held while the box shows');
        assert.equal(overlay(f), undefined, 'no fitted lever before the box is continued');
        await f.connection.dispatch([{ type: 'dialogue_continue', widgetId: (229 << 16) | 4, childIndex: -1 }]);
        h.turns();
      }
      return events.at(-1);
    } finally { capture.mock.restore(); }
  }
  function shared() {
    assert.equal(core.MapObjects.get(86, base.getLocation(), null), base);
    assert.equal(base.getOwner(), null); assert.ok(!core.World.getRemovedObjects().includes(base));
  }
  return { ...h, base, actor, overlay, use, shared };
}

test('Ikov physical lever fits once as an owner-only Pull overlay without unlocking before Pull', async t => {
  const h = ikovLeverFixture(t), a = h.actor(), b = h.actor();
  const blocked = core.RegionManager.blocked(h.base.getLocation(), null);
  a.player.getInventory().adds(I.LEVER, 2); a.player.getInventory().adds(I.COINS, 17);
  const before = ikovItems(a.player);
  const event = await h.use(a);
  assert.equal(event.handled, true);
  assert.equal(a.player.getInventory().getAmount(I.LEVER), 1);
  assert.equal(a.player.getInventory().getAmount(I.COINS), 17);
  assert.notDeepEqual(ikovItems(a.player), before);
  const own = h.overlay(a); assert.equal(own.getId(), 87); assert.equal(own.getOwner(), a.player);
  assert.equal(h.overlay(b), undefined); assert.notEqual(a.player.getAttribute(IKOV_UNLOCK), 1);
  assert.equal(core.RegionManager.blocked(h.base.getLocation(), null), blocked); h.shared();
  const fitted = ikovItems(a.player);
  await h.use(a); assert.deepEqual(ikovItems(a.player), fitted); assert.equal(h.overlay(a), own);
  h.replay(a); assert.ok(a.shown.includes(own)); assert.ok(a.removed.includes(h.base));
  h.replay(b); assert.ok(!b.shown.includes(own)); assert.ok(!b.removed.includes(h.base));
  await h.operate(b, own, 'Pull', false);
  assert.notEqual(b.player.getAttribute(IKOV_UNLOCK), 1); assert.equal(h.overlay(a), own);
  await h.operate(a, own, 'Pull');
  // The user's rev 243 capture ticks 713-719: macro_lever_switch_down a tick on, ikov_leverdown with the
  // lever sound the tick after, locked (2402) on the next three ticks, the clunking box four ticks after the lever.
  const pulled = h.now();
  assert.notEqual(a.player.getAttribute(IKOV_UNLOCK), 1, 'not on the click tick');
  h.turns(2);
  assert.equal(a.player.getAttribute(IKOV_UNLOCK), 1); assert.equal(h.overlay(a).getId(), 88);
  assert.deepEqual(a.animations.filter(row => row.id === 2140).map(row => row.turn), [pulled + 1]);
  assert.deepEqual(a.effects.filter(row => row.args[0] === 2400).map(row => row.turn), [pulled + 2]);
  const machinery = 'You hear the clunking of some hidden machinery.';
  const mesbox = () => a.typed.filter(row => row.args[0] === core.ChatType.MESBOX && row.args[1] === machinery);
  const lowered88 = a.shownAt.find(row => row.object === h.overlay(a)).turn;
  assert.equal(lowered88, pulled + 2);
  assert.equal(mesbox().length, 0, 'no message on the pull turn'); assert.equal(b.typed.filter(row => row.args[1] === machinery).length, 0);
  h.turns(3); assert.equal(mesbox().length, 0, 'not before the recorded delay');
  h.turns(1); assert.equal(mesbox().length, 1); assert.equal(mesbox()[0].turn - lowered88, 4);
  assert.deepEqual(a.effects.filter(row => row.args[0] === 2402).map(row => row.turn), [pulled + 3, pulled + 4, pulled + 5]);
  h.turns(3); assert.equal(mesbox().length, 1, 'sent once');
  assert.notEqual(h.overlay(a), own); assert.deepEqual(ikovItems(a.player), fitted); h.shared();
  // The old87 packet no longer resolves; it cannot re-pull or replace the current88.
  const lowered = h.overlay(a);
  await h.operate(a, own, 'Pull', false); assert.equal(h.overlay(a), lowered);
  // The empty bracket is back 19 ticks after the lever went down (tick 734); the gate stays unlocked.
  h.turns(lowered88 + 18 - h.now()); assert.equal(h.overlay(a), lowered);
  h.turns(); assert.equal(h.overlay(a), undefined); assert.equal(a.player.getAttribute(IKOV_UNLOCK), 1);
  h.replay(a); assert.ok(!a.removed.includes(h.base), 'the shared bracket shows again');
});

test('Ikov unpulled bracket is discarded on logout and area leave while another owner remains intact', async t => {
  const h = ikovLeverFixture(t), a = h.actor(), b = h.actor();
  a.player.getInventory().adds(I.LEVER, 2); b.player.getInventory().adds(I.LEVER, 1);
  await h.use(a); await h.use(b);
  const own = h.overlay(a), other = h.overlay(b), remaining = ikovItems(a.player);
  PM.emitPlayerLogout({ player: a.player, username: a.player.getUsername() });
  PM.emitPlayerLogout({ player: a.player, username: a.player.getUsername() });
  assert.equal(h.overlay(a), undefined); assert.equal(h.overlay(b), other);
  assert.deepEqual(ikovItems(a.player), remaining, 'no unpulled-lever refund');
  assert.notEqual(a.player.getAttribute(IKOV_UNLOCK), 1); h.shared();
  h.replay(a); assert.ok(!a.shown.includes(own)); assert.ok(!a.removed.includes(h.base));
  await h.use(a); const replacement = h.overlay(a); assert.ok(replacement && replacement !== own);
  const start = a.player.getLocation().clone();
  a.player.moveTo(new core.Location(2664, 3420, 0)); h.turns(4); // explicit exit fixture
  assert.equal(h.overlay(a), undefined); assert.equal(h.overlay(b), other);
  a.player.moveTo(start); h.turns(4); // explicit return fixture
  assert.equal(h.overlay(a), undefined); assert.equal(a.player.getInventory().getAmount(I.LEVER), 0);
  assert.notEqual(a.player.getAttribute(IKOV_UNLOCK), 1); h.shared();
});

test('Ikov real southern gate refuses both leaves until Pull then opens through generic Doors and permits ordinary crossing', async t => {
  const h = ikovLeverFixture(t), a = h.actor(), b = h.actor();
  const gateBases = [[90, 2661], [89, 2662]].map(([id, x]) => {
    const object = core.MapObjects.get(id, new core.Location(x, 9803, 0), null);
    assert.ok(object, `actual gate${id}`); assert.equal(object.getType(), 0); assert.equal(object.getFace(), 3);
    return object;
  });
  const current = () => {
    const e = { objects: [...gateBases] }; PM.emitCustomEvent('door:state', e);
    // door:state describes poses using fresh snapshot objects. Decoded input
    // resolves registered instances; bind every pose back to that exact leaf.
    return e.objects.map(view => {
      const leaf = core.MapObjects.get(view.getId(), view.getLocation(), null);
      assert.ok(leaf, 'current gate pose has a registered shared-world leaf');
      assert.equal(leaf.getId(), view.getId()); assert.deepEqual(ikovAt(leaf), ikovAt(view));
      assert.equal(leaf.getType(), view.getType()); assert.equal(leaf.getFace(), view.getFace());
      assert.equal(leaf.getOwner(), null); assert.equal(leaf.getPrivateArea(), null);
      assert.equal(core.MapObjects.getPrivateArea(a.player, leaf.getId(), leaf.getLocation()), leaf);
      assert.equal(core.MapObjects.getPrivateArea(b.player, leaf.getId(), leaf.getLocation()), leaf);
      return leaf;
    });
  };
  const snapshot = objects => objects.map(o => [o.getId(), ...ikovAt(o), o.getType(), o.getFace()]);
  const closed = snapshot(gateBases);
  for (const gate of gateBases) {
    const items = ikovItems(a.player), refusals = a.strings.filter(row => row.args[0] === "The door won't open!").length;
    await h.operate(a, gate, 'Open');
    assert.deepEqual(snapshot(current()), closed); assert.deepEqual(ikovItems(a.player), items);
    assert.equal(a.strings.filter(row => row.args[0] === "The door won't open!").length, refusals + 1, 'the Wiki refusal');
    assert.ok(a.player.getLocation().getY() >= 9803, 'refusal has not crossed the closed gate');
  }
  a.player.getInventory().adds(I.LEVER, 1); await h.use(a);
  await h.operate(a, gateBases[1], 'Open'); assert.deepEqual(snapshot(current()), closed, 'fitting alone does not unlock');
  await h.operate(a, h.overlay(a), 'Pull'); h.turns(6);
  if (a.player.getDialogueManager().isActive()) {
    await a.connection.dispatch([{ type: 'dialogue_continue', widgetId: (229 << 16) | 4, childIndex: -1 }]); h.turns();
  }
  assert.equal(a.player.getAttribute(IKOV_UNLOCK), 1); assert.notEqual(b.player.getAttribute(IKOV_UNLOCK), 1);
  const items = ikovItems(a.player);
  await h.operate(a, gateBases[1], 'Open');
  let operationFailure;
  try {
    const opened = current(); assert.notDeepEqual(snapshot(opened), closed, 'real generic pair has swung open');
    assert.deepEqual(opened.map(o => o.getId()).sort(), [89, 90]);
    assert.ok(opened.every(o => o.getLocation().getY() === 9802), 'generic open pose matches scoped guard');
    await h.operate(b, opened[0], 'Open');
    assert.deepEqual(snapshot(current()), snapshot(opened), 'locked bystander click cannot toggle an open shared gate');
    const trace = [];
    await a.connection.dispatch([{ type: 'move', worldX: 2662, worldY: 9801, modifierFlags: 0, run: false }]);
    for (let turn = 0; turn < 24; turn++) { h.turns(); trace.push(ikovAt(a.player)); }
    assert.deepEqual(ikovAt(a.player), [2662, 9801, 0], 'ordinary clipped walk reaches the southern side');
    assert.deepEqual(ikovItems(a.player), items);
    console.log('IKOV_GATE_CROSSING', JSON.stringify({ closed, opened: snapshot(opened), trace,
      bystanderUnlock: b.player.getAttribute(IKOV_UNLOCK) ?? 0, sharedWorldGate: true }));
  } catch (error) {
    operationFailure = error;
    throw error;
  } finally {
    try {
      // Re-read both the current pose and registered identity after the body:
      // an auto-close may already have restored new closed-leaf instances.
      const open = current();
      if (JSON.stringify(snapshot(open)) !== JSON.stringify(closed)) await h.operate(a, open[0], 'Open');
      assert.deepEqual(snapshot(current()), closed, 'generic gate restored for subsequent fixtures');
    } catch (cleanupError) {
      if (!operationFailure) throw cleanupError;
      console.error('IKOV_GATE_RESTORATION_FAILED_AFTER_PRIMARY', cleanupError);
    }
  }
  const start = a.player.getLocation().clone();
  a.player.moveTo(new core.Location(2664, 3420, 0)); h.turns(4);
  assert.equal(h.overlay(a), undefined); assert.equal(a.player.getAttribute(IKOV_UNLOCK), 1);
  a.player.moveTo(start); h.turns(4);
  // The lowered lever is not restored: live puts the empty bracket back (tick 734); the gate stays unlocked.
  assert.equal(h.overlay(a), undefined); assert.equal(a.player.getAttribute(IKOV_UNLOCK), 1);
  h.replay(a); assert.ok(!a.removed.includes(h.base)); h.shared();
});

test('Ikov named hooks leave unrelated Lever Pull and matching-name out-of-scope item use unclaimed', async t => {
  const h = ikovLeverFixture(t), a = h.actor();
  // Explicit dynamic fixtures reuse actual cache definitions at another placement;
  // they check named-wrapper fallthrough, not another natural quest producer.
  const wrongAt = new core.Location(2672, 9805, 0);
  const unrelated = new core.GameObject(87, wrongAt, 7, 1, null);
  const bracket = new core.GameObject(86, wrongAt.clone(), 7, 1, null);
  a.player.getInventory().adds(I.LEVER, 1); a.player.getInventory().adds(I.COINS, 1);
  const items = ikovItems(a.player);
  core.ObjectManager.register(unrelated, true);
  try {
    const n = h.events.length;
    await a.connection.dispatch([{ type: 'object_option', id: 87, x: 2672, y: 9805, clickType: 1 }]);
    h.turns(12);
    const e = h.events.slice(n).find(e => e.player === a.player && e.object === unrelated);
    assert.ok(e, 'real named Lever/Pull wrapper invoked from decoded action');
    assert.notEqual(e.handled, true, 'out-of-scope callback returns false through named wrapper');
    assert.deepEqual(ikovItems(a.player), items); assert.equal(h.overlay(a), undefined);
  } finally { core.ObjectManager.deregister(unrelated, true); }
  core.ObjectManager.register(bracket, true);
  try {
    assert.equal((await h.use(a, I.LEVER, bracket)).handled, false,
      'matching item and object names at wrong tile remain unclaimed');
    assert.equal((await h.use(a, I.COINS)).handled, false, 'unrelated held item remains unclaimed');
    assert.deepEqual(ikovItems(a.player), items); assert.equal(h.overlay(a), undefined); h.shared();
  } finally { core.ObjectManager.deregister(bracket, true); }
});

// Trapped lever: Wiki quest15363124 supplies current42 Search, safe Pull and
// western-door unlock; retained Wiki transcript supplies tbox text/fall20/Ouch.
// The pit101-to-southern100 transport is an authored content geometry model;
// adjacent stands come from the real cache, not a claimed retail falling tile.
// Stage10/items/skill levels/HP/starts and explicit lifecycle exits are fixtures.
// Live stages (the user's rev 243 capture ticks 1281 and 1291): 20 once the trap is found, 30 on the safe Pull.
const IKOV_TRAP_DISARMED = 20;
const IKOV_TRAP_UNLOCKED = 30;
const ikovQuest = () => require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(q => q.key === 'temple_of_ikov');
const trapFlag = (f, stage) => ikovQuest().getStage(f.player) >= stage ? 1 : 0;
function ikovTrapFixture(t) {
  const h = ikovFixture(t);
  function object(id, x, y, type, face) {
    const value = core.MapObjects.get(id, new core.Location(x, y, 0), null);
    assert.ok(value, `actual trap cache object${id}@${x},${y}`);
    assert.equal(value.getType(), type); assert.equal(value.getFace(), face);
    assert.equal(value.getPrivateArea(), null); assert.equal(value.getOwner(), null);
    return value;
  }
  const lever = object(91, 2665, 9855, 4, 1), door = object(92, 2648, 9857, 0, 1);
  const ladder = object(101, 2682, 9849, 10, 2), exit = object(100, 2665, 9849, 22, 3);
  object(100, 2665, 9855, 22, 3);
  assert.equal(core.CacheDefinitions.getLocId('ikov_traplever'), 91);
  assert.equal(core.CacheDefinitions.getLocId('ikov_trapleverdoor'), 92);
  assert.equal(core.CacheDefinitions.getLocId('ikov_trapladder'), 101);
  assert.deepEqual(core.CacheDefinitions.getObject(91).actions.filter(Boolean), ['Pull', 'Search for traps']);
  assert.deepEqual(core.CacheDefinitions.getObject(101).actions.filter(Boolean), ['Climb-up']);
  assert.ok(Number.isInteger(core.CacheDefinitions.getSeqId('macro_lever_switch_down')));
  function actor(level = 42) {
    const f = h.actor(0, lever, true), skills = f.player.getSkillManager();
    skills.setMaxLevels(core.Skill.THIEVING, level, false).setCurrentLevels(core.Skill.THIEVING, level, false);
    skills.setMaxLevels(core.Skill.HITPOINTS, 60, false).setCurrentLevels(core.Skill.HITPOINTS, 60, false);
    f.player.setHitpoints(60); f.player.getInventory().adds(I.COINS, 23);
    return f;
  }
  function currentDoor(...actors) {
    const request = { objects: [door] }; PM.emitCustomEvent('door:state', request);
    assert.equal(request.objects.length, 1, 'one generic western door leaf');
    const view = request.objects[0], live = core.MapObjects.get(view.getId(), view.getLocation(), null);
    assert.ok(live, 'door pose resolves actual registered leaf');
    assert.deepEqual([live.getId(), ...ikovAt(live), live.getType(), live.getFace()],
      [view.getId(), ...ikovAt(view), view.getType(), view.getFace()]);
    assert.equal(live.getOwner(), null); assert.equal(live.getPrivateArea(), null);
    for (const f of actors) assert.equal(core.MapObjects.getPrivateArea(f.player, live.getId(), live.getLocation()), live);
    return live;
  }
  const pose = o => [o.getId(), ...ikovAt(o), o.getType(), o.getFace()];
  const tasks = f => [...ikovTasks].filter(task => task.key?.player === f.player && task.key?.object === lever);
  function shared() {
    assert.equal(core.MapObjects.get(91, lever.getLocation(), null), lever);
    assert.equal(core.MapObjects.get(101, ladder.getLocation(), null), ladder);
    assert.equal(core.MapObjects.get(100, exit.getLocation(), null), exit);
    for (const base of [lever, ladder, exit]) assert.ok(!core.World.getRemovedObjects().includes(base));
  }
  function statementCount(f, text) {
    return f.strings.filter(row => row.args[0] === text && row.args[1] === ((229 << 16) | 3)).length;
  }
  const pullPacket = () => ({ type: 'object_option', id: 91, x: 2665, y: 9855,
    clickType: core.CacheDefinitions.getObject(91).actions.indexOf('Pull') + 1 });
  return { ...h, lever, door, ladder, exit, actor, currentDoor, pose, tasks, shared, statementCount, pullPacket };
}

test('Ikov trapped lever Search uses current boosted42 with no XP and only safe Pull unlocks the western door', async t => {
  const h = ikovTrapFixture(t), a = h.actor(41), b = h.actor(41), closed = h.pose(h.door);
  const crosses = () => core.RegionManager.canMove(2648, 9857, 2648, 9858, 0, 1, 1, null);
  assert.equal(crosses(), false, 'closed western door blocks its actual north edge');
  const items = ikovItems(a.player), xp = a.player.getSkillManager().getExperience(core.Skill.THIEVING);
  await h.operate(a, h.door, 'Open'); assert.deepEqual(h.pose(h.currentDoor(a, b)), closed);
  await h.operate(a, h.lever, 'Search for traps');
  assert.equal(trapFlag(a, IKOV_TRAP_DISARMED), 0); assert.equal(trapFlag(a, IKOV_TRAP_UNLOCKED), 0);
  assert.equal(h.statementCount(a, 'You find nothing.'), 1); assert.ok(a.boxes.some(row => row.args[0] === 229));
  assert.equal(a.player.getHitpoints(), 60); assert.deepEqual(ikovItems(a.player), items);
  a.player.getSkillManager().setCurrentLevels(core.Skill.THIEVING, 42, false); // explicit +1 boost fixture
  assert.equal(a.player.getSkillManager().getMaxLevel(core.Skill.THIEVING), 41);
  await h.operate(a, h.lever, 'Search for traps');
  assert.equal(trapFlag(a, IKOV_TRAP_DISARMED), 1); assert.equal(trapFlag(a, IKOV_TRAP_UNLOCKED), 0);
  assert.equal(h.statementCount(a, 'You find a trap on the lever! You disable the trap.'), 1);
  assert.equal(a.player.getSkillManager().getExperience(core.Skill.THIEVING), xp);
  await h.operate(a, h.door, 'Open'); assert.deepEqual(h.pose(h.currentDoor(a, b)), closed, 'Search alone does not unlock');
  await h.operate(a, h.lever, 'Pull'); h.turns(3);
  assert.equal(trapFlag(a, IKOV_TRAP_UNLOCKED), 1); assert.equal(a.player.getHitpoints(), 60);
  assert.ok(a.animations.some(row => row.id === core.CacheDefinitions.getSeqId('macro_lever_switch_down')));
  assert.equal(trapFlag(b, IKOV_TRAP_UNLOCKED), 0); assert.equal(trapFlag(b, IKOV_TRAP_DISARMED), 0);
  assert.ok(h.tasks(a).every(task => !task.isRunning())); assert.equal(a.player.getMovementQueue().isMovementBlocked(), false);
  // rsprox_transcripts/242/912156.txt ticks 1764-1768 (north), 1885-1893 (south), 2014-2019: Open puts inviswall
  // 38848 on the doorway and inactiveposhdoor 1542 on the tile north, door_open (62), the opener steps across and
  // the door is back two ticks later.
  const sounds = [], sendSound = core.Sounds.sendSound;
  t.mock.method(core.Sounds, 'sendSound', function(player, sound, ...rest) {
    if (player === a.player) sounds.push(sound.getId?.() ?? sound.id);
    return Reflect.apply(sendSound, this, [player, sound, ...rest]);
  });
  h.walkOver(a.player);
  await h.operate(a, h.door, 'Open');
  const handled = h.now(), here = () => ikovAt(a.player);
  const at = (id, y) => core.MapObjects.get(id, new core.Location(2648, y, 0), null);
  const wall = at(38848, 9857), leaf = at(1542, 9858);
  assert.ok(wall && leaf, 'inviswall on the doorway and inactiveposhdoor north of it');
  assert.deepEqual([wall.getType(), wall.getFace(), leaf.getType(), leaf.getFace()], [0, 1, 0, 2]);
  assert.equal(core.MapObjects.get(92, h.door.getLocation(), null), null, 'the closed door is swapped out');
  assert.equal(crosses(), false, 'the blocker keeps the doorway shut to ordinary walking');
  assert.deepEqual(sounds, [62], 'door_open');
  for (let turn = 0; turn < 4 && here()[1] !== 9858; turn++) h.turns();
  assert.deepEqual(here(), [2648, 9858, 0], 'the opener steps through into the western room');
  assert.ok(h.now() - handled <= 1, 'one step, on the tick after the Open');
  h.turns(2 - (h.now() - handled));
  assert.deepEqual(h.pose(h.currentDoor(a, b)), closed, 'the door is back two ticks after the Open');
  assert.equal(at(1542, 9858), null); assert.equal(crosses(), false);
  await h.operate(a, h.currentDoor(a, b), 'Open'); // the restored door is a fresh registration
  for (let turn = 0; turn < 4 && here()[1] !== 9857; turn++) h.turns();
  assert.deepEqual(here(), [2648, 9857, 0], 'and back out the same way');
  h.turns(3); assert.deepEqual(h.pose(h.currentDoor(a, b)), closed);
  assert.equal(a.player.hasFlag('movement:ignore-clipping'), false, 'the walk-over flag ends once across');
  h.walkOver(null);
  await b.connection.dispatch([{ type: 'move', worldX: 2648, worldY: 9857, modifierFlags: 0, run: false }]);
  h.turns(16);
  await h.operate(b, h.currentDoor(a, b), 'Open'); h.turns(3);
  assert.deepEqual(h.pose(h.currentDoor(a, b)), closed, 'a locked player cannot open it');
  assert.notEqual(ikovAt(b.player)[1], 9858);
  assert.deepEqual(ikovItems(a.player), items); assert.equal(a.player.getHitpoints(), 60);
  assert.deepEqual(ikovItems(a.player), items); assert.equal(a.player.getSkillManager().getExperience(core.Skill.THIEVING), xp); h.shared();
});

// The user's rev 243 capture TempleOfIkov ticks 1257-1271, from the tick the Pull is handled (H): pull
// animation H+1, the lowered lever with its sound H+2, human_falling_4 with stumble_loop H+3, put down at
// (2682,9855) H+4, one step south with "Ouch!" H+6, the 20 damage H+9. The pit ladder puts the player on
// the trapdoor (2665,9849) a tick after they reach it, with no climb.
test('Ikov unsearched Pull drops the player in the spike pit on live ticks and the pit ladder returns them', async t => {
  const h = ikovTrapFixture(t), a = h.actor(41), b = h.actor(41);
  const items = ikovItems(a.player), area = a.player.getArea(), closed = h.pose(h.door);
  await h.operate(a, h.lever, 'Pull');
  const pulled = h.now(), seq = name => core.CacheDefinitions.getSeqId(name);
  const trace = [];
  for (let turn = 1; turn <= 9; turn++) { h.turns(); trace.push([...ikovAt(a.player), a.player.getHitpoints()]); }
  assert.deepEqual(a.animations.filter(row => row.id === seq('macro_lever_switch_down')).map(row => row.turn), [pulled + 1]);
  assert.deepEqual(a.effects.filter(row => row.args[0] === 2400).map(row => row.turn), [pulled + 2]);
  assert.deepEqual(a.animations.filter(row => row.id === seq('human_falling_4')).map(row => row.turn), [pulled + 3]);
  assert.deepEqual(a.effects.filter(row => row.args[0] === 2493).map(row => row.turn), [pulled + 3]);
  assert.deepEqual(trace[3].slice(0, 3), [2682, 9855, 0], 'put down in the pit at H+4');
  assert.deepEqual(trace[5].slice(0, 3), [2682, 9854, 0], 'one step south at H+6');
  assert.deepEqual(a.overhead.filter(row => row.text === 'Ouch!').map(row => row.turn), [pulled + 6]);
  assert.deepEqual(trace.map(row => row[3]).slice(0, 8), Array(8).fill(60), 'no damage before H+9');
  assert.equal(a.player.getHitpoints(), 40, 'one 20 hit at H+9');
  assert.equal(a.player.getArea(), area);
  assert.equal(trapFlag(a, IKOV_TRAP_DISARMED), 0); assert.equal(trapFlag(a, IKOV_TRAP_UNLOCKED), 0);
  assert.equal(b.player.getHitpoints(), 60); assert.deepEqual(h.pose(h.currentDoor(a, b)), closed);
  h.turns(3); assert.equal(a.player.getHitpoints(), 40); assert.deepEqual(ikovItems(a.player), items);
  assert.equal(a.player.getMovementQueue().isMovementBlocked(), false);
  await h.operate(a, h.ladder, 'Climb-up');
  const climbed = h.now();
  assert.notDeepEqual(ikovAt(a.player), [2665, 9849, 0], 'not on the click tick');
  h.turns();
  assert.deepEqual(ikovAt(a.player), [2665, 9849, 0], 'on the trapdoor a tick later');
  assert.equal(h.now(), climbed + 1);
  assert.equal(a.player.isNeedsPlacement(), false);
  assert.equal(a.player.getHitpoints(), 40); assert.deepEqual(ikovItems(a.player), items);
  assert.equal(trapFlag(a, IKOV_TRAP_UNLOCKED), 0);
  a.player.getSkillManager().setCurrentLevels(core.Skill.THIEVING, 42, false);
  await h.operate(a, h.lever, 'Search for traps');
  assert.equal(trapFlag(a, IKOV_TRAP_DISARMED), 1); assert.equal(trapFlag(a, IKOV_TRAP_UNLOCKED), 0);
  h.shared();
});

test('Ikov a logout mid-fall lands the player in the pit unharmed; leaving the area cancels the fall', async t => {
  const h = ikovTrapFixture(t), a = h.actor(41), b = h.actor(41), aStart = ikovAt(a.player), aItems = ikovItems(a.player);
  await Promise.all([a.connection.dispatch([h.pullPacket()]), b.connection.dispatch([h.pullPacket()])]);
  h.turns(2);
  assert.ok(a.player.getMovementQueue().isMovementBlocked() && b.player.getMovementQueue().isMovementBlocked(), 'both falls under way');
  a.player.isLoggingOut = () => true;
  PM.emitPlayerLogout({ player: a.player, username: a.player.getUsername() });
  core.TaskManager.cancelTasks(a.player);
  delete a.player.isLoggingOut;
  h.turns();
  assert.equal(a.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(a.player.getHitpoints(), 60, 'no damage');
  h.turns(9);
  assert.equal(b.player.getHitpoints(), 40, 'the other fall plays out');
  assert.equal(b.player.getMovementQueue().isMovementBlocked(), false);
  assert.deepEqual(ikovItems(a.player), aItems);
  a.player.moveTo(new core.Location(...aStart)); h.turns(4);
  await h.operate(a, h.lever, 'Pull'); h.turns(2);
  a.player.moveTo(new core.Location(2664, 3420, 0)); h.turns(9); // explicit lifecycle exit
  assert.equal(a.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(a.player.getHitpoints(), 60); assert.equal(trapFlag(a, IKOV_TRAP_UNLOCKED), 0);
  a.player.moveTo(new core.Location(...aStart)); h.turns(4);
  assert.equal(a.player.getHitpoints(), 60); assert.deepEqual(ikovItems(a.player), aItems); h.shared();
});

test('Ikov trap named Search and Pull leave matching-name wrong-placement lever actions unclaimed', async t => {
  const h = ikovTrapFixture(t), a = h.actor(42), items = ikovItems(a.player);
  const wrong = new core.GameObject(91, new core.Location(2666, 9854, 0), 4, 1, null);
  core.ObjectManager.register(wrong, true);
  try {
    for (const option of ['Search for traps', 'Pull']) {
      const before = h.events.length, at = wrong.getLocation();
      await a.connection.dispatch([{ type: 'object_option', id: 91, x: at.getX(), y: at.getY(),
        clickType: core.CacheDefinitions.getObject(91).actions.indexOf(option) + 1 }]);
      h.turns(16);
      const event = h.events.slice(before).find(event => event.player === a.player && event.object === wrong);
      assert.ok(event, 'real decoded named wrapper reached the disclosed wrong-placement fixture');
      assert.notEqual(event.handled, true, 'out-of-scope named callback returns false');
      assert.equal(trapFlag(a, IKOV_TRAP_DISARMED), 0); assert.equal(trapFlag(a, IKOV_TRAP_UNLOCKED), 0);
      assert.equal(a.player.getHitpoints(), 60); assert.equal(h.tasks(a).length, 0); assert.deepEqual(ikovItems(a.player), items);
    }
    assert.equal(h.statementCount(a, 'You find a trap on the lever! You disable the trap.'), 0); h.shared();
  } finally { core.ObjectManager.deregister(wrong, true); }
});

// rsprox_transcripts/242/912156.txt: Search (tick 1236) plays lever_switch_up_down (2141) with its mesbox; Pull,
// handled at 1240, moves the quest on at once, macro_lever_switch_down (2140) at 1241, and at 1242 the lever shows as
// ikov_leverdown (88, shape 4 rotation 1) with synth sound lever (2400) until 1247.
test('Ikov trapped lever Search animates and a safe Pull lowers the lever for 5 ticks with its sound, 2 ticks on', async t => {
  const h = ikovTrapFixture(t), a = h.actor(42), b = h.actor(42);
  assert.deepEqual([core.CacheDefinitions.getSeqId('lever_switch_up_down'), core.CacheDefinitions.getSeqId('macro_lever_switch_down')], [2141, 2140]);
  assert.equal(core.CacheDefinitions.getLocId('ikov_leverdown'), 88);
  const at = h.lever.getLocation(), handledTurn = () => h.events.filter(e => e.player === a.player && e.handled === true).at(-1).turn;
  await h.operate(a, h.lever, 'Search for traps');
  const searched = handledTurn();
  assert.deepEqual(a.animations.filter(row => row.id === 2141).map(row => row.turn), [searched], 'search animation with the mesbox');
  assert.equal(h.statementCount(a, 'You find a trap on the lever! You disable the trap.'), 1);
  a.player.closeInterruptibleInterfaces?.();
  await h.operate(a, h.lever, 'Pull');
  const pulled = handledTurn();
  assert.equal(trapFlag(a, IKOV_TRAP_UNLOCKED), 1, 'unlocked on the tick the Pull is handled');
  assert.equal(a.animations.some(row => row.id === 2140), false, 'no pull animation on the click tick');
  const lowered = () => core.ObjectManager.objectsAt(at).find(o => o.getId() === 88 && o.getOwner() === a.player);
  h.turns();
  assert.deepEqual(a.animations.filter(row => row.id === 2140).map(row => row.turn), [pulled + 1]);
  assert.equal(lowered(), undefined);
  h.turns();
  const down = lowered();
  assert.ok(down, 'the owner sees the lowered lever');
  assert.deepEqual([down.getType(), down.getFace()], [4, 1]);
  assert.deepEqual(a.effects.filter(row => row.args[0] === 2400).map(row => row.turn), [pulled + 2]);
  assert.equal(a.removedAt.some(row => row.object === h.lever && row.turn === pulled + 2), true, 'the shared lever is hidden for the owner');
  assert.equal(b.removed.includes(h.lever) || b.shown.includes(down), false, 'another player still sees the shared lever');
  assert.equal(a.player.getMovementQueue().isMovementBlocked(), false, 'released once the lever is down');
  h.turns(4); assert.ok(lowered(), 'still down 4 ticks later');
  h.turns(); assert.equal(lowered(), undefined, 'back up after 5 ticks');
  assert.ok(a.shownAt.some(row => row.object === h.lever && row.turn === pulled + 7));
  assert.equal(core.MapObjects.get(91, at, null), h.lever); h.shared();
});

test('Ikov logout while the trapped lever is down restores the owner view', async t => {
  const h = ikovTrapFixture(t), a = h.actor(42);
  await h.operate(a, h.lever, 'Search for traps'); a.player.closeInterruptibleInterfaces?.();
  await h.operate(a, h.lever, 'Pull'); h.turns(2);
  assert.ok(core.ObjectManager.objectsAt(h.lever.getLocation()).some(o => o.getId() === 88 && o.getOwner() === a.player));
  PM.emitPlayerLogout({ player: a.player, username: a.player.getUsername() });
  assert.equal(core.ObjectManager.objectsAt(h.lever.getLocation()).some(o => o.getId() === 88 && o.getOwner() === a.player), false);
  assert.equal(trapFlag(a, IKOV_TRAP_UNLOCKED), 1); h.turns(6); h.shared();
});

// The user's rev 243 capture TempleOfIkov ticks 1159-1230: from the south without the Pendant of Lucien worn, Open
// on either leaf sends "As you reach to open the door a great terror overcomes you!" and the player stumbles one tile
// back south (exactmove 30/56, human_stumble_back 846 at delay 30); worn, it is a walk-over gate with grate_open (69).
test('Ikov door of fear turns back a player without the worn Pendant of Lucien and lets the wearer walk through', async t => {
  const h = ikovFixture(t);
  core.RegionManager.loadMapFiles(2662, 9815);
  const leaf = core.MapObjects.get(94, new core.Location(2662, 9815, 0), null);
  assert.ok(leaf);
  const a = h.actor(0, leaf);
  assert.deepEqual(ikovAt(a.player), [2662, 9814, 0]);
  await h.operate(a, leaf, 'Open');
  assert.ok(a.plain.some(row => row.args[0] === 'As you reach to open the door a great terror overcomes you!'));
  const force = a.player.getForceMovement();
  assert.ok(force, 'stumbles back');
  assert.deepEqual([force.getSpeed(), force.getReverseSpeed(), force.getAnimation()], [30, 56, 846]);
  h.turns(2);
  assert.deepEqual(ikovAt(a.player), [2662, 9813, 0]);
  assert.equal(core.MapObjects.get(94, new core.Location(2662, 9815, 0), null), leaf, 'the gate stays shut');
  a.player.getInventory().adds(core.ItemIdentifiers.PENDANT_OF_LUCIEN, 1);
  a.player.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(core.ItemIdentifiers.PENDANT_OF_LUCIEN, 1));
  a.player.getInventory().deleteNumber(core.ItemIdentifiers.PENDANT_OF_LUCIEN, 1);
  h.walkOver(a.player);
  await h.operate(a, leaf, 'Open');
  for (let turn = 0; turn < 6 && a.player.getLocation().getY() < 9815; turn++) h.turns();
  assert.equal(a.player.getLocation().getY(), 9815, 'walks over the threshold');
  assert.ok(a.effects.concat(a.sounds).some(row => row.args[0] === 69), 'grate_open');
  h.turns(3); h.walkOver(null);
  assert.equal(core.MapObjects.get(94, new core.Location(2662, 9815, 0), null)?.getId(), 94, 'shut again two ticks later');
});

// The user's rev 243 capture TempleOfIkov ticks 1939-1943: Push on the wall to the Guardians is a walk-over door
// (inviswall, inactivesecretdoor2 on the tile north, scrape 2410), back two ticks later.
test('Ikov wall to the Guardians is pushed open, walked over and shuts two ticks later', async t => {
  const h = ikovFixture(t);
  core.RegionManager.loadMapFiles(2643, 9892);
  const wall = core.MapObjects.get(1597, new core.Location(2643, 9892, 0), null);
  assert.ok(wall); assert.deepEqual([wall.getType(), wall.getFace()], [0, 1]);
  const a = h.actor(0, wall, false, { stand: new core.Location(2643, 9892, 0) });
  h.walkOver(a.player);
  await h.operate(a, wall, 'Push');
  assert.ok(core.MapObjects.get(1599, new core.Location(2643, 9893, 0), null), 'open wall north of it');
  assert.ok(a.effects.concat(a.sounds).some(row => row.args[0] === 2410), 'scrape');
  for (let turn = 0; turn < 4 && a.player.getLocation().getY() < 9893; turn++) h.turns();
  assert.deepEqual(ikovAt(a.player), [2643, 9893, 0], 'stepped over');
  h.turns(3); h.walkOver(null);
  assert.equal(core.MapObjects.get(1597, new core.Location(2643, 9892, 0), null)?.getFace(), 1, 'back two ticks later');
  assert.equal(core.MapObjects.get(1599, new core.Location(2643, 9893, 0), null), null);
});

// The user's rev 243 capture TempleOfIkov tick 657-658: the dungeon's double doors at 2645,9828 swing open west
// (opencastledoubledoorl/r on 2644) with door_open (62) and stay open.
test('Ikov dungeon double doors open as live and stay open', async t => {
  const h = ikovFixture(t);
  core.RegionManager.loadMapFiles(2645, 9828);
  const door = core.MapObjects.get(1521, new core.Location(2645, 9828, 0), null);
  assert.ok(door);
  const a = h.actor(0, door, false, { stand: new core.Location(2646, 9828, 0) });
  await h.operate(a, door, 'Open');
  assert.ok(core.MapObjects.get(1522, new core.Location(2644, 9828, 0), null), 'left leaf open');
  assert.ok(core.MapObjects.get(1525, new core.Location(2644, 9829, 0), null), 'right leaf open');
  assert.ok(a.effects.concat(a.sounds).some(row => row.args[0] === 62), 'door_open');
  h.turns(5);
  assert.ok(core.MapObjects.get(1522, new core.Location(2644, 9828, 0), null), 'still open');
});

// Live: stage 40 when he dies (the user's rev 243 capture tick 1444).
const warriorDefeated = f => require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(q => q.key === 'temple_of_ikov').getStage(f.player) >= 40 ? 1 : 0;
function ikovWarriorFixture(t) {
  const h = ikovFixture(t);
  core.RegionManager.loadMapFiles(2646, 9870);
  const at = new core.Location(2646, 9870, 0), door = core.MapObjects.get(93, at, null);
  assert.ok(door, 'real cache fire-warrior door93 is present');
  assert.deepEqual([door.getId(), ...ikovAt(door), door.getType(), door.getFace()], [93, 2646, 9870, 0, 0, 1]);
  assert.equal(door.getOwner(), null); assert.equal(door.getPrivateArea(), null);
  assert.ok(core.CacheDefinitions.getObject(93).actions.includes('Open'));
  const quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(q => q.key === 'temple_of_ikov');
  const fixtures = [], speech = [], views = [];
  const forceChat = core.NPC.prototype.forceChat;
  t.mock.method(core.NPC.prototype, 'forceChat', function(text) {
    if (this.getId() === 3448 && fixtures.some(f => this.getOwner() === f.player)) speech.push({ npc: this, text, turn: h.now() });
    return Reflect.apply(forceChat, this, [text]);
  });
  function actor() {
    const f = h.actor(0, door); fixtures.push(f);
    const skills = f.player.getSkillManager();
    skills.setMaxLevel(core.Skill.HITPOINTS, 99); skills.setCurrentLevel(core.Skill.HITPOINTS, 99, false);
    f.player.setHitpoints(99);
    assert.equal(quest.getStage(f.player), 10, 'natural started fixture has not paid Winelda');
    assert.equal(warriorDefeated(f), 0);
    assert.ok(f.player.getLocation().getY() <= 9870, 'cache-derived initial stand is on the entry side');
    assert.equal(core.MapObjects.getPrivateArea(f.player, 93, at), door);
    const session = f.player.getSession(), create = session.createActorUpdates;
    t.mock.method(session, 'createActorUpdates', function(npc, ...args) {
      const result = Reflect.apply(create, this, [npc, ...args]);
      if (npc.getId?.() === 3448 && npc.getOwner?.() === f.player && result.forcedChat !== undefined)
        views.push({ player: f.player, npc, text: result.forcedChat });
      return result;
    });
    return f;
  }
  function own(f) {
    const npcs = [];
    core.World.getNpcs().forEach(npc => { if (npc.getId() === 3448 && npc.getOwner() === f.player) npcs.push(npc); });
    assert.ok(npcs.length <= 1, 'at most one actual encounter NPC per owner');
    return npcs[0];
  }
  const crosses = () => core.RegionManager.canMovestart(new core.Location(2646, 9870, 0), new core.Location(2646, 9871, 0), 1, 1, null);
  function closed() {
    const current = core.MapObjects.get(93, at, null);
    assert.ok(current, 'restored actual door93');
    assert.deepEqual([current.getType(), current.getFace(), ...ikovAt(current)], [0, 1, 2646, 9870, 0]);
    assert.equal(crosses(), false, 'shared closed wall clips ordinary crossing');
    for (const f of fixtures) assert.equal(core.MapObjects.getPrivateArea(f.player, 93, at), current);
    return current;
  }
  async function lethalOwnedQueue(f, npc) {
    // Controlled lethal native hit, not a naturally won combat or accuracy assertion.
    const deaths = [], emit = PM.emitNpcDeath;
    t.mock.method(PM, 'emitNpcDeath', function(event) { deaths.push(event); return Reflect.apply(emit, this, [event]); });
    const hp = npc.getHitpoints(); assert.ok(hp > 0);
    const hit = new core.PendingHit(f.player, npc, core.CombatFactory.getMethod(f.player),
      { statusDamage: true, damage: hp, handleAfterHitEffects: false });
    core.CombatFactory.addPendingHit(hit);
    for (let turn = 0; turn < 24 && !deaths.some(e => e.npc === npc); turn++) h.turns();
    assert.ok(deaths.some(e => e.npc === npc && e.killer === f.player), 'real queue/death task emits the actual owned NPC');
  }
  t.after(() => {
    // A failed assertion may leave the two-tick shared gate close pending.
    // Drain its existing anchor-owned task even when actor assertions failed;
    // do not fabricate a replacement door or reset the plugin's gate state.
    for (let turn = 0; turn < 4; turn++) core.TaskManager.process();
    closed();
  });
  return { ...h, door, quest, actor, own, speech, views, crosses, closed, lethalOwnedQueue };
}

test('Ikov first door encounter keeps93 closed through both owned overheads and entry-side retreat before a real pre-Winelda death', async t => {
  const h = ikovWarriorFixture(t), a = h.actor(), b = h.actor(), items = ikovItems(a.player);
  h.closed();
  await h.operate(a, h.door, 'Open'); h.turns();
  const npc = h.own(a); assert.ok(npc); assert.equal(npc.isOwnerOnly(), true);
  const encounterStart = ikovAt(a.player);
  assert.equal(h.crosses(), false, 'the first click does not remove the shared wall');
  h.turns(12);
  assert.deepEqual(h.speech.filter(row => row.npc === npc).map(row => row.text), ['You will not pass!', 'Amitus! Setitii!']);
  assert.deepEqual(h.views.filter(row => row.player === a.player && row.npc === npc).map(row => row.text),
    ['You will not pass!', 'Amitus! Setitii!'], 'actual session actor views carry both overheads; not rendered/network delivery proof');
  assert.equal(h.speech.some(row => row.npc.getOwner() === b.player), false);
  assert.deepEqual(ikovAt(a.player), [encounterStart[0], encounterStart[1] - 1, encounterStart[2]],
    'full transcript executes one actual authored retreat on the entry side');
  assert.ok(a.player.getLocation().getY() <= 9870, 'full transcript action cannot place the entrant north through the wall');
  for (const f of [a, b]) {
    assert.equal(f.plain.some(row => row.args.some(value => typeof value === 'string' && /You will not pass!|Amitus! Setitii!/.test(value))), false,
      'no chatbox fallback for owned overheads');
    await f.connection.dispatch([{ type: 'move', worldX: 2646, worldY: 9873, modifierFlags: 0, run: false }]);
    h.turns(12); assert.ok(f.player.getLocation().getY() <= 9870, 'ordinary unauthorized crossing remains physically clipped');
  }
  assert.equal(h.quest.getStage(a.player), 10); assert.deepEqual(ikovItems(a.player), items);
  await h.lethalOwnedQueue(a, npc);
  assert.equal(warriorDefeated(a), 1);
  assert.equal(h.quest.getStage(a.player), 40, 'his death is stage 40, as live');
  assert.equal(warriorDefeated(b), 0);
  h.turns(4);
  await h.operate(a, h.closed(), 'Open');
  const force = a.player.getForceMovement(); assert.ok(force, 'authorized passage is explicit controlled force movement');
  assert.equal(h.crosses(), false, 'shared open passage retains its real blocker');
  const opened = core.MapObjects.getPrivateArea(b.player, 93, new core.Location(2646, 9871, 0));
  assert.ok(opened); assert.deepEqual([opened.getType(), opened.getFace()], [0, 2]);
  await b.connection.dispatch([{ type: 'object_option', id: 93, x: 2646, y: 9871, clickType: 1 }]);
  h.turns(); assert.ok(b.player.getForceMovement() == null, 'unqualified open-pose click does not authorize carry');
  assert.equal(a.player.getLocation().getY(), 9871, 'explicit authored one-tile carry crosses the exact adjacent edge');
  h.turns(3); h.closed();
  assert.equal(h.own(a), undefined, 'defeated encounter does not respawn');
  assert.deepEqual(ikovItems(a.player), items); assert.equal(a.player.hasFlag('movement:ignore-clipping'), false);
});

test('Ikov encounter readiness cancels on owner relocation and logout without a foreign speaker or shared-wall removal', async t => {
  const h = ikovWarriorFixture(t), a = h.actor(), b = h.actor();
  await h.operate(a, h.door, 'Open'); h.turns(); const own = h.own(a); assert.ok(own);
  a.player.moveTo(new core.Location(2664, 3420, 0)); // disclosed lifecycle exit before first readiness task
  h.turns(10);
  assert.equal(h.speech.some(row => row.npc === own), false); assert.deepEqual(ikovAt(a.player), [2664, 3420, 0]);
  h.closed(); assert.equal(warriorDefeated(b), 0);
  await h.operate(b, h.door, 'Open'); h.turns(); const other = h.own(b); assert.ok(other);
  PM.emitPlayerLogout({ player: b.player, username: b.player.getUsername() }); // hook fixture keeps actor registered
  h.turns(10);
  assert.equal(h.speech.some(row => row.npc === other), false); assert.equal(h.own(b), undefined); h.closed();
});

// rsprox_transcripts/242/912156.txt ticks 1779-1786: smokepuff (86) and its sound (1930) on his tile, his add with
// human_smokepuff_tele_appear (803) and fire_teleport (1629), "You will not pass!" 2 ticks on, "Amitus! Setitii!" with
// human_caststrike (711), fireblast_casting (129), fireblast_travel (130) to the door and fireblast_impact (131) there,
// then a one-tile exactmove south (30/56 cycles, angle 1024) with human_stumble_back (846) at delay 30.
test('Ikov Fire Warrior arrives in smoke, casts the fire blast on his second line and knocks the player back stumbling', async t => {
  const h = ikovWarriorFixture(t), a = h.actor(), b = h.actor();
  const seq = name => core.CacheDefinitions.getSeqId(name), spot = name => core.CacheDefinitions.getSpotanimId(name);
  assert.deepEqual([seq('human_smokepuff_tele_appear'), seq('human_caststrike'), seq('human_stumble_back')], [803, 711, 846]);
  assert.deepEqual([spot('smokepuff'), spot('fireblast_casting'), spot('fireblast_travel'), spot('fireblast_impact')], [86, 129, 130, 131]);
  const rows = { graphics: [], sounds: [], projectiles: [], npcAnims: [], npcGraphics: [], anims: [] };
  for (const f of [a, b]) {
    const sender = f.player.getPacketSender();
    for (const [method, list] of [['sendGraphic', rows.graphics], ['sendAreaSound', rows.sounds], ['sendProjectile', rows.projectiles]]) {
      const original = sender[method].bind(sender);
      sender[method] = (...args) => { list.push({ player: f.player.getUsername(), args, turn: h.now() }); return original(...args); };
    }
  }
  const npcAnimation = core.NPC.prototype.performAnimation, npcGraphic = core.NPC.prototype.performGraphic;
  t.mock.method(core.NPC.prototype, 'performAnimation', function(animation) {
    if (this.getId() === 3448) rows.npcAnims.push({ id: animation.getId(), turn: h.now() });
    return Reflect.apply(npcAnimation, this, [animation]);
  });
  t.mock.method(core.NPC.prototype, 'performGraphic', function(graphic) {
    if (this.getId() === 3448) rows.npcGraphics.push({ id: graphic.id, height: graphic.height, turn: h.now() });
    return Reflect.apply(npcGraphic, this, [graphic]);
  });
  const animation = a.player.performAnimation;
  a.player.performAnimation = anim => { rows.anims.push({ id: anim.getId(), delay: anim.getDelay(), turn: h.now() }); return animation(anim); };
  const camera = [], cam = a.player.getPacketSender();
  for (const method of ['sendCameraMoveTo', 'sendCameraLookAt', 'sendCameraReset']) {
    const original = cam[method].bind(cam);
    cam[method] = (...args) => { camera.push([method.slice(10), ...args.slice(0, 3), h.now()]); return original(...args); };
  }
  await h.operate(a, h.door, 'Open');
  // Smoke and camera with the click, he the tick after (rsprox.com 20d69018 t920-921, 7746f46d t2037-2038).
  const handled = h.now(); assert.equal(h.own(a) === undefined, true);
  h.turns();
  const appeared = h.now(), npc = h.own(a), tile = npc.getLocation(), start = a.player.getLocation().clone();
  let force = null, forceTurn = null;
  for (let turn = 0; turn < 12; turn++) {
    h.turns();
    if (!force && a.player.getForceMovement()) { force = a.player.getForceMovement(); forceTurn = h.now(); }
  }
  const at = row => [row.args[1].getX(), row.args[1].getY()];
  const smoke = rows.graphics.filter(row => row.args[0].id === 86);
  assert.deepEqual(smoke.map(row => [row.player, row.turn, ...at(row)]), [[a.player.getUsername(), handled, tile.getX(), tile.getY()]], 'smokepuff on his tile, owner only');
  assert.deepEqual(rows.npcAnims.filter(row => row.id === 803).map(row => row.turn), [appeared], 'appears as he is added');
  assert.deepEqual(rows.sounds.filter(row => [1930, 1629].includes(row.args[0])).map(row => [row.player, row.args[0], row.turn]),
    [[a.player.getUsername(), 1930, handled], [a.player.getUsername(), 1629, appeared]]);
  const lines = h.speech.filter(row => row.npc === npc);
  assert.deepEqual(lines.map(row => row.text), ['You will not pass!', 'Amitus! Setitii!']);
  assert.equal(lines[0].turn, appeared + 2, 'first line 2 ticks after he appears');
  const blastTurn = lines[1].turn;
  assert.ok(rows.npcAnims.some(row => row.id === 711 && row.turn === blastTurn), 'human_caststrike with the line');
  assert.deepEqual(rows.npcGraphics.filter(row => row.id === 129 && row.turn === blastTurn).map(row => row.height), [92]);
  assert.deepEqual(rows.projectiles.filter(row => row.args[4] === 130 && row.turn <= forceTurn).map(row => [row.player, row.args[4], row.args[1].getX(), row.args[1].getY(), row.args[3], row.args[8], row.turn]),
    [[a.player.getUsername(), 130, 2646, 9870, 130, 76, blastTurn]], 'fire blast travels to the door');
  const impact = rows.graphics.filter(row => row.args[0].id === 131 && row.turn <= forceTurn);
  assert.deepEqual(impact.map(row => [...at(row), row.args[0].delay, row.args[0].height, row.turn]), [[2646, 9870, 130, 124, blastTurn]]);
  assert.deepEqual(rows.sounds.filter(row => [155, 156].includes(row.args[0]) && row.turn <= forceTurn).map(row => [row.args[0], row.args[5], row.turn]),
    [[155, 0, blastTurn], [156, 124, blastTurn]]);
  assert.ok(force, 'knock-back force move');
  assert.deepEqual([force.getSpeed(), force.getReverseSpeed(), force.getDirection(), force.getAnimation()], [30, 56, 0, 846]);
  assert.deepEqual(rows.anims.filter(row => row.id === 846).map(row => [row.delay, row.turn]), [[30, forceTurn]], 'stumbles back at delay 30');
  assert.deepEqual(ikovAt(a.player), [start.getX(), start.getY() - 1, 0]);
  // The user's rev 243 capture ticks 1353-1363, from his appearance (1354): the camera cuts to (2641,9868) a tick
  // before he appears, looks at the door, pans to him; again on his first line (+2), to the
  // door a tick after his second (+4), and resets 3 ticks after the knock-back (+9).
  assert.equal(blastTurn - appeared, 3, 'his second line a tick after the first');
  assert.equal(forceTurn - appeared, 6, 'knocked back 3 ticks after it');
  for (let turn = 0; turn < 6; turn++) h.turns();
  assert.deepEqual(camera.map(([method, ...rest]) => method === 'Reset' ? [method, rest.at(-1) - appeared] : [method, ...rest.slice(0, 3), rest[3] - appeared]), [
    ['MoveTo', 2641, 9868, 1000, -1], ['LookAt', 2646, 9870, 50, -1], ['LookAt', 2646, 9866, 50, -1],
    ['LookAt', 2646, 9866, 50, 2], ['LookAt', 2646, 9870, 50, 4], ['Reset', 9]]);
  const scene = row => row.player === b.player.getUsername() && row.turn <= forceTurn && [86, 131, 1930, 1629, 155, 156].includes(row.args[0]?.id ?? row.args[0]);
  assert.equal(rows.graphics.some(scene) || rows.sounds.some(scene)
    || rows.projectiles.some(row => row.player === b.player.getUsername() && row.turn <= forceTurn && row.args[4] === 130), false, 'another player sees none of the scene effects');
});

// Wiki walkthrough: after the knock-back he "will not attack until you either attack him first or talk to him";
// recorded: knock-back 1360, the player's attack 1370, his first cast 1374 (the user's rev 243 capture TempleOfIkov).
test('Ikov Fire Warrior stays passive after his scene until he is challenged or attacked', async t => {
  for (const provoke of ['talk', 'attack']) {
    const h = ikovWarriorFixture(t), a = h.actor();
    await h.operate(a, h.door, 'Open'); h.turns(); const npc = h.own(a); assert.ok(npc);
    h.turns(12);
    const hp = a.player.getHitpoints();
    h.turns(40);
    assert.equal(h.own(a), npc); assert.equal(npc.getDefinition().isAggressive(), true, 'the definition alone would attack');
    assert.equal(npc.getCombat().getTarget() === null, true, 'left alone for 40 ticks');
    assert.equal(a.player.getHitpoints(), hp);
    if (provoke === 'talk') {
      const action = { player: a.player, npc, npcId: 3448, stepId: 'Ro3B9M' };
      PM.emitCustomEvent('npc-dialogue:action', action);
      assert.equal(action.handled, true);
    } else {
      const hit = new core.PendingHit(a.player, npc, core.CombatFactory.getMethod(a.player), { statusDamage: true, damage: 1, handleAfterHitEffects: true });
      core.CombatFactory.addPendingHit(hit);
      h.turns(4);
    }
    assert.equal(npc.getCombat().getTarget() === a.player, true, `${provoke} starts his attack`);
    PM.removeNpc(npc);
  }
});

// The user's rev 243 capture TempleOfIkov: last ice arrow 1430, his boast 1431 with no click and no ammo message, the
// arrow lands 1432 and he casts again 1434. Wiki walkthrough: out of ice arrows "he will stop the fight and boast".
test('Ikov Fire Warrior boasts a tick after the last ice arrow and stops the fight instead of boasting on every cast', async t => {
  for (const retaliate of [false, true]) {
    const h = ikovWarriorFixture(t), a = h.actor(), { player } = a;
    await h.operate(a, h.door, 'Open'); h.turns(); const npc = h.own(a); assert.ok(npc);
    h.turns(14);
    const skills = player.getSkillManager();
    skills.setMaxLevel(core.Skill.RANGED, 50); skills.setCurrentLevel(core.Skill.RANGED, 50, false);
    const I = core.ItemIdentifiers, worn = player.getEquipment();
    worn.setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.YEW_SHORTBOW, 1));
    worn.setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(I.ICE_ARROWS, 1));
    const style = core.WeaponInterfaces.SHORTBOW;
    player.setWeapon(style); player.setFightType(style.getFightType()[0]); core.BonusManager.update(player);
    player.setAutoRetaliate(retaliate);
    const said = [], send = player.sendMessage.bind(player);
    player.sendMessage = text => { said.push(String(text)); return send(text); };
    npc.setHitpoints(59);
    player.getCombat().attack(npc);
    let shot = null; const boasts = [], targeted = [];
    for (let turn = 0; turn < 60; turn++) {
      h.turns();
      if (shot === null && !(worn.get(core.Equipment.AMMUNITION_SLOT)?.getId() > 0)) shot = h.now();
      if (/^Your puny weapons do nothing/.test(player.getDialogueManager().getCurrent()?.getText?.()?.replace(/\s+/g, ' ') ?? '')) {
        boasts.push(h.now()); targeted.push(npc.getCombat().getTarget() === player);
        player.getDialogueManager().advance();
      }
    }
    assert.ok(shot !== null, 'the arrow was fired');
    assert.equal(boasts[0] - shot, 1, 'his boast the next tick');
    assert.equal(targeted[0], false, 'he stops the fight with it');
    assert.equal(said.some(text => /no ammo left/.test(text)), false, 'no empty-quiver message');
    // The landed arrow restarts him; with auto-retaliate on, each of the two casts he then gets off draws one more
    // refused attack, and that ends it.
    assert.equal(boasts.length, retaliate ? 3 : 1);
    if (retaliate) assert.equal(npc.getCombat().getTarget() === null, true, 'passive again');
    PM.removeNpc(npc);
  }
});

test('Ikov foreign death cannot credit a live encounter and relocated authorized carry still restores shared93', async t => {
  const h = ikovWarriorFixture(t), a = h.actor(), b = h.actor();
  await h.operate(a, h.door, 'Open'); h.turns(); const npc = h.own(a); assert.ok(npc); h.turns(10);
  const foreign = PM.spawnNpc({ id: 3448, x: 2647, y: 9867, z: 0, owner: b.player, ownerOnly: true });
  assert.ok(foreign); t.after(() => PM.removeNpc(foreign));
  PM.emitNpcDeath({ killer: a.player, npc: foreign, npcId: 3448 }); // explicit negative event boundary, not death proof
  assert.equal(warriorDefeated(a), 0); assert.equal(h.own(a), npc);
  await h.lethalOwnedQueue(a, npc); assert.equal(warriorDefeated(a), 1); h.turns(4);
  await h.operate(a, h.closed(), 'Open'); const force = a.player.getForceMovement(); assert.ok(force);
  const destination = new core.Location(2664, 3420, 0);
  a.player.moveTo(destination); h.turns(4);
  assert.deepEqual(ikovAt(a.player), [2664, 3420, 0], 'stale carry cannot transport a relocated owner from old coordinates');
  assert.equal(a.player.getForceMovement(), null); h.closed();
  assert.equal(warriorDefeated(b), 0);
  assert.equal(b.player.hasFlag('movement:ignore-clipping'), false);
});

test('Ikov owned playback and retreat cancellation preserve replacement owners and permit a fresh encounter after interruption', async t => {
  const h = ikovWarriorFixture(t), a = h.actor(), b = h.actor();
  function withoutWarriorAttacks(f, npc, check) {
    assert.equal(npc.getOwner(), f.player); assert.equal(npc.isOwnerOnly(), true);
    // Explicit test-only isolation of replacement cancellation from combat UI
    // interruption: discard already incoming hits, pause only this NPC's attack
    // producer for the assertion window, and restore it even on failure.
    const combat = npc.getCombat(), original = combat.postMovementProcess;
    f.player.getCombat().getHitQueue().clearIncoming();
    const attack = t.mock.method(combat, 'postMovementProcess', () => {});
    const hp = f.player.getHitpoints();
    try { check(); assert.equal(f.player.getHitpoints(), hp); }
    finally { attack.mock.restore(); assert.equal(combat.postMovementProcess, original); }
  }
  await h.operate(a, h.door, 'Open'); h.turns(); const npc = h.own(a); assert.ok(npc);
  for (let turn = 0; turn < 8 && !h.speech.some(row => row.npc === npc); turn++) h.turns();
  assert.deepEqual(h.speech.filter(row => row.npc === npc).map(row => row.text), ['You will not pass!']);
  const manager = a.player.getDialogueManager(), sceneEntry = manager.getCurrent(), sceneOwner = manager.getOwner();
  const replacementOwner = {}, replacement = new core.StatementDialogue(0, 'Unrelated replacement dialogue.');
  manager.startDialogues(new core.DialogueChainBuilder().add(replacement), replacementOwner);
  assert.notEqual(replacement, sceneEntry); assert.notEqual(replacementOwner, sceneOwner);
  assert.equal(manager.getCurrent(), replacement); assert.equal(manager.getOwner(), replacementOwner);
  withoutWarriorAttacks(a, npc, () => {
    h.turns(6);
    assert.equal(a.player.getDialogueManager().getCurrent(), replacement, 'scoped cancellation preserves the replacement chain');
    assert.equal(manager.getOwner(), replacementOwner, 'scoped cancellation preserves the replacement owner');
    assert.deepEqual(h.speech.filter(row => row.npc === npc).map(row => row.text), ['You will not pass!']);
  });
  a.player.closeInterruptibleInterfaces();
  await h.operate(a, h.closed(), 'Open'); h.turns(10);
  assert.deepEqual(h.speech.filter(row => row.npc === npc).map(row => row.text),
    ['You will not pass!', 'You will not pass!', 'Amitus! Setitii!'], 'a later real click can start a fresh scene after cancellation');
  await h.operate(b, h.closed(), 'Open'); h.turns(); const other = h.own(b); assert.ok(other);
  for (let turn = 0; turn < 8 && !h.speech.some(row => row.npc === other); turn++) h.turns();
  assert.deepEqual(h.speech.filter(row => row.npc === other).map(row => row.text), ['You will not pass!']);
  b.player.moveTo(new core.Location(2664, 3420, 0)); h.turns(6);
  assert.deepEqual(h.speech.filter(row => row.npc === other).map(row => row.text), ['You will not pass!']);
  assert.deepEqual(ikovAt(b.player), [2664, 3420, 0]); h.closed();
  const c = h.actor();
  await h.operate(c, h.door, 'Open'); h.turns(); const third = h.own(c); assert.ok(third);
  for (let turn = 0; turn < 12 && c.player.getForceMovement() == null; turn++) h.turns();
  const oldForce = c.player.getForceMovement(); assert.ok(oldForce, 'actual transcript retreat is pending');
  const start = c.player.getLocation().clone();
  const replacementForce = new core.ForceMovement(start.clone(), new core.Location(0, 0, 0), 0, 30, 2, -1);
  const replacementTask = new core.ForceMovementTask(c.player, 5, replacementForce);
  core.TaskManager.submit(replacementTask); t.after(() => replacementTask.stop());
  const retreatManager = c.player.getDialogueManager(), retreatEntry = retreatManager.getCurrent();
  const retreatOwner = retreatManager.getOwner(), replacementChainOwner = {};
  const replacementChain = new core.StatementDialogue(0, 'Replacement while retreat is pending.');
  retreatManager.startDialogues(new core.DialogueChainBuilder().add(replacementChain), replacementChainOwner);
  assert.notEqual(replacementChain, retreatEntry); assert.notEqual(replacementChainOwner, retreatOwner);
  assert.equal(retreatManager.getCurrent(), replacementChain);
  assert.equal(retreatManager.getOwner(), replacementChainOwner);
  withoutWarriorAttacks(c, third, () => {
    h.turns(2);
    assert.equal(c.player.getForceMovement(), replacementForce, 'cancelled old retreat preserves the exact replacement force');
    assert.equal(replacementTask.isRunning(), true); assert.deepEqual(ikovAt(c.player), [start.getX(), start.getY(), start.getZ()]);
    assert.equal(c.player.getDialogueManager().getCurrent(), replacementChain);
    assert.equal(retreatManager.getOwner(), replacementChainOwner);
  });
  replacementTask.stop(); c.player.closeInterruptibleInterfaces();
  const before = h.speech.filter(row => row.npc === third).length;
  await h.operate(c, h.closed(), 'Open'); h.turns(10);
  assert.deepEqual(h.speech.filter(row => row.npc === third).slice(before).map(row => row.text),
    ['You will not pass!', 'Amitus! Setitii!'], 'interrupted retreat was not marked successfully completed');
  h.closed();
});

function ikovBridgeFixture(t) {
  const h = ikovFixture(t), y = 9828, west = 2647, east = 2651;
  core.RegionManager.loadMapFiles(2649, y);
  const region = core.getTemplateRegion((41 << 8) | 153);
  assert.ok(region, 'current actual source region for the bridge');
  const span = [];
  for (let x = 2643; x <= 2655; x++)
    if (region.settings[(1 << 12) | ((x & 63) << 6) | (y & 63)] & 2) span.push(x);
  assert.deepEqual(span, [2646, 2647, 2648, 2649, 2650, 2651, 2652],
    'upper bridge settings independently bind both supplied banks');
  for (const x of [west, east]) assert.equal(core.RegionManager.blocked(new core.Location(x, y, 0), null), false);
  const walls = [2648, 2650].map(x => core.MapObjects.get(3550, new core.Location(x, y, 0), null));
  for (const [i, wall] of walls.entries()) {
    assert.ok(wall, 'real shared projected bridge wall');
    assert.deepEqual([wall.getId(), wall.getType(), wall.getFace(), ...ikovAt(wall)],
      [3550, 0, i === 0 ? 2 : 0, i === 0 ? 2648 : 2650, y, 0]);
    assert.equal(wall.getOwner(), null);
  }
  const signature = () => [9828, 9829].flatMap(row => [2648, 2649, 2650]
    .map(x => [x, row, core.RegionManager.getClipping(x, row, 0, null)]));
  const clips = signature(), actors = new Set(), walks = [];
  const emitWalk = PM.emitWalkRoute;
  t.mock.method(PM, 'emitWalkRoute', function(event) {
    const result = Reflect.apply(emitWalk, this, [event]);
    if (actors.has(event.player)) walks.push({ player: event.player, destination: { ...event.destination }, handled: event.handled });
    return result;
  });
  assert.equal(core.RegionManager.canMovestart(new core.Location(2650, y, 0),
    new core.Location(2649, y, 0), 1, 1, null), false, 'ordinary unprivileged path is clipped');
  function actor(worn = true) {
    const f = h.actor(0, walls[1], false, { stand: new core.Location(east, y, 0), hitpoints: 99 });
    actors.add(f.player);
    const boots = new core.Item(I.BOOTS_OF_LIGHTNESS, 1);
    assert.equal(core.ItemDefinition.forId(I.BOOTS_OF_LIGHTNESS).getEquipmentType().getSlot(),
      core.Equipment.FEET_SLOT, 'initial worn boots are actual equippable footwear');
    if (worn) f.player.getEquipment().setItem(core.Equipment.FEET_SLOT, boots);
    else f.player.getInventory().add(boots);
    f.player.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(I.PENDANT_OF_LUCIEN, 1));
    assert.equal(f.player.getHitpoints(), 99);
    assert.equal(f.player.getForceMovement() == null, true);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(f.player.getPrivateArea(), null);
    assert.ok(Number.isFinite(f.player.getCarriedWeightGrams()), 'real item-container inputs produce finite signed grams');
    assert.ok(Number.isFinite(f.player.getWeightKg()), 'display weight is finite');
    assert.equal(f.player.getWeightKg() < 0, worn, 'real worn-weight producer, not a getter stub');
    if (!worn) {
      assert.equal(f.player.getInventory().getAmount(I.BOOTS_OF_LIGHTNESS), 1);
      assert.ok(f.player.getCarriedWeightGrams() >= 0 && f.player.getWeightKg() >= 0, 'unsupported fixture has real nonnegative weight');
    }
    t.after(() => {
      assert.equal(core.TaskManager.hasActiveTask(f.player), false, 'fixture logout stopped its bridge and obstacle work');
      assert.equal(f.player.getAttribute('agility.obstacle') == null, true);
    });
    return f;
  }
  async function walk(f, x, turns = 0) {
    await f.connection.dispatch([{ type: 'move', worldX: x, worldY: y, modifierFlags: 0, run: false }]);
    h.turns(turns);
  }
  async function start(f) {
    await walk(f, west);
    for (let turn = 0; turn < 12 && !f.player.getAttribute('agility.obstacle'); turn++) h.turns();
    const task = f.player.getAttribute('agility.obstacle');
    assert.ok(task?.isRunning(), 'ordinary input reached its owned scripted bridge passage');
    assert.equal(task.player, f.player); assert.equal(f.player.getMovementQueue().isMovementBlocked(), true);
    return task;
  }
  function shared() {
    assert.deepEqual(signature(), clips, 'no shared collision edit for anyone');
    for (const [i, wall] of walls.entries())
      assert.equal(core.MapObjects.get(3550, wall.getLocation(), null), wall, 'same real shared wall remains');
  }
  t.after(shared);
  return { ...h, y, west, east, actor, walk, start, shared, walks };
}

test('Ikov documented negative worn weight crosses the actual bridge both ways through ordinary movement input', async t => {
  const h = ikovBridgeFixture(t), f = h.actor(), before = ikovItems(f.player);
  const boots = f.player.getEquipment().getItems()[core.Equipment.FEET_SLOT];
  assert.equal(boots.getId(), I.BOOTS_OF_LIGHTNESS);
  assert.ok(f.player.getCarriedWeightGrams() < -1000 && f.player.getWeightKg() < 0);
  await h.walk(f, h.west);
  const trace = [ikovAt(f.player)];
  for (let turn = 0; turn < 20; turn++) { h.turns(); trace.push(ikovAt(f.player)); }
  assert.ok(h.walks.some(row => row.player === f.player && row.destination.x === h.west && row.destination.y === h.y),
    'the genuine decoded movement reached the current native walk-route producer');
  // The feature-absence baseline must reach THIS target assertion with the
  // preceding actual cache/actor/equipment/input controls intact.
  assert.deepEqual(ikovAt(f.player), [h.west, h.y, 0], 'documented bridge crossing reaches the opposite bank');
  assert.ok(trace.some(at => at[0] >= 2646 && at[0] <= 2652), 'the actual bridge span was entered');
  assert.ok(trace.every(at => at[1] === h.y && at[2] === 0), 'no detour or plane change');
  assert.equal(f.player.getHitpoints(), 99); assert.deepEqual(ikovItems(f.player), before);
  h.shared();
  // Explicit carried-lever checkpoint, not a claim of natural lever acquisition.
  const grams = f.player.getCarriedWeightGrams();
  assert.equal(core.ItemDefinition.forId(I.LEVER).getWeight(), 56);
  f.player.getInventory().add(new core.Item(I.LEVER, 1));
  assert.equal(f.player.getInventory().getAmount(I.LEVER), 1, 'actual 56g checkpoint item was added');
  assert.equal(f.player.getCarriedWeightGrams(), grams + 56); assert.ok(f.player.getWeightKg() < 0);
  const returningItems = ikovItems(f.player);
  await h.walk(f, h.east, 20);
  assert.deepEqual(ikovAt(f.player), [h.east, h.y, 0]); assert.equal(f.player.getHitpoints(), 99);
  assert.deepEqual(ikovItems(f.player), returningItems);
  assert.equal(f.player.getForceMovement() == null, true);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false); h.shared();
});

test('Ikov bridge leaves a concurrent unsupported weight on its unchanged ordinary clipped route', async t => {
  const h = ikovBridgeFixture(t), light = h.actor(), other = h.actor(false);
  assert.ok(other.player.getCarriedWeightGrams() >= 0); const items = ikovItems(other.player);
  await h.walk(light, h.west); await h.walk(other, h.west);
  h.turns(20);
  assert.deepEqual(ikovAt(light.player), [h.west, h.y, 0]);
  assert.ok(other.player.getLocation().getX() >= 2650, 'another player receives no scripted wall crossing');
  assert.equal(other.player.getAttribute('agility.obstacle') == null, true);
  assert.equal(other.player.getHitpoints(), 99, 'this partial feature does not invent a heavy fall');
  assert.deepEqual(ikovItems(other.player), items); h.shared();
});

test('Ikov bridge distinguishes a superseded free approach from a walk rejected during its locked passage', async t => {
  const h = ikovBridgeFixture(t), f = h.actor();
  f.player.moveTo(new core.Location(2658, h.y, 0)); // Supplied initial free-approach setup.
  f.player.setRunning(true); h.turns();
  assert.equal(f.player.isNeedsPlacement(), false); assert.equal(f.player.isRunningReturn(), true);
  await h.walk(f, h.west, 1);
  assert.ok(f.player.getLocation().getX() > 2650, 'replacement is injected before the poll can start a locked crossing');
  assert.equal(f.player.getMovementQueue().getDestination()?.equals(new core.Location(2650, h.y, 0)), true);
  assert.equal(f.player.getAttribute('agility.obstacle') == null, true, 'actual free approach, not the arrival-on-edge boundary');
  await h.walk(f, h.east, 12);
  assert.deepEqual(ikovAt(f.player), [h.east, h.y, 0]); assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  const task = await h.start(f);
  await h.walk(f, h.east, 1);
  assert.equal(f.player.getAttribute('agility.obstacle'), task, 'blocked new walk does not bypass mobility or cancel the passage');
  h.turns(12); assert.deepEqual(ikovAt(f.player), [h.west, h.y, 0]);
  assert.equal(task.isRunning(), false); assert.equal(f.player.getMovementQueue().isMovementBlocked(), false); h.shared();
});

test('Ikov bridge approach preserves an ordinary walk across a real inventory Eat with a native control', async t => {
  const h = ikovBridgeFixture(t), crossing = h.actor(), control = h.actor();
  for (const f of [crossing, control]) {
    // Supplied initial position, running, food and HP. Complete real placement
    // before any ordinary input; no flag clearing or operation-time rescue.
    f.player.moveTo(new core.Location(2658, h.y, 0));
    f.player.setRunning(true);
    f.player.setHitpoints(90); f.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 90, false);
    f.player.getInventory().add(new core.Item(I.SHRIMPS, 1)); h.turns();
    assert.equal(f.player.isNeedsPlacement(), false); assert.equal(f.player.isRunningReturn(), true);
    assert.equal(f.player.getInventory().getAmount(I.SHRIMPS), 1);
    assert.ok(Number.isFinite(f.player.getCarriedWeightGrams()) && f.player.getWeightKg() < 0);
  }
  // Queue both inputs before one shared World turn: advancing a turn for each
  // actor would also advance the other actor's run toward its destination.
  await h.walk(crossing, h.west); await h.walk(control, h.east); h.turns();
  const goals = [crossing, control].map(f => f.player.getMovementQueue().getDestination()?.clone());
  const positions = [crossing, control].map(f => ikovAt(f.player));
  assert.deepEqual(positions, [[2656, h.y, 0], [2656, h.y, 0]], 'the actual native producer advanced two running tiles for both actors');
  assert.ok(goals[0] && goals[1]);
  assert.deepEqual(goals.map(at => [at.getX(), at.getY(), at.getZ()]), [[2650, h.y, 0], [h.east, h.y, 0]]);
  assert.ok(positions[0][0] > 2652 && positions[1][0] > 2653, 'both running paths still have room for the Eat turn');
  assert.equal(crossing.player.getAttribute('agility.obstacle') == null, true);
  for (const f of [crossing, control]) {
    const slot = f.player.getInventory().getSlotForItemId(I.SHRIMPS); assert.ok(slot >= 0);
    await f.connection.dispatch([{ type: 'inventory_action', widgetId: 3214, slot, itemId: I.SHRIMPS, option: 'Eat' }]);
  }
  h.turns();
  for (const [i, f] of [crossing, control].entries()) {
    assert.equal(f.player.getInventory().getAmount(I.SHRIMPS), 0, 'actual inventory action consumed the supplied food');
    assert.ok(f.player.getHitpoints() > 90, 'actual food action healed the actor');
    assert.equal(f.player.getMovementQueue().getDestination()?.equals(goals[i]), true,
      'Eat preserves a still-live native destination before arrival');
    assert.ok(f.player.getLocation().getX() < positions[i][0], 'actual running continues on both routes');
    assert.equal(f.player.isRunningReturn(), true); assert.ok(f.player.getWeightKg() < 0);
  }
  h.turns(20);
  assert.deepEqual(ikovAt(crossing.player), [h.west, h.y, 0]);
  assert.deepEqual(ikovAt(control.player), [h.east, h.y, 0]);
  assert.equal(control.player.getAttribute('agility.obstacle') == null, true);
  assert.equal(crossing.player.getMovementQueue().isMovementBlocked(), false); h.shared();
});

test('Ikov bridge cancellation preserves exact replacement obstacle force and movement holds', async t => {
  const h = ikovBridgeFixture(t), f = h.actor(), other = h.actor();
  const old = await h.start(f), at = f.player.getLocation().clone();
  const force = new core.ForceMovement(at.clone(), new core.Location(0, 0, 0), 0, 30, 2, -1);
  const foreignForce = new core.ForceMovementTask(f.player, 5, force);
  core.TaskManager.submit(foreignForce); t.after(() => foreignForce.stop());
  h.turns();
  assert.equal(old.isRunning(), false); assert.equal(f.player.getForceMovement(), force);
  assert.equal(foreignForce.isRunning(), true); assert.deepEqual(ikovAt(f.player), [at.getX(), at.getY(), at.getZ()]);
  foreignForce.stop();
  await h.walk(f, h.west, 12);
  assert.deepEqual(ikovAt(f.player), [h.west, h.y, 0], 'fresh ordinary movement recovers after the actual foreign force is stopped');
  const oldOther = await h.start(other), otherAt = ikovAt(other.player);
  const runner = require('../plugins/skills/agility/ObstacleRunner.Agility');
  const replacement = runner.run({ player: other.player }, [{ wait: 30 }]);
  t.after(() => replacement.stop());
  h.turns();
  assert.equal(oldOther.isRunning(), false); assert.equal(replacement.isRunning(), true);
  assert.equal(other.player.getAttribute('agility.obstacle'), replacement);
  assert.equal(other.player.getMovementQueue().isMovementBlocked(), true); assert.deepEqual(ikovAt(other.player), otherAt);
  replacement.stop();
  await h.walk(other, h.east, 12);
  assert.deepEqual(ikovAt(other.player), [h.east, h.y, 0], 'fresh ordinary movement recovers after replacement obstacle work ends');
  // Controlled ownership probes: BUSY replacement and movement-hold replacement
  // are independent events, not normal player actions.
  const busyOnly = h.actor(), oldBusy = await h.start(busyOnly), busyQueue = busyOnly.player.getMovementQueue();
  const heldGeneration = busyQueue.getBlockMovementGeneration();
  const holder = new core.Task(30, busyOnly.player, false); holder.execute = () => {};
  core.TaskManager.submit(holder); busyOnly.player.setAttribute('agility.obstacle', holder);
  try {
    h.turns();
    assert.equal(oldBusy.isRunning(), false); assert.equal(holder.isRunning(), true);
    assert.equal(busyOnly.player.getAttribute('agility.obstacle'), holder);
    assert.equal(busyQueue.isMovementBlocked(), false, 'BUSY-only replacement does not leak the old bridge hold');
    assert.notEqual(busyQueue.getBlockMovementGeneration(), heldGeneration, 'owned hold was actually released');
  } finally {
    if (busyOnly.player.getAttribute('agility.obstacle') === holder) busyOnly.player.setAttribute('agility.obstacle', null);
    holder.stop();
  }
  const holdOnly = h.actor(), oldHold = await h.start(holdOnly), holdQueue = holdOnly.player.getMovementQueue();
  holdQueue.setBlockMovement(true); const newGeneration = holdQueue.getBlockMovementGeneration();
  try {
    h.turns();
    assert.equal(oldHold.isRunning(), false); assert.equal(holdOnly.player.getAttribute('agility.obstacle') == null, true);
    assert.equal(holdQueue.isMovementBlocked(), true, 'a genuinely new hold is not the bridge hold');
    assert.equal(holdQueue.getBlockMovementGeneration(), newGeneration);
  } finally {
    if (holdQueue.getBlockMovementGeneration() === newGeneration) holdQueue.setBlockMovement(false);
  }
  h.shared();
});

test('Ikov bridge relocation and actual logout stop the owned passage without an extra endpoint jump', async t => {
  const h = ikovBridgeFixture(t), f = h.actor(), g = h.actor(), k = h.actor();
  const moved = await h.start(f); f.player.moveTo(new core.Location(2664, 3420, 0)); h.turns(3);
  assert.equal(moved.isRunning(), false); assert.deepEqual(ikovAt(f.player), [2664, 3420, 0]);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  const logoutTask = await h.start(g), logoutAt = ikovAt(g.player);
  assert.equal(logoutAt[0], 2649, 'actual immediate first step is between the real walls');
  g.player.onLogout(); // Real method/area/logouthooks; registered test actor and persistence skip remain supplied.
  h.turns(3); assert.equal(logoutTask.isRunning(), false); assert.deepEqual(ikovAt(g.player), logoutAt);
  assert.equal(g.player.getMovementQueue().isMovementBlocked(), false);
  // The world no longer runs a player who has left it (hasLeftWorld), and a login builds a new Player. The test walks
  // this one on from where the logout left it, so it is made a player of the world again.
  g.player.leftWorld = false; g.player.loggingOut = false; g.player.getCombat().leftWorld = false;
  h.turns();
  assert.equal(g.player.getArea()?.constructor.name, 'TempleOfIkovIceChests', 'registered fixture re-enters through World processing');
  await h.walk(g, h.west, 12);
  assert.deepEqual(ikovAt(g.player), [h.west, h.y, 0], 'ordinary click resumes from observed logout position without placement rescue');
  const fastTask = await h.start(k), fastAt = ikovAt(k.player);
  assert.equal(fastAt[0], 2649);
  require('../plugins/skills/agility/ObstacleRunner.Agility').completeNow(k.player); // Existing logout obstacle boundary.
  h.turns(3); assert.equal(fastTask.isRunning(), false); assert.deepEqual(ikovAt(k.player), fastAt);
  assert.equal(k.player.getMovementQueue().isMovementBlocked(), false);
  await h.walk(k, h.east, 12);
  assert.deepEqual(ikovAt(k.player), [h.east, h.y, 0], 'ordinary reverse click resumes from observed abort position');
  h.shared();
});

test('Ikov bridge only claims its mapped row destination and uses a real nearby approach', async t => {
  const h = ikovBridgeFixture(t), f = h.actor(), other = h.actor();
  await h.walk(f, 2655, 8);
  assert.deepEqual(ikovAt(f.player), [2655, h.y, 0]); assert.equal(f.player.getAttribute('agility.obstacle') == null, true);
  const outsideRow = new core.Location(2654, 9830, 0);
  assert.equal(core.RegionManager.blocked(outsideRow, null), false);
  await f.connection.dispatch([{ type: 'move', worldX: 2654, worldY: 9830, modifierFlags: 0, run: false }]);
  for (let turn = 0; turn < 8; turn++) { h.turns(); assert.equal(f.player.getAttribute('agility.obstacle') == null, true); }
  assert.deepEqual(ikovAt(f.player), [2654, 9830, 0]);
  await h.walk(f, h.west, 20);
  assert.deepEqual(ikovAt(f.player), [h.west, h.y, 0], 'ordinary nearby route approaches the actual bank before crossing');
  await other.connection.dispatch([{ type: 'move', worldX: h.west, worldY: 9830, modifierFlags: 0, run: false }]);
  for (let turn = 0; turn < 20; turn++) { h.turns(); assert.equal(other.player.getAttribute('agility.obstacle') == null, true,
    'an off-row destination is left to ordinary native routing'); }
  h.shared();
});

test('Ikov bridge returns to its remembered entry after real boot removal in either direction', async t => {
  const h = ikovBridgeFixture(t), bootsId = I.BOOTS_OF_LIGHTNESS;
  for (const westward of [true, false]) {
    const f = h.actor(), entry = westward ? 2650 : 2648, target = westward ? h.west : h.east;
    if (!westward) {
      f.player.moveTo(new core.Location(h.west, h.y, 0)); h.turns(); // Actual initial placement completes before input.
      assert.equal(f.player.isNeedsPlacement(), false);
    }
    const initialItems = ikovItems(f.player), initialGrams = f.player.getCarriedWeightGrams();
    assert.ok(Number.isFinite(initialGrams) && f.player.getWeightKg() < 0);
    assert.ok(f.player.getInventory().getFreeSlots() > 0);
    assert.equal(core.ItemDefinition.forId(bootsId).getWeight(), 340);
    await h.walk(f, target);
    for (let turn = 0; turn < 8 && f.player.getLocation().getX() !== entry; turn++) h.turns();
    assert.deepEqual(ikovAt(f.player), [entry, h.y, 0]);
    assert.equal(f.player.getAttribute('agility.obstacle') == null, true);
    // Actual World order: first owned step to2649, then genuine equipment removal.
    await f.connection.dispatch([{ type: 'widget_action', widgetId: (387 << 16) | 23,
      groupId: 387, childId: 23, buttonNum: 1 }]);
    h.turns();
    const task = f.player.getAttribute('agility.obstacle');
    assert.ok(task?.isRunning()); assert.deepEqual(ikovAt(f.player), [2649, h.y, 0]);
    assert.equal(f.player.getEquipment().getItems()[core.Equipment.FEET_SLOT].getId(), -1);
    assert.equal(f.player.getInventory().getAmount(bootsId), 1);
    assert.equal(f.player.getCarriedWeightGrams(), initialGrams + 4535 + 340);
    assert.ok(f.player.getWeightKg() >= 0);
    h.turns();
    assert.deepEqual(ikovAt(f.player), [entry, h.y, 0], 'one normal step returns to the actual pre-entry side, never across');
    assert.equal(task.isRunning(), false); assert.equal(f.player.getAttribute('agility.obstacle') == null, true);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false); assert.equal(f.player.getHitpoints(), 99);
    await h.walk(f, target, 8);
    assert.deepEqual(ikovAt(f.player), [entry, h.y, 0], 'fresh ineligible input has no free crossing');
    const slot = f.player.getInventory().getSlotForItemId(bootsId); assert.ok(slot >= 0);
    await f.connection.dispatch([{ type: 'inventory_action', widgetId: 3214, slot, itemId: bootsId, option: 'Wear' }]);
    h.turns();
    assert.equal(f.player.getEquipment().getItems()[core.Equipment.FEET_SLOT].getId(), bootsId);
    assert.equal(f.player.getInventory().getAmount(bootsId), 0); assert.equal(f.player.getCarriedWeightGrams(), initialGrams);
    assert.deepEqual(ikovAt(f.player), [entry, h.y, 0], 'ordinary re-wear does not resume the discarded click');
    await h.walk(f, target, 12);
    assert.deepEqual(ikovAt(f.player), [target, h.y, 0]); assert.deepEqual(ikovItems(f.player), initialItems);
    assert.equal(f.player.getHitpoints(), 99); assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  }
  h.shared();
});

test('Ikov bridge abort return yields to an actual replacement force without moving foreign work', async t => {
  const h = ikovBridgeFixture(t), f = h.actor(), bootsId = I.BOOTS_OF_LIGHTNESS;
  const old = await h.start(f);
  assert.deepEqual(ikovAt(f.player), [2649, h.y, 0]);
  await f.connection.dispatch([{ type: 'widget_action', widgetId: (387 << 16) | 23,
    groupId: 387, childId: 23, buttonNum: 1 }]);
  h.turns();
  assert.deepEqual(ikovAt(f.player), [2648, h.y, 0]);
  assert.equal(f.player.getEquipment().getItems()[core.Equipment.FEET_SLOT].getId(), -1);
  assert.equal(f.player.getInventory().getAmount(bootsId), 1); assert.ok(f.player.getWeightKg() >= 0);
  h.turns();
  assert.equal(old.isRunning(), true); assert.deepEqual(ikovAt(f.player), [2649, h.y, 0], 'actual normal abort-return step is still owned');
  const at = f.player.getLocation().clone();
  const force = new core.ForceMovement(at.clone(), new core.Location(0, 0, 0), 0, 30, 2, -1);
  const replacement = new core.ForceMovementTask(f.player, 5, force);
  core.TaskManager.submit(replacement); t.after(() => replacement.stop());
  h.turns();
  assert.equal(old.isRunning(), false); assert.equal(replacement.isRunning(), true);
  assert.equal(f.player.getForceMovement(), force); assert.deepEqual(ikovAt(f.player), [2649, h.y, 0]);
  assert.equal(f.player.getAttribute('agility.obstacle') == null, true);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false); assert.equal(f.player.getHitpoints(), 99);
  replacement.stop();
  await h.walk(f, h.west, 4);
  assert.deepEqual(ikovAt(f.player), [2650, h.y, 0], 'after foreign work ends an ineligible fresh click returns only to the remembered origin');
  h.turns(8); assert.deepEqual(ikovAt(f.player), [2650, h.y, 0], 'return neither grants a crossing nor resumes the discarded click');
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false); h.shared();
});

test('Ikov bridge uses the attributed review endpoints on row9828 and consumes the original destination', async t => {
  const h = ikovBridgeFixture(t), f = h.actor();
  await h.walk(f, 2648, 16);
  assert.deepEqual(ikovAt(f.player), [2647, 9828, 0], 'review 5911243892 requested west endpoint despite the2648 click');
  h.turns(4); assert.deepEqual(ikovAt(f.player), [2647, 9828, 0], 'original westward click is not resumed');
  await h.walk(f, 2655, 16);
  assert.deepEqual(ikovAt(f.player), [2651, 9828, 0], 'review 5911243892 requested east endpoint despite the2655 click');
  h.turns(4); assert.deepEqual(ikovAt(f.player), [2651, 9828, 0], 'original eastward click is not resumed');
  // An initial adjacent-row setup approaches the supported crossing row. This
  // is a review-request implementation model, not evidence that9829 never crosses in retail.
  const adjacent = h.actor();
  adjacent.player.moveTo(new core.Location(2653, 9829, 0)); h.turns();
  assert.equal(adjacent.player.isNeedsPlacement(), false);
  await adjacent.connection.dispatch([{ type: 'move', worldX: 2648, worldY: 9829, modifierFlags: 0, run: false }]);
  h.turns(20); assert.deepEqual(ikovAt(adjacent.player), [2647, 9828, 0]);
  h.shared();
});

test('Ikov bridge origin survives the actual PlayerSave contract and permits only safe fresh-player recovery', async t => {
  const h = ikovBridgeFixture(t), old = h.actor(), key = 'temple-of-ikov:bridge-origin';
  const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
  await h.walk(old, h.west);
  for (let turn = 0; turn < 8 && old.player.getLocation().getX() !== 2650; turn++) h.turns();
  assert.deepEqual(ikovAt(old.player), [2650, h.y, 0]);
  await old.connection.dispatch([{ type: 'widget_action', widgetId: (387 << 16) | 23,
    groupId: 387, childId: 23, buttonNum: 1 }]);
  h.turns();
  assert.deepEqual(ikovAt(old.player), [2649, h.y, 0]); assert.ok(old.player.getWeightKg() >= 0);
  assert.equal(old.player.getEquipment().getItems()[core.Equipment.FEET_SLOT].getId(), -1);
  assert.equal(old.player.getInventory().getAmount(I.BOOTS_OF_LIGHTNESS), 1);
  assert.deepEqual(old.player.getAttribute(key), { version: 1, entryX: 2650 }, 'actual pre-entry provenance exists before logout');
  old.player.onLogout(); // Existing cleanup order, persistence-skip fixture; no SQLite/auth claim.
  assert.deepEqual(ikovAt(old.player), [2649, h.y, 0]);
  const save = PlayerSave.fromPlayer(old.player);
  assert.notEqual(save.position, old.player.getLocation(), 'save clones the actual gap position');
  assert.deepEqual(ikovAt({ getLocation: () => save.position }), [2649, h.y, 0]);
  assert.deepEqual(save.attributes[key], { version: 1, entryX: 2650 });
  assert.notEqual(save.attributes[key], old.player.getAttribute(key), 'attribute provenance is cloned by the real save contract');
  const fresh = h.actor();
  assert.notEqual(fresh.player, old.player); assert.deepEqual(ikovAt(fresh.player), [h.east, h.y, 0]);
  assert.ok(fresh.player.getWeightKg() < 0); assert.equal(fresh.player.getAttribute(key) ?? 0, 0);
  save.applyToPlayer(fresh.player);
  assert.deepEqual(ikovAt(fresh.player), [2649, h.y, 0], 'actual applyToPlayer restored the saved position, without placement rescue');
  assert.deepEqual(fresh.player.getAttribute(key), { version: 1, entryX: 2650 });
  assert.equal(fresh.player.getEquipment().getItems()[core.Equipment.FEET_SLOT].getId(), -1);
  assert.equal(fresh.player.getInventory().getAmount(I.BOOTS_OF_LIGHTNESS), 1); assert.ok(fresh.player.getWeightKg() >= 0);
  await h.walk(fresh, h.west, 4);
  assert.deepEqual(ikovAt(fresh.player), [2650, h.y, 0], 'the new destination cannot change the saved entry or grant an ineligible crossing');
  assert.equal(fresh.player.getAttribute(key), 0); assert.equal(fresh.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(PlayerSave.fromPlayer(fresh.player).attributes[key], undefined, 'completed recovery clears provenance and default0 is omitted from saves');
  h.shared();
});

test('Ikov bridge rejects absent or stale provenance without inventing a start from a new click', async t => {
  const h = ikovBridgeFixture(t), absent = h.actor(), stale = h.actor(), moved = h.actor();
  const key = 'temple-of-ikov:bridge-origin';
  // Explicit negative-control initial placement; there was no passage origin.
  absent.player.moveTo(new core.Location(2649, h.y, 0)); h.turns();
  assert.equal(absent.player.isNeedsPlacement(), false);
  assert.equal(absent.player.getAttribute(key) ?? 0, 0);
  await h.walk(absent, h.west, 6);
  assert.ok(h.walks.some(row => row.player === absent.player && row.destination.x === h.west), 'absence refusal is reached through the actual native route, not a placement-dropped click');
  assert.deepEqual(ikovAt(absent.player), [2649, h.y, 0]); assert.equal(absent.player.getAttribute('agility.obstacle') == null, true);
  const task = await h.start(stale);
  assert.deepEqual(stale.player.getAttribute(key), { version: 1, entryX: 2650 });
  const serial = stale.player.getTeleportSerial();
  stale.player.moveTo(stale.player.getLocation().clone()); // Controlled serial invalidation at the same position.
  assert.notEqual(stale.player.getTeleportSerial(), serial);
  h.turns(); assert.equal(task.isRunning(), false); assert.equal(stale.player.getAttribute(key), 0);
  await h.walk(stale, h.west, 6);
  assert.deepEqual(ikovAt(stale.player), [2649, h.y, 0]); assert.equal(stale.player.getAttribute('agility.obstacle') == null, true);
  const movedTask = await h.start(moved);
  moved.player.moveTo(new core.Location(2654, h.y, 0)); h.turns();
  assert.equal(movedTask.isRunning(), false); assert.equal(moved.player.getAttribute(key), 0, 'leaving the actual gap invalidates old provenance');
  h.shared();
});

test('Ikov bridge holds arrival-turn queued clicks through both endpoints and releases for a later fresh click', async t => {
  const h = ikovBridgeFixture(t);
  for (const westward of [true, false]) {
    const f = h.actor(), target = westward ? h.west : h.east;
    const penultimate = westward ? 2648 : 2650, nearEdge = westward ? 2648 : 2650;
    if (!westward) {
      f.player.moveTo(new core.Location(h.west, h.y, 0)); h.turns();
      assert.equal(f.player.isNeedsPlacement(), false);
    }
    assert.ok(Number.isFinite(f.player.getCarriedWeightGrams()) && f.player.getWeightKg() < 0);
    await h.walk(f, target);
    for (let turn = 0; turn < 12 && !f.player.getAttribute('agility.obstacle'); turn++) h.turns();
    const task = f.player.getAttribute('agility.obstacle'); assert.ok(task?.isRunning());
    for (let turn = 0; turn < 8 && f.player.getLocation().getX() !== penultimate; turn++) h.turns();
    assert.deepEqual(ikovAt(f.player), [penultimate, h.y, 0]);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), true);
    const routed = h.walks.filter(row => row.player === f.player).length;
    // This is a genuine ordinary move queued before the TaskManager turn that
    // reaches the endpoint. It would be a valid same-side bank-to-edge walk.
    await h.walk(f, nearEdge); h.turns();
    assert.deepEqual(ikovAt(f.player), [target, h.y, 0]);
    assert.equal(f.player.getAttribute('agility.obstacle'), task);
    assert.equal(task.isRunning(), true);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), true,
      'attributed review 5911478216 arrival hold includes this packet-processing boundary');
    assert.equal(h.walks.filter(row => row.player === f.player).length, routed,
      'the arrival-turn click is rejected by real mobility before native route dispatch');
    h.turns();
    assert.equal(task.isRunning(), false); assert.equal(f.player.getAttribute('agility.obstacle') == null, true);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    h.turns(3); assert.deepEqual(ikovAt(f.player), [target, h.y, 0], 'dropped arrival input never becomes an endpoint tail');
    await h.walk(f, nearEdge, 2);
    assert.deepEqual(ikovAt(f.player), [nearEdge, h.y, 0], 'a later fresh ordinary click works after the hold is released');
    assert.ok(h.walks.filter(row => row.player === f.player).length > routed);
    assert.equal(f.player.getHitpoints(), 99);
  }
  h.shared();
});

test('Ikov bridge arrival hold preserves replacement ownership and does not return after post-arrival boot removal', async t => {
  const h = ikovBridgeFixture(t), f = h.actor(), other = h.actor();
  const initialGrams = f.player.getCarriedWeightGrams();
  assert.ok(Number.isFinite(initialGrams) && f.player.getWeightKg() < 0);
  const task = await h.start(f);
  for (let turn = 0; turn < 8 && f.player.getLocation().getX() !== 2648; turn++) h.turns();
  assert.deepEqual(ikovAt(f.player), [2648, h.y, 0]); assert.ok(f.player.getWeightKg() < 0);
  await f.connection.dispatch([{ type: 'widget_action', widgetId: (387 << 16) | 23,
    groupId: 387, childId: 23, buttonNum: 1 }]);
  h.turns();
  assert.deepEqual(ikovAt(f.player), [h.west, h.y, 0]);
  assert.equal(f.player.getInventory().getAmount(I.BOOTS_OF_LIGHTNESS), 1);
  assert.equal(f.player.getEquipment().getItems()[core.Equipment.FEET_SLOT].getId(), -1);
  assert.equal(f.player.getCarriedWeightGrams(), initialGrams + 4535 + 340); assert.ok(f.player.getWeightKg() >= 0);
  assert.equal(f.player.getAttribute('agility.obstacle'), task); assert.equal(f.player.getMovementQueue().isMovementBlocked(), true);
  h.turns();
  assert.equal(task.isRunning(), false); assert.deepEqual(ikovAt(f.player), [h.west, h.y, 0],
    'eligibility lost after the actual arrival does not invent a return across the completed span');
  assert.equal(f.player.getAttribute('agility.obstacle') == null, true);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  const old = await h.start(other);
  for (let turn = 0; turn < 8 && other.player.getLocation().getX() !== h.west; turn++) h.turns();
  assert.deepEqual(ikovAt(other.player), [h.west, h.y, 0]); assert.equal(old.isRunning(), true);
  const runner = require('../plugins/skills/agility/ObstacleRunner.Agility');
  const replacement = runner.run({ player: other.player }, [{ wait: 20 }]); t.after(() => replacement.stop());
  const generation = other.player.getMovementQueue().getBlockMovementGeneration();
  h.turns();
  assert.equal(old.isRunning(), false); assert.equal(replacement.isRunning(), true);
  assert.equal(other.player.getAttribute('agility.obstacle'), replacement);
  assert.equal(other.player.getMovementQueue().isMovementBlocked(), true);
  assert.equal(other.player.getMovementQueue().getBlockMovementGeneration(), generation);
  assert.deepEqual(ikovAt(other.player), [h.west, h.y, 0]);
  replacement.stop(); h.shared();
});

// Guide oldid15363124: cross, take the world lever, return, fit, then Pull.
// Initial stage10/east-bank start/boots/pendant/99HP are supplied by the maintained
// fixture. Stock comes from the actual startup loader. This is a same-actor
// acquisition relation, not a natural quest start, authenticated save or retail fall proof.
test('Ikov ordinary crossing and registered lever Take conserve the same item through return and bracket Pull', async t => {
  const h = ikovBridgeFixture(t);
  const { GroundItemSpawnDefinitionLoader } = require('../dist/game/definition/loader/impl/GroundItemSpawnDefinitionLoader');
  const { GroundItemRespawnTask } = require('../dist/game/task/impl/GroundItemRespawnTask');
  const { MAX_STACK_AMOUNT } = require('../dist/game/model/container/StackType');
  const loader = new GroundItemSpawnDefinitionLoader(), stockAt = new core.Location(2637, 9819, 0);
  const isLeverStock = ground => ground.getItem().getId() === I.LEVER && ground.getPosition().equals(stockAt);
  const priorStock = new Set(core.World.getItems());
  // The World already holds ground items after the fixture (their source is not identified); the loader result is
  // diffed against this snapshot below, so existing items are tolerated. Only the lever stock tile must be free.
  const describeStock = ground => [ground.getItem().getId(), ground.getPosition().getX(), ground.getPosition().getY(), ground.getPosition().getZ()];
  assert.deepEqual([...priorStock].filter(isLeverStock).map(describeStock), [],
    `no existing lever stock at 2637,9819,0 before loading (existing ground items: ${JSON.stringify([...priorStock].map(describeStock))})`);
  const baseline = [...priorStock].map(ground => ({ ground, fields: { ...ground },
    item: ground.getItem(), amount: ground.getItem().getAmount(), id: ground.getItem().getId(),
    meta: JSON.stringify(ground.getItem().getMeta()) }));
  const rows = JSON.parse(require('node:fs').readFileSync(loader.file(), 'utf8')).filter(row => row.id === I.LEVER);
  assert.equal(I.LEVER, 83); assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].location, rows[0].amt, rows[0].respawn], [{ x: 2637, y: 9819, z: 0 }, 1, 100]);
  assert.equal(core.CacheDefinitions.hasItem(I.LEVER), true, 'actual cache supports the stock before loading');
  assert.equal(core.ItemDefinition.forId(I.LEVER).getWeight(), 56);
  // Observe the actual register calls before loading, so partial loader failure
  // also leaves an exact cleanup set. No registration or definition is replaced.
  const ownedPositions = new Set(), registerStock = core.ItemOnGroundManager.register;
  // The manager has no read-only canMerge API. Guard this loader's exact
  // production merge eligibility BEFORE registration, so setup never mutates
  // an existing stack. This is a fixture precondition, not a merge behavior test.
  function mergesIntoExisting(incoming, existing) {
    if (!incoming.getItem().getDefinition().isStackable() || existing.isPendingRemoval() || existing === incoming
      || !core.Location.isSameTile(existing.getPosition(), incoming.getPosition())
      || existing.getPrivateArea() !== incoming.getPrivateArea()
      || existing.getDespawnDelay() !== incoming.getDespawnDelay()
      || !existing.hasSameOperationPolicy(incoming) || existing.getOwner() !== incoming.getOwner()
      || existing.getItem().getId() !== incoming.getItem().getId()
      || JSON.stringify(existing.getItem().getMeta() ?? null) !== JSON.stringify(incoming.getItem().getMeta() ?? null)) return false;
    const recurring = existing.isStaticSpawn() && existing.respawns(), incomingRecurring = incoming.isStaticSpawn() && incoming.respawns();
    if ((recurring || incomingRecurring) && (!recurring || !incomingRecurring
      || existing.getRespawnTimer() !== incoming.getRespawnTimer() || existing.getState() !== incoming.getState()
      || existing.getgoesGlobal() !== incoming.getgoesGlobal() || existing.isAgingPaused() !== incoming.isAgingPaused()
      || existing.getRespawnAmount() + incoming.getRespawnAmount() > MAX_STACK_AMOUNT)) return false;
    return existing.getItem().getAmount() + incoming.getItem().getAmount() <= MAX_STACK_AMOUNT;
  }
  let loading = false;
  t.mock.method(core.ItemOnGroundManager, 'register', function(ground) {
    if (loading) {
      assert.equal([...priorStock].some(existing => core.World.getItems().includes(existing) && mergesIntoExisting(ground, existing)), false,
        'loader setup cannot merge into pre-existing stock; preserve it without rollback');
      ownedPositions.add(ground.getPosition());
    }
    return Reflect.apply(registerStock, this, [ground]);
  });
  // Respawn clones retain their loader-created Location identity; cleanup never
  // removes a foreign drop merely because its id or tile matches.
  t.after(() => {
    for (const task of ikovTasks) {
      if (task instanceof GroundItemRespawnTask && ownedPositions.has(task.item.getPosition()) && task.isRunning()) task.stop();
    }
    const worldStock = core.World.getItems();
    for (let index = worldStock.length - 1; index >= 0; index--)
      if (ownedPositions.has(worldStock[index].getPosition())) worldStock.splice(index, 1);
    assert.equal(worldStock.some(ground => ownedPositions.has(ground.getPosition())), false);
  });
  let loadedSuccessfully;
  try { loading = true; loadedSuccessfully = loader.load(); } finally { loading = false; }
  for (const saved of baseline) {
    assert.equal(core.World.getItems().includes(saved.ground), true, 'loader setup preserves existing stock membership');
    assert.equal(saved.ground.getItem(), saved.item);
    assert.equal(saved.item.getId(), saved.id);
    assert.equal(saved.item.getAmount(), saved.amount);
    assert.equal(JSON.stringify(saved.item.getMeta()), saved.meta);
    assert.deepEqual({ ...saved.ground }, saved.fields, 'all pre-existing stack fields are conserved before ordinary inputs');
  }
  assert.equal(loadedSuccessfully, true, 'the real ground definition loader accepts its actual sources');
  const loaded = core.World.getItems().filter(ground => !priorStock.has(ground));
  assert.ok(loaded.every(ground => ownedPositions.has(ground.getPosition())));
  const matches = loaded.filter(isLeverStock); assert.equal(matches.length, 1);
  const stock = matches[0];
  assert.equal(stock.isStaticSpawn(), true); assert.equal(stock.getOwner() == null, true);
  assert.equal(stock.getPrivateArea(), null); assert.equal(stock.getState(), core.GroundItemState.SEEN_BY_EVERYONE);
  assert.equal(stock.getItem().getAmount(), 1); assert.equal(stock.getRespawnTimer(), 100);
  const f = h.actor(), startItems = ikovItems(f.player), grams = f.player.getCarriedWeightGrams();
  assert.equal(f.player.isNeedsPlacement(), false); assert.equal(f.player.getInventory().getAmount(I.LEVER), 0);
  assert.ok(f.player.getInventory().getFreeSlots() > 0 && f.player.getWeightKg() < 0);
  const takeOp = core.ItemOnGroundManager.takeOperation(I.LEVER);
  assert.ok(takeOp >= 1 && takeOp <= 5); assert.equal(stock.isOperationEnabled(f.player, takeOp), true);
  const pickups = [], uses = [], emitPickup = PM.emitGroundItemPickup, emitUse = PM.emitItemOnObject;
  t.mock.method(PM, 'emitGroundItemPickup', function(event) {
    if (event.player === f.player) pickups.push({ event, at: ikovAt(f.player), turn: h.now(), held: f.player.getInventory().getAmount(I.LEVER) });
    return Reflect.apply(emitPickup, this, [event]);
  });
  t.mock.method(PM, 'emitItemOnObject', function(event) {
    const result = Reflect.apply(emitUse, this, [event]);
    if (event.player === f.player) uses.push(event);
    return result;
  });
  await h.walk(f, h.west, 20);
  const westArrival = f.player.getLocation().clone();
  assert.deepEqual(ikovAt(f.player), [h.west, h.y, 0], 'explicit ordinary crossing reaches the actual west endpoint');
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, 'arrival hold has actually released before Take');
  assert.equal(f.player.getAttribute('agility.obstacle') == null, true);
  assert.deepEqual(ikovItems(f.player), startItems);
  assert.ok(h.walks.some(row => row.player === f.player && row.handled && row.destination.x === h.west));
  assert.equal(core.ItemOnGroundManager.canOperate(f.player, stock, takeOp), true, 'same-floor shared stock is genuinely operable');
  // The lever room is behind the bridge's west end: closed Large doors 1521 and 1524 (a wall on 2645,9828 and
  // 2645,9829, found by the reachability probe of the failed Take). A player opens them first, as the Wiki's
  // "Walk across the bridge and take the lever on the other side" requires walking through.
  const doorLeaves = [[1521, 2645, 9828], [1524, 2645, 9829]].map(([id, x, y]) => core.MapObjects.get(id, new core.Location(x, y, 0), null));
  assert.ok(doorLeaves.every(Boolean), 'the real closed Large door leaves stand at the bridge\'s west end');
  const doorStep = () => core.RegionManager.canMovestart(new core.Location(2645, 9828, 0), new core.Location(2644, 9828, 0), 1, 1, null);
  assert.equal(doorStep(), false, 'closed: the wall on 2645,9828 stops a step west');
  // Execute only this pair's production auto-close cleanup, including on failure.
  const doorKey = doorLeaves.map(object => `${object.getId()}:${object.getLocation().getX()},${object.getLocation().getY()},0`).sort().join('|');
  const priorDoorTasks = new Set(ikovTasks);
  t.after(() => {
    for (const task of ikovTasks)
      if (!priorDoorTasks.has(task) && task.key === doorKey) task.execute();
    for (const leaf of doorLeaves) {
      const restored = core.MapObjects.get(leaf.getId(), leaf.getLocation(), null);
      assert.ok(restored, 'owned door cleanup restores the closed leaf');
      assert.equal(restored.getType(), leaf.getType()); assert.equal(restored.getFace(), leaf.getFace());
    }
    assert.equal(doorStep(), false, 'owned door cleanup restores the original wall clipping');
  });
  await h.operate(f, doorLeaves[0], 'Open');
  assert.equal(doorStep(), true, 'the door actually opened: the step west from 2645,9828 is now free (not just a handled click)');
  const atDoor = ikovAt(f.player);
  assert.equal(f.player.isNeedsPlacement(), false); assert.equal(atDoor[2], 0);
  assert.ok(atDoor[0] >= 2645 && atDoor[0] <= 2647 && [9828, 9829].includes(atDoor[1]),
    `opening walked the player to the door and did not carry it across: ${JSON.stringify(atDoor)}`);
  const beforeTake = ikovAt(f.player), takeTurn = h.now();
  await f.connection.dispatch([{ type: 'ground_item_action', itemId: I.LEVER, x: stockAt.getX(), y: stockAt.getY(),
    option: 'Take', optionIndex: takeOp, stackId: stock.getId() }]);
  assert.equal(f.player.getInventory().getAmount(I.LEVER), 0, 'dispatch alone does not credit an unreachable distant item');
  const pickupTrace = [];
  for (let turn = 0; turn < 64 && f.player.getInventory().getAmount(I.LEVER) === 0; turn++) {
    h.turns(); pickupTrace.push(ikovAt(f.player));
  }
  assert.equal(pickups.length, 1, 'decoded Take reaches the real native ground pickup producer once');
  assert.equal(pickups[0].event.groundItem, stock); assert.equal(pickups[0].held, 0);
  assert.ok(pickups[0].turn > takeTurn && pickupTrace.some(at => at.some((value, index) => value !== beforeTake[index])),
    'ordinary ground-item approach genuinely advanced before its deferred action');
  assert.equal(core.PathFinder.reachedObj(f.player, stockAt), true, 'actual route reached the item or a collision-reachable adjacent tile');
  assert.equal(f.player.getInventory().getAmount(I.LEVER), 1, 'native pickup positively credited one real lever');
  assert.ok(stock.isPendingRemoval() || !core.World.getItems().includes(stock), 'the credited source was consumed');
  assert.equal(f.player.getCarriedWeightGrams(), grams + 56); assert.ok(f.player.getWeightKg() < 0);
  const carried = ikovItems(f.player), expectedCarried = structuredClone(startItems);
  const acquiredSlot = f.player.getInventory().getSlotForItemId(I.LEVER);
  assert.ok(acquiredSlot >= 0);
  expectedCarried[0][acquiredSlot] = { id: I.LEVER, amount: 1, meta: stock.getItem().getMeta() };
  assert.deepEqual(carried, expectedCarried, 'only the credited lever changes the complete inventory/equipment snapshot');
  // Take does not emit the bridge walk hook, and this stock is outside its
  // approach corridor. Return by ordinary movement to the actually observed
  // west endpoint before issuing the separate eastward crossing; no guessed waypoint.
  await h.walk(f, westArrival.getX(), 64);
  assert.deepEqual(ikovAt(f.player), [westArrival.getX(), westArrival.getY(), westArrival.getZ()],
    'native path can return from the stock to the previously reached west bank');
  assert.deepEqual(ikovItems(f.player), carried);
  await h.walk(f, h.east, 20);
  assert.deepEqual(ikovAt(f.player), [h.east, h.y, 0]);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(f.player.getAttribute('agility.obstacle') == null, true);
  assert.deepEqual(ikovItems(f.player), carried, 'ordinary return conserves the actually acquired item');
  // Return through the initial room's northern gate before using its bracket
  // (retained Wiki route; same-cache013 placements, not a proven409 barrier).
  const northern = [[core.ObjectIdentifiers.GATE_13, 2661], [core.ObjectIdentifiers.GATE_12, 2662]]
    .map(([id, x]) => core.MapObjects.get(id, new core.Location(x, 9815, 0), null));
  assert.ok(northern.every(Boolean), 'both actual northern leaves must exist; no invented substitute');
  const northPose = object => ({ id: object.getId(), type: object.getType(), face: object.getFace(),
    location: { x: object.getLocation().getX(), y: object.getLocation().getY(), z: object.getLocation().getZ() },
    privateArea: object.getPrivateArea() });
  const northClosed = northern.map(northPose);
  assert.deepEqual(northClosed, [
    { id: 95, type: 0, face: 3, location: { x: 2661, y: 9815, z: 0 }, privateArea: null },
    { id: 94, type: 0, face: 3, location: { x: 2662, y: 9815, z: 0 }, privateArea: null },
  ]);
  for (const leaf of northern) {
    assert.equal(leaf.getOwner(), null);
    const def = core.CacheDefinitions.getObject(leaf.getId());
    assert.equal(def.name, 'Gate');
    assert.ok(def.actions?.includes('Open') && !def.actions.includes('Close'),
      'actual catalog prerequisite: both leaves are Open-only');
    assert.ok(Array.isArray(def.models) && def.models.length > 0, 'actual model prerequisite');
  }
  assert.deepEqual(core.CacheDefinitions.getObject(northern[0].getId()).models,
    core.CacheDefinitions.getObject(northern[1].getId()).models, 'actual same-model prerequisite, not consecutive IDs alone');
  const northSteps = () => [2661, 2662].map(x => core.RegionManager.canMovestart(
    new core.Location(x, 9815, 0), new core.Location(x, 9814, 0), 1, 1, null));
  assert.deepEqual(northSteps(), [false, false], 'actual standing northern threshold blocks both southward steps');
  // The door of fear is a walk-over gate (the user's rev 243 capture ticks 1227-1230): inviswall on the
  // doorway, the open leaves on the tiles south, grate_open (69); the player steps across and it is back two
  // ticks later. From the north it asks for no pendant.
  h.walkOver(f.player);
  await h.operate(f, northern[0], 'Open');
  assert.deepEqual(ikovItems(f.player), carried, 'ordinary gate approach and Open conserve the actual carried lever');
  const leaves = [[38848, 2661, 9815], [1574, 2661, 9814], [38848, 2662, 9815], [1573, 2662, 9814]]
    .map(([id, x, y]) => core.MapObjects.get(id, new core.Location(x, y, 0), null));
  assert.ok(leaves.every(Boolean), 'inviswall on both doorway tiles and the open leaves south');
  for (let turn = 0; turn < 4 && f.player.getLocation().getY() >= 9815; turn++) h.turns();
  assert.equal(f.player.getLocation().getY(), 9814, 'stepped across to the south side');
  h.turns(3);
  assert.deepEqual(northern.map(leaf => northPose(core.MapObjects.get(leaf.getId(), leaf.getLocation(), null))), northClosed,
    'the gate is back two ticks later');
  assert.deepEqual(northSteps(), [false, false]);
  h.walkOver(null);
  const bracket = core.MapObjects.get(86, new core.Location(...IKOV_BRACKET, 0), null);
  assert.ok(bracket); assert.equal(bracket.getOwner(), null);
  assert.equal(f.player.getAttribute(IKOV_UNLOCK) ?? 0, 0);
  const overlay = () => core.ObjectManager.objectsAt(bracket.getLocation()).find(object =>
    object.getOwner() === f.player && [87, 88].includes(object.getId()));
  await f.connection.dispatch([{ type: 'item_on_object', widgetId: core.Inventory.INTERFACE_ID, objectId: 86,
    x: IKOV_BRACKET[0], y: IKOV_BRACKET[1], itemId: I.LEVER, slot: f.player.getInventory().getSlotForItemId(I.LEVER) }]);
  for (let turn = 0; turn < 64 && !uses.length; turn++) {
    assert.equal(f.player.getInventory().getAmount(I.LEVER), 1, 'walking to the bracket does not consume early');
    h.turns();
  }
  assert.equal(uses.length, 1, 'decoded item-on-object reaches the real bracket handler once');
  assert.equal(uses[0].object, bracket); assert.equal(uses[0].itemId, I.LEVER);
  assert.equal(uses[0].handled, true); assert.equal(f.player.getInventory().getAmount(I.LEVER), 1, 'held while the fit box shows');
  await f.connection.dispatch([{ type: 'dialogue_continue', widgetId: (229 << 16) | 4, childIndex: -1 }]); h.turns();
  assert.equal(f.player.getInventory().getAmount(I.LEVER), 0);
  const fitted = overlay(); assert.ok(fitted); assert.equal(fitted.getId(), 87); assert.equal(fitted.getOwner(), f.player);
  assert.equal(f.player.getAttribute(IKOV_UNLOCK) ?? 0, 0, 'fitting alone does not unlock');
  const afterFit = ikovItems(f.player);
  assert.deepEqual(afterFit, startItems, 'fit consumes exactly the acquired lever and preserves every other item');
  await h.operate(f, fitted, 'Pull'); h.turns(2);
  assert.equal(f.player.getAttribute(IKOV_UNLOCK), 1); assert.equal(overlay().getId(), 88);
  assert.deepEqual(ikovItems(f.player), afterFit, 'Pull cannot consume a second lever');
  assert.equal(f.player.getHitpoints(), 99); h.shared();
  console.log('IKOV_NATURAL_LEVER_RELATION', JSON.stringify({ start: [h.east, h.y, 0], beforeTake,
    pickup: pickups[0].at, pickupTrace, afterPull: ikovAt(f.player), gramsBefore: grams, gramsAfterPickup: grams + 56 }));
});
