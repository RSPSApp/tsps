// Run after `yarn build`: node --test tests/recorded-reward-lines.test.cjs
//
// The reward lines recordings show: a port task's payment and shark paint (rsprox 242/912183 t1742, 243/922369,
// 235/03455 t1113, 241/900141 t8249), the Hueycoatl's "You received" (237/04052 t192, 235/03399) and Nex's drop lines
// (227/910540 t1821 and t2317, 910400 t1455, 234/00806 to 00808). Real Players and the loaded plugins; what the drop
// tables give is fixed here.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, afterEach, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const LOOT_ON = 5399, LOOT_VALUE = 5400, LOOT_UNTRADEABLES = 5402;
const BLOOD_RUNE = 565, SOUL_RUNE = 566, SHARD = 26231, TORVA_LEGS = 26380, ELITE_CLUE = 12073;
const PAINT = "@mes_hl_pur@You've received some paint!";
let core, next = 6900;
/** What a boss's table gives for an entry filter, in place of its own rolls. */
let table = null;
/** Players whose clues come as scroll boxes, as a finished X Marks the Spot has it. */
const scrollBoxes = new Set();

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3222, 3218);
  PM.emitServerStartup({});
  const probe = PM.createApi("RewardLinesProbe");
  probe.onCustomEvent("treasure-trails:scroll-boxes", (request) => { if (scrollBoxes.has(request.player)) request.unlocked = true; });
  probe.onCustomEvent("npc-drops:roll-table", (request) => {
    if (table) request.drops.splice(0, Infinity, ...table.filter(({ entry }) => request.entryFilter(entry)).map(({ entry, ...drop }) => ({ ...drop })));
  });
});
after(() => PM.emitServerShutdown({}));
afterEach(() => { table = null; scrollBoxes.clear(); });

function actor(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("rewards" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setAttribute("ironman:initial-setup-pending", false);
  p.setLocation(new core.Location(3222, 3218, 0));
  p.needsPlacement = false;
  const told = [];
  const send = p.sendMessage.bind(p);
  p.sendMessage = (text, ...rest) => { told.push(String(text)); return send(text, ...rest); };
  t.after(() => {
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  return { p, told, inv: p.getInventory(), name: p.getDisplayName() };
}
const fill = ({ inv }) => { while (inv.getFreeSlots() > 0) inv.adds(core.ItemIdentifiers.BRONZE_DAGGER, 1); };
const settle = () => new Promise((resolve) => setImmediate(resolve));
const notifications = ({ p }, on, value = 0) => {
  p.getPacketSender().sendVarbit(LOOT_ON, on ? 1 : 0);
  p.getPacketSender().sendVarbit(LOOT_VALUE, value);
};

test("a port task names its payment, and its shark paint comes first, once, also with a full inventory", (t) => {
  const common = require("../plugins/skills/sailing/porttasks/Common.PortTasks");
  const ledger = require("../plugins/skills/sailing/porttasks/Ledger.PortTasks");
  const task = common.taskById(20);
  const paid = (told) => told.filter((line) => /paint!|port task|New item added/.test(line));
  const finish = ({ p }, roll) => {
    common.setSlots(p, [{ id: task.id, taken: 0, delivered: task.amount }]);
    ledger.complete(p, 0, task, () => roll);
  };
  const line = (bag) => `You have finished the <col=0090bc>${task.name}</col> port task and been given <col=0090bc>1 x ${bag}</col> as payment.`;
  const bagName = (roll) => core.CacheDefinitions?.getItem?.(ledger.rewardBag(task, () => roll))?.name
    ?? core.ItemDefinition.forId(ledger.rewardBag(task, () => roll)).getName();
  assert.match(bagName(0.5), /^\w+ port coin bag$/);
  assert.match(bagName(0), /^\w+ port reward bag \([a-z ]+\)$/);

  const f = actor(t), other = actor(t);
  finish(f, 0.5);
  assert.deepEqual(paid(f.told), [line(bagName(0.5))], "no paint, no paint line");
  f.told.length = 0;
  finish(f, 0);
  assert.deepEqual(paid(f.told).map((text) => text.replace(/^New item added.*/, "log")), ["log", PAINT, line(bagName(0))]);
  assert.deepEqual(paid(other.told), []);

  const full = actor(t);
  fill(full);
  finish(full, 0);
  assert.deepEqual(paid(full.told).slice(-2), [PAINT, line(bagName(0))]);
  assert.equal(full.told.filter((text) => text === PAINT).length, 1);
});

test("a port task that pays nothing names no payment, and a bounty names its coins", (t) => {
  const common = require("../plugins/skills/sailing/porttasks/Common.PortTasks");
  const ledger = require("../plugins/skills/sailing/porttasks/Ledger.PortTasks");
  const bounty = require("../plugins/skills/sailing/porttasks/Bounty.PortTasks");
  const f = actor(t);
  ledger.complete(f.p, 0, { ...common.taskById(20), name: "Pandemonium pirate looty delivery", noReward: true }, () => 0);
  assert.deepEqual(f.told.filter((line) => /port task|paint/.test(line)),
    ["You have finished the <col=0090bc>Pandemonium pirate looty delivery</col> port task."]);

  f.told.length = 0;
  const task = common.DATA.tasks.find((row) => row.name === "Pandemonium tern bounty");
  const { part, amount } = bounty.bountyOf(task);
  common.setSlots(f.p, [{ id: task.id, taken: 0, delivered: 0 }]);
  f.inv.adds(part, amount);
  PM.emitCustomEvent("port-tasks:bounty-accepted", { player: f.p, task, index: 0 });
  bounty.claim({ player: f.p }, () => 0.5);
  assert.deepEqual(f.told.filter((line) => /port task/.test(line)),
    ["You have finished the <col=0090bc>Pandemonium tern bounty</col> port task and been given <col=0090bc>3465 x Coins</col> as payment."]);
});

test("the Hueycoatl: the whole roll as dropped, then each player's own share as received", (t) => {
  const { killed } = require("../plugins/bosses/hueycoatl/Kills.Hueycoatl");
  const Shared = require("../plugins/bosses/hueycoatl/Shared.Hueycoatl");
  table = [{ entry: {}, itemId: 561, amount: 400 }];
  const half = actor(t), none = actor(t);
  const head = core.NPC.create(Shared.NPC.HEAD, half.p.getLocation().clone());
  const part = Shared.TOTAL_HITPOINTS / 8;
  const fight = { head, spawnedAt: core.World.getProcessCycle() - 200, joinedAt: new Map(),
    damage: new Map([[half.p, { body: part, head: part, tail: 2 * part }], [none.p, { body: 1, head: 0, tail: 0 }]]) };
  killed({ fight, area: null, arenaPlayers: () => [half.p, none.p], tile: () => half.p.getLocation().clone(), graphic() {} });
  const pink = ({ told }) => told.filter((line) => line.startsWith("<col=ff289d>"));
  assert.deepEqual(pink(half), ["<col=ff289d>The Hueycoatl dropped: 400 x Nature rune</col>", "<col=ff289d>You received: 200 x Nature rune</col>"]);
  assert.deepEqual(pink(none), []);
});

/** Nex paid to `damage` ([actor, amount]) through her fight's own won(). */
function nexKill(damage) {
  const { Fight } = require("../plugins/bosses/nex/Fight.Nex");
  const players = damage.map(([{ p }]) => p);
  Object.assign(Object.create(Fight.prototype), {
    boss: null, owed: null, endTick: 400, contribution: new Map(damage.map(([{ p }, amount]) => [p, amount])), musicPlayers: new Set(),
    deaths: 1, startPlayers: players.length, arena: { area: null, private: false, inChamber: () => true }, players: () => players, finish() {},
    record: { siphonHealed: true, hitBy: new Map(), coughing: new Set() },
  }).won(players[0].getLocation().clone());
}
/** Every kill's two common drops, in place of the weighted ones. */
function commons(t, ...entries) {
  const { data } = require("../plugins/bosses/nex/Common.Nex");
  t.mock.property(data.loot, "commons", entries.map((entry) => [{ weight: 1, floor: 1, ...entry }]));
}
/** Her lines: from "Nex dropped" on, the tasks left out. */
const nexLines = ({ told }) => told.filter((line) => /Nex dropped|MVP|received a drop|(Valuable|Untradeable) drop/.test(line));
const received = (name, what, from = " <col=106f10>(Nex)</col>") => `<col=005f00>${name} received a drop: ${what}</col>${from}`;

test("Nex: what she dropped, the MVP's name, then each player's own drops, and a unique a tick later to everyone", async (t) => {
  t.mock.method(Math, "random", () => 0.4); // under the MVP's share, over the other's
  table = [
    { entry: { always: true }, itemId: 532, amount: 1 },
    { entry: { separate_roll: true, section: "Uniques" }, itemId: TORVA_LEGS, amount: 1 },
    { entry: { section: "Tertiary" }, itemId: ELITE_CLUE, amount: 1 },
  ];
  commons(t, { item: BLOOD_RUNE, amount: [1000, 1000] }, { item: BLOOD_RUNE, amount: [600, 600] });
  const mvp = actor(t), other = actor(t), idle = actor(t);
  for (const f of [mvp, other, idle]) notifications(f, false);
  for (const f of [mvp, other]) fill(f);
  nexKill([[mvp, 750], [other, 250], [idle, 0]]);
  await settle();
  const own = ["825 x Blood rune", "495 x Blood rune"].map((what) => received(mvp.name, what));
  const theirs = ["250 x Blood rune", "150 x Blood rune"].map((what) => received(other.name, what));
  const dropped = "<col=ef0083>Nex dropped: 1,075 x Blood rune, 645 x Blood rune</col>";
  assert.deepEqual(nexLines(mvp), [dropped, "You were the MVP for this fight!", received(mvp.name, "Big bones", ""), ...own]);
  const second = [dropped, `The MVP for this fight was: ${mvp.name}.`, ...theirs];
  assert.deepEqual(nexLines(other), second);
  for (const { told } of [mvp, other]) {
    const last = told.findLastIndex((line) => line.includes("combat task"));
    assert.ok(last > told.findIndex((line) => line.includes("MVP")) && last < told.findIndex((line) => line.includes("received a drop")), "after the tasks");
  }
  core.TaskManager.process();
  const unique = received(mvp.name, "Torva platelegs (damaged)");
  assert.equal(nexLines(mvp).length, 6);
  assert.equal(nexLines(mvp).at(-1), unique);
  assert.deepEqual(nexLines(other), [...second, unique]);
  core.TaskManager.process();
  await settle();
  assert.equal(nexLines(mvp).length, 6, "each once");
  assert.equal(nexLines(other).length, 5);
});

test("Nex: a drop with a loot notification gets that line alone, and the others still read of the unique", async (t) => {
  t.mock.method(Math, "random", () => 0.4);
  table = [
    { entry: { always: true }, itemId: 532, amount: 1 },
    { entry: { separate_roll: true, section: "Uniques" }, itemId: TORVA_LEGS, amount: 1 },
  ];
  commons(t, { item: SOUL_RUNE, amount: [100, 100] }, { item: SHARD, amount: [90, 90] });
  const mvp = actor(t), other = actor(t);
  notifications(mvp, true, 1_000_000);
  notifications(other, false);
  nexKill([[mvp, 900], [other, 100]]);
  await settle();
  core.TaskManager.process();
  await settle();
  const lines = nexLines(mvp);
  assert.equal(lines[0], "<col=ef0083>Nex dropped: 109 x Soul rune, 98 x Nihil shard</col>");
  assert.deepEqual(lines.slice(1, 4), ["You were the MVP for this fight!", received(mvp.name, "Big bones", ""), received(mvp.name, "99 x Soul rune")]);
  assert.match(lines[4], /89 x Nihil shard/);
  assert.match(lines[5], /^<col=ef1020>Valuable drop: Torva platelegs \(damaged\) \([\d,]+ coins\)<\/col>$/);
  assert.equal(lines.length, 6);
  assert.equal(nexLines(other).at(-1), received(mvp.name, "Torva platelegs (damaged)"));
});

test("Nex: in a team everyone reads the same total, the sum of what each received, the least amounts included", async (t) => {
  t.mock.method(Math, "random", () => 0.99); // no uniques or clues
  table = [{ entry: { always: true }, itemId: 532, amount: 1 }];
  commons(t, { item: SOUL_RUNE, amount: [900, 900], floor: 86 },
    { item: 385, amount: [21, 21], floor: 3, cap: 9.1, with: { item: 2434, per: 1 / 3, floor: 1, cap: 3 } });
  const team = [500, 300, 150, 50].map((amount) => [actor(t), amount]);
  const idle = actor(t);
  for (const [f] of team) notifications(f, false);
  nexKill([...team, [idle, 0]]);
  await settle();
  const amounts = (f, what) => Number(new RegExp(`received a drop: (?:([\\d,]+) x )?${what}`).exec(f.told.join("\n"))[1] ?? 1);
  const own = (what) => team.map(([f]) => amounts(f, what));
  assert.deepEqual(own("Soul rune"), [495, 270, 135, 86], "the last one's 45 is under the least amount");
  assert.deepEqual(own("Shark"), [10, 6, 3, 3]);
  assert.deepEqual(own("Prayer potion"), [3, 2, 1, 1]);
  for (const [f] of team) assert.equal(nexLines(f)[0], "<col=ef0083>Nex dropped: 986 x Soul rune, 22 x Shark, 7 x Prayer potion(4)</col>");
  assert.deepEqual(nexLines(idle), []);

  // Alone, it is what the player gets.
  const alone = actor(t);
  notifications(alone, false);
  nexKill([[alone, 100]]);
  await settle();
  assert.equal(nexLines(alone)[0], "<col=ef0083>Nex dropped: 990 x Soul rune, 10 x Shark, 3 x Prayer potion(4)</col>");
  assert.equal(amounts(alone, "Soul rune"), 990);
});

test("Nex: a player alone reads of both uniques a tick later, the MVP's extra roll's too", async (t) => {
  t.mock.method(Math, "random", () => 0.05); // under the 10% above the table's own chance
  const { NIHIL_HORN } = core.ItemIdentifiers;
  let rolls = 0;
  table = [{ entry: { separate_roll: true, section: "Uniques" }, get itemId() { return rolls++ === 0 ? TORVA_LEGS : NIHIL_HORN; }, amount: 1 }];
  commons(t, { item: SOUL_RUNE, amount: [100, 100] }, { item: SHARD, amount: [90, 90] });
  const alone = actor(t);
  notifications(alone, false);
  nexKill([[alone, 100]]);
  await settle();
  const first = nexLines(alone);
  assert.equal(first.length, 4, first.join("\n"));
  core.TaskManager.process();
  assert.deepEqual(nexLines(alone).slice(4), ["Torva platelegs (damaged)", "Nihil horn"].map((what) => received(alone.name, what)));
});

const CLOG = /New item added to your collection log/;
const logged = (core, { p }, itemId) => { const query = { player: p, itemId, count: 0 }; core.PluginManager.emitCustomEvent("collection-log:obtained", query); return query.count; };

for (const [what, unlocked] of [["Clue scroll (elite)", false], ["Scroll box (elite)", true]]) {
  test(`Nex: a ${what} is told a tick after the kill, to its owner alone, and not at all with loot notifications off (234/00808 t412 and t413)`, async (t) => {
    t.mock.method(Math, "random", () => 0.4); // under the MVP's share, over the other's
    table = [{ entry: { section: "Tertiary" }, itemId: ELITE_CLUE, amount: 1 }];
    commons(t, { item: SOUL_RUNE, amount: [100, 100] }, { item: SHARD, amount: [90, 90] });
    const clue = (f) => f.told.filter((line) => /elite/i.test(line) && !/combat task/.test(line));
    for (const on of [true, false]) {
      const mvp = actor(t), other = actor(t);
      for (const f of [mvp, other]) {
        notifications(f, on, 1_000_000);
        f.p.getPacketSender().sendVarbit(LOOT_UNTRADEABLES, 1);
        if (unlocked) scrollBoxes.add(f.p);
      }
      nexKill([[mvp, 900], [other, 100]]);
      await settle();
      assert.deepEqual(clue(mvp), [], "not on the kill's tick");
      assert.equal(nexLines(mvp).filter((line) => /Soul rune/.test(line)).length, 2, "control: the common drops are told by then");
      for (let i = 0; i < 2; i++) {
        core.TaskManager.process();
        await settle();
        assert.deepEqual(clue(mvp), on ? [`<col=ef1020>Untradeable drop: ${what}</col>`] : [], "once, on the next tick");
      }
      assert.deepEqual(clue(other), [], "nothing for the other player");
    }
  });
}

test("Nex: a unique's collection log line follows its notification on the later tick, and the item is logged at once", async (t) => {
  t.mock.method(Math, "random", () => 0.05);
  table = [{ entry: { separate_roll: true, section: "Uniques" }, itemId: TORVA_LEGS, amount: 1 }];
  commons(t, { item: SOUL_RUNE, amount: [100, 100] }, { item: SHARD, amount: [90, 90] });
  const first = actor(t), second = actor(t);
  notifications(first, true, 1_000_000);
  notifications(second, true, 1_000_000);
  nexKill([[first, 900], [second, 100]]);
  await settle();
  const torva = (f) => f.told.filter((line) => /Torva/.test(line));
  assert.equal(logged(core, first, TORVA_LEGS) > 0, true, "logged on the kill's tick");
  assert.equal(torva(first).length, 0, "its line is not told yet");
  // The second player leaves the world before the later tick: their item stays logged, and they are told nothing.
  second.p.hasLeftWorld = () => true;
  core.TaskManager.process();
  await settle();
  const lines = torva(first).filter((line) => !/received a drop/.test(line));
  assert.equal(lines.length, 2, lines.join("\n"));
  assert.match(lines[0], /^<col=ef1020>Valuable drop: Torva/);
  assert.match(lines[1], CLOG);
  assert.equal(logged(core, second, TORVA_LEGS) > 0, true, "kept for the one who left");
  assert.equal(torva(second).filter((line) => CLOG.test(line) || /Valuable/.test(line)).length, 0, "told nothing");
});
