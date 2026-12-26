// Run after `yarn build`: node --test tests/taste-of-hope-ranis-fight.test.cjs
// A Taste of Hope: the Ranis Drakan fight (Wiki "Ranis Drakan" and "A Taste of Hope"): he takes
// off at 65% health and lands when his vyrewatch die, again at 25%, then enrages; he cannot be
// harmed while airborne or without the Ivandis flail; dying to him resets the fight for Kael to
// restart. Also the roof vents' steam (rsprox-395-rev231: the vents puff together every 14 ticks).
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "taste_of_hope";
const FLAIL = 22398; // Ivandis flail
const VENT = 32551;
const RANIS_PHASE = "quest.taste_of_hope.ranis.phase";
const RANIS_HP = "quest.taste_of_hope.ranis.hp";

before(() => h.setup([[3649, 3227], [3644, 3214]], { definitions: true }));
after(() => h.teardown());

const at = (f) => { const tile = f.player.getLocation(); return [tile.getX(), tile.getY(), tile.getZ()]; };
const phase = (f) => Number(f.player.getAttribute(RANIS_PHASE)) || 0;

function ranisOf(f) {
  return [...h.core.World.getNpcs().stream()].find(
    (npc) => npc && [8244, 8245, 8246, 8247, 8248].includes(npc.getId()) && npc.getOwner?.() === f.player
  );
}

function vyrewatchOf(f) {
  return [...h.core.World.getNpcs().stream()].filter(
    (npc) => npc && [8256, 8257, 8258, 8259].includes(npc.getId()) && npc.getOwner?.() === f.player
  );
}

/** Whole world ticks, as World.process runs them: the combatants move, attack and their hits land. */
function run(f, count = 1) {
  for (let i = 0; i < count; i++) {
    f.tick++;
    h.core.World.process();
  }
}

function fighter(t, stage) {
  const f = h.actor(t, { stage, at: [3649, 3234, 0], done: ["darkness_of_hallowvale"] });
  const skills = f.player.getSkillManager();
  for (const skill of [h.core.Skill.ATTACK, h.core.Skill.STRENGTH, h.core.Skill.DEFENCE, h.core.Skill.HITPOINTS]) {
    skills.setMaxLevels(skill, 99);
    skills.setCurrentLevel(skill, 99);
  }
  f.player.getEquipment().setItem(h.core.Equipment.WEAPON_SLOT, new h.core.Item(FLAIL, 1));
  run(f, 3);
  return f;
}

const heal = (f) => {
  const skills = f.player.getSkillManager();
  skills.setCurrentLevel(h.core.Skill.HITPOINTS, skills.getMaxLevel(h.core.Skill.HITPOINTS));
};

/** Attacks until the fight reaches `want` (bounded; a landed hit at the set hitpoints crosses it). */
function untilPhase(f, npc, want, maxTicks = 300) {
  f.player.getCombat().attack(npc);
  for (let i = 0; i < maxTicks && phase(f) !== want; i++) {
    heal(f);
    if (f.player.getCombat().getTarget?.() !== npc) f.player.getCombat().attack(npc);
    run(f);
  }
  assert.equal(phase(f), want, `the fight reaches phase ${want}`);
}

function killVyrewatch(f, npc) {
  npc.setHitpoints(1);
  f.player.getCombat().attack(npc);
  for (let i = 0; i < 300 && npc.isRegistered?.() !== false; i++) {
    heal(f);
    if (f.player.getCombat().getTarget?.() !== npc) f.player.getCombat().attack(npc);
    run(f);
  }
  assert.equal(npc.isRegistered?.(), false, "the vyrewatch dies to the flail");
}

test("Ranis takes off at 65% and 25%, lands for each pair, then enrages", async (t) => {
  const f = fighter(t, 150);
  const ranis = ranisOf(f);
  assert.ok(ranis, "Ranis is spawned for the fight");
  assert.equal(ranis.getId(), 8244, "he starts in his combat form");

  // Below 65% he takes off (8245) and lands flying (8246) with the first pair.
  ranis.setHitpoints(255);
  untilPhase(f, ranis, 1);
  for (let i = 0; i < 20 && ranis.getNpcTransformationId() !== 8246; i++) run(f);
  assert.equal(ranis.getNpcTransformationId(), 8246, "he lands in his flying form");
  assert.deepEqual(vyrewatchOf(f).map((npc) => npc.getId()).sort(), [8256, 8257], "the first pair is summoned");

  // Airborne, even the flail cannot reach him.
  const aloft = ranis.getHitpoints();
  f.player.getCombat().attack(ranis);
  run(f, 15);
  heal(f);
  run(f, 15);
  assert.equal(ranis.getHitpoints(), aloft, "nothing reaches him while his vyrewatch fight");

  for (const vyrewatch of vyrewatchOf(f)) killVyrewatch(f, vyrewatch);
  run(f, 5);
  assert.equal(phase(f), 2, "the fight returns to the ground");
  assert.equal(ranis.getNpcTransformationId(), 8244, "he lands in his combat form");

  // Below 25% the second pair comes.
  ranis.setHitpoints(95);
  untilPhase(f, ranis, 3);
  for (let i = 0; i < 20 && ranis.getNpcTransformationId() !== 8246; i++) run(f);
  assert.equal(ranis.getNpcTransformationId(), 8246, "he is airborne again");
  assert.deepEqual(vyrewatchOf(f).map((npc) => npc.getId()).sort(), [8258, 8259], "the second pair is summoned");

  for (const vyrewatch of vyrewatchOf(f)) killVyrewatch(f, vyrewatch);
  run(f, 5);
  assert.equal(phase(f), 4, "the enrage phase begins");
  assert.equal(ranis.getNpcTransformationId(), 8248, "he takes his berserk form");
  assert.equal(ranis.getBaseAttackSpeed(), 2, "the berserk form attacks much faster (Wiki)");

  ranis.setHitpoints(1);
  f.player.getCombat().attack(ranis);
  for (let i = 0; i < 300 && h.stage(f) !== 155; i++) {
    heal(f);
    if (f.player.getCombat().getTarget?.() !== ranis) f.player.getCombat().attack(ranis);
    run(f);
  }
  assert.equal(h.stage(f), 155, "killing him ends the fight at the speech of hope");
});

test("dying to Ranis resets the fight so Kael can restart it", async (t) => {
  const f = fighter(t, 150);
  const ranis = ranisOf(f);
  assert.ok(ranis, "Ranis is spawned");

  ranis.setHitpoints(200);
  f.player.getCombat().attack(ranis);
  for (let i = 0; i < 300 && (Number(f.player.getAttribute(RANIS_HP)) || 400) >= 400; i++) {
    heal(f);
    if (f.player.getCombat().getTarget?.() !== ranis) f.player.getCombat().attack(ranis);
    run(f);
  }
  assert.ok((Number(f.player.getAttribute(RANIS_HP)) || 400) < 400, "the fight's damage is kept");

  h.PM.emitCustomEvent("player:died", { player: f.player, killer: ranis, itemsLost: true });
  assert.equal(h.stage(f), 135, "back at Kael's speech, ready to strike again");
  assert.equal(Number(f.player.getAttribute(RANIS_HP)) || 0, 0, "his lost hitpoints are forgotten");
  assert.equal(phase(f), 0, "his phase is forgotten");
  assert.equal(ranisOf(f), undefined, "he is gone from the courtyard");
});

/** Ticks until the world cycle sits at `phase` of the vents' 14-tick cycle. */
function toPhase(f, phase) {
  while (h.core.World.getProcessCycle() % 14 !== phase) h.tick(f);
}

test("the roof vents puff together every 14 ticks, as recorded, and a climb goes on through it", async (t) => {
  // Beside the first vent, on the tile its way down lands on: the north vent (3640,3235) is out of sight from here.
  const f = h.actor(t, { stage: 20, at: [3644, 3213, 1], done: ["darkness_of_hallowvale"] });
  const sounds = [];
  const sender = f.player.getPacketSender();
  const areaSound = sender.sendAreaSound.bind(sender);
  sender.sendAreaSound = (id, x, y, z, loops, delay, radius) => {
    sounds.push({ cycle: h.core.World.getProcessCycle(), id, at: [x, y, z], loops, radius });
    return areaSound(id, x, y, z, loops, delay, radius);
  };
  toPhase(f, 13);
  f.calls.length = 0;
  run(f, 28);
  // rsprox-395-rev231 ticks 15860, 15874, ...: myq4_steam_west_spot and _east_spot with sound 3142 (6 loops, range 8) on one tick.
  const puffs = f.calls.filter((call) => call.name === "sendGraphic")
    .map(({ args: [graphic, tile] }) => [graphic.getId(), tile.getX(), tile.getY(), tile.getZ()]);
  const cycle = [[1531, 3644, 3213, 1], [1532, 3644, 3225, 1]];
  assert.deepEqual(puffs, [...cycle, ...cycle], "two puffs of the two vents in sight, 14 ticks apart");
  assert.deepEqual(sounds.map(({ id, at, loops, radius }) => [id, ...at, loops, radius]),
    [...cycle, ...cycle].map(([, x, y, z]) => [3142, x, y, z, 6, 8]));
  assert.equal(sounds[2].cycle - sounds[0].cycle, 14);

  // The steam never refuses a climb (no recording shows one): on the puff's own tick the vent is climbed.
  toPhase(f, 13);
  await h.clickObject(f, VENT, [3644, 3214]);
  run(f, 4);
  assert.equal(at(f)[2], 2, "the vent is climbed");
  assert.ok(!f.messages.some((message) => /steam/i.test(String(message.text))), "no steam message");
});
