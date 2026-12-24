// Run after `yarn build`: node --test tests/sailing-fishing.test.cjs
// #7936: lantern harpooning, the boat fishing spots, and diabolic worms at the anglerfish spots.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const NO_LIT_LANTERN = "You need a lit lantern to fish here.";
const NOT_ON_BOAT = "You need to be on a boat to fish here.";
const NOT_ON_RAFT = "You need to be on a raft to fish here.";

/**
 * The real fishing loop against stub players and spots, as fishing.test.cjs drives it. Players aboard a boat carry
 * `boat` ({ type }) and `sea`, the tile under them; BoatManager is stubbed to read those (withBoats).
 */
async function fishingLoop({ emitCustomEvent = () => {} } = {}) {
  const { CachePipeline } = require("../dist/game/cache/CachePipeline");
  const { PluginManager } = require("../dist/plugins/PluginManager");
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const core = PluginManager.getCoreApi();
  const { NpcDefinition, Skill, Item, Location } = core;
  const Fishing = require("../plugins/skills/Fishing.plugin");

  const npcs = new Map();
  const tasks = [];
  const handlers = new Map();
  const api = new Proxy({
    core,
    getTaskManager: () => ({ submit: (task) => tasks.push(task) }),
    getWorld: () => ({ getNpcs: () => npcs }),
    onNpcInteraction: (name, actions) => handlers.set(name, actions),
    emitCustomEvent,
  }, { get: (target, name) => target[name] ?? (() => {}) });
  Fishing.register(api);
  const task = tasks.find((submitted) => submitted.constructor.name === "FishingTask");

  function fisher({ level = 99, items = [], worn = [], at = new Location(3200, 3200, 0), boat, sea } = {}) {
    const slots = Array.from({ length: 28 }, (_, index) => {
      const entry = items[index];
      return entry ? new Item(entry[0], entry[1] ?? 1) : null;
    });
    const stackable = (id) => core.ItemDefinition.forId(id).isStackable();
    const p = {
      slots, worn, boat, sea, at, messages: [], statements: [], animations: [], xp: 0,
      isRegistered: () => true,
      getHitpoints: () => 10,
      getMovementQueue: () => ({ size: () => 0 }),
      getForceMovement: () => null,
      getLocation: () => p.at,
      performAnimation: (animation) => p.animations.push(animation.getId()),
      sendMessage: (message) => p.messages.push(message),
      getAttribute(key) { return (this.attributes ??= new Map()).get(key); }, setAttribute(key, value) { (this.attributes ??= new Map()).set(key, value); },
      getPacketSender: () => ({ sendConfig() {}, sendTypedMessage: (type, message) => p.messages.push(message), sendSoundEffect() {} }),
      getDialogueManager: () => ({ startDialogues: (chain) => p.statements.push(chain.getDialogues().get(0).getText()) }),
      getEquipment: () => ({ contains: (id) => p.worn.includes(id), getItems: () => new Array(14).fill(null) }),
      getSkillManager: () => ({
        getCurrentLevel: () => level,
        getMaxLevel: () => level,
        addExperiences: (skill, amount) => { if (skill === Skill.FISHING) p.xp += amount; },
      }),
      getInventory: () => ({
        contains: (id) => slots.some((item) => item?.getId() === id && item.getAmount() > 0),
        getAmount: (id) => slots.filter((item) => item?.getId() === id).reduce((sum, item) => sum + item.getAmount(), 0),
        getFreeSlots: () => slots.filter((item) => !item).length,
        getAddableAmount(item) {
          const free = slots.filter((entry) => !entry).length;
          return stackable(item.getId()) ? item.getAmount() : Math.min(item.getAmount(), free);
        },
        isFull: () => slots.every(Boolean),
        full() {},
        refreshItems() {},
        getSlotForItemId: (id) => slots.findIndex((item) => item?.getId() === id),
        setItem: (slot, item) => { slots[slot] = item; },
        addItem: (item) => {
          const stack = stackable(item.getId()) && slots.find((held) => held?.getId() === item.getId());
          if (stack) stack.setAmount(stack.getAmount() + item.getAmount());
          else {
            const free = slots.findIndex((held) => !held);
            if (free >= 0) slots[free] = item;
          }
        },
        deleteNumber: (id, amount) => {
          const index = slots.findIndex((held) => held?.getId() === id);
          if (index < 0) return;
          const left = slots[index].getAmount() - amount;
          if (left > 0 && stackable(id)) slots[index].setAmount(left); else slots[index] = null;
        },
      }),
    };
    return p;
  }
  const amount = (p, id) => p.getInventory().getAmount(id);
  function spot(id, index, x, y) {
    const npc = {
      getId: () => id, getIndex: () => index, getLocation: () => new Location(x, y, 0),
      getSize: () => NpcDefinition.forId(id).getSize(),
    };
    npcs.set(index, npc);
    return npc;
  }
  function start(p, npc, option) {
    const definition = NpcDefinition.forId(npc.getId());
    const event = { player: p, npc, npcId: npc.getId(), definition, clickType: definition.getActions().indexOf(option) + 1 };
    return handlers.get("Fishing spot")[option]?.(event);
  }
  const ticks = (count) => { for (let i = 0; i < count; i++) task.execute(); };
  ticks(1);
  return { core, Fishing, fisher, amount, spot, start, ticks, handlers };
}

/** Runs `body` with Math.random fixed, restoring it after. */
async function withRandom(value, body) {
  const random = Math.random;
  Math.random = () => value;
  try {
    await body();
  } finally {
    Math.random = random;
  }
}

/** Runs `body` with BoatManager reading a stub player's `boat` and `sea` (the tile under them). */
async function withBoats(body) {
  const { BoatManager } = require("../dist/game/content/sailing/BoatManager");
  const saved = { getBoatAboard: BoatManager.getBoatAboard, getSpec: BoatManager.getSpec, rootLocation: BoatManager.rootLocation };
  BoatManager.getBoatAboard = (mobile) => mobile.boat;
  BoatManager.getSpec = (boat) => (boat ? { type: boat.type } : undefined);
  BoatManager.rootLocation = (mobile) => (mobile.boat ? mobile.sea : mobile.getLocation());
  try {
    await body();
  } finally {
    Object.assign(BoatManager, saved);
  }
}

// Wiki (Fishing spots, "Boat fishing spots", rev 15396235) and the issue: every spot's tools.
test("lantern and boat spots fish with their tools, whatever the case of their options", async () => {
  const { core, Fishing, handlers } = await fishingLoop();
  const { NpcDefinition, NpcIdentifiers: N } = core;
  const { TOOLS, getSpotTool } = Fishing;
  function tool(npcId, option) {
    const definition = NpcDefinition.forId(npcId);
    const slot = definition.getActions().indexOf(option);
    return slot < 0 ? undefined : getSpotTool(npcId, definition, slot + 1);
  }
  for (const id of [15074, 15078, 15081, 15085]) {
    assert.deepEqual(NpcDefinition.forId(id).getActions().filter(Boolean), ["Harpoon"], `${id}'s options`);
    assert.equal(tool(id, "Harpoon"), TOOLS.LANTERN_HARPOON, `lantern spot ${id}`);
  }
  assert.equal(tool(16338, "Small net"), TOOLS.NET, "Bay of Sarim small net");
  assert.equal(tool(16338, "Bait"), TOOLS.FISHING_ROD, "Bay of Sarim bait");
  assert.equal(tool(16339, "Big net"), TOOLS.BIG_NET, "Rimmington Strait big net");
  assert.equal(tool(16339, "Harpoon"), TOOLS.SHARK_HARPOON, "Rimmington Strait sharks");
  assert.equal(tool(16340, "Cage"), TOOLS.LOBSTER_POT, "Catherby Bay lobsters");
  assert.equal(tool(16340, "Harpoon"), TOOLS.HARPOON, "Catherby Bay tuna and swordfish");
  assert.equal(tool(16341, "Fish"), TOOLS.KARAMBWAN_VESSEL, "Mudskipper Sound karambwan");
  assert.equal(tool(16342, "Bait"), TOOLS.ANGLERFISH_ROD, "Gulf of Kourend anglerfish");
  assert.equal(tool(16343, "Net"), TOOLS.MONKFISH_NET, "Fremennik Strait monkfish, not the big net");
  assert.equal(tool(16343, "Harpoon"), TOOLS.HARPOON, "Fremennik Strait tuna and swordfish, not sharks");
  // The shore spots keep theirs.
  assert.equal(tool(N.FISHING_SPOT_21, "Small Net"), TOOLS.NET);
  assert.equal(tool(N.FISHING_SPOT_20, "Big Net"), TOOLS.BIG_NET);
  assert.equal(tool(N.FISHING_SPOT_55, "Net"), TOOLS.MONKFISH_NET);
  // Option hooks match exactly, so the lower-case nets are hooked too.
  for (const option of ["Small Net", "Small net", "Big Net", "Big net", "Net", "Bait", "Cage", "Harpoon", "Fish"]) {
    assert.equal(typeof handlers.get("Fishing spot")[option], "function", option);
  }
});

test("lantern harpooning takes any harpoon and a lit lantern, never bare hands", async () => {
  const taught = (name, request) => { if (name === "fishing:barehand-unlocked") request.allowed = true; };
  const { core, Fishing, fisher } = await fishingLoop({ emitCustomEvent: taught });
  const { NpcDefinition, ItemIdentifiers: I } = core;
  const { TOOLS, getSpotTool, hasToolRequirements } = Fishing;
  const lantern = TOOLS.LANTERN_HARPOON;

  const unlit = fisher({ items: [[I.HARPOON], [I.BULLSEYE_LANTERN]] }); // 4548, unlit
  assert.equal(hasToolRequirements(unlit, lantern), null, "an unlit lantern");
  assert.deepEqual(unlit.messages, [NO_LIT_LANTERN]);
  assert.equal(hasToolRequirements(fisher({ items: [[I.HARPOON], [I.BULLSEYE_LANTERN_3]] }), lantern).bonus, 100);
  assert.equal(hasToolRequirements(fisher({ items: [[I.HARPOON], [I.CANDLE_LANTERN_6]] }), lantern).bonus, 100, "black candle lantern");
  assert.equal(hasToolRequirements(fisher({ worn: [I.DRAGON_HARPOON, I.ABYSSAL_LANTERN_REDWOOD_LOGS_] }), lantern).bonus, 120,
    "a wielded harpoon and a worn abyssal lantern");
  assert.equal(hasToolRequirements(fisher({ worn: [I.LIT_BUG_LANTERN], items: [[I.CRYSTAL_HARPOON]] }), lantern).bonus, 135);
  const noHarpoon = fisher({ items: [[I.OIL_LANTERN_3]] });
  assert.equal(hasToolRequirements(noHarpoon, lantern), null);
  assert.equal(noHarpoon.messages.includes(NO_LIT_LANTERN), false, "the harpoon is asked for first");
  const low = fisher({ level: 51, items: [[I.HARPOON], [I.OIL_LANTERN_3]] });
  assert.equal(hasToolRequirements(low, lantern), null);
  assert.deepEqual(low.statements, ["You need to be at least level 52 Fishing to harpoon these fish."]);

  // Barbarian barehanding is taught here, yet a lantern spot stays the lantern harpoon (Wiki: Lantern harpooning).
  const definition = NpcDefinition.forId(15074);
  assert.equal(getSpotTool(15074, definition, 1, fisher({ items: [[I.OIL_LANTERN_3]] })), lantern);
});

test("squid: swordtip from 52 (55 XP), jumbo from 69 (75 XP), on charts fitted to the Wiki's observations", async () => {
  const { core, Fishing, fisher } = await fishingLoop();
  const { ItemIdentifiers: I } = core;
  const { TOOLS, FISH, catchChance, rollCatch } = Fishing;
  assert.equal(FISH.SWORDTIP_SQUID.id, I.RAW_SWORDTIP_SQUID);
  assert.equal(FISH.JUMBO_SQUID.id, I.RAW_JUMBO_SQUID);
  assert.equal(FISH.SWORDTIP_SQUID.experience, 55);
  assert.equal(FISH.JUMBO_SQUID.experience, 75);
  assert.equal(Fishing.rollInterval(TOOLS.LANTERN_HARPOON), 6, "Wiki: a six-tick action");
  assert.deepEqual(rollCatch(fisher({ level: 69 }), TOOLS.LANTERN_HARPOON, () => 0), [FISH.JUMBO_SQUID]);
  assert.deepEqual(rollCatch(fisher({ level: 68 }), TOOLS.LANTERN_HARPOON, () => 0), [FISH.SWORDTIP_SQUID], "jumbo needs 69");

  // Of the catches, the share that is jumbo: Wiki ~31% at 69 and 380 of 1,000 at 91; 39% at 78 with a crystal harpoon.
  const jumboShare = (level, bonus = 100) => {
    const jumbo = catchChance(level, FISH.JUMBO_SQUID, bonus);
    return jumbo / (jumbo + (1 - jumbo) * catchChance(level, FISH.SWORDTIP_SQUID, bonus));
  };
  assert.ok(Math.abs(jumboShare(69) - 0.31) < 0.03, `${jumboShare(69)} at 69`);
  assert.ok(Math.abs(jumboShare(91) - 0.38) < 0.02, `${jumboShare(91)} at 91`);
  assert.ok(Math.abs(jumboShare(78, 135) - 0.39) < 0.04, `${jumboShare(78, 135)} at 78, crystal`);
  // Wiki: ~400 squid an hour at 86 with a crystal harpoon, banking included; 1,000 six-tick rolls an hour.
  const perHour = (level, bonus) => {
    const jumbo = catchChance(level, FISH.JUMBO_SQUID, bonus);
    return 1000 * (jumbo + (1 - jumbo) * catchChance(level, FISH.SWORDTIP_SQUID, bonus));
  };
  assert.ok(perHour(86, 135) > 400 && perHour(86, 135) < 480, `${perHour(86, 135)} an hour at 86, crystal`);
});

test("a lantern harpooning session rolls every 6 ticks and ends when the lantern goes out of reach", async () => {
  const { core, fisher, amount, spot, start, ticks } = await fishingLoop();
  const { ItemIdentifiers: I, Location } = core;
  await withRandom(0.02, async () => {
    const p = fisher({ items: [[I.HARPOON], [I.BULLSEYE_LANTERN_3]], at: new Location(3002, 2272, 0) });
    const crest = spot(15074, 40, 3002, 2271);
    start(p, crest, "Harpoon");
    assert.deepEqual(p.messages, ["You start harpooning fish."]);
    ticks(3);
    assert.equal(amount(p, I.RAW_JUMBO_SQUID), 0);
    ticks(1);
    assert.equal(amount(p, I.RAW_JUMBO_SQUID), 1, "the first roll 4 ticks after the start line, as the other harpoons");
    assert.equal(p.messages.at(-1), "You catch a raw jumbo squid.");
    assert.equal(p.xp, 75);
    ticks(5);
    assert.equal(amount(p, I.RAW_JUMBO_SQUID), 1);
    ticks(1);
    assert.equal(amount(p, I.RAW_JUMBO_SQUID), 2, "then every 6");
    p.slots[1] = null; // the lantern is banked
    ticks(1);
    assert.equal(p.messages.at(-1), NO_LIT_LANTERN);
    ticks(12);
    assert.equal(amount(p, I.RAW_JUMBO_SQUID), 2);
  });
});

test("boat spots are fished from a deck: raft-only options refuse a skiff or sloop, and reach is from the sea tile", async () => {
  const { core, fisher, amount, spot, start, ticks } = await fishingLoop();
  const { ItemIdentifiers: I, Location } = core;
  const deck = new Location(12000, 12000, 0); // a deck's own tiles lie far from the sea
  await withBoats(() => withRandom(0, async () => {
    // Fremennik Strait (16343, 5x5 from 2343,3719): small net and harpoon, raft only.
    const strait = spot(16343, 50, 2343, 3719);
    const raft = fisher({ level: 62, items: [[I.SMALL_FISHING_NET]], at: deck, boat: { type: "raft" }, sea: new Location(2341, 3721, 0) });
    start(raft, strait, "Net");
    assert.deepEqual(raft.messages, ["You cast out your net..."]);
    ticks(3);
    assert.equal(amount(raft, I.RAW_MONKFISH), 1, "monkfish, not the big net's catch");
    assert.equal(raft.xp, 120);
    // Boat spots never move, so a session there doesn't stop at random (Math.random 0 would stop a shore spot's).
    ticks(15);
    assert.equal(amount(raft, I.RAW_MONKFISH), 4);
    raft.sea = new Location(2338, 3721, 0); // 5 tiles off: as far as the deck click reaches (range 1 + size 5 - 1)
    ticks(6);
    assert.equal(amount(raft, I.RAW_MONKFISH), 5, "still in reach");
    raft.sea = new Location(2337, 3721, 0); // drifted 6 tiles off the spot
    ticks(10);
    assert.equal(amount(raft, I.RAW_MONKFISH), 5, "out of reach, the session ended");

    // The click takes a spot from 5 tiles south-west of it, so fishing starts and goes on from there.
    const farRaft = fisher({ level: 62, items: [[I.SMALL_FISHING_NET]], at: deck, boat: { type: "raft" }, sea: new Location(2338, 3714, 0) });
    start(farRaft, strait, "Net");
    ticks(9);
    assert.equal(amount(farRaft, I.RAW_MONKFISH), 2);

    const harpooner = fisher({ items: [[I.HARPOON]], at: deck, boat: { type: "raft" }, sea: new Location(2345, 3724, 0) });
    start(harpooner, strait, "Harpoon");
    ticks(4);
    assert.equal(amount(harpooner, I.RAW_SWORDFISH) + amount(harpooner, I.BIG_SWORDFISH), 1, "tuna and swordfish, not sharks");

    for (const type of ["skiff", "sloop"]) {
      const big = fisher({ level: 99, items: [[I.SMALL_FISHING_NET], [I.HARPOON]], at: deck, boat: { type }, sea: new Location(2341, 3721, 0) });
      start(big, strait, "Net");
      start(big, strait, "Harpoon");
      ticks(6);
      assert.deepEqual(big.messages, [NOT_ON_RAFT, NOT_ON_RAFT], type);
      assert.equal(amount(big, I.RAW_MONKFISH) + amount(big, I.RAW_TUNA) + amount(big, I.RAW_SWORDFISH), 0, type);
    }
    const ashore = fisher({ items: [[I.SMALL_FISHING_NET]], at: new Location(2341, 3721, 0) });
    start(ashore, strait, "Net");
    assert.deepEqual(ashore.messages, [NOT_ON_BOAT]);

    // Gulf of Kourend (16342): anglerfish from any boat.
    const gulf = spot(16342, 51, 1885, 3762);
    const skiff = fisher({ level: 82, items: [[I.FISHING_ROD], [I.SANDWORMS, 10]], at: deck, boat: { type: "skiff" }, sea: new Location(1884, 3764, 0) });
    start(skiff, gulf, "Bait");
    assert.deepEqual(skiff.messages, ["You cast out your line..."]);
    ticks(4);
    assert.equal(amount(skiff, I.RAW_ANGLERFISH), 1);
    assert.equal(skiff.xp, 120);
    assert.equal(amount(skiff, I.SANDWORMS), 9);

    // Bay of Sarim (16338): bait from any boat, the small net from a raft only.
    const bay = spot(16338, 52, 3097, 3192);
    const sloop = fisher({ items: [[I.FISHING_ROD], [I.FISHING_BAIT, 10], [I.SMALL_FISHING_NET]], at: deck, boat: { type: "sloop" }, sea: new Location(3096, 3191, 0) });
    start(sloop, bay, "Small net");
    assert.deepEqual(sloop.messages, [NOT_ON_RAFT]);
    start(sloop, bay, "Bait");
    assert.equal(sloop.messages[1], "You cast out your line...");
    ticks(4);
    assert.equal(amount(sloop, I.RAW_HERRING), 1);
    const smallNet = fisher({ items: [[I.SMALL_FISHING_NET]], at: deck, boat: { type: "raft" }, sea: new Location(3096, 3191, 0) });
    start(smallNet, bay, "Small net");
    ticks(3);
    assert.equal(amount(smallNet, I.RAW_ANCHOVIES), 1, "the boat spot's lower-case Small net");

    // Rimmington Strait (16339): its lower-case Big net from a raft.
    const rimmington = spot(16339, 53, 2885, 3194);
    const bigNet = fisher({ items: [[I.BIG_FISHING_NET]], at: deck, boat: { type: "raft" }, sea: new Location(2884, 3193, 0) });
    start(bigNet, rimmington, "Big net");
    assert.deepEqual(bigNet.messages, ["You cast out your net..."]);
    ticks(3);
    assert.equal(amount(bigNet, I.RAW_MACKEREL), 2, "the big net's two mackerel rolls");
  }));
});

test("diabolic worms at both anglerfish spots: 13-100, 79.2 XP, and a roll a tick sooner after half the catches", async () => {
  const { core, Fishing, fisher, amount, spot, start, ticks } = await fishingLoop();
  const { NpcDefinition, NpcIdentifiers: N, ItemIdentifiers: I, Location } = core;
  const { TOOLS, FISH, catchChance, getSpotTool } = Fishing;
  const bait = (npcId, p) => getSpotTool(npcId, NpcDefinition.forId(npcId), 1, p);
  for (const npcId of [N.ROD_FISHING_SPOT_16, 16342]) {
    assert.equal(bait(npcId, fisher({ items: [[I.FISHING_ROD], [I.SANDWORMS, 5]] })), TOOLS.ANGLERFISH_ROD, `${npcId} sandworms`);
    assert.equal(bait(npcId, fisher({ items: [[I.FISHING_ROD], [I.DIABOLIC_WORMS, 5]] })), TOOLS.ANGLERFISH_DIABOLIC_ROD, `${npcId} worms`);
    assert.equal(bait(npcId, fisher({ items: [[I.FISHING_ROD], [I.SANDWORMS, 5], [I.DIABOLIC_WORMS, 5]] })),
      TOOLS.ANGLERFISH_DIABOLIC_ROD, `${npcId}: the worms first`);
  }
  // Wiki (Raw anglerfish): sandworms 3-36, diabolic worms 13-100.
  assert.equal(catchChance(82, FISH.ANGLERFISH_DIABOLIC), 86 / 256);
  assert.equal(catchChance(99, FISH.ANGLERFISH_DIABOLIC), 101 / 256);
  assert.equal(FISH.ANGLERFISH_DIABOLIC.experience, 79.2);
  assert.equal(TOOLS.ANGLERFISH_DIABOLIC_ROD.haste, 0.5);
  assert.equal(TOOLS.ANGLERFISH_ROD.haste, 0);

  // Every roll lands and every haste roll succeeds: rolls 4 ticks apart, not the rod's 5. The sandworms stay.
  const deck = new Location(12000, 12000, 0);
  await withBoats(() => withRandom(0, async () => {
    const gulf = spot(16342, 60, 1885, 3762);
    const worms = fisher({ level: 82, items: [[I.FISHING_ROD], [I.DIABOLIC_WORMS, 10], [I.SANDWORMS, 10]], at: deck, boat: { type: "sloop" }, sea: new Location(1884, 3764, 0) });
    const sand = fisher({ level: 82, items: [[I.FISHING_ROD], [I.SANDWORMS, 10]], at: deck, boat: { type: "sloop" }, sea: new Location(1884, 3764, 0) });
    start(worms, gulf, "Bait");
    start(sand, gulf, "Bait");
    ticks(12);
    assert.equal(amount(worms, I.RAW_ANGLERFISH), 3, "rolls on ticks 4, 8 and 12");
    assert.equal(amount(sand, I.RAW_ANGLERFISH), 2, "rolls on ticks 4 and 9");
    assert.equal(amount(worms, I.DIABOLIC_WORMS), 7);
    assert.equal(amount(worms, I.SANDWORMS), 10);
    assert.ok(Math.abs(worms.xp - 3 * 79.2) < 1e-9, `${worms.xp}`);
    assert.equal(sand.xp, 240);
  }));
});

test("when the diabolic worms run out, fishing goes on with sandworms, and stops on the no-bait line with neither", async () => {
  const { core, fisher, amount, spot, start, ticks } = await fishingLoop();
  const { ItemIdentifiers: I, Location } = core;
  const deck = new Location(12000, 12000, 0);
  const sea = new Location(1884, 3764, 0);
  await withBoats(() => withRandom(0, async () => {
    const gulf = spot(16342, 61, 1885, 3762);
    const both = fisher({ level: 82, items: [[I.FISHING_ROD], [I.DIABOLIC_WORMS, 1], [I.SANDWORMS, 10]], at: deck, boat: { type: "sloop" }, sea });
    const wormOnly = fisher({ level: 82, items: [[I.FISHING_ROD], [I.DIABOLIC_WORMS, 1]], at: deck, boat: { type: "sloop" }, sea });
    start(both, gulf, "Bait");
    start(wormOnly, gulf, "Bait");
    ticks(20);
    // The worm's roll on tick 4 hastes the next to tick 8; then sandworms every 5 ticks (13, 18).
    assert.equal(amount(both, I.RAW_ANGLERFISH), 4, both.messages.join(" | "));
    assert.equal(amount(both, I.DIABOLIC_WORMS), 0);
    assert.equal(amount(both, I.SANDWORMS), 7);
    assert.ok(Math.abs(both.xp - (79.2 + 3 * 120)) < 1e-9, `${both.xp}`);
    assert.ok(!both.messages.includes("You do not have the required bait."), both.messages.join(" | "));
    // With no sandworms to go on with, the last worm's catch ends the session, as a click with no bait is refused.
    assert.equal(amount(wormOnly, I.RAW_ANGLERFISH), 1);
    assert.equal(wormOnly.messages.at(-1), "You do not have the required bait.");
  }));
});

test("each island's lantern spots have its own id, and the boat spots stand where recordings or their Wiki pins put them", () => {
  const spawns = require("../data/definitions/npc-spawns.json");
  const lanterns = spawns.filter((spawn) => [15074, 15078, 15081, 15085].includes(spawn.id));
  const square = (spawn) => `${Math.floor(spawn.x / 64)}_${Math.floor(spawn.y / 64)}`;
  // The cache names each id by its map square: 0_46_35_lanternfish (15074), 0_32_40 (15078), 0_18_42 (15081), 0_32_57 (15085).
  const expected = { 15074: "46_35", 15078: "32_40", 15081: "18_42", 15085: "32_57" };
  assert.equal(lanterns.length, 11);
  for (const spawn of lanterns) assert.equal(square(spawn), expected[spawn.id], `${spawn.id} at ${spawn.x},${spawn.y}`);
  assert.deepEqual(Object.fromEntries(Object.keys(expected).map((id) => [id, lanterns.filter((spawn) => spawn.id === Number(id)).length])),
    { 15074: 2, 15078: 2, 15081: 6, 15085: 1 }, "as many as recordings show; 15081's six are the Wiki's pins");
  const boats = spawns.filter((spawn) => spawn.id >= 16338 && spawn.id <= 16343).map(({ id, x, y }) => [id, x, y]);
  // The south-west tile of each 5x5 spot. 16343 is on no recording and stands at its pin.
  assert.deepEqual(boats.sort((a, b) => a[0] - b[0]), [
    [16338, 3097, 3192], [16339, 2885, 3194], [16340, 2826, 3412], [16341, 2890, 3132], [16342, 1885, 3762], [16343, 2343, 3719],
  ]);
});
