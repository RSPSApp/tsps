// Lunar Diplomacy's Dream World: each challenge's loc clicked inside the player's own copy, with a real player,
// the object-action packet path and World processing (rsprox recording of a full run, rev 243).
// From server/: node --test tests/lunar-dream-challenges.test.cjs (after yarn build).
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { createLunarDream, FLOOR_PATHS, DICE_FLIPPED } = require('../plugins/quests/lunardiplomacy/Dream.LunarDiplomacy');

const VARS_ATTRIBUTE = 'quest.lunar_diplomacy.dream-vars';
const STAGES = { DREAM: 165, BEING: 170, FIGHT: 175, DEFEATED: 180 };
let core, Dream;
const stages = new WeakMap();

before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PluginManager.getCoreApi();
  const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
  new NpcDefinitionLoader().load();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(1763, 5087);
  core.RegionManager.loadMapFiles(2074, 3911);
  const api = PluginManager.createApi('LunarDreamChallenges');
  Dream = createLunarDream(api, {
    quest: null,
    stageOf: (player) => stages.get(player) ?? 0,
    setStage: (player, value) => stages.set(player, value),
    stages: STAGES,
    extinguishBrazier() {},
    hasAnyAxe: () => true,
    legacyChallengesAttribute: 'quest.lunar_diplomacy.challenges',
  });
});

async function enterDream(t, username, vars = {}) {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const channel = { kind: 'test', binaryTransport: true, isOpen: () => true,
    send: () => true, close() {}, onData() {}, onClose() {}, onError() {} };
  const session = new PlayerSession(channel);
  const p = new Player(session); session.setPlayer(p);
  p.setUsername(username); p.setLocation(new core.Location(2074, 3911, 0));
  p.setNeedsPlacement(false); p.setRunning(false);
  for (const skill of [core.Skill.HITPOINTS, core.Skill.AGILITY]) {
    p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  }
  t.mock.method(p, 'onAdd', () => {}); t.mock.method(p, 'onRemove', () => {});
  const messages = [];
  const send = p.sendMessage.bind(p);
  t.mock.method(p, 'sendMessage', (message) => { messages.push(message); return send(message); });
  assert.equal(core.World.getPlayers().add(p), true); core.World.refreshActiveRegions();
  const turn = (ticks = 1) => { for (let i = 0; i < ticks; i++) { core.World.process(); session.flushPackets(); } };
  t.after(() => {
    PluginManager.emitPlayerLogout({ player: p, username: p.getUsername() });
    core.TaskManager.cancelTasks(p); core.TaskManager.cancelTasks(p.getIndex());
    core.World.getPlayers().remove(p); core.World.refreshActiveRegions();
  });
  stages.set(p, STAGES.BEING);
  p.setAttribute(VARS_ATTRIBUTE, vars);
  Dream.enter(p);
  turn(10);
  assert.equal(Dream.inDream(p), true, 'the brazier opens the dream copy');
  const area = p.getPrivateArea();
  const tile = (x, y) => area.sourceTile(x, y, 2);
  const here = () => area.toSource(p.getLocation());
  const { MapObjects } = require('../dist/game/entity/impl/object/MapObjects');
  const objectAt = (x, y, id) => MapObjects.getPrivateArea(p, id, tile(x, y)) ?? undefined;
  const stand = (x, y) => { p.moveTo(tile(x, y)); p.setNeedsPlacement(false); turn(); };
  const { ObjectActionPacketListener } = require('../dist/net/packet/impl/ObjectActionPacketListener');
  const click = (x, y, id, option) => {
    const object = objectAt(x, y, id);
    assert.ok(object, `loc ${id} stands at ${x},${y} in the copy`);
    new ObjectActionPacketListener().executeAction(p, id, object.getLocation().getX(), object.getLocation().getY(), 1, option);
  };
  const vars_ = () => p.getAttribute(VARS_ATTRIBUTE) ?? {};
  return { p, area, turn, here, stand, click, objectAt, messages, vars: vars_ };
}

test('the island platform throws the player back to the centre island', async (t) => {
  const { turn, here, stand, click } = await enterDream(t, 'lunar-platform');
  stand(1787, 5066);
  click(1787, 5067, 16633, 'Step-on');
  turn(12);
  assert.deepEqual([here().getX(), here().getY()], [1768, 5080]);
});

test('a hurdle is jumped from the row south of it, two tiles north', async (t) => {
  t.mock.method(Math, 'random', () => 0);
  const { p, turn, here, stand, click } = await enterDream(t, 'lunar-hurdle');
  core_emit(p, 'YcUAR4');
  turn(11);
  stand(1787, 5084);
  click(1786, 5085, 16600, 'Jump-over');
  turn(4);
  assert.deepEqual([here().getX(), here().getY()], [1787, 5086]);
});

test('a kicked die settles on its other face three ticks later', async (t) => {
  const { turn, stand, click, vars } = await enterDream(t, 'lunar-dice', { 2411: 20 });
  stand(1735, 5065);
  click(1735, 5064, 17019, 'Roll');
  turn(3);
  assert.equal(vars()[2399], 6, 'the die is rolling');
  turn(1);
  assert.equal(vars()[2399], 5, 'die 1 flipped (DICE_FLIPPED[0])');
});

test('a real puff in the north row is jumped onto from the north edge', async (t) => {
  const path = FLOOR_PATHS[0];
  const vars = { 2412: path[0], 2413: path[1], 2414: path[2], 2415: path[3] };
  assert.equal((path[0] >> 7) & 1, 1, 'path 0 has a real puff at 1731,5106');
  const { turn, here, stand, click, messages } = await enterDream(t, 'lunar-puff', vars);
  stand(1731, 5108);
  click(1731, 5106, 16638, 'Jump-to');
  turn(8);
  assert.ok(!messages.includes("I can't reach that!"));
  assert.deepEqual([here().getX(), here().getY()], [1731, 5106]);
});

test('an own dream tree gives a log, falls for 39 ticks, and the log goes on the pile', async (t) => {
  const { p, turn, stand, click, objectAt, messages } = await enterDream(t, 'lunar-trees');
  core_emit(p, 'LWBOM9');
  stand(1751, 5107);
  click(1751, 5108, 16604, 'Chop');
  for (let tick = 0; tick < 12 && p.getInventory().getAmount(9067) === 0; tick++) turn();
  assert.equal(p.getInventory().getAmount(9067), 1);
  assert.ok(messages.includes('You get some strange logs.'));
  assert.ok(objectAt(1751, 5108, 16605), 'the tree is a stump');
  assert.equal(objectAt(1751, 5108, 16604), undefined);
  turn(39);
  assert.ok(objectAt(1751, 5108, 16604), 'the tree stands again 39 ticks later');
  stand(1759, 5109);
  click(1759, 5110, 15586, 'Deposit');
  turn(4);
  assert.ok(messages.includes('You deposited 1 logs, giving you 1 in total.'));
  assert.equal(p.getInventory().getAmount(9067), 0);
});

test('equipping in the dream is refused, as removing is', async (t) => {
  const { p } = await enterDream(t, 'lunar-equip');
  const item = new core.Item(1277, 1);
  assert.equal(PluginManager.emitCanEquip(p, core.Equipment.WEAPON_SLOT, item), false);
  assert.equal(PluginManager.emitCanUnequip(p, core.Equipment.WEAPON_SLOT, item), false);
});

test('a second visit keeps the number and dice counts', async (t) => {
  const vars = { 2406: 3, 2416: 1, 2417: 5, 2410: 2, 2411: 18, 2399: 5 };
  const { vars: now } = await enterDream(t, 'lunar-revisit', vars);
  for (const [varbit, value] of Object.entries(vars)) assert.equal(now()[varbit], value, `varbit ${varbit}`);
});

const FLUKE_LINE = /^(?:Well Done! The next number is: \d+|You've done it!)/;
const DICE = [[1735, 5064], [1732, 5060], [1739, 5060], [1739, 5067], [1732, 5067], [1737, 5063]];
/** The dice to turn over for the target, each die being on its first face or its flipped one. */
function diceToTurn(vars) {
  const top = (k, flipped) => ((k + (flipped ? DICE_FLIPPED[k] : 0)) % 6) + 1;
  for (let mask = 0; mask < 64; mask++) {
    const flips = DICE.map((_, k) => Boolean((mask >> k) & 1));
    if (flips.reduce((sum, flipped, k) => sum + top(k, flipped), 0) !== vars[2411]) continue;
    return DICE.map((_, k) => k).filter((k) => flips[k] !== Boolean(vars[2399 + k]));
  }
  throw new Error(`no dice make ${vars[2411]}`);
}

test('every right number of the dice brings up Fluke, with another die already clicked', async (t) => {
  const { p, turn, stand, click, vars, messages } = await enterDream(t, 'lunar-dice-rounds', { 2411: 16 }); // the sixth die alone, with the first clicked next
  for (let round = 1; round <= 5; round++) {
    const dice = diceToTurn(vars());
    for (const k of dice) {
      const [x, y] = DICE[k];
      stand(x, y + 1);
      click(x, y, 17019 + k, 'Roll');
      turn(k === dice.at(-1) ? 1 : 8); // the far die is clicked while the last one still rolls
    }
    const far = { 5: 0, 1: 3 }[dice.at(-1)] ?? 1;
    click(...DICE[far], 17019 + far, 'Roll');
    turn(8);
    assert.equal(vars()[2410], round);
    assert.match(p.getDialogueManager().getCurrent()?.getText?.() ?? p.getDialogueManager().getCurrent()?.text ?? '', FLUKE_LINE, `round ${round}`);
    if (round === 5) break;
    assert.equal(messages.filter((line) => line.startsWith('The next number is')).length, round);
    assert.equal(vars()[2399 + far] ?? 0, 0, 'the other die was not kicked while Fluke talks');
  }
});

test('a die kicked between the settle and the read of the right sum does not lose the round', async (t) => {
  const { p, turn, stand, click, vars } = await enterDream(t, 'lunar-dice-quick-kick', { 2411: 27 });
  const dice = diceToTurn(vars());
  for (const k of dice) {
    const [x, y] = DICE[k];
    stand(x, y + 1);
    click(x, y, 17019 + k, 'Roll');
    turn(k === dice.at(-1) ? 3 : 8);
  }
  assert.ok(p.getMovementQueue().isMovementBlocked(), 'held until the sum is read');
  const next = dice.at(-1) === 1 ? 3 : 1;
  stand(DICE[next][0], DICE[next][1] + 1);
  click(...DICE[next], 17019 + next, 'Roll');
  turn(10);
  assert.equal(vars()[2410], 1);
  assert.equal(p.getMovementQueue().isMovementBlocked(), false, 'and let go after it');
});

test('a false puff drops the player back to the start only after the jump has been drawn', async (t) => {
  const path = FLOOR_PATHS[0];
  assert.equal((path[2] >> 7) & 1, 0, 'path 0 has a false puff at 1737,5106');
  const { p, turn, here, stand, click } = await enterDream(t, 'lunar-false-puff', { 2412: path[0], 2413: path[1], 2414: path[2], 2415: path[3] });
  const played = [];
  const perform = p.performAnimation.bind(p);
  t.mock.method(p, 'performAnimation', (animation) => { played.push(animation.getId()); return perform(animation); });
  const jump = () => {
    stand(1737, 5108);
    click(1737, 5106, 16638, 'Jump-to');
    for (let i = 0; i < 6 && here().getY() === 5108; i++) turn();
    assert.deepEqual([here().getX(), here().getY()], [1737, 5106]);
  };
  jump();
  const start = p.getForceMovement()?.getStart();
  if (start) assert.equal(p.getPrivateArea().toSource(start).getY(), 5108, 'the slide starts where the player stood');
  turn(3);
  assert.deepEqual([here().getX(), here().getY()], [1737, 5106], 'still on the puff while the 85-cycle slide is drawn');
  assert.ok(played.includes(4366), 'and falls');
  turn(4);
  assert.deepEqual([here().getX(), here().getY()], [1736, 5112]);
  jump();
});

test('a puff too far to jump to says so', async (t) => {
  const path = FLOOR_PATHS[0];
  const { turn, stand, here, click, messages } = await enterDream(t, 'lunar-far-puff', { 2412: path[0], 2413: path[1], 2414: path[2], 2415: path[3] });
  stand(1731, 5106);
  click(1731, 5100, 16638, 'Jump-to');
  turn(4);
  assert.ok(messages.includes("I can't reach that!"));
  assert.deepEqual([here().getX(), here().getY()], [1731, 5106]);
});

test('the Perceptive faces his tree, fells it and faces his pile', async (t) => {
  const { p, area, turn, objectAt } = await enterDream(t, 'lunar-his-trees');
  core_emit(p, 'LWBOM9');
  const his = () => [...core.World.getNpcsOwnedBy?.(p) ?? core.World.getNpcs()].find((npc) => npc?.getId?.() === 781 && area.contains(npc.getLocation()));
  const faced = () => { const at = his().getPositionToFace(); return at && [area.toSource(at).getX(), area.toSource(at).getY()]; };
  const at = () => [area.toSource(his().getLocation()).getX(), area.toSource(his().getLocation()).getY()];
  turn(15);
  assert.deepEqual(at(), [1767, 5113]);
  assert.deepEqual(faced(), [1767, 5114]);
  turn(5);
  assert.ok(objectAt(1767, 5114, 16605), 'his tree is a stump');
  turn(20);
  assert.deepEqual(at(), [1761, 5113]);
  assert.deepEqual(faced(), [1760, 5113]);
  turn(9);
  assert.ok(objectAt(1767, 5114, 16604), 'his tree stands again 29 ticks after it fell');
});

test('the Perceptive reaches his tree with the player standing in his way', async (t) => {
  t.mock.method(Math, 'random', () => 0.3); // his second tree: 1769,5112
  const { p, area, turn, stand, objectAt } = await enterDream(t, 'lunar-in-his-way');
  stand(1766, 5112);
  core_emit(p, 'LWBOM9');
  turn(39 + 25 + 1);
  const his = [...core.World.getNpcsOwnedBy?.(p) ?? core.World.getNpcs()].find((npc) => npc?.getId?.() === 781 && area.contains(npc.getLocation()));
  assert.deepEqual([area.toSource(his.getLocation()).getX(), area.toSource(his.getLocation()).getY()], [1768, 5112]);
  turn(5);
  assert.ok(objectAt(1769, 5112, 16605));
});

test('a failed hurdle leaves the player facing the hurdle', async (t) => {
  t.mock.method(Math, 'random', () => 0.99);
  const { p, turn, stand, click } = await enterDream(t, 'lunar-shock');
  core_emit(p, 'YcUAR4');
  turn(11);
  stand(1787, 5084);
  const moves = [];
  const set = p.setForceMovement.bind(p);
  t.mock.method(p, 'setForceMovement', (move) => { if (move) moves.push(move.getDirection()); return set(move); });
  click(1786, 5085, 16600, 'Jump-over');
  turn(6);
  assert.deepEqual(moves, [0, 0], 'north over the hurdle and north on the way back');
});

function core_emit(player, stepId) {
  PluginManager.emitCustomEvent("npc-dialogue:action", { player, stepId, handled: false });
}

const npcIn = (area, ...ids) => [...core.World.getNpcs()].find((npc) => ids.includes(npc?.getId?.()) && area.contains(npc.getLocation()));

test('the Expert walks up his lane a tile every four ticks, not facing the player', async (t) => {
  const { area, p, turn } = await enterDream(t, 'lunar-expert');
  const expert = npcIn(area, 780);
  expert.setPositionToFace(p.getLocation());
  const steps = [];
  let ticks = 0;
  const plain = expert.teleportInView.bind(expert);
  t.mock.method(expert, 'teleportInView', (to) => { steps.push([ticks, area.toSource(to).getY()]); return plain(to); });
  core_emit(p, 'YcUAR4');
  turn(11);
  assert.ok(!expert.getPositionToFace?.(), 'his facing is cleared');
  for (ticks = 11; ticks < 27; ticks++) turn();
  assert.deepEqual(steps.slice(0, 3).map(([, y]) => y), [5082, 5083, 5084]);
  assert.deepEqual([steps[1][0] - steps[0][0], steps[2][0] - steps[1][0]], [4, 4]);
});

test('Me speaks in the fight, and the player answers', async (t) => {
  const { p, area, turn, messages } = await enterDream(t, 'lunar-me');
  stages.set(p, STAGES.FIGHT);
  t.mock.method(Math, 'random', () => 0);
  p.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  const said = [];
  const say = p.forceChat.bind(p);
  t.mock.method(p, 'forceChat', (line) => { said.push(line); return say(line); });
  PluginManager.emitCustomEvent('npc-dialogue:choice', { player: p, npcId: 777, option: "Of course. I'm ready." });
  turn(20);
  assert.ok(messages.includes('Me : Are you me? Am I you?'));
  assert.ok(said.includes('Leave me alone... Me...'));
});
