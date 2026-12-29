"use strict";

/**
 * Royal Trouble: Read on the burnt diary opens book 392, "Armod's Burnt Diary", laid out as Leagues V recording
 * 227/910508 t6353-6360 pages through all five spreads (to a Brand partner; capture 91 t21560 has the same first spread).
 * The words are the Wiki's Transcript:Burnt diary.
 */
const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");

const BURNT_DIARY_5 = 7965;
const BOOK = 392;

h.key = "royal_trouble";
const fires = [[2555, 10295], [2534, 10281], [2555, 10279], [2548, 10261], [2573, 10246]];
before(() => h.setup([[2575, 10247], ...fires, [2585, 10259]], { definitions: true }));
after(() => h.teardown());

const COVER = ["Property of Armod", "Brundtson", "", "<col=800000>Read at your peril!<col=000000>", "",
  "If you steal this book, my", "dad will beat you up!", "", "", "", "", "", "", "", ""];
const FIRST_ENTRY = ["Year 3 of trials, day 20", "", "We're doing really badly at", "the trials. Beigarth broke his",
  "lyre for the fifth time, Hild", "got lost in the maze again,", "and Reinn and Signy were", "both sick all over Manni.",
  "When are we going to finish", "these trials and become", "adults? My father keeps", "telling me to improve, saying",
  "that I should try harder to", "become a proper Fremennik", "adult."];

/** The text the book's last opening sent to each component. */
function bookStrings(f, from) {
  const strings = new Map();
  for (const call of f.calls.slice(from)) {
    if (call.name === "sendString" && call.args[1] >> 16 === BOOK) strings.set(call.args[1] & 0xffff, call.args[0]);
  }
  return strings;
}

test("Read on the burnt diary opens the diary book with live's first spread, not chat boxes", async (t) => {
  const f = h.actor(t, { stage: 20, at: [2575, 10247, 0], items: [BURNT_DIARY_5] });
  const from = f.calls.length;
  const slot = f.player.getInventory().getSlotForItemId(BURNT_DIARY_5);
  await h.dispatch(f, { type: "inventory_action", itemId: BURNT_DIARY_5, slot, widgetId: 149 << 16, option: "Read" });
  assert.equal(h.shown(f), null, "no chat box");
  const strings = bookStrings(f, from);
  assert.equal(strings.get(6), "Armod's Burnt Diary");
  assert.deepEqual([strings.get(9), strings.get(10)], ["1", "2"]);
  assert.deepEqual(Array.from({ length: 15 }, (_, line) => strings.get(44 + line)), COVER);
  assert.deepEqual(Array.from({ length: 15 }, (_, line) => strings.get(60 + line)), FIRST_ENTRY);
});

/** Reads the diary and turns through all five spreads: pages 1 to 10, 15 lines each. */
async function readAllPages(f) {
  let from = f.calls.length;
  const slot = f.player.getInventory().getSlotForItemId(BURNT_DIARY_5);
  await h.dispatch(f, { type: "inventory_action", itemId: BURNT_DIARY_5, slot, widgetId: 149 << 16, option: "Read" });
  const pages = [];
  for (let spread = 0; spread < 5; spread++) {
    if (spread) {
      from = f.calls.length;
      await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (BOOK << 16) | 77, childIndex: -1 }]);
      h.tick(f);
    }
    const strings = bookStrings(f, from);
    assert.deepEqual([strings.get(9), strings.get(10)], [String(2 * spread + 1), String(2 * spread + 2)]);
    for (const first of [44, 60]) pages.push(Array.from({ length: 15 }, (_, line) => strings.get(first + line)));
  }
  return pages;
}

/** Recording 227/910508's page starts: page 3 opens on the blank line before day 144; days 89, 95 (the second) and 98 start pages. */
function assertLivePageStarts(pages) {
  assert.deepEqual(pages[2].slice(0, 2), ["", "Year 4 of trials, day 144"], "page 3");
  assert.equal(pages[3][0], "Year 5 of trials, day 78", "page 4");
  assert.equal(pages[4][0], "Year 5 of trials, day 89", "page 5");
  assert.deepEqual([pages[6][0], pages[6][2]], ["Year 5 of trials, day 95", "Beigarth's plan is great! Now"], "page 7");
  assert.equal(pages[7][0], "Year 5 of trials, day 98", "page 8");
  assert.equal(pages[8][0], "goods back, but there are", "page 9");
  assert.deepEqual(pages[8].slice(11), ["keep warm.", "", "Someone, please help us...", ""], "page 9 ends with the plea");
  assert.deepEqual(pages[9], Array(15).fill(""), "page 10 is empty");
}

test("the diary's pages start where recording 227/910508's do", async (t) => {
  const f = h.actor(t, { stage: 20, at: [2575, 10247, 0], items: [BURNT_DIARY_5] });
  const pages = await readAllPages(f);
  assertLivePageStarts(pages);
  // Not married to Brand: "marry the daughter of the king!" takes two lines, so the last sentence wraps before "daughter.".
  assert.deepEqual(pages[5].slice(0, 8), ["an adventurer had recently", "made peace, by promising to", "marry the daughter of the",
    "king! Why does this always", "happen to us? If we'd just", "been a little earlier, I could", "have married the king's",
    "daughter."], "day 93 ends with the king's daughter");
});

test("married to Brand, day 93 reads the son of the king but still the king's daughter, page for page as live", async (t) => {
  const f = h.actor(t, { stage: 20, at: [2575, 10247, 0], items: [BURNT_DIARY_5],
    attributes: { "throne-of-miscellania:partner": 1, "throne-of-miscellania:married": true } });
  const pages = await readAllPages(f);
  assertLivePageStarts(pages);
  // 227/910508 t6356: 392:54 "Year 5 of trials, day 93", 56-58 with no blank between the two paragraphs, 62 and 66.
  assert.deepEqual(pages[4], ["Year 5 of trials, day 89", "", "Signy said she heard about", "two island kingdoms that had",
    "been at war for hundreds of", "years. If we go there and", "make peace, will my father", "finally agree that we're true",
    "Fremennik adults?", "", "Year 5 of trials, day 93", "", "Life's not fair!", "We got to the island",
    "kingdoms and they said that"]);
  assert.deepEqual(pages[5], ["an adventurer had recently", "made peace, by promising to", "marry the son of the king!",
    "Why does this always happen", "to us? If we'd just been a", "little earlier, I could have", "married the king's daughter.",
    "", "Year 5 of trials, day 95", "", "Beigarth says that just", "because they're at peace now",
    "doesn't mean they always will", "be. He says he has a plan.", ""]);
});


test("one Read marks all collected diary chapters together and repeated Read keeps them read", async (t) => {
  const f = h.actor(t, { stage: 20, at: [2575, 10247, 0], items: [BURNT_DIARY_5],
    attributes: { "royal-trouble:chapters": 5 } });
  const slot = f.player.getInventory().getSlotForItemId(BURNT_DIARY_5);
  const from = f.calls.length;
  await h.dispatch(f, { type: "inventory_action", itemId: BURNT_DIARY_5, slot, widgetId: 149 << 16, option: "Read" });
  assert.equal(f.player.getAttribute("royal-trouble:diary-chapters"), 31);
  const flags = f.calls.slice(from).filter(c => c.name === "sendVarbit" && c.args[0] >= 2149 && c.args[0] <= 2153);
  assert.deepEqual(flags.map(c => c.args), [2149, 2150, 2151, 2152, 2153].map(id => [id, 1]));
  assert.equal(new Set(flags.map(c => c.tick)).size, 1, "all five flags on the same Read");
  await f.connection.dispatch([{ type: "interface_close" }]);
  h.tick(f);
  await h.dispatch(f, { type: "inventory_action", itemId: BURNT_DIARY_5, slot, widgetId: 149 << 16, option: "Read" });
  assert.equal(f.player.getAttribute("royal-trouble:diary-chapters"), 31);
});

const MISC = "royal-trouble:royal-misc";
async function read(f, itemId) {
  const slot = f.player.getInventory().getSlotForItemId(itemId);
  assert.ok(slot >= 0);
  await h.dispatch(f, { type: "inventory_action", itemId, slot, widgetId: 149 << 16, option: "Read" });
  await h.dispatch(f, { type: "interface_close" });
}

test("the crevice scene follows a Read of the completed diary", async (t) => {
  const f = h.actor(t, { stage: 20, at: [2554, 10295, 0], attributes: { [MISC]: 90 } });
  const { player } = f;
  player.getSkillManager().setMaxLevels(h.core.Skill.AGILITY, 99).setCurrentLevels(h.core.Skill.AGILITY, 99);
  for (const [i, [x, y]] of fires.entries()) {
    player.setLocation(new h.core.Location(x - 1, y, 0));
    await h.clickObject(f, 15206 + i, [x, y]);
    assert.equal(player.getAttribute("royal-trouble:chapters"), i + 1);
    await h.dispatch(f, { type: "interface_close" });
    if (i === 0) await read(f, 7961);
  }
  assert.equal(player.getAttribute("royal-trouble:diary-chapters"), 1);
  assert.equal(player.getAttribute(MISC), 90);
  player.setLocation(new h.core.Location(2585, 10259, 0));
  await h.clickObject(f, 15194, [2585, 10260]);
  assert.equal(Boolean(player.getAttribute("royal-trouble:kids-cutscene")), false);
  await read(f, BURNT_DIARY_5);
  assert.equal(player.getAttribute(MISC), 100);
  assert.equal(player.getAttribute("royal-trouble:diary-chapters"), 31);
  await h.clickObject(f, 15194, [2585, 10260]);
  assert.equal(player.getAttribute("royal-trouble:kids-cutscene"), 1);
});

test("the edition and collected chapters must both be complete for diary progress", async (t) => {
  for (const [itemId, chapters] of [[7961, 5], [BURNT_DIARY_5, 4]]) {
    const f = h.actor(t, { stage: 20, at: [2575, 10247, 0], items: [itemId],
      attributes: { [MISC]: 90, "royal-trouble:chapters": chapters } });
    await read(f, itemId);
    assert.equal(f.player.getAttribute(MISC), 90);
  }
});
