// Run after `yarn build`: node --test tests/sote-fragment-rematch.test.cjs
// The Memoriam Device's Fragment of Seren rematch (plugins/quests/quests/SongOfTheElves.Quest.js), against rsprox
// 20261212T122409 (rev 243, two rematches): REBUILD_REGION at ticks 638 and 819 copies only chunks 408-415 x 736-743
// of level 1 into level 0 and leaves the rest of the scene empty, the Fragment (8917) on the copy of 3294,5918 and the
// player on 3295,5914; between "Your mind becomes consumed by the darkness." and the first attack there is no dialogue.
// Real engine: every plugin loaded, a real Player. No client ran.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const FRAGMENT_OF_SEREN = 8917;
let core;
let quest;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  quest = QuestRuntime.questNamed("Song of the Elves");
});
after(() => PM.emitServerShutdown({}));

function rematch(t, quest_fight = false) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(9700);
  p.setUsername("serenqa");
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(3264, 6076, 2));
  p.needsPlacement = false;
  if (!quest_fight) quest.complete(p, { experience: false, scroll: false, announce: false });
  t.after(() => {
    p.getArea?.()?.leave?.(p, false);
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p);
  });
  if (quest_fight) PM.emitCustomEvent("npc-dialogue:action", { player: p, stepId: "xfnkES", handled: false });
  else PM.emitCustomEvent("memoriam-device:challenge", { player: p });
  return p;
}

test("the rematch is fought in a copy of the arena alone, as OSRS draws it", (t) => {
  const p = rematch(t);
  const area = p.getArea();
  assert.ok(area instanceof core.TemplatedInstanceArea, "the fight runs in a templated instance");
  assert.deepEqual(area.getChunk(0, 0, 0), { sourceChunkX: 408, sourceChunkY: 736, sourcePlane: 1, rotation: 0 });
  assert.deepEqual(area.getChunk(0, 7, 7), { sourceChunkX: 415, sourceChunkY: 743, sourcePlane: 1, rotation: 0 });
  const { palette } = area.buildScenePalette(p.getLocation().getX() >> 3, p.getLocation().getY() >> 3);
  const copied = palette.map((plane) => plane.flat().filter((chunk) => chunk !== -1).length);
  assert.deepEqual(copied, [64, 0, 0, 0], "only the 8x8 arena chunks are drawn; the rest is black");
  assert.ok(p.getLocation().equals(area.arenaTile(3295, 5914)));
  const boss = area.getNpcs().find((npc) => npc.getId() === FRAGMENT_OF_SEREN);
  assert.ok(boss?.getLocation().equals(area.arenaTile(3294, 5918)));
});

test("the rematch starts without the quest's intro dialogue", (t) => {
  const p = rematch(t);
  const area = p.getArea();
  const boss = area.getNpcs().find((npc) => npc.getId() === FRAGMENT_OF_SEREN);
  area.process(boss);
  assert.equal(p.getDialogueManager().getCurrent() ?? null, null);
});

/** The rematch on a clock the test turns: every effect the boss, the player and the projectiles show, by tick. */
function recorded(t, quest_fight = false) {
  let cycle = 1000;
  const World = core.World;
  const originalCycle = World.getProcessCycle;
  World.getProcessCycle = () => cycle;
  const originalSend = core.Projectile.prototype.sendProjectile;
  const log = [];
  core.Projectile.prototype.sendProjectile = function () { log.push([cycle, "proj", this.projectileId]); };
  t.after(() => { World.getProcessCycle = originalCycle; core.Projectile.prototype.sendProjectile = originalSend; });
  const p = rematch(t, quest_fight);
  const area = p.getArea();
  const boss = area.getNpcs().find((npc) => npc.getId() === FRAGMENT_OF_SEREN);
  const watch = (npc, name) => {
    const anim = npc.performAnimation.bind(npc);
    npc.performAnimation = (animation) => { log.push([cycle, `${name}:anim`, animation.getId()]); return anim(animation); };
    const say = npc.forceChat.bind(npc);
    npc.forceChat = (text) => { log.push([cycle, `${name}:say`, text]); return say(text); };
  };
  watch(boss, "boss");
  const sender = p.getPacketSender();
  const typed = sender.sendTypedMessage.bind(sender);
  sender.sendTypedMessage = (type, text, from) => { log.push([cycle, "chat", `${from}|${text}`]); return typed(type, text, from); };
  const queue = p.getCombat().getHitQueue();
  queue.addPendingDamage = (hits) => { for (const hit of hits) log.push([cycle, "hit", hit.getDamage()]); };
  const moveTo = p.moveTo.bind(p);
  p.moveTo = (tile) => { log.push([cycle, "moved", `${tile.getX()},${tile.getY()}`]); return moveTo(tile); };
  const start = cycle;
  return {
    p, area, boss, log, watch,
    /** Runs the boss's area process up to `offset` ticks after the rematch began. */
    to(offset) { while (cycle < start + offset) { cycle++; area.process(boss); } },
    at: (offset) => log.filter(([at]) => at === start + offset).map(([, kind, value]) => `${kind} ${value}`),
  };
}

test("she casts three volleys as captured, then the teleport special with its line and its melee", (t) => {
  const fight = recorded(t);
  fight.to(33);
  fight.p.moveTo(fight.area.arenaTile(3295, 5914)); // step away as in the capture so +40 is ranged
  fight.to(40);
  // rsprox ticks 819-859: 8377 on +4, +11, +18; the projectiles two ticks after each cast.
  for (const cast of [4, 11, 18]) {
    assert.deepEqual(fight.at(cast), ["boss:anim 8377"], `cast at +${cast}`);
    assert.deepEqual(fight.at(cast + 2).filter((entry) => entry.startsWith("proj")), ["proj 1698", "proj 1699"]);
    assert.equal(fight.at(cast + 4).filter((entry) => entry.startsWith("hit")).length, 1, "first projectile lands");
    assert.equal(fight.at(cast + 6).filter((entry) => entry.startsWith("hit")).length, 1, "second projectile lands");
  }
  const line = "She acted like I was a monster! Come... look upon her monster!";
  assert.deepEqual(fight.at(25), [`boss:say ${line}`, `chat Fragment of Seren|${line}`, "boss:anim 8376", "proj 1694"]);
  const melee = fight.area.arenaTile(3295, 5917);
  assert.deepEqual(fight.at(30), [`moved ${melee.getX()},${melee.getY()}`]);
  assert.ok(fight.at(33).includes("boss:anim 8379"), "the melee swing three ticks after the teleport (phase one)");
  assert.deepEqual(fight.at(40), ["boss:anim 8377"], "the next volley seven ticks after the swing");
});

test("the echoes: a struck phantom vanishes with no hitsplat, then she returns to the middle", (t) => {
  const fight = recorded(t);
  fight.to(61);
  const line = "She left me, like I wasn't real! But I know what's real, do you?";
  assert.ok(fight.at(61).includes(`chat Fragment of Seren|${line}`) && fight.at(61).includes("boss:anim 8373"));
  fight.to(62);
  const phantoms = fight.area.getNpcs().filter((npc) => npc.getId() === 8918);
  assert.equal(phantoms.length, 1, "phase one: her and one phantom");
  assert.ok(fight.at(62).includes("boss:anim 8374"));
  const tiles = [
    fight.area.arenaTile(3302, 5918), fight.area.arenaTile(3286, 5918),
    fight.area.arenaTile(3294, 5926), fight.area.arenaTile(3294, 5910),
    fight.area.arenaTile(3300, 5924), fight.area.arenaTile(3288, 5912),
  ];
  assert.ok(tiles.some((tile) => fight.boss.getLocation().equals(tile)), "she is one of the captured echo tiles");
  fight.watch(phantoms[0], "phantom");
  const parts = [new core.HitDamage(15, core.HitMask.RED)];
  const hit = { getAttacker: () => fight.p, getHits: () => parts, updateTotalDamage() {} };
  PM.emitNpcHitModify(phantoms[0], hit);
  assert.equal(parts.length, 0, "no hitsplat on the phantom");
  const herParts = [new core.HitDamage(15, core.HitMask.RED)];
  PM.emitNpcHitModify(fight.boss, { getAttacker: () => fight.p, getHits: () => herParts, updateTotalDamage() {} });
  assert.equal(herParts.length, 0, "she takes no hits while an echo");
  fight.to(66);
  assert.ok(fight.boss.getLocation().equals(fight.area.arenaTile(3294, 5918)), "back in the middle");
  assert.ok(fight.at(64).includes("boss:anim 8373") && fight.at(65).includes("boss:anim 8374"));
});

test("the whirlwinds heal her through 1696 and die to one hit of exactly 5", (t) => {
  const fight = recorded(t);
  fight.to(62);
  const phantom = fight.area.getNpcs().find((npc) => npc.getId() === 8918);
  PM.emitNpcHitModify(phantom, { getAttacker: () => fight.p, getHits: () => [], updateTotalDamage() {} });
  fight.to(89); // she is back on +65, volleys on +68, +75, +82, then the third special
  const whirlwinds = fight.area.getNpcs().filter((npc) => npc.getId() === 8921);
  assert.equal(whirlwinds.length, 2, "phase one: two whirlwinds");
  assert.ok(fight.log.some(([, kind, value]) => kind === "boss:anim" && value === 8378));
  const before = fight.boss.getHitpoints();
  fight.boss.setHitpoints(before - 100);
  fight.to(95);
  assert.ok(fight.log.some(([, kind, value]) => kind === "proj" && value === 1696), "the heal projectile");
  assert.ok(fight.boss.getHitpoints() > before - 100, "she healed");
  const parts = [new core.HitDamage(30, core.HitMask.RED)];
  PM.emitNpcHitModify(whirlwinds[0], { getAttacker: () => fight.p, getHits: () => parts, updateTotalDamage() {} });
  assert.equal(parts[0].getDamage(), 5);
});

const hitOn = (fight, npc, damage) => {
  const parts = [new core.HitDamage(damage, core.HitMask.RED)];
  PM.emitNpcHitModify(npc, { getAttacker: () => fight.p, getHits: () => parts, updateTotalDamage() {} });
  return parts;
};
const hits = (fight, offset) => fight.at(offset).filter((entry) => entry.startsWith("hit")).map((entry) => Number(entry.slice(4)));

test("Wiki: the second projectile does the first's damage or 1 less", (t) => {
  const fight = recorded(t);
  fight.to(24);
  for (const cast of [4, 11, 18]) {
    const [first] = hits(fight, cast + 4), [second] = hits(fight, cast + 6);
    assert.ok(second === first || second === Math.max(0, first - 1), `volley at +${cast}: ${first} then ${second}`);
  }
});

test("Wiki: a hit over 24 on her is reduced to 22-24", (t) => {
  const fight = recorded(t);
  fight.to(5);
  const dealt = new Set();
  for (let i = 0; i < 200; i++) dealt.add(hitOn(fight, fight.boss, 40)[0].getDamage());
  assert.deepEqual([...dealt].sort(), [22, 23, 24]);
  assert.equal(hitOn(fight, fight.boss, 20)[0].getDamage(), 20, "a hit of 24 or less is untouched");
});

test("Wiki: striking the true echo vanishes the false ones and brings her back to the middle", (t) => {
  const fight = recorded(t);
  fight.to(62);
  const [phantom] = fight.area.getNpcs().filter((npc) => npc.getId() === 8918);
  fight.watch(phantom, "phantom");
  assert.equal(hitOn(fight, fight.boss, 15).length, 0, "no hitsplat on her as an echo");
  fight.to(63);
  assert.ok(fight.at(62).includes("phantom:anim 8373"), "the phantom vanishes");
  assert.ok(!fight.area.getNpcs().includes(phantom) || !phantom.isRegistered?.(), "and is gone");
  fight.to(66);
  assert.ok(fight.boss.getLocation().equals(fight.area.arenaTile(3294, 5918)), "back in the middle");
});

test("Wiki: the melee special's damage starts the tick after the captured swing", (t) => {
  const fight = recorded(t);
  const melee = fight.area.arenaTile(3295, 5917);
  fight.to(33);
  assert.ok(fight.at(33).includes("boss:anim 8379"));
  assert.deepEqual(hits(fight, 33), [], "no damage on the swing tick (Wiki: 4 ticks after the move in phase one)");
  assert.ok(fight.p.getLocation().equals(melee));
  fight.to(35);
  assert.equal(hits(fight, 34).length, 1, "the first of the five hits");
});

test("the defeated Fragment lands nothing she had queued and starts nothing new", (t) => {
  const fight = recorded(t);
  fight.to(31); // pulled beside her, the swing still to come
  const tile = fight.boss.getLocation();
  PM.emitNpcDeath({ killer: fight.p, npc: fight.boss, npcId: FRAGMENT_OF_SEREN, location: { x: tile.getX(), y: tile.getY(), z: tile.getZ() } });
  const after = fight.log.length;
  fight.to(60);
  assert.deepEqual(fight.log.slice(after).filter(([, kind]) => kind === "hit" || kind === "proj" || kind === "boss:anim"), []);
  assert.ok(fight.p.getLocation().equals(new core.Location(3264, 6075, 2)), "back at the Tower of Voices");
});

test("a whirlwind's death stops its heals, and any attack on one hits", (t) => {
  const fight = recorded(t);
  fight.to(62);
  hitOn(fight, fight.area.getNpcs().find((npc) => npc.getId() === 8918), 5);
  fight.to(89);
  const whirlwinds = fight.area.getNpcs().filter((npc) => npc.getId() === 8921);
  const roll = { attacker: fight.p, target: whirlwinds[0], forceAccurate: false };
  PM.emitCombatHitRoll(roll);
  assert.equal(roll.forceAccurate, true, "a missed roll still kills it");
  for (const whirlwind of whirlwinds) {
    const tile = whirlwind.getLocation();
    PM.emitNpcDeath({ killer: fight.p, npc: whirlwind, npcId: 8921, location: { x: tile.getX(), y: tile.getY(), z: tile.getZ() } });
  }
  fight.boss.setHitpoints(500);
  fight.to(100);
  assert.equal(fight.boss.getHitpoints(), 500, "no heal after they die");
});

test("in the quest, her introduction holds every attack until it closes", (t) => {
  const fight = recorded(t, true);
  fight.to(20);
  assert.ok(fight.p.getDialogueManager().isActive?.(), "the introduction is open");
  assert.equal(fight.log.filter(([, kind]) => kind === "hit" || kind === "proj" || kind === "boss:anim").length, 0);
  fight.p.getDialogueManager().close?.() ?? fight.p.getDialogueManager().reset?.();
  fight.to(30);
  assert.ok(fight.log.some(([, kind, value]) => kind === "boss:anim" && value === 8377), "the first volley once it closes");
});

for (const [name, quest_fight, exit] of [["the rematch", false, [3264, 6075, 2]], ["the quest fight", true, [3278, 5918, 1]]]) {
  test(`logging out of ${name} saves the player off the copy, at ${exit.join(",")}`, (t) => {
    const p = rematch(t, quest_fight);
    assert.ok(p.getArea(), "in the arena copy");
    p.onLogout();
    const at = p.getLocation();
    assert.deepEqual([at.getX(), at.getY(), at.getZ()], exit);
  });
}

test("blast special freezes the player for 10 ticks from the teleport until the blast lands; melee does not", (t) => {
  const fight = recorded(t);
  fight.to(31); // melee teleport at +30
  assert.equal(fight.p.getTimers().has(core.TimerKey.FREEZE), false, "melee teleport does not freeze");
  fight.to(62);
  hitOn(fight, fight.area.getNpcs().find((npc) => npc.getId() === 8918), 5);
  fight.to(122); // blast teleport at +122 (cast at +117, +5)
  assert.ok(fight.p.getTimers().has(core.TimerKey.FREEZE), "blast teleport freezes the player");
  const blastTile = fight.area.arenaTile(3295, 5915);
  const stepTarget = fight.area.arenaTile(3295, 5914);
  assert.ok(fight.p.getLocation().equals(blastTile), "pulled onto the blast tile at +5");
  for (let tick = 122; tick <= 131; tick++) {
    fight.to(tick);
    fight.p.needsPlacement = false;
    fight.p.getMovementQueue().walkStep(0, -1);
    fight.p.process();
    assert.ok(fight.p.getLocation().equals(blastTile), `frozen on blast tile at tick +${tick - 117}`);
  }
  fight.to(132); // +15: freeze expires and the player can move
  fight.p.needsPlacement = false;
  fight.p.getMovementQueue().walkStep(0, -1);
  fight.p.process();
  assert.ok(fight.p.getLocation().equals(stepTarget), "player moves again on +15");
});

test("returning to the centre after echoes teleports a player standing inside her 3x3 footprint out beside her", (t) => {
  const fight = recorded(t);
  fight.to(62);
  fight.p.moveTo(fight.area.arenaTile(3294, 5919)); // inside 3294..3296, 5918..5920
  hitOn(fight, fight.area.getNpcs().find((npc) => npc.getId() === 8918), 5);
  fight.to(66);
  assert.ok(fight.p.getLocation().equals(fight.area.arenaTile(3297, 5920)), "moved out beside her centre");
  assert.equal(fight.boss.getInteractingMobile(), fight.p, "boss faces the player after returning to centre");
});

test("Seren and her echoes keep facing the player through NPC.process without per-tick churn", (t) => {
  const fight = recorded(t);
  fight.to(3);
  let bossFaceWrites = 0;
  const origBossInteract = fight.boss.setMobileInteraction.bind(fight.boss);
  const origBossPosFace = fight.boss.setPositionToFace.bind(fight.boss);
  fight.boss.setMobileInteraction = (m) => { bossFaceWrites++; return origBossInteract(m); };
  fight.boss.setPositionToFace = (loc, reason) => { bossFaceWrites++; return origBossPosFace(loc, reason); };
  for (let i = 0; i < 3; i++) fight.boss.process();
  assert.equal(fight.boss.getInteractingMobile(), fight.p, "boss keeps facing player at range");
  assert.equal(bossFaceWrites, 0, "no per-tick clear/re-set churn on boss");
  fight.to(62);
  assert.equal(fight.boss.getInteractingMobile(), fight.p, "real echo faces the player after teleporting");
  for (const phantom of fight.area.getNpcs().filter((npc) => npc.getId() === 8918)) {
    let phantomFaceWrites = 0;
    const origInteract = phantom.setMobileInteraction.bind(phantom);
    const origPosFace = phantom.setPositionToFace.bind(phantom);
    phantom.setMobileInteraction = (m) => { phantomFaceWrites++; return origInteract(m); };
    phantom.setPositionToFace = (loc, reason) => { phantomFaceWrites++; return origPosFace(loc, reason); };
    for (let i = 0; i < 3; i++) phantom.process();
    assert.equal(phantom.getInteractingMobile(), fight.p, "phantom echo keeps facing player");
    assert.equal(phantomFaceWrites, 0, "no per-tick clear/re-set churn on phantom");
  }
});

test("Wiki: standing beside her lets her standard attack roll the 5-tick melee instead of ranged", (t) => {
  const fight = recorded(t);
  fight.p.moveTo(fight.area.arenaTile(3295, 5917)); // beside her centre (3294..3296, 5918..5920)
  const orig = Math.random;
  Math.random = () => 0;
  try {
    fight.to(6);
  } finally {
    Math.random = orig;
  }
  assert.ok(fight.at(4).includes("boss:anim 8379"), "melee swing on standard attack tick");
  assert.equal(hits(fight, 5).length, 1, "first of the 5 melee hits lands the next tick");
});

test("echo split and return clear a boss target lock on respawn without cancelling the player's walk", (t) => {
  const fight = recorded(t);
  fight.to(60);
  fight.p.getCombat().setTarget(fight.boss);
  let movementResets = 0;
  const mq = fight.p.getMovementQueue();
  const origReset = mq.reset.bind(mq);
  mq.reset = () => { movementResets++; return origReset(); };
  fight.to(61); // despawn tick: lock not dropped early, walk not cancelled
  assert.equal(fight.p.getCombat().getTarget(), fight.boss, "lock still held on despawn tick");
  assert.equal(movementResets, 0, "despawn does not reset movement queue");
  fight.to(62); // echo spawn tick: boss moved, lock cleared
  assert.equal(fight.p.getCombat().getTarget(), null, "boss lock cleared when echoes appear");
  assert.equal(movementResets, 0, "echo split does not reset movement queue");
  const phantom = fight.area.getNpcs().find((npc) => npc.getId() === 8918);
  fight.p.getCombat().setTarget(fight.boss);
  movementResets = 0;
  hitOn(fight, phantom, 5);
  fight.to(66); // centre return tick
  assert.equal(fight.p.getCombat().getTarget(), null, "boss lock cleared on centre return");
  assert.equal(movementResets, 0, "centre return does not reset movement queue");
});

test("a phantom struck before its volley's +2 projectile tick fires no projectiles or hits", (t) => {
  const fight = recorded(t);
  fight.to(66); // first echo volley casts at +66 (split at +61, nextAttackAt = +66)
  const phantom = fight.area.getNpcs().find((npc) => npc.getId() === 8918);
  assert.ok(phantom, "phantom is present on volley cast tick");
  fight.to(67); // +1 after cast: strike the phantom before +2
  hitOn(fight, phantom, 5);
  fight.to(73);
  const projsAt68 = fight.at(68).filter((entry) => entry.startsWith("proj "));
  assert.equal(projsAt68.length, 2, "only the real boss fires its two projectiles, not the vanished phantom");
  assert.equal(hits(fight, 70).length, 1, "only one first-projectile hit lands");
  assert.equal(hits(fight, 72).length, 1, "only one second-projectile hit lands");
});

test("5-hit melee skips a tick when the player steps out and resumes if they step back beside her", (t) => {
  const fight = recorded(t);
  fight.to(33); // teleport melee swing at +33, hits at +34..+38
  fight.p.moveTo(fight.area.arenaTile(3295, 5915)); // step away before +34
  fight.to(34);
  assert.equal(hits(fight, 34).length, 0, "no hit while out of melee range");
  fight.p.moveTo(fight.area.arenaTile(3295, 5917)); // step back beside her for +35..+38
  fight.to(38);
  for (const tick of [35, 36, 37, 38]) {
    assert.equal(hits(fight, tick).length, 1, `melee resumes at +${tick}`);
  }
});
