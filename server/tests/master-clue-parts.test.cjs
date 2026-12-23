// Run after `yarn build`: node --test tests/master-clue-parts.test.cjs
// NPCs handing over a master clue's torn part, as normal-world recordings show it (rsprox 3929 ticks 2069-2073 and
// 2182-2189, 3931 ticks 138-142, 3088-3090 and 3174-3178). Real packets, every plugin loaded.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const HANDED = "ItemStatementDialogue: You are handed a torn part of a clue scroll.";
const JUNA_AT = [3252, 9516, 2];
const ROBIN = "cluehelper_cryptic_master_robin", JUNA = "cluehelper_cryptic_master_juna", EWESEY = "cluehelper_cryptic_master_ewesey",
  CROMPERTY = "cluehelper_cryptic_master_wizard_cromperty", GHOMMAL = "cluehelper_cryptic_master_ghommal";
// Chathead sequences.
const CHATHAP1 = 567, CHATHAP2 = 568, CHATSHOCK1 = 571, CHATNEU1 = 588;
const HEAD = (231 << 16) | 2;
let core, I, C, Runtime, master, key;

before(async () => {
  await h.setup([JUNA_AT.slice(0, 2)]);
  core = h.core;
  I = core.ItemIdentifiers;
  C = core.CacheDefinitions;
  Runtime = require("../plugins/treasuretrails/trails/Runtime.TreasureTrails");
  master = require("../plugins/treasuretrails/trails/Tiers.TreasureTrails").byName.get("master");
  key = Runtime.metaKey(master);
});
after(() => h.teardown());

const part = (name) => Runtime.data(master).parts.find((step) => step.key === name);
/** A player on a three-part step of `names`, beside `name`. */
function actor(t, name, { at, names = [ROBIN, EWESEY, JUNA], done, attributes } = {}) {
  const step = part(name);
  assert.ok(step, name);
  const spot = at ?? [step.location.x - 1, step.location.y, step.location.z];
  core.RegionManager.loadMapFiles(spot[0], spot[1]);
  const f = h.actor(t, { at: spot, ...(done && { done }), ...(attributes && { attributes }) });
  f.heads = [];
  const sender = f.player.getPacketSender(), animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, id) => { if (uid === HEAD) f.heads.push(id); return animate(uid, id); };
  const row = Runtime.data(master).steps.find((entry) => entry.family === "skillchallenge" && entry.target === "none").row;
  f.player.getInventory().setItem(0, new core.Item(I.CLUE_SCROLL_MASTER_, 1).setMetaValue(key,
    { version: 1, token: "parts", revision: 0, completed: 1, length: 6, row, parts: names.map((entry) => part(entry).row), found: [false, false, false] }));
  h.ticks(f, 5);
  return f;
}
const count = (f, index) => f.player.getInventory().getAmount(C.getObjId(`trail_master_part${index}`));
const found = (f) => f.player.getInventory().getItems()[0].getMetaValue(key).found;

test("the part comes with \"Here you go.\", so walking off then keeps it (3931 tick 3088)", async (t) => {
  const f = actor(t, EWESEY);
  const npc = h.spawn(f, part(EWESEY).npcIds[0], [part(EWESEY).location.x, part(EWESEY).location.y, part(EWESEY).location.z]);
  npc.setScriptedMovement(true);
  await h.talk(f, npc);
  assert.equal(h.shown(f).text, "Here you go.");
  assert.equal(count(f, 2), 1);
  assert.deepEqual(found(f), [false, true, false]);
  assert.deepEqual(f.heads, [CHATHAP1]);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "You are handed a torn part of a clue scroll.");
  await h.continueLine(f);
  assert.equal(h.shown(f), null);
  assert.equal(count(f, 2), 1, "once");
});

test("Robin praises the bow first; the part comes with his second line (3929 ticks 2069-2073)", async (t) => {
  const f = actor(t, ROBIN);
  f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.TWISTED_BOW, 1));
  for (const [slot, id] of [["BODY_SLOT", I.ARMADYL_CHESTPLATE], ["LEG_SLOT", I.ARMADYL_CHAINSKIRT], ["HEAD_SLOT", I.ARMADYL_HELMET], ["AMULET_SLOT", I.NECKLACE_OF_ANGUISH],
    ["HANDS_SLOT", I.ZARYTE_VAMBRACES], ["FEET_SLOT", I.PEGASIAN_BOOTS], ["CAPE_SLOT", I.AVAS_ASSEMBLER], ["RING_SLOT", I.ARCHERS_RING_I_]])
    f.player.getEquipment().setItem(core.Equipment[slot], new core.Item(id, 1));
  core.BonusManager.update(f.player);
  assert.ok(f.player.getBonusManager().getAttackBonus()[core.BonusManager.ATTACK_RANGE] >= 180, "the 180 ranged attack he asks for");
  const npc = h.spawn(f, part(ROBIN).npcIds[0], [part(ROBIN).location.x, part(ROBIN).location.y, part(ROBIN).location.z]);
  npc.setScriptedMovement(true);
  await h.talk(f, npc);
  assert.equal(h.shown(f).text, "As THE Master Bowman, I am most impressed by your equipment, peasant.");
  assert.equal(count(f, 1), 0);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Here you go.");
  assert.equal(count(f, 1), 1);
  assert.deepEqual(f.heads, [CHATHAP2, CHATHAP1]);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "You are handed a torn part of a clue scroll.");
  // Again, with the last space taken before the part is due.
  await h.continueLine(f);
  f.player.getInventory().delete(C.getObjId("trail_master_part1"), 1);
  await h.talk(f, npc);
  assert.equal(h.shown(f).text, "As THE Master Bowman, I am most impressed by your equipment, peasant.");
  f.player.getInventory().add(new core.Item(I.BRONZE_DAGGER, f.player.getInventory().getFreeSlots()), false);
  await h.continueLine(f);
  assert.equal(h.shown(f), null, "no box for a part he could not give");
  assert.equal(count(f, 1), 0);
});

test("Juna hands over her part and compliments the player's balance (3929 ticks 2182-2189)", async (t) => {
  const f = actor(t, JUNA, { at: [JUNA_AT[0], JUNA_AT[1] + 2, JUNA_AT[2]] });
  const outfit = part(JUNA).equipment;
  const { TRAIL_ITEM_GROUP_PARAM } = require("../plugins/treasuretrails/trails/Catalogue.TreasureTrails");
  const worn = new Set();
  for (const requirement of outfit) {
    const ids = requirement.anyOf ?? [...C.getObjNames().keys()].filter((id) => C.getItem(id)?.params?.get?.(TRAIL_ITEM_GROUP_PARAM) === requirement.group);
    const id = ids.find((entry) => !worn.has(core.ItemDefinition.forId(entry).getEquipmentType()?.getSlot?.()) && core.ItemDefinition.forId(entry).getEquipmentType()?.getSlot?.() >= 0);
    if (id == null) continue;
    const slot = core.ItemDefinition.forId(id).getEquipmentType().getSlot();
    worn.add(slot);
    f.player.getEquipment().setItem(slot, new core.Item(id, 1));
  }
  assert.ok(worn.size >= 3, "three of her god items");
  const said = await h.converse(f, async () => {
    await h.dispatch(f, { type: "object_option", id: C.getLocId?.("tog_juna") ?? 3193, x: JUNA_AT[0], y: JUNA_AT[1], clickType: 1 });
    for (let i = 0; i < 15 && !h.shown(f); i++) h.tick(f);
    assert.equal(count(f, 3), 1, "with her first line");
  });
  assert.deepEqual(said, ["Juna: Here you go.", HANDED, "Juna: Your dedication to balance is astounding adventurer."]);
  assert.deepEqual(f.heads, [CHATHAP1, CHATNEU1]);
});

/** Talks to the nearest of the part's NPCs through the whole hand-over; the part comes with "Here you go.". */
async function handOver(f, npc, index) {
  let at = null;
  const said = await h.converse(f, async () => {
    await h.talk(f, npc);
    for (let i = 0; i < 5 && h.shown(f) && h.shown(f).text !== "Here you go."; i++) await h.continueLine(f);
    at = [h.shown(f)?.text, count(f, index)];
  });
  assert.deepEqual(at, ["Here you go.", 1], npc.getCurrentDefinition(f.player).getName());
  assert.equal(count(f, index), 1, "once");
  return said;
}

// The Warriors' Guild's own two spawns: both doormen stand there, and the quest's varbit shows one of them to each player.
const DOOR = [2879, 3547, 0];
for (const [name, stage, doorman, says, heads] of [
  ["before While Guthix Sleeps Ghommal", 0, "Ghommal", "Your gear is adequate, I'm impressed.", null],
  ["from stage 650 of While Guthix Sleeps Laidee Gnonock", 650, "Laidee Gnonock", "Your gear is adequate. I'm impressed.", [CHATHAP1, CHATSHOCK1]],
  ["after While Guthix Sleeps Laidee Gnonock", null, "Laidee Gnonock", "Your gear is adequate. I'm impressed.", [CHATHAP1, CHATSHOCK1]],
]) test(`${name} hands over the doorman's part (3931 ticks 3174-3178)`, async (t) => {
  const f = actor(t, GHOMMAL, { at: [DOOR[0], DOOR[1] + 1, 0], names: [ROBIN, EWESEY, GHOMMAL] });
  const quest = h.quest("while_guthix_sleeps");
  quest.setStage(f.player, stage ?? quest.completionValue);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.ARMADYL_GODSWORD, 1));
  const doormen = require("../data/definitions/npc-spawns.json").filter((entry) => ["Ghommal", "Laidee Gnonock"].includes(entry.name))
    .map((entry) => h.spawn(f, entry.id, [entry.x, entry.y, entry.level]));
  assert.equal(doormen.length, 2);
  h.tick(f);
  const shown = doormen.filter((npc) => npc.getCurrentDefinition(f.player)?.getActions?.()?.includes("Talk-to"));
  assert.deepEqual(shown.map((npc) => npc.getCurrentDefinition(f.player).getName()), [doorman]);
  assert.deepEqual(await handOver(f, shown[0], 3), [`${doorman}: Here you go.`, HANDED, `${doorman}: ${says}`]);
  if (heads) assert.deepEqual(f.heads, heads);
});

test("every other NPC who has a part gives it with \"Here you go.\" and then shows the box", async (t) => {
  const { conditions } = Runtime.MASTER_PARTS;
  const kept = { ...conditions };
  // Viggora has his own test below. What the others ask of the player's gear is not what this tests.
  for (const [name, rule] of Object.entries(conditions)) conditions[name] = { pass: rule.pass };
  t.after(() => Object.assign(conditions, kept));
  const steps = Runtime.data(master).parts.filter((step) => step.target === "npc" && step.key !== "cluehelper_cryptic_master_viggora");
  assert.equal(steps.length, 14);
  for (const [i, step] of steps.entries()) {
    const index = (i % 3) + 1, others = [ROBIN, EWESEY, JUNA].filter((name) => name !== step.key).slice(0, 2);
    others.splice(index - 1, 0, step.key);
    const f = actor(t, step.key, { names: others });
    // Some forms of an NPC wait on a quest: the first one this player can talk to.
    const npc = step.npcIds.map((id) => h.spawn(f, id, [step.location.x, step.location.y, step.location.z]))
      .find((entry) => /^talk-to$/i.test(entry.getCurrentDefinition(f.player)?.getActions?.()?.[0] ?? ""));
    npc.setScriptedMovement(true);
    const said = await handOver(f, npc, index);
    assert.equal(said.filter((line) => line === HANDED).length, 1, step.key);
    assert.ok(f.heads.includes(CHATHAP1), step.key);
    if (step.key === CROMPERTY) assert.deepEqual([said.at(-1), f.heads], ["Wizard Cromperty: Your magical prowess... it is most impressive.", [CHATHAP1, CHATHAP1]]);
    assert.deepEqual(found(f), [1, 2, 3].map((part) => part === index), step.key);
  }
});

test("Viggora gives his part at each of his three spots, within Curse of the Empty Lord", async (t) => {
  const VIGGORA = "cluehelper_cryptic_master_viggora", key = "curse_of_the_empty_lord";
  // His ghosts in the order of the miniquest's three sequences.
  for (const [i, id] of [6117, 6122, 6123].entries()) {
    const { x, y, level } = require("../data/definitions/npc-spawns.json").find((entry) => entry.id === id);
    const f = actor(t, VIGGORA, { at: [x, y - 1, level], names: [ROBIN, EWESEY, VIGGORA], attributes: { "curse-of-the-empty-lord:sequence": i + 1 } });
    // The last stage before the end: Dhalak has sent the player to him.
    h.quest(key).setStage(f.player, h.quest(key).completionValue - 1);
    f.player.getEquipment().setItem(core.Equipment.RING_SLOT, new core.Item(I.RING_OF_VISIBILITY, 1));
    f.player.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(I.GHOSTSPEAK_AMULET, 1));
    h.PM.emitCustomEvent("equipment:changed", { player: f.player });
    const npc = h.spawn(f, id, [x, y, level]);
    npc.setScriptedMovement(true);
    const said = await handOver(f, npc, 3);
    assert.equal(said.length, 2, String(id));
    assert.equal(said[1], HANDED);
    assert.deepEqual(f.heads, [CHATHAP1]);
    assert.deepEqual(found(f), [false, false, true]);
  }
});
