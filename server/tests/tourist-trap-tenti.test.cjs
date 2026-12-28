// Run after `yarn build`: node --test tests/tourist-trap-tenti.test.cjs
//
// The Tourist Trap from the cave guard's wish to the plans (rsprox.com c4d5249a, rev 243, ticks 15378-15434, 15676-15734,
// 15832-15838, 15842-15903 and 15907-15918), over real packets with every plugin loaded.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, enter, has, until, play, clickLoc } = require("./tourist-trap-harness.cjs");
before(setup);
after(h.teardown);

const CAVE_GUARD = 4663, AL_SHABIM = 4637, SIAD = 15049;
const AT_CAVE = [3279, 9415, 0], CAVE_GUARD_TILE = [3279, 9416, 0], AT_SHABIM = [3172, 3026, 0], OFFICE = [3291, 3031, 1];
const BOOKCASE = 2678, BOOKCASE_TILE = [3284, 3032], CHEST = 2677, CHEST_TILE = [3292, 3033], SAILING_BOOK = 9904;
const item = (name) => h.core.ItemIdentifiers[name];
const box = (line) => [line.item ?? line.who, line.text];

async function talk(t, id, at, options, picks, stop) {
  const f = enter(t, { at, ...options });
  // Only the guards who stand by the cave ask for a pineapple.
  await h.talk(f, h.spawn(f, id, id === CAVE_GUARD ? CAVE_GUARD_TILE : [at[0] + 1, at[1], at[2]]));
  return [f, await play(f, picks, stop)];
}

test("the cave guard: his winks in boxes, and stage 10 on continuing past what he means", async (t) => {
  const [, lines] = await talk(t, CAVE_GUARD, AT_CAVE, { stage: 9, robes: true },
    ["I'd like to mine in a different area.", "Yes sir, you're quite right sir.", "Yes sir, we understand each other perfectly."]);
  const wink = lines.findIndex((line) => line.text === "The guard winks at you.");
  assert.equal(lines[wink].who, "StatementDialogue");
  assert.deepEqual([lines[wink + 1].text, lines[wink + 1].stage, lines[wink + 2].stage], ["I'm sure you get my meaning...", 9, 10]);
  assert.deepEqual(box(lines.at(-1)), ["StatementDialogue", "The guard moves back to his post and winks at you knowingly."]);
});

const DEAL = ["I am looking for a pineapple.", "Yes, I'm interested."];
test("Al Shabim speaks of the key before its box, which brings the key and stage 11", async (t) => {
  const [f, lines] = await talk(t, AL_SHABIM, AT_SHABIM, { stage: 10 }, DEAL);
  const at = lines.findIndex((line) => line.text === "That's great Effendi!");
  assert.deepEqual(lines.slice(at).map((line) => [...box(line), line.stage]), [
    ["Al Shabim", "That's great Effendi!", 10],
    ["Al Shabim", "Here is a copy of the key that should give you access to the chest.", 10],
    [item("BEDABIN_KEY"), "Al Shabim gives you a key.", 11],
    ["Al Shabim", "Bring us back the plans inside the chest, they should be sealed. All haste to you Effendi!", 11],
  ]);
  assert.equal(has(f, "BEDABIN_KEY"), 1);
});

test("Al Shabim keeps the key, and stage 10, while there is no room for it", async (t) => {
  const [f] = await talk(t, AL_SHABIM, AT_SHABIM, { stage: 10, items: Array(28).fill("SPADE") }, DEAL);
  assert.deepEqual([h.stage(f), has(f, "BEDABIN_KEY")], [10, 0]);
});

const SAILING = ["I wanted to have a chat?", "You seem to have a lot of books!", "So, you're interested in sailing?", "I could tell by the cut of your jib."];
async function inOffice(t, options = {}) {
  const f = enter(t, { stage: 11, items: ["BEDABIN_KEY"], at: OFFICE, robes: true, ...options });
  return f;
}

test("the office: the sailing book, the ramble and the plans, each in its box; stage 12 with the plans", async (t) => {
  const f = await inOffice(t);
  await clickLoc(f, BOOKCASE, BOOKCASE_TILE, 2);
  const [books] = await play(f);
  assert.deepEqual(box(books), [SAILING_BOOK, "You notice several books on the subject of sailing."]);
  f.player.moveTo(new h.core.Location(...OFFICE));
  h.tick(f);
  await h.talk(f, h.spawn(f, SIAD, [3292, 3031, 1]));
  const lines = await play(f, SAILING);
  assert.equal(lines[0].text, "What are you doing in here?");
  assert.deepEqual(lines.filter((line) => line.who === "StatementDialogue").map(({ text }) => text.replace(/<[^>]*>/g, "")), [
    "The captain's interest seems to perk up.",
    "-- The Captain looks flattered. --",
    "The captain starts rambling on about his days as a salty sea dog. He looks quite distracted...",
  ]);
  assert.equal(f.messages.some(({ text }) => String(text).startsWith("The captain looks up")), false);
  await clickLoc(f, CHEST, CHEST_TILE);
  until(f, () => h.shown(f), 15);
  assert.deepEqual([h.stage(f), has(f, "TECHNICAL_PLANS")], [11, 0]);
  const [plans] = await play(f);
  assert.deepEqual(box(plans), [item("TECHNICAL_PLANS"), "While the Captain's distracted, you quickly unlock the chest with the Bedabins' copy of the key. You take out the plans."]);
  assert.deepEqual([h.stage(f), has(f, "TECHNICAL_PLANS")], [12, 1]);
});

const FULL = "Not enough space in your inventory.";
const told = (f) => f.messages.filter(({ text }) => String(text) === FULL).length;

test("the chest with a full pack: told so once, with no box that says the plans are out", async (t) => {
  const f = await inOffice(t, { items: ["BEDABIN_KEY", ...Array(27).fill("SPADE")], attributes: { "the-tourist-trap:distracted-siad": true } });
  await clickLoc(f, CHEST, CHEST_TILE);
  h.ticks(f, 15);
  assert.equal(h.shown(f), null);
  assert.deepEqual([h.stage(f), has(f, "TECHNICAL_PLANS"), told(f)], [11, 0, 1]);
  f.player.getInventory().deleteNumber(item("SPADE"), 1);
  await clickLoc(f, CHEST, CHEST_TILE);
  until(f, () => h.shown(f), 15);
  await play(f);
  assert.deepEqual([h.stage(f), has(f, "TECHNICAL_PLANS")], [12, 1]);
});

test("the chest with a pack that fills while its box is open: told so once, and nothing taken", async (t) => {
  const f = await inOffice(t, { attributes: { "the-tourist-trap:distracted-siad": true } });
  await clickLoc(f, CHEST, CHEST_TILE);
  until(f, () => h.shown(f), 15);
  f.player.getInventory().adds(item("SPADE"), 27);
  await play(f);
  assert.deepEqual([h.stage(f), has(f, "TECHNICAL_PLANS"), told(f)], [11, 0, 1]);
});

test("Al Shabim's other key: given once there is room, and not said to be given before", async (t) => {
  const GIVEN = "Al Shabim gives you another key.";
  const said = (f, lines) => lines.some(({ text }) => text === GIVEN) || f.messages.some(({ text }) => String(text) === GIVEN);
  const [full, lines] = await talk(t, AL_SHABIM, AT_SHABIM, { stage: 11, items: Array(28).fill("SPADE") }, ["I've lost the key!"]);
  assert.deepEqual([has(full, "BEDABIN_KEY"), said(full, lines), told(full)], [0, false, 1]);
  const [f, spoken] = await talk(t, AL_SHABIM, AT_SHABIM, { stage: 11 }, ["I've lost the key!"]);
  assert.deepEqual([has(f, "BEDABIN_KEY"), said(f, spoken)], [1, true]);
});

test("the chest gives nothing when the key is dropped with its box open", async (t) => {
  const f = await inOffice(t, { attributes: { "the-tourist-trap:distracted-siad": true } });
  await clickLoc(f, CHEST, CHEST_TILE);
  until(f, () => h.shown(f), 15);
  f.player.getInventory().deleteNumber(item("BEDABIN_KEY"), 1);
  await play(f);
  assert.deepEqual([h.stage(f), has(f, "TECHNICAL_PLANS")], [11, 0]);
});
