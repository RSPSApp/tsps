// Run after `yarn build`: node --test tests/estate-agent-league-house.test.cjs
// Where an estate agent's starter house is, and where it can be moved, for league characters.
// rsprox 237/01098 (Leagues VI, Civitas's fortis_estate_agent): "I can sell you a starting house in Aldarin for
// 1000 coins.", then on Yes poh_house_location 0 -> 13 and "Thank you. Go through the Aldarin house portal and you
// will find your house ready for you to start building in it." Wiki Demonic_Pacts_League/Guide/Construction: "Your
// POH can only be moved to regions that have been unlocked." Raging Echoes purchases start in Brimhaven
// (227/01723 and 227/1000359). A main character's house is still in Rimmington.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

/** Civitas illa Fortis's estate agent, where 237/01098 bought the house. */
const AGENT_AT = [1703, 3101, 0];
const RIMMINGTON = 1, BRIMHAVEN = 5, ALDARIN = 13;
const MISTHALIN = 1, KARAMJA = 2, VARLAMORE = 21;
let core, House, next = 9960;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init(); core.RegionManager.loadMapFiles(AGENT_AT[0], AGENT_AT[1]);
  PM.emitServerStartup({});
  House = require("../plugins/skills/construction/House.Construction");
});
after(() => PM.emitServerShutdown({}));

/** A player beside the agent with coins and, on a league profile, its unlocked areas. */
function actor(t, { leagueType = 0, areas = [VARLAMORE], coins = 100000, construction = 1 } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("leaguehouse" + next); p.setRegistered(true); p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(AGENT_AT[0] + 1, AGENT_AT[1], 0)); p.needsPlacement = false;
  if (leagueType) {
    p.setProfile("league");
    p.setAttribute("league:type", leagueType);
    p.setAttribute("league:areas", areas);
    if (areas.includes(VARLAMORE)) p.setAttribute("league:varlamore-visited", 1);
  }
  const skills = p.getSkillManager();
  skills.setMaxLevel(core.Skill.CONSTRUCTION, construction).setCurrentLevel(core.Skill.CONSTRUCTION, construction);
  const c = new ClientConnection(channel); c.player = p;
  t.after(() => { PM.emitPlayerLogout({ player: p, username: p.getUsername() }); p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  p.getInventory().add(new core.Item(core.ItemIdentifiers.COINS, coins), true);
  const npc = core.NPC.create(core.NpcIdentifiers.ESTATE_AGENT_2, new core.Location(...AGENT_AT));
  const lines = [], messages = [];
  const sender = p.getPacketSender();
  const sendString = sender.sendString.bind(sender);
  t.mock.method(sender, "sendString", (text, ...r) => { lines.push(String(text)); return sendString(text, ...r); });
  const sendMessage = p.sendMessage.bind(p);
  t.mock.method(p, "sendMessage", (text, ...r) => { messages.push(String(text)); return sendMessage(text, ...r); });
  return { p, c, npc, lines, messages };
}

async function send(f, packet) { await f.c.dispatch([packet]); f.c.processTurnPackets(); for (let i = 0; i < 3; i++) core.TaskManager.process(); }
const continueChat = (f) => send(f, { type: "dialogue_continue", widgetId: (f.p.getPacketSender().getChatboxGroupId() << 16) | 5, childIndex: -1 });
const coins = (f) => f.p.getInventory().getAmount(core.ItemIdentifiers.COINS);
const said = (f) => f.lines.join(" ").replace(/<br>/g, " ");
function choose(f, option) {
  const prompt = core.MultiChatboxPrompt.getPending(f.p);
  assert.ok(prompt, `a question is open: ${f.lines.slice(-3).join(" | ")}`);
  const slot = prompt.options.indexOf(option) + 1;
  assert.ok(slot > 0, `"${option}" is offered: ${prompt.options.join(" | ")}`);
  core.MultiChatboxPrompt.handleInterfaceActionClick({ player: f.p, buttonId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, slot, action: slot });
  for (let i = 0; i < 3; i++) core.TaskManager.process();
}

/** Relocate's offer for a player without a house, then Yes please!. */
async function buy(f) {
  const clickType = f.npc.getCurrentDefinition(f.p).getActions().indexOf("Relocate") + 1;
  assert.ok(clickType > 0, "the agent has Relocate");
  PM.emitNpcInteraction({ player: f.p, npc: f.npc, npcId: f.npc.getId(), clickType, action: "Relocate", handled: false });
  await continueChat(f);
  choose(f, "Yes please!");
}

/** Relocate's "Select a New Location" menu, picking the row for house location `id`. */
async function relocate(f, id) {
  const clickType = f.npc.getCurrentDefinition(f.p).getActions().indexOf("Relocate") + 1;
  PM.emitNpcInteraction({ player: f.p, npc: f.npc, npcId: f.npc.getId(), clickType, action: "Relocate", handled: false });
  const menu = core.CacheDefinitions.getComponentId("menu:lj_layer1");
  assert.equal(f.p.getInterfaceId(), menu >>> 16, "the location menu is open");
  const Estate = require("../plugins/skills/construction/Estate.Construction");
  const slot = Estate.HOUSE_LOCATIONS.findIndex(location => location.id === id);
  await send(f, { type: "widget_action", widgetId: menu, groupId: menu >>> 16, childId: menu & 0xffff, slot, buttonNum: 1, itemId: -1 });
}

test("a main character's starter house is in Rimmington", async (t) => {
  const f = actor(t);
  await buy(f);
  assert.match(said(f), /starting house in Rimmington for 1000 coins\. As you increase your construction skill you will be able to have your house moved to other areas and redecorated in other styles/);
  assert.equal(House.houseStateFor(f.p).location, RIMMINGTON);
  assert.match(said(f), /Go through the Rimmington house portal/);
});

test("a Demonic Pacts character's starter house is in Aldarin, as recorded (237/01098)", async (t) => {
  const f = actor(t, { leagueType: 6 });
  await buy(f);
  assert.match(said(f), /I can sell you a starting house in Aldarin for 1000 coins\./);
  assert.doesNotMatch(said(f), /other areas and redecorated|construction skill|Construction level/i, "live says one sentence (237/01098 t15331)");
  const saved = House.houseStateFor(f.p);
  assert.equal(saved.owned, true);
  assert.equal(saved.location, ALDARIN, "poh_house_location 0 -> 13");
  assert.equal(coins(f), 100000 - 1000);
  assert.match(said(f), /Thank you\. Go through the Aldarin house portal and you will find your house ready/);
  const exit = require("../plugins/skills/construction/Estate.Construction").houseExit(saved);
  assert.equal(core.TeleportHandler.destinationAllowed(f.p, exit), true, "the house's portal is in an unlocked area");
});

test("a Raging Echoes character buys a starter house in Brimhaven (227/01723 and 227/1000359)", async (t) => {
  const f = actor(t, { leagueType: 5, areas: [MISTHALIN, KARAMJA] });
  await buy(f);
  assert.match(said(f), /I can sell you a starting house in Brimhaven for 1000 coins\./);
  assert.doesNotMatch(said(f), /other areas and redecorated|construction skill|Construction level/i, "live says one sentence (227/01723 t10889)");
  const saved = House.houseStateFor(f.p);
  assert.equal(saved.owned, true);
  assert.equal(saved.location, BRIMHAVEN, "poh_house_location 0 -> 5");
  assert.equal(coins(f), 100000 - 1000);
  assert.match(said(f), /Thank you\. Go through the Brimhaven house portal and you will find your house ready/);
  const exit = require("../plugins/skills/construction/Estate.Construction").houseExit(saved);
  assert.equal(core.TeleportHandler.destinationAllowed(f.p, exit), true, "the house is reachable with the starting areas");
});

test("a Trailblazer (2020) character buys a starter house in Brimhaven (Wiki, no recording)", async (t) => {
  const f = actor(t, { leagueType: 2, areas: [MISTHALIN, KARAMJA] });
  await buy(f);
  assert.match(said(f), /I can sell you a starting house in Brimhaven for 1000/);
  assert.doesNotMatch(said(f), /other areas and redecorated|construction skill|Construction level/i, "league offer is one sentence");
  assert.equal(House.houseStateFor(f.p).location, BRIMHAVEN);
});

test("a Demonic Pacts house can't be moved to Brimhaven before Karamja is unlocked; the coins stay", async (t) => {
  const f = actor(t, { leagueType: 6, construction: 99 });
  House.houseStateFor(f.p).owned = true;
  House.houseStateFor(f.p).location = ALDARIN;
  await relocate(f, BRIMHAVEN);
  assert.equal(House.houseStateFor(f.p).location, ALDARIN, "still in Aldarin");
  assert.equal(coins(f), 100000, "nothing paid");
  assert.ok(f.messages.includes("You haven't unlocked that area yet."), f.messages.join(" | "));
});

test("a Demonic Pacts house moves to Brimhaven once Karamja is unlocked", async (t) => {
  const f = actor(t, { leagueType: 6, construction: 99, areas: [VARLAMORE, KARAMJA] });
  House.houseStateFor(f.p).owned = true;
  House.houseStateFor(f.p).location = ALDARIN;
  await relocate(f, BRIMHAVEN);
  assert.equal(House.houseStateFor(f.p).location, BRIMHAVEN);
  assert.equal(coins(f), 100000 - 15000);
  assert.match(said(f), /Your house has been moved to Brimhaven\./);
});

test("a Demonic Pacts house can be moved back to Aldarin from a locked Rimmington", async (t) => {
  const f = actor(t, { leagueType: 6, construction: 99 });
  House.houseStateFor(f.p).owned = true;
  House.houseStateFor(f.p).location = RIMMINGTON;
  await relocate(f, ALDARIN);
  assert.equal(House.houseStateFor(f.p).location, ALDARIN);
  assert.equal(coins(f), 100000 - 12500);
});
