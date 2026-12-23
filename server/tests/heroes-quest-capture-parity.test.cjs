// Run after `yarn build`: node --test tests/heroes-quest-capture-parity.test.cjs
// Heroes' Quest against the user's revision 243.1 captures HeroesQuest-PhoenixGangPt1 and HeroesQuest-PhoenixGangPt2
// ("Pt1"/"Pt2"), and the Wiki's walkthrough for the uncaptured Black Arm route. Real engine, every plugin loaded:
// real conversations through PluginManager.emitNpcInteraction and the dialogue manager, the real door:toggle /
// door:open requests the Doors plugin sends, the real item-on-item and NPC death hooks.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");

const GANG = "shield-of-arrav.gang", PHOENIX = 1, BLACK_ARM = 2;
let core, items, next = 9620;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  items = core.ItemIdentifiers;
  ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(2780, 3190);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const quest = () => require("../plugins/quests/QuestRuntime").getRegisteredQuests().find((q) => q.key === "heroes_quest");
const stage = (p) => quest().getStage(p);
const norm = (text) => String(text).toLowerCase().replace(/\s+/g, " ").trim();
const pendingOptions = (p) => MultiChatboxPrompt.getPending(p)?.options ?? null;
const choose = (p, index) => MultiChatboxPrompt.handleInterfaceActionClick({
  player: p, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, childId: 1, slot: index + 1, action: index + 1, handled: false,
});
const count = (p, id) => p.getInventory().getAmount(id);

function player(t, gang, stageValue, at = [3000, 3000]) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("hq" + p.getIndex()); p.setRegistered(true); p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(at[0], at[1], 0)); p.needsPlacement = false;
  t.after(() => { p.closeInterruptibleInterfaces(); core.TaskManager.cancelTasks(p); p.setRegistered(false); });
  if (gang) p.setAttribute(GANG, gang);
  quest().setStage(p, stageValue);
  p.messages = [];
  t.mock.method(p.getPacketSender(), "sendMessage", (message) => { p.messages.push(String(message)); return p.getPacketSender(); });
  return p;
}

/** One entry per chatbox step: its kind (the dialogue's class), text, item (for item boxes) and the stage while it shows. */
function readSteps(p, picks = []) {
  const dm = p.getDialogueManager();
  const steps = [];
  for (let i = 0; i < 120; i++) {
    const options = pendingOptions(p);
    if (options) {
      const index = picks.map(norm).reduce((found, want) => (found >= 0 ? found : options.map(norm).findIndex((o) => o.includes(want))), -1);
      steps.push({ kind: "menu", text: options.join("|"), stage: stage(p) });
      if (index < 0) break;
      choose(p, index);
      continue;
    }
    if (!dm.isActive()) break;
    const current = dm.getCurrent();
    steps.push({ kind: current?.constructor?.name, text: String(current?.getText?.() ?? ""), item: current?.itemId, stage: stage(p) });
    dm.advance();
  }
  dm.reset(); p.closeInterruptibleInterfaces();
  return steps;
}

function talk(t, p, npcName, picks = []) {
  const npcId = core.NpcIdentifiers[npcName];
  const npc = core.NPC.create(npcId, new core.Location(p.getLocation().getX(), p.getLocation().getY() + 1, 0));
  assert.equal(core.World.getNpcs().add(npc), true);
  t.after(() => core.World.getNpcs().remove(npc));
  assert.equal(PM.emitNpcInteraction({ player: p, npc, npcId, action: "Talk-to", clickType: 1, handled: false }), true, `${npcName} talks`);
  return readSteps(p, picks);
}

const find = (steps, words) => steps.find((step) => step.text.includes(words));

test("Straven (Pt1 tick 778): stage 2 lands once the player continues past his last line", (t) => {
  const p = player(t, PHOENIX, 1);
  const steps = talk(t, p, "STRAVEN");
  assert.equal(find(steps, "Use the secret word 'gherkin'").stage, 1, "still stage 1 while he speaks");
  assert.equal(stage(p), 2);
  const again = talk(t, p, "STRAVEN");
  assert.ok(find(again, "You told me you wanted to get a Master thief's armband!"), "stage 2: his \"again\" lines");
  assert.equal(stage(p), 2);
});

test("Alfonse (Pt1 tick 1153): stage 3 lands with the \"Alfonse winks at you.\" statement box", (t) => {
  const p = player(t, PHOENIX, 2);
  const steps = talk(t, p, "ALFONSE_THE_WAITER", ["Do you sell Gherkins?"]);
  assert.equal(find(steps, "Hmmmm Gherkins eh?").stage, 2);
  const wink = find(steps, "Alfonse winks at you.");
  assert.equal(wink.kind, "StatementDialogue", JSON.stringify(steps));
  assert.equal(wink.stage, 3);
  assert.equal(p.messages.includes("Alfonse winks at you."), false, "a box, not a chat line");
});

test("Charlie (Pt2 tick 108): stage 4 lands with the third line of his candlestick speech; stage 4 replays his menus", (t) => {
  const p = player(t, PHOENIX, 3);
  const steps = talk(t, p, "CHARLIE_THE_COOK", ["I'm looking for a gherkin...", "I want to steal Scarface Pete's candlesticks."]);
  assert.equal(find(steps, "a little assistance.").stage, 3);
  assert.equal(find(steps, "Now, at the other side of Mr Olbors' garden").stage, 4);
  const again = talk(t, p, "CHARLIE_THE_COOK", ["Just exploring..."]);
  assert.ok(find(again, "Hey! What are you doing back here?"), "Pt2 tick 114: the same greeting at stage 4");
});

/** Advances the open chat until the box with these words shows. */
function advanceTo(p, words) {
  const dm = p.getDialogueManager();
  for (let i = 0; i < 40 && dm.isActive(); i++) {
    if (String(dm.getCurrent()?.getText?.() ?? "").includes(words)) return;
    dm.advance();
  }
  assert.fail(`no "${words}" box`);
}

function openTalk(t, p, npcName) {
  const npcId = core.NpcIdentifiers[npcName];
  const npc = core.NPC.create(npcId, new core.Location(p.getLocation().getX(), p.getLocation().getY() + 1, 0));
  assert.equal(core.World.getNpcs().add(npc), true);
  t.after(() => core.World.getNpcs().remove(npc));
  assert.equal(PM.emitNpcInteraction({ player: p, npc, npcId, action: "Talk-to", clickType: 1, handled: false }), true);
}

const handInState = (p) => [stage(p), count(p, items.PETES_CANDLESTICK), count(p, items.THIEVES_ARMBAND)];

test("Straven's hand-in closed on \"You hand Straven the candlestick.\" changes nothing, and can be done again", (t) => {
  const p = player(t, PHOENIX, 5);
  p.getInventory().adds(items.PETES_CANDLESTICK, 1);
  openTalk(t, p, "STRAVEN");
  advanceTo(p, "You hand Straven the candlestick.");
  p.getDialogueManager().reset(); p.closeInterruptibleInterfaces();
  assert.deepEqual(handInState(p), [5, 1, 0]);
  talk(t, p, "STRAVEN");
  assert.deepEqual(handInState(p), [6, 0, 1]);
});

test("a candlestick gone before the armband box pays nothing, for Straven and Katrine", (t) => {
  for (const [gang, at, npcName, armband] of [[PHOENIX, 5, "STRAVEN", "Straven hands you"], [BLACK_ARM, 12, "KATRINE", "Katrine gives you"]]) {
    const p = player(t, gang, at);
    p.getInventory().adds(items.PETES_CANDLESTICK, 1);
    openTalk(t, p, npcName);
    p.getInventory().deleteNumber(items.PETES_CANDLESTICK, 1);
    const steps = readSteps(p);
    assert.ok(steps.length > 1, `${npcName}: the chat ran on`);
    assert.equal(find(steps, armband), undefined, `${npcName}: no armband box`);
    assert.deepEqual(handInState(p), [at, 0, 0], npcName);
  }
});

test("Straven's hand-in (Pt2 tick 469): the armband takes the candlestick's slot, in an item box with stage 6", (t) => {
  const p = player(t, PHOENIX, 5);
  p.getInventory().adds(items.COINS, 5);
  p.getInventory().adds(items.PETES_CANDLESTICK, 1);
  const steps = talk(t, p, "STRAVEN");
  const handed = find(steps, "You hand Straven the candlestick.");
  assert.equal(handed.kind, "StatementDialogue");
  const armband = find(steps, "Straven hands you a Master Thief armband.");
  assert.equal(armband.kind, "ItemStatementDialogue");
  assert.equal(handed.stage, 5);
  assert.deepEqual(handInState(p), [6, 0, 1]);
  assert.equal(p.getInventory().getSlotForItemId(items.THIEVES_ARMBAND), 1, "the candlestick's slot");
});

test("Straven with no armband after the hand-in gives his spare", (t) => {
  const p = player(t, PHOENIX, 6);
  const steps = talk(t, p, "STRAVEN");
  assert.ok(find(steps, "Lucky for you I have a spare."), JSON.stringify(steps));
  assert.equal(count(p, items.THIEVES_ARMBAND), 1);
});

test("Straven before stage 5 with a candlestick: the \"too early\" lines, and nothing changes hands", (t) => {
  const p = player(t, PHOENIX, 4);
  p.getInventory().adds(items.PETES_CANDLESTICK, 1);
  const steps = talk(t, p, "STRAVEN");
  assert.ok(find(steps, "you didn't actually retrieve it yourself"), JSON.stringify(steps));
  assert.deepEqual([stage(p), count(p, items.PETES_CANDLESTICK), count(p, items.THIEVES_ARMBAND)], [4, 1, 0]);
});

test("Katrine's hand-in (Wiki): the candlestick for the armband box, stage 12 to 13", (t) => {
  const p = player(t, BLACK_ARM, 12);
  p.getInventory().adds(items.PETES_CANDLESTICK, 1);
  const steps = talk(t, p, "KATRINE");
  assert.equal(find(steps, "Katrine gives you a master thief armband.").kind, "ItemStatementDialogue");
  assert.deepEqual([stage(p), count(p, items.PETES_CANDLESTICK), count(p, items.THIEVES_ARMBAND)], [13, 0, 1]);
});

test("Katrine replaces a lost armband (Wiki, Thieves' armband), during the quest and after it", (t) => {
  for (const at of [13, 15]) {
    const p = player(t, BLACK_ARM, at);
    const steps = talk(t, p, "KATRINE");
    assert.deepEqual(steps.map((step) => [step.kind, step.text]), [["ItemStatementDialogue", "Katrine gives you a master thief armband."]]);
    assert.deepEqual([stage(p), count(p, items.THIEVES_ARMBAND)], [at, 1]);
    const again = talk(t, p, "KATRINE");
    assert.equal(find(again, "master thief armband"), undefined, "her ordinary talk with the armband carried");
    p.getInventory().deleteNumber(items.THIEVES_ARMBAND, 1);
    p.getBank(0).adds(items.THIEVES_ARMBAND, 1);
    assert.equal(find(talk(t, p, "KATRINE"), "master thief armband"), undefined, "or banked");
    assert.equal(count(p, items.THIEVES_ARMBAND), 0);
  }
});

test("Katrine gives no armband to a player who hasn't earned hers", (t) => {
  for (const [gang, at] of [[BLACK_ARM, 1], [BLACK_ARM, 12], [PHOENIX, 6], [PHOENIX, 15]]) {
    const p = player(t, gang, at);
    const steps = talk(t, p, "KATRINE");
    assert.ok(steps.length && !find(steps, "master thief armband."), `gang ${gang}, stage ${at}`);
    assert.equal(count(p, items.THIEVES_ARMBAND), 0);
  }
});

test("the hand-in (Pt2 tick 1513): the three proofs go, no item comes, the experience is paid once", (t) => {
  const p = player(t, PHOENIX, 6);
  for (const id of [items.FIRE_FEATHER, items.LAVA_EEL, items.THIEVES_ARMBAND]) p.getInventory().adds(id, 1);
  const before = p.getSkillManager().getExperience(core.Skill.ATTACK);
  talk(t, p, "ACHIETTIES");
  assert.equal(stage(p), 15);
  for (const id of [items.FIRE_FEATHER, items.LAVA_EEL, items.THIEVES_ARMBAND]) assert.equal(count(p, id), 0, `item ${id}`);
  assert.equal(p.getInventory().getFreeSlots(), 28, "no reward item");
  assert.equal(p.getSkillManager().getExperience(core.Skill.ATTACK) - before, 3075);
});

test("Achietties after the quest (Pt2): her greeting alone", (t) => {
  const p = player(t, PHOENIX, 15);
  const steps = talk(t, p, "ACHIETTIES");
  assert.deepEqual(steps.map((step) => step.text), ["Greetings. Welcome to the Heroes' Guild."]);
});

test("the journal (Pt1 tick 788): the proofs, then Straven's lines", () => {
  const journal = require("../plugins/quests/quests/Journal.HeroesQuest");
  const got = journal.buildJournal(2, { feather: false, cookedEel: true, armband: false }, false);
  const navy = "<col=000080>", red = "<col=800000>";
  assert.deepEqual(got, [
    `${red}Achietties${navy} will let me into the ${red}Heroes' Guild${navy} if I can get:`,
    `${navy}An ${red}Entranan Firebird Feather${navy} - I should check on ${red}Entrana`,
    "<str>A cooked lava eel - I now have one on me!",
    `${navy}A ${red}Master Thieves Armband${navy} - I worked with the ${red}Phoenix Gang${navy}`,
    `${red}${navy}when I was searching for the ${red}Shield of Arrav${navy}. I should visit`,
    `${red}${navy}their hideout, maybe they can help me.`,
    "<str>I spoke to Straven about the Master Thieves Armband.",
    `${navy}He told me I can get one by stealing ${red}Pete's Candlestick`,
    `${navy}I should use the password he gave me at ${red}Brimhaven`,
  ]);
  const all = journal.buildJournal(6, { feather: true, cookedEel: true, armband: true }, false);
  assert.deepEqual(all.slice(4), [
    `${navy}Now that I have ${red}all required items${navy}, I should go and speak to`,
    `${navy}${red}${red}Achietties${navy} and give them to her.`,
  ], "Pt2 tick 1478: the progress lines give way to the hand-in pair");
});

/** The door:toggle request the Doors plugin sends for a click on a map loc. */
function toggle(p, objectId, x, y) {
  const object = MapObjects.getObjectsAt(new core.Location(x, y, 0), null).find((o) => o.getId() === objectId) ?? null;
  const request = { player: p, object, objectId, definition: ObjectDefinition.forId(objectId), location: { x, y, z: 0 }, clickType: 1, handled: false };
  PM.emitCustomEvent("door:toggle", request);
  return request;
}

test("the kitchen door (Pt2 ticks 77-81): Phoenix from stage 3 walks in; earlier, Alfonse's \"You can't go through there!\"", (t) => {
  const early = player(t, PHOENIX, 2, [2788, 3188]);
  assert.equal(toggle(early, 2628, 2788, 3189).handled, true);
  const steps = readSteps(early);
  assert.ok(find(steps, "Hey! You can't go through there! That's private property!"), JSON.stringify(steps));
  const sent = player(t, PHOENIX, 3, [2788, 3188]);
  assert.equal(toggle(sent, 2628, 2788, 3189).handled, false, "left to the pass-through");
  const leaving = player(t, BLACK_ARM, 1, [2788, 3190]);
  assert.equal(toggle(leaving, 2628, 2788, 3189).handled, false, "the kitchen side always leaves");
});

test("the side door (Pt2): locked from the garden without the key; the solo Phoenix member at stage 4 passes", (t) => {
  const locked = player(t, BLACK_ARM, 11, [2781, 3196]);
  assert.equal(toggle(locked, 2622, 2781, 3197).handled, true);
  const steps = readSteps(locked);
  assert.equal(find(steps, "This door is locked.").kind, "StatementDialogue", JSON.stringify(steps));
  const phoenix = player(t, PHOENIX, 4, [2781, 3196]);
  assert.equal(toggle(phoenix, 2622, 2781, 3197).handled, false);
  const inside = player(t, PHOENIX, 3, [2781, 3197]);
  assert.equal(toggle(inside, 2622, 2781, 3197).handled, false, "Pt2 tick 261: from the side room it opens");
});

test("the treasure room door (Wiki): Grip's keyring opens it; without, a locked box", (t) => {
  const p = player(t, BLACK_ARM, 11, [2763, 3197]);
  assert.equal(toggle(p, 2621, 2764, 3197).handled, true);
  assert.equal(readSteps(p)[0]?.text, "This door is locked.");
  p.getInventory().adds(items.GRIPS_KEYRING, 1);
  assert.equal(toggle(p, 2621, 2764, 3197).handled, false);
});

test("the secret panel (Pt2 ticks 145-148): Push opens it for a Phoenix member from stage 4 only", (t) => {
  const panel = MapObjects.getObjectsAt(new core.Location(2787, 3190, 0), null).find((o) => o.getId() === 2629);
  assert.ok(panel, "the panel is on the map");
  const push = (p) => {
    const event = { player: p, object: panel, objectId: 2629, definition: ObjectDefinition.forId(2629), clickType: 1,
      location: { x: 2787, y: 3190, z: 0 }, sourceLocation: { x: p.getLocation().getX(), y: p.getLocation().getY(), z: 0 }, handled: false };
    PM.emitObjectInteraction(event);
    return event;
  };
  const early = player(t, PHOENIX, 3, [2788, 3190]);
  assert.equal(push(early).handled, true);
  assert.deepEqual(early.messages, ["Nothing interesting happens."]);
  const charlie = player(t, PHOENIX, 4, [2788, 3190]);
  assert.equal(push(charlie).handled, true);
  assert.deepEqual(charlie.messages, [], "no refusal for the player Charlie told");
});

test("Grip's death (Pt2 tick 189): the Phoenix kill writes stage 5 and drops the keyring on his tile; the solo killer gets a candlestick", (t) => {
  const p = player(t, PHOENIX, 4, [2780, 3198]);
  const grip = core.NPC.create(core.NpcIdentifiers.GRIP, new core.Location(2774, 3197, 0));
  PM.emitNpcDeath({ killer: p, npc: grip, npcId: core.NpcIdentifiers.GRIP, location: { x: 2774, y: 3197, z: 0 } });
  assert.equal(stage(p), 5);
  const keyring = core.ItemOnGroundManager.ownedBy(p.getUsername()).find((item) => item.getItem().getId() === items.GRIPS_KEYRING);
  assert.ok(keyring, "the keyring is on the ground");
  t.after(() => core.ItemOnGroundManager.deregister(keyring));
  assert.deepEqual([keyring.getPosition().getX(), keyring.getPosition().getY()], [2774, 3197]);
  assert.equal(count(p, items.GRIPS_KEYRING), 0);
  assert.equal(count(p, items.PETES_CANDLESTICK), 1);
});

test("the treasure chest (Wiki): two candlesticks for a Black Arm deputy, stage 12; nothing with one owned", (t) => {
  const chest = { getId: () => 2633, getLocation: () => new core.Location(2766, 3199, 0) };
  const search = (p) => {
    const event = { player: p, object: chest, objectId: 2633, definition: ObjectDefinition.forId(2633), clickType: 1,
      location: { x: 2766, y: 3199, z: 0 }, handled: false };
    PM.emitObjectInteraction(event);
    return event;
  };
  const p = player(t, BLACK_ARM, 11, [2766, 3198]);
  assert.equal(search(p).handled, true);
  const steps = readSteps(p);
  assert.equal(find(steps, "You find two candlesticks in the chest.").kind, "StatementDialogue", JSON.stringify(steps));
  assert.deepEqual([count(p, items.PETES_CANDLESTICK), stage(p)], [2, 12]);
  search(p);
  assert.equal(count(p, items.PETES_CANDLESTICK), 2, "the chest is empty with candlesticks owned");
  assert.ok(p.messages.includes("You search the chest but find nothing."));
});

test("Grip paces his captured row, in line with the side room (HeroesQuest-PhoenixGangPt2 ticks 0-187)", () => {
  // The capture shows him spawn on 2775,3197 and only step between 2774 and 2775 on that row; the solo Phoenix
  // player fights him from the side room at 2780,3198, which sees no other part of his old range.
  const spawns = require("../data/definitions/npc-spawns.json").filter((s) => s.id === 4919);
  assert.equal(spawns.length, 1);
  assert.deepEqual([spawns[0].x, spawns[0].y, spawns[0].level, spawns[0].wanderRadius], [2775, 3197, 0, 1]);
});
