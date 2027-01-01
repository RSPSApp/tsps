// Run after `yarn build`: node --test tests/barbarian-assault-rewards.test.cjs
// Barbarian Assault's reward shop (interface 491) and its gambles (#7979).
// Wiki: Barbarian Assault/Gambles oldid 15338353 (tiers, tables, rares, clue, pet) and
// Transcript:Commander Connad oldid 15123652 (the role prompt, the reveals, the count line and the
// wave reset). Cache 243: scripts 1364-1371 and enums 1403-1408 (the shop's rows and their rules).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { decodeClientPacket } = require("../dist/net/protocol/ClientProtocol");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const data = require("../plugins/minigames/barbarianassault/Data.BarbarianAssault");
const Points = require("../plugins/minigames/barbarianassault/Points.BarbarianAssault");
const Gambles = require("../plugins/minigames/barbarianassault/Gambles.BarbarianAssault");
const Rewards = require("../plugins/minigames/barbarianassault/Rewards.BarbarianAssault");
const Tutorial = require("../plugins/minigames/barbarianassault/Tutorial.BarbarianAssault");

const { ATTACKER, COLLECTOR, DEFENDER, HEALER } = data.ROLE;
const ROWS = (491 << 16) | 3;
const ACCEPT = (491 << 16) | 8;
const OPTIONS = (219 << 16) | 1;
const ELITE_CLUE = 12073;
const PET = 12703;

let core, commander, index = 3800;
/** Custom events the gambles hand to other plugins: [name, payload]. */
const events = [];
/** What the Treasure Trails stand-in answers to "treasure-trails:can-receive". */
let clueAllowed = null;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("../plugins/npcs/NpcDialogues.plugin").register(PM.createApi("NpcDialogues"));
  require("../plugins/minigames/BarbarianAssault.plugin").register(PM.createApi("BarbarianAssault"));
  // Stand-ins for the plugins the gambles talk to: Collection Log, Pets and Treasure Trails.
  const spy = PM.createApi("RewardSpy");
  spy.onCustomEvent("collection-log:obtain", (event) => events.push(["collection-log:obtain", event]));
  spy.onCustomEvent("pets:award", (event) => {
    events.push(["pets:award", event]);
    event.player.getInventory().adds(event.itemId, 1);
    event.awarded = true;
  });
  spy.onCustomEvent("treasure-trails:can-receive", (event) => {
    events.push(["treasure-trails:can-receive", event]);
    event.allowed = clueAllowed;
  });
  spy.onCustomEvent("treasure-trails:clue-item", (event) => events.push(["treasure-trails:clue-item", event]));
  core = PM.getCoreApi();
  commander = core.CacheDefinitions.getNpcId("barbassault_barbarian_commander");
});

function fixture(t) {
  const packets = [];
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: (p) => { packets.push(p); return true; }, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(index++);
  player.setRegistered(true);
  player.setUsername(`barewards${index}`);
  player.setLocation(new core.Location(2534, 3570, 0));
  player.setAttribute(Tutorial.ATTRIBUTE, Tutorial.SKIPPED);
  const connection = new ClientConnection(channel);
  connection.player = player;
  const sent = { varbits: [], configs: [], flags: [] };
  const sender = player.getPacketSender();
  const wrap = (name, list) => {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { list.push(args); return original(...args); };
  };
  wrap("sendVarbit", sent.varbits);
  wrap("sendConfig", sent.configs);
  wrap("sendInterfaceFlagsRange", sent.flags);
  const messages = [];
  const sendMessage = player.sendMessage.bind(player);
  player.sendMessage = (message, ...rest) => { messages.push(message); return sendMessage(message, ...rest); };
  events.length = 0;
  clueAllowed = null;
  t.after(() => { player.closeInterruptibleInterfaces(); player.setRegistered(false); core.TaskManager.cancelTasks(player.getIndex()); });
  return { player, connection, sent, messages };
}

/** A scripted Math.random: each draw takes the next value. */
function draws(...values) {
  return () => {
    assert.ok(values.length > 0, "the gamble drew more numbers than scripted");
    return values.shift();
  };
}

function click(f, option) {
  const npc = core.NPC.create(commander, new core.Location(2535, 3571, 0));
  const clickType = npc.getDefinition().getActions().indexOf(option) + 1;
  assert.ok(clickType > 0, `${option} is an option of Commander Connad`);
  return PM.emitNpcInteraction({ player: f.player, npc, npcId: commander, definition: npc.getDefinition(), clickType, handled: false });
}

function button(f, buttonId, slot = -1) {
  return PM.emitInterfaceActionClick({ player: f.player, buttonId, action: 1, opId: 1, slot, handled: false });
}

/** Select a row (1-16) and press Accept. */
function take(f, row) {
  button(f, ROWS, row - 1);
  button(f, ACCEPT);
}

function current(f) {
  return f.player.getDialogueManager().getCurrent();
}

function shown(f) {
  const entry = current(f);
  if (!entry) return "";
  if (typeof entry.getOptions === "function") return [entry.getTitle?.(), ...entry.getOptions()].join(" | ");
  return String(entry.text ?? entry.getText?.() ?? "");
}

async function resume(f, choice) {
  const entry = current(f);
  const menu = MultiChatboxPrompt.getPending(f.player) || typeof entry?.getOptions === "function";
  const group = [231, 217, 193, 229].find((g) => f.player.getPacketSender().isChatboxInterface(g));
  const packet = menu ? { widgetId: OPTIONS, childIndex: choice ?? 1 } : { widgetId: (group << 16) | 5, childIndex: -1 };
  await f.connection.dispatch([{ type: "dialogue_continue", ...packet }]);
  f.connection.processTurnPackets();
}

/** Talk-to Connad and choose one of his menu's options by its text. */
async function ask(f, option) {
  assert.equal(click(f, "Talk-to"), true);
  for (let i = 0; i < 20 && !MultiChatboxPrompt.getPending(f.player); i++) await resume(f);
  const pending = MultiChatboxPrompt.getPending(f.player);
  assert.ok(pending, "Connad's menu");
  const choice = pending.options.indexOf(option) + 1;
  assert.ok(choice > 0, `${option} in ${pending.options.join(" / ")}`);
  await resume(f, choice);
}

function fill(f, free) {
  const inventory = f.player.getInventory();
  for (let i = 0; i < 28 && inventory.getFreeSlots() > free; i++) inventory.adds(core.ItemIdentifiers.BRONZE_DAGGER, 1);
  assert.equal(inventory.getFreeSlots(), free);
}

function last(list, id) {
  return list.filter(([key]) => key === id).at(-1);
}

test("Get-rewards opens interface 491 with its varps, split points and Queen kills, and the rows' events", (t) => {
  const f = fixture(t);
  Points.setWave(f.player, 4);
  Points.setPoints(f.player, ATTACKER, 700);
  for (let kill = 0; kill < 19; kill++) Points.recordQueenKill(f.player, { awardPoints: false });
  assert.equal(click(f, "Get-rewards"), true);
  assert.equal(f.player.getInterfaceId(), 491);
  // Varps 261 (selection), 262 (wave) and 263 (odd Queen kill), sent before the interface's scripts read them.
  assert.deepEqual(last(f.sent.configs, 261), [261, 0]);
  assert.deepEqual(last(f.sent.configs, 262), [262, 4]);
  assert.deepEqual(last(f.sent.configs, 263), [263, 1]);
  // Script 1371: 512 * 4763 + 4759. Script 1370: 16 * 2460 + 2 * 4767 + varp 263 = 19.
  assert.deepEqual(last(f.sent.varbits, 4759), [4759, 188]);
  assert.deepEqual(last(f.sent.varbits, 4763), [4763, 1]);
  assert.deepEqual(last(f.sent.varbits, 2460), [2460, 1]);
  assert.deepEqual(last(f.sent.varbits, 4767), [4767, 1]);
  // Op 1 on the sixteen rows (491:3's dynamic children) and on Accept (491:8).
  assert.deepEqual(f.sent.flags.find(([uid]) => uid === ROWS), [ROWS, 0, 15, 1 << 1]);
  assert.deepEqual(f.sent.flags.find(([uid]) => uid === ACCEPT), [ACCEPT, -1, -1, 1 << 1]);
});

test("Wiki: Talk-to's 'Can I trade some of my points?' opens the reward shop after 'Of course.'", async (t) => {
  const f = fixture(t);
  await ask(f, "Can I trade some of my points?");
  for (let i = 0; i < 4 && !/Of course\./.test(shown(f)); i++) await resume(f);
  assert.match(shown(f), /Of course\./);
  await resume(f);
  await Promise.resolve();
  assert.equal(f.player.getInterfaceId(), 491);
});

test("Select keeps only a row the client would select (script 1368), and Accept takes it", (t) => {
  const f = fixture(t);
  assert.equal(click(f, "Get-rewards"), true);
  // Row 1, the attacker level-up: 200 points at level 1 (enum 1408).
  Points.setPoints(f.player, ATTACKER, 199);
  take(f, 1);
  assert.equal(f.player.getAttribute(Rewards.SELECTED_ATTRIBUTE), 0, "too few points: nothing selected");
  assert.equal(Points.level(f.player, ATTACKER), 1);
  Points.setPoints(f.player, ATTACKER, 250);
  take(f, 1);
  assert.equal(Points.level(f.player, ATTACKER), 2);
  assert.equal(Points.points(f.player, ATTACKER), 50);
  assert.equal(f.player.getInterfaceId(), 491, "the shop stays open");

  // Row 9, the fighter torso: 375 in every role, after a Queen kill (enum 1404 rows 5-10).
  for (const role of data.ROLES) Points.setPoints(f.player, role, 400);
  button(f, ROWS, 8);
  assert.equal(f.player.getAttribute(Rewards.SELECTED_ATTRIBUTE), 1, "no Queen kill: the selection stays on row 1");
  Points.recordQueenKill(f.player, { awardPoints: false });
  take(f, 9);
  assert.equal(f.player.getInventory().contains(10551), true);
  for (const role of data.ROLES) assert.equal(Points.points(f.player, role), 25);
  assert.deepEqual(events.filter(([name]) => name === "collection-log:obtain").map(([, e]) => e.itemId), [10551]);

  // Row 11, the runner boots (no Queen kill): one free slot.
  for (const role of data.ROLES) Points.setPoints(f.player, role, 100);
  fill(f, 0);
  take(f, 11);
  assert.equal(f.player.getInventory().contains(10552), false);
  for (const role of data.ROLES) assert.equal(Points.points(f.player, role), 100, "nothing spent");
});

test("two Continues in one tick, as client bytes, pass two lines of a gamble's reveal; the item box stays, and it pays and gives once", async (t) => {
  const f = fixture(t);
  t.mock.method(Math, "random", () => 0);
  Points.setWave(f.player, 3);
  Points.setPoints(f.player, DEFENDER, 250);
  click(f, "Get-rewards");
  take(f, 14);
  await resume(f, 2);
  const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
  const lines = [];
  for (let i = 0; i < 6 && current(f); i++) {
    lines.push(shown(f));
    await f.connection.dispatch(decodeClientPackets(Buffer.from((f.player.getPacketSender().isChatboxInterface(193) ? "3eff7f00c10000" : "3eff7f00e70005").repeat(2), "hex")));
    f.connection.processTurnPackets();
  }
  assert.deepEqual(lines, [
    "Gamble, you say! Let me take something from my big bag of prizes!", "Got something!",
    "Harralander (x 15!)<br>Low level gamble count: <col=ff0000>1</col>.",
  ]);
  assert.deepEqual([Points.points(f.player, DEFENDER), Points.gambleCount(f.player, "low"), f.player.getInventory().getAmount(256)], [50, 1, 15]);
});

test("Transcript: a gamble row asks which role pays; that role pays, and the reveal ends with the item box and count", async (t) => {
  const f = fixture(t);
  t.mock.method(Math, "random", () => 0);
  Points.setWave(f.player, 3);
  Points.setPoints(f.player, DEFENDER, 250);
  assert.equal(click(f, "Get-rewards"), true);
  take(f, 14);
  assert.notEqual(f.player.getInterfaceId(), 491, "the shop closes for the chat");
  assert.equal(shown(f), "Which points would you like to spend? | Attacker Honour Points | Defender Honour Points | Collector Honour Points | Healer Honour Points");

  await resume(f, 1);
  assert.equal(current(f), undefined, "the attacker has no points: the chat closes");
  assert.equal(f.messages.at(-1), "You need 200 Attacker Honour Points for a low gamble.");
  assert.equal(Points.points(f.player, DEFENDER), 250);
  assert.equal(Points.gambleCount(f.player, "low"), 0);

  assert.equal(click(f, "Get-rewards"), true);
  take(f, 14);
  await resume(f, 2);
  assert.equal(Points.points(f.player, DEFENDER), 50);
  assert.equal(Points.gambleCount(f.player, "low"), 1);
  // Math.random() = 0: the first row, Harralander (noted) at its lowest, 15.
  assert.equal(f.player.getInventory().getAmount(256), 15);
  const lines = [];
  for (let i = 0; i < 6 && current(f); i++) {
    lines.push(shown(f));
    await resume(f);
  }
  assert.deepEqual(lines, [
    "Gamble, you say! Let me take something from my big bag of prizes!",
    "Let's see...", "Got something!", "You've won...",
    "Harralander (x 15!)<br>Low level gamble count: <col=ff0000>1</col>.",
  ]);
});

test("the tiers' requirements: low from wave 3, medium from wave 6, high after a Queen kill, each paid by one role", (t) => {
  const f = fixture(t);
  const roll = () => draws(0.5, 0, 0, 0.5, 0.5);
  Points.setPoints(f.player, COLLECTOR, 5000);
  Points.setWave(f.player, 2);
  assert.equal(Gambles.gamble(f.player, "low", COLLECTOR, roll()).reason, "wave");
  assert.equal(f.messages.at(-1), "You need to reach wave 3 before you can take a low gamble, soldier.");
  Points.setWave(f.player, 3);
  assert.equal(Gambles.gamble(f.player, "low", COLLECTOR, roll()).allowed, true);
  Points.setWave(f.player, 5);
  assert.equal(Gambles.gamble(f.player, "medium", COLLECTOR, roll()).reason, "wave");
  Points.setWave(f.player, 6);
  assert.equal(Gambles.gamble(f.player, "medium", COLLECTOR, roll()).allowed, true);
  Points.setWave(f.player, 1);
  assert.equal(Gambles.gamble(f.player, "high", COLLECTOR, roll()).reason, "queen");
  assert.equal(f.messages.at(-1), Gambles.QUEEN_REFUSAL);
  Points.recordQueenKill(f.player, { awardPoints: false });
  assert.equal(Gambles.gamble(f.player, "high", COLLECTOR, roll()).allowed, true, "wave 1 is enough");
  assert.equal(Points.points(f.player, COLLECTOR), 5000 - 200 - 400 - 500);

  // Points come from the chosen role only, and cannot be combined.
  Points.setWave(f.player, 10);
  for (const role of data.ROLES) Points.setPoints(f.player, role, 199);
  for (const tier of ["low", "medium", "high"]) {
    for (const role of data.ROLES) assert.equal(Gambles.gamble(f.player, tier, role, roll()).reason, "points");
  }
  assert.equal(f.messages.at(-1), "You need 500 Healer Honour Points for a high gamble.");
  Points.setPoints(f.player, HEALER, 200);
  assert.equal(Gambles.gamble(f.player, "low", HEALER, roll()).allowed, true);
  assert.deepEqual(data.ROLES.map((role) => Points.points(f.player, role)), data.ROLES.map((role) => (role === HEALER ? 0 : 199)));
});

test("a full inventory refuses a gamble before any points go: one free slot for low and medium, two for high", (t) => {
  const f = fixture(t);
  Points.setWave(f.player, 10);
  Points.recordQueenKill(f.player, { awardPoints: false });
  Points.setPoints(f.player, ATTACKER, 5000);
  fill(f, 0);
  for (const tier of ["low", "medium", "high"]) {
    const result = Gambles.gamble(f.player, tier, ATTACKER, draws(0.5, 0, 0, 0.5, 0.5));
    assert.deepEqual(result, { allowed: false, reason: "space" }, tier);
  }
  assert.equal(Points.points(f.player, ATTACKER), 5000);
  assert.equal(Points.gambleCount(f.player, "high"), 0);
  assert.equal(f.messages.at(-1), "You don't have enough inventory space.");

  const g = fixture(t);
  Points.setWave(g.player, 10);
  Points.recordQueenKill(g.player, { awardPoints: false });
  Points.setPoints(g.player, ATTACKER, 5000);
  fill(g, 1);
  assert.equal(Gambles.gamble(g.player, "high", ATTACKER, draws(0.5, 0, 0, 0.5, 0.5)).reason, "space", "high needs two");
  assert.equal(Gambles.gamble(g.player, "medium", ATTACKER, draws(0, 0)).allowed, true, "medium needs one");
  assert.equal(Points.points(g.player, ATTACKER), 4600);
});

test("a held stack a prize could push past 2,147,483,647 refuses the gamble before the roll and before any points go", (t) => {
  // Review of #8010: Inventory.adds caps a stack at 2,147,483,647, so a paid prize could be cut short.
  const MAX = 2147483647;
  const COINS = core.ItemIdentifiers.COINS;
  const rowDraw = (item) => (Gambles.TABLES.low.findIndex((entry) => entry.item === item) + 0.5) / 32;
  const coal = Gambles.delivered(Gambles.TABLES.low.find((entry) => entry.item === "COAL"));
  const player = (t, points, item, held) => {
    const f = fixture(t);
    Points.setWave(f.player, 3);
    Points.setPoints(f.player, ATTACKER, points);
    f.player.getInventory().adds(item, held);
    return f;
  };

  // The reviewer's case: 2,147,483,000 coins and the coin row (15,000-20,000). Any other draw is
  // refused alike, so a full stack can't be used to skip the coin row for free.
  const f = player(t, 400, COINS, 2147483000);
  for (const first of [rowDraw("COINS"), rowDraw("COAL"), 0]) {
    assert.deepEqual(Gambles.gamble(f.player, "low", ATTACKER, draws(first, 0.5)), { allowed: false, reason: "space" });
  }
  assert.equal(f.messages.at(-1), Gambles.SPACE_REFUSAL);
  assert.equal(Gambles.offer(f.player, "low"), false, "Accept refuses before the role prompt");
  assert.equal(Points.points(f.player, ATTACKER), 400);
  assert.equal(Points.gambleCount(f.player, "low"), 0);
  assert.equal(f.player.getInventory().getAmount(COINS), 2147483000);

  // Room for the row's highest amount: the gamble goes ahead and the whole prize arrives.
  const g = player(t, 200, COINS, MAX - 20000);
  const won = Gambles.gamble(g.player, "low", ATTACKER, draws(rowDraw("COINS"), 0.5));
  assert.equal(won.allowed, true);
  assert.equal(won.amount, 17500);
  assert.equal(g.player.getInventory().getAmount(COINS), MAX - 20000 + 17500);
  assert.equal(Points.points(g.player, ATTACKER), 0);

  // A noted row counts the noted stack: 150 noted coal fits on MAX - 150, not on one more.
  const h = player(t, 200, coal, MAX - 149);
  assert.equal(Gambles.gamble(h.player, "low", ATTACKER, draws(rowDraw("COAL"), 0)).reason, "space");
  assert.equal(Points.points(h.player, ATTACKER), 200);
  const i = player(t, 200, coal, MAX - 150);
  assert.equal(Gambles.gamble(i.player, "low", ATTACKER, draws(rowDraw("COAL"), 0)).amount, 150);
  assert.equal(i.player.getInventory().getAmount(coal), MAX);
  assert.equal(Points.points(i.player, ATTACKER), 0);
});

test("Wiki: every table row is reachable at 1/32, with the high table's rares at 1/16,000 each", () => {
  for (const tier of ["low", "medium", "high"]) {
    const table = Gambles.TABLES[tier];
    assert.equal(table.length, 32, tier);
    const seen = new Set();
    for (let row = 0; row < 32; row++) {
      // A high gamble draws its rare roll first; 0.5 misses both rares.
      const random = tier === "high" ? draws(0.5, (row + 0.5) / 32) : draws((row + 0.5) / 32);
      const { entry, rare } = Gambles.rollTable(tier, random);
      assert.equal(rare, false);
      assert.equal(entry, table[row]);
      seen.add(entry);
      assert.equal(Gambles.rollTable(tier, tier === "high" ? draws(0.5, row / 32) : draws(row / 32)).entry, table[row], "each row is 1/32 wide");
    }
    assert.equal(seen.size, 32, `${tier}: all 32 rows reachable`);
  }
  assert.equal(Gambles.rollTable("high", draws(0)).entry.item, "DRAGON_MED_HELM");
  assert.equal(Gambles.rollTable("high", draws(1 / 16000 - 1e-12)).entry.item, "DRAGON_MED_HELM");
  assert.equal(Gambles.rollTable("high", draws(1 / 16000)).entry.item, "DRAGON_CHAINBODY_2");
  assert.equal(Gambles.rollTable("high", draws(2 / 16000 - 1e-12)).entry.item, "DRAGON_CHAINBODY_2");
  assert.equal(Gambles.rollTable("high", draws(2 / 16000, 0)).rare, false);
  assert.equal(Gambles.RARE_CHANCE, 1 / 16000);
  // Low and medium have no rares: their one draw picks the row.
  assert.equal(Gambles.rollTable("low", draws(0)).entry, Gambles.TABLES.low[0]);
});

test("a roll hands over its quantity range, noted where the Wiki says noted, and logs the granite helm and dragon chainbody", (t) => {
  const f = fixture(t);
  Points.setWave(f.player, 10);
  Points.recordQueenKill(f.player, { awardPoints: false });
  Points.setPoints(f.player, ATTACKER, 5000);
  // Coins (the last low row): 15,000-20,000.
  let result = Gambles.gamble(f.player, "low", ATTACKER, draws(31.5 / 32, 0));
  assert.deepEqual([result.itemId, result.amount], [995, 15000]);
  result = Gambles.gamble(f.player, "low", ATTACKER, draws(31.5 / 32, 0.99999999));
  assert.deepEqual([result.itemId, result.amount], [995, 20000]);
  // Iron ore: 200 noted (441).
  result = Gambles.gamble(f.player, "low", ATTACKER, draws(14.5 / 32, 0.5));
  assert.deepEqual([result.itemId, result.amount], [441, 200]);
  // Granite helm (high row 15) and the dragon chainbody rare go to the collection log; coins don't.
  events.length = 0;
  result = Gambles.gamble(f.player, "high", ATTACKER, draws(0.5, 14.5 / 32, 0, 0.5, 0.5));
  assert.equal(result.itemId, 10589);
  result = Gambles.gamble(f.player, "high", ATTACKER, draws(1.5 / 16000, 0, 0.5, 0.5));
  assert.deepEqual([result.itemId, result.rare], [3140, true]);
  assert.deepEqual(events.filter(([name]) => name === "collection-log:obtain").map(([, e]) => [e.itemId, e.amount]), [[10589, 1], [3140, 1]]);
});

test("Wiki: the high gamble also rolls an elite clue at 1/15 and the pet at 1/1000", (t) => {
  const f = fixture(t);
  Points.recordQueenKill(f.player, { awardPoints: false });
  Points.setPoints(f.player, ATTACKER, 5000);
  const inventory = f.player.getInventory();

  // Draws: rare, row, quantity, clue, pet.
  let result = Gambles.gamble(f.player, "high", ATTACKER, draws(0.5, 0, 0, 1 / 15 - 1e-9, 0.001));
  assert.deepEqual([result.clue, result.pet], [ELITE_CLUE, false]);
  assert.equal(inventory.getAmount(ELITE_CLUE), 1);
  assert.deepEqual(events.filter(([name]) => name.startsWith("treasure-trails")).map(([name, e]) => [name, e.tier ?? e.itemId]), [
    ["treasure-trails:can-receive", "elite"],
    ["treasure-trails:clue-item", ELITE_CLUE],
  ]);

  events.length = 0;
  result = Gambles.gamble(f.player, "high", ATTACKER, draws(0.5, 0, 0, 1 / 15, 0.001 - 1e-9));
  assert.deepEqual([result.clue, result.pet, result.awarded], [null, true, true]);
  assert.deepEqual(events.filter(([name]) => name === "pets:award").map(([, e]) => [e.itemId, e.source]), [[PET, "barbarian-assault:high-gamble"]]);
  assert.equal(inventory.getAmount(PET), 1);

  // Treasure Trails says no (an elite clue already held): no clue, the gamble still happens.
  clueAllowed = false;
  events.length = 0;
  result = Gambles.gamble(f.player, "high", ATTACKER, draws(0.5, 0, 0, 0, 0.5));
  assert.deepEqual([result.allowed, result.clue], [true, null]);
  assert.equal(events.some(([name]) => name === "treasure-trails:clue-item"), false);
  assert.equal(inventory.getAmount(ELITE_CLUE), 1);

  // Low and medium gambles roll neither.
  Points.setWave(f.player, 10);
  events.length = 0;
  for (const tier of ["low", "medium"]) {
    result = Gambles.gamble(f.player, tier, ATTACKER, draws(0, 0));
    assert.deepEqual([result.clue, result.pet], [null, false]);
  }
  assert.deepEqual(events.filter(([name]) => name !== "collection-log:obtain"), []);
});

test("counts are kept per tier and saved; the high count is varbit 4768", (t) => {
  const f = fixture(t);
  for (const key of [...Object.values(Points.GAMBLE_COUNT_ATTRIBUTE), data.ATTRIBUTE.WAVE]) {
    assert.equal(PlayerSave.persistentAttributeKeys.has(key), true, key);
  }
  Points.setWave(f.player, 10);
  Points.recordQueenKill(f.player, { awardPoints: false });
  Points.setPoints(f.player, ATTACKER, 5000);
  const counts = [];
  for (const tier of ["low", "low", "medium", "high", "high", "high"]) {
    const random = tier === "high" ? draws(0.5, 0, 0, 0.5, 0.5) : draws(0, 0);
    counts.push(Gambles.gamble(f.player, tier, ATTACKER, random).count);
  }
  assert.deepEqual(counts, [1, 2, 1, 1, 2, 3]);
  assert.deepEqual(["low", "medium", "high"].map((tier) => Points.gambleCount(f.player, tier)), [2, 1, 3]);
  assert.deepEqual(last(f.sent.varbits, 4768), [4768, 3]);
  assert.equal(Gambles.boxText({ name: "Coins", amount: 50000, tier: "high", count: 3 }),
    "Coins (x 50000!)<br>High level gamble count: <col=ff0000>3</col>.");
});

test("Transcript: 'Could I have my current wave reset to one?' on wave one, then above it", async (t) => {
  const f = fixture(t);
  await ask(f, "Could I have my current wave reset to one?");
  for (let i = 0; i < 4 && !/already on wave one/.test(shown(f)); i++) await resume(f);
  assert.match(shown(f), /You do realise that you're already on wave one\?/);

  const g = fixture(t);
  Points.setWave(g.player, 7);
  await ask(g, "Could I have my current wave reset to one?");
  for (let i = 0; i < 4 && Points.wave(g.player) !== 1; i++) await resume(g);
  assert.equal(Points.wave(g.player), 1);
  assert.ok(g.messages.includes(Rewards.WAVE_RESET), g.messages.join(" | "));
  assert.doesNotMatch(shown(g), /already on wave one/);
});

// Shop packets sent through the turn queue, including the mount captured on arrival.
const widget = (groupId, childId, extra) => ({
  type: "widget_action", groupId, childId, widgetId: (groupId << 16) | childId, buttonNum: 1, ...extra,
});
const row = number => widget(491, 3, { slot: number - 1, itemId: -1 });
const accept = () => widget(491, 8, { slot: -1, itemId: -1 });
const reply = () => ({ type: "dialogue_continue", widgetId: OPTIONS, childIndex: 1 });

async function turn(f, ...packets) {
  await f.connection.dispatch(packets);
  f.connection.processTurnPackets();
}

function visit(t) {
  const f = fixture(t);
  Points.setWave(f.player, 3);
  for (const role of data.ROLES) Points.setPoints(f.player, role, 500);
  assert.equal(click(f, "Get-rewards"), true);
  assert.equal(f.player.getInterfaceId(), 491);
  return f;
}

const decode = hex => decodeClientPacket(Buffer.from(hex, "hex"));
const acceptFrame = "1701eb0008ffffffff";
const upgradeFrame = "1701eb00030000ffff";
const equipmentFrame = "1701eb0003000affff";
const gambleFrame = "1701eb0003000dffff";

test("decoded Accept rejects slot zero and upgrades Attacker with an absent slot", async t => {
  const f = visit(t);
  await turn(f, decode(upgradeFrame));
  await turn(f, decode("1701eb00080000ffff"));
  assert.equal(Points.points(f.player, ATTACKER), 500);
  await turn(f, decode(acceptFrame));
  assert.equal(Points.level(f.player, ATTACKER), 2);
  assert.equal(Points.points(f.player, ATTACKER), 300);
});

test("decoded Accept buys equipment once", async t => {
  const f = visit(t);
  await turn(f, decode(equipmentFrame));
  await turn(f, decode(acceptFrame));
  assert.equal(f.player.getInventory().getAmount(10552), 1);
  for (const role of data.ROLES) assert.equal(Points.points(f.player, role), 400);
});

test("decoded Accept opens the gamble question and native choice 2 charges Defender after Play", async t => {
  const f = visit(t);
  await turn(f, decode(gambleFrame));
  await turn(f, decode(acceptFrame));
  assert.equal(current(f)?.getTitle(), Gambles.PROMPT);
  play(f);
  await turn(f, { ...reply(), childIndex: 2 });
  assert.equal(Points.points(f.player, DEFENDER), 300);
  assert.equal(Points.points(f.player, ATTACKER), 500);
  assert.equal(Points.gambleCount(f.player, "low"), 1);
});

test("Connad resets the main window size before opening 491 and enables only OP1 (world 662 t908)", t => {
  const f = fixture(t), session = f.player.getSession(), frames = [];
  const { encodeWidgetRunScript, encodeWidgetOpenSub, encodeWidgetSetFlagsRange } = require("../dist/net/protocol/ClientProtocol");
  const send = session.sendClientPacket.bind(session);
  t.mock.method(session, "sendClientPacket", frame => { frames.push(Buffer.from(frame)); return send(frame); });
  click(f, "Get-rewards");
  const start = frames.findIndex(frame => frame.equals(encodeWidgetRunScript(2524, [-1, -1])));
  assert.ok(start >= 0);
  assert.deepEqual(frames.slice(start + 1, start + 4), [
    encodeWidgetOpenSub((161 << 16) | 16, 491, 0, {}),
    encodeWidgetSetFlagsRange(ROWS, 0, 15, 2),
    encodeWidgetSetFlagsRange(ACCEPT, -1, -1, 2),
  ].map(frame => Buffer.from(frame)));
});

test("a queued row and Accept cannot spend on a reopened shop, but fresh clicks can", async t => {
  const f = visit(t);
  await f.connection.dispatch([row(1), accept()]);
  f.player.closeInterruptibleInterfaces();
  click(f, "Get-rewards");
  button(f, ROWS, 10);
  f.connection.processTurnPackets();
  assert.equal(Points.points(f.player, ATTACKER), 500);
  assert.equal(f.player.getAttribute(Rewards.SELECTED_ATTRIBUTE), 11);
  await turn(f, accept());
  assert.equal(f.player.getInventory().getAmount(10552), 1);
  for (const role of data.ROLES) assert.equal(Points.points(f.player, role), 400);
});

test("only OP1 on a real row and the single Accept component spends points", async t => {
  const f = visit(t);
  await turn(f, { ...row(1), buttonNum: 2 }, accept());
  await turn(f, row(1), { ...accept(), buttonNum: 2 }, { ...accept(), slot: 0 });
  assert.equal(Points.points(f.player, ATTACKER), 500);
  await turn(f, accept());
  assert.equal(Points.points(f.player, ATTACKER), 300);
});

const interruptions = {
  moved: p => p.setLocation(new core.Location(2535, 3570, 0)),
  teleport: p => { p.setTeleporting(true); p.setTeleporting(false); },
  forced: p => p.setForceMovement(new core.ForceMovement(p.getLocation().clone(), new core.Location(0, 1), 0, 30, 0, -1)).setForceMovement(null),
  death: p => p.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 0, false),
  logout: player => PM.emitPlayerLogout({ player, username: player.getUsername() }),
  disconnect: player => PM.emitPlayerDisconnect({ player, username: player.getUsername(), source: "removed" }),
  leaving: p => p.setDisconnectSource("logout"),
  shutdown: () => PM.emitServerShutdown({}),
  cancelled: () => PM.emitServerShutdown({ stopCalledOff: true }),
};

for (const [name, interrupt] of Object.entries(interruptions)) {
  test(`Connad: ${name} prevents an upgrade, equipment purchase and gamble payment`, async t => {
    for (const frame of [upgradeFrame, equipmentFrame, gambleFrame]) {
      const gamble = frame === gambleFrame;
      const f = visit(t), p = f.player;
      await turn(f, decode(frame));
      if (gamble) await turn(f, decode(acceptFrame));
      if (gamble) assert.equal(current(f)?.getTitle(), Gambles.PROMPT);
      await f.connection.dispatch([gamble ? reply() : decode(acceptFrame)]);
      interrupt(p);
      f.connection.processTurnPackets();
      core.TaskManager.process();
      assert.equal(Points.points(p, ATTACKER), 500);
      assert.equal(Points.gambleCount(p, "low"), 0);
      assert.equal(p.getInventory().getFreeSlots(), 28);
      assert.notEqual(p.getInterfaceId(), 491);
      assert.equal(current(f), undefined);
    }
  });
}

test("Play redraws a gamble question without forgetting a previous teleport", async t => {
  for (const teleported of [true, false]) {
    const f = visit(t);
    await turn(f, row(14), accept());
    if (teleported) interruptions.teleport(f.player);
    play(f);
    await turn(f, reply(), reply());
    assert.equal(Points.gambleCount(f.player, "low"), teleported ? 0 : 1);
    assert.equal(Points.points(f.player, ATTACKER), teleported ? 500 : 300);
  }
});

test("core alone rejects stale native option replies while the replacement stays usable", async t => {
  for (const packet of [reply(), widget(219, 1, { slot: 1 })]) {
    const f = visit(t);
    await turn(f, row(14), accept());
    await f.connection.dispatch([packet]);
    let choices = 0;
    const menu = new core.OptionDialogue(0, { executeOption() { choices++; } }, "Yes", "No");
    f.player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(menu));
    const input = { player: f.player, packet, handled: false };
    PM.emitCustomEvent("player:input", input);
    assert.equal(input.handled, false);
    f.connection.processTurnPackets();
    core.TaskManager.process();
    assert.equal(current(f), menu);
    assert.equal(choices, 0);
    await turn(f, reply());
    assert.equal(choices, 1);
    assert.equal(Points.points(f.player, ATTACKER), 500);
  }
});

test("a full pack or capped stack at role choice leaves points and prizes untouched", async t => {
  for (const capped of [true, false]) {
    const f = visit(t);
    await turn(f, row(14), accept());
    if (capped) f.player.getInventory().adds(core.ItemIdentifiers.COINS, 2147483647);
    else fill(f, 0);
    await turn(f, reply());
    assert.equal(Points.points(f.player, ATTACKER), 500);
    assert.equal(Points.gambleCount(f.player, "low"), 0);
    assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.COINS), capped ? 2147483647 : 0);
  }
});

async function tradeOffer(t) {
  const f = fixture(t);
  await ask(f, "Can I trade some of my points?");
  for (let i = 0; i < 4 && !/Of course\./.test(shown(f)); i++) await resume(f);
  assert.equal(shown(f), "Of course.");
  return f;
}

const nextLine = () => ({ type: "dialogue_continue", widgetId: (231 << 16) | 5, childIndex: -1 });
function play(f) {
  f.player.getPacketSender().forgetClosedSubInterfaces();
  f.player.getDialogueManager().refreshCurrent();
  PM.emitCustomEvent("gameframe:ready", { player: f.player });
}

async function reachItemBox(f) {
  for (let i = 0; i < 10 && f.player.getPacketSender().isChatboxInterface(231); i++) {
    play(f);
    await turn(f, nextLine());
  }
}

test("fresh replies after Play advance the trade request and finish a paid reveal", async t => {
  const f = fixture(t);
  await ask(f, "Can I trade some of my points?");
  play(f);
  await turn(f, { type: "dialogue_continue", widgetId: (217 << 16) | 5, childIndex: -1 });
  assert.equal(shown(f), "Of course.");

  const g = visit(t);
  await turn(g, row(14), accept());
  await turn(g, reply());
  await reachItemBox(g);
  play(g);
  assert.equal(g.player.getPacketSender().getChatboxGroupId(), 193);
  await turn(g, { type: "dialogue_continue", widgetId: 193 << 16, childIndex: -1 });
  assert.equal(current(g), undefined);
  assert.equal(Points.gambleCount(g.player, "low"), 1);
});

for (const [group, child, replacement] of [
  [217, 5, () => new core.PlayerDialogue(0, "Replacement")],
  [231, 5, () => new core.NpcDialogue(0, commander, "Replacement")],
  [193, 0, () => new core.ItemStatementDialogue(0, 995, "Replacement")],
]) {
  const widgetId = (group << 16) | child;
  const advance = () => ({ type: "dialogue_continue", widgetId, childIndex: -1 });
  for (const [kind, packet] of [
    ["Continue", advance()],
    ["widget", widget(group, child)],
    ["split widget", widget(group, child, { widgetId: undefined })],
    ["conflicting widget", widget(group, child, { widgetId: OPTIONS })],
  ]) {
    test(`Connad ${group} after Play: stale ${kind} preserves a usable replacement`, async t => {
      const f = group === 217 ? fixture(t) : visit(t);
      if (group === 217) {
        await ask(f, "Can I trade some of my points?");
        assert.equal(shown(f), "Can I trade some of my points?");
      } else {
        await turn(f, row(14), accept());
        await turn(f, reply());
        assert.equal(shown(f), Gambles.OPENING);
        if (group === 193) await reachItemBox(f);
      }
      play(f);
      assert.equal(f.player.getPacketSender().getChatboxGroupId(), group);
      await f.connection.dispatch([packet]);
      const line = replacement();
      f.player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(line));
      f.connection.processTurnPackets();
      assert.equal(current(f), line);
      await turn(f, advance());
      assert.equal(current(f), undefined);
      assert.equal(Points.gambleCount(f.player, "low"), group === 217 ? 0 : 1);
    });
  }
}

test("the final offer remembers a teleport across Play, a fresh redraw still opens the shop", async t => {
  for (const teleported of [true, false]) {
    const f = await tradeOffer(t);
    if (teleported) interruptions.teleport(f.player);
    play(f);
    await turn(f, nextLine());
    await Promise.resolve();
    assert.equal(f.player.getInterfaceId(), teleported ? -1 : 491);
  }
});

for (const packet of [nextLine(), widget(231, 5)]) {
  test(`Connad's queued ${packet.type} leaves a replacement NPC line intact after Play`, async t => {
    for (const wait of [0, 1]) {
      const f = await tradeOffer(t);
      play(f);
      await f.connection.dispatch([{ ...packet }]);
      const replacement = new core.NpcDialogue(0, commander, "Replacement");
      f.player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(replacement));
      if (wait) core.TaskManager.process();
      f.connection.processTurnPackets();
      assert.equal(current(f), replacement);
      await turn(f, nextLine());
      assert.equal(current(f), undefined);
    }
  });
}

test("a replacement modal and a newer busy write survive an interrupted purchase", async t => {
  const f = visit(t), sender = f.player.getPacketSender();
  await turn(f, row(1));
  await f.connection.dispatch([accept()]);
  sender.sendInterface(84);
  sender.sendVarbit(12393, 1);
  f.connection.processTurnPackets();
  core.TaskManager.process();
  assert.equal(f.player.getInterfaceId(), 84);
  assert.equal(sender.getVarbit(12393), 1);
  assert.equal(Points.points(f.player, ATTACKER), 500);
});
