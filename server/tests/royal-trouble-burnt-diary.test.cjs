"use strict";

/**
 * Royal Trouble: Read on the burnt diary opens book 392, "Armod's Burnt Diary", with the first spread laid out as capture 91
 * t21560 sends it (a Leagues V world; the words are the Wiki's Transcript:Burnt diary), the entries flowing on over five
 * spreads, as the Wiki's gallery has (pages 1-2 to 9-10).
 */
const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");

const BURNT_DIARY_5 = 7965;
const BOOK = 392;

h.key = "royal_trouble";
before(() => h.setup([[2575, 10247]], { definitions: true }));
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

test("the entries flow on to a fifth spread, which ends with the plea", async (t) => {
  const f = h.actor(t, { stage: 20, at: [2575, 10247, 0], items: [BURNT_DIARY_5] });
  const slot = f.player.getInventory().getSlotForItemId(BURNT_DIARY_5);
  await h.dispatch(f, { type: "inventory_action", itemId: BURNT_DIARY_5, slot, widgetId: 149 << 16, option: "Read" });
  let from = f.calls.length;
  for (let spread = 1; spread < 5; spread++) {
    from = f.calls.length;
    await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (BOOK << 16) | 77, childIndex: -1 }]);
    h.tick(f);
  }
  const last = bookStrings(f, from);
  assert.deepEqual([last.get(9), last.get(10)], ["9", "10"]);
  assert.deepEqual([44, 45, 46, 47].map((id) => last.get(id)), ["keep warm.", "", "Someone, please help us...", ""]);
  assert.equal(last.get(60), "", "the last page is the plea's");
});
