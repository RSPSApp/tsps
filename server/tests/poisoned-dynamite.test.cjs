// Lighting dynamite(p) and using it on monsters. Real player, packets, plugins, cache and map.
// From server/: node --test tests/poisoned-dynamite.test.cjs
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const FIELD = [3200, 3290, 0];
const CAVE = [2400, 5088, 0];
const BASEMENT = [3078, 9886, 0];
const POT = 2614;
const BLAST = 40;
const FIGHT_CAVES = "It's probably dangerous to set dynamite in so much heat and fire.";
let I, N, core, C;

before(async () => {
  await h.setup([[3200, 3290], [2400, 5088], [3078, 9893]], { definitions: true });
  core = h.core;
  I = core.ItemIdentifiers;
  N = core.NpcIdentifiers;
  C = core.CombatType;
});
after(() => h.teardown());

/** A player with a tinderbox and `pots` of dynamite(p); `roll` answers the accuracy roll and `dice` the two after it (null: rolled for real). */
function player(t, { at = FIELD, level = 50, pots = 1, roll = true, dice = 0 } = {}) {
  const f = h.actor(t, { at });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 2);
  // The Fight Caves send out a player who logs in there without a run.
  f.player.setLocation(new core.Location(...at));
  h.ticks(f, 1);
  f.player.getInventory().resetItems();
  f.player.getInventory().adds(I.TINDERBOX, 1);
  for (let i = 0; i < pots; i++) f.player.getInventory().adds(I.DYNAMITE_P_, 1);
  setLevel(f, level);
  f.rolls = [];
  if (roll !== null) t.mock.method(core.AccuracyFormulasDpsCalc, "rollAccuracy", (_player, npc, style, defence) => {
    f.rolls.push({ tick: f.tick, npc, style, defence, special: f.player.isSpecialActivated() });
    return roll;
  });
  const random = Math.random;
  if (dice !== null) t.mock.method(Math, "random", () => /LitDynamite\.Firemaking/.test(caller()) ? dice : random());
  f.graphics = [];
  f.sounds = [];
  t.mock.method(core.Sounds, "playAreaSound", (sound) => { f.sounds.push([f.tick, sound.soundId, sound.radius, sound.x, sound.y]); });
  t.mock.method(f.player.getPacketSender(), "sendGlobalGraphic", (graphic, tile) => { f.graphics.push([f.tick, graphic.getId(), tile.getX(), tile.getY()]); });
  f.messages.length = 0;
  return f;
}
/** The line of code that rolled. */
const caller = () => new Error().stack.split("\n").slice(1).find((line) => !line.includes(__filename) && !line.includes("node:")) ?? "";
function setLevel(f, level) {
  f.player.getSkillManager().setMaxLevels(core.Skill.FIREMAKING, level);
  f.player.getSkillManager().setCurrentLevel(core.Skill.FIREMAKING, level, false);
}
function monster(f, id, tile) {
  const npc = h.spawn(f, id, tile);
  npc.splats = [];
  npc.shown = [];
  for (const name of ["performGraphic", "performAnimation", "forceChat"]) {
    const real = npc[name].bind(npc);
    npc[name] = (value) => {
      npc.shown.push([f.tick, name === "performGraphic" ? [value.getId(), value.getHeight()] : value.getId?.() ?? value]);
      return real(value);
    };
  }
  const splat = npc.addTickHit.bind(npc);
  npc.addTickHit = (hit) => { npc.splats.push([f.tick, hit.getDamage()]); return splat(hit); };
  return npc;
}
/** Ticks as World.process does, the monsters' own turns included (their hits land there). */
function ticks(f, n) {
  for (let i = 0; i < n; i++) {
    h.tick(f);
    for (const npc of f.npcs) npc.getCombat().getHitQueue().process(core.World.getProcessCycle());
  }
}
const slot = (f, id) => f.player.getInventory().getSlotForItemId(id);
const held = (f) => f.player.getInventory().getAmount(I.DYNAMITE_P_);
const text = (f) => f.messages.map((m) => m.text);
const xp = (f) => f.player.getSkillManager().getExperience(core.Skill.FIREMAKING);
const send = async (f, packet) => { await f.connection.dispatch([packet]); ticks(f, 1); };
const lightHeld = (f) => send(f, { type: "inventory_use_on", itemId: I.TINDERBOX, slot: slot(f, I.TINDERBOX),
  target: { kind: "inventory", slot: slot(f, I.DYNAMITE_P_) } });
const lightGround = (f, [x, y]) => send(f, { type: "item_on_ground", itemId: I.TINDERBOX, slot: slot(f, I.TINDERBOX), widgetId: 149 << 16,
  groundItemId: I.DYNAMITE_P_, x, y });
const useOn = (f, npc) => send(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId: I.DYNAMITE_P_, slot: slot(f, I.DYNAMITE_P_), widgetId: 149 << 16 });
const drop = (f, tile) => {
  f.player.getInventory().deleteNumber(I.DYNAMITE_P_, 1);
  core.ItemOnGroundManager.registerLocation(f.player, new core.Item(I.DYNAMITE_P_, 1), new core.Location(...tile), f.player.getPrivateArea());
};
const onGround = (f, tile) => core.ItemOnGroundManager.getGroundItem(f.player.getUsername(), I.DYNAMITE_P_, new core.Location(...tile), f.player.getPrivateArea());
const pot = (tile) => core.ObjectManager.objectsAt(new core.Location(...tile)).filter((object) => object.getId() === POT).length;
/** Lights the held one and waits for the pot; returns the tick it was lit on. */
async function lit(f) {
  await lightHeld(f);
  const before = xp(f);
  for (let i = 0; i < 6 && xp(f) === before; i++) ticks(f, 1);
  assert.equal(xp(f) - before, 10, "lit for 10 Firemaking XP");
  return f.tick;
}

test("lit in the inventory: it stands as a pot, the player steps off, and 5 ticks later it hits and poisons a monster", async (t) => {
  const f = player(t);
  const giant = monster(f, N.HILL_GIANT, [3201, 3291, 0]);
  await lightHeld(f);
  assert.deepEqual([held(f), !!onGround(f, FIELD), pot(FIELD)], [0, true, 0], "put down and lit there, as logs are");
  assert.equal(f.animations.at(-1).id, 733);
  const before = xp(f);
  ticks(f, 3);
  assert.equal(xp(f) - before, 10);
  assert.deepEqual([!!onGround(f, FIELD), pot(FIELD), f.player.getInventory().contains(I.TINDERBOX)], [false, 1, true]);
  const start = f.tick;
  const combat = ["ATTACK", "STRENGTH", "DEFENCE", "HITPOINTS"].map((s) => f.player.getSkillManager().getExperience(core.Skill[s]));
  ticks(f, 4);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [3199, 3290], "stepped west");
  assert.deepEqual([giant.splats, pot(FIELD)], [[], 1]);
  ticks(f, 1);
  assert.deepEqual([giant.splats, pot(FIELD)], [[[start + 5, 1]], 0]);
  assert.deepEqual(f.graphics, [[start + 5, BLAST, 3200, 3290]]);
  assert.deepEqual(f.sounds.filter(([, id]) => id === 1021), [[start + 5, 1021, 8, 3200, 3290]]);
  assert.deepEqual([giant.isPoisoned(), giant.isVenomed(), giant.getPoisonDamage()], [true, false, 30], "poison from 6");
  assert.deepEqual(["ATTACK", "STRENGTH", "DEFENCE", "HITPOINTS"].map((s) => f.player.getSkillManager().getExperience(core.Skill[s])), combat, "no combat XP");
  assert.equal(giant.getCombat().getTarget() === f.player || giant.getCombat().getAttacker() === f.player, true, "it knows who did it");
});

test("lit on the ground, and only one at a time", async (t) => {
  const f = player(t, { pots: 3 });
  drop(f, [3203, 3290, 0]);
  await lightGround(f, [3203, 3290]);
  for (let i = 0; i < 12 && !pot([3203, 3290, 0]); i++) ticks(f, 1);
  assert.equal(pot([3203, 3290, 0]), 1);
  f.messages.length = 0;
  await lightHeld(f);
  assert.deepEqual([text(f), held(f)], [["You already have some dynamite lit."], 2]);
  drop(f, [3202, 3290, 0]);
  await lightGround(f, [3202, 3290]);
  assert.equal(text(f).length, 2);
  ticks(f, 5);
  assert.deepEqual([!!onGround(f, [3202, 3290, 0]), pot([3203, 3290, 0]), f.graphics.length], [true, 0, 1]);
  await lit(f);
});

test("walking off while kneeling leaves it on the ground, and clicking twice uses one", async (t) => {
  const f = player(t, { pots: 2 });
  await lightHeld(f);
  await send(f, { type: "move", worldX: 3204, worldY: 3290, run: false });
  ticks(f, 8);
  assert.deepEqual([!!onGround(f, FIELD), pot(FIELD), held(f)], [true, 0, 1]);
  const g = player(t, { pots: 1, at: [3210, 3290, 0], roll: null, dice: null });
  const before = xp(g);
  await lightHeld(g);
  await lightHeld(g);
  ticks(g, 12);
  assert.equal(xp(g) - before, 10);
  assert.equal(g.graphics.length, 1);
});

test("one monster at full health within the 3x3 is hit, even in a crowd", async (t) => {
  const f = player(t);
  const hurt = monster(f, N.HILL_GIANT, [3200, 3289, 0]);
  hurt.setHitpoints(hurt.getMaxHitpoints() - 1);
  const near = monster(f, N.HILL_GIANT, [3201, 3289, 0]);
  const other = monster(f, N.HILL_GIANT, [3201, 3291, 0]);
  const far = monster(f, N.HILL_GIANT, [3203, 3290, 0]);
  await lit(f);
  ticks(f, 5);
  assert.deepEqual([hurt.splats.length, near.splats.length + other.splats.length, far.splats.length], [0, 1, 0]);
});

test("the most it hits for is 2 from 50 Firemaking, 3 from 70 and 4 from 90; a miss shows nothing but a flinch", async (t) => {
  for (const [level, most] of [[50, 2], [69, 2], [70, 3], [89, 3], [90, 4], [99, 4]]) {
    const f = player(t, { level, dice: 0.999 });
    const giant = monster(f, N.HILL_GIANT, [3201, 3290, 0]);
    await useOn(f, giant);
    ticks(f, 7);
    assert.deepEqual([giant.splats.map(([, damage]) => damage), giant.isPoisoned()], [[most], false], `level ${level}, and the poison is a 1 in 4 roll`);
    core.World.getNpcs().remove(giant);
    t.mock.restoreAll();
  }
  const f = player(t, { roll: false });
  const giant = monster(f, N.HILL_GIANT, [3201, 3290, 0]);
  await useOn(f, giant);
  ticks(f, 7);
  assert.deepEqual([giant.splats, giant.isPoisoned(), giant.shown.at(-1)[1]], [[], false, giant.getBlockAnim()]);
  assert.equal(giant.getCombat().getTarget(), null, "and it doesn't fight back");
});

test("used on a monster, by the recording: kneel, \"Fizzz...\" a tick later, and the blast on it 5 after that", async (t) => {
  const f = player(t);
  const giant = monster(f, N.HILL_GIANT, [3201, 3290, 0]);
  await useOn(f, giant);
  const start = f.tick;
  assert.equal(f.animations.at(-1).id, 733);
  ticks(f, 5);
  assert.deepEqual(giant.shown, [[start + 1, "Fizzz..."]]);
  ticks(f, 1);
  assert.deepEqual(giant.shown.slice(1, 3), [[start + 6, [BLAST, 40]], [start + 6, giant.getBlockAnim()]]);
  assert.deepEqual(f.sounds.filter(([, id]) => id === 1021), [[start + 6, 1021, 8, giant.getLocation().getX(), giant.getLocation().getY()]]);
  assert.deepEqual(giant.splats, [[start + 6, 1]]);
});

test("used on a monster: several can be on their way, and only the first to hurt it counts", async (t) => {
  const f = player(t, { pots: 3 });
  const giant = monster(f, N.HILL_GIANT, [3201, 3290, 0]);
  await useOn(f, giant);
  await useOn(f, giant);
  assert.equal(held(f), 1);
  ticks(f, 7);
  assert.equal(giant.shown.filter(([, what]) => what[0] === BLAST).length, 2, "both go off");
  assert.equal(giant.splats.length, 1);
  f.messages.length = 0;
  await useOn(f, giant);
  assert.deepEqual([text(f), held(f)], [["That only works on something at full health."], 1], "a refusal takes nothing");
});

test("two that go off on one monster in the same tick: only one hurts it, and one that misses leaves the other its chance", async (t) => {
  for (const [rolls, dealt] of [[[true, true], 1], [[false, true], 1], [[true, false], 1], [[false, false], 0]]) {
    const f = player(t, { pots: 2, dice: 0.999 });
    const answers = [...rolls];
    core.AccuracyFormulasDpsCalc.rollAccuracy.mock.mockImplementation(() => answers.shift());
    const giant = monster(f, N.HILL_GIANT, [3201, 3290, 0]);
    const use = { type: "item_on_npc", targetIndex: giant.getIndex(), itemId: I.DYNAMITE_P_, slot: slot(f, I.DYNAMITE_P_), widgetId: 149 << 16 };
    await f.connection.dispatch([use, { ...use, slot: use.slot + 1 }]);
    ticks(f, 8);
    assert.equal(held(f), 0, "both were used");
    const blasts = giant.shown.filter(([, what]) => what[0] === BLAST).map(([tick]) => tick);
    assert.deepEqual([blasts.length, new Set(blasts).size], [2, 1], "both go off in one tick");
    assert.equal(giant.splats.length, dealt, `rolls ${rolls}`);
    core.World.getNpcs().remove(giant);
    t.mock.restoreAll();
  }
});

test("a monster the poison kills more than a minute later is still the player's kill", async (t) => {
  const f = player(t);
  const giant = monster(f, N.HILL_GIANT, [3201, 3290, 0]);
  await useOn(f, giant);
  ticks(f, 7);
  assert.equal(giant.isPoisoned(), true);
  const now = Date.now(), cycle = core.World.getProcessCycle();
  t.mock.method(Date, "now", () => now + 120_000);
  t.mock.method(core.World, "getProcessCycle", () => cycle + 200);
  assert.equal(giant.getCombat().getKiller(true) === f.player, true);
});

test("without a tinderbox it can't be used on a monster", async (t) => {
  const f = player(t);
  f.player.getInventory().deleteNumber(I.TINDERBOX, 1);
  await useOn(f, monster(f, N.HILL_GIANT, [3201, 3290, 0]));
  assert.deepEqual([text(f), held(f)], [["You need a tinderbox to light that."], 1]);
});

test("a lizardman shaman, or what a normal attack of the worn weapon can't hurt, isn't hurt", async (t) => {
  for (const [id, line] of [[8565, "You can't use that on them now."], [3448, null], [6587, null]]) {
    const f = player(t);
    const npc = monster(f, id, [3201, 3290, 0]);
    await useOn(f, npc);
    assert.equal(held(f), 1, `${id} takes nothing`);
    if (line) assert.deepEqual(text(f), [line]);
    await lightHeld(f);
    ticks(f, 9);
    assert.deepEqual(npc.splats, [], `${id} beside a pot`);
    core.World.getNpcs().remove(npc);
    t.mock.restoreAll();
  }
  for (const id of [N.VYREWATCH_SENTINEL_14, N.VAMPYRE_JUVINATE_4, 7144]) {
    const f = player(t);
    const npc = monster(f, id, [3201, 3290, 0]);
    if (id === N.VYREWATCH_SENTINEL_14) {
      await useOn(f, npc);
      assert.deepEqual([held(f), text(f)], [1, ["You need a higher Slayer level to know how to wound this monster."]]);
    }
    f.player.getSkillManager().setMaxLevels(core.Skill.SLAYER, 99);
    f.player.getSkillManager().setCurrentLevel(core.Skill.SLAYER, 99, false);
    f.messages.length = 0;
    await useOn(f, npc);
    assert.deepEqual([held(f), text(f)], [0, []], `${id}`);
    ticks(f, 7);
    assert.deepEqual([npc.splats, npc.isPoisoned()], [[], false], `${id} is immune`);
    core.World.getNpcs().remove(npc);
    t.mock.restoreAll();
  }
});

test("it can be used on Brutus", async (t) => {
  const f = player(t);
  const brutus = monster(f, N.BRUTUS, [3201, 3290, 0]);
  await useOn(f, brutus);
  assert.deepEqual([held(f), text(f)], [0, []]);
});

test("a player moved off by something else while kneeling lights nothing", async (t) => {
  const f = player(t);
  await lightHeld(f);
  f.player.setLocation(new core.Location(3201, 3290, 0));
  ticks(f, 7);
  assert.deepEqual([!!onGround(f, FIELD), pot(FIELD)], [true, 0]);
});

test("the worn weapon decides the style; its special, its poison and a serpentine helm stay out of it", async (t) => {
  const f = player(t, { pots: 3 });
  const wear = (equipSlot, id) => f.player.getEquipment().setItem(core.Equipment[equipSlot], new core.Item(id, 1));
  wear("WEAPON_SLOT", I.DRAGON_DAGGER_P_PLUS_PLUS_ ?? I.DRAGON_DAGGER);
  wear("HEAD_SLOT", I.SERPENTINE_HELM);
  core.WeaponInterfaceManager.assign(f.player);
  f.player.setSpecialActivated(true);
  const giant = monster(f, N.HILL_GIANT, [3201, 3290, 0]);
  await useOn(f, giant);
  ticks(f, 7);
  assert.deepEqual(f.rolls.map(({ style, special }) => [style, special]), [[C.MELEE, false]]);
  assert.deepEqual([f.player.isSpecialActivated(), giant.isVenomed(), giant.getPoisonDamage()], [true, false, 30]);

  wear("WEAPON_SLOT", I.SHORTBOW);
  core.WeaponInterfaceManager.assign(f.player);
  const second = monster(f, N.HILL_GIANT, [3199, 3290, 0]);
  await useOn(f, second);
  ticks(f, 7);
  assert.equal(f.rolls.at(-1).style, C.RANGED);
});

test("autocasting without runes, or a salamander without tar: the weapon's own supplies aren't asked for", async (t) => {
  for (const [weapon, spell] of [[I.STAFF_OF_AIR, core.CombatSpells.WIND_STRIKE.getSpell()], [I.SWAMP_LIZARD, null]]) {
    const f = player(t, { pots: 2 });
    f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(weapon, 1));
    core.WeaponInterfaceManager.assign(f.player);
    f.player.getCombat().setAutocastSpell(spell);
    const giant = monster(f, N.HILL_GIANT, [3201, 3290, 0]);
    await useOn(f, giant);
    ticks(f, 7);
    assert.deepEqual([giant.splats.length, held(f), text(f)], [1, 1, []], `used on it, ${weapon}`);
    core.World.getNpcs().remove(giant);
    const beside = monster(f, N.HILL_GIANT, [3201, 3290, 0]);
    await lit(f);
    ticks(f, 6);
    assert.deepEqual([beside.splats.length, text(f)], [1, []], `beside the pot, ${weapon}`);
    core.World.getNpcs().remove(beside);
    t.mock.restoreAll();
  }
});

test("a kurask takes damage only with a leaf-bladed weapon worn", async (t) => {
  const f = player(t, { pots: 2 });
  f.player.getSkillManager().setMaxLevels(core.Skill.SLAYER, 99);
  f.player.getSkillManager().setCurrentLevel(core.Skill.SLAYER, 99, false);
  const kurask = monster(f, N.KURASK_2, [3201, 3290, 0]);
  const wear = (id) => { f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(id, 1)); core.WeaponInterfaceManager.assign(f.player); };
  wear(I.RUNE_SCIMITAR);
  await useOn(f, kurask);
  ticks(f, 7);
  assert.deepEqual(kurask.splats, []);
  wear(I.LEAF_BLADED_SWORD);
  await useOn(f, kurask);
  ticks(f, 7);
  assert.deepEqual(kurask.splats.map(([, damage]) => damage), [1]);
});

test("a monster immune to poison only takes the hit", async (t) => {
  const f = player(t);
  const cow = monster(f, N.COW, [3201, 3290, 0]);
  await useOn(f, cow);
  ticks(f, 7);
  assert.deepEqual([cow.splats.length, cow.isPoisoned()], [1, false]);
});

test("flat armour takes nothing off it", async (t) => {
  const f = player(t);
  const slug = monster(f, N.GIANT_ROCKSLUG, [3201, 3290, 0]);
  f.player.getSkillManager().setMaxLevels(core.Skill.SLAYER, 99);
  f.player.getSkillManager().setCurrentLevel(core.Skill.SLAYER, 99, false);
  await useOn(f, slug);
  ticks(f, 7);
  assert.deepEqual(slug.splats.map(([, damage]) => damage), [1]);
});

test("a monster someone else is fighting in single-way land is left alone", async (t) => {
  const f = player(t, { pots: 2 });
  const other = player(t, { at: [3203, 3290, 0], roll: null, dice: null });
  const giant = monster(f, N.HILL_GIANT, [3201, 3290, 0]);
  giant.getCombat().setUnderAttack(other.player);
  await useOn(f, giant);
  assert.equal(held(f), 2);
  await lightHeld(f);
  ticks(f, 9);
  assert.deepEqual([f.graphics.length, giant.splats], [1, []]);
});

test("rolled for real: 150 blasts at 99 Firemaking hit for up to 4 and poison about a quarter", async (t) => {
  const f = player(t, { pots: 0, level: 99, roll: null, dice: null });
  for (const skill of ["ATTACK", "STRENGTH"]) f.player.getSkillManager().setMaxLevels(core.Skill[skill], 99).setCurrentLevel(core.Skill[skill], 99, false);
  const seen = new Set();
  let poisoned = 0;
  for (let i = 0; i < 150; i++) {
    const giant = monster(f, N.HILL_GIANT, [3201, 3290, 0]);
    f.player.getInventory().adds(I.DYNAMITE_P_, 1);
    await useOn(f, giant);
    ticks(f, 7);
    seen.add(giant.splats[0]?.[1] ?? 0);
    if (giant.isPoisoned()) poisoned++;
    core.World.getNpcs().remove(giant);
    f.npcs.length = 0;
    f.player.getCombat().setUnderAttack(null);
  }
  for (const damage of [1, 2, 3, 4]) assert.ok(seen.has(damage), `${damage} in ${[...seen]}`);
  assert.ok([...seen].every((damage) => damage >= 0 && damage <= 4));
  assert.ok(poisoned > 8 && poisoned < 70, `${poisoned} of 150`);
});

test("below 50 Firemaking it can't be lit or used", async (t) => {
  const f = player(t, { level: 49 });
  const giant = monster(f, N.HILL_GIANT, [3201, 3290, 0]);
  await lightHeld(f);
  await useOn(f, giant);
  const line = "You need a Firemaking level of 50 to light that.";
  assert.deepEqual([text(f), held(f)], [[line, line], 1]);
});

test("Fight Caves: refused from the inventory and on a monster, but not on the ground", async (t) => {
  const f = player(t, { at: CAVE });
  const bat = monster(f, N.TZ_KIH_3, [2401, 5088, 0]);
  await lightHeld(f);
  await useOn(f, bat);
  assert.deepEqual([text(f), held(f)], [[FIGHT_CAVES, FIGHT_CAVES], 1]);
  drop(f, CAVE);
  await lightGround(f, CAVE);
  ticks(f, 9);
  assert.equal(bat.splats.length, 1);
});

test("Basement of Doom: refused every way", async (t) => {
  const f = player(t, { at: BASEMENT, pots: 2 });
  const giant = monster(f, N.HILL_GIANT, [3079, 9886, 0]);
  await lightHeld(f);
  await useOn(f, giant);
  drop(f, BASEMENT);
  await lightGround(f, BASEMENT);
  ticks(f, 3);
  const line = "You can't light that here.";
  assert.deepEqual([text(f), held(f), !!onGround(f, BASEMENT)], [[line, line, line], 1, true]);
});

test("a one-tile space: refused every way", async (t) => {
  const at = [3213, 3294, 0];
  const f = player(t, { at, pots: 2 });
  const goblin = monster(f, N.GOBLIN_2, [3214, 3294, 0]);
  await lightHeld(f);
  await useOn(f, goblin);
  drop(f, at);
  await lightGround(f, at);
  ticks(f, 9);
  const line = "You can't light that here.";
  assert.deepEqual([text(f), held(f), !!onGround(f, at), goblin.splats], [[line, line, line], 1, true, []]);
});

test("on a free world it never lights", async (t) => {
  const f = player(t);
  t.mock.method(core.WorldDefinition, "isMembersWorld", () => false);
  const giant = monster(f, N.HILL_GIANT, [3201, 3290, 0]);
  const before = xp(f);
  await lightHeld(f);
  ticks(f, 12);
  assert.deepEqual([held(f), xp(f) - before, pot(FIELD), f.animations.at(-1).id], [1, 0, 0, 733]);
  await useOn(f, giant);
  ticks(f, 7);
  assert.deepEqual([held(f), giant.splats], [1, []]);
});

test("a player who dies, logs out or is far off when it goes off hurts nothing, and the pot goes", async (t) => {
  for (const leave of ["die", "logout", "far"]) {
    const f = player(t);
    const giant = monster(f, N.HILL_GIANT, [3201, 3290, 0]);
    await lit(f);
    if (leave === "die") f.player.setHitpoints(0);
    if (leave === "logout") { h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }); core.World.getPlayers().remove(f.player); }
    if (leave === "far") f.player.setLocation(new core.Location(3300, 3290, 0));
    ticks(f, 7);
    assert.deepEqual([giant.splats, pot(FIELD)], [[], 0], leave);
    core.World.getNpcs().remove(giant);
    t.mock.restoreAll();
  }
});
