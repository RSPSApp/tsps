// Run after `yarn build`: node --test tests/demonic-gorilla-style-draw.test.cjs
// Which style a gorilla fights in after its missed hits, and when it changes (plugins/npcs/demonicgorillas). Every plugin
// is loaded and World.process runs the fight in the Crash Site Cavern; the player prays with clicks on the prayer book.
// Sources: the Wiki's strategies page, and rsprox 237/1150, 1156 and 1157 (docs/demonic-gorillas.md, "The third miss").
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const world = require("./helpers/boss-world.cjs");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { AccuracyFormulasDpsCalc } = require("../dist/game/content/combat/formula/AccuracyFormulasDpsCalc");
const { STYLES, SEQ } = require("../plugins/npcs/demonicgorillas/Data.DemonicGorillas");
const State = require("../plugins/npcs/demonicgorillas/State.DemonicGorillas");

const FIELD = [2072, 5673];
const [DEMONIC, TORTURED] = [7144, 7150];
const SHOWN = new Map([[SEQ.magic, "magic"], [SEQ.range, "ranged"], [SEQ.punch, "melee"]]);
let core, api;
before(async () => {
  ({ core, api } = await world.start([FIELD]));
  new NpcDefinitionLoader().load(); // their attack speed
});
after(() => world.stop());

/** Clicks the prayer against `style` in the prayer book. */
async function pray(it, style) {
  const prayer = core.PrayerHandler.getProtectingPrayer(core.CombatType[style.toUpperCase()]);
  for (let n = 1; n <= core.PrayerData.prayerData.size; n++) {
    const button = core.CacheDefinitions.getComponentId(`prayerbook:prayer${n}`);
    if (core.PrayerHandler.prayerIdForChild(button & 0xffff) === prayer) return world.click(it, button >>> 16, button & 0xffff, -1);
  }
  assert.fail(`no button for the prayer against ${style}`);
}

/** Who the player is protected against now. */
const prayedAgainst = (it) => STYLES.find((style) => core.PrayerHandler.isProtecting(it, core.CombatType[style.toUpperCase()])) ?? null;

/** A gorilla `tiles` east of a player whom every hit misses; both stand still. Its attacks and screams, with their ticks. */
async function gorillaFight(t, npcId, { prayed = null, tiles = 1, style = null } = {}) {
  const it = world.player(t, [...FIELD, 0]);
  const npc = api.spawnNpc({ id: npcId, x: FIELD[0] + tiles, y: FIELD[1], z: 0, wanderRadius: 0 });
  npc.__skipDefaultRespawn = true;
  npc.getMovementQueue().setBlockMovement(true);
  it.getMovementQueue().setBlockMovement(true);
  t.after(() => { npc.setHitpoints(0); core.World.getNpcs().remove(npc); world.tick(2); });
  core.World.markActiveRegionsDirty();
  world.tick(1);
  if (prayed) {
    await pray(it, prayed);
    world.tick(1);
    assert.equal(prayedAgainst(it), prayed);
  }
  t.mock.method(AccuracyFormulasDpsCalc, "rollAccuracy", () => false);
  if (style) State.stateOf(npc).style = style;
  const [attacks, screams] = [[], []];
  const [animate, shout] = [npc.performAnimation, npc.forceChat];
  const now = () => core.World.getProcessCycle();
  npc.performAnimation = function (a, ...rest) { if (SHOWN.has(a.getId())) attacks.push({ style: SHOWN.get(a.getId()), tick: now() }); return animate.call(this, a, ...rest); };
  npc.forceChat = function (text, ...rest) { if (text === "Rhaaaaaaa!") screams.push(now()); return shout.call(this, text, ...rest); };
  npc.getCombat().attack(it);
  // Boulders and time don't end the fight.
  const run = (ticks) => world.tick(ticks, () => {
    it.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 99, false);
    it.setHitpoints(99);
    npc.setHitpoints(380);
  });
  /** Until its next attack. */
  const nextAttack = () => {
    const before = attacks.length;
    for (let waited = 0; attacks.length === before; waited++) {
      assert.ok(waited < 80, "it attacks");
      run(1);
    }
  };
  return { it, npc, attacks, screams, run, nextAttack };
}

/** The styles of the fight by their runs of `misses` attacks, one draw between each and the next. */
function draws(attacks, misses) {
  const runs = [];
  for (let i = 0; i + misses <= attacks.length; i += misses) {
    const run = attacks.slice(i, i + misses);
    assert.equal(new Set(run).size, 1, `attacks ${i} on: ${run}, one style until ${misses} have missed`);
    runs.push(run[0]);
  }
  return runs.slice(1).map((to, i) => [runs[i], to]);
}

/** Within five deviations of `share` of `of` draws. */
function about(count, of, share, what) {
  const spread = 5 * Math.sqrt(of * share * (1 - share));
  assert.ok(Math.abs(count - of * share) <= spread, `${what}: ${count} of ${of}, expected about ${Math.round(of * share)}`);
}

/** What the last of its misses may lead to: the Wiki's rule for Ranged and Magic, the recordings' for the rest. */
function open(style, prayed) {
  if (style !== prayed && style !== "melee") return [style, "melee"];
  return STYLES.filter((other) => other !== prayed);
}

for (const [npcId, name, misses] of [[DEMONIC, "demonic", 3], [TORTURED, "tortured", 4]]) {
  for (const prayed of [...STYLES, null]) {
    test(`a ${name} gorilla after ${misses} misses, ${prayed ? `the player protected from ${prayed}` : "no protection prayer on"}`, async (t) => {
      const { attacks, screams, run } = await gorillaFight(t, npcId, { prayed });
      run(2000);
      const drawn = draws(attacks.map(({ style }) => style), misses);
      assert.ok(drawn.length > 75, `${drawn.length} draws`);
      for (const from of STYLES) {
        const after = drawn.filter(([style]) => style === from).map(([, to]) => to);
        assert.ok(after.length > 8 || from === prayed, `${after.length} draws out of ${from}`);
        assert.ok(after.every((to) => open(from, prayed).includes(to)), `${from} to ${[...new Set(after)]}`);
        for (const to of open(from, prayed)) about(after.filter((style) => style === to).length, after.length, 1 / open(from, prayed).length, `${from} to ${to}`);
      }
      const changes = drawn.filter(([from, to]) => from !== to).length;
      assert.ok(screams.length === changes || screams.length === changes + 1, `${screams.length} screams for ${changes} changes, one more if the next attack wasn't out yet`);
      const late = screams.filter((tick) => !attacks.some((attack) => attack.tick === tick - 2));
      assert.deepEqual(late, [], "it screams two ticks after an attack");
    });
  }
}

test("a last miss prayed against always changes its style, with a scream", async (t) => {
  const { it, npc, screams, run } = await gorillaFight(t, DEMONIC);
  for (let round = 1; round <= 30; round++) {
    // The player changes prayer to the style it fights in, as players do.
    const { style } = State.stateOf(npc);
    if (prayedAgainst(it) !== style) await pray(it, style);
    for (let waited = 0; State.stateOf(npc).style === style; waited++) {
      assert.ok(waited < 80, `round ${round}: out of ${style}`);
      run(1);
    }
    assert.equal(screams.length, round);
  }
});

test("a prayer changed before the third Magic attack lands: it can stay in Magic, or go to Melee", async (t) => {
  const { it, npc, run, nextAttack } = await gorillaFight(t, DEMONIC, { prayed: "magic" });
  const taken = { magic: 0, melee: 0, ranged: 0 };
  for (let round = 1; round <= 40; round++) {
    if (prayedAgainst(it) !== "magic") await pray(it, "magic");
    Object.assign(State.stateOf(npc), { style: "magic", misses: 2 });
    nextAttack();
    await pray(it, "ranged");
    run(3);
    taken[State.stateOf(npc).style]++;
  }
  assert.equal(taken.ranged, 0);
  assert.ok(taken.magic > 5 && taken.melee > 5, JSON.stringify(taken));
});

for (const [what, callOff] of [
  ["the player can't be hit any more, as when a teleport begins", (it) => it.setUntargetable(true)],
  ["everything on its way to the player is dropped", (it) => it.getCombat().getHitQueue().clearIncoming()],
]) {
  test(`a third miss that never lands isn't counted: ${what}`, async (t) => {
    const { it, npc, screams, run, nextAttack } = await gorillaFight(t, DEMONIC, { prayed: "magic" });
    for (const land of [false, true]) {
      Object.assign(State.stateOf(npc), { style: "magic", misses: 2 });
      npc.getCombat().attack(it); // it has let go of a player who can't be hit
      nextAttack();
      if (!land) callOff(it);
      run(3);
      it.setUntargetable(false);
      assert.equal(screams.length, land ? 1 : 0);
    }
  });
}

test("a third punch stopped by a teleport tablet broken on its own tick isn't counted", async (t) => {
  const { it, npc, attacks, screams, run, nextAttack } = await gorillaFight(t, DEMONIC, { prayed: "melee", style: "melee" });
  const TABLET = core.ItemIdentifiers.VARROCK_TELEPORT;
  it.getInventory().setItem(0, new core.Item(TABLET, 1));
  it.getMovementQueue().setBlockMovement(false);
  nextAttack();
  run(4);
  Object.assign(State.stateOf(npc), { style: "melee", misses: 2 });
  const before = attacks.length;
  await world.clickItem(it, TABLET, "Break");
  run(1);
  assert.equal(attacks.length, before + 1, "it punches as the tablet breaks");
  assert.ok(it.isUntargetable(), "the teleport has begun");
  run(3);
  assert.deepEqual(screams, []);
});

test("from six tiles away, where a rock lands a tick later, the scream still comes two ticks after the throw", async (t) => {
  const { attacks, screams, run } = await gorillaFight(t, DEMONIC, { prayed: "ranged", tiles: 6, style: "ranged" });
  for (let waited = 0; screams.length === 0; waited++) {
    assert.ok(waited < 80, "it screams");
    run(1);
  }
  assert.deepEqual(attacks.map(({ style }) => style), ["ranged", "ranged", "ranged"]);
  assert.equal(screams[0] - attacks[2].tick, 2);
});
