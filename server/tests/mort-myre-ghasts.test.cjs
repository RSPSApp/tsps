// Run after `yarn build`: node --test tests/mort-myre-ghasts.test.cjs
//
// Mort Myre's ghasts and the druid pouch against the public recordings that meet them (docs/quests/nature-spirit/README.md
// lists them). Real Player, PlayerSession and ClientConnection, the real plugins, cache and map; clicks are packets.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "nature_spirit";

let I, N, O;
before(async () => {
  await h.setup([[3440, 3337], [3442, 9734]], { definitions: true });
  ({ ItemIdentifiers: I, NpcIdentifiers: N, ObjectIdentifiers: O } = h.core);
});
after(h.teardown);

const actor = (t, options) => h.actor(t, { amulet: true, done: [], ...options });
const ghasts = (f) => [...h.core.World.getNpcs()].filter((npc) => npc && f.npcs.includes(npc) && npc.getId() === h.core.NpcIdentifiers.GHAST_2);
const sent = (f, text) => f.messages.filter((m) => m.text === text).map((m) => m.tick);
const held = (f, id) => f.player.getInventory().getAmount(id);
const useOn = (f, npc, itemId) => h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot: f.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId), widgetId: 149 << 16 });

test("the pouch's last charge: the ghast's line, then that nothing is left (b63de824 t3683-3768, d3035462 t27-342)", async (t) => {
  const REVEALED = "The druid pouch makes the Ghast visible.", EMPTY = "You have nothing left in your druid pouch!";
  const f = actor(t, { stage: 90, at: [3412, 3357, 0] });
  f.player.getInventory().add(new h.core.Item(I.DRUID_POUCH_2, 2), false);
  const lines = () => f.messages.filter(({ text }) => text === REVEALED || text === EMPTY).map(({ text }) => text);
  const reveal = async (tile) => {
    const ghast = h.spawn(f, N.GHAST, tile);
    f.player.getLocalNpcs().push(ghast);
    await useOn(f, ghast, I.DRUID_POUCH_2);
    h.ticks(f, 2);
  };
  await reveal([3413, 3357, 0]);
  assert.deepEqual(lines(), [REVEALED], "a charge is left");
  h.ticks(f, 3);
  await reveal([3411, 3357, 0]);
  assert.deepEqual(lines(), [REVEALED, REVEALED, EMPTY]);
  assert.deepEqual([held(f, I.DRUID_POUCH_2), held(f, I.DRUID_POUCH)], [0, 1]);
});

test("a ghast's death: its burst, 30 Prayer experience and the count come as it starts to fall, after the quest too (b63de824 t3721, t3757, t3801, d3035462 t136, t292, t438)", async (t) => {
  const { core } = h;
  const kill = async (stage, away = 0) => {
    const f = actor(t, { stage, at: [3412, 3357, 0] });
    f.player.getInventory().add(new core.Item(I.DRUID_POUCH_2, 9), false);
    const ghast = h.spawn(f, N.GHAST, [3413, 3357, 0]);
    f.player.getLocalNpcs().push(ghast);
    await useOn(f, ghast, I.DRUID_POUCH_2);
    h.ticks(f, 3);
    assert.equal(ghast.getId(), N.GHAST_2);
    const seen = [];
    const animate = ghast.performAnimation.bind(ghast), graphic = ghast.performGraphic.bind(ghast);
    ghast.performAnimation = (animation) => { if (animation.getId() === 1089) seen.push([f.tick, "falls"]); return animate(animation); };
    ghast.performGraphic = (burst) => { seen.push([f.tick, burst.getId()]); return graphic(burst); };
    const skills = f.player.getSkillManager(), before = skills.getExperience(core.Skill.PRAYER);
    if (away) f.player.setLocation(new core.Location(3413 + away, 3357, 0));
    ghast.getCombat().addDamage(f.player, ghast.getHitpoints());
    ghast.setHitpoints(0);
    for (let i = 0; i < 6 && !seen.length; i++) h.tick(f);
    const fell = seen[0]?.[0];
    assert.deepEqual(seen, [[fell, "falls"], [fell, 265]]);
    const lines = f.messages.filter(({ text }) => /Ghasts?(, \d more to kill\.|!)$/.test(text));
    return { xp: skills.getExperience(core.Skill.PRAYER) - before, stage: h.stage(f), lines: lines.map(({ tick, text }) => [tick - fell, text]) };
  };
  const rate = await kill(90);
  assert.ok(rate.xp > 0);
  assert.deepEqual([rate.stage, rate.lines], [95, [[0, "That's one Ghast, 2 more to kill."]]]);
  assert.deepEqual(await kill(95), { xp: rate.xp, stage: 100, lines: [[0, "That's two Ghasts, 1 more to kill."]] });
  assert.deepEqual(await kill(100), { xp: rate.xp, stage: 105, lines: [[0, "That's all three Ghasts!"]] });
  assert.deepEqual(await kill(110), { xp: rate.xp, stage: 110, lines: [] });
  assert.deepEqual(await kill(110, 3), { xp: rate.xp, stage: 110, lines: [] });
  assert.deepEqual(await kill(110, 4), { xp: 0, stage: 110, lines: [] });

  const recoil = actor(t, { stage: 90, at: [3412, 3357, 0] });
  recoil.player.getInventory().add(new core.Item(I.DRUID_POUCH_2, 3), false);
  const ghast = h.spawn(recoil, N.GHAST, [3413, 3357, 0]);
  recoil.player.getLocalNpcs().push(ghast);
  await useOn(recoil, ghast, I.DRUID_POUCH_2);
  h.ticks(recoil, 3);
  const xpBefore = recoil.player.getSkillManager().getExperience(core.Skill.PRAYER);
  ghast.setHitpoints(0); // no addDamage credit (recoil, Vengeance or poison)
  h.ticks(recoil, 8);
  assert.equal(recoil.player.getSkillManager().getExperience(core.Skill.PRAYER) - xpBefore, rate.xp);
  assert.equal(h.stage(recoil), 95);
});

test("a revealed ghast changes type in place, for everyone, and turns invisible 50 ticks after the reveal or its last fight (rsprox.net 1635 t1101, t1121-1171, d3035462 t29-136)", async (t) => {
  const { core } = h;
  const f = actor(t, { stage: 110, at: [3412, 3357, 0] });
  f.player.getInventory().add(new core.Item(I.DRUID_POUCH_2, 3), false);
  const count = () => [...core.World.getNpcs()].filter((npc) => npc && [N.GHAST, N.GHAST_2, N.GHAST_3].includes(npc.getId())).length;
  const before = count();
  const ghast = h.spawn(f, N.GHAST_3, [3413, 3357, 0]);
  f.player.getLocalNpcs().push(ghast);
  const full = ghast.getHitpoints();
  const reveal = async () => {
    await useOn(f, ghast, I.DRUID_POUCH_2);
    for (let i = 0; i < 4 && ghast.getId() !== N.GHAST_2; i++) h.tick(f);
    assert.equal(ghast.getId(), N.GHAST_2);
    assert.equal(f.tick - sent(f, "The druid pouch makes the Ghast visible.").at(-1), 2);
    ghast.getCombat().reset(); // nobody fights on
    return f.tick;
  };
  const hidden = (from) => { for (let i = 0; i < 200 && ghast.getId() === N.GHAST_2; i++) h.tick(f); return f.tick - from; };
  const first = await reveal();
  assert.equal(count(), before + 1, "no second ghast");
  assert.equal(ghast.getOwner?.() ?? null, null);
  assert.equal(ghast.getHitpoints(), ghast.getCurrentDefinition().getHitpoints());
  assert.equal(hidden(first), 50);
  assert.equal(ghast.getHitpoints(), full);
  const second = await reveal();
  h.ticks(f, 30);
  ghast.getCombat().setUnderAttack(f.player);
  assert.equal(hidden(second), 80, "50 after the last hit");
});

test("a killed ghast comes back invisible 39 ticks after it is gone (d3035462 t138-177, t294-333, rsprox.net 1635 t1219-1258)", async (t) => {
  const { core } = h;
  const f = actor(t, { stage: 110, at: [3412, 3357, 0] });
  f.player.getInventory().add(new core.Item(I.DRUID_POUCH_2, 1), false);
  const ghast = h.spawn(f, N.GHAST, [3413, 3357, 0]);
  f.player.getLocalNpcs().push(ghast);
  await useOn(f, ghast, I.DRUID_POUCH_2);
  h.ticks(f, 3);
  const waits = [];
  const submit = core.TaskManager.submit;
  t.after(() => { core.TaskManager.submit = submit; });
  core.TaskManager.submit = (task, ...rest) => {
    if (task.constructor.name === "NPCRespawnTask") return waits.push([task.delay, ghast.getId()]);
    return submit.call(core.TaskManager, task, ...rest);
  };
  ghast.setHitpoints(0);
  h.ticks(f, 8);
  assert.deepEqual(waits, [[39, N.GHAST]]);
});

test("a ghast by the camp attacks a player there, and brings no line about the aura (f2d78b67 t10406, t10462)", async (t) => {
  const f = actor(t, { stage: 20, at: [3438, 3337, 0], items: [I.MEAT_PIE] });
  f.player.getLocalNpcs().push(h.spawn(f, N.GHAST, [3438, 3335, 0]));
  const random = Math.random;
  t.after(() => { Math.random = random; });
  const upTo = (text) => {
    for (let i = 0; i < 60 && !sent(f, text).length; i++) h.tick(f);
    assert.equal(sent(f, text).length, 1, text);
  };
  Math.random = () => 0.1;
  upTo("An attacking Ghast just misses you.");
  Math.random = () => 0.9;
  upTo("You feel something attacking your backpack, and smell a terrible stench.");
  assert.equal(held(f, I.ROTTEN_FOOD), 1);
  assert.deepEqual(sent(f, "The aura of Fillimans camp protects you from the swamp."), []);
});

test("a ghast with no food to rot: the line, the lunge and the shout, then the wound and the player's cry a tick later (rsprox.net 1635 t1731-1732, 1638 t1226-1227)", (t) => {
  const { core } = h;
  const f = actor(t, { stage: 20, at: [3412, 3357, 0] });
  const ghast = h.spawn(f, N.GHAST, [3413, 3357, 0]);
  f.player.getLocalNpcs().push(ghast);
  const shouts = [], hits = [];
  ghast.forceChat = (text) => shouts.push([f.tick, text]);
  const queue = f.player.getCombat().getHitQueue();
  queue.addPendingDamage = (damage) => hits.push([f.tick, damage[0].getDamage()]);
  const random = Math.random;
  t.after(() => { Math.random = random; });
  Math.random = () => 0.9;
  h.ticks(f, 20);
  const [at] = sent(f, "A supernatural force draws energy from you.");
  assert.deepEqual([shouts, hits], [[[at, "OOooooohhh"]], [[at + 1, 3]]]);
  const sounds = f.calls.filter(({ name }) => name === "sendSoundEffect").map(({ tick, args }) => [tick, args[0], args[2]]);
  assert.deepEqual(sounds, [[at, 433, 0], [at + 1, 521, 20]]);
});

test("the ghasts' attempts: from within 2 tiles, 26 ticks after a miss, 52 after harm, none during a fight (rsprox.net 1635 t1367-2381, 1638 t1044-1524)", async (t) => {
  const { core } = h;
  const MISS = "An attacking Ghast just misses you.";
  const random = Math.random;
  t.after(() => { Math.random = random; });
  const attempts = async (roll, { away = 1, ticks = 140, text = MISS, items = [] } = {}) => {
    const f = actor(t, { stage: 20, at: [3412, 3357, 0], items });
    f.player.getLocalNpcs().push(h.spawn(f, N.GHAST, [3412 + away, 3357, 0]));
    Math.random = () => roll;
    h.ticks(f, ticks);
    Math.random = random;
    const at = sent(f, text);
    return at.slice(1).map((tick, i) => tick - at[i]);
  };
  assert.deepEqual(await attempts(0), [26, 26, 26, 26]);
  assert.deepEqual(await attempts(0.69), [26, 26, 26, 26]);
  assert.equal((await attempts(0, { away: 2 })).length, 4);
  assert.equal((await attempts(0, { away: 3 })).length, 0);
  assert.deepEqual(await attempts(0.9, { text: "A supernatural force draws energy from you." }), [52, 52]);
  assert.deepEqual(await attempts(0.9, { items: [I.MEAT_PIE, I.MEAT_PIE, I.MEAT_PIE],
    text: "You feel something attacking your backpack, and smell a terrible stench." }), [52, 52]);
  const quiet = actor(t, { stage: 20, at: [3412, 3357, 0] });
  quiet.player.getLocalNpcs().push(h.spawn(quiet, N.GHAST, [3413, 3357, 0]));
  const inCombat = core.CombatFactory.inCombat;
  t.after(() => { core.CombatFactory.inCombat = inCombat; });
  core.CombatFactory.inCombat = (mobile) => mobile === quiet.player;
  Math.random = () => 0;
  h.ticks(quiet, 60);
  assert.deepEqual(sent(quiet, MISS), []);
  core.CombatFactory.inCombat = inCombat;
  h.ticks(quiet, 20);
  assert.equal(sent(quiet, MISS).length, 1, "and again after it");

  const pouch = actor(t, { stage: 90, at: [3412, 3357, 0] });
  pouch.player.getInventory().add(new core.Item(I.DRUID_POUCH_2, 3), false);
  for (const x of [3411, 3413]) pouch.player.getLocalNpcs().push(h.spawn(pouch, N.GHAST, [x, 3357, 0]));
  Math.random = () => 0;
  h.ticks(pouch, 60);
  Math.random = random;
  const rev = sent(pouch, "The druid pouch makes the Ghast visible.");
  assert.equal(rev[1] - rev[0], 20, "20 ticks after a pouch reveal (rsprox.net 1635 t1099-1179)");
});

test("the next attempt comes 50 ticks after a revealed ghast's death (d3035462 t136-186, t292-342)", async (t) => {
  const { core } = h;
  const f = actor(t, { stage: 110, at: [3412, 3357, 0], items: [I.DRUID_POUCH_2] });
  for (const x of [3411, 3413]) f.player.getLocalNpcs().push(h.spawn(f, N.GHAST, [x, 3357, 0]));
  const random = Math.random;
  t.after(() => { Math.random = random; });
  Math.random = () => 0;
  let ghast;
  for (let i = 0; i < 30 && !ghast; i++) { h.tick(f); [ghast] = ghasts(f); }
  let fell;
  const graphic = ghast.performGraphic.bind(ghast);
  ghast.performGraphic = (burst) => { if (burst.getId() === 265) fell = f.tick; return graphic(burst); };
  h.ticks(f, 17);
  ghast.getCombat().addDamage(f.player, ghast.getHitpoints());
  ghast.setHitpoints(0);
  h.ticks(f, 70);
  assert.equal(sent(f, "An attacking Ghast just misses you.")[0] - fell, 50);
});

test("a ghast's reach is from the tile the player was on a tick ago, but not from one they teleported off", (t) => {
  const { core } = h;
  const MISS = "An attacking Ghast just misses you.";
  const random = Math.random;
  t.after(() => { Math.random = random; });
  Math.random = () => 0;
  /** Whether a ghast `away` tiles east attacks on the tick its attempt is due, the player stepping to `to` on that tick. */
  const attacked = (away, to, due) => {
    const f = actor(t, { stage: 20, at: [3412, 3357, 0] });
    f.player.getLocalNpcs().push(h.spawn(f, N.GHAST, [3412 + away, 3357, 0]));
    const start = f.tick;
    if (due === undefined) {
      for (let i = 0; i < 30 && !sent(f, MISS).length; i++) h.tick(f);
      return sent(f, MISS)[0] - start;
    }
    h.ticks(f, due - 1);
    assert.deepEqual(sent(f, MISS), []);
    f.player.setLocation(new core.Location(to, 3357, 0));
    h.tick(f);
    return sent(f, MISS).length === 1;
  };
  const due = attacked(1);
  assert.equal(attacked(2, 3410, due), true, "a running step away: four tiles off now, two before it");
  assert.equal(attacked(3, 3414, due), false, "a running step nearer: three tiles off before it");
  assert.equal(attacked(1, 3400, due), false, "a teleport away");

  const returned = actor(t, { stage: 20, at: [3467, 3431, 0] });
  h.ticks(returned, due - 1);
  returned.player.setLocation(new core.Location(3222, 3218, 0));
  h.ticks(returned, 2); // leaves Mort Myre (clears ghastVictimTile)
  returned.player.getLocalNpcs().push(h.spawn(returned, N.GHAST, [3465, 3431, 0]));
  returned.player.setLocation(new core.Location(3469, 3431, 0)); // 2 tiles from old tile, 4 from ghast; tests postLeave without needsPlacement
  h.tick(returned);
  assert.deepEqual(sent(returned, MISS), [], "a stale tile from before leaving Mort Myre must not count on return");

  const shortTele = actor(t, { stage: 20, at: [3412, 3357, 0] });
  shortTele.player.getLocalNpcs().push(h.spawn(shortTele, N.GHAST, [3414, 3357, 0]));
  h.ticks(shortTele, due - 1);
  shortTele.player.moveTo(new core.Location(3410, 3357, 0)); // 2-tile teleport sets needsPlacement
  h.tick(shortTele);
  assert.deepEqual(sent(shortTele, MISS), [], "a short moveTo teleport must not measure from the pre-teleport tile");
});

test("a reveal: a ghast the pouch answers strikes, one it is used on stands still (b63de824 t3683, t3734, t3768, d3035462 t27, t186, t342)", async (t) => {
  const reveal = async (used) => {
    const f = actor(t, { stage: 90, at: [3412, 3357, 0] });
    f.player.getInventory().add(new h.core.Item(I.DRUID_POUCH_2, 2), false);
    const ghast = h.spawn(f, N.GHAST, [3413, 3357, 0]);
    f.player.getLocalNpcs().push(ghast);
    const struck = [];
    const animate = ghast.performAnimation.bind(ghast);
    ghast.performAnimation = (animation) => { struck.push(animation.getId()); return animate(animation); };
    const random = Math.random;
    Math.random = () => 0;
    try {
      if (used) await useOn(f, ghast, I.DRUID_POUCH_2);
      for (let i = 0; i < 40 && !sent(f, "The druid pouch makes the Ghast visible.").length; i++) h.tick(f);
    } finally { Math.random = random; }
    const [at] = sent(f, "The druid pouch makes the Ghast visible.");
    return [f.animations.filter(({ tick }) => tick === at).map(({ id }) => id), struck, f.player.getBlockAnim()];
  };
  const [used, still, block] = await reveal(true);
  assert.deepEqual([used, still], [[block], []]);
  assert.deepEqual((await reveal(false)).slice(0, 2), [[block], [1093]]);
});

const AURA = "The aura of Fillimans camp protects you from the swamp.";

/** Goes down into the grotto by its entrance with a decay timer that has one tick left. */
async function enterGrottoDecaying(t, stage) {
  const { timers, nearSwamp } = require("../plugins/areas/SwampDecay.plugin")._test;
  const f = actor(t, { stage, at: [3222, 3218, 0] });
  f.player.moveTo(new h.core.Location(3440, 3336, 0));
  h.ticks(f, 2);
  assert.equal(nearSwamp.has(f.player), true);
  assert.ok(timers.get(f.player)?.left > 1, "the timer runs on the island");
  await h.clickObject(f, O.GROTTO, [3440, 3337]);
  const at = f.player.getLocation();
  assert.equal(nearSwamp.has(f.player), false, "the grotto is outside the swamp's map squares");
  timers.get(f.player).left = 1;
  return { f, timers, tile: [at.getX(), at.getY(), at.getZ()] };
}

test("in the grotto during the quest each decay strike is Filliman's aura, 200 ticks apart (246a7568 t4962, e4757109 t1650)", async (t) => {
  const { f, timers, tile } = await enterGrottoDecaying(t, 65);
  assert.deepEqual(tile, [3442, 9734, 0]);
  h.tick(f);
  const [first] = sent(f, AURA);
  assert.equal(first, f.tick);
  assert.equal(timers.get(f.player).left, 200);
  h.ticks(f, 199);
  assert.deepEqual(sent(f, AURA), [first], "the second is still a tick away");
  assert.equal(timers.get(f.player).left, 1);
  h.tick(f);
  assert.deepEqual(sent(f, AURA), [first, first + 200]);
});

test("in the finished grotto, on plane 1, a due decay strike is the end of the effect, not the aura (rsprox 1638 t3432-3513)", async (t) => {
  const { f, timers, tile } = await enterGrottoDecaying(t, 110);
  assert.deepEqual(tile, [3442, 9734, 1]);
  h.tick(f);
  assert.deepEqual(sent(f, "The swamp decay effect is now over."), [f.tick]);
  assert.equal(timers.has(f.player), false);
  h.ticks(f, 201);
  assert.deepEqual([sent(f, AURA), sent(f, "The swamp decays you!")], [[], []]);
});
