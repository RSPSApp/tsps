// Run after `yarn build`: node --test tests/stores-settle-at-start.test.cjs
// Group Storage and a clan's coffer are settled with the stored saves as the server starts, before anyone
// logs in (plugins/persistence/SettleAtStart.js). Real plugins, players, containers and saves; what was
// never saved is made with saving switched off, and a start reads the files again.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { before, after, test } = require("node:test");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "settle-at-start-"));
process.env.PLAYER_SAVE_DATABASE_PATH = path.join(dir, "players.sqlite");
process.env.PLAYER_SAVE_IMPORT_LEGACY_JSON = "0";
process.env.TSPS_GROUP_STORAGE_FILE = path.join(dir, "group-storage.json");
process.env.TSPS_GROUPS_FILE = path.join(dir, "groups.json");
process.env.TSPS_CLANS_FILE = path.join(dir, "clans.json");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { Misc } = require("../dist/util/Misc");
const { Access, Buttons, Journal, Session, Store } = require("../plugins/interface/GroupStorage.plugin")._test;
const Groups = require("../plugins/interface/Grouping.plugin")._test.Store;
const Clans = require("../plugins/interface/clans/Core.Clans");
const Hall = require("../plugins/interface/clans/Hall.Clans");
const ClanStore = require("../plugins/interface/clans/Store.Clans");
const { writeRecoveryFile } = require("../plugins/persistence/RecoveryFile");
const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
const { IndexedDbPlayerPersistence } = require("../plugins/persistence/IndexedDbPlayerPersistence.plugin");

const WHIP = 4151, NOTED_WHIP = 4152, COINS = 995, MAX = 2147483647;
let core, backend, next = 1900, serial = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  backend = core.GameConstants.PLAYER_PERSISTENCE;
});
after(() => {
  PM.emitServerShutdown({});
  // The backend keeps its database open until exit, and Windows won't delete it before then.
  process.once("exit", () => {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // Left in the temp directory.
    }
  });
});

const uid = (name) => core.CacheDefinitions.getComponentId(name);
const encoded = (name) => Misc.stringToLongBigInt(name);
const persistence = () => core.GameConstants.PLAYER_PERSISTENCE;

function newPlayer(name) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(name);
  player.setRegistered(true);
  player.setLocation(new core.Location(3205, 3225, 0));
  player.needsPlacement = false;
  return player;
}

const held = (player, ...ids) => [player.getInventory(), ...player.getBanks()].flatMap((container) => container?.getItems() ?? [])
  .reduce((sum, item) => sum + (ids.includes(item?.getId()) ? item.getAmount() : 0), 0);

/** Each store with `count` members, what moves in it, and its file. */
const STORES = {
  "Group Storage": {
    make(count) {
      const members = Array.from({ length: count }, (_, at) => newPlayer(`gs${serial}x${at}`));
      for (const member of members) member.setAttribute("ironman:mode", "group");
      const group = Groups.create("main", encoded(members[0].getUsername()), 1, true);
      for (const member of members.slice(1)) Groups.addMember(group, encoded(member.getUsername()), 2);
      return { key: group.id, members };
    },
    give: (player, amount) => player.getInventory().adds(NOTED_WHIP, amount),
    move(player, put) {
      const query = { player };
      PM.emitCustomEvent("grouping:get", query);
      Access.open({ player, group: query.group, member: query.member });
      const session = Session.current(player);
      const press = (name, action, slot) => Buttons.click({ player, buttonId: uid(name), action, slot, handled: false });
      if (put) press("shared_bank_side:items", 7, session.inventory.findIndex((item) => [WHIP, NOTED_WHIP].includes(item?.getId())));
      else press("shared_bank:items", 7, session.storage.findIndex((item) => item?.id === WHIP));
      press("shared_bank:save_button", 1, -1);
      Session.end(player);
    },
    held: (player) => held(player, WHIP, NOTED_WHIP),
    stored: (key) => Store.slotsOf(key).reduce((sum, item) => sum + (item?.id === WHIP ? item.amount : 0), 0),
    set: (key, amount) => Store.commit(key, amount ? [{ id: WHIP, amount }] : []),
    journal: (key) => Store.journalOf(key),
    account: (player) => String(encoded(player.getUsername())),
    amounts: (entry) => entry.items.map(([, amount]) => amount),
    file: process.env.TSPS_GROUP_STORAGE_FILE,
    undone: () => Journal.UNDONE,
  },
  "a clan's coffer": {
    make(count) {
      const members = Array.from({ length: count }, (_, at) => newPlayer(`cs${serial}x${at}`));
      Clans.createClan(`Start ${serial}`, members);
      const clan = ClanStore.byName(`Start ${serial}`);
      for (const member of clan.members) member.rank = Clans.RANK_OWNER;
      ClanStore.save();
      return { key: clan.key, members };
    },
    give: (player, amount) => player.getInventory().adds(COINS, amount),
    move(player, put) {
      Hall.enterOwn({ player });
      Hall.useCoffer({ player });
      Hall.clickCoffer({ player, groupId: put ? 697 : 696, childId: put ? 10 : 12 });
    },
    held: (player) => held(player, COINS),
    stored: (key) => ClanStore.byKey(key).coffer ?? 0,
    set(key, amount) {
      ClanStore.byKey(key).coffer = amount;
      ClanStore.save();
    },
    journal: (key) => ClanStore.byKey(key).cofferJournal ?? [],
    account: (player) => Clans.accountOf(player),
    amounts: ({ delta }) => (delta ? [delta] : []),
    file: process.env.TSPS_CLANS_FILE,
    undone: () => "The server restarted before your coffer transfer was saved, so it was undone.",
  },
};

async function store(...players) {
  for (const player of players) backend.save(player, "autosave");
  await backend.flush();
}

/** What `change` does is in the stores' files, and in nobody's stored save. */
function unsaved(t, change) {
  const off = [t.mock.method(backend, "requestSave", () => {}), t.mock.method(backend, "flush", () => new Promise(() => {}))];
  change();
  for (const mock of off) mock.mock.restore();
}

/** The files read again, and the plugins' own startup. */
function start() {
  Store.reset();
  ClanStore.reset();
  Journal.settleStored();
  Hall.settleStoredCoffers();
}

function login(name) {
  const player = newPlayer(name);
  const said = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (line) => {
    said.push(line);
    return send(line);
  };
  persistence().load(name).applyToPlayer(player);
  PM.emitCustomEvent("player:bootstrap-complete", { player, username: name });
  return { player, said };
}

for (const [name, kind] of Object.entries(STORES)) {
  const make = (count) => {
    serial += 1;
    return kind.make(count);
  };

  for (const order of [[0, 1, 2], [1, 0, 2]]) {
    test(`${name}: passed on, put in and taken out, none of it saved, with member ${order[0] + 1} back first`, async (t) => {
      const { key, members } = make(3);
      const names = members.map((member) => member.getUsername());
      kind.give(members[2], 5);
      await store(...members);
      unsaved(t, () => {
        members[2].getInventory().resetItems();
        kind.give(members[0], 5);
        kind.move(members[0], true);
        kind.move(members[1], false);
      });
      assert.deepEqual([kind.held(members[1]), kind.journal(key).length], [5, 2]);
      start();
      const back = order.map((at) => login(names[at]).player);
      assert.equal(back.reduce((sum, player) => sum + kind.held(player), kind.stored(key)), 5);
      assert.equal(kind.held(login(names[2]).player), 5);
      await backend.flush();
    });
  }

  test(`${name}: settled before the login, which only tells the player, once`, async (t) => {
    const { key, members: [player] } = make(1);
    kind.give(player, 3);
    await store(player);
    unsaved(t, () => kind.move(player, true));
    start();
    assert.equal(kind.stored(key), 0);
    assert.deepEqual(kind.journal(key).map(kind.amounts), [[]]);
    const first = login(player.getUsername());
    assert.deepEqual([kind.held(first.player), first.said.filter((line) => line === kind.undone()).length], [3, 1]);
    assert.equal(kind.journal(key).length, 0);
    start();
    assert.equal(login(player.getUsername()).said.includes(kind.undone()), false);
  });

  test(`${name}: what someone's stored save has since taken is left to the one who put it in`, async (t) => {
    const { key, members: [player, other] } = make(2);
    kind.give(player, 5);
    await store(player, other);
    unsaved(t, () => kind.move(player, true));
    kind.move(other, false);
    await store(other);
    start();
    assert.deepEqual(kind.journal(key).map((entry) => [kind.amounts(entry), entry.owed === true]), [[[5], true], [[], false]]);
    const file = fs.readFileSync(kind.file, "utf8");
    start();
    assert.equal(fs.readFileSync(kind.file, "utf8"), file, "a second start changes nothing");
    const back = login(player.getUsername()).player;
    assert.deepEqual([kind.held(back), kind.held(login(other.getUsername()).player), kind.stored(key)], [0, 5, 0]);
    await backend.flush();
  });

  test(`${name}: what is owed doesn't come out of what others put in before the login, or a second start`, async (t) => {
    const { key, members: [player, other, third] } = make(3);
    kind.give(player, 5);
    kind.give(third, 7);
    await store(player, other, third);
    unsaved(t, () => kind.move(player, true));
    kind.move(other, false);
    await store(other);
    start();
    kind.move(third, true);
    await store(third);
    assert.equal(kind.stored(key), 7);
    start();
    start();
    assert.equal(kind.stored(key), 7, "after another start");
    const back = login(player.getUsername());
    assert.equal(back.said.filter((line) => line === kind.undone()).length, 1);
    assert.deepEqual([kind.held(back.player), kind.held(login(other.getUsername()).player), kind.held(login(third.getUsername()).player), kind.stored(key)], [0, 5, 0, 7]);
    await backend.flush();
    assert.equal(login(player.getUsername()).said.includes(kind.undone()), false, "settled");
    await backend.flush();
  });

  test(`${name}: an entry an earlier version left is settled as before`, async () => {
    const { key, members: [player] } = make(1);
    kind.give(player, 5);
    await store(player);
    kind.set(key, 3);
    const entry = { account: kind.account(player), profile: "main", sequence: 1 };
    if (name === "Group Storage") Store.commit(key, Store.slotsOf(key), [{ ...entry, items: [[WHIP, 5]] }]);
    else {
      ClanStore.byKey(key).cofferJournal = [{ ...entry, delta: 5 }];
      ClanStore.save();
    }
    start();
    assert.deepEqual([kind.stored(key), kind.journal(key).map(kind.amounts)], [0, [[2], []]]);
    assert.equal(kind.held(login(player.getUsername()).player), 3);
    await backend.flush();
  });

  test(`${name}: a write that fails changes nothing, and the next start settles it`, async (t) => {
    t.mock.method(console, "error", () => {});
    const { key, members: [player] } = make(1);
    kind.give(player, 3);
    await store(player);
    unsaved(t, () => kind.move(player, true));
    const file = fs.readFileSync(kind.file, "utf8");
    const failing = t.mock.method(fs, "renameSync", () => { throw new Error("stopped"); });
    start();
    failing.mock.restore();
    assert.equal(fs.readFileSync(kind.file, "utf8"), file);
    assert.deepEqual([kind.stored(key), kind.journal(key).map(kind.amounts)], [3, [[3]]]);
    start();
    assert.deepEqual([kind.stored(key), kind.held(login(player.getUsername()).player)], [0, 3]);
  });

  test(`${name}: entries a stored save holds go, and nothing else changes`, async (t) => {
    const { key, members: [player] } = make(1);
    kind.give(player, 3);
    unsaved(t, () => kind.move(player, true));
    await store(player);
    assert.equal(kind.journal(key).length, 1);
    start();
    assert.deepEqual([kind.stored(key), kind.journal(key).length], [3, 0]);
    const back = login(player.getUsername());
    assert.deepEqual([kind.held(back.player), back.said.includes(kind.undone())], [0, false]);
  });

  test(`${name}: a recovery file, no stored save or an unreadable one leaves those entries, and only those`, async (t) => {
    t.mock.method(console, "error", () => {});
    t.mock.method(console, "warn", () => {});
    const { key, members } = make(4);
    const [waiting, unstored, damaged, player] = members;
    for (const member of members) kind.give(member, 2);
    await store(waiting, damaged, player);
    unsaved(t, () => members.forEach((member) => kind.move(member, true)));
    const recovery = writeRecoveryFile(path.join(dir, "recovery"), {
      backend: "sqlite", key: waiting.getUsername(), refusal: "test", omitted: [], skillCount: 24, base: null, save: { attributes: {} },
    });
    const database = new DatabaseSync(process.env.PLAYER_SAVE_DATABASE_PATH);
    database.prepare("UPDATE player_saves SET save_json = '{' WHERE username = ?").run(damaged.getUsername());
    database.close();
    backend.opened();
    try {
      start();
      assert.equal(kind.stored(key), 6);
      const left = kind.journal(key);
      assert.deepEqual(left.map(({ account }) => account), members.map(kind.account));
      assert.deepEqual(left.map(kind.amounts), [[2], [2], [2], []]);
    } finally {
      fs.rmSync(recovery);
      backend.opened();
    }
    start();
    assert.equal(kind.stored(key), 4, "settled once the file is gone");
  });

  test(`${name}: a file that can't be read doesn't stop the start`, (t) => {
    const errors = t.mock.method(console, "error", () => {});
    make(1);
    const file = fs.existsSync(kind.file) ? fs.readFileSync(kind.file, "utf8") : null;
    fs.writeFileSync(kind.file, "{");
    try {
      assert.doesNotThrow(start);
      assert.equal(errors.mock.callCount() > 0, true);
      assert.equal(fs.readFileSync(kind.file, "utf8"), "{");
    } finally {
      if (file === null) fs.rmSync(kind.file);
      else fs.writeFileSync(kind.file, file);
      Store.reset();
      ClanStore.reset();
    }
  });
}

test("a storage with no room, or of a group that has ended, leaves the withdrawal to the player", async (t) => {
  const kind = STORES["Group Storage"];
  for (const ended of [false, true]) {
    serial += 1;
    const { key, members: [player] } = kind.make(1);
    kind.set(key, 3);
    await store(player);
    unsaved(t, () => kind.move(player, false));
    if (ended) Store.end(key, 1234);
    else Store.commit(key, Array.from({ length: Store.MAX_CAPACITY }, (_, at) => ({ id: 1 + at, amount: 1 })));
    start();
    assert.deepEqual(kind.journal(key).map(kind.amounts), [[-3]]);
    assert.deepEqual([kind.held(login(player.getUsername()).player), kind.stored(key)], [3, 0]);
    await backend.flush();
  }
});

test("a coffer with no room for all of it leaves the rest to the player", async (t) => {
  const kind = STORES["a clan's coffer"];
  serial += 1;
  const { key, members: [player] } = kind.make(1);
  kind.set(key, 1000);
  await store(player);
  unsaved(t, () => kind.move(player, false));
  kind.set(key, MAX - 400);
  start();
  assert.deepEqual([kind.stored(key), kind.journal(key).map(kind.amounts)], [MAX, [[-600]]]);
  assert.equal(kind.held(login(player.getUsername()).player), 600);
  await backend.flush();
});

for (const [title, given, left] of [["just as much", 5, 0], ["more", 7, 2], ["less", 3, 0]]) {
  // The first of these has no room for what a player took out, and the second is short of 5 they put in.
  for (const [full, short] of [["a clan's coffer", "a clan's coffer"], ["Group Storage", "Group Storage"], ["a clan's coffer", "Group Storage"], ["Group Storage", "a clan's coffer"]]) {
    test(`${full} with no room and ${short} that is short, after a start: ${title} comes back`, async (t) => {
      serial += 1;
      const player = newPlayer(`both${serial}`);
      const id = full === short && full === "Group Storage" ? WHIP : COINS;
      await store(player);
      const keys = [[full, -given, MAX], [short, 5, 0]].map(([name, amount, coffer], at) => {
        serial += 1;
        const { key } = STORES[name].make(1);
        const entry = { profile: "main", sequence: 1 };
        if (name === "Group Storage") {
          const slots = coffer ? Array.from({ length: Store.MAX_CAPACITY }, (_, slot) => ({ id: 1 + slot, amount: 1 })) : [];
          Store.commit(key, slots, [{ ...entry, account: STORES[name].account(player), sequence: at + 1, items: [[id, amount]] }]);
        } else {
          Object.assign(ClanStore.byKey(key), { coffer, cofferJournal: [{ ...entry, account: Clans.accountOf(player), sequence: at + 1, delta: amount }] });
          ClanStore.save();
        }
        return key;
      });
      start();
      start();
      assert.deepEqual([STORES[full].journal(keys[0]), STORES[short].journal(keys[1])].map(([entry]) => entry.items?.[0][1] ?? entry.delta), [-given, 5]);
      const back = login(player.getUsername()).player;
      assert.equal(held(back, id, NOTED_WHIP), left);
      assert.equal(back.getInventory().getAmount(id === WHIP ? NOTED_WHIP : id), left);
      await backend.flush();
    });
  }
}

test("one storage whose entries can't be read leaves the others to be settled", async (t) => {
  t.mock.method(console, "error", () => {});
  const kind = STORES["Group Storage"];
  serial += 1;
  const broken = kind.make(1);
  serial += 1;
  const { key, members: [player] } = kind.make(1);
  for (const member of [broken.members[0], player]) kind.give(member, 2);
  await store(broken.members[0], player);
  unsaved(t, () => [broken.members[0], player].forEach((member) => kind.move(member, true)));
  const file = JSON.parse(fs.readFileSync(kind.file, "utf8"));
  file.storages.find(({ groupId }) => groupId === broken.key).journal[0].items = "?";
  fs.writeFileSync(kind.file, JSON.stringify(file));
  start();
  assert.deepEqual([kind.stored(broken.key), kind.stored(key)], [2, 0]);
  Store.commit(broken.key, [], []);
});

test("the plugins settle both as the server starts, with every save backend", async (t) => {
  t.mock.method(console, "error", () => {});
  const directories = [[JsonPlayerPersistence, path.join(dir, "characters")], [IndexedDbPlayerPersistence, path.join(dir, "handoff")]];
  try {
    for (const [Backend, directory] of [[null, null], ...directories]) {
      if (Backend) {
        Backend.SAVE_DIRECTORY = directory;
        fs.mkdirSync(directory, { recursive: true });
        core.GameConstants.setPlayerPersistence(new Backend());
        persistence().opened();
      }
      const made = Object.values(STORES).map((kind) => {
        serial += 1;
        const store = { kind, ...kind.make(1) };
        kind.give(store.members[0], 2);
        return store;
      });
      for (const { members: [player] } of made) persistence().save(player, "autosave");
      await persistence().flush();
      const off = [t.mock.method(persistence(), "requestSave", () => {}), t.mock.method(persistence(), "flush", () => new Promise(() => {}))];
      for (const { kind, members: [player] } of made) kind.move(player, true);
      for (const mock of off) mock.mock.restore();
      Store.reset();
      ClanStore.reset();
      const hooks = PM.serverStartupHooks.filter(({ pluginName }) => ["GroupStorage", "Clans"].includes(pluginName));
      assert.equal(hooks.length, 2);
      for (const { handler } of hooks) handler({ timestamp: 0 });
      assert.deepEqual(made.map(({ kind, key }) => kind.stored(key)), [0, 0], Backend?.name);
      for (const { kind, members: [player] } of made) assert.equal(kind.held(login(player.getUsername()).player), 2);
      await persistence().flush();
    }
  } finally {
    core.GameConstants.setPlayerPersistence(backend);
  }
});
