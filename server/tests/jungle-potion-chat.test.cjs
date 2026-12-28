// Run after `yarn build`: node --test tests/jungle-potion-chat.test.cjs
// Jungle Potion's chat animations against five rsprox.com recordings of the quest (revisions 242 and 243, normal
// worlds), which agree on every line. Ticks are f1b344438d2e40c9aff4ee9d2567d0bd's. Real packets, plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { lines: RECORDED } = require("../plugins/quests/junglepotion/data/lines.json");

const TRUFITUS = 4625;
const CHAT_LEFT_HEAD = (231 << 16) | 2;
const CHAT_RIGHT_HEAD = (217 << 16) | 2;
const CALM = 589;

before(async () => {
  h.key = "jungle_potion";
  await h.setup([[2809, 3086]], { definitions: true });
});
after(() => h.teardown());

/** Plays one talk with Trufitus at `stage`; returns [speaker, text, the chat animation the client is sent] per line. */
async function talk(t, stage, picks, items = []) {
  const f = h.actor(t, { stage, at: [2809, 3085, 0], done: ["druidic_ritual"], items });
  const npc = h.spawn(f, TRUFITUS, [2809, 3086, 0]);
  const sent = [];
  const sender = f.player.getPacketSender();
  const animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, animation, ...rest) => {
    if (uid === CHAT_LEFT_HEAD || uid === CHAT_RIGHT_HEAD) sent.push(typeof animation === "number" ? animation : animation.getId());
    return animate(uid, animation, ...rest);
  };
  await h.converse(f, () => h.talk(f, npc), picks);
  const lines = f.said.filter((line) => line.who !== "menu" && !/StatementDialogue/.test(line.who));
  assert.equal(sent.length, lines.length, "one chat animation a line");
  return lines.map((line, i) => [line.who, line.text, sent[i]]);
}
const animations = (lines) => lines.map(([who, , animation]) => [who === "PLAYER" ? "player" : who, animation]);
const T = (animation) => ["Trufitus", animation];
const P = (animation) => ["player", animation];

const OFFER = ["It's a nice village, where is everyone?", "Me? How can I help?"];
const START = [
  T(568), T(567), P(567), T(612), T(610), P(567), T(590), T(591), T(589), P(568), T(589), T(588), T(588), T(588),
];

test("the offer and the start (t1695-1752)", async (t) => {
  const lines = await talk(t, 0, ["It's a nice village, where is everyone?", "Me? How can I help?", "Yes."]);
  assert.deepEqual(animations(lines), START);
});

test("each hand-in (t1884-1901, t2015-2028, t2133-2150, t2246-2262, t2563-2581)", async (t) => {
  const I = h.core.ItemIdentifiers;
  for (const [stage, herb, expected] of [
    [2, I.SNAKE_WEED, [T(588), P(567), T(590), T(590)]],
    [4, I.ARDRIGAL, [T(588), P(567), T(588), T(590)]],
    [6, I.SITO_FOIL, [T(589), P(567), T(588), T(590), T(590)]],
    [8, I.VOLENCIA_MOSS, [T(589), P(567), T(591), T(590)]],
    [10, I.ROGUES_PURSE, [T(589), P(567), T(590), T(589)]],
  ]) assert.deepEqual(animations(await talk(t, stage, ["Of course!"], [herb])), expected, `stage ${stage}`);
});

test("every recorded line is played, word for word, with its animation", async (t) => {
  const I = h.core.ItemIdentifiers;
  const played = new Map();
  for (const [stage, picks, items] of [
    [0, [...OFFER, "Yes."]], [2, ["Of course!"], [I.SNAKE_WEED]], [4, ["Of course!"], [I.ARDRIGAL]],
    [6, ["Of course!"], [I.SITO_FOIL]], [8, ["Of course!"], [I.VOLENCIA_MOSS]], [10, ["Of course!"], [I.ROGUES_PURSE]],
  ]) for (const [who, text, animation] of await talk(t, stage, picks, items)) played.set(`${who === "PLAYER" ? "player" : who}|${text}`, animation);
  assert.deepEqual(Object.fromEntries([...played].sort()), Object.fromEntries(Object.entries(RECORDED).sort()));
});

test("a line no public recording has keeps the default animation", async (t) => {
  const lines = await talk(t, 1, ["Not yet, sorry, what's the clue again?"]);
  assert.deepEqual(animations(lines), [T(588), P(CALM), T(CALM), T(CALM)]);
});

test("the same words in another quest keep that quest's animation", async (t) => {
  const f = h.actor(t, { stage: 1, at: [2809, 3085, 0], done: [] });
  const request = (page, npcId) => {
    const event = { player: f.player, npcId, step: { player: "Of course!" }, text: "Of course!", playing: { page } };
    h.PM.emitCustomEvent("npc-dialogue:line", event);
    return event.expression;
  };
  assert.equal(request("Jungle Potion", TRUFITUS), 567);
  assert.equal(request("Shilo Village", TRUFITUS), undefined);
  assert.equal(request("Jungle Potion", 1), undefined);
});
