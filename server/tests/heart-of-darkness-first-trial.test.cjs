// Run after `yarn build`: node --test tests/heart-of-darkness-first-trial.test.cjs
// The Tower of Ascension's first trial as recorded in RSProx 1140 (ticks 6303 to 6404).
// Varbit 11171 (vmq3_tower_trial_1_first_translation) goes to 1 with the prince's
// answer to the first word of the poem put to him (RSProx 1140: "Makt." continued at tick 6315, the varbit in that tick,
// just before his line). The quest guide waits for it before it sends the player on to the north-west chest.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { Player } = require("../dist/game/entity/impl/player/Player");

const TRIAL_1 = 32, PASSPHRASE = 34, FIRST_TRANSLATION = 11171;
let createTower, core;
h.key = "the_heart_of_darkness";
before(async () => {
  await h.setup([[1640, 3221]], { definitions: true });
  core = h.core;
  createTower = require("../plugins/quests/hod/Tower.TheHeartOfDarkness");
});
after(() => h.teardown());

/** A player inside the tower at `stage`: says a line and continues it, reads its papers; what the client is sent. */
function inTower(stage) {
  const player = new Player(null), sent = [], lines = {}, boxes = [];
  const sender = new Proxy({}, { get: (_, key) => (key === "sendVarbit" ? (id, value) => { if (id === FIRST_TRANSLATION) sent.push(value); } : key === "sendString" ? (text, id) => { if (text) lines[id - (808 << 16)] = text; } : () => {}) });
  player.getPacketSender = () => sender;
  const S = new Proxy({ TRIALS_EXPLAINED: 30, TRIAL_1, PASSPHRASE }, { get: (known, key) => known[key] ?? 1000 });
  const reads = {}, api = new Proxy({ core, onItemAction: (name, actions) => { reads[name] = actions; } }, { get: (known, key) => known[key] ?? (() => {}) });
  const tower = createTower({ api, PAGE: "Transcript:The Heart of Darkness", S, Scenes: { get: () => ({ name: "tower" }) }, stage: () => stage,
    held: (_, id) => id === 29883 || id === 29880 || id === 29879, play: (_player, _npc, _variant, steps) => boxes.push(...steps()) });
  tower.register();
  const read = (name, itemId) => Object.values(reads[name])[0]({ player, itemId });
  return { sent, lines, boxes, read, say: text => {
    const event = { player, npcId: 13770, step: { player: text }, text };
    tower.handleLine(event);
    const shown = sent.length;
    event.after?.();
    return shown;
  } };
}

test("the prince's first translation is recorded when the word put to him is continued", () => {
  for (const word of ["Makt.", "Takam.", "Uitt.", "Silam."]) {
    const { sent, say } = inTower(TRIAL_1);
    assert.equal(say("Do you think you could help me translate some words?"), 0);
    assert.deepEqual(sent, [], "asking him is not yet a translation");
    assert.equal(say(word), 0, "not while the word is still on screen");
    assert.deepEqual(sent, [1], word);
  }
});

test("a word said after the first trial changes nothing", () => {
  const { sent, say } = inTower(PASSPHRASE);
  say("Makt.");
  assert.deepEqual(sent, []);
});

test("the completed note gives the pass phrase on the scroll's seventh line, its words between dashes", () => {
  const { lines, read } = inTower(TRIAL_1);
  assert.equal(read("Completed note", 29883), true);
  assert.deepEqual(Object.keys(lines), ["11"]);
  assert.match(lines[11], /^[A-Z][a-z]+ - [A-Z][a-z]+ - [A-Z][a-z]+$/);
});

test("a single scrap says that it is part of a larger note and gives no word away", () => {
  const { lines, boxes, read } = inTower(TRIAL_1);
  read("Scrap of paper", 29880);
  assert.deepEqual(lines, {});
  assert.equal(boxes.length, 1);
  assert.match(boxes[0].text, /^The paper seems to be part of a larger note that has been ripped up\./);
  assert.deepEqual(boxes[0].items, [29880]);
});

test("the poem's title stands out as its directions do, and a direction may come twice", t => {
  t.mock.method(Math, "random", () => 0);
  const { lines, read } = inTower(TRIAL_1);
  read("Poem", 29879);
  assert.equal(lines[7], "<col=faf9f6>Twilight</col>");
  assert.deepEqual([10, 12, 14, 16].map(line => /<col=faf9f6>(\w+)<\/col>/.exec(lines[line])[1]), ["Makt", "Makt", "Makt", "Makt"]);
});

const STATE = "the-heart-of-darkness:tower", ITZLA = 13770, JANUS = 13766;
const actorOf = (f, id) => { let found = null; h.core.World.getNpcs().forEach((npc) => { if (npc?.__questSceneOwner === f.player && npc.getId() === id) found = npc; }); return found; };
/** Really up the tower's stairs in the first trial, the poem read: Uitt, Uitt, Makt, Silam, as RSProx 1140 had it. */
async function climbed(t, values = {}) {
  const f = h.actor(t, { stage: TRIAL_1, at: [1636, 3222, 0], done: [],
    attributes: { [STATE]: { letters: "DAWN", directions: [2, 2, 0, 3], phrase: ["Chua", "Chaki", "Iknil"], traitor: 0, readPoem: 1, ...values } } });
  await h.clickObject(f, 54369, [1635, 3221]);
  for (let i = 0; i < 20 && !actorOf(f, ITZLA); i++) h.tick(f);
  h.ticks(f, 4);
  while (h.shown(f) && h.shown(f).who !== "menu") await h.continueLine(f);
  return f;
}
const DONE = "Thanks! I'm done translating for now.", ANOTHER = "Thanks! Could you translate another?";
const RECOGNISED = "Prince Itzla Arkan: Ah, I recognise this language. It's the language of the Old Ones. Servius did teach me a few of their words, though I may not have paid as much attention as he'd have liked...";
const lastVarbit = (f, id) => f.calls.filter((call) => call.name === "sendVarbit" && call.args[0] === id).at(-1)?.args[1];

test("the first word put to the prince is the one he translates, whichever it is", async (t) => {
  for (const [direction, word, means] of [[0, "Makt.", "North"], [1, "Takam.", "East"], [2, "Uitt.", "South"], [3, "Silam.", "West"]]) {
    const other = (direction + 1) % 4, asked = `${word}|${["Makt.", "Takam.", "Uitt.", "Silam."][other]}`;
    const f = await climbed(t, { directions: [direction, other, direction, other] });
    const said = await h.converse(f, () => h.talk(f, actorOf(f, ITZLA)), [word, DONE]);
    assert.deepEqual(said, [
      "PLAYER: Do you think you could help me translate some words?",
      "Prince Itzla Arkan: Translate? Well I guess I can give it a go.",
      said[2], `PLAYER: ${word}`, RECOGNISED, `Prince Itzla Arkan: This one means... '${means}'!`,
      said[6], `PLAYER: ${DONE}`, "Prince Itzla Arkan: Well I hope it helps, iknami.",
    ]);
    assert.ok(said[2].endsWith(`: ${asked}`), `only the poem's words are asked: ${said[2]}`);
    assert.ok(said[6].endsWith(`: ${ANOTHER}|${DONE}`), said[6]);
    assert.equal(lastVarbit(f, FIRST_TRANSLATION), 1);
  }
});

test("another word gets its own answer, and the menu has each of the poem's words once, in its order", async (t) => {
  for (const roll of [0, 0.5, 0.999]) {
    const f = await climbed(t);
    const random = t.mock.method(Math, "random", () => roll);
    const said = await h.converse(f, () => h.talk(f, actorOf(f, ITZLA)), ["Makt.", ANOTHER, "Uitt.", ANOTHER, "Silam.", DONE]);
    assert.deepEqual(said.filter((line) => line.startsWith("MENU") && !line.includes("Thanks")).map((line) => line.split("]: ")[1]), Array(3).fill("Uitt.|Makt.|Silam."));
    assert.equal(said.filter((line) => line === RECOGNISED).length, 1, "he recognises the language once");
    const answers = {};
    let asked = null;
    for (const line of said) {
      if (/^PLAYER: (Makt|Uitt|Silam)\.$/.test(line)) asked = line.slice(8, -1);
      else if (line.startsWith("PLAYER")) asked = null;
      else if (asked && !line.startsWith("MENU")) answers[asked] = `${answers[asked] ?? ""} ${line}`;
    }
    for (const [word, means] of Object.entries({ Makt: "north", Uitt: "south", Silam: "west" })) {
      const named = new Set((answers[word].match(/'(north|east|south|west)'/gi) ?? []).map((text) => text.slice(1, -1).toLowerCase()));
      assert.deepEqual([...named], [means], answers[word]);
    }
    const again = await h.converse(f, () => h.talk(f, actorOf(f, ITZLA)), []);
    assert.equal(again[1], "Prince Itzla Arkan: I'll give it a go.");
    random.mock.restore();
  }
});

test("what the first trial recorded is cleared as the second one begins", async (t) => {
  const f = await climbed(t, { gate: 1, lettersOpen: 1, directionsOpen: 1 });
  const FIRST_TRIAL = [11165, 11166, 11167, 11170, FIRST_TRANSLATION];
  await h.converse(f, () => h.talk(f, actorOf(f, ITZLA)), ["Makt.", DONE]);
  assert.deepEqual(FIRST_TRIAL.map((id) => lastVarbit(f, id)), [1, 1, 1, 1, 1]);
  f.player.getInventory().adds(29883, 1);
  await h.converse(f, () => h.talk(f, actorOf(f, JANUS)), ["About that passphrase...", "Chua.", "Chaki.", "Iknil."]);
  assert.equal(h.stage(f), PASSPHRASE);
  for (let i = 0; i < 60 && h.stage(f) === PASSPHRASE; i++) {
    const line = h.shown(f);
    if (!line) await h.talk(f, actorOf(f, JANUS));
    else if (line.who === "menu") await h.choose(f, line.text.split("|").find((option) => /yes|ready/i.test(option)) ?? line.text.split("|")[0]);
    else await h.continueLine(f);
  }
  assert.equal(h.stage(f), 36);
  h.ticks(f, 6);
  assert.deepEqual(FIRST_TRIAL.map((id) => lastVarbit(f, id)), [0, 0, 0, 0, 0]);
  f.calls.length = 0;
  h.quest().setStage(f.player, 36);
  assert.equal(f.player.getAttribute(STATE).translated, 0);
  assert.ok(FIRST_TRIAL.every((id) => !lastVarbit(f, id)), "nor sent again later");
});
