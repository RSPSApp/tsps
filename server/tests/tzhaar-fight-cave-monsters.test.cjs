// Run after `yarn build`: node --test tests/tzhaar-fight-cave-monsters.test.cjs
//
// #2653. Waves against the Wiki's list; a cave monster keeping its target while it can't get to the player, as capture 551
// shows; a Yt-HurKot healing Jad silently when left alone (every 4 ticks, no hitsplat or sound) and visibly
// while fought (every third action, under half health, within 6 tiles of his south-west tile), as the live runs of
// rev 243 show (live's healers are lizard clerics).
//
// Real: the plugin, the map, the run resumed by the plugin's own login hook, npc_option for the attack, the combat loop.
// Fixture seams: only that one login hook is called, so other plugins' login work stays out of it; ticks are
// driven by hand, Jad is flagged combat:no-regen, as unhit here he'd regain 10% a tick and hide any healing, the player's hitpoints are topped up each tick so a run survives, and monsters are moved
// with setLocation to where the capture stood them. No client ran.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const Plugin = require("../plugins/minigames/TzhaarFightCaves.plugin");

const ATTR_WAVE = "tzhaar:fight-cave-wave";
const ATTR_ROTATION = "tzhaar:fight-cave-rotation";

let core;
let next = 9700;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(2400, 5088);
  PM.emitServerStartup({});
});
after(() => {
  PM.emitServerShutdown({});
  setImmediate(() => process.exit());
});

/** A player resuming a run at this wave, through the plugin's own login hook. */
function resume(t, wave, saved = {}) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("caveqa" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(2400, 5088, 0));
  p.setAttribute(ATTR_WAVE, wave);
  p.setAttribute(ATTR_ROTATION, 0);
  for (const [name, value] of Object.entries(saved)) p.setAttribute(name, value);
  const c = new ClientConnection(channel);
  c.player = p;
  // The run's resume, and the resurrection's "used today" varbit.
  const hooks = PM.loginHooks.filter((hook) => hook.pluginName === "TzhaarFightCaves");
  assert.equal(hooks.length, 2, "control: the cave's own login hooks");
  for (const hook of hooks) hook.handler({ player: p, username: p.getUsername() });
  p.getDialogueManager().reset(); // the entry line closed, as its continue would
  assert.ok(p.getPrivateArea(), `control: the hook put them in a run: ${p.getLocation().getX()},${p.getLocation().getY()}, wave ${p.getAttribute(ATTR_WAVE)}`);
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  return { p, c };
}

// The area's own list: getNpcs() holds only NPCs that have been processed into it, as the world loop does.
const inCave = (f) => (f.p.getPrivateArea()?.entities ?? []).filter((entity) => entity.isNpc?.());
const alive = (f, id) => inCave(f).filter((npc) => npc.getId() === id && npc.getHitpoints() > 0);

function tick(f, count) {
  for (let i = 0; i < count; i++) {
    core.World.processCycle++;
    core.TaskManager.process();
    f.c.processTurnPackets();
    f.p.setHitpoints(990);
    f.p.needsPlacement = false;
    f.p.process();
    PM.emitPlayerProcess({ player: f.p });
    for (const npc of inCave(f)) if (npc.isRegistered()) npc.process();
    core.TaskManager.processWalkTo(f.p.getIndex());
    f.p.getSession().flushClient(core.World.processCycle);
    f.p.resetUpdating();
  }
}

function waitForWave(f, id) {
  for (let i = 0; i < 15 && alive(f, id).length === 0; i++) tick(f, 1);
  const at = f.p.getLocation();
  assert.ok(alive(f, id).length > 0, `control: npc ${id} came: player at ${at.getX()},${at.getY()}, area ${f.p.getArea()?.constructor?.name}, wave ${f.p.getAttribute(ATTR_WAVE)}, npcs ${inCave(f).map((npc) => npc.getId())}`);
}

// Any walk it was on is dropped with it: a healer spawned across the cave would otherwise carry on its way to Jad.
const put = (mobile, x, y) => {
  mobile.getMovementQueue().reset();
  mobile.setLocation(new core.Location(x, y, 0));
};

// Wiki, TzHaar Fight Cave, wave list: h Tz-Kih, e Tz-Kek, x Tok-Xil, m Yt-MejKot, k Ket-Zek.
const WIKI_WAVES = [
  "h", "hh", "e", "eh", "ehh", "ee", "x", "xh", "xhh", "xe", "xeh", "xehh", "xee", "xx", "m", "mh", "mhh", "me", "meh", "mehh",
  "mee", "mx", "mxh", "mxhh", "mxe", "mxeh", "mxehh", "mxee", "mxx", "mm", "k", "kh", "khh", "ke", "keh", "kehh", "kee", "kx",
  "kxh", "kxhh", "kxe", "kxeh", "kxehh", "kxee", "kxx", "km", "kmh", "kmhh", "kme", "kmeh", "kmehh", "kmee", "kmx", "kmxh",
  "kmxhh", "kmxe", "kmxeh", "kmxehh", "kmxee", "kmxx", "kmm", "kk",
];

test("the waves are the Wiki's: 31 and 32 have one Ket-Zek", () => {
  const { NpcIdentifiers: N } = core;
  // Wave 62's second Ket-Zek is the recoloured Ket-Zek 3126 (#5538); it is still a Ket-Zek ("k") in the Wiki's list.
  // The second of a kind is its twin id (recorded), the same monster in the Wiki's list.
  const letters = new Map([[N.TZ_KIH_3, "h"], [N.TZ_KIH_4, "h"], [N.TZ_KEK_3, "e"], [N.TZ_KEK_4, "e"], [N.TOK_XIL_4, "x"],
    [N.TOK_XIL_5, "x"], [N.YT_MEJKOT, "m"], [N.YT_MEJKOT_2, "m"], [N.KET_ZEK, "k"], [N.KET_ZEK_2, "k"]]);
  WIKI_WAVES.forEach((want, index) => {
    const got = Plugin.waveMonsters(index + 1).map((id) => letters.get(id)).join("");
    assert.equal(got, want, `wave ${index + 1}`);
  });
});

test("wave 31 in a real run spawns one Ket-Zek", (t) => {
  const f = resume(t, 31);
  waitForWave(f, core.NpcIdentifiers.KET_ZEK);
  tick(f, 5);
  assert.equal(alive(f, core.NpcIdentifiers.KET_ZEK).length, 1);
  assert.equal(inCave(f).length, 1, "and nothing else");
});

test("a monster that can't get to the player keeps it, and comes on when it can", (t) => {
  const f = resume(t, 1);
  waitForWave(f, core.NpcIdentifiers.TZ_KIH_3);
  const [kih] = alive(f, core.NpcIdentifiers.TZ_KIH_3);
  // Capture 551, ticks 8050-8070: a Tz-Kih stood at 2384,5095 for 20 ticks, unclicked, with the player at 2384,5075 and
  // never cleared its face. Then the player moved, and it walked on.
  put(kih, 2384, 5095);
  put(f.p, 2384, 5075);
  tick(f, 20);
  t.diagnostic(`stood at ${kih.getLocation().getX()},${kih.getLocation().getY()}`);
  assert.equal(kih.getCombat().getTarget() === f.p, true, "still after the player");
  assert.ok(kih.calculateDistance(f.p) > 1, "control: it hasn't got there");
  put(f.p, 2388, 5090);
  const before = kih.calculateDistance(f.p);
  tick(f, 8);
  assert.ok(kih.calculateDistance(f.p) < before, "and it comes on");
});

test("wave 62's marker Ket-Zek stops in range and casts, in the player's view (#5538)", (t) => {
  // #5538's retest: a run resumed on wave 62 from 2400,5088 (rotation 0), the marker "stood still for 125 ticks". It
  // steps to 2381,5103, 15 tiles from the player footprint to footprint, its range, and casts from there, as live
  // Ket-Zeks do (the full live run: every first cast from 14 to 16 tiles; the north-west one walked through 2381,5103).
  // Its south-west tile is 19 tiles off, past the world's 15-tile NPC view, which measures from that tile: the client
  // saw neither it nor its projectile, only the hits.
  const f = resume(t, 62);
  // The other Ket-Zek spawns over the player and wanders off at random; retaliating against the marker's cast
  // would walk the player toward it, and this measures from where the player stands.
  f.p.setAutoRetaliate(false);
  waitForWave(f, core.NpcIdentifiers.KET_ZEK_2);
  const [marker] = alive(f, core.NpcIdentifiers.KET_ZEK_2);
  const casts = [];
  const perform = marker.performAnimation.bind(marker);
  marker.performAnimation = (animation) => { casts.push(core.World.getProcessCycle()); return perform(animation); };
  tick(f, 4);
  const at = marker.getLocation();
  assert.deepEqual([at.getX(), at.getY()], [2381, 5103], "it walked in to its range");
  tick(f, 40);
  assert.deepEqual([marker.getLocation().getX(), marker.getLocation().getY()], [2381, 5103], "and stands there");
  assert.equal(marker.getCombat().getTarget(), f.p, "still after the player");
  assert.ok(casts.length >= 10, `it casts all along (${casts.length} in 44 ticks)`);
  const p = f.p.getLocation();
  const off = Math.max(Math.abs(at.getX() - p.getX()), Math.abs(at.getY() - p.getY()));
  assert.equal(off, 19, "control: its south-west tile is past 15");
  assert.ok(off <= (f.p.getNpcViewDistance?.() ?? 15), "the cave's view takes it in");
});

function jadWithOneHealer(t, jadHitpoints) {
  const f = resume(t, 63);
  f.p.setAutoRetaliate(false); // Measure healing without random retaliatory damage to Jad.
  const { NpcIdentifiers: N } = core;
  waitForWave(f, N.TZTOK_JAD);
  const [jad] = alive(f, N.TZTOK_JAD);
  jad.setFlag("combat:no-regen");
  jad.setHitpoints(100);
  // The healers come with a hit on him under 150 (here a 0).
  const method = new (class extends core.CombatMethod {
    type() { return core.CombatType.RANGED; }
  })();
  const hit = new core.PendingHit(f.p, jad, method, { delay: 0, damage: 0, rollAccuracy: false, experience: false, handleAfterHitEffects: false });
  PM.emitCombatHitResolved({ attacker: f.p, target: jad, hit });
  tick(f, 1);
  const healers = alive(f, N.YT_HURKOT);
  assert.equal(healers.length, 4, "control: 4 healers on a hit under 150");
  for (const other of healers.slice(1)) other.setHitpoints(0);
  tick(f, 1);
  if (jadHitpoints !== undefined) jad.setHitpoints(jadHitpoints); // e.g. above his half, after the trigger
  const healer = healers[0];
  const at = jad.getLocation();
  put(healer, at.getX() - 1, at.getY());
  put(f.p, at.getX() - 2, at.getY());
  return { f, jad, healer };
}

// Recorded (three live runs, rev 243): a Yt-MejKot's heal takes the place of a melee attack. All 60 heals and 187
// attacks came with the player beside it on its turn (their tile at the end of the tick before), and on 395 ticks with
// a monster to heal and the player out of its reach it healed on none, some stretches 7 to 15 ticks long.
test("a Yt-MejKot heals only with the player in its reach, in place of an attack", (t) => {
  const f = resume(t, 15); // Wiki: wave 15 is one Yt-MejKot
  const { NpcIdentifiers: N } = core;
  waitForWave(f, N.YT_MEJKOT);
  const [mejKot] = alive(f, N.YT_MEJKOT);
  mejKot.setFlag("combat:no-regen");
  put(mejKot, 2390, 5080); // 2390-2393 x 5080-5083
  put(f.p, 2400, 5080); // 7 tiles from its edge
  mejKot.getCombat().attack(f.p);
  mejKot.setHitpoints(30); // under half of its 80
  const turns = [];
  const perform = mejKot.performAnimation.bind(mejKot);
  mejKot.performAnimation = (animation) => {
    const id = animation?.getId?.();
    if (id > 0) turns.push(id === 2639 ? "heal" : "attack");
    return perform(animation);
  };
  for (let i = 0; i < 12; i++) {
    put(mejKot, 2390, 5080); // held out of reach
    tick(f, 1);
  }
  assert.ok(mejKot.getLocation().getX() <= 2391, "control: held out of reach (a step in at most, 6 tiles off)");
  assert.equal(mejKot.getHitpoints(), 30, "out of the player's reach, it does not heal");
  assert.ok(!turns.includes("heal"), `no heal animation either: ${turns}`);
  assert.equal(mejKot.getCombat().getTarget(), f.p, "control: still after the player");
  put(f.p, mejKot.getLocation().getX() + 4, 5080); // beside its east edge
  for (let i = 0; i < 6 && mejKot.getHitpoints() === 30; i++) tick(f, 1);
  assert.equal(mejKot.getHitpoints(), 40, "in reach of the player, it heals itself by 10");
  assert.deepEqual(turns, ["heal"], "its first turn in reach is the heal, no attack before it");
});

// Recorded (rev 243, two live runs): a healer left beside Jad still heals him — 5 hitpoints on its every-4-tick
// turn, but silently: the heal animation and graphic 444 on him are sent, the hitsplat and the sound are not, and
// his health bar runs 5 above his hitsplats per attempt (30 above by tick 108 in the ninth run, 40 in the first).
// Fighting the player, the heal moves to its every third action and becomes visible.
test("a healer beside Jad heals him silently; fighting the player, visibly, every third action", async (t) => {
  const { f, jad, healer } = jadWithOneHealer(t);
  const start = jad.getHitpoints();
  const turns = [];
  const graphics = [];
  const splats = [];
  const perform = healer.performAnimation.bind(healer);
  healer.performAnimation = (animation) => { turns.push(animation?.getId?.()); return perform(animation); };
  const showGraphic = jad.performGraphic.bind(jad);
  jad.performGraphic = (graphic) => { graphics.push(graphic?.getId?.()); return showGraphic(graphic); };
  const showHitsplat = jad.showHitsplat.bind(jad);
  jad.showHitsplat = (damage, mask) => { splats.push(damage); return showHitsplat(damage, mask); };
  tick(f, 9);
  assert.ok(jad.getHitpoints() > start, "left alone beside him, it still heals him");
  assert.equal((jad.getHitpoints() - start) % 5, 0, "by 5 at a time");
  assert.ok(jad.getHitpoints() - start >= 10, "every 4 ticks");
  assert.ok(turns.filter((id) => id === 2639).length >= 2, `with the heal animation: ${turns}`);
  assert.ok(graphics.includes(444), "and the heal graphic on him");
  assert.equal(splats.length, 0, "but no hitsplat and no sound: the heal is silent");

  await f.c.dispatch([{ type: "npc_option", index: healer.getIndex(), clickType: 2 }]);
  for (let i = 0; i < 20 && healer.getCombat().getTarget() !== f.p; i++) tick(f, 1);
  assert.equal(healer.getCombat().getTarget() === f.p, true, "control: hit, it turned on the player");
  f.p.getCombat().reset();
  jad.setHitpoints(60); // keep him under half for the in-combat heal's gate
  const at = jad.getLocation();
  put(healer, at.getX() - 1, at.getY());
  put(f.p, at.getX() - 2, at.getY());
  turns.length = 0;
  const fighting = jad.getHitpoints();
  tick(f, 40);
  assert.equal(healer.getCombat().getTarget() === f.p, true, "control: still fighting");
  assert.ok(jad.getHitpoints() > fighting, "fighting the player, it heals Jad");
  assert.equal((jad.getHitpoints() - fighting) % 5, 0, "by 5 at a time");
  const healTurns = turns.flatMap((id, i) => (id === 2639 ? [i] : []));
  assert.ok(healTurns.length >= 2, `it heals again: ${turns}`);
  for (let i = 1; i < healTurns.length; i++) {
    assert.ok(healTurns[i] - healTurns[i - 1] - 1 >= 2, `two attacks between heals: ${turns}`);
  }
  assert.ok(jad.getHitpoints() - fighting <= 5 * healTurns.length, "no heal without the animation");

  // Hit again, then held 12 tiles off: it keeps the player for the 9 ticks after the hit, then lets go.
  const lastHit = () => healer.getAttribute("tzhaar:healer-last-hit");
  const before = lastHit();
  put(healer, at.getX() - 1, at.getY());
  put(f.p, at.getX() - 2, at.getY());
  await f.c.dispatch([{ type: "npc_option", index: healer.getIndex(), clickType: 2 }]);
  for (let i = 0; i < 40 && lastHit() === before; i++) tick(f, 1);
  assert.notEqual(lastHit(), before, "control: hit again");
  f.p.getCombat().reset();
  const farOff = () => {
    f.p.getCombat().reset(); // Its own retaliation would walk them back within the 10 tiles.
    // East: with rotation 0 Jad is at the north-west spawn, and 12 west of him is outside the cave, which ends the run.
    put(f.p, healer.getLocation().getX() + 12, healer.getLocation().getY());
    tick(f, 1);
  };
  for (let i = 0; i < 4; i++) farOff();
  assert.equal(healer.getCombat().getTarget() === f.p, true, "freshly hit, it keeps the player though far");
  assert.equal(f.p.getAttribute(ATTR_WAVE), 63, "control: the run is still on");
  for (let i = 0; i < 8; i++) farOff();
  assert.equal(healer.getCombat().getTarget() === f.p, false, `then, the player too far, it lets go: ${healer.calculateDistance(f.p)} tiles, last hit ${lastHit()}, cycle ${core.World.getProcessCycle()}, wave ${f.p.getAttribute(ATTR_WAVE)}`);
});

// The heal reach is the healer's own tile against Jad's south-west tile: every recorded heal of Jad came from
// 6 tiles or fewer of it (14 at exactly 6, in all four directions), none from 7. Beyond it a fighting healer attacks.
test("a healer fighting the player more than 6 tiles from Jad's south-west tile heals nothing", (t) => {
  const { f, jad, healer } = jadWithOneHealer(t);
  const at = jad.getLocation();
  put(healer, at.getX() - 7, at.getY());
  put(f.p, at.getX() - 8, at.getY());
  healer.getCombat().attack(f.p);
  const turns = [];
  const perform = healer.performAnimation.bind(healer);
  healer.performAnimation = (animation) => {
    const id = animation?.getId?.();
    if (id > 0) turns.push(id === 2639 ? "heal" : "attack");
    return perform(animation);
  };
  const before = jad.getHitpoints();
  tick(f, 30);
  assert.equal(jad.getHitpoints(), before, "out of Jad's reach, it heals nothing");
  assert.ok(turns.filter((turn) => turn === "attack").length >= 5, `it attacks instead: ${turns}`);
  assert.ok(!turns.includes("heal"), "and never plays the heal animation");
});

// The reach's boundary, from his south-west tile in each direction: a healer at exactly 6 heals him, one at 7 does
// not. (Every other heal test stands the healer beside him, so a reach of 1, 4 or 5, or one measured from his nearest
// tile instead of his south-west one — 2 off his east edge at 6 east, 3 at 7 — would pass them.)
const REACH_DIRECTIONS = { west: [-1, 0], east: [1, 0], south: [0, -1], north: [0, 1] };

function healedAt(f, jad, healer, direction, tiles, hold) {
  const at = jad.getLocation();
  const [dx, dy] = REACH_DIRECTIONS[direction];
  jad.setHitpoints(60); // under his half, so the fighting heal's own gate is open
  const before = jad.getHitpoints();
  for (let i = 0; i < 30; i++) {
    // Held there: a healer left alone out of reach would otherwise walk in to it.
    put(healer, at.getX() + dx * tiles, at.getY() + dy * tiles);
    hold?.();
    tick(f, 1);
  }
  return jad.getHitpoints() > before;
}

test("a healer fighting the player heals Jad from exactly 6 tiles of his south-west tile, not 7, in each direction", (t) => {
  const { f, jad, healer } = jadWithOneHealer(t);
  const at = jad.getLocation();
  for (const [direction, [dx, dy]] of Object.entries(REACH_DIRECTIONS)) {
    for (const [tiles, heals] of [[6, true], [7, false]]) {
      const hold = () => {
        put(f.p, at.getX() + dx * (tiles + 1), at.getY() + dy * (tiles + 1)); // adjacent to the healer, beyond it
        if (healer.getCombat().getTarget() !== f.p) healer.getCombat().attack(f.p);
      };
      assert.equal(healedAt(f, jad, healer, direction, tiles, hold), heals,
        `fighting, ${tiles} tiles ${direction} of his south-west tile: ${heals ? "heals" : "does not heal"}`);
    }
  }
});

test("a healer left alone heals Jad from exactly 6 tiles of his south-west tile, not 7, in each direction", (t) => {
  const { f, jad, healer } = jadWithOneHealer(t);
  const at = jad.getLocation();
  put(f.p, at.getX() - 2, at.getY());
  for (const direction of Object.keys(REACH_DIRECTIONS)) {
    for (const [tiles, heals] of [[6, true], [7, false]]) {
      healer.getCombat().reset();
      assert.equal(healedAt(f, jad, healer, direction, tiles), heals,
        `alone, ${tiles} tiles ${direction} of his south-west tile: ${heals ? "heals" : "walks in first"}`);
    }
  }
});

// Jad is healed only under half health: every recorded heal came with him there (both rev 243 runs keep him under
// half from the moment the healers come), and the gate is the Yt-MejKot's own. Above it a fighting healer in Jad's
// reach attacks.
test("a healer fighting the player in Jad's reach heals him only under half health", (t) => {
  const { f, jad, healer } = jadWithOneHealer(t, 200); // of 250 hitpoints: above his half
  healer.getCombat().attack(f.p);
  const turns = [];
  const perform = healer.performAnimation.bind(healer);
  healer.performAnimation = (animation) => {
    const id = animation?.getId?.();
    if (id > 0) turns.push(id === 2639 ? "heal" : "attack");
    return perform(animation);
  };
  tick(f, 30);
  assert.equal(jad.getHitpoints(), 200, "Jad above half health is not healed");
  assert.ok(turns.filter((turn) => turn === "attack").length >= 5, `it attacks instead: ${turns}`);
  assert.ok(!turns.includes("heal"), "and never plays the heal animation");
});

// Seen in game on ours: a healer the player had just hit, still out of melee reach and walking in, healed Jad at
// once. The visible heal replaces an actual attack on the player, so it cannot happen while the
// healer has none to replace — only once it is in reach.
test("a healer fighting the player but out of their reach does not heal Jad", (t) => {
  const { f, jad, healer } = jadWithOneHealer(t, 60); // under his half, within his 6 tiles
  const at = jad.getLocation();
  put(f.p, at.getX() - 9, at.getY()); // 8 tiles from the healer: out of its melee reach, within its 10
  healer.getCombat().attack(f.p);
  const turns = [];
  const perform = healer.performAnimation.bind(healer);
  healer.performAnimation = (animation) => {
    const id = animation?.getId?.();
    if (id > 0) turns.push(id === 2639 ? "heal" : "attack");
    return perform(animation);
  };
  const before = jad.getHitpoints();
  for (let i = 0; i < 8; i++) {
    healer.getMovementQueue().reset(); // pin it out of reach: no attack of its own to replace
    tick(f, 1);
  }
  assert.equal(jad.getHitpoints(), before, "out of the player's reach, it does not heal Jad");
  assert.ok(!turns.includes("heal"), `no heal animation either: ${turns}`);
  put(healer, at.getX() - 1, at.getY());
  put(f.p, at.getX() - 2, at.getY()); // adjacent: its attack turn can be spent on Jad again
  tick(f, 8);
  assert.ok(jad.getHitpoints() > before, "in reach of the player, it heals him");
  assert.ok(turns.includes("heal"), `with the heal animation: ${turns}`);
});

// Recorded (rev 243, both runs): the healers still alive go with the win — removed on the tick the player leaves
// Jad's arena, 3 ticks after his body (his removal at ticks 1083 and 3193, theirs at 1086 and 3196, the same tick as
// the teleport out and TzHaar-Mej-Jal's cape line).
test("the healers still alive are removed with the win, on the tick the run is paid", (t) => {
  const { f, jad, healer } = jadWithOneHealer(t);
  jad.getCombat().addDamage(f.p, 250);
  jad.setHitpoints(0);
  const removeGone = () => { for (const npc of core.World.getRemoveNPCQueue().splice(0)) core.World.getNpcs().remove(npc); };
  let bodyGone = -1;
  for (let i = 0; i < 30 && f.p.getAttribute(ATTR_WAVE) != null; i++) {
    tick(f, 1);
    removeGone();
    if (bodyGone === -1 && !jad.isRegistered()) {
      bodyGone = i;
      assert.equal(healer.isRegistered(), true, "still there as his body goes");
    } else if (bodyGone !== -1) {
      assert.equal(healer.isRegistered(), f.p.getAttribute(ATTR_WAVE) != null,
        `there until the run is paid (${i - bodyGone} ticks after his body)`);
    }
  }
  assert.equal(f.p.getAttribute(ATTR_WAVE), null, "control: the run paid");
  assert.ok(bodyGone !== -1, "control: Jad's body went");
  assert.equal(healer.isRegistered(), false, "and the healer is gone with it");
});

// Recorded (first live run, tick 3143): a healer the player had just hit stepped beside them and healed the healer
// beside it, under half, by 5 in place of an attack, though Jad was as near.
test("a healer fighting the player heals a healer beside it under half health, not Jad", (t) => {
  const f = resume(t, 63);
  f.p.setAutoRetaliate(false);
  const { NpcIdentifiers: N } = core;
  waitForWave(f, N.TZTOK_JAD);
  const [jad] = alive(f, N.TZTOK_JAD);
  jad.setFlag("combat:no-regen");
  jad.setHitpoints(100);
  const method = new (class extends core.CombatMethod {
    type() { return core.CombatType.RANGED; }
  })();
  const hit = new core.PendingHit(f.p, jad, method, { delay: 0, damage: 0, rollAccuracy: false, experience: false, handleAfterHitEffects: false });
  PM.emitCombatHitResolved({ attacker: f.p, target: jad, hit });
  tick(f, 1);
  const healers = alive(f, N.YT_HURKOT);
  assert.equal(healers.length, 4, "control: 4 healers on a hit under 150");
  for (const other of healers.slice(2)) other.setHitpoints(0);
  tick(f, 1);
  const [healer, patient] = healers;
  const at = jad.getLocation();
  put(healer, at.getX() - 1, at.getY());
  put(patient, at.getX() - 1, at.getY() + 1);
  put(f.p, at.getX() - 2, at.getY()); // beside the healer: its attack turn
  // Both fighting the player: the healer under half health beside it takes its heal turn, Jad as near.
  for (const npc of [healer, patient]) {
    npc.setAttribute("tzhaar:healer-last-hit", core.World.getProcessCycle());
    npc.getCombat().attack(f.p);
  }
  patient.getCombat().setAttackDelay(20); // its own turn would heal itself (next test)
  const max = patient.getDefinition().getHitpoints();
  patient.setHitpoints(Math.floor(max / 2) - 5);
  const before = patient.getHitpoints();
  const anims = [];
  const perform = healer.performAnimation.bind(healer);
  healer.performAnimation = (animation) => { anims.push(animation?.getId?.()); return perform(animation); };
  const jadBefore = jad.getHitpoints(); // a healer spawns beside him (rotation 0: Jad north-west) and may have healed him
  for (let i = 0; i < 6 && patient.getHitpoints() === before; i++) tick(f, 1);
  assert.equal(patient.getHitpoints(), before + 5, "the healer beside it healed it by 5");
  assert.ok(anims.includes(2639), "with the heal animation");
  assert.equal(jad.getHitpoints(), jadBefore, "and Jad was not healed");
  assert.equal(healer.getCombat().getTarget(), f.p, "still after the player");
});

// Recorded: 21 heals of another healer, 15 from 1 tile, 5 from 2 (911524 t5931, 5943, 5955, 5972, 5984) and 1 from 3
// (83 t8817), none passing over one that near. The end at 3 is ours.
test("a healer fighting the player heals another healer from up to 3 tiles, and from 4 heals Jad", (t) => {
  for (const tiles of [2, 3, 4]) {
    const { f, jad, healer } = jadWithOneHealer(t, 60);
    const at = jad.getLocation();
    const [x, y] = [at.getX() - 1, at.getY()];
    const patient = core.NPC.create(core.NpcIdentifiers.YT_HURKOT, new core.Location(x, y + tiles, 0));
    f.p.getPrivateArea().add(patient);
    core.World.getNpcs().add(patient);
    put(healer, x, y);
    put(f.p, x - 1, y);
    for (const npc of [healer, patient]) {
      npc.setFlag("combat:no-regen");
      npc.getMovementQueue().setBlockMovement(true);
    }
    patient.setHitpoints(10);
    const jadBefore = jad.getHitpoints();
    healer.setAttribute("tzhaar:healer-last-hit", core.World.getProcessCycle());
    healer.getCombat().attack(f.p);
    for (let i = 0; i < 6 && patient.getHitpoints() === 10 && jad.getHitpoints() === jadBefore; i++) tick(f, 1);
    assert.deepEqual([patient.getHitpoints() - 10, jad.getHitpoints() - jadBefore], tiles <= 3 ? [5, 0] : [0, 5], `${tiles} tiles off`);
  }
});

// Every visible heal of a healer fighting the player came with the player beside it on its turn (their tile at the end
// of the tick before): 83 in the ninth live run, the first run's two (ticks 3133 and 3143), captures 83 (t8787) and
// 3276 (t18883). The heal is an attack's, so out of reach it heals no one, itself included.
test("a healer fighting the player out of their reach does not heal itself either", (t) => {
  const { f, jad, healer } = jadWithOneHealer(t, 60);
  const at = jad.getLocation();
  put(f.p, at.getX() - 9, at.getY()); // 8 tiles from the healer: out of its melee reach, within its 10
  healer.setFlag("combat:no-regen");
  healer.getCombat().attack(f.p);
  healer.setHitpoints(3);
  const turns = [];
  const perform = healer.performAnimation.bind(healer);
  healer.performAnimation = (animation) => {
    const id = animation?.getId?.();
    if (id > 0) turns.push(id === 2639 ? "heal" : "attack");
    return perform(animation);
  };
  const held = healer.getLocation();
  for (let i = 0; i < 12; i++) {
    healer.setAttribute("tzhaar:healer-last-hit", core.World.getProcessCycle());
    put(healer, held.getX(), held.getY()); // held out of reach
    tick(f, 1);
  }
  assert.ok(healer.calculateDistance(f.p) > 1, "control: held out of reach");
  assert.equal(healer.getHitpoints(), 3, "out of the player's reach, it does not heal itself");
  assert.ok(!turns.includes("heal"), `no heal animation either: ${turns}`);
  put(f.p, healer.getLocation().getX() - 1, healer.getLocation().getY());
  for (let i = 0; i < 6 && healer.getHitpoints() === 3; i++) tick(f, 1);
  assert.equal(healer.getHitpoints(), 8, "in reach of the player, it heals itself by 5");
  assert.ok(turns.includes("heal"), `with the heal animation: ${turns}`);
});

// #7517 review (Wiki: "heal themselves or adjacent Yt-HurKot"; recordings 83 t8787, 3276 t18883 and a public run where
// fighting healers attacked at least twice between heals).
test("a healer fighting the player heals itself under half health, then attacks twice before healing again", (t) => {
  const f = resume(t, 63);
  f.p.setAutoRetaliate(false);
  const { NpcIdentifiers: N } = core;
  waitForWave(f, N.TZTOK_JAD);
  const [jad] = alive(f, N.TZTOK_JAD);
  jad.setFlag("combat:no-regen");
  jad.setHitpoints(100);
  const method = new (class extends core.CombatMethod {
    type() { return core.CombatType.RANGED; }
  })();
  const hit = new core.PendingHit(f.p, jad, method, { delay: 0, damage: 0, rollAccuracy: false, experience: false, handleAfterHitEffects: false });
  PM.emitCombatHitResolved({ attacker: f.p, target: jad, hit });
  tick(f, 1);
  const healers = alive(f, N.YT_HURKOT);
  assert.equal(healers.length, 4, "control: 4 healers on a hit under 150");
  for (const other of healers.slice(1)) other.setHitpoints(0);
  tick(f, 1);
  const [healer] = healers;
  const at = f.p.getLocation();
  put(healer, at.getX() - 1, at.getY());
  healer.setFlag("combat:no-regen");
  healer.setAttribute("tzhaar:healer-last-hit", core.World.getProcessCycle());
  healer.getCombat().attack(f.p);
  healer.setHitpoints(3);
  const turns = [];
  const perform = healer.performAnimation.bind(healer);
  healer.performAnimation = (animation) => {
    const id = animation?.getId?.();
    if (id > 0) turns.push(id === 2639 ? "heal" : "attack");
    return perform(animation);
  };
  // A healer's spawn can sit beside Jad (a fixed tile), and one left beside him heals him silently on its
  // 4-tick turn — so Jad's hitpoints are read here, not assumed from the set-up.
  const jadBefore = jad.getHitpoints();
  for (let i = 0; i < 44; i++) {
    healer.setAttribute("tzhaar:healer-last-hit", core.World.getProcessCycle());
    tick(f, 1);
  }
  assert.equal(turns[0], "heal", `its first turn heals itself: ${turns}`);
  assert.equal(healer.getHitpoints(), 3 + 5 * turns.filter((turn) => turn === "heal").length, "by 5 each time");
  assert.ok(turns.filter((turn) => turn === "heal").length >= 3, `heals again: ${turns}`);
  const heals = turns.flatMap((turn, i) => (turn === "heal" ? [i] : []));
  for (let i = 1; i < heals.length; i++) assert.ok(heals[i] - heals[i - 1] - 1 >= 2, `two attacks between heals: ${turns}`);
  assert.equal(jad.getHitpoints(), jadBefore, "and Jad was not healed");
});

// #7517 review, finding 1: a save inside the 7-tick held death (a restart's, the periodic one) used to keep the day's
// resurrection with 0 hitpoints. Through the real save: PlayerSave.fromPlayer, then applyToPlayer and the login.
test("a save inside the resurrection's held death loads with the stats back and the day's use kept", (t) => {
  const f = resume(t, 31);
  const answers = PM.customEventHooks.get("diary:is-complete");
  const answer = { ...answers[0], handler: (request) => { if (request.diary === "karamja") request.complete = true; } };
  answers.push(answer);
  t.after(() => answers.splice(answers.indexOf(answer), 1));
  const { Skill } = core;
  const skills = f.p.getSkillManager();
  for (const skill of [Skill.HITPOINTS, Skill.PRAYER]) skills.setLevel(skill, 90);
  skills.setCurrentLevel(Skill.PRAYER, 5, false);
  f.p.setHitpoints(0); // the engine's before-death hooks run on it
  assert.equal(f.p.getAttribute("tzhaar:fight-cave-resurrecting"), true, "control: resurrected");
  core.TaskManager.process();
  core.TaskManager.process();
  assert.equal(f.p.getHitpoints(), 0, "control: still down 2 ticks on");
  const saved = PlayerSave.fromPlayer(f.p);
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const back = new Player(new PlayerSession(channel));
  back.setIndex(next++);
  back.setUsername("caveqa" + back.getIndex());
  back.setRegistered(true);
  back.setAttribute("bot-skip-persistence", true);
  saved.applyToPlayer(back);
  t.after(() => {
    PM.emitPlayerLogout({ player: back, username: back.getUsername() });
    back.setRegistered(false);
    core.TaskManager.cancelTasks(back);
  });
  for (const hook of PM.loginHooks.filter((h) => h.pluginName === "TzhaarFightCaves")) hook.handler({ player: back, username: back.getUsername() });
  assert.equal(back.getHitpoints(), 90, "hitpoints back");
  assert.equal(back.getSkillManager().getCurrentLevel(Skill.PRAYER), 90, "prayer back");
  assert.equal(back.getAttribute("tzhaar:fight-cave-resurrected-on"), Math.floor(Date.now() / 86400000), "used today");
  // The same player logging out inside it instead: the logout hook restores before the task cancel and the save.
  PM.emitPlayerLogout({ player: f.p, username: f.p.getUsername() });
  core.TaskManager.cancelTasks(f.p);
  assert.equal(f.p.getHitpoints(), 90, "restored on logout");
  assert.equal(PlayerSave.fromPlayer(f.p).attributes?.["tzhaar:fight-cave-resurrecting"] ?? false, false);
});

// Recorded (rev 243): logged back into a run, live sent no welcome screen and the entry line came with the login. Here
// every plugin's login runs, as the server's login does, then the game frame's "player:bootstrap-complete".
test("logging back into a run skips the welcome screen and puts the entry line up after the game frame", async (t) => {
  const { encodeWidgetSetRoot } = require("../dist/net/protocol/ClientProtocol");
  const login = async (x, y, wave) => {
    const channel = {
      kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
      close() {}, onData() {}, onError() {}, onClose() {},
    };
    const session = new PlayerSession(channel);
    const p = new Player(session);
    const frames = [];
    const send = session.sendClientPacket.bind(session);
    session.sendClientPacket = (frame) => { frames.push(Buffer.from(frame)); return send(frame); };
    p.setIndex(next++);
    p.setUsername("caveqa" + p.getIndex());
    p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
    p.setRegistered(true);
    p.setAttribute("bot-skip-persistence", true);
    p.setLocation(new core.Location(x, y, 0));
    if (wave) p.setAttribute(ATTR_WAVE, wave);
    t.after(() => {
      PM.emitPlayerLogout({ player: p, username: p.getUsername() });
      p.setRegistered(false);
      core.TaskManager.cancelTasks(p);
    });
    PM.emitPlayerLogin({ player: p, username: p.getUsername(), isNewAccount: false });
    const before = p.getDialogueManager().isActive();
    PM.emitCustomEvent("player:bootstrap-complete", { player: p, username: p.getUsername() });
    await new Promise((resolve) => setImmediate(resolve));
    const welcome = frames.some((frame) => frame.equals(encodeWidgetSetRoot(378)));
    return { p, before, welcome };
  };
  const control = await login(2438, 5168, 0);
  assert.equal(control.welcome, true, "control: outside the cave the welcome screen opens");
  const back = await login(2400, 5088, 2);
  assert.equal(back.welcome, false, "no welcome screen");
  assert.equal(back.before, false, "no line before the game frame");
  assert.equal(back.p.getDialogueManager().isActive(), true, "the entry line is up");
  assert.equal(back.p.getAttribute(ATTR_WAVE), 2, "on the saved wave");
});

// #7517 follow-up: Jad's Slayer credit comes with his kill count line, as his death animation starts (recorded, rev
// 243, tick 3187: the task's count, the 25k line and the experience), not from his death event 6 ticks on. His drops
// and pet roll stay on the death event: a win saved before it (a restart) loads back in the cave and his death runs
// again, killed by the player, with no second credit and the on-task pet chance kept; one saved after it is paid at
// login (tzhaar-fight-cave.test.cjs). Every plugin's login runs, as the server's login does.
test("a Jad task: credited as his death animation starts; a win saved before his death event reruns it at login for the pet roll", (t) => {
  const State = require("../plugins/skills/slayer/State.Slayer");
  const f = resume(t, 63);
  State.update(f.p, { slayer_master: 5 }, { slayer_target: 97, slayer_count: 1, slayer_count_original: 1 });
  // Seen: which players Jad's drops were rolled for (and whether the pet was doubled), and the task's end.
  const seen = [];
  const listen = (name, what = (event) => [name, event.player, event.npcId]) => {
    const handlers = PM.customEventHooks.get(name);
    const hook = { ...handlers[0], handler: (event) => seen.push(what(event)) };
    handlers.push(hook);
    t.after(() => handlers.splice(handlers.indexOf(hook), 1));
  };
  listen("npc-drops:roll");
  listen("slayer:task-completed");
  listen("npc-drops:tertiary-chance", (event) => ["pet", event.player, event.rules.some((rule) => rule.multiplier === 2)]);
  const first = [];
  const sender = f.p.getPacketSender();
  const sendFirst = sender.sendMessage.bind(sender);
  sender.sendMessage = (text, ...rest) => { first.push(String(text)); return sendFirst(text, ...rest); };
  waitForWave(f, core.NpcIdentifiers.TZTOK_JAD);
  const [jad] = alive(f, core.NpcIdentifiers.TZTOK_JAD);
  jad.getCombat().addDamage(f.p, 250);
  jad.setHitpoints(0);
  tick(f, 1);
  assert.equal(State.varp(f.p, "slayer_count"), 1, "not credited on the killing hit");
  for (let i = 0; i < 5 && f.p.getAttribute("tzhaar:fight-cave-won") !== "credited"; i++) tick(f, 1);
  assert.equal(f.p.getAttribute("tzhaar:fight-cave-won"), "credited", "control: won, his death animation started");
  assert.equal(State.varp(f.p, "slayer_count"), 0, "the task done with his death animation");
  assert.equal(seen.filter(([name, who]) => name === "slayer:task-completed" && who === f.p).length, 1, "completed");
  assert.equal(f.p.getSkillManager().getExperience(core.Skill.SLAYER), 25250, "the Wiki's Slayer XP");
  const extra = first.indexOf("You are granted an extra reward of 25k Slayer XP for slaying TzTok-Jad.");
  const line = first.findIndex((m) => m.startsWith("Your TzTok-Jad kill count is"));
  assert.ok(extra >= 0 && line > extra, `the 25k line, then the kill count line, as recorded: ${first}`);
  const done = () => first.some((m) => m.includes("You have completed your task!"));
  assert.equal(done(), false, "the task's end told a tick later (recorded, tick 3188)");
  tick(f, 1);
  assert.equal(done(), true, "then");
  assert.equal(f.p.getAttribute("tzhaar:fight-cave-won"), "credited", "control: his death event still to come");
  const saved = PlayerSave.fromPlayer(f.p);
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const back = new Player(new PlayerSession(channel));
  back.setIndex(next++);
  back.setUsername("caveqa" + back.getIndex());
  back.setLongUsername(core.Misc.stringToLongBigInt(back.getUsername()));
  back.setRegistered(true);
  back.setAttribute("bot-skip-persistence", true);
  saved.applyToPlayer(back);
  const messages = [];
  const send = back.getPacketSender().sendMessage.bind(back.getPacketSender());
  back.getPacketSender().sendMessage = (text, ...rest) => { messages.push(String(text)); return send(text, ...rest); };
  t.after(() => {
    PM.emitPlayerLogout({ player: back, username: back.getUsername() });
    back.setRegistered(false);
    core.TaskManager.cancelTasks(back);
  });
  // The first player is gone: the restart.
  PM.emitPlayerLogout({ player: f.p, username: f.p.getUsername() });
  f.p.setRegistered(false);
  PM.emitPlayerLogin({ player: back, username: back.getUsername(), isNewAccount: false });
  PM.emitCustomEvent("player:bootstrap-complete", { player: back, username: back.getUsername() });
  assert.equal(State.varp(back, "slayer_count"), 0, "control: the task's end loaded");
  const g = { p: back, c: new ClientConnection(channel) };
  g.c.player = back;
  // The world loop's removal of a body that is gone, which tick() leaves out.
  const removeGone = () => { for (const npc of core.World.getRemoveNPCQueue().splice(0)) core.World.getNpcs().remove(npc); };
  for (let i = 0; i < 20 && back.getAttribute(ATTR_WAVE) != null; i++) { tick(g, 1); removeGone(); }
  assert.equal(back.getAttribute(ATTR_WAVE), null, "the run paid");
  assert.ok(back.getInventory().contains(core.ItemIdentifiers.FIRE_CAPE), "the Fire cape");
  assert.equal(seen.filter(([name]) => name === "slayer:task-completed").length, 1, "completed once");
  assert.equal(back.getSkillManager().getExperience(core.Skill.SLAYER), 25250, "no second credit");
  assert.ok(!messages.some((m) => m.includes("You no longer have a slayer task")), `not cleared as left: ${messages}`);
  assert.ok(!messages.some((m) => m.includes("25k Slayer XP")), "nor its line");
  const rolls = seen.filter(([name, who, id]) => name === "npc-drops:roll" && who === back && id === core.NpcIdentifiers.TZTOK_JAD);
  assert.equal(rolls.length, 1, "Jad's drops (the pet) rolled once");
  const pets = seen.filter(([name, who]) => name === "pet" && who === back).map(([, , doubled]) => doubled);
  assert.deepEqual(pets, [true], "the pet rolled at the on-task chance, the task done before the save");
  assert.equal(back.getAttribute("tzhaar:fight-cave-won"), false);
});

// #7538 review: a save from before the early credit (#7517), in Jad's death animation, had his kill counted on the
// killing hit and his Slayer credit still to come from his death event. Loaded here, he falls again and the credit
// comes with that death animation, the kill not counted again, and his death event gives no second one.
test("an older save in Jad's death animation, kill counted but not credited, gets the credit once when he falls again", (t) => {
  const State = require("../plugins/skills/slayer/State.Slayer");
  const f = resume(t, 63, { "tzhaar:fight-cave-won": "dying" });
  State.update(f.p, { slayer_master: 5 }, { slayer_target: 97, slayer_count: 1, slayer_count_original: 1 });
  const seen = [];
  const listen = (name, what) => {
    const handlers = PM.customEventHooks.get(name);
    const hook = { ...handlers[0], handler: (event) => seen.push(what(event)) };
    handlers.push(hook);
    t.after(() => handlers.splice(handlers.indexOf(hook), 1));
  };
  listen("slayer:task-completed", (event) => ["completed", event.player]);
  listen("npc-drops:tertiary-chance", (event) => ["pet", event.player, event.rules.some((rule) => rule.multiplier === 2)]);
  const messages = [];
  const sender = f.p.getPacketSender();
  const send = sender.sendMessage.bind(sender);
  sender.sendMessage = (text, ...rest) => { messages.push(String(text)); return send(text, ...rest); };
  const removeGone = () => { for (const npc of core.World.getRemoveNPCQueue().splice(0)) core.World.getNpcs().remove(npc); };
  for (let i = 0; i < 5 && f.p.getAttribute("tzhaar:fight-cave-won") === "dying"; i++) tick(f, 1);
  assert.equal(f.p.getAttribute("tzhaar:fight-cave-won"), "credited", "credited as his death animation starts");
  assert.equal(State.varp(f.p, "slayer_count"), 0, "the task's count");
  assert.equal(f.p.getSkillManager().getExperience(core.Skill.SLAYER), 25250, "the Wiki's Slayer XP");
  assert.ok(messages.includes("You are granted an extra reward of 25k Slayer XP for slaying TzTok-Jad."), `${messages}`);
  assert.ok(!messages.some((m) => m.startsWith("Your TzTok-Jad kill count is")), "the kill already counted");
  for (let i = 0; i < 20 && f.p.getAttribute(ATTR_WAVE) != null; i++) { tick(f, 1); removeGone(); }
  assert.equal(f.p.getAttribute(ATTR_WAVE), null, "the run paid");
  assert.ok(f.p.getInventory().contains(core.ItemIdentifiers.FIRE_CAPE), "the Fire cape");
  assert.equal(f.p.getSkillManager().getExperience(core.Skill.SLAYER), 25250, "no second credit from his death event");
  assert.equal(seen.filter(([name, who]) => name === "completed" && who === f.p).length, 1, "completed once");
  assert.equal(messages.filter((m) => m.includes("25k Slayer XP")).length, 1, "its line once");
  assert.deepEqual(seen.filter(([name, who]) => name === "pet" && who === f.p).map(([, , doubled]) => doubled), [true],
    "the pet at the on-task chance");
});

// #7517 follow-up: a win keeps a Jad task. His death event credits the kill and a task of 2 or 3 Jads (Wiki: TzTok-Jad,
// Slayer, with the Master and Grandmaster Combat Achievements) keeps the rest; leaving a run unwon still clears it.
test("a task of 2 Jads keeps the second after a win, and is cleared by leaving a run unwon", (t) => {
  const State = require("../plugins/skills/slayer/State.Slayer");
  const f = resume(t, 63);
  State.update(f.p, { slayer_master: 5 }, { slayer_target: 97, slayer_count: 2, slayer_count_original: 2 });
  const messages = [];
  const sender = f.p.getPacketSender();
  const send = sender.sendMessage.bind(sender);
  sender.sendMessage = (text, ...rest) => { messages.push(String(text)); return send(text, ...rest); };
  waitForWave(f, core.NpcIdentifiers.TZTOK_JAD);
  const [jad] = alive(f, core.NpcIdentifiers.TZTOK_JAD);
  jad.getCombat().addDamage(f.p, 250);
  jad.setHitpoints(0);
  const removeGone = () => { for (const npc of core.World.getRemoveNPCQueue().splice(0)) core.World.getNpcs().remove(npc); };
  for (let i = 0; i < 20 && f.p.getAttribute(ATTR_WAVE) != null; i++) { tick(f, 1); removeGone(); }
  assert.ok(f.p.getInventory().contains(core.ItemIdentifiers.FIRE_CAPE), "control: the win paid");
  tick(f, 2);
  assert.equal(State.varp(f.p, "slayer_target"), 97, "still a Jad task");
  assert.equal(State.varp(f.p, "slayer_count"), 1, "one Jad left");
  assert.equal(f.p.getSkillManager().getExperience(core.Skill.SLAYER), 25250, "the kill's Slayer XP");
  assert.ok(!messages.some((m) => m.includes("You no longer have a slayer task")), `not cleared: ${messages}`);
  // The next run, left on wave 1: the rest of the task goes.
  const click = (id, type) => PM.objectHooksById.get(`${id}:${type}`).at(-1).handler({ player: f.p, objectId: id, clickType: type });
  click(core.ObjectIdentifiers.CAVE_ENTRANCE_44, 1);
  tick(f, 1);
  assert.equal(f.p.getAttribute(ATTR_WAVE), 1, "control: in a new run");
  click(core.ObjectIdentifiers.CAVE_ENTRANCE_45, 1);
  assert.equal(f.p.getAttribute(ATTR_WAVE), null, "control: left it");
  assert.equal(State.varp(f.p, "slayer_count"), 0, "cleared by leaving unwon");
  assert.ok(messages.some((m) => m.includes("You no longer have a slayer task as you left the fight cave")));
});

// The stationary recording puts graphic 453 three ticks into Jad's death animation.
// Movement delays the shared animation, so it must delay the same owner effect too.
// This is a native relative-timing regression, not a moving-Jad retail capture.
test("Jad's death graphic follows the real animation wait, with one win after removal", (t) => {
  const observations = [];
  for (const moving of [false, true]) {
    const f = resume(t, 63);
    waitForWave(f, core.NpcIdentifiers.TZTOK_JAD);
    const [jad] = alive(f, core.NpcIdentifiers.TZTOK_JAD);
    put(jad, 2400, 5088);
    jad.setFlag("combat:no-regen");
    jad.getCombat().reset();
    jad.getMovementQueue().setBlockMovement(true);
    tick(f, 4); // no recent step for the stationary control
    jad.getMovementQueue().reset().setBlockMovement(false);
    if (moving) jad.getMovementQueue().addSteps(jad.getLocation().transform(1, 0));
    const seen = { moving, animation: null, killLine: null, graphics: [], deathEvent: null, removed: null, paid: null };
    const start = core.World.processCycle;
    const animation = jad.performAnimation.bind(jad);
    jad.performAnimation = (a) => {
      if (a.getId() === jad.getCurrentDefinition().getDeathAnim() && seen.animation === null) {
        seen.animation = core.World.processCycle - start;
      }
      return animation(a);
    };
    const sender = f.p.getPacketSender();
    const graphic = sender.sendGlobalGraphic.bind(sender);
    sender.sendGlobalGraphic = (g, at) => {
      if (g.getId() === 453) seen.graphics.push(core.World.processCycle - start);
      return graphic(g, at);
    };
    const message = sender.sendMessage.bind(sender);
    sender.sendMessage = (text, ...rest) => {
      if (String(text).startsWith("Your TzTok-Jad kill count is") && seen.killLine === null) {
        seen.killLine = core.World.processCycle - start;
      }
      return message(text, ...rest);
    };
    jad.getCombat().addDamage(f.p, jad.getHitpoints());
    jad.setHitpoints(0);
    jad.process(); // actual movement step, dying hook and NPCDeathTask submission
    f.p.getPrivateArea().process(f.p); // the cave observes the hit on this same turn
    for (let i = 0; i < 16; i++) {
      tick(f, 1);
      if (f.p.getAttribute("tzhaar:fight-cave-won") === "dead" && seen.deathEvent === null) {
        seen.deathEvent = core.World.processCycle - start;
      }
      for (const npc of core.World.getRemoveNPCQueue().splice(0)) {
        if (npc === jad) seen.removed = core.World.processCycle - start;
        core.World.getNpcs().remove(npc);
      }
      if (f.p.getInventory().contains(core.ItemIdentifiers.FIRE_CAPE) && seen.paid === null) {
        seen.paid = core.World.processCycle - start;
      }
    }
    assert.equal(jad.getMovementQueue().getLastMoveCycle() - start, moving ? 0 : -4,
      "control: actual step on killing turn, or four ticks stationary");
    assert.equal(seen.animation, moving ? 3 : 1);
    assert.equal(seen.killLine, seen.animation, "the kill line with his death animation (recorded, 13 kills)");
    assert.deepEqual(seen.graphics, [seen.animation + 3], "one graphic three ticks into animation");
    assert.equal(seen.deathEvent, seen.animation + jad.getCurrentDefinition().getDeathTicks());
    assert.equal(seen.removed, seen.deathEvent);
    assert.ok(seen.paid >= seen.removed + 3, "win waits for removal and exit delay");
    assert.equal(f.p.getInventory().getAmount(core.ItemIdentifiers.FIRE_CAPE), 1);
    observations.push(seen);
  }
  console.log("JAD_RELATIVE_DEATH=" + JSON.stringify(observations));
});

// #7974: on a TzTok-Jad task the whole run is on task (Wiki, Slayer task/TzHaar: 11,760 Slayer XP from the waves and
// healers; rsprox 83 gives each its hitpoints), and leaving it any way but the win ends the task, a teleport included.
test("a TzTok-Jad task: a wave monster gives its hitpoints in Slayer XP and takes no kill off; being moved out (::tele) ends the task", (t) => {
  const State = require("../plugins/skills/slayer/State.Slayer");
  const f = resume(t, 1);
  State.update(f.p, { slayer_master: 5 }, { slayer_target: 97, slayer_count: 1, slayer_count_original: 1 });
  const messages = [];
  const sender = f.p.getPacketSender();
  const send = sender.sendMessage.bind(sender);
  sender.sendMessage = (text, ...rest) => { messages.push(String(text)); return send(text, ...rest); };
  const living = () => inCave(f).filter((npc) => npc.getHitpoints() > 0);
  for (let i = 0; i < 15 && living().length === 0; i++) tick(f, 1);
  const [monster] = living();
  assert.ok(monster, "control: wave 1 came");
  const hitpoints = monster.getDefinition().getHitpoints();
  const slayerXp = () => f.p.getSkillManager().getExperience(core.Skill.SLAYER);
  monster.getCombat().addDamage(f.p, hitpoints);
  monster.setHitpoints(0);
  const removeGone = () => { for (const npc of core.World.getRemoveNPCQueue().splice(0)) core.World.getNpcs().remove(npc); };
  for (let i = 0; i < 10 && slayerXp() === 0; i++) { tick(f, 1); removeGone(); }
  assert.equal(slayerXp(), hitpoints, `the ${monster.getDefinition().getName()}'s hitpoints in Slayer XP`);
  assert.equal(State.varp(f.p, "slayer_count"), 1, "no kill taken off");
  assert.ok(!messages.some((m) => m.includes("You no longer have a slayer task")), "control: the task stands");
  f.p.moveTo(new core.Location(2438, 5168, 0)); // out of the cave, as ::tele puts them
  tick(f, 1);
  assert.equal(f.p.getAttribute(ATTR_WAVE), null, "control: the run is over");
  assert.equal(State.varp(f.p, "slayer_count"), 0, "the task goes");
  assert.ok(messages.includes("You no longer have a slayer task as you left the fight cave."), messages.join(" | "));
});
