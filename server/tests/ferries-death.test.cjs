// Run after `yarn build`: node --test tests/ferries-death.test.cjs
// A death on a ferry, on the real engine: every plugin loaded, a real Player and the real death task. The killing blow
// lands on each tick of the trip, after that tick's tasks, as a hit does.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const RESPAWN = [3222, 3218, 0];
const DEATH_TICKS = 5;
const OVERLAY = (161 << 16) | 1;
/** The side tabs' slots, combat to music: `sendTabInterface` takes either the slot or its number from 0. */
const TABS = { first: 76, last: 89 };
const FADE_OVERLAY = 174;
/** Each style by a route of it: where it starts, how many ticks it takes. */
const TRIPS = [
  { route: "larry-weiss", from: [2707, 3735, 0], lands: 11 },
  { route: "larry-rellekka", from: [2849, 3968, 0], lands: 11 },
  { route: "larry-iceberg", from: [2707, 3735, 0], lands: 9 },
  { route: "entrana", from: [3048, 3235, 0], lands: 14 },
  { route: "miscellania", from: [2629, 3693, 0], lands: 7 },
  { route: "lunar-isle", from: [2224, 3797, 2], lands: 11 },
  { route: "varla-kastori", from: [1400, 3246, 0], lands: 5 },
  { route: "piscatoris", from: [2368, 3486, 0], lands: 5 },
  { route: "morytania-slepe", from: [3525, 3170, 0], lands: 12 },
  { route: "sea-slug-platform", from: [2722, 3305, 0], lands: 8 },
];
let core, Common;

before(async () => {
  h.key = "cold_war";
  await h.setup([[2707, 3735], [2849, 3968], RESPAWN]);
  core = h.core;
  Common = require("../plugins/world/Ferries.plugin")._test.Common;
});
after(() => h.teardown());

const at = ({ player }) => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];

/** A passenger who has just left on `route`; `f.mounted` is what each interface slot last got. */
function passenger(t, route, from) {
  const f = h.actor(t, { stage: 0, at: from, done: [] });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.tick(f);
  f.mounted = new Map();
  const sender = f.player.getPacketSender();
  const watch = (name, note) => {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => { note(...args); return send(...args); };
  };
  watch("sendSubInterface", (uid, id, _type, options) => f.mounted.set(uid, { id, args: options?.postScripts?.[0]?.args }));
  watch("closeSubInterface", (uid) => f.mounted.set(uid, null));
  watch("sendTabInterface", (tab, id) => f.mounted.set((161 << 16) | (tab < TABS.first ? tab + TABS.first : tab), { id }));
  const request = { player: f.player, from: f.player.getLocation().clone(), route, handled: false };
  h.PM.emitCustomEvent("ferries:travel", request);
  assert.equal(request.handled, true, `${route} sets out`);
  return f;
}

function assertLetGo(f, what) {
  const { player } = f;
  const varp = (name) => player.getPacketSender().getVarbit?.(core.CacheDefinitions.getVarbitId(name)) ?? 0;
  assert.equal(Common.travelling(player), false, `${what}: the trip is over`);
  assert.equal(player.getMovementQueue().isMovementBlocked(), false, `${what}: they can walk`);
  assert.equal(player.isUntargetable(), false, `${what}: they can be fought`);
  assert.equal(varp("minimap_state"), 0, `${what}: the minimap is back`);
  assert.equal(varp("busy"), 0, `${what}: not busy`);
  assert.equal(h.shown(f), null, `${what}: no message box`);
  assert.equal(player.getInterfaceId() > 0, false, `${what}: no interface`);
  const overlay = f.mounted.get(OVERLAY);
  assert.ok(!overlay || (overlay.id === FADE_OVERLAY && overlay.args[1] === 0), `${what}: nothing over the screen`);
  for (let tab = TABS.first; tab <= TABS.last; tab++) {
    assert.notEqual(f.mounted.get((161 << 16) | tab), null, `${what}: tab ${tab} is back`);
  }
  const journey = f.calls.filter((c) => c.name === "sendConfig" && c.args[0] === core.CacheDefinitions.getVarpId("journey_number")).at(-1);
  assert.equal(journey?.args[1] ?? 0, 0, `${what}: the journey is over`);
}

for (const { route, from, lands } of TRIPS) {
  test(`${route}: a death on any tick ends the trip, and the respawn decides where they are`, (t) => {
    for (let blow = 0; blow <= lands + 2; blow++) {
      const what = `${route}, blow on +${blow}`;
      const f = passenger(t, route, from);
      h.ticks(f, blow);
      const boxes = f.messages.length;
      const died = at(f);
      f.player.setHitpoints(0);
      assert.equal(f.player.isDyingReturn(), true, what);
      if (blow < lands) assert.equal(Common.travelling(f.player), false, `${what}: over at once`);
      for (let i = 1; i < DEATH_TICKS; i++) {
        h.tick(f);
        assert.deepEqual(at(f), died, `${what}: nobody lands while dying`);
        assert.equal(h.shown(f), null, `${what}: no box while dying`);
      }
      h.tick(f);
      assert.deepEqual(at(f), RESPAWN, `${what}: respawned`);
      assertLetGo(f, what);
      h.ticks(f, lands + 6);
      assert.deepEqual(at(f), RESPAWN, `${what}: and stays there`);
      assertLetGo(f, `${what}, later`);
      assert.equal(f.player.getPrivateArea(), null, what);
      assert.ok(!f.messages.slice(boxes).some(({ text }) => /navigate|arrives|arrive at/.test(text)), `${what}: no arrival message`);
    }
  });
}

test("after dying at sea the same boat can be taken again, and lands", (t) => {
  const f = passenger(t, "larry-rellekka", [2849, 3968, 0]);
  h.ticks(f, 6);
  f.player.setHitpoints(0);
  h.ticks(f, DEATH_TICKS + 1);
  h.PM.emitCustomEvent("ferries:travel", { player: f.player, from: f.player.getLocation().clone(), route: "larry-rellekka" });
  h.ticks(f, 12);
  assert.deepEqual(at(f), [2706, 3735, 0]);
  assert.match(h.shown(f).text, /You navigate Larry's boat back to Rellekka/);
});

test("nobody sets out between the killing blow and the respawn", (t) => {
  const f = passenger(t, "larry-weiss", [2707, 3735, 0]);
  h.ticks(f, 1);
  f.player.setHitpoints(0);
  const request = { player: f.player, from: f.player.getLocation().clone(), route: "larry-weiss", handled: false };
  h.PM.emitCustomEvent("ferries:travel", request);
  assert.equal(request.handled, false);
  assert.equal(Common.travelling(f.player), false);
});
