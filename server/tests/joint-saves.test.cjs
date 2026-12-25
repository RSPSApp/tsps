// Run after `yarn build`: node --test tests/joint-saves.test.cjs
// Items that go from one player straight to another are stored for both in one write, as a trade's are
// (docs/player-saves.md). Real plugins, Players and SQLite backend: the messages counted are the writer's transactions.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, before, test } = require("node:test");

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tsps-joint-saves-"));
process.env.PLAYER_SAVE_DATABASE_PATH = path.join(directory, "players.sqlite");
process.env.PLAYER_SAVE_IMPORT_LEGACY_JSON = "0";
const h = require("./joint-save-routes.cjs");

before(h.setup);
after(async () => {
  h.teardown();
  await h.persistence.flush();
  h.persistence.database.close();
  await h.persistence.writer?.terminate();
  fs.rmSync(directory, { recursive: true, force: true });
});

const saved = (player) => JSON.parse(h.persistence.database.prepare("SELECT save_json AS json FROM player_saves WHERE username = ?")
  .get(h.persistence.normalizeUsername(player.getUsername())).json);

/** The names in each of the writer's transactions, in order. */
function writes(t) {
  const sent = [];
  const send = h.persistence.send;
  t.mock.method(h.persistence, "send", function (players) {
    sent.push(players.map(({ username }) => username).sort());
    return send.call(this, players);
  });
  return sent;
}

async function start(route) {
  const players = route.make();
  route.begin?.(players);
  h.persistence.saveTogether(players, "start");
  await h.persistence.flush();
  return players;
}

for (const [name, route] of Object.entries(h.routes)) {
  test(`${name}: both players are stored in one write`, async (t) => {
    const players = await start(route);
    const names = players.map((player) => player.getUsername()).sort();
    const before = players.map((player) => route.worth(saved(player)));
    const sent = writes(t);
    route.run(players);
    await h.persistence.flush();
    assert.deepEqual(sent, [names]);
    const now = players.map((player) => route.worth(saved(player)));
    assert.notDeepEqual(now, before, "something changed hands");
    assert.equal(now[0] + now[1], before[0] + before[1]);
  });
}

/** Something in their inventory that no save is written with. */
const spoil = (player) => player.getInventory().setItem(27, new h.core.Item(h.core.ItemIdentifiers.LOGS, NaN));
const live = (player) => JSON.parse(h.persistence.serialize(player));

for (const name of ["bond", "tip jar", "treasure chest", "prize chest"]) for (const side of [0, 1]) {
  test(`${name}: nothing changes hands when the ${["first", "second"][side]} player can't be saved`, async (t) => {
    t.mock.method(console, "error", () => {});
    const route = h.routes[name];
    const players = await start(route);
    const before = players.map((player) => route.worth(live(player)));
    spoil(players[side]);
    const sent = writes(t);
    route.run(players);
    assert.deepEqual(players.map((player) => route.worth(live(player))), before);
    await h.persistence.flush();
    assert.deepEqual(sent, []);
  });
}

test("a Christmas cracker isn't pulled when one of the two can't be saved", (t) => {
  t.mock.method(console, "error", () => {});
  const I = h.core.ItemIdentifiers;
  for (const side of [0, 1]) {
    const players = [h.player("puller", [[I.CHRISTMAS_CRACKER, 1]]), h.player("pulled")];
    spoil(players[side]);
    h.useOn(...players, I.CHRISTMAS_CRACKER);
    for (let menu = 0; menu < 2; menu++) {
      const wish = players[0].getCreationMenu();
      players[0].setCreationMenu(null);
      wish.execute(wish.getItems()[0], 1);
    }
    assert.equal(players[0].getInventory().getAmount(I.CHRISTMAS_CRACKER), 1);
    assert.deepEqual(players.map((player) => player.getInventory().getAmount(I.RED_PARTYHAT)), [0, 0]);
  }
});

test("a Christmas cracker's two pullers are stored in one write", async (t) => {
  const I = h.core.ItemIdentifiers;
  const [player, target] = [h.player("puller", [[I.CHRISTMAS_CRACKER, 1]]), h.player("pulled")];
  const sent = writes(t);
  h.useOn(player, target, I.CHRISTMAS_CRACKER);
  for (const wish of ["partyhat", "trinket"]) {
    const menu = player.getCreationMenu();
    assert.ok(menu, wish);
    player.setCreationMenu(null);
    menu.execute(menu.getItems()[0], 1);
  }
  await h.persistence.flush();
  assert.deepEqual(sent, [["pulled", "puller"]]);
  for (const who of [player, target]) assert.equal(saved(who).inventory.some((item) => item?.id === I.RED_PARTYHAT), true);
});

test("one of them logging out in the same operation is saved after both, not before", async (t) => {
  const route = h.routes.bond;
  const players = await start(route);
  const sent = writes(t);
  route.run(players);
  players[0].onLogout();
  players[0].saveLast();
  await h.persistence.flush();
  assert.deepEqual(sent[0], ["bondgiver", "bondtaker"]);
  assert.equal(saved(players[0]).inventory.length > 0, true);
  assert.equal(route.worth(saved(players[0])), 4);
  assert.equal(route.worth(saved(players[1])), 1);
});

test("a direct save of one of them in the same operation comes after both", async (t) => {
  const players = await start(h.routes.bond);
  const sent = writes(t);
  h.routes.bond.run(players);
  h.persistence.save(players[1], "autosave");
  await h.persistence.flush();
  assert.deepEqual(sent[0], ["bondgiver", "bondtaker"]);
});

test("requests that share a player are one write; a bot is left out, and others are saved on their own", async (t) => {
  const [a, b, c, d, bot] = ["joina", "joinb", "joinc", "joind", "joinbot"].map((name) => h.player(name));
  bot.setAttribute("bot-skip-persistence", true);
  const sent = writes(t);
  h.PM.emitCustomEvent("persistence:save", { players: [a, b], reason: "first" });
  h.PM.emitCustomEvent("persistence:save", { players: [b, c], reason: "second" });
  h.PM.emitCustomEvent("persistence:save", { players: [d, bot], reason: "third" });
  assert.deepEqual(sent, [], "nothing before the operation is over");
  await h.persistence.flush();
  assert.deepEqual(sent, [["joina", "joinb", "joinc"], ["joind"]]);
});
