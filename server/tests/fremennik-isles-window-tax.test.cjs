// Run after `yarn build`: node --test tests/fremennik-isles-window-tax.test.cjs
// The Fremennik Isles' Window Tax is one payment per building. The transcript: Thorkel sends the player to four buildings and
// "one of the people who works there", Keepa hears "only one of you have to pay", Raum "Only one of you needs to pay".
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("./helpers/isolated-plugin-runtime.cjs")("isles-tax");
if (process.platform === "win32") process.env.TSPS_WORLD_ADMIN_SOCKET = "\\\\.\\pipe\\isles-tax-" + process.pid;
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const PAID = { skuli: 3320, hring: 3321, flosi: 3322, raum: 3323, vanligga: 3324, keepa: 3325 }; // frisd_*_taxcollected
const TASK = 3312; // fris_task: the thousands collected
const STAGE_WINDOW_TAX = 11;
const STAGE_WINDOW_PAID = 12;
const SPOT = { x: 2320, y: 3800 };
let core;
let next = 9800;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const quest = () => QuestRuntime.questNamed("The Fremennik Isles");

function actor(t, stage) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("isletax" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(SPOT.x, SPOT.y, 0));
  p.needsPlacement = false;
  const sent = new Map();
  t.mock.method(p.getPacketSender(), "sendMessage", () => p.getPacketSender());
  t.mock.method(p.getPacketSender(), "sendVarbit", (id, value) => { sent.set(id, value); return p.getPacketSender(); });
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
  });
  quest().setStage(p, stage);
  return { p, sent };
}

const ids = () => ({ skuli: core.NpcIdentifiers.SKULI_MYRKA, hring: core.NpcIdentifiers.HRING_HRING, flosi: core.NpcIdentifiers.FLOSI_DALKSSON,
  raum: core.NpcIdentifiers.RAUM_URDA_STEIN, vanligga: core.NpcIdentifiers.VANLIGGA_GASTFRIHET, keepa: core.NpcIdentifiers.KEEPA_KETTILON });

/** What each payer is owed in Window Tax coins, as their transcript box settles it. */
const DUE = { skuli: 6000, hring: 8000, flosi: 5000, raum: 8000, vanligga: 5000, keepa: 5000 };

/** Talks to someone through the whole conversation, typing `entered` (default the right amount) when the amount prompt opens; returns the tax taken. */
function collect(t, p, name, entered, pick = /Pay up!/) {
  const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
  const npc = new NPC(ids()[name], new core.Location(SPOT.x, SPOT.y, 0));
  npc.setRegistered(true);
  t.after(() => npc.setRegistered(false));
  const before = coins(p);
  p.getPacketSender().sendInterfaceRemoval();
  PM.emitNpcInteraction({ player: p, npc, npcId: npc.getId(), definition: npc.getCurrentDefinition(p), clickType: 1, handled: false });
  for (let n = 0; n < 60; n++) {
    const amountAction = p.getEnteredAmountAction?.();
    if (amountAction) {
      amountAction.execute(entered ?? DUE[name] ?? 1000);
      continue;
    }
    const options = MultiChatboxPrompt.getPending(p)?.options;
    if (options) {
      const index = options.findIndex((option) => pick.test(option));
      if (index < 0) break;
      MultiChatboxPrompt.handleInterfaceActionClick({ player: p, buttonId: (219 << 16) | 1, slot: index + 1 });
    } else if (p.getDialogueManager().isActive()) p.getDialogueManager().advance();
    else break;
  }
  return coins(p) - before;
}
const coins = (p) => Number(p.getAttribute("quest.the_fremennik_isles.tax")) || 0;
const bag = (p) => ["EMPTY_TAX_BAG", "LIGHT_TAX_BAG", "NORMAL_TAX_BAG", "HEFTY_TAX_BAG", "BULGING_TAXBAG"]
  .filter((name) => p.getInventory().getAmount(core.ItemIdentifiers[name]) > 0).join();
const paid = (sent) => Object.keys(PAID).filter((name) => sent.get(PAID[name]) === 1).sort();
const kingTalk = (t, p) => {
  const king = new NPC(1897, new core.Location(SPOT.x, SPOT.y, 0));
  king.setRegistered(true);
  t.after(() => king.setRegistered(false));
  p.getPacketSender().sendInterfaceRemoval();
  PM.emitNpcInteraction({ player: p, npc: king, npcId: 1897, definition: king.getCurrentDefinition(p), clickType: 1, handled: false });
  for (let n = 0; n < 60 && p.getDialogueManager().isActive(); n++) p.getDialogueManager().advance();
  return quest().getStage(p);
};

test("one person per building pays: 24,000 coins, and the King is satisfied", (t) => {
  const { p, sent } = actor(t, STAGE_WINDOW_TAX);
  p.getInventory().adds(core.ItemIdentifiers.EMPTY_TAX_BAG, 1);
  assert.equal(collect(t, p, "keepa"), 5000);
  assert.deepEqual(paid(sent), ["flosi", "keepa"]);
  assert.equal(sent.get(TASK), 5);
  assert.equal(collect(t, p, "flosi"), 0, "the fish shop has paid");
  assert.equal(collect(t, p, "vanligga"), 5000);
  assert.equal(sent.get(TASK), 10);
  assert.equal(collect(t, p, "skuli"), 6000);
  assert.equal(sent.get(TASK), 16);
  assert.equal(bag(p), "LIGHT_TAX_BAG", "still light at 16,000 (t5064)");
  assert.equal(kingTalk(t, p), STAGE_WINDOW_TAX, "the armourer's hut still has to pay");
  assert.equal(collect(t, p, "hring"), 8000);
  assert.equal(collect(t, p, "raum"), 0, "the armourer's hut has paid");
  assert.equal(coins(p), 24000);
  assert.equal(kingTalk(t, p), STAGE_WINDOW_PAID);
  assert.equal(sent.get(TASK), 24);
  assert.equal(bag(p), "NORMAL_TAX_BAG", "normal at 24,000 (t5112)");
  assert.deepEqual(paid(sent), ["vanligga"], "the Beard Tax starts with only Vanligga marked, who has no beard (t5178)");
});

test("Hring pays the Window Tax in his own words, as recorded (rsprox.com 41540016e140460593ad99f3313e1091 t5075-5112)", (t) => {
  const { p } = actor(t, STAGE_WINDOW_TAX);
  p.getInventory().adds(core.ItemIdentifiers.EMPTY_TAX_BAG, 1);
  const shown = [];
  const sender = p.getPacketSender();
  const sendString = sender.sendString.bind(sender);
  t.mock.method(sender, "sendString", (...args) => {
    shown.push(...args.filter((arg) => typeof arg === "string"));
    return sendString(...args);
  });
  collect(t, p, "hring");
  const said = shown.join(" ").replace(/<br>/g, " ").replace(/\s+/g, " ");
  let from = 0;
  for (const line of ["I am now the royal tax collector.", "More taxes; how depressing.", "It is 1000gp per window.",
    "Why should I pay a Window Tax when I don't want any windows.", "*sigh* It seems a lot of money for some windows.",
    "This tax does seem a little harsh on you.", "But rules are rules. Pay up!", "Hring Hring puts 8000gp into the tax bag."]) {
    const at = said.indexOf(line, from);
    assert.ok(at >= 0, `"${line}" in order; shown: ${said}`);
    from = at;
  }
  assert.doesNotMatch(said, /Raum|THESE windows|appointed by the King/);
});

test("the other person of each building can pay instead", (t) => {
  const { p } = actor(t, STAGE_WINDOW_TAX);
  p.getInventory().adds(core.ItemIdentifiers.EMPTY_TAX_BAG, 1);
  assert.equal(collect(t, p, "raum"), 8000);
  assert.equal(collect(t, p, "hring"), 0);
  assert.equal(collect(t, p, "flosi"), 5000);
  assert.equal(collect(t, p, "keepa"), 0);
});

test("the Beard Tax is still one payment a person, 29,000 coins in all, with no amount asked (rsprox.com 41540016 t5170-5506)", (t) => {
  const { p, sent } = actor(t, STAGE_WINDOW_PAID);
  const prompts = [];
  t.mock.method(p.getPacketSender(), "sendEnterAmountPrompt", (title) => { prompts.push(title); return p.getPacketSender(); });
  p.setAttribute("quest.the_fremennik_isles.tax", 24000);
  p.getInventory().adds(core.ItemIdentifiers.NORMAL_TAX_BAG, 1);
  for (const name of ["hring", "raum", "skuli", "keepa", "flosi"]) assert.equal(collect(t, p, name), 1000, name);
  assert.deepEqual(prompts, [], "the beards are 1,000gp each, said and paid");
  assert.equal(coins(p), 29000);
  assert.equal(sent.get(TASK), 29);
  assert.deepEqual(paid(sent), ["flosi", "hring", "keepa", "raum", "skuli", "vanligga"]);
  assert.equal(bag(p), "HEFTY_TAX_BAG", "hefty at 29,000 (t5462)");
});

/** Records the chatbox text and amount prompts shown to the player from here on. */
function watch(t, p) {
  const seen = { text: [], prompts: [] };
  const sender = p.getPacketSender();
  const sendString = sender.sendString.bind(sender);
  t.mock.method(sender, "sendString", (...args) => {
    seen.text.push(...args.filter((arg) => typeof arg === "string"));
    return sendString(...args);
  });
  const sendPrompt = sender.sendEnterAmountPrompt.bind(sender);
  t.mock.method(sender, "sendEnterAmountPrompt", (title) => { seen.prompts.push(title); return sendPrompt(title); });
  seen.said = () => seen.text.join(" ").replace(/<br>/g, " ").replace(/\s+/g, " ");
  return seen;
}
const TOO_LOW = "What? Can't you count? I'm not paying my tax to someone who can't count.";
const TOO_HIGH = "That's not right. I'm not paying you that much!";

test("the Window Tax asks for the amount (\"Enter amount:\", rsprox.com 41540016 t5094); a wrong one gets its reply and takes nothing", (t) => {
  for (const [name, wrong, reply] of [["keepa", 4000, TOO_LOW], ["flosi", 0, TOO_LOW], ["vanligga", 6000, TOO_HIGH],
    ["skuli", 5000, TOO_LOW], ["skuli", 24000, TOO_HIGH], ["raum", 9000, TOO_HIGH], ["hring", 1000, TOO_LOW]]) {
    const { p, sent } = actor(t, STAGE_WINDOW_TAX);
    p.getInventory().adds(core.ItemIdentifiers.EMPTY_TAX_BAG, 1);
    const seen = watch(t, p);
    assert.equal(collect(t, p, name, wrong), 0, `${name} ${wrong}: nothing collected`);
    assert.deepEqual(seen.prompts, ["Enter amount:"], `${name}: the amount is asked once`);
    assert.ok(seen.said().includes(reply), `${name} ${wrong}: "${reply}" in ${seen.said()}`);
    assert.doesNotMatch(seen.said(), /It seems a lot of money|into the tax bag/, `${name} ${wrong}: the payment branch does not play`);
    assert.deepEqual(paid(sent), [], `${name} ${wrong}: nobody is marked paid`);
    assert.equal(bag(p), "EMPTY_TAX_BAG");
    assert.equal(quest().getStage(p), STAGE_WINDOW_TAX);
    assert.equal(collect(t, p, name), DUE[name], `${name}: asked again, the right amount pays`);
  }
});

test("an amount typed after walking away, or after the building has paid, resumes nothing", (t) => {
  const { p } = actor(t, STAGE_WINDOW_TAX);
  p.getInventory().adds(core.ItemIdentifiers.EMPTY_TAX_BAG, 1);
  const npc = new NPC(ids().keepa, new core.Location(SPOT.x, SPOT.y, 0));
  npc.setRegistered(true);
  t.after(() => npc.setRegistered(false));
  const open = () => {
    p.getPacketSender().sendInterfaceRemoval();
    PM.emitNpcInteraction({ player: p, npc, npcId: npc.getId(), definition: npc.getCurrentDefinition(p), clickType: 1, handled: false });
    for (let n = 0; n < 20 && !p.getEnteredAmountAction?.(); n++) p.getDialogueManager().advance();
    const action = p.getEnteredAmountAction();
    assert.ok(action, "the amount prompt is open");
    return action;
  };
  const walked = open();
  p.setLocation(new core.Location(SPOT.x + 3, SPOT.y, 0));
  walked.execute(5000);
  assert.equal(p.getDialogueManager().isActive(), false, "no talk resumes away from where it was asked");
  assert.equal(coins(p), 0);
  p.setLocation(new core.Location(SPOT.x, SPOT.y, 0));
  const stale = open();
  p.setEnteredAmountAction(null); // left unanswered while the player talks to Flosi
  assert.equal(collect(t, p, "flosi"), 5000, "Flosi pays for the fish shop meanwhile");
  stale.execute(5000);
  assert.equal(coins(p), 5000, "Keepa's late answer takes nothing more");
});

test("the King distinguishes a banked bag from a lost one in both tax rounds", (t) => {
  for (const [stage, total, name] of [[11, 5000, "LIGHT_TAX_BAG"], [12, 25000, "HEFTY_TAX_BAG"]]) {
    const { p } = actor(t, stage);
    p.setAttribute("quest.the_fremennik_isles.tax", total);
    p.getBank(2).add(new core.Item(core.ItemIdentifiers[name], 1), false);
    const seen = watch(t, p);
    assert.equal(kingTalk(t, p), stage);
    assert.match(seen.said(), /left it in the bank/);
    assert.equal(coins(p), total);
    assert.equal(bag(p), "");
  }
});

test("a lost bag returns with the collected total in the last slot, never on the ground", (t) => {
  for (const [stage, total, name] of [[11, 5000, "LIGHT_TAX_BAG"], [12, 25000, "HEFTY_TAX_BAG"]]) {
    const { p } = actor(t, stage);
    const inv = p.getInventory(), seen = watch(t, p);
    p.setAttribute("quest.the_fremennik_isles.tax", total);
    for (let i = 0; i < 28; i++) inv.setItem(i, new core.Item(core.ItemIdentifiers.LOGS, 1));
    kingTalk(t, p);
    assert.match(seen.said(), /cleared some space/);
    assert.equal(bag(p), "");
    inv.setItem(17, new core.Item(-1, 0));
    kingTalk(t, p);
    assert.match(seen.said(), /Something odd/);
    assert.equal(bag(p), name);
    assert.equal(coins(p), total);
    assert.equal(inv.get(17).getId(), core.ItemIdentifiers[name]);
  }
});

test("each of the nine recorded receipts sounds once and updates only the carried bag", (t) => {
  const { p } = actor(t, STAGE_WINDOW_TAX);
  const inv = p.getInventory(), sender = p.getPacketSender();
  const sounds = t.mock.method(sender, "sendSoundEffect");
  inv.setItem(17, new core.Item(core.ItemIdentifiers.EMPTY_TAX_BAG, 1));
  const rounds = [
    ["keepa", "vanligga", "skuli", "hring"],
    ["hring", "raum", "skuli", "keepa", "flosi"],
  ];
  let count = 0;
  for (const [round, payers] of rounds.entries()) {
    if (round) assert.equal(kingTalk(t, p), STAGE_WINDOW_PAID);
    for (const name of payers) {
      const previous = inv.get(17);
      assert.equal(collect(t, p, name), round ? 1000 : DUE[name]);
      const item = inv.get(17);
      assert.equal(item.getId(), core.ItemIdentifiers[bag(p)], name);
      if (previous.getId() === item.getId()) assert.ok(previous === item, "same weight leaves the slot untouched");
      assert.equal(sounds.mock.calls.filter(c => c.arguments[0] === 3406).length, ++count);
    }
  }
  assert.equal(collect(t, p, "keepa"), 0);
  assert.equal(sounds.mock.calls.filter(c => c.arguments[0] === 3406).length, 9);
});

test("a merchant cannot create a missing bag or charge the same building twice", (t) => {
  for (const stage of [STAGE_WINDOW_TAX, STAGE_WINDOW_PAID]) {
    const { p } = actor(t, stage);
    const seen = watch(t, p);
    assert.equal(collect(t, p, "keepa"), 0);
    assert.doesNotMatch(seen.said(), /into the tax bag/);
    assert.equal(bag(p), "");
    for (let i = 0; i < 28; i++) p.getInventory().setItem(i, new core.Item(core.ItemIdentifiers.LOGS, 1));
    p.getInventory().setItem(20, new core.Item(core.ItemIdentifiers.EMPTY_TAX_BAG, 1));
    assert.equal(collect(t, p, "keepa"), stage === STAGE_WINDOW_TAX ? 5000 : 1000);
    assert.equal(collect(t, p, "keepa"), 0);
    assert.equal(p.getInventory().get(20).getId(), core.ItemIdentifiers.LIGHT_TAX_BAG);
  }
});

test("Vanligga thanks the player who spent their last 5000 coins, and refuses 4999", t => {
  for (const amount of [4999, 5000]) {
    const { p } = actor(t, STAGE_WINDOW_TAX);
    const seen = watch(t, p);
    p.getInventory().adds(core.ItemIdentifiers.EMPTY_TAX_BAG, 1);
    p.getInventory().adds(core.ItemIdentifiers.COINS, amount);
    const paid = amount === 5000;
    assert.equal(collect(t, p, "vanligga", 5000, /pay the tax for you/), paid ? 5000 : 0);
    assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.COINS), paid ? 0 : amount);
    const messages = p.getPacketSender().sendMessage.mock.calls.map(call => call.arguments[0]);
    assert.match([seen.said(), ...messages].join(" "), paid ? /I owe you one/ : /bring some money/);
    assert.equal(collect(t, p, "vanligga"), paid ? 0 : 5000);
  }
});

test("the King's replacement keeps a total older saves wrote as digits and starts an impossible one again", (t) => {
  // Flosi and Keepa each paid before the tax was one payment per building: 29,000 by the end of the round, then 34,000.
  const both = { "quest.the_fremennik_isles.window-taxes": 1 | 2 | 4 | 8 | 16 };
  for (const [stage, saved, name, total, masks] of [
    [11, undefined, "EMPTY_TAX_BAG", 0], [11, "5000", "LIGHT_TAX_BAG", 5000], [11, "24000", "NORMAL_TAX_BAG", 24000],
    [12, "025000", "HEFTY_TAX_BAG", 25000], [12, 29000, "HEFTY_TAX_BAG", 29000],
    [11, 29000, "HEFTY_TAX_BAG", 29000, both], [12, 34000, "BULGING_TAXBAG", 34000, both],
    [11, 24001, "EMPTY_TAX_BAG", 0], [12, 29001, "EMPTY_TAX_BAG", 0], [12, 34001, "EMPTY_TAX_BAG", 0, both],
    ...[-5000, "-5000", "Infinity", Infinity, NaN, 1.5, "1.5", "5e3", "0x10", " 5000", "+5000", "", true, {}, 2 ** 53]
      .map((bad) => [11, bad, "EMPTY_TAX_BAG", 0]),
  ]) {
    const { p, sent } = actor(t, stage);
    if (saved !== undefined) p.setAttribute("quest.the_fremennik_isles.tax", saved);
    for (const [key, value] of Object.entries(masks ?? {})) p.setAttribute(key, value);
    kingTalk(t, p);
    assert.equal(bag(p), name, `${stage} ${String(saved)}`);
    assert.equal(coins(p), total, `${stage} ${String(saved)}`);
    if (saved === -5000) assert.equal(sent.get(TASK), 0);
  }
});

test("an impossible saved total takes no payment, marks nobody paid and keeps the player's coins", (t) => {
  for (const [stage, name, saved] of [
    ...[-5000, "Infinity", Infinity, 1.5, "1.5", "5e3", " 5000", "", 19001, 24000].map((bad) => [STAGE_WINDOW_TAX, "vanligga", bad]),
    ...[-1000, "Infinity", 28001, 29000].map((bad) => [STAGE_WINDOW_PAID, "keepa", bad]),
  ]) {
    const { p, sent } = actor(t, stage);
    const inv = p.getInventory(), sounds = t.mock.method(p.getPacketSender(), "sendSoundEffect");
    p.setAttribute("quest.the_fremennik_isles.tax", saved);
    inv.adds(core.ItemIdentifiers.LIGHT_TAX_BAG, 1);
    inv.adds(core.ItemIdentifiers.COINS, 5000);
    const marked = paid(sent);
    for (const pick of [/Pay up!/, /pay the tax for you/]) collect(t, p, name, undefined, pick);
    assert.equal(inv.getAmount(core.ItemIdentifiers.COINS), 5000, String(saved));
    assert.ok(Object.is(p.getAttribute("quest.the_fremennik_isles.tax"), saved), String(saved));
    assert.equal(bag(p), "LIGHT_TAX_BAG", String(saved));
    assert.deepEqual(paid(sent), marked, String(saved));
    assert.equal(sounds.mock.calls.filter((c) => c.arguments[0] === 3406).length, 0);
  }
});

test("a payment after the bag was lost lands on a readable total in both rounds", (t) => {
  const window = STAGE_WINDOW_TAX, beard = STAGE_WINDOW_PAID;
  for (const [stage, name, saved, total, weight] of [
    [window, "vanligga", -5000, 5000, "LIGHT_TAX_BAG"], [window, "vanligga", "Infinity", 5000, "LIGHT_TAX_BAG"],
    [window, "vanligga", "5000", 10000, "LIGHT_TAX_BAG"], [window, "vanligga", "19000", 24000, "NORMAL_TAX_BAG"],
    [beard, "keepa", "Infinity", 1000, "LIGHT_TAX_BAG"], [beard, "keepa", "24000", 25000, "HEFTY_TAX_BAG"],
  ]) {
    const { p } = actor(t, stage);
    const inv = p.getInventory();
    p.setAttribute("quest.the_fremennik_isles.tax", saved);
    inv.adds(core.ItemIdentifiers.COINS, 5000);
    kingTalk(t, p);
    collect(t, p, name, undefined, name === "vanligga" ? /pay the tax for you/ : undefined);
    assert.equal(p.getAttribute("quest.the_fremennik_isles.tax"), total, String(saved));
    assert.equal(bag(p), weight, String(saved));
    assert.equal(inv.getAmount(core.ItemIdentifiers.COINS), name === "vanligga" ? 0 : 5000, String(saved));
  }
});

test("a save from when Flosi and Keepa each paid can still finish the Window Tax", (t) => {
  const { p } = actor(t, STAGE_WINDOW_TAX);
  p.setAttribute("quest.the_fremennik_isles.window-taxes", 1 | 2 | 4 | 8);
  p.setAttribute("quest.the_fremennik_isles.tax", 21000);
  p.getInventory().adds(core.ItemIdentifiers.NORMAL_TAX_BAG, 1);
  assert.equal(collect(t, p, "raum"), 8000);
  assert.equal(kingTalk(t, p), STAGE_WINDOW_PAID);
  assert.equal(collect(t, p, "keepa"), 1000);
  assert.equal(coins(p), 30000);
});

test("a merchant tells a player whose total cannot be read what to do, before asking for the amount", (t) => {
  for (const [stage, saved] of [[STAGE_WINDOW_TAX, "Infinity"], [STAGE_WINDOW_PAID, -1000]]) {
    const { p } = actor(t, stage);
    const seen = watch(t, p);
    p.setAttribute("quest.the_fremennik_isles.tax", saved);
    p.getInventory().adds(core.ItemIdentifiers.LIGHT_TAX_BAG, 1);
    collect(t, p, "keepa");
    assert.deepEqual(seen.prompts, []);
    const messages = p.getPacketSender().sendMessage.mock.calls.map((call) => call.arguments[0]);
    assert.ok(messages.some((text) => /ask King Sorvott for another/.test(text)), JSON.stringify(messages));
  }
});
