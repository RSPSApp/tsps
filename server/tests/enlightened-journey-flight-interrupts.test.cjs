// Run after `yarn build`: node --test tests/enlightened-journey-flight-interrupts.test.cjs
//
// Every balloon flight, broken off on each tick: a real death, a teleport, a move by something else, a logout, and the
// clicks that must do nothing. The quest's flight and, after it, each one that opens a route.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const { h, Controls, LUMBRIDGE, FADE, RUN_VARP, INTERRUPTIONS, at, mounted, lastVarbit, musicHeld, each, left, logout, clean, equip, state, send, clicks, clicksDoNothing } = require("./helpers/enlightened-journey-interrupts.cjs");
const Common = require("../plugins/world/balloontransport/Common.BalloonTransport");
const Travel = require("../plugins/world/balloontransport/Travel.BalloonTransport");

const BESIDE = [2809, 3355, 0];
/** Past Death's tutorial, which takes a first death's respawn. */
const ONBOARDED = { "account:onboarded": true };
const PICCARD = 2868, ZEP_QUEST = 2866;
const BAILED = "You bail, but land safely on Entrana.";
const BUTTONS = { S: "zep_btn_sandbags", L: "zep_btn_logs", R: "zep_btn_relax", N: "zep_btn_tug", E: "zep_btn_tug_emerg" };
/** The recorded flights (docs/quests/enlightened-journey/README.md). */
const FLIGHTS = {
  taverley: "S1 L1 R9 E1 R2 N1 R5 L1 R1 L1 R10 L1 R12 E1 N1 R3 L1 R4 N1",
  gnome: "R7 N1 R12 L1 N1 L1 N1 L1 R2 L1 N1 R2 S1 R2 E1 R1 N1 R2 L3 R2 N1 L1 R5 E1 R1 E1 N1 R2",
  craft: "R3 L2 R2 E1 R4 L1 E1 R2 N1 R1 L1 R2 N1 R1 L1 R4 N1 R3 L1 R8 S1 R6 E1 R3 N1 R3 N1",
  castle: "S2 L1 R5 E1 L1 R3 E1 R1 L2 R3 L1 R1 E1 N1 R8 S1 R2 E1 L1 N1 R1 L1 R1 N1 R4 L1 E1 R4 S1 E1 R2 N1",
  varrock: "L4 R2 N3 R2 N1 L1 R2 N1 L2 R8 L2 R1 E2 R3 S1 R7 S1 R1 N2 S1 R1 N2 S1 R1 E1 R2 E1 N1",
};
const LOGS = { taverley: "LOGS", gnome: "MAGIC_LOGS", craft: "OAK_LOGS", castle: "YEW_LOGS", varrock: "WILLOW_LOGS" };
/** The first screen of the flight, then straight down: the crash past Entrana. */
const CRASH = "S1 L1 R9 E1 R2 N1 R5 E5";
let I, FIREMAKING;

before(async () => {
  h.key = "enlightened_journey";
  await h.setup([[2808, 3355], [2938, 3421], [2925, 3303], [3298, 3482], [2461, 3108], [2478, 3459], LUMBRIDGE, [1800, 4893], [2920, 3303]], { definitions: true });
  I = h.core.ItemIdentifiers;
  FIREMAKING = h.core.Skill.FIREMAKING;
});
after(h.teardown);

/** At the controls to `key`: the quest's flight, or after the quest one that opens a route. */
function takeOff(t, key, prepare = () => {}) {
  const quest = key === "taverley";
  const f = h.actor(t, { at: BESIDE, done: [], stage: quest ? 90 : 200, items: Array(10).fill(I[LOGS[key]]), attributes: ONBOARDED });
  const skills = f.player.getSkillManager();
  skills.setMaxLevels(FIREMAKING, 80, false).setCurrentLevel(FIREMAKING, 80, false).setExperience(FIREMAKING, 2_000_000);
  prepare(f);
  h.ticks(f, 2);
  const station = Common.data.stations.find((entry) => entry.key === key);
  f.station = station;
  f.xp = skills.getExperience(FIREMAKING);
  assert.equal(Controls.takeOff(f.player, station, station.unlockLogs ?? 10, "inventory", { opensRoute: !quest }), true, key);
  return f;
}

async function click(f, name) {
  const widgetId = h.core.CacheDefinitions.getComponentId(`zep_interface_side:${name}`);
  await f.connection.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, buttonNum: 1 }]);
}

/** Flies `moves`, one a tick; returns on the tick the controls close. */
async function fly(f, moves) {
  for (const step of moves.split(" ")) {
    for (let i = 0; i < Number(step.slice(1)); i++) {
      await click(f, BUTTONS[step[0]]);
      if (!mounted(f, h.core.CacheDefinitions.getInterfaceId("zep_interface"))) return f;
      // Only the balloon moves: the world's tick without the rest of the player's part.
      f.tick++;
      h.core.World.processCycle++;
      h.core.TaskManager.process();
      f.connection.processTurnPackets();
    }
  }
  return f;
}

/** Whether what a landing gives is all there, once, or none of it. */
function advanced(f, key, given, what) {
  const route = f.station.bit & (Number(f.player.getAttribute(Common.ROUTES_ATTRIBUTE)) || 0);
  const xp = f.player.getSkillManager().getExperience(FIREMAKING) - f.xp;
  if (key === "taverley") {
    assert.equal(h.stage(f), given ? 100 : 90, what);
    assert.equal(lastVarbit(f, ZEP_QUEST), given ? 100 : 90, what);
    assert.equal(lastVarbit(f, PICCARD) ?? 0, given ? 1 : 0, what);
    assert.equal(route, 0, what);
    assert.equal(xp, 0, what);
  } else {
    assert.equal(route !== 0, given, `${what}: the route`);
    assert.equal(xp, given ? Common.data.unlockXp * h.core.GameConstants.EXPERIENCE_MULTIPLIER : 0, `${what}: XP`);
    assert.equal(f.player.getSkillManager().getMaxLevel(FIREMAKING) >= 80, true, what);
  }
}

const GIVEN_AT = 1, ARRIVES_AT = 4, OVER_AT = 8;
for (const key of Object.keys(FLIGHTS)) {
  for (const [name, interrupt] of Object.entries(INTERRUPTIONS)) {
    test(`the flight to ${key}, ${name} on each tick of its landing: what it has given stays, once, and nothing else follows`, async (t) => {
      for (let ticks = 0; ticks <= OVER_AT + 1; ticks++) await each(async (t) => {
        const f = await fly(takeOff(t, key), FLIGHTS[key]);
        h.ticks(f, ticks);
        const what = `${name} at T+${ticks}`;
        assert.deepEqual(at(f), ticks >= ARRIVES_AT ? f.station.land : BESIDE.slice(0, 2), what);
        left(f, interrupt, what);
        advanced(f, key, ticks >= GIVEN_AT, what);
      });
    });
  }

  test(`the flight to ${key}, a logout on each tick of its landing: saved there with all it gives; dying or teleporting, where they are with what it had given`, async (t) => {
    for (let ticks = 0; ticks <= OVER_AT; ticks++) await each(async (t) => {
      const f = await fly(takeOff(t, key), FLIGHTS[key]);
      h.ticks(f, ticks);
      h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
      assert.deepEqual(at(f), f.station.land, `T+${ticks}`);
      advanced(f, key, true, `logout at T+${ticks}`);
      assert.equal(musicHeld(f), false);
      for (const name of ["death", "teleport"]) await each(async (t) => {
        const g = await fly(takeOff(t, key), FLIGHTS[key]);
        h.ticks(g, ticks);
        INTERRUPTIONS[name](g);
        const from = at(g);
        h.PM.emitPlayerLogout({ player: g.player, username: g.player.getUsername() });
        assert.deepEqual(at(g), from, `${name}, then a logout at T+${ticks}`);
        advanced(g, key, ticks >= GIVEN_AT, `${name}, then a logout at T+${ticks}`);
        h.ticks(g, 12);
        advanced(g, key, ticks >= GIVEN_AT, `${name}, then a logout at T+${ticks}, later`);
      });
    });
  });

  test(`the flight to ${key}: no click does a thing from take-off until the overlay closes (live: busy), then they can`, async (t) => {
    const f = takeOff(t, key, equip);
    await clicksDoNothing(f, "at the controls");
    assert.equal(mounted(f, h.core.CacheDefinitions.getInterfaceId("zep_interface")), true, "the controls stay");
    await fly(f, FLIGHTS[key]);
    for (let ticks = 0; ticks < OVER_AT; ticks++) {
      const before = at(f);
      await clicksDoNothing(f, `T+${ticks}`);
      assert.equal(h.core.TeleportHandler.checkReqs(f.player, new h.core.Location(...LUMBRIDGE, 0)), false, `T+${ticks}`);
      h.tick(f);
      assert.deepEqual(at(f), ticks + 1 >= ARRIVES_AT ? f.station.land : before, `T+${ticks + 1}`);
      if (ticks === 0) advanced(f, key, true, "shown at T+1, as recorded");
    }
    clean(f, "over");
    advanced(f, key, true, "over");
    assert.equal(f.messages.filter(({ text }) => text === Controls.data().routes[key].arrive).length, 1);
    assert.equal(h.core.TeleportHandler.checkReqs(f.player, new h.core.Location(...LUMBRIDGE, 0)), true);
  });
}

for (const [name, interrupt] of Object.entries(INTERRUPTIONS)) {
  test(`${name} at the controls: the flight is off, the logs gone, nothing opened`, async (t) => {
    for (const key of ["taverley", "craft"]) {
      for (const moves of ["R1", "R3"]) await each(async (t) => {
        const f = await fly(takeOff(t, key), moves);
        left(f, (g) => { interrupt(g); click(g, BUTTONS.R); }, `${name} after ${moves}`);
        advanced(f, key, false, name);
        assert.equal(f.player.getInventory().getAmount(I[LOGS[key]]), 0);
      });
    }
  });

  test(`${name} on each tick of a crash past Entrana and of a bail over it`, async (t) => {
    for (const [moves, last] of [[CRASH, OVER_AT + 1], ["R2", 3]]) {
      for (let ticks = 0; ticks <= last; ticks++) await each(async (t) => {
        const f = await fly(takeOff(t, "taverley"), moves);
        if (moves === "R2") await click(f, "zep_btn_close");
        h.ticks(f, ticks);
        // Auguste's words at the crash site may be up already: they stay on screen until the click that ends them.
        const line = h.shown(f);
        left(f, interrupt, `${name} ${ticks} ticks after ${moves}`, line);
        if (h.shown(f)) await h.continueLine(f);
        assert.equal(h.shown(f), null, `${name} ${ticks} ticks after ${moves}: the talk goes on`);
        advanced(f, "taverley", false, name);
      });
    }
  });
}

test("a logout at the controls, on each tick of a crash past Entrana and of a bail over it, also while dying or teleporting", async () => {
  const dying = { "a logout": () => {}, "a logout while dying": INTERRUPTIONS.death, "a logout while teleporting": INTERRUPTIONS.teleport };
  for (const [name, before] of Object.entries(dying)) for (const [moves, last] of [["R3", 0], [CRASH, OVER_AT + 1], ["R2", 3]]) {
    for (let ticks = 0; ticks <= last; ticks++) await each(async (t) => {
      const f = await fly(takeOff(t, "taverley"), moves);
      if (moves === "R2") await click(f, "zep_btn_close");
      h.ticks(f, ticks);
      const what = `${name}, ${ticks} ticks after ${moves}`, said = f.said.length;
      before(f);
      const from = at(f);
      logout(f);
      // On the way down the save is where the flight was taking them; a death or a teleport has them already.
      if (name !== "a logout" || moves === "R3") assert.deepEqual(at(f), from, what);
      else assert.deepEqual(at(f), Controls.data().crashSites[moves === "R2" ? "entrana" : Controls.data().routes.taverley.crashSites[1]].slice(0, 2), what);
      assert.equal(Controls.inFlight(f.player), false, what);
      assert.equal(musicHeld(f), false, what);
      h.ticks(f, 12);
      advanced(f, "taverley", false, what);
      assert.deepEqual(f.said.slice(said), [], what);
    });
  }
});

test("a server stop at the controls, in a crash and in a bail: set down, nothing given", async () => {
  for (const [moves, ticks] of [["R3", 0], [CRASH, 0], [CRASH, 3], ["R2", 0]]) await each(async (t) => {
    const f = await fly(takeOff(t, "taverley"), moves);
    if (moves === "R2") await click(f, "zep_btn_close");
    h.ticks(f, ticks);
    Controls.landEveryone();
    assert.equal(Controls.inFlight(f.player), false, moves);
    advanced(f, "taverley", false, moves);
  });
});

test("the clicks do nothing either on the tick a crash or a bail blacks out", async () => {
  for (const moves of [CRASH, "R2"]) await each(async (t) => {
    const f = await fly(takeOff(t, "taverley", equip), moves);
    if (moves === "R2") await click(f, "zep_btn_close");
    await clicksDoNothing(f, `after ${moves}`);
  });
});

test("a prayer, a worn item or an emote over the bail box: nothing is left up", async () => {
  for (const name of ["a prayer", "a worn item", "an emote"]) await each(async (t) => {
    const f = await fly(takeOff(t, "taverley", equip), "R2");
    await click(f, "zep_btn_close");
    h.ticks(f, 2);
    assert.equal(h.shown(f)?.text, BAILED, name);
    await send(f, clicks(f)[name]);
    h.ticks(f, 2);
    clean(f, name);
  });
});

test("the bail box closed by its continue, Escape, a walk or the run orb: the overlay goes with it", async (t) => {
  const ways = {
    continue: (f) => h.continueLine(f),
    escape: (f) => f.connection.dispatch([{ type: "interface_close" }]),
    walk: (f) => f.connection.dispatch([{ type: "move", worldX: 2809, worldY: 3354, modifierFlags: 0 }]),
    "run orb": (f) => f.connection.dispatch([{ type: "varp_transmit", varpId: RUN_VARP, value: f.player.isRunningReturn() ? 0 : 1 }]),
    "an interface removal": (f) => { f.player.getPacketSender().sendInterfaceRemoval(); },
  };
  for (const [name, close] of Object.entries(ways)) await each(async (t) => {
    const f = await fly(takeOff(t, "taverley"), "R2");
    await click(f, "zep_btn_close");
    h.ticks(f, 2);
    assert.equal(h.shown(f)?.text, BAILED, name);
    await close(f);
    h.ticks(f, 2);
    assert.equal(h.shown(f), null, name);
    clean(f, name);
  });
});

test("a level-up from the route's XP, tenths, other XP and a boost all outlast a death; the route pays once", async (t) => {
  for (const ticks of [1, 2, 3]) for (const [name, interrupt] of Object.entries(INTERRUPTIONS)) await each(async (t) => {
    const f = takeOff(t, "craft");
    const skills = f.player.getSkillManager(), raw = () => skills.getSkills().experience[FIREMAKING.getIndex()];
    const START = 1_985_967.5, OTHER = 500, BOOST = 3, gain = Common.data.unlockXp * h.core.GameConstants.EXPERIENCE_MULTIPLIER;
    skills.setMaxLevels(FIREMAKING, 79, false).setCurrentLevel(FIREMAKING, 79, false).setExperience(FIREMAKING, START);
    await fly(f, FLIGHTS.craft);
    h.tick(f);
    assert.equal(skills.getMaxLevel(FIREMAKING), 80);
    skills.addExperience(FIREMAKING, OTHER, false);
    skills.setCurrentLevel(FIREMAKING, 80 + BOOST, false);
    h.ticks(f, ticks - 1);
    const what = `${name} at T+${ticks}`;
    interrupt(f);
    h.tick(f);
    assert.deepEqual([raw(), skills.getMaxLevel(FIREMAKING)], [START + gain + OTHER, 80], what);
    if (name !== "death") assert.equal(skills.getCurrentLevel(FIREMAKING), 80 + BOOST, what); // a respawn restores levels itself
    h.ticks(f, 20);
    assert.equal(raw(), START + gain + OTHER, what);
    assert.equal(Common.opened(f.player, f.station), true, what);
    f.player.moveTo(new h.core.Location(...BESIDE));
    assert.equal(Travel.travel(f.player, Common.data.stations.find(({ key }) => key === "entrana"), f.station), false, "no log left");
    assert.equal(Controls.inFlight(f.player), false, "a route already open is not flown at the controls again");
  });
});

test("a quest flight broken off after its landing's stage: Auguste in Taverley finishes the quest, once", async () => {
  await each(async (t) => {
    const f = await fly(takeOff(t, "taverley"), FLIGHTS.taverley);
    h.tick(f);
    left(f, INTERRUPTIONS.move, "moved at T+1");
    assert.equal(h.stage(f), 100);
    f.player.moveTo(new h.core.Location(2939, 3420, 0));
    h.ticks(f, 2);
    await h.converse(f, () => h.talk(f, h.spawn(f, 4715, [2940, 3420, 0])));
    assert.equal(h.stage(f), 200);
  });
});

test("the same clicks work for a player who is free", async (t) => {
  const names = Object.keys(clicks(h.actor(t, { at: BESIDE, done: [], stage: 200, items: [I.VARROCK_TELEPORT] })));
  for (const name of names.filter((name) => name !== "Escape")) await each(async (t) => {
    const f = h.actor(t, { at: BESIDE, done: [], stage: 200, attributes: ONBOARDED });
    equip(f);
    h.ticks(f, 2);
    const before = state(f);
    await send(f, clicks(f)[name]);
    h.tick(f);
    if (name === "the quick prayers") return; // none chosen: nothing to switch on
    assert.notDeepEqual(state(f), before, name);
  });
});

test("a passenger trip begun over the bail box keeps its own fade", async (t) => {
  const f = await fly(takeOff(t, "craft"), "R2");
  await click(f, "zep_btn_close");
  h.ticks(f, 2);
  assert.equal(h.shown(f)?.text, BAILED);
  f.player.getInventory().add(new h.core.Item(I.LOGS, 1), false);
  const [entrana, taverley] = ["entrana", "taverley"].map((key) => Common.data.stations.find((entry) => entry.key === key));
  assert.equal(Travel.openMap(f.player, entrana), true);
  const [child] = [...Common.ids.buttons].find(([, station]) => station === taverley);
  await send(f, { type: "widget_action", widgetId: (Common.ids.map << 16) | child, groupId: Common.ids.map, childId: child, buttonNum: 1 });
  assert.equal(Travel.flying(f.player), true);
  for (let i = 0; i < 3; i++) {
    h.tick(f);
    assert.equal(mounted(f, FADE), true, `${i + 1} ticks on`);
  }
});

test("a server stop on the way down saves the player at the destination with what the landing gives", async (t) => {
  for (const key of ["taverley", "craft"]) for (const ticks of [0, 1, 3]) await each(async (t) => {
    const f = await fly(takeOff(t, key), FLIGHTS[key]);
    h.ticks(f, ticks);
    Controls.landEveryone();
    assert.deepEqual(at(f), f.station.land);
    advanced(f, key, true, `${key} at T+${ticks}`);
  });
});

test("a quest flight is not paid for by a player who dies or teleports on the tick it sets off", async () => {
  for (const name of ["death", "teleport"]) await each(async (t) => {
    const f = h.actor(t, { at: BESIDE, done: [], stage: 90, items: [I.TINDERBOX, ...Array(10).fill(I.LOGS)] });
    h.ticks(f, 2);
    Controls.questFlight({ player: f.player, station: "taverley", logs: 10, source: "inventory" });
    INTERRUPTIONS[name](f);
    h.tick(f);
    assert.equal(Controls.inFlight(f.player), false, name);
    assert.equal(f.player.getInventory().getAmount(I.LOGS), 10, name);
  });
});

const runner = require("../plugins/skills/agility/ObstacleRunner.Agility");

const { Server } = require("../dist/Server");
const { GameConstants } = require("../dist/game/GameConstants");

async function stopCalledOff() {
  const saves = GameConstants.PLAYER_PERSISTENCE, { refusedAtShutdown } = saves, { error } = console;
  let refused = 0;
  saves.refusedAtShutdown = () => { refused++; return Promise.reject(new Error("write failed")); };
  console.error = (...args) => { if (!String(args[0]).startsWith("[shutdown] Persistence failed")) error(...args); };
  try {
    await Server.gracefulShutdown("test");
  } finally {
    saves.refusedAtShutdown = refusedAtShutdown;
    console.error = error;
  }
  assert.deepEqual([refused, Server.isShuttingDown()], [1, false]);
}


const MAIN_TARGET = (161 << 16) | 16, SIDE_TARGET = (161 << 16) | 74, MAP_STATE = 6719;
const overlayOf = f => f.player.getPacketSender().getSubInterfaceAt(Common.OVERLAY_ATMOSPHERE_UID);

async function phaseAt(t, phase) {
  const f = takeOff(t, "gnome");
  if (phase === "unlock") await fly(f, FLIGHTS.gnome);
  if (phase === "crash") await fly(f, "R7 N1 R12 E6");
  if (phase === "bail") {
    await click(f, "zep_btn_close");
    f.connection.processTurnPackets();
  }
  assert.equal(mounted(f, FADE), phase !== "controls", phase);
  return f;
}

for (const phase of ["controls", "unlock", "crash", "bail"]) {
  test(phase + " preserves replacement camera flags", async t => {
    const f = await phaseAt(t, phase), out = f.player.getPacketSender();
    const next = out.mountSubInterface(Common.OVERLAY_ATMOSPHERE_UID, FADE, 1);
    const ids = ["fov_clamp", "draw_distance_max_override"].map(name => h.core.CacheDefinitions.getVarbitId(name));
    for (const id of ids) out.sendVarbit(id, 1);
    assert.deepEqual(ids.map(id => out.getVarbit(id)), [1, 1]);
    h.tick(f);
    assert.equal(overlayOf(f), next);
    assert.equal(Controls.inFlight(f.player), false);
    assert.deepEqual(ids.map(id => out.getVarbit(id)), [1, 1]);
  });

  test(phase + " leaves newer holds, windows, fade and minimap writes alone", async () => {
    for (const replace of ["hold", "fade", "main", "side", "prompt", "logical"]) await each(async t => {
      const f = await phaseAt(t, phase), p = f.player, out = p.getPacketSender();
      const before = at(f);
      let mount;
      if (replace === "hold") p.getMovementQueue().setBlockMovement(true);
      if (replace === "fade") mount = out.mountSubInterface(Common.OVERLAY_ATMOSPHERE_UID, FADE, 1);
      if (replace === "main") mount = out.mountSubInterface(MAIN_TARGET, 470, 0);
      if (replace === "side") mount = out.mountSubInterface(SIDE_TARGET, 471, 0);
      if (replace === "prompt") {
        p.setEnteredSyntaxAction({ execute() {} });
        out.sendEnterInputPrompt("Name?");
      }
      if (replace === "logical") { p.setInterfaceId(94); p.setInterfaceId(-1); }
      out.sendVarbit(MAP_STATE, 2);
      const writes = out.getMinimapStateWrites();
      h.ticks(f, 10);
      assert.equal(Controls.inFlight(p), false, replace);
      advanced(f, "gnome", false, replace);
      assert.deepEqual(at(f), before, replace);
      assert.equal(out.getMinimapStateWrites(), writes, replace);
      if (mount) assert.equal(out.getSubInterfaceAt(mount.targetUid), mount);
      if (replace === "hold") assert.ok(p.getMovementQueue().isMovementBlocked());
      if (replace === "prompt") assert.ok(out.hasInputPrompt());
    });
  });

  test(phase + " settles once through World.process logout", async t => {
    const f = await phaseAt(t, phase), p = f.player;
    const onLogout = t.mock.method(p, "onLogout", function () {
      assert.equal(this.isRegistered(), false);
      return Object.getPrototypeOf(this).onLogout.call(this);
    });
    const saved = [];
    t.mock.method(GameConstants.PLAYER_PERSISTENCE, "save", (player, reason) => {
      if (player === p && reason === "logout") saved.push(at(f));
    });
    p.setAttribute("bot-skip-persistence", false);
    p.requestLogout();
    h.core.World.process();
    assert.equal(onLogout.mock.callCount(), 1);
    const site = phase === "unlock" ? f.station.land : phase === "crash" ? Controls.data().crashSites.ardougne : BESIDE;
    assert.deepEqual(saved, [site.slice(0, 2)]);
    assert.ok(!Controls.inFlight(p));
    advanced(f, "gnome", phase === "unlock", phase);
  });

  test(phase + " restores tabs and clears overlays after a cancelled shutdown", async t => {
    const f = await phaseAt(t, phase);
    await stopCalledOff();
    h.ticks(f, 10);
    clean(f, phase);
    assert.ok(mounted(f, 149));
    advanced(f, "gnome", phase === "unlock", phase);
    f.player.moveTo(new h.core.Location(...BESIDE));
    h.ticks(f, 2);
    assert.ok(Travel.openMap(f.player, Common.stationAt(f.player.getLocation())));
  });
}

const BUSY = 12393;
test("unlock music passes to a replacement fade until its owner releases it", async t => {
  const f = await phaseAt(t, "unlock"), player = f.player;
  assert.equal(musicHeld(f), true);
  const next = player.getPacketSender().mountSubInterface(Common.OVERLAY_ATMOSPHERE_UID, FADE, 1);
  player.setAttribute(h.core.PlayerSession.MUSIC_HOLD_ATTRIBUTE, true);
  h.ticks(f, 10);
  assert.equal(overlayOf(f), next);
  assert.equal(Controls.inFlight(player), false);
  assert.equal(musicHeld(f), true);
  player.setAttribute(h.core.PlayerSession.MUSIC_HOLD_ATTRIBUTE, false);
  player.getPacketSender().closeSubInterfaceMount(next);
  h.tick(f);
  assert.equal(musicHeld(f), false);
});

test("unlock music releases on a replacement fade without a new hold", async t => {
  const f = await phaseAt(t, "unlock");
  const next = f.player.getPacketSender().mountSubInterface(Common.OVERLAY_ATMOSPHERE_UID, FADE, 1);
  h.tick(f);
  assert.equal(overlayOf(f), next);
  assert.equal(musicHeld(f), false);
});

test("unlock music releases on movement interruption", async t => {
  const f = await phaseAt(t, "unlock");
  f.player.getMovementQueue().setBlockMovement(true);
  h.tick(f);
  assert.equal(Controls.inFlight(f.player), false);
  assert.equal(musicHeld(f), false);
});

test("Grand Tree unlock hands busy and music back with the overlay", async t => {
  const { encodeVarbit, encodePlaySong } = require("../dist/net/protocol/ClientProtocol");
  let frames;
  // Choose the recorded member of the area playlist through the real picker.
  const tracks = h.core.Music.tracksAt(2478, 3456, 0);
  assert.ok(tracks.includes(101));
  const f = takeOff(t, "gnome", actor => {
    frames = t.mock.method(actor.player.getSession(), "sendClientPacket");
  });
  const out = f.player.getPacketSender();
  assert.equal(out.getVarbit(BUSY), 1);
  await fly(f, FLIGHTS.gnome);
  assert.equal(out.getVarbit(BUSY), 0);
  assert.equal(overlayOf(f).groupId, FADE);
  h.tick(f);
  advanced(f, "gnome", true, "unlock");
  assert.equal(out.getVarbit(BUSY), 1);
  h.ticks(f, 3);
  assert.deepEqual(at(f), f.station.land);
  const black = overlayOf(f);
  h.tick(f);
  assert.notEqual(overlayOf(f), black);
  assert.equal(musicHeld(f), true);
  h.ticks(f, 2);
  assert.equal(out.getVarbit(BUSY), 1);
  const random = t.mock.method(Math, "random", () => (tracks.indexOf(101) + 0.5) / tracks.length);
  h.tick(f);
  random.mock.restore();
  assert.equal(overlayOf(f), undefined);
  assert.equal(musicHeld(f), false);
  const packets = frames.mock.calls.map(call => call.arguments[0]);
  const busy = [0, 1].map(value => encodeVarbit(BUSY, value));
  assert.deepEqual(packets.map(packet => busy.findIndex(frame => packet.equals(frame))).filter(value => value >= 0), [1, 0, 1, 0]);
  const track = f.player.getSession().getCurrentMusicTrack();
  assert.equal(track, 101);
  assert.equal(packets.filter(packet => packet.equals(encodePlaySong(track))).length, 2);
});

for (const phase of ["controls", "unlock"]) {
  test(phase + " releases busy after each teleport without a busy write", async () => {
    for (const type of ["ANCIENT", "LUNAR", "ARCEUUS", "LEVER", "LADDER_UP", "PURO_PURO"]) await each(async t => {
      const f = await phaseAt(t, phase);
      h.tick(f);
      const out = f.player.getPacketSender();
      assert.equal(out.getVarbit(BUSY), 1, type);
      h.core.TeleportHandler.teleport(f.player, new h.core.Location(...LUMBRIDGE, 0), h.core.TeleportType[type], false);
      h.ticks(f, 16);
      assert.deepEqual(at(f), LUMBRIDGE, type);
      assert.equal(out.getVarbit(BUSY), 0, type);
      clean(f, type);
    });
  });
  test(phase + " respects another busy writer and a movement-only obstacle", async () => {
    for (const busyVarbit of [false, true]) await each(async t => {
      const f = await phaseAt(t, phase), player = f.player, out = player.getPacketSender();
      h.tick(f);
      runner.run({ player }, [{ wait: 8 }], { busyVarbit });
      const writes = out.getBusyWrites();
      h.ticks(f, 4);
      assert.ok(runner.isBusy(player));
      assert.equal(Controls.inFlight(player), false);
      assert.equal(out.getBusyWrites(), writes);
      assert.equal(out.getVarbit(BUSY), 1);
      h.ticks(f, 10);
      assert.equal(out.getVarbit(BUSY), 0);
    });
  });
}
