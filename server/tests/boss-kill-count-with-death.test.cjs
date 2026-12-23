// Run after `yarn build`: node --test tests/boss-kill-count-with-death.test.cjs
// A boss that has fallen is a kill also when its player dies with it: on the tick before, on the same tick or on the
// tick after, the kill counts once (docs/npc-drops.md, "A kill as its player dies"). Every plugin is loaded, the fights
// are entered and the world ticks. Supplied, not played: the accounts, the boss's state just before its last hitpoints,
// the damage the player did to it, and the last hit on each side.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { before, beforeEach, test } = require("node:test");
const { boot } = require("./helpers/scenario.cjs");
const { bossVisit } = require("./helpers/boss-visit.cjs");

const LUMBRIDGE = [3222, 3218];
/** Longer than any of these deaths takes. */
const SETTLED = 20;
/** Longer than a player's death: they have respawned and their room is gone. */
const RESPAWNED = 8;

before(async () => {
  await boot();
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
});
// The world's own scoreboard files are neither read nor written.
beforeEach((t) => {
  const owns = (file) => typeof file === "string" && /scoreboard.*\.json$/.test(path.basename(file));
  const read = fs.readFileSync, write = fs.writeFileSync;
  t.mock.method(fs, "readFileSync", (file, ...args) => (owns(file) ? "{}" : read(file, ...args)));
  t.mock.method(fs, "writeFileSync", (file, ...args) => (owns(file) ? undefined : write(file, ...args)));
});

/** Each fight, with its boss ready for its last hitpoints. */
const FIGHTS = {
  Zulrah: {
    count: "zulrah:kills", monster: "Zulrah", told: /^Your Zulrah kill count is: 1\.$/,
    async enter(t) {
      const v = await bossVisit(t, { at: LUMBRIDGE, quests: { all: "complete" } });
      const fight = require("../plugins/bosses/zulrah/Fight.Zulrah").start(v.player);
      v.until(() => fight.attackable, 30, "Zulrah is up");
      return Object.assign(v, { boss: fight.zulrah });
    },
  },
  "the Phantom Muspah": {
    count: "phantom-muspah:kills", monster: "Phantom Muspah", told: /^Your Phantom Muspah kill count is: 1\.$/,
    async enter(t) {
      const v = await bossVisit(t, { at: LUMBRIDGE, quests: { all: "complete", "Secrets of the North": "complete" } });
      const Lair = require("../plugins/bosses/phantommuspah/Lair.PhantomMuspah");
      Lair.enter(v.player);
      v.until(() => Lair.sessionOf(v.player)?.fight, 30, "the Muspah appears");
      const { fight } = Lair.sessionOf(v.player);
      fight.shieldDone = true;
      v.ticks(3);
      return Object.assign(v, { boss: fight.muspah });
    },
  },
  Araxxor: {
    count: "araxxor:kills", monster: "Araxxor", told: /^Your Araxxor kill count is: 1\.$/,
    async enter(t) {
      const v = await bossVisit(t, { at: LUMBRIDGE, quests: { all: "complete" } });
      v.PM.createApi(`KillCount-${v.username}`).onCustomEvent("slayer:current-task", (event) => {
        if (event.player === v.player) event.task = { name: "Araxytes" };
      });
      const Shared = require("../plugins/bosses/araxxor/Shared.Araxxor");
      const [x, y, z] = Shared.SPAWN_TILE;
      v.player.moveTo(new v.core.Location(x + 6, y, z));
      require("../plugins/bosses/araxxor/Area.Araxxor").enterInstance(v.player);
      const find = () => [...v.core.World.getNpcs()].find((npc) => npc?.getId() === Shared.BOSS_ID && npc.getPrivateArea() === v.player.getPrivateArea() && npc.getPrivateArea());
      v.until(find, 20, "Araxxor");
      v.ticks(8);
      return Object.assign(v, { boss: find() });
    },
  },
  Yama: {
    count: "yama:success-count", monster: "Yama", told: /^Your Yama success count is: 1\.$/,
    async enter(t) {
      const v = await bossVisit(t, { at: LUMBRIDGE, quests: { all: "complete", "A Kingdom Divided": "complete" } });
      const Domain = require("../plugins/bosses/yama/Domain.Yama");
      Domain.enter(v.player);
      v.ticks(8);
      const session = Domain.sessionOf(v.player);
      require("../plugins/bosses/yama/Fight.Yama").challenge(session);
      v.until(() => session.fight.yama && session.fight.state === "fighting", 40, "Yama fights");
      session.fight.phase = 3;
      return Object.assign(v, { boss: session.fight.yama });
    },
  },
  "Duke Sucellus": {
    count: "duke-sucellus:kills", monster: "Duke Sucellus", told: /^Your Duke Sucellus kill count is: 1\.$/,
    async enter(t) {
      const v = await bossVisit(t, { at: [3039, 6432], quests: { all: "complete" } });
      require("../plugins/bosses/dukesucellus/Site.DukeSucellus").enter(v.player);
      v.ticks(3);
      const session = require("../plugins/bosses/dukesucellus/Common.DukeSucellus").sessionOf(v.player);
      session.fight.wake();
      v.ticks(3);
      return Object.assign(v, { boss: session.boss });
    },
  },
};

const lastHit = (v, mobile, damage) => mobile.getCombat().getHitQueue()
  .addPendingDamage([new v.core.HitDamage(damage, v.core.HitMask.RED)]);

async function visit(t, fight) {
  const v = await fight.enter(t);
  v.seen = { kills: [], rolls: 0 };
  const observer = v.PM.createApi(`KillCountWithDeath-${v.username}`);
  observer.onCustomEvent("combat-achievements:kill", (event) => { if (event.player === v.player) v.seen.kills.push(event.monster); });
  observer.onCustomEvent("npc-drops:roll", (event) => { if (event.player === v.player) v.seen.rolls++; });
  v.lines.length = 0;
  v.killBoss = () => {
    v.boss.getCombat().addDamage(v.player, Math.max(1, v.boss.getHitpoints() - 1));
    lastHit(v, v.boss, v.boss.getHitpoints());
  };
  v.die = () => {
    v.survives = false;
    v.player.setHitpoints(99);
    lastHit(v, v.player, 99);
  };
  return v;
}

const counts = (v) => v.lines.filter(({ text }) => /(kill|success) count is/.test(text));

for (const [name, fight] of Object.entries(FIGHTS)) {
  for (const [when, lead] of [["a tick before it", 1], ["on its tick", 0], ["a tick after it", -1]]) {
    test(`${name}: a player who dies ${when} has the kill, once`, async (t) => {
      const v = await visit(t, fight);
      const fell = {};
      const watch = (tick) => {
        if (v.boss.getHitpoints() <= 0) fell.boss ??= tick;
        if (v.player.getHitpoints() <= 0) fell.player ??= tick;
      };
      for (let tick = 0; tick < SETTLED; tick++) {
        if (tick === 1 - lead) v.die();
        if (tick === 1) v.killBoss();
        v.tick();
        watch(tick);
      }
      assert.equal(fell.boss - fell.player, lead, "who fell when");
      assert.equal(counts(v).length, 1, `told once: ${JSON.stringify(v.lines)}`);
      assert.match(counts(v)[0].text, fight.told);
      assert.equal(v.player.getAttribute(fight.count), 1, "the count");
      assert.equal(v.lines.filter(({ text }) => /^Fight duration/.test(text)).length, 1, "the fight's length once");
      assert.ok(v.seen.kills.filter((monster) => monster === fight.monster).length <= 1, "one kill for its tasks");
      assert.equal(v.seen.rolls, 1, "one roll of its loot");
      assert.ok(v.player.getPrivateArea() === null, "the player has respawned");
    });
  }

  test(`${name}: a player who leaves the room as it dies has the kill, once`, async (t) => {
    const v = await visit(t, fight);
    v.killBoss();
    v.ticks(2);
    v.player.moveTo(new v.core.Location(...LUMBRIDGE, 0));
    v.ticks(SETTLED);
    assert.equal(counts(v).length, 1, JSON.stringify(v.lines));
    assert.equal(v.player.getAttribute(fight.count), 1, "the count");
  });

  test(`${name}: a player who died well before gets no kill`, async (t) => {
    const v = await visit(t, fight);
    v.die();
    v.ticks(RESPAWNED);
    assert.ok(v.player.getPrivateArea() === null, "the player has respawned");
    v.killBoss();
    v.ticks(SETTLED);
    assert.equal(counts(v).length, 0, JSON.stringify(v.lines));
    assert.ok(!v.player.getAttribute(fight.count), "no count");
    assert.equal(v.seen.kills.length, 0, "no kill for its tasks");
  });
}

test("Araxxor: each kill's tasks are judged on its own fight", async (t) => {
  const CombatAchievements = require("../plugins/bosses/araxxor/CombatAchievements.Araxxor");
  const v = await visit(t, FIGHTS.Araxxor);
  const fightNow = () => CombatAchievements._test.states.get(v.player)?.fight ?? null;
  CombatAchievements.avoidableDamage(v.player, 5);
  const first = fightNow();
  assert.ok(first.avoidableDamage >= 5);
  v.killBoss();
  v.ticks(2);
  // A new fight begins before the first one's kill is counted.
  CombatAchievements.left(v.player);
  CombatAchievements.spawned(v.player, v.boss);
  const second = fightNow();
  assert.ok(second !== first && counts(v).length === 0);
  v.until(() => counts(v).length === 1, SETTLED, "the kill count");
  assert.ok(!v.met.includes("Perfect Araxxor"), "the first fight had avoidable damage");
  assert.ok(fightNow() === second, "the second fight goes on with its own record");
});
