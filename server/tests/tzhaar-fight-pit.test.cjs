// From server/: node --test tests/tzhaar-fight-pit.test.cjs (after yarn build).
//
// The TzHaar Fight Pit's champion (Wiki: TzHaar_Fight_Pit): the last one standing takes Tokkul
// worth the beaten fighters' combat levels and the red skull for an hour, which goes on a
// teleport of any kind, a change of weapons or armour after leaving the Fight Pits, an overhead
// prayer, logging out, or monster damage.
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { PrayerData } = require('../dist/game/content/PrayerHandler');
const core = PluginManager.getCoreApi();
const FightPits = require('../plugins/minigames/TzhaarFightPits.plugin');
const T = FightPits._test;

const events = {};
const shouldDropHooks = [];
const logoutHooks = [];
const hooks = {};
const removed = [];
const entries = [];
const HUD = (161 << 16) | 8;

before(() => {
  const onCustomEvent = (name, handler) => (events[name] ??= []).push(handler);
  const api = new Proxy({
    core,
    onCustomEvent,
    onPlayerProcess: handler => { hooks.process = handler; },
    emitCustomEvent: (name, { player }) => { if (name === 'fight-pits:entered') entries.push(player); },
    onZoneEnter: (zone, handler) => { if (zone === FightPits.WAITING) hooks.enter ??= handler; },
    onZoneExit: (zone, handler) => { if (zone === FightPits.WAITING) hooks.exit = handler; },
    onPlayerDisconnect: (handler) => { hooks.disconnect = handler; },
    onServerShutdown: (handler) => { hooks.stop = handler; },
    removeNpc: (npc) => removed.push(npc),
    onShouldDropItemsOnDeath: (handler) => shouldDropHooks.push(handler),
    onPlayerLogout: (handler) => logoutHooks.push(handler),
  }, { get: (target, key) => target[key] ?? (() => {}) });
  FightPits.register(api);
});

const ARENA_TILE = [2399, 5150];
const OUTSIDE_PITS = [2440, 5170];

function fighter(name, at = ARENA_TILE) {
  let tile = new core.Location(at[0], at[1], 0);
  const attributes = new Map();
  const player = {
    skullTicks: null, skullIcon: null, hp: 99, registered: true,
    getUsername: () => name, getDisplayName: () => name,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    isRegistered: () => player.registered,
    isPlayer: () => true,
    isNpc: () => false,
    getAsPlayer: () => player,
    getHitpoints: () => player.hp,
    getLocation: () => tile,
    moveTo: (to) => { tile = to; },
    getSkillManager: () => ({ getCombatLevel: () => 100 }),
    getDialogueManager: () => ({ startDialogues: () => {} }),
    setSkullTimer: (ticks) => { player.skullTicks = ticks; },
    setSkullIconOverride: (icon, always) => { player.skullIcon = icon; player.skullIconAlways = always === true; },
    options: [], closed: [], draws: 0,
    getPacketSender: () => ({
      sendPlayerOption: (slot, option, enabled) => player.options.push([slot, option, enabled]),
      closeSubInterface: (uid) => player.closed.push(uid),
      sendSubInterface: (targetUid, groupId) => { player.mount = { targetUid, groupId }; },
      mountSubInterface: (targetUid, groupId) => (player.mount = { targetUid, groupId }),
      getSubInterfaceAt: (uid) => uid === HUD ? player.mount : undefined,
      closeSubInterfaceMount: (mount) => {
        if (mount === player.mount) {
          player.closed.push(mount.targetUid);
          player.mount = undefined;
        }
      },
      getBusyWrites: () => player.writes,
      getVarbit: () => player.busy,
      sendConfig: () => ({ sendString: () => {} }),
      sendString: () => { player.draws++; },
    }),
  };
  return player;
}

/** Clear the shared game between cases that drive it directly. */
function resetPit() {
  T.state.phase = 'idle';
  T.state.ticks = 0;
  T.state.participants.clear();
  T.state.monsters.clear();
  T.state.defeatedLevels = 0;
}

/** A fresh champion, crowned by the game's end. */
function champion(at = ARENA_TILE) {
  const winner = fighter('champ', at);
  T.endGame(winner);
  assert.equal(T.isChampion(winner), true);
  return winner;
}

const skulled = (player) => T.isChampion(player) && player.skullIcon !== null;

test('the last one standing is champion: the red skull for an hour, cosmetic only', () => {
  // Wiki (Skull (status)): the champion's skull "is purely cosmetic and has no effect on gameplay or items kept on death".
  const cycle = core.World.getProcessCycle;
  const winner = champion(OUTSIDE_PITS);
  assert.equal(winner.skullTicks, null, 'the real skull timer is not set: no items lost for it');
  assert.equal(winner.skullIcon, 1);
  assert.equal(winner.skullIconAlways, true, 'drawn without a real skull');
  try {
    const start = cycle.call(core.World);
    core.World.getProcessCycle = () => start + 5999;
    for (let tick = 0; tick < 5999; tick++) core.TaskManager.process();
    hooks.process?.({ player: winner });
    assert.equal(skulled(winner), true, 'still there just short of the hour');
    core.World.getProcessCycle = () => start + 6000;
    core.TaskManager.process();
    hooks.process?.({ player: winner });
    assert.equal(skulled(winner), false, 'gone after an hour');
  } finally {
    core.World.getProcessCycle = cycle;
  }
});

test("losing the champion's skull never clears a real PvP skull", () => {
  const winner = champion();
  winner.skullTicks = 3000; // skulled for attacking a player first
  T.championTeleports({ player: winner, allow: null });
  assert.equal(skulled(winner), false, 'the champion skull goes');
  assert.equal(winner.skullTicks, 3000, 'the PvP skull stays');
});

test('a teleport of any kind takes the skull', () => {
  const winner = champion();
  T.championTeleports({ player: winner, allow: null });
  assert.equal(skulled(winner), false);
});

test('changing weapons or armour takes it only after leaving the pits; ammunition does not', () => {
  const inPits = champion();
  T.championChangesGear({ player: inPits, slot: core.Equipment.WEAPON_SLOT });
  assert.equal(skulled(inPits), true, 'still in the pits');
  const outside = champion(OUTSIDE_PITS);
  T.championChangesGear({ player: outside, slot: core.Equipment.AMMUNITION_SLOT });
  assert.equal(skulled(outside), true, 'ammunition is not weapons or armour');
  const found = { player: outside, slot: core.Equipment.WEAPON_SLOT, allow: null, unprompted: true };
  T.championChangesGear(found);
  assert.equal(skulled(outside), true, "nor is an item that comes by itself (an Ava's device's find)");
  assert.equal(found.allow, false, 'which is not put on');
  T.championChangesGear({ player: outside, slot: core.Equipment.BODY_SLOT });
  assert.equal(skulled(outside), false);
});

test('an overhead prayer takes it; other prayers do not', () => {
  const winner = champion();
  T.championPrays({ player: winner, prayer: PrayerData.PIETY });
  assert.equal(skulled(winner), true, 'Piety has no head icon');
  T.championPrays({ player: winner, prayer: PrayerData.PROTECT_FROM_MELEE });
  assert.equal(skulled(winner), false);
  const smite = champion();
  T.championPrays({ player: smite, prayer: PrayerData.SMITE });
  assert.equal(skulled(smite), false);
});

test('monster damage takes it; another player\'s hit does not', () => {
  const winner = champion();
  T.championHitByMonster({ attacker: fighter('rival'), target: winner, hit: {} });
  assert.equal(skulled(winner), true);
  T.championHitByMonster({ attacker: { isNpc: () => true }, target: winner, hit: {} });
  assert.equal(skulled(winner), false);
});

test('a player who is not the champion is left alone', () => {
  const other = fighter('nobody');
  T.championTeleports({ player: other, allow: null });
  T.championPrays({ player: other, prayer: PrayerData.PROTECT_FROM_MAGIC });
  assert.equal(other.skullTicks, null, 'never touched');
});

test('TzHaar-Mej-Kah toggles combat experience inside the arena', () => {
  const NPC = core.NpcIdentifiers.TZHAAR_MEJ_KAH;
  const enabled = 'If Fight Pit experience gain is curently enabled:';
  const disabled = 'If Fight Pit experience gain is currently disabled:';
  const player = fighter('toggle');
  assert.equal(T.fightPitXpEnabled({ player, npcId: NPC, text: enabled }), true);
  assert.equal(T.fightPitXpEnabled({ player, npcId: NPC, text: disabled }), false);

  T.noteXpPrompt({ player, npcId: NPC, prompt: 'Disable XP gains?' });
  T.chooseXpToggle({ player, npcId: NPC, option: 'Yes.' });
  assert.equal(player.getAttribute(T.XP_DISABLED_ATTRIBUTE), true);
  assert.equal(T.fightPitXpEnabled({ player, npcId: NPC, text: disabled }), true);

  const inside = { player, skill: core.Skill.ATTACK, experience: 100, allow: null };
  T.blockFightPitXp(inside);
  assert.equal(inside.allow, false);
  const nonCombat = { player, skill: core.Skill.COOKING, experience: 100, allow: null };
  T.blockFightPitXp(nonCombat);
  assert.equal(nonCombat.allow, null);

  T.noteXpPrompt({ player, npcId: NPC, prompt: 'Enable XP gains?' });
  T.chooseXpToggle({ player, npcId: NPC, option: 'Yes.' });
  assert.equal(player.getAttribute(T.XP_DISABLED_ATTRIBUTE), false);
  const outside = { player: fighter('outside', OUTSIDE_PITS), skill: core.Skill.ATTACK, experience: 100, allow: null };
  player.setAttribute(T.XP_DISABLED_ATTRIBUTE, true);
  T.blockFightPitXp(outside);
  assert.equal(outside.allow, null, 'nothing is blocked outside the arena');
});

test('a fighter who left the arena is not touched when the game ends', () => {
  resetPit();
  const winner = fighter('winner'), left = fighter('left', [2399, 5172]); // waiting room
  T.state.phase = 'active';
  T.state.participants = new Set([winner, left]);
  T.endGame(winner);
  assert.equal(T.state.participants.size, 0, 'the game is cleared');
  assert.deepEqual(left.options, [], 'no player option is sent where they are now');
  assert.deepEqual(left.closed, [], 'another activity\'s HUD is not closed');
  assert.deepEqual([left.getLocation().getX(), left.getLocation().getY()], [2399, 5172]);
});

test('an abandoned game with no winner clears everyone out of the arena', () => {
  resetPit();
  const a = fighter('a'), b = fighter('b');
  T.state.phase = 'active';
  T.state.participants = new Set([a, b]);
  T.endGame(null);
  for (const player of [a, b]) {
    assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [2399, 5170]);
  }
  assert.equal(T.state.participants.size, 0);
  assert.equal(T.state.phase, 'idle');
});

test('a disconnect forfeits: the remaining fighter wins without counting the leaver as defeated', () => {
  resetPit();
  const leaver = fighter('leaver'), winner = fighter('winner');
  T.state.phase = 'active';
  T.state.participants = new Set([leaver, winner]);
  T.enterArena({ player: leaver });
  T.forfeitFight(leaver);
  assert.equal(T.state.phase, 'idle', 'the last fighter wins');
  assert.equal(T.state.participants.size, 0);
  assert.equal(winner.getAttribute(T.TOKKUL_OWED_ATTRIBUTE), 0, 'a forfeit is not a kill and pays no Tokkul for it');
  assert.deepEqual([winner.getLocation().getX(), winner.getLocation().getY()], ARENA_TILE, 'the winner stays');
  assert.deepEqual([leaver.getLocation().getX(), leaver.getLocation().getY()], [2399, 5170], 'the leaver is restored');
  assert.equal(leaver.closed.at(-1), (161 << 16) | 8, 'the leaver\'s HUD is closed');
});

test('a forfeit outside an active game changes nothing', () => {
  resetPit();
  const player = fighter('idle');
  T.forfeitFight(player);
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], ARENA_TILE);
  assert.equal(T.state.phase, 'idle');
});

test('the last fighter killed stays in the arena for pitDeath, so they keep their items', () => {
  resetPit();
  const winner = fighter('winner'), loser = fighter('loser');
  loser.hp = 0; // The killing blow has landed; the death task runs four ticks later.
  T.state.phase = 'active';
  T.state.participants = new Set([winner, loser]);
  T.endGame(winner);
  assert.deepEqual([loser.getLocation().getX(), loser.getLocation().getY()], ARENA_TILE,
    'restoring them mid-death would move them out from under pitDeath and cost them their items');
  const drop = { player: loser, shouldDrop: true };
  for (const handler of shouldDropHooks) handler(drop);
  assert.equal(drop.shouldDrop, false, 'safe death still applies');
  assert.equal(T.state.participants.size, 0);
});

test('a fighter who logs out of the arena is saved in the waiting room', () => {
  resetPit();
  const player = fighter('leaver');
  player.registered = false; // MobileList.removes() unregisters before onRemove fires the hook.
  for (const handler of logoutHooks) handler({ player });
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [2399, 5170],
    'the save must not keep them in the arena');
  assert.deepEqual(player.options, [], 'no packets are sent to a player who has gone');
  assert.deepEqual(player.closed, []);
});

test('no preset in the waiting room or the arena: the Fight Pits are fought in your own gear', () => {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const player = new Player(null);
  const ask = (x, y) => {
    player.setLocation(new core.Location(x, y, 0));
    const request = { player, allow: true, message: null };
    for (const handler of events['presets:can-use'] ?? []) handler(request);
    return [request.allow, request.message];
  };
  const refused = [false, 'Leave the Fight Pits before loading a preset.'];
  assert.deepEqual(ask(2399, 5172), refused, 'the waiting room');
  assert.deepEqual(ask(...ARENA_TILE), refused, 'the arena');
  assert.deepEqual(ask(...OUTSIDE_PITS), [true, null], 'the rest of Mor Ul Rek');
});

let cycle = 100;
function lobby(t) {
  resetPit();
  const a = fighter('a', [2399, 5170]), b = fighter('b', [2400, 5170]);
  t.mock.method(core.World, 'getProcessCycle', () => ++cycle);
  for (const player of [a, b]) hooks.enter({ player });
  t.after(() => {
    for (const player of [a, b]) {
      player.moveTo(new core.Location(...OUTSIDE_PITS, 0));
      hooks.exit({ player });
    }
    resetPit();
  });
  T.processPits({ player: a });
  assert.equal(T.state.phase, 'countdown');
  return { a, b };
}

function play(player) {
  for (const handler of events['gameframe:ready'] ?? []) handler({ player });
}

test('Play redraws the owned HUD and exit closes the new lifetime', (t) => {
  const { a } = lobby(t);
  const old = a.mount;
  play(a);
  assert.notEqual(a.mount, old);
  assert.equal(a.draws, 2);
  a.moveTo(new core.Location(...OUTSIDE_PITS, 0));
  hooks.exit({ player: a });
  assert.deepEqual(a.closed, [HUD]);
  play(a);
  assert.equal(a.mount, undefined);
});

for (const groupId of [373, 999]) {
  test('a replacement HUD survives updates, Play and exit, group ' + groupId, (t) => {
    const { a } = lobby(t);
    const replacement = a.getPacketSender().mountSubInterface(HUD, groupId);
    const previous = T.state.champion;
    t.after(() => { T.state.champion = previous; });
    T.state.champion = 'changed';
    const before = a.draws;
    T.processPits({ player: a });
    play(a);
    assert.equal(a.draws, before);
    a.moveTo(new core.Location(...OUTSIDE_PITS, 0));
    hooks.exit({ player: a });
    assert.equal(a.mount, replacement);
    assert.deepEqual(a.closed, []);
  });
}

test('a waiting disconnect cancels the countdown even before unregistering', (t) => {
  const { a, b } = lobby(t);
  hooks.disconnect({ player: b });
  assert.equal(T.state.phase, 'idle');
  T.processPits({ player: a });
  assert.equal(T.state.phase, 'idle');
  assert.deepEqual(b.closed, [HUD]);
  hooks.enter({ player: b });
  T.processPits({ player: a });
  assert.equal(T.state.phase, 'countdown');
});

for (const [reason, interrupt] of Object.entries({
  teleport: p => { p.getTeleportSerial = () => 1; },
  forced: p => { p.getForceMovementGeneration = () => 1; },
  lock: p => { p.getMovementQueue = () => ({ getBlockMovementGeneration: () => 1 }); },
  busy: p => { p.writes = 1; },
  death: p => { p.hp = 0; },
  leaving: p => { p.isLeavingWorld = () => true; },
  movement: p => p.moveTo(new core.Location(...OUTSIDE_PITS, 0)),
})) {
  test('Play cannot erase a countdown interruption from ' + reason, (t) => {
    const { a, b } = lobby(t);
    interrupt(b);
    play(b);
    T.processPits({ player: a });
    assert.equal(T.state.phase, 'idle');
    assert.equal(T.state.participants.size, 0);
  });
}

test('shutdown ends a round once, preserves safe death and resumes after cancellation', (t) => {
  const { a, b } = lobby(t);
  for (const player of [a, b]) player.moveTo(new core.Location(...ARENA_TILE, 0));
  b.hp = 0;
  T.state.participants = new Set([a, b]);
  T.state.phase = 'active';
  const npc = {};
  T.state.monsters.add(npc);
  hooks.stop({});
  hooks.stop({});
  assert.equal(T.state.phase, 'idle');
  assert.equal(T.state.participants.size, 0);
  assert.equal(T.state.monsters.size, 0);
  assert.equal(removed.filter(item => item === npc).length, 1);
  assert.equal(a.getLocation().getY(), 5170);
  assert.equal(b.getLocation().getY(), 5150);
  assert.equal(T.isChampion(a), false);
  assert.equal(a.getAttribute(T.TOKKUL_OWED_ATTRIBUTE), undefined);
  T.processPits({ player: a });
  assert.equal(a.mount?.groupId, 373);
  assert.equal(entries.filter(player => player === a).length, 1);
});

test('the final zone exits release monsters without a further observer tick', (t) => {
  const { a, b } = lobby(t);
  T.state.phase = 'active';
  T.state.participants = new Set([a, b]);
  const npc = {};
  T.state.monsters.add(npc);
  for (const player of [a, b]) {
    player.moveTo(new core.Location(...OUTSIDE_PITS, 0));
    T.leaveArena({ player });
  }
  assert.equal(T.state.phase, 'idle');
  assert.equal(T.state.participants.size, 0);
  assert.equal(removed.filter(item => item === npc).length, 1);
  assert.equal(T.isChampion(a) || T.isChampion(b), false);
});

test('an unrelated player has no global pit processing', (t) => {
  const submit = t.mock.method(core.TaskManager, 'submit');
  const other = fighter('elsewhere', OUTSIDE_PITS);
  hooks.process?.({ player: other });
  assert.equal(hooks.process, undefined);
  assert.equal(other.mount, undefined);
  assert.equal(submit.mock.callCount(), 0);
});
