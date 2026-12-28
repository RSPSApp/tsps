// Run after `yarn build`: node --test tests/whisperer-quest-boss.test.cjs
// Desert Treasure II fights a Whisperer of its own, and the Odd Figure is gone once she is beaten (docs/whisperer.md,
// "Desert Treasure II's Whisperer"). Every plugin is loaded and the world ticks: the Odd Figure is really disturbed, and
// the fight, its hits, the kill and what each client is sent come from the running world. Supplied, not played: the
// accounts, her hitpoints between phases, the killing hits' damage and the player's hitpoints between ticks.
// Live: rsprox 1703 (rev 226), ticks 15842-16251, the one recorded quest kill.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { before, beforeEach, test } = require("node:test");
const { boot } = require("./helpers/scenario.cjs");
const { bossVisit } = require("./helpers/boss-visit.cjs");
const { planSetup, applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const Common = require("../plugins/bosses/whisperer/Common.Whisperer");

const { npcs, items } = Common.data;
const QUEST = "Desert Treasure II - The Fallen Empire", CHAPTERS_STAGE = 7;
const LASSAR = "desert-treasure-ii:lassar";
const LIVE = { boss: 12206, melee: 12207, hitpoints: 660, thresholds: [528, 363, 198], restored: 100, enragedTicks: 3, death: 10261 };
const POST_QUEST = { boss: 12204, melee: 12205, hitpoints: 900, thresholds: [720, 495, 270], restored: 140, enragedTicks: 2, death: 10260 };

// Her levels and her death come with the NPC definitions.
before(async () => {
  await boot();
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
});
// The world's own scoreboard file is neither read nor written.
beforeEach((t) => {
  const owns = (file) => typeof file === "string" && path.basename(file) === "whisperer-scoreboard.json";
  const read = fs.readFileSync, write = fs.writeFileSync;
  t.mock.method(fs, "readFileSync", (file, ...args) => (owns(file) ? "{}" : read(file, ...args)));
  t.mock.method(fs, "writeFileSync", (file, ...args) => (owns(file) ? undefined : write(file, ...args)));
});

/** A player inside the cathedral, with the quest done or its own fight next. */
async function visit(t, { quest, at = [2655, 6372], ...setup }) {
  const v = await bossVisit(t, {
    at, inventory: [{ item: items.fragment, amount: 1 }], ...setup,
    quests: quest ? { all: "complete", [QUEST]: CHAPTERS_STAGE } : { all: "complete" },
  });
  if (quest) v.player.setAttribute(LASSAR, { entered: true, cathedralEntered: true, sanity: 100 });
  v.figure = [...v.core.World.getNpcs()].find((npc) => npc?.getId() === npcs.figure && !npc.getPrivateArea());
  assert.ok(v.figure, "the Odd Figure stands in the cathedral");
  v.tickNow = () => v.core.World.getProcessCycle();
  // The player joined as a bot, which wakes no region: without this the NPCs around them get no turn.
  v.core.World.refreshActiveRegions();
  return v;
}

/** Disturbs the Odd Figure and waits until she is awake. */
async function fight(t, setup) {
  const v = await visit(t, setup);
  const observer = v.PM.createApi(`WhispererQuest-${v.username}`);
  v.hud = [];
  observer.onCustomEvent("boss-hud:show", (event) => { if (event.player === v.player) v.hud.push(event); });
  observer.onNpcDeathAnimation(({ npc }) => {
    if (npc === v.boss) v.died = { tick: v.tickNow(), animation: npc.getCurrentDefinition().getDeathAnim() };
  });
  v.input(() => v.clickNpc(v.figure, "Disturb"));
  v.until(() => Common.sessionOf(v.player)?.fight && !Common.sessionOf(v.player).fight.waking, 30, "she wakes");
  v.fight = Common.sessionOf(v.player).fight;
  v.boss = v.fight.boss;
  return v;
}

/** Her last stand, in the Shadow Realm. */
function enrage(v) {
  // A hit on the tick she is moved is dropped.
  v.until(() => !v.boss.isNeedsPlacement(), 10, "she is in place");
  v.lethalHit(v.boss);
  v.until(() => v.fight.enraged, 5, "she heals for her last stand");
}

for (const [name, quest, expected] of [["Desert Treasure II's fight", true, LIVE], ["a post-quest fight", false, POST_QUEST]]) {
  test(`${name}: her NPC, hitpoints, specials, last stand and death`, async (t) => {
    // Three specials failed in a row kill; the player only watches here.
    const v = await fight(t, { quest, godmode: { health: true } });
    const { boss } = v;
    assert.equal(boss.getId(), expected.boss);
    assert.equal(boss.getNpcTransformationId(), expected.boss);
    assert.deepEqual([boss.getHitpoints(), boss.getMaxHitpoints()], [expected.hitpoints, expected.hitpoints]);
    assert.deepEqual(v.hud.map(({ npcId, current, maximum }) => [npcId, current, maximum]), [[expected.boss, expected.hitpoints, expected.hitpoints]]);

    for (const [index, threshold] of expected.thresholds.entries()) {
      boss.setHitpoints(threshold + 1);
      v.ticks(22);
      assert.equal(v.fight.startedSpecials, index, `no special with ${threshold + 1} left`);
      boss.setHitpoints(threshold);
      v.until(() => v.fight.startedSpecials === index + 1, 22, `a special with ${threshold} left`);
      v.until(() => v.fight.completed === index + 1 && !v.fight.special, 90, "the special ends");
      v.until(() => boss.getNpcTransformationId() === expected.melee, 9, "she binds in her melee form");
      v.until(() => boss.getNpcTransformationId() === expected.boss, 30, "she stands up again");
    }

    enrage(v);
    assert.equal(boss.getHitpoints(), expected.restored);
    v.until(() => v.fight.shadow, 12, "she pulls the player into the Shadow Realm");
    // Her last bind walked her up to the player: beside her she punches instead.
    v.stand(new v.core.Location(boss.getLocation().getX() + 1, boss.getLocation().getY() + 8, 0));
    const shots = [];
    let seen = v.fight.attacks;
    v.until(() => {
      if (v.fight.attacks !== seen) shots.push(v.tickNow());
      seen = v.fight.attacks;
      return shots.length === 8;
    }, 40, "eight enraged shots");
    assert.deepEqual(shots.slice(1).map((tick, i) => tick - shots[i]), Array(7).fill(expected.enragedTicks));

    v.lethalHit(boss);
    v.until(() => v.lines.some(({ text }) => /^Your Whisperer kill count is/.test(text)), 20, "a kill count");
    assert.equal(v.died.animation, expected.death);
    assert.equal(v.lines.find(({ text }) => /kill count is/.test(text)).tick - v.died.tick, 6, "the count and the loot, 6 ticks after her death animation");
  });
}

test("Desert Treasure II's Whisperer has her own levels and hits for less", async (t) => {
  const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
  const highest = {}, apply = CombatFactory.applyStyleDamage;
  const v = await fight(t, { quest: true, at: [2655, 6378] });
  const { Skill } = v.core;
  assert.deepEqual([Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE, Skill.RANGED, Skill.MAGIC].map((skill) => v.boss.getMaxLevel(skill)), [240, 250, 200, 130, 130]);

  t.mock.method(CombatFactory, "applyStyleDamage", (hit, maximum) => {
    if (hit.getAttacker() === v.boss) (highest[hit.getCombatType()] ??= new Set()).add(maximum);
    return apply.call(CombatFactory, hit, maximum);
  });
  const { CombatType } = v.core;
  v.until(() => highest[CombatType.RANGED] && highest[CombatType.MAGIC], 400, "a volley of each style");
  assert.deepEqual([[...highest[CombatType.RANGED]], [...highest[CombatType.MAGIC]]], [[28], [26]]);

  // Her tentacles, the only hit outside a special that costs sanity (1703: 15857, 15983 and 16179).
  const tentacles = [], damage = Common.damage;
  t.mock.method(Common, "damage", (fight, amount, sanity, ...rest) => {
    if (fight === v.fight) tentacles.push([amount, sanity]);
    return damage(fight, amount, sanity, ...rest);
  });
  v.until(() => tentacles.length > 0, 60, "a tentacle hits");
  assert.deepEqual(tentacles, [[10, 10]]);
});

// 229/911000, tick 184 (a normal world): 112 to 72 hitpoints, 65 to 25 sanity, and 75 back for her.
test("a failed chant's damage, sanity loss and healing all land with its message", async (t) => {
  const v = await fight(t, { quest: false, at: [2655, 6378] });
  const { boss, player } = v, hits = [], add = player.addTickHit.bind(player);
  player.addTickHit = (hit) => { hits.push([v.tickNow(), hit.getDamage()]); return add(hit); };
  v.fight.rotation = ["souls", "souls", "souls"];
  boss.setHitpoints(700);
  v.until(() => v.fight.special?.kind === "souls", 22, "the chant");
  const failed = () => v.lines.find(({ text }) => /You fail to disrupt/.test(text));
  v.until(() => { if (!failed()) v.fight.sanity = 100; return failed(); }, 60, "nobody disturbs it");
  const { tick } = failed();
  assert.equal(tick, v.tickNow());
  assert.deepEqual([hits.filter(([at]) => at === tick), v.fight.sanity, boss.getHitpoints()], [[[tick, 40]], 60, 775]);
  v.ticks(1);
  assert.deepEqual(hits.filter(([at]) => at > tick), [], "and nothing a tick later");
});

// 1703: 55 ticks with a hit, 55 sounds; 15848 and 15849 are rebounds of 2, 16244 is the killing blow. 3299, 15713: 28 and 75
// on one tick, one sound.
test("her hit sound plays once on every tick she takes something: a rebound, two hits at once and the killing blow", async (t) => {
  const v = await fight(t, { quest: false, at: [2655, 6378], equipment: ["Ring of recoil"] });
  const { boss, player, core } = v, sender = player.getPacketSender(), taken = [], sounds = [], rebounds = [];
  const add = boss.addTickHit.bind(boss), play = sender.sendAreaSound.bind(sender);
  boss.addTickHit = (hit) => {
    if (taken.at(-1) !== v.tickNow()) taken.push(v.tickNow());
    if (hit.isReflected()) rebounds.push(v.tickNow());
    return add(hit);
  };
  sender.sendAreaSound = (id, ...args) => {
    if (id === 7487) {
      const centre = core.Projectile.centreOf(boss);
      assert.deepEqual(args, [centre.getX(), centre.getY(), centre.getZ(), 1, 0, 9]);
      sounds.push(v.tickNow());
    }
    return play(id, ...args);
  };
  v.until(() => rebounds.length > 0, 60, "a rebound");
  const queue = boss.getCombat().getHitQueue();
  for (const damage of [28, 75]) queue.addPendingDamage([new core.HitDamage(damage, core.HitMask.RED)]);
  v.ticks(2);
  assert.ok(taken.length >= 2);
  enrage(v);
  v.until(() => v.fight.shadow, 12, "she pulls the player into the Shadow Realm");
  v.lethalHit(boss);
  v.until(() => v.fight.over, 5, "she is beaten");
  assert.deepEqual(sounds, taken);
});

test("Desert Treasure II's Whisperer punches for 16 to 30, twice", async (t) => {
  const v = await fight(t, { quest: true });
  const punches = [];
  const add = v.core.CombatFactory.addPendingHit;
  t.mock.method(v.core.CombatFactory, "addPendingHit", (hit) => {
    if (hit.getAttacker() === v.boss) punches.push(hit.getTotalDamage());
    return add.call(v.core.CombatFactory, hit);
  });
  const beside = new v.core.Location(2655, 6371, 0);
  for (let i = 0; i < 260; i++) { v.stand(beside); v.tick(); }
  assert.ok(punches.length >= 80, `${punches.length} punches`);
  assert.deepEqual([Math.min(...punches) >= 16, Math.max(...punches) <= 30], [true, true], `${Math.min(...punches)}-${Math.max(...punches)}`);
  assert.ok(Math.min(...punches) < 28, "not only the post-quest range's low end");
});

test("the Odd Figure is gone after the quest kill, for that player only, until the quest is done (rsprox 1703, 16251)", async (t) => {
  const other = await visit(t, { quest: false, at: [2656, 6376] });
  const v = await fight(t, { quest: true });
  const { NPCOptionPacketListener } = require("../dist/net/packet/impl/NPCOptionPacketListener");
  const sees = (player) => player.getLocalNpcs().includes(v.figure);
  enrage(v);
  v.until(() => v.boss.getHitpoints() > 0 && v.fight.shadow, 12, "she pulls the player into the Shadow Realm");
  v.lethalHit(v.boss);
  v.until(() => /kill count is/.test(v.messages.join("\n")), 20, "a kill count");
  for (let i = 0; i < 30; i++) {
    v.tick();
    assert.equal(sees(v.player), false, `${i + 1} ticks after the kill`);
  }
  assert.equal(v.player.getPrivateArea(), null, "they stand in the open cathedral");
  assert.equal(sees(other.player), true, "a player who has finished the quest still sees her");
  v.input(() => new NPCOptionPacketListener().executeOption(v.player, v.figure.getIndex(), 1));
  v.ticks(5);
  assert.equal(Common.sessionOf(v.player), undefined, "a click on her does nothing");

  applySetup(v.player, planSetup({ quests: { [QUEST]: "complete" } }, v.core), v.core);
  v.ticks(2);
  assert.equal(sees(v.player), true, "back for the post-quest fight");
});

test("the Odd Figure shows once the cathedral's cutscene has played", async (t) => {
  const v = await visit(t, { quest: true });
  const sees = () => v.player.getLocalNpcs().includes(v.figure);
  v.ticks(2);
  assert.equal(sees(), true, "the fight is next");
  v.player.setAttribute(LASSAR, { ...v.player.getAttribute(LASSAR), cathedralEntered: false, inShadow: true });
  v.ticks(2);
  assert.equal(sees(), false, "the cutscene's own Odd Figure stands on her tile");
});

test("the map's own quest Whisperer never stands in the Shadow Realm's cathedral", async (t) => {
  const v = await visit(t, { quest: false });
  const rows = require("../data/definitions/npc-spawns.json").filter((row) => [POST_QUEST.boss, LIVE.boss].includes(row.id));
  assert.equal(rows.length, 2, "the map has one of each");
  for (const { id, x, y, level } of rows)
    assert.equal(v.PM.emitCanSpawnNpc(id, new v.core.Location(x, y, level)), false, `${id} at ${x},${y}`);
});
