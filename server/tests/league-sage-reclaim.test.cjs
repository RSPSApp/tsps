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
  assert.equal(p.getDialogueManager().getCurrent().getText(), "You receive an item from the Sage.", "the Dramen staff alone, as every time");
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
  assert.deepEqual(p.getDialogueManager().getCurrent().getOptions(), [ASK, "Talk.", "Can I reclaim a pet?"]);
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
  assert.deepEqual(p.getDialogueManager().getCurrent().getItemIds(), [772, 19939], "five given: one box with the first two (rsprox 227/01718 t1480)");
  talk(p); choose(p, 1);
  assert.deepEqual(free.map((id) => count(p, id)), [2, 1, 1, 1, 1], "only the staff again");
});

// What counts as owned, item by item: rsprox 227/00551 t13702 (two staffs banked), 910220 t25877 and 910520 t3086 (one carried,
// one banked), 910334 t2170; 237/01107 t5093, 237/01156 t22016. The staff comes every time, the rest only when none is owned.
test("a Dramen staff carried, worn or banked is given again each time; the other free items are not", (t) => {
  const STAFF = core.ItemIdentifiers.DRAMEN_STAFF;
  const rest = [19939, 23183, 952, 11260];
  const places = {
    carried: (p, id) => p.getInventory().adds(id, 1),
    worn: (p, id) => (id === STAFF ? p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(id, 1)) : p.getInventory().adds(id, 1)),
    banked: (p, id) => p.getBank(2).add(new core.Item(id, 1), false),
  };
  for (const [type, text] of [[5, "You receive an item from the Sage."], [6, "You receive an item from the Tutor."]]) {
    for (const [where, put] of Object.entries(places)) {
      const { p } = leaguer(t, type);
      p.setLocation(new core.Location(3225, 3214, 0));
      p.getInventory().resetItems();
      for (const id of [STAFF, ...rest]) put(p, id);
      const before = [STAFF, ...rest].map((id) => count(p, id));
      for (const given of [1, 2]) {
        ask(p, type);
        assert.deepEqual([STAFF, ...rest].map((id) => count(p, id)), [before[0] + given, ...before.slice(1)], `league ${type}, ${where}, ask ${given}`);
        const box = p.getDialogueManager().getCurrent();
        assert.ok(box instanceof core.ItemStatementDialogue, "one item: the single box");
        assert.deepEqual([box.getItemId(), box.getText()], [STAFF, text]);
      }
    }
  }
});

test("two items given: one box with both (rsprox 227/00551 t13702)", (t) => {
  const { p } = leaguer(t, 5);
  p.setAttribute("league:areas", [1, 2, 8]);
  for (const id of [19939, 23183, 952, 11260]) p.getBank(0).add(new core.Item(id, 1), false);
  ask(p, 5);
  const box = p.getDialogueManager().getCurrent();
  assert.ok(box instanceof core.DoubleItemStatementDialogue);
  assert.deepEqual([box.getItemIds(), box.getText()], [[772, 1580], "You receive some items from the Sage."]);
});

test("Trailblazer Reloaded's Sage gives a Dramen staff only to a character without one (no recording of that league)", (t) => {
  const { p } = leaguer(t, 4);
  p.getBank(0).add(new core.Item(772, 1), false);
  ask(p, 4);
  assert.equal(count(p, 772), 0);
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

// Leagues V (rsprox 227/01710 t8167, 910219, 910392) and VI (Wiki), with II and IV: a real area unlock.
const AREA_GLOVES = { 2: "Lumbridge", 4: "Lumbridge", 5: "Lumbridge", 6: "Yama's Lair" };
const bankedLine = (place) => `Some Ice gloves have been added to your bank!<br>If lost, you can reclaim the Ice gloves from the Leagues Tutor in ${place}.`;
const allBanked = (p, id) => Array.from({ length: core.Bank.TOTAL_BANK_TABS }, (_, tab) => tab)
  .filter((tab) => tab !== core.Bank.BANK_SEARCH_TAB_INDEX).reduce((sum, tab) => sum + p.getBank(tab).getAmount(id), 0);

/** A character of the league with its starting areas and enough tasks to pick any other. */
function picker(t, type) {
  const made = leaguer(t, type);
  const AreaCommon = require("../plugins/modes/leagueareas/Common.LeagueAreaUnlocks");
  const { defaults, firstPick } = AreaCommon.league(type);
  made.p.setAttribute("league:areas", [...new Set([...defaults, ...(Number.isInteger(firstPick) ? [firstPick] : [])])]);
  const slot = AreaCommon.nextSlot(type, made.p);
  for (let n = AreaCommon.tasks(made.p); n < slot.tasks; n++) PM.emitCustomEvent("league:award-task", { player: made.p, id: `pick-${n}`, points: 0, name: `pick ${n}` });
  made.pick = (area) => {
    assert.equal(require("../plugins/modes/leagueareas/Unlock.LeagueAreaUnlocks").unlock(made.p, area), true, `league ${type} picks area ${area}`);
    made.atOnce = allBanked(made.p, core.ItemIdentifiers.ICE_GLOVES);
    for (let i = 0; i < 16; i++) core.TaskManager.process(); // the unlock's second half, fourteen ticks on
  };
  return made;
}

/** Asks the league's own tutor for the owed items: the Sage's menu, or the Leagues Tutor's Collect-items. */
function ask(p, type) {
  if (type === 6) {
    const npcId = core.CacheDefinitions.getNpcId("league_6_tutor");
    const npc = new core.NPC(npcId, p.getLocation().clone());
    const definition = npc.getDefinition();
    const event = { player: p, npc, npcId, definition, action: "Collect-items", clickType: definition.getActions().indexOf("Collect-items") + 1, handled: false };
    PM.emitNpcInteraction(event);
    assert.equal(event.handled, true);
    p.getDialogueManager().advance();
    return;
  }
  const npcId = data.leagues[String(type)].sage.npc;
  const [x, y] = data.leagues[String(type)].sage.near ?? [3223, 3214];
  const event = { player: p, npc: new core.NPC(npcId, new core.Location(x, y, 0)), npcId, action: "Talk-to", clickType: 1, handled: false };
  PM.emitNpcInteraction(event);
  assert.equal(event.handled, true);
  choose(p, 1);
}

test("picking the Fremennik Province banks one pair of ice gloves with the recorded line, before the area's own", (t) => {
  const GLOVES = core.ItemIdentifiers.ICE_GLOVES;
  for (const [type, place] of Object.entries(AREA_GLOVES)) {
    const made = picker(t, Number(type));
    const { p, messages } = made;
    messages.length = 0;
    made.pick(8);
    assert.equal(made.atOnce, 1, `league ${type}: in the bank before the second half`);
    assert.deepEqual([allBanked(p, GLOVES), count(p, GLOVES)], [1, 0], `league ${type}: one pair, banked`);
    const line = messages.indexOf(bankedLine(place));
    assert.ok(line >= 0, `league ${type}: ${JSON.stringify(messages)}`);
    assert.match(messages[line + 1], /unlocked a new area/, "then the area's line");
  }
});

test("another area banks nothing, and a pair owned anywhere is not given again", (t) => {
  const GLOVES = core.ItemIdentifiers.ICE_GLOVES;
  const places = {
    carried: (p) => p.getInventory().adds(GLOVES, 1),
    worn: (p) => p.getEquipment().setItem(core.Equipment.HANDS_SLOT, new core.Item(GLOVES, 1)),
    banked: (p) => p.getBank(3).add(new core.Item(GLOVES, 1), false),
  };
  for (const type of [5, 6]) {
    const other = picker(t, type);
    other.pick(5);
    assert.equal(core.Bank.owns(other.p, GLOVES), false, `league ${type}: Morytania gives none`);
    for (const [where, give] of Object.entries(places)) {
      const { p, messages, pick } = picker(t, type);
      give(p);
      const held = allBanked(p, GLOVES);
      pick(8);
      assert.equal(allBanked(p, GLOVES), held, `league ${type}, ${where}: no second pair`);
      assert.ok(!messages.some((text) => /Ice gloves/.test(text)), "and no line");
    }
  }
});

test("a full bank takes no ice gloves and says so; the tutor gives them once there is room to carry them", (t) => {
  const GLOVES = core.ItemIdentifiers.ICE_GLOVES;
  for (const type of [5, 6]) {
    const { p, messages, pick } = picker(t, type);
    for (let id = 1; core.Bank.freeSlots(p) > 0; id++) if (id !== GLOVES && !core.ItemDefinition.forId(id).isNoted()) p.getBank(0).add(new core.Item(id, 1), false);
    messages.length = 0;
    pick(8);
    assert.equal(core.Bank.owns(p, GLOVES), false, `league ${type}: no room`);
    assert.ok(messages.includes(`There is no room in your bank for the Ice gloves. You can claim them from the Leagues Tutor in ${AREA_GLOVES[type]}.`), JSON.stringify(messages));
    assert.ok(!messages.some((text) => /added to your bank/.test(text)));
    p.getInventory().resetItems(); // Demonic Pacts' quest rewards fill it
    ask(p, type);
    assert.equal(count(p, GLOVES), 1, "claimed");
  }
});

test("a character that had the Fremennik Province before asks its tutor for ice gloves: one pair, not while one is owned", (t) => {
  const GLOVES = core.ItemIdentifiers.ICE_GLOVES;
  for (const type of [2, 4, 5, 6]) {
    const { p } = leaguer(t, type);
    p.setLocation(new core.Location(3225, 3214, 0));
    p.setAttribute("league:areas", [1, 2]);
    ask(p, type);
    assert.equal(count(p, GLOVES), 0, `league ${type}: not without the area`);
    p.setAttribute("league:areas", [1, 2, 8]);
    ask(p, type);
    assert.equal(count(p, GLOVES), 1, `league ${type}: given`);
    ask(p, type);
    assert.equal(count(p, GLOVES), 1, "once");
    p.getInventory().delete(GLOVES, 1);
    ask(p, type);
    assert.equal(count(p, GLOVES), 1, "lost: given again");
  }
});

test("smiths gloves (i) are not a pair of ice gloves (rsprox 227/00551 t13702, 01750 t264)", (t) => {
  const { p } = leaguer(t, 5);
  p.setAttribute("league:areas", [1, 2, 8]);
  p.getBank(0).add(new core.Item(core.CacheDefinitions.getObjId("smithing_uniform_gloves_ice"), 1), false);
  ask(p, 5);
  assert.equal(count(p, core.ItemIdentifiers.ICE_GLOVES), 1);
});

test("the Sage's reclaim choice opens Pet Insurance away from Probita", (t) => {
  const { p } = leaguer(t, 4);
  const npc = new core.NPC(SAGE, new core.Location(3223, 3218, 0));
  core.World.getNpcs().add(npc);
  t.after(() => core.World.getNpcs().remove(npc));
  const shown = [];
  const sender = p.getPacketSender(), sendInterface = sender.sendInterface.bind(sender);
  sender.sendInterface = (id, ...rest) => { shown.push(id); return sendInterface(id, ...rest); };
  PM.emitNpcInteraction({ player: p, npc, npcId: SAGE, action: "Talk-to", clickType: 1, handled: false });
  assert.equal(p.getDialogueManager().getCurrent().getOptions()[2], "Can I reclaim a pet?");
  choose(p, 3);
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  assert.ok(shown.length > 0, "an interface opened");
});

test("the Demonic Pacts tutor's Check-pets opens Pet Insurance", (t) => {
  const { p } = leaguer(t, 6);
  const npcId = core.CacheDefinitions.getNpcId("league_6_tutor");
  const npc = new core.NPC(npcId, new core.Location(3223, 3218, 0));
  core.World.getNpcs().add(npc);
  t.after(() => core.World.getNpcs().remove(npc));
  const definition = npc.getDefinition();
  const shown = [];
  const sender = p.getPacketSender(), sendInterface = sender.sendInterface.bind(sender);
  sender.sendInterface = (id, ...rest) => { shown.push(id); return sendInterface(id, ...rest); };
  const event = { player: p, npc, npcId, definition, action: "Check-pets", clickType: definition.getActions().indexOf("Check-pets") + 1, handled: false };
  PM.emitNpcInteraction(event);
  assert.equal(event.handled, true);
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  assert.ok(shown.length > 0, "an interface opened");
});
