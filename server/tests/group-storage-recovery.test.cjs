// Run after `yarn build`: node --test tests/group-storage-recovery.test.cjs
// A group's storage and a member's items are kept in two stores (server/docs/group-storage.md). Real
// plugins, Player, containers and PlayerSave, with the storage file read again from disk: the storage
// and its members agree once they have logged in.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { before, after, test } = require("node:test");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "group-storage-recovery-"));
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
const ClanStore = require("../plugins/interface/clans/Store.Clans");

const WHIP = 4151, NOTED_WHIP = 4152, COINS = 995;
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

const encoded = (name) => Misc.stringToLongBigInt(name);
const settled = () => new Promise((resolve) => setImmediate(resolve));
const uid = (name) => core.CacheDefinitions.getComponentId(name);
const amountIn = (containers, ids) => containers.flatMap((container) => container?.getItems() ?? [])
  .reduce((sum, item) => sum + (item && ids.includes(item.getId()) ? item.getAmount() : 0), 0);
const heldBy = (player, ...ids) => amountIn([player.getInventory(), player.getEquipment(), ...player.getBanks()], ids);
const stored = (groupId, id) => Store.slotsOf(groupId).reduce((sum, item) => sum + (item?.id === id ? item.amount : 0), 0);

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

/** A Group Ironman group of `count`, each with nothing on them. */
function groupOf(count) {
  serial += 1;
  const members = Array.from({ length: count }, (_, at) => newPlayer(`gim${serial}x${at}`));
  for (const member of members) member.setAttribute("ironman:mode", "group");
  const group = Groups.create("main", encoded(members[0].getUsername()), 1, true);
  for (const member of members.slice(1)) Groups.addMember(group, encoded(member.getUsername()), 2);
  return { id: group.id, group, members };
}

function open(player) {
  const query = { player };
  PM.emitCustomEvent("grouping:get", query);
  Access.open({ player, group: query.group, member: query.member });
}
const press = (player, name, action, slot) => Buttons.click({ player, buttonId: uid(name), action, slot, handled: false });

/** All of each, both ways, in one Save. */
function move(player, { put = [], take = [] }) {
  open(player);
  const session = Session.current(player);
  for (const id of put) press(player, "shared_bank_side:items", 7, session.inventory.findIndex((item) => item?.getId() === id));
  for (const id of take) press(player, "shared_bank:items", 7, session.storage.findIndex((item) => item?.id === id));
  press(player, "shared_bank:save_button", 1, -1);
  Session.end(player);
}

/** Holds SQLite's write lock, so no save is stored until it is released. */
function holdWrites() {
  const lock = new DatabaseSync(process.env.PLAYER_SAVE_DATABASE_PATH);
  lock.exec("BEGIN IMMEDIATE");
  return async () => {
    lock.exec("ROLLBACK");
    lock.close();
    await backend.flush();
    await settled();
  };
}

/** What `player` would be stored as now, as text: a save applied to a player shares its items with them. */
const saveOf = (player) => JSON.stringify(PlayerSave.fromPlayer(player), backend.replacer.bind(backend));

/** The files read again, and this member logged in with `save`. */
function login(player, save) {
  Store.reset();
  ClanStore.reset();
  const back = newPlayer(player.getUsername());
  backend.hydratePlayerSave(JSON.parse(save, backend.reviver.bind(backend))).applyToPlayer(back);
  PM.emitCustomEvent("player:bootstrap-complete", { player: back, username: back.getUsername() });
  return back;
}

test("a deposit and a withdrawal the member's save doesn't hold are both undone", async (t) => {
  const { id, members: [player] } = groupOf(1);
  Store.commit(id, [{ id: WHIP, amount: 2 }]);
  player.getInventory().adds(COINS, 500);
  const save = saveOf(player);
  const release = holdWrites();
  t.after(release);
  move(player, { put: [COINS], take: [WHIP] });
  assert.deepEqual([heldBy(player, COINS), heldBy(player, WHIP), stored(id, COINS), stored(id, WHIP)], [0, 2, 500, 0]);
  const back = login(player, save);
  assert.deepEqual([heldBy(back, COINS), heldBy(back, WHIP), stored(id, COINS), stored(id, WHIP)], [500, 0, 0, 2]);
  assert.equal(Store.journalOf(id).length, 0);
});

test("a login with the save that holds it changes nothing, and the entry goes once that is stored", async () => {
  const { id, members: [player] } = groupOf(1);
  player.getInventory().adds(COINS, 500);
  const release = holdWrites();
  move(player, { put: [COINS] });
  const back = login(player, backend.currentJson(player.getUsername().toLowerCase()));
  await settled();
  assert.deepEqual([heldBy(back, COINS), stored(id, COINS), Store.journalOf(id).length], [0, 500, 1]);
  await release();
  assert.deepEqual([stored(id, COINS), Store.journalOf(id).length], [500, 0]);
});

test("a Save whose member is stored keeps no entry", async () => {
  const { id, members: [player] } = groupOf(1);
  player.getInventory().adds(COINS, 500);
  move(player, { put: [COINS] });
  await backend.flush();
  await settled();
  assert.deepEqual([stored(id, COINS), Store.journalOf(id).length], [500, 0]);
});

for (const [stores, order] of [["the first", [0, 1]], ["the first", [1, 0]], ["the second", [0, 1]], ["the second", [1, 0]], ["neither", [0, 1]], ["neither", [1, 0]]]) {
  test(`two members save after each other, ${stores} is stored and ${order[0] ? "the second" : "the first"} logs in first`, async (t) => {
    const { id, members } = groupOf(2);
    members[0].getInventory().adds(WHIP, 1);
    const saves = members.map((member) => saveOf(member));
    const release = holdWrites();
    t.after(release);
    move(members[0], { put: [WHIP] });
    if (stores === "the first") saves[0] = saveOf(members[0]);
    move(members[1], { take: [WHIP] });
    if (stores === "the second") saves[1] = saveOf(members[1]);
    const back = [];
    for (const at of order) back[at] = login(members[at], saves[at]);
    assert.equal(heldBy(back[0], WHIP) + heldBy(back[1], WHIP) + stored(id, WHIP), 1);
    if (stores === "the second") assert.equal(heldBy(back[1], WHIP), 1);
  });
}

test("what another member has since taken comes out of the bank or worn items too, once", async (t) => {
  const { id, members: [player, other] } = groupOf(2);
  const { WEAPON_SLOT } = core.Equipment;
  player.getInventory().adds(COINS, 100);
  player.getInventory().adds(NOTED_WHIP, 3);
  player.getBank(0).add(new core.Item(WHIP, 2), false);
  player.getEquipment().setItem(WEAPON_SLOT, new core.Item(WHIP, 1));
  const save = saveOf(player);
  const release = holdWrites();
  t.after(release);
  player.getInventory().resetItems();
  player.getBank(0).resetItems();
  player.getEquipment().setItem(WEAPON_SLOT, new core.Item(-1, 0));
  player.getInventory().adds(NOTED_WHIP, 6);
  move(player, { put: [NOTED_WHIP] });
  move(other, { take: [WHIP] });
  assert.equal(heldBy(other, WHIP, NOTED_WHIP) + stored(id, WHIP), 6);
  const taken = heldBy(other, WHIP, NOTED_WHIP);
  const total = (back) => heldBy(back, WHIP, NOTED_WHIP) + taken + stored(id, WHIP);
  const back = login(player, save);
  assert.equal(total(back), 6);
  assert.equal(heldBy(back, COINS), 100);
  // Again from the same save: the first login's own changes weren't stored either.
  assert.equal(total(login(player, save)), 6);
  // And from what the first login left.
  assert.equal(total(login(player, saveOf(login(player, save)))), 6);
});

test("a withdrawal goes to the member when the storage has no room for it any more", async (t) => {
  const { id, members: [player] } = groupOf(1);
  Store.commit(id, [{ id: WHIP, amount: 3 }]);
  const save = saveOf(player);
  const release = holdWrites();
  t.after(release);
  move(player, { take: [WHIP] });
  Store.commit(id, Array.from({ length: Store.MAX_CAPACITY }, (_, slot) => ({ id: 1 + slot, amount: 1 })));
  const back = login(player, save);
  assert.deepEqual([heldBy(back, WHIP, NOTED_WHIP), stored(id, WHIP)], [3, 0]);
  const again = login(player, save);
  assert.deepEqual([heldBy(again, WHIP, NOTED_WHIP), stored(id, WHIP)], [3, 0]);
});

test("a member who has left the group is settled, with the group still there or ended", async (t) => {
  const { id, group, members: [player, other] } = groupOf(2);
  Store.commit(id, [{ id: WHIP, amount: 1 }]);
  player.getInventory().adds(COINS, 500);
  const save = saveOf(player);
  const release = holdWrites();
  t.after(release);
  move(player, { put: [COINS], take: [WHIP] });
  Groups.removeMember(group, encoded(player.getUsername()));
  const back = login(player, save);
  assert.deepEqual([heldBy(back, COINS), heldBy(back, WHIP), stored(id, COINS), stored(id, WHIP)], [500, 0, 0, 1]);

  const otherSave = saveOf(other);
  move(other, { take: [WHIP] });
  assert.equal(Store.isEmpty(id), true);
  Store.end(id, 1234);
  const otherBack = login(other, otherSave);
  assert.deepEqual([heldBy(otherBack, WHIP), stored(id, WHIP)], [1, 0]);
});

const FULL = () => Array.from({ length: Store.MAX_CAPACITY }, (_, slot) => ({ id: 1 + slot, amount: 1 }));
/** Leaves `amount` of `id` in the journal of a storage with these slots: moved after the player's save. */
const unsaved = (player, groupId, slots, sequence, id, amount) =>
  Store.commit(groupId, slots, [{ account: String(encoded(player.getUsername())), profile: "main", sequence, items: [[id, amount]] }]);

test("what a member owes never comes out of what others put in since, and stays owed until they have it", async (t) => {
  const { id, members: [player] } = groupOf(1);
  player.getInventory().adds(WHIP, 2);
  const save = saveOf(player);
  t.after(holdWrites());
  unsaved(player, id, [], 1, WHIP, 5);
  for (let round = 0; round < 2; round++) {
    assert.equal(heldBy(login(player, save), WHIP), 0, `login ${round + 1}`);
    assert.deepEqual([stored(id, WHIP), Store.journalOf(id).map(({ items }) => items)], [round * 7, [[[WHIP, 2]], [[WHIP, 3]]]]);
    Store.commit(id, [{ id: WHIP, amount: 7 }]);
  }
  const back = login(player, saveOf(login(player, save)));
  back.getInventory().adds(NOTED_WHIP, 4);
  assert.equal(Journal.recover(back), true);
  assert.deepEqual([heldBy(back, WHIP, NOTED_WHIP), stored(id, WHIP)], [1, 7]);
  assert.equal(heldBy(login(player, saveOf(back)), WHIP, NOTED_WHIP), 1);
});

for (const [title, given, left] of [["just as much", 5, 0], ["more", 7, 2], ["less", 3, 0]]) {
  test(`one storage has no room and another is short: the first gives back ${title}`, async (t) => {
    const { id: short, members: [player] } = groupOf(1);
    const { id: full } = groupOf(1);
    const save = saveOf(player);
    t.after(holdWrites());
    unsaved(player, short, [], 1, WHIP, 5);
    unsaved(player, full, FULL(), 2, WHIP, -given);
    for (let round = 0; round < 2; round++) {
      assert.equal(heldBy(login(player, save), WHIP, NOTED_WHIP), left, `login ${round + 1}`);
      assert.deepEqual([short, full].map((id) => Store.journalOf(id).map(({ items }) => items)), [given < 5 ? [[[WHIP, given]], [[WHIP, 5 - given]]] : [[[WHIP, 5]]], [[[WHIP, -given]]]]);
    }
  });
}

for (const giver of ["the storage", "the coffer"]) {
  test(`a storage and a clan's coffer: what ${giver} has no room for makes up for the other`, async (t) => {
    const { id, members: [player] } = groupOf(1);
    Clans.createClan(`Both ${serial}`, [player]);
    const save = saveOf(player);
    t.after(holdWrites());
    const amount = giver === "the storage" ? -5 : 5;
    unsaved(player, id, amount < 0 ? FULL() : [], 1, COINS, amount);
    const clan = ClanStore.byName(`Both ${serial}`);
    Object.assign(clan, { coffer: amount < 0 ? 0 : 2147483647, cofferJournal: [{ account: Clans.accountOf(player), profile: "main", sequence: 1, delta: -amount }] });
    ClanStore.save();
    for (let round = 0; round < 2; round++) {
      assert.equal(heldBy(login(player, save), COINS), 0, `login ${round + 1}`);
      assert.deepEqual([Store.journalOf(id)[0].items, ClanStore.byName(`Both ${serial}`).cofferJournal[0].delta], [[[COINS, amount]], -amount]);
    }
  });
}

test("the bank's search tab holds nothing of its own", async (t) => {
  const { id, members: [player] } = groupOf(1);
  t.after(holdWrites());
  for (const tab of [0, core.Bank.BANK_SEARCH_TAB_INDEX]) player.getBank(tab).add(new core.Item(WHIP, 2), false);
  unsaved(player, id, [], 1, WHIP, 5);
  assert.equal(Journal.recover(player), true);
  assert.equal(player.getBank(0).getAmount(WHIP), 0);
  assert.deepEqual(Store.journalOf(id).map(({ items }) => items), [[[WHIP, 2]], [[WHIP, 3]]]);
});

test("a member who can't be saved moves nothing", async () => {
  const { id, members: [player] } = groupOf(1);
  player.getInventory().adds(COINS, 500);
  player.getInventory().setItem(27, new core.Item(1511, NaN));
  move(player, { put: [COINS] });
  assert.deepEqual([heldBy(player, COINS), stored(id, COINS), Store.journalOf(id).length], [500, 0, 0]);
});

test("a save that is refused afterwards keeps the entry until a later one is stored", async (t) => {
  const { id, members: [player] } = groupOf(1);
  player.getInventory().adds(COINS, 500);
  t.mock.method(console, "error", () => {});
  const refused = t.mock.method(backend, "flush", () => Promise.reject(new Error("refused")));
  move(player, { put: [COINS] });
  await settled();
  refused.mock.restore();
  assert.equal(Store.journalOf(id).length, 1);

  const later = login(player, saveOf(player));
  await backend.flush();
  await settled();
  assert.deepEqual([heldBy(later, COINS), stored(id, COINS), Store.journalOf(id).length], [0, 500, 0]);

  const { id: other, members: [mate] } = groupOf(1);
  mate.getInventory().adds(COINS, 500);
  const mateSave = saveOf(mate);
  const again = t.mock.method(backend, "flush", () => Promise.reject(new Error("refused")));
  move(mate, { put: [COINS] });
  await settled();
  again.mock.restore();
  const back = login(mate, mateSave);
  assert.deepEqual([heldBy(back, COINS), stored(other, COINS), Store.journalOf(other).length], [500, 0, 0]);
});

test("a storage that can't be written moves nothing, at a Save or a login", async (t) => {
  const { id, members: [player] } = groupOf(1);
  player.getInventory().adds(COINS, 500);
  const save = saveOf(player);
  t.mock.method(console, "error", () => {});
  const failing = () => t.mock.method(fs, "renameSync", () => { throw new Error("disk full"); });
  let mock = failing();
  move(player, { put: [COINS] });
  mock.mock.restore();
  assert.deepEqual([heldBy(player, COINS), stored(id, COINS), player.getAttribute(Journal.SEQUENCE_ATTRIBUTE) ?? 0], [500, 0, 0]);

  const release = holdWrites();
  t.after(release);
  move(player, { put: [COINS] });
  mock = failing();
  const back = login(player, save);
  assert.deepEqual([heldBy(back, COINS), stored(id, COINS), Store.journalOf(id).length], [500, 500, 1]);
  open(back);
  assert.equal(Session.current(back), null, "closed until it is settled");
  mock.mock.restore();
  open(back);
  assert.equal(Session.current(back)?.player === back, true);
  assert.deepEqual([heldBy(back, COINS), stored(id, COINS), Store.journalOf(id).length], [500, 0, 0]);
});

test("another character of the same name leaves the entry alone", async (t) => {
  const { id, members: [player] } = groupOf(1);
  player.getInventory().adds(COINS, 500);
  const release = holdWrites();
  t.after(release);
  move(player, { put: [COINS] });
  const league = newPlayer(player.getUsername());
  league.setProfile("league");
  Journal.recover(league);
  assert.deepEqual([stored(id, COINS), Store.journalOf(id).length], [500, 1]);
});

test("nothing is said or written about what stays owed, though another member's entry comes after it", () => {
  const { id, members: [player, other] } = groupOf(2);
  const entry = (member, rest) => ({ account: String(encoded(member.getUsername())), profile: "main", ...rest });
  const journal = [
    entry(player, { sequence: Number.MAX_SAFE_INTEGER, owed: true, items: [[COINS, 600]] }),
    entry(other, { sequence: 1, items: [[COINS, 700]] }),
  ];
  Store.commit(id, [{ id: COINS, amount: 700 }], journal);
  const lines = [];
  player.sendMessage = (line) => lines.push(line);
  assert.equal(Journal.recover(player), true);
  assert.deepEqual([lines, stored(id, COINS), Store.journalOf(id)], [[], 700, journal]);
});
