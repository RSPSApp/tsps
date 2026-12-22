// Run after `yarn build`: node --test tests/sailing-chum.test.cjs
// Chum stations: baiting a shoal, by a player and by a crewmate, and cutting fish (docs/deep-sea-trawling.md, Chum stations).
const assert = require("node:assert/strict");
const { before, mock, test } = require("node:test");
const {
  start, sailor, atShoal, boardGuest, clickLoc, useOnLoc, clickPanel, withRandom, worldSpeed, plain, crewmates, assign, BoatManager, PluginManager,
  Sailing, TaskManager,
} = require("./helpers/trawling.cjs");
const { Item } = require("../dist/game/model/Item");
const { hookTile } = require("../plugins/skills/sailing/Salvaging.Sailing");
const storage = require("../plugins/skills/sailing/trawling/Storage.Trawling");
const { mixed } = require("../plugins/skills/sailing/data/shoals.json");

const FISH_OFFCUTS = 11334;
const FINE_FISH_OFFCUTS = 32307;
const RAW_MARLIN = 32349;
const RAW_SHARK = 383;
const RAW_KRILL = 32309;
const MARLIN_SCALES = 32362;
const JOLLY_JIM = 4;
const JENKINS = 10;

/** What comes of a fish used on a station on a world with Cooking off. */
let withoutCooking;
before(() => start({ withoutCooking: () => { withoutCooking = cutShark(); } }));

const operate = (at, player, hotspot) =>
  clickLoc(player, at.boat, BoatManager.getSpec(at.boat).locs.find((loc) => loc.hotspot === hotspot), 1);
const hold = (owned, ...items) => owned.cargo.push(...items.map(([id, amount]) => ({ id, amount })));
const inHold = (owned, id) => owned.cargo.find((slot) => slot?.id === id)?.amount ?? 0;

test("Operate spreads one offcut for the stop, from the inventory first and then the captain's hold", () => {
  // Yellowfin take either offcut: the Crown Jewel's third stop, ticks 181 to 281 of the lap.
  const at = atShoal("The Crown Jewel", { facilities: ["Chum spreader"], phase: 183 });
  const { captain, owned, shoal, hotspots: [station] } = at;
  const guest = boardGuest(at, sailor({ name: "guest" }));
  const changed = [];
  PluginManager.createApi("ChumTest").onCustomEvent("sailing:cargo-changed", ({ player, boat }) => changed.push([player, boat]));
  try {
    operate(at, captain, station);
    assert.equal(captain.chat.at(-1), "You need some fish offcuts or fine fish offcuts to bait that shoal.");
    hold(owned, [FINE_FISH_OFFCUTS, 5]);
    operate(at, captain, station);
    assert.equal(changed.length, 1);
    assert.ok(changed[0][0] === captain && changed[0][1] === owned, "an open hold shows it");
    assert.equal(captain.chat.at(-1), "You bait a nearby yellowfin shoal with some fine fish offcuts.");
    assert.equal(inHold(owned, FINE_FISH_OFFCUTS), 4);
    assert.equal(captain.animations.at(-1), 13436);
    const { x, y } = BoatManager.getSpec(at.boat).locs.find((loc) => loc.hotspot === station);
    const sound = [2444, at.boat.deckBaseX + x, at.boat.deckBaseY + y, 1, 1, 15, 5, 2];
    assert.deepEqual([captain.sounds, guest.sounds], [[sound], [sound]], "for everyone aboard (rsprox 907)");
    operate(at, captain, station);
    assert.equal(inHold(owned, FINE_FISH_OFFCUTS), 4, "once a stop");

    // Each player for themselves, and the hold is the captain's.
    assert.deepEqual([...shoal.baited], [captain]);
    operate(at, guest, station);
    assert.equal(guest.chat.at(-1), "You need some fish offcuts or fine fish offcuts to bait that shoal.");
    guest.getInventory().addItem(new Item(FISH_OFFCUTS, 3));
    operate(at, guest, station);
    assert.equal(guest.chat.at(-1), "You bait a nearby yellowfin shoal with some fish offcuts.");
    assert.equal(guest.getInventory().getAmount(FISH_OFFCUTS), 2);
    assert.equal(inHold(owned, FINE_FISH_OFFCUTS), 4);

    // It lasts while the shoal swims on, until it stops again (at 318).
    at.runTo(317);
    assert.deepEqual([...shoal.baited], [captain, guest]);
    at.tick(1);
    assert.deepEqual([...shoal.baited], []);
    // A click on the next tick comes before the shoal's turn, and counts for the whole stop.
    operate(at, guest, station);
    at.tick(1);
    assert.deepEqual([shoal.at.elapsed, guest.getInventory().getAmount(FISH_OFFCUTS), [...shoal.baited]], [1, 1, [guest]]);
    at.offset = 30;
    at.tick(1);
    at.tick(1);
    operate(at, captain, station);
    assert.equal(captain.chat.at(-1), "There are no nearby shoals to bait.");
  } finally {
    at.leave();
  }
});

test("a player's bait reaches a shoal eight tiles off where they see it", () => {
  // Sunset Bay's krill swim north, two tiles a tick, from tick 5 to 15 of the lap.
  const at = atShoal("Sunset Bay", { facilities: ["Chum station"], phase: 8 });
  const { captain, boat, owned, shoal, hotspots: [station] } = at;
  try {
    hold(owned, [FISH_OFFCUTS, 1]);
    const { y } = hookTile(boat, BoatManager.getSpec(boat).locs.find((loc) => loc.hotspot === station));
    boat.fineY += (shoal.boat.tileY + 9 - y) * 128;
    operate(at, captain, station);
    assert.equal(captain.chat.at(-1), "There are no nearby shoals to bait.");
    boat.fineY -= 128;
    operate(at, captain, station);
    assert.equal(captain.chat.at(-1), "You bait a nearby giant krill shoal with some fish offcuts.");
  } finally {
    at.leave();
  }
});

test("a halibut shoal takes fine offcuts only, which the basic station cannot spread", () => {
  for (const [name, line] of [
    ["Chum station", "This chum station can't spread the fine fish offcuts that shoal wants."],
    ["Advanced chum station", "You bait a nearby halibut shoal with some fine fish offcuts."],
  ]) {
    const at = atShoal("Port Roberts", { facilities: [name], phase: 65 });
    const { captain, owned, hotspots: [station] } = at;
    try {
      hold(owned, [FISH_OFFCUTS, 5], [FINE_FISH_OFFCUTS, 5]);
      operate(at, captain, station);
      assert.equal(captain.chat.at(-1), line);
      assert.equal(inHold(owned, FISH_OFFCUTS), 5);
    } finally {
      at.leave();
    }
  }
});

test("a mixed shoal takes the bait of the species it was", () => {
  // A glistening shoal's bluefin and marlin alone would want the fine ones.
  const at = atShoal("The Crown Jewel", { facilities: ["Chum station"], phase: 183 });
  const { captain, owned, shoal, hotspots: [station] } = at;
  const { kind } = shoal;
  try {
    hold(owned, [FISH_OFFCUTS, 1]);
    [shoal.mixed, shoal.kind] = ["glistening", mixed.glistening];
    operate(at, captain, station);
    assert.equal(captain.chat.at(-1), "You bait a nearby glistening shoal with some fish offcuts.");
  } finally {
    [shoal.mixed, shoal.kind] = [undefined, kind];
    at.leave();
  }
});

test("a baited shoal gives its baiter one more fish for each five they catch", () => {
  const at = atShoal("Sunset Bay", { facilities: ["Chum spreader", ["Cotton trawling net", 1]], phase: 1110 });
  const { captain, owned, shoal, hotspots: [station, net] } = at;
  try {
    hold(owned, [FISH_OFFCUTS, 1]);
    const caught = () => {
      at.tick(3);
      const before = storage.count(captain);
      // Success, no rare fish, 3 fish, then 0.59 against the bait's 60%.
      withRandom([0, 0.9, 0.5, 0.59, 0.999], () => at.tick(3));
      return storage.count(captain) - before;
    };
    at.click(captain, net, "Operate");
    clickPanel(captain, net, 1);
    withRandom([0.999], () => at.tick(1));
    const fish = [caught()];
    // Another's bait is theirs alone (since 15 July 2026).
    shoal.baited.add(sailor({ name: "guest" }));
    fish.push(caught());
    operate(at, captain, station);
    assert.equal(captain.varbits.get(19103), 0, "off the net for it");
    at.click(captain, net, "Operate");
    fish.push(caught());
    assert.deepEqual(fish, [3, 3, 4]);
  } finally {
    at.leave();
  }
});

test("a station takes its Sailing and Fishing level", () => {
  const captain = sailor({ levels: { Sailing: 68, Fishing: 67 } });
  const at = atShoal("Sunset Bay", { captain, facilities: ["Advanced chum station"], phase: 1110 });
  const { owned, hotspots: [station] } = at;
  try {
    hold(owned, [FISH_OFFCUTS, 1]);
    operate(at, captain, station);
    assert.equal(captain.chat.at(-1), "You need a Fishing level of 68 to operate this chum station.");
    captain.levels = { ...captain.levels, Fishing: 68, Sailing: 67 };
    operate(at, captain, station);
    assert.equal(captain.chat.at(-1), "You need a Sailing level of 68 to operate this chum station.");
    assert.equal(inHold(owned, FISH_OFFCUTS), 1);
  } finally {
    at.leave();
  }
});

test("a crewmate baits each stop for the captain from the hold, and says when it has none", () => {
  const at = atShoal("Port Roberts", { facilities: ["Chum spreader"], crew: [JOLLY_JIM], phase: 20 });
  const { captain, owned, shoal, hotspots: [station] } = at;
  try {
    hold(owned, [FISH_OFFCUTS, 9], [FINE_FISH_OFFCUTS, 2]);
    // The shoal is on its way to its second stop (tick 61): baited as they meet it, and again on the tick after it stops (rsprox 907
    // ticks 1504 and 1505, 3884 and 3885).
    withRandom([0.999], () => {
      const { said, played } = at.assign(0, station);
      assert.deepEqual(plain(captain.chat).filter((line) => line.includes("baited")),
        ["Jolly Jim has baited a nearby halibut shoal with some fine fish offcuts."]);
      assert.match(captain.chat.find((line) => line.includes("baited")), /^<col=3366ff>/);
      assert.ok(shoal.baited.has(captain));
      assert.ok(played.some(([, seq]) => seq === 13436));
      assert.ok(said.includes("Urgh, the smell is atrocious!"));
      at.runTo(61);
      assert.equal(inHold(owned, FINE_FISH_OFFCUTS), 1);
      at.tick(1);
      assert.equal(inHold(owned, FINE_FISH_OFFCUTS), 0);
      assert.equal(inHold(owned, FISH_OFFCUTS), 9);
      // The third stop, with none left.
      at.runTo(183);
      captain.chat.length = 0;
      const asked = [];
      at.tick(24, (now) => {
        if (captain.chat.splice(0).includes("Your crewmate on the chum station can't find any offcuts in the cargo hold.")) asked.push(now);
      });
      assert.equal(asked.length, 3);
      assert.deepEqual(asked.slice(1).map((now, i) => now - asked[i]), [11, 11]);
      assert.ok(said.includes("I can't find any offcuts in the cargo hold."));
    });
  } finally {
    at.leave();
  }
});

test("a crewmate sent to rest baits no more", () => {
  const at = atShoal("Sunset Bay", { facilities: ["Chum spreader"], crew: [JOLLY_JIM], phase: 1110 });
  const { captain, boat, owned, shoal, hotspots: [station] } = at;
  try {
    hold(owned, [FISH_OFFCUTS, 9]);
    const { member } = at.assign(0, station);
    assert.equal(inHold(owned, FISH_OFFCUTS), 8);
    assign.order(captain, boat, owned, member, { label: "Idle", position: crewmates.POSITION.IDLE });
    // As at a next stop.
    shoal.baited.clear();
    withRandom([0.999], () => at.tick(15));
    assert.equal(inHold(owned, FISH_OFFCUTS), 8);
  } finally {
    at.leave();
  }
});

test("a crewmate baits on the tick the shoal comes into reach, and only what the captain could", () => {
  // Sunset Bay's krill swim north, two tiles a tick, from tick 5 to 15 of the lap (rsprox 907 tick 3881 for the bait).
  const captain = sailor({ levels: { Fishing: 67 } });
  const at = atShoal("Sunset Bay", { captain, facilities: ["Advanced chum station"], crew: [JOLLY_JIM], phase: 1110 });
  const { boat, owned, shoal, hotspots: [station] } = at;
  try {
    hold(owned, [FISH_OFFCUTS, 9]);
    at.assign(0, station);
    at.offset = 40;
    const approach = () => {
      at.runTo(7);
      at.anchored = true;
      const { x, y } = hookTile(boat, BoatManager.getSpec(boat).locs.find((loc) => loc.hotspot === station));
      boat.fineX += (shoal.boat.tileX - x) * 128;
      boat.fineY += (shoal.boat.tileY + 12 - y) * 128;
      const left = [];
      at.tick(3, () => left.push(inHold(owned, FISH_OFFCUTS)));
      at.anchored = false;
      at.tick(1);
      return left;
    };
    withRandom([0.999], () => {
      // The advanced station takes Fishing 68 and Sailing 68.
      assert.deepEqual(approach(), [9, 9, 9]);
      Object.assign(captain.levels, { Fishing: 68, Sailing: 67 });
      assert.deepEqual(approach(), [9, 9, 9]);
      captain.levels.Sailing = 68;
      assert.deepEqual(approach(), [9, 8, 8], "ten tiles off, then eight");
    });
  } finally {
    at.leave();
  }
});

test("an error at a crewmate's station ends their work there, not the tick", (t) => {
  const at = atShoal("Sunset Bay", { facilities: ["Chum spreader"], crew: [JOLLY_JIM], phase: 1110 });
  const { captain, hotspots: [station] } = at;
  const logged = t.mock.method(console, "error", () => {});
  try {
    const { member } = at.assign(0, station);
    member.npc.forceChat = () => { throw new Error("broken"); };
    captain.chat.length = 0;
    withRandom([0.999], () => at.tick(30));
    assert.equal(logged.mock.callCount(), 1);
    assert.equal(captain.chat.length, 1, "asked for offcuts once");
  } finally {
    at.leave();
  }
});

test("baiting leaves the crewmate at the station, and ends the baiter's own work only once an offcut is spread", () => {
  for (const guest of [false, true]) {
    const at = atShoal("Sunset Bay", { facilities: ["Advanced chum station", ["Cotton trawling net", 1]], crew: [JENKINS], phase: 1110 });
    const { captain, shoal, hotspots: [station, net] } = at;
    const player = guest ? boardGuest(at, sailor({ name: "guest" })) : captain;
    const offcuts = () => player.getInventory().getAmount(FISH_OFFCUTS);
    /** Operate, with what it is answered with and what comes of the crewmate's and the player's work. */
    const bait = () => {
      operate(at, player, station);
      return [player.chat.at(-1), member.position === crewmates.POSITION.HOTSPOT0 + station, player.varbits.get(19103) === net + 1];
    };
    const { member } = at.assign(0, station);
    try {
      at.click(player, net, "Operate");
      assert.deepEqual(bait(), ["You need some fish offcuts or fine fish offcuts to bait that shoal.", true, true]);
      player.getInventory().addItem(new Item(FISH_OFFCUTS, 2));
      for (const [skill, level] of [["Fishing", 68], ["Sailing", 68]]) {
        player.levels[skill] = level - 1;
        assert.deepEqual(bait(), [`You need a ${skill} level of ${level} to operate this chum station.`, true, true]);
        player.levels[skill] = 99;
      }
      shoal.baited.add(player);
      assert.deepEqual(bait(), ["You have already baited that shoal.", true, true]);
      shoal.baited.delete(player);
      at.offset = 30;
      withRandom([0.999], () => at.tick(2));
      assert.deepEqual(bait(), ["There are no nearby shoals to bait.", true, true]);
      at.offset = 0;
      withRandom([0.999], () => at.tick(2));
      assert.equal(offcuts(), 2);
      assert.deepEqual(bait(), ["You bait a nearby giant krill shoal with some fish offcuts.", true, false]);
      assert.equal(offcuts(), 1);
      // Still at work there: they bait the next stop for the captain.
      hold(at.owned, [FISH_OFFCUTS, 1]);
      shoal.baited.clear();
      withRandom([0.999], () => at.tick(1));
      assert.deepEqual([...shoal.baited], [captain]);
    } finally {
      at.leave();
    }
  }
});

test("a raw fish used on a station cuts its kind two, three or four a tick, with one XP drop a lot", () => {
  let produced = [];
  PluginManager.createApi("test").onCustomEvent("skills:produced", ({ itemId, amount, xp, kind }) => produced.push([itemId, amount, xp, kind]));
  const cutAt = (name, count) => {
    produced = [];
    const at = atShoal("Sunset Bay", { facilities: [name], phase: 1110 });
    const { captain, boat, hotspots: [station] } = at;
    const loc = BoatManager.getSpec(boat).locs.find((one) => one.hotspot === station);
    try {
      captain.getInventory().addItem(new Item(RAW_MARLIN, count));
      withRandom([0.999], () => {
        assert.equal(useOnLoc(captain, boat, loc, RAW_MARLIN), true);
        // Used again while they cut: no faster.
        useOnLoc(captain, boat, loc, RAW_MARLIN);
        assert.equal(captain.xp.length, 1, "the first lot at once");
        at.tick(1);
        assert.equal(captain.xp.length, 2, "and one a tick");
        at.tick(5);
      });
      assert.equal(captain.getInventory().getAmount(FINE_FISH_OFFCUTS), count);
      // What counts the offcuts, as a league task does, has each lot's number and XP.
      assert.deepEqual(captain.xp, produced.map(([, , xp]) => ["Cooking", xp]));
      return produced;
    } finally {
      at.leave();
    }
  };
  // P27vxnrrLTI at 425 s: lots of four for 8 XP, and the last two for 4.
  const lot = (count) => [FINE_FISH_OFFCUTS, count, 2 * count, "fish-offcuts"];
  assert.deepEqual(cutAt("Chum spreader", 10), [lot(4), lot(4), lot(2)]);
  assert.deepEqual(cutAt("Advanced chum station", 6), [lot(3), lot(3)]);
  assert.deepEqual(cutAt("Chum station", 4), [lot(2), lot(2)]);
});

test("a station cuts one lot a tick, whatever is used on it", () => {
  const at = atShoal("Sunset Bay", { facilities: ["Chum station"], phase: 1110 });
  const { captain, boat, hotspots: [station] } = at;
  const loc = BoatManager.getSpec(boat).locs.find((one) => one.hotspot === station);
  const raw = [RAW_MARLIN, RAW_SHARK, RAW_KRILL];
  try {
    for (const id of raw) captain.getInventory().addItem(new Item(id, 2));
    const left = () => raw.map((id) => captain.getInventory().getAmount(id));
    withRandom([0.999], () => {
      for (const id of raw) useOnLoc(captain, boat, loc, id);
      assert.deepEqual(left(), [0, 2, 2]);
      at.tick(1);
      assert.deepEqual(left(), [0, 2, 0], "the last one used");
      useOnLoc(captain, boat, loc, RAW_SHARK);
      assert.deepEqual(left(), [0, 2, 0]);
      at.tick(1);
      assert.deepEqual(left(), [0, 0, 0]);
    });
  } finally {
    at.leave();
  }
});

test("a world's Cooking speed can slow a station's lots down, and not make them come sooner than each tick", (t) => {
  const world = worldSpeed(t, "Cooking");
  for (const [rate, wait] of [[1, 1], [2, 1], [0.5, 2], [10, 1]]) {
    world.rate = rate;
    const at = atShoal("Sunset Bay", { facilities: ["Chum station"], phase: 1110 });
    const { captain, boat, hotspots: [station] } = at;
    const loc = BoatManager.getSpec(boat).locs.find((one) => one.hotspot === station);
    try {
      captain.getInventory().addItem(new Item(RAW_SHARK, 2));
      captain.getInventory().addItem(new Item(RAW_MARLIN, 6));
      const lots = [];
      withRandom([0.999], () => {
        // The sharks are one lot; the marlin used next waits its turn.
        for (const id of [RAW_SHARK, RAW_MARLIN]) useOnLoc(captain, boat, loc, id);
        assert.equal(captain.xp.splice(0).length, 1);
        for (let tick = 1; tick <= 3 * wait + 1; tick++) {
          at.tick();
          if (captain.xp.splice(0).length) lots.push(tick);
        }
      });
      assert.deepEqual(lots, [wait, 2 * wait, 3 * wait], `${rate}`);
    } finally {
      at.leave();
    }
  }
});

test("a station rolls a secondary once a lot, and it pays for every fish in it", () => {
  const at = atShoal("Sunset Bay", { facilities: ["Chum spreader"], phase: 1110 });
  const { captain, boat, hotspots: [station] } = at;
  const loc = BoatManager.getSpec(boat).locs.find((one) => one.hotspot === station);
  const scales = () => captain.getInventory().getAmount(MARLIN_SCALES);
  let boost = 0;
  PluginManager.createApi("test").onCustomEvent("skills:level-boost", (request) => { request.boost += boost; });
  try {
    captain.levels.Cooking = 1;
    captain.getInventory().addItem(new Item(RAW_MARLIN, 12));
    // 51 in 256 at level 1. A second roll for one lot would take the next lot's.
    withRandom([50.9 / 256, 51 / 256, 0.999], () => {
      useOnLoc(captain, boat, loc, RAW_MARLIN);
      assert.equal(scales(), 12, "three scales for each of the four");
      at.tick(1);
      assert.equal(scales(), 12);
      // Raised as the skill's other rolls are: always at 99.
      boost = 98;
      at.tick(1);
      assert.equal(scales(), 24);
    });
    assert.equal(captain.getInventory().getAmount(FINE_FISH_OFFCUTS), 12);
  } finally {
    boost = 0;
    at.leave();
  }
});

/** Uses one of two raw sharks on a basic station: whether that was answered, then the sharks, offcuts and errors after it. */
function cutShark() {
  const at = atShoal("Sunset Bay", { facilities: ["Chum station"], phase: 1110 });
  const { captain, boat, hotspots: [station] } = at;
  const logged = mock.method(console, "error", () => {});
  try {
    captain.getInventory().addItem(new Item(RAW_SHARK, 2));
    const answered = useOnLoc(captain, boat, BoatManager.getSpec(boat).locs.find((one) => one.hotspot === station), RAW_SHARK);
    at.tick(2);
    return [answered, ...[RAW_SHARK, FINE_FISH_OFFCUTS].map((id) => captain.getInventory().getAmount(id)), logged.mock.callCount()];
  } finally {
    logged.mock.restore();
    at.leave();
  }
}

test("a station takes ordinary raw fish too, and without the Cooking plugin none", () => {
  assert.deepEqual(cutShark(), [true, 0, 2, 0]);
  assert.deepEqual(withoutCooking, [false, 2, 0, 0]);
});

test("cutting goes on when the player eats or their tasks are cancelled, and ends with an attack, a logout, a death, the station or the boat", () => {
  const stationLoc = ({ boat, hotspots: [station] }) => BoatManager.getSpec(boat).locs.find((one) => one.hotspot === station);
  const ends = {
    // The advanced one's loc in its place, and one that is no station.
    "another station": (at) => BoatManager.updateDeckLoc(at.boat, { ...stationLoc(at), id: stationLoc(at).id + 4 }),
    "no station": (at) => BoatManager.updateDeckLoc(at.boat, { ...stationLoc(at), id: 1 }),
    "tasks cancelled": ({ captain }) => TaskManager.cancelTasks(captain),
    eating: ({ captain }) => PluginManager.emitCustomEvent("player:interaction-cleared", { player: captain, reason: "item" }),
    // As Combat.attack does for an Attack click and an auto-retaliation.
    attack: ({ captain }) => {
      TaskManager.cancelTasks(captain.getIndex());
      PluginManager.emitCustomEvent("player:interaction-cleared", { player: captain, reason: "attack" });
    },
    logout: ({ captain }) => {
      captain.isRegistered = () => false;
      PluginManager.emitPlayerLogout({ player: captain, username: "sailor" });
      TaskManager.cancelTasks(captain);
    },
    death: ({ captain }) => { captain.getHitpoints = () => 0; },
    sinking: ({ captain }) => Sailing.escape(captain),
  };
  for (const [name, end] of Object.entries(ends)) {
    const at = atShoal("Sunset Bay", { facilities: ["Chum station"], phase: 1110 });
    const { captain, boat } = at;
    const left = () => captain.getInventory().getAmount(RAW_MARLIN);
    try {
      captain.getInventory().addItem(new Item(RAW_MARLIN, 12));
      withRandom([0.999], () => {
        useOnLoc(captain, boat, stationLoc(at), RAW_MARLIN);
        at.tick(1);
        assert.equal(left(), 8);
        end(at);
        at.tick(3);
      });
      assert.equal(left(), ["tasks cancelled", "eating"].includes(name) ? 2 : 8, name);
    } finally {
      at.leave();
    }
  }
});

test("cutting ends when the player walks off, and leaves a crewmate at the station to their work", () => {
  const at = atShoal("Sunset Bay", { facilities: ["Chum spreader"], crew: [JENKINS], phase: 1110 });
  const { captain, boat, hotspots: [station] } = at;
  try {
    const { member } = at.assign(0, station);
    captain.getInventory().addItem(new Item(RAW_MARLIN, 12));
    useOnLoc(captain, boat, BoatManager.getSpec(boat).locs.find((one) => one.hotspot === station), RAW_MARLIN);
    assert.notEqual(member.position, 0);
    captain.setLocation(captain.getLocation().transform(1, 0));
    at.tick(5);
    assert.equal(captain.getInventory().getAmount(RAW_MARLIN), 8);
  } finally {
    at.leave();
  }
});
