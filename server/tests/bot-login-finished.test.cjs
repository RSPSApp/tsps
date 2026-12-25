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

/** Logs a bot in through the real host, as far as its first turn: its script does not play. */
function logIn(t, setup, { name = "Finisher", beforeTurn } = {}) {
  const Host = require("../plugins/bots/Host.Bots");
  const { World } = h.core;
  const script = [...Host.scripts().values()].find((each) => each.style !== "director");
  const [username] = Host.deploy({ script: script.id, at: { x: TEOMAT[0], y: TEOMAT[1] - 1, z: 0 }, names: [name], setup });
  const entry = Host.entryOf(username), { player } = entry;
  t.after(() => { Host.remove(username); World.getPlayers().remove(player); });
  entry.held = true;
  const queue = World.getAddPlayerQueue();
  queue.splice(queue.indexOf(player), 1);
  assert.equal(World.getPlayers().add(player, true), true);
  beforeTurn?.(player);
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

test("a player's saved account a plan names is not the bots' own either", (t) => {
  const kept = awayAccount("Borrowed"), before = kept();
  logIn(t, null, { name: "Borrowed", beforeTurn: (player) => {
    player.setAttribute("bots:loaded", true);
    player.setPasswordHashWithSalt("a1b2:c3d4");
  } });
  assert.deepEqual(kept(), before);
});

test("a saved bot account is settled as a player's is", (t) => {
  const kept = awayAccount("Regular"), before = kept();
  logIn(t, null, { name: "Regular", beforeTurn: (player) => {
    player.setAttribute("bots:loaded", true);
    player.setPasswordHashWithSalt("bot:0123");
  } });
  const now = kept();
  assert.equal(now.coffer, 0, "the deposit its save doesn't hold is undone");
  assert.notDeepEqual(now.storage, before.storage, "and so is the withdrawal");
  assert.notEqual(now.members[0].lastSeenDay, 1, "its clan has seen it");
});
