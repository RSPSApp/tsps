// Run after `yarn build`: node --test tests/heroes-quest-gang-stages.test.cjs
// Heroes' Quest: the gang stages 2-4 and 7-11 were read by every variant selector but written by nothing, so the quest
// stayed at stage 1. Real engine, every plugin loaded, real conversations: each stage moves on the answer (or line) that
// earns it, and Straven / Katrine only for the player's own Shield of Arrav gang.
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
const { Equipment } = require("../dist/game/model/container/impl/Equipment");

const GANG = "shield-of-arrav.gang", PHOENIX = 1, BLACK_ARM = 2;
let core, next = 9420;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const quest = () => require("../plugins/quests/QuestRuntime").getRegisteredQuests().find((q) => q.key === "heroes_quest");
const norm = (text) => String(text).toLowerCase().replace(/\s+/g, " ").trim();
const pendingOptions = (p) => {
  const shown = MultiChatboxPrompt.getPending(p);
  return shown ? shown.options : null;
};
const choose = (p, index) => MultiChatboxPrompt.handleInterfaceActionClick({
  player: p, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, childId: 1, slot: index + 1, action: index + 1, handled: false,
});

function player(t, gang, stage) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("hero" + p.getIndex()); p.setRegistered(true); p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(3000, 3000, 0)); p.needsPlacement = false;
  t.after(() => { p.closeInterruptibleInterfaces(); core.TaskManager.cancelTasks(p); p.setRegistered(false); });
  p.setAttribute(GANG, gang);
  quest().setStage(p, stage);
  return p;
}

/** Talk-to an NPC and read the conversation through: answer each menu with the first of `picks` that it offers (none: close it). */
function talk(p, npcName, picks = [], beforeChoice) {
  const npcId = core.NpcIdentifiers[npcName];
  const npc = core.NPC.create(npcId, new core.Location(3000, 3001, 0));
  assert.equal(core.World.getNpcs().add(npc), true, "Talk-to uses a live registered actor");
  assert.equal(PM.emitNpcInteraction({ player: p, npc, npcId, action: "Talk-to", clickType: 1, handled: false }), true, `${npcName} opens a conversation`);
  const dm = p.getDialogueManager();
  const picked = [];
  for (let i = 0; i < 120; i++) {
    const options = pendingOptions(p);
    if (options) {
      const index = picks.map(norm).reduce((found, want) => (found >= 0 ? found : options.map(norm).findIndex((o) => o.includes(want))), -1);
      if (index < 0) break;
      picked.push(options[index]);
      beforeChoice?.(npc, options[index]);
      choose(p, index);
      continue;
    }
    if (!dm.isActive()) break;
    const current = dm.getCurrent();
    if (typeof current?.getOptions === "function") {
      const shown = current.getOptions().map(norm);
      const index = picks.map(norm).reduce((found, want) => (found >= 0 ? found : shown.findIndex((o) => o.includes(want))), -1);
      if (index < 0) break;
      picked.push(shown[index]);
      beforeChoice?.(npc, shown[index]);
      dm.handleOption(index);
    } else dm.advance();
  }
  dm.reset(); p.closeInterruptibleInterfaces();
  core.World.getNpcs().remove(npc);
  return picked;
}

const stage = (p) => quest().getStage(p);
const wearBlackArmour = (p) => {
  p.getEquipment().set(Equipment.HEAD_SLOT, new core.Item(core.ItemIdentifiers.BLACK_FULL_HELM, 1));
  p.getEquipment().set(Equipment.BODY_SLOT, new core.Item(core.ItemIdentifiers.BLACK_PLATEBODY, 1));
  p.getEquipment().set(Equipment.LEG_SLOT, new core.Item(core.ItemIdentifiers.BLACK_PLATELEGS, 1));
};
const papers = (p) => p.getInventory().getAmount(core.ItemIdentifiers.ID_PAPERS);

test("Straven starts the Phoenix route for a Phoenix member only", (t) => {
  const phoenix = player(t, PHOENIX, 1);
  talk(phoenix, "STRAVEN");
  assert.equal(stage(phoenix), 2);
  const blackArm = player(t, BLACK_ARM, 1);
  talk(blackArm, "STRAVEN");
  assert.equal(stage(blackArm), 1, "a Black Arm member who speaks to Straven first stays on stage 1");
});

test("Alfonse: only asking about gherkins moves 2 to 3", (t) => {
  const p = player(t, PHOENIX, 2);
  for (const pick of ["No thank you.", "Yes please.", "Where do you get your Karambwan from?"]) {
    talk(p, "ALFONSE_THE_WAITER", [pick]);
    assert.equal(stage(p), 2, pick);
  }
  assert.equal(talk(p, "ALFONSE_THE_WAITER", ["Do you sell Gherkins?"]).length, 1);
  assert.equal(stage(p), 3);
});

test("Charlie: only the candlesticks answer moves 3 to 4", (t) => {
  const p = player(t, PHOENIX, 3);
  talk(p, "CHARLIE_THE_COOK", ["Just exploring..."]);
  talk(p, "CHARLIE_THE_COOK", ["I'm looking for a gherkin...", "Sun, sand and the fresh sea air!"]);
  assert.equal(stage(p), 3);
  talk(p, "CHARLIE_THE_COOK", ["I'm looking for a gherkin...", "I want to steal Scarface Pete's candlesticks."]);
  assert.equal(stage(p), 4);
});

test("Katrine: only the master thief question moves 1 to 7, and only for a Black Arm member", (t) => {
  const p = player(t, BLACK_ARM, 1);
  talk(p, "KATRINE", ["Who are all those people in there?"]);
  assert.equal(stage(p), 1);
  talk(p, "KATRINE", ["Is there any way I can get the rank of master thief?"]);
  assert.equal(stage(p), 7);
  const phoenix = player(t, PHOENIX, 1);
  talk(phoenix, "KATRINE", ["Is there any way I can get the rank of master thief?"]);
  assert.equal(stage(phoenix), 1, "a Phoenix member is not put on the Black Arm route");
});

test("Grubor: only the right password moves 7 to 8", (t) => {
  const p = player(t, BLACK_ARM, 7);
  for (const pick of ["Rabbit's foot.", "Lucky horseshoe.", "Black cat."]) {
    talk(p, "GRUBOR", [pick]);
    assert.equal(stage(p), 7, pick);
  }
  talk(p, "GRUBOR", ["Four leaved clover."]);
  assert.equal(stage(p), 8);
});

test("Trobert: volunteering moves 8 to 9 and hands over the Id papers; declining does neither", (t) => {
  const p = player(t, BLACK_ARM, 8);
  talk(p, "TROBERT", ["Pleased to meet you."]);
  talk(p, "TROBERT", ["So can you help me get Scarface Pete's candlesticks?", "Well, good luck then."]);
  assert.equal(stage(p), 8);
  assert.equal(papers(p), 0);
  talk(p, "TROBERT", ["So can you help me get Scarface Pete's candlesticks?", "I volunteer to undertake that mission!"]);
  assert.equal(stage(p), 9);
  assert.equal(papers(p), 1);
  p.getInventory().deleteNumber(core.ItemIdentifiers.ID_PAPERS, 1);
  talk(p, "TROBERT", ["So can you help me get Scarface Pete's candlesticks?", "I volunteer to undertake that mission!"]);
  assert.equal(stage(p), 9);
  assert.equal(papers(p), 1, "a lost set comes from Trobert again");
});

test("Garv: black armour and the papers move 9 to 10", (t) => {
  const p = player(t, BLACK_ARM, 9);
  talk(p, "GARV");
  assert.equal(stage(p), 9, "no armour, no papers");
  wearBlackArmour(p);
  talk(p, "GARV");
  assert.equal(stage(p), 9, "armour but no papers");
  p.getInventory().add(new core.Item(core.ItemIdentifiers.ID_PAPERS, 1));
  talk(p, "GARV");
  assert.equal(stage(p), 10);
});

test("Grip: handing over the papers moves 10 to 11", (t) => {
  const p = player(t, BLACK_ARM, 10);
  talk(p, "GRIP");
  assert.equal(stage(p), 10, "no papers");
  p.getInventory().add(new core.Item(core.ItemIdentifiers.ID_PAPERS, 1));
  talk(p, "GRIP", ["So what do my duties involve?"]);
  assert.equal(stage(p), 11);
  assert.equal(papers(p), 0, "Grip keeps the papers");
});

test("opening a gang conversation and leaving it moves nothing; out-of-order talks change nothing", (t) => {
  for (const [name, gang, from] of [["ALFONSE_THE_WAITER", PHOENIX, 2], ["CHARLIE_THE_COOK", PHOENIX, 3], ["GRUBOR", BLACK_ARM, 7], ["TROBERT", BLACK_ARM, 8], ["GARV", BLACK_ARM, 9], ["GRIP", BLACK_ARM, 10]]) {
    const p = player(t, gang, from);
    talk(p, name);
    assert.equal(stage(p), from, name);
  }
  const early = player(t, PHOENIX, 4);
  talk(early, "STRAVEN");
  assert.equal(stage(early), 4);
  const garvEarly = player(t, BLACK_ARM, 8);
  talk(garvEarly, "GARV");
  assert.equal(stage(garvEarly), 8);
});

test("Trobert hands the papers out again at stage 10 if they were lost after Garv, and Grip then takes them", (t) => {
  const p = player(t, BLACK_ARM, 10);
  assert.equal(papers(p), 0);
  talk(p, "TROBERT", ["So can you help me get Scarface Pete's candlesticks?", "I volunteer to undertake that mission!"]);
  assert.equal(papers(p), 1);
  assert.equal(stage(p), 10);
  talk(p, "GRIP", ["So what do my duties involve?"]);
  assert.equal(stage(p), 11);
  assert.equal(papers(p), 0, "Grip keeps the papers");
  const late = player(t, BLACK_ARM, 11);
  talk(late, "TROBERT", ["So can you help me get Scarface Pete's candlesticks?", "I volunteer to undertake that mission!"]);
  assert.equal(papers(late), 0, "after Grip has them Trobert hands out nothing");
});

test("Trobert with a full bag hands over nothing and the stage stays put", (t) => {
  const volunteer = ["So can you help me get Scarface Pete's candlesticks?", "I volunteer to undertake that mission!"];
  const fill = (p) => { while (p.getInventory().getFreeSlots() > 0) p.getInventory().add(new core.Item(core.ItemIdentifiers.SWORDFISH, 1)); };
  const p = player(t, BLACK_ARM, 8);
  fill(p);
  const lines = [], messages = [];
  const emit = PM.emitCustomEvent;
  PM.emitCustomEvent = function (name, payload) {
    const result = emit.call(this, name, payload);
    if (name === "npc-dialogue:line" && payload?.player === p) lines.push(payload);
    return result;
  };
  t.after(() => { PM.emitCustomEvent = emit; });
  const sendMessage = p.sendMessage.bind(p);
  p.sendMessage = (text, ...rest) => { messages.push(String(text)); return sendMessage(text, ...rest); };
  const papersLine = () => lines.filter((line) => String(line.text).startsWith("Good good. Here's the I.D. papers."));
  talk(p, "TROBERT", volunteer);
  assert.equal(papers(p), 0);
  assert.equal(stage(p), 8, "no papers went in, so 8 stays 8");
  // The recorded generic line (rsprox 241/242), and Trobert's hand-over line is dropped.
  assert.ok(messages.includes("You don't have enough inventory space."), messages.join(" | "));
  assert.deepEqual(papersLine().map((line) => line.skip), [true], "no \"Here's the I.D. papers\" with nothing handed over");
  p.getInventory().deleteNumber(core.ItemIdentifiers.SWORDFISH, 1);
  lines.length = 0;
  talk(p, "TROBERT", volunteer);
  assert.deepEqual(papersLine().map((line) => line.skip), [false], "with room the line plays");
  assert.equal(papers(p), 1);
  assert.equal(stage(p), 9);
  const q = player(t, BLACK_ARM, 10);
  fill(q);
  talk(q, "TROBERT", volunteer);
  assert.equal(papers(q), 0);
  assert.equal(stage(q), 10);
});


test("Grip repeats his duty menu after the papers, without replaying the cupboard scene (7029)", (t) => {
  const p = player(t, BLACK_ARM, 10);
  p.getInventory().add(new core.Item(core.ItemIdentifiers.ID_PAPERS, 1));
  talk(p, "GRIP", ["Well, I'd better sort my new room out."]);
  assert.equal(stage(p), 11);
  assert.equal(papers(p), 0);
  const choices = talk(p, "GRIP", ["So what do my duties involve?", "Anything I can do now?"]);
  assert.equal(choices.length, 2, "ordinary Talk-to returns to Grip's duties, not his drinks cabinet");
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.MISCELLANEOUS_KEY), 1);
  talk(p, "GRIP", ["So what do my duties involve?", "Anything I can do now?"]);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.MISCELLANEOUS_KEY), 1, "the owned-key branch grants no duplicate");
  p.getInventory().deleteNumber(core.ItemIdentifiers.MISCELLANEOUS_KEY, 1);
  talk(p, "GRIP", ["So what do my duties involve?", "Anything I can do now?"]);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.MISCELLANEOUS_KEY), 1, "lost key can be requested again");
  assert.equal(stage(p), 11);
  assert.equal(papers(p), 0, "repeat menu never replays the paper handover");
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.GRIPS_KEYRING), 0, "the miscellaneous key is not the treasure-room keyring");
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.PETES_CANDLESTICK), 0);
});

test("Alfonse remains a waiter after the password while Charlie keeps the next quest step (7029)", (t) => {
  const p = player(t, PHOENIX, 2);
  talk(p, "ALFONSE_THE_WAITER", ["Do you sell Gherkins?"]);
  assert.equal(stage(p), 3);
  assert.equal(talk(p, "ALFONSE_THE_WAITER", ["No thank you."]).length, 1, "repeated Talk-to offers normal restaurant choices, not a trespass refusal");
  assert.equal(stage(p), 3);
  talk(p, "CHARLIE_THE_COOK", ["I'm looking for a gherkin...", "I want to steal Scarface Pete's candlesticks."]);
  assert.equal(stage(p), 4, "the legitimate next contact still progresses normally");
  assert.equal(talk(p, "ALFONSE_THE_WAITER", ["No thank you."]).length, 1);
  assert.equal(stage(p), 4);
});

test("Alfonse's normal repeat menu does not offer a quest password to unrelated players (7029)", (t) => {
  for (const [gang, from] of [[PHOENIX, 0], [BLACK_ARM, 7], [PHOENIX, 15]]) {
    const p = player(t, gang, from);
    assert.equal(talk(p, "ALFONSE_THE_WAITER", ["Do you sell Gherkins?"]).length, 0);
    assert.equal(talk(p, "ALFONSE_THE_WAITER", ["No thank you."]).length, 1);
    assert.equal(stage(p), from);
  }
});

test("explicit cabinet and kitchen refusals remain separate from Talk-to (7029)", (t) => {
  const p = player(t, BLACK_ARM, 11);
  const texts = [];
  const emit = PM.emitCustomEvent;
  PM.emitCustomEvent = function (name, payload) {
    if (name === "npc-dialogue:line" && payload?.player === p) texts.push(String(payload.text));
    return emit.apply(this, arguments);
  };
  t.after(() => { PM.emitCustomEvent = emit; });
  const start = (npcId, page, variant) => {
    const request = { player: p, npcId, variant: { page, variant }, exact: true, handled: false };
    PM.emitCustomEvent("npc-dialogue:start", request);
    assert.equal(request.handled, true);
    for (let i = 0; i < 20 && p.getDialogueManager().isActive(); i++) p.getDialogueManager().advance();
    p.closeInterruptibleInterfaces();
  };
  start(core.NpcIdentifiers.GRIP, "Grip", "when-searching-through-his-drinks-cabinet");
  assert.ok(texts.some(text => text.includes("Stay out of my drinks cabinet!")));
  texts.length = 0;
  start(core.NpcIdentifiers.ALFONSE_THE_WAITER, "Alfonse the waiter", "standard-dialogue-trying-to-enter-the-kitchen");
  assert.ok(texts.some(text => text.includes("That's private property!")));
  assert.equal(stage(p), 11);
});


test("Grip's canonical key receipt refuses a full bag and retries without an entitlement token (7029)", (t) => {
  const p = player(t, BLACK_ARM, 11);
  while (p.getInventory().getFreeSlots() > 0) p.getInventory().add(new core.Item(core.ItemIdentifiers.SWORDFISH, 1));
  const ask = ["So what do my duties involve?", "Anything I can do now?"];
  assert.equal(talk(p, "GRIP", ask).length, 2, "the canonical key option must be reachable before checking delivery");
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.MISCELLANEOUS_KEY), 0);
  assert.equal(stage(p), 11);
  p.getInventory().deleteNumber(core.ItemIdentifiers.SWORDFISH, 1);
  talk(p, "GRIP", ask);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.MISCELLANEOUS_KEY), 1, "one free slot permits the real receive action");
  assert.equal(stage(p), 11);
});


// Supplied canonical-node fixture: this exercises the real transcript action producer, not
// the still-source-blocked duties conversation. Never remove that full-flow regression above.
function canonicalKeyNode(t, p, initial = false) {
  const page = initial ? "Heroes' Quest" : "Grip";
  const variant = initial ? "master-thieves-armband-black-arm-gang-reporting-in" : "standard-dialogue";
  const wanted = initial ? "uVczDc" : "pGJq5N";
  const source = require("../data/definitions/npc-dialogues.json")[page].variants[variant];
  let node;
  const find = (steps) => { for (const step of steps || []) {
    if (step.id === wanted) node = step;
    find(step.steps);
    for (const option of step.options || []) find(option.steps);
  } };
  find(source);
  assert.equal(node?.action, "receive");
  assert.equal(node?.text, "a miscellaneous key");
  const npc = core.NPC.create(core.NpcIdentifiers.GRIP, new core.Location(3000, 3001, 0));
  assert.equal(core.World.getNpcs().add(npc), true);
  t.after(() => core.World.getNpcs().remove(npc));
  const request = { player: p, npc, npcId: core.NpcIdentifiers.GRIP, variant: { page, variant }, exact: true,
    select: () => [node], handled: false };
  PM.emitCustomEvent("npc-dialogue:start", request);
  assert.equal(request.handled, true);
  p.closeInterruptibleInterfaces();
}

test("canonical-node key receipt handles initial and repeat source actions without permanent ownership (7029)", (t) => {
  const p = player(t, BLACK_ARM, 11), key = core.ItemIdentifiers.MISCELLANEOUS_KEY;
  canonicalKeyNode(t, p, true);
  assert.equal(p.getInventory().getAmount(key), 1, "initial canonical receive action grants exactly one key");
  canonicalKeyNode(t, p);
  assert.equal(p.getInventory().getAmount(key), 1, "replaying the repeat action with a held key grants nothing");
  p.getInventory().deleteNumber(key, 1);
  canonicalKeyNode(t, p);
  assert.equal(p.getInventory().getAmount(key), 1, "a lost/removed key can be requested again");
  p.getInventory().deleteNumber(key, 1);
  p.getBank(0).adds(key, 1);
  canonicalKeyNode(t, p);
  assert.equal(p.getInventory().getAmount(key), 1, "the canonical condition is inventory-only, not a permanent or bank ownership limit");
  assert.equal(p.getBank(0).getAmount(key), 1);
  assert.equal(stage(p), 11);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.GRIPS_KEYRING), 0);
});

test("canonical-node key receipt preserves a full bag and retries once space is available (7029)", (t) => {
  const p = player(t, BLACK_ARM, 11), key = core.ItemIdentifiers.MISCELLANEOUS_KEY;
  while (p.getInventory().getFreeSlots() > 0) p.getInventory().add(new core.Item(core.ItemIdentifiers.SWORDFISH, 1));
  canonicalKeyNode(t, p);
  assert.equal(p.getInventory().getAmount(key), 0);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.SWORDFISH), 28);
  p.getInventory().deleteNumber(core.ItemIdentifiers.SWORDFISH, 1);
  canonicalKeyNode(t, p);
  assert.equal(p.getInventory().getAmount(key), 1);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.SWORDFISH), 27);
  assert.equal(stage(p), 11);
});

test("canonical-node key receipt does not grant before papers or to the other gang (7029)", (t) => {
  for (const [gang, from] of [[BLACK_ARM, 0], [BLACK_ARM, 10], [PHOENIX, 4], [PHOENIX, 11]]) {
    const p = player(t, gang, from);
    canonicalKeyNode(t, p);
    assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.MISCELLANEOUS_KEY), 0);
    assert.equal(stage(p), from);
  }
});


test("a dying but still registered Grip cannot give a key from an already-open menu (7029)", (t) => {
  const p = player(t, BLACK_ARM, 11);
  let died = false;
  const choices = talk(p, "GRIP", ["So what do my duties involve?", "Anything I can do now?"], (npc, option) => {
    if (norm(option) !== norm("Anything I can do now?")) return;
    // The ordinary NPC HP setter starts NPCDeathTask, but the actor remains registered
    // during the death animation. The already-open real transcript menu can still resume.
    npc.setHitpoints(0);
    assert.equal(npc.isDyingFunction(), true);
    assert.equal(npc.isRegistered(), true);
    died = true;
  });
  assert.equal(choices.length, 2);
  assert.equal(died, true);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.MISCELLANEOUS_KEY), 0);
  assert.equal(stage(p), 11);
});
