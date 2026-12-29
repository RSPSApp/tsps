// Run after `yarn build`: node --test tests/forgettable-tale-chat-heads.test.cjs
//
// Forgettable Tale...: each recorded line of its page comes with its recorded words and chat head, read from the client's
// messages. data/forgettable-tale-heads.json is written from the recordings alone, each line with its ticks (rsprox.com
// 3038ef54154c46ea9989051591be23bb, f0da29f3acf84751a16bf9cf54d3e906 and 327b24a21c014aa1ae5d4efdccc117b8, by their first eight
// letters); the plugin's own table is not read here.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const RECORDED = require("./data/forgettable-tale-heads.json");

/** The heads every quest's lines share: Elstan's visitor has one ("Of course."). */
const SHARED = require("../plugins/quests/data/chathead-animations.json");

const PAGE = "Forgettable Tale...", DEFAULT = 589;
/** Whom each talk is with; the scenes underground have the Red Axe's director. */
const TALKERS = {
  "Commander Veldaban": 6045, "Drunken Dwarf": 2408, "Rowdy dwarf": 2393, "Khorvak, a dwarven engineer": 4895, Gauss: 2402, "Rind the gardener": 2375,
  "Cart conductor": 2392, "[company name] Director": 5999, Elstan: 2663, Barmaid: 2383,
};
let variants;
before(async () => {
  h.key = "forgettable_tale";
  await h.setup([[2913, 10221]]);
  variants = h.QuestRuntime.loadTranscripts(h.PM.createApi("FTHeads"))[PAGE].variants;
});
after(() => h.teardown());

/** Every spoken line of a variant, its branches and all. */
const spoken = (steps) => (steps ?? []).flatMap((step) => [
  ...(typeof step.player === "string" || step.type === "line" ? [{ ...step, steps: undefined }] : []), ...spoken(step.steps), ...(step.options ?? []).flatMap((option) => spoken(option.steps)),
]);

/** What the client is shown of each line: speaker, words, head. */
async function shownOf(t, request, director = TALKERS["[company name] Director"]) {
  const seen = [];
  for (const [variant, steps] of Object.entries(variants)) {
    const lines = spoken(steps).filter((step) => step.presentation !== "overhead");
    if (!lines.length || /room-6$|final-cutscene$/.test(variant)) continue; // those two are scenes (forgettable-tale-scenes.test.cjs)
    const f = h.actor(t, { at: [2913, 10221, 0], stage: 3, done: ["giant_dwarf"], attributes: { "quest.giant_dwarf.company": 3, "quest.forgettable_tale.item-request": request, "quest.forgettable_tale.item-request-at": Date.now() } });
    f.player.getInventory().add(new h.core.Item(request, 1), false); // so that he keeps asking for it
    let head = null, words = null;
    const sender = f.player.getPacketSender();
    for (const [name, read] of Object.entries({ sendInterfaceAnimation: (widget, id) => { head = id; }, sendString: (text, widget) => { if (widget === ((217 << 16) | 6) || widget === ((231 << 16) | 6)) words = text; } })) {
      const real = sender[name].bind(sender);
      sender[name] = (...args) => { read(...args); return real(...args); };
    }
    const found = lines.map((step) => TALKERS[step.speaker]).find(Boolean) ?? 2227, talker = found === 5999 ? director : found;
    const start = { player: f.player, npcId: talker, variant: { page: PAGE, variant }, exact: true, select: () => lines, handled: false };
    h.PM.emitCustomEvent("npc-dialogue:start", start);
    assert.ok(start.handled, variant);
    for (const step of lines) {
      const text = words.replaceAll("<br>", " ").replace(/\s+/g, " ").trim().replaceAll(f.player.getDisplayName(), "[player name]");
      seen.push([typeof step.player === "string" ? "player" : step.speaker, text, head, variant]);
      await h.continueLine(f);
    }
  }
  return seen;
}

test("every recorded line has its recorded words and head, and no other line has a head of ours", async (t) => {
  const seen = await shownOf(t, h.core.ItemIdentifiers.WHITE_APRON);
  const wrong = [];
  for (const [speaker, lines] of Object.entries(RECORDED)) for (const [head, words, at] of lines) {
    const shown = seen.filter(([who, text]) => who === speaker && text === words);
    if (!shown.length || shown.some(([, , id]) => id !== head)) wrong.push([speaker, words, head, shown, at]);
  }
  assert.deepEqual(wrong, []);
  const known = new Set(Object.entries(RECORDED).flatMap(([speaker, lines]) => lines.map(([, words]) => `${speaker}|${words}`)));
  const greeting = "exploring-the-closed-tunnel-before-entering-the-tunnel-talking-to-the-company-director";
  const others = seen.filter(([who, text, head, variant]) => !known.has(`${who}|${text}`) && head !== DEFAULT && SHARED[who]?.[text] !== head && !(variant === greeting && who.endsWith("Director")));
  assert.deepEqual(others, []);
  assert.ok(Object.values(RECORDED).flat().length > 170);
});

test("the player answers for the broken glass as recorded (3038ef54 t1768)", async (t) => {
  const seen = await shownOf(t, h.core.ItemIdentifiers.BROKEN_GLASS_2);
  assert.ok(seen.some(([who, text, head]) => who === "player" && text === "Sure, let me just get that from the bank!" && head === 567));
});

test("a director none of the recordings has keeps the default head", async (t) => {
  const N = h.core.NpcIdentifiers;
  for (const [director, own] of [[N.YELLOW_FORTUNE_DIRECTOR_2, true], [N.PURPLE_PEWTER_DIRECTOR_3, false], [N.GREEN_GEMSTONE_DIRECTOR_2, false], [N.WHITE_CHISEL_DIRECTOR_2, false],
    [N.SILVER_COG_DIRECTOR_2, false], [N.BROWN_ENGINE_DIRECTOR_2, false]]) {
    const said = (await shownOf(t, h.core.ItemIdentifiers.WHITE_APRON, director)).filter(([who, , , variant]) => who.endsWith(" Director") && /company-director/.test(variant));
    assert.ok(said.length > 3, String(director));
    assert.equal(said.some(([, , head]) => head !== DEFAULT), own, JSON.stringify(said));
  }
});
