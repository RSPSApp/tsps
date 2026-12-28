// Run after `yarn build`: node --test tests/varlamore-tokens.test.cjs
//
// Varlamore's seven red tokens (Wiki, Token (Varlamore)), the Collector, the nice key's chests and Cobado, through real
// packets with the real plugins, cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const Common = require("../plugins/areas/varlamoretokens/Common.VarlamoreTokens");
const Collector = require("../plugins/areas/varlamoretokens/Collector.VarlamoreTokens");
const Chest = require("../plugins/areas/varlamoretokens/Chest.VarlamoreTokens");
const Cobado = require("../plugins/areas/varlamoretokens/Cobado.VarlamoreTokens");

const INVENTORY = 149 << 16;
const EMOTES = (216 << 16) | 2;
const MUSEUM = [1712, 3163, 0];
const YAWNED = "It's beautiful, isn't it?";
const COLLECTOR = 8491;
/** "Quest list sorting" in the settings' Interfaces category (cache 243), its options a row of three components each. */
const INTERFACES_CATEGORY = 6;
const QUEST_SORT_ROW = 40;
/** One of Cam Torum mine's calcified rocks and a tile beside it. */
const ROCK = { id: 51485, at: [1497, 9540], stand: [1498, 9540, 1] };
let I;
let core;

before(async () => {
  await h.setup([[1500, 3064], [1613, 3091], [1691, 3130], [1712, 3163], [1501, 9698], [1521, 9689], [1623, 3162], [1497, 9540]], { definitions: true });
  core = h.core;
  I = core.ItemIdentifiers;
});
after(() => h.teardown());

/** Makes today a day on which `source` has a token for a name of this length. */
function onDayOf(t, source, length = 9) {
  const monday = Date.UTC(2026, 11, 21, 12);
  const day = [0, 1, 2, 3, 4, 5, 6].map((n) => monday + n * 86400000).find((at) => Common.sourceFor(length, at) === source);
  t.mock.method(Date, "now", () => day);
}

const has = (f, id) => f.player.getInventory().getAmount(id);
const heard = (f, text) => f.messages.filter((m) => m.text === text).length;
const token = (source) => Common.tokenOf(source);
const id = (name) => core.CacheDefinitions.getObjId(name);
const wear = (f, slot, itemId) => f.player.getEquipment().setItem(slot, new core.Item(itemId, 1));
const items = (f, itemId, option) => h.dispatch(f, { type: "inventory_action", widgetId: INVENTORY, slot: f.player.getInventory().getSlotForItemId(itemId), itemId, option });
const useOnLoc = (f, itemId, objectId, [x, y]) => h.dispatch(f, { type: "item_on_object", itemId, slot: f.player.getInventory().getSlotForItemId(itemId), widgetId: INVENTORY, objectId, x, y });
const emote = (f, slot, opId = 1) => h.dispatch(f, { type: "widget_action", widgetId: EMOTES, groupId: 216, childId: 2, slot, buttonNum: opId, opId, itemId: -1 });
const fill = (f) => { while (f.player.getInventory().getFreeSlots() > 0) f.player.getInventory().add(new core.Item(I.BUCKET, 1), false); };
const onFloor = (f, itemId) => core.ItemOnGroundManager.getGroundItem(f.player.getUsername(), itemId, f.player.getLocation(), null) != null;

test("the day's source follows the Wiki's table: weekday, name length, UTC", () => {
  const monday = Date.UTC(2026, 11, 21);
  const row = (length) => [0, 1, 2, 3, 4, 5, 6].map((n) => Common.sourceFor(length, monday + n * 86400000));
  const order = ["colosseum", "buffalo", "digging", "mining", "pickpocketing", "fishing", "bones"];
  assert.deepEqual(row(1), order);
  assert.deepEqual(row(8), order);
  assert.deepEqual(row(2), ["bones", ...order.slice(0, 6)]);
  assert.deepEqual(row(12), ["mining", "pickpocketing", "fishing", "bones", "colosseum", "buffalo", "digging"]);
  assert.equal(Common.sourceFor(1, monday - 1), "bones", "Sunday until midnight UTC");
  assert.equal(new Set(Common.RED).size, 7);
});

test("digging: the tile, the day, no second while the first is carried, and a full pack", async (t) => {
  onDayOf(t, "digging");
  const f = h.actor(t, { at: [1500, 3064, 0], items: [I.SPADE] });
  await items(f, I.SPADE, "Dig");
  h.ticks(f, 3);
  assert.equal(has(f, token("digging")), 1);
  assert.match(h.shown(f)?.text ?? "", /You dig up a small token\./);
  assert.ok(f.animations.some((animation) => animation.id === 830), "dug, not only found");
  await h.continueLine(f);
  await items(f, I.SPADE, "Dig");
  h.ticks(f, 3);
  assert.equal(has(f, token("digging")), 1, "one is carried already");
  f.player.getInventory().deleteNumber(token("digging"), 1);
  fill(f);
  await items(f, I.SPADE, "Dig");
  h.ticks(f, 3);
  assert.equal(has(f, token("digging")), 0);
  assert.equal(onFloor(f, token("digging")), true, "at their feet");

  const beside = h.actor(t, { at: [1501, 3064, 0], items: [I.SPADE] });
  await items(beside, I.SPADE, "Dig");
  h.ticks(beside, 3);
  assert.equal(has(beside, token("digging")), 0, "the next tile");
});

test("digging on another day's source finds nothing", async (t) => {
  onDayOf(t, "mining");
  const f = h.actor(t, { at: [1500, 3064, 0], items: [I.SPADE] });
  await items(f, I.SPADE, "Dig");
  h.ticks(f, 3);
  assert.equal(Common.RED.some((red) => has(f, red)), false);
});

test("bones: a chisel on blessed bat bones, not on others", async (t) => {
  onDayOf(t, "bones");
  const f = h.actor(t, { at: [1500, 3064, 0], items: [I.CHISEL, I.BLESSED_BAT_BONES, I.BLESSED_BAT_BONES] });
  const slot = (itemId) => f.player.getInventory().getSlotForItemId(itemId);
  await h.dispatch(f, { type: "inventory_use_on", itemId: I.CHISEL, slot: slot(I.CHISEL), target: { kind: "inventory", slot: slot(I.BLESSED_BAT_BONES) } });
  h.ticks(f, 8);
  assert.equal(has(f, I.BLESSED_BAT_BONES), 0);
  assert.equal(has(f, token("bones")), 1, "two bones, one token");
  assert.equal(heard(f, "You find a small token while breaking down bones."), 1);

  const other = h.actor(t, { at: [1500, 3064, 0], items: [I.CHISEL, I.BLESSED_BIG_BONES] });
  await items(other, I.BLESSED_BIG_BONES, "Break-down");
  h.ticks(other, 3);
  assert.equal(has(other, I.BLESSED_BIG_BONES), 0);
  assert.equal(has(other, token("bones")), 0);
});

test("pickpocketing: only the citizen beside the food, with a real pick", async (t) => {
  onDayOf(t, "pickpocketing");
  t.mock.method(Math, "random", () => 0);
  for (const [tile, expected] of [[[1691, 3130, 0], 1], [[1692, 3132, 0], 0]]) {
    const f = h.actor(t, { at: [tile[0], tile[1] + 1, 0] });
    f.player.getSkillManager().setMaxLevels(core.Skill.THIEVING, 99);
    f.player.getSkillManager().setCurrentLevel(core.Skill.THIEVING, 99, false);
    const npc = h.spawn(f, 13200, tile);
    const options = npc.getDefinition().getActions?.() ?? core.CacheDefinitions.getNpc(13200).actions;
    await h.dispatch(f, { type: "npc_option", index: npc.getIndex(), clickType: options.indexOf("Pickpocket") + 1 });
    h.ticks(f, 6);
    assert.ok(f.messages.some((m) => /You pick the woman's pocket/.test(m.text)), JSON.stringify(f.messages));
    assert.equal(has(f, token("pickpocketing")), expected);
    assert.equal(heard(f, "You find a small token while pickpocketing."), expected);
  }
});

/** Attacks the monster until it is dead and gone, with a real click; returns where it died. */
async function kill(f, npc) {
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH]) {
    f.player.getSkillManager().setMaxLevels(skill, 99);
    f.player.getSkillManager().setCurrentLevel(skill, 99, false);
  }
  const actions = core.CacheDefinitions.getNpc(npc.getId()).actions;
  npc.setHitpoints(1);
  const dead = () => core.World.getRemoveNPCQueue().includes(npc);
  await h.dispatch(f, { type: "npc_option", index: npc.getIndex(), clickType: actions.indexOf("Attack") + 1 });
  for (let i = 0; i < 200 && !dead(); i++) {
    f.player.getCombat().preMovementProcess();
    f.player.getCombat().postMovementProcess();
    npc.getCombat().getHitQueue().process(core.World.getProcessCycle());
    h.tick(f);
  }
  assert.equal(dead(), true, "killed");
  return npc.getLocation();
}

test("the buffalo: its pen's own, in gloves that keep nettles off, killed by a real attack", async (t) => {
  onDayOf(t, "buffalo");
  const random = Math.random;
  t.mock.method(Math, "random", () => /NpcDrops\.plugin/.test(new Error().stack) ? 0 : random()); // any row with a chance drops
  for (const [spawn, gloves, expected] of [
    [[1613, 3091, 0], I.LEATHER_GLOVES, true], [[1613, 3091, 0], null, false], [[1610, 3091, 0], I.LEATHER_GLOVES, false],
  ]) {
    const f = h.actor(t, { at: [spawn[0], spawn[1] + 2, 0] });
    if (gloves) wear(f, core.Equipment.HANDS_SLOT, gloves);
    const at = await kill(f, h.spawn(f, 13004, spawn));
    const dropped = core.ItemOnGroundManager.getGroundItem(f.player.getUsername(), token("buffalo"), at, null);
    assert.equal(dropped != null, expected, `${spawn} ${gloves}`);
    assert.equal(heard(f, "The buffalo drops a small token."), expected ? 1 : 0);
    const others = Common.RED.filter((red) => red !== token("buffalo"));
    assert.deepEqual(others.filter((red) => core.ItemOnGroundManager.getGroundItem(f.player.getUsername(), red, at, null)), [], "nor another source's");
    if (dropped) {
      assert.ok(dropped.getItem().getMetaValue("varlamore-tokens:copy"), "one of its own in the bank");
      core.ItemOnGroundManager.deregister(dropped);
    }
  }
});

test("mining: a calcified rock, really mined, while Scape Main plays", async (t) => {
  onDayOf(t, "mining");
  t.mock.method(Math, "random", () => 0);
  for (const [track, expected] of [[16, 1], [327, 0]]) {
    const f = h.actor(t, { at: ROCK.stand, items: [I.RUNE_PICKAXE] });
    f.player.getSkillManager().setMaxLevels(core.Skill.MINING, 99);
    f.player.getSkillManager().setCurrentLevel(core.Skill.MINING, 99, false);
    h.tick(f);
    f.player.getPacketSender().sendSong(track);
    await h.dispatch(f, { type: "object_option", id: ROCK.id, x: ROCK.at[0], y: ROCK.at[1], clickType: 1 });
    for (let i = 0; i < 40 && !has(f, I.BLESSED_BONE_SHARDS); i++) h.tick(f);
    assert.ok(has(f, I.BLESSED_BONE_SHARDS) > 0, "mined");
    assert.equal(has(f, token("mining")), expected, `track ${track}`);
    assert.equal(heard(f, "You find a small token while mining."), expected);
    await h.dispatch(f, { type: "move", worldX: ROCK.stand[0], worldY: ROCK.stand[1], run: false });
  }
});

test("the Colosseum: wave 3's loot has one for a partyhat, whatever its colour but silver", (t) => {
  onDayOf(t, "colosseum");
  const Loot = require("../plugins/minigames/colosseum/Loot.Colosseum");
  const f = h.actor(t, { at: [1500, 3064, 0] });
  const rolled = (wave, hat) => {
    f.player.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(hat ?? -1, hat ? 1 : 0));
    return Loot.roll(wave, f.player, () => 0.9999).some((drop) => drop.id === token("colosseum"));
  };
  for (const hat of [I.RED_PARTYHAT, I.BLACK_PARTYHAT, I.RAINBOW_PARTYHAT]) assert.equal(rolled(3, hat), true, String(hat));
  assert.equal(rolled(3, I.SILVER_PARTYHAT), false);
  assert.equal(rolled(3, I.PARTYHAT__SPECS ?? 12399), false);
  assert.equal(rolled(3, null), false);
  assert.equal(rolled(2, I.RED_PARTYHAT), false);
  assert.equal(rolled(4, I.RED_PARTYHAT), false);
});

/** Fishes a bream spot until something is caught, moving to each lane as needed. */
async function fishBream(f, [x, y]) {
  await h.dispatch(f, { type: "object_option", id: 62193, x, y, clickType: 1 });
  const before = f.player.getInventory().getValidItems().length;
  for (let i = 0; i < 400; i++) {
    h.tick(f);
    if (f.player.getInventory().getValidItems().length > before) return true;
  }
  return false;
}

/** Picks how the Quest List is sorted in the All Settings window. */
async function sortQuestList(f, option) {
  const click = (group, child, slot) => h.dispatch(f, {
    type: "widget_action", widgetId: (group << 16) | child, groupId: group, childId: child, slot, buttonNum: 1, opId: 1, itemId: -1,
  });
  await click(116, 32, -1);
  await click(134, 24, INTERFACES_CATEGORY);
  await click(134, 20, QUEST_SORT_ROW);
  await click(134, 29, option * 3);
  assert.equal(f.player.getPacketSender().getVarbit(13772), option);
  f.player.getPacketSender().sendInterfaceRemoval();
}

test("fishing: bream with the quest list sorted by Storyline", async (t) => {
  onDayOf(t, "fishing");
  for (const [sort, expected, spot, at] of [
    [5, 1, [1501, 9698], [1501, 9699, 0]], [1, 0, [1501, 9698], [1501, 9699, 0]], [5, 1, [1521, 9689], [1520, 9689, 0]],
  ]) {
    const f = h.actor(t, { at, items: [I.BIG_FISHING_NET], done: ["lost_city", "perilous_moons"] });
    f.player.getSkillManager().setMaxLevels(core.Skill.FISHING, 99);
    f.player.getSkillManager().setCurrentLevel(core.Skill.FISHING, 99, false);
    await sortQuestList(f, sort);
    assert.equal(await fishBream(f, spot), true, "a bream");
    assert.equal(has(f, token("fishing")), expected);
    assert.equal(heard(f, "You find a small token while fishing."), expected);
  }
});

/** The bank's slots that hold the item: one amount for each. */
const bankSlots = (f, itemId) => Array.from({ length: core.Bank.TOTAL_BANK_TABS }, (_, tab) => tab)
  .filter((tab) => tab !== core.Bank.BANK_SEARCH_TAB_INDEX)
  .flatMap((tab) => f.player.getBank(tab).getValidItems().filter((item) => item.getId() === itemId).map((item) => item.getAmount()));

test("a source gives another once the first is banked, and the bank never stacks them", async (t) => {
  onDayOf(t, "digging");
  const f = h.actor(t, { at: [1500, 3064, 0], items: [I.SPADE] });
  for (let i = 0; i < 3; i++) {
    await items(f, I.SPADE, "Dig");
    h.ticks(f, 3);
    await h.continueLine(f);
    f.player.getBank(0).open();
    await h.dispatch(f, { type: "widget_action", widgetId: (15 << 16) | 3, groupId: 15, childId: 3,
      slot: f.player.getInventory().getSlotForItemId(token("digging")), itemId: token("digging"), buttonNum: 2, opId: 2 });
    assert.equal(has(f, token("digging")), 0, "banked");
    f.player.getPacketSender().sendInterfaceRemoval();
    h.ticks(f, 1);
  }
  assert.deepEqual(bankSlots(f, token("digging")), [1, 1, 1]);
});

test("the Colosseum's chest banks its token as one of its own, too", async (t) => {
  onDayOf(t, "colosseum");
  const Loot = require("../plugins/minigames/colosseum/Loot.Colosseum");
  const Rewards = require("../plugins/minigames/colosseum/Rewards.Colosseum");
  const f = h.actor(t, { at: [1500, 3064, 0] });
  wear(f, core.Equipment.HEAD_SLOT, I.RED_PARTYHAT);
  for (const [i, button] of [15, 15, 17].entries()) {
    const run = { player: f.player, wave: 3, random: () => 0.9999, chest: {}, modifiers: { activeMask: () => 0 }, loot: { rewards: [], future: Loot.roll(3, f.player, () => 0.9999), previous: [] } };
    t.mock.method(require("../plugins/minigames/colosseum/Run.Colosseum"), "runOf", () => run);
    Rewards.echoCompleted(run, []);
    Rewards.openChest({ player: f.player });
    const widgetId = (864 << 16) | button;
    await h.dispatch(f, { type: "widget_action", widgetId, groupId: 864, childId: button, ...(i === 2 ? { slot: 1, itemId: token("colosseum") } : { slot: -1, itemId: -1 }), buttonNum: 1, opId: 1 });
    assert.deepEqual([bankSlots(f, token("colosseum")), has(f, token("colosseum"))], [[[1], [1, 1], [1, 1]][i], i === 2 ? 1 : 0]);
  }
  assert.ok(f.player.getInventory().getById(token("colosseum")).getMetaValue("varlamore-tokens:copy"), "taken by hand, too");
});

// ------------------------------------------------------------------ the Collector

/** The Emotes tab's slot for Yawn. */
const YAWN_SLOT = 11;

async function yawn(f, opId = 1) {
  await emote(f, YAWN_SLOT, opId);
  h.tick(f);
  return Collector.visits.get(f.player)?.npc ?? null;
}

function visitor(t, extra = {}) {
  const f = h.actor(t, { at: MUSEUM, ...extra });
  wear(f, core.Equipment.AMULET_SLOT, I.EMERALD_NECKLACE);
  return f;
}

test("a yawn in the Grand Museum calls the Collector to a player in one or two of the clue's items", async (t) => {
  const f = visitor(t);
  const npc = await yawn(f);
  assert.equal(npc?.getId(), COLLECTOR);
  assert.equal(npc.getLocation().getDistance(f.player.getLocation()), 1);
  assert.equal(await yawn(f), npc, "a second yawn calls nobody else");

  const all = visitor(t);
  wear(all, core.Equipment.LEG_SLOT, I.BLUE_SKIRT);
  assert.ok(await yawn(all), "two");
  const three = visitor(t);
  wear(three, core.Equipment.LEG_SLOT, I.BLUE_SKIRT);
  wear(three, core.Equipment.BODY_SLOT, I.TURQUOISE_ROBE_TOP);
  assert.equal(await yawn(three), null, "all three are the clue's");
  const none = h.actor(t, { at: MUSEUM });
  assert.equal(await yawn(none), null, "none");
  for (const y of [3156, 3158]) {
    const outside = visitor(t, { at: [1712, y, 0] });
    assert.equal(await yawn(outside), null, "in front of the doors");
  }
});

test("seven tokens for a nice key, and he goes", async (t) => {
  const f = visitor(t, { items: [...Common.RED, ...Array(21).fill(995).map(() => I.BUCKET)] });
  const npc = await yawn(f);
  const said = await h.converse(f, () => h.talk(f, npc), ["Yes, here they are.", "Yes, I suppose you can."]);
  assert.ok(said.some((line) => line.includes(YAWNED)), JSON.stringify(said));
  assert.ok(said.some((line) => /You hand your collection of tokens to the Collector/.test(line)), JSON.stringify(said));
  assert.equal(has(f, I.A_NICE_KEY), 1);
  assert.equal(Common.different(f.player, Common.RED), 0);
  h.ticks(f, Collector.LEAVE_TICKS + 1);
  assert.equal(Collector.visits.has(f.player), false);
  assert.equal(core.World.getNpcs().get(npc.getIndex()) === npc, false, "gone from the world");
});

test("six tokens, none, or a refusal keep everything; and a token lost mid-talk ends the trade", async (t) => {
  const six = visitor(t, { items: Common.RED.slice(1) });
  let npc = await yawn(six);
  let said = await h.converse(six, () => h.talk(six, npc));
  assert.ok(said.some((line) => line.includes("Only some?")), JSON.stringify(said));
  assert.equal(Common.different(six.player, Common.RED), 6);
  h.ticks(six, 4);
  assert.equal(Collector.visits.has(six.player), false);

  const none = visitor(t);
  npc = await yawn(none);
  said = await h.converse(none, () => h.talk(none, npc));
  assert.ok(said.some((line) => line.includes("What tokens?")), JSON.stringify(said));

  const no = visitor(t, { items: [...Common.RED] });
  npc = await yawn(no);
  await h.converse(no, () => h.talk(no, npc), ["Yes, here they are.", "No."]);
  assert.equal(has(no, I.A_NICE_KEY), 0);
  assert.equal(Common.different(no.player, Common.RED), 7);

  const cheat = visitor(t, { items: [...Common.RED] });
  npc = await yawn(cheat);
  await h.converse(cheat, () => h.talk(cheat, npc), ["Yes, here they are."]);
  cheat.player.getInventory().deleteNumber(Common.RED[3], 1);
  await h.converse(cheat, async () => h.choose(cheat, "Yes, I suppose you can."));
  assert.equal(has(cheat, I.A_NICE_KEY), 0);
  assert.equal(Common.different(cheat.player, Common.RED), 6);
});

test("a player moved away mid-talk hands over nothing and is told nothing", async (t) => {
  const f = visitor(t, { items: [...Common.RED] });
  const npc = await yawn(f);
  await h.converse(f, () => h.talk(f, npc), ["Yes, here they are."]);
  f.player.setLocation(new core.Location(1712, 3110, 0));
  h.ticks(f, 2);
  const said = await h.converse(f, async () => h.choose(f, "Yes, I suppose you can."));
  assert.equal(said.some((line) => /You hand your collection/.test(line)), false, JSON.stringify(said));
  assert.deepEqual([has(f, I.A_NICE_KEY), Common.different(f.player, Common.RED)], [0, 7]);
});

test("he leaves with his player, and after a minute untalked to", async (t) => {
  const f = visitor(t);
  const npc = await yawn(f);
  f.player.setLocation(new core.Location(1712, 3150, 0));
  h.tick(f);
  h.tick(f);
  assert.equal(Collector.visits.has(f.player), false);
  assert.notEqual(core.World.getNpcs().get(npc.getIndex()), npc);

  const waits = visitor(t);
  await yawn(waits);
  h.ticks(waits, Collector.STAY_TICKS - 5);
  assert.equal(Collector.visits.has(waits.player), true);
  h.ticks(waits, 6);
  assert.equal(Collector.visits.has(waits.player), false);

  const quits = visitor(t);
  await yawn(quits);
  h.PM.emitPlayerLogout({ player: quits.player, username: quits.player.getUsername() });
  assert.equal(Collector.visits.has(quits.player), false, "logged out");
});

// ------------------------------------------------------------------ the key's chest

test("a nice key opens the one chest that is the player's, and no other", async (t) => {
  const loc = core.CacheDefinitions.getLocId("varlamore_nice_chest");
  const here = Chest.CHESTS[0].split(",").map(Number);
  const f = h.actor(t, { at: [here[0], here[1] + 1, 0], items: [I.A_NICE_KEY] });
  f.player.setAttribute(Chest.RIGHT_CHEST_ATTRIBUTE, Chest.CHESTS[5]);
  await useOnLoc(f, I.A_NICE_KEY, loc, here);
  h.ticks(f, 3);
  assert.equal(heard(f, "You put your nice key into the lock and give it a wiggle, but it just won't quite budge."), 1);
  assert.equal(has(f, I.A_NICE_KEY), 1);

  f.player.setAttribute(Chest.RIGHT_CHEST_ATTRIBUTE, Chest.CHESTS[0]);
  await useOnLoc(f, I.A_NICE_KEY, loc, here);
  h.ticks(f, 2);
  assert.equal(heard(f, "You find something nice."), 1);
  assert.deepEqual([has(f, I.A_NICE_KEY), has(f, I.UNCUT_RED_TOPAZ)], [0, 1]);
  assert.match(h.shown(f)?.text ?? "", /Wow, this is really nice\./);
  const at = () => core.MapObjects.getType(new core.Location(...here), 10, null)?.getId();
  assert.equal(at(), core.CacheDefinitions.getLocId("varlamore_nice_chest_open"));
  h.ticks(f, 8);
  assert.equal(at(), loc, "shut again");
  assert.equal(f.player.getAttribute(Chest.RIGHT_CHEST_ATTRIBUTE), "", "drawn anew for the next key");
});

// ------------------------------------------------------------------ Cobado

const COBADO = () => core.NpcIdentifiers.COBADO ?? 13341;

function shopper(t, held) {
  const f = h.actor(t, { at: MUSEUM, items: held });
  wear(f, core.Equipment.HEAD_SLOT, id("orange_hat"));
  f.cobado = h.spawn(f, COBADO(), [1713, 3163, 0]);
  return f;
}

/** Asks about the orange on his head, whichever menu it takes. */
async function askAboutOrange(f, chosen = () => {}) {
  const from = f.said.length;
  await h.talk(f, f.cobado);
  for (let i = 0; i < 40 && h.shown(f); i++) {
    const line = h.shown(f);
    if (line.who === "menu") { await h.choose(f, line.text.split("|").find((option) => /orange|head|token/i.test(option)) ?? line.text.split("|").at(-1)); chosen(); }
    else await h.continueLine(f);
  }
  return f.said.slice(from).map((line) => line.text).join("\n");
}

test("Cobado: every token wins the muffin and 100,000 coins, once; the tokens stay", async (t) => {
  const all = [...Common.RED, ...Common.NASTY.slice(0, 4), Common.PURPLE[2]];
  const f = shopper(t, all);
  const said = await askAboutOrange(f);
  assert.equal(has(f, I.COINS), 100000, said);
  assert.equal(has(f, I.BLUEBERRY_MUFFIN), 1);
  for (const itemId of all) assert.equal(has(f, itemId), 1);
  await askAboutOrange(f);
  assert.equal(has(f, I.COINS), 100000, "once");
});

test("Cobado: one coin, once, for the purple token without the rest; nothing without it", async (t) => {
  const f = shopper(t, [...Common.RED, ...Common.NASTY.slice(0, 3), Common.PURPLE[0]]);
  const said = await askAboutOrange(f);
  assert.equal(has(f, I.COINS), 1, said);
  await askAboutOrange(f);
  assert.equal(has(f, I.COINS), 1);
  const bare = shopper(t, [...Common.RED]);
  await askAboutOrange(bare);
  assert.equal(has(bare, I.COINS), 0);
});

test("Cobado: a player moved away mid-talk gets nothing", async (t) => {
  const f = shopper(t, [...Common.RED, ...Common.NASTY.slice(0, 4), Common.PURPLE[0]]);
  await askAboutOrange(f, () => f.player.setLocation(new core.Location(1712, 3110, 0)));
  assert.deepEqual([has(f, I.COINS), has(f, I.BLUEBERRY_MUFFIN), Boolean(f.player.getAttribute(Cobado.REWARDED_ATTRIBUTE))], [0, 0, false]);
});
