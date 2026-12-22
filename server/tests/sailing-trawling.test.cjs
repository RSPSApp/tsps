// Run after `yarn build`: node --test tests/sailing-trawling.test.cjs
// Working a trawling net: depth, rolls, catches, the store of fish and every way out of it.
// Lines and timing are from videos, chances and amounts from the Wiki (docs/deep-sea-trawling.md).
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, before, test } = require("node:test");
const {
  start, sailor, atShoal, clickAshore, dockAtShoal, onFeet, clickPanel, boardGuest, withRandom, worldSpeed, plain, prompts,
  BoatManager, CacheDefinitions, PluginManager, Sailing, TaskManager, World, OPTIONS, nets,
} = require("./helpers/trawling.cjs");
const { Item } = require("../dist/game/model/Item");
const catches = require("../plugins/skills/sailing/trawling/Catch.Trawling");
const operateUnit = require("../plugins/skills/sailing/trawling/Operate.Trawling");
const storage = require("../plugins/skills/sailing/trawling/Storage.Trawling");
const { hookTile } = require("../plugins/skills/sailing/Salvaging.Sailing");
const { species, mixed } = require("../plugins/skills/sailing/data/shoals.json");
const groupKinds = require("../plugins/interface/grouping/Kinds.Grouping");
const groupMembers = require("../plugins/interface/grouping/Members.Grouping");
const groupStore = require("../plugins/interface/grouping/Store.Grouping");
const ironmen = require("../plugins/modes/ironman/Common.Ironman");

/** Whoever hears a logout's "logout:delay" ahead of the nets, and after them. */
const holds = { before: false, after: false };
const holdBack = (when) => PluginManager.createApi("TrawlingLogoutTest").onCustomEvent("logout:delay", (event) => {
  if (holds[when]) event.delayed = true;
});
before(() => {
  holdBack("before");
  start();
  holdBack("after");
});

/** The Ironman and Grouping plugins' own answers, by a player's saved mode and the groups they are in. */
const groupsDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "trawling-groups-"));
before(() => {
  process.env[groupStore.FILE_ENV] = path.join(groupsDirectory, "groups.json");
  const api = PluginManager.createApi("TrawlingAccountsTest");
  ironmen.init(api);
  groupMembers.init(api);
  groupKinds.init(api);
  api.onCustomEvent("ironman:mode", (query) => { query.mode = ironmen.modeOf(query.player); });
  api.onCustomEvent("grouping:same-group", groupKinds.answerSameGroup);
});
after(() => fs.rmSync(groupsDirectory, { recursive: true, force: true }));

function setMode(player, mode) {
  assert.ok(mode in ironmen.data.modes, mode);
  player.setAttribute(ironmen.MODE_ATTRIBUTE, mode);
}

/** Puts two players into one group, a Group Ironman one or an ordinary one, for a while. */
function grouped(ironman, leader, member, run) {
  for (const one of [leader, member]) assert.equal(groupKinds.refusal(ironman, one), null, "the game takes them into it");
  const [first, second] = [leader, member].map((one) => groupMembers.identify(one));
  const group = groupStore.create(first.profile, first.account, 0, ironman);
  groupStore.addMember(group, second.account, 0);
  try {
    return run();
  } finally {
    groupStore.remove(group);
  }
}

const RAW_KRILL = 32309;
const RAW_MARLIN = 32349;
const FINE_FISH_OFFCUTS = 32307;
const KNIFE = 946;
/** Never catches; every other roll of the dice comes up high. */
const MISS = [0.999];

function sloopAt(route, options = {}) {
  return atShoal(route, { facilities: [["Cotton trawling net", 1], ["Cotton trawling net", 3], "Rosewood cargo hold"], ...options });
}

test("Operate, Lower and a roll every three ticks, each with the net's Sailing XP", () => {
  // Sunset Bay's krill, standing at its first stop (tick 1098 to 1248 of the lap).
  const at = sloopAt("Sunset Bay", { phase: 1110 });
  const { captain, hotspots: [starboard] } = at;
  try {
    captain.chat.length = 0;
    assert.equal(at.click(captain, starboard, "Operate"), true);
    assert.deepEqual(captain.chat, ["You begin operating the trawling net...",
      "The net will need lowering to begin catching fish from any nearby shoals."]);
    withRandom(MISS, () => at.tick(6));
    assert.deepEqual(captain.xp, [], "a raised net rolls nothing");
    assert.equal(captain.varbits.get(19103), starboard + 1, "the side panel enables this net's arrows");
    assert.equal(captain.varbits.get(19193 + starboard), 1);

    clickPanel(captain, starboard, 1);
    assert.equal(captain.chat.at(-1), "<col=229628>You lower the net to the correct depth for the nearby giant krill shoal.</col>");
    assert.equal(captain.varbits.get(19206), 1, "sailing_sidepanel_boat_trawling_net_0_depth");
    assert.equal(captain.animations.at(-1), 13447);
    const rolls = [];
    withRandom(MISS, () => at.tick(10, (now) => {
      if (captain.xp.length) rolls.push([now, ...captain.xp.splice(0)]);
    }));
    assert.deepEqual(rolls.map(([, ...xp]) => xp), Array(4).fill([["Sailing", 15]]));
    assert.deepEqual(rolls.slice(1).map(([now], i) => now - rolls[i][0]), [3, 3, 3]);

    // Clicked every tick, it rolls every other one (Wiki; video OzvQgErl4Gg).
    const clicked = [];
    withRandom(MISS, () => {
      for (let i = 0; i < 9; i++) {
        at.click(captain, starboard, "Operate");
        at.tick(1, (now) => { if (captain.xp.length) clicked.push([now, captain.xp.splice(0)]); });
      }
    });
    assert.deepEqual(clicked.slice(1).map(([now], i) => now - clicked[i][0]), [2, 2, 2]);
    assert.equal(captain.chat.at(-1), "<col=229628>Your net is at the correct depth to catch fish from the nearby giant krill shoal.</col>");
  } finally {
    at.leave();
  }
});

test("a net's rolls go by the world's Sailing speed, and a click a tick is never slower than waiting", (t) => {
  const world = worldSpeed(t, "Sailing");
  for (const [rate, waiting, clicking] of [[1, 3, 2], [2, 2, 1], [0.5, 6, 4], [10, 1, 1]]) {
    world.rate = rate;
    const at = sloopAt("Sunset Bay", { phase: 1110 });
    const { captain, hotspots: [starboard] } = at;
    /** The ticks from one roll to the next, over three of them. */
    const gaps = (ticks, act = () => {}) => {
      const rolls = [];
      captain.xp.length = 0;
      withRandom(MISS, () => {
        for (let i = 0; i < 3 * ticks + 1; i++) {
          act();
          at.tick(1, (now) => { if (captain.xp.splice(0).length) rolls.push(now); });
        }
      });
      return rolls.slice(1).map((now, i) => now - rolls[i]);
    };
    try {
      at.click(captain, starboard, "Operate");
      clickPanel(captain, starboard, 1);
      captain.animations.length = 0;
      assert.deepEqual(gaps(waiting), Array(3).fill(waiting), `${rate}`);
      // The pull on two ticks a roll, or on every one when rolls come as fast as that.
      assert.deepEqual(captain.animations, Array(3 * Math.min(waiting, 2) + 1).fill(13451), `${rate}`);
      gaps(clicking, () => at.click(captain, starboard, "Operate"));
      assert.deepEqual(gaps(clicking, () => at.click(captain, starboard, "Operate")).slice(0, 2), Array(2).fill(clicking), `${rate}, clicked`);
    } finally {
      at.leave();
    }
  }
});

test("a net catches with the shoal's middle within eight tiles of its own, either way", () => {
  // The starboard net of a sloop facing north is over the tile two west of the boat's middle.
  const at = sloopAt("Sunset Bay", { phase: 1110 });
  const { captain, boat, shoal, hotspots: [starboard] } = at;
  try {
    boat.angle = 1024;
    boat.heading = 1024;
    at.click(captain, starboard, "Operate");
    clickPanel(captain, starboard, 1);
    const { x, y } = Object.fromEntries(Object.entries(hookTile(boat, nets.netAt(boat, starboard).loc))
      .map(([axis, tile]) => [axis, tile - (axis === "x" ? shoal.boat.tileX : shoal.boat.tileY)]));
    const works = (east, north) => {
      at.offset = east - x;
      at.north = north - y;
      at.tick(2);
      captain.xp.length = 0;
      withRandom(MISS, () => at.tick(3));
      return captain.xp.length > 0;
    };
    // rsprox: in at 7.5 tiles (941 tick 98) and out at 10 (907 tick 3880).
    assert.deepEqual([[8, 0], [-8, 0], [0, 8], [0, -8], [8, 8], [9, 0], [-9, 0], [0, 9], [0, -9], [10, 10]].map((offset) => works(...offset)),
      [true, true, true, true, true, false, false, false, false, false]);
  } finally {
    at.leave();
  }
});

test("a marlin shoal changing depth: blue, then red at the wrong one, then halved XP", () => {
  // Brittle Isle's third stop, at tick 133; it dives a tick later here and is back at 159.
  const at = sloopAt("Brittle Isle", { phase: 125 });
  const { captain, shoal, hotspots: [starboard] } = at;
  try {
    withRandom(MISS, () => {
      at.click(captain, starboard, "Operate");
      clickPanel(captain, starboard, 1);
      assert.equal(captain.chat.at(-1), "You lower the net.");
      clickPanel(captain, starboard, 1);
      assert.match(captain.chat.at(-1), /You lower the net to the correct depth for the nearby marlin shoal\./);
      at.runTo(133);
      captain.chat.length = 0;
      at.tick(6);
      assert.equal(shoal.depth, 3, "the higher roll is the deeper of a marlin's two depths");
      assert.deepEqual(captain.chat, ["<col=3366ff>The nearby marlin shoal swims deeper into the depths.</col>",
        "<col=ff3045>Your net is not deep enough to catch fish from the nearby marlin shoal.</col>"]);
      captain.xp.length = 0;
      at.tick(9);
      assert.deepEqual(captain.xp, Array(3).fill(["Sailing", 7.5]));
      assert.equal(captain.chat.length, 2, "said once");
      // Lowered further, and the shoal comes back up to where the other nets wait.
      clickPanel(captain, starboard, 1);
      assert.match(captain.chat.at(-1), /You lower the net to the correct depth/);
      clickPanel(captain, starboard, 2);
      assert.equal(captain.chat.at(-1), "You raise the net.");
      at.runTo(163);
      assert.equal(captain.chat.at(-1), "<col=3366ff>The nearby marlin shoal swims up to the same depth as your net.</col>");
    });
  } finally {
    at.leave();
  }
});

test("a net goes down to what its kind reaches, a step a click, and out of the water", () => {
  const at = atShoal("Sunset Bay", { type: "skiff", facilities: ["Linen trawling net"], phase: 1110 });
  const { captain, hotspots: [net] } = at;
  try {
    at.click(captain, net, "Operate");
    const depthsAfter = ["Lower", "Lower", "Lower", "Raise", "Raise", "Raise"].map((option) => {
      at.click(captain, net, option);
      return nets.depthOf(at.boat, net);
    });
    assert.deepEqual(depthsAfter, [1, 2, 2, 1, 0, 0]);
    assert.ok(captain.chat.includes("You fully raise the net out of the water."));
    // The player's sequences on a 2x5 net: the drop to the first depth, the others, the pull up.
    assert.deepEqual(captain.animations.filter((seq) => seq >= 13447 && seq <= 13449), [13447, 13448, 13449, 13449]);
  } finally {
    at.leave();
  }
});

test("the nets and the shoals have the Wiki's numbers", () => {
  // Trawling net 15434851: how deep (1 shallow, 2 moderate, 3 deep) and the most fish; the Sailing XP is the update of 20 May 2026's.
  assert.deepEqual([59755, 59756, 59757, 59758].map((id) => nets.kindOf(id)).map(({ deepest, most, xp }) => [deepest, most, xp]),
    [[1, 2, 7], [2, 3, 9], [3, 4, 11], [3, 5, 15]]);
  // The shoals' pages: Fishing level, net and rod chart, XP, one rare fish in so many; Heron 15388226: the pet's base.
  // Deep sea trawling 15435465: the depths a shoal can stop at. The rare fish's XP is from videos.
  const either = ["shallow", "deep"];
  assert.deepEqual(Object.fromEntries(Object.entries(species).map(([key, kind]) =>
    [key, [kind.level, kind.net, kind.rod, kind.xp, kind.rareOneIn, kind.petBase, kind.stopDepths, kind.rareXp]])), {
    giant_krill: [69, [15, 30], [10, 25], 112.5, 2000, 257770, ["shallow"], 40],
    haddock: [73, [12, 28], [7, 23], 128.5, 2000, 247770, ["shallow"], 45],
    yellowfin: [79, [8, 27], [3, 22], 155.5, 4000, 237770, ["shallow"], 50],
    halibut: [83, [6, 25], [1, 20], 195.5, 4000, 227770, ["shallow"], 55],
    bluefin: [87, [5, 23], [0, 18], 220.5, 6000, 217770, either, 60],
    marlin: [91, [4, 20], [-1, 15], 265.5, 6000, 207770, either, 65],
  });
  assert.deepEqual(Object.fromEntries(Object.entries(mixed).map(([key, kind]) =>
    [key, [kind.level, kind.net, kind.rod, kind.rareOneIn, kind.catch]])), {
    shimmering: [69, [15, 35], [10, 30], 1000, { giant_krill: 45, haddock: 40, yellowfin: 10, halibut: 5 }],
    glistening: [76, [8, 32], [3, 27], 2000, { yellowfin: 45, halibut: 40, bluefin: 10, marlin: 5 }],
    vibrant: [86, [5, 28], [0, 23], 3000, { bluefin: 50, marlin: 50 }],
  });
});

test("the chance of a catch by level is each shoal page's chart", () => {
  // OSRS Wiki, Module:Skilling success chart 15325744: (floor(low*(99-L)/98 + high*(L-1)/98 + 0.5) + 1) / 256.
  const chance = (kind, level) => Math.round(catches.chanceOf(kind, level) * 256);
  assert.equal(chance(species.giant_krill, 69), 26);
  assert.equal(chance(species.giant_krill, 99), 31);
  assert.equal(chance(species.halibut, 83), 23);
  assert.equal(chance(species.marlin, 91), 20);
  assert.equal(chance(species.marlin, 99), 21);
  assert.equal(chance(mixed.glistening, 76), 27);
  assert.equal(chance(mixed.vibrant, 99), 29);
});

test("the size of a catch follows the Wiki's table for baited shoals, the keg and wrong depths", () => {
  let seed = 11;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const shoal = { key: "marlin", kind: { ...species.marlin, rareOneIn: Infinity } };
  const share = (options) => {
    const counts = Array(8).fill(0);
    const rolls = 200000;
    for (let i = 0; i < rolls; i++) counts[catches.haul(shoal, { most: 5, random, ...options }).amount]++;
    return counts.map((count) => (count * 100) / rolls);
  };
  const near = (actual, expected) => expected.forEach((percent, amount) =>
    assert.ok(Math.abs(actual[amount] - percent) < 0.6, `${amount}: ${actual[amount]} for ${percent}`));
  // Deep sea trawling 15435465, "Quantity": 1 to 7 fish with bait and trawler's trust, 3.65 on average.
  const best = share({ baited: true, keg: true });
  near(best, [0, 15.2, 16, 16, 16, 16, 19.8, 1]);
  assert.ok(Math.abs(best.reduce((total, percent, amount) => total + (percent * amount) / 100, 0) - 3.65) < 0.02);
  // Neither, at the wrong depth: 1.5 on average, a tenth of all rounded down to nothing.
  const worst = share({ wrongDepth: true });
  near(worst, [10, 40, 40, 10, 0, 0, 0, 0]);
  near(share({}), [0, 20, 20, 20, 20, 20, 0, 0]);
  near(share({ most: 2 }), [0, 50, 50]);
  const drawn = (options, ...values) => catches.haul({ ...shoal, kind: species.marlin }, { most: 5, random: () => values.shift(), ...options });
  // The wrong depth halves the five first, and the bait counts for the two it leaves.
  assert.equal(drawn({ wrongDepth: true, baited: true }, 0.9, 0.9, 0.6, 0.41).amount, 2);
  assert.equal(drawn({ wrongDepth: true, baited: true }, 0.9, 0.9, 0.6, 0.39).amount, 3);
  assert.deepEqual(drawn({ wrongDepth: true, baited: true }, 0, 0, 0),
    { key: "marlin", itemId: 31428, rare: true, amount: 1, extra: false }, "a rare fish comes whole and alone");
});

test("a catch: the fish into the nets, its line, and one lot of Fishing XP however many", () => {
  const at = sloopAt("Sunset Bay", { phase: 1110 });
  const { captain, hotspots: [starboard, port] } = at;
  try {
    at.click(captain, starboard, "Operate");
    clickPanel(captain, starboard, 1);
    captain.chat.length = 0;
    captain.xp.length = 0;
    // The roll succeeds, no rare fish, then 1 + floor(0.7 * 5) fish.
    withRandom([0, 0.7, 0.7, 0.999], () => at.tick(1));
    assert.deepEqual(captain.chat, ["You catch four giant krill!"]);
    assert.deepEqual(captain.spam, captain.chat, "missing on videos with Game set to Filtered");
    assert.deepEqual(captain.xp, [["Sailing", 15], ["Fishing", 112.5]]);
    withRandom([0, 0.7, 0, 0.999], () => at.tick(3));
    assert.equal(captain.chat.at(-1), "You catch a giant krill!");
    assert.deepEqual(captain.xp.at(-1), ["Fishing", 112.5]);
    assert.equal(storage.storeOf(captain).get(RAW_KRILL), 5);

    // Collected from the other net all the same.
    at.click(captain, port, "Collect-from");
    const prompt = prompts.at(-1);
    assert.equal(prompt.title, "There are five fish across the two nets on the boat.");
    assert.deepEqual(prompt.options, ["Collect to your inventory.", "Send to the cargo hold.", "Leave them."]);
    prompt.choose("Leave them.");
    assert.equal(storage.count(captain), 5);
    prompt.choose("Collect to your inventory.");
    assert.equal(captain.getInventory().getAmount(RAW_KRILL), 5);
    assert.equal(captain.chat.at(-1), "You take all of the fish from the nets.");
    assert.equal(storage.count(captain), 0);
  } finally {
    at.leave();
  }
});

test("a single fish at the wrong depth can round away: no Fishing XP and the line of a full net (video x0dNC52h7k8)", () => {
  const at = sloopAt("Brittle Isle", { phase: 125 });
  const { captain, hotspots: [starboard] } = at;
  try {
    at.click(captain, starboard, "Operate");
    clickPanel(captain, starboard, 1);
    withRandom(MISS, () => at.tick(3));
    captain.chat.length = 0;
    captain.xp.length = 0;
    // Success, no rare fish, one fish, rounded down.
    withRandom([0, 0.7, 0, 0.5], () => at.tick(3));
    assert.deepEqual(captain.xp, [["Sailing", 7.5]]);
    assert.deepEqual(captain.chat, ["Your net has no more space for any raw marlin."]);
    withRandom([0, 0.7, 0, 0.49], () => at.tick(3));
    assert.deepEqual(captain.xp.slice(1), [["Sailing", 7.5], ["Fishing", 265.5]]);
    assert.equal(captain.chat.at(-1), "You catch a marlin!");
  } finally {
    at.leave();
  }
});

test("a catch can bring a rare fish, paint, pets and clue bottles, in the live order", () => {
  const events = [];
  const api = PluginManager.createApi("TrawlingTest");
  for (const name of ["sailing:success", "fishing:success", "fishing:clue-bottles"]) {
    api.onCustomEvent(name, ({ petChance, petBase, base }) => events.push([name, petChance ?? petBase ?? base]));
  }
  api.onCustomEvent("collection-log:obtain", ({ player, itemId, amount }) => player.chat.push(`log ${itemId} x${amount}`));
  const at = sloopAt("Sunset Bay", { phase: 1110 });
  const { captain, owned, hotspots: [starboard] } = at;
  try {
    owned.hotspotData = [6]; // trawler's trust
    at.click(captain, starboard, "Operate");
    clickPanel(captain, starboard, 1);
    captain.chat.length = 0;
    captain.xp.length = 0;
    events.length = 0;
    // Success, rare, the keg's extra one, the paint.
    withRandom([0, 0.4 / 2000, 0.049, 0.9 / 18000, 0.999], () => at.tick(1));
    assert.deepEqual(plain(captain.chat), ["Trawler's trust: You catch an additional fish.", "log 31408 x1", "log 32096 x1",
      "You've received some paint!", "You catch two giant blue krill!"]);
    assert.ok(captain.chat.includes("<col=6800bf>You've received some paint!</col>"));
    assert.deepEqual(captain.spam, ["Trawler's trust: You catch an additional fish.", "You catch two giant blue krill!"]);
    assert.equal(captain.getInventory().getAmount(32096), 1);
    assert.equal(storage.storeOf(captain).get(31408), 2);
    assert.deepEqual(captain.xp, [["Sailing", 15], ["Fishing", 40]], "a rare fish's own XP (video EMqawMDrDiY)");
    assert.deepEqual(events, [["sailing:success", 360000], ["fishing:clue-bottles", 257770], ["fishing:success", 257770]]);

    // A miss rolls Soup alone.
    events.length = 0;
    withRandom(MISS, () => at.tick(3));
    assert.deepEqual(events, [["sailing:success", 360000]]);
    // Just past the paint's chance.
    withRandom([0, 0.9, 0, 0.999, 1.01 / 18000, 0.999], () => at.tick(3));
    assert.equal(captain.getInventory().getAmount(32096), 1);
  } finally {
    at.leave();
  }
});

test("a mixed shoal has its own level, chance and table, and paint a little more often", () => {
  const captain = sailor({ levels: { Fishing: 76 } });
  // Yellowfin (79) at the Crown Jewel, leaving its third stop at tick 281 of the lap.
  const at = sloopAt("The Crown Jewel", { captain, phase: 276 });
  const { shoal, hotspots: [starboard] } = at;
  try {
    at.click(captain, starboard, "Operate");
    clickPanel(captain, starboard, 1);
    clickPanel(captain, starboard, 1);
    captain.chat.length = 0;
    withRandom([0], () => at.runTo(281));
    assert.equal(shoal.mixed, "glistening");
    assert.match(captain.chat[0], /^You need a Fishing level of 79/);
    // That tick's own catch.
    storage.discard(captain);
    captain.getInventory().resetItems();
    captain.chat.length = 0;
    // Success, not rare, the last of the table's four species, one fish, no paint.
    withRandom([0, 0.9, 0.96, 0, 1.01 / 16200, 0.999], () => at.tick(3));
    assert.equal(captain.chat.at(-1), "You catch a marlin!");
    assert.deepEqual(captain.xp.at(-1), ["Fishing", 265.5]);
    // Rare, and the second of the table: a huge halibut. Then paint, at a chance a plain shoal's would miss.
    withRandom([0, 0.4 / 2000, 0.5, 0.99 / 16200, 0.999], () => at.tick(3));
    assert.equal(storage.storeOf(captain).get(31420), 1);
    assert.equal(captain.getInventory().getAmount(32096), 1);
  } finally {
    at.leave();
  }
});

test("the nets hold 250 fish a player; past that a catch is lost, and the hold takes what fits", () => {
  const at = sloopAt("Sunset Bay", { phase: 1110 });
  const { captain, boat, owned, hotspots: [starboard] } = at;
  try {
    at.click(captain, starboard, "Operate");
    clickPanel(captain, starboard, 1);
    storage.add(captain, boat, RAW_MARLIN, 248);
    withRandom([0, 0.7, 0.999, 0.999], () => at.tick(1));
    assert.equal(captain.chat.at(-1), "You catch two giant krill!", "only two of the five fit");
    assert.equal(storage.count(captain), 250);
    captain.xp.length = 0;
    withRandom([0, 0.7, 0.999, 0.999], () => at.tick(3));
    assert.equal(captain.chat.at(-1), "Your net has no more space for any raw giant krill.");
    assert.deepEqual(captain.xp, [["Sailing", 15]], "the net still rolls");
    // A rare fish is lost, and not in the Collection Log (Wiki, Deep sea trawling 15435465).
    const events = [];
    const api = PluginManager.createApi("TrawlingTest");
    for (const name of ["collection-log:obtain", "fishing:success", "fishing:clue-bottles"]) {
      api.onCustomEvent(name, ({ player }) => { if (player === captain) events.push(name); });
    }
    withRandom([0, 0, 0.999], () => at.tick(3));
    assert.equal(captain.chat.at(-1), "Your net has no more space for any giant blue krill.");
    assert.deepEqual(events, []);

    // A sloop's rosewood hold has 240 slots.
    at.click(captain, starboard, "Collect-from");
    assert.equal(prompts.at(-1).title, "There are 250 fish across the two nets on the boat.");
    prompts.at(-1).choose("Send to the cargo hold.");
    assert.equal(captain.chat.at(-1),
      "You empty the nets into the cargo hold, but there was not enough space in there to do so entirely.");
    assert.equal(owned.cargo.filter((slot) => slot?.id === RAW_MARLIN).length, 240);
    assert.equal(storage.count(captain), 10);
    at.click(captain, starboard, "Collect-from");
    prompts.at(-1).choose("Send to the cargo hold.");
    assert.equal(captain.chat.at(-1), "The cargo hold is full. It has a max capacity of 240.");
    // An inventory with less room than there are fish.
    captain.getInventory().addItem(new Item(RAW_MARLIN, 25));
    at.click(captain, starboard, "Collect-from");
    prompts.at(-1).choose("Collect to your inventory.");
    assert.equal(captain.chat.at(-1), "You take some fish from the nets.");
    assert.equal(storage.count(captain), 7);
  } finally {
    at.leave();
  }
});

test("two players at one net share its depth, and each has a store and rolls of their own", () => {
  const at = sloopAt("Sunset Bay", { phase: 1110 });
  const { captain, owned, hotspots: [starboard] } = at;
  const guest = boardGuest(at, sailor({ name: "guest" }));
  const changed = [];
  PluginManager.createApi("TrawlingTest").onCustomEvent("sailing:cargo-changed", ({ player, boat }) => changed.push([player, boat]));
  try {
    at.click(captain, starboard, "Operate");
    at.click(guest, starboard, "Operate");
    clickPanel(guest, starboard, 1);
    assert.equal(captain.varbits.get(19206), 1, "the captain's panel follows");
    assert.equal(guest.varbits.get(19206), 1);
    // The captain's roll catches four, the guest's one.
    withRandom([0, 0.7, 0.7, 0.999, 0, 0.7, 0, 0.999], () => at.tick(1));
    assert.deepEqual([storage.count(captain), storage.count(guest)], [4, 1]);
    at.click(guest, starboard, "Collect-from");
    prompts.at(-1).choose("Send to the cargo hold.");
    assert.deepEqual([storage.count(captain), storage.count(guest)], [4, 0], "only the guest's own");
    assert.equal(owned.cargo.filter(Boolean).length, 1);
    assert.equal(changed.length, 1);
    assert.ok(changed[0][0] === captain && changed[0][1] === owned, "an open hold shows it");
  } finally {
    at.leave();
  }
});

test("an Ironman's boat keeps others' fish out of its hold, and an Ironman aboard is asked first", () => {
  const at = sloopAt("Sunset Bay", { phase: 1110 });
  const { captain, boat, owned, hotspots: [starboard] } = at;
  const guest = boardGuest(at, sailor({ name: "guest" }));
  const sendToHold = () => {
    storage.add(guest, boat, RAW_KRILL, 3);
    at.click(guest, starboard, "Collect-from");
    prompts.at(-1).choose("Send to the cargo hold.");
  };
  try {
    setMode(captain, "ironman");
    sendToHold();
    assert.equal(owned.cargo.filter(Boolean).length, 0);
    assert.equal(storage.count(guest), 3);
    storage.discard(guest);

    setMode(captain, "none");
    setMode(guest, "ironman");
    // They have never built a net as good as this boat's cotton ones.
    guest.chat.length = 0;
    at.click(guest, starboard, "Operate");
    assert.match(guest.chat[0], /^As an Ironman, you need to have built/);
    PluginManager.emitCustomEvent("sailing:facility-built", { player: guest, facility: require("../plugins/skills/sailing/BoatFacilities.Sailing").facilityNamed("Cotton trawling net") });
    at.click(guest, starboard, "Operate");
    assert.equal(guest.chat[1], "You begin operating the trawling net...");

    sendToHold();
    const warning = prompts.at(-1);
    assert.equal(warning.title, "As an Ironman any items you deposit into another player's cargo hold cannot be reclaimed.");
    assert.equal(owned.cargo.filter(Boolean).length, 0);
    warning.choose("Proceed anyway, and don't ask again this session.");
    assert.equal(owned.cargo.filter(Boolean).length, 3);
    sendToHold();
    assert.equal(owned.cargo.filter(Boolean).length, 6, "not asked again");
  } finally {
    at.leave();
  }
});

test("an Ironman's own fish go into their own hold unasked, by the dialog and by the logout button", (t) => {
  const at = sloopAt("Sunset Bay", { phase: 1110 });
  const { captain, boat, owned, hotspots: [starboard] } = at;
  const inHold = () => owned.cargo.filter(Boolean).length;
  setMode(captain, "ironman");
  storage.add(captain, boat, RAW_KRILL, 3);
  at.click(captain, starboard, "Collect-from");
  prompts.at(-1).choose("Send to the cargo hold.");
  assert.deepEqual([inHold(), captain.chat.at(-1)], [3, "You empty the nets into the cargo hold."]);
  storage.add(captain, boat, RAW_KRILL, 2);
  assert.equal(leaving(t, captain).press(), true);
  assert.equal(inHold(), 5);
});

test("an Ironman needs the boat's best net built, whichever they use", () => {
  // The Wiki's own example (Trawling net 15434851): a hemp and a linen net.
  const at = atShoal("Sunset Bay", { facilities: [["Hemp trawling net", 1], ["Linen trawling net", 3], "Rosewood cargo hold"], phase: 1110 });
  const { hotspots: [, linen] } = at;
  const guest = boardGuest(at, sailor({ name: "guest" }));
  const { facilityNamed } = require("../plugins/skills/sailing/BoatFacilities.Sailing");
  const built = (name) => PluginManager.emitCustomEvent("sailing:facility-built", { player: guest, facility: facilityNamed(name) });
  const operate = () => {
    guest.chat.length = 0;
    at.click(guest, linen, "Operate");
    return guest.chat[0];
  };
  try {
    setMode(guest, "ironman");
    built("Linen trawling net");
    assert.match(operate(), /^As an Ironman, you need to have built/);
    built("Hemp trawling net");
    assert.match(operate(), /^You begin operating/);
    built("Rope trawling net");
    assert.match(operate(), /^You begin operating/, "a worse one later takes nothing away");
  } finally {
    at.leave();
  }
});

// Only a Group Ironman group shares nets and a hold: an Ironman can be in an ordinary group too.
for (const [captainMode, guestMode, group, expected] of [
  ["none", "none", undefined, { works: true, hold: "stored" }],
  ["ironman", "none", undefined, { works: true, hold: "refused" }],
  ["ironman", "none", "an ordinary group", { works: true, hold: "refused" }],
  ["none", "ironman", undefined, { works: false, hold: "warned" }],
  ["none", "ironman", "an ordinary group", { works: false, hold: "warned" }],
  ["ironman", "hardcore", "an ordinary group", { works: false, hold: "refused" }],
  ["group", "group", undefined, { works: false, hold: "refused" }],
  ["group", "group", "a Group Ironman group", { works: true, hold: "stored" }],
  ["group-hardcore", "group-unranked", "a Group Ironman group", { works: true, hold: "stored" }],
]) {
  test(`nets and hold, captain ${captainMode} and guest ${guestMode} in ${group ?? "no group"}`, (t) => {
    const at = sloopAt("Sunset Bay", { phase: 1110 });
    const { captain, boat, owned, hotspots: [starboard] } = at;
    const guest = boardGuest(at, sailor({ name: "guest" }));
    setMode(captain, captainMode);
    setMode(guest, guestMode);
    const inHold = () => owned.cargo.filter(Boolean).length;
    const check = () => {
      at.click(guest, starboard, "Operate");
      assert.equal(operateUnit.isWorking(guest), expected.works, "Operate");
      storage.add(guest, boat, RAW_KRILL, 3);
      at.click(guest, starboard, "Collect-from");
      const asked = prompts.length;
      prompts.at(-1).choose("Send to the cargo hold.");
      assert.equal(prompts.length > asked, expected.hold === "warned", "the warning");
      assert.equal(guest.chat.includes("You can't put fish into an Ironman's cargo hold."), expected.hold === "refused");
      assert.equal(inHold(), expected.hold === "stored" ? 3 : 0, "Collect-from");
      storage.discard(guest);
      owned.cargo.length = 0;
      storage.add(guest, boat, RAW_KRILL, 3);
      PluginManager.emitServerShutdown({ timestamp: 0 });
      assert.equal(inHold(), expected.hold === "stored" ? 3 : 0, "a shutdown");
      storage.discard(guest);
      owned.cargo.length = 0;
      storage.add(guest, boat, RAW_KRILL, 3);
      assert.equal(leaving(t, guest).press(), true);
      assert.equal(inHold(), expected.hold === "stored" ? 3 : 0, "the logout button");
    };
    try {
      if (group) grouped(group === "a Group Ironman group", captain, guest, check);
      else check();
    } finally {
      at.leave();
    }
  });
}

test("an Ironman who wants no more questions is asked none, whichever way they said it", () => {
  const at = sloopAt("Sunset Bay", { phase: 1110 });
  const guest = boardGuest(at, sailor({ name: "guest" }));
  setMode(guest, "ironman");
  const sendToHold = () => {
    storage.add(guest, at.boat, RAW_KRILL, 3);
    at.click(guest, at.hotspots[0], "Collect-from");
    prompts.at(-1).choose("Send to the cargo hold.");
  };
  try {
    sendToHold();
    prompts.at(-1).choose("Proceed anyway, and don't ask again.");
    sendToHold();
    assert.equal(at.owned.cargo.filter(Boolean).length, 6);
    assert.deepEqual([...guest.attributes].filter(([key]) => key.includes("warning-off")), [["sailing:ironman-hold-warning-off", true]],
      "the one that is saved");
  } finally {
    at.leave();
  }
});

test("letting go of a net and taking it again brings no roll forward", () => {
  const at = sloopAt("Sunset Bay", { phase: 1110 });
  const { captain, hotspots: [starboard] } = at;
  try {
    withRandom(MISS, () => {
      at.click(captain, starboard, "Operate");
      clickPanel(captain, starboard, 1);
      at.tick(1);
      assert.equal(captain.xp.length, 1);
      const rolls = [1, 2].map(() => {
        operateUnit.stop(captain);
        at.click(captain, starboard, "Operate");
        at.tick(1);
        return captain.xp.length;
      });
      assert.deepEqual(rolls, [1, 2], "none a tick after the first, and one after two");
    });
  } finally {
    at.leave();
  }
});

test("a roll goes by where the net and the shoal were a tick earlier", () => {
  // Sunset Bay's krill swim north, two tiles a tick, from tick 5 to 15 of the lap (rsprox 1004).
  for (const [north, rolls] of [[8 + 2, 0], [8, 1], [-8, 1], [-8 - 2, 0]]) {
    const at = sloopAt("Sunset Bay", { phase: 8 });
    const { captain, boat, shoal, hotspots: [starboard] } = at;
    try {
      withRandom(MISS, () => {
        [boat.angle, boat.heading] = [1024, 1024];
        at.click(captain, starboard, "Operate");
        clickPanel(captain, starboard, 1);
        const net = hookTile(boat, nets.netAt(boat, starboard).loc);
        boat.fineY += (shoal.boat.tileY + north - net.y) * 128;
        at.anchored = true;
        captain.xp.length = 0;
        at.tick(1);
        assert.equal(captain.xp.length, rolls, `${north} tiles north of it as the tick began`);
      });
    } finally {
      at.leave();
    }
  }
});

test("who works a net plays its idle while it is raised, and pulls on two ticks a roll", () => {
  // No recording has a player at a net: these are the crewmates' (rsprox 907), on a sloop's port net.
  const at = sloopAt("Sunset Bay", { phase: 1110 });
  const { captain, hotspots: [, port] } = at;
  try {
    at.click(captain, port, "Operate");
    captain.animations.length = 0;
    at.tick(2);
    assert.deepEqual(captain.animations, [13475, 13475]);
    clickPanel(captain, port, 1);
    captain.animations.length = 0;
    const played = [];
    withRandom(MISS, () => at.tick(6, () => played.push(captain.animations.splice(0))));
    assert.deepEqual(played, [[13474], [13474], [], [13474], [13474], []]);
    at.offset = 30;
    at.tick(2);
    captain.animations.length = 0;
    at.tick(3);
    assert.deepEqual(captain.animations, Array(3).fill(13474), "every tick without a shoal");
  } finally {
    at.leave();
  }
});

test("what a player does at a net shows on its tick, and a teleport ends the work at once", () => {
  const at = sloopAt("Sunset Bay", { phase: 1110 });
  const { captain, hotspots: [starboard] } = at;
  const { Animation } = require("../dist/game/model/Animation");
  try {
    at.click(captain, starboard, "Operate");
    captain.animations.length = 0;
    captain.animation = new Animation(829);
    at.tick(1);
    assert.deepEqual(captain.animations, [], "eating is seen");
    captain.animation = null;
    at.tick(1);
    assert.deepEqual(captain.animations.splice(0), [13452]);
    clickPanel(captain, starboard, 1);
    withRandom(MISS, () => at.tick(3));
    assert.ok(captain.xp.length > 0);

    captain.xp.length = 0;
    captain.animations.length = 0;
    captain.isTeleporting = true;
    captain.animation = new Animation(714);
    withRandom(MISS, () => at.tick(4));
    assert.equal(operateUnit.isWorking(captain), false);
    assert.deepEqual([captain.xp, captain.animations], [[], []], "no roll while it winds up, and no reset over it");
  } finally {
    captain.isTeleporting = false;
    captain.animation = null;
    at.leave();
  }
});

test("a knife cuts fish beside a net, and both go on (video _sWbT4kc-DU, 221 to 236 s)", () => {
  const at = sloopAt("Sunset Bay", { phase: 1110 });
  const { captain, hotspots: [starboard] } = at;
  try {
    at.click(captain, starboard, "Operate");
    clickPanel(captain, starboard, 1);
    withRandom(MISS, () => at.tick(1));
    const [knife, marlin] = [new Item(KNIFE, 1), new Item(RAW_MARLIN, 4)];
    for (const item of [knife, marlin]) captain.getInventory().addItem(item);
    captain.xp.length = 0;
    withRandom(MISS, () => {
      PluginManager.emitItemOnItem({
        player: captain, usedItem: knife, usedItemId: KNIFE, usedWithItem: marlin, usedWithItemId: RAW_MARLIN, handled: false,
      });
      at.tick(9);
    });
    const count = (skill, xp) => captain.xp.filter(([name, amount]) => name === skill && amount === xp).length;
    assert.deepEqual([count("Cooking", 2), count("Sailing", 15), captain.xp.length], [4, 3, 7], "every three ticks each");
    assert.equal(captain.getInventory().getAmount(FINE_FISH_OFFCUTS), 4);
    assert.equal(operateUnit.isWorking(captain), true);
  } finally {
    at.leave();
  }
});

test("an error at one player's net ends their work alone, and keeps their fish", (t) => {
  const at = sloopAt("Sunset Bay", { phase: 1110 });
  const { captain, boat, hotspots: [starboard] } = at;
  const guest = boardGuest(at, sailor({ name: "guest" }));
  const logged = t.mock.method(console, "error", () => {});
  try {
    for (const player of [captain, guest]) at.click(player, starboard, "Operate");
    clickPanel(captain, starboard, 1);
    storage.add(captain, boat, RAW_KRILL, 7);
    t.mock.method(captain, "getSkillManager", () => { throw new Error("broken"); });
    guest.xp.length = 0;
    withRandom(MISS, () => at.tick(4));
    assert.deepEqual(guest.xp, [["Sailing", 15], ["Sailing", 15]]);
    assert.equal(logged.mock.callCount(), 1, "once: the work is dropped");
    assert.equal(captain.varbits.get(19103), 0);
    assert.equal(storage.count(captain), 7);
  } finally {
    t.mock.restoreAll();
    at.leave();
  }
});

test("a net takes its Sailing level each time, and a shoal its Fishing level", () => {
  const captain = sailor({ levels: { Sailing: 84, Fishing: 68 } });
  const at = sloopAt("Sunset Bay", { captain, phase: 1110 });
  const { hotspots: [starboard] } = at;
  try {
    at.click(captain, starboard, "Operate");
    clickPanel(captain, starboard, 1);
    captain.chat.length = 0;
    at.tick(6);
    assert.deepEqual(captain.chat, ["You need a Fishing level of 69 to catch fish from the nearby giant krill shoal."]);
    assert.deepEqual(captain.xp, []);
    // A boost that wears off ends the work.
    captain.levels.Fishing = 99;
    captain.levels.Sailing = 83;
    captain.chat.length = 0;
    at.tick(1);
    assert.deepEqual(captain.chat, ["You need a Sailing level of 84 to operate this trawling net."]);
    assert.equal(captain.varbits.get(19103), 0);
    at.click(captain, starboard, "Operate");
    at.tick(3);
    assert.deepEqual(captain.xp, []);
    // Nor does the net move, by its own options or, for who works it, the side panel.
    const moves = (move) => {
      captain.chat.length = 0;
      move();
      assert.deepEqual([captain.chat, nets.depthOf(at.boat, starboard)], [["You need a Sailing level of 84 to operate this trawling net."], 1]);
    };
    for (const option of ["Lower", "Raise"]) moves(() => at.click(captain, starboard, option));
    captain.levels.Sailing = 84;
    at.click(captain, starboard, "Operate");
    captain.levels.Sailing = 83;
    for (const button of [1, 2]) moves(() => clickPanel(captain, starboard, button));
  } finally {
    at.leave();
  }
});

test("a player who dies at a net lets go of it", () => {
  const at = sloopAt("Sunset Bay", { phase: 1110 });
  const { captain, hotspots: [starboard] } = at;
  try {
    at.click(captain, starboard, "Operate");
    clickPanel(captain, starboard, 1);
    captain.getHitpoints = () => 0;
    withRandom(MISS, () => at.tick(4));
    assert.deepEqual([operateUnit.isWorking(captain), captain.xp], [false, []]);
  } finally {
    at.leave();
  }
});

test("walking off ends the work, not the store; every way off the boat ends both", () => {
  const { Location } = require("../dist/game/model/Location");
  const leaveBy = {
    disembark: (at) => Sailing.disembark(at.captain, "the_pandemonium"),
    teleport: (at) => at.captain.moveTo(new Location(3222, 3218, 0)),
    sinking: (at) => Sailing.escape(at.captain),
    disconnect: (at) => {
      Sailing.onLogout?.(at.captain);
      PluginManager.emitPlayerLogout({ player: at.captain });
    },
  };
  for (const [way, leave] of Object.entries(leaveBy)) {
    const at = sloopAt("Sunset Bay", { phase: 1110 });
    const { captain, boat, hotspots: [starboard] } = at;
    const guest = boardGuest(at, sailor({ name: "guest" }));
    try {
      for (const player of [captain, guest]) {
        at.click(player, starboard, "Operate");
        storage.add(player, boat, RAW_KRILL, 7);
      }
      const here = captain.getLocation();
      captain.setLocation(new Location(here.getX() + 1, here.getY(), 0));
      at.tick(1);
      assert.equal(captain.varbits.get(19103), 0, `${way}: walked off`);
      assert.equal(storage.count(captain), 7);
      captain.setLocation(here);
      at.click(captain, starboard, "Operate");
      const cargo = at.owned.cargo;
      if (way === "disembark") {
        const dock = Sailing.getDock("the_pandemonium").mooring;
        [boat.fineX, boat.fineY] = [dock.fineX, dock.fineY];
      }
      leave(at);
      assert.equal(storage.count(captain), 0, `${way}: discarded`);
      assert.equal(captain.varbits.get(19103), 0, way);
      assert.equal(cargo.filter(Boolean).length, 0, `${way}: none of it saved`);
      assert.equal(storage.count(guest), 0, `${way}: the guest's too`);
    } finally {
      storage.discard(guest);
      at.leave();
    }
  }
});

/** What a player needs to leave the world, by the logout button (`press`) or any other way (`drop`), as World.process has it. */
function leaving(t, player) {
  let source = null;
  let refusal = null;
  Object.assign(player, {
    isPlayerBot: () => false,
    logoutRefusal: () => refusal,
    setDisconnectSource: (next) => { source ??= next; },
    getDisconnectSource: () => source,
    getSession: () => ({ getChannel: () => ({ connected: true }), refuseLogout: () => player.chat.push("refused"), logout() {} }),
  });
  t.mock.method(World.players, "remove", (one) => {
    Sailing.onLogout(one);
    PluginManager.emitPlayerLogout({ player: one });
  });
  const remove = () => {
    const at = World.removePlayerQueue.indexOf(player);
    if (at < 0) return false;
    World.removePlayerQueue.splice(at, 1);
    World.deregister(player);
    return true;
  };
  return {
    refuse: (line) => { refusal = line; },
    /** Whether the press took the player out of the world. */
    press: () => { World.answerLogoutRequest(player); return remove(); },
    drop: (how) => { player.setDisconnectSource(how); World.removePlayerQueue.push(player); return remove(); },
  };
}

test("the logout button puts the fish into the hold as the player leaves, as far as there is room", (t) => {
  const at = sloopAt("Sunset Bay", { phase: 1110 });
  const { captain, boat, owned } = at;
  const { press, refuse } = leaving(t, captain);
  const inHold = () => owned.cargo.filter((slot) => slot?.id === RAW_KRILL).length;
  owned.cargo.push(...Array(236).fill(null).map(() => ({ id: RAW_MARLIN, amount: 1 })));
  storage.add(captain, boat, RAW_KRILL, 9);
  const stays = (why) => {
    assert.equal(press(), false, why);
    assert.deepEqual([storage.count(captain), inHold()], [9, 0], why);
    World.processCycle++;
  };
  refuse("You can't log out until 10 seconds after the end of combat.");
  stays("in combat");
  refuse(null);
  try {
    // As Deadman's timer does, whichever of the two hears the press first.
    for (const when of ["before", "after"]) {
      holds[when] = true;
      stays(`held back ${when}`);
      holds[when] = false;
    }
  } finally {
    Object.assign(holds, { before: false, after: false });
  }
  assert.equal(press(), true);
  assert.deepEqual([storage.count(captain), inHold()], [0, 4], "four slots were left");
});

test("a lost connection or a kick puts nothing into the hold, not even after a logout that was held back", (t) => {
  // A kick is a logout to the server (Player.requestLogout), but nobody pressed the button on that tick.
  for (const [how, ticks] of [["socket_close", 0], ["logout", 1]]) {
    const at = sloopAt("Sunset Bay", { phase: 1110 });
    const { captain, boat, owned } = at;
    const { press, drop } = leaving(t, captain);
    storage.add(captain, boat, RAW_KRILL, 9);
    holds.after = true;
    try {
      assert.equal(press(), false);
    } finally {
      holds.after = false;
    }
    World.processCycle += ticks;
    assert.equal(drop(how), true);
    assert.deepEqual([storage.count(captain), owned.cargo.filter(Boolean).length], [0, 0], how);
    t.mock.restoreAll();
  }
});

test("a guest's logout fills the captain's hold, but not with an Ironman's fish or an Ironman's hold", (t) => {
  for (const [who, stored] of [[undefined, 3], ["guest", 0], ["captain", 0]]) {
    const at = sloopAt("Sunset Bay", { phase: 1110 });
    const guest = boardGuest(at, sailor({ name: "guest" }));
    try {
      if (who) setMode({ guest, captain: at.captain }[who], "ironman");
      storage.add(guest, at.boat, RAW_KRILL, 3);
      assert.equal(leaving(t, guest).press(), true);
      assert.deepEqual([storage.count(guest), at.owned.cargo.filter(Boolean).length], [0, stored], `Ironman: ${who}`);
    } finally {
      at.leave();
      t.mock.restoreAll();
    }
  }
});

test("a shutdown puts everyone's fish into the hold, as far as there is room, whatever goes wrong with one player's", (t) => {
  const { Location } = require("../dist/game/model/Location");
  const at = sloopAt("Sunset Bay", { phase: 1110 });
  const { captain, boat, owned } = at;
  const [broken, ashore, guest] = ["broken", "ashore", "guest"].map((name) => boardGuest(at, sailor({ name })));
  const everyone = [broken, ashore, captain, guest];
  const logged = t.mock.method(console, "error", () => {});
  const aboard = BoatManager.getBoatAboard.bind(BoatManager);
  try {
    owned.cargo.push(...Array(228).fill(null).map(() => ({ id: RAW_MARLIN, amount: 1 })));
    for (const player of everyone) storage.add(player, boat, RAW_KRILL, 9);
    ashore.moveTo(new Location(3222, 3218, 0));
    t.mock.method(BoatManager, "getBoatAboard", (player) => {
      if (player === broken) throw new Error("broken");
      return aboard(player);
    });
    PluginManager.emitServerShutdown({ timestamp: 0 });
    assert.equal(owned.cargo.filter((slot) => slot?.id === RAW_KRILL).length, 12);
    assert.deepEqual([ashore, captain, guest].map(storage.count), [0, 0, 6], "twelve slots were left");
    assert.equal(logged.mock.callCount(), 1);
  } finally {
    t.mock.restoreAll();
    for (const player of everyone) storage.discard(player);
    at.leave();
  }
});

test("going ashore with fish in the nets warns first, the captain and a guest alike", () => {
  const at = sloopAt("Sunset Bay", { phase: 1110 });
  const { captain, boat } = at;
  const guest = boardGuest(at, sailor({ name: "guest" }));
  try {
    for (const player of [guest, captain]) {
      storage.add(player, boat, RAW_KRILL, 1);
      clickAshore(at, player);
      const [box, question] = [...player.boxes.at(-1).getDialogues().values()];
      assert.equal(box.getText(), "You have fish in the trawling nets. If you leave, they will be discarded.");
      question.send(player);
      prompts.at(-1).choose("Stay on the boat.");
      TaskManager.process();
      assert.equal(BoatManager.getBoatAboard(player), boat);
      assert.equal(storage.count(player), 1);
      prompts.at(-1).choose("Leave anyway.");
      TaskManager.process();
      assert.equal(BoatManager.getBoatAboard(player), undefined);
      assert.equal(storage.count(player), 0);
    }
  } finally {
    at.leave();
  }
});

test("the nets rest for whoever goes ashore, and all of them for the captain, until they land or stay after all", (t) => {
  const at = sloopAt("Sunset Bay", { phase: 1110 });
  const { captain, boat, hotspots } = at;
  const guest = boardGuest(at, sailor({ name: "guest" }));
  const port = dockAtShoal(t);
  /** Whose nets caught something over `ticks` ticks, all empty before; `click` comes in the first of them. */
  const catching = (ticks, click) => {
    for (const player of [captain, guest]) {
      storage.discard(player);
      player.xp.length = 0;
    }
    at.tick(1, undefined, click);
    at.tick(ticks - 1);
    return [captain, guest].filter((player) => {
      assert.equal(storage.count(player) > 0, player.xp.length > 0, "neither fish nor XP without the other");
      return storage.count(player) > 0;
    }).map((player) => player.getUsername());
  };
  try {
    for (const [i, player] of [captain, guest].entries()) {
      at.click(player, hotspots[i], "Operate");
      at.click(player, hotspots[i], "Lower");
    }
    withRandom([0.01], () => {
      assert.deepEqual(catching(6), ["sailor", "guest"]);
      port.wait = 5;
      const clicked = World.processCycle + 1;
      assert.deepEqual(catching(6, () => port.disembark(captain)), []);
      at.tick(1);
      assert.deepEqual(port.landed.splice(0), [clicked + 6]);
      // Any tick of the nets' three: the landing without a wait is a tick long.
      port.wait = 0;
      for (let beat = 0; beat < 3; beat++) {
        assert.deepEqual(catching(1, () => port.disembark(captain)), [], `beat ${beat}`);
        at.tick(4);
        assert.equal(port.landed.splice(0).length, 1);
        assert.ok(!catching(1, () => port.disembark(guest)).includes("guest"), `beat ${beat}`);
        at.tick(3);
        assert.equal(port.landed.splice(0).length, 1);
      }
      // The boat drifts off while the player waits: they stay aboard, and the nets catch again.
      port.wait = 5;
      assert.deepEqual(catching(2, () => port.disembark(captain)), []);
      assert.ok(storage.restsForLanding(captain, boat));
      port.off = true;
      at.tick(5);
      assert.deepEqual(port.landed, []);
      assert.deepEqual(catching(6), ["sailor", "guest"]);
      // Neither a landing that never came to an end nor the boat it was from matters to the next boat.
      storage.setLanding(captain, boat);
      assert.ok(storage.restsForLanding(guest, boat));
      at.leave();
      const next = sloopAt("Sunset Bay", { captain });
      assert.ok(!storage.restsForLanding(captain, next.boat));
      next.leave();
    });
  } finally {
    at.leave();
  }
});

test("going ashore with empty nets asks nothing", () => {
  const at = sloopAt("Sunset Bay", { phase: 1110 });
  const { captain } = at;
  try {
    clickAshore(at, captain);
    assert.deepEqual(captain.boxes, []);
    assert.equal(BoatManager.getBoatAboard(captain), undefined);
  } finally {
    at.leave();
  }
});

test("the cargo hold refuses whoever works a net on the click, from every net, and the work goes on", () => {
  const OPEN = 1;
  const DEPOSIT_ALL = 2;
  const busy = "You cannot do that while operating a boat facility.";
  for (const options of [{ type: "sloop", facilities: [["Cotton trawling net", 1], ["Cotton trawling net", 3], "Rosewood cargo hold"] },
    { type: "skiff", facilities: ["Cotton trawling net", "Oak cargo hold"] }]) {
    const at = atShoal("Sunset Bay", { phase: 1110, ...options });
    const { captain, boat, hotspots } = at;
    try {
      const guest = boardGuest(at, sailor({ name: "guest" }));
      const locOn = (hotspot) => BoatManager.getSpec(boat).locs.find((loc) => loc.hotspot === hotspot);
      const hold = locOn(hotspots.at(-1));
      const { actions } = CacheDefinitions.getObject(CacheDefinitions.getObject(hold.id).transforms[0]);
      assert.deepEqual([actions[OPEN - 1], actions[DEPOSIT_ALL - 1]], ["Open", "Deposit-all"]);
      for (const player of [captain, guest]) {
        const click = onFeet(player, boat);
        player.getInventory().addItem(new Item(RAW_KRILL, 1));
        for (const net of hotspots.slice(0, -1).map(locOn)) {
          click.stand(3, 5);
          click(net, OPTIONS.Operate);
          assert.deepEqual([click.where(), operateUnit.isWorking(player)], [[net.x, net.y], true]);
          for (const option of [OPEN, DEPOSIT_ALL]) {
            player.chat.length = 0;
            click(hold, option);
            withRandom(MISS, () => at.tick(2));
            assert.deepEqual([player.chat, click.where(), operateUnit.isWorking(player)], [[busy], [net.x, net.y], true]);
          }
        }
        assert.deepEqual([player.getInterfaceId(), player.getInventory().getAmount(RAW_KRILL)], [-1, 1]);
      }
      const click = onFeet(captain, boat);
      click.stand(3, 5);
      at.tick(1);
      click(hold, OPEN);
      assert.equal(captain.getInterfaceId(), 943, "open to whoever let go");
    } finally {
      at.leave();
    }
  }
});

test("five minutes without a click or a key end the work; any other click keeps it going", () => {
  const at = sloopAt("Sunset Bay", { phase: 1110 });
  const { captain, hotspots: [starboard] } = at;
  const numb = "<col=ef1020>Your hands grow numb from holding the net in place for a long time without moving.</col>";
  try {
    withRandom(MISS, () => {
      at.click(captain, starboard, "Operate");
      captain.lastInputCycle = World.processCycle;
      at.tick(400);
      // Something else in the client, such as a tab.
      captain.lastInputCycle = World.processCycle;
      at.tick(499);
      assert.equal(captain.varbits.get(19103), starboard + 1);
      assert.ok(!captain.chat.includes(numb));
      at.tick(1);
    });
    assert.equal(captain.chat.at(-1), numb);
    assert.equal(captain.varbits.get(19103), 0);
  } finally {
    at.leave();
  }
});
