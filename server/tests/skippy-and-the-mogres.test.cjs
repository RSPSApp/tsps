// Run after `yarn build`: node --test tests/skippy-and-the-mogres.test.cjs
// Skippy and the Mogres as captured (rsprox 3299, 101150, 105705; docs/skippy.md): the hand-overs through the real
// PluginManager, dialogue runtime and quest plugin, and Skippy's patrol on a real NPC.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { MultiChatboxPrompt } = require('../dist/game/model/menu/MultiChatboxPrompt');

const STAGE = 'quest.skippy_and_the_mogres.stage';
const SKIPPY = 3230;
const [DRUNK, DAMP, HUNGOVER, SOBER] = [2587, 2588, 2589, 2590];
const MOVING = 'He seems to be moving too fast, try again when he has stumbled to a halt.';
let core, next = 6200;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins')); core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function makePlayer(t, stage = 0, items = [], at = [2977, 3196]) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {}, flush() {} };
  const p = new Player(new PlayerSession(channel)); p.setIndex(next++); p.setUsername('mogre' + next);
  p.setRegistered(true); p.setLocation(new core.Location(at[0], at[1], 0)); p.needsPlacement = false;
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p.getIndex()); });
  p.messages = [];
  p.sendMessage = (text) => { p.messages.push(text); };
  if (stage) p.setAttribute(STAGE, stage);
  for (const item of items) p.getInventory().adds(item, 1);
  return p;
}

const skippyAt = (x, y) => new core.NPC(SKIPPY, new core.Location(x, y, 0));
const stage = (p) => p.getAttribute(STAGE) ?? 0;
const amount = (p, item) => p.getInventory().getAmount(item);

/** The chatbox entry on screen. */
function shown(p) {
  const current = p.getDialogueManager().getCurrent();
  if (!current) return null;
  return {
    kind: current.constructor.name,
    head: current.npcId,
    item: current.itemId,
    text: current.text,
    expression: typeof current.expression === 'number' ? current.expression : current.expression?.getExpression?.(),
  };
}
const advance = (p) => p.getDialogueManager().advance();
/** Picks the menu option `slot` (1 is the first). */
const choose = (p, slot) => assert.equal(MultiChatboxPrompt.handleInterfaceActionClick({
  player: p, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, slot,
}), true);
/** Continues until the line saying `text` is up. */
function until(p, text) {
  for (let i = 0; i < 40; i++) {
    const line = shown(p);
    assert.ok(line, `the conversation ended before "${text}"`);
    if (line.text?.replace(/<br>/g, ' ') === text) return line;
    advance(p);
  }
  throw new Error(`never reached "${text}"`);
}
const useItem = (p, itemId, npc, slot = p.getInventory().getSlotForItemId(itemId)) => PM.emitItemOnNpc({
  player: p, target: npc, npcId: npc.getContentId(p), definition: npc.getCurrentDefinition(p),
  item: p.getInventory().get(slot), itemId, slot, handled: false,
});
const talk = (p, npc, clickType = 1) => PM.emitNpcInteraction({
  player: p, npc, definition: npc.getCurrentDefinition(p), npcId: npc.getContentId(p), clickType, handled: false,
});

test('he patrols the beach and lobs a bottle at the sea every 31 ticks, standing still for five', (t) => {
  const npc = skippyAt(2983, 3196);
  const shouts = [];
  npc.forceChat = (text) => { shouts.push({ tick, text }); };
  let tick = 0;
  npc.setRegistered(true);
  t.after(() => npc.setRegistered(false));
  PM.emitCustomEvent('npc:added', { npc });
  // A player standing on his route doesn't stop him.
  makePlayer(t, 0, [], [2978, 3195]);
  const trail = [];
  for (; tick < 93; tick++) {
    core.TaskManager.process();
    npc.getMovementQueue().beginCycle();
    npc.getMovementQueue().process();
    // The world's end-of-cycle clean-up, which lets a moved NPC walk again.
    npc.setNeedsPlacement(false);
    trail.push(`${npc.getLocation().getX()},${npc.getLocation().getY()}`);
  }
  const throws = shouts.map((s) => s.tick);
  assert.equal(throws.length, 3);
  assert.deepEqual([throws[1] - throws[0], throws[2] - throws[1]], [31, 31]);
  for (const at of throws) {
    // Still from two ticks before the throw until three ticks after it.
    assert.equal(new Set(trail.slice(at - 2, at + 3)).size, 1, `moved around the throw at ${at}`);
  }
  assert.ok(trail.includes('2974,3194') && trail.includes('2984,3195'), trail.join(' '));
  assert.ok(trail.includes('2977,3195') && trail.includes('2977,3196'), 'east and west by different rows');
});

test('the water goes over him after "What?": the bucket is spent and he complains two ticks later, in his damp form', (t) => {
  const { BUCKET, BUCKET_OF_WATER } = core.ItemIdentifiers;
  const p = makePlayer(t, 0, [BUCKET_OF_WATER]);
  useItem(p, BUCKET_OF_WATER, skippyAt(2976, 3196));
  assert.deepEqual([shown(p).text, shown(p).expression], ['Hey, Skippy!', 567]);
  advance(p);
  assert.deepEqual([shown(p).head, shown(p).text, shown(p).expression], [DRUNK, 'What?', 554]);
  assert.equal(stage(p), 0, 'nothing is thrown until the line is continued');
  advance(p);
  assert.equal(stage(p), 1);
  assert.equal(amount(p, BUCKET_OF_WATER), 0);
  assert.equal(amount(p, BUCKET), 1);
  assert.equal(shown(p)?.text, undefined, 'the chatbox is closed while he gets wet');
  core.TaskManager.process();
  core.TaskManager.process();
  core.TaskManager.process();
  assert.deepEqual([shown(p).head, shown(p).expression], [DAMP, 614]);
  assert.deepEqual(p.messages.filter((m) => /miniquest|completed/.test(m)), [], 'live announces nothing');
});

test("the empty bucket takes the first free slot, not the water's (rsprox 105705 tick 15770)", (t) => {
  const { BUCKET, BUCKET_OF_WATER, NETTLE_TEA } = core.ItemIdentifiers;
  const p = makePlayer(t);
  // As captured: slot 1 free, the water in slot 4.
  for (const [slot, item] of [[0, NETTLE_TEA], [2, NETTLE_TEA], [3, NETTLE_TEA], [4, BUCKET_OF_WATER]]) {
    p.getInventory().setItem(slot, new core.Item(item, 1));
  }
  useItem(p, BUCKET_OF_WATER, skippyAt(2976, 3196));
  advance(p);
  advance(p);
  const ids = p.getInventory().getItems().slice(0, 5).map((item) => item.getId());
  assert.deepEqual(ids, [NETTLE_TEA, BUCKET, NETTLE_TEA, NETTLE_TEA, -1]);
});

test('Sober-Up refuses once he has wandered more than five tiles off', (t) => {
  const { BUCKET_OF_WATER } = core.ItemIdentifiers;
  const p = makePlayer(t, 0, [BUCKET_OF_WATER], [2978, 3195]);
  talk(p, skippyAt(2984, 3195), 3);
  until(p, 'Well, I could dump this bucket of water over him. That would sober him up a little...');
  advance(p);
  assert.deepEqual(MultiChatboxPrompt.getPending(p)?.options, ['Throw the water!', "I think I'll leave it for now."]);
  choose(p, 1);
  assert.deepEqual([shown(p).kind, shown(p).text], ['StatementDialogue', MOVING]);
  assert.equal(stage(p), 0);
  assert.equal(amount(p, BUCKET_OF_WATER), 1);
});

test('Sober-Up within reach throws it', (t) => {
  const { BUCKET_OF_WATER } = core.ItemIdentifiers;
  const p = makePlayer(t, 0, [BUCKET_OF_WATER], [2980, 3196]);
  talk(p, skippyAt(2976, 3196), 3);
  until(p, 'Well, I could dump this bucket of water over him. That would sober him up a little...');
  advance(p);
  choose(p, 1);
  assert.equal(shown(p).text, 'Hey, Skippy!');
});

test('nettle tea used on him starts at the hand-over; the tea goes when the box is continued', (t) => {
  const { NETTLE_TEA } = core.ItemIdentifiers;
  const p = makePlayer(t, 1, [NETTLE_TEA]);
  useItem(p, NETTLE_TEA, skippyAt(2976, 3196));
  assert.deepEqual([shown(p).text, shown(p).expression], ["I've come to give you your tea.", 588]);
  const box = until(p, 'Skippy drinks the tea and clutches his forehead in pain.');
  assert.deepEqual([box.kind, box.item], ['ItemStatementDialogue', NETTLE_TEA]);
  assert.deepEqual([stage(p), amount(p, NETTLE_TEA)], [1, 1]);
  advance(p);
  assert.deepEqual([stage(p), amount(p, NETTLE_TEA)], [2, 0]);
  assert.deepEqual([shown(p).head, shown(p).text], [HUNGOVER, 'Ohhhhh...']);
});

test('Talk-to with the tea in the pack greets him first, then hands it over', (t) => {
  const { NETTLE_TEA } = core.ItemIdentifiers;
  const p = makePlayer(t, 1, [NETTLE_TEA]);
  talk(p, skippyAt(2976, 3196));
  assert.deepEqual([shown(p).text, shown(p).expression], ['Hey, Skippy!', 614]);
  advance(p);
  assert.deepEqual([shown(p).head, shown(p).text], [DAMP, "Gaah! Don't drench me again!"]);
  until(p, 'Skippy drinks the tea and clutches his forehead in pain.');
});

test('Talk-to with the cure completes on continuing "What is it anyway?", with no message or scroll', (t) => {
  const { HANGOVER_CURE } = core.ItemIdentifiers;
  const p = makePlayer(t, 2, [HANGOVER_CURE]);
  const jingles = [];
  p.getPacketSender().sendJingle = (id) => jingles.push(id);
  talk(p, skippyAt(2976, 3196));
  until(p, 'What is it anyway?');
  assert.deepEqual([stage(p), amount(p, HANGOVER_CURE)], [2, 1]);
  advance(p);
  assert.deepEqual([stage(p), amount(p, HANGOVER_CURE)], [3, 0]);
  assert.equal(shown(p).expression, 568);
  advance(p);
  assert.deepEqual([shown(p).head, shown(p).text], [HUNGOVER, 'Gimme!']);
  advance(p);
  assert.deepEqual([shown(p).kind, shown(p).text], ['StatementDialogue', 'Skippy chugs the hangover cure... very impressive.']);
  advance(p);
  assert.equal(shown(p).head, SOBER);
  until(p, "Thanks. I'll be careful.");
  assert.deepEqual(jingles, []);
  assert.deepEqual(p.messages.filter((m) => /miniquest|completed/.test(m)), []);
});

test('the cure used on him is drunk at once', (t) => {
  const { HANGOVER_CURE } = core.ItemIdentifiers;
  const p = makePlayer(t, 2, [HANGOVER_CURE]);
  useItem(p, HANGOVER_CURE, skippyAt(2976, 3196));
  assert.deepEqual([stage(p), amount(p, HANGOVER_CURE)], [3, 0]);
  assert.match(shown(p).text, /^Well Skippy/);
});

test('the post-quest talk and the forlorn boot', (t) => {
  const { FORLORN_BOOT } = core.ItemIdentifiers;
  const p = makePlayer(t, 3, [FORLORN_BOOT]);
  talk(p, skippyAt(2976, 3196));
  assert.deepEqual([shown(p).text, shown(p).expression], ['Hey, Skippy.', 567]);
  advance(p);
  assert.deepEqual([shown(p).head, shown(p).text], [SOBER, 'Hey you!']);
  useItem(p, FORLORN_BOOT, skippyAt(2976, 3196));
  assert.equal(shown(p).text, 'Thanks! Now I have two right boots!');
  assert.equal(amount(p, FORLORN_BOOT), 0);
});

test('using the second water bucket spends it and puts the empty bucket in the first gap', (t) => {
  const { BUCKET, BUCKET_OF_WATER } = core.ItemIdentifiers;
  const p = makePlayer(t, 0, [BUCKET_OF_WATER]);
  const inv = p.getInventory();
  inv.setItem(4, new core.Item(BUCKET_OF_WATER, 1));
  useItem(p, BUCKET_OF_WATER, skippyAt(2976, 3196), 4);
  advance(p);
  advance(p);
  assert.deepEqual([0, 1, 4].map(slot => inv.forSlot(slot).getId()), [BUCKET_OF_WATER, BUCKET, -1]);
  assert.equal(stage(p), 1);
});

test('Skippy drinks the selected tea when its box is continued', (t) => {
  const { NETTLE_TEA } = core.ItemIdentifiers;
  const p = makePlayer(t, 1, [NETTLE_TEA, NETTLE_TEA]);
  useItem(p, NETTLE_TEA, skippyAt(2976, 3196), 1);
  until(p, 'Skippy drinks the tea and clutches his forehead in pain.');
  assert.equal(amount(p, NETTLE_TEA), 2);
  advance(p);
  assert.equal(p.getInventory().forSlot(0).getId(), NETTLE_TEA);
  assert.equal(p.getInventory().forSlot(1).getId(), -1);
  assert.equal(stage(p), 2);
});

test('losing the selected tea before Continue does not spend another bowl or advance', (t) => {
  const { NETTLE_TEA } = core.ItemIdentifiers;
  const p = makePlayer(t, 1, [NETTLE_TEA, NETTLE_TEA]);
  useItem(p, NETTLE_TEA, skippyAt(2976, 3196), 1);
  until(p, 'Skippy drinks the tea and clutches his forehead in pain.');
  p.getInventory().deleteAtSlot(1, 1);
  advance(p);
  assert.equal(amount(p, NETTLE_TEA), 1);
  assert.equal(stage(p), 1);
  assert.equal(shown(p), null);
});

test('using a second ordinary cure spends that cure immediately', (t) => {
  const { HANGOVER_CURE } = core.ItemIdentifiers;
  const p = makePlayer(t, 2, [HANGOVER_CURE, HANGOVER_CURE]);
  useItem(p, HANGOVER_CURE, skippyAt(2976, 3196), 1);
  assert.equal(p.getInventory().forSlot(0).getId(), HANGOVER_CURE);
  assert.equal(p.getInventory().forSlot(1).getId(), -1);
  assert.equal(stage(p), 3);
});

test('using a bottomless cure spends one charge from that bucket even with an ordinary cure', (t) => {
  const { HANGOVER_CURE, BOTTOMLESS_MILK_BUCKET } = core.ItemIdentifiers;
  const p = makePlayer(t, 2, [HANGOVER_CURE, BOTTOMLESS_MILK_BUCKET, BOTTOMLESS_MILK_BUCKET]);
  const bucket = slot => p.getInventory().forSlot(slot);
  for (const slot of [1, 2]) bucket(slot).setMetaValue('bottomless-milk', { uses: 3, type: HANGOVER_CURE });
  useItem(p, BOTTOMLESS_MILK_BUCKET, skippyAt(2976, 3196), 2);
  assert.equal(amount(p, HANGOVER_CURE), 1);
  assert.equal(bucket(1).getMetaValue('bottomless-milk').uses, 3);
  assert.equal(bucket(2).getMetaValue('bottomless-milk').uses, 2);
  assert.equal(stage(p), 3);
});

test('using regular bottomless milk cannot spend a different bucket of cure', (t) => {
  const { HANGOVER_CURE, BUCKET_OF_MILK, BOTTOMLESS_MILK_BUCKET } = core.ItemIdentifiers;
  const p = makePlayer(t, 2, [BOTTOMLESS_MILK_BUCKET, BOTTOMLESS_MILK_BUCKET]);
  const bucket = slot => p.getInventory().forSlot(slot);
  bucket(0).setMetaValue('bottomless-milk', { uses: 3, type: HANGOVER_CURE });
  bucket(1).setMetaValue('bottomless-milk', { uses: 3, type: BUCKET_OF_MILK });
  useItem(p, BOTTOMLESS_MILK_BUCKET, skippyAt(2976, 3196), 1);
  assert.equal(stage(p), 2);
  assert.equal(bucket(0).getMetaValue('bottomless-milk').uses, 3);
  assert.equal(bucket(1).getMetaValue('bottomless-milk').uses, 3);
});
