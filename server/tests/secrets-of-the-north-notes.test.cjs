// Run after `yarn build`: node --test tests/secrets-of-the-north-notes.test.cjs
//
// The Ghorrock Dungeon notes must give the clues for its locks. Read each note with every plugin loaded.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const AT = [2902, 10337, 0];
const DUNGEON = 72;
const ITEM = {
  TULLIA_LETTER: 27596,
  ANCIENT_MAP: 27597,
  STRANGE_CIPHER: 27598,
  STRANGE_LIST: 27599,
  DUKE_NOTE: 27600,
  NUMBERS_NOTE: 27601,
  SETTLEMENTS_NOTE: 27602,
};
const SETTLEMENTS = ["Senntisten", "Paddewwa", "Carrallanger", "Dareeyak", "Lassar"];
const MAP_NAMES = [...SETTLEMENTS, "Kharyrll", "Kharid-et"];

before(async () => {
  h.key = "secrets_of_the_north";
  await h.setup([AT], { definitions: true });
});
after(h.teardown);

async function read(t, itemId) {
  const f = h.actor(t, { at: AT, stage: DUNGEON, items: [itemId] });
  const slot = f.player.getInventory().getSlotForItemId(itemId);
  await h.dispatch(f, { type: "inventory_action", itemId, slot, widgetId: 149 << 16, option: "Read" });
  return f.messages.map(({ text }) => String(text));
}

function mapPositions(lines) {
  const positions = {};
  lines.forEach((line, row) => {
    for (const name of MAP_NAMES) {
      const column = line.indexOf(name);
      if (column >= 0) positions[name] = { column, row };
    }
  });
  return positions;
}

function step(from, to) {
  if (!from || !to) return null;
  if (to.column < from.column) return "left";
  if (to.column > from.column) return "right";
  if (to.row < from.row) return "up";
  if (to.row > from.row) return "down";
  return null;
}

test("the letter and map give the direction gate's left, up, left, down", async (t) => {
  const letter = await read(t, ITEM.TULLIA_LETTER);
  const map = await read(t, ITEM.ANCIENT_MAP);
  const positions = mapPositions(map);
  assert.ok(SETTLEMENTS.every((name) => positions[name]), JSON.stringify(map));
  const directions = SETTLEMENTS.slice(1).map((name, index) => step(positions[SETTLEMENTS[index]], positions[name]));
  assert.deepEqual(directions, ["left", "up", "left", "down"]);
  assert.ok(letter.some((line) => SETTLEMENTS.every((name) => line.includes(name))), JSON.stringify(letter));
});

test("the Duke note, cipher and list spell BLOOD for the central gate", async (t) => {
  const duke = await read(t, ITEM.DUKE_NOTE);
  const list = await read(t, ITEM.STRANGE_LIST);
  const cipher = await read(t, ITEM.STRANGE_CIPHER);
  const symbolLetter = new Map();
  for (const line of cipher) {
    for (const [, symbol, letter] of line.matchAll(/(\S)\s*=\s*([A-Z])\b/g)) symbolLetter.set(symbol, letter);
  }
  const nameSymbol = new Map();
  for (const line of list) {
    const match = /^([A-Z]+)\s+(\S)$/.exec(line);
    if (match) nameSymbol.set(match[1], match[2]);
  }
  const patterns = duke.map((line) => line.replace(/ /g, "")).filter((line) => /^[A-Z_]+$/.test(line) && line.includes("_"));
  assert.ok(patterns.length > 0, JSON.stringify(duke));
  const missing = [], decoded = [];
  for (const pattern of patterns) {
    const name = [...nameSymbol.keys()].find((candidate) => candidate.length === pattern.length
      && [...pattern].every((letter, index) => letter === "_" || letter === candidate[index]));
    assert.ok(name, pattern);
    const blank = [...pattern].findIndex((letter) => letter === "_");
    missing.push(name[blank]);
    decoded.push(symbolLetter.get(nameSymbol.get(name)));
  }
  assert.equal(missing.join(""), "BLOOD");
  assert.equal(decoded.join(""), "BLOOD");
});

test("the numbers and marked notes give the brazier order NW, SE, NE, SW", async (t) => {
  const numbers = await read(t, ITEM.NUMBERS_NOTE);
  const notes = [...await read(t, ITEM.STRANGE_CIPHER), ...await read(t, ITEM.ANCIENT_MAP),
    ...await read(t, ITEM.STRANGE_LIST), ...numbers];
  const byNumber = {};
  for (const line of notes) {
    for (const [, number, direction] of line.matchAll(/([1-4]):\s*(NE|NW|SE|SW)\b/g)) byNumber[number] = direction;
  }
  const order = /(\d{4})/.exec(numbers.join(" "))?.[1];
  assert.equal(order, "3241");
  assert.deepEqual([...order].map((number) => byNumber[number]), ["NW", "SE", "NE", "SW"]);
});

test("the settlements note gives the north chest's 7402 passcode", async (t) => {
  const text = (await read(t, ITEM.SETTLEMENTS_NOTE)).join("\n");
  assert.match(text, /Kharid-et - Kharyrll - Senntisten/);
  assert.match(text, /7\D+4\D+0\D+2/);
});
