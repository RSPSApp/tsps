// Run after `yarn build`: node --test tests/forgettable-tale-chat-heads.test.cjs
//
// Forgettable Tale...: a line said by the recorded speaker, to the recorded NPC, in the recorded words has the recorded chat head and
// the NPC's own model; other lines use the shared lookup. Read from the client's messages.
// data/forgettable-tale-heads.json is written from the recordings alone: by the NPC talked to and the speaker, [head, words, the
// recordings' first eight letters and ticks, the model where it is not that NPC's]. Its 2408 is the drunken dwarf (3198 is his spawn),
// 2227 the Red Axe's talk and the lines said to nobody.
// The first tests give the page's lines to NpcDialogues one after another, whatever the quest would choose; the last ones talk to
// people by packets.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const RECORDED = require("./data/forgettable-tale-heads.json");
/** The heads every quest's lines share: Elstan's visitor has one ("Of course."). */
const SHARED = require("../plugins/quests/data/chathead-animations.json");

const PAGE = "Forgettable Tale...", DEFAULT = 589, KEY = "quest.forgettable_tale.";
const NPC_LINE = 231, PLAYER_LINE = 217, TEXT = 6;
const DIRECTOR = "[company name] Director";
/** Speaker -> every NPC of the name the quest talks with; the recorded one first. */
const TALKERS = {
  "Commander Veldaban": [6045], "Drunken Dwarf": [2408], "Rowdy dwarf": [2393], "Khorvak, a dwarven engineer": [4895], Gauss: [2402],
  "Rind the gardener": [2375], "Cart conductor": [2392, 2385, 2388, 2391], [DIRECTOR]: [5999, 6000, 5998, 6021, 6022, 6023, 6024], Elstan: [2663], Barmaid: [2383], Barman: [2384],
};
/** Whom the quest plays the lines of these with. */
const NOBODY = 2227, PUB = 2429;
let variants, I;
before(async () => {
  h.key = "forgettable_tale";
  await h.setup([[2913, 10221]]);
  I = h.core.ItemIdentifiers;
  variants = h.QuestRuntime.loadTranscripts(h.PM.createApi("FTHeads"))[PAGE].variants;
});
after(() => h.teardown());

/** Every spoken line of a variant, its branches and all. */
const spoken = (steps) => (steps ?? []).flatMap((step) => [
  ...(typeof step.player === "string" || step.type === "line" ? [{ ...step, steps: undefined }] : []), ...spoken(step.steps), ...(step.options ?? []).flatMap((option) => spoken(option.steps)),
]);
const clean = (f, text) => text.replaceAll("<br>", " ").replace(/ +/g, " ").trim().replaceAll(f.player.getDisplayName(), "[player name]");

/** An actor in the middle of the seeds, with the last line, head and model the client was sent. */
function listener(t, request = I.WHITE_APRON, attributes = {}) {
  const f = h.actor(t, { at: [2913, 10221, 0], stage: 3, done: ["giant_dwarf"],
    attributes: { "quest.giant_dwarf.company": 3, [`${KEY}seeds`]: 1, [`${KEY}item-request`]: request, [`${KEY}item-request-at`]: Date.now(), ...attributes } });
  f.last = {};
  const sender = f.player.getPacketSender();
  const on = (name, read) => { const real = sender[name].bind(sender); sender[name] = (...args) => { read(...args); return real(...args); }; };
  on("sendNpcHeadOnInterface", (id) => { f.last.model = id; });
  on("sendInterfaceAnimation", (widget, id) => { f.last.head = id; });
  on("sendString", (text, widget) => { if ([NPC_LINE, PLAYER_LINE].some((group) => widget === ((group << 16) | TEXT))) Object.assign(f.last, { words: clean(f, text), player: widget >>> 16 === PLAYER_LINE }); });
  return f;
}
const shown = (f, npcId, speaker) => ({ npcId, speaker: f.last.player ? "player" : speaker, words: f.last.words, head: f.last.head, model: f.last.player ? null : f.last.model });

/** Every line of the page with every NPC it could be said to. */
async function wholePage(t, request) {
  const seen = [];
  for (const [variant, steps] of Object.entries(variants)) {
    const lines = spoken(steps).filter((step) => step.presentation !== "overhead");
    if (!lines.length) continue;
    const talkers = /final-cutscene$/.test(variant) ? [PUB] : /room-6$/.test(variant) ? [NOBODY] : lines.map((step) => TALKERS[step.speaker]).find(Boolean) ?? [NOBODY];
    for (const npcId of talkers) {
      const f = listener(t, request);
      f.player.getInventory().add(new h.core.Item(request, 1), false);
      const start = { player: f.player, npcId, variant: { page: PAGE, variant }, exact: true, select: () => lines, handled: false };
      h.PM.emitCustomEvent("npc-dialogue:start", start);
      assert.ok(start.handled, variant);
      for (const step of lines) {
        seen.push({ ...shown(f, npcId, step.speaker), variant });
        await h.continueLine(f);
      }
    }
  }
  return seen;
}
const rowOf = ({ npcId, speaker, words }) => RECORDED[npcId]?.[speaker]?.find(([, text]) => text === words);
/** The line has its recorded head and model, or the default. */
function right(line) {
  const row = rowOf(line);
  if (!row) return assert.equal(line.head, SHARED[line.speaker]?.[line.words] ?? DEFAULT, `no quest override: ${JSON.stringify(line)}`);
  assert.equal(line.head, row[0], `${row[2]}: ${JSON.stringify(line)}`);
  if (line.model !== null) assert.equal(line.model, row[3] ?? line.npcId, `${row[2]}: ${JSON.stringify(line)}`);
}
const isGreeting = ({ variant, speaker, words }) => /company-director$/.test(variant) && speaker === DIRECTOR && /come in|pleased to see you|great to see you/i.test(words);

test("each line of the page has its recorded head with its recorded NPC and words, and the shared lookup otherwise; each recorded line is there", async (t) => {
  const found = new Set();
  for (const request of [I.BROKEN_GLASS_2, I.WHITE_APRON, I.BROWN_TOY_HORSEY, I.CABBAGE]) for (const line of await wholePage(t, request)) {
    right(line);
    if (rowOf(line)) found.add(`${line.npcId}|${line.speaker}|${line.words}`);
    assert.ok(isGreeting(line) || !line.words.includes("[company name]"));
  }
  const rows = Object.values(RECORDED).flatMap((speakers) => Object.values(speakers).flat());
  assert.equal(rows.length, 199);
  assert.equal(new Set(rows.map(([, words]) => words)).size, 189);
  assert.equal(new Set(rows.map(([head, words]) => head + "|" + words)).size, 190);
  const missing = Object.entries(RECORDED).flatMap(([npcId, speakers]) => Object.entries(speakers).flatMap(([speaker, rows]) => rows.map(([, words]) => `${npcId}|${speaker}|${words}`)))
    .filter((key) => !found.has(key) && !/come in!$|great to see you again!$/.test(key));
  assert.deepEqual(missing, []);
});

test("the seven directors' four greetings: three are recorded and have their heads, the others the default", async (t) => {
  const GREETINGS = ["Hello again, [player name], come in!", "Come in, come in my friend!", "The Blue Opal is pleased to see you again!", "Welcome back, [player name], it's great to see you again!"];
  const HEADS = { 5999: [567, DEFAULT, DEFAULT, DEFAULT], 6000: [567, DEFAULT, DEFAULT, 568] };
  const companies = [[5998, "Purple Pewter"], [6000, "Yellow Fortune"], [5999, "Blue Opal"], [6021, "Green Gemstone"],
    [6022, "White Chisel"], [6023, "Silver Cog"], [6024, "Brown Engine"]];
  for (const [member, [npcId, company]] of companies.entries()) for (const [index, greeting] of GREETINGS.entries()) {
    const f = listener(t, undefined, { "quest.giant_dwarf.company": member + 1 });
    h.quest().setStage(f.player, 10);
    const npc = h.spawn(f, npcId, [2914, 10221, 0]);
    const roll = t.mock.method(Math, "random", () => index / 4 + 0.1);
    try { await h.talk(f, npc); } finally { roll.mock.restore(); }
    const words = greeting.replace("Blue Opal", company);
    assert.deepEqual(shown(f, npcId, DIRECTOR), { npcId, speaker: DIRECTOR, words, head: HEADS[npcId]?.[index] ?? DEFAULT, model: npcId });
  }
});

/** Talks to the NPC by packet and reads on; the lines shown. */
async function talk(t, npcId, request, carrying) {
  const f = listener(t, request), npc = h.spawn(f, npcId, [2914, 10221, 0]), name = npc.getDefinition().getName();
  const seen = [];
  if (carrying) f.player.getInventory().add(new h.core.Item(request, 1), false);
  await h.talk(f, npc);
  for (let i = 0; i < 40 && h.shown(f) && h.shown(f).who !== "menu"; i++) {
    seen.push(shown(f, npcId, name));
    await h.continueLine(f);
  }
  return seen;
}
test("by packets: the rowdy dwarf's own words for an item decide the head (A t2129, B t10999)", async (t) => {
  const ASKS = "Where's my ehm... What wash it again? Oh yesh... ";
  for (const [npcId, request, words, head, carrying] of [[2393, I.BROKEN_GLASS_2, "some broken glass.", 601], [2393, I.WHITE_APRON, "a white apron.", 601], [2393, I.CABBAGE, "a cabbage.", DEFAULT],
    [2393, I.BROWN_TOY_HORSEY, "a brown toy horsey.", 601, false], [2393, I.BROWN_TOY_HORSEY, "a brown toy horsey.", 601, true]]) {
    const seen = await talk(t, npcId, request, carrying);
    assert.deepEqual(seen.find((line) => line.words.startsWith(ASKS)), { npcId, speaker: "Rowdy dwarf", words: ASKS + words, head, model: npcId });
    assert.equal(seen[0].words, "Do you have any Kelda seeds?");
    assert.equal(seen[0].head, RECORDED[2393].player.find(([, text]) => text === seen[0].words)[0]);
  }
});

test("by packets: the cart conductor recorded has his heads, and the player's to him; another conductor the default for the same talk", async (t) => {
  const ids = TALKERS["Cart conductor"], stage = 10;
  for (const npcId of ids) {
    const f = listener(t), npc = h.spawn(f, npcId, [2914, 10221, 0]), name = npc.getDefinition().getName();
    h.quest().setStage(f.player, stage);
    await h.talk(f, npc);
    if (h.shown(f)?.who === "menu") await h.choose(f, "Ask about closed off tunnel.");
    let recorded = 0, lines = 0;
    for (let i = 0; i < 12 && h.shown(f) && h.shown(f).who !== "menu"; i++) {
      const line = shown(f, npcId, name);
      right(line);
      lines++;
      if (line.head !== DEFAULT) recorded++;
      await h.continueLine(f);
    }
    assert.deepEqual([lines, recorded > 2], [6, npcId === ids[0]], `${npcId}: ${recorded}`);
  }
});
