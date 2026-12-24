// Run after `yarn build`: node --test tests/ursine-chainmace-special.test.cjs
// Bear Down, the Ursine chainmace's special attack (docs/revenant-weapons.md), in a real world with every plugin
// loaded: the special attack button, the attack and the run orb are real clicks. Only the dice are fixed. Ticks are
// compared with rsprox 4095 (the struck player's client, tick 41) and 4096 (the attacker's, ticks 1786 and 4620).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const World = require("./helpers/boss-world.cjs");
const { CHARGES_META, DEPOSIT_META } = require("../plugins/items/RevenantWeapons.plugin")._test;
const { npcs: NPC_SOUNDS } = require("../data/definitions/npc-combat-sounds.json");

const WILDERNESS = [3160, 3544];
const TILE = [3222, 3230];
const COMBAT_TAB = 593;
const SPECIAL_BUTTON = 41;
const RUN_VARP = 173;
const SPECIAL_ANIMATION = 9963;
const SPECIAL_GRAPHIC = 2342;
const SPECIAL_SOUND = 3869;
const BLEED_SOUND = 2708;
const REFUSED = "Your bleeding prevents you from running!";
let core, I;
before(async () => { ({ core } = await World.start([TILE, WILDERNESS])); I = core.ItemIdentifiers; });
after(() => World.stop());

const now = () => core.World.getProcessCycle();
const agility = (it) => it.getSkillManager().getCurrentLevel(core.Skill.AGILITY);
const from = (start, entries) => entries.map(([tick, ...rest]) => [tick - start, ...rest]);

/** Notes, with its tick, each thing a client of `it` would see or hear. */
function watch(it) {
  const seen = { animations: [], graphics: [], sounds: [], areaSounds: [], hits: [] };
  const note = (on, name, into, read) => {
    const real = on[name].bind(on);
    on[name] = (...args) => { into.push([now(), ...read(...args)]); return real(...args); };
  };
  note(it, "performAnimation", seen.animations, (animation) => [animation.getId(), animation.getDelay()]);
  note(it, "performGraphic", seen.graphics, (graphic) => [graphic.getId(), graphic.height, graphic.delay]);
  note(it, "addTickHit", seen.hits, (hit) => [hit.getDamage(), hit]);
  if (it.isPlayer()) {
    note(it.getPacketSender(), "sendSoundEffect", seen.sounds, (id) => [id]);
    note(it.getPacketSender(), "sendAreaSound", seen.areaSounds, (id, x, y, level, loops, delay, radius) => [id, radius]);
  }
  return seen;
}

function attacker(t, tile, ether = 100) {
  const it = World.player(t, tile);
  World.wear(it, I.URSINE_CHAINMACE);
  const mace = it.getEquipment().get(core.Equipment.WEAPON_SLOT);
  mace.setMetaValue(DEPOSIT_META, true);
  if (ether) mace.setMetaValue(CHARGES_META, ether);
  it.mace = mace;
  it.getSession().setPlayer(it); // whose hitsplats are their own
  return it;
}

/** `first`: who takes their turn first. The server draws it at random every 100 ticks or so, as the live game does. */
function victimOf(t, damage, { ether, first = "victim" } = {}) {
  const victim = World.player(t, [WILDERNESS[0] + 1, WILDERNESS[1]]);
  const it = attacker(t, WILDERNESS, ether);
  t.mock.method(core.World, "orderedPlayersForCycle", () => (first === "victim" ? [victim, it] : [it, victim]));
  victim.getSkillManager().setMaxLevels(core.Skill.AGILITY, 72, false).setCurrentLevel(core.Skill.AGILITY, 72, false);
  victim.setRunning(true);
  World.fixDice(it, victim, [damage]);
  World.tick(2);
  return { it, victim };
}

const attackPlayer = (it, on) => World.send(it, { type: "player_option", index: on.getIndex(), option: 1 });
const pressSpecial = (it) => World.click(it, COMBAT_TAB, SPECIAL_BUTTON, 65535);
const pressRun = (it, on = 1) => World.send(it, { type: "varp_transmit", varpId: RUN_VARP, value: on });

/** Presses the special attack button and attacks once; the tick of the swing. */
async function bearDown(it, target, attack = attackPlayer) {
  it.setSpecialPercentage(100);
  const seen = watch(it);
  await pressSpecial(it);
  await attack(it, target);
  assert.ok(World.until(() => seen.animations.some(([, id]) => id === SPECIAL_ANIMATION), 10), "the special swing");
  it.getCombat().reset(); // one swing only
  return { seen, swing: seen.animations.find(([, id]) => id === SPECIAL_ANIMATION)[0] };
}

test("on a player: the swing, the later blow, five hits of 4, the sounds, Agility and running, on the recorded ticks", async (t) => {
  const { it, victim } = victimOf(t, 24);
  const theirs = watch(victim);
  const { seen, swing } = await bearDown(it, victim);
  assert.deepEqual(from(swing, seen.graphics).filter(([, id]) => id === SPECIAL_GRAPHIC), [[0, SPECIAL_GRAPHIC, 98, 0]]);
  assert.deepEqual(from(swing, theirs.areaSounds).filter(([, id]) => id === SPECIAL_SOUND), [[0, SPECIAL_SOUND, 5]]);
  assert.deepEqual(from(swing, theirs.animations), [[0, 424, 30]], "the block waits for the later blow");
  assert.equal(it.getSpecialPercentage(), 50);
  assert.equal(it.mace.getMetaValue(CHARGES_META), 99, "one ether, as any attack");
  assert.equal(victim.isRunningReturn(), true);

  World.tick(1);
  assert.equal(victim.isRunningReturn(), false, "running stops the tick before the blow");
  assert.equal(victim.getHitpoints(), 99);
  assert.equal(agility(victim), 72);

  World.tick(1);
  assert.equal(victim.getHitpoints(), 75, "a tick later than an ordinary swing");
  assert.equal(agility(victim), 52);
  World.tick(12);
  assert.deepEqual(from(swing, theirs.hits).map(([tick, damage]) => [tick, damage]),
    [[2, 24], [3, 4], [5, 4], [7, 4], [9, 4], [11, 4]]);
  assert.equal(victim.getHitpoints(), 55);
  for (const [who, sounds] of [["victim", theirs.sounds], ["attacker", seen.sounds]]) {
    assert.deepEqual(from(swing, sounds).filter(([, id]) => id === BLEED_SOUND).map(([tick]) => tick), [2, 4, 6, 8, 10], who);
  }
  const looks = (viewer, onMe) => theirs.hits.map(([, , hit]) => viewer.getSession().hitView(hit, onMe).type);
  assert.deepEqual(looks(victim, true), [16, 16, 16, 16, 16, 16]);
  assert.deepEqual(looks(it, false), [16, 17, 17, 17, 17, 17], "the bleed is not the attacker's own hitsplat");
  for (const [who, sounds] of [["victim", theirs.sounds], ["attacker", seen.sounds]]) {
    assert.deepEqual(from(swing, sounds).filter(([, id]) => id >= 518 && id <= 521).map(([tick]) => tick),
      [2, 3, 5, 7, 9, 11], `${who}: the blow and each hit hurt aloud`);
  }
});

test("an attacker who acts first lands everything a tick sooner, still a tick after an ordinary swing", async (t) => {
  const { it, victim } = victimOf(t, 10, { first: "attacker" });
  const theirs = watch(victim);
  const { swing } = await bearDown(it, victim);
  World.tick(12);
  assert.deepEqual(from(swing, theirs.hits).map(([tick]) => tick), [1, 2, 4, 6, 8, 10]);
  theirs.hits.length = 0;
  const seen = watch(it);
  await attackPlayer(it, victim);
  assert.ok(World.until(() => theirs.hits.length > 0, 10));
  assert.equal(theirs.hits[0][0], seen.animations[0][0], "an ordinary swing lands on its own tick");
});

test("the run orb is refused until the tick after the last hit, and Ctrl-click cannot run either", async (t) => {
  const { it, victim } = victimOf(t, 10);
  const { swing } = await bearDown(it, victim);
  World.tick(2);
  const answers = [];
  while (now() - swing < 13) {
    victim.messages.length = 0;
    await pressRun(victim);
    victim.getMovementQueue().requestWalk(new core.Location(WILDERNESS[0] + 20, WILDERNESS[1], 0), true);
    World.tick(1);
    answers.push([now() - swing, victim.messages.includes(REFUSED), victim.isRunningReturn(), victim.getMovementQueue().isRunToggled()]);
  }
  assert.deepEqual(answers.filter(([, refused]) => refused).map(([tick]) => tick), [3, 4, 5, 6, 7, 8, 9, 10, 11]);
  assert.ok(answers.filter(([, refused]) => refused).every(([, , running, runs]) => !running && !runs), JSON.stringify(answers));
  assert.deepEqual(answers.find(([tick]) => tick === 12), [12, false, true, true], "allowed again (4095 tick 498)");
});

test("turning run off while bleeding says nothing", async (t) => {
  const { it, victim } = victimOf(t, 10);
  await bearDown(it, victim);
  World.tick(3);
  await pressRun(victim, 0);
  World.tick(1);
  assert.equal(victim.messages.includes(REFUSED), false);
});

/** A Hill giant that stands still, and the attacker beside it. */
function giantOf(t, hitpoints, damage) {
  const giant = core.NPC.create(core.NpcIdentifiers.HILL_GIANT, new core.Location(...TILE));
  giant.getMovementCoordinator().setRadius(0);
  giant.setHitpoints(hitpoints);
  core.World.getNpcs().add(giant);
  t.after(() => core.World.getNpcs().remove(giant));
  const it = attacker(t, [TILE[0] - 1, TILE[1]]);
  World.fixDice(it, giant, [damage]);
  World.tick(2);
  return { it, giant };
}

const attackNpc = (it, on) => World.send(it, { type: "npc_option", index: on.getIndex(), clickType: 2 });

test("on a monster: the first 4 with the blow, then every other tick, as the attacker's own damage and for no XP", async (t) => {
  const { it, giant } = giantOf(t, 500, 8);
  const theirs = watch(giant);
  const { seen, swing } = await bearDown(it, giant, attackNpc);
  const experience = () => it.getSkillManager().getTotalExperience?.() ?? it.getSkillManager().getExperience(core.Skill.HITPOINTS);
  const paid = experience();
  World.tick(14);
  assert.deepEqual(from(swing, theirs.hits).map(([tick, damage]) => [tick, damage]), [[2, 8], [2, 4], [4, 4], [6, 4], [8, 4], [10, 4]]);
  assert.deepEqual(from(swing, seen.sounds).filter(([, id]) => id === BLEED_SOUND).map(([tick]) => tick), [2, 4, 6, 8, 10]);
  const hurt = NPC_SOUNDS[giant.getId()].hit.map(([id]) => id);
  assert.deepEqual(from(swing, seen.sounds).filter(([, id]) => hurt.includes(id)).map(([tick]) => tick), [2, 2, 4, 6, 8, 10],
    "the giant is heard for the blow and for each 4");
  assert.deepEqual(theirs.hits.map(([, , hit]) => it.getSession().hitView(hit, false).type), [16, 16, 16, 16, 16, 16]);
  assert.equal(experience(), paid, "the bleed pays nothing");
  assert.equal(it.getSpecialPercentage(), 50);
});

test("the bleed counts towards a monster's kill: 28 beats another player's 15", async (t) => {
  const { it, giant } = giantOf(t, 43, 8);
  const other = World.player(t, [TILE[0], TILE[1] + 4]);
  const killers = [];
  const real = core.NPCDeathTask.prototype.settle;
  t.mock.method(core.NPCDeathTask.prototype, "settle", function settle() { real.call(this); killers.push(this.killer); });
  await bearDown(it, giant, attackNpc);
  World.tick(14);
  assert.equal(giant.getHitpoints(), 15, "43 - 8 - 20");
  giant.getCombat().addDamage(other, 15);
  giant.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(15, core.HitMask.RED).setSource(other)]);
  assert.ok(World.until(() => killers.length > 0, 10));
  assert.ok(killers[0] === it, killers[0]?.getUsername());
});

test("an attacker who dies during the bleed gets no more credit for it", async (t) => {
  const { it, victim } = victimOf(t, 10);
  await bearDown(it, victim);
  World.tick(4);
  const credit = () => victim.getCombat().getRecentDamagers().includes(it);
  assert.equal(credit(), true);
  t.mock.method(core.PlayerDeathTask, "dropItems", () => []);
  it.setHitpoints(0);
  World.tick(1);
  assert.equal(credit(), false, "their own death clears it");
  const before = victim.getHitpoints();
  World.tick(10);
  assert.equal(before - victim.getHitpoints() >= 8, true, "the bleed goes on");
  assert.equal(credit(), false);
});

test("a miss does nothing but spend the energy", async (t) => {
  const { it, victim } = victimOf(t, 0);
  t.mock.method(core.PendingHit.prototype, "isAccurate", () => false);
  const theirs = watch(victim);
  await bearDown(it, victim);
  World.tick(13);
  assert.deepEqual(theirs.hits.map(([, damage]) => damage), [0]);
  assert.equal(agility(victim), 72);
  assert.equal(victim.isRunningReturn(), true);
  assert.equal(theirs.sounds.some(([, id]) => id === BLEED_SOUND), false);
  assert.equal(it.getSpecialPercentage(), 50);
});

test("without ether the button is refused and the mace swings as usual", async (t) => {
  const { it, victim } = victimOf(t, 5, { ether: 0 });
  it.setSpecialPercentage(100);
  const seen = watch(it);
  await pressSpecial(it);
  await attackPlayer(it, victim);
  World.tick(4);
  assert.ok(it.messages.includes("There is not enough revenant ether left powering your chainmace."), it.messages.join("|"));
  assert.equal(it.isSpecialActivated(), false);
  assert.equal(it.getSpecialPercentage(), 100);
  assert.ok(seen.animations.length > 0 && seen.animations.every(([, id]) => id !== SPECIAL_ANIMATION));
});

test("its last ether still pays for a special pressed before it", async (t) => {
  const { it, victim } = victimOf(t, 5, { ether: 1 });
  const theirs = watch(victim);
  await bearDown(it, victim);
  World.tick(13);
  assert.equal(it.mace.getMetaValue(CHARGES_META), undefined);
  assert.equal(theirs.hits.length, 6);
});

test("two specials bleed 20 each, and running stays off until the second is over", async (t) => {
  const { it, victim } = victimOf(t, 1);
  const theirs = watch(victim);
  const first = await bearDown(it, victim);
  World.tick(1);
  const second = await bearDown(it, victim);
  World.tick(14);
  const bleeding = theirs.hits.filter(([, damage]) => damage === 4);
  assert.equal(bleeding.length, 10);
  assert.equal(bleeding.at(-1)[0], second.swing + 11);
  assert.ok(second.swing > first.swing);
  assert.equal(agility(victim), 32);
  await pressRun(victim);
  World.tick(1);
  assert.equal(victim.isRunningReturn(), true);
});

test("a blow that kills starts no bleed, and a bleed that kills is the attacker's kill", async (t) => {
  const one = victimOf(t, 99);
  const theirs = watch(one.victim);
  await bearDown(one.it, one.victim);
  World.tick(6);
  assert.deepEqual(theirs.hits.map(([, damage]) => damage), [99]);
  assert.equal(theirs.sounds.some(([, id]) => id === BLEED_SOUND), false);

  const two = victimOf(t, 90);
  let killer = null;
  // The first victim's own death drops its items during this one.
  t.mock.method(core.PlayerDeathTask, "dropItems", (victim, by) => { if (victim === two.victim) killer = by; return []; });
  await bearDown(two.it, two.victim);
  World.tick(7);
  assert.equal(two.victim.getHitpoints(), 0, "99 - 90 - 4 - 4 - 1");
  assert.ok(World.until(() => killer !== null, 12));
  assert.ok(killer === two.it, killer.getUsername());
});

test("a duel's or match's end and a cure stop the bleed and let the player run", async (t) => {
  for (const stop of [
    (victim) => victim.getCombat().getHitQueue().clear(),
    (victim) => victim.getCombat().getHitQueue().clearIncoming(),
    (victim) => cure(victim),
  ]) {
    const { it, victim } = victimOf(t, 10);
    await bearDown(it, victim);
    World.tick(4); // the blow, and the first hit
    const left = victim.getHitpoints();
    stop(victim);
    World.tick(10);
    assert.equal(victim.getHitpoints(), left);
    await pressRun(victim);
    World.tick(1);
    assert.equal(victim.isRunningReturn() && victim.getMovementQueue().isRunToggled(), true);
  }
});

test("a blow dropped before it lands, its attacker's death included, or blocked by Spear Wall, leaves running and Agility alone", async (t) => {
  for (const first of ["victim", "attacker"]) {
    for (const spoil of [
      (victim) => victim.getCombat().getHitQueue().clear(),
      (victim) => victim.getCombat().getHitQueue().clearIncoming(),
      (victim) => victim.setAttribute("vestas-spear:immune-until", now() + 8),
      (victim, it) => it.setHitpoints(0),
    ]) {
      const { it, victim } = victimOf(t, 12, { first });
      const hitpoints = victim.getHitpoints();
      await bearDown(it, victim);
      spoil(victim, it);
      World.tick(6);
      assert.deepEqual([victim.getHitpoints(), agility(victim), victim.isRunningReturn()], [hitpoints, 72, true], `${first} first, ${spoil}`);
    }
  }
});

function cure(target) {
  const request = { target, cleared: false };
  require("../dist/plugins/PluginManager").PluginManager.emitCustomEvent("combat:clear-bleed", request);
  assert.equal(request.cleared, true);
}

test("it rolls the chosen style's attack, doubled, against slash defence", () => {
  const special = core.CombatSpecial.getForWeaponId(I.URSINE_CHAINMACE);
  assert.equal(special.getDrainAmountForWeaponId(I.URSINE_CHAINMACE), 50);
  assert.equal(special.getTraits().accuracyMultiplier, 2);
  assert.equal(special.getTraits().meleeDefenceBonusIndex, 1);
  assert.equal(core.CombatSpecial.getForWeaponId(I.URSINE_CHAINMACE_U_), null, "the uncharged mace has none");
});
