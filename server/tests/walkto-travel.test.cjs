// Run: node --test tests/walkto-travel.test.cjs
//
// actions.walkTo's travel mode (plugins/player-sdk/runtime/PlayerActions.PlayerSdk.js): another floor, or a goal no walk
// reaches, goes by sdk.planTravel's route, walked tile by tile with its transports clicked. Run
// here against a stand-in SDK whose world is a line of tiles with a wall at x = 5.
const assert = require("node:assert/strict");
const { test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { PlayerActions, PLAN_MS_PER_TICK } = require("../plugins/player-sdk/runtime/PlayerActions.PlayerSdk");

const WALL = { type: "transport", menu: "Climb-over Crumbling wall", from: [4, 0, 0], to: [6, 0, 0], ticks: 1 };
const key = (t) => `${t.menu}`;

/** A stand-in SDK: the player walks freely on its side of the wall; clicking the wall crosses it. */
function world({ crossWorks = true, needs = null, at = { x: 0, y: 0, z: 0 }, warned = false, wildBehind = 0, way = WALL, round = null } = {}) {
  const me = { ...at };
  let tick = 0;
  const clicks = [];
  let warning = null; // the wall's warning screen, when it has one (`warned`); `wildBehind`: the Wilderness level behind it
  const side = (x) => (x <= 4 ? "west" : "east");
  const sdk = {
    core: {},
    tick: () => tick,
    getPlayer: () => ({ ...me, running: false }),
    getDialog: () => null,
    getPrompt: () => null,
    sendSetRun() {},
    sendCloseModal() { warning = null; },
    getWarning: () => warning,
    wildernessLevelAt: (x) => (side(x) === "east" ? wildBehind : 0),
    async answerWarning(proceed) {
      clicks.push(`warning ${proceed}`);
      warning = null;
      if (proceed) me.x = 6;
    },
    sendWalk(x, y) {
      clicks.push(`walk ${x},${y}`);
      if (side(x) === side(me.x)) Object.assign(me, { x, y });
    },
    async waitForSettle() { tick += 1; return { result: "arrived" }; },
    async waitForTicks(n = 1) { tick += n; },
    async waitForCondition(predicate, ticks) {
      for (let i = 0; i <= ticks; i++) {
        const value = predicate(sdk);
        if (value) return value;
        tick += 1;
      }
      throw new Error(`Condition not met within ${ticks} ticks`);
    },
    // The floor walker: only on the player's own side of the wall.
    findPath(x) {
      return side(x) === side(me.x)
        ? { result: "planned", waypoints: [{ x, y: 0, z: 0 }] }
        : { result: "planned", waypoints: [{ x: side(me.x) === "west" ? 4 : 6, y: 0, z: 0 }] };
    },
    planTravel(x, y, z, { avoid = [] } = {}) {
      if (needs) return { result: "needs-requirements", needs };
      const line = (a, b) => Array.from({ length: Math.abs(b - a) + 1 }, (_, i) => ({ x: a + Math.sign(b - a) * i, y: 0, z: 0 }));
      if (side(x) === side(me.x)) return { result: "planned", legs: [{ kind: "walk", tiles: line(me.x, x) }] };
      if (avoid.includes(key(WALL)) || avoid.includes(way.type)) {
        // `round`: a way round the wall, a long walk west to a boat that lands behind it.
        return round && !avoid.includes(key(round))
          ? { result: "planned", legs: [{ kind: "walk", tiles: line(me.x, -200) }, { kind: "transport", transport: round, arrive: { x: 6, y: 0, z: 0 }, key: key(round) }, { kind: "walk", tiles: line(6, x) }] }
          : { result: "no-route" };
      }
      return { result: "planned", legs: [
        { kind: "walk", tiles: line(me.x, 4) },
        { kind: "transport", transport: way, arrive: { x: 6, y: 0, z: 0 }, key: key(WALL) },
        { kind: "walk", tiles: line(6, x) },
      ] };
    },
    clickTransport(transport) {
      clicks.push(transport.menu);
      if (transport === round) me.x = 6;
      else if (warned) warning = { warning: 8, question: true };
      else if (crossWorks && me.x === 4) me.x = 6;
      return { kind: "object", name: "Crumbling wall", id: 1, x: 5, y: 0, option: "Climb-over" };
    },
  };
  // The SDK's four client groups over the stand-in: reads and route plans, the clicks, the waits (PlayerActions calls them as
  // sdk.client.<group> since #8544 removed the top-level aliases).
  sdk.client = {
    read: sdk, queries: sdk, actions: sdk,
    write: { walk: (x, y) => sdk.sendWalk(x, y), setRun: (on) => sdk.sendSetRun(on), closeModal: () => sdk.sendCloseModal() },
  };
  return { sdk, me, clicks };
}

test("a goal behind a wall is reached by the shortcut, clicked once, and the legs say so", async () => {
  const { sdk, me, clicks } = world();
  const result = await new PlayerActions(sdk).walkTo(8, 0, 0);
  assert.equal(result.success, true, result.message);
  assert.deepEqual([me.x, me.y], [8, 0]);
  assert.equal(clicks.filter((c) => c === WALL.menu).length, 1);
  assert.deepEqual(result.legs.map((leg) => leg.transport ?? "walk"), ["walk", WALL.menu, "walk"]);
});

test("a two-tile hop is not 'landed' before the click moves the player", async () => {
  const { sdk, me, clicks } = world({ at: { x: 4, y: 0, z: 0 } });
  // From x = 4 the landing tile (6) is two away, the arrival reach: the click must still happen.
  const result = await new PlayerActions(sdk).walkTo(6, 0, 0);
  assert.equal(result.success, true, result.message);
  assert.equal(me.x, 6);
  assert.ok(clicks.includes(WALL.menu));
});

test("a transport that does nothing is routed around, and with no other way the walk fails", async () => {
  const { sdk, clicks } = world({ crossWorks: false });
  const result = await new PlayerActions(sdk).walkTo(8, 0, 0, { timeoutTicks: 200 });
  assert.equal(result.success, false);
  assert.equal(result.reason, "cant_reach");
  assert.ok(clicks.filter((c) => c === WALL.menu).length <= 2, "not clicked over and over");
  assert.ok(result.legs.some((leg) => leg.failed), "the failed transport is in the legs");
});

test("a crossing that did nothing on two walks is left alone on the next ones while there is another way", async () => {
  const boat = { type: "ships", menu: "Board Boat", from: [-200, 0, 0], to: [6, 0, 0], ticks: 1 };
  const { sdk, me, clicks } = world({ crossWorks: false, round: boat });
  const walk = async () => {
    Object.assign(me, { x: 0 });
    clicks.length = 0;
    const result = await new PlayerActions(sdk).walkTo(8, 0, 0, { timeoutTicks: 400 });
    assert.equal(result.success, true, result.message);
    assert.ok(clicks.includes(boat.menu), "goes round by the boat");
    return clicks.includes(WALL.menu);
  };
  assert.equal(await walk(), true);
  assert.equal(await walk(), true, "one failure may be bad luck");
  assert.equal(await walk(), false, "the third walk goes straight for the boat");
});

test("a crossing that did nothing twice is tried again when it is the only way", async () => {
  const { sdk, clicks } = world({ crossWorks: false });
  for (let i = 0; i < 2; i++) await new PlayerActions(sdk).walkTo(8, 0, 0, { timeoutTicks: 60 });
  const tried = clicks.filter((c) => c === WALL.menu).length;
  await new PlayerActions(sdk).walkTo(8, 0, 0, { timeoutTicks: 60 });
  assert.ok(clicks.filter((c) => c === WALL.menu).length > tried);
});

test("a way only past unmet requirements is refused, naming them", async () => {
  const needs = [{ menu: WALL.menu, unmet: ["Agility 5"] }];
  const { sdk } = world({ needs });
  const result = await new PlayerActions(sdk).walkTo(8, 0, 0, { z: 1 });
  assert.equal(result.reason, "needs_requirements");
  assert.match(result.message, /Agility 5/);
  assert.deepEqual(result.needs, needs);
});

test("when a charter ship is the only way, the result says so and nothing is clicked", async () => {
  const ship = { ...WALL, type: "charter_ships", menu: "Charter Trader Crewmember", info: "Brimhaven", items: "COINS=480" };
  const { sdk, clicks } = world({ way: ship });
  const result = await new PlayerActions(sdk).walkTo(8, 0, 0);
  assert.equal(result.reason, "needs_requirements");
  assert.match(result.message, /charter ship to Brimhaven \(COINS=480\).*charters: true/);
  assert.equal(result.needs[0].info, "Brimhaven");
  assert.ok(!clicks.includes(ship.menu));
});

test("a goal nobody can stand beside (a banker behind a counter) is walked to within the tolerance asked for", async () => {
  const { sdk, me } = world();
  const plan = sdk.planTravel, reaches = [];
  sdk.planTravel = (x, y, z, options = {}) => { reaches.push(options.reach ?? null); return (options.reach ?? 1) < 3 ? { result: "no-route" } : plan(x - 3, y, z, options); };
  const result = await new PlayerActions(sdk).walkTo(11, 0, 3);
  assert.equal(result.success, true, result.message);
  assert.equal(me.x, 8);
  assert.deepEqual(reaches, [null, 3], "as near as it can first");
  // One tile is as near as a plan goes anyway: not asked twice.
  const near = world();
  let asked = 0;
  near.sdk.planTravel = () => { asked += 1; return { result: "no-route" }; };
  assert.equal((await new PlayerActions(near.sdk).walkTo(11, 0, 1)).reason, "cant_reach");
  assert.equal(asked, 2, "the plan, and the charter ships' one");
});

test("z must be a floor", async () => {
  const { sdk } = world();
  assert.equal((await new PlayerActions(sdk).walkTo(1, 0, 0, { z: 7 })).reason, "bad_args");
});

test("route plans share a time budget each tick: a slow plan makes the next bot's walk wait a tick", async () => {
  // Each plan outlasts the bots' shared planning time for one tick (PLAN_MS_PER_TICK, 250 ms since #8796).
  const slow = (w) => { const plan = w.sdk.planTravel; w.sdk.planTravel = (...args) => { const end = Date.now() + PLAN_MS_PER_TICK + 20; while (Date.now() < end); return plan(...args); }; return w; };
  const a = slow(world()), b = slow(world());
  let shared = 50; // both bots see one game tick
  for (const w of [a, b]) { w.sdk.tick = () => shared; w.sdk.waitForTicks = async (n = 1) => { shared += n; }; }
  await new PlayerActions(a.sdk).walkTo(8, 0, 0);
  const before = shared;
  await new PlayerActions(b.sdk).walkTo(8, 0, 0);
  assert.ok(shared > before, "the second plan waited for the next tick");
});

test("a warning screen on the way is answered, but a warned way into the Wilderness is not agreed to", async () => {
  const safe = world({ warned: true });
  assert.equal((await new PlayerActions(safe.sdk).walkTo(8, 0, 0)).success, true);
  assert.ok(safe.clicks.includes("warning true"));
  const wild = world({ warned: true, wildBehind: 20 });
  const result = await new PlayerActions(wild.sdk).walkTo(8, 0, 0);
  assert.equal(result.success, false);
  assert.equal(wild.me.x <= 4, true);
  assert.ok(!wild.clicks.some((click) => click.startsWith("warning")));
});
