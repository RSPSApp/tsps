// NpcChatter: ambient overhead lines from data/definitions/npc-captured-chatter.json (rsprox
// captures), said by NPCs in active regions at the captured spacing, with their animation and
// area sound; busy NPCs wait, fight chatter waits for a fight, and the exclusions hold.
//
// Run after `yarn build`: node --test tests/npc-chatter.test.cjs
const assert = require("node:assert/strict");
const { before, beforeEach, test } = require("node:test");
const path = require("node:path");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const Chatter = require("../plugins/npcs/NpcChatter.plugin");
const SKIP = require("../plugins/npcs/data/npc-chatter.json");
const { load, entryFor, sampleGap, gestureFor, tick, chatterById, live, schedule, setRandom, reset, readDefinitions, setCore } = Chatter._test;

let core;
let definitions;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  setCore(core);
  definitions = readDefinitions();
  load(definitions);
});

/** A seeded generator (mulberry32), so every run draws the same gaps and lines. */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

beforeEach(() => {
  reset();
  setRandom(seeded(6754));
});

function entry(name) {
  return Object.values(definitions.npcs).find((npc) => npc.name === name);
}

/** A stub NPC with `id`, recording what it says, plays and who it is busy with. */
function npc(id, { at = [3237, 3237, 0], area = null } = {}) {
  const location = new core.Location(...at);
  const stub = {
    said: [], played: [], registered: true, dying: false, interacting: null, target: null, attacker: null,
    getId: () => id, getLocation: () => location, isRegistered: () => stub.registered, getPrivateArea: () => area,
    isDyingFunction: () => stub.dying, getInteractingMobile: () => stub.interacting,
    getCombat: () => ({ getTarget: () => stub.target, getAttacker: () => stub.attacker }),
    forceChat: (text) => stub.said.push(text),
    performAnimation: (animation) => stub.played.push(animation.getId()),
  };
  return stub;
}

/** Runs ticks `from`..`to` with `npcs` active, collecting the area sounds played. */
function run(t, npcs, from, to) {
  t.mock.method(core.World, "getActiveNpcsForUpdate", () => npcs);
  t.mock.method(core.World, "isLocationActive", () => true);
  // World.getNpcsNear: registered NPCs of the plane and private area within the radius (Chebyshev).
  t.mock.method(core.World, "getNpcsNear", (location, radius, area) => npcs.filter((other) => {
    const at = other.getLocation();
    return other.registered && other.getPrivateArea() === area && at.getZ() === location.getZ()
      && Math.max(Math.abs(at.getX() - location.getX()), Math.abs(at.getY() - location.getY())) <= radius;
  }));
  const sounds = [];
  t.mock.method(core.Sounds, "playAreaSound", (options) => sounds.push(options));
  for (let now = from; now <= to; now++) tick(now);
  return sounds;
}

const PLAYER = { isPlayer: () => true, isNpc: () => false };
const AN_NPC = { isPlayer: () => false, isNpc: () => true };

test("every captured NPC name resolves in the cache, and every excluded name is a real NPC", () => {
  for (const [id, npcEntry] of Object.entries(definitions.npcs)) {
    assert.equal(String(core.CacheDefinitions.getNpcId(npcEntry.name)), id, npcEntry.name);
  }
  for (const name of Object.values(SKIP.skipNpcs).flat()) {
    assert.notEqual(core.CacheDefinitions.getNpcId(name), null, `skipNpcs ${name}`);
  }
});

test("excluded NPCs and theft answers are never scheduled; ducks, sheep, GE experts and goblins are", () => {
  for (const name of Object.values(SKIP.skipNpcs).flat()) {
    assert.equal(chatterById.has(core.CacheDefinitions.getNpcId(name)), false, name);
  }
  for (const chatter of chatterById.values()) {
    for (const line of chatter.lines) assert.doesNotMatch(line.text, /what do you think you're doing|get your hands off/i);
  }
  for (const name of ["duck", "sheepunsheered", "ge_expert_herbs", "pmod_town_crier_draynor", "goblin_red_soldier_6"]) {
    assert.equal(chatterById.has(core.CacheDefinitions.getNpcId(name)), true, name);
  }
});

test("NPCs other plugins make speak are left to them", () => {
  for (const name of ["warguild_shanomi", "warguild_kamfreena", "dwarf_city_train_conductor4", "ghast_invis",
    "fossil_crazy_archaeologist", "varlamore_wealthy_citizen_a", "varlamore_thieving_house_owner_1"]) {
    assert.equal(chatterById.has(core.CacheDefinitions.getNpcId(name)), false, name);
  }
  assert.equal(chatterById.has(core.CacheDefinitions.getNpcId("dwarf_city_train_conductor2")), true,
    "the Keldagrim announcer, which Chatter.KeldagrimMinecarts.js leaves out, is ours");
});

test("town criers announce only current news; no line is blank; a hit's sound is not a line's", () => {
  for (const crier of Object.values(definitions.npcs).filter((npc) => npc.name.startsWith("pmod_town_crier"))) {
    for (const line of crier.lines) assert.doesNotMatch(line.text, /Christmas|Halloween|Leagues V|Easter|Grid Master/, crier.name);
  }
  for (const npcEntry of Object.values(definitions.npcs)) {
    for (const line of npcEntry.lines) assert.notEqual(line.text.trim(), "", npcEntry.name);
  }
  for (const npcEntry of Object.values(definitions.npcs).filter((npc) => npc.name.startsWith("goblin_"))) {
    for (const line of npcEntry.lines) assert.equal(line.sound, undefined, `${npcEntry.name}: ${line.text}`);
  }
});

test("the Blast Furnace foreman keeps only his unconditional lines; pre-launch crier banners are left out", () => {
  const foreman = chatterById.get(core.CacheDefinitions.getNpcId("blast_furnace_instructor"));
  const said = foreman.lines.map((line) => line.text);
  assert.ok(said.includes("Work faster!") && said.includes("Keep the temperature controlled."));
  assert.ok(!said.some((text) => /^Somebody (fix|refuel)/.test(text)), "repair calls follow the machinery");
  for (const name of ["pmod_town_crier_draynor", "pmod_town_crier_varrock", "pmod_town_crier_east_ardoyne"]) {
    const texts = chatterById.get(core.CacheDefinitions.getNpcId(name)).lines.map((line) => line.text);
    assert.ok(texts.includes("Hardcore Worlds are now live!"), name);
    assert.ok(!texts.some((text) => /open November 4th|begins with two new quests/.test(text)), name);
  }
});

test("sheep and calves bleat and moo with their captured sounds", (t) => {
  assert.deepEqual(entry("sheepunsheered").lines[0].sound, { id: 2053, range: 5 }, "the Lumbridge flock");
  assert.deepEqual(entry("calf").lines[0].sound, { id: 3044, range: 10 });
  const sheep = npc(core.CacheDefinitions.getNpcId("sheepunsheered"), { at: [3200, 3266, 0] });
  const sounds = run(t, [sheep], 1, 300);
  assert.ok(sheep.said.length >= 5);
  assert.equal(sounds.length, sheep.said.length);
  assert.ok(sounds.every((sound) => sound.soundId === 2053));
});

test("a town crier alternates ringing his bell and scratching his head, as live does", (t) => {
  const line = entry("pmod_town_crier_draynor").lines.find((l) => l.text === "Hardcore Worlds are now live!");
  assert.ok(line.gestures?.length >= 2, "the line alternates gestures");
  const crier = npc(core.CacheDefinitions.getNpcId("pmod_town_crier_draynor"), { at: [3095, 3249, 0] });
  const sounds = run(t, [crier], 1, 4000);
  const seqs = new Set(crier.played);
  const gestureSeqs = new Set(line.gestures.map((g) => g.seq));
  assert.ok([...gestureSeqs].every((seq) => seqs.has(seq)), `played ${[...seqs]}`);
  assert.ok(sounds.length > 0 && sounds.length < crier.said.length, "only the head scratch has an area sound");
  assert.ok(sounds.every((sound) => sound.soundId === 3816));
  assert.deepEqual(gestureFor({ text: "x", seq: 5, weight: 1 }), { text: "x", seq: 5, weight: 1 }, "a line's own gesture");
});

test("the H.A.M. deacon preaches whole sentences, fragment after fragment", (t) => {
  const deacon = entry("favour_deacon");
  assert.ok(deacon.phrases.length >= 5);
  const sentence = deacon.phrases.find((phrase) => phrase[0] === "Let them not ");
  assert.deepEqual(sentence, ["Let them not ", "infest our ", "cities and towns..."]);
  const stub = npc(core.CacheDefinitions.getNpcId("favour_deacon"), { at: [3165, 9628, 0] });
  run(t, [stub], 1, 2000);
  const starts = new Map(deacon.phrases.map((phrase) => [phrase[0], phrase]));
  let i = 0;
  let sentences = 0;
  while (i < stub.said.length) {
    const phrase = starts.get(stub.said[i]);
    assert.ok(phrase, `"${stub.said[i]}" (line ${i}) does not start a sentence`);
    const rest = stub.said.slice(i, i + phrase.length);
    if (rest.length < phrase.length) break;
    assert.deepEqual(rest, phrase);
    i += phrase.length;
    sentences++;
  }
  assert.ok(sentences >= 10, `${sentences} sentences`);
});

test("every Goblin Village soldier and every barbarian shouts only in a fight", (t) => {
  const rivalries = require("../data/definitions/npc-rivalries.json").rivalries;
  const goblins = rivalries.find((r) => r.name.startsWith("Goblin Village")).sides.flatMap((side) => side.npcs);
  for (const id of goblins) assert.equal(chatterById.get(id)?.fighting, true, `goblin ${id}`);
  for (const name of ["fai_barbarian_female_2", "fai_barbarian_female_3", "fai_barbarian_6"]) {
    assert.equal(chatterById.get(core.CacheDefinitions.getNpcId(name))?.fighting, true, name);
  }
  const barbarian = npc(core.CacheDefinitions.getNpcId("fai_barbarian_female_3"), { at: [3075, 3420, 0] });
  run(t, [barbarian], 1, 120);
  assert.deepEqual(barbarian.said, [], "no war cry while nothing fights her");
});

test("idle loops are not gestures; a family takes its excluded member's exclusion", () => {
  for (const name of ["dorgesh_male_leather_seller", "dorgesh_market_female3"]) {
    for (const line of entry(name).lines) {
      assert.equal(line.seq, undefined, `${name}: ${line.text}`);
      assert.equal(line.gestures, undefined, `${name}: ${line.text}`);
    }
  }
  for (const name of ["poh_hangman_armour2", "poh_hangman_armour4"]) {
    assert.equal(entry(name)?.family != null, true, `${name} comes from its family`);
    assert.equal(chatterById.has(core.CacheDefinitions.getNpcId(name)), false, name);
  }
});

test("quest chanters, lobby callers, exchanges and battle cries are left out", () => {
  for (const name of ["chantergnome", "honest_jimmy", "hosidius_drunken_farmer_boss_1", "lovakengj_drunkard_boss",
    "hosidius_servery_diner_north_3", "eadgar_zoo_keeper_aviary", "dwarf_city_shop_silver", "fairy_frog",
    "vm_patrol_route_workmen_1", "dwarf_city_dwarf_sack_in_cart_full", "dwarf_city_dwarf_sack_in_cart_full2",
    "dwarf_city_dwarf_sack_in_cart_full3", "dwarf_city_old_dwarf1",
    "battlefield_gnome_troop", "fai_varrock_guard_captain02", "fai_varrock_guard02"]) {
    assert.equal(chatterById.has(core.CacheDefinitions.getNpcId(name)), false, name);
  }
});

test("an NPC that skipLines strips of most of its sightings is dropped, as its gap was theirs", () => {
  const entryData = { lines: [{ text: "What do you think you're doing?", weight: 243 }, { text: "Another boring day.", weight: 2 }],
    gap: [10, 11, 13, 16, 67] };
  assert.equal(entryFor(entryData), null);
  assert.notEqual(entryFor({ ...entryData, lines: [entryData.lines[0], { text: "Another boring day.", weight: 300 }] }), null);
});

test("no chatter NPC idles at more than a line every 3 ticks", (t) => {
  // A sweep for the review's runaway repeats (chanters, drunks, diners): every NPC idle, 1,200 ticks.
  const fast = [];
  for (const [id, chatter] of chatterById) {
    if (chatter.fighting) continue;
    const stub = npc(id);
    reset();
    run(t, [stub], 1, 1200);
    if (stub.said.length > 400) fast.push(`${id}: ${stub.said.length}`);
  }
  // The orators (7-8 ticks), the cat box (3-5) and phrase NPCs are the fastest live speakers.
  assert.deepEqual(fast, []);
});

test("a gap stays between the 5th and 95th percentiles, centred on the median", () => {
  const gap = entry("duck").gap;
  // Evenly spread draws (i + 0.5) / n: the sample's median is the quantile curve's, with no luck in it.
  const n = 4000;
  let i = 0;
  setRandom(() => (i++ + 0.5) / n);
  const draws = Array.from({ length: n }, () => sampleGap(gap)).sort((a, b) => a - b);
  assert.ok(draws[0] >= gap[0] && draws[draws.length - 1] <= gap[4]);
  const median = draws[draws.length >> 1];
  assert.ok(Math.abs(median - gap[2]) <= 1, `median ${median} vs captured ${gap[2]}`);
  assert.equal(sampleGap([8, 8, 8, 8, 8]), 8, "a fixed spacing comes out exact");
});

test("a duck quacks with its captured area sound, then waits one gap", (t) => {
  const duckId = core.CacheDefinitions.getNpcId("duck");
  const duck = npc(duckId);
  setRandom(() => 0.5);
  const sounds = run(t, [duck], 1, 400);
  const gap = entry("duck").gap[2];
  assert.ok(duck.said.length >= 2, `quacked ${duck.said.length} times`);
  assert.ok(duck.said.every((text) => text === "Quack!"));
  assert.deepEqual(sounds.map((s) => [s.soundId, s.radius]).slice(0, 1), [[413, 5]]);
  assert.ok(Math.abs(duck.said.length - Math.floor(400 / gap)) <= 1);
});

test("an NPC talking to or fighting a player stays quiet, and speaks again once free", (t) => {
  const duck = npc(core.CacheDefinitions.getNpcId("duck"));
  duck.interacting = PLAYER;
  run(t, [duck], 1, 600);
  assert.deepEqual(duck.said, []);
  duck.interacting = null;
  duck.attacker = PLAYER;
  run(t, [duck], 601, 1200);
  assert.deepEqual(duck.said, []);
  duck.attacker = null;
  run(t, [duck], 1201, 1800);
  assert.ok(duck.said.length > 0);
});

test("Goblin Village soldiers shout only while fighting another NPC", (t) => {
  const goblin = npc(core.CacheDefinitions.getNpcId("goblin_red_soldier_6"), { at: [2955, 3500, 0] });
  run(t, [goblin], 1, 300);
  assert.deepEqual(goblin.said, [], "no fight, no shouting");
  goblin.target = AN_NPC;
  run(t, [goblin], 301, 600);
  assert.ok(goblin.said.length > 10);
  const lines = new Set(entry("goblin_red_soldier_6").lines.map((line) => line.text));
  assert.ok(goblin.said.every((text) => lines.has(text)));
});

test("every green soldier has the five green lines, the thinly recorded 664 too", () => {
  const green = entry("goblin_green_soldier_5");
  assert.ok(green.lines.some((line) => line.text === "Stupid reddie!"));
  assert.deepEqual(chatterById.get(664).lines, green.lines);
  assert.deepEqual(chatterById.get(664).gap, green.gap);
  assert.equal(chatterById.get(664).fighting, true, "still only in a fight");
});

test("an NPC with a fixed cycle says its lines in that order", (t) => {
  const expert = entry("ge_expert_herbs");
  assert.ok(expert.order, "the GE herb expert keeps a cycle in the captures");
  const stub = npc(core.CacheDefinitions.getNpcId("ge_expert_herbs"), { at: [3165, 3489, 0] });
  run(t, [stub], 1, 5000);
  assert.ok(stub.said.length >= expert.order.length + 2);
  const start = expert.order.indexOf(stub.said[0]);
  stub.said.forEach((text, i) => assert.equal(text, expert.order[(start + i) % expert.order.length]));
});

test("the plague sheep of the world say their shown form's Baa, but not while hidden", (t) => {
  for (const [id, shown] of [[6179, "herder_plaguesheep_1"], [6180, "herder_plaguesheep_2"], [6181, "herder_plaguesheep_3"], [6182, "herder_plaguesheep_4"]]) {
    assert.deepEqual(chatterById.get(id).lines, entry(shown).lines);
  }
  assert.equal(chatterById.has(3990), false, "the penned sheep are silent in every recording");
  const sheep = npc(6179, { at: [2609, 3344, 0] });
  let visible = false;
  sheep.isVisible = () => visible;
  run(t, [sheep], 1, 200);
  assert.deepEqual(sheep.said, []);
  visible = true;
  run(t, [sheep], 201, 500);
  assert.ok(sheep.said.length >= 7 && sheep.said.every((text) => text === "Baa"), `${sheep.said}`);
});

test("an NPC that leaves the active regions or the world is dropped", (t) => {
  const duck = npc(core.CacheDefinitions.getNpcId("duck"));
  run(t, [duck], 1, 10);
  assert.equal(live.has(duck), true);
  duck.registered = false;
  run(t, [], 11, 12);
  assert.equal(live.has(duck), false);
  assert.equal(schedule.has(duck), false);
});

test("a line pattern in skipLines removes it, and an order naming a removed line is dropped", () => {
  const chatter = entryFor({ lines: [{ text: "Stop! Thief!", weight: 1 }, { text: "Lovely day.", weight: 5 }], gap: [1, 2, 3, 4, 5],
    order: ["Stop! Thief!", "Lovely day."] });
  assert.deepEqual(chatter.lines.map((line) => line.text), ["Lovely day."]);
  assert.equal(chatter.order, null);
  assert.equal(entryFor({ lines: [{ text: "Guards! Guards!", weight: 1 }], gap: [1, 2, 3, 4, 5] }), null);
});

test('a female duck says "Quack?" only with ducklings by her, and one answers "Eep!" two ticks later', (t) => {
  const id = (name) => core.CacheDefinitions.getNpcId(name), TICKS = 60_000;
  const quacks = (duck) => duck.said.filter((text) => text === "Quack?").length;
  for (const [name, at] of [["duckling", [3238, 3237, 0]], ["duck_update_ducklings", [3239, 3238, 0]]]) {
    reset();
    const duck = npc(id("duck_female")), young = npc(id(name), { at });
    const sounds = run(t, [duck, young], 0, TICKS);
    assert.ok(quacks(duck) > 100, name);
    assert.ok(duck.said.includes("Quack!"));
    assert.ok(quacks(duck) - young.said.length <= 1, "each is answered, but for one at the very end");
    assert.ok(young.said.every((text) => text === "Eep!"));
    const eep = sounds.find((sound) => sound.soundId === 412);
    assert.deepEqual([eep.x, eep.y, eep.radius], [at[0], at[1], 5]);
  }
  // None near: a duckling 6 tiles off, on another plane, or in another private area.
  const others = [[], [npc(id("duckling"), { at: [3243, 3237, 0] })], [npc(id("duckling"), { at: [3237, 3237, 1] })],
    [npc(id("duckling"), { at: [3238, 3237, 0], area: {} })]];
  for (const near of others) {
    reset();
    const duck = npc(id("duck_female"));
    run(t, [duck, ...near], 0, TICKS);
    assert.ok(duck.said.length > 100);
    assert.equal(quacks(duck), 0, "none by her");
    assert.ok(near.every((other) => other.said.length === 0));
  }
});

test("a female duck beside a duckling says her lines in the weights counted from recordings, alone as the male duck", () => {
  const weights = SKIP.companions.duck_female.weights, female = core.CacheDefinitions.getNpcId("duck_female");
  const near = chatterById.get(female), captured = entry("duck_female");
  assert.deepEqual(Object.fromEntries(near.lines.map((line) => [line.text, line.weight])), weights);
  assert.deepEqual(near.units.map((unit) => [unit.phrase[0].text, unit.weight]), near.lines.map((line) => [line.text, line.weight]));
  assert.equal(near.totalWeight, weights["Quack?"] + weights["Quack!"]);
  assert.ok(weights["Quack?"] > weights["Quack!"], "beside ducklings she asks more often than she quacks");
  assert.deepEqual(near.gap, captured.gap, "her own spacing is kept");
  assert.deepEqual(near.lines.map((line) => line.sound), captured.lines.map((line) => line.sound), "and her sounds");
  // The draws at the two ends of the weights land on the two lines.
  const first = near.units[0].phrase[0].text, last = near.units.at(-1).phrase[0].text;
  setRandom(() => 0);
  assert.equal(Chatter._test.pickLine(near, {}).text, first);
  setRandom(() => 0.999999);
  assert.equal(Chatter._test.pickLine(near, {}).text, last);
  assert.notEqual(first, last);
  const male = chatterById.get(core.CacheDefinitions.getNpcId("duck"));
  assert.deepEqual(male.lines.map((line) => line.text), ["Quack!"]);
});

test("a duckling 3 to 5 tiles from her hears her ask and does not answer", (t) => {
  const id = (name) => core.CacheDefinitions.getNpcId(name);
  for (const x of [3240, 3242]) {
    reset();
    const duck = npc(id("duck_female")), young = npc(id("duckling"), { at: [x, 3237, 0] });
    run(t, [duck, young], 0, 6000);
    assert.ok(duck.said.includes("Quack?"), `${x - 3237} tiles`);
    assert.equal(young.said.length, 0);
  }
});

test("a duckling answers on the second tick after, and not once it is gone or dying", (t) => {
  const id = (name) => core.CacheDefinitions.getNpcId(name);
  for (const how of ["stays", "unregistered", "dying"]) {
    reset();
    const duck = npc(id("duck_female")), young = npc(id("duckling"), { at: [3238, 3237, 0] });
    let now = 0;
    run(t, [duck, young], 0, -1);
    while (duck.said.at(-1) !== "Quack?") tick(now++);
    const before = young.said.length;
    tick(now);
    assert.equal(young.said.length, before, how);
    if (how === "unregistered") young.registered = false;
    if (how === "dying") young.dying = true;
    tick(now + 1);
    assert.equal(young.said.length, before + (how === "stays" ? 1 : 0), how);
  }
});
