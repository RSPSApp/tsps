// Run after `yarn build`: node --test tests/mountain-daughter-chat-heads.test.cjs
// Mountain Daughter's chat heads, as its public recordings (docs/quests/mountain-daughter/README.md) show them. Every
// talk of the quest is driven with real packets, and each line the client is sent is checked against the recorded
// head. Every recorded line must be heard; a line no recording has is left alone.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const CHATHEADS = require("../plugins/quests/data/mountain-daughter-chatheads.json");
h.key = "mountain_daughter";

const NPC_HEAD = (231 << 16) | 2, PLAYER_HEAD = (217 << 16) | 2;
const HAMAL = 1373, RAGNAR = 1374, SVIDI = 1375, JOKUL = 1376, BRUNDT = 9263, KENDAL = 2019;
const HALF_ROCK = 4487, GUARANTEE = 4484, PEARL = 4485, SEED = 4486, CORPSE = 4488;
const CAMP = [2811, 3674, 0], ISLAND = [2780, 3690, 0], LAIR = [2787, 10082, 0];
const FREMENNIK = ["fremennik_trials"];
const A = (name) => `mountain-daughter:${name}`;
const PEACE = "About the people of Rellekka...", FOOD = "About your food supplies...";

before(() => h.setup([[2811, 3674], [2780, 3690], [2760, 3658], [2784, 10078]], { definitions: true }));
after(() => h.teardown());

const names = (f) => {
  const request = { player: f.player, name: null };
  h.PM.createApi("MountainDaughterHeadsTest").emitCustomEvent("fremennik-trials:name", request);
  return [request.name, f.player.getUsername()].filter(Boolean);
};

/** One talk of `row`: every spoken line as [head, speaker, the words with the name put back]. */
async function hear(t, { npc, click, at = CAMP, picks = [], ...options }) {
  const f = h.actor(t, { done: [], at, ...options }), heads = {};
  const sender = f.player.getPacketSender(), animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, animation) => { heads[uid] = animation; return animate(uid, animation); };
  h.tick(f);
  if (npc) await h.talk(f, h.spawn(f, npc, [at[0] + 1, at[1], at[2]]));
  else await h.clickObject(f, ...click);
  const lines = [], queue = [...picks];
  for (let i = 0; i < 120 && h.shown(f); i++) {
    const { who, text } = h.shown(f);
    if (who === "menu") {
      if (!queue.length) break;
      await h.choose(f, queue.shift());
      continue;
    }
    if (!/Statement/.test(who)) {
      const speaker = who === "PLAYER" ? "player" : who;
      lines.push([heads[speaker === "player" ? PLAYER_HEAD : NPC_HEAD], speaker, names(f).reduce((words, name) => words.replaceAll(name, "[name]"), text)]);
    }
    await h.continueLine(f);
  }
  assert.deepEqual(queue, [], "every pick was offered");
  return lines;
}

const HOSTILE = ["Why is everyone so hostile?", "So what are you doing up here?", "Yes."];
const ASLEIF = ["Hello! Who are you?", "So what exactly do you want from me?", "That sounds like something I can do.", "I'll get right on it."];
const POOL = [5897, [2781, 3689]];
const rel = (n, more = {}) => ({ [A("relations")]: n, ...more });
const DONE = rel(60, { [A("food")]: 20, [A("kendal-dead")]: true });
const SUIT = ["You mean a sacrifice?", "You look like a man in a bearsuit!", "Can I see that corpse?", "I humbly request to be given the remains.", "I will kill you myself!"];

const TALKS = {
  "the start": { npc: HAMAL, picks: HOSTILE },
  "the start, to a Fremennik": { npc: HAMAL, picks: HOSTILE, done: FREMENNIK },
  "the pool": { at: ISLAND, stage: 10, click: POOL, picks: ASLEIF },
  "Hamal hears of her": { npc: HAMAL, stage: 20, picks: [PEACE] },
  "his food": { npc: HAMAL, stage: 20, picks: [FOOD, "Never mind."] },
  "Svidi": { npc: SVIDI, stage: 20, attributes: rel(10), picks: ["Can't I persuade you to go in there somehow?"] },
  "Brundt": { npc: BRUNDT, stage: 20, attributes: rel(20), picks: ["Ask about the mountain camp.", "Did it contain vast magical powers?"] },
  "Brundt, to a Fremennik": { npc: BRUNDT, stage: 20, attributes: rel(20), done: FREMENNIK, picks: ["Ask about the mountain camp.", "Did it contain vast magical powers?"] },
  "Brundt on a pretty rock": { npc: BRUNDT, stage: 20, attributes: rel(20), picks: ["Ask about the mountain camp.", "Did it look pretty?"] },
  "Brundt on an immortal demon": { npc: BRUNDT, stage: 20, attributes: rel(20), picks: ["Ask about the mountain camp.", "Was it the eternal prison of an immortal demon?"] },
  "Brundt on strength": { npc: BRUNDT, stage: 20, attributes: rel(20), picks: ["Ask about the mountain camp.", "Did it give the owner unimaginable strength?"] },
  "the half rock": { npc: BRUNDT, stage: 20, items: [HALF_ROCK], attributes: rel(40), picks: ["Ask about the mountain camp."] },
  "the half rock, to a Fremennik": { npc: BRUNDT, stage: 20, items: [HALF_ROCK], attributes: rel(40), done: FREMENNIK, picks: ["Ask about the mountain camp."] },
  "the guarantee": { npc: SVIDI, stage: 20, items: [GUARANTEE], attributes: rel(50) },
  "Jokul": { npc: JOKUL, stage: 20 },
  "Jokul on the fruit found": { npc: JOKUL, stage: 20, items: [PEARL], attributes: { [A("food")]: 10 } },
  "the peace and the seed": { npc: HAMAL, stage: 20, items: [SEED], attributes: rel(60), picks: [FOOD, PEACE] },
  "the pool's last task": { at: ISLAND, stage: 20, attributes: rel(60, { [A("food")]: 20 }), click: POOL },
  "the pool's reminder": { at: ISLAND, stage: 30, click: POOL },
  "the Kendal": { npc: KENDAL, at: LAIR, stage: 30, picks: ["It's just me, no one special.", ...SUIT] },
  "the Kendal, of whom legends are sung": { npc: KENDAL, at: LAIR, stage: 30, picks: ["It's me, of whom many legends are sung."] },
  "Hamal is convinced": { npc: HAMAL, stage: 50, items: [CORPSE], attributes: DONE, picks: ["But he's not a god!", "I will."] },
  "Ragnar's necklace": { npc: RAGNAR, stage: 60, attributes: { ...DONE, [A("burial-task")]: true } },
  "Ragnar's necklace, waited for": { npc: RAGNAR, stage: 60, attributes: { ...DONE, [A("burial-task")]: true }, picks: ["You've been waiting to give it to her all that time?"] },
  "Asleif before her burial": { at: ISLAND, stage: 60, attributes: { ...DONE, [A("burial-task")]: true }, click: POOL },
  "out over the rockslide": { at: [2760, 3660, 0], stage: 20, click: [5847, [2760, 3658]] },
  "in over the rockslide": { at: [2760, 3657, 0], stage: 20, click: [5847, [2760, 3658]] },
  "out of the tent with half a rock": { at: [2799, 3665, 0], stage: 20, items: [HALF_ROCK], attributes: rel(40), click: [5891, [2799, 3665]] },
};
const heard = new Set();

for (const [name, row] of Object.entries(TALKS)) test(`heads: ${name}`, async (t) => {
  const lines = await hear(t, row);
  assert.ok(lines.length > 0);
  for (const [head, who, text] of lines) {
    const recorded = CHATHEADS[who]?.[text];
    if (recorded === undefined) continue;
    assert.equal(head, recorded, `${who}: ${text}`);
    heard.add(`${who}|${text}`);
  }
});

/** The recorded head of each line, in the file's order, written here apart from it: a wrong value in the file fails. */
const RECORDED = {
  "Hamal the Chieftain": [589, 567, 588, 589, 590, 591, 589, 614, 575, 588, 590, 589, 589, 590, 592, 611, 605, 588, 588, 589, 589, 588, 567, 615, 589, 590, 589, 590, 589, 588, 614, 590, 589, 554, 589, 568, 591, 590, 554, 567, 588, 589, 589, 590, 571, 617, 610, 591, 588, 591, 612, 615, 589, 555, 588, 588, 589, 591],
  player: [588, 610, 554, 567, 554, 554, 567, 588, 567, 592, 554, 575, 568, 575, 554, 575, 588, 554, 588, 589, 567, 610, 588, 554, 554, 555, 567, 554, 588, 554, 588, 588, 555, 589, 554, 554, 589, 554, 554, 555, 568, 589, 589, 554, 554, 554, 554, 554, 568, 567, 592, 588, 555, 568, 588, 567, 568, 592, 554, 555, 554, 554, 554, 588, 567, 568, 567, 575, 590, 555, 555, 575, 596, 596, 554, 605, 567, 606, 554, 554, 614, 555, 589, 597, 614, 589, 588, 614, 575, 615, 615, 567, 588, 588, 588, 588, 588, 589, 554, 589, 554],
  Guard: [614, 611, 614, 555, 588],
  Svidi: [593, 592, 597, 598, 588, 612, 596, 572, 588, 588, 596, 588, 588],
  "Brundt the Chieftain": [589, 614, 588, 590, 554, 606, 572, 590, 589, 590, 568, 589, 588, 567, 589, 605, 605, 590, 605, 588, 589, 588],
  Jokul: [588, 590, 588, 588, 589, 589, 590, 590],
  "The Kendal": [554, 554, 13963, 569, 614, 614, 612, 611, 556, 578, 589, 590, 611, 590, 614],
  Ragnar: [612, 589, 589, 589, 589],
};

test("each line's value is the recorded one", () => {
  assert.deepEqual(Object.fromEntries(Object.entries(CHATHEADS).map(([who, lines]) => [who, Object.values(lines)])), RECORDED);
});

test("every recorded line is one these talks send", () => {
  const recorded = Object.entries(CHATHEADS).flatMap(([who, lines]) => Object.keys(lines).map((text) => `${who}|${text}`));
  assert.equal(recorded.length, 227);
  assert.deepEqual(recorded.filter((line) => !heard.has(line)), []);
});

test("the heads are this quest's page only", () => {
  const event = { playing: { page: "Hamal the Chieftain" }, step: { player: "And?" }, text: "And?", player: {} };
  h.PM.createApi("MountainDaughterHeadsTest").emitCustomEvent("npc-dialogue:line", event);
  assert.equal(event.expression, undefined);
});
