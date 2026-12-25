// Horror from the Deep: Jossik and the casket. His Rewards option before it is handed in is rsprox.com
// c3e724855b63454b9477ec92b5ecc275 ticks 6310-6328 (revision 241); where the casket may be is the Wiki's (Jossik's
// transcript, Rusty casket).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const H = require("./horror-from-the-deep-harness.cjs");
const { h, enter, play, npcFor, has, flags, fill, NPC, FLAG } = H;

before(H.setup);
after(() => h.teardown());

const TALK = 1, REWARDS = 4, BOOK = "DAMAGED_BOOK_2";
async function jossik(t, { option = TALK, items = [], prepare = () => {}, picks = ["Zamorak", "Zamorak"], attributes = {} } = {}, stop) {
  const f = enter(t, { stage: 10, items, at: H.UPSTAIRS, attributes });
  prepare(f);
  await h.talk(f, npcFor(f, NPC.JOSSIK), option);
  return [f, await play(f, picks, stop)];
}
const texts = (lines) => lines.map(({ text }) => text);
const casket = (f) => new h.core.Item(H.idOf("RUSTY_CASKET"), 1);

test("Rewards, before the casket is handed in, asks for it as recorded", async (t) => {
  const [f, lines] = await jossik(t, { option: REWARDS, items: ["RUSTY_CASKET"] });
  assert.deepEqual(texts(lines), ["Ah yes, I wanted to talk to you about the casket you found on that monster's corpse...",
    "I have it here. You said you might be able to tell me something about it...", "I can indeed! Here, let me have a closer look... Yes! There is something written on it!",
    "It is very faint, however... Can you read it?", "Saradomin|Zamorak|Guthix", "I think it says... Zamorak...",
    "Are you sure? I mean, are you REALLY sure? Maybe you'd better look again...", "Saradomin|Zamorak|Guthix|I wish it were one of the other gods.",
    "Nope, it definitely says Zamorak.", "I think you're right! Hand it here, and let's see what's inside!",
    "Wow! It's an Unholy Book of Zamorak! I thought these things had all vanished! Well, it's all yours, I hope you appreciate it."]);
  assert.deepEqual([has(f, "RUSTY_CASKET"), has(f, BOOK), flags(f) & FLAG.BOOK], [0, 1, FLAG.BOOK]);
});

test("Rewards afterwards opens the prayerbooks", async (t) => {
  const f = enter(t, { stage: 10, flags: FLAG.BOOK, at: H.UPSTAIRS });
  await h.talk(f, npcFor(f, NPC.JOSSIK), REWARDS);
  h.ticks(f, 3);
  assert.equal(f.player.getInterfaceId(), 302);
});

for (const option of [TALK, REWARDS]) {
  test(`a casket in the bank has to be fetched (option ${option})`, async (t) => {
    const [f, lines] = await jossik(t, { option, prepare: (one) => one.player.getBank(0).add(casket(one), false) });
    assert.deepEqual(texts(lines).slice(-2), ["I have it stored safely.", "Well, bring it here and let's take a look at it!"]);
    assert.deepEqual([has(f, BOOK), flags(f)], [0, 0]);
  });
}

test("a dropped or lost casket he has picked up himself", async (t) => {
  for (const prepare of [() => {}, (f) => h.core.ItemOnGroundManager.registers(f.player, casket(f))]) {
    const [f, lines] = await jossik(t, { prepare, picks: ["Zamorak"] });
    assert.ok(texts(lines).includes("Why, of course you did! You dropped it and I picked it up! I have it right here!"));
    assert.deepEqual([has(f, BOOK), flags(f)], [1, FLAG.BOOK]);
  }
});

const STORED = ["I have it stored safely.", "Well, bring it here and let's take a look at it!"];

test("a casket in a grave, at Death's Office or with a retrieval service is not lost either", async (t) => {
  const api = h.PM.createApi("hftd-casket-test");
  let place = null;
  const id = H.idOf("RUSTY_CASKET");
  api.onCustomEvent("gravestones:state", (request) => {
    if (place === "grave") request.grave = { items: [{ id, amount: 1 }] };
    if (place === "office") request.office.push({ id, amount: 1 });
  });
  api.onCustomEvent("item-retrieval:items", (request) => { if (place === "retrieval") request.items.push({ itemId: id, amount: 1 }); });
  try {
    for (place of ["grave", "office", "retrieval"]) for (const option of [TALK, REWARDS]) {
      const [f, lines] = await jossik(t, { option });
      assert.deepEqual(texts(lines).slice(-2), STORED, `${place}, option ${option}`);
      assert.deepEqual([has(f, BOOK), flags(f)], [0, 0], place);
    }
  } finally { place = null; }
});

test("a casket banked while he talks gives no book, and can be brought back", async (t) => {
  for (const option of [TALK, REWARDS]) for (const from of ["Are you sure?", "I think you're right!"]) {
    const picks = ["Zamorak", "Zamorak"];
    const [f, first] = await jossik(t, { option, items: ["RUSTY_CASKET"], picks }, ({ text }) => text.startsWith(from));
    assert.ok(texts(first).at(-1).startsWith(from));
    f.player.getInventory().deleteNumber(H.idOf("RUSTY_CASKET"), 1);
    f.player.getBank(0).add(casket(f), false);
    const lines = await play(f, from === "Are you sure?" ? ["Zamorak"] : []);
    assert.deepEqual(texts(lines).slice(-2), STORED);
    assert.deepEqual([has(f, BOOK), flags(f), f.player.getBank(0).getAmount(H.idOf("RUSTY_CASKET"))], [0, 0, 1]);
    f.player.getBank(0).deleteNumber(H.idOf("RUSTY_CASKET"), 1);
    f.player.getInventory().add(casket(f), false);
    await h.talk(f, npcFor(f, NPC.JOSSIK));
    await play(f, picks);
    assert.deepEqual([has(f, BOOK), has(f, "RUSTY_CASKET"), flags(f)], [1, 0, FLAG.BOOK]);
  }
});

test("a full pack: the casket makes room for the book; without the casket he waits, also when it fills up in the talk", async (t) => {
  let [f, lines] = await jossik(t, { items: ["RUSTY_CASKET"], prepare: fill });
  assert.deepEqual([has(f, "RUSTY_CASKET"), has(f, BOOK)], [0, 1]);
  [f, lines] = await jossik(t, { prepare: fill });
  assert.match(texts(lines).at(-1), /^Why, of course you did! You dropped it and I picked it up! Now, free up/);
  assert.equal(flags(f), 0);
  [f] = await jossik(t, { picks: ["Zamorak"] }, ({ text }) => text.startsWith("Nope,"));
  fill(f);
  lines = await play(f);
  assert.ok(!texts(lines).some((text) => text.startsWith("Wow!")));
  assert.deepEqual([has(f, BOOK), flags(f)], [0, 0], "and it can be asked for again");
});

test("a dropped casket can't be taken back (Wiki)", async (t) => {
  const f = enter(t, { stage: 10, at: H.UPSTAIRS });
  h.core.ItemOnGroundManager.registers(f.player, casket(f));
  h.tick(f);
  const [x, y] = H.where(f);
  await f.connection.dispatch([{ type: "ground_item_action", itemId: H.idOf("RUSTY_CASKET"), x, y, option: "Take" }]);
  h.ticks(f, 3);
  assert.deepEqual([has(f, "RUSTY_CASKET"), H.said(f).includes("It is too old and fragile to pick up.")], [0, true]);
});
