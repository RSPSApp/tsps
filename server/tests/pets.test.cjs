// Run after `yarn build`: node --test tests/pets.test.cjs
const assert = require("node:assert/strict");
const { test, beforeEach } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
require("../dist/game/cache/CachePipeline").CachePipeline.initialize();

const { Skill } = require("../dist/game/model/Skill");
const { Location } = require("../dist/game/model/Location");
const { ItemDefinition } = require("../dist/game/definition/ItemDefinition");
const { ItemIdentifiers } = require("../dist/util/ItemIdentifiers");
const { NpcIdentifiers } = require("../dist/util/NpcIdentifiers");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { Animation } = require("../dist/game/model/Animation");

const events = new Map();
const broadcasts = [];
const loginHooks = [];
const logoutHooks = [];
const deathHooks = [];
const collectionLogObtains = [];
const prompts = [];
const dialogues = [];
const npcApi = {};
let processCycle = 0;
const world = {
  sendMessage: (message) => broadcasts.push(message),
  getNpcs: () => npcApi,
  getAddNPCQueue: () => npcApi.addQueue,
  getRemoveNPCQueue: () => npcApi.removeQueue,
  getProcessCycle: () => processCycle,
};
npcApi.add = () => false;
npcApi.get = () => null;
npcApi.addQueue = [];
npcApi.removeQueue = [];
npcApi.npcs = [];
npcApi[Symbol.iterator] = function* () {
  yield* this.npcs;
};

const Pets = require("../plugins/npcs/Pets.plugin");
class PlayerDialogue {
  constructor(index, text, head) { this.index = index; this.text = text; this.head = head; }
}
class DialogueChainBuilder {
  add(entry) { this.entry = entry; return this; }
}
/** Runs CatInteract's delayed item reactions when the test advances ticks. */
const pendingTasks = [];
class CountdownTask {
  constructor(key, ticks, onComplete) { this.ticks = ticks; this.onComplete = onComplete; }
}
const taskManager = {
  submit(task) { pendingTasks.push(task); },
  cancelTasks() {},
};
function advance(ticks) {
  for (let i = 0; i < ticks; i++) {
    for (const task of pendingTasks.splice(0)) {
      if (--task.ticks <= 0) task.onComplete();
      else pendingTasks.push(task);
    }
  }
}
const catStrokes = [];
Pets.register({
  core: { ItemIdentifiers, NpcIdentifiers, ItemDefinition, CacheDefinitions, PlayerDialogue, DialogueChainBuilder, Animation, CountdownTask, TaskManager: taskManager },
  getWorld: () => world,
  getRegionManager: () => ({ blocked: () => true, canProjectileMove: () => true, getClipping: () => 0 }),
  getItemOnGroundManager: () => ({ registerNonGlobal() {}, registerLocation() {} }),
  persistAttribute() {},
  onCustomEvent: (name, handler) => {
    const previous = events.get(name);
    events.set(name, previous ? event => { previous(event); handler(event); } : handler);
  },
  emitCustomEvent: (name, request) => {
    if (name === "collection-log:obtain") {
      collectionLogObtains.push(request);
      request.player.messages?.push?.(`[log ${request.itemId}${request.silent ? " silent" : ""}]`);
    }
    if (name === "cat:stroked") catStrokes.push(request);
    // Stub the public diary query here; real service coverage is in chompy-pet-acquisition.
    if (name === "diary:is-reward-claimed") request.claimed = request.player.getAttribute("achievement-diaries:rewards")?.western?.includes("elite") === true;
  },
  onItemDropPolicy() {},
  onItemOnNpc() {},
  onNpcRoute() {},
  onItemOnItem() {},
  onItemAction() {},
  onAnyNpcInteraction() {},
  onInterfaceActionClick() {},
  onNpcClick() {},
  onNpcDialogueCondition() {},
  onNpcInteraction() {},
  onPlayerLogout: (handler) => logoutHooks.push(handler),
  onPlayerDisconnect() {},
  onPlayerLogin: (handler) => loginHooks.push(handler),
  onPlayerDeath: (handler) => deathHooks.push(handler),
  sendMultiChatboxPrompt: (player, title, ...pairs) => {
    prompts.push({ player, title, pairs });
    return true;
  },
  log() {},
});

const BarbarianAssault = require("../plugins/minigames/BarbarianAssault.plugin");
const baEvents = new Map();
const baDeathHooks = [];
BarbarianAssault.register({
  core: { NpcIdentifiers, ItemIdentifiers },
  persistAttribute() {},
  onNpcDeath: (handler) => baDeathHooks.push(handler),
  onNpcInteraction() {},
  onCustomEvent: (name, handler) => {
    const previous = baEvents.get(name);
    baEvents.set(name, previous ? event => { previous(event); handler(event); } : handler);
  },
  emitCustomEvent: (name, request) => {
    // The Pets plugin already owns pets:award in the shared `events` map.
    (events.get(name) ?? baEvents.get(name))?.(request);
  },
});

const GIANT_SQUIRREL = 20659;
const AIR_RIFT_GUARDIAN = 20667;
const BLOOD_RIFT_GUARDIAN = 20691;
const HELLPUPPY = 13247;
const SNAKELING_ITEM = 12921;

/** A player whose follower is already out, so awards land in the backpack. */
function createPlayer({ level = 99, xp = 13034431 } = {}) {
  const attributes = new Map([["pets:current", { isRegistered: () => true, getId: () => -1 }]]);
  const inventory = [];
  const messages = [];
  const chats = [];
  const sounds = [];
  const animations = [];
  let location = new Location(0, 0, 0);
  return {
    messages,
    chats,
    sounds,
    animations,
    inventory,
    getUsername: () => "Tester", getDisplayName: () => "Tester",
    getIndex: () => 1,
    isPlayerBot: () => false,
    getHitpoints: () => 99,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getSkillManager: () => ({ getMaxLevel: () => level, getExperience: () => xp }),
    getInventory: () => ({
      isFull: () => inventory.length >= 28,
      getFreeSlots: () => 28 - inventory.length,
      adds: (itemId) => inventory.push(itemId),
      deleteNumber: (itemId, amount) => {
        for (let i = 0; i < amount; i++) inventory.splice(inventory.indexOf(itemId), 1);
      },
      contains: (itemId) => inventory.includes(itemId),
    }),
    getBanks: () => [],
    getBank: () => ({ adds: () => true, contains: () => false }),
    getPacketSender: () => ({
      sendConfig() {},
      sendVarbit() {},
      sendSoundEffect(id) { sounds.push(id); },
    }),
    getDialogueManager: () => ({ startDialogues: (chain) => dialogues.push(chain?.entry ?? null) }),
    forceChat: (message) => chats.push(message),
    getArea: () => null,
    getPrivateArea: () => null,
    outterTiles: () => [new Location(1, 1, 0)],
    getLocation: () => location,
    setLocation: (next) => { location = next; },
    setPositionToFace() {},
    performAnimation: (anim) => animations.push(anim.getId()),
    getMovementQueue: () => ({ reset() {} }),
    sendMessage: (message) => messages.push(message),
  };
}

function createPetNpc(player, npcId) {
  return {
    id: npcId,
    transformed: undefined,
    chats: [],
    isRegistered: () => true,
    isPet: () => true,
    getId() {
      return this.transformed ?? this.id;
    },
    getRealId() {
      return this.id;
    },
    getIndex: () => 7,
    getOwner: () => player,
    getLocation: () => new Location(0, 0, 0),
    getDefinition: () => ({ getName: () => "pet" }),
    setNpcTransformationId(id) {
      this.transformed = id;
    },
    animations: [],
    performAnimation(anim) {
      this.animations.push(anim.getId());
    },
    forceChat(message) {
      this.chats.push(message);
    },
    exactMove(to, options) {
      this.leap = { to, ...options };
    },
  };
}

/** A rat (or hell-rat) one tile east of the player's cat. */
function createVermin(name, at = new Location(1, 0, 0)) {
  return {
    chats: [],
    isRegistered: () => true,
    getLocation: () => at,
    getDefinition: () => ({ getName: () => name }),
    forceChat(message) { this.chats.push(message); },
  };
}

const realRandom = Math.random;
beforeEach(() => {
  Math.random = realRandom;
  broadcasts.length = 0;
  collectionLogObtains.length = 0;
  prompts.length = 0;
  dialogues.length = 0;
  pendingTasks.length = 0;
  npcApi.npcs.length = 0;
  npcApi.addQueue.length = 0;
  npcApi.removeQueue.length = 0;
  processCycle = 0;
});

test("agility rolls the giant squirrel at 1 in (base - level * 25)", () => {
  const player = createPlayer({ level: 99 });
  let seen;
  Math.random = () => { seen = true; return 1 / (35609 - 99 * 25) - 1e-9; };
  events.get("agility:success")({ player, skill: Skill.AGILITY, petBase: 35609 });
  assert.ok(seen);
  assert.deepEqual(player.inventory, [GIANT_SQUIRREL]);
  // Live has no world message for it, only the player's own lines (227/01857:421576-421590).
  assert.deepEqual(broadcasts, [], "no world broadcast");

  const miss = createPlayer();
  Math.random = () => 1 / (35609 - 99 * 25);
  events.get("agility:success")({ player: miss, skill: Skill.AGILITY, petBase: 35609 });
  assert.deepEqual(miss.inventory, [], "a roll at 1 / chance misses");
});

test("an action without a rate never rolls", () => {
  const player = createPlayer();
  Math.random = () => 0;
  events.get("hunter:success")({ player, skill: Skill.HUNTER, npcId: -1 });
  assert.deepEqual(player.inventory, []);
});

test("the rift guardian takes the colour of the rune crafted and rolls per essence", () => {
  const player = createPlayer();
  let rolls = 0;
  Math.random = () => (++rolls === 3 ? 0 : 1);
  events.get("runecrafting:success")({
    player,
    skill: Skill.RUNECRAFTING,
    petBase: 1795758,
    rolls: 3,
    runeId: ItemIdentifiers.AIR_RUNE,
  });
  assert.equal(rolls, 3);
  assert.deepEqual(player.inventory, [AIR_RIFT_GUARDIAN]);
});

test("a second pet of the same skill is a would-have-been-followed miss", () => {
  const player = createPlayer();
  Math.random = () => 0;
  events.get("runecrafting:success")({ player, skill: Skill.RUNECRAFTING, petBase: 1795758, runeId: ItemIdentifiers.AIR_RUNE });
  events.get("runecrafting:success")({ player, skill: Skill.RUNECRAFTING, petBase: 804984, runeId: ItemIdentifiers.BLOOD_RUNE });
  assert.deepEqual(player.inventory, [AIR_RIFT_GUARDIAN]);
  assert.ok(!player.inventory.includes(BLOOD_RIFT_GUARDIAN));
  assert.equal(player.messages.at(-1), "<col=ef1020>You have a funny feeling like you would have been followed...</col>");
});

test("a boss pet drop goes to the killer, not the floor", () => {
  const player = createPlayer();
  const drops = [{ itemId: ItemIdentifiers.BONES, amount: 1 }, { itemId: HELLPUPPY, amount: 1 }];
  events.get("npc-drops:roll")({ player, drops });
  assert.deepEqual(drops.map((drop) => drop.itemId), [ItemIdentifiers.BONES]);
  assert.deepEqual(player.inventory, [HELLPUPPY]);
  assert.deepEqual(player.getAttribute("pets.owned"), [HELLPUPPY]);
});

// rsprox_transcripts/234/03285.txt:287458-287462 (and 227/00101, 227/01857): the red follow line, then the purple
// "automatically insured" line, then the collection log's.
test("a new pet: the follow line, the insurance line, then the collection log, as recorded", () => {
  const player = createPlayer();
  player.setAttribute("pets:current", undefined);
  events.get("npc-drops:roll")({ player, drops: [{ itemId: HELLPUPPY, amount: 1 }] });
  const logAt = player.messages.findIndex((m) => m.startsWith("[log "));
  const insuredAt = player.messages.indexOf("<col=800080>Your new pet has been automatically insured. If lost, it can be reclaimed from Probita in Ardougne.</col>");
  assert.ok(insuredAt >= 0, player.messages.join(" | "));
  assert.ok(logAt > insuredAt, `the log comes last: ${player.messages.join(" | ")}`);
  assert.equal(player.messages[insuredAt - 1], "<col=ef1020>You have a funny feeling like you're being followed.</col>");
  const before = player.messages.slice(0, insuredAt);
  assert.ok(!before.some((m) => m.startsWith("[log ")), "no log line before the pet's");
});

test("every owned pet reaches the collection log; only the new one announces itself", () => {
  const player = createPlayer();
  player.setAttribute("pets.owned", [HELLPUPPY, GIANT_SQUIRREL]);
  events.get("npc-drops:roll")({ player, drops: [{ id: 12921, amount: 1 }] });
  assert.deepEqual(collectionLogObtains.map(({ itemId, ensure, silent }) => [itemId, ensure, silent]), [
    [HELLPUPPY, true, false],
    [GIANT_SQUIRREL, true, false],
    [SNAKELING_ITEM, true, false],
  ]);
  assert.ok(collectionLogObtains.every((request) => request.player === player));
});

// Probita's old immediate-return shortcut is replaced by native selection/Confirm.
// Its stronger real-object coverage lives in pet-recovery-interface.test.cjs.

test("every skilling-pet collection log item has a roll source", () => {
  const ClogData = require("../plugins/achievements/collectionlog/Data.CollectionLog");
  ClogData({ core: { CacheDefinitions: require("../dist/game/cache/CacheDefinitions").CacheDefinitions } });
  const skilling = ClogData.tabs().flatMap((tab) => tab.categories).find((category) => category.struct === 529)?.items ?? [];
  assert.ok(skilling.length > 0, "the Skilling Pets collection log category is empty");
  const rollable = new Set(Pets.__internals.PETS.filter((pet) => pet.skill != null).map((pet) => pet.itemId));
  for (const itemId of skilling) {
    assert.ok(rollable.has(itemId), `collection log item ${itemId} has no skilling roll source`);
  }
});

test("every metamorphosis cycle stays inside the pet's family", () => {
  const { PETS, PET_BY_ID, petFamily } = Pets.__internals;
  for (const pet of PETS) {
    if (pet.morphId === 0) continue;
    const next = PET_BY_ID.get(pet.morphId);
    assert.ok(next, `${pet.enumName} morphs to unknown npc ${pet.morphId}`);
    assert.equal(petFamily(next), petFamily(pet), `${pet.enumName} morphs outside its family`);
  }
});

test("metamorphosis cycles one step and stores the chosen variant", () => {
  const player = createPlayer();
  const npc = createPetNpc(player, 2130);
  player.setAttribute("pets:current", npc);

  assert.equal(Pets.__internals.morph(player, npc), true);
  assert.equal(npc.transformed, 2131);
  assert.deepEqual(player.getAttribute("pets:variant"), { "item:12921": 2131 });

  assert.equal(Pets.__internals.morph(player, npc), true);
  assert.equal(npc.transformed, 2132);

  assert.equal(Pets.__internals.morph(player, npc), true);
  assert.equal(npc.transformed, 2130);
  assert.deepEqual(player.getAttribute("pets:variant"), { "item:12921": 2130 });
});

test("a pet with no metamorphosis cycle refuses to morph", () => {
  const player = createPlayer();
  const npc = createPetNpc(player, Pets.__internals.PETS.find(pet => pet.enumName === "BEAVER").petId);
  player.setAttribute("pets:current", npc);
  assert.equal(Pets.__internals.morph(player, npc), false);
  assert.equal(npc.transformed, undefined);
  assert.equal(player.getAttribute("pets:variant"), undefined);
});

test("the legacy base-item ownership re-applies its stored variant to a freshly summoned follower", () => {
  const player = createPlayer();
  player.setAttribute("pets.owned", [SNAKELING_ITEM]);
  player.setAttribute("pets:variant", { "item:12921": 2132 });
  const pet = Pets.__internals.PET_BY_ITEM_ID.get(SNAKELING_ITEM);
  const npc = createPetNpc(player, 2130);
  Pets.__internals.applyStoredVariant(player, npc, pet);
  assert.equal(npc.transformed, 2132);
});

// Cross-item Rift ownership/variant/base-log assertions now run through the real
// native unlocked chooser in rift-guardian-menu-native.test.cjs.

test("a cached Metamorphosis option dispatches to morph, Talk-to to interact", () => {
  const player = createPlayer();
  const npc = createPetNpc(player, 2130);
  player.setAttribute("pets:current", npc);
  const definition = { getActions: () => ["Talk-to", null, "Pick-up", "Metamorphosis", null] };

  assert.equal(Pets.__internals.handlePetClick({ player, npc, npcId: 2130, clickType: 4, definition }), true);
  assert.equal(npc.transformed, 2131);
  assert.equal(Pets.__internals.handlePetClick({ player, npc, npcId: 2130, clickType: 1, definition }), true);
  assert.deepEqual(player.inventory, []);
});

test("the follower's Emote option cycles its boss animations with a cooldown", () => {
  const player = createPlayer();
  const npc = createPetNpc(player, NpcIdentifiers.BUTCH_2);
  player.setAttribute("pets:current", npc);
  const definition = { getActions: () => ["Talk-to", null, "Pick-up", "Emote", null] };
  const click = () => Pets.__internals.handlePetClick({ player, npc, npcId: NpcIdentifiers.BUTCH_2, clickType: 4, definition });

  assert.equal(click(), true);
  assert.deepEqual(npc.animations, [10340], "the first Vardorvis animation");
  assert.equal(click(), true, "an immediate repeat is still handled");
  assert.deepEqual(npc.animations, [10340], "the cooldown holds the second emote");
  assert.equal(player.messages.at(-1), "You must wait a moment before your pet can do another emote.");

  processCycle = 8;
  assert.equal(click(), true);
  assert.deepEqual(npc.animations, [10340, 10345], "the next animation after the cooldown");
});

test("an awakened Vardorvis kill unlocks Butch's death emote in the cycle", () => {
  const player = createPlayer();
  const npc = createPetNpc(player, NpcIdentifiers.BUTCH_2);
  const butch = Pets.__internals.PETS.find((p) => p.enumName === "BUTCH");
  const emote = () => Pets.__internals.handlePetEmote(player, npc, butch);

  // Play the four base emotes so the next step is the gated death emote.
  for (let i = 0; i < 4; i++) { assert.equal(emote(), true); processCycle += 8; }
  assert.deepEqual(npc.animations, [10340, 10345, 10342, 10341]);

  // Locked: the death emote is skipped and the cycle wraps to the melee again.
  assert.equal(emote(), true);
  assert.deepEqual(npc.animations, [10340, 10345, 10342, 10341, 10340]);

  // Unlocked: the death emote plays at its step.
  player.setAttribute("vardorvis:awakened-kills", 1);
  assert.equal(Pets.__internals.petEmoteStep(player, butch, 4), 10347);
  npc.__petEmote.index = 4;
  processCycle += 8;
  assert.equal(emote(), true);
  assert.equal(npc.animations.at(-1), 10347);
});

test("Wisp's death emote needs its owner's awakened Whisperer kill, preserving the ordinary cycle", () => {
  const wisp = Pets.__internals.PETS.find((pet) => pet.enumName === "WISP");
  const locked = createPlayer();
  locked.setAttribute("whisperer:kills", 100);
  locked.setAttribute("vardorvis:awakened-kills", 1);
  const lockedNpc = createPetNpc(locked, NpcIdentifiers.WISP_2);
  for (let i = 0; i < 4; i++) {
    assert.equal(Pets.__internals.handlePetEmote(locked, lockedNpc, wisp), true);
    processCycle += 8;
  }
  assert.deepEqual(lockedNpc.animations, [10234, 10254, 10253, 10234], "normal or another boss's kills do not unlock death");

  // No awakened Whisperer completion producer exists yet: this is a controlled earned-state fixture.
  const earned = createPlayer();
  earned.setAttribute("whisperer:awakened-kills", 1);
  const earnedNpc = createPetNpc(earned, NpcIdentifiers.WISP_2);
  for (let i = 0; i < 5; i++) {
    assert.equal(Pets.__internals.handlePetEmote(earned, earnedNpc, wisp), true);
    processCycle += 8;
  }
  assert.deepEqual(earnedNpc.animations, [10234, 10254, 10253, 10262, 10234]);
  assert.equal(Pets.__internals.petEmoteStep(locked, wisp, 3), null, "another owner's completion cannot unlock it");
});

test("a normal logout and login rebuilds exactly one follower from the item", () => {
  const player = createPlayer();
  player.setAttribute("pets:current", undefined);
  player.setAttribute("pets:last", SNAKELING_ITEM);
  player.inventory.push(SNAKELING_ITEM);
  const loggedIn = loginHooks[0]({ player });
  assert.equal(loggedIn, undefined);
  assert.deepEqual(player.inventory, []);
  assert.equal(player.getAttribute("pets:last"), SNAKELING_ITEM);
});

test("dropping a pet while another follows: 'You already have a follower.' (232/03153:10326)", () => {
  const player = createPlayer();
  player.setAttribute("pets:current", createPetNpc(player, 2130));
  assert.equal(Pets.__internals.drop(player, HELLPUPPY), true);
  assert.equal(player.messages.at(-1), "You already have a follower.");
});

test("pickup keeps the follower when the backpack is full", () => {
  const player = createPlayer();
  const npc = createPetNpc(player, 2130);
  player.setAttribute("pets:current", npc);
  for (let i = 0; i < 28; i++) player.inventory.push(995);
  assert.equal(Pets.__internals.pickup(player, npc), true);
  assert.equal(player.getAttribute("pets:current"), npc);
  assert.equal(player.messages.at(-1), "You don't have enough inventory space to pick up your follower.");
});

test("an item-gated metamorphosis is denied until its item is used", () => {
  const player = createPlayer();
  const npc = createPetNpc(player, 6722); // Heron -> Great blue heron needs spirit flakes
  player.setAttribute("pets:current", npc);

  assert.equal(Pets.__internals.morph(player, npc), true);
  assert.equal(npc.transformed, undefined);
  assert.equal(player.getAttribute("pets:variant"), undefined);
  assert.match(player.messages.at(-1), /spirit flakes/);

  player.inventory.push(ItemIdentifiers.SPIRIT_FLAKES);
  assert.equal(Pets.__internals.morph(player, npc), true);
  assert.equal(npc.transformed, 10636);
  assert.deepEqual(player.inventory, []);
  assert.deepEqual(player.getAttribute("pets:morph-unlocks"), ["skill:fishing"]);

  // Back to Heron is free; the permanent unlock lets it re-morph with no flakes.
  assert.equal(Pets.__internals.morph(player, npc), true);
  assert.equal(npc.transformed, 6722);
  assert.equal(Pets.__internals.morph(player, npc), true);
  assert.equal(npc.transformed, 10636);
  assert.deepEqual(player.getAttribute("pets:morph-unlocks"), ["skill:fishing"]);
});

test("a completion-gated metamorphosis is denied until the activity is completed", () => {
  const player = createPlayer();
  const npc = createPetNpc(player, NpcIdentifiers.YOUNGLLEF_2);
  player.setAttribute("pets:current", npc);

  assert.equal(Pets.__internals.morph(player, npc), true);
  assert.equal(npc.transformed, undefined);
  assert.match(player.messages.at(-1), /Corrupted Gauntlet/);

  player.setAttribute("gauntlet:stats", { completions: { regular: 0, corrupted: 1 } });
  assert.equal(Pets.__internals.morph(player, npc), true);
  assert.equal(npc.transformed, NpcIdentifiers.CORRUPTED_YOUNGLLEF_2);
});

test("Bran and Ric are free metamorphosis forms", () => {
  const player = createPlayer();
  const npc = createPetNpc(player, NpcIdentifiers.BRAN_2);
  player.setAttribute("pets:current", npc);
  assert.equal(Pets.__internals.morph(player, npc), true);
  assert.equal(npc.transformed, 12595);
  assert.equal(Pets.__internals.morph(player, npc), true);
  assert.equal(npc.transformed, NpcIdentifiers.BRAN_2);
});

test("the Little nightmare needs a parasitic egg for its Parasite form", () => {
  const player = createPlayer();
  const npc = createPetNpc(player, NpcIdentifiers.LITTLE_NIGHTMARE_2);
  player.setAttribute("pets:current", npc);
  assert.equal(Pets.__internals.morph(player, npc), true);
  assert.equal(npc.transformed, undefined);
  assert.match(player.messages.at(-1), /parasitic egg/);

  player.inventory.push(ItemIdentifiers.PARASITIC_EGG);
  assert.equal(Pets.__internals.morph(player, npc), true);
  assert.equal(npc.transformed, NpcIdentifiers.LITTLE_PARASITE_2);
  assert.deepEqual(player.inventory, []);
});

test("Gull must be fed 50 fish before it metamorphoses into Gulliver", () => {
  const player = createPlayer();
  const npc = createPetNpc(player, NpcIdentifiers.GULL_7);
  player.setAttribute("pets:current", npc);
  assert.equal(Pets.__internals.morph(player, npc), true);
  assert.equal(npc.transformed, undefined);
  assert.match(player.messages.at(-1), /feed Gull 50/);

  for (let i = 0; i < 50; i++) {
    player.inventory.push(ItemIdentifiers.RAW_SARDINE);
    Pets.__internals.handleGullFeed({ player, target: npc, itemId: ItemIdentifiers.RAW_SARDINE });
  }
  assert.equal(player.getAttribute("pets:gull-fed"), 50);
  assert.deepEqual(player.inventory, []);
  assert.equal(Pets.__internals.morph(player, npc), true);
  assert.equal(npc.transformed, 14932);
});

test("Noon and Midnight metamorphose across items under one ownership record", () => {
  const player = createPlayer();
  const npc = createPetNpc(player, 7892);
  player.setAttribute("pets:current", npc);
  player.setAttribute("pets.owned", [21748]);
  assert.equal(Pets.__internals.morph(player, npc), true);
  assert.equal(npc.transformed, 7893);
  assert.deepEqual(player.getAttribute("pets:variant"), { "group:noon": 7893 });
  assert.equal(Pets.__internals.pickup(player, npc), true);
  assert.deepEqual(player.inventory, [21750]);
  assert.deepEqual(player.getAttribute("pets.owned"), [21750]);
});

test("the Baby mole-rat needs both mole parts", () => {
  const player = createPlayer();
  const npc = createPetNpc(player, 6635);
  player.setAttribute("pets:current", npc);
  assert.equal(Pets.__internals.morph(player, npc), true);
  assert.equal(npc.transformed, undefined);
  assert.match(player.messages.at(-1), /mole claw and mole skin/);

  player.inventory.push(ItemIdentifiers.MOLE_CLAW);
  assert.equal(Pets.__internals.morph(player, npc), true);
  assert.equal(npc.transformed, undefined);

  player.inventory.push(ItemIdentifiers.MOLE_SKIN);
  assert.equal(Pets.__internals.morph(player, npc), true);
  assert.equal(npc.transformed, 10651);
  assert.deepEqual(player.inventory, []);
});

// The obsolete Rift talisman-cycle expectation is superseded by real native
// unlocked-menu/ownership coverage in rift-guardian-menu-native.test.cjs.

test("the Chompy chick requires a claimed elite reward rather than the old synthetic flag", () => {
  const player = createPlayer();
  player.setAttribute("achievement-diary:western-provinces:elite", true);
  events.get("npc-drops:roll")({ player, drops: [{ itemId: 13071, amount: 1 }] });
  assert.deepEqual(player.inventory, []);
  assert.equal(player.getAttribute("pets.owned"), undefined);

  player.setAttribute("achievement-diaries:rewards", { western: ["elite"] });
  events.get("npc-drops:roll")({ player, drops: [{ itemId: 13071, amount: 1 }] });
  assert.deepEqual(player.inventory, [13071]);
});

test("a kitten grows into an adult cat when its growth counter fills", () => {
  const player = createPlayer();
  const npc = createPetNpc(player, 5591);
  player.setAttribute("pets:current", npc);
  const pet = Pets.__internals.PET_BY_ID.get(5591);
  Pets.__internals.trackCatFollower(player, npc, pet);
  const state = player.getAttribute("pets:cat");
  assert.equal(state.stage, "kitten");
  state.growth = 119;
  assert.equal(Pets.__internals.catTick(player), true);
  const grown = player.getAttribute("pets:current");
  assert.equal(grown.getId(), 1619);
  assert.equal(player.getAttribute("pets:last"), 1561);
  assert.equal(player.getAttribute("pets:cat").stage, "cat");
  assert.equal(player.messages.at(-1), "Your kitten has grown into a cat.");
});

test("feeding resets hunger and milk reverts a hell-kitten to its colour", () => {
  const player = createPlayer();
  const kittenNpc = createPetNpc(player, 5591);
  player.setAttribute("pets:current", kittenNpc);
  Pets.__internals.trackCatFollower(player, kittenNpc, Pets.__internals.PET_BY_ID.get(5591));
  const state = player.getAttribute("pets:cat");
  state.hungerStage = 2;
  player.inventory.push(ItemIdentifiers.RAW_SARDINE);
  Pets.__internals.handleItemOnCat({ player, target: kittenNpc, itemId: ItemIdentifiers.RAW_SARDINE });
  assert.equal(state.hungerStage, 0);
  assert.deepEqual(player.inventory, [], "the fish is eaten at once");
  assert.ok(player.animations.includes(CacheDefinitions.getSeqId("human_pickupfloor")), "the player reaches down");
  assert.equal(player.messages.length, 0, "the gobble waits for its tick");
  advance(1);
  assert.equal(player.messages.at(-1), "The kitten gobbles up the fish.");
  assert.equal(kittenNpc.chats.at(-1), "Purr!");
  assert.equal(player.sounds.at(-1), 340);

  const hellNpc = createPetNpc(player, 5597);
  player.setAttribute("pets:current", hellNpc);
  Pets.__internals.trackCatFollower(player, hellNpc, Pets.__internals.PET_BY_ID.get(5597));
  player.setAttribute("pets:cat", { stage: "hellkitten", colour: 2, growth: 3, hungerAt: 0, attentionAt: 0 });
  player.inventory.push(ItemIdentifiers.BUCKET_OF_MILK);
  Pets.__internals.handleItemOnCat({ player, target: hellNpc, itemId: ItemIdentifiers.BUCKET_OF_MILK });
  assert.deepEqual(player.inventory, [ItemIdentifiers.BUCKET], "the milk becomes a bucket at once");
  advance(1);
  const reverted = player.getAttribute("pets:current");
  assert.equal(reverted.getId(), 5593);
  assert.equal(player.getAttribute("pets:cat").stage, "kitten");
  assert.equal(player.messages.at(-2), "The kitten laps up the milk.");
  assert.equal(reverted.getForcedChat(), "Purpurr", "the purr is on the replacement NPC, not the removed one");
  assert.equal(hellNpc.chats.length, 0);
  assert.equal(player.sounds.at(-1), 340);
  assert.equal(player.messages.at(-1), "Your cat returns to its original colour.");
});

for (const interrupt of ["walk", "logout", "pickup", "repeat"]) test(`milk reversion commits before delayed dialogue interrupted by ${interrupt}`, () => {
  const player = createPlayer(), hellNpc = createPetNpc(player, 5597);
  player.setAttribute("pets:current", hellNpc);
  Pets.__internals.trackCatFollower(player, hellNpc, Pets.__internals.PET_BY_ID.get(5597));
  player.setAttribute("pets:cat", { stage: "hellkitten", colour: 2, growth: 3, hungerAt: 0, attentionAt: 0 });
  player.inventory.push(ItemIdentifiers.BUCKET_OF_MILK, ItemIdentifiers.BUCKET_OF_MILK);
  Pets.__internals.handleItemOnCat({ player, target: hellNpc, itemId: ItemIdentifiers.BUCKET_OF_MILK });
  assert.equal(player.getAttribute("pets:cat").stage, "kitten");
  assert.equal(player.getAttribute("pets:current").getId(), 5593);
  if (interrupt === "walk") player.setLocation(new Location(5, 5, 0));
  if (interrupt === "logout") player.isRegistered = () => false;
  if (interrupt === "pickup") player.setAttribute("pets:current", null);
  if (interrupt === "repeat") Pets.__internals.handleItemOnCat({ player, target: hellNpc, itemId: ItemIdentifiers.BUCKET_OF_MILK });
  advance(3);
  assert.equal(player.getAttribute("pets:cat").stage, "kitten");
  assert.deepEqual(player.inventory, [ItemIdentifiers.BUCKET_OF_MILK, ItemIdentifiers.BUCKET]);
});

test("milk on an adult hell-cat only transforms it, without the kitten's lap line or purr", () => {
  const player = createPlayer();
  const hellcat = createPetNpc(player, 1625);
  player.setAttribute("pets:current", hellcat);
  Pets.__internals.trackCatFollower(player, hellcat, Pets.__internals.PET_BY_ID.get(1625));
  player.setAttribute("pets:cat", { stage: "hellcat", colour: 1, growth: 3, hungerAt: 0, attentionAt: 0 });
  player.inventory.push(ItemIdentifiers.BUCKET_OF_MILK);

  Pets.__internals.handleItemOnCat({ player, target: hellcat, itemId: ItemIdentifiers.BUCKET_OF_MILK });
  assert.deepEqual(player.messages, ["Your cat returns to its original colour."]);
  assert.equal(player.getAttribute("pets:current").getId(), 1620);
  assert.deepEqual(player.inventory, [ItemIdentifiers.BUCKET]);
  assert.deepEqual(hellcat.chats, []);
  assert.deepEqual(player.sounds, []);
});

test("a ball of wool plays with the kitten, keeps the wool and resets attention for 51 minutes", () => {
  const player = createPlayer();
  const kittenNpc = createPetNpc(player, 5591);
  player.setAttribute("pets:current", kittenNpc);
  Pets.__internals.trackCatFollower(player, kittenNpc, Pets.__internals.PET_BY_ID.get(5591));
  const state = player.getAttribute("pets:cat");
  state.attentionStage = 2;
  state.attentionAt = 0;
  player.inventory.push(ItemIdentifiers.BALL_OF_WOOL);
  const before = Date.now();
  Pets.__internals.handleItemOnCat({ player, target: kittenNpc, itemId: ItemIdentifiers.BALL_OF_WOOL });
  assert.deepEqual(player.inventory, [ItemIdentifiers.BALL_OF_WOOL], "the wool is not used up");
  assert.equal(state.attentionStage, 0);
  assert.ok(state.attentionAt >= before + 50 * 60 * 1000, "attention is pushed back 51 minutes");
  assert.ok(state.attentionAt <= Date.now() + 51 * 60 * 1000);
  assert.ok(player.animations.includes(CacheDefinitions.getSeqId("human_pickupfloor")), "the player reaches down");
  advance(1);
  assert.deepEqual(kittenNpc.animations, [CacheDefinitions.getSeqId("cat_rollingover")], "the kitten rolls over");
  advance(1);
  assert.equal(kittenNpc.chats.at(-1), "Purr!");
  assert.equal(player.sounds.at(-1), 340);
  advance(4);
  assert.equal(dialogues.at(-1).head, 568, "the line uses chathap2");
  assert.match(dialogues.at(-1).text, /loves to play with that ball of wool/);

  // Adult cats no longer need attention, so the wool does nothing for them.
  const adult = createPetNpc(player, 1619);
  player.setAttribute("pets:current", adult);
  Pets.__internals.trackCatFollower(player, adult, Pets.__internals.PET_BY_ID.get(1619));
  const beforeAdult = player.chats.length;
  Pets.__internals.handleItemOnCat({ player, target: adult, itemId: ItemIdentifiers.BALL_OF_WOOL });
  assert.equal(adult.chats.length, 0);
  assert.equal(player.chats.length, beforeAdult);
});

test("a kitten's wool reaction stops when the player walks away, logs out or loses the cat", () => {
  const useWool = () => {
    const player = createPlayer();
    const npc = createPetNpc(player, 5591);
    player.setAttribute("pets:current", npc);
    Pets.__internals.trackCatFollower(player, npc, Pets.__internals.PET_BY_ID.get(5591));
    player.getAttribute("pets:cat").attentionAt = 0;
    player.inventory.push(ItemIdentifiers.BALL_OF_WOOL);
    Pets.__internals.handleItemOnCat({ player, target: npc, itemId: ItemIdentifiers.BALL_OF_WOOL });
    return { player, npc };
  };

  const control = useWool();
  advance(2);
  assert.deepEqual(control.npc.chats, ["Purr!"], "the uninterrupted reaction plays");
  control.player.isRegistered = () => false;

  const walked = useWool();
  advance(1);
  walked.player.setLocation(new Location(5, 5, 0));
  advance(5);
  assert.deepEqual(walked.npc.chats, [], "walking away drops the purr");
  assert.equal(dialogues.length, 0, "and the player's line");

  const loggedOut = useWool();
  loggedOut.player.isRegistered = () => false;
  advance(6);
  assert.deepEqual(loggedOut.npc.chats, [], "logging out drops the purr");
  assert.equal(dialogues.length, 0);

  const lost = useWool();
  lost.player.setAttribute("pets:current", createPetNpc(lost.player, 1619));
  advance(6);
  assert.deepEqual(lost.npc.chats, [], "losing the follower drops the purr");
  assert.equal(dialogues.length, 0);
});

test("an adult cat's Interact menu has no Guess age, and Shoo away asks first (rsprox.net 3216, 3219)", () => {
  const player = createPlayer();
  const npc = createPetNpc(player, 1619);
  player.setAttribute("pets:current", npc);
  Pets.__internals.trackCatFollower(player, npc, Pets.__internals.PET_BY_ID.get(1619));

  assert.equal(Pets.__internals.interact(player, npc), true);
  const prompt = prompts.at(-1);
  assert.equal(prompt.title, "Interact with cat");
  assert.deepEqual(prompt.pairs.filter((_, index) => index % 2 === 0), ["Stroke", "Chase Vermin", "Shoo away"]);

  // The Stroke option (CatInteract.stroke): an accepted stroke emits `cat:stroked` once, a refused one (the services
  // refuse a cat of another stage) emits nothing. The attention clock is the services' own.
  catStrokes.length = 0;
  prompt.pairs[1](player);
  assert.deepEqual(catStrokes.map(({ player: who, npcId }) => [who, npcId]), [[player, 1619]], "one stroke, one event");
  assert.ok(player.getAttribute("pets:cat").attentionAt > Date.now());
  const state = player.getAttribute("pets:cat");
  player.setAttribute("pets:cat", { ...state, stage: "kitten" }); // not this cat's stage: the services refuse
  prompt.pairs[1](player);
  assert.equal(catStrokes.length, 1, "a refused stroke is no event");
  player.setAttribute("pets:cat", state);

  const shoo = prompt.pairs[5];
  shoo(player);
  const confirm = prompts.at(-1);
  assert.equal(confirm.title, "Are you sure you want to shoo away the cat?");
  assert.deepEqual(confirm.pairs.filter((_, index) => index % 2 === 0), ["Yes I am.", "No I'm not."]);
  assert.equal(player.getAttribute("pets:current"), npc, "nothing goes before the answer");

  Pets.__internals.shooCat(player, npc);
  assert.equal(player.getAttribute("pets:current"), null);
  assert.equal(player.getAttribute("pets:cat"), null);
});

test("chasing vermin catches a rat and a hell-rat makes a hell-kitten", () => {
  const player = createPlayer();
  const kitten = createPetNpc(player, 5591);
  player.setAttribute("pets:current", kitten);
  Pets.__internals.trackCatFollower(player, kitten, Pets.__internals.PET_BY_ID.get(5591));

  const rat = createVermin("Rat");
  npcApi.npcs.push(rat);
  Math.random = () => 0;
  assert.equal(Pets.__internals.chaseVermin(player, kitten, Pets.__internals.PET_BY_ID.get(5591)), true);
  assert.deepEqual(player.chats, ["Go on puss...kill that rat!"]);
  advance(1);
  assert.deepEqual(kitten.chats, ["Meeeeeoooowww!"]);
  advance(1);
  assert.deepEqual(rat.chats, ["Eek!"]);
  assert.equal(kitten.leap.endCycles, 15, "15 cycles a tile");
  advance(1);
  assert.equal(npcApi.removeQueue.includes(rat), false, "the rat is there until the catch");
  advance(1);
  assert.ok(npcApi.removeQueue.includes(rat), "gone two ticks after the leap (RFD-EvilDave tick 1232)");
  assert.deepEqual(player.chats, ["Go on puss...kill that rat!"], "the praise comes three ticks later");
  advance(3);
  assert.equal(player.chats.at(-1), "Hey well done puss, you got it!");
  assert.equal(kitten.chats.at(-1), "MeeeoooooW!");
  assert.deepEqual(player.sounds.slice(-3), [333, 713, 339]);

  const hellRat = createVermin("Hell-Rat");
  npcApi.npcs.length = 0;
  npcApi.npcs.push(hellRat);
  advance(1); // the cat is back
  assert.equal(Pets.__internals.chaseVermin(player, kitten, Pets.__internals.PET_BY_ID.get(5591)), true);
  advance(7);
  assert.equal(player.getAttribute("pets:current").getId(), 5597);
  assert.equal(player.getAttribute("pets:cat").stage, "hellkitten");
  assert.equal(player.getAttribute("pets:last"), 7583);
});

test("an overgrown cat never catches vermin (Wiki: Overgrown cat)", () => {
  for (const petId of [5598, 5604]) {
    const player = createPlayer();
    const cat = createPetNpc(player, petId);
    player.setAttribute("pets:current", cat);
    const pet = Pets.__internals.PET_BY_ID.get(petId);
    Pets.__internals.trackCatFollower(player, cat, pet);
    const rat = createVermin("Rat");
    npcApi.npcs.length = 0;
    npcApi.npcs.push(rat);
    Math.random = () => 0;
    assert.equal(Pets.__internals.chaseVermin(player, cat, pet), true);
    advance(7);
    assert.equal(npcApi.removeQueue.includes(rat), false, `pet ${petId} leaves the rat`);
    assert.equal(player.messages.at(-1), "The rat manages to get away!");
  }
  npcApi.npcs.length = 0;
});

test("a generic pet runs off when its owner dies", () => {
  const player = createPlayer();
  const npc = createPetNpc(player, 1619);
  player.setAttribute("pets:current", npc);
  deathHooks[0]({ player });
  assert.equal(player.getAttribute("pets:current"), null);
  assert.equal(player.getAttribute("pets:cat"), null);
  assert.equal(player.messages.at(-1), "Your pet runs off.");
});

test("a pet without transcripts consumes Interact without inventing dialogue", () => {
  const player = createPlayer();
  const npc = createPetNpc(player, 318); // Dark core: dialogue id 123, no transcript in the dump
  player.setAttribute("pets:current", npc);
  assert.equal(Pets.__internals.interact(player, npc), true);
  assert.deepEqual(player.messages, []);
  assert.equal(prompts.length, 0);
  assert.equal(player.getAttribute("pets:current"), npc);
});

test("no shop sells pet items", () => {
  const shops = require("../data/definitions/custom-shops.json");
  const petItems = new Set(Pets.__internals.PETS.map((pet) => pet.itemId));
  for (const shop of shops) {
    for (const { id } of shop.originalStock) {
      assert.ok(!petItems.has(id), `${shop.name} still sells pet item ${id}`);
    }
  }
});

test("Penance Princess is gated behind a Queen kill and a 500-point high gamble", () => {
  const player = createPlayer();
  assert.deepEqual(BarbarianAssault._test.highGamble(player, () => 0), { allowed: false, reason: "queen" });
  assert.equal(player.inventory.includes(BarbarianAssault._test.PENANCE_PET_ITEM_ID), false);

  BarbarianAssault._test.recordQueenKill(player);
  assert.equal(BarbarianAssault._test.queenKilled(player), true);
  assert.equal(BarbarianAssault._test.honourOf(player), BarbarianAssault._test.QUEEN_KILL_HONOUR);
  assert.equal(BarbarianAssault._test.highGamble(player, () => 0).reason, "points");

  BarbarianAssault._test.addHonour({ player, points: 500 });
  const won = BarbarianAssault._test.highGamble(player, () => 0);
  assert.deepEqual([won.allowed, won.pet, won.awarded], [true, true, true]);
  assert.ok(player.inventory.includes(BarbarianAssault._test.PENANCE_PET_ITEM_ID));
  assert.equal(BarbarianAssault._test.honourOf(player), BarbarianAssault._test.QUEEN_KILL_HONOUR);
  assert.equal(player.getAttribute("barbarian-assault:high-gambles"), 1);
});

test("a high gamble can miss the pet and still spends the honour points", () => {
  const player = createPlayer();
  BarbarianAssault._test.recordQueenKill(player);
  BarbarianAssault._test.addHonour({ player, points: 500 });
  const missed = BarbarianAssault._test.highGamble(player, () => 0.999999);
  assert.deepEqual([missed.allowed, missed.pet, missed.awarded], [true, false, false]);
  assert.equal(player.inventory.includes(BarbarianAssault._test.PENANCE_PET_ITEM_ID), false);
  assert.equal(BarbarianAssault._test.honourOf(player), BarbarianAssault._test.QUEEN_KILL_HONOUR);
});

test("the Penance Queen's death records the kill for the high gamble", () => {
  const player = createPlayer();
  const before = BarbarianAssault._test.honourOf(player);
  baDeathHooks[0]({ npc: { getId: () => NpcIdentifiers.PENANCE_QUEEN }, killer: player });
  assert.equal(BarbarianAssault._test.queenKilled(player), true);
  assert.equal(BarbarianAssault._test.honourOf(player), before + BarbarianAssault._test.QUEEN_KILL_HONOUR);
});

test("boss pet drops are single, data-driven and summonable", () => {
  const { _test } = require("../plugins/npcs/NpcDrops.plugin");
  _test.loadDrops();
  const tables = new Map();
  for (const list of _test.tablesByNpc.values()) for (const table of list) tables.set(table.table_id, table);
  const sourceCount = (itemId) => [...tables.values()]
    .filter((table) => (table.tertiary || []).some((entry) => entry.item_id === itemId)).length;

  for (const [itemId, name] of [
    [13262, "Abyssal orphan"], [13225, "TzRek-Jad"], [26348, "Nexling"],
    [27590, "Muphin"], [12647, "Kalphite Princess"], [21992, "Vorki"],
  ]) {
    assert.equal(sourceCount(itemId), 1, `${name} has one tertiary source`);
    assert.ok(Pets.__internals.PET_BY_ITEM_ID.has(itemId), `${name} summons from its drop`);
  }

  // Noon is the Grotesque Guardians' tertiary, in the boss plugin's own data table.
  const gg = require("../plugins/bosses/data/grotesque-guardians.json").drops;
  assert.equal(gg.tertiary.filter((entry) => entry.item_id === 21748).length, 1, "one Noon tertiary");
  assert.ok(Pets.__internals.PET_BY_ITEM_ID.has(21748), "Noon summons from its drop");

  // Beef, the Maggot marquess, Mr McGroot and Aggy are collection-log pets that had drop rows or
  // a hunter source but no PETS entry before this; Beef, the Maggot marquess and Aggy drop.
  for (const itemId of [33124, 33642, 34040, 34042]) assert.ok(Pets.__internals.PET_BY_ITEM_ID.has(itemId));
  for (const itemId of [33124, 33642, 34042]) assert.ok(sourceCount(itemId) >= 1);

  // Raid pets are delivered by their chests (CoX/ToB/ToA), not an NPC drop table; adding one
  // here as well would award the pet twice.
  for (const itemId of [20851, 22473, 27352]) {
    assert.equal(sourceCount(itemId), 0, "chest-delivered, not an NPC drop");
    assert.ok(Pets.__internals.PET_BY_ITEM_ID.has(itemId));
  }
});

test("the other quest and activity pet sources stay explicit and single", () => {
  const caskets = require("../data/definitions/clue-caskets.json");
  assert.equal(caskets.tables.master.tertiary.filter(entry => entry.item_id === 19730).length, 1,
    "Bloodhound has one master-casket tertiary");
  const drops = require("../data/definitions/npc-drops.json");
  assert.equal(drops.tables.tz_tok_jad.tertiary.filter(entry => entry.item_id === 13225).length, 1,
    "TzRek-Jad has one Fight Caves tertiary");

  const hunter = createPlayer();
  const originalRandom = Math.random;
  Math.random = () => 0;
  try {
    events.get("hunter:success")({
      player: hunter, skill: Skill.HUNTER, method: "herbiboar",
      npcId: NpcIdentifiers.HERBIBOAR, petChance: 1, xp: 0,
    });
  } finally {
    Math.random = originalRandom;
  }
  assert.ok(hunter.inventory.includes(21509), "Herbi comes from the herbiboar success roll");

  const kitten = Pets.__internals.PET_BY_ITEM_ID.get(1555);
  assert.equal(Pets.__internals.catInfoOf(kitten).stage, "kitten", "Gertrude's kitten starts the growth clock");
});

test("Orion's emotes never use a looping or one-sided Ocellus animation", () => {
  const player = createPlayer();
  const npc = createPetNpc(player, NpcIdentifiers.ORION);
  for (const enumName of ["ORION", "ORION_ROBED"]) {
    const orion = Pets.__internals.PETS.find((p) => p.enumName === enumName);
    // 14850 is basic_projectile_start (loops forever); 14853 is its noloop twin.
    assert.deepEqual([0, 1, 2].map((i) => Pets.__internals.petEmoteStep(player, orion, i)), [14842, 14853, 14857]);
    // unleash_in (14857) rises; unleash_out (14861) must follow or the pet snaps back down.
    assert.deepEqual(orion.emote[2].then, { anim: 14861, delay: 2 });
  }
  assert.ok(npc);
});
