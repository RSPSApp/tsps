// Run after `yarn build`: node --test tests/gorak-protection-prayers.test.cjs
// Wiki (Gorak): goraks attack with typeless crush melee, "100% prayer penetration": Protect from
// Melee neither blocks nor reduces it. A hit that lands while any protection prayer is up says
// "Your protective prayer doesn't seem to work!" (rsprox 1463 t1206, 2960 t1169, 801 t5138, 3282
// t3366), and every successful hit drains a random stat other than Hitpoints by 1-4 (2960: Crafting).
// Real engine: every plugin loaded, a real Player praying through PrayerHandler, a real Gorak NPC and
// its hit queued and played through the target's hit queue.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { World } = require("../dist/game/World");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const { CombatMethod } = require("../dist/game/content/combat/method/CombatMethod");
const { CombatType } = require("../dist/game/content/combat/CombatType");
const { PendingHit } = require("../dist/game/content/combat/hit/PendingHit");
const { PrayerHandler } = require("../dist/game/content/PrayerHandler");
const Goraks = require("../plugins/npcs/Goraks.plugin");

const GWD_GORAK = 3141;
const PLANE_GORAK = 1834;
const MESSAGE = "Your protective prayer doesn't seem to work!";
let core;
let next = 9870;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  new NpcDefinitionLoader().load();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const melee = () => new (class extends CombatMethod { type() { return CombatType.MELEE; } hits() { return []; } })();

function player(t, prayer) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("gorak" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(2864, 5260, 2));
  p.needsPlacement = false;
  for (const skill of core.Skill.values()) p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  if (prayer) {
    PrayerHandler.activatePrayerPrayerId(p, PrayerHandler[prayer]);
    assert.ok(PrayerHandler.isActivated(p, PrayerHandler[prayer]));
  }
  const messages = [];
  t.mock.method(p, "sendMessage", (text) => { messages.push(text); });
  t.after(() => { core.TaskManager.cancelTasks(p); p.setRegistered(false); });
  return { p, messages };
}

/** A fixed `damage` melee hit from NPC `id`, queued and played until it lands; returns the HP lost. */
function struck(t, p, id, damage) {
  const npc = new NPC(id, new core.Location(2865, 5260, 2));
  npc.setRegistered(true); // HitQueue lands only a registered attacker's hits
  t.after(() => npc.setRegistered(false));
  let cycle = 5000;
  t.mock.method(World, "getProcessCycle", () => cycle);
  const hp = p.getHitpoints();
  CombatFactory.addPendingHit(new PendingHit(npc, p, melee(), { delay: 1, damage, rollAccuracy: false }));
  for (let i = 0; i <= 3; i++) p.getCombat().getHitQueue().process(cycle++);
  return hp - p.getHitpoints();
}

/** Skills (not Hitpoints) below 99, with how far they dropped. */
function drained(p) {
  return core.Skill.values()
    .filter((skill) => skill !== core.Skill.HITPOINTS && skill !== core.Skill.PRAYER)
    .map((skill) => ({ skill, drop: 99 - p.getSkillManager().getCurrentLevel(skill) }))
    .filter(({ drop }) => drop > 0);
}

test("Protect from Melee does not stop a Gorak's hit, and the player is told", (t) => {
  const { p, messages } = player(t, "PROTECT_FROM_MELEE");
  assert.equal(struck(t, p, GWD_GORAK, 10), 10, "the full hit lands through Protect from Melee");
  assert.deepEqual(messages.filter((m) => m === MESSAGE), [MESSAGE]);
});

test("any protection prayer gets the line; the Gorak Plane gorak hits through it too", (t) => {
  const { p, messages } = player(t, "PROTECT_FROM_MAGIC");
  assert.equal(struck(t, p, PLANE_GORAK, 7), 7);
  assert.ok(messages.includes(MESSAGE));
});

test("no protection prayer: the hit lands without the line", (t) => {
  const { p, messages } = player(t, null);
  assert.equal(struck(t, p, GWD_GORAK, 10), 10);
  assert.ok(!messages.includes(MESSAGE));
});

test("a successful hit drains one random stat other than Hitpoints by 1-4", (t) => {
  for (let i = 0; i < 40; i++) {
    const { p } = player(t, null);
    struck(t, p, GWD_GORAK, 5);
    const drops = drained(p);
    // Prayer may be the drained stat; it is left out of `drained` only because nothing else here moves it.
    const prayerDrop = 99 - p.getSkillManager().getCurrentLevel(core.Skill.PRAYER);
    const total = drops.length + (prayerDrop > 0 ? 1 : 0);
    assert.equal(total, 1, "exactly one stat drained");
    const drop = drops[0]?.drop ?? prayerDrop;
    assert.ok(drop >= 1 && drop <= 4, `drained by ${drop}`);
    t.mock.restoreAll();
  }
});

test("an accurate hit of 0 is still successful: the line and a drain (rsprox 801 t5328)", (t) => {
  const { p, messages } = player(t, "PROTECT_FROM_MELEE");
  const npc = new NPC(GWD_GORAK, new core.Location(2865, 5260, 2));
  // The engine's fixed-damage path marks a 0 inaccurate, so the hook gets the accurate 0 directly.
  Goraks._test.hitResolved({ attacker: npc, target: p, hit: { isAccurate: () => true, getTotalDamage: () => 0 } });
  assert.ok(messages.includes(MESSAGE), "an accurate 0 gets the line");
  const prayerDrop = p.getSkillManager().getCurrentLevel(core.Skill.PRAYER) < 99 ? 1 : 0;
  assert.equal(drained(p).length + prayerDrop, 1, "and a drain");
});

test("an inaccurate hit is not successful: no line, no drain", (t) => {
  const { p, messages } = player(t, "PROTECT_FROM_MELEE");
  const npc = new NPC(GWD_GORAK, new core.Location(2865, 5260, 2));
  Goraks._test.hitResolved({ attacker: npc, target: p, hit: { isAccurate: () => false, getTotalDamage: () => 0 } });
  assert.ok(!messages.includes(MESSAGE));
  assert.equal(drained(p).length, 0);
  assert.equal(p.getSkillManager().getCurrentLevel(core.Skill.PRAYER), 99);
});

test("the drain covers every non-Hitpoints stat and never goes below 0", (t) => {
  const { p } = player(t, null);
  const skills = core.Skill.values().filter((skill) => skill !== core.Skill.HITPOINTS);
  const seen = new Set();
  for (let i = 0; i < skills.length; i++) {
    const r = (i + 0.5) / skills.length;
    const { skill, amount } = Goraks._test.drainRandomStat(p, ((rolls) => () => rolls.shift())([r, 0.99]));
    seen.add(skill);
    assert.equal(amount, 4);
  }
  assert.equal(seen.size, skills.length);
  assert.ok(!seen.has(core.Skill.HITPOINTS));
  p.getSkillManager().setCurrentLevel(core.Skill.ATTACK, 2, false);
  const index = skills.indexOf(core.Skill.ATTACK);
  Goraks._test.drainRandomStat(p, ((rolls) => () => rolls.shift())([(index + 0.5) / skills.length, 0.99]));
  assert.equal(p.getSkillManager().getCurrentLevel(core.Skill.ATTACK), 0);
});

test("another NPC's melee is still blocked by Protect from Melee", (t) => {
  const { p, messages } = player(t, "PROTECT_FROM_MELEE");
  assert.equal(struck(t, p, 2215, 10), 0, "General Graardor's melee is blocked");
  assert.ok(!messages.includes(MESSAGE));
});
