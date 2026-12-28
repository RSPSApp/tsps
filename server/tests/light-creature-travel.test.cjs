// Run after `yarn build`: node --test tests/light-creature-travel.test.cjs
//
// Travelling with the Chasm of Tears' light creatures during and after While Guthix Sleeps: the menu, across, and down
// into the chasm. Real plugins, Player and NPC; the events are the ones the packet listeners emit. Ticks, tiles and
// packets: rsprox 226/1696, 226/1698, 227/552, 227/1754, 227/910655 and 234/3308 (see the docs of both quests).
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { PlayerSession } = require("../dist/net/PlayerSession");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const { MODES, ownSong } = require("./helpers/own-song.cjs");

const LIGHT_CREATURE = 5435;
const LANTERN = 4702;
const MOVARIO = 13567;
const MENU = { title: "Select an option", options: ["Travel across the chasm.", "Travel into the chasm."] };
const ATTRACTED = "The light creature is attracted to your beam and comes towards you...";
const ACROSS = 1, INTO = 2;
let core;
let index = 7900;
const leagues = new WeakMap();

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
  PM.createApi("LightCreatureTravelTest").onCustomEvent("league:profile", (request) => { request.league = leagues.get(request.player) ?? request.league; });
});
after(() => PM.emitServerShutdown({}));

const quest = (key) => QuestRuntime.getRegisteredQuests().find((entry) => entry.key === key);
const at = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY(), mobile.getLocation().getZ()];
const tick = (times = 1) => { for (let i = 0; i < times; i++) core.TaskManager.process(); };
const face = (mobile) => { const to = mobile.getPositionToFace(); return to && [to.getX(), to.getY()]; };

/** Tears of Guthix is complete; `wgs` is the While Guthix Sleeps stage. `log` gets every packet call of interest. */
function player(t, name, wgs, [x, y, z = 2], { lantern = true, league = null } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(index++);
  p.setUsername(name);
  p.setRegistered(true);
  p.setLocation(new core.Location(x, y, z));
  p.needsPlacement = false;
  leagues.set(p, league);
  quest("tears_of_guthix").setStage(p, 2);
  if (wgs) quest("while_guthix_sleeps").setStage(p, wgs);
  if (lantern) p.getInventory().adds(LANTERN, 1);
  const log = [];
  const sender = p.getPacketSender();
  const spy = (on, method, format) => {
    const send = on[method].bind(on);
    on[method] = (...args) => { const entry = format(...args); if (entry) log.push(entry); return send(...args); };
  };
  spy(sender, "sendVarbit", (id, value) => [4606, 6719, 10827, 12393].includes(id) && `varbit ${id}=${value}`);
  spy(sender, "sendSong", (id, fades) => `song ${id} ${fades?.fadeOutSpeed}`);
  spy(sender, "sendSound", (id) => `sound ${id}`);
  spy(sender, "sendCameraReset", () => "camera reset");
  spy(sender, "mountSubInterface", (uid, group, type, options) => group === 174 && `fade ${options.postScripts[0].args}`);
  spy(p, "performAnimation", (animation) => `animation ${animation.getId()}`);
  spy(p, "performGraphicInSlot", (slot, graphic) => `graphic ${graphic.getId()} slot ${slot}`);
  spy(p, "sendMessage", (text) => `message ${text}`);
  t.after(() => { PM.emitPlayerLogout({ player: p, username: p.getUsername() }); p.setRegistered(false); });
  const since = () => log.splice(0);
  return { p, log, since };
}

const definition = () => core.NpcDefinition.forId(LIGHT_CREATURE);
const creature = (x, y) => new NPC(LIGHT_CREATURE, new core.Location(x, y, 2));
const event = (p, npc) => ({ player: p, npc, npcId: LIGHT_CREATURE, npcIndex: 1, definition: definition(), clickType: 1,
  location: { x: npc.getLocation().getX(), y: npc.getLocation().getY(), z: 2 }, handled: false });
const attract = (p, npc) => PM.emitNpcInteraction(event(p, npc));
const useLantern = (p, npc) => PM.emitItemOnNpc({ player: p, target: npc, npcId: LIGHT_CREATURE, targetIndex: 1,
  item: { getId: () => LANTERN }, itemId: LANTERN, slot: 0, interfaceId: 149 << 16, definition: definition(), handled: false });
const menu = (p) => core.MultiChatboxPrompt.getPending(p);
const pick = (p, option) => core.MultiChatboxPrompt.handleInterfaceActionClick({ player: p, buttonId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, slot: option });

const busy = (entries) => entries.filter((entry) => entry.startsWith("varbit 12393"));

/** Lantern on the creature, "into", and on to the tick of the last step over the drop. */
function overTheDrop(p, npc) {
  assert.equal(useLantern(p, npc), true);
  assert.equal(pick(p, INTO), true);
  for (let i = 0; i < 60 && at(p).join() !== "3224,9524,2"; i++) tick();
  assert.deepEqual(at(p), [3224, 9524, 2], "over the drop");
}

test("the lantern opens the menu at once and Attract a tick later, from both ledges", (t) => {
  for (const [name, wgs, league, tile, drift] of [
    ["ltmenu1", 780, null, [3232, 9528], [3228, 9524]], ["ltmenu2", 900, null, [3226, 9529], [3224, 9526]],
    ["ltmenu3", 0, 5, [3231, 9528], [3229, 9523]], ["ltmenu4", 0, 5, [3224, 9504], [3224, 9508]],
  ]) {
    const { p, log } = player(t, name, wgs, tile, { league });
    const npc = creature(...drift);
    const route = event(p, npc);
    PM.emitNpcRoute(route);
    assert.equal(route.range, 8, `${name}: the ledge reaches it`);
    assert.equal(route.ignoreProjectileClip, true);
    assert.equal(useLantern(p, npc), true);
    assert.deepEqual(menu(p), MENU, `${name}: on the lantern's tick`);
    p.getPacketSender().sendInterfaceRemoval();
    assert.equal(menu(p), null, "closed");
    tick(8);
    assert.deepEqual(at(p).slice(0, 2), tile, "closing it leaves them where they are");
    assert.equal(npc.isScriptedMovement(), false, "and the creature drifting");
    assert.equal(attract(p, npc), true);
    assert.equal(menu(p), null, `${name}: Attract waits a tick`);
    tick();
    assert.deepEqual(menu(p), MENU);
    assert.equal(npc.isScriptedMovement(), false, "it drifts on while the menu is up");
    assert.equal(log.some((line) => line.startsWith("message")), false, "nothing is said before a choice");
  }
});

test("without the lantern, or before While Guthix Sleeps opens the way, there is no menu", (t) => {
  const empty = player(t, "ltempty", 900, [3232, 9528], { lantern: false });
  assert.equal(attract(empty.p, creature(3228, 9524)), true);
  assert.deepEqual(empty.since(), ["message You don't have anything to attract the light creature with."]);
  tick(2);
  assert.equal(menu(empty.p), null);

  const early = player(t, "ltearly", 0, [3232, 9528]);
  assert.equal(attract(early.p, creature(3228, 9524)), false);
  tick(2);
  assert.equal(menu(early.p), null, "Tears of Guthix alone does not open it");

  const dropped = player(t, "ltdropped", 900, [3232, 9528]);
  assert.equal(useLantern(dropped.p, creature(3228, 9524)), true);
  dropped.p.getInventory().deleteNumber(LANTERN, 1);
  pick(dropped.p, INTO);
  assert.deepEqual(dropped.since(), ["message You don't have anything to attract the light creature with."], "the lantern gone while the menu is up");
});

// 227/910655 t2810-2847.
test("across from the menu: the creature sets off with the message and both turn south a tick after it arrives", (t) => {
  const { p, since } = player(t, "ltacross", 0, [3234, 9527], { league: 5 });
  const npc = creature(3231, 9524);
  useLantern(p, npc);
  pick(p, ACROSS);
  assert.deepEqual(since(), [`message ${ATTRACTED}`]);
  assert.deepEqual(at(npc), [3232, 9525, 2], "its first step on the tick of the choice");
  tick(2);
  assert.deepEqual(at(npc), [3234, 9527, 2]);
  tick();
  assert.deepEqual([face(p), face(npc)], [[3234, 9517], [3234, 9517]], "facing south");
  tick();
  assert.equal(p.getAnimation().getId(), 2046);
  for (let i = 0; i < 40 && p.getMovementQueue().isMovementBlocked(); i++) tick();
  assert.deepEqual(at(p), [3224, 9504, 2]);
  assert.equal(p.getAnimation().getId(), 2047);
});

test("into the chasm goes over the drop: one tile straight on, then diagonally until in line", (t) => {
  for (const [name, start, drift, want] of [
    ["ltpath1", [3232, 9528], [3230, 9526], ["3232,9527", "3231,9526", "3230,9525", "3229,9524", "3228,9524", "3227,9524", "3226,9524", "3225,9524", "3224,9524"]],
    ["ltpath2", [3226, 9529], [3226, 9526], ["3226,9528", "3225,9527", "3224,9526", "3224,9525", "3224,9524"]],
    ["ltpath3", [3221, 9527], [3221, 9524], ["3221,9526", "3222,9525", "3223,9524", "3224,9524"]],
    ["ltpath4", [3224, 9504], [3224, 9508], Array.from({ length: 20 }, (_, i) => `3224,${9505 + i}`)],
  ]) {
    const { p } = player(t, name, 900, start);
    const npc = creature(...drift);
    useLantern(p, npc);
    pick(p, INTO);
    for (let i = 0; i < 20 && p.getAnimation()?.getId() !== 2046; i++) tick();
    const facing = p.getForceMovement().getDirection();
    assert.equal(facing, start[1] < 9515 ? 0 : 2, `${name}: facing the way they go`);
    tick(3);
    assert.deepEqual(at(p).slice(0, 2), start, "the first step is four ticks after the float");
    const path = [];
    for (let i = 0; i < want.length; i++) { tick(); path.push(at(p).slice(0, 2).join()); }
    assert.deepEqual(path, want, name);
  }
});

// 226/1696 t423-452, 227/552 t14226-14253, 227/1754 t19423-19450, 234/3308 t458-485: L is the last step's tick.
test("the way down plays as recorded, tick for tick", (t) => {
  const { p, since } = player(t, "ltdown", 900, [3226, 9529]);
  const npc = creature(3226, 9527);
  overTheDrop(p, npc);
  assert.deepEqual(busy(since()), ["varbit 12393=1"]);
  const seen = {};
  const step = (n) => { tick(); const entries = since(); if (entries.length) seen[n] = entries; };
  step(1); step(2);
  assert.deepEqual(at(p), [3224, 9524, 2], "still over the drop as the screen goes black");
  step(3);
  assert.deepEqual(at(p), [4095, 4607, 3]);
  assert.deepEqual(face(p), [4100, 4606]);
  assert.equal(npc.isScriptedMovement(), false, "the creature drifts again");
  assert.equal(npc.getNpcTransformationId(), -1);
  assert.equal(p.getArea().canTeleport(p, 20), false, "no teleport during the fall");
  for (let n = 4; n <= 23; n++) step(n);
  assert.deepEqual(at(p), [4095, 4607, 3]);
  step(24);
  assert.deepEqual(at(p), [4075, 4601, 0], "the floor, 20 ticks into the fall");
  assert.deepEqual(face(p), [4074, 4601], "facing west");
  assert.equal(p.getAttribute("music:hold"), true, "the chasm's music waits for the screen");
  step(25); step(26);
  assert.equal(p.getAttribute("music:hold") ?? null, null);
  step(27);
  assert.equal(p.getMovementQueue().isMovementBlocked(), true);
  step(28);
  assert.equal(p.getMovementQueue().isMovementBlocked(), false, "free four ticks after landing");
  assert.equal(p.getArea().canTeleport(p, 20), null);
  assert.deepEqual(seen[1], ["fade 0,255,0,0,50"]);
  assert.deepEqual(seen[2], ["varbit 6719=2"]);
  assert.deepEqual(seen[3], ["song 147 50"]);
  assert.deepEqual(seen[4], ["varbit 4606=3", "animation 11292", "graphic 2872 slot 5"]);
  assert.deepEqual(seen[5], ["fade 0,0,0,255,50"]);
  assert.deepEqual(seen[21], ["fade 0,255,0,0,50"], "17 ticks into the fall");
  assert.deepEqual(seen[24], ["varbit 4606=0", "animation -1", "camera reset", "sound 1792"]);
  assert.deepEqual(seen[26], ["varbit 6719=0", "varbit 12393=0", "fade 0,0,0,255,50"],
    "busy goes off with the screen (227/552 t14251, 227/1754 t19448); wgs_temple_instance stays 0 after the quest (234/3308)");
  assert.deepEqual(Object.keys(seen).map(Number), [1, 2, 3, 4, 5, 21, 24, 26], "and nothing else, no line on a later descent");
  assert.equal(p.getDialogueManager().isActive(), false);
  assert.equal(quest("while_guthix_sleeps").getStage(p), 900);
});

for (const mode of MODES) {
  test(`the way down leaves the player's own song on in ${mode} mode`, (t) => {
    const { p } = player(t, `ltsong${mode}`, 900, [3226, 9529]), check = ownSong(p, mode);
    overTheDrop(p, creature(3226, 9527));
    tick(28);
    assert.deepEqual(at(p), [4075, 4601, 0]);
    check();
  });
}

// 226/1698 t6858-6905: wgs 710, 740 as they land; Movario's spell puts the fade three ticks later.
test("the quest's first descent has no menu, Movario's light spell and the player's line", (t) => {
  const { p, since } = player(t, "ltfirst", 710, [3226, 9529]);
  PM.emitPlayerLogin({ player: p, username: p.getUsername(), isNewAccount: false, profile: "main" });
  const movario = [...core.World.getNpcs()].find((npc) => npc?.getId?.() === MOVARIO && npc.getOwner?.() === p);
  assert.ok(movario, "Movario waits on the ledge");
  const casts = [];
  const perform = movario.performAnimation.bind(movario);
  movario.performAnimation = (animation) => { casts.push(animation.getId()); return perform(animation); };
  const npc = creature(3226, 9527);
  since();
  assert.equal(useLantern(p, npc), true);
  assert.equal(menu(p), null, "no menu");
  assert.equal(since()[0], `message ${ATTRACTED}`);
  for (let i = 0; i < 60 && at(p).join() !== "3224,9524,2"; i++) tick();
  since();
  tick();
  assert.deepEqual(face(movario), [3224, 9524], "he turns to them");
  assert.deepEqual([casts, since()], [[], []]);
  tick();
  assert.deepEqual([casts, since()], [[711], ["sound 128"]], "the spell a tick later");
  tick();
  assert.deepEqual(since(), []);
  tick();
  assert.deepEqual(since(), ["fade 0,255,0,0,50"], "black two ticks after the spell");
  tick(2);
  assert.deepEqual(at(p), [4095, 4607, 3]);
  assert.equal(quest("while_guthix_sleeps").getStage(p), 710, "not yet at the bottom");
  tick(21);
  assert.deepEqual(at(p), [4075, 4601, 0]);
  assert.equal(quest("while_guthix_sleeps").getStage(p), 720, "the stage as they land");
  assert.equal(p.getDialogueManager().isActive(), false);
  tick();
  since();
  tick();
  assert.deepEqual(since().filter((entry) => entry.startsWith("varbit")), ["varbit 6719=0", "varbit 12393=0", "varbit 10827=1"], "wgs_temple_instance (6902)");
  assert.equal(p.getDialogueManager().isActive(), true, "their line comes with the screen");
  tick(2);
  assert.equal(p.getMovementQueue().isMovementBlocked(), false);
});

test("before Movario agrees the creature is refused", (t) => {
  const { p, since } = player(t, "ltrefused", 700, [3226, 9529]);
  useLantern(p, creature(3226, 9527));
  assert.deepEqual(since(), ["message Speak to Movario about reaching the bottom first."]);
});

test("a logout on the way down is saved on the ledge they left, never over the drop or in the fall", (t) => {
  for (const [name, wgs, start, ticks] of [["ltout1", 900, [3226, 9529], 0], ["ltout2", 900, [3224, 9504], 1],
    ["ltout3", 720, [3224, 9504], 10], ["ltout4", 710, [3226, 9529], 10]]) {
    const { p, since } = player(t, name, wgs, start);
    const npc = creature(3224, start[1] < 9515 ? 9506 : 9527);
    if (wgs === 710) {
      useLantern(p, npc);
      for (let i = 0; i < 60 && at(p).join() !== "3224,9524,2"; i++) tick();
    } else overTheDrop(p, npc);
    tick(ticks);
    if (p.getArea()) PM.callArea(p.getArea(), "leave", p, true); // as Player.onLogout does, before the hooks
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    assert.deepEqual(at(p), [...start, 2], name);
    const sent = busy(since()); // other plugins' logout handlers send 0 as well
    assert.deepEqual([sent[0], sent.at(-1)], ["varbit 12393=1", "varbit 12393=0"], name);
    assert.equal(p.getMovementQueue().isMovementBlocked(), false);
    assert.equal(p.getAttribute("music:hold") ?? null, null);
    assert.equal(npc.isScriptedMovement(), false, `${name}: the creature is free`);
    tick(30);
    assert.deepEqual(at(p), [...start, 2], `${name}: nothing moves them after it`);
  }
});

test("a death on the way leaves the grave on the ledge they left, and the dead do not fall", (t) => {
  const { p } = player(t, "ltgrave", 900, [3226, 9529]);
  const grave = () => {
    const request = { player: p, location: p.getLocation(), tile: null };
    PM.emitCustomEvent("gravestones:grave-location", request);
    return request.tile;
  };
  const ledge = { x: 3226, y: 9529, z: 2 };
  assert.equal(grave(), null);
  overTheDrop(p, creature(3226, 9527));
  assert.deepEqual(grave(), ledge, "over the drop");
  tick(8);
  assert.deepEqual(grave(), ledge, "in the fall");
  tick(16);
  assert.deepEqual(at(p), [4075, 4601, 0]);
  assert.equal(grave(), null, "on the floor it is an ordinary grave");

  const dead = player(t, "ltdead", 900, [3226, 9529]);
  const npc = creature(3226, 9527);
  overTheDrop(dead.p, npc);
  dead.p.setHitpoints(0);
  const seen = new Set();
  for (let i = 0; i < 30; i++) { tick(); seen.add(at(dead.p).join()); }
  assert.deepEqual([...seen], ["3226,9529,2", "3222,3218,0"], "back on the ledge, then the ordinary respawn");
  assert.deepEqual(busy(dead.since()), ["varbit 12393=1", "varbit 12393=0"], "not busy without the fall");
  assert.equal(dead.p.getMovementQueue().isMovementBlocked(), false);
  assert.equal(npc.isScriptedMovement(), false);
});

test("a character saved in the fall wakes on the ledge by Movario", (t) => {
  for (const [name, wgs] of [["ltstop1", 900], ["ltstop2", 710]]) {
    const { p } = player(t, name, wgs, [4095, 4607, 3]);
    PM.emitPlayerLogin({ player: p, username: p.getUsername(), isNewAccount: false, profile: "main" });
    assert.deepEqual(at(p), [3229, 9527, 2], name);
  }
});

test("taken out of the fall, the player gets the screen, minimap, camera and movement back", (t) => {
  const { p, since } = player(t, "lttaken", 900, [3226, 9529]);
  overTheDrop(p, creature(3226, 9527));
  tick(8);
  since();
  p.moveTo(new core.Location(3222, 3218, 0));
  tick();
  const entries = since();
  for (const entry of ["varbit 12393=0", "varbit 4606=0", "varbit 6719=0", "camera reset"]) assert.ok(entries.includes(entry), entry);
  assert.equal(p.getMovementQueue().isMovementBlocked(), false);
  tick(30);
  assert.deepEqual(at(p), [3222, 3218, 0], "and stays where they were taken");
});

test("the ledge has no creature of its own: only the chasm's drifting ones", (t) => {
  const { p } = player(t, "ltledge", 900, [3229, 9527]);
  PM.emitPlayerLogin({ player: p, username: p.getUsername(), isNewAccount: false, profile: "main" });
  const own = [...core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === p && npc.getId() === LIGHT_CREATURE);
  assert.equal(own.length, 0);
});

const bottom = (p) => [...core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === p && npc.getId() === 401);
/** In the chasm without the trip, as a temple teleport or the way back from the temple arrives. */
const inChasm = (p, x = 4075, y = 4601) => PM.emitCustomEvent("wgs:enter-chasm", { player: p, tile: new core.Location(x, y, 0) });

// 226/1696 t448, 226/1698 t6900, 227/552 t14249, 227/1754 t19446, 227/910259 t5047, 227/910330 t18687.
test("six light creatures wander over the bottom, and leave with the player", (t) => {
  const { p } = player(t, "ltbottom", 900, [3226, 9529]);
  inChasm(p);
  const six = bottom(p);
  assert.equal(six.length, 6);
  assert.equal([...core.World.getNpcs()].some((npc) => npc?.getOwner?.() === p && npc.getId() === LIGHT_CREATURE), false, "none that stands still");
  let moved = 0, still = 0;
  const last = new Map(six.map((npc) => [npc, at(npc)]));
  for (let i = 0; i < 400; i++) {
    tick();
    for (const npc of six) {
      AreaManager.process(npc); // as each NPC's own tick does
      assert.equal(npc.getPrivateArea(), p.getPrivateArea(), "in the player's chasm all over the pit");
      const [x, y, z] = at(npc), [ox, oy] = last.get(npc);
      assert.ok(x >= 4068 && x <= 4090 && y >= 4595 && y <= 4611 && z === 0, `inside the pit's bounds: ${x},${y}`);
      assert.ok(Math.abs(x - ox) <= 1 && Math.abs(y - oy) <= 1, "a tile a tick");
      if (x === ox && y === oy) still++; else moved++;
      last.set(npc, [x, y, z]);
    }
  }
  assert.ok(moved > still * 0.6 && still > moved * 0.1, `it walks and rests (${moved} steps, ${still} still)`);
  p.moveTo(new core.Location(3222, 3218, 0));
  AreaManager.process(p);
  const where = six.map((npc) => at(npc).join());
  tick(30);
  assert.deepEqual(six.map((npc) => at(npc).join()), where, "they stop when the player has gone");
  assert.equal(bottom(p).length, 0, "and are taken away");
});

test("a creature at the bottom carries the player back up, reached from the edge of the pit", (t) => {
  for (const [name, wgs, use] of [["ltup1", 900, attract], ["ltup2", 900, useLantern]]) {
    const { p } = player(t, name, wgs, [3226, 9529]);
    inChasm(p);
    const npc = bottom(p)[0];
    const route = { ...event(p, npc), location: { x: npc.getLocation().getX(), y: npc.getLocation().getY(), z: 0 } };
    PM.emitNpcRoute(route);
    assert.equal(route.range, 8);
    assert.equal(route.ignoreProjectileClip, true);
    assert.equal(use(p, npc), true);
    assert.deepEqual(at(p), [3229, 9527, 2]);
    AreaManager.process(p);
    assert.equal(bottom(p).length, 0);
  }
});

// 1 in the chasm; 0 in the temple in Leagues V (227/552 t14302), 2 in the quest's (226/1698 t7301); 0 once out (t8460).
test("wgs_temple_instance follows the player a tick after each move", (t) => {
  const league = player(t, "ltinstance1", 0, [3226, 9529], { league: 5 });
  inChasm(league.p);
  league.since();
  tick();
  assert.deepEqual(league.since(), ["varbit 10827=1"]);
  PM.emitCustomEvent("wgs:enter-temple", { player: league.p });
  assert.deepEqual(league.since().filter((entry) => entry.includes("10827")), []);
  tick();
  assert.deepEqual(league.since(), ["varbit 10827=0"], "the temple everyone shares");

  const { p, since } = player(t, "ltinstance2", 760, [3226, 9529]);
  PM.emitCustomEvent("wgs:return-chasm", { player: p });
  tick();
  assert.ok(since().includes("varbit 10827=1"));
  PM.emitCustomEvent("wgs:enter-temple", { player: p });
  assert.deepEqual(at(p), [4061, 4466, 0]);
  since();
  tick();
  assert.deepEqual(since(), ["varbit 10827=2"], "the quest's own temple");
  tick(3);
  assert.deepEqual(since(), [], "once");
  p.moveTo(new core.Location(1944, 5696, 2));
  tick();
  assert.deepEqual(since(), ["varbit 10827=0"]);

  const done = player(t, "ltinstance3", 900, [3226, 9529]);
  inChasm(done.p);
  tick(2);
  assert.equal(done.since().some((entry) => entry.includes("10827")), false, "never after the quest (234/3308)");
});

test("a logout or a server stop at the bottom leaves no creature behind, and each login has its own", (t) => {
  for (const [name, wgs, want] of [["ltbye1", 900, [4075, 4601, 0]], ["ltbye2", 720, [3229, 9527, 2]]]) {
    const { p } = player(t, name, wgs, [3226, 9529]);
    if (wgs === 900) inChasm(p);
    else { overTheDrop(p, creature(3226, 9527)); tick(30); }
    assert.equal(bottom(p).length, 6);
    PM.callArea(p.getArea(), "leave", p, true);
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    assert.equal(bottom(p).length, 0);
    assert.deepEqual(at(p), want, name);
    PM.emitPlayerLogin({ player: p, username: p.getUsername(), isNewAccount: false, profile: "main" });
    assert.equal(bottom(p).length, wgs === 900 ? 6 : 0, "and the next login has its own six");
  }
  for (const [name, wgs, want, count] of [["ltstopped1", 900, [4075, 4601, 0], 6], ["ltstopped2", 720, [3229, 9527, 2], 0]]) {
    const { p } = player(t, name, wgs, [4075, 4601, 0]);
    PM.emitPlayerLogin({ player: p, username: p.getUsername(), isNewAccount: false, profile: "main" });
    assert.deepEqual(at(p), want, name);
    assert.equal(bottom(p).length, count, name);
  }
});
