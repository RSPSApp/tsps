// Run after `yarn build`: node --test tests/sailing-rod-fishing.test.cjs
// Rod-fish on a shoal: what it takes, its rolls and what a catch gives (docs/deep-sea-trawling.md).
const assert = require("node:assert/strict");
const { before, mock, test } = require("node:test");
const { start, sailor, atShoal, withRandom, worldSpeed, plain, shoals, Location, PluginManager, CacheDefinitions, World } = require("./helpers/trawling.cjs");
const { Item } = require("../dist/game/model/Item");
const { mixed, species } = require("../plugins/skills/sailing/data/shoals.json");
const trawling = require("../plugins/skills/sailing/Trawling.Sailing");
const Fishing = require("../plugins/skills/Fishing.plugin");
const { delaySkilling } = require("../plugins/skills/SkillActions");
const SkillingTimer = require("../plugins/skills/SkillingTimer");

const FISHING_ROD = 307;
const FISHING_BAIT = 313;
/** A bait spot's id, its tile and one beside it. */
const BAIT_SPOT = 1527;
const SPOT_TILE = [3239, 3241];
const BANK_TILE = [3239, 3242];
const FISH_OFFCUTS = 11334;
const FINE_FISH_OFFCUTS = 32307;
const RAW_KRILL = 32309;
const RAW_MARLIN = 32349;
const SWIFT_MARLIN = 31428;

let api;
/** The rolls of a player who eats on the tick of the first and casts again, on a world with Fishing, Mining and Woodcutting off. */
let withoutFishing;
before(() => {
  start();
  api = PluginManager.createApi("test");
  withoutFishing = eatingOnce();
  Fishing.register(api);
});

/** Uses Rod-fish on a shoal, as the packet for a loc on another deck does. */
function rodFish({ captain, shoal }) {
  const { boat, kind } = shoal;
  const definition = CacheDefinitions.getObject(kind.loc);
  return PluginManager.emitObjectInteraction({
    player: captain, objectId: kind.loc, clickType: 5, location: { x: boat.deckBaseX + 1, y: boat.deckBaseY + 1, z: 0 }, handled: false,
    object: {}, definition: { getName: () => definition.name, getInteractions: () => definition.actions },
  });
}

/** A sloop beside a shoal at its first stop, its captain with these items. */
function anglerAt(route, items, options = {}) {
  const at = atShoal(route, { facilities: [["Cotton trawling net", 1]], phase: 1110, ...options });
  const { captain } = at;
  for (const [id, amount] of items) captain.getInventory().addItem(new Item(id, amount));
  captain.getPacketSender().sendVarbit(19103, 0);
  for (const list of [captain.chat, captain.xp, captain.animations]) list.length = 0;
  at.amount = (id) => captain.getInventory().getAmount(id);
  at.box = () => captain.boxes.at(-1)?.getDialogues?.().get?.(0)?.getText?.() ?? JSON.stringify([...(captain.boxes.at(-1)?.getDialogues?.().values?.() ?? [])]);
  return at;
}

/** A fishing spot ashore: `cast` baits it as a click on it does, from the tile beside it. */
function atSpot() {
  const npc = PluginManager.spawnNpc({ id: BAIT_SPOT, x: SPOT_TILE[0], y: SPOT_TILE[1], z: 0 });
  const definition = npc.getCurrentDefinition();
  return {
    prepare(player) {
      Object.assign(player, { getForceMovement: () => null, getCombat: () => ({ getTarget: () => null }), getInteractingMobile: () => null });
      player.getInventory().addItem(new Item(FISHING_BAIT, 100));
    },
    cast: (player) => PluginManager.emitNpcInteraction({
      player, npc, npcId: BAIT_SPOT, definition, clickType: definition.getActions().indexOf("Bait") + 1, handled: false,
    }),
    leave: () => PluginManager.removeNpc(npc),
  };
}

test("a cast, the first roll four ticks on and then every five, an offcut and a fifth of the XP a catch", () => {
  const at = anglerAt("Sunset Bay", [[FISHING_ROD, 1], [FISH_OFFCUTS, 5], [FINE_FISH_OFFCUTS, 5]]);
  const { captain } = at;
  try {
    assert.equal(rodFish(at), true);
    assert.deepEqual(captain.chat, ["You cast out your line..."]);
    assert.deepEqual(captain.animations, [622]);
    const began = World.processCycle;
    const catches = [];
    // Each roll succeeds, without a rare fish.
    for (let i = 0; i < 15; i++) {
      withRandom([0, 0.9], () => at.tick(1, (now) => { if (captain.xp.length > catches.length) catches.push(now - began); }));
    }
    assert.deepEqual(catches, [4, 9, 14]);
    assert.deepEqual(captain.xp, Array(3).fill(["Fishing", 22.5]));
    assert.equal(captain.chat.at(-1), "You catch a giant krill!");
    assert.deepEqual([RAW_KRILL, FISH_OFFCUTS, FINE_FISH_OFFCUTS].map(at.amount), [3, 2, 5], "the plain offcuts go first");
  } finally {
    at.leave();
  }
});

test("a failed roll uses no offcut, and casting again brings no roll forward", () => {
  const at = anglerAt("Sunset Bay", [[FISHING_ROD, 1], [FISH_OFFCUTS, 5]]);
  const { captain } = at;
  try {
    rodFish(at);
    withRandom([0.999], () => at.tick(4));
    assert.deepEqual(captain.animations, [622, 623], "the wait on the spot marks the roll");
    assert.equal(at.amount(FISH_OFFCUTS), 5);
    withRandom([0.999], () => {
      for (let i = 0; i < 4; i++) {
        rodFish(at);
        at.tick();
      }
    });
    assert.equal(captain.animations.filter((id) => id === 623).length, 1);
    withRandom([0.999], () => at.tick());
    assert.equal(captain.animations.filter((id) => id === 623).length, 2);
  } finally {
    at.leave();
  }
});

test("a cast rolls when the last roll's wait runs out, and four ticks on once it has", () => {
  // How long after a roll the next cast comes, and how long after that cast its roll.
  for (const [cast, roll] of [[2, 3], [4, 1], [5, 1], [6, 4], [40, 4]]) {
    const at = anglerAt("Sunset Bay", [[FISHING_ROD, 1], [FISH_OFFCUTS, 5]]);
    const { captain } = at;
    const stance = captain.getLocation();
    try {
      withRandom([0.999], () => {
        rodFish(at);
        at.tick(3);
        // A step away and back ends the fishing; on the tick of a roll it comes after it.
        at.tick(1, undefined, () => captain.setLocation(stance.transform(1, 0)));
        assert.equal(captain.animations.at(-1), 623);
        at.tick(1, undefined, () => captain.setLocation(stance));
        at.tick(cast - 2);
        captain.animations.length = 0;
        const rolls = [];
        for (let tick = 0; tick <= 4; tick++) {
          at.tick(1, undefined, () => { if (tick === 0) rodFish(at); });
          if (captain.animations.splice(0).includes(623)) rolls.push(tick);
        }
        assert.deepEqual(rolls, [roll], `cast ${cast} ticks after a roll`);
      });
    } finally {
      at.leave();
    }
  }
});

/** Ends what the player does as an item's option does. */
function useItem(player) {
  PluginManager.emitCustomEvent("player:interaction-cleared", { player, reason: "item" });
}

/**
 * What an angler can do beside waiting, where a player's clicks come in a tick: `cast` is a click on the shoal or the
 * spot, `since` how many ticks ago the last roll was, undefined before the first. Then the rolls at speed 1.
 */
const CLICKS = [
  ["waiting", () => {}, [4, 9, 14, 19, 24]],
  ["casting on every tick", ({ cast }) => cast(), []],
  ["casting before the first roll", ({ cast }, since, tick) => tick === 2 && cast(), [6, 11, 16, 21]],
  ["casting on every tick once it has rolled", ({ cast }, since) => since !== undefined && cast(), [4, 9, 14, 19, 24]],
  ["casting on the tick of a roll", ({ cast }, since) => since === 0 && cast(), [4, 9, 14, 19, 24]],
  ["casting on the tick before a roll", ({ cast }, since) => since === 4 && cast(), [4, 9, 14, 19, 24]],
  ["using an item and casting", ({ player, cast }, since) => {
    if (since === undefined) return;
    useItem(player);
    cast();
  }, [4, 9, 14, 19, 24]],
  ["eating on the tick of a roll and casting", ({ player, cast }, since) => {
    if (since !== 0) return;
    useItem(player);
    delaySkilling(api, player, 3);
    cast();
  }, [4, 7, 10, 13, 16, 19, 22, 25]],
  ["eating while the wait runs and casting", ({ player, cast }, since) => {
    if (since !== 2) return;
    useItem(player);
    delaySkilling(api, player, 3);
    cast();
  }, [4, 9, 14, 19, 24]],
  ["a step on the tick of a roll, and back and casting on the next", ({ player, cast, stance }, since) => {
    if (since === 0) player.setLocation(stance.transform(0, 5));
    if (since !== 1) return;
    player.setLocation(stance);
    cast();
  }, [4, 9, 14, 19, 24]],
];

test("a rod at a shoal rolls when one ashore does, whatever is clicked and at any Fishing speed", (t) => {
  const world = worldSpeed(t, "Fishing");
  for (const rate of [1, 2, 0.5, 10]) {
    for (const [name, click, expected] of CLICKS) {
      world.rate = rate;
      const at = anglerAt("Sunset Bay", [[FISHING_ROD, 1], [FISH_OFFCUTS, 5]]);
      const spot = atSpot();
      const shore = sailor({ name: "ashore" });
      shore.setLocation(new Location(...BANK_TILE, 0));
      shore.getInventory().addItem(new Item(FISHING_ROD, 1));
      spot.prepare(shore);
      const anglers = [{ player: at.captain, cast: () => rodFish(at) }, { player: shore, cast: () => spot.cast(shore) }];
      try {
        for (const angler of anglers) {
          angler.stance = angler.player.getLocation();
          angler.rolls = [];
          angler.cast();
          angler.player.animations.length = 0;
        }
        withRandom([0.999], () => {
          for (let tick = 1; tick <= 25; tick++) {
            at.tick(1, undefined, () => {
              for (const angler of anglers) {
                if (angler.player.animations.splice(0).includes(623)) angler.rolls.push(tick);
                click(angler, angler.rolls.length ? tick - angler.rolls.at(-1) : undefined, tick);
              }
            });
          }
        });
        const [sea, land] = anglers.map(({ rolls }) => rolls);
        assert.deepEqual(sea, land, `${rate}, ${name}`);
        if (rate === 1) assert.deepEqual(sea, expected, name);
      } finally {
        spot.leave();
        at.leave();
      }
    }
  }
});

function eatingOnce() {
  const at = anglerAt("Sunset Bay", [[FISHING_ROD, 1], [FISH_OFFCUTS, 5]]);
  const { captain } = at;
  const rolls = [];
  rodFish(at);
  captain.animations.length = 0;
  withRandom([0.999], () => {
    for (let tick = 1; tick <= 14; tick++) {
      at.tick(1, undefined, () => {
        if (!captain.animations.splice(0).includes(623) || rolls.push(tick) > 1) return;
        useItem(captain);
        delaySkilling(api, captain, 3);
        rodFish(at);
      });
    }
  });
  at.leave();
  return rolls;
}

test("with the other gathering plugins off a rod keeps the same time, a delay's included", () => {
  assert.deepEqual(withoutFishing, [4, 7, 12]);
  assert.deepEqual(eatingOnce(), [4, 7, 12]);
});

/** Runs `act` with another shoal in this one's place. */
function atAnother(at, own, act) {
  const [shoal] = shoals.all();
  shoals.all()[0] = { ...shoal, ...own };
  act(at);
  shoals.all()[0] = shoal;
}

test("another shoal keeps the beat, and one that refuses the player leaves the line where it is", () => {
  for (const other of [{}, { kind: { level: 100 } }]) {
    const at = anglerAt("Sunset Bay", [[FISHING_ROD, 1], [FISH_OFFCUTS, 5]]);
    const { captain } = at;
    const own = other.kind ? { kind: { ...at.shoal.kind, ...other.kind } } : {};
    const rolls = [];
    try {
      rodFish(at);
      withRandom([0.999], () => {
        for (let tick = 1; tick <= 14; tick++) {
          at.tick(1, undefined, () => {
            if (captain.animations.splice(0).includes(623)) rolls.push(tick);
            if (rolls.length) atAnother(at, own, rodFish);
          });
        }
      });
      assert.deepEqual(rolls, [4, 9, 14]);
    } finally {
      at.leave();
    }
  }
});

test("a roll at a shoal makes the next one ashore wait, and the other way round", () => {
  for (const seaFirst of [true, false]) {
    const at = anglerAt("Sunset Bay", [[FISHING_ROD, 1], [FISH_OFFCUTS, 5]]);
    const { captain } = at;
    const spot = atSpot();
    spot.prepare(captain);
    const deck = captain.getLocation();
    const places = [() => { captain.setLocation(deck); rodFish(at); }, () => { captain.setLocation(new Location(...BANK_TILE, 0)); spot.cast(captain); }];
    const [first, second] = seaFirst ? places : places.reverse();
    const rolls = [];
    try {
      first();
      withRandom([0.999], () => {
        for (let tick = 1; tick <= 14; tick++) {
          at.tick(1, undefined, () => {
            if (captain.animations.splice(0).includes(623)) rolls.push(tick);
            if (tick === 6) second();
          });
        }
      });
      assert.deepEqual(rolls, [4, 9, 14], seaFirst ? "to the shore" : "to the shoal");
    } finally {
      spot.leave();
      at.leave();
    }
  }
});

test("a busy modal holds the line, which is then cast again as ashore", (t) => {
  const world = worldSpeed(t, "Fishing");
  for (const [rate, first, next] of [[1, 4, 5], [2, 2, 3], [0.5, 8, 10], [10, 1, 1]]) {
    world.rate = rate;
    // Open for one tick of the wait, up to its end or past it.
    const cases = [[1, next], [next - 1, next + 1], [next, next + 1 + first]].filter(([open, roll]) => open > 0 && roll > open + 1);
    for (const [open, roll] of cases) {
      const at = anglerAt("Sunset Bay", [[FISHING_ROD, 1], [FISH_OFFCUTS, 5]]);
      const { captain } = at;
      const rolls = [];
      const tick = (count) => withRandom([0.999], () => at.tick(count, (now) => {
        if (captain.animations.splice(0).includes(623)) rolls.push(now);
      }));
      try {
        rodFish(at);
        tick(first);
        const [rolled] = rolls.splice(0);
        captain.inBusyModal = () => true;
        tick(open);
        captain.inBusyModal = () => false;
        captain.chat.length = 0;
        tick(next + first);
        assert.equal(rolls[0] - rolled, roll, `${rate}, open for ${open}`);
        assert.deepEqual(captain.chat, ["You cast out your line..."]);
      } finally {
        at.leave();
      }
    }
  }
});

test("a logout clears the timer once", (t) => {
  const at = anglerAt("Sunset Bay", [[FISHING_ROD, 1], [FISH_OFFCUTS, 5]]);
  const { captain } = at;
  try {
    rodFish(at);
    withRandom([0.999], () => at.tick(4));
    assert.equal(SkillingTimer.readyAt(captain, 0), 5);
    const cleared = t.mock.method(SkillingTimer, "clear");
    PluginManager.emitPlayerLogout({ player: captain, username: "sailor" });
    assert.deepEqual([SkillingTimer.readyAt(captain, 0), cleared.mock.callCount()], [undefined, 1]);
    captain.animations.length = 0;
    withRandom([0.999], () => at.tick(6));
    assert.deepEqual(captain.animations, [], "the line is in");
  } finally {
    at.leave();
  }
});

test("a line whose own shoal refuses the player is lost, with one box", () => {
  const at = anglerAt("Sunset Bay", [[FISHING_ROD, 1], [FISH_OFFCUTS, 5]]);
  const { captain } = at;
  try {
    rodFish(at);
    captain.getInventory().deleteNumber(FISH_OFFCUTS, 5);
    rodFish(at);
    at.tick();
    assert.equal(captain.boxes.length, 1);
    assert.match(at.box(), /You don't have any suitable bait left\./);
  } finally {
    at.leave();
  }
});

test("the chance is the rod's chart, and a marlin shoal takes fine offcuts only", () => {
  // Level 99: 15 of 256 and one more.
  for (const [random, fish] of [[15.9 / 256, 1], [16 / 256, 0]]) {
    const at = anglerAt("Brittle Isle", [[FISHING_ROD, 1], [FISH_OFFCUTS, 5], [FINE_FISH_OFFCUTS, 5]], { phase: 810 });
    try {
      rodFish(at);
      withRandom([random, 0.999], () => at.tick(4));
      assert.equal(at.amount(RAW_MARLIN), fish);
      assert.deepEqual([FISH_OFFCUTS, FINE_FISH_OFFCUTS].map(at.amount), [5, 5 - fish]);
    } finally {
      at.leave();
    }
  }
});

test("a rod can bring up a rare fish, rolls the pets and never finds paint", () => {
  const seen = [];
  const api = PluginManager.createApi("test");
  for (const name of ["collection-log:obtain", "sailing:success", "fishing:success", "fishing:clue-bottles"]) {
    api.onCustomEvent(name, ({ itemId, petChance, petBase, base }) => seen.push([name, itemId ?? petChance ?? base, petBase]));
  }
  const at = anglerAt("Brittle Isle", [[FISHING_ROD, 1], [FINE_FISH_OFFCUTS, 1]], { phase: 810 });
  try {
    rodFish(at);
    withRandom([0], () => at.tick(4));
    assert.equal(at.amount(SWIFT_MARLIN), 1);
    assert.deepEqual(seen, [["sailing:success", 360000, undefined], ["collection-log:obtain", SWIFT_MARLIN, undefined],
      ["fishing:clue-bottles", species.marlin.petBase, undefined], ["fishing:success", SWIFT_MARLIN, species.marlin.petBase]]);
    assert.deepEqual(at.captain.xp, [["Fishing", 13]]);
    assert.ok(!plain(at.captain.chat).includes("You've received some paint!"));
    // The last offcut is gone: the box comes a tick later and the line is in.
    at.tick(8);
    assert.match(at.box(), /You don't have any suitable bait left\./);
    assert.equal(at.captain.animations.at(-1), 65535);
  } finally {
    at.leave();
  }
});

test("what it takes: hands off the facilities, the shoal's level, a rod, bait and room", () => {
  const at = anglerAt("Brittle Isle", [], { phase: 810 });
  const { captain, hotspots: [net], shoal } = at;
  const last = () => captain.chat.at(-1);
  try {
    captain.levels.Fishing = 90;
    rodFish(at);
    assert.match(at.box(), /You need at least level 91 Fishing to bait these fish\./);
    // A vibrant shoal's own level is lower.
    const { kind } = shoal;
    shoal.kind = mixed.vibrant;
    rodFish(at);
    assert.equal(last(), "You don't have the right tool to fish there.");
    shoal.kind = kind;
    captain.levels.Fishing = 99;
    captain.getInventory().addItem(new Item(FISHING_ROD, 1));
    captain.getInventory().addItem(new Item(FISH_OFFCUTS, 5));
    rodFish(at);
    assert.match(at.box(), /You don't have any suitable bait left\./);
    captain.getInventory().addItem(new Item(FINE_FISH_OFFCUTS, 5));
    captain.getInventory().addItem(new Item(RAW_KRILL, 25));
    rodFish(at);
    assert.match(at.box(), /You can't carry any more fish\./);
    captain.getInventory().deleteNumber(RAW_KRILL, 25);
    captain.chat.length = 0;
    at.click(captain, net, "Operate");
    rodFish(at);
    assert.equal(last(), "You can't rod fish from a shoal while locked into a facility.");
    captain.setLocation(captain.getLocation().transform(1, 0));
    at.tick();
    at.boat.helmPlayerId = captain.getIndex();
    captain.chat.length = 0;
    rodFish(at);
    assert.equal(last(), "You can't rod fish from a shoal while locked into a facility.", "the helm is one");
    at.boat.helmPlayerId = undefined;
    rodFish(at);
    assert.equal(last(), "You cast out your line...");
    // Taking the net again lets go of the rod.
    at.click(captain, net, "Operate");
    captain.animations.length = 0;
    withRandom([0.999], () => at.tick(10));
    assert.ok(!captain.animations.includes(623));
  } finally {
    at.leave();
  }
});

test("bait comes from the tackle box too, and the catch goes to an open fish barrel", () => {
  const api = PluginManager.createApi("test");
  const taken = [];
  let open = true;
  api.onCustomEvent("storage:amount", (request) => { if (open && request.itemId === FINE_FISH_OFFCUTS) request.amount = 3; });
  api.onCustomEvent("storage:take", ({ itemId, amount }) => { if (open) taken.push([itemId, amount]); });
  api.onCustomEvent("storage:gather", (request) => { if (open) request.stored = 1; });
  const at = anglerAt("Brittle Isle", [[FISHING_ROD, 1]], { phase: 810 });
  try {
    rodFish(at);
    withRandom([0, 0.999], () => at.tick(4));
    assert.deepEqual(taken, [[FINE_FISH_OFFCUTS, 1]]);
    assert.equal(at.amount(RAW_MARLIN), 0);
    assert.deepEqual(at.captain.xp, [["Fishing", 53.1]]);
  } finally {
    open = false;
    at.leave();
  }
});

test("an error with one rod ends that fishing, not the tick", (t) => {
  const at = anglerAt("Sunset Bay", [[FISHING_ROD, 1], [FISH_OFFCUTS, 5]]);
  const logged = t.mock.method(console, "error", () => {});
  try {
    rodFish(at);
    const mocked = t.mock.method(at.captain, "getSkillManager", () => { throw new Error("broken"); });
    withRandom([0.999], () => at.tick(6));
    mocked.mock.restore();
    assert.equal(logged.mock.callCount(), 1);
    assert.equal(at.captain.animations.at(-1), 65535, "the rod is put away");
  } finally {
    at.leave();
  }
});

test("the line is lost when the shoal swims out of reach or the player steps away", () => {
  for (const away of [(at) => { at.offset = 13; }, ({ captain }) => captain.setLocation(captain.getLocation().transform(1, 0))]) {
    const at = anglerAt("Sunset Bay", [[FISHING_ROD, 1], [FISH_OFFCUTS, 5]]);
    try {
      rodFish(at);
      away(at);
      withRandom([0.999], () => at.tick(6));
      assert.ok(!at.captain.animations.includes(623));
    } finally {
      at.leave();
    }
  }
});

test("trawling registered twice still takes one turn a tick, so that the timer keeps time", () => {
  trawling.register(api);
  const at = anglerAt("Sunset Bay", [[FISHING_ROD, 1], [FISH_OFFCUTS, 5]]);
  const steps = mock.method(SkillingTimer, "step");
  try {
    withRandom([0.999], () => at.tick(3));
    assert.equal(steps.mock.calls.filter(({ arguments: [owner] }) => owner === "shoal rods").length, 3);
  } finally {
    steps.mock.restore();
    at.leave();
  }
});
