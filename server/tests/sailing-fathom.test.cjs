// Run after `yarn build`: node --test tests/sailing-fathom.test.cjs
// The fathom stone and pearl: which shoal they find, what they say and the pearl's arrow (docs/deep-sea-trawling.md).
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { start, atShoal, clickLoc, onFeet, withRandom, BoatManager, PluginManager, shoals } = require("./helpers/trawling.cjs");
const { mixed } = require("../plugins/skills/sailing/data/shoals.json");

const QUICK_LOCATE = 1;
const LOCATE_SHOAL = 2;
const DEACTIVATE = 3;
const MARLIN = 5;
const CANCEL = 9;

let fleet;
before(() => {
  start();
  fleet = [...shoals.all()];
});

/** A sloop with a fathom facility so many tiles off a shoal, and the packets its captain is sent. */
function withFacility(name, route, offset) {
  const at = atShoal(route, { facilities: [name], phase: 1110, offset });
  const { captain, boat, hotspots: [hotspot] } = at;
  const sent = [];
  const sender = captain.getPacketSender();
  const recorded = new Proxy({}, { get: (_target, key) => (...args) => {
    if (/Hint|ClientScript|closeSub/.test(key)) sent.push([key, ...args]);
    const answer = sender[key](...args);
    return answer === sender ? recorded : answer;
  } });
  captain.getPacketSender = () => recorded;
  captain.chat.length = 0;
  captain.animations.length = 0;
  const loc = BoatManager.getSpec(boat).locs.find((one) => one.hotspot === hotspot);
  return {
    ...at, at, sent, loc,
    click: (option) => clickLoc(captain, boat, loc, option),
    choose: (row) => PluginManager.emitInterfaceActionClick({ player: captain, groupId: 187, childId: 3, buttonId: (187 << 16) | 3, action: row, slot: row, itemId: -1, handled: false }),
    hints: () => sent.filter(([key]) => key === "sendPositionalHint").map(([, tile]) => [tile.getX(), tile.getY()]),
    cleared: () => sent.filter(([key]) => key === "clearHintArrow").length,
  };
}

test("Quick-locate names the nearest shoal of any kind once, and looks for that kind from then on", () => {
  const f = withFacility("Fathom stone", "The Crown Jewel", 60);
  try {
    assert.equal(f.click(QUICK_LOCATE), true);
    f.click(QUICK_LOCATE);
    assert.deepEqual(f.captain.chat, ["The closest shoal is a yellowfin shoal. It's located to the west.",
      "The closest yellowfin shoal is located to the west."]);
    assert.equal(f.captain.varbits.get(19144), 3);
    // It looks for yellowfin, which a glistening shoal is not.
    const { kind } = f.shoal;
    f.shoal.kind = mixed.glistening;
    f.click(QUICK_LOCATE);
    f.shoal.kind = kind;
    assert.equal(f.captain.chat.at(-1), "There are no yellowfin shoals within range of the fathom stone.");
    assert.deepEqual(f.captain.animations, []);
    assert.deepEqual(f.hints(), [], "a stone has no arrow");
  } finally {
    f.leave();
  }
});

test("a shoal out of range is not found, and directions go by eighths", () => {
  const f = withFacility("Fathom stone", "The Crown Jewel", 60);
  try {
    const { boat, shoal, captain } = f;
    const place = (dx, dy) => { boat.fineX = shoal.boat.fineX - dx * 128; boat.fineY = shoal.boat.fineY - dy * 128; };
    f.click(QUICK_LOCATE);
    for (const [dx, dy, direction] of [[0, 50, "north"], [50, 50, "north east"], [50, 0, "east"], [40, -50, "south east"], [0, -50, "south"],
      [-50, -40, "south west"], [-50, 10, "west"], [-50, 50, "north west"]]) {
      place(dx, dy);
      f.click(QUICK_LOCATE);
      assert.equal(captain.chat.at(-1), `The closest yellowfin shoal is located to the ${direction}.`);
    }
    place(127, 0);
    f.click(QUICK_LOCATE);
    assert.match(captain.chat.at(-1), /to the east/);
    place(130, 0);
    f.click(QUICK_LOCATE);
    assert.equal(captain.chat.at(-1), "There are no yellowfin shoals within range of the fathom stone.");
  } finally {
    f.leave();
  }
});

test("Locate-shoal asks which kind, and that is what Quick-locate looks for next", () => {
  const f = withFacility("Fathom stone", "Brittle Isle", -70);
  try {
    // A nearer shoal of another kind.
    const other = fleet.find((shoal) => shoal.key === "halibut");
    const { fineX, fineY } = other.boat;
    shoals.all().push(other);
    [other.boat.fineX, other.boat.fineY] = [f.boat.fineX, f.boat.fineY + 20 * 128];
    f.click(LOCATE_SHOAL);
    const [, , title, labels] = f.sent.find(([key, script]) => key === "sendClientScript" && script === 217);
    assert.equal(title, "Which shoal would you like to locate?");
    assert.deepEqual(labels.split("|"), ["Giant krill shoal", "Haddock shoal", "Yellowfin shoal", "Halibut shoal", "Bluefin shoal",
      "Marlin shoal", "Shimmering shoal", "Glistening shoal", "Vibrant shoal", "Cancel"]);
    f.choose(MARLIN);
    assert.deepEqual(f.captain.chat, ["The closest marlin shoal is located to the east."]);
    assert.deepEqual(f.captain.animations, [13439]);
    f.choose(MARLIN);
    assert.equal(f.captain.chat.length, 1, "answered once");
    f.click(LOCATE_SHOAL);
    f.choose(CANCEL);
    f.click(QUICK_LOCATE);
    assert.deepEqual(f.captain.chat.slice(1), ["The closest marlin shoal is located to the east."]);
    [other.boat.fineX, other.boat.fineY] = [fineX, fineY];
  } finally {
    f.leave();
  }
});

test("the pearl's arrow follows its shoal until Deactivate, or until the shoal is out of range", () => {
  const f = withFacility("Fathom pearl", "The Crown Jewel", 60);
  try {
    f.click(QUICK_LOCATE);
    const tile = () => [f.shoal.boat.tileX, f.shoal.boat.tileY];
    assert.deepEqual(f.hints(), [tile()]);
    // Standing at its stop to tick 1198, then under way.
    f.tick(20);
    assert.equal(f.hints().length, 1);
    // It stays a yellowfin shoal as it leaves.
    withRandom([0.999], () => f.runTo(1210));
    assert.ok(f.hints().length > 1);
    assert.deepEqual(f.hints().at(-1), tile());
    f.click(DEACTIVATE);
    assert.equal(f.cleared(), 1);
    const count = f.hints().length;
    f.tick(5);
    assert.equal(f.hints().length, count);

    f.click(QUICK_LOCATE);
    f.at.offset = 200;
    f.tick(2);
    assert.equal(f.cleared(), 2);
  } finally {
    f.leave();
  }
});

test("an error with one pearl's arrow drops the arrow, not the tick", (t) => {
  const f = withFacility("Fathom pearl", "The Crown Jewel", 60);
  const logged = t.mock.method(console, "error", () => {});
  try {
    f.click(QUICK_LOCATE);
    const { getPacketSender } = f.captain;
    f.captain.getPacketSender = () => ({ clearHintArrow: getPacketSender().clearHintArrow, sendPositionalHint: () => { throw new Error("broken"); } });
    withRandom([0.999], () => f.runTo(1210));
    f.captain.getPacketSender = getPacketSender;
    assert.equal(logged.mock.callCount(), 1);
    assert.equal(f.cleared(), 1);
  } finally {
    f.leave();
  }
});

test("Quick-locate is used from where the player is, and leaves the helm to them", () => {
  const f = withFacility("Fathom stone", "The Crown Jewel", 60);
  try {
    require("../plugins/skills/sailing/Helm.Sailing").register(PluginManager.createApi("Sailing"));
    const { captain, boat, loc } = f;
    const here = { x: captain.getLocation().getX(), y: captain.getLocation().getY(), z: 0 };
    const route = (clickType) => {
      const event = { player: captain, objectId: loc.id, clickType, sourceLocation: here, destination: null, definition: { getName: () => "Fathom stone", getInteractions: () => [] }, object: {} };
      PluginManager.emitObjectRoute(event);
      return event.destination;
    };
    boat.helmPlayerId = captain.getIndex();
    assert.deepEqual(route(QUICK_LOCATE), here);
    assert.equal(boat.helmPlayerId, captain.getIndex());
    assert.equal(route(LOCATE_SHOAL), null);
    assert.equal(boat.helmPlayerId, undefined);
  } finally {
    f.leave();
  }
});

test("Locate-shoal and Deactivate are walked to and answered, by the client's own message", () => {
  for (const side of [1, 3]) {
    const f = withFacility(["Fathom pearl", side], "The Crown Jewel", 60);
    try {
      const { captain, boat, loc } = f;
      const click = onFeet(captain, boat);
      click.stand(3, 5);
      click(loc, LOCATE_SHOAL);
      assert.deepEqual(click.where(), [3, loc.y], `side ${side}`);
      assert.equal(f.sent.filter(([key, script]) => key === "sendClientScript" && script === 217).length, 1, `side ${side}`);
      f.choose(2);
      assert.equal(f.hints().length, 1);
      click(loc, DEACTIVATE);
      assert.equal(f.cleared(), 1);
      assert.deepEqual(captain.chat, ["The closest yellowfin shoal is located to the west."], "nothing out of reach");
    } finally {
      f.leave();
    }
  }
});
