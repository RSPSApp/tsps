// Run after `yarn build`: node --test tests/fremennik-isles-window-tax.test.cjs
// The Fremennik Isles' Window Tax is one payment per building. The transcript: Thorkel sends the player to four buildings and
// "one of the people who works there", Keepa hears "only one of you have to pay", Raum "Only one of you needs to pay".
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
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

/** Talks to someone through the whole conversation, taking the option that makes them pay; returns what was said and shown. */
function collect(t, p, name) {
  const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
  const npc = new NPC(ids()[name], new core.Location(SPOT.x, SPOT.y, 0));
  npc.setRegistered(true);
  const before = coins(p);
  p.getPacketSender().sendInterfaceRemoval();
  PM.emitNpcInteraction({ player: p, npc, npcId: npc.getId(), definition: npc.getCurrentDefinition(p), clickType: 1, handled: false });
  for (let n = 0; n < 60; n++) {
    const options = MultiChatboxPrompt.getPending(p)?.options;
    if (options) {
      const index = options.findIndex((option) => /Pay up!/.test(option));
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
const kingTalk = (p) => {
  const king = new NPC(1897, new core.Location(SPOT.x, SPOT.y, 0));
  king.setRegistered(true);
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
  assert.equal(kingTalk(p), STAGE_WINDOW_TAX, "the armourer's hut still has to pay");
  assert.equal(collect(t, p, "hring"), 8000);
  assert.equal(collect(t, p, "raum"), 0, "the armourer's hut has paid");
  assert.equal(coins(p), 24000);
  assert.equal(kingTalk(p), STAGE_WINDOW_PAID);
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

test("the Beard Tax is still one payment a person, 29,000 coins in all", (t) => {
  const { p, sent } = actor(t, STAGE_WINDOW_PAID);
  p.setAttribute("quest.the_fremennik_isles.tax", 24000);
  p.getInventory().adds(core.ItemIdentifiers.NORMAL_TAX_BAG, 1);
  for (const name of ["hring", "raum", "skuli", "keepa", "flosi"]) assert.equal(collect(t, p, name), 1000, name);
  assert.equal(coins(p), 29000);
  assert.equal(sent.get(TASK), 29);
  assert.deepEqual(paid(sent), ["flosi", "hring", "keepa", "raum", "skuli", "vanligga"]);
  assert.equal(bag(p), "HEFTY_TAX_BAG", "hefty at 29,000 (t5462)");
});
