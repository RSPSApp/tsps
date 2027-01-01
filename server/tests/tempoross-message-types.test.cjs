// Run after `yarn build`: node --test tests/tempoross-message-types.test.cjs
//
// Tempoross' routine lines are spam and its warnings, refusals and results are game messages, as in the normal-world
// rev 241-243 recordings on rsprox.com (docs/tempoross.md, "Message types"); the ferry north, the shrine and the
// forfeit are from older captures (3169, 552, 1858). A win short of the first permit has a
// line of its own (0e9d7f0c t719, 1,935 points). Real plugins, a real Player, Cove and Fight, and the real handlers.
const assert = require("node:assert/strict");
const os = require("node:os");
const path = require("node:path");
const { test, before } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { BotPlayerSession } = require("../dist/net/BotPlayerSession");
const { TaskManager } = require("../dist/game/task/TaskManager");
const Shared = require("../plugins/minigames/tempoross/Shared.Tempoross");
const Records = require("../plugins/minigames/tempoross/Records.Tempoross");
const { Cove } = require("../plugins/minigames/tempoross/Cove.Tempoross");
const { Fight } = require("../plugins/minigames/tempoross/Fight.Tempoross");
const { attachAttacks, loseItems } = require("../plugins/minigames/tempoross/Attacks.Tempoross");
const { attachCannons } = require("../plugins/minigames/tempoross/Cannons.Tempoross");
const { attachSupplies } = require("../plugins/minigames/tempoross/Supplies.Tempoross");
const { attachTethers } = require("../plugins/minigames/tempoross/Tethers.Tempoross");
const { attachShrine } = require("../plugins/minigames/tempoross/Shrine.Tempoross");
const { attachHosts } = require("../plugins/minigames/tempoross/Hosts.Tempoross");
const { attachLobby, lobby } = require("../plugins/minigames/tempoross/Lobby.Tempoross");
const StatsBoard = require("../plugins/minigames/tempoross/StatsBoard.Tempoross");

const { ITEM, DATA } = Shared;
const options = new Map();
let core;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  // Fight.reward now records the board's world fastest; keep it out of the real saves.
  StatsBoard._useFile(path.join(os.tmpdir(), `tempoross-stats-message-types-${process.pid}.json`));
  core = PM.getCoreApi();
  // The same handlers the plugin attaches, kept by name so a test can click them.
  const collect = new Proxy({}, {
    get: (_target, hook) => (name, handlers) => {
      if (!["onObjectInteraction", "onNpcInteraction", "onNpcsInteraction"].includes(hook)) return;
      for (const each of [name].flat()) options.set(each, { ...options.get(each), ...handlers });
    },
  });
  for (const attach of [attachAttacks, attachCannons, attachSupplies, attachTethers, attachShrine, attachHosts, attachLobby]) attach(collect);
});

/** A real Player whose chat is recorded as ["spam"|"game", text]; any other chat type keeps its number. */
function sailor(t, name) {
  const player = new Player(new BotPlayerSession());
  player.setUsername(name);
  t.mock.method(player, "isRegistered", () => true);
  const chat = [];
  t.mock.method(player, "sendMessage", (text) => chat.push(["game", text]));
  const sender = player.getPacketSender();
  t.mock.method(sender, "sendTypedMessage", (type, text) => {
    chat.push([{ [core.ChatType.SPAM]: "spam", [core.ChatType.GAME]: "game" }[type] ?? type, text]);
    return sender;
  });
  t.mock.method(sender, "sendSound", () => sender); // chainable, as a real session's sender is
  return { player, chat };
}

/** The sailor in a real cove with its fight set up. */
function atSea(t, name) {
  const { player, chat } = sailor(t, name);
  const cove = new Cove();
  cove.arrive(player, 0);
  cove.fight = new Fight(cove);
  cove.fight.setUp();
  t.after(() => { cove.leave(player); cove.end(); });
  chat.length = 0;
  return { player, chat, cove, fight: cove.fight };
}

const tick = (count) => { for (let i = 0; i < count; i++) TaskManager.process(); };
const lines = (chat, pattern) => chat.filter(([, text]) => pattern.test(text));

test("tether, untether and repair are spam, for a mast and a totem pole", (t) => {
  const { player, chat, fight } = atSea(t, "tempo-tether");
  player.getInventory().adds(ITEM.ROPE, 1);
  player.getInventory().adds(ITEM.HAMMER, 1);
  for (const kind of ["mast", "totem pole"]) {
    const handlers = options.get(kind[0].toUpperCase() + kind.slice(1));
    const site = fight.tethers.sites.find((each) => each.data.kind === kind);
    chat.length = 0;
    assert.equal(handlers.Tether({ player, object: site.loc }), true);
    tick(2);
    assert.deepEqual(lines(chat, /tether/), [["spam", `You securely tether yourself to the ${kind}.`]]);
    chat.length = 0;
    assert.equal(handlers.Untether({ player, object: site.loc }), true);
    tick(1);
    assert.deepEqual(lines(chat, /tether/), [["spam", `You untether yourself from the ${kind}.`]]);
    chat.length = 0;
    site.broken = true;
    assert.equal(options.get(`Damaged ${kind}`).Repair({ player, object: site.loc }), true);
    tick(3);
    assert.equal(site.broken, false);
    assert.deepEqual(lines(chat, /repair/), [["spam", `You repair the ${kind}.`]]);
  }
});

// rsprox.com d02b70914fed4bcdbca06ced647950ac, ticks 2661-2665: one repair sound, "You're already repairing that." on the
// second click, and the mast repaired a tick after it.
test("a second Repair click is refused and leaves the running repair alone, for a mast and a totem pole", (t) => {
  const { player, chat, fight } = atSea(t, "tempo-again");
  player.getInventory().adds(ITEM.HAMMER, 1);
  const { sendSound } = player.getPacketSender();
  for (const kind of ["mast", "totem pole"]) {
    const [site, other] = fight.tethers.sites.filter((each) => each.data.kind === kind)
      .concat(fight.tethers.sites.filter((each) => each.data.kind !== kind));
    const { Repair } = options.get(`Damaged ${kind}`);
    site.broken = true;
    chat.length = 0;
    sendSound.mock.resetCalls();
    assert.equal(Repair({ player, object: site.loc }), true);
    tick(1);
    assert.equal(Repair({ player, object: site.loc }), true);
    assert.deepEqual(chat, [["game", "You're already repairing that."]]);
    assert.equal(site.broken, true);
    tick(1);
    assert.equal(site.broken, false, "repaired on the first click's tick");
    assert.deepEqual(lines(chat, /^You repair/), [["spam", `You repair the ${kind}.`]]);
    assert.equal(sendSound.mock.calls.filter(({ arguments: [id] }) => id === Shared.SOUND.REPAIR).length, 1);

    // A click on another broken site moves the repair there, and a repair that has ended is not "already" going on.
    site.broken = other.broken = true;
    chat.length = 0;
    Repair({ player, object: site.loc });
    Repair({ player, object: other.loc });
    assert.deepEqual(chat, []);
    tick(3);
    assert.deepEqual([site.broken, other.broken], [true, false]);
    other.broken = false;
    chat.length = 0;
    Repair({ player, object: site.loc });
    assert.deepEqual(chat, []);
    tick(3);
    assert.equal(site.broken, false);
  }
});

test("dousing a fire is spam; having no water is a game message", (t) => {
  const { player, chat, fight } = atSea(t, "tempo-douse");
  fight.attacks.ignite([3044, 2862], { strike: true });
  const [fire] = fight.attacks.fires.values();
  const { Douse } = options.get("<col=00ffff>Fire</col>");
  assert.equal(Douse({ player, npc: fire.npc }), true);
  assert.deepEqual(lines(chat, /fire/), [["game", "You need a bucket of water to put out the fire."]]);
  chat.length = 0;
  player.getInventory().adds(ITEM.BUCKET_OF_WATER, 1);
  Douse({ player, npc: fire.npc });
  assert.deepEqual(lines(chat, /fire/), [["spam", "You extinguish the fire."]]);
  assert.equal(fight.attacks.fires.size, 0);
});

test("filling a cannon and a bucket are spam", (t) => {
  const { player, chat, cove, fight } = atSea(t, "tempo-fill");
  player.getInventory().adds(ITEM.RAW, 1);
  options.get("<col=00ffff>Ammunition crate</col>").Fill({ player, npc: fight.cannons.crates[0].npc });
  assert.deepEqual(lines(chat, /cannon/), [["spam", "You start loading harpoonfish into the cannon."]]);
  chat.length = 0;
  player.getInventory().adds(ITEM.BUCKET, 2);
  options.get("Water pump")["Fill-bucket"]({ player, object: { getLocation: () => cove.tile([3035, 2852, 0]) } });
  tick(3);
  assert.equal(player.getInventory().getAmount(ITEM.BUCKET_OF_WATER), 2);
  assert.deepEqual(lines(chat, /bucket/), Array(2).fill(["spam", "You fill the bucket with water."]));
});

test("an ammunition crate without harpoonfish to load is refused in a message box (33c7506e t3530)", (t) => {
  const { player, chat, fight } = atSea(t, "tempo-empty");
  const chains = [];
  t.mock.method(player.getDialogueManager(), "startDialogues", (chain) => chains.push(chain));
  options.get("<col=00ffff>Ammunition crate</col>").Fill({ player, npc: fight.cannons.crates[0].npc });
  assert.deepEqual(chat, []);
  assert.deepEqual(chains.map((chain) => chain.getDialogues().get(0).text), ["You need to catch some harpoonfish first."]);
});

// rsprox 242/911784 t7343-7344 and seven more: each time a fire took the loader's last fish.
test("a loader whose last fish the fire takes is told the cannon is full; loading the last one says nothing", (t) => {
  const { player, fight } = atSea(t, "tempo-burnt");
  const boxes = [];
  t.mock.method(player.getDialogueManager(), "startDialogues", (chain) => boxes.push(chain.getDialogues().get(0).text));
  const [crate] = fight.cannons.crates;
  const { Fill } = options.get("<col=00ffff>Ammunition crate</col>");
  player.getInventory().adds(ITEM.RAW, 2);
  Fill({ player, npc: crate.npc });
  tick(8);
  assert.deepEqual([crate.queue.length, boxes], [2, []]);

  player.getInventory().adds(ITEM.RAW, 2);
  Fill({ player, npc: crate.npc });
  tick(1);
  assert.equal(player.getInventory().getAmount(ITEM.RAW), 1);
  t.mock.method(Shared, "randomInt", () => 3);
  loseItems(player, "fire");
  assert.deepEqual(boxes, [], "only as the next one should go in");
  tick(8);
  assert.deepEqual([crate.queue.length, boxes], [3, ["The cannon is full."]]);
});

test("cooking at the shrine is spam, a line a fish; having none to cook is a game message", (t) => {
  const { player, chat, cove } = atSea(t, "tempo-cook");
  const object = { getLocation: () => cove.tile([3035, 2852, 0]) };
  const cook = options.get("Shrine")["Cook-at"];
  assert.equal(cook({ player, object }), true);
  assert.deepEqual(lines(chat, /cook/), [["game", "You have no raw harpoonfish to cook."]]);
  chat.length = 0;
  player.getInventory().adds(ITEM.RAW, 2);
  cook({ player, object });
  tick(DATA.ticks.cook * 2 + 1);
  assert.equal(player.getInventory().getAmount(ITEM.COOKED), 2);
  assert.deepEqual(lines(chat, /cook/), Array(2).fill(["spam", "You successfully cook a harpoonfish."]));
});

test("forfeiting sails home on a spam line", (t) => {
  const { player, chat, cove } = atSea(t, "tempo-forfeit");
  const chains = [];
  t.mock.method(player.getDialogueManager(), "startDialogues", (chain) => chains.push(chain));
  const npc = cove.fight.cannons.crates[0].npc; // any npc of the cove will do as the host
  assert.equal(options.get("Captain Pudi").Forfeit({ player, npc, npcId: npc.getId() }), true);
  chains[0].getDialogues().get(1).execute(1); // "Yes, I really want to leave."
  assert.deepEqual(chat, [["spam", "You sail back to the Ruins of Unkah."]]);
});

test("the boat out and the ferries south and north are spam", (t) => {
  const { player, chat } = sailor(t, "tempo-boats");
  player.getSkillManager().setCurrentLevel(core.Skill.FISHING, 99).setMaxLevel(core.Skill.FISHING, 99);
  options.get("Ferryman Sathwood").Ferry({ player });
  tick(10);
  assert.deepEqual(chat, [["spam", "You ride the little boat south to the Ruins of Unkah."]]);
  chat.length = 0;
  options.get("Ferryman Nathwood").Ferry({ player });
  tick(10);
  assert.deepEqual(chat, [["spam", "You ride the little boat north to Al Kharid."]]);
  chat.length = 0;
  options.get("Rope ladder")["Solo-start"]({ player, objectId: Shared.LOC.LADDER });
  for (let i = 0; i < 10 && !chat.length; i++) tick(1);
  assert.deepEqual(chat, [["spam", "The Spirit Anglers weigh anchor and sail you out to face Tempoross."]]);
  TaskManager.cancelTasks(lobby); // the sailing itself is not under test
});

test("a win short of the first permit says so and is no kill; 2,000 points gives the permit line and the kill", (t) => {
  const { player, chat } = sailor(t, "tempo-permits");
  const win = (points) => {
    chat.length = 0;
    player.getPacketSender().sendVarbit(Shared.VARBIT.POINTS, points);
    Fight.prototype.reward.call({ cove: { crew: 1 } }, player, 600);
    return lines(chat, /permit|kill count|CA_ID/);
  };
  // The plugin's count, the Combat Achievements count and the kill-count varp (total_tempoross_kills).
  const kills = () => {
    const request = { player, monster: "Tempoross" };
    Shared.api().emitCustomEvent("combat-achievements:count", request);
    return [Records.kills(player), request.total, player.getPacketSender().getVarp(Shared.VARP.KILLS)];
  };
  const none = (total) => [["game", `You didn't gain enough points to earn a reward permit. Total permits: ${total}.`]];
  assert.deepEqual(win(1935), none(0));
  assert.deepEqual(kills(), [0, 0, 0]);
  const [permit, count, ...tasks] = win(DATA.points.firstPermit);
  assert.deepEqual([permit, count], [
    ["game", "Reward permits: <col=ef1020>1</col>. Total permits: <col=ef1020>1</col>."],
    ["game", "Your Tempoross kill count is: <col=ff0000>1</col>."],
  ]);
  assert.equal(tasks.length, 1, "the solo, unhit win's own task comes with the kill");
  assert.match(tasks[0][1], /^CA_ID:\d+\|.*The Lone Angler/);
  assert.deepEqual(kills(), [1, 1, 1]);
  assert.deepEqual(win(DATA.points.firstPermit - 1), none(1), "the total counts the permits already held");
  assert.deepEqual(kills(), [1, 1, 1], "no kill without a permit");
});
