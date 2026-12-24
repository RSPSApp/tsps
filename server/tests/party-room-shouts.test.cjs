// Run after `yarn build`: node --test tests/party-room-shouts.test.cjs
// Falador calling out that a party is on, in a running world: its own guards, bankers, men, Norman, the
// Rising Sun's barmaids and its drunken man, with the chest filled, the lever pulled and an NPC talked to
// by client packets. What they say is compared with the generated Wiki transcripts. The Wiki gives no
// timing (server/docs/party-room.md), so the spacing here is only held to the range the module states.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { before, after, beforeEach, test } = require('node:test');
const saves = fs.mkdtempSync(path.join(os.tmpdir(), 'party-room-shouts-'));
process.env.TSPS_PARTY_ROOM_DIR = saves;
const World = require('./helpers/boss-world.cjs');
const Room = require('../plugins/minigames/partyroom/Room.PartyRoom');
const Store = require('../plugins/minigames/partyroom/Store.PartyRoom');

const CHEST = 26193;
const LEVER = 26194;
const LEVER_TILE = [3054, 3378];
const BESIDE_CHEST = [3053, 3376, 0];
const EAST_BANK = [3012, 3357, 0];
const WEST_BANK = [2946, 3369, 0];
const INN = [2956, 3374, 0];
const INN_UPSTAIRS = [2957, 3370, 1];
const NORMANS = [3036, 3346, 1];
const EDGEVILLE = [3112, 3514, 0];
const MEMBERS_VALUE = 76000; // Wiki: Falador Party Room
const FREE_VALUE = 50000;
const EVERYONE = ['Banker', 'Drunken man', 'Emily', 'Guard', 'Kaylee', 'Man', 'Norman', 'Tina'];
const PLANNED = ['Party! Party!', "Something's happening in the party room!", 'Everyone get to the party room!',
  "What's happening in the party room?", "Someone's having a big party!"];
const DROPPING = ['Get to the party room NOW!', 'Get to the party room!', 'Get to the party room quick!',
  'Big value items in the party room now!', 'Quick! Get to the party room!'];

let core;
let api;
/** Every overhead line an NPC said: { npc, name, text, tick }. */
let said = [];
let now = 0;

before(async () => {
  const places = [BESIDE_CHEST, EAST_BANK, WEST_BANK, INN, NORMANS, EDGEVILLE];
  ({ core, api } = await World.start(places.map(([x, y]) => [x, y])));
  // The two cities' own people, from the world's spawn file.
  const { NpcSpawnDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcSpawnDefinitionLoader');
  assert.equal(new NpcSpawnDefinitionLoader().load(), true);
  for (const [x, y, z] of [...places, INN_UPSTAIRS]) NpcSpawnDefinitionLoader.activateNear(new core.Location(x, y, z));
  const say = core.NPC.prototype.forceChat;
  core.NPC.prototype.forceChat = function forceChat(text, ...rest) {
    said.push({ npc: this, name: this.getDefinition().getName(), text, tick: now });
    return say.call(this, text, ...rest);
  };
});

after(() => {
  World.stop();
  fs.rmSync(saves, { recursive: true, force: true });
});

beforeEach(() => empty());

/** The chest file gone, no balloons, and the city told so. */
function empty() {
  fs.rmSync(path.join(saves, 'party-room.json'), { force: true });
  Room.reset();
  run(1);
  said = [];
}

function run(ticks) {
  for (let i = 0; i < ticks; i++) {
    now++;
    World.tick();
  }
}

/** Items into the chest, as the Rotten potato puts them there. */
function fill(id, amount) {
  const request = { objectId: CHEST, items: [{ id, amount }] };
  api.emitCustomEvent('party-room:fill-chest', request);
  assert.equal(request.result?.ok, true, 'the chest took the items');
}
const party = () => fill(core.ItemIdentifiers.ABYSSAL_WHIP, 1);

/** A player standing there, and the region round them awake, as a login does it. */
function arrive(t, at) {
  const it = World.player(t, at);
  core.World.wakeRegions();
  return it;
}

/** Somebody near each group of speakers, so the city is awake. */
const crowd = (t) => [EAST_BANK, WEST_BANK, INN_UPSTAIRS, NORMANS].map((at) => arrive(t, at));

const partyLines = () => said.filter(({ text }) => PLANNED.includes(text) || DROPPING.includes(text));
/** Falador and the few tiles its gate guards wander outside the wall; Edgeville is well past both. */
const inFalador = (npc) => npc.getLocation().getX() < 3080 && npc.getLocation().getY() < 3420;
const names = (list) => [...new Set(list.map(({ name }) => name))].sort();
const texts = (list) => [...new Set(list.map(({ text }) => text))].sort();

/** Pulls the lever and pays for the balloons, by packet. */
async function pullLever(t) {
  const host = arrive(t, BESIDE_CHEST);
  host.getInventory().adds(core.ItemIdentifiers.COINS, 1000);
  await World.send(host, { type: 'object_option', id: LEVER, x: LEVER_TILE[0], y: LEVER_TILE[1], clickType: 1 });
  assert.ok(World.until(() => core.MultiChatboxPrompt.getPending(host), 15), 'the lever asks what to do');
  for (let pick = 0; pick < 2; pick++) { // "Balloon Bonanza.", then "Confirm"
    await World.send(host, { type: 'dialogue_continue', widgetId: (219 << 16) | 1, childIndex: 1 });
    run(1);
  }
  assert.ok(Room.balloonCount() > 0, 'balloons are falling');
  return host;
}

async function talk(player, npc) {
  await World.send(player, { type: 'npc_option', index: npc.getIndex(), clickType: 1 });
  assert.ok(World.until(() => player.getDialogueManager().isActive(), 15), 'the click starts the talk');
}

const npcIn = (name, [x, y, z]) => World.npcs((npc) => npc.getDefinition().getName() === name && npc.getLocation().getZ() === z
  && Math.abs(npc.getLocation().getX() - x) < 12 && Math.abs(npc.getLocation().getY() - y) < 12)[0];

test('nobody says a word about the party room while the chest is empty, or a coin short of a party', (t) => {
  crowd(t);
  run(80);
  assert.deepEqual(partyLines(), [], 'the empty chest');

  const { FEATHER } = core.ItemIdentifiers;
  const each = core.ItemDefinition.forId(FEATHER).getGuidePrice();
  assert.ok(each > 0 && each < 100, `a feather is worth ${each}`);
  const enough = Math.ceil(MEMBERS_VALUE / each);
  fill(FEATHER, enough - 1);
  run(80);
  assert.deepEqual(partyLines(), [], `${(enough - 1) * each} coins' worth on a members' world`);

  fill(FEATHER, 1);
  run(80);
  assert.ok(partyLines().length > 0, `${enough * each} coins' worth`);
});

test('an item counts at the price its examine gives, not at what the market asks for it', (t) => {
  crowd(t);
  const { IRON_LONGSWORD } = core.ItemIdentifiers;
  t.mock.method(core.ItemDefinition.forId(IRON_LONGSWORD), 'getGrandExchangeValue', () => 1_000_000); // what one odd sale made of it
  assert.ok(core.ItemDefinition.forId(IRON_LONGSWORD).getGuidePrice() < 1000, 'guide price');
  fill(IRON_LONGSWORD, 1);
  run(80);
  assert.deepEqual(partyLines(), []);
});

test('a free world needs 50,000 coins\' worth', (t) => {
  crowd(t);
  const { FEATHER } = core.ItemIdentifiers;
  const enough = Math.ceil(FREE_VALUE / core.ItemDefinition.forId(FEATHER).getGuidePrice());
  fill(FEATHER, enough);
  run(80);
  assert.deepEqual(partyLines(), [], 'too little for a members\' world');
  t.mock.method(core.WorldDefinition, 'isMembersWorld', () => false);
  run(80);
  assert.ok(partyLines().length > 0, 'enough for a free one');
});

test('with a party in the chest Falador\'s people call it out, each with the Wiki\'s five lines', (t) => {
  crowd(t);
  arrive(t, EDGEVILLE);
  party();
  run(400);
  const heard = partyLines();
  assert.deepEqual(names(heard), EVERYONE);
  assert.deepEqual(texts(heard), [...PLANNED].sort());
  assert.deepEqual(heard.filter(({ npc }) => !inFalador(npc)), [], 'the guards of Edgeville have no party room');
  assert.ok(World.npcs((npc) => npc.getDefinition().getName() === 'Guard' && !inFalador(npc)
    && core.World.isLocationActive(npc.getLocation())).length > 0, 'though they were awake');
});

test('one NPC\'s shouts come 22 to 57 ticks apart, and the street does not shout in unison', (t) => {
  crowd(t);
  party();
  run(400);
  const byNpc = Map.groupBy(partyLines(), ({ npc }) => npc);
  assert.ok(byNpc.size >= 20, `${byNpc.size} speakers`);
  for (const [npc, shouts] of byNpc) {
    shouts.slice(1).forEach(({ tick }, index) => {
      const gap = tick - shouts[index].tick;
      assert.ok(gap >= 22 && gap <= 57, `${npc.getDefinition().getName()}: ${gap} ticks`);
    });
  }
  const firsts = new Set([...byNpc.values()].map(([first]) => first.tick));
  assert.ok(firsts.size > byNpc.size / 3, 'first shouts are spread out');
});

test('once the lever is pulled they send everyone to the room, until the balloons are gone', async (t) => {
  crowd(t);
  party();
  run(60);
  said = [];
  // The one whip can leave with a balloon only when somebody bursts it; nobody does.
  await pullLever(t);
  said = [];
  run(150);
  assert.deepEqual(names(partyLines()), EVERYONE);
  assert.deepEqual(texts(partyLines()), [...DROPPING].sort());

  assert.ok(World.until(() => !Room.dropping(), 600), 'the last balloon is gone');
  run(1);
  said = [];
  run(100);
  assert.deepEqual(texts(partyLines()), [...PLANNED].sort(), 'the whip is still in the chest');
});

test('they go on till the last balloon when the one dear item leaves with an early one', async (t) => {
  crowd(t);
  party();
  run(10);
  await pullLever(t);
  run(1);
  assert.equal(Store.take(() => 0).id, core.ItemIdentifiers.ABYSSAL_WHIP);
  said = [];
  run(60);
  assert.ok(Room.dropping());
  assert.deepEqual([...new Set(partyLines().map(({ text }) => DROPPING.includes(text)))], [true]);
  assert.ok(World.until(() => !Room.dropping(), 600), 'the last balloon is gone');
  run(1);
  said = [];
  run(80);
  assert.deepEqual(partyLines(), [], 'and nothing is left to party for');
});

test('they stop when the chest is no longer worth a party', (t) => {
  crowd(t);
  party();
  run(80);
  assert.ok(partyLines().length > 0);
  empty();
  run(80);
  assert.deepEqual(partyLines(), []);
});

test('an NPC in a talk keeps to it, at a line or at a menu, and shouts again afterwards', async (t) => {
  crowd(t);
  const visitor = arrive(t, INN);
  const emily = npcIn('Emily', INN);
  await talk(visitor, emily);
  emily.setMobileInteraction(null); // as when she finishes a step out of his reach while the talk begins
  party();
  run(150);
  assert.ok(partyLines().some(({ name }) => name === 'Kaylee'), 'the others shout');
  assert.deepEqual(partyLines().filter(({ npc }) => npc === emily), [], 'Emily is serving');
  for (let i = 0; i < 8 && !core.MultiChatboxPrompt.getPending(visitor); i++) {
    await World.send(visitor, { type: 'dialogue_continue', widgetId: (visitor.getPacketSender().getChatboxGroupId() << 16) | 5, childIndex: -1 });
    run(1);
  }
  assert.ok(core.MultiChatboxPrompt.getPending(visitor), 'she has given him her ales to choose from');
  run(150);
  assert.deepEqual(partyLines().filter(({ npc }) => npc === emily), [], 'and waits for his choice');
  await World.send(visitor, { type: 'interface_close' });
  run(100);
  assert.ok(partyLines().some(({ npc }) => npc === emily), 'and joins in once she is free');
});

test('the drunken man has news of the party, and other news once the lever is pulled', async (t) => {
  const { variants } = require('../data/definitions/npc-dialogues.json')['Drunken man'];
  const page = (end) => {
    const name = Object.keys(variants).find((key) => key.endsWith(end));
    return variants[name].map((step) => step.npc ?? step.player).filter(Boolean);
  };
  const visitor = arrive(t, INN_UPSTAIRS);
  const man = npcIn('Drunken man', INN_UPSTAIRS);
  const hear = async () => {
    await talk(visitor, man);
    const heard = [];
    for (let i = 0; i < 12 && visitor.getDialogueManager().isActive(); i++) {
      const line = visitor.getDialogueManager().getCurrent().getText().replace(/<br>/g, ' ');
      if (heard.at(-1) !== line) heard.push(line);
      const group = visitor.getPacketSender().getChatboxGroupId();
      await World.send(visitor, { type: 'dialogue_continue', widgetId: (group << 16) | 5, childIndex: -1 });
      World.tick();
    }
    return heard.join(' ');
  };
  assert.ok((await hear()).includes('hairy cabbages'), 'his usual talk');
  party();
  assert.equal(await hear(), page('if-the-lever-has-not-been-pulled').join(' '));
  await pullLever(t);
  assert.equal(await hear(), page('if-the-lever-has-been-pulled').join(' '));
  assert.equal(Store.take(() => 0).id, core.ItemIdentifiers.ABYSSAL_WHIP);
  assert.ok(Room.dropping());
  assert.ok((await hear()).includes('hairy cabbages'), 'nothing valuable is left to tell of');
});
