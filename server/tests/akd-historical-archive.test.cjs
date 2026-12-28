// Run after `yarn build`: node --test tests/akd-historical-archive.test.cjs
// A Kingdom Divided, Rose's diary in the Library Historical Archive, against rsprox.com 9405d6837b8244138374f753124a1f84
// (rev 243, a normal world): Archeio's teleport (ticks 4865-4872), Istoria's pocket (4877-4879) and the display case
// (4883-4888). Real packets, map, cache and plugins.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "a_kingdom_divided";
h.tick = h.worldTick;
const KEY = 25803, DIARY = 25802, JUNK = 1931;
const CASE = [42443, [1559, 10219]], AT_CASE = [1558, 10219, 0], NEAR_CASE = [1558, 10222, 0];
const ISTORIA = [1554, 10222, 0], AT_ISTORIA = [1553, 10222, 0], ISTORIA_MAP_ID = 11151, PICKPOCKET = 4;
const ARCHEIO = [1624, 3808, 0], ARCHIVE = [1552, 10221, 0], TELEPORT = 3;
const AKD = 12296, SOUND = { PICK: 2581, UNLOCK: 2419 }, SEQ = { PICKPOCKET: 881, CAST: 3865 };
const FOUND = "You unlock the display case and find a diary.";
const ATTEMPT = "You attempt to pick Istoria's pocket.", PICKED = "You pick Istoria's pocket.";

before(() => h.setup([[1624, 3808], [1554, 10221]], { definitions: true }));
after(h.teardown);

const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const has = (f, id) => f.player.getInventory().getAmount(id);
const fill = (f) => { while (!f.player.getInventory().isFull()) f.player.getInventory().adds(JUNK, 1); };
const sounds = (f, id) => f.calls.filter((c) => c.name === "sendSoundEffect" && c.args[0] === id).map((c) => c.tick);
const stages = (f, value) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === AKD && c.args[1] === value).map((c) => c.tick);
const lines = (f, text) => f.messages.filter((m) => m.text === text).map(({ tick, type }) => [tick, type]);
const acts = (f, id) => f.animations.filter((a) => a.id === id).map((a) => a.tick);

function visitor(t, stage, tile, items = []) {
  const f = h.actor(t, { stage, at: tile, items, done: ["tale_of_the_righteous"] });
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  f.calls.length = f.messages.length = f.animations.length = 0;
  return f;
}
const click = (f, npc, clickType) => f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType }]);
async function pick(f, npc = h.spawn(f, ISTORIA_MAP_ID, ISTORIA)) {
  await click(f, npc, PICKPOCKET);
  h.ticks(f, 6);
  return npc;
}
async function search(f) {
  await f.connection.dispatch([{ type: "object_option", id: CASE[0], x: CASE[1][0], y: CASE[1][1], clickType: 1 }]);
  h.ticks(f, 8);
}

for (const stage of [25, 30, 34, 108]) {
  test(`Archeio's Teleport casts at stage ${stage}, as it does outside the quest`, async (t) => {
    const f = visitor(t, stage, [ARCHEIO[0], ARCHEIO[1] - 1, 0]);
    await click(f, h.spawn(f, h.core.NpcIdentifiers.ARCHEIO, ARCHEIO), TELEPORT);
    for (let i = 0; i < 6 && !acts(f, SEQ.CAST).length; i++) h.tick(f);
    const [cast] = acts(f, SEQ.CAST);
    assert.equal(cast, f.tick);
    h.ticks(f, 2);
    assert.deepEqual(at(f), [ARCHEIO[0], ARCHEIO[1] - 1, 0]);
    h.tick(f);
    assert.deepEqual(at(f), ARCHIVE);
    assert.deepEqual(f.messages.filter((m) => /teleport/i.test(m.text)), []);
  });
}

test("Istoria's pocket: the attempt's line, and the key a tick later", async (t) => {
  const f = visitor(t, 30, AT_ISTORIA);
  await pick(f);
  const { SPAM } = h.core.ChatType;
  const [[tried, type]] = lines(f, ATTEMPT);
  assert.equal(type, SPAM);
  assert.deepEqual(lines(f, PICKED), [[tried + 1, SPAM]]);
  assert.deepEqual([acts(f, SEQ.PICKPOCKET), sounds(f, SOUND.PICK), stages(f, 32)], [[tried + 1], [tried + 1], [tried + 1]]);
  assert.deepEqual([has(f, KEY), h.stage(f)], [1, 32]);
  assert.equal(f.messages.length, 2);
});

test("a second click during the attempt gives no second key, and a step then is ignored", async (t) => {
  const f = visitor(t, 30, AT_ISTORIA);
  const npc = h.spawn(f, ISTORIA_MAP_ID, ISTORIA);
  await click(f, npc, PICKPOCKET);
  for (let i = 0; i < 6 && !lines(f, ATTEMPT).length; i++) h.tick(f);
  await click(f, npc, PICKPOCKET);
  await f.connection.dispatch([{ type: "move", worldX: 1551, worldY: 10222, modifierFlags: 0 }]);
  h.ticks(f, 6);
  assert.deepEqual([has(f, KEY), lines(f, ATTEMPT).length, lines(f, PICKED).length, at(f)], [1, 1, 1, AT_ISTORIA]);
});

test("a lost key is stolen again until the case is open, one key at a time", async (t) => {
  const f = visitor(t, 32, AT_ISTORIA);
  const npc = await pick(f);
  assert.deepEqual([has(f, KEY), h.stage(f)], [1, 32]);
  await pick(f, npc);
  assert.equal(has(f, KEY), 1);
  f.player.getInventory().deleteNumber(KEY, 1);
  f.player.getBank(0).adds(KEY, 1);
  await pick(f, npc);
  assert.equal(has(f, KEY), 1, "a key in the bank doesn't open the case, so she has another");
});

test("the journal sends the player to the case with the key in hand, and to Istoria without it", (t) => {
  for (const stage of [30, 32]) {
    for (const [items, next] of [[[KEY], /use Istoria's key on the display case/], [[], /pickpocket .*Istoria/]]) {
      const f = visitor(t, stage, AT_ISTORIA, items);
      assert.match(h.quest().buildJournal(f.player, h.quest()).join(" "), next, `stage ${stage}, ${items.length} key`);
    }
  }
});

test("a full inventory leaves the key in her pocket", async (t) => {
  const f = visitor(t, 30, AT_ISTORIA);
  fill(f);
  await pick(f);
  assert.deepEqual([has(f, KEY), h.stage(f), lines(f, ATTEMPT).length], [0, 30, 0]);
});

test("the case opens two ticks after a player who walked up gets there", async (t) => {
  const f = visitor(t, 32, NEAR_CASE, [KEY]);
  await f.connection.dispatch([{ type: "object_option", id: CASE[0], x: CASE[1][0], y: CASE[1][1], clickType: 1 }]);
  let arrived = null;
  for (let i = 0; i < 12; i++) { h.tick(f); if (arrived === null && String(at(f)) === String(AT_CASE)) arrived = f.tick; }
  assert.deepEqual([sounds(f, SOUND.UNLOCK), stages(f, 34)], [[arrived + 2], [arrived + 2]]);
  assert.deepEqual(h.shown(f), { who: "ItemStatementDialogue", text: FOUND, npcId: undefined });
  assert.deepEqual([has(f, KEY), has(f, DIARY), h.stage(f), f.messages.map((m) => m.text)], [0, 1, 34, [FOUND]]);
});

test("the key's own slot is enough for the diary, and the key can be used on the case", async (t) => {
  const f = visitor(t, 32, AT_CASE, [KEY]);
  fill(f);
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === KEY);
  await f.connection.dispatch([{ type: "item_on_object", itemId: KEY, slot, id: CASE[0], objectId: CASE[0], x: CASE[1][0], y: CASE[1][1] }]);
  h.ticks(f, 6);
  assert.deepEqual([has(f, KEY), has(f, DIARY), h.stage(f)], [0, 1, 34]);
});

test("without the key the case stays shut", async (t) => {
  const f = visitor(t, 30, AT_CASE);
  await search(f);
  assert.deepEqual([has(f, DIARY), h.stage(f), h.shown(f)], [0, 30, null]);
});

test("a lost diary is taken from the case again until Martin has it, one at a time", async (t) => {
  const f = visitor(t, 34, AT_CASE);
  await search(f);
  assert.deepEqual([has(f, DIARY), h.stage(f), h.shown(f)?.text], [1, 34, FOUND]);
  await h.continueLine(f);
  await search(f);
  assert.equal(has(f, DIARY), 1);
  f.player.getInventory().deleteNumber(DIARY, 1);
  fill(f);
  await search(f);
  assert.equal(has(f, DIARY), 0, "no room");
  const later = visitor(t, 36, AT_CASE);
  await search(later);
  assert.equal(has(later, DIARY), 0, "Martin has it");
});

test("the diary's Inspect has the Wiki's words", async (t) => {
  const f = visitor(t, 34, AT_CASE, [DIARY]);
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === DIARY);
  await f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, itemId: DIARY, slot, option: "Inspect" }]);
  h.ticks(f, 3);
  const said = await h.converse(f, () => {});
  assert.deepEqual(f.messages.map((m) => m.text), [
    "You have a quick look through the diary. It contains years of private thoughts from Kourend's last princess. " +
    "However, nothing obvious jumps out at you. Maybe Martin will be able to work something out.",
  ], said.join());
  assert.equal(h.shown(f), null);
});
