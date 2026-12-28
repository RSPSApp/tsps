// Run after `yarn build`: node --test tests/hunter-rumours.test.cjs
// Hunter Guild rumours: wording from rsprox captures 1108 and 1115 (Cervus, Aco, Teco).
const assert = require("node:assert/strict");
const { test, beforeEach } = require("node:test");
const C = require("../plugins/skills/hunter/Context.Hunter");
const Rumours = require("../plugins/skills/hunter/Rumours.Hunter");

const NPC = { GILMAN: 1, CERVUS: 2, ORNUS: 3, ACO: 4, TECO: 5, WOLF: 6 };
const ITEM = { JERBOA_TAIL: 110, PART: 100, SACK_ADEPT: 101, SACK_EXPERT: 102, SACK_BASIC: 103, SACK_MASTER: 104 };
let sent;
let events;

class Dialogue { constructor(i, ...rest) { this.index = i; this.args = rest; } }
class Chain { constructor() { this.entries = []; } add(...e) { this.entries.push(...e); return this; } }

function setup() {
  sent = { messages: [], dialogues: [] };
  events = [];
  const identifiers = {
    GUILD_HUNTER_CERVUS_ADEPT_: NPC.CERVUS, GUILD_HUNTER_ORNUS_ADEPT_: NPC.ORNUS, GUILD_HUNTER_ACO_EXPERT_: NPC.ACO,
    GUILD_HUNTER_TECO_EXPERT_: NPC.TECO, GUILD_HUNTER_WOLF_MASTER_: NPC.WOLF, HUNTMASTER_GILMAN_NOVICE_: NPC.GILMAN,
    RED_CHINCHOMPA: 9001, RED_CHINCHOMPA_TUFT: ITEM.PART, LARGE_JERBOA_TAIL: ITEM.JERBOA_TAIL,
    HUNTERS_LOOT_SACK_BASIC_: ITEM.SACK_BASIC, HUNTERS_LOOT_SACK_ADEPT_: ITEM.SACK_ADEPT,
    HUNTERS_LOOT_SACK_EXPERT_: ITEM.SACK_EXPERT, HUNTERS_LOOT_SACK_MASTER_: ITEM.SACK_MASTER,
  };
  C.H.core = {
    // Any creature key resolves to some id, so every task is eligible.
    NpcIdentifiers: new Proxy(identifiers, { get: (t, k) => t[k] ?? 5000 }),
    ItemIdentifiers: new Proxy(identifiers, { get: (t, k) => t[k] }),
    Skill: { HUNTER: "hunter", HERBLORE: "herblore" },
    ItemDefinition: { forId: (id) => ({ getName: () => ({ [ITEM.PART]: "Red chinchompa tuft", [ITEM.JERBOA_TAIL]: "Large jerboa tail" })[id] ?? "item", isStackable: () => false, getNoteId: () => id }) },
    GameObject: class {},
    DialogueChainBuilder: Chain,
    NpcDialogue: class extends Dialogue { get text() { return this.args[1]; } get npc() { return this.args[0]; } },
    PlayerDialogue: class extends Dialogue { get text() { return this.args[0]; } },
    ActionDialogue: class extends Dialogue { run() { this.args[0].execute(); } },
    StatementDialogue: class extends Dialogue { get text() { return this.args[0]; } },
    OptionDialogue: class extends Dialogue { get options() { return this.args.slice(1); } pick(n) { this.args[0].executeOption(n); } },
    EndDialogue: Dialogue,
  };
  C.H.api = { emitCustomEvent: (name, payload) => { events.push([name, payload]); if (name === "quest:is-complete") payload.complete = true; } };
}

function player({ hunter = 99, unlocked = true, held = [] } = {}) {
  const attributes = new Map();
  const items = new Map(held.map((id) => [id, 1]));
  const p = {
    getAttribute: (k) => attributes.get(k),
    setAttribute: (k, v) => attributes.set(k, v),
    sendMessage: (m) => sent.messages.push(m),
    getPacketSender: () => ({ sendInterfaceRemoval: () => {} }),
    getSkillManager: () => ({ getMaxLevel: () => hunter, getCurrentLevel: () => hunter, getExperience: () => 0, addExperiences: (skill, xp) => { p.xp = (p.xp ?? 0) + xp; } }),
    getDialogueManager: () => ({ startDialogues: (chain) => sent.dialogues.push(chain) }),
    getInventory: () => ({
      contains: (id) => (items.get(id) ?? 0) > 0,
      getItems: () => [...items].map(([id, n]) => ({ getId: () => id, getAmount: () => n })),
      full: () => sent.messages.push("full"),
      capacity: () => 28,
      deleteNumber: (id, n) => items.set(id, (items.get(id) ?? 0) - n),
      adds: (id, n) => items.set(id, (items.get(id) ?? 0) + n),
    }),
    items,
  };
  if (unlocked) Rumours.state(p).unlocked = true;
  return p;
}
const said = (i = -1) => sent.dialogues.at(i).entries[0].text;

beforeEach(setup);

test("OFFERS cover the six captured wordings and fill creature and part", () => {
  assert.equal(Rumours.OFFERS.length, 6);
  for (const offer of Rumours.OFFERS) assert.ok(offer.includes("{creature}") && offer.endsWith("bring back {part}."));
});

test("the part is worded like the hunters do", () => {
  assert.equal(Rumours.partPhrase("Red chinchompa tuft"), "some of its fur");
  assert.equal(Rumours.partPhrase("Fox fluff"), "some of its fur");
  assert.equal(Rumours.partPhrase("Swamp lizard claw"), "one of its claws");
  assert.equal(Rumours.partPhrase("Antelope hoof shard"), "one of its hooves");
  assert.equal(Rumours.partPhrase("Sunlight moth wing"), "one of its wings");
  assert.equal(Rumours.partPhrase("Graahk horn spur"), "its horn");
  assert.equal(Rumours.partPhrase("Large jerboa tail"), "its tail");
  // Review: "Tailfeathers" must not read as a tail; ear and tooth get their own phrases.
  assert.equal(Rumours.partPhrase("Tailfeathers"), "some of its feathers");
  assert.equal(Rumours.partPhrase("Larupia ear"), "one of its ears");
  assert.equal(Rumours.partPhrase("Kyatt tooth chip"), "one of its teeth");
});

test("a hunter who is too low-level refuses with Teco's captured line", () => {
  const p = player({ hunter: 40 });
  Rumours.assign(p, 4, NPC.TECO);
  assert.equal(said(), "I don't think you'd be able to hunt the creatures on my list. Rumour has it you're not the most experienced hunter.");
  assert.equal(sent.dialogues.at(-1).entries[0].npc, NPC.TECO);
  assert.deepEqual(Rumours.state(p).assignments, {});
});

// rsprox 1695 (rev 226, normal world 367), Hunter 99: Rumour on Wolf at tick 5307, his line at 5311 (chatneu2), the box at 5314.
test("Wolf without At First Light says he may not share, then the box names the quest", () => {
  C.H.api.emitCustomEvent = (name, payload) => { if (name === "quest:is-complete") payload.complete = payload.key !== "at_first_light"; };
  const p = player({ hunter: 99 });
  Rumours.assign(p, 5, NPC.WOLF);
  const [line, box] = sent.dialogues.at(-1).entries;
  assert.equal(line.text, "Sorry, but I don't have permission to share information with you.");
  assert.equal(line.npc, NPC.WOLF);
  assert.equal(line.args[3], 589, "chatneu2");
  assert.equal(box.constructor.name, "StatementDialogue");
  assert.equal(box.text, "You need to complete At First Light in order to access Master Tier Hunters' Rumours.");
  assert.deepEqual(Rumours.state(p).assignments, {});

  const low = player({ hunter: 90 });
  Rumours.assign(low, 5, NPC.WOLF);
  assert.equal(said(), "I don't think you'd be able to hunt the creatures on my list. Rumour has it you're not the most experienced hunter.");
});

test("a new player is sent to Verity before getting a rumour", () => {
  const p = player({ unlocked: false });
  Rumours.assign(p, 1, NPC.CERVUS);
  assert.equal(said(), "Looks like you could do with talking to Verity first, given you're new to this whole business.");
});

test("an offer is one NPC dialogue that names the creature and the part", () => {
  const p = player();
  Rumours.assign(p, 3, NPC.ACO);
  const state = Rumours.state(p);
  const task = Rumours.tasks[state.assignments[3].task];
  assert.equal(sent.dialogues.length, 1);
  assert.equal(sent.dialogues[0].entries[0].npc, NPC.ACO);
  assert.ok(said().includes(task.name.toLowerCase()), said());
  assert.match(said(), /Once you find it, bring back /);
  assert.equal(state.active, 3);
});

test("the quetzal whistle reports the target, its part and the source", () => {
  const p = player();
  const state = Rumours.state(p);
  state.assignments[3] = { task: Rumours.tasks.findIndex((t) => t.npc === "CARNIVOROUS_CHINCHOMPA"), count: 0, found: false };
  state.active = 3;
  Rumours.check({ player: p });
  assert.equal(sent.messages.at(-1), "Your current rumour target is a red chinchompa. You'll need to bring back some of its fur. Aco was the source of the rumour.");
});

test("handing in the part counts the rumour and does not offer another until the next click", () => {
  const p = player({ held: [ITEM.PART] });
  const state = Rumours.state(p);
  state.assignments[3] = { task: Rumours.tasks.findIndex((t) => t.npc === "CARNIVOROUS_CHINCHOMPA"), count: 3, found: true };
  state.active = 3;
  state.completed = 1;
  Rumours.assign(p, 3, NPC.ACO);
  assert.equal(sent.messages[0], "You have completed <col=ff3045>2</col> rumours for the Hunter Guild.");
  assert.equal(said(), "Thanks for that. I'll mark off that report for you. Would you like another rumour?");
  assert.deepEqual(state.assignments, {});
  assert.equal(p.items.get(ITEM.SACK_EXPERT), 1);
  assert.ok(events.some(([name]) => name === "hunter:rumour-completed"));
});

const verityEvent = (p) => ({ player: p, npcId: 7, npc: { getPrivateArea: () => null, getLocation: () => ({ getZ: () => 0, getX: () => 0, getY: () => 0 }) } });

test("Verity's Talk-to gives her introduction to a newcomer and unlocks rumours after it", () => {
  const p = Object.assign(player({ unlocked: false }), {
    getPrivateArea: () => null,
    getLocation: () => ({ getZ: () => 0, getX: () => 0, getY: () => 0, clone: () => ({}) }),
  });
  Rumours.verity(verityEvent(p));
  const [greeting, options] = sent.dialogues.at(-1).entries;
  assert.equal(greeting.text, "Oh, hello there newcomer. I'm Guild Scribe Verity. Do you need me to explain the work we do here?");
  assert.deepEqual(options.options, ["Yes please.", "No thanks."]);
  assert.ok(!Rumours.state(p).unlocked, "nothing unlocks before the introduction is heard");
  options.pick(1);
  const chain = sent.dialogues.at(-1).entries;
  assert.equal(chain.length, Rumours.VERITY_TUTORIAL.length + 1);
  assert.equal(chain[0].text, "Yes please.");
  assert.match(chain[1].text, /^So it's nice and simple./);
  assert.ok(!Rumours.state(p).unlocked);
  chain.at(-1).run();
  assert.ok(Rumours.state(p).unlocked);
});

test("a hunter reminds a player with an unfinished rumour with the captured wording", () => {
  const p = player();
  const state = Rumours.state(p);
  state.assignments[0] = { task: Rumours.tasks.findIndex((t) => t.name === "Embertailed jerboa"), count: 0, found: false };
  Rumours.assign(p, 0, NPC.GILMAN);
  assert.equal(said(), "You're hunting for me at the moment. This rumour was about a embertailed jerboa. You'll need to bring back its tail.");
});

// A catch of the rumour's creature: the red chinchompa from Aco, caught in a box trap.
function catchPart(p, { count = 0, random = 0 } = {}) {
  const state = Rumours.state(p);
  state.assignments[3] = { task: Rumours.tasks.findIndex((t) => t.npc === "CARNIVOROUS_CHINCHOMPA"), count, found: false };
  state.active = 3;
  const realRandom = Math.random;
  Math.random = () => random;
  try { Rumours.success({ player: p, npcId: C.H.core.NpcIdentifiers.CARNIVOROUS_CHINCHOMPA, method: "box" }); }
  finally { Math.random = realRandom; }
  return state.assignments[3];
}
function huntingPlayer(options = {}, fill = 0) {
  const p = player(options);
  for (let i = 0; i < fill; i++) p.items.set(20000 + i, 1);
  p.sounds = []; p.ground = [];
  p.getPacketSender = () => ({ sendInterfaceRemoval: () => {}, sendSound: (id, loops, delay) => p.sounds.push([id, loops, delay]) });
  p.getEquipment = () => ({ getItems: () => [] });
  p.getLocation = () => ({ clone: () => "under the player" });
  p.getPrivateArea = () => null;
  C.H.core.Item = class { constructor(id, amount) { this.id = id; this.amount = amount; } };
  C.H.core.ItemOnGroundManager = { registerLocation: (owner, item, at, area, options) => p.ground.push({ owner, item, at, area, options }) };
  return p;
}

test("a found part is announced in green with its jingle and goes to the inventory", () => {
  const p = huntingPlayer();
  const assignment = catchPart(p);
  assert.equal(sent.messages.at(-1), "<col=229628>You find a rare piece of the creature! You should take it back to the Hunter Guild.");
  assert.deepEqual(p.sounds, [[2655, 1, 0]]);
  assert.equal(p.items.get(ITEM.PART), 1);
  assert.equal(assignment.found, true);
  assert.deepEqual(p.ground, []);
});

test("with a full inventory the part drops under the player, for them only, with live's line", () => {
  const p = huntingPlayer({}, 28);
  const assignment = catchPart(p);
  assert.equal(sent.messages.at(-1), "<col=229628>You find a rare piece of the creature! Though without space in your inventory, it drops to the ground.");
  assert.deepEqual(p.sounds, [[2655, 1, 0]]);
  assert.equal(p.items.get(ITEM.PART), undefined);
  assert.equal(p.ground.length, 1);
  assert.equal(p.ground[0].owner, p);
  assert.deepEqual([p.ground[0].item.id, p.ground[0].item.amount, p.ground[0].at], [ITEM.PART, 1, "under the player"]);
  assert.deepEqual(p.ground[0].options, { goesGlobal: false, despawnDelay: 200 });
  assert.equal(assignment.found, true);
});

test("a pity part with a full inventory is not given and waits for the next catch", () => {
  const p = huntingPlayer({}, 28);
  const assignment = catchPart(p, { count: 99, random: 0.999 });
  assert.deepEqual(p.ground, []);
  assert.deepEqual(p.sounds, []);
  assert.equal(assignment.found, false);
  assert.equal(sent.messages.at(-1), "Free an inventory slot to receive the rare creature part on your next catch.");
});

test("a pity part with room is announced like any other", () => {
  const p = huntingPlayer();
  const assignment = catchPart(p, { count: 99, random: 0.999 });
  assert.equal(sent.messages.at(-1), "<col=229628>You find a rare piece of the creature! You should take it back to the Hunter Guild.");
  assert.deepEqual(p.sounds, [[2655, 1, 0]]);
  assert.equal(assignment.found, true);
});

test("a catch that misses the roll sends nothing", () => {
  const p = huntingPlayer();
  const assignment = catchPart(p, { random: 0.999 });
  assert.deepEqual([sent.messages, p.sounds, assignment.found], [[], [], false]);
});

function openSack(sack, { fits = true } = {}) {
  const p = huntingPlayer({ held: [sack] });
  const inventory = p.getInventory;
  p.getInventory = () => ({ ...inventory(), getAmount: (id) => p.items.get(id) ?? 0 });
  p.getEquipment = () => ({ getItems: () => [], getAmount: () => 0 });
  C.H.core.Bank = { TOTAL_BANK_TABS: 0, BANK_SEARCH_TAB_INDEX: -1 };
  const exchange = C.exchange, random = Math.random;
  C.exchange = (player, remove) => { if (!fits) return false; for (const [id, n] of remove) player.items.set(id, player.items.get(id) - n); return true; };
  C.H.core.ItemIdentifiers = new Proxy({}, { get: (t, k) => ({ HUNTERS_LOOT_SACK_BASIC_: ITEM.SACK_BASIC, HUNTERS_LOOT_SACK_ADEPT_: ITEM.SACK_ADEPT,
    HUNTERS_LOOT_SACK_EXPERT_: ITEM.SACK_EXPERT, HUNTERS_LOOT_SACK_MASTER_: ITEM.SACK_MASTER })[k] ?? 7000 });
  C.H.core.Skill.WOODCUTTING = "woodcutting";
  Math.random = () => 0.5;
  try { assert.equal(Rumours.open({ player: p, itemId: sack }), true); }
  finally { C.exchange = exchange; Math.random = random; }
  return p;
}
const quetzinRolls = () => events.filter(([name, e]) => name === "hunter:success" && e.method === "rumour-sack").map(([, e]) => e.petChance);

test("every sack plays its opening sound as the loot arrives", () => {
  for (const sack of [ITEM.SACK_BASIC, ITEM.SACK_ADEPT, ITEM.SACK_EXPERT, ITEM.SACK_MASTER]) {
    const p = openSack(sack);
    assert.deepEqual(p.sounds, [[59, 1, 0]]);
    assert.equal(p.items.get(sack), 0);
  }
});

test("a sack that does not fit stays shut and plays no sound", () => {
  const p = openSack(ITEM.SACK_EXPERT, { fits: false });
  assert.deepEqual(p.sounds, []);
  assert.equal(p.items.get(ITEM.SACK_EXPERT), 1);
  assert.deepEqual(quetzinRolls(), []);
});

test("the expert and master sacks roll Quetzin at 1 in 1,000; the basic and adept ones not at all", () => {
  for (const sack of [ITEM.SACK_BASIC, ITEM.SACK_ADEPT]) openSack(sack);
  assert.deepEqual(quetzinRolls(), []);
  openSack(ITEM.SACK_EXPERT);
  openSack(ITEM.SACK_MASTER);
  assert.deepEqual(quetzinRolls(), [1000, 1000]);
});

test("the loot sack is asked as minigame:points: unanswered one, an answer is how many", () => {
  for (const [times, sacks] of [[1, 1], [2, 2]]) {
    setup();
    const emit = C.H.api.emitCustomEvent;
    C.H.api.emitCustomEvent = (name, payload) => {
      emit(name, payload);
      if (name === "minigame:points") payload.points *= times;
    };
    const p = player({ held: [ITEM.PART] });
    const state = Rumours.state(p);
    state.assignments[3] = { task: Rumours.tasks.findIndex((t) => t.npc === "CARNIVOROUS_CHINCHOMPA"), count: 3, found: true };
    state.active = 3;
    Rumours.assign(p, 3, NPC.ACO);
    const asked = events.filter(([name]) => name === "minigame:points").map(([, payload]) => payload);
    assert.equal(asked.length, 1);
    assert.equal(asked[0].player, p);
    assert.equal(asked[0].minigame, "hunters-rumours");
    assert.equal(p.items.get(ITEM.SACK_EXPERT), sacks, `x${times}`);
  }
});

// League rule (Wiki "League region(s)"): a league character is only offered a rumour whose creature lives in an unlocked area.
test("a league character is only offered rumours in their unlocked areas", () => {
  const MISTHALIN = 1;
  const p = player({ hunter: 99 });
  const realEmit = C.H.api.emitCustomEvent;
  C.H.api.emitCustomEvent = (name, payload) => {
    if (name === "league:profile") payload.league = 1;
    if (name === "league:areas") payload.unlocked = [MISTHALIN];
    else realEmit(name, payload);
  };
  for (let i = 0; i < 30; i++) {
    Rumours.state(p).assignments = {};
    Rumours.assign(p, 0);
    const offered = Rumours.tasks[Rumours.state(p).assignments[0].task].name;
    assert.ok(["Grey chinchompa", "Herbiboar"].includes(offered), offered);
  }
});

// Wiki (Hunters' Rumours): the goats ask for 60 Hunter, Sheep Herder and 62 Sailing, and only Gilman, Cervus and Teco
// (not Wolf since 5 August 2026) send players after them. They are in no league area.
test("Wyrmscraig goats are a rumour of Gilman, Cervus and Teco, for those who can hunt them", () => {
  C.H.core.Skill.SAILING = "sailing";
  const [SHEEP_HERDER, goat] = ["sheep_herder", Rumours.tasks.findIndex((task) => task.npc === "WYRMSCRAIG_GOAT")];
  const offered = ({ hunter = 99, sailing = 62, quest = true, league = false } = {}) => {
    C.H.api.emitCustomEvent = (name, payload) => {
      if (name === "quest:is-complete") payload.complete = payload.key !== SHEEP_HERDER || quest;
      if (name === "league:profile") payload.league = league ? 1 : null;
      if (name === "league:areas") payload.unlocked = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 21];
    };
    const p = player({ hunter });
    p.getSkillManager = () => ({ getMaxLevel: (skill) => skill === "sailing" ? sailing : hunter });
    const random = Math.random;
    try {
      return [0, 1, 2, 3, 4, 5].filter((index) => Array.from({ length: 40 }, (_, i) => {
        Math.random = () => (i + 0.5) / 40;
        Rumours.state(p).assignments = {};
        Rumours.assign(p, index);
        return Rumours.state(p).assignments[index]?.task;
      }).includes(goat));
    } finally { Math.random = random; }
  };
  assert.deepEqual(offered(), [0, 1, 4]);
  assert.deepEqual(offered({ hunter: 59 }), []);
  assert.deepEqual(offered({ sailing: 61 }), []);
  assert.deepEqual(offered({ quest: false }), []);
  assert.deepEqual(offered({ league: true }), []);
  assert.equal(Rumours.tasks[goat].part, "WYRMSCRAIG_GOAT_HOOF");
});

// Transcript:Guild Hunter Teco (Expert), "If the rumour is Wyrmscraig Goats:".
test("Teco words the goat rumour as live", () => {
  const goat = Rumours.tasks.findIndex((task) => task.npc === "WYRMSCRAIG_GOAT");
  C.H.core.Skill.SAILING = "sailing";
  C.H.core.ItemDefinition.forId = () => ({ getName: () => "Wyrmscraig goat hoof", isStackable: () => false, getNoteId: () => 0 });
  const p = player(), random = Math.random, rolls = [0.999, 4.5 / 6]; // the last rumour of the list, the fifth offer
  Math.random = () => rolls.shift();
  try { Rumours.assign(p, 4); } finally { Math.random = random; }
  assert.equal(Rumours.state(p).assignments[4].task, goat);
  assert.equal(said(), "We've got reports of a slightly different Wyrmscraig goat in the local population. Once you find it, bring back one of its hooves.");
  Rumours.assign(p, 4);
  assert.equal(said(), "You're hunting for me at the moment. This rumour was about a Wyrmscraig goat. You'll need to bring back one of its hooves.");
});

test("a cleared goat finds its hoof at 1 in 48, for sure on the 96th", () => {
  const goat = Rumours.tasks.findIndex((task) => task.npc === "WYRMSCRAIG_GOAT");
  C.H.core.NpcIdentifiers = { WYRMSCRAIG_GOAT: 16298 };
  C.H.core.ItemIdentifiers = { WYRMSCRAIG_GOAT_HOOF: ITEM.PART };
  const found = (count, random) => {
    const p = huntingPlayer();
    const state = Rumours.state(p);
    const assignment = state.assignments[4] = { task: goat, count, found: false };
    state.active = 4;
    const real = Math.random;
    Math.random = () => random;
    try { Rumours.rollPart({ player: p, method: "goat", npcId: 16298 }); } finally { Math.random = real; }
    return assignment.found;
  };
  assert.deepEqual([found(0, 0.999 / 48), found(0, 1.001 / 48), found(94, 0.99), found(95, 0.99)], [true, false, false, true]);
});
