// Run after `yarn build`: node --test tests/trip-fade-closes.test.cjs
//
// A trip that has faded back in closes its fade (fade_overlay, 174), as live does: over a gangplank and to and from the shipyard a
// tick later (rsprox 3455 t102-105, t310-313 and t589-592; rsprox.com d26d02cf88f94aa1a61b1f17e6565043 t1380-1383,
// 6f2d023600734880a699d8888b341693 t26010-26013 and aa14f7f9df924c9895512ea89f0d51f3 t16512-16515, normal worlds), the other trips two
// ticks later or with their message box. Left open it kept the darkness and the smoke of every area out for the rest of the session.
// Real players in a headless world (helpers/scenario.cjs); the boat trips are clicked as the client does.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { Sailing } = require("../dist/game/content/sailing/Sailing");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { PluginManager } = require("../dist/plugins/PluginManager");
const Atmosphere = require("../plugins/world/AtmosphereOverlay");

const SLOT = Atmosphere.OVERLAY_ATMOSPHERE_UID;
const FADE = 174;
const FADE_SCRIPT = 948;
const DARKNESS = [96, 97, 98];
const SMOKE = 313;
const PORT_SARIM = [3050, 3193];
const LUMBRIDGE = [3222, 3218, 0];
const SWAMP_CAVES = [3167, 9573, 0];
const SMOKE_DEVIL_DUNGEON = [2404, 9440, 0];
const TRIP = [["out", 0], ["in", 2], ["closed", 3]];
const names = { 255: "in", 0: "out" };

/** A player whose fades are logged as [what, ticks since the first], with what closes one. */
async function traveller(t, setup = {}) {
  const s = await scenario(t, { at: PORT_SARIM, skills: { sailing: 50, construction: 50 }, quests: { all: "complete" }, ...setup });
  const { player, core } = s, sender = player.getPacketSender(), log = [];
  const now = () => core.World.getProcessCycle();
  const mounted = () => sender.getSubInterfaceAt(SLOT);
  const mount = sender.mountSubInterface.bind(sender), close = sender.closeSubInterface.bind(sender);
  t.mock.method(sender, "mountSubInterface", (uid, group, type, options) => {
    const script = options?.postScripts?.[0];
    if (uid === SLOT && group === FADE && script?.scriptId === FADE_SCRIPT) {
      log.push([names[script.args[3]], now()]);
      if (log.length === 1) atBlack();
    }
    return mount(uid, group, type, options);
  });
  t.mock.method(sender, "closeSubInterface", (uid) => {
    if (uid === SLOT && mounted()?.groupId === FADE) log.push(["closed", now()]);
    return close(uid);
  });
  let atBlack = () => {};
  const f = {
    s, player, core, sender, log,
    group: () => mounted()?.groupId ?? null,
    fades: () => log.map(([what, tick]) => [what, tick - log[0][1]]),
    /** An idle headless player's area is not asked every tick, as a player's is. */
    ticks: (count) => { for (let i = 0; i < count; i++) { core.World.process(); AreaManager.process(player); } },
    go(tile) {
      core.RegionManager.loadMapFiles(tile[0], tile[1]);
      player.moveTo(new core.Location(...tile));
    },
    box: (text) => core.StatementDialogue.send(player, text),
    /** Clicks the gangplank here and waits until the trip is over; `happens` happens `after` ticks into the black. */
    async click(option, happens = () => {}, after = 0) {
      log.length = 0;
      atBlack = () => (after ? core.TaskManager.submit(new core.CountdownTask({}, after, happens)) : happens());
      const run = await s.run(async (sdk) => {
        await sdk.client.actions.interactLoc(/^Gangplank$/, option);
        await sdk.client.actions.waitForTicks(12);
      }, { until: () => (log.length > 0 && now() - log[0][1] > 5) || Boolean(player.getEnteredSyntaxAction()) });
      assert.ok(run.reached || player.isLeavingWorld(), run.why);
    },
  };
  return f;
}

async function sailor(t, setup) {
  const f = await traveller(t, setup);
  Sailing.giveBoat(f.player, "raft", "port_sarim");
  return f;
}
async function aboard(t) {
  const f = await sailor(t);
  await f.click("Board");
  assert.ok(Sailing.instanceAboard(f.player), "aboard");
  return f;
}

for (const option of ["Board", "Board-previous"]) {
  test(`${option}: out, in two ticks later, closed the tick after`, async (t) => {
    const f = await sailor(t);
    await f.click(option);
    assert.ok(Sailing.instanceAboard(f.player), "aboard");
    assert.deepEqual(f.fades(), TRIP);
    assert.equal(f.group(), null);
  });
}

for (const [how, dock] of [["at the port the boat is docked at", "port_sarim"], ["docking it", "catherby"]]) {
  test(`Disembark ${how}: the same`, async (t) => {
    const f = await aboard(t);
    Sailing.activeBoat(f.player).location = { ...Sailing.activeBoat(f.player).location, dock };
    await f.click("Disembark");
    assert.equal(Sailing.instanceAboard(f.player), undefined, "ashore");
    assert.deepEqual(f.fades(), TRIP);
    assert.equal(f.group(), null);
  });
}

test("a friend's boat, boarded and left as a guest: the same both ways", async (t) => {
  const owner = await aboard(t), f = await traveller(t);
  await f.click("Board-friend");
  f.player.getEnteredSyntaxAction().execute(owner.player.getUsername());
  f.ticks(6);
  assert.ok(Sailing.guestBoat(f.player), "aboard as a guest");
  assert.deepEqual(f.fades(), TRIP);
  await f.click("Disembark");
  assert.equal(Sailing.guestBoat(f.player), undefined, "ashore");
  assert.deepEqual(f.fades(), TRIP);
  assert.equal(f.group(), null);
});

test("refused in the dark: the fade back in closes a tick later too", async (t) => {
  const boarding = [["out", 0], ["in", 1], ["closed", 2]];
  const gone = await sailor(t);
  await gone.click("Board", () => { Sailing.activeBoat(gone.player).location = { kind: "sunk" }; });
  assert.equal(Sailing.instanceAboard(gone.player), undefined);
  assert.deepEqual(gone.fades(), boarding, "the boat has gone");
  const sailed = await aboard(t);
  await sailed.click("Disembark", () => { Sailing.instanceAboard(sailed.player).fineX += 128 * 60; });
  assert.ok(Sailing.instanceAboard(sailed.player), "still aboard");
  assert.deepEqual(sailed.fades(), boarding, "the boat has sailed off");
});

test("moved away, dead or logged out in the fade: nothing is left open and nothing throws", async (t) => {
  for (const after of [1, 2, 3]) {
    const moved = await aboard(t);
    await moved.click("Disembark", () => moved.go(LUMBRIDGE), after);
    moved.ticks(5);
    assert.equal(moved.group(), null, `moved away after ${after}`);

    const dead = await sailor(t);
    await dead.click("Board", () => { dead.player.setHitpoints(0); dead.player.appendDeath(); }, after);
    dead.ticks(12);
    assert.equal(dead.group(), null, `dead after ${after}`);

    const left = await sailor(t);
    await left.click("Board", () => left.player.requestLogout(), after);
    left.ticks(5);
  }
});

test("the next trip's fade, and whatever else has the slot by then, stays", async (t) => {
  for (const group of [FADE, DARKNESS[0]]) {
    const f = await sailor(t);
    let next;
    await f.click("Board", () => {
      next = f.sender.mountSubInterface(SLOT, group, 1, { postScripts: [{ scriptId: FADE_SCRIPT, args: [0, 255, 0, 0, 50] }] });
    }, 3);
    f.ticks(5);
    assert.ok(f.sender.getSubInterfaceAt(SLOT) === next);
  }
});

test("after a boat trip a dark cave is dark and a smoky dungeon full of smoke", async (t) => {
  const f = await aboard(t);
  await f.click("Disembark");
  f.go(SWAMP_CAVES);
  f.ticks(3);
  assert.ok(DARKNESS.includes(f.group()), `the swamp caves' darkness, not ${f.group()}`);
  f.go(LUMBRIDGE);
  f.ticks(3);
  assert.equal(f.group(), null);
  f.go(SMOKE_DEVIL_DUNGEON);
  f.ticks(3);
  assert.equal(f.group(), SMOKE);
});

const shared = (file) => require(`../plugins/${file}`);
/** The other trips: [what it is, the trip, ticks from the fade in to the close, the traveller]. */
const TRIPS = [
  ["the gemstone crab's caves", ({ s }) => s.run(async (sdk) => {
    await sdk.client.actions.interactLoc(/^Cave$/, "Crawl-through");
    await sdk.client.actions.waitForTicks(10);
  }), 2, { at: [1277, 3168] }],
  ["the Doors of Dinh", ({ player, core }) => shared("minigames/wintertodt/Shared.Wintertodt").fadeMove(player, new core.Location(...LUMBRIDGE)), 2],
  ["Tempoross's boats", ({ player }) => shared("minigames/tempoross/Shared.Tempoross").fade(player, false), 2],
  ["the Fortis Colosseum's lobby", ({ player }) => shared("minigames/colosseum/Shared.Colosseum").fadeMove(player, () => {}), 2],
  ["Zulrah's shrine, the box gone by then", ({ player }) => shared("bosses/zulrah/Shared.Zulrah").fade(player, false), 2],
  ["the Doom's lobby", ({ player }) => shared("bosses/doom/Shared.DoomOfMokhaiotl").fadeMove(player, () => {}), 2],
];
for (const [what, trip, ticks, setup] of TRIPS) {
  test(`${what}: closed ${ticks} ticks after the fade in`, async (t) => {
    const f = await traveller(t, setup);
    await trip(f);
    f.ticks(10);
    const opened = f.log.findLast(([state]) => state === "in"), closed = f.log.at(-1);
    assert.deepEqual([closed[0], closed[1] - opened[1]], ["closed", ticks]);
    assert.equal(f.group(), null);
  });
}

test("with a message box up, the fade stays until that box is gone", async (t) => {
  const f = await traveller(t), { fade, statement } = shared("bosses/zulrah/Shared.Zulrah");
  for (const [what, leaves] of [["continued", () => f.player.getDialogueManager().advance()], ["clicked away", () => f.sender.sendInterfaceRemoval()],
    ["another in its place", () => statement(f.player, "Another.")]]) {
    fade(f.player, false);
    statement(f.player, "The priestess rows you to Zulrah's shrine, then hurriedly paddles away.");
    f.ticks(8);
    assert.equal(f.group(), FADE, "the box is up");
    leaves();
    f.ticks(1);
    assert.equal(f.group(), null, what);
  }
});

test("the shipyard's portal: as the gangplank", async (t) => {
  const Shipyard = shared("skills/sailing/Shipyard.Sailing"), { content } = shared("skills/sailing/SailingContent.Sailing");
  const f = await sailor(t);
  Shipyard.beginVisit(f.player, content().docks.find(({ id }) => id === "port_sarim"), Sailing.activeBoat(f.player).slot);
  f.ticks(2);
  f.log.length = 0;
  Shipyard.exitShipyard({ player: f.player });
  f.ticks(6);
  assert.deepEqual(f.fades(), TRIP);
});

test("Yama's Lair's portal: closed 2 ticks after the fade in", async (t) => {
  const f = await traveller(t), Leagues = shared("modes/leagueareas/Common.LeagueAreaUnlocks");
  t.mock.method(Leagues, "leagueOf", () => 6);
  const portal = { getId: () => f.core.CacheDefinitions.getLocId("league_6_yama_exit") };
  assert.equal(shared("modes/leagueareas/YamaExit.LeagueAreaUnlocks").leave({ player: f.player, object: portal }), true);
  f.ticks(12);
  assert.deepEqual(f.fades().map(([what]) => what), ["out", "in", "closed"]);
  assert.equal(f.fades()[2][1] - f.fades()[1][1], 2);
});

/** The trip's message box stays up until `leaves`; its fade goes with it. */
function closesWithBox(f, leaves) {
  f.ticks(10);
  assert.deepEqual(f.fades().map(([what]) => what), ["out", "in"], "the box is up");
  leaves();
  f.ticks(1);
  assert.deepEqual(f.fades().map(([what]) => what), ["out", "in", "closed"]);
}

test("a crewmate recruited: the fade closes with the message box", async (t) => {
  const f = await traveller(t);
  PluginManager.emitCustomEvent("npc-dialogue:action", { player: f.player, npcId: 15253, kind: "message", handled: false,
    text: "You recruit Jobless Jim as a crew member. He heads off in search of your boat." });
  closesWithBox(f, () => f.player.getDialogueManager().advance());
});

test("Charles's charting lecture: the fade closes with the conversation", async (t) => {
  const f = await traveller(t, { skills: { sailing: 99 } }), charting = shared("skills/sailing/charting/Common.Charting");
  f.player.getInventory().add(new f.core.Item(31985, 1), false); // the captain's log
  const ocean = [...charting.allSeas().values()].find(({ name }) => name === "Sunset Ocean");
  for (const spot of charting.oceanSpots(ocean)) charting.complete(f.player, spot);
  f.ticks(3);
  const { DialogueChainBuilder, StatementDialogue } = f.core;
  f.player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, "Charles gives a refresher.")));
  shared("skills/sailing/charting/Tutor.Charting").pay(f.player);
  closesWithBox(f, () => f.sender.sendInterfaceRemoval());
});

test("a part of the boat swapped: the fade closes with the workers' message box", async (t) => {
  const f = await sailor(t, { skills: { sailing: 99, construction: 99 } });
  const Shipyard = shared("skills/sailing/Shipyard.Sailing"), { content } = shared("skills/sailing/SailingContent.Sailing"), parts = shared("skills/sailing/BoatParts.Sailing");
  const row = parts.partOptions("raft", "hull")[1], zigzag = row * 2; // the next hull
  Shipyard.beginVisit(f.player, content().docks.find(({ id }) => id === "port_sarim"), Sailing.activeBoat(f.player).slot);
  f.ticks(6);
  for (const [item, count] of parts.requirementsOf("hull", row).materials) f.player.getInventory().add(new f.core.Item(item, count), false);
  Shipyard.openCustomisation(f.player, { slot: Sailing.activeBoat(f.player).slot }, undefined, 9);
  f.log.length = 0;
  const argsData = Buffer.from([(zigzag & 0x7f) | 0x80, ((zigzag >> 7) & 0x7f) | 0x80, zigzag >> 14, 0]);
  PluginManager.emitInterfaceActionClick({ player: f.player, buttonId: (939 << 16) | 17, action: 1, groupId: 939, childId: 17, scriptTrigger: true, argsData, handled: false });
  closesWithBox(f, () => f.player.getDialogueManager().advance());
});
