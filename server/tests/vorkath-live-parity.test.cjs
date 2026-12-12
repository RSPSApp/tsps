// Run after `yarn build`: node --test tests/vorkath-live-parity.test.cjs
//
// Vorkath against three live kills recorded with RSProx (2026-12-08, revision 243; docs/vorkath.md, "Live kills"):
// her first turn, her shots' hit tick, the end of the acid phase and its heal splats, the freeze, the spawn's
// explosion and its death by Crumble Undead, her health bar and the fight duration line.
//
// Real: every plugin, the Ungael map, the crater's own private area and the Vorkath it puts there, her spawn, a Player
// in the world list, World.process for each tick (tasks, NPCs, then players, as on the server). Fixture seams: the
// quest check answers "complete" for the test player, the killing blow is forced to land, her standard attack or
// special is picked by stubbing Shared.chooseStandard / her next-special attribute, the player's hitpoints are topped
// up each tick, and the poke is called directly. No client ran.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core, Shared, Wake, Specials;
let serial = 0;
/** Players the quest check calls done with Dragon Slayer II, so the crater lets them in. */
const questDone = new Set();
/** Players whose every hit lands on its maximum, so a kill takes a known swing. */
const sureHits = new Set();

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(2269, 4062);
  PM.emitServerStartup({});
  const api = PM.createApi("VorkathLiveParityTest");
  api.onCustomEvent("quest:is-complete", (request) => {
    if (questDone.has(request.player) && request.key === "dragon_slayer_ii") request.complete = true;
  });
  api.onCombatHitRoll((roll) => {
    if (!sureHits.has(roll.attacker)) return;
    roll.forceAccurate = true;
    roll.forceMaxHit = true;
  });
  Shared = require("../plugins/bosses/vorkath/Shared.Vorkath");
  Wake = require("../plugins/bosses/vorkath/Wake.Vorkath");
  Specials = require("../plugins/bosses/vorkath/Specials.Vorkath");
});
after(() => {
  PM.emitServerShutdown({});
  setImmediate(() => process.exit());
});

const ATTACK_ANIMATIONS = new Set([7951, 7952, 7957, 7960]);
/** slayer_target 25, Blue Dragons: her task category (cache param 50), and the spawn's. */
const BLUE_DRAGONS_TASK = 25;

/** A player south of her, Vorkath asleep in the world, and a turn that runs one server tick. */
function fight(t, { at = [2272, 4061] } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const p = new Player(session);
  session.setPlayer?.(p);
  p.setUsername("vorkathqa" + serial++);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(at[0], at[1], 0));
  p.setNeedsPlacement?.(false);
  for (const skill of [core.Skill.HITPOINTS, core.Skill.MAGIC]) {
    p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  }
  t.mock.method(p, "onAdd", () => {});
  t.mock.method(p, "onRemove", () => {});
  questDone.add(p);
  assert.equal(core.World.getPlayers().add(p), true);
  core.World.refreshActiveRegions();
  p.setHitpoints(990);
  core.World.process();
  core.World.process();
  const vorkath = (p.getPrivateArea()?.entities ?? []).find((entity) => entity.isNpc?.() && entity.getId() === Shared.SLEEPING_ID);
  if (at[1] >= 4054) assert.ok(vorkath?.isRegistered(), `control: the crater put her there (player at ${p.getLocation().getX()},${p.getLocation().getY()})`);

  const log = { messages: [], animations: [], playerHits: [], spawn: [] };
  const sendMessage = p.sendMessage.bind(p);
  p.sendMessage = (text) => { log.messages.push([core.World.getProcessCycle(), text]); return sendMessage(text); };
  const decrement = p.decrementHealth.bind(p);
  p.decrementHealth = (hit) => { log.playerHits.push([core.World.getProcessCycle(), hit.getDamage()]); return decrement(hit); };
  if (vorkath) {
    const perform = vorkath.performAnimation.bind(vorkath);
    vorkath.performAnimation = (animation) => {
      const id = animation.getId?.() ?? animation.id;
      if (ATTACK_ANIMATIONS.has(id)) log.animations.push([core.World.getProcessCycle(), id]);
      return perform(animation);
    };
  }

  const turn = (count = 1) => {
    for (let i = 0; i < count; i++) {
      core.World.process();
      session.flushPackets?.();
      if (p.getHitpoints() < 900) p.setHitpoints(990);
    }
  };
  const f = { p, vorkath, log, turn };
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    core.World.process();
    core.TaskManager.cancelTasks(p);
    core.World.getPlayers().remove(p);
    core.World.refreshActiveRegions();
    questDone.delete(p);
  });
  return f;
}

/** Pokes her and runs to the tick she turns awake; returns that tick. */
function wake(f) {
  assert.equal(Wake.pokeVorkath({ player: f.p, npc: f.vorkath }), true);
  for (let i = 0; i < 12 && !Shared.isAwakeNpc(f.vorkath); i++) f.turn();
  assert.ok(Shared.isAwakeNpc(f.vorkath), "control: she woke");
  return core.World.getProcessCycle();
}

/** Every standard attack is `attack`, for the length of the test. */
function always(t, attack) {
  t.mock.method(Shared, "chooseStandard", () => attack);
}

const attacksFrom = (f, from) => f.log.animations.filter(([cycle]) => cycle >= from);

test("a player who attacks on her first turn is answered on that tick, and 6 standards come before the first special", (t) => {
  const f = fight(t);
  always(t, Shared.Attack.RANGED);
  const awake = wake(f);
  f.p.getCombat().attack(f.vorkath);
  f.turn();
  const first = attacksFrom(f, awake)[0];
  assert.deepEqual(first, [awake + 1, 7952], "live: her shot on the tick after she turns awake, the player's first attack");
  f.turn(31);
  const attacks = attacksFrom(f, awake);
  const special = attacks.find(([, id]) => id === 7957) ?? attacks[6];
  assert.equal(attacks.indexOf(special), 6, `six standards first (live, three kills): ${JSON.stringify(attacks)}`);
  assert.equal(special[0], awake + 1 + 30, "the special on the seventh turn, 5 ticks apart");
});

test("left alone she spends her first turn: first attack 6 ticks after waking, the special after 5 (rsprox captures)", (t) => {
  const f = fight(t);
  always(t, Shared.Attack.RANGED);
  const awake = wake(f);
  f.turn(32);
  const attacks = attacksFrom(f, awake);
  assert.equal(attacks[0][0], awake + 6);
  assert.equal(attacks.findIndex(([cycle]) => cycle === awake + 6 + 25), 5, `the special on the sixth: ${JSON.stringify(attacks)}`);
});

test("her shots hit 2 ticks after the attack (live: every 80 and 85 cycle shot)", (t) => {
  const f = fight(t);
  always(t, Shared.Attack.MAGIC);
  const awake = wake(f);
  f.turn(10);
  const shot = attacksFrom(f, awake)[0][0];
  const hit = f.log.playerHits.find(([cycle]) => cycle > shot);
  assert.ok(hit, "control: her shot hit");
  assert.equal(hit[0], shot + 2);
});

test("after the acid phase her next attack is a full cycle after the last rapid-fire shot (live: 33 ticks from the cast)", (t) => {
  const f = fight(t);
  always(t, Shared.Attack.RANGED);
  wake(f);
  f.vorkath.setAttribute(Shared.ATTR_NEXT_SPECIAL, Shared.SPECIAL_ACID);
  f.vorkath.setAttribute(Shared.ATTR_ATTACKS, Shared.STANDARDS_BEFORE_SPECIAL);
  const acidHits = [];
  const heals = [];
  const queue = f.p.getCombat().getHitQueue();
  const addPendingDamage = queue.addPendingDamage.bind(queue);
  queue.addPendingDamage = (damage) => {
    acidHits.push([core.World.getProcessCycle(), damage.reduce((sum, hit) => sum + hit.getDamage(), 0)]);
    return addPendingDamage(damage);
  };
  const showHitsplat = f.vorkath.showHitsplat.bind(f.vorkath);
  f.vorkath.showHitsplat = (amount, types) => { heals.push([core.World.getProcessCycle(), amount, types]); return showHitsplat(amount, types); };
  f.vorkath.setHitpoints(100);
  f.turn(45);
  const acid = f.log.animations.find(([, id]) => id === 7957);
  assert.ok(acid, "control: the acid phase ran");
  const next = f.log.animations.find(([cycle]) => cycle > acid[0]);
  assert.equal(next?.[0], acid[0] + 33, JSON.stringify(f.log.animations));
  // The player stood still on her acid: each hit of it shows on her as a heal splat a tick later (live). The
  // rapid-fire shots among the player's hits heal nothing.
  const healSplats = heals.filter(([, , types]) => types?.mine === 6 && types?.others === 6);
  assert.ok(healSplats.length > 0, "control: the acid hit the player");
  for (const [cycle, amount] of healSplats) {
    assert.ok(acidHits.some(([hitCycle, damage]) => hitCycle === cycle - 1 && damage === amount), `heal ${amount} at ${cycle}: ${JSON.stringify(acidHits)}`);
  }
});

/** Runs her spawn special; returns the ice breath's tick and the spawn once it lands. */
function spawnPhase(t, f) {
  always(t, Shared.Attack.RANGED);
  wake(f);
  f.vorkath.setAttribute(Shared.ATTR_NEXT_SPECIAL, Shared.SPECIAL_SPAWN);
  f.vorkath.setAttribute(Shared.ATTR_ATTACKS, Shared.STANDARDS_BEFORE_SPECIAL);
  let fightState = null;
  for (let i = 0; i < 20 && !fightState?.spawn; i++) {
    f.turn();
    fightState = Specials.fights.get(f.vorkath) ?? null;
  }
  assert.ok(fightState?.spawn, "control: the spawn landed");
  const ice = f.log.animations.find(([, id]) => id === 7952);
  return { ice: ice[0], spawn: fightState.spawn, state: fightState };
}

test("the icy breath freezes 2 ticks after it, with the live line, and the spawn lands 4 ticks later", (t) => {
  const f = fight(t);
  const { ice, spawn } = spawnPhase(t, f);
  const frozen = f.log.messages.find(([, text]) => text.includes("You have been frozen!"));
  assert.deepEqual(frozen, [ice + 2, "@mes_hl_red@You have been frozen!</col>"]);
  assert.equal(core.World.getProcessCycle(), ice + 6, `spawn at ${spawn.getLocation().getX()},${spawn.getLocation().getY()}`);
});

test("the spawn explodes on the tick it reaches the player, with no swing at them first", (t) => {
  const f = fight(t);
  const { spawn } = spawnPhase(t, f);
  const spawnAnimations = [];
  const perform = spawn.performAnimation.bind(spawn);
  spawn.performAnimation = (animation) => { spawnAnimations.push([core.World.getProcessCycle(), animation.getId?.()]); return perform(animation); };
  const before = f.log.playerHits.length;
  let arrived = null;
  for (let i = 0; i < 20 && !f.log.messages.some(([, text]) => text.includes("violently explodes")); i++) {
    f.turn();
    const at = spawn.getLocation();
    const me = f.p.getLocation();
    if (arrived === null && Math.max(Math.abs(at.getX() - me.getX()), Math.abs(at.getY() - me.getY())) <= 1) arrived = core.World.getProcessCycle();
  }
  const exploded = f.log.messages.find(([, text]) => text.includes("violently explodes"));
  assert.ok(exploded, "control: it exploded");
  assert.equal(exploded[0], arrived, "on the tick it reached the player");
  assert.deepEqual(spawnAnimations.map(([, id]) => id), [7890], "one ds2_spawn_attack, the explosion's");
  f.turn();
  const hits = f.log.playerHits.slice(before);
  assert.equal(hits.length, 1, `only the explosion hits: ${JSON.stringify(hits)}`);
  assert.equal(hits[0][0], exploded[0] + 1);
});

test("Crumble Undead kills the spawn: unfrozen with the live line as it dies, and she attacks the next tick", (t) => {
  const f = fight(t);
  const { spawn } = spawnPhase(t, f);
  // On a Blue Dragons task, her category: the cache gives the spawn the same one.
  const SlayerState = require("../plugins/skills/slayer/State.Slayer");
  const SlayerData = require("../plugins/skills/slayer/Data.Slayer");
  SlayerState.update(f.p, { slayer_master: SlayerData.masterForNpcName("Duradel").id, slayer_target_bossid: 0 },
    { slayer_count: 5, slayer_count_original: 5, slayer_target: BLUE_DRAGONS_TASK, slayer_area: 0 });
  const inventory = f.p.getInventory();
  for (const [id, amount] of [[556, 100], [557, 100], [562, 100]]) inventory.add(new core.Item(id, amount));
  const spell = core.CombatSpells.CRUMBLE_UNDEAD;
  const spawnHits = [];
  const decrement = spawn.decrementHealth.bind(spawn);
  spawn.decrementHealth = (hit) => { spawnHits.push([core.World.getProcessCycle(), hit.getDamage()]); return decrement(hit); };
  f.p.getCombat().castSpellOn(spawn, spell);
  for (let i = 0; i < 12 && !f.log.messages.some(([, text]) => text.includes("unfrozen")); i++) f.turn();
  assert.equal(spawnHits.length, 1, `one hit: ${JSON.stringify(spawnHits)}`);
  assert.equal(spawnHits[0][1], 38, "the whole 38 (live: 38 on each of five casts)");
  const unfrozen = f.log.messages.find(([, text]) => text.includes("unfrozen"));
  assert.ok(unfrozen, "control: the player was told");
  assert.equal(unfrozen[1], "@mes_hl_gre@You become unfrozen as you kill the spawn.</col>");
  // As its death animation starts: the tick after the hit, or up to 3 later for a spawn that had just stepped.
  assert.ok(unfrozen[0] > spawnHits[0][0] && unfrozen[0] <= spawnHits[0][0] + 4, JSON.stringify([unfrozen, spawnHits]));
  f.turn(2);
  const next = f.log.animations.find(([cycle]) => cycle > unfrozen[0]);
  assert.equal(next?.[0], unfrozen[0] + 1, "live: her next attack the tick after the spawn's death animation");
  f.turn(4);
  assert.equal(spawn.isRegistered(), false, "control: the spawn is gone");
  assert.equal(SlayerState.varp(f.p, "slayer_count"), 5, "live: a spawn's kill leaves her task's count as it was");
});

test("awake she shows the 140-wide health bar, and a kill tells the fight duration after the kill count (live)", (t) => {
  const f = fight(t);
  always(t, Shared.Attack.RANGED);
  const awake = wake(f);
  assert.deepEqual(f.vorkath.getHealthBar(), { id: 21, width: 140 }, "live: headbar 21");
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH]) {
    f.p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  }
  let deathAnimation = null;
  const perform = f.vorkath.performAnimation.bind(f.vorkath);
  f.vorkath.performAnimation = (animation) => {
    if ((animation.getId?.() ?? animation.id) === 7949) deathAnimation ??= core.World.getProcessCycle();
    return perform(animation);
  };
  f.turn(8);
  // On a Blue Dragons task: the count, tick by tick.
  const SlayerState = require("../plugins/skills/slayer/State.Slayer");
  const SlayerData = require("../plugins/skills/slayer/Data.Slayer");
  SlayerState.update(f.p, { slayer_master: SlayerData.masterForNpcName("Duradel").id, slayer_target_bossid: 0 },
    { slayer_count: 5, slayer_count_original: 5, slayer_target: BLUE_DRAGONS_TASK, slayer_area: 0 });
  const counts = [];
  const turn = f.turn;
  f.turn = (n = 1) => { for (let i = 0; i < n; i++) { turn(); counts.push([core.World.getProcessCycle(), SlayerState.varp(f.p, "slayer_count")]); } };
  f.vorkath.setHitpoints(1);
  sureHits.add(f.p);
  t.after(() => sureHits.delete(f.p));
  f.p.getCombat().attack(f.vorkath);
  for (let i = 0; i < 120 && !f.log.messages.some(([, text]) => text.startsWith("Fight duration")); i++) f.turn();
  assert.ok(deathAnimation, "control: she died");
  const lines = f.log.messages.map(([, text]) => text);
  const duration = lines.findIndex((text) => text.startsWith("Fight duration"));
  assert.ok(duration > 0, `the line was sent: ${JSON.stringify(lines)}`);
  assert.match(lines[duration - 1], /^Your Vorkath kill count is: /, "right after the kill count line");
  assert.equal(lines[duration], `Fight duration: <col=ff0000>${Shared.formatTicks(deathAnimation - awake)}</col> (new personal best)`,
    "from her awake form to her death animation");
  assert.equal(f.p.getAttribute(Shared.ATTR_BEST_TICKS), deathAnimation - awake);
  // Live: her kill counts once, on her death animation's tick, 6 ticks before the kill count line.
  const credited = counts.filter(([, count], i) => count !== (i === 0 ? 5 : counts[i - 1][1]));
  assert.deepEqual(credited, [[deathAnimation, 4]], JSON.stringify(counts));
  // Live: she is removed and her sleeping 8059 added on the same tick (the kill lines' tick).
  assert.equal(f.vorkath.isRegistered(), false, "control: she was removed");
  const sleeper = f.p.getPrivateArea().entities.find((entity) => entity.isNpc?.() && entity.getId() === Shared.SLEEPING_ID);
  assert.ok(sleeper?.isRegistered(), "her sleeping form is back on that tick");
  assert.ok(f.p.getLocalNpcs().includes(sleeper), "and the player sees it on that tick");
});

test("fight durations read as live shows them", () => {
  assert.equal(Shared.formatTicks(187), "1:52");
  assert.equal(Shared.formatTicks(155), "1:33");
  assert.equal(Shared.formatTicks(224), "2:14");
  assert.equal(Shared.formatTicks(187, true), "1:52.20");
});

test("from outside the crater she is seen asleep (8058); inside it, only the player's own sleeping 8059", (t) => {
  const f = fight(t, { at: [2273, 4049] });
  const seen = () => f.p.getLocalNpcs().filter((npc) => npc.getId() >= 8058 && npc.getId() <= 8061)
    .map((npc) => [npc.getId(), npc.getLocation().getX(), npc.getLocation().getY(), npc.getPrivateArea() === null]);
  f.turn(2);
  assert.deepEqual(seen(), [[Shared.WAKING_ID, 2269, 4062, true]], "live: the world's 8058 on her tile, seen from the shore");
  f.p.moveTo(new core.Location(2272, 4054, 0));
  // Live: the world's 8058 goes and the instance's 8059 comes on the same tick; never a tick without her.
  for (let i = 0; i < 3; i++) {
    f.turn();
    assert.deepEqual(seen(), [[Shared.SLEEPING_ID, 2269, 4062, false]], `tick ${i + 1} after climbing in`);
  }
  f.p.moveTo(new core.Location(2272, 4052, 0));
  for (let i = 0; i < 2; i++) {
    f.turn();
    assert.deepEqual(seen(), [[Shared.WAKING_ID, 2269, 4062, true]], `tick ${i + 1} after climbing out`);
  }
});

test("logging back in inside the crater puts the player outside the rocks, at 2272,4052 (live)", () => {
  // A player saved inside the crater logs back in: the instance went with the logout.
  const Area = require("../plugins/bosses/vorkath/Area.Vorkath");
  const player = (x, y) => {
    const p = new Player(new PlayerSession({ kind: "test", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} }));
    p.setUsername("vorkathlogin" + serial++);
    p.setLocation(new core.Location(x, y, 0));
    return p;
  };
  const inside = player(2270, 4058);
  Area._test.leaveOnLogin({ player: inside, username: inside.getUsername() });
  assert.deepEqual([inside.getLocation().getX(), inside.getLocation().getY(), inside.getLocation().getZ()], [2272, 4052, 0]);
  const shore = player(2273, 4040);
  Area._test.leaveOnLogin({ player: shore, username: shore.getUsername() });
  assert.deepEqual([shore.getLocation().getX(), shore.getLocation().getY()], [2273, 4040], "outside it, left where they are");
});
