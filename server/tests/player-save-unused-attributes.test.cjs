// Run after `yarn build`: node --test tests/player-save-unused-attributes.test.cjs
// A save keeps the attributes this world does not use: another world, or this one with other plugins, reads them again.
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { PluginManager } = require("../dist/plugins/PluginManager");

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tsps-unused-attributes-"));
after(() => fs.rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

/** One server process: `options` as in helpers/save-world.cjs. */
function world(options) {
  const run = spawnSync(process.execPath, [path.join(__dirname, "helpers/save-world.cjs"), JSON.stringify(options)], {
    encoding: "utf8", timeout: 60000,
    env: { ...process.env, PLAYER_SAVE_DATABASE_PATH: path.join(directory, "players.sqlite"), PLAYER_SAVE_IMPORT_LEGACY_JSON: "0" },
  });
  const line = run.stdout.split("\n").find((entry) => entry.startsWith("RESULT "));
  assert.ok(line, `the world ran: ${run.stderr.slice(-1500)}`);
  return JSON.parse(line.slice("RESULT ".length));
}

function load(attributes) {
  const save = PlayerSave.fromPlayer(new Player(null));
  save.attributes = attributes;
  const player = new Player(null);
  save.applyToPlayer(player);
  return player;
}

const saved = (player) => PlayerSave.fromPlayer(player).attributes;

test("quest and item state comes back unchanged after saves on a world that does not register it", () => {
  const QUEST = [["test-quest.stage", 0], ["test-quest:parts", 0], ["test-pouch:runes", []], ["test-quest:door", false], ["test-quest:route", null]];
  const FREE = [["test-points", 0]];
  const values = {
    "test-quest.stage": 8, "test-quest:parts": 7, "test-pouch:runes": [{ id: 556, amount: 1200 }, null], "test-quest:door": true,
    "test-quest:route": { order: [3, 1, 2], name: "north", "camelCase": 1.5 }, "test-points": 12,
  };
  world({ name: "traveller", register: [...QUEST, ...FREE], set: values });
  const free = world({ name: "traveller", register: FREE, set: { "test-points": 13 } });
  assert.deepEqual(free.loaded, { "test-points": 12 });
  assert.equal(world({ name: "traveller", register: FREE, saves: 3 }).bytes, free.bytes, "repeated logins and saves add nothing");
  const back = world({ name: "traveller", register: [...QUEST, ...FREE], set: { "test-quest.stage": 0 } });
  assert.deepEqual(back.loaded, { ...values, "test-points": 13 });
  assert.ok(!("test-quest.stage" in back.saved), "a stage set back to its default isn't saved");
  world({ name: "traveller", register: FREE });
  assert.equal(world({ name: "traveller", register: [...QUEST, ...FREE] }).loaded["test-quest.stage"], 0);
});

test("a registered attribute is saved from the player: its default and its removal stay out of the save", () => {
  PlayerSave.persistAttribute("test-own:count", 0);
  PlayerSave.persistAttribute("test-own:plain");
  const player = load({ "test-own:count": 5, "test-own:plain": "a", "test-other:kept": "b" });
  player.setAttribute("test-own:count", 0);
  player.setAttribute("test-own:plain", undefined);
  assert.deepEqual(saved(player), { "test-other:kept": "b" });
});

test("an attribute nothing registers is not on the player, and a value set for it is not saved", () => {
  const player = load({ "test-unloaded:owed": 100 });
  assert.equal(player.getAttribute("test-unloaded:owed"), undefined);
  player.setAttribute("test-unloaded:owed", 1);
  player.setAttribute("test-unloaded:new", 1);
  assert.deepEqual(saved(player), { "test-unloaded:owed": 100 });
});

test("an attribute registered after the login is the player's once they have a value for it", () => {
  const player = load({ "test-late:first": 4, "testLate:second": 6 });
  PlayerSave.persistAttribute("test-late:first", 0);
  PlayerSave.persistAttribute("test-late:second", 0);
  assert.deepEqual(saved(player), { "test-late:first": 4, "test-late:second": 6 });
  player.setAttribute("test-late:first", 0);
  player.setAttribute("test-late:second", 0);
  assert.deepEqual(saved(player), {}, "the default is saved under neither spelling");
});

test("an attribute registered after the login, set and then removed, stays removed", () => {
  const player = load({ "test-late:removed": 4, "test-late:cleared": 5 });
  PlayerSave.persistAttribute("test-late:removed");
  PlayerSave.persistAttribute("test-late:cleared", null);
  player.setAttribute("test-late:removed", 9);
  player.setAttribute("test-late:removed", undefined);
  player.setAttribute("test-late:cleared", undefined);
  assert.deepEqual(saved(player), {});
});

test("a save's kept values are its own: changing them changes neither the player nor a later save", () => {
  const player = load({ "test-copy:pouch": [{ id: 556, amount: 3 }] });
  const first = saved(player);
  first["test-copy:pouch"][0].amount = 99;
  first["test-copy:pouch"].push(null);
  assert.deepEqual(saved(player), { "test-copy:pouch": [{ id: 556, amount: 3 }] });
});

test("an attribute bound to a place holds only near where it was saved, across worlds that do not register it", () => {
  const room = [["test-room:inside", false, { boundToPlace: true }], ["test-room:kills", 0]];
  const visit = (options) => world({ name: "visitor", ...options });
  assert.deepEqual(visit({ register: room, at: [8300, 1700, 0], set: { "test-room:inside": true, "test-room:kills": 3 } }).places, { "test-room:inside": [8300, 1700, 0] });
  assert.equal(visit({ register: room }).loaded["test-room:inside"], true, "a login where they left");
  assert.deepEqual(visit({ register: [], at: [3222, 3218, 0] }).places, { "test-room:inside": [8300, 1700, 0] });
  const back = visit({ register: room });
  assert.deepEqual(back.loaded, { "test-room:inside": false, "test-room:kills": 3 });
  assert.deepEqual(back.displaced, { "test-room:inside": true });
  assert.deepEqual([back.saved, back.places], [{ "test-room:kills": 3 }, null], "it is cleared");
});

test("an unmade save keeps no places", () => {
  PlayerSave.persistAttribute("test-reset:inside", false, { boundToPlace: true });
  const save = PlayerSave.fromPlayer(load({ "test-reset:inside": true }));
  assert.deepEqual(Object.keys(save.attributePlaces), ["test-reset:inside"]);
  save.unmake();
  assert.equal(save.attributePlaces, undefined);
});

test("a camelCase key is kept as it is and loads under its kebab-case one where that is registered", () => {
  const kept = PlayerSave.fromPlayer(load({ "testOld:defender": true }));
  assert.deepEqual(kept.attributes, { "testOld:defender": true });
  PlayerSave.persistAttribute("test-old:defender", false);
  const player = new Player(null);
  kept.applyToPlayer(player);
  assert.equal(player.getAttribute("test-old:defender"), true);
  assert.deepEqual(saved(player), { "test-old:defender": true });
});

test("a snapshot handler sees the kept attributes, and its own changes are saved", (t) => {
  let seen;
  t.mock.method(PluginManager, "emitCustomEvent", (name, { save }) => {
    if (name !== "persistence:snapshot") return;
    seen = { ...save.attributes };
    save.attributes = { ...save.attributes, "test-snapshot:lent": true };
  });
  const player = load({ "test-snapshot:kept": 1 });
  assert.deepEqual(saved(player), { "test-snapshot:kept": 1, "test-snapshot:lent": true });
  assert.deepEqual(seen, { "test-snapshot:kept": 1 });
});

test("an unmade save and a new character keep none, and one character's are not another's", () => {
  const save = PlayerSave.fromPlayer(load({ "test-reset:stage": 3 }));
  save.unmake();
  assert.ok(!("test-reset:stage" in (save.attributes ?? {})));
  const fresh = new Player(null);
  PlayerSave.applyAttributeDefaults(fresh);
  assert.ok(!("test-reset:stage" in saved(fresh)));
  const player = load({ "test-reset:stage": 3 });
  PlayerSave.fromPlayer(new Player(null)).applyToPlayer(player);
  assert.ok(!("test-reset:stage" in saved(player)), "a save loaded later replaces them");
});
