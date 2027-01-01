// Run after `yarn build`: node --test tests/my-notes.test.cjs
// My notes and the 26 Ancient pages by real clicks (Wiki: My notes, Transcript:My notes, Skeleton (Ancient Cavern)).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const World = require("./helpers/boss-world.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
const NOTES = require("../plugins/items/data/my-notes.json");

const TILE = [3222, 3230];
const BOOK = 392;
const COPIED = "You copy the scrap of information to your logbook.";
const KNOWN = "You already have this information in your logbook.";
let core, api, I;
before(async () => { ({ core, api } = await World.start([TILE])); I = core.ItemIdentifiers; });
after(() => World.stop());

async function click(it, id, option) {
  await World.clickItem(it, id, option);
  World.tick(1);
}

/** Clicks Read and returns the lines of the spread shown. */
async function read(t, it) {
  const sender = it.getPacketSender();
  const send = sender.sendString;
  const shown = {};
  sender.sendString = (text, id) => { if (id >> 16 === BOOK) shown[id & 0xffff] = text; return send.call(sender, text, id); };
  await click(it, I.MY_NOTES, "Read");
  sender.sendString = send;
  assert.equal(it.getInterfaceId(), BOOK, "the book is open");
  assert.equal(shown[6], "My notes");
  return [44, 60].flatMap((first) => Array.from({ length: 15 }, (_, line) => shown[first + line]));
}
/** The player's save file, as text, read back into a new player who then logs in. */
function relog(t, it) {
  const codec = new JsonPlayerPersistence();
  const text = JSON.stringify(PlayerSave.fromPlayer(it), codec.replacer.bind(codec));
  const back = World.player(t, TILE);
  codec.hydratePlayerSave(JSON.parse(text, codec.reviver.bind(codec))).applyToPlayer(back);
  PluginManager.emitPlayerLogin({ player: back, username: back.getUsername() });
  return back;
}
const text = (lines) => lines.filter(Boolean);

test("a page is copied once, without the book and without using the page up, and shows in the book", async (t) => {
  const it = World.player(t, TILE);
  it.getInventory().adds(I.MY_NOTES, 1);
  assert.deepEqual(text(await read(t, it)), [], "nothing copied yet");
  it.getInventory().deleteNumber(I.MY_NOTES, 1);
  for (const page of [25, 3]) {
    it.getInventory().adds(I.ANCIENT_PAGE + page, 1);
    it.messages.length = 0;
    await click(it, I.ANCIENT_PAGE + page, "Copy to log");
    await click(it, I.ANCIENT_PAGE + page, "Copy to log");
    assert.deepEqual(it.messages.filter((m) => m === COPIED || m === KNOWN), [COPIED, KNOWN]);
    assert.equal(it.getInventory().getAmount(I.ANCIENT_PAGE + page), 1);
  }
  it.getInventory().adds(I.MY_NOTES, 1);
  assert.deepEqual(text(await read(t, it)), text([...NOTES[3], ...NOTES[25]]), "in the pages' order, not the order copied");
});

test("every page copies, and another player's logbook stays empty", async (t) => {
  const [it, other] = [World.player(t, TILE), World.player(t, TILE)];
  for (let page = 0; page < 26; page++) {
    it.getInventory().adds(I.ANCIENT_PAGE + page, 1);
    it.messages.length = 0;
    await click(it, I.ANCIENT_PAGE + page, "Copy to log");
    assert.ok(it.messages.includes(COPIED), `page ${page + 1}`);
    it.getInventory().deleteNumber(I.ANCIENT_PAGE + page, 1);
  }
  it.getInventory().adds(I.MY_NOTES, 1);
  assert.deepEqual(await read(t, it), NOTES.flat().slice(0, 30));
  // The Wiki: all 26 fill 15 and a half book pages.
  assert.equal(Math.round(NOTES.flat().length / 7.5), 31);
  other.getInventory().adds(I.MY_NOTES, 1);
  assert.deepEqual(text(await read(t, other)), []);
});

test("an Ancient page drop is any of the 26, and other drops are left alone", (t) => {
  const it = World.player(t, TILE);
  const seen = new Set();
  for (let roll = 0; roll < 1000; roll++) {
    const drops = [{ itemId: I.ANCIENT_PAGE, amount: 1 }, { itemId: I.BONES, amount: 1 }];
    api.emitCustomEvent("npc-drops:roll", { player: it, npc: null, npcId: -1, drops, damagers: [it], collectionLog: false, countKill: false });
    assert.equal(drops[1].itemId, I.BONES);
    seen.add(drops[0].itemId);
  }
  assert.deepEqual([...seen].sort((a, b) => a - b), NOTES.map((_, page) => I.ANCIENT_PAGE + page));
});

test("the copied pages are still in the logbook after logging out and in", async (t) => {
  const it = World.player(t, TILE);
  for (const page of [0, 25]) {
    it.getInventory().adds(I.ANCIENT_PAGE + page, 1);
    await click(it, I.ANCIENT_PAGE + page, "Copy to log");
  }
  it.getInventory().adds(I.MY_NOTES, 1);
  const back = relog(t, it);
  assert.deepEqual(text(await read(t, back)), text([...NOTES[0], ...NOTES[25]]));
});
