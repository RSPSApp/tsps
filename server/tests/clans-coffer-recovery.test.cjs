// Run after `yarn build`: node --test tests/clans-coffer-recovery.test.cjs
// The coffer and a player's coins live in two stores that commit separately. Each case stops at a
// point a crash could: real plugins, Player, Inventory and PlayerSave, with clans.json reloaded from
// disk. A snapshot taken earlier stands for the last player save to reach the database.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { before, after, test } = require('node:test');
const savesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'clans-saves-'));
process.env.PLAYER_SAVE_DATABASE_PATH = path.join(savesDir, 'players.sqlite');
process.env.PLAYER_SAVE_IMPORT_LEGACY_JSON = '0';
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const Core = require('../plugins/interface/clans/Core.Clans');
const Hall = require('../plugins/interface/clans/Hall.Clans');
const Store = require('../plugins/interface/clans/Store.Clans');

const { DatabaseSync } = require('node:sqlite');

const COINS = 995;
const COFFER_SIDE = 697;
const COFFER = 696;
const DEPOSIT_ALL = 10;
const WITHDRAW_ALL = 12;

let core;
let PlayerSave;
let dir;
let next = 1900;
let serial = 0;

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clans-coffer-'));
  process.env.TSPS_CLANS_FILE = path.join(dir, 'clans.json');
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  ({ PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave'));
});

after(() => {
  PM.emitServerShutdown({});
  delete process.env.TSPS_CLANS_FILE;
  fs.rmSync(dir, { recursive: true, force: true });
  // The backend keeps its database open until exit, and Windows won't delete it before then.
  process.once('exit', () => {
    try {
      fs.rmSync(savesDir, { recursive: true, force: true });
    } catch {
      // Left in the temp directory.
    }
  });
});

function newPlayer(name) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(name);
  player.setRegistered(true);
  player.setLocation(new core.Location(1749, 5470, 0));
  player.needsPlacement = false;
  return player;
}

/** An owner in their hall with the coffer open, holding these coins. */
function atCoffer(coins) {
  serial += 1;
  const name = `cofferer${serial}`;
  const player = newPlayer(name);
  if (coins) player.getInventory().adds(COINS, coins);
  Core.createClan(`Coffer ${serial}`, [player]);
  Hall.enterOwn({ player });
  Hall.useCoffer({ player });
  return { player, name, clanName: `Coffer ${serial}` };
}

const click = (player, groupId, childId) => Hall.clickCoffer({ player, groupId, childId });

/** What's durable right now, as a crash would leave it. */
function crash(playerSave, name, clanName) {
  Store.reset();
  const restarted = newPlayer(name);
  playerSave.applyToPlayer(restarted);
  Hall.recoverCoffer(restarted);
  return { restarted, clan: Store.byName(clanName) };
}

const coinsOf = (player) => player.getInventory().getAmount(COINS);
const onDisk = (clanName) => JSON.parse(fs.readFileSync(process.env.TSPS_CLANS_FILE, 'utf8')).clans.find((clan) => clan.name === clanName);
const settled = () => new Promise((resolve) => setImmediate(resolve));

/** What the row in SQLite holds, ignoring anything still waiting for the writer. */
function freshBackend() {
  const { SqlitePlayerPersistence } = require('../plugins/persistence/SqlitePlayerPersistence.plugin');
  return new SqlitePlayerPersistence();
}

/** Holds SQLite's write lock, so the writer can't commit until release. */
function holdWrites() {
  const lock = new DatabaseSync(process.env.PLAYER_SAVE_DATABASE_PATH);
  lock.exec('BEGIN IMMEDIATE');
  return () => {
    lock.exec('ROLLBACK');
    lock.close();
  };
}

test('a deposit lost from the player save comes back out of the coffer, so nothing is duplicated', () => {
  const { player, name, clanName } = atCoffer(1000000);
  const lastSave = PlayerSave.fromPlayer(player);
  click(player, COFFER_SIDE, DEPOSIT_ALL);
  assert.equal(coinsOf(player), 0);
  const { restarted, clan } = crash(lastSave, name, clanName);
  assert.equal(coinsOf(restarted), 1000000);
  assert.equal(clan.coffer, 0);
  assert.deepEqual(clan.cofferJournal, []);
});

test('a deposit the player save has stays deposited, so nothing is destroyed', async () => {
  const { player, name, clanName } = atCoffer(1000000);
  click(player, COFFER_SIDE, DEPOSIT_ALL);
  const { restarted, clan } = crash(PlayerSave.fromPlayer(player), name, clanName);
  assert.equal(coinsOf(restarted), 0);
  assert.equal(clan.coffer, 1000000);
  await core.GameConstants.PLAYER_PERSISTENCE.flush();
  await settled();
  assert.deepEqual(clan.cofferJournal, [], 'settled');
});

test('a logout save still waiting for SQLite keeps its entry, so a crash then still reconciles', async () => {
  const backend = core.GameConstants.PLAYER_PERSISTENCE;
  const { player, name, clanName } = atCoffer(1000000);
  backend.save(player, 'start');
  await backend.flush();
  const release = holdWrites();
  try {
    click(player, COFFER_SIDE, DEPOSIT_ALL);
    await settled();
    backend.save(player, 'logout');
    const relogged = newPlayer(name);
    backend.load(name).applyToPlayer(relogged);
    assert.equal(coinsOf(relogged), 0, 'the load sees the unwritten save');
    Hall.recoverCoffer(relogged);
    await settled();
    assert.equal(onDisk(clanName).cofferJournal.length, 1, 'so the entry stays');
    assert.equal(onDisk(clanName).coffer, 1000000);

    // The crash: only the row and the clan file are left.
    const durable = freshBackend();
    Store.reset();
    const restarted = newPlayer(name);
    durable.load(name).applyToPlayer(restarted);
    assert.equal(coinsOf(restarted), 1000000, 'the row never got the deposit');
    Hall.recoverCoffer(restarted);
    assert.equal(coinsOf(restarted), 1000000);
    assert.equal(onDisk(clanName).coffer, 0, 'one million in total, not two');
    assert.deepEqual(onDisk(clanName).cofferJournal, []);
    durable.database.close();
  } finally {
    release();
  }
  await backend.flush();
});

test('once the writer commits the save, the entry goes', async () => {
  const backend = core.GameConstants.PLAYER_PERSISTENCE;
  const { player, name, clanName } = atCoffer(1000000);
  backend.save(player, 'start');
  await backend.flush();
  const release = holdWrites();
  click(player, COFFER_SIDE, DEPOSIT_ALL);
  await settled();
  backend.save(player, 'logout');
  const relogged = newPlayer(name);
  backend.load(name).applyToPlayer(relogged);
  Hall.recoverCoffer(relogged);
  await settled();
  assert.equal(onDisk(clanName).cofferJournal.length, 1);
  release();
  await backend.flush();
  await settled();
  assert.deepEqual(onDisk(clanName).cofferJournal, []);
  assert.equal(onDisk(clanName).coffer, 1000000);
});

test('another character of the same name leaves the entry alone', async () => {
  const backend = core.GameConstants.PLAYER_PERSISTENCE;
  const { player, name, clanName } = atCoffer(1000000);
  click(player, COFFER_SIDE, DEPOSIT_ALL);
  backend.save(player, 'logout');
  await backend.flush();
  await settled();

  const league = newPlayer(name);
  league.setProfile('league');
  Hall.recoverCoffer(league);
  await backend.flush();
  await settled();
  assert.equal(onDisk(clanName).coffer, 1000000, 'the main character\'s deposit stands');
  assert.equal(onDisk(clanName).cofferJournal.length, 1);
  assert.equal(onDisk(clanName).cofferJournal[0].profile, 'main');

  const main = newPlayer(name);
  backend.load(name).applyToPlayer(main);
  Hall.recoverCoffer(main);
  await backend.flush();
  await settled();
  assert.equal(onDisk(clanName).coffer, 1000000);
  assert.deepEqual(onDisk(clanName).cofferJournal, [], 'its own login settles it');
});

test('a league character\'s lost transfer undoes only that character\'s', async () => {
  const backend = core.GameConstants.PLAYER_PERSISTENCE;
  const { player: league, name, clanName } = atCoffer(1000);
  league.setProfile('league');
  const lastSave = PlayerSave.fromPlayer(league);
  click(league, COFFER_SIDE, DEPOSIT_ALL);
  await settled();
  const main = newPlayer(name);
  Hall.recoverCoffer(main);
  assert.equal(onDisk(clanName).coffer, 1000, 'the main character\'s login changes nothing');
  Store.reset();
  const restarted = newPlayer(name);
  restarted.setProfile('league');
  lastSave.applyToPlayer(restarted);
  Hall.recoverCoffer(restarted);
  assert.equal(coinsOf(restarted), 1000);
  assert.equal(onDisk(clanName).coffer, 0);
  await backend.flush();
});

test('a withdrawal lost from the player save goes back into the coffer, and one saved stays out', () => {
  const lost = atCoffer(0);
  Store.byName(lost.clanName).coffer = 1000;
  Store.save();
  const lastSave = PlayerSave.fromPlayer(lost.player);
  click(lost.player, COFFER, WITHDRAW_ALL);
  assert.equal(coinsOf(lost.player), 1000);
  const undone = crash(lastSave, lost.name, lost.clanName);
  assert.equal(coinsOf(undone.restarted), 0);
  assert.equal(undone.clan.coffer, 1000);

  const kept = atCoffer(0);
  Store.byName(kept.clanName).coffer = 1000;
  Store.save();
  click(kept.player, COFFER, WITHDRAW_ALL);
  const stayed = crash(PlayerSave.fromPlayer(kept.player), kept.name, kept.clanName);
  assert.equal(coinsOf(stayed.restarted), 1000);
  assert.equal(stayed.clan.coffer, 0);
});

test('only what came after the last save is undone, and numbers can be used again', () => {
  const { player, name, clanName } = atCoffer(3000000);
  const deposit = () => click(player, COFFER_SIDE, 7); // 1,000,000
  deposit();
  const lastSave = PlayerSave.fromPlayer(player);
  deposit();
  deposit();
  const { restarted, clan } = crash(lastSave, name, clanName);
  assert.equal(coinsOf(restarted), 2000000);
  assert.equal(clan.coffer, 1000000);
  Hall.enterOwn({ player: restarted });
  Hall.useCoffer({ player: restarted });
  click(restarted, COFFER_SIDE, 7);
  assert.equal(clan.coffer, 2000000);
  const again = crash(PlayerSave.fromPlayer(restarted), name, clanName);
  assert.equal(coinsOf(again.restarted), 1000000);
  assert.equal(again.clan.coffer, 2000000);
});

test('a deposit others have already spent is made up from the depositor', () => {
  const { player, name, clanName } = atCoffer(1000000);
  const lastSave = PlayerSave.fromPlayer(player);
  click(player, COFFER_SIDE, DEPOSIT_ALL);
  const clan = Store.byName(clanName);
  clan.coffer = 400000; // another member took 600,000, which their own save has
  Store.save();
  const { restarted, clan: reloaded } = crash(lastSave, name, clanName);
  assert.equal(reloaded.coffer, 0);
  assert.equal(coinsOf(restarted), 400000, '1,000,000 in total was only ever deposited once');
});

test('a clans file that can\'t be written moves nothing', () => {
  const { player, clanName } = atCoffer(1000);
  const clan = Store.byName(clanName);
  const blocked = process.env.TSPS_CLANS_FILE;
  process.env.TSPS_CLANS_FILE = path.join(blocked, 'not-a-directory', 'clans.json');
  try {
    click(player, COFFER_SIDE, DEPOSIT_ALL);
  } finally {
    process.env.TSPS_CLANS_FILE = blocked;
  }
  assert.equal(coinsOf(player), 1000);
  assert.equal(clan.coffer ?? 0, 0);
  assert.deepEqual(clan.cofferJournal ?? [], []);
  assert.equal(player.getAttribute('clans:coffer-sequence') ?? 0, 0, 'and the number stays');
});

const asSaved = (player) => {
  const backend = core.GameConstants.PLAYER_PERSISTENCE;
  return JSON.stringify(PlayerSave.fromPlayer(player), backend.replacer.bind(backend));
};

/** The clan file read again, and a login with this save through the plugins' own login. */
function login(name, save) {
  const backend = core.GameConstants.PLAYER_PERSISTENCE;
  Store.reset();
  const player = newPlayer(name);
  backend.hydratePlayerSave(JSON.parse(save, backend.reviver.bind(backend))).applyToPlayer(player);
  PM.emitCustomEvent('player:bootstrap-complete', { player, username: name });
  return player;
}

/** Everything of the player's: inventory and bank. */
const wealthOf = (player) => [player.getInventory(), ...player.getBanks()].flatMap((container) => container?.getItems() ?? [])
  .reduce((sum, item) => sum + (item?.getId() === COINS ? item.getAmount() : 0), 0);

/** Until the test ends no save is stored; then all of them are, and what waited for them is done. */
function hold(t) {
  const release = holdWrites();
  t.after(async () => {
    release();
    await core.GameConstants.PLAYER_PERSISTENCE.flush();
    await settled();
  });
}

function setCoffer(clanName, amount) {
  Store.byName(clanName).coffer = amount;
  Store.save();
}

test('a deposit made up from the depositor is settled the same at every login until their save has it', (t) => {
  const { player, name, clanName } = atCoffer(1000);
  const bank = player.getBank(0);
  bank.add(new core.Item(COINS, 500), false);
  const save = asSaved(player);
  hold(t);
  click(player, COFFER_SIDE, DEPOSIT_ALL);
  setCoffer(clanName, 0); // another member has the 1,000, and their save too
  for (let round = 0; round < 3; round++) {
    const back = login(name, save);
    assert.deepEqual([wealthOf(back), onDisk(clanName).coffer], [500, 0], `login ${round + 1}`);
    assert.deepEqual(onDisk(clanName).cofferJournal.map(({ delta }) => delta), [1000], 'the player\'s part, once');
  }
  const settledSave = asSaved(login(name, save));
  assert.deepEqual([wealthOf(login(name, settledSave)), onDisk(clanName).coffer], [500, 0]);
});

test('a deposit is made up from the bank when the save has the coins there', (t) => {
  const { player, name, clanName } = atCoffer(0);
  player.getBank(0).add(new core.Item(COINS, 1000), false);
  const save = asSaved(player);
  hold(t);
  player.getBank(0).resetItems();
  player.getInventory().adds(COINS, 1000);
  click(player, COFFER_SIDE, DEPOSIT_ALL);
  setCoffer(clanName, 300);
  assert.deepEqual([wealthOf(login(name, save)), onDisk(clanName).coffer], [300, 0]);
  assert.deepEqual([wealthOf(login(name, save)), onDisk(clanName).coffer], [300, 0]);
});

test('a withdrawal the coffer has no room for goes to the player, the same at every login', (t) => {
  const { player, name, clanName } = atCoffer(5);
  setCoffer(clanName, 1000);
  const save = asSaved(player);
  hold(t);
  click(player, COFFER, WITHDRAW_ALL);
  setCoffer(clanName, 2147483647 - 400);
  for (let round = 0; round < 3; round++) {
    assert.deepEqual([wealthOf(login(name, save)), onDisk(clanName).coffer], [605, 2147483647], `login ${round + 1}`);
  }
  // With room again by then, all of it goes back.
  setCoffer(clanName, 0);
  assert.deepEqual([wealthOf(login(name, save)), onDisk(clanName).coffer], [5, 600]);
});

test('the player\'s part goes once their save is stored', async () => {
  const backend = core.GameConstants.PLAYER_PERSISTENCE;
  const { player, name, clanName } = atCoffer(1000);
  backend.save(player, 'start');
  await backend.flush();
  const save = asSaved(player);
  const release = holdWrites();
  click(player, COFFER_SIDE, DEPOSIT_ALL);
  setCoffer(clanName, 400);
  const back = login(name, save);
  await settled();
  assert.deepEqual([wealthOf(back), onDisk(clanName).coffer, onDisk(clanName).cofferJournal.length], [400, 0, 1]);
  release();
  await backend.flush();
  await settled();
  assert.deepEqual(onDisk(clanName).cofferJournal, []);
  const stored = newPlayer(name);
  freshBackend().load(name).applyToPlayer(stored);
  assert.equal(wealthOf(stored), 400, 'without waiting for another save');
});

test('a refused or held save keeps the player\'s part', async (t) => {
  const backend = core.GameConstants.PLAYER_PERSISTENCE;
  t.mock.method(console, 'error', () => {});
  for (const stop of ['refused', 'held']) {
    const { player, name, clanName } = atCoffer(1000);
    const save = asSaved(player);
    click(player, COFFER_SIDE, DEPOSIT_ALL);
    await backend.flush();
    setCoffer(clanName, 0);
    const refused = stop === 'refused' ? t.mock.method(backend, 'flush', () => Promise.reject(new Error('refused'))) : null;
    if (!refused) backend.holdSaves();
    assert.equal(wealthOf(login(name, save)), 0);
    await settled();
    assert.equal(onDisk(clanName).cofferJournal.length, 1, stop);
    const back = login(name, save);
    await settled();
    assert.deepEqual([wealthOf(back), onDisk(clanName).coffer, onDisk(clanName).cofferJournal.length], [0, 0, 1], stop);
    refused?.mock.restore();
    if (!refused) backend.resumeSaves();
    backend.save(back, 'logout');
    await backend.flush();
    login(name, asSaved(back));
    await backend.flush();
    await settled();
    assert.deepEqual([onDisk(clanName).coffer, onDisk(clanName).cofferJournal], [0, []], stop);
  }
});

test('one player\'s coffers in two clans are settled together, and another player\'s entry stays', (t) => {
  const { player, name, clanName } = atCoffer(1000);
  const other = atCoffer(700);
  const save = asSaved(player);
  hold(t);
  click(player, COFFER_SIDE, 6); // 1,000 into the first
  setCoffer(clanName, 0); // spent there
  click(other.player, COFFER_SIDE, DEPOSIT_ALL);
  // The same player's lost withdrawal of 300 from the second, which is full by now.
  const second = Store.byName(other.clanName);
  second.cofferJournal.push({ ...Store.byName(clanName).cofferJournal[0], sequence: 2, delta: -300 });
  setCoffer(other.clanName, 2147483647);
  for (let round = 0; round < 2; round++) {
    const back = login(name, save);
    assert.deepEqual([wealthOf(back), onDisk(clanName).coffer, onDisk(other.clanName).coffer], [300, 0, 2147483647]);
    assert.deepEqual(onDisk(clanName).cofferJournal.map(({ delta }) => delta), [1000]);
    assert.deepEqual(onDisk(other.clanName).cofferJournal.map(({ delta }) => delta), [700, -300]);
  }
});

test('what a player owes a coffer never comes out of what others put in since', (t) => {
  const { player, name, clanName } = atCoffer(1000);
  const save = asSaved(player);
  hold(t);
  click(player, COFFER_SIDE, DEPOSIT_ALL);
  setCoffer(clanName, 0); // another member has the 1,000, and their save too
  for (let round = 0; round < 2; round++) {
    assert.deepEqual([wealthOf(login(name, save)), onDisk(clanName).coffer], [0, round * 700], `login ${round + 1}`);
    setCoffer(clanName, 700); // and another put 700 in
  }
});

test('what a player can\'t cover stays owed until they have it, and is settled once', async () => {
  const backend = core.GameConstants.PLAYER_PERSISTENCE;
  const { player, name, clanName } = atCoffer(0);
  const deltas = () => onDisk(clanName).cofferJournal.map(({ delta }) => delta);
  const said = (back) => {
    const lines = [];
    back.sendMessage = (line) => lines.push(line);
    Hall.recoverCoffer(back);
    return lines.length;
  };
  Store.byName(clanName).cofferJournal = [{ account: Core.accountOf(player), profile: 'main', sequence: 1, delta: 1000 }];
  setCoffer(clanName, 0);
  const poor = login(name, asSaved(player));
  setCoffer(clanName, 700);
  assert.deepEqual([wealthOf(poor), deltas(), said(poor)], [0, [1000], 0], 'nothing to take, nothing to say');
  poor.getInventory().adds(COINS, 400);
  assert.equal(said(poor), 1);
  assert.deepEqual([wealthOf(poor), deltas()], [0, [400, 600]]);
  await backend.flush();
  poor.getInventory().adds(COINS, 900);
  Hall.recoverCoffer(poor);
  await backend.flush();
  await settled();
  assert.deepEqual([wealthOf(poor), onDisk(clanName).coffer, deltas()], [300, 700, []]);
  assert.equal(wealthOf(login(name, asSaved(poor))), 300);
  await backend.flush();
});

test('a login says and writes nothing about what stays owed, though another member\'s entry comes after it', () => {
  const { player, name, clanName } = atCoffer(0);
  const back = login(name, asSaved(player));
  const journal = [
    { account: Core.accountOf(player), profile: 'main', sequence: Number.MAX_SAFE_INTEGER, owed: true, delta: 600 },
    { account: Core.accountOf(newPlayer('coffermate')), profile: 'main', sequence: 1, delta: 700 },
  ];
  Store.byName(clanName).cofferJournal = journal;
  setCoffer(clanName, 700);
  const lines = [];
  back.sendMessage = (line) => lines.push(line);
  Hall.recoverCoffer(back);
  assert.deepEqual([lines, onDisk(clanName).coffer, onDisk(clanName).cofferJournal], [[], 700, journal]);
});

for (const [title, held, given, total] of [
  ['a player with no coins', 0, 1000, 0],
  ['a player who still owes some', 0, 400, 0],
  ['a player who gets some', 0, 1600, 600],
  ['a player with a full stack', 2147483647, 1000, 2147483647],
]) {
  test(`one coffer has no room and another is short: ${title}`, (t) => {
    const { player, name, clanName } = atCoffer(0);
    const other = atCoffer(0);
    if (held) player.getInventory().adds(COINS, held);
    const save = asSaved(player);
    hold(t);
    const dropped = t.mock.method(core.ItemOnGroundManager, 'register');
    // Neither is in their save: `given` out of the first, which is full by now, and 1,000 into the second, since spent.
    const entry = { account: Core.accountOf(player), profile: 'main' };
    Store.byName(clanName).cofferJournal = [{ ...entry, sequence: 1, delta: -given }];
    Store.byName(other.clanName).cofferJournal = [{ ...entry, sequence: 2, delta: 1000 }];
    setCoffer(clanName, 2147483647);
    setCoffer(other.clanName, 0);
    for (let round = 0; round < 2; round++) {
      const back = login(name, save);
      assert.deepEqual([wealthOf(back), onDisk(clanName).coffer, onDisk(other.clanName).coffer], [total, 2147483647, 0], `login ${round + 1}`);
      assert.deepEqual([onDisk(clanName), onDisk(other.clanName)].map(({ cofferJournal }) => cofferJournal.map(({ delta }) => delta)),
        [[-given], held + given < 1000 ? [held + given, 1000 - held - given] : [1000]]);
    }
    assert.equal(dropped.mock.callCount(), 0);
  });
}

test('the bank\'s search tab holds no coins of its own', (t) => {
  const { player, clanName } = atCoffer(0);
  player.getBank(0).add(new core.Item(COINS, 100), false);
  player.getBank(core.Bank.BANK_SEARCH_TAB_INDEX).add(new core.Item(COINS, 100), false);
  hold(t);
  Store.byName(clanName).cofferJournal = [{ account: Core.accountOf(player), profile: 'main', sequence: 1, delta: 1000 }];
  setCoffer(clanName, 0);
  Hall.useCoffer({ player });
  assert.equal(player.getBank(0).getAmount(COINS), 0);
  assert.deepEqual(onDisk(clanName).cofferJournal.map(({ delta }) => delta), [100, 900]);
});

test('a clans file that can\'t be written settles nothing, and the coffer stays shut until it is', (t) => {
  t.mock.method(console, 'error', () => {});
  const { player, name, clanName } = atCoffer(1000);
  const save = asSaved(player);
  hold(t);
  click(player, COFFER_SIDE, DEPOSIT_ALL);
  const failing = t.mock.method(fs, 'renameSync', () => { throw new Error('disk full'); });
  const back = login(name, save);
  Hall.enterOwn({ player: back });
  const opened = t.mock.method(back.getPacketSender(), 'sendSubInterface');
  Hall.useCoffer({ player: back });
  assert.equal(opened.mock.callCount(), 0);
  assert.deepEqual([wealthOf(back), Store.byName(clanName).coffer, Store.byName(clanName).cofferJournal.length], [1000, 1000, 1]);
  failing.mock.restore();
  Hall.useCoffer({ player: back });
  assert.equal(opened.mock.callCount() > 0, true);
  assert.deepEqual([wealthOf(back), onDisk(clanName).coffer, onDisk(clanName).cofferJournal], [1000, 0, []]);
});

test('a player who can\'t be saved moves nothing', () => {
  const { player, clanName } = atCoffer(1000);
  setCoffer(clanName, 50);
  player.getInventory().setItem(27, new core.Item(1511, NaN));
  click(player, COFFER_SIDE, DEPOSIT_ALL);
  click(player, COFFER, WITHDRAW_ALL);
  assert.deepEqual([coinsOf(player), onDisk(clanName).coffer, onDisk(clanName).cofferJournal ?? []], [1000, 50, []]);
});

test('a clans file from before the entries logs in and opens as it was', () => {
  const { player, name, clanName } = atCoffer(1000);
  const file = JSON.parse(fs.readFileSync(process.env.TSPS_CLANS_FILE, 'utf8'));
  for (const clan of file.clans) {
    delete clan.cofferJournal;
    if (clan.name === clanName) clan.coffer = 70;
  }
  fs.writeFileSync(process.env.TSPS_CLANS_FILE, JSON.stringify(file));
  const back = login(name, asSaved(player));
  Hall.enterOwn({ player: back });
  Hall.useCoffer({ player: back });
  assert.deepEqual([wealthOf(back), Store.byName(clanName).coffer], [1000, 70]);
  click(back, COFFER, WITHDRAW_ALL);
  assert.deepEqual([wealthOf(back), onDisk(clanName).coffer], [1070, 0]);
});
