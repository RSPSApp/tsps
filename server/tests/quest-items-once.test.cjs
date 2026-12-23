// Run after `yarn build`: node --test tests/quest-items-once.test.cjs
// Quest items given again when they are lost: A Tail of Two Cats' recipe, from Unferth's bookcase to someone with none
// anywhere, and Eadgar's replacement fake man, for someone not carrying one. Real Player, packets, plugins, cache and
// map through the quest harness.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const BOOKCASE = [2917, 3559];
let I;

before(async () => {
  await h.setup([[2924, 3565], [2891, 3676]]);
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

const count = (f, id) => f.player.getInventory().getAmount(id);
/** The places a recipe can still be the player's; each puts it there and returns how to take it away. */
const ELSEWHERE = {
  "in the bank": (f, id) => {
    f.player.getBank(0).add(new h.core.Item(id, 1), false);
    return () => f.player.getBank(0).deleteNumber(id, 1);
  },
  "worn": (f, id) => {
    f.player.getEquipment().setItem(h.core.Equipment.AMULET_SLOT, new h.core.Item(id, 1));
    return () => f.player.getEquipment().setItem(h.core.Equipment.AMULET_SLOT, new h.core.Item(-1, 0));
  },
  "in the grave": (f, id) => {
    f.player.setAttribute("gravestones:grave", { x: 3222, y: 3218, z: 0, items: [{ id, amount: 1 }] });
    return () => f.player.setAttribute("gravestones:grave", null);
  },
  "at Death's Office": (f, id) => {
    f.player.setAttribute("gravestones:office", [null, { id, amount: 1 }]);
    return () => f.player.setAttribute("gravestones:office", null);
  },
  "kept by a retrieval service": (f, id) => {
    let kept = true;
    h.PM.createApi("QuestItemsOnceRetrieval").onCustomEvent("item-retrieval:items", ({ player, items }) => {
      if (kept && player === f.player) items.push({ itemId: id, amount: 1 });
    });
    return () => { kept = false; };
  },
  "on the ground": (f, id) => {
    const ground = h.PM.createApi("QuestItemsOnceGround").getItemOnGroundManager();
    ground.registerLocation(f.player, new h.core.Item(id, 1), new h.core.Location(3222, 3218, 0));
    return () => ground.ownedBy(f.player.getUsername()).filter((g) => g.getItem().getId() === id).forEach((g) => ground.deregister(g));
  },
};

// ---- A Tail of Two Cats: the recipe on Unferth's bookcase

const FOUND = "You have found a recipe.";
const NOTHING = "<col=000080>Found nothing <col=000000>You find nothing of interest.";
const NO_SPACE = "<col=000080>No space <col=000000>You have found a recipe but do not have the space in your inventory for it.";

/**
 * One search, every box continued `continues` times in its tick. Returns all it said: boxes ("kind: text"), then chat lines but for the
 * boxes' own copies there. */
async function searchBookcase(f, continues = 1) {
  const boxes = f.said.length, chat = f.messages.length;
  await h.dispatch(f, { type: "object_option", id: 9443, x: BOOKCASE[0], y: BOOKCASE[1], clickType: 1 });
  for (let i = 0; i < 12 && !h.shown(f); i++) h.tick(f);
  while (h.shown(f)) {
    const group = f.player.getPacketSender().getChatboxGroupId();
    const packet = { type: "dialogue_continue", widgetId: (group << 16) | (group === 229 ? 4 : 0), childIndex: -1 };
    await f.connection.dispatch(Array(continues).fill(packet));
    h.tick(f);
  }
  h.ticks(f, 2);
  return [
    ...f.said.slice(boxes).map((box) => `${box.who}: ${box.text}`),
    ...f.messages.slice(chat).filter((message) => message.type !== h.core.ChatType.MESBOX).map((message) => message.text).filter((text) => /found a recipe|nothing/i.test(text)),
  ];
}
const cats = (t) => {
  h.key = "a_tail_of_two_cats";
  const f = h.actor(t, { stage: 10, at: [2917, 3560] });
  h.ticks(f, 2);
  return f;
};
const fill = (f) => {
  while (!f.player.getInventory().isFull()) f.player.getInventory().add(new h.core.Item(I.SPADE, 1), false);
};

test("a search finds the recipe in an item box and nothing else, and the next one finds nothing (rsprox 233/03252)", async (t) => {
  const f = cats(t);
  assert.deepEqual(await searchBookcase(f), [`ItemStatementDialogue: ${FOUND}`]);
  assert.equal(count(f, I.RECIPE), 1);
  assert.deepEqual(await searchBookcase(f), [`StatementDialogue: ${NOTHING}`]);
  assert.equal(count(f, I.RECIPE), 1);
});

test("continuing twice in one tick on the recipe's box gives one recipe", async (t) => {
  const f = cats(t);
  assert.deepEqual(await searchBookcase(f, 2), [`ItemStatementDialogue: ${FOUND}`]);
  assert.equal(count(f, I.RECIPE), 1);
});

test("a search with a full pack says only that there is no space, and gives none", async (t) => {
  const f = cats(t);
  fill(f);
  assert.deepEqual(await searchBookcase(f), [`StatementDialogue: ${NO_SPACE}`]);
  assert.equal(count(f, I.RECIPE), 0);
});

for (const [where, put] of Object.entries(ELSEWHERE)) {
  test(`a search finds nothing for someone with a recipe ${where}, and a recipe once that one is lost`, async (t) => {
    const f = cats(t);
    const remove = put(f, I.RECIPE);
    t.after(remove);
    assert.deepEqual(await searchBookcase(f), [`StatementDialogue: ${NOTHING}`]);
    assert.equal(count(f, I.RECIPE), 0);
    remove();
    assert.deepEqual(await searchBookcase(f), [`ItemStatementDialogue: ${FOUND}`]);
    assert.equal(count(f, I.RECIPE), 1);
  });
}

// ---- Eadgar's Ruse: the fake man Eadgar replaces

const GIVEN = "Eadgar: Never mind, here's one I prepared earlier.";

async function talkToEadgar(f) {
  // The last talk ends at his menu, which holds the player until it is closed.
  f.player.getPacketSender().sendInterfaceRemoval();
  const said = await h.converse(f, () => h.talk(f, f.eadgar), []);
  h.ticks(f, 2);
  return said;
}
const eadgar = (t, stage = 87) => {
  h.key = "eadgars_ruse";
  const f = h.actor(t, { at: [2891, 3676, 0], stage, done: ["druidic_ritual", "troll_stronghold"] });
  f.eadgar = h.spawn(f, h.core.NpcIdentifiers.EADGAR, [2892, 3676]);
  return f;
};
const ground = (f) => h.PM.createApi("QuestItemsOnceGround").getItemOnGroundManager().ownedBy(f.player.getUsername())
  .filter((item) => item.getItem().getId() === I.FAKE_MAN);

test("Eadgar gives a lost fake man again, and none to someone carrying one", async (t) => {
  const f = eadgar(t);
  assert.ok((await talkToEadgar(f)).includes(GIVEN));
  assert.equal(count(f, I.FAKE_MAN), 1);
  const second = await talkToEadgar(f);
  assert.ok(second.includes("Eadgar: Go on then, give it to the cook!") && !second.includes(GIVEN));
  assert.equal(count(f, I.FAKE_MAN), 1);
});

test("Eadgar gives another fake man to someone who has dropped theirs", async (t) => {
  const f = eadgar(t);
  t.after(ELSEWHERE["on the ground"](f, I.FAKE_MAN));
  assert.ok((await talkToEadgar(f)).includes(GIVEN));
  assert.equal(count(f, I.FAKE_MAN), 1);
});

test("the first fake man lands on the ground too when the pack is full", async (t) => {
  const f = eadgar(t, 86);
  fill(f);
  await talkToEadgar(f);
  assert.equal(count(f, I.FAKE_MAN), 0);
  assert.equal(ground(f).length, 1);
});

test("with a full pack the fake man lands on the ground, once", async (t) => {
  const f = eadgar(t);
  fill(f);
  assert.ok((await talkToEadgar(f)).includes(GIVEN));
  assert.equal(count(f, I.FAKE_MAN), 0);
  const dropped = ground(f);
  assert.equal(dropped.length, 1);
  const at = dropped[0].getPosition(), here = f.player.getLocation();
  assert.deepEqual([at.getX(), at.getY()], [here.getX(), here.getY()]);
});
