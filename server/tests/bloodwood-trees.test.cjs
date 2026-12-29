// Vampyrium's bloodwood trees and engorged bloodwood tree (docs/bloodwood-trees.md).
// Real player, packets, plugins, cache and map: every step is the click a client sends.
// From server/: node --test tests/bloodwood-trees.test.cjs
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

/** The three trees near the Apsul Hunting Ground: object, bucket object, south-west tile, and the bucket's tile, the only one the map lets a player reach the tree from. */
const TREES = [
  { id: 33393, bucket: 33399, at: [2596, 7779], from: [2598, 7779, 0] },
  { id: 33394, bucket: 33400, at: [2600, 7783], from: [2600, 7782, 0] },
  { id: 33395, bucket: 33401, at: [2604, 7780], from: [2603, 7781, 0] },
];
const ENGORGED = { id: 10048, at: [2697, 7832], from: [2697, 7831, 0] };
const BAR = 15733;
const AXE = 15734;
const FURTHER = "You need to pull your axe back further.";
const TOO_LONG = "You can’t hold your axe back for that long.";
const LETVEK_BOXES = [
  "A letvek crawls into one of your buckets. It looks ready to drink sap.",
  "You should get rid of the letvek in your bucket before it drinks up all of your sap.",
];
let I;
let Skill;

before(async () => {
  h.key = "the_blood_moon_rises";
  await h.setup([[2603, 7784], [2697, 7824]], { definitions: true });
  I = h.core.ItemIdentifiers;
  Skill = h.core.Skill;
});
after(() => h.teardown());

const V = (name) => h.core.CacheDefinitions.getVarbitId(name);
const varbit = (f, name) => f.player.getPacketSender().getVarbit(V(name)) ?? 0;
const treeVarbits = (f, n) => ["chopping_progress", "bleeding_progress", "bucket_placed", "visual_state"].map((name) => varbit(f, `bloodwood_tree_${name}${n}`));
const count = (f, name) => f.player.getInventory().getAmount(I[name]);
const xp = (f) => f.player.getSkillManager().getExperience(Skill.WOODCUTTING) / h.core.GameConstants.EXPERIENCE_MULTIPLIER;
const own = (f, id) => {
  const found = [];
  const npcs = h.core.World.getNpcs();
  for (let i = 0; i < npcs.capacityReturn(); i++) {
    const npc = npcs.get(i);
    if (npc?.getId() === id && npc.getOwner?.() === f.player) found.push(npc);
  }
  return found;
};
const texts = (f) => f.messages.map((message) => message.text);
const has = (f, text) => texts(f).filter((line) => line === text).length;

function setLevel(f, level) {
  const skills = f.player.getSkillManager();
  skills.setMaxLevels(Skill.WOODCUTTING, level);
  skills.setCurrentLevel(Skill.WOODCUTTING, level, false);
}

/** Crystal axes are gated behind Song of the Elves (quest:can-equip), so crystal cases complete it. */
function completeSote(player) {
  const sote = require("../plugins/quests/QuestRuntime").getRegisteredQuests().find((q) => q.key === "song_of_the_elves");
  assert.ok(sote, "Song of the Elves is registered");
  sote.setStage(player, sote.completionValue);
}

function login(f) {
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 3);
}

function player(t, { items = { DRAGON_AXE: 1, BUCKET: 3 }, level = 99, at = TREES[0].from, stage, attributes = {} } = {}) {
  const f = h.actor(t, { at, stage: stage ?? h.quest().completionValue, attributes });
  login(f);
  f.player.getInventory().resetItems();
  setLevel(f, level);
  f.player.getSkillManager().setMaxLevels(Skill.AGILITY, 99);
  f.player.getSkillManager().setCurrentLevel(Skill.AGILITY, 99, false);
  for (const [name, n] of Object.entries(items)) f.player.getInventory().adds(I[name], n);
  f.messages.length = 0;
  return f;
}

const treeClick = (tree) => ({ type: "object_option", id: tree.id, x: tree.at[0], y: tree.at[1], clickType: 1 });
const pullClick = (f) => ({ type: "npc_option", index: own(f, AXE)[0].getIndex(), clickType: 1 });
const send = (f, ...packets) => f.connection.dispatch(packets);
async function click(f, tree) {
  await send(f, treeClick(tree));
  h.tick(f);
}
/** One efficient chop: two pulls in one tick, the tree on the next. */
async function chop(f, tree) {
  await send(f, pullClick(f), pullClick(f));
  h.tick(f);
  await click(f, tree);
}
/** Chops until the tree opens; returns how many chops that took. */
async function open(f, tree, n) {
  if (own(f, AXE).length === 0) await click(f, tree);
  for (let chops = 1; chops < 60; chops++) {
    await chop(f, tree);
    if (varbit(f, `bloodwood_tree_bleeding_progress${n}`) > 0) return chops;
  }
  assert.fail("the tree never opened");
}
function teleport(f, tile) {
  f.player.moveTo(new h.core.Location(...tile));
  h.ticks(f, 2);
}
function always(t, value) {
  t.mock.method(Math, "random", () => value);
}

test("a bucket, two pull-backs and a click are one chop; the axe is only over the player who chops", async (t) => {
  const f = player(t);
  await click(f, TREES[0]);
  assert.equal(count(f, "BUCKET"), 2, "the first click puts a bucket under the tree");
  assert.deepEqual(treeVarbits(f, 1), [0, 0, 1, 0]);
  const [axe] = own(f, AXE);
  assert.ok(axe, "an axe appears");
  assert.ok(axe.getLocation().equals(f.player.getLocation()), "on the player's tile");
  assert.equal(varbit(f, "equipment_activity_locked_temp"), 1);
  assert.equal(axe.getCurrentDefinition(f.player).getActions()[0], "Pull-back");
  assert.equal(f.player.getDisplayedEquipment().get(h.core.Equipment.WEAPON_SLOT), I.DRAGON_AXE, "in the player's hands");
  const other = player(t, { at: [2599, 7779, 0] });
  assert.equal(axe.canBeObservedBy(other.player), false, "nobody else sees it");

  const start = xp(f);
  await chop(f, TREES[0]);
  assert.equal(varbit(f, "bloodwood_tree_chopping_progress1"), 175);
  const gained = xp(f) - start;
  assert.ok(gained >= 29 && gained <= 31, `${gained} XP`);
  assert.equal(count(f, "BUCKET"), 2, "no second bucket");
  assert.deepEqual(texts(f), []);
  assert.equal(varbit(other, "bloodwood_tree_chopping_progress1"), 0, "the tree is each player's own");
});

test("the Wiki's chops per tree at level 99, for all eight axes", async (t) => {
  const table = { ADAMANT_AXE: 24, ADAMANT_FELLING_AXE: 20, RUNE_AXE: 23, RUNE_FELLING_AXE: 19, DRAGON_AXE: 22, DRAGON_FELLING_AXE: 19,
    CRYSTAL_AXE: 20, CRYSTAL_FELLING_AXE: 18 };
  for (const [axe, chops] of Object.entries(table)) {
    const f = player(t, { items: { [axe]: 1, BUCKET: 1 } });
    if (axe.includes("CRYSTAL")) completeSote(f.player);
    assert.equal(await open(f, TREES[0], 1), chops, axe);
  }
  const boosted = player(t, { level: 80 });
  boosted.player.getSkillManager().setCurrentLevel(Skill.WOODCUTTING, 99, false);
  assert.equal(await open(boosted, TREES[0], 1), 22, "a visible boost counts");
  const low = player(t, { level: 77 });
  assert.ok(await open(low, TREES[0], 1) > 22, "a lower level needs more");
});

test("a Dragon axe (or) counts as a dragon axe, at both kinds of tree (Wiki, 22 July 2026)", async (t) => {
  for (const axe of ["DRAGON_AXE_OR_", "DRAGON_AXE_OR__3"]) {
    const f = player(t, { items: { [axe]: 1, BUCKET: 1 } });
    assert.equal(await open(f, TREES[0], 1), 22, axe);
    const at = player(t, { items: { [axe]: 1, BUCKET: 1 }, at: ENGORGED.from });
    await click(at, ENGORGED);
    h.ticks(at, 8);
    assert.deepEqual([own(at, BAR).length, texts(at)], [1, ["You swing your axe at the tree."]], axe);
  }
});

test("of several axes the highest tier, then the felling one (Wiki: \"the highest tier axe present\")", async (t) => {
  for (const [items, best, step] of [
    [{ INFERNAL_AXE: 1, CRYSTAL_AXE: 1 }, "CRYSTAL_AXE", 190],
    [{ DRAGON_AXE: 1, DRAGON_FELLING_AXE: 1 }, "DRAGON_FELLING_AXE", 205],
    [{ CRYSTAL_AXE: 1, RUNE_FELLING_AXE: 1 }, "CRYSTAL_AXE", 190],
    [{ DRAGON_AXE: 1, INFERNAL_AXE: 1 }, "INFERNAL_AXE", 175],
  ]) {
    const f = player(t, { items: { ...items, BUCKET: 1 } });
    if ("CRYSTAL_AXE" in items) completeSote(f.player);
    f.player.getSkillManager().setCurrentLevel(Skill.FIREMAKING, 85, false); // the infernal axe's
    await click(f, TREES[0]);
    await chop(f, TREES[0]);
    assert.equal(varbit(f, "bloodwood_tree_chopping_progress1"), step, best);
    assert.equal(f.player.getDisplayedEquipment().get(h.core.Equipment.WEAPON_SLOT), I[best]);
  }
});

test("the same click again: pulls too early, too few, too long and in a row", async (t) => {
  const f = player(t);
  await click(f, TREES[0]);
  await click(f, TREES[0]);
  assert.equal(has(f, FURTHER), 1, "no pull-back");
  await send(f, pullClick(f));
  h.tick(f);
  await click(f, TREES[0]);
  assert.equal(has(f, FURTHER), 2, "one is not enough");
  await send(f, pullClick(f), pullClick(f), treeClick(TREES[0]));
  h.tick(f);
  assert.equal(has(f, FURTHER), 3, "the chop comes on a later tick");
  assert.equal(varbit(f, "bloodwood_tree_chopping_progress1"), 0);

  // Every packet twice, and pulls on the chop's own tick: still one chop every other tick.
  f.messages.length = 0;
  for (let i = 0; i < 4; i++) {
    await send(f, pullClick(f), pullClick(f), pullClick(f), pullClick(f));
    h.tick(f);
    await send(f, treeClick(TREES[0]), treeClick(TREES[0]), pullClick(f), pullClick(f));
    h.tick(f);
  }
  assert.equal(varbit(f, "bloodwood_tree_chopping_progress1"), 4 * 175);
  assert.deepEqual(texts(f), []);
  await click(f, TREES[0]);
  assert.equal(has(f, FURTHER), 1, "pulls on the chop's own tick don't count");

  // All three clicks on every tick: the pulls after the tree don't take its click away.
  f.messages.length = 0;
  for (let i = 0; i < 6; i++) {
    await send(f, treeClick(TREES[0]), pullClick(f), pullClick(f));
    h.tick(f);
  }
  assert.equal(varbit(f, "bloodwood_tree_chopping_progress1"), 7 * 175, "a chop every other tick at most");
  assert.equal(has(f, FURTHER), 3);
  await click(f, TREES[0]);

  // One pull on each of two ticks is as good as two on one.
  await send(f, pullClick(f));
  h.tick(f);
  await send(f, pullClick(f));
  h.tick(f);
  await click(f, TREES[0]);
  assert.equal(varbit(f, "bloodwood_tree_chopping_progress1"), 8 * 175);

  await send(f, pullClick(f), pullClick(f));
  h.ticks(f, 15);
  assert.equal(has(f, TOO_LONG), 1);
  await click(f, TREES[0]);
  assert.equal(varbit(f, "bloodwood_tree_chopping_progress1"), 8 * 175, "the axe was let go");
});

test("an open tree gives its 110 sap in taps of 510, 510 and 340 XP, then a full bucket", async (t) => {
  const f = player(t);
  await open(f, TREES[0], 1);
  assert.deepEqual(treeVarbits(f, 1), [0, 110, 1, 1]);
  assert.equal(own(f, AXE).length, 0, "nothing left to chop");
  assert.equal(varbit(f, "equipment_activity_locked_temp"), 0);
  assert.equal(f.player.getDisplayedEquipment(), null);
  assert.equal(own(f, BAR).length, 1);
  h.ticks(f, 30);
  assert.deepEqual(treeVarbits(f, 1), [0, 80, 1, 2], "it closes after 30");
  h.ticks(f, 20);
  assert.deepEqual(treeVarbits(f, 1), [0, 80, 1, 2], "and waits for a tap");
  for (const [gain, left, visual, bucket] of [[510, 50, 2, 1], [510, 20, 2, 1], [340, 0, 0, 2]]) {
    const start = xp(f);
    await click(f, TREES[0]);
    assert.equal(xp(f) - start, gain);
    h.ticks(f, 30);
    assert.deepEqual(treeVarbits(f, 1), [0, left, bucket, visual]);
  }
  assert.equal(own(f, BAR).length, 0);
  assert.equal(count(f, "BUCKET_OF_BLOODWOOD_SAP"), 0);
  await click(f, TREES[0]);
  assert.equal(count(f, "BUCKET_OF_BLOODWOOD_SAP"), 1);
  assert.equal(count(f, "BUCKET"), 1, "still at the tree, the next bucket goes under it at once");
  assert.deepEqual(treeVarbits(f, 1), [0, 0, 1, 0]);
  await chop(f, TREES[0]);
  assert.equal(varbit(f, "bloodwood_tree_chopping_progress1"), 175, "and the next chop can follow");
});

test("a second tap counts once ten sap have run out, not before", async (t) => {
  const f = player(t);
  await open(f, TREES[0], 1);
  h.ticks(f, 30);
  await click(f, TREES[0]);
  const start = xp(f);
  await send(f, treeClick(TREES[0]), treeClick(TREES[0]));
  h.tick(f);
  h.ticks(f, 6);
  await click(f, TREES[0]);
  assert.equal(xp(f), start, "refused while more than 20 of the 30 are left");
  h.ticks(f, 4);
  await click(f, TREES[0]);
  assert.equal(xp(f) - start, 510, "the bar starts again and pays again");
});

test("a full bucket: the tree or the bucket gives it, with room for it or an empty bucket to swap", async (t) => {
  const f = player(t, { attributes: { "bloodwood:buckets": [2, 2, 0, 0, 0, 0] }, items: { DRAGON_AXE: 1, BUCKET: 1, LOGS: 26 } });
  assert.equal(varbit(f, "bloodwood_tree_bucket_placed1"), 2, "back after a logout");
  await click(f, TREES[0]);
  assert.equal(count(f, "BUCKET_OF_BLOODWOOD_SAP"), 0, "no room and not at the tree before");
  assert.equal(has(f, "You don't have enough inventory space."), 1);
  assert.equal(varbit(f, "bloodwood_tree_bucket_placed1"), 2, "the bucket stays");
  f.player.getInventory().deleteNumber(I.LOGS, 1);
  await send(f, { type: "object_option", id: TREES[0].bucket, x: 2598, y: 7779, clickType: 1 });
  h.ticks(f, 4);
  assert.equal(count(f, "BUCKET_OF_BLOODWOOD_SAP"), 1, "Take on the bucket itself");
  assert.equal(varbit(f, "bloodwood_tree_bucket_placed1"), 0);
  assert.equal(count(f, "BUCKET"), 1, "no swap without a tap before");
});

test("walking off, teleporting and logging out undo the tree; a placed bucket stays", async (t) => {
  for (const leave of ["teleport", "logout", "walk"]) {
    const f = player(t);
    await open(f, TREES[0], 1);
    h.ticks(f, 5);
    await click(f, TREES[1]);
    h.ticks(f, 6);
    await chop(f, TREES[1]);
    assert.deepEqual([own(f, BAR).length, own(f, AXE).length], [2, 1], leave);
    if (leave === "teleport") teleport(f, [2697, 7831, 0]);
    else if (leave === "walk") {
      await send(f, { type: "move", worldX: 2601, worldY: 7781, modifierFlags: 0, run: false });
      h.ticks(f, 4);
      assert.equal(own(f, AXE).length, 0, "a step takes the axe away");
      assert.equal(varbit(f, "bloodwood_tree_chopping_progress2"), 175, "but near the tree nothing is lost");
      teleport(f, [2620, 7783, 0]);
    } else {
      h.PM.emitPlayerDisconnect({ player: f.player, username: f.player.getUsername() });
      login(f);
    }
    assert.deepEqual(treeVarbits(f, 1), [0, 0, 1, 0], leave);
    assert.deepEqual(treeVarbits(f, 2), [0, 0, 1, 0], leave);
    assert.deepEqual([own(f, BAR).length, own(f, AXE).length], [0, 0], leave);
    assert.equal(f.player.getDisplayedEquipment(), null, leave);
    assert.equal(varbit(f, "equipment_activity_locked_temp"), 0, leave);
    if (leave !== "logout") teleport(f, TREES[0].from);
    const buckets = count(f, "BUCKET");
    await click(f, TREES[0]);
    h.ticks(f, 6);
    assert.equal(count(f, "BUCKET"), buckets, "no second bucket is asked for");
    assert.equal(own(f, AXE).length, 1, leave);
  }
});

test("a teleport undoes the trees however short it is, also onto the same tile", async (t) => {
  for (const to of [[2599, 7779, 0], TREES[0].from]) {
    const f = player(t, { at: TREES[1].from });
    await open(f, TREES[1], 2);
    h.ticks(f, 5);
    teleport(f, TREES[0].from);
    assert.deepEqual(treeVarbits(f, 2), [0, 0, 1, 0], "a bleeding tree");
    await click(f, TREES[0]);
    h.ticks(f, 2);
    await chop(f, TREES[0]);
    assert.equal(varbit(f, "bloodwood_tree_chopping_progress1"), 175);
    teleport(f, to);
    assert.deepEqual(treeVarbits(f, 1), [0, 0, 1, 0], `a chopped tree, to ${to}`);
    assert.deepEqual([own(f, BAR).length, own(f, AXE).length], [0, 0]);
    assert.equal(f.player.getDisplayedEquipment(), null);
  }
});

test("a death stops the sap at once: the last of it never fills the bucket", async (t) => {
  for (const left of [19, 5, 1]) {
    const f = player(t);
    await open(f, TREES[0], 1);
    for (let i = 0; i < 120 && varbit(f, "bloodwood_tree_bleeding_progress1") > left; i++) {
      if (varbit(f, "bloodwood_tree_visual_state1") !== 1) await click(f, TREES[0]);
      else h.tick(f);
    }
    assert.deepEqual([varbit(f, "bloodwood_tree_bleeding_progress1"), varbit(f, "bloodwood_tree_visual_state1")], [left, 1], "on the last tap");
    f.player.setHitpoints(0);
    f.player.appendDeath();
    h.ticks(f, 15);
    assert.ok(f.player.getHitpoints() > 0, "back alive");
    assert.deepEqual(treeVarbits(f, 1), [0, 0, 1, 0], `${left} sap left`);
    assert.equal(own(f, BAR).length, 0);
  }
});

test("a death takes the axe away and undoes the tree, but keeps the bucket and the engorged tree's bar", async (t) => {
  const die = (f) => {
    f.player.setHitpoints(0);
    f.player.appendDeath();
    h.ticks(f, 15);
    assert.ok(f.player.getHitpoints() > 0, "back alive");
  };
  const f = player(t);
  await click(f, TREES[0]);
  await chop(f, TREES[0]);
  die(f);
  assert.deepEqual(treeVarbits(f, 1), [0, 0, 1, 0]);
  assert.deepEqual([own(f, BAR).length, own(f, AXE).length], [0, 0]);
  assert.equal(f.player.getDisplayedEquipment(), null);
  assert.equal(varbit(f, "equipment_activity_locked_temp"), 0);

  always(t, 0.999);
  const g = player(t, { at: ENGORGED.from });
  await click(g, ENGORGED);
  h.ticks(g, 21);
  die(g);
  assert.equal(varbit(g, "afk_bloodwood_tree_progress"), 200);
  assert.equal(own(g, BAR).length, 0);
});

test("each thing that is missing is said once and takes nothing", async (t) => {
  const cases = [
    [{ stage: 0 }, "You need to complete The Blood Moon Rises to chop this tree."],
    [{ level: 76 }, "You need a Woodcutting level of 77 to chop down this tree."],
    [{ items: { BUCKET: 3 } }, "You need an axe to chop down this tree.<br>You do not have an axe which you have the woodcutting level to use."],
    [{ items: { DRAGON_AXE: 1 } }, "You need an empty bucket to collect the tree's sap."],
  ];
  for (const [setup, line] of cases) {
    for (const tree of [TREES[0], ENGORGED]) {
      const f = player(t, { ...setup, at: tree.from });
      const buckets = count(f, "BUCKET");
      await click(f, tree);
      h.tick(f);
      assert.deepEqual(texts(f), [line]);
      assert.equal(count(f, "BUCKET"), buckets);
      assert.deepEqual([own(f, BAR).length, own(f, AXE).length], [0, 0]);
    }
  }
});

test("the axe gone from the pack ends the chopping, and a better one takes over", async (t) => {
  const f = player(t, { items: { RUNE_AXE: 1, BUCKET: 1 } });
  await click(f, TREES[0]);
  f.player.getInventory().adds(I.DRAGON_AXE, 1);
  await chop(f, TREES[0]);
  assert.equal(varbit(f, "bloodwood_tree_chopping_progress1"), 175);
  assert.equal(f.player.getDisplayedEquipment().get(h.core.Equipment.WEAPON_SLOT), I.DRAGON_AXE);
  f.player.getInventory().resetItems();
  await send(f, pullClick(f));
  h.tick(f);
  assert.equal(texts(f).length, 1);
  assert.match(texts(f)[0], /^You need an axe/);
  assert.equal(own(f, AXE).length, 0);
});

test("the engorged tree: one click fills it, the next drains it into a bucket over 75 ticks", async (t) => {
  always(t, 0.999);
  const f = player(t, { at: ENGORGED.from });
  await click(f, ENGORGED);
  assert.deepEqual(texts(f), ["You swing your axe at the tree."]);
  const start = xp(f);
  h.ticks(f, 41);
  assert.equal(varbit(f, "afk_bloodwood_tree_progress"), 400, "ten a tick without a cut");
  assert.equal(xp(f), start);
  // Clicking it on every tick neither restarts nor speeds it up.
  for (let i = 0; i < 40; i++) await click(f, ENGORGED);
  assert.equal(varbit(f, "afk_bloodwood_tree_progress"), 800);
  always(t, 0.3);
  h.ticks(f, 8);
  assert.equal(xp(f) - start, 2 * 165);
  assert.equal(varbit(f, "afk_bloodwood_tree_progress"), 800 + 2 * 140);
  h.ticks(f, 80);
  assert.deepEqual([varbit(f, "afk_bloodwood_tree_progress"), varbit(f, "afk_bloodwood_tree_draining")], [3800, 1]);
  assert.equal(own(f, BAR).length, 0, "it waits for a click");
  assert.equal(count(f, "BUCKET"), 3);

  const full = xp(f);
  await click(f, ENGORGED);
  h.ticks(f, 30);
  await send(f, { type: "move", worldX: 2697, worldY: 7830, modifierFlags: 0, run: false });
  h.ticks(f, 5);
  const left = varbit(f, "afk_bloodwood_tree_progress");
  assert.ok(left > 2000 && left < 3000, `${left}`);
  h.ticks(f, 10);
  assert.equal(varbit(f, "afk_bloodwood_tree_progress"), left, "it stops when the player walks off");
  await click(f, ENGORGED);
  h.ticks(f, 50);
  assert.deepEqual([varbit(f, "afk_bloodwood_tree_progress"), varbit(f, "afk_bloodwood_tree_draining")], [0, 0]);
  assert.deepEqual([count(f, "BUCKET"), count(f, "BUCKET_OF_BLOODWOOD_SAP")], [2, 1]);
  assert.equal(xp(f), full, "draining gives no XP");
});

test("the engorged tree stops when a teleport is cast, not when it lands", async (t) => {
  always(t, 0);
  const { TeleportHandler, TeleportType, Location } = h.core;
  const cast = (f) => TeleportHandler.teleport(f.player, new Location(3213, 3424, 0), TeleportType.NORMAL, false);
  const f = player(t, { at: ENGORGED.from });
  await click(f, ENGORGED);
  const start = xp(f);
  for (let i = 0; i < 20 && xp(f) === start; i++) h.tick(f);
  assert.ok(xp(f) > start, "a first cut");
  h.ticks(f, 3);
  const [paid, bar] = [xp(f), varbit(f, "afk_bloodwood_tree_progress")];
  cast(f);
  const animations = t.mock.method(f.player, "performAnimation").mock;
  h.tick(f);
  assert.equal(animations.callCount(), 0, "nothing cuts the teleport's own animation short");
  h.ticks(f, 6);
  assert.deepEqual([xp(f), varbit(f, "afk_bloodwood_tree_progress")], [paid, bar], "the roll of the next tick doesn't come");
  assert.equal(own(f, BAR).length, 0);

  const g = player(t, { at: ENGORGED.from, attributes: { "engorged-bloodwood:progress": 400, "engorged-bloodwood:draining": true } });
  await click(g, ENGORGED);
  for (let i = 0; i < 20 && varbit(g, "afk_bloodwood_tree_progress") > 110; i++) h.tick(g);
  assert.ok(varbit(g, "afk_bloodwood_tree_progress") <= 110, "nearly drained");
  cast(g);
  h.ticks(g, 6);
  assert.equal(count(g, "BUCKET_OF_BLOODWOOD_SAP"), 0, "no bucket of sap once the teleport is on its way");
  assert.ok(varbit(g, "afk_bloodwood_tree_progress") > 0, "what is left stays in the tree");

  const home = player(t, { at: ENGORGED.from });
  await click(home, ENGORGED);
  const had = xp(home);
  for (let i = 0; i < 20 && xp(home) === had; i++) h.tick(home);
  assert.ok(xp(home) > had, "a first cut");
  const got = xp(home);
  const casting = require("../plugins/combat/HomeTeleportSequence").startHomeTeleport(h.core, home.player, new Location(3222, 3218, 0));
  assert.equal(casting, null, "a home teleport is refused");
  h.ticks(home, 20);
  assert.ok(xp(home) > got, "and the chopping goes on");
});

test("the engorged tree keeps its bar over a logout, and a full pack still gets the sap", async (t) => {
  const f = player(t, { at: ENGORGED.from, attributes: { "engorged-bloodwood:progress": 3800, "engorged-bloodwood:draining": true },
    items: { DRAGON_AXE: 1, BUCKET: 1, LOGS: 26 } });
  assert.deepEqual([varbit(f, "afk_bloodwood_tree_progress"), varbit(f, "afk_bloodwood_tree_draining")], [3800, 1]);
  await click(f, ENGORGED);
  h.ticks(f, 80);
  assert.deepEqual([count(f, "BUCKET"), count(f, "BUCKET_OF_BLOODWOOD_SAP")], [0, 1]);
});

test("a letvek in a bucket stops the engorged tree until it is let go or fed", async (t) => {
  const drained = { "engorged-bloodwood:progress": 60, "engorged-bloodwood:draining": true };
  const f = player(t, { at: ENGORGED.from, attributes: drained });
  always(t, 0);
  await click(f, ENGORGED);
  h.ticks(f, 5);
  t.mock.restoreAll();
  assert.deepEqual([count(f, "BUCKET"), count(f, "BUCKET_OF_BLOODWOOD_SAP"), count(f, "LETVEK_IN_A_BUCKET")], [1, 1, 1]);
  assert.equal(h.shown(f)?.text, LETVEK_BOXES[0]);
  await h.continueLine(f);
  assert.equal(h.shown(f)?.text, LETVEK_BOXES[1]);
  await h.continueLine(f);
  f.said.length = 0;
  await click(f, ENGORGED);
  h.tick(f);
  assert.equal(h.shown(f)?.text, LETVEK_BOXES[1]);
  assert.equal(varbit(f, "afk_bloodwood_tree_progress"), 0);
  await h.continueLine(f);

  const slot = (name) => f.player.getInventory().getItems().findIndex((item) => item.getId() === I[name]);
  const useSap = { type: "inventory_use_on", itemId: I.BUCKET_OF_BLOODWOOD_SAP, slot: slot("BUCKET_OF_BLOODWOOD_SAP"), widgetId: 149 << 16,
    target: { kind: "inventory", itemId: I.LETVEK_IN_A_BUCKET, slot: slot("LETVEK_IN_A_BUCKET") } };
  const answer = async (option) => {
    await send(f, useSap);
    h.tick(f);
    assert.equal(h.shown(f)?.text, "Feed the letvek your sap?");
    await h.continueLine(f);
    await send(f, { type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: option });
    h.tick(f);
  };
  await answer(2);
  assert.equal(count(f, "LETVEK_IN_A_BUCKET"), 1, "No keeps it");
  await answer(1);
  assert.equal(h.shown(f)?.text, "The letvek happily laps up the sap and scurries away.");
  assert.deepEqual([count(f, "BUCKET"), count(f, "BUCKET_OF_BLOODWOOD_SAP"), count(f, "LETVEK_IN_A_BUCKET")], [3, 0, 0]);
  await h.continueLine(f);

  f.player.getInventory().adds(I.LETVEK_IN_A_BUCKET, 1);
  assert.equal(h.PM.emitCanBankItem(f.player, new h.core.Item(I.LETVEK_IN_A_BUCKET, 1)), false);
  await send(f, { type: "inventory_action", itemId: I.LETVEK_IN_A_BUCKET, slot: slot("LETVEK_IN_A_BUCKET"), option: "Release", widgetId: 3214 });
  h.tick(f);
  assert.equal(has(f, "You gently shoo the letvek."), 1);
  assert.deepEqual([count(f, "BUCKET"), count(f, "LETVEK_IN_A_BUCKET")], [4, 0]);
});

test("a bucket of bloodwood sap can be emptied", async (t) => {
  const f = player(t, { items: { BUCKET_OF_BLOODWOOD_SAP: 1 } });
  await send(f, { type: "inventory_action", itemId: I.BUCKET_OF_BLOODWOOD_SAP, slot: 0, option: "Empty", widgetId: 3214 });
  h.tick(f);
  assert.deepEqual([count(f, "BUCKET"), count(f, "BUCKET_OF_BLOODWOOD_SAP")], [1, 0]);
  assert.deepEqual(texts(f), ["You empty the contents of the bucket on the floor."]);
});
