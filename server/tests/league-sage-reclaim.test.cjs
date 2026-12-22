// Run after `yarn build`: node --test tests/league-sage-reclaim.test.cjs
// #5586 sub-item: Raging Echoes' tutor, the Sage (cache NPC 14144, Wiki 'The Sage (Raging Echoes League)'), gives back
// the items a character's relics hand out. Real engine: every plugin loaded, a league-5 character, the Talk-to
// interaction through PluginManager.emitNpcInteraction, the Sage's menu through the dialogue manager.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core, next = 9990;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const data = require("../plugins/modes/data/league-relics.json");
const Unlock = require("../plugins/modes/leaguerelics/Unlock.LeagueRelics");
const Common = require("../plugins/modes/leaguerelics/Common.LeagueRelics");
const SageRelics = require("../plugins/modes/leaguerelics/Sage.LeagueRelics");

const SAGE = 14144;
const ASK = "Do I have any League items to collect?";
const L5 = data.leagues["5"];

function leaguer(t, type = 5) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("sage" + p.getIndex()); p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setProfile("league");
  p.setAttribute("league:type", type);
  p.setLocation(new core.Location(3222, 3218, 0)); p.needsPlacement = false;
  const messages = [];
  p.sendMessage = (m) => { messages.push(m); };
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  PM.emitCustomEvent("league:award-task", { player: p, id: "sage", points: 1_000_000, name: "sage" });
  return { p, messages };
}
const count = (p, id) => p.getInventory().getAmount(id);
const unlockKey = (p, key) => {
  L5.tiers.forEach((tier, ti) => tier.relics.forEach((relic, si) => {
    if (relic.key === key) assert.equal(Unlock.unlock(p, ti, si + 1, { bankOpen: true }), true, `unlock ${key}`);
  }));
};
const talk = (p) => {
  const npc = new core.NPC(SAGE, new core.Location(3223, 3214, 0));
  const event = { player: p, npc, npcId: SAGE, action: "Talk-to", clickType: 1, handled: false };
  PM.emitNpcInteraction(event);
  return event;
};
const choose = (p, n) => p.getDialogueManager().handleResume(core.OptionDialogue.OPTIONS_WIDGET_ID, n);

test("Talk-to the Sage offers the collect question; a lost relic item comes back once", (t) => {
  const { p } = leaguer(t);
  unlockKey(p, "power-miner");
  assert.equal(count(p, 25112), 1, "the pick delivered the Echo pickaxe");
  p.getInventory().delete(25112, 1); // lost
  assert.equal(count(p, 25112), 0);

  assert.equal(talk(p).handled, true);
  const menu = p.getDialogueManager().getCurrent();
  assert.ok(menu instanceof core.OptionDialogue);
  assert.equal(menu.getOptions()[0], ASK);
  choose(p, 1);
  assert.equal(count(p, 25112), 1, "handed back");

  talk(p); choose(p, 1);
  assert.equal(count(p, 25112), 1, "nothing twice");
  assert.equal(p.getDialogueManager().getCurrent().getText(), "You have no League items to collect.");
});

test("an item still owned, carried or banked is not handed over again", (t) => {
  const { p } = leaguer(t);
  unlockKey(p, "lumberjack");
  talk(p); choose(p, 1);
  assert.equal(count(p, 25110), 1, "carried: nothing more");
  p.getInventory().delete(25110, 1);
  p.getBank(0).add(new core.Item(25110, 1), false);
  talk(p); choose(p, 1);
  assert.equal(count(p, 25110), 0, "banked: owned");
});

test("a relic the character did not take owes nothing", (t) => {
  const { p } = leaguer(t);
  unlockKey(p, "lumberjack");
  p.getInventory().delete(25110, 1);
  talk(p); choose(p, 1);
  assert.equal(count(p, 25110), 1);
  assert.equal(count(p, 25112), 0, "Power Miner was never chosen (the same tier)");
  assert.equal(count(p, 25114), 0, "nor Animal Wrangler");
});

test("a full inventory takes what fits and says so", (t) => {
  const { p } = leaguer(t);
  unlockKey(p, "lumberjack");
  p.getInventory().delete(25110, 1);
  while (p.getInventory().getFreeSlots() > 0) p.getInventory().add(new core.Item(1265, 1));
  assert.equal(p.getInventory().getFreeSlots(), 0);
  talk(p); choose(p, 1);
  assert.equal(count(p, 25110), 0);
  assert.match(p.getDialogueManager().getCurrent().getText(), /enough inventory space/);
});

test("the other choice plays the Sage's own transcript", (t) => {
  const { p } = leaguer(t);
  talk(p);
  assert.deepEqual(p.getDialogueManager().getCurrent().getOptions(), [ASK, "Talk."]);
  choose(p, 2);
  assert.match(String(p.getDialogueManager().getCurrent()?.getText?.() ?? ""), /Hello mortal. What do you seek\?/);
});

test("off leagues 4 and 5 the Sage is not touched: no menu, no hand-out", (t) => {
  const { p } = leaguer(t, 6);
  assert.equal(Common.leagueOf(p), 6);
  const npc = new core.NPC(SAGE, new core.Location(3223, 3214, 0));
  const event = { player: p, npc, npcId: SAGE, action: "Talk-to", clickType: 1, handled: false };
  PM.emitNpcInteraction(event);
  const current = p.getDialogueManager().getCurrent();
  assert.ok(!(current instanceof core.OptionDialogue), "the transcript plays straight away");
  assert.match(String(current?.getText?.() ?? ""), /Can you hear me up there/);
});

test("the Sage spawns only on a world running league 4 or 5, at the Wiki's tile", () => {
  const spawned = [];
  const real = { spawnNpc: Common.api.spawnNpc, getPluginConfig: Common.api.getPluginConfig };
  try {
    Common.api.spawnNpc = (npc) => spawned.push(npc);
    for (const world of [0, 3, 6]) { Common.api.getPluginConfig = () => world; SageRelics.spawn(); }
    assert.deepEqual(spawned, []);
    Common.api.getPluginConfig = () => 5; SageRelics.spawn();
    assert.deepEqual(spawned, [{ id: 14144, x: 3223, y: 3214, z: 0, wanderRadius: 0 }]);
    Common.api.getPluginConfig = () => 4; SageRelics.spawn();
    assert.deepEqual(spawned[1], { id: 14144, x: 3223, y: 3214, z: 0, wanderRadius: 0 });
  } finally { Object.assign(Common.api, real); }
});

const L4 = data.leagues["4"];
const CRYSTAL = 50006;
const unlockL4 = (p, key) => {
  L4.tiers.forEach((tier, ti) => tier.relics.forEach((relic, si) => {
    if (relic.key === key) assert.equal(Unlock.unlock(p, ti, si + 1, { bankOpen: true }), true, `unlock ${key}`);
  }));
};

test("Trailblazer Reloaded: the tier 3 relic hands out the crystal of memories whichever is chosen; the Sage gives it back with a Dramen staff", (t) => {
  const { p } = leaguer(t, 4);
  unlockL4(p, "fire-sale");
  assert.equal(count(p, CRYSTAL), 1, "the pick delivered the crystal");
  p.getInventory().delete(CRYSTAL, 1);
  assert.equal(talk(p).handled, true);
  choose(p, 1);
  assert.equal(count(p, CRYSTAL), 1, "handed back");
  assert.equal(count(p, 772), 1, "and the Dramen staff");
  talk(p); choose(p, 1);
  assert.deepEqual([count(p, CRYSTAL), count(p, 772)], [1, 1], "nothing twice");
});

test("Trailblazer Reloaded: the Sage gives a lost Infernal Gathering tool back, once", (t) => {
  const { p } = leaguer(t, 4);
  unlockL4(p, "infernal-gathering");
  const tools = [50003, 50004, 50005];
  assert.deepEqual(tools.map((id) => count(p, id)), [1, 1, 1], "the pick delivered the tools");
  p.getInventory().delete(50004, 1);
  assert.equal(talk(p).handled, true);
  choose(p, 1);
  assert.deepEqual(tools.map((id) => count(p, id)), [1, 1, 1], "the lost pickaxe is back");
  talk(p); choose(p, 1);
  assert.deepEqual(tools.map((id) => count(p, id)), [1, 1, 1], "nothing twice");
});

test("Trailblazer Reloaded: the Sage gives no crystal before the tier 3 relic (the Dramen staff only)", (t) => {
  const { p } = leaguer(t, 4);
  talk(p); choose(p, 1);
  assert.equal(count(p, CRYSTAL), 0);
  assert.equal(count(p, 772), 1);
});

test("the crystal of memories: the last teleport's origin, not from an instance, a cooldown by total level", (t) => {
  const { p, messages } = leaguer(t, 4);
  const Crystal = require("../plugins/modes/leaguerelics/CrystalOfMemories.LeagueRelics");
  assert.deepEqual([0, 299, 300, 1500, 1799, 1800].map((level) => Crystal.cooldownMs(level) / 60000), [6, 6, 5, 1, 1, 0]);
  const rub = () => PM.emitItemAction({ player: p, item: new core.Item(CRYSTAL, 1), itemId: CRYSTAL, slot: 0, clickType: 1, option: "Teleport-back", action: "Teleport-back", handled: false });
  rub();
  assert.match(messages.at(-1), /no memory of a teleport/);
  PM.emitCustomEvent("teleport:landed", { player: p, from: new core.Location(3100, 3200, 0), fromInstance: true, to: new core.Location(3200, 3200, 0) });
  assert.equal(p.getAttribute("league:memories") ?? null, null, "an instance is not remembered");
  PM.emitCustomEvent("teleport:landed", { player: p, from: new core.Location(3100, 3200, 0), fromInstance: false, to: new core.Location(3200, 3200, 0) });
  assert.deepEqual(p.getAttribute("league:memories"), { x: 3100, y: 3200, z: 0 });
  p.setAttribute("league:memories-ready", Date.now() + 90_000);
  rub();
  assert.match(messages.at(-1), /2 minutes left/);
  // Entrana (the monks' check), like Shattered's crystal: never remembered.
  p.setAttribute("league:memories", null);
  PM.emitCustomEvent("teleport:landed", { player: p, from: new core.Location(2834, 3335, 0), fromInstance: false, to: new core.Location(3200, 3200, 0) });
  assert.equal(p.getAttribute("league:memories") ?? null, null, "Entrana is not remembered");
});

test("Trailblazer League 2020: Last Recall hands out the crystal at a bank, and its Teleport-back returns with no cooldown, not from Entrana", (t) => {
  const { p, messages } = leaguer(t, 2);
  const tiers = data.leagues["2"].tiers;
  const tier = tiers.findIndex((each) => each.relics.some((relic) => relic.key === "last-recall"));
  const slot = tiers[tier].relics.findIndex((relic) => relic.key === "last-recall") + 1;
  assert.equal(Unlock.unlock(p, tier, slot, { bankOpen: true }), true);
  assert.equal(count(p, CRYSTAL), 1, "the pick delivered the crystal");
  p.setAttribute("league:areas", Object.keys(require("../plugins/modes/data/league-areas.json").areas).map(Number)); // every area open
  const land = (x, y) => PM.emitCustomEvent("teleport:landed", { player: p, from: new core.Location(x, y, 0), fromInstance: false, to: new core.Location(3200, 3200, 0) });
  land(3213, 3428);
  assert.deepEqual(p.getAttribute("league:memories"), { x: 3213, y: 3428, z: 0 });
  land(2834, 3335); // Entrana: refused for 2020 too (Wiki: Last Recall (Trailblazer))
  assert.deepEqual(p.getAttribute("league:memories"), { x: 3213, y: 3428, z: 0 }, "Entrana is not remembered");
  const rub = () => PM.emitItemAction({ player: p, item: new core.Item(CRYSTAL, 1), itemId: CRYSTAL, slot: 0, clickType: 1, option: "Teleport-back", action: "Teleport-back", handled: false });
  rub();
  for (let i = 0; i < 12; i++) core.World.process();
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [3213, 3428], `a real Teleport-back put the player on the remembered tile: ${JSON.stringify(messages.slice(-3))}`);
  assert.ok((p.getAttribute("league:memories-ready") ?? 0) <= Date.now(), "and set no cooldown");
});

// Wiki, Raging_Echoes_League: "Players were also able to claim a free dramen staff from The Sage".
test("the Raging Echoes Sage hands out a free Dramen staff, Spade, Impling jar and both Strange devices, once", (t) => {
  const { p } = leaguer(t);
  const free = [772, 19939, 23183, 952, 11260];
  talk(p); choose(p, 1);
  assert.deepEqual(free.map((id) => count(p, id)), [1, 1, 1, 1, 1]);
  assert.equal(p.getDialogueManager().getCurrent().getText?.() ?? "You receive some items from the Sage.", "You receive some items from the Sage.");
  talk(p); choose(p, 1);
  assert.deepEqual(free.map((id) => count(p, id)), [1, 1, 1, 1, 1], "nothing twice");
});

// Trailblazer Reloaded's Sage plays its own transcript (Wiki), whose directions open the league screens.
// The transcript's menus are picked through the client's own continue packets.
async function converse(p, ...options) {
  const { ClientConnection } = require("../dist/net/NetworkBuilder");
  const connection = new ClientConnection(p.getSession().getChannel());
  connection.player = p;
  const manager = p.getDialogueManager(), sender = p.getPacketSender();
  const send = async (packet) => {
    await connection.dispatch([packet]);
    for (let i = 0; i < 2; i++) { core.TaskManager.process(); connection.processTurnPackets(); }
  };
  talk(p); choose(p, 2);
  for (let step = 0; step < 80; step++) {
    const menu = core.MultiChatboxPrompt.getPending(p)?.options;
    if (menu) {
      if (!options.length) return;
      const option = options.shift();
      assert.ok(menu.includes(option), `${option} in ${JSON.stringify(menu)}`);
      await send({ type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: menu.indexOf(option) + 1 });
      continue;
    }
    if (!manager.isActive()) break;
    const group = sender.getChatboxGroupId();
    await send({ type: "dialogue_continue", widgetId: (group << 16) | (group === 229 ? 4 : 5), childIndex: -1 });
  }
  assert.deepEqual(options, [], "every option picked");
}

test("the Reloaded Sage opens the task list, and toggles vial smashing", async (t) => {
  const { p } = leaguer(t, 4);
  const opened = [];
  PM.createApi("SageSpy").onCustomEvent("league:open-tasks", ({ player }) => opened.push(player));
  await converse(p, "How do tasks work?", "Yes, please.");
  assert.deepEqual(opened, [p]);

  const smashing = () => { const request = { player: p, enabled: null }; PM.emitCustomEvent("vials:auto-smash", request); return request.enabled; };
  assert.equal(smashing(), false);
  await converse(p, "More options...", "More options...", "More options...", "Can you help me smash vials?");
  assert.equal(smashing(), true);
  await converse(p, "More options...", "More options...", "More options...", "Can you help me smash vials?");
  assert.equal(smashing(), false);
});

test("unlocking the Fremennik Province banks ice gloves, and the tutor gives lost ones back (Wiki)", (t) => {
  const GLOVES = core.ItemIdentifiers.ICE_GLOVES;
  for (const type of [2, 4]) {
    const { p } = leaguer(t, type);
    p.setAttribute("league:areas", [2, 8]);
    PM.emitCustomEvent("league:area-unlocked", { player: p, league: type, area: 8, slot: 2 });
    assert.equal(core.Bank.owns(p, GLOVES), true, `league ${type}: banked`);
    const Collect = require("../plugins/modes/leaguerelics/Collect.LeagueRelics");
    assert.ok(!Collect.owed(p, type).includes(GLOVES), "owned: not owed");
    p.getBank(core.Bank.getTabForItem(p, GLOVES)).delete(GLOVES, 1);
    assert.ok(Collect.owed(p, type).includes(GLOVES), "lost: the tutor owes them");
    p.setAttribute("league:areas", [2]);
    assert.ok(!Collect.owed(p, type).includes(GLOVES), "not without the region");
  }
});

test("Trailblazer Reloaded's Desert unlocks the Flex emote (Wiki, Leagues IV post-launch)", (t) => {
  const { p } = leaguer(t, 4);
  assert.ok(!p.getAttribute("quest.below_ice_mountain.flex-unlocked"));
  PM.emitCustomEvent("league:area-unlocked", { player: p, league: 4, area: 6, slot: 2 });
  assert.equal(p.getAttribute("quest.below_ice_mountain.flex-unlocked"), 1);
});

// Wiki (Transcript:The Sage (Raging Echoes League)): "Could I buy a max cape off you?"
const BUY = "Could I buy a max cape off you?";
const YES = "Yes.";

const maxed = (p) => {
  for (const skill of core.Skill.values()) if (skill !== core.Skill.SAILING) p.getSkillManager().setMaxLevel(skill, 99);
};
const COINS = 995, CAPE = 13280, HOOD = 13281;

test("Raging Echoes: a maxed character buys the max cape and hood for 2,277,000 coins", async (t) => {
  const { p } = leaguer(t);
  maxed(p);
  p.getInventory().adds(COINS, 3_000_000);
  await converse(p, "More options...", BUY, YES);
  assert.deepEqual([count(p, CAPE), count(p, HOOD), count(p, COINS)], [1, 1, 723_000]);
});

test("Raging Echoes: too few coins buys nothing, and below 2,277 total it is not offered", async (t) => {
  const lines = [];
  PM.createApi("SageLines").onCustomEvent("npc-dialogue:line", ({ text }) => lines.push(text));
  const { p } = leaguer(t);
  maxed(p);
  p.getInventory().adds(COINS, 2_276_999);
  await converse(p, "More options...", BUY);
  assert.ok(lines.includes("You don't have enough gold."), lines.join("|"));
  assert.deepEqual([count(p, CAPE), count(p, COINS)], [0, 2_276_999]);

  const low = leaguer(t).p;
  await converse(low, "More options...");
  const options = core.MultiChatboxPrompt.getPending(low).options;
  assert.ok(options.length > 1 && !options.includes(BUY), options.join("|"));
});
