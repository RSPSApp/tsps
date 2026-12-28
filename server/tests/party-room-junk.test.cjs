// Run after `yarn build`: node --test tests/party-room-junk.test.cjs
// Party Pete throws cheap items out of the party chest (Wiki: Party chest). How cheap and how often is ours
// (server/docs/party-room.md). The chest is filled and the lever pulled through the real plugins, on world ticks.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { after, before, beforeEach, test } = require('node:test');
const saves = fs.mkdtempSync(path.join(os.tmpdir(), 'party-room-junk-'));
process.env.TSPS_PARTY_ROOM_DIR = saves;
const World = require('./helpers/boss-world.cjs');
const Room = require('../plugins/minigames/partyroom/Room.PartyRoom');
const Store = require('../plugins/minigames/partyroom/Store.PartyRoom');

const FILE = path.join(saves, 'party-room.json');
const CHEST = 26193;
const BESIDE_CHEST = [3053, 3376, 0];
const CLEARING = 1000;
let core;
let api;
let ids;

before(async () => {
  ({ core, api } = await World.start([BESIDE_CHEST.slice(0, 2)]));
  ids = core.ItemIdentifiers;
});

after(() => {
  World.stop();
  fs.rmSync(saves, { recursive: true, force: true });
});

beforeEach(() => {
  fs.rmSync(FILE, { force: true });
  Room.reset();
});

const run = (ticks) => { for (let i = 0; i < ticks; i++) World.tick(); };
const price = (id) => core.ItemDefinition.forId(id).getGuidePrice();
const held = () => Store.chest().map(({ id, amount }) => [id, amount]);

/** Items into the chest, as the Rotten potato puts them there. */
function fill(...items) {
  const request = { objectId: CHEST, items: items.map(([id, amount]) => ({ id, amount })) };
  api.emitCustomEvent('party-room:fill-chest', request);
  assert.equal(request.result?.ok, true, 'the chest took the items');
}

test('cheap items leave the chest and its file; what has some value stays', () => {
  assert.ok(price(ids.POT) > 0 && price(ids.POT) < 50, `a pot is worth ${price(ids.POT)}`);
  const feathers = Math.ceil(100 / price(ids.FEATHER));
  fill([ids.POT, 1], [ids.ABYSSAL_WHIP, 1], [ids.FEATHER, feathers]);
  run(CLEARING);
  const left = [[ids.ABYSSAL_WHIP, 1], [ids.FEATHER, feathers]];
  assert.deepEqual(held(), left, 'a stack counts for all there is of it');
  assert.deepEqual(JSON.parse(fs.readFileSync(FILE, 'utf8')).chest.map(({ id, amount }) => [id, amount]), left);
});

test('noted and plain ones count together, and all of an item goes or none', () => {
  const noted = core.ItemDefinition.forId(ids.POT).getNoteId();
  const few = Math.ceil(100 / price(ids.POT) / 2);
  assert.ok(few * price(ids.POT) < 100, 'neither half is worth 100 coins');
  fill([ids.POT, few], [noted, few]);
  run(CLEARING);
  assert.deepEqual(held(), [[ids.POT, few], [noted, few]]);
  Room.reset();
  fs.rmSync(FILE);
  fill([ids.POT, few - 1], [noted, few - 1]);
  run(CLEARING);
  assert.deepEqual(held(), []);
});

test('entries of one item are counted together in a chest file that has it twice', () => {
  const few = Math.ceil(100 / price(ids.POT) / 2);
  fs.writeFileSync(FILE, JSON.stringify({ version: 1, chest: [{ id: ids.POT, amount: few }, { id: ids.POT, amount: few }], confirmed: {} }));
  run(CLEARING);
  assert.deepEqual(held(), [[ids.POT, few], [ids.POT, few]]);
});

test('an item nobody knows the price of stays', (t) => {
  t.mock.method(core.ItemDefinition.forId(ids.POT), 'hasGuidePrice', () => false);
  fill([ids.POT, 1]);
  run(CLEARING);
  assert.deepEqual(held(), [[ids.POT, 1]]);
});

test('a chest file that cannot be read is left alone, and Pete goes on once it can be', (t) => {
  const errors = t.mock.method(console, 'error', () => {});
  fs.writeFileSync(FILE, '{ broken');
  run(CLEARING + 5);
  assert.deepEqual(errors.mock.calls.map(({ arguments: [error] }) => String(error)), []);
  assert.equal(fs.readFileSync(FILE, 'utf8'), '{ broken');
  fs.writeFileSync(FILE, JSON.stringify({ version: 1, chest: [{ id: ids.POT, amount: 1 }], confirmed: {} }));
  run(CLEARING - 5);
  assert.deepEqual(held(), []);
});

test('nothing is thrown out while the balloons of a paid drop are about, and Pete gets to it after', (t) => {
  const host = World.player(t, BESIDE_CHEST);
  host.getInventory().adds(ids.COINS, 1000);
  // The clearings before this one ended on a round: the next one falls inside the drop, which lasts over 200 ticks.
  run(CLEARING - 100);
  fill([ids.POT, 1]);
  assert.equal(Room.pullLever({ player: host }), true);
  run(200);
  assert.equal(Room.dropping(), true, 'balloons are still about');
  assert.deepEqual(held(), [[ids.POT, 1]]);
  run(CLEARING - 100);
  assert.equal(Room.dropping(), false);
  assert.deepEqual(held(), []);
});
