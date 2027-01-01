// A player's login ends with "player:bootstrap-complete", on which the quests and others send what the player's client is to show
// (NetworkBuilder.sendPlayerBootstrap). The bots host logs its bots in itself, so it ends their login the same way, once their
// account is set up: a bot sees what a player with that account sees.
// Run after `yarn build`: node --test tests/bot-login-finished.test.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, before, test } = require("node:test");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bot-login-finished-"));
process.env.TSPS_GROUP_STORAGE_FILE = path.join(dir, "group-storage.json");
process.env.TSPS_CLANS_FILE = path.join(dir, "clans.json");
const h = require("./quest-capture-harness.cjs");

const TEOMAT = [1454, 3173];
const ITZLA_VIS_VARBIT = 11123; // vmq3_itzla_vis: 1 shows Prince Itzla at the Teomat
before(() => h.setup([TEOMAT], { definitions: true }));
after(() => {
  h.teardown();
  fs.rmSync(dir, { recursive: true, force: true });
});

const logOut = (Host, player) => {
  if (Host.entryList().some((entry) => entry.player === player)) Host.remove(player.getUsername());
  h.core.World.getPlayers().remove(player);
};

/** Logs a bot in through the real host, as far as its first turn: its script does not play. */
function logIn(t, setup, { name = "Finisher", persistent = false } = {}) {
  const Host = require("../plugins/bots/Host.Bots");
  const { World } = h.core;
  const script = [...Host.scripts().values()].find((each) => each.style !== "director");
  const [username] = Host.deploy({ script: script.id, at: { x: TEOMAT[0], y: TEOMAT[1] - 1, z: 0 }, names: [name], setup, persistent });
  const entry = Host.entryOf(username), { player } = entry;
  t.after(() => logOut(Host, player));
  entry.held = true;
  const queue = World.getAddPlayerQueue();
  queue.splice(queue.indexOf(player), 1);
  assert.equal(World.getPlayers().add(player, true), true);
  Host.turn(entry, Date.now());
  return { Host, entry, player };
}

test("a bot whose account has finished Twilight's Promise is shown Prince Itzla at the Teomat, as a player is", (t) => {
  const { player } = logIn(t, { quests: { "Twilight's Promise": "complete" } });
  assert.equal(player.getPacketSender().getVarbit(ITZLA_VIS_VARBIT), 1);
});

test("a bot's login finishes once, on its first turn", (t) => {
  const finished = [], emit = h.PM.emitCustomEvent;
  h.PM.emitCustomEvent = function (name, event) {
    if (name === "player:bootstrap-complete") finished.push(event.username);
    return emit.call(this, name, event);
  };
  t.after(() => { h.PM.emitCustomEvent = emit; });
  const { Host, entry } = logIn(t, null);
  Host.turn(entry, Date.now());
  assert.deepEqual(finished, ["Finisher"]);
});

/**
 * What the server keeps by name for an account that is away, as its last saves left it: a clan it owns with a coffer
 * deposit, and a group storage withdrawal. A login that takes itself for that account finds neither in its save, and undoes both.
 */
function awayAccount(name) {
  const Clans = require("../plugins/interface/clans/Store.Clans"), Storage = require("../plugins/interface/groupstorage/Store.GroupStorage");
  const account = name.toLowerCase(), COINS = 995, WHIP = 4151, groupId = 77001;
  const clan = Clans.create({
    name: `Clan of ${name}`.slice(0, 20), creationTime: 1, updateNum: 1, allowGuests: true, talkRank: -1, kickRank: 100, ownerLastSeen: Date.now() - 1000, resignDueAt: 0,
    members: [{ account, name, rank: 126, joinRuneDay: 1, lastSeenDay: 1, muted: false, leftChannel: false }],
    coffer: 5000, cofferJournal: [{ account, profile: "main", sequence: 1, delta: 5000 }],
  });
  Storage.commit(groupId, [{ id: COINS, amount: 10 }], [{ account: String(h.core.Misc.stringToLongBigInt(name)), profile: "main", sequence: 1, items: [[WHIP, -1]] }]);
  return () => structuredClone({
    coffer: clan.coffer, entries: clan.cofferJournal, members: clan.members, ownerLastSeen: clan.ownerLastSeen,
    storage: Storage.slotsOf(groupId).filter(Boolean), journal: Storage.journalOf(groupId),
  });
}

test("a bot that shares its name with an account that is away leaves that account's clan and group storage alone", (t) => {
  const kept = awayAccount("Namesake"), before = kept();
  const { player } = logIn(t, { quests: { "Twilight's Promise": "complete" } }, { name: "Namesake" });
  assert.deepEqual(kept(), before);
  assert.equal(player.getPacketSender().getVarbit(ITZLA_VIS_VARBIT), 1, "and is still shown what its quests have earned");
});

/** Stores an account of that name with this password, as its last logout would. */
async function saveAccount(name, password, attributes = {}) {
  const { core } = h, backend = core.GameConstants.PLAYER_PERSISTENCE;
  const player = new core.Player(new core.BotPlayerSession(), new core.Location(...TEOMAT, 0));
  player.setUsername(name);
  player.setLongUsername(core.Misc.stringToLongBigInt(name));
  core.PlayerSave.applyAttributeDefaults(player);
  player.setPasswordHashWithSalt(password);
  for (const [key, value] of Object.entries(attributes)) player.setAttribute(key, value);
  backend.save(player);
  await backend.flush(player);
  assert.equal(String(backend.load(name).getPasswordHashWithSalt() ?? ""), password, "stored");
}

for (const [name, password, what] of [["Hashed", "a1b2:c3d4", "a hashed password"], ["Plain", "letmein", "a password from before hashing"], ["Blank", "", "no password yet"]]) {
  test(`a player's save with ${what}, loaded by a plan that names it, stays theirs`, async (t) => {
    await saveAccount(name, password);
    const kept = awayAccount(name), before = kept();
    const { player } = logIn(t, null, { name, persistent: true });
    assert.equal(player.getPasswordHashWithSalt(), password, "the password they log in with");
    assert.deepEqual(kept(), before);
  });
}

test("a saved bot account is settled as a player's is", async (t) => {
  await saveAccount("Regular", "bot:0123", { "bots:pool": "woodcutting" });
  const kept = awayAccount("Regular"), before = kept();
  logIn(t, null, { name: "Regular", persistent: true });
  const now = kept();
  assert.equal(now.coffer, 0, "the deposit its save doesn't hold is undone");
  assert.notDeepEqual(now.storage, before.storage, "and so is the withdrawal");
  assert.notEqual(now.members[0].lastSeenDay, 1, "its clan has seen it");
});

test("a new saved bot gets a password nobody can type, and its next login is its own", async (t) => {
  const { Host, player } = logIn(t, null, { name: "Newcomer", persistent: true });
  const password = player.getPasswordHashWithSalt(), backend = h.core.GameConstants.PLAYER_PERSISTENCE;
  assert.match(password, /^bot:/);
  backend.save(player);
  await backend.flush(player);
  logOut(Host, player);
  const kept = awayAccount("Newcomer");
  const again = logIn(t, null, { name: "Newcomer", persistent: true });
  assert.equal(again.player.getPasswordHashWithSalt(), password);
  assert.equal(kept().coffer, 0, "settled");
});

test("a new saved bot logged out before its first turn is not saved, so its next login still gets its setup", async (t) => {
  const Host = require("../plugins/bots/Host.Bots"), backend = h.core.GameConstants.PLAYER_PERSISTENCE;
  const level = (player) => player.getSkillManager().getMaxLevel(h.core.Skill.MINING), setup = { skills: { mining: 40 } };
  const script = [...Host.scripts().values()].find((each) => each.style !== "director");
  Host.deploy({ script: script.id, at: { x: TEOMAT[0], y: TEOMAT[1] - 1, z: 0 }, names: ["Early"], setup, persistent: true });
  const { player } = Host.entryOf("Early"), queue = h.core.World.getAddPlayerQueue();
  queue.splice(queue.indexOf(player), 1);
  h.core.World.getPlayers().add(player, true);
  logOut(Host, player);
  await backend.flush(player);
  const again = logIn(t, setup, { name: "Early", persistent: true });
  assert.equal(level(again.player), 40);
  logOut(Host, again.player);
  await backend.flush(again.player);
  const saved = logIn(t, { skills: { mining: 20 } }, { name: "Early", persistent: true });
  assert.equal(level(saved.player), 40, "saved from its first turn on, and a saved account gets no setup");
});

test("an account whose save can't be read does not log in, so nothing is saved over it", (t) => {
  const Host = require("../plugins/bots/Host.Bots"), backend = h.core.GameConstants.PLAYER_PERSISTENCE;
  t.mock.method(console, "error", () => {});
  t.mock.method(backend, "load", () => { throw new Error("unreadable"); });
  const script = [...Host.scripts().values()].find((each) => each.style !== "director");
  assert.deepEqual(Host.deploy({ script: script.id, at: { x: TEOMAT[0], y: TEOMAT[1] - 1, z: 0 }, names: ["Unreadable"], persistent: true }), []);
});
