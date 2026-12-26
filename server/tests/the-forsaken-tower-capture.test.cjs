// Run after `yarn build`: node --test tests/the-forsaken-tower-capture.test.cjs
//
// The Forsaken Tower against two whole live runs (the user's rsprox captures, local 1002135 ticks
// 26650-29913 and 1002193 ticks 315-3065, revision 242; docs/quests/the-forsaken-tower/README.md).
// Real Player, PlayerSession and ClientConnection, the real plugins, cache and map: talks, clicks,
// item uses and interface buttons are packets, the locs are clicked with the multiloc parents and
// tiles the client sends, and each tick runs as World.process does. Ticks in the names are 1002135's.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const JsonPersistence = require("../plugins/persistence/JsonPlayerPersistence.plugin");

const KEY = "the_forsaken_tower";
const VB = { STAGE: 7796, ELECTRICITY: 7797, FURNACE: 7798, REFINERY: 7799, ALTAR: 7800, REWARD: 7801, SHUFFLE: 7803,
  FOUND_HAMMER: 7804, FOUND_CRANK: 7805, FOUND_JUGS: 7806, PYLON_SETUP: 7807, FOUND_NOTES: 7808, FLUID_SETUP: 7809, HIDDEN_NOTE: 7810,
  GRID: 7811, PYLON_1: 7847, PYLON_2: 7848, PYLON_3: 7849 };
const NPC = { VULCANA: 11145, UNKAR: 11146, JORRA: 11147, UNDOR: 8626, IGNISIA: 7374 };
const LOC = { DOOR: [33491, [1382, 3817]], CASE: [34588, [1381, 3820]], DOWN: [33483, [1382, 3825]], UP: [33484, [1382, 10229]],
  CRATE: [33498, [1387, 10228]], GENERATOR: [34589, [1381, 10218]], GRID: [34590, [1381, 10224]], JUGS: [33514, [1378, 3826]],
  TINDERBOX: [33515, null], DISPENSER: [34593, [1377, 3828]], CONTAINER: [34594, [1383, 3829]], FURNACE: [34591, [1384, 3828]],
  STAIRS: [33549, [1386, 3824]], STAIRS_TOP: [33551, [1386, 3824]], WEST_STAIRS: [33550, [1377, 3824]],
  WEST_STAIRS_TOP: [33552, [1377, 3824]], NOTES: [33522, [1387, 3820]], TABLE: [34596, [1381, 3826]],
  REFINERY: [34595, [1381, 3819]], LADDER_UP: [33486, [1382, 3827]], LADDER_DOWN: [33485, [1382, 3827]],
  PYLONS: [[34598, [1380, 3824]], [34599, [1382, 3824]], [34600, [1384, 3824]]] };
// Where the recording stood for each click (the tile it walked to).
const TILE = { VULCANA: [1483, 3746, 0], UNDOR: [1627, 3943, 0], IGNISIA: [1631, 3947, 0], OUTSIDE: [1382, 3816, 0], CASE: [1382, 3819, 0],
  LADDER: [1382, 3824, 0], CRATE: [1387, 10227, 0], GENERATOR: [1383, 10221, 0], GRID: [1383, 10223, 0], JUGS: [1378, 3827, 0],
  DISPENSER: [1377, 3827, 0], CONTAINER: [1383, 3828, 0], FURNACE: [1385, 3827, 0], STAIRS: [1385, 3824, 0], STAIRS_TOP: [1386, 3826, 1],
  NOTES: [1386, 3820, 1], TABLE: [1383, 3825, 1], REFINERY: [1383, 3820, 1], LADDER_1: [1382, 3828, 1], LADDER_2: [1382, 3826, 2],
  PYLON: [[1380, 3825, 2], [1382, 3825, 2], [1384, 3825, 2]] };
/** lovaquest_locks, the panel beneath the display case. */
const LOCKS = 623;
/** The completion scroll. */
const SCROLL = 153;
const SOUND = { PICK: 2581, PICK2: 2582, PUT_DOWN: 2739, FOUND_GEM: 2655, LIQUID: 2401, TAP_FILL: 2609, FIRE_LIT: 2596 };
const GRID_SOLUTION = [0, 0, 1, 0, -1, 1, 3, 0, -1, 3, 0, 1, 0, 3, -1, 3, 3, 1, 1, -1, 2, 0, 2, 2, 2, 3, 2, 0, 0, 1, 3, -1, -1, 0, 1, 2];

let I;
let codec;
before(async () => {
  h.key = KEY;
  await h.setup([[1483, 3747], [1626, 3943], [1382, 3817], [1382, 10228]]);
  I = h.core.ItemIdentifiers;
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
  JsonPersistence.register({
    getSkillManager: () => require("../dist/game/content/skill/SkillManager").SkillManager,
    setPlayerPersistence: (backend) => { codec = backend; }, log() {},
  });
  h.PM.createApi("ForsakenTowerTest").onCustomEvent("diary:task", (event) => { for (const list of diaryTasks) list.push(event.task); });
});
after(() => h.teardown());
/** Lists collecting the diary tasks completed while a test runs. */
const diaryTasks = [];

const quest = () => h.quest(KEY);
const stage = (f) => quest().getStage(f.player);
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const count = (f, id) => f.player.getInventory().getAmount(id);
const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
const clear = (f) => { f.calls.length = 0; f.messages.length = 0; f.animations.length = 0; };
const sounds = (f) => f.calls.filter((c) => c.name === "sendSoundEffect").map((c) => c.args[0]);
/** Damage queued on the player's hit queue, recorded as it is added. */
const pendingHits = (f) => f.hits.map((hit) => hit.getDamage());
/** The grid's tile events as a client needs them to send a tile's ops: 624:2, slots 0-35, OP1 | OP2 (t27466). */
const gridEvents = (f) => f.calls.filter((c) => c.name === "sendInterfaceFlagsRange" && c.args[0] === ((624 << 16) | 2))
  .map((c) => c.args.slice(1, 4));
const expressions = (f) => f.calls.filter((c) => c.name === "sendInterfaceAnimation").map((c) => c.args[1]);
const heads = (f) => f.calls.filter((c) => c.name === "sendNpcHeadOnInterface").map((c) => c.args[0]);
const ITEM = () => ({ HAMMER: 22761, CRANK: 22762, LARGE: 22763, SMALL: 22764, DISK: [null, 22768, 22767, 22766, 22765],
  FLUID: [null, 22769, 22770, 22771, 22772, 22773], NOTES: 22774, TINDERBOX: I.TINDERBOX, PAGE: 21768 });

function actor(t, { tile = TILE.VULCANA, stage: value = 0, items = [], attributes = {}, done = ["client_of_kourend"] } = {}) {
  const f = h.actor(t, { at: tile, stage: value, done, attributes });
  const sender = f.player.getPacketSender();
  const animation = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (...args) => { f.calls.push({ tick: f.tick, name: "sendInterfaceAnimation", args }); return animation(...args); };
  const flags = sender.sendInterfaceFlagsRange.bind(sender);
  sender.sendInterfaceFlagsRange = (...args) => { f.calls.push({ tick: f.tick, name: "sendInterfaceFlagsRange", args }); return flags(...args); };
  f.hits = [];
  const queue = f.player.getCombat().getHitQueue();
  const add = queue.addPendingDamage.bind(queue);
  queue.addPendingDamage = (hits) => { f.hits.push(...hits); return add(hits); };
  for (const [id, amount] of items) f.player.getInventory().add(new h.core.Item(id, amount ?? 1), false);
  clear(f);
  return f;
}

/** A player part way through: the stage and the varbits given, saved as the plugin saves them. */
function midway(t, value, vars = {}, options = {}) {
  const f = actor(t, { ...options, stage: value });
  for (const [id, v] of Object.entries(vars)) setVar(f, Number(id), v);
  clear(f);
  return f;
}

/** Writes a lovaquest varbit into its saved word, as the plugin's own set does. */
function setVar(f, id, value) {
  const def = h.core.CacheDefinitions.getVarbit(id);
  const key = `forsaken-tower:varp-${def.baseVar}`;
  const width = def.endBit - def.startBit + 1;
  const mask = (((2 ** width) - 1) * 2 ** def.startBit) >>> 0;
  const word = Number(f.player.getAttribute(key)) | 0;
  f.player.setAttribute(key, ((word & ~mask) | ((value * 2 ** def.startBit) & mask)) | 0);
  f.player.getPacketSender().sendVarbit(id, value);
}

function spawn(f, id, tile) {
  return h.spawn(f, id, tile);
}

const place = (f, tile) => { f.player.moveTo(new h.core.Location(...tile)); h.tick(f); };

async function cont(f) {
  const group = f.player.getPacketSender().getChatboxGroupId();
  const child = [231, 217].includes(group) ? 5 : group === 229 ? 4 : group === 11 ? 4 : 0;
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | child, childIndex: -1 }]);
  h.tick(f);
}

/** Plays it out: continues every box and line, answers each menu with the next pick; "who: text" lines. */
async function play(f, start, picks = []) {
  const from = f.said.length;
  const queue = [...picks];
  await start?.();
  for (let idle = 0, i = 0; i < 400 && idle < 6; i++) {
    const line = h.shown(f);
    if (!line || line.who === "ActionDialogue") { idle++; h.tick(f); continue; }
    idle = 0;
    if (line.who === "menu") {
      if (!queue.length) break;
      await h.choose(f, queue.shift());
      continue;
    }
    await cont(f);
  }
  return f.said.slice(from).map((s) => (s.who === "menu" ? `MENU[${s.title ?? ""}]: ${s.text}` : `${s.who}: ${s.text}`));
}

async function click(f, [id, [x, y]], clickType = 1) {
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  await f.connection.dispatch([{ type: "object_option", id, x, y, clickType }]);
  f.connection.processTurnPackets();
  for (let i = 0; i < 12 && !h.shown(f); i++) h.tick(f);
}

async function useOnLoc(f, [objectId, [x, y]], itemId) {
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  await f.connection.dispatch([{ type: "item_on_object", itemId, slot: slotOf(f, itemId), widgetId: 149 << 16, objectId, x, y }]);
  for (let i = 0; i < 12 && !h.shown(f); i++) h.tick(f);
}

async function useItems(f, a, b) {
  await f.connection.dispatch([{ type: "inventory_use_on", slot: slotOf(f, a), itemId: a, target: { kind: "inventory", slot: slotOf(f, b), id: b } }]);
  f.connection.processTurnPackets();
  h.tick(f);
}

async function itemOption(f, itemId, option) {
  await f.connection.dispatch([{ type: "inventory_action", slot: slotOf(f, itemId), itemId, widgetId: 149 << 16, option }]);
  f.connection.processTurnPackets();
  h.tick(f);
}

async function useOnNpc(f, npc, itemId) {
  await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot: slotOf(f, itemId), widgetId: 149 << 16 });
  for (let i = 0; i < 12 && !h.shown(f); i++) h.tick(f);
}

/** A tile's Rotate-right (op 1) or Rotate-left (op 2) on the grid interface (lovaquest_electricity:grid). */
async function rotate(f, index, op = 1) {
  await f.connection.dispatch([{ type: "widget_action", widgetId: (624 << 16) | 2, groupId: 624, childId: 2, buttonNum: op, opId: op, slot: index }]);
  f.connection.processTurnPackets();
  h.tick(f);
}

const tile = (f, index) => varbit(f, VB.GRID + index);
const right = (index, value) => (GRID_SOLUTION[index] === -1 ? value % 2 === 0 : value === GRID_SOLUTION[index]);

// --- The start ----------------------------------------------------------------------------------

test("t26657-26800: the start is live's 'Start The Forsaken Tower quest?' Yes./No.; stage 1 with 'Ah yes...', 2 with 'Could you go to him...', the spawned heads", async (t) => {
  const f = actor(t);
  const vulcana = spawn(f, NPC.VULCANA, [1483, 3749, 0]);
  const lines = await play(f, () => h.talk(f, vulcana), ["Yes.", "I'll get going."]);
  assert.deepEqual(lines.slice(0, 7), [
    "Councillor Unkar: ...and he says that it's of the greatest urgency.",
    "Lady Vulcana Lovakengj: Greatest urgency? I don't like urgency. This is quite simply not on.",
    "PLAYER: Hiya!",
    "Lady Vulcana Lovakengj: Who is this human, Councillor Unkar? What are they doing here?",
    `Councillor Unkar: This is ${f.player.getDisplayName()}. They've been helping out in Lovakengj recently.`,
    "Lady Vulcana Lovakengj: Well I've never heard of them. What do they want?",
    "Councillor Unkar: What do you want human?",
  ]);
  assert.equal(lines[7], "MENU[Start The Forsaken Tower quest?]: Yes.|No.");
  assert.equal(lines[8], "PLAYER: I'm looking for a quest.");
  assert.ok(lines.includes("Jorra: Yes Lady Lovakengj."));
  assert.equal(lines.at(-2), "MENU[Select an option]: Who are you?|What are the Doors of Dinh?|I'll get going.");
  assert.equal(lines.at(-1), "PLAYER: I'll get going.");
  assert.equal(stage(f), 2);
  const stages = f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === VB.STAGE).map((c) => c.args[1]);
  assert.deepEqual(stages, [1, 2]);
  assert.ok(f.messages.some((m) => /You've started a new quest: .*The Forsaken Tower/.test(m.text)));
  assert.equal(varbit(f, VB.PYLON_1), 15, "the four disks on the west pylon at the start");
  assert.equal(varbit(f, VB.PYLON_SETUP), 1);
  assert.equal(varbit(f, VB.FLUID_SETUP), 1);
  const shown = new Set(heads(f));
  for (const id of [NPC.VULCANA, NPC.UNKAR, NPC.JORRA]) assert.ok(shown.has(id), `head ${id} (if_setnpchead)`);
  assert.ok(!shown.has(11035) && !shown.has(11036), "not the _vis variants");
  assert.deepEqual(expressions(f).slice(0, 5), [588, 555, 567, 555, 589], "chatneu1, chatquiz2, chathap1, chatquiz2, chatneu2 (if_setanim)");
});

test("no requirements: Unkar doesn't know them and they are sent away; 'No.' plays 'Nothing.'", async (t) => {
  const f = actor(t, { done: [] });
  const vulcana = spawn(f, NPC.VULCANA, [1483, 3749, 0]);
  let lines = await play(f, () => h.talk(f, vulcana));
  assert.deepEqual(lines.slice(-3), [
    "Councillor Unkar: I'm afraid I don't know.",
    "Lady Vulcana Lovakengj: Oh. Could you make them go away?",
    "Councillor Unkar: Sorry human. We're currently engaging in important official business. You'll need to come back another time.",
  ]);
  assert.equal(stage(f), 0);
  const g = actor(t);
  const lady = spawn(g, NPC.VULCANA, [1483, 3749, 0]);
  lines = await play(g, () => h.talk(g, lady), ["No."]);
  assert.equal(lines[8], "PLAYER: Nothing.");
  assert.equal(lines.at(-1), "Councillor Unkar: Sorry human. We're currently engaging in important official business. If you don't have anything of importance to say, you'll need to come back another time.");
  assert.equal(stage(g), 0);
});

// --- Undor and Ignisia ---------------------------------------------------------------------------

test("Undor sends them to Ignisia first; her first talk; then his briefing and stage 3 with 'The Forsaken Tower, as it's now known...' (t27273)", async (t) => {
  const f = actor(t, { tile: TILE.UNDOR, stage: 2 });
  const undor = spawn(f, NPC.UNDOR, [1626, 3943, 0]);
  let lines = await play(f, () => h.talk(f, undor));
  assert.equal(lines.at(-1), "Undor: I just need to finish this little job. I'll be with you in a minute. While you're waiting, why not talk to that fiery lass? She'll fill you in on the situation here.");
  assert.ok(lines.includes("Undor: Well hello there, laddie."), "[laddie/lassie] filled");

  place(f, TILE.IGNISIA);
  const ignisia = spawn(f, NPC.IGNISIA, [1634, 3948, 0]);
  lines = await play(f, () => h.talk(f, ignisia), ["That's all thanks."]);
  assert.equal(lines[0], "Ignisia: Welcome, brother.");
  assert.equal(lines[1], "PLAYER: Er... Are we related?");

  place(f, TILE.UNDOR);
  clear(f);
  lines = await play(f, () => h.talk(f, undor), ["I've been sent to help you."]);
  assert.equal(lines[1], "MENU[Select an option]: Tell me about the Wintertodt.|Tell me about the Doors of Dinh.|Tell me about yourself.|I've been sent to help you.|Goodbye.");
  assert.equal(lines.at(-2), "Undor: The Forsaken Tower, as it's now known, can be found west of Lovakengj.");
  assert.equal(lines.at(-1), "PLAYER: Great, I'll be back once I've found that hammer.");
  assert.equal(stage(f), 3);
  assert.ok(heads(f).every((id) => id === NPC.UNDOR), "Undor's head is the spawned 8626 (if_setnpchead)");
});

// rsprox.com 7880cf747f0049b1a5e6c89c08dac5d5: the talk 307-374, its menu 377.
test("Ignisia's first menu leaves out 'What can I do to help?', which she has just answered, and closes with 'That's all thanks.'", async (t) => {
  const first = "MENU[Select an option]: Tell me about the Wintertodt.|Tell me about the Pyromancers.|Tell me about yourself.|That's all thanks.";
  const f = actor(t, { tile: TILE.IGNISIA, stage: 2 });
  f.player.getSkillManager().setMaxLevels(h.core.Skill.FIREMAKING, 50);
  const ignisia = spawn(f, NPC.IGNISIA, [1634, 3948, 0]);
  const lines = await play(f, () => h.talk(f, ignisia), ["Tell me about the Wintertodt.", "That's all thanks."]);
  const menus = lines.filter((line) => line.startsWith("MENU"));
  assert.equal(menus[0], first);
  assert.ok(menus.length === 2 && !menus[1].includes("What can I do to help?") && menus[1].endsWith("|That's all thanks."), menus[1]);
  assert.deepEqual(lines.slice(-2), ["PLAYER: That's all thanks.", "Ignisia: May the sacred flame guide you, brother."]);
});

// rsprox.net 727 ticks 2856-4087 (revision 233, a normal world).
test("Ignisia's later talk goes on to the whole menu, which leaves out only the topic just heard", async (t) => {
  const f = actor(t, { tile: TILE.IGNISIA, stage: 11, attributes: { "forsaken-tower:talked-to-ignisia": 1 } });
  const ignisia = spawn(f, NPC.IGNISIA, [1634, 3948, 0]);
  const lines = await play(f, () => h.talk(f, ignisia), ["Tell me about the Wintertodt.", "What can I do to help?", "I'm fine thanks."]);
  assert.deepEqual(lines.slice(0, 2), ["Ignisia: Welcome back, brother. How may I be of assistance?",
    "MENU[Select an option]: Tell me about the Wintertodt.|Tell me about the Pyromancers.|Tell me about yourself.|What can I do to help?|I'm fine thanks."]);
  assert.deepEqual(lines.filter((line) => line.startsWith("MENU")).slice(1), [
    "MENU[Select an option]: Tell me about the Pyromancers.|Tell me about yourself.|What can I do to help?|I'm fine thanks.",
    "MENU[Select an option]: Tell me about the Wintertodt.|Tell me about the Pyromancers.|Tell me about yourself.|I'm fine thanks."]);
  assert.deepEqual(lines.slice(-2), ["PLAYER: I'm fine thanks.", "Ignisia: May the sacred flame guide you, brother."]);
});

test("Undor's briefing as live words it (t26980-27280): 'Hello there, laddie.', the commas, 'So the Doors aren't failing?'", async (t) => {
  const f = actor(t, { tile: TILE.UNDOR, stage: 2, attributes: { "forsaken-tower:talked-to-ignisia": 1 } });
  const undor = spawn(f, NPC.UNDOR, [1626, 3943, 0]);
  const lines = await play(f, () => h.talk(f, undor), ["I've been sent to help you."]);
  assert.equal(lines[0], "Undor: Hello there, laddie.");
  for (const line of [
    "Undor: Have you now, laddie? I was wondering when they'd send someone.",
    "PLAYER: So the Doors aren't failing?",
    "Undor: You're right with that one, laddie. Someone or something has made a small hole in the Doors.",
    "Undor: Repair the damage of course, laddie. Now I should be able to fix the issue no problem. The only thing I'm missing is the right tools. That's where you come in.",
  ]) assert.ok(lines.includes(line), line);
  assert.deepEqual(expressions(f).slice(0, 3), [588, 567, 555], "chatneu1, chathap1, chatquiz2 (if_setanim t26980-26996)");
});

// --- The tower -----------------------------------------------------------------------------------

test("t27381-27393: the door in makes it 4; the sealed display case beside the hammer, foundhammer 1", async (t) => {
  const f = midway(t, 3, {}, { tile: TILE.OUTSIDE });
  await click(f, LOC.DOOR);
  h.ticks(f, 3);
  assert.equal(stage(f), 4);
  assert.equal(f.player.getLocation().getY() >= 3817, true, "walked in");
  h.ticks(f, 2);
  assert.ok(f.messages.some((m) => /You have unlocked a new music track: .*The Forsaken Tower/.test(m.text)), JSON.stringify(f.messages.map((m) => m.text)));
  place(f, TILE.CASE);
  clear(f);
  const lines = await play(f, () => click(f, LOC.CASE));
  assert.deepEqual(lines, ["ItemStatementDialogue: The display case is sealed. It contains an old ornate hammer made of some strange metal. There's a strange panel beneath the display case with some symbols on it."]);
  assert.equal(varbit(f, VB.FOUND_HAMMER), 1);
});

// rsprox.com 7880cf747f0049b1a5e6c89c08dac5d5: the click 675, the box 676, its continue and the panel 682.
test("the sealed case's continue opens the locks panel (623), with the machines' varbits its script reads", async (t) => {
  const f = midway(t, 6, { [VB.ELECTRICITY]: 4, [VB.FURNACE]: 4 }, { tile: TILE.CASE });
  await click(f, LOC.CASE);
  assert.match(h.shown(f)?.text ?? "", /^The display case is sealed\./);
  assert.notEqual(f.player.getInterfaceId(), LOCKS, "not with the box");
  await cont(f);
  assert.equal(f.player.getInterfaceId(), LOCKS);
  assert.equal(h.shown(f), null, "the box closes");
  assert.deepEqual([VB.ELECTRICITY, VB.FURNACE, VB.REFINERY, VB.ALTAR].map((id) => varbit(f, id) ?? 0), [4, 4, 0, 0]);
  await click(f, LOC.CASE);
  assert.notEqual(f.player.getInterfaceId(), LOCKS, "a click on the case closes the panel for the box");
  await cont(f);
  assert.equal(f.player.getInterfaceId(), LOCKS, "and its continue opens it again");
});

test("t27398-27620: the basement ladders land where live does, with their climbs", async (t) => {
  const f = midway(t, 4, {}, { tile: TILE.LADDER });
  await click(f, LOC.DOWN);
  h.ticks(f, 4);
  const at = () => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
  assert.deepEqual(at(), [1382, 10228, 0]);
  assert.ok(f.animations.some((a) => a.id === 827));
  clear(f);
  await click(f, LOC.UP);
  h.ticks(f, 4);
  assert.deepEqual(at(), [1382, 3824, 0]);
  assert.ok(f.animations.some((a) => a.id === 828));
});

test("t27418-27610: the crank, the generator, and the grid: shuffled on the first Yes, rotated by its buttons, aligned -> stage 5", async (t) => {
  const f = midway(t, 4, {}, { tile: TILE.CRATE });
  let lines = await play(f, () => click(f, LOC.CRATE));
  assert.deepEqual(lines, ["ItemStatementDialogue: There is an old generator crank in the crate. You take it."]);
  assert.equal(count(f, ITEM().CRANK), 1);
  assert.equal(varbit(f, VB.FOUND_CRANK), 1);

  place(f, TILE.GENERATOR);
  lines = await play(f, () => click(f, LOC.GENERATOR), ["Start the generator."]);
  assert.deepEqual(lines, [
    "StatementDialogue: It's an old steam generator. There's some fuel already in it but it needs cranking up to start it. However, the crank is missing.",
    "MENU[You have a crank that can start the generator.]: Start the generator.|Leave it alone.",
    "ItemStatementDialogue: You use the crank to start up the generator.",
  ]);
  assert.equal(varbit(f, VB.ELECTRICITY), 2);
  assert.equal(count(f, ITEM().CRANK), 0, "the crank is used up");

  place(f, TILE.GRID);
  clear(f);
  lines = await play(f, () => click(f, LOC.GRID), ["Yes."]);
  assert.deepEqual(lines.slice(0, 2), ["StatementDialogue: It's an old power grid. It's receiving power, but it is not aligned.", "MENU[Align the power grid?]: Yes.|No."]);
  assert.equal(varbit(f, VB.ELECTRICITY), 3);
  assert.equal(varbit(f, VB.SHUFFLE), 1);
  assert.equal(f.player.getInterfaceId(), 624, "lovaquest_electricity open");
  assert.deepEqual(gridEvents(f), [[0, 35, (1 << 1) | (1 << 2)]], "the tiles' OP1/OP2 events with the open");
  const before = tile(f, 0);
  await rotate(f, 0, 1);
  assert.equal(tile(f, 0), (before + 1) % 4, "Rotate-right");
  await rotate(f, 0, 2);
  assert.equal(tile(f, 0), before, "Rotate-left");
  clear(f);
  for (let index = 0; index < 36; index++) {
    for (let turns = 0; turns < 4 && !right(index, tile(f, index)) && varbit(f, VB.ELECTRICITY) === 3; turns++) await rotate(f, index, 1);
  }
  assert.equal(varbit(f, VB.ELECTRICITY), 4);
  assert.equal(stage(f), 5);
  assert.notEqual(f.player.getInterfaceId(), 624, "the grid closes");
  assert.ok(sounds(f).includes(SOUND.FOUND_GEM));
  assert.equal(h.shown(f)?.text, "You successfully align the power grid.");
});

test("the grid shuffles once: closed part way and opened again, the tiles stay as they were", async (t) => {
  const f = midway(t, 4, { [VB.ELECTRICITY]: 2 }, { tile: TILE.GRID });
  await play(f, () => click(f, LOC.GRID), ["Yes."]);
  const first = [...Array(36).keys()].map((i) => tile(f, i));
  f.player.getPacketSender().sendInterfaceRemoval();
  h.tick(f);
  f.calls.length = 0;
  await play(f, () => click(f, LOC.GRID, 1), ["Yes."]);
  assert.equal(f.player.getInterfaceId(), 624);
  assert.deepEqual(gridEvents(f), [[0, 35, (1 << 1) | (1 << 2)]], "sent again on the reopen");
  assert.deepEqual([...Array(36).keys()].map((i) => tile(f, i)), first);
});

test("t27677-27898: the jugs and coolant as live words each step; 4 gallons into the container takes both jugs; the furnace lights four ticks on -> 6", async (t) => {
  const f = midway(t, 5, { [VB.ELECTRICITY]: 4 }, { tile: TILE.JUGS, items: [[ITEM().TINDERBOX]] });
  let lines = await play(f, () => click(f, LOC.JUGS), ["Take both."]);
  assert.deepEqual(lines, ["MENU[There are some coolant jugs in the cupboard.]: Take a 5-gallon jug.|Take an 8-gallon jug.|Take both.|Leave them.",
    "DoubleItemStatementDialogue: You take a 5-gallon jug and an 8-gallon jug from the cupboard."]);
  assert.equal(varbit(f, VB.FOUND_JUGS), 1);
  const { SMALL, LARGE } = ITEM();
  assert.deepEqual(await play(f, () => itemOption(f, SMALL, "Check")), ["ItemStatementDialogue: This 5-gallon jug is empty."]);
  assert.deepEqual(await play(f, () => itemOption(f, LARGE, "Check")), ["ItemStatementDialogue: This 8-gallon jug is empty."]);

  place(f, TILE.DISPENSER);
  const fill = async () => {
    clear(f);
    const out = await play(f, () => useOnLoc(f, LOC.DISPENSER, SMALL), ["Yes."]);
    assert.deepEqual(out, ["MENU[Would you like to fill your 5-gallon jug with coolant?]: Yes.|No.", "ItemStatementDialogue: You fill up your 5-gallon jug."]);
    assert.ok(f.animations.some((a) => a.id === 832) && sounds(f).includes(SOUND.TAP_FILL));
  };
  const pourIn = async (prompt, result) => {
    clear(f);
    const out = await play(f, () => useItems(f, SMALL, LARGE), ["Yes."]);
    assert.deepEqual(out, [`MENU[${prompt}]: Yes.|No.`, `ItemStatementDialogue: ${result}`]);
    assert.ok(sounds(f).includes(SOUND.LIQUID));
  };
  await fill();
  await pourIn("Add 5 gallons of coolant to your 8-gallon jug?", "You add 5 gallons of coolant to your 8-gallon jug. Your 5-gallon jug is left empty.");
  await fill();
  await pourIn("Add 3 gallons of coolant to your 8-gallon jug?", "You add 3 gallons of coolant to your 8-gallon jug. It now contains 8 gallons of coolant. Your 5-gallon jug is left with 2 gallons of coolant.");
  lines = await play(f, () => itemOption(f, LARGE, "Check"), ["Empty the jug."]);
  assert.deepEqual(lines, ["MENU[This 8-gallon jug contains 8 gallons of coolant.]: Empty the jug.|Do nothing.", "ItemStatementDialogue: You empty the 8-gallon jug."]);
  await pourIn("Add 2 gallons of coolant to your 8-gallon jug?", "You add 2 gallons of coolant to your 8-gallon jug. Your 5-gallon jug is left empty.");
  await fill();
  await pourIn("Add 5 gallons of coolant to your 8-gallon jug?", "You add 5 gallons of coolant to your 8-gallon jug. It now contains 7 gallons of coolant. Your 5-gallon jug is left empty.");
  await fill();
  await pourIn("Add 1 gallon of coolant to your 8-gallon jug?", "You add 1 gallon of coolant to your 8-gallon jug. It now contains 8 gallons of coolant. Your 5-gallon jug is left with 4 gallons of coolant.");

  place(f, TILE.CONTAINER);
  clear(f);
  lines = await play(f, () => useOnLoc(f, LOC.CONTAINER, SMALL), ["Yes."]);
  assert.deepEqual(lines, ["MENU[Would you like to add your 5-gallon jug to the container?]: Yes.|No.", "ItemStatementDialogue: You add the required 4 gallons of coolant to the container."]);
  assert.deepEqual(f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === VB.FURNACE).map((c) => c.args[1]), [2, 3]);
  assert.equal(count(f, SMALL) + count(f, LARGE), 0, "both jugs go with it");

  place(f, TILE.FURNACE);
  clear(f);
  await useOnLoc(f, LOC.FURNACE, ITEM().TINDERBOX);
  assert.deepEqual(h.shown(f), { who: "menu", text: "Yes.|No.", title: "Light the furnace?" });
  await h.choose(f, "Yes.");
  const attempt = f.tick;
  assert.ok(f.calls.some((c) => c.name === "sendString" && c.args[0] === "You attempt to light the furnace..."));
  assert.ok(f.calls.some((c) => c.name === "sendString" && c.args[0] === "" && c.args[1] === ((229 << 16) | 4)), "no continue on the attempt");
  assert.ok(f.animations.some((a) => a.id === 733));
  while (varbit(f, VB.FURNACE) !== 4 && f.tick < attempt + 8) h.tick(f);
  assert.equal(f.tick - attempt, 4, "lit four ticks on");
  assert.equal(stage(f), 6);
  assert.ok(sounds(f).includes(SOUND.FIRE_LIT));
  assert.equal(h.shown(f)?.text, "You light the furnace.");
});

// rsprox.com 7880cf747f0049b1a5e6c89c08dac5d5: the click and the question 713, the pick and the box 718.
test("the dispenser's Fill-jug asks which jug and fills the one picked, with no second question", async (t) => {
  const { SMALL, LARGE } = ITEM();
  const f = midway(t, 4, {}, { tile: TILE.DISPENSER, items: [[SMALL], [LARGE]] });
  const question = "MENU[Would you like to fill a jug with coolant?]: 5-gallon jug.|8-gallon jug.|No.";
  assert.deepEqual(await play(f, () => click(f, LOC.DISPENSER), ["5-gallon jug."]), [question, "ItemStatementDialogue: You fill up your 5-gallon jug."]);
  assert.ok(f.animations.some((a) => a.id === 832) && sounds(f).includes(SOUND.TAP_FILL));
  assert.equal(f.player.getAttribute("forsaken-tower:jugs"), 5);
  assert.deepEqual(await play(f, () => click(f, LOC.DISPENSER), ["8-gallon jug."]), [question, "ItemStatementDialogue: You fill up your 8-gallon jug."]);
  assert.equal(f.player.getAttribute("forsaken-tower:jugs"), 5 | (8 << 4));
  f.player.setAttribute("forsaken-tower:jugs", 0);
  assert.deepEqual(await play(f, () => click(f, LOC.DISPENSER), ["No."]), [question]);
  assert.equal(f.player.getAttribute("forsaken-tower:jugs"), 0, "No fills nothing");
  // Gone between the question and the pick: nothing is filled.
  await click(f, LOC.DISPENSER);
  f.player.getInventory().deleteNumber(LARGE, 1);
  f.player.setAttribute("forsaken-tower:jugs", 5);
  await h.choose(f, "8-gallon jug.");
  assert.equal(h.shown(f), null);
  assert.equal(f.player.getAttribute("forsaken-tower:jugs"), 5);
  // Ours: with one jug, the question a jug used on the dispenser asks.
  assert.deepEqual(await play(f, () => click(f, LOC.DISPENSER), ["Yes."]),
    ["MENU[Would you like to fill your 5-gallon jug with coolant?]: Yes.|No.", "ItemStatementDialogue: You fill up your 5-gallon jug."]);
});

test("#6979: the jug cupboard offers its jugs again after one was taken; the tinderbox cupboard gives a tinderbox", async (t) => {
  const f = midway(t, 4, {}, { tile: TILE.JUGS });
  await play(f, () => click(f, LOC.JUGS), ["Take a 5-gallon jug."]);
  assert.equal(count(f, ITEM().SMALL), 1);
  const lines = await play(f, () => click(f, LOC.JUGS), ["Take an 8-gallon jug."]);
  assert.equal(lines[0], "MENU[There are some coolant jugs in the cupboard.]: Take a 5-gallon jug.|Take an 8-gallon jug.|Take both.|Leave them.");
  assert.equal(lines[1], "ItemStatementDialogue: You take an 8-gallon jug from the cupboard.");
  assert.equal(count(f, ITEM().LARGE), 1);
  const cupboard = [33515, nearest(33515, TILE.JUGS)];
  await play(f, () => click(f, cupboard));
  assert.equal(count(f, ITEM().TINDERBOX), 1);
});

test("the wrong amount is refused and the furnace won't light without coolant (ours: no recording)", async (t) => {
  const f = midway(t, 5, {}, { tile: TILE.CONTAINER, items: [[ITEM().SMALL], [ITEM().TINDERBOX]], attributes: { "forsaken-tower:jugs": 5 } });
  const lines = await play(f, () => useOnLoc(f, LOC.CONTAINER, ITEM().SMALL), ["Yes."]);
  assert.equal(lines.at(-1), "ItemStatementDialogue: The container needs exactly 4 gallons of coolant.");
  assert.equal(varbit(f, VB.FURNACE), 2);
  place(f, TILE.FURNACE);
  await useOnLoc(f, LOC.FURNACE, ITEM().TINDERBOX);
  await h.choose(f, "Yes.");
  h.ticks(f, 5);
  assert.equal(varbit(f, VB.FURNACE), 2);
  assert.equal(stage(f), 5);
  const max = f.player.getSkillManager().getMaxLevel(h.core.Skill.HITPOINTS);
  assert.deepEqual(pendingHits(f), [Math.floor(max * 0.4)], "40% of total hitpoints (the Wiki's furnace warning)");
});

test("interruption: a second light during the attempt starts nothing; a logout part way leaves it unlit and it lights after a relog", async (t) => {
  const f = midway(t, 5, { [VB.ELECTRICITY]: 4, [VB.FURNACE]: 3 }, { tile: TILE.FURNACE, items: [[ITEM().TINDERBOX]] });
  await useOnLoc(f, LOC.FURNACE, ITEM().TINDERBOX);
  await h.choose(f, "Yes.");
  await useOnLoc(f, LOC.FURNACE, ITEM().TINDERBOX);
  assert.equal(h.MultiChatboxPrompt.getPending(f.player), null, "no second prompt while it is being lit");
  h.ticks(f, 5);
  assert.equal(varbit(f, VB.FURNACE), 4);
  assert.equal(stage(f), 6);
  assert.ok(!f.said.some((s) => s.text === "The furnace needs coolant before it can be lit."));

  const g = midway(t, 5, { [VB.ELECTRICITY]: 4, [VB.FURNACE]: 3 }, { tile: TILE.FURNACE, items: [[ITEM().TINDERBOX]] });
  g.player.setAttribute("bot-skip-persistence", false);
  await useOnLoc(g, LOC.FURNACE, ITEM().TINDERBOX);
  await h.choose(g, "Yes.");
  h.tick(g);
  const back = reload(t, g);
  back.player.setAttribute("bot-skip-persistence", true);
  h.ticks(back, 6);
  assert.equal(varbit(back, VB.FURNACE), 3, "not lit by the logged-out attempt");
  await useOnLoc(back, LOC.FURNACE, ITEM().TINDERBOX);
  await h.choose(back, "Yes.");
  h.ticks(back, 5);
  assert.equal(varbit(back, VB.FURNACE), 4);
});

test("item loss: a banked hammer, crank or notes is not handed out again; a full pack takes nothing", async (t) => {
  const f = midway(t, 9, {}, { tile: [1383, 3819, 0] });
  const bank = f.player.getBanks?.()?.[0] ?? f.player.getBank?.(0);
  bank.add(new h.core.Item(ITEM().HAMMER, 1), false);
  await play(f, () => click(f, LOC.CASE));
  assert.equal(count(f, ITEM().HAMMER), 0);
  const g = midway(t, 4, {}, { tile: TILE.CRATE });
  (g.player.getBanks?.()?.[0] ?? g.player.getBank?.(0)).add(new h.core.Item(ITEM().CRANK, 1), false);
  await play(g, () => click(g, LOC.CRATE));
  assert.equal(count(g, ITEM().CRANK), 0);
  const full = midway(t, 8, {}, { tile: [1383, 3819, 0], items: [[I.COINS, 1], ...[...Array(27)].map(() => [I.BRONZE_DAGGER])] });
  await click(full, LOC.CASE);
  h.tick(full);
  assert.equal(count(full, ITEM().HAMMER), 0);
  assert.equal(stage(full), 8, "the stage waits for the hammer");
});

test("gating: before the tower (stage 3) the case and machines do nothing of the quest's", async (t) => {
  const f = midway(t, 3, {}, { tile: TILE.CASE });
  await click(f, LOC.CASE);
  h.ticks(f, 2);
  assert.equal(varbit(f, VB.FOUND_HAMMER), 0);
  place(f, TILE.JUGS);
  await click(f, LOC.JUGS);
  h.tick(f);
  assert.equal(h.MultiChatboxPrompt.getPending(f.player), null);
});

test("t27901-27909, 29436-29442: the stairs land where live does", async (t) => {
  const f = midway(t, 6, {}, { tile: TILE.STAIRS });
  await click(f, LOC.STAIRS);
  h.ticks(f, 5);
  const at = () => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
  assert.deepEqual(at(), [1387, 3826, 1]);
  place(f, TILE.STAIRS_TOP);
  await click(f, LOC.STAIRS_TOP);
  h.ticks(f, 5);
  assert.deepEqual(at(), [1386, 3823, 0]);
});

// rsprox.com 7880cf747f0049b1a5e6c89c08dac5d5: up 1088-1090 from (1379, 3825), down 1696-1698 from (1376, 3825).
test("the west stairs land where live does, from every side", async (t) => {
  for (const [stairs, from, to] of [[LOC.WEST_STAIRS, [1379, 3825, 0], [1377, 3826, 1]], [LOC.WEST_STAIRS_TOP, [1376, 3825, 1], [1378, 3823, 0]],
    [LOC.WEST_STAIRS_TOP, [1378, 3827, 1], [1378, 3823, 0]]]) {
    const f = midway(t, 6, {}, { tile: from });
    h.ticks(f, 2);
    const { player } = f;
    const at = () => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];
    await f.connection.dispatch([{ type: "object_option", id: stairs[0], x: stairs[1][0], y: stairs[1][1], clickType: 1 }]);
    f.connection.processTurnPackets();
    let ticks = 0;
    while (at()[2] === from[2] && ticks < 8) { h.tick(f); ticks++; }
    assert.deepEqual(at(), to, `from ${from}`);
  }
});

test("t27930-28020: the notes' riddle names the fluid; the table's menu_new list; cleansing with it takes the notes; activated -> 7", async (t) => {
  const f = midway(t, 6, { [VB.ELECTRICITY]: 4, [VB.FURNACE]: 4 }, { tile: TILE.NOTES });
  let lines = await play(f, () => click(f, LOC.NOTES));
  assert.deepEqual(lines, ["ItemStatementDialogue: There are some old notes in the cupboard. You take them."]);
  assert.equal(varbit(f, VB.FOUND_NOTES), 1);
  clear(f);
  await itemOption(f, ITEM().NOTES, "Read");
  assert.equal(f.player.getInterfaceId(), 291);
  const text = (child) => f.calls.filter((c) => c.name === "sendString" && c.args[1] === ((291 << 16) | child)).map((c) => c.args[0]).at(-1);
  const riddle = [9, 10, 11, 12].map(text);
  const names = ["Cleansing fluid", "Sulphuric acid", "Toadflax blend", "Hydrogen peroxide", "Sodium hydroxide"];
  const m1 = /^(.*) is directly left of (.*)\.$/.exec(riddle[0]);
  const m2 = /^(.*) is next to (.*)\.$/.exec(riddle[1]);
  const m3 = /^(.*) is directly right of (.*)\.$/.exec(riddle[2]);
  const m4 = /^(.*) is opposite (.*)\.$/.exec(riddle[3]);
  assert.ok(m1 && m2 && m3 && m4, JSON.stringify(riddle));
  const order = [m1[1], m1[2], m2[2], m3[2], m3[1]];
  assert.equal(m2[1], order[1]);
  assert.equal(m4[1], order[0]);
  assert.equal(m4[2], order[4]);
  assert.deepEqual([...order].sort(), [...names].sort());
  assert.deepEqual([5, 6, 7, 8, 13, 14, 15, 16].map(text), ["", "", "", "", "", "", "", ""]);
  const position = order.indexOf("Cleansing fluid") + 1;
  f.player.getPacketSender().sendInterfaceRemoval();

  place(f, TILE.TABLE);
  clear(f);
  await click(f, LOC.TABLE);
  assert.equal(f.player.getInterfaceId(), 947);
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (947 << 16) | 9, childIndex: position - 1 }]);
  h.tick(f);
  assert.equal(count(f, ITEM().FLUID[position]), 1, `fluid ${position}`);
  assert.equal(h.shown(f)?.text, "You take the fluid from the table.");
  await cont(f);

  place(f, TILE.REFINERY);
  clear(f);
  lines = await play(f, () => useOnLoc(f, LOC.REFINERY, ITEM().FLUID[position]), ["Yes.", "Yes.", "Yes."]);
  assert.deepEqual(lines, [
    "StatementDialogue: It's an old chemical refinery. It still seems to be in working order.",
    "MENU[Activate the refinery?]: Yes.|No.",
    "StatementDialogue: You attempt to activate the refinery but nothing happens. A warning on the control panel reads 'Foreign objects detected, refinery must be cleansed'.",
    "MENU[Cleanse the refinery?]: Yes.|No.",
    "ItemStatementDialogue: You pour the fluid into the refinery. The warning on the control panel disappears.",
    "MENU[Activate the refinery?]: Yes.|No.",
    "StatementDialogue: You activate the refinery.",
  ]);
  assert.deepEqual(f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === VB.REFINERY).map((c) => c.args[1]), [1, 2, 3, 4]);
  assert.equal(count(f, ITEM().NOTES), 0, "the notes go with the fluid (t28011)");
  assert.equal(count(f, ITEM().FLUID[position]), 0);
  assert.equal(stage(f), 7);
});

test("a wrong fluid is used up and the warning stays (ours: no recording)", async (t) => {
  const f = midway(t, 6, { [VB.REFINERY]: 2 }, { tile: TILE.REFINERY });
  // A known order: the cleansing fluid (name 0) in position 1, the others after it.
  f.player.setAttribute("forsaken-tower:fluids", 1 + (0 + 5 * (1 + 5 * (2 + 5 * (3 + 5 * 4)))));
  f.player.getInventory().add(new h.core.Item(ITEM().FLUID[2], 1), false);
  const lines = await play(f, () => useOnLoc(f, LOC.REFINERY, ITEM().FLUID[2]), ["Yes."]);
  assert.equal(lines.at(-1), "ItemStatementDialogue: You pour the fluid into the refinery, but the warning on the control panel remains.");
  assert.equal(count(f, ITEM().FLUID[2]), 0);
  h.ticks(f, 2);
  const hits = pendingHits(f);
  assert.equal(hits.length, 1, "one hit (the Wiki: up to 40 damage)");
  assert.ok(hits[0] >= 1 && hits[0] <= 40, String(hits[0]));
  assert.ok(f.player.getPoisonDamage() > 0, "poisoned (the Wiki)");
  assert.equal(varbit(f, VB.REFINERY), 2);
});

const MOVES = [[0, 2], [0, 1], [2, 1], [0, 2], [1, 0], [1, 2], [0, 2], [0, 1], [2, 1], [2, 0], [1, 0], [2, 1], [0, 2], [0, 1], [2, 1]];

test("t28104-29393: the ladder up; the pylons' fifteen moves, each disk an item; the last rebalances the altar -> 8, all three 16", async (t) => {
  const f = midway(t, 7, { [VB.ELECTRICITY]: 4, [VB.FURNACE]: 4, [VB.REFINERY]: 4, [VB.PYLON_1]: 15, [VB.PYLON_SETUP]: 1 }, { tile: TILE.LADDER_1 });
  await click(f, LOC.LADDER_UP);
  h.ticks(f, 4);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()], [1382, 3826, 2]);
  let first = true;
  for (const [from, to] of MOVES) {
    place(f, TILE.PYLON[from]);
    clear(f);
    let lines = await play(f, () => click(f, LOC.PYLONS[from]));
    assert.match(lines[0], /^ItemStatementDialogue: You take the level \d energy disk from the pylon\.$/);
    assert.ok(sounds(f).includes(SOUND.PICK2));
    if (first) { assert.equal(varbit(f, VB.ALTAR), 1, "the first take marks the altar"); first = false; }
    place(f, TILE.PYLON[to]);
    clear(f);
    lines = await play(f, () => click(f, LOC.PYLONS[to]));
    assert.match(lines[0], /^ItemStatementDialogue: You add the level \d energy disk to the pylon/);
  }
  assert.deepEqual([VB.PYLON_1, VB.PYLON_2, VB.PYLON_3].map((id) => varbit(f, id)), [16, 16, 16]);
  assert.equal(varbit(f, VB.ALTAR), 2);
  assert.equal(stage(f), 8);
  assert.ok(sounds(f).includes(SOUND.FOUND_GEM));
  assert.ok(f.said.some((s) => s.text === "You add the level 1 energy disk to the pylon, successfully rebalancing the runic altar."));
  for (let level = 1; level <= 4; level++) assert.equal(count(f, ITEM().DISK[level]), 0);
});

test("pylons: a bigger disk on a smaller one is refused, Reset puts them all back on the west pylon", async (t) => {
  const f = midway(t, 7, { [VB.PYLON_1]: 15, [VB.PYLON_SETUP]: 1 }, { tile: TILE.PYLON[0] });
  await play(f, () => click(f, LOC.PYLONS[0]));
  place(f, TILE.PYLON[2]);
  await play(f, () => click(f, LOC.PYLONS[2]));
  place(f, TILE.PYLON[0]);
  await play(f, () => click(f, LOC.PYLONS[0]));
  assert.equal(count(f, ITEM().DISK[2]), 1);
  place(f, TILE.PYLON[2]);
  await play(f, () => click(f, LOC.PYLONS[2]));
  assert.equal(count(f, ITEM().DISK[2]), 1, "still carried");
  assert.equal(varbit(f, VB.PYLON_3), 1);
  await click(f, LOC.PYLONS[2], 2);
  h.tick(f);
  assert.deepEqual([VB.PYLON_1, VB.PYLON_2, VB.PYLON_3].map((id) => varbit(f, id)), [15, 0, 0]);
  assert.equal(count(f, ITEM().DISK[2]), 0);
});

// --- The hammer and the end ----------------------------------------------------------------------

test("t29444-29503: the hammer from the case -> 9, used on Undor -> 10 with his thanks; a lost hammer is in the case again", async (t) => {
  const f = midway(t, 8, {}, { tile: [1383, 3819, 0] });
  let lines = await play(f, () => click(f, LOC.CASE));
  assert.deepEqual(lines, ["ItemStatementDialogue: The display case contains an old ornate hammer made of some strange metal. You take it."]);
  assert.equal(stage(f), 9);
  assert.ok(sounds(f).includes(SOUND.PICK));
  f.player.getInventory().deleteNumber(ITEM().HAMMER, 1);
  await play(f, () => click(f, LOC.CASE));
  assert.equal(count(f, ITEM().HAMMER), 1, "searched again");

  place(f, TILE.UNDOR);
  const undor = spawn(f, NPC.UNDOR, [1626, 3943, 0]);
  clear(f);
  lines = await play(f, () => useOnNpc(f, undor, ITEM().HAMMER));
  assert.deepEqual(lines.slice(0, 3), [
    "ItemStatementDialogue: You give Dinh's Hammer to Undor.",
    "Undor: Look at it! Such a work of art. Dinh never fails to impress. Now that I have this, it shouldn't take me long to fix the Doors.",
    "PLAYER: Does this mean the Wintertodt won't be a threat anymore?",
  ]);
  assert.equal(lines.at(-1), "Undor: Anyway, I'll get to work fixing the Doors. You should head back to Lady Lovakengj and let her know that the problem has been solved.");
  assert.equal(stage(f), 10);
  assert.equal(count(f, ITEM().HAMMER), 0);
});

test("the hammer handed over in talk: 'Let's talk about my quest.', 'Give Dinh's Hammer to Undor?' Yes", async (t) => {
  const f = midway(t, 9, {}, { tile: TILE.UNDOR, items: [[22761]] });
  const undor = spawn(f, NPC.UNDOR, [1626, 3943, 0]);
  const lines = await play(f, () => h.talk(f, undor), ["Let's talk about my quest.", "Yes."]);
  assert.ok(lines.includes("MENU[Give Dinh's Hammer to Undor?]: Yes.|No."));
  assert.ok(lines.includes("DoubleItemStatementDialogue: You give Dinh's Hammer to Undor.") || lines.includes("ItemStatementDialogue: You give Dinh's Hammer to Undor."));
  assert.equal(stage(f), 10);
});

test("the Wiki's branches: Unkar's 'Who are you?' and 'What are the Doors of Dinh?' answer and return; 'No.' to the hand-in keeps the hammer", async (t) => {
  const f = actor(t, { stage: 2 });
  const vulcana = spawn(f, NPC.VULCANA, [1483, 3749, 0]);
  const lines = await play(f, () => h.talk(f, vulcana), ["Who are you?", "What are the Doors of Dinh?", "I'll get going."]);
  assert.equal(lines[0], "Councillor Unkar: Human, we have given you a job to do. What else do you need?");
  assert.ok(lines.includes("Councillor Unkar: I'm Councillor Unkar, one of the members of the Kourend Council. We are responsible for running the entire Kingdom of Great Kourend."));
  assert.ok(lines.some((l) => l.startsWith("Councillor Unkar: They are a great set of doors built by a legendary smith, Dinh")));
  assert.equal(lines.at(-1), "PLAYER: I'll get going.");
  assert.equal(stage(f), 2);
  const g = midway(t, 9, {}, { tile: TILE.UNDOR, items: [[22761]] });
  const undor = spawn(g, NPC.UNDOR, [1626, 3943, 0]);
  const no = await play(g, () => h.talk(g, undor), ["Let's talk about my quest.", "No."]);
  assert.deepEqual(no.slice(-2), ["PLAYER: No.", "Undor: Why are you wasting my time?!"]);
  assert.equal(stage(g), 9);
  assert.equal(count(g, ITEM().HAMMER), 1);
});

test("t29902-29913: the reward on the continue after 'Well here you go...'; the scroll's lines; 'Oh. The human is still here.' once it closes", async (t) => {
  const f = midway(t, 10, {}, { tile: TILE.VULCANA });
  const vulcana = spawn(f, NPC.VULCANA, [1483, 3749, 0]);
  const xp = (skill) => f.player.getSkillManager().getExperience(skill);
  const mining = xp(h.core.Skill.MINING);
  const smithing = xp(h.core.Skill.SMITHING);
  const lines = await play(f, () => h.talk(f, vulcana));
  assert.equal(lines.at(-1), "Lady Vulcana Lovakengj: Well here you go, have this then.");
  assert.equal(stage(f), 11);
  assert.equal(varbit(f, VB.REWARD), 1);
  assert.equal(count(f, I.COINS), 6000);
  assert.equal(count(f, ITEM().PAGE), 1);
  assert.equal(xp(h.core.Skill.MINING) - mining, 500);
  assert.equal(xp(h.core.Skill.SMITHING) - smithing, 500);
  assert.ok(f.messages.some((m) => /Congratulations, you've completed a quest: .*The Forsaken Tower/.test(m.text)));
  h.ticks(f, 2);
  assert.equal(f.player.getInterfaceId(), 153);
  const strings = f.calls.filter((c) => c.name === "sendString" && c.args[1] >>> 16 === 153).map((c) => c.args[0]);
  for (const line of ["1 Quest Point", "Free use of the Lovakengj", "Minecarts", "6,000 Coins", "500 Mining XP", "500 Smithing XP", "A Memoir Page"]) {
    assert.ok(strings.includes(line), line);
  }
  await f.connection.dispatch([{ type: "widget_action", widgetId: (153 << 16) | 16, groupId: 153, childId: 16, buttonNum: 1 }]);
  h.tick(f);
  h.ticks(f, 2);
  assert.equal(h.shown(f)?.text, "Oh. The human is still here.");
});

/** Up to the completion scroll. */
async function finish(t) {
  const f = midway(t, 10, {}, { tile: TILE.VULCANA });
  const vulcana = spawn(f, NPC.VULCANA, [1483, 3749, 0]);
  await play(f, () => h.talk(f, vulcana));
  h.ticks(f, 2);
  assert.equal(f.player.getInterfaceId(), SCROLL);
  clear(f);
  return f;
}

// if_setobject, if_setposition and midi_jingle: 7880cf74 1961, cbed7c4d 2202, f99671c5 3065, 1782b288 29906.
test("the completion scroll shows the hammer at zoom 400 and 78,128 with jingle 154", async (t) => {
  const f = midway(t, 10, {}, { tile: TILE.VULCANA });
  const sender = f.player.getPacketSender();
  const jingles = [], places = [];
  const jingle = sender.sendJingle.bind(sender);
  sender.sendJingle = (id, ...rest) => { jingles.push([id, ...rest]); return jingle(id, ...rest); };
  const position = sender.sendInterfacePosition.bind(sender);
  sender.sendInterfacePosition = (...args) => { places.push(args); return position(...args); };
  const vulcana = spawn(f, NPC.VULCANA, [1483, 3749, 0]);
  await play(f, () => h.talk(f, vulcana));
  h.ticks(f, 2);
  assert.deepEqual(jingles, [[154, 5869]]);
  const model = f.calls.filter((c) => c.name === "sendItemOnInterfaces" && c.args[0] === ((SCROLL << 16) | 5)).map((c) => c.args.slice(1, 3));
  assert.deepEqual(model, [[ITEM().HAMMER, 400]]);
  assert.deepEqual(places, [[(SCROLL << 16) | 5, 78, 128]]);
});

// rsprox.com 7880cf747f0049b1a5e6c89c08dac5d5: the scroll closed and her line 1963, its continue 1965, the menu 1966.
test("'Oh. The human is still here.' goes on as her talk after the quest, without its greeting", async (t) => {
  const f = await finish(t);
  const close = () => f.connection.dispatch([{ type: "widget_action", widgetId: (SCROLL << 16) | 16, groupId: SCROLL, childId: 16, buttonNum: 1 }]);
  const lines = await play(f, close, ["Tell me about Lovakengj.", "Goodbye."]);
  const menu = "MENU[Select an option]: Tell me about yourself.|Tell me about Lovakengj.|Tell me about your plans.|Goodbye.";
  assert.deepEqual(lines.slice(0, 3), ["Lady Vulcana Lovakengj: Oh. The human is still here.", menu, "PLAYER: Tell me about Lovakengj."]);
  assert.ok(heads(f).every((id) => id === NPC.VULCANA));
  assert.equal(expressions(f)[0], 575, "chatcon1 (if_setanim t1963)");
  assert.deepEqual(lines.slice(-3), [menu, "PLAYER: Goodbye.", "Lady Vulcana Lovakengj: Goodbye human."]);
  assert.equal(count(f, I.COINS), 6000, "nothing is given twice");
  assert.equal(stage(f), 11);
});

test("the scroll left another way: a walk plays her line once, a teleport leaves no talk behind, a death opens nothing", async (t) => {
  const walked = await finish(t);
  walked.player.getPacketSender().sendInterfaceRemoval();
  h.tick(walked);
  assert.equal(h.shown(walked)?.text, "Oh. The human is still here.");
  walked.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(walked, 3);
  assert.equal(h.shown(walked), null, "and it does not come back");

  const gone = await finish(t);
  const { TeleportHandler, TeleportType, Location } = h.core;
  TeleportHandler.teleport(gone.player, new Location(3222, 3218, 0), TeleportType.NORMAL, false);
  h.ticks(gone, 8);
  assert.equal(gone.player.getLocation().getX(), 3222);
  assert.equal(h.shown(gone), null, "no talk after a teleport");

  const dead = await finish(t);
  dead.player.setHitpoints(0);
  dead.player.getPacketSender().sendInterfaceRemoval();
  assert.equal(h.shown(dead), null, "no talk for the dead");
});

// The Wiki (Transcript:Lady Vulcana Lovakengj); no public recording loses the page.
test("a lost memoir page is given back by Lady Lovakengj, once, and not when it is banked, on the floor or in the memoirs", async (t) => {
  const { PAGE } = ITEM();
  const meet = (options) => {
    const f = midway(t, 11, {}, { tile: TILE.VULCANA, ...options });
    return [f, spawn(f, NPC.VULCANA, [1483, 3749, 0])];
  };
  const greeting = "Lady Vulcana Lovakengj: Oh look, it's the human. Hello human.";
  const gift = "Lady Vulcana Lovakengj: Apparently you need a reward or something? Here you go.";
  const [f, vulcana] = meet();
  let lines = await play(f, () => h.talk(f, vulcana), ["Tell me about your plans.", "Goodbye."]);
  assert.deepEqual(lines.slice(0, 3), [greeting, gift, "MENU[Select an option]: Tell me about yourself.|Tell me about Lovakengj.|Tell me about your plans.|Goodbye."]);
  assert.equal(count(f, PAGE), 1);
  lines = await play(f, () => h.talk(f, vulcana), ["Goodbye."]);
  assert.ok(!lines.includes(gift), "carried");
  assert.equal(count(f, PAGE), 1);

  const [banked, lady] = meet();
  (banked.player.getBanks?.()?.[0] ?? banked.player.getBank?.(0)).add(new h.core.Item(PAGE, 1), false);
  assert.ok(!(await play(banked, () => h.talk(banked, lady), ["Goodbye."])).includes(gift), "banked");

  const [dropped, again] = meet();
  h.core.ItemOnGroundManager.registerNonGlobal(dropped.player, new h.core.Item(PAGE, 1));
  assert.ok(!(await play(dropped, () => h.talk(dropped, again), ["Goodbye."])).includes(gift), "on the floor");

  const [added, once] = meet({ items: [[PAGE], [I.KHAREDSTS_MEMOIRS]] });
  await useItems(added, PAGE, I.KHAREDSTS_MEMOIRS);
  for (let i = 0; i < 4 && h.shown(added); i++) await cont(added);
  assert.equal(count(added, PAGE), 0, "put in the memoirs");
  assert.ok(!(await play(added, () => h.talk(added, once), ["Goodbye."])).includes(gift), "in the memoirs");
});

// --- Saves --------------------------------------------------------------------------------------

function reload(t, f, tile) {
  const raw = JSON.parse(JSON.stringify(PlayerSave.fromPlayer(f.player), codec.replacer.bind(codec)), codec.reviver.bind(codec));
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  const g = actor(t, { tile: tile ?? [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()], done: [] });
  codec.hydratePlayerSave(raw).applyToPlayer(g.player);
  h.PM.emitPlayerLogin({ player: g.player, username: g.player.getUsername(), isNewAccount: false });
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: g.player });
  clear(g);
  return g;
}

test("a save and reload keeps the grid, the jugs' coolant, the fluids' order and the pylons, and login sends varps 2066-2069 whole", async (t) => {
  const f = midway(t, 5, { [VB.ELECTRICITY]: 3, [VB.SHUFFLE]: 1, [VB.GRID + 5]: 2, [VB.GRID + 35]: 3, [VB.PYLON_1]: 12, [VB.PYLON_3]: 1, [VB.PYLON_SETUP]: 1 },
    { tile: TILE.JUGS, items: [[ITEM().SMALL]], attributes: { "forsaken-tower:jugs": 4 | (7 << 4), "forsaken-tower:fluids": 1 + 7 } });
  f.player.setAttribute("bot-skip-persistence", false);
  const g = reload(t, f);
  g.player.setAttribute("bot-skip-persistence", true);
  assert.equal(stage(g), 5);
  assert.equal(varbit(g, VB.GRID + 5), 2);
  assert.equal(varbit(g, VB.GRID + 35), 3);
  assert.deepEqual([VB.PYLON_1, VB.PYLON_3].map((id) => varbit(g, id)), [12, 1]);
  assert.equal(g.player.getAttribute("forsaken-tower:jugs"), 4 | (7 << 4));
  assert.equal(g.player.getAttribute("forsaken-tower:fluids"), 8);
  h.PM.emitPlayerLogin({ player: g.player, username: g.player.getUsername(), isNewAccount: false });
  const configs = g.calls.filter((c) => c.name === "sendConfig").map((c) => c.args[0]);
  for (const varp of [2066, 2067, 2068, 2069]) assert.ok(configs.includes(varp), `varp ${varp}`);
});

test("the earlier plugin's attributes carry over: its machines into the varps, the stage counted from them", async (t) => {
  const f = actor(t, { tile: TILE.CASE, stage: 3, attributes: {
    "quest.the_forsaken_tower.electricity": 4, "quest.the_forsaken_tower.furnace": 4, "quest.the_forsaken_tower.flags": 1 | 2 } });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  assert.equal(varbit(f, VB.ELECTRICITY), 4);
  assert.equal(varbit(f, VB.FURNACE), 4);
  assert.equal(stage(f), 6, "in the tower with two machines done");
  assert.equal(f.player.getAttribute("quest.the_forsaken_tower.electricity"), 0);
});

test("a save completed under the earlier plugin keeps its solved machines: the lit furnace still smelts, the pylons stay solved", async (t) => {
  const f = actor(t, { tile: TILE.FURNACE, stage: 11, attributes: {
    "quest.the_forsaken_tower.electricity": 4, "quest.the_forsaken_tower.furnace": 4, "quest.the_forsaken_tower.refinery": 4,
    "quest.the_forsaken_tower.altar": 2, "quest.the_forsaken_tower.pylons": 0 } });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  assert.deepEqual([VB.ELECTRICITY, VB.FURNACE, VB.REFINERY, VB.ALTAR, VB.REWARD].map((id) => varbit(f, id)), [4, 4, 4, 2, 1]);
  assert.deepEqual([VB.PYLON_1, VB.PYLON_2, VB.PYLON_3].map((id) => varbit(f, id)), [16, 16, 16]);
  assert.equal(h.core.ObjectDefinition.forPlayer(34591, f.player).id, 33504, "the lit furnace, with Smelt");
  const g = actor(t, { tile: TILE.FURNACE, stage: 11, done: ["client_of_kourend"] });
  h.PM.emitPlayerLogin({ player: g.player, username: g.player.getUsername(), isNewAccount: false });
  assert.equal(varbit(g, VB.FURNACE), 4, "a completion with no saved machines (a quest pack, ::quest) shows them done too");
  const m = actor(t, { tile: TILE.CASE, stage: 8, attributes: { "quest.the_forsaken_tower.altar": 2, "quest.the_forsaken_tower.electricity": 4,
    "quest.the_forsaken_tower.furnace": 4, "quest.the_forsaken_tower.refinery": 4 } });
  h.PM.emitPlayerLogin({ player: m.player, username: m.player.getUsername(), isNewAccount: false });
  assert.deepEqual([VB.PYLON_1, VB.PYLON_2, VB.PYLON_3].map((id) => varbit(m, id)), [16, 16, 16], "a solved altar's pylons, not 15/0/0");
});

test("the tower's furnace once lit: Smelt with adamantite ore and coal credits the Kourend & Kebos task", async (t) => {
  const f = midway(t, 11, { [VB.FURNACE]: 4 }, { tile: TILE.FURNACE, items: [[I.ADAMANTITE_ORE], ...[...Array(6)].map(() => [I.COAL])] });
  f.player.getSkillManager().setMaxLevels(h.core.Skill.SMITHING, 70);
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.SMITHING, 70, false);
  const tasks = [];
  diaryTasks.push(tasks);
  t.after(() => diaryTasks.splice(diaryTasks.indexOf(tasks), 1));
  await click(f, LOC.FURNACE, 2);
  const menu = f.player.getCreationMenu();
  assert.ok(menu, "Smelt on the lit furnace (33504's op 2, clicked on 34591) opens the bar menu");
  const { CREATION_MENU_GROUP_ID, CREATION_MENU_FIRST_ITEM_COMPONENT } = require("../dist/net/packet/PacketSender");
  const child = menu.getItems().indexOf(I.ADAMANTITE_BAR);
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (CREATION_MENU_GROUP_ID << 16) | (CREATION_MENU_FIRST_ITEM_COMPONENT + child), childIndex: 1 }]);
  for (let i = 0; i < 12 && !tasks.includes("smelt-an-adamantite-bar-in-the-forsaken-tower"); i++) h.tick(f);
  assert.equal(count(f, I.ADAMANTITE_BAR), 1);
  assert.ok(tasks.includes("smelt-an-adamantite-bar-in-the-forsaken-tower"), JSON.stringify(tasks));
});

// --- What it unlocks ------------------------------------------------------------------------------

test("the Kourend & Kebos diary counts an adamantite bar smelted at the tower's furnace (34591, the parent Smelt is clicked on)", (t) => {
  const f = midway(t, 11, {}, { tile: TILE.FURNACE });
  const tasks = [];
  diaryTasks.push(tasks);
  t.after(() => diaryTasks.splice(diaryTasks.indexOf(tasks), 1));
  h.PM.emitCustomEvent("smelting:success", { player: f.player, skill: h.core.Skill.SMITHING, itemId: I.ADAMANTITE_BAR, furnaceId: h.core.CacheDefinitions.getLocId("lovaquest_tower_furnace") });
  assert.ok(tasks.includes("smelt-an-adamantite-bar-in-the-forsaken-tower"), JSON.stringify(tasks));
});

function nearest(id, [x, y, z]) {
  let best = null;
  for (const list of h.core.MapObjects.mapObjects.values()) {
    for (const object of list) {
      if (object.getId() !== id) continue;
      const l = object.getLocation();
      if (l.getZ() !== z) continue;
      const d = Math.abs(l.getX() - x) + Math.abs(l.getY() - y);
      if (!best || d < best.d) best = { d, at: [l.getX(), l.getY()] };
    }
  }
  assert.ok(best, `loc ${id} on the map`);
  return best.at;
}

test("the south-west crate gives the Ancient letter once; Read writes the Wiki's lines on the handwritten scroll (222)", async (t) => {
  const f = midway(t, 4, {}, { tile: [1378, 3820, 0] });
  const crate = [33565, nearest(33565, [1378, 3820, 0])];
  const lines = await play(f, () => click(f, crate));
  assert.deepEqual(lines, ["ItemStatementDialogue: You search the crate and find an ancient letter."]);
  assert.equal(count(f, 22775), 1);
  assert.equal(varbit(f, VB.HIDDEN_NOTE), 1, "lovaquest_hidden_note set on the find");
  clear(f);
  await play(f, () => click(f, crate));
  assert.equal(count(f, 22775), 1, "a second search gives no second letter");
  assert.ok(f.messages.some((m) => /find nothing/.test(m.text)));
  clear(f);
  await itemOption(f, 22775, "Read");
  const strings = f.calls.filter((c) => c.name === "sendString");
  assert.ok(strings.length === 11 && strings.every((c) => c.args[1] >>> 16 === 222), "eleven lines on scroll 222");
  const texts = strings.map((c) => c.args[0]);
  assert.equal(texts[0], "High Priest Nistirio");
  assert.equal(texts[10], "Xamphur");
});

test("before the quest the crate gives no letter (the tower's other quest items wait for stage 4 too)", async (t) => {
  const f = midway(t, 0, {}, { tile: [1378, 3820, 0] });
  await play(f, () => click(f, [33565, nearest(33565, [1378, 3820, 0])]));
  assert.equal(count(f, 22775), 0);
  assert.equal(varbit(f, VB.HIDDEN_NOTE), 0);
});
