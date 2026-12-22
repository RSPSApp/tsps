// Run after `yarn build`: node --test tests/sailing-facility-switches.test.cjs
// One facility at a time: a net, a cannon, a salvaging hook, cutting at a chum station, sorting at a salvaging station and
// a rod end each other, whichever comes first (docs/deep-sea-trawling.md). The clicks reach the facilities without a step, so
// that the switch alone ends what came before.
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const {
  start, sailor, atShoal, boardGuest, clickLoc, useOnLoc, withRandom, BoatManager, PluginManager, assign, crewmates,
} = require("./helpers/trawling.cjs");
const { Item } = require("../dist/game/model/Item");
const { isWorking } = require("../plugins/skills/sailing/trawling/Operate.Trawling");
const { mannedBy } = require("../plugins/skills/sailing/seacombat/Cannon.SeaCombat");
const hazards = require("../plugins/skills/sailing/Hazards.Sailing");
const salvaging = require("../plugins/skills/sailing/Salvaging.Sailing");
const shipwrecks = require("../plugins/skills/sailing/Shipwrecks.Salvaging");
const { content } = require("../plugins/skills/sailing/SailingContent.Sailing");

const RAW_KRILL = 32309;
const FISHING_ROD = 307;
const FISH_OFFCUTS = 11334;
const SMALL_SALVAGE = 32847;
const FACILITIES = [["Cotton trawling net", 1], ["Bronze salvaging hook", 3], ["Bronze cannon", 1], ["Chum station", 1], ["Salvaging station", 3]];
/** What a worked facility or a line plays again and again. */
const PLAYED = new Map([[13577, "hook"], [13584, "hook"], [13137, "cut"], [13599, "sort"], [623, "rod"]]);

before(() => {
  start();
  // Every hook has a wreck beside it that never sinks.
  const wreck = { type: Object.keys(content().salvage.wrecks)[0], generation: 1, x: 0, y: 0, z: 0, raised: true };
  Object.assign(shipwrecks, { raisedWreckNear: () => wreck, distanceTo: () => 1, startDespawn() {} });
  hazards.unsafeToSalvage = () => false;
  salvaging.register({ ...PluginManager.createApi("Sailing"), onServerStartup() {}, setDeckReach() {} });
});

const atSea = () => atShoal("Sunset Bay", { facilities: FACILITIES, crew: [1, 2], phase: 1100 });
const guestOn = (at) => boardGuest(at, sailor({ name: "guest" }));

/** What a player on the boat can take in hand, and what comes of it. */
function hands(at, player) {
  const [net, hook, cannon, chum, station] = at.hotspots;
  player.levels.Ranged = 99;
  const loc = (hotspot) => BoatManager.getSpec(at.boat).locs.find((one) => one.hotspot === hotspot);
  const shoalLoc = { ...BoatManager.getSpec(at.shoal.boat).locs[0], id: at.shoal.kind.loc };
  const takes = {
    net: () => at.click(player, net, "Operate"),
    hook: () => clickLoc(player, at.boat, loc(hook), 1),
    cannon: () => clickLoc(player, at.boat, loc(cannon), 1),
    cut: () => useOnLoc(player, at.boat, loc(chum), RAW_KRILL),
    sort: () => clickLoc(player, at.boat, loc(station), 1),
    rod: () => clickLoc(player, at.shoal.boat, shoalLoc, 5),
  };
  /** Takes it with everything any of them needs carried, and runs on until it is under way. */
  const take = (what) => {
    player.getInventory().resetItems();
    for (const [id, amount] of [[FISHING_ROD, 1], [FISH_OFFCUTS, 20], [RAW_KRILL, 20], [SMALL_SALVAGE, 4]]) {
      player.getInventory().addItem(new Item(id, amount));
    }
    takes[what]();
    withRandom([0.999], () => at.tick(3));
  };
  /** All that goes on for the player over the next ticks. */
  const under = () => {
    player.animations.length = 0;
    withRandom([0.999], () => at.tick(5));
    return [isWorking(player) && "net", mannedBy(player) && "cannon", ...new Set(player.animations.map((id) => PLAYED.get(id)))].filter(Boolean);
  };
  /** The side panel: the hotspots it has the player at, the facility's number and what they are locked into. */
  const panel = () => [[...Array(11).keys()].filter((n) => player.varbits.get(19193 + n)), player.varbits.get(19103) ?? 0, player.varbits.get(19105) ?? 0];
  const none = [[], 0, 0];
  const shown = { net: [[net], net + 1, 0], hook: [[hook], 0, 0], cannon: [[cannon], cannon + 1, 4], cut: none, sort: none, rod: none };
  /** A step away, which ends them all, and back. */
  const off = () => {
    const stance = player.getLocation();
    player.setLocation(stance.transform(1, 0));
    withRandom([0.999], () => at.tick(1));
    player.setLocation(stance);
  };
  const chumSpread = () => clickLoc(player, at.boat, loc(chum), 1);
  return { ...at, at, player, take, off, under, panel, shown, chumSpread, hook, chum };
}

function aboard(guest) {
  const at = atSea();
  return hands(at, guest ? guestOn(at) : at.captain);
}

const WORK = ["net", "hook", "cannon", "cut", "sort", "rod"];
/** Only a boat's captain mans its cannons. */
const GUESTS_WORK = WORK.filter((what) => what !== "cannon");

for (const guest of [false, true]) {
  const who = guest ? "a guest" : "the captain";
  const all = guest ? GUESTS_WORK : WORK;
  for (const first of all) {
    test(`${who} at one thing (${first}) and then another`, () => {
      const f = aboard(guest);
      try {
        for (const second of all.filter((what) => what !== first)) {
          f.off();
          f.take(first);
          assert.deepEqual([f.under(), f.panel()], [[first], f.shown[first]], first);
          f.take(second);
          // No line is cast from a facility; sorting and cutting only take the hands.
          const kept = second === "rod" && ["net", "hook", "cannon"].includes(first) ? first : second;
          assert.deepEqual([f.under(), f.panel()], [[kept], f.shown[kept]], `${first}, then ${second}`);
        }
        f.off();
        f.take(first);
        f.chumSpread();
        withRandom([0.999], () => f.at.tick(2));
        assert.deepEqual([f.under(), f.panel()], first === "cut" ? [["cut"], f.shown.cut] : [[], f.shown.cut], `${first}, then baiting`);
        // The shoal is baited now, so another bait is refused.
        f.take(first);
        f.chumSpread();
        assert.equal(f.player.chat.at(-1), "You have already baited that shoal.");
        withRandom([0.999], () => f.at.tick(2));
        assert.deepEqual([f.under(), f.panel()], [[first], f.shown[first]], `${first}, then a refused bait`);
      } finally {
        f.leave();
      }
    });
  }

  test(`${who} is at a hook from the cast on, for a rod too`, () => {
    const f = aboard(guest);
    try {
      f.take("rod");
      f.take("hook");
      const { chat } = f.player;
      withRandom([0.999], () => f.at.tick(4));
      clickLoc(f.player, f.boat, BoatManager.getSpec(f.boat).locs.find((one) => one.hotspot === f.hook), 1);
      clickLoc(f.player, f.shoal.boat, { ...BoatManager.getSpec(f.shoal.boat).locs[0], id: f.shoal.kind.loc }, 5);
      assert.equal(chat.at(-1), "You can't rod fish from a shoal while locked into a facility.");
    } finally {
      f.leave();
    }
  });

  test(`${who} sends the crewmate off a hook, and cuts beside the one at the chum station`, () => {
    const f = aboard(guest);
    try {
      f.at.assign(0, f.hook);
      f.at.assign(1, f.chum);
      const positions = () => crewmates.crewAboard(f.boat).map(({ position }) => position);
      const at = (hotspot) => crewmates.POSITION.HOTSPOT0 + hotspot;
      f.take("cut");
      assert.deepEqual(positions(), [at(f.hook), at(f.chum)]);
      f.take("hook");
      assert.deepEqual(positions(), [crewmates.POSITION.IDLE, at(f.chum)]);
    } finally {
      f.leave();
    }
  });
}

test("what one player takes leaves the other's hands alone, at the same facility too", () => {
  const at = atSea();
  const captain = hands(at, at.captain);
  const guest = hands(at, guestOn(at));
  try {
    for (const [one, other, all, others] of [[captain, guest, WORK, GUESTS_WORK], [guest, captain, GUESTS_WORK, WORK]]) {
      for (const first of all) {
        for (const second of others) {
          one.off();
          other.off();
          one.take(first);
          other.take(second);
          const names = `${first}, and the other player ${second}`;
          assert.deepEqual([one.under(), one.panel()], [[first], one.shown[first]], names);
          assert.deepEqual([other.under(), other.panel()], [[second], other.shown[second]], names);
        }
      }
    }
  } finally {
    at.leave();
  }
});

test("taking the helm from a crewmate ends all of them", () => {
  const f = aboard(false);
  try {
    for (const what of WORK) {
      f.take(what);
      PluginManager.emitCustomEvent("sailing:helm-taken", { player: f.player, boat: f.boat });
      assert.deepEqual([f.under(), f.panel()], [[], f.shown.cut], what);
    }
  } finally {
    f.leave();
  }
});
