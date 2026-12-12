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

function rematch(t) {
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
  quest.complete(p, { experience: false, scroll: false, announce: false });
  t.after(() => {
    p.getArea?.()?.leave?.(p, false);
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p);
  });
  PM.emitCustomEvent("memoriam-device:challenge", { player: p });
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
function recorded(t) {
  let cycle = 1000;
  const World = core.World;
  const originalCycle = World.getProcessCycle;
  World.getProcessCycle = () => cycle;
  const originalSend = core.Projectile.prototype.sendProjectile;
  const log = [];
  core.Projectile.prototype.sendProjectile = function () { log.push([cycle, "proj", this.projectileId]); };
  t.after(() => { World.getProcessCycle = originalCycle; core.Projectile.prototype.sendProjectile = originalSend; });
  const p = rematch(t);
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
  const tiles = [fight.area.arenaTile(3302, 5918), fight.area.arenaTile(3286, 5918)];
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
