// Run after `yarn build`: node --test tests/rfd-dragon-token-bank.test.cjs
//
// Recipe for Disaster (Sir Amik Varze): a black dragon in the Evil Chicken's Lair drops the dragon
// token (its black_dragon table row) only to a player who owns none, so a banked one blocks a second.
// Real plugins, a real Player, Inventory and Bank; the drop verdict is the "npc-drops:quest-item"
// request NpcDrops sends for the row. No client ran.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const AMIK_STATE_ATTRIBUTE = "recipe-for-disaster:amik-state";
let core;
let index = 7680;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(1866, 5350);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function player(t, name) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(index++);
  p.setUsername(name);
  p.setRegistered(true);
  p.setLocation(new core.Location(2461, 4367, 0)); // the Evil Chicken's Lair
  p.needsPlacement = false;
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
  });
  QuestRuntime.getRegisteredQuests().find((entry) => entry.key === "recipe_for_disaster").setStage(p, 4);
  p.setAttribute(AMIK_STATE_ATTRIBUTE, 1);
  return p;
}

/** Whether the lair's black dragon table would drop the token to `p` (NpcDrops' request for the row). */
function tokenDrops(p) {
  const request = { player: p, npc: {}, npcId: core.NpcIdentifiers.BLACK_DRAGON, itemId: core.ItemIdentifiers.DRAGON_TOKEN,
    requirement: { key: "quest_recipefordisasterfreeingsiramikvarze", mode: "RequiresDuring" }, allowed: undefined };
  PM.emitCustomEvent("npc-drops:quest-item", request);
  return request.allowed;
}

test("a banked dragon token stops the lair's black dragons dropping another", (t) => {
  const fresh = player(t, "rfdtokenqa1");
  assert.equal(tokenDrops(fresh), true, "the first kill drops the token");
  fresh.getInventory().adds(core.ItemIdentifiers.DRAGON_TOKEN, 1);
  assert.equal(tokenDrops(fresh), false, "no second while one is carried");

  const banked = player(t, "rfdtokenqa2");
  banked.getBank(3).add(new core.Item(core.ItemIdentifiers.DRAGON_TOKEN, 1));
  assert.equal(tokenDrops(banked), false, "the banked token is still owned");

  const placeholder = player(t, "rfdtokenqa3");
  placeholder.getBank(0).add(new core.Item(core.ItemIdentifiers.DRAGON_TOKEN, 0));
  assert.equal(tokenDrops(placeholder), true, "a placeholder is not a token");

  const taverley = player(t, "rfdtokenqa4");
  taverley.setLocation(new core.Location(2900, 9800, 0));
  assert.equal(tokenDrops(taverley), false, "Taverley's black dragons never drop it");
});

// #7598: the post-feast guests are cache locs with Inspect, not the silent seated NPC rigs.
// Real decoded client packets, live World registration and the normal map/walk-to path.
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const RFD = () => QuestRuntime.getRegisteredQuests().find(q => q.key === "recipe_for_disaster");
const council = [
  { id: 12332, at: [1862, 5349, 0], stand: [1861, 5349, 0], npc: 3392, flag: 2 },
  { id: 12334, at: [1862, 5351, 0], stand: [1861, 5351, 0], npc: 3391, flag: 2 },
  { id: 12337, at: [1862, 5347, 0], stand: [1861, 5347, 0], npc: 3389, flag: 4 },
];
function councilActor(t, { stage = 4, eligible = true, flags = 0 } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel), p = new Player(session);
  session.setPlayer(p);
  p.setUsername("rfdinspect" + index++);
  p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(1866, 5350, 0));
  p.getSkillManager().setCurrentLevel(core.Skill.COOKING, eligible ? 40 : 1);
  p.getSkillManager().setMaxLevel(core.Skill.COOKING, eligible ? 40 : 1);
  RFD().setStage(p, stage);
  p.setAttribute("recipe-for-disaster:feast-seen", true);
  p.setAttribute("recipe-for-disaster:rescues", flags);
  if (eligible) QuestRuntime.getRegisteredQuests().find(q => q.key === "goblin_diplomacy").setStage(p, 6);
  assert.equal(core.World.getPlayers().add(p), true);
  PM.emitPlayerLogin({ player: p, username: p.getUsername() });
  const c = new ClientConnection(channel); c.player = p;
  session.setTurnPacketProcessor(() => c.processTurnPackets());
  const f = { p, c, messages: [], scripts: [] };
  const script = p.getPacketSender().sendClientScript;
  t.mock.method(p.getPacketSender(), "sendClientScript", function (...args) { f.scripts.push(args); return script.apply(this,args); });
  const say = p.sendMessage;
  t.mock.method(p, "sendMessage", function (s) { f.messages.push(String(s)); return say.call(this, s); });
  // Real World ticks complete placement, process the normal login spawn queue and player input.
  for (let i = 0; i < 3; i++) core.World.process();
  assert.equal(p.needsPlacement, false);
  t.after(() => { core.World.getPlayers().remove(p); PM.emitPlayerLogout({ player: p, username: p.getUsername() }); core.TaskManager.cancelTasks(p); core.TaskManager.cancelTasks(p.getIndex()); core.World.process(); });
  return f;
}
async function councilSend(f, packet, ticks = 6) {
  await f.c.dispatch([packet]);
  for (let i = 0; i < ticks; i++) core.World.process();
}
function councilLoc(f, row) { return core.MapObjects.getPrivateArea(f.p, row.id, new core.Location(...row.at)); }


test("council control: Talk-to Aris after the feast is her own conversation, as live plays it", async t => {
  const f = councilActor(t);
  const aris = [...core.World.getNpcs()].find(n => n.getId() === 4847 && n.getOwner() === f.p);
  assert.ok(aris, "the normal post-feast producer spawned the frozen Aris (multinpc 4847) for this player");
  assert.equal(aris.getContentId(f.p), 11890, "varbit 1850 = 3 shows her as Aris 11890, as live does");
  await councilSend(f, { type: "npc_option", index: aris.getIndex(), clickType: 1 });
  // RFD-Start capture: "Hi." / "Hello there adventurer. How can I assist you?"; the rescues start from Inspect.
  assert.equal(f.p.getDialogueManager().getCurrent()?.getText?.(), "Hi.");
});

test("post-feast council exposes the cache Inspect objects at the actual seats", t => {
  const f = councilActor(t);
  const shown = core.MapObjects.ownerObjectsInScene(f.p, 1855, 5338, 32).filter(o => o.getDefinition().getActions()?.includes("Inspect"));
  assert.deepEqual(shown.map(o => o.getId()).sort((a,b) => a-b), [12330,12332,12334,12337,12339,12341,12343,12345,12347]);
  for (const row of council) {
    const object = councilLoc(f, row);
    assert.ok(object, `the visible council exposes actual Inspect loc ${row.id}`);
    assert.equal(object.getOwner(), f.p);
    assert.equal(object.getDefinition().getActions()[0], "Inspect");
  }
});

async function inspectGuest(f, row) {
  f.p.moveTo(new core.Location(...row.stand));
  for (let i = 0; i < 2; i++) core.World.process();
  await councilSend(f, { type: "object_option", id: row.id, x: row.at[0], y: row.at[1], clickType: 1 });
}
async function readCouncil(f) {
  const lines = [];
  for (let i = 0; i < 30; i++) {
    const entry = f.p.getDialogueManager().getCurrent();
    if (!entry) return lines;
    assert.equal(typeof entry.getText, "function", "inspection follows its canonical lines, without synthetic branch selection");
    lines.push(entry.getText());
    const group = f.p.getPacketSender().getChatboxGroupId();
    await councilSend(f, { type: "dialogue_continue", widgetId: (group << 16) | ([217, 231].includes(group) ? 5 : 0), childIndex: -1 }, 1);
  }
  assert.fail("inspection did not finish");
}
async function feedGuest(f, row, itemId, slot = 0) {
  f.p.getInventory().setItem(slot, new core.Item(itemId, 1));
  f.p.moveTo(new core.Location(...row.stand));
  for (let i = 0; i < 2; i++) core.World.process();
  await councilSend(f, { type: "item_on_object", itemId, slot, widgetId: 149 << 16, objectId: row.id, x: row.at[0], y: row.at[1] });
}

test("actual Inspect packets on both goblins and Pirate Pete play their canonical starts", async t => {
  const f = councilActor(t);
  for (const row of council) {
    await inspectGuest(f, row);
    const lines = await readCouncil(f);
    assert.match(lines[0] ?? "", row.flag === 2 ? /Which one of these am I actually meant to be saving/ : /protecting this nautical fellow/);
    assert.ok(lines.some(line => row.flag === 2 ? /other goblins in their village/.test(line) : /actual cook in the room right next door/.test(line)));
  }
  assert.equal(f.p.getAttribute("recipe-for-disaster:goblin-stage"), 5);
  assert.equal(f.p.getAttribute("recipe-for-disaster:pirate-state") & 16, 16, "the Cook's recipe selector is armed by inspection");
  assert.equal([...core.World.getNpcs()].some(n => council.some(r => r.npc === n.getId()) && n.getOwner() === f.p), false, "no duplicate seated NPCs cover the real locs");
});

test("Inspect refuses missing requirements, and is absent before the feast and after completion", async t => {
  const f = councilActor(t, { eligible: false });
  for (const row of [council[0], council[2]]) {
    await inspectGuest(f, row);
    assert.equal(f.p.getDialogueManager().getCurrent(), undefined);
  }
  assert.ok(f.messages.some(s => /complete Goblin Diplomacy/.test(s)));
  assert.ok(f.messages.some(s => /level 31 Cooking/.test(s)));
  await inspectGuest(f, { id: 12330, at: [1862,5345,0], stand: [1861,5345,0] });
  assert.ok(f.messages.some(s => /complete Fishing Contest/.test(s)), "another member retains its prerequisite");
  const notStarted = councilActor(t, { stage: 1 });
  assert.equal(councilLoc(notStarted, council[0]), null);
  const finished = councilActor(t, { stage: 5 });
  assert.equal(councilLoc(finished, council[0]), null);
  const rescued = councilActor(t, { flags: 2 });
  assert.equal(councilLoc(rescued, council[0]), null);
  assert.equal(councilLoc(rescued, council[1]), null);
  assert.ok(councilLoc(rescued, council[2]));
});

const sirAmik = { id: 12345, at: [1865, 5345, 0], stand: [1866, 5345, 0] };
const questOf = key => QuestRuntime.getRegisteredQuests().find(q => q.key === key);

/** The Legends' Quest prerequisites and access to the Kharazi Jungle. */
function completeLegendsPrerequisites(p) {
  for (const key of ["family_crest", "heroes_quest", "lost_city", "merlins_crystal", "shield_of_arrav",
    "dragon_slayer_i", "shilo_village", "jungle_potion", "druidic_ritual", "underground_pass",
    "biohazard", "plague_city", "waterfall_quest"]) questOf(key).setStage(p, questOf(key).completionValue);
  questOf("legends_quest").setStage(p, questOf("legends_quest").startedValue);
}

test("Inspect on Sir Amik refuses without the quest points or the Legends' prerequisites and starts no other quest", async t => {
  for (const [label, points, legends] of [["106 quest points", 106, true], ["no Legends' prerequisites", 107, false]]) {
    const f = councilActor(t);
    if (legends) completeLegendsPrerequisites(f.p);
    f.p.setAttribute("quest.points", points);
    await inspectGuest(f, sirAmik);
    assert.ok(f.messages.includes("You need 107 quest points, the Legends' Quest prerequisites and access to the Kharazi Jungle before helping Sir Amik."), `${label}: ${JSON.stringify(f.messages)}`);
    assert.equal(f.p.getDialogueManager().getCurrent(), undefined, label);
    assert.ok(!f.p.getAttribute("recipe-for-disaster:amik-state"), `${label}: the rescue is not started`);
    assert.equal(questOf("recruitment_drive").getStage(f.p), 0, label);
  }
});

test("Inspect on Sir Amik with the requirements plays his transcript's start and starts the rescue", async t => {
  const f = councilActor(t);
  completeLegendsPrerequisites(f.p);
  f.p.setAttribute("quest.points", 107);
  await inspectGuest(f, sirAmik);
  const lines = await readCouncil(f);
  assert.match(lines[0] ?? "", /To protect this noble knight/);
  assert.equal(f.p.getAttribute("recipe-for-disaster:amik-state"), 1);
  assert.ok(!f.messages.some(text => text.includes("Legends' Quest")), JSON.stringify(f.messages));
  assert.equal(questOf("recruitment_drive").getStage(f.p), 0);
});

test("real food use on a frozen loc consumes once and removes only its owner's rescued guests", async t => {
  const f = councilActor(t), other = councilActor(t);
  const secondOwnerObject = councilLoc(other, council[0]);
  const wrong = core.ItemIdentifiers.BREAD;
  await feedGuest(f, council[0], wrong);
  assert.equal(f.p.getInventory().getAmount(wrong), 1);
  assert.equal(Number(f.p.getAttribute("recipe-for-disaster:rescues")) || 0, 0);
  const slop = core.ItemIdentifiers.SLOP_OF_COMPROMISE;
  await feedGuest(f, council[0], slop);
  assert.equal(f.p.getInventory().getAmount(slop), 0);
  assert.equal(f.p.getAttribute("recipe-for-disaster:rescues") & 2, 2);
  assert.equal(councilLoc(f, council[0]), null);
  assert.equal(councilLoc(f, council[1]), null, "one slop frees both generals");
  assert.equal(councilLoc(other, council[0]), secondOwnerObject, "the other player's council stays intact");
  await readCouncil(f);
  await feedGuest(f, council[0], slop);
  assert.equal(f.p.getInventory().getAmount(slop), 1, "replaying a removed object cannot consume another food");
  const fishcake = core.ItemIdentifiers.COOKED_FISHCAKE;
  await feedGuest(f, council[2], fishcake);
  assert.equal(f.p.getInventory().getAmount(fishcake), 0);
  assert.equal(f.p.getAttribute("recipe-for-disaster:rescues") & 4, 4);
  assert.equal(councilLoc(f, council[2]), null);
});

test("a full bag preserves the last-rescue refusal and permits an ordinary nonlast handover", async t => {
  const last = councilActor(t, { flags: 255 ^ 4 });
  for (let i = 0; i < 28; i++) last.p.getInventory().setItem(i, new core.Item(core.ItemIdentifiers.BREAD));
  await feedGuest(last, council[2], core.ItemIdentifiers.COOKED_FISHCAKE);
  assert.equal(last.p.getInventory().getAmount(core.ItemIdentifiers.COOKED_FISHCAKE), 1);
  assert.equal(last.p.getAttribute("recipe-for-disaster:rescues"), 255 ^ 4);
  assert.ok(last.messages.some(s => /empty inventory slot before freeing the last/.test(s)));
  assert.ok(councilLoc(last, council[2]));
  const ordinary = councilActor(t);
  for (let i = 0; i < 28; i++) ordinary.p.getInventory().setItem(i, new core.Item(core.ItemIdentifiers.BREAD));
  await feedGuest(ordinary, council[2], core.ItemIdentifiers.COOKED_FISHCAKE);
  assert.equal(ordinary.p.getInventory().getAmount(core.ItemIdentifiers.COOKED_FISHCAKE), 0);
  assert.equal(ordinary.p.getAttribute("recipe-for-disaster:rescues") & 4, 4);
});

test("owner locs are retired on exit and restored on real door reentry, without rescued guests", async t => {
  const f = councilActor(t, { flags: 2 });
  const first = councilLoc(f, council[2]);
  const exit = core.MapObjects.ownerObjectsInScene(f.p, 1855, 5338, 32)
    .filter(o => o.getDefinition().getName() === "Barrier" && o.getDefinition().getActions().includes("Pass-through"))
    .sort((a,b) => a.getLocation().getDistance(f.p.getLocation()) - b.getLocation().getDistance(f.p.getLocation()))[0];
  assert.ok(exit, "the existing copied time bubble supplies the real doorway barrier");
  await councilSend(f, { type: "object_option", id: exit.getId(), x: exit.getLocation().getX(), y: exit.getLocation().getY(), clickType: exit.getDefinition().getActions().indexOf("Pass-through") + 1 }, 16);
  assert.equal(councilLoc(f, council[2]) == null, true, "leaving retires the owner objects");
  assert.ok(f.p.getLocation().getX() > 3200, "the ordinary barrier route leaves the dimension");
  f.p.moveTo(new core.Location(3214, 3221, 0));
  for (let i = 0; i < 2; i++) core.World.process();
  await councilSend(f, { type: "object_option", id: core.ObjectIdentifiers.LARGE_DOOR_41, x: 3213, y: 3221, clickType: 1 });
  assert.equal(f.p.getLocation().getX(), 1866);
  assert.ok(councilLoc(f, council[2]));
  assert.notEqual(councilLoc(f, council[2]), first);
  assert.equal(councilLoc(f, council[0]), null);
});

// #7599: use the current cache map and the normal World/client object route, not a
// substituted successful reach callback. The ordinary Murphy dialogue is also exercised natively.
function diver(t, at = [2963, 9477, 1]) {
  const f = councilActor(t);
  f.p.setAttribute("recipe-for-disaster:pirate-state", 2);
  f.p.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(core.ItemIdentifiers.FISHBOWL_HELMET, 1));
  f.p.getEquipment().setItem(core.Equipment.CAPE_SLOT, new core.Item(core.ItemIdentifiers.DIVING_APPARATUS, 1));
  f.p.moveTo(new core.Location(...at));
  core.RegionManager.loadMapFiles(at[0], at[1]);
  for (let i = 0; i < 3; i++) core.World.process();
  return f;
}
function diveReceipt(f) {
  PM.emitCustomEvent("npc-dialogue:action", { player: f.p, npcId: core.NpcIdentifiers.MURPHY,
    stepId: "azBBMr", pages: [{ page: "Recipe for Disaster/Freeing Pirate Pete" }] });
  for (let i = 0; i < 2; i++) core.World.process();
}

test("Murphy's dive plays the boat scene, lands beside the cache anchor and permits an ordinary walk", async t => {
  const f = diver(t, [2668, 3161, 0]);
  diveReceipt(f);
  // RFD-PiratePete ticks 556-591: the boat copy at +3, the sea bed at +24, the controls back at +32.
  for (let i = 0; i < 40; i++) core.World.process();
  assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY(), f.p.getLocation().getZ()], [2964, 9478, 1]);
  const anchor = core.MapObjects.getPrivateArea(f.p, 12475, new core.Location(2963, 9477, 1));
  assert.ok(anchor, "the actual cache anchor, not an invented landing or cleared collision");
  assert.equal(f.p.getAttribute("recipe-for-disaster:pirate-first-dive"), true);
  await councilSend(f, { type: "move", worldX: 2964, worldY: 9480, modifierFlags: 0, run: false });
  assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY()], [2964, 9480]);
});

test("diving still refuses missing gear, insufficient bag space and a registered pet", t => {
  for (const refusal of ["gear", "space", "pet"]) {
    const f = diver(t, [2668,3161,0]);
    if (refusal === "gear") f.p.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(-1, 0));
    if (refusal === "space") for (let slot=0; slot<22; slot++) f.p.getInventory().setItem(slot, new core.Item(core.ItemIdentifiers.LOBSTER, 1));
    if (refusal === "pet") {
      const pet = core.NPC.create(core.NpcIdentifiers.KITTEN_2, f.p.getLocation());
      t.mock.method(pet, "isRegistered", () => true);
      f.p.setAttribute("pets:current", pet);
    }
    diveReceipt(f);
    assert.equal(f.p.getLocation().getZ(), 0, refusal);
    assert.ok(f.messages.some(s => s.includes("To dive, wear")), refusal);
  }
});

test("the sea bed's rocks are ground items: Take puts five in the pocket, never the pack, and they come back", async t => {
  const f = diver(t, [2949, 9509, 1]);
  const pocket = () => f.p.getAttribute("recipe-for-disaster:pirate-rocks") ?? 0;
  // RFD-PiratePete ticks 767-1010: the 13 captured spawns, five taken.
  for (const [index, [x, y]] of [[2948, 9508], [2950, 9508], [2948, 9510], [2952, 9508], [2953, 9510]].entries()) {
    await councilSend(f, { type: "ground_item_action", itemId: core.ItemIdentifiers.ROCK_7, x, y, option: "Take", optionIndex: 3 }, 10);
    assert.equal(pocket(), index + 1, JSON.stringify(f.messages));
  }
  assert.equal(f.p.getInventory().getAmount(core.ItemIdentifiers.ROCK_7), 0, "the rocks are a count, not items");
  assert.equal(f.messages.filter(s => s === "You pick up a rock and put it in your pocket.").length, 5);
  await councilSend(f, { type: "ground_item_action", itemId: core.ItemIdentifiers.ROCK_7, x: 2949, y: 9513, option: "Take", optionIndex: 3 }, 10);
  assert.equal(pocket(), 5, "five-rock cap");
  assert.ok(f.messages.includes("You have enough rocks to stand on the sea bed if you need to."));
});

test("the real pen door: the guards' leave and five rocks step the diver in and out", async t => {
  const f = diver(t, [2975, 9513, 1]);
  f.p.setAttribute("recipe-for-disaster:pirate-state", 2 | 8 | 32);
  f.p.setAttribute("recipe-for-disaster:pirate-stage", 80);
  f.p.setAttribute("recipe-for-disaster:pirate-rocks", 5);
  const door = { type: "object_option", id: 12468, x: 2975, y: 9514, clickType: 1 };
  assert.ok(core.MapObjects.getPrivateArea(f.p, door.id, new core.Location(door.x, door.y, 1)));
  await councilSend(f, door, 9); // the door holds the player (1172-1178, 1298-1303)
  // RFD-PiratePete tick 1172: one step in; on the sea bed.
  assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY()], [2975, 9515]);
  assert.equal(f.p.getAttribute("recipe-for-disaster:pirate-on-floor"), true);
  assert.ok(f.messages.includes("With the rocks in your pocket you can quite easily land on the sea bed."));
  await councilSend(f, door, 9);
  assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY()], [2975, 9514]);
  assert.equal(f.p.getAttribute("recipe-for-disaster:pirate-on-floor"), false);
  f.p.setAttribute("recipe-for-disaster:pirate-rocks", 0);
  await councilSend(f, door);
  assert.ok(f.p.getLocation().getY() < 9515, "missing rocks cannot enter");
  assert.ok(f.messages.includes("You try to enter the pen, but the current is too strong."));
});


test("a locked diver cannot use another player's open pen state, and a full bag still takes pocket rocks", async t => {
  const locked = diver(t, [2975,9513,1]);
  locked.p.setAttribute("recipe-for-disaster:pirate-state",0);
  locked.p.setAttribute("recipe-for-disaster:pirate-rocks",5);
  await councilSend(locked, { type:"object_option", id:12468, x:2975, y:9514, clickType:1 });
  assert.ok(locked.p.getLocation().getY()<9515);
  assert.equal(locked.p.getAttribute("recipe-for-disaster:pirate-rocks"),5);
  const full = diver(t, [2949,9509,1]);
  for(let slot=0;slot<28;slot++) full.p.getInventory().setItem(slot,new core.Item(core.ItemIdentifiers.LOBSTER,1));
  await councilSend(full, { type:"ground_item_action", itemId:core.ItemIdentifiers.ROCK_7, x:2948, y:9508, option:"Take", optionIndex:3 },10);
  assert.equal(full.p.getAttribute("recipe-for-disaster:pirate-rocks"),1, "the pocket is not the pack");
  assert.equal(full.p.getInventory().getFreeSlots(),0);
});

// Review of #8169, finding 4: every one of RFD-PiratePete's ten del/add pairs is 7 ticks apart (769->776 ... 1566->1573).
test("a taken sea-bed rock comes back 7 ticks after it goes, as recorded", async t => {
  const f = diver(t, [2949, 9509, 1]);
  const sent = [];
  let tick = 0;
  const sender = f.p.getPacketSender();
  const del = sender.deleteGroundItem, add = sender.createGroundItem;
  const at = (item) => [item.getPosition().getX(), item.getPosition().getY()].join(",");
  t.mock.method(sender, "deleteGroundItem", function (item) { sent.push(["del", at(item), tick]); return del.apply(this, arguments); });
  t.mock.method(sender, "createGroundItem", function (item) { sent.push(["add", at(item), tick]); return add.apply(this, arguments); });
  await f.c.dispatch([{ type: "ground_item_action", itemId: core.ItemIdentifiers.ROCK_7, x: 2948, y: 9508, option: "Take", optionIndex: 3 }]);
  for (tick = 1; tick <= 16; tick++) core.World.process();
  const gone = sent.find(([kind, tile]) => kind === "del" && tile === "2948,9508");
  const back = sent.find(([kind, tile, when]) => kind === "add" && tile === "2948,9508" && when > (gone?.[2] ?? 0));
  assert.ok(gone && back, JSON.stringify(sent));
  assert.equal(back[2] - gone[2], 7, JSON.stringify(sent));
});

// Review of #8169, finding 1: the Wiki's "Remember to give them to Nung before surfacing, as they will disappear!"
test("climbing the anchor with mudskipper hides loses them on the way up", async t => {
  const f = diver(t, [2963, 9478, 1]);
  f.p.setAttribute("recipe-for-disaster:pirate-stage", 50);
  f.p.getInventory().add(new core.Item(core.ItemIdentifiers.MUDSKIPPER_HIDE, 3));
  await councilSend(f, { type: "object_option", id: 12475, x: 2963, y: 9477, clickType: 1 }, 45);
  assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY(), f.p.getLocation().getZ()], [2669, 3162, 0]);
  assert.equal(f.p.getInventory().getAmount(core.ItemIdentifiers.MUDSKIPPER_HIDE), 0);
  assert.ok(f.messages.includes("The mudskipper hides slip away in the water. Nung wanted them before you surfaced."), JSON.stringify(f.messages));
  assert.ok(f.messages.includes("You return to port."));
});

// Review of #8169, finding 2: the exit's kick-off must not run inside the pen. Live holds the player for it (RFD-PiratePete
// ticks 1298-1303, #8306), so a click straight back in does nothing, and one after the hold goes in without a kick-off.
test("a quick out-and-in at the pen door kicks off outside, once, and lands inside", async t => {
  const f = diver(t, [2975, 9513, 1]);
  f.p.setAttribute("recipe-for-disaster:pirate-state", 2 | 8 | 32);
  f.p.setAttribute("recipe-for-disaster:pirate-stage", 80);
  f.p.setAttribute("recipe-for-disaster:pirate-rocks", 5);
  f.p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.RUNE_SCIMITAR, 1));
  const door = { type: "object_option", id: 12468, x: 2975, y: 9514, clickType: 1 };
  const kickOffs = () => f.messages.filter(text => text === "You kick off from the sea bed and begin swimming again.").length;
  await councilSend(f, door, 9);
  assert.equal(f.p.getAttribute("recipe-for-disaster:pirate-on-floor"), true);
  await councilSend(f, door, 1);
  await councilSend(f, door, 8);
  assert.equal(f.p.getLocation().getY(), 9514, "the click under the hold is ignored");
  assert.equal(f.p.getAttribute("recipe-for-disaster:pirate-on-floor"), false);
  assert.equal(f.p.getInventory().getAmount(core.ItemIdentifiers.RUNE_SCIMITAR), 1);
  assert.equal(kickOffs(), 1);
  await councilSend(f, door, 9);
  assert.equal(f.p.getLocation().getY(), 9515);
  assert.equal(f.p.getAttribute("recipe-for-disaster:pirate-on-floor"), true);
  assert.equal(kickOffs(), 1);
});

// Review of #8169, finding 3 (inferred: no recording dies underwater): a death leaves the sea as a teleport does.
test("dying in the crab pen loses the pocket rocks and the sea-bed flag", async t => {
  const f = diver(t, [2975, 9516, 1]);
  f.p.setAttribute("recipe-for-disaster:pirate-rocks", 5);
  f.p.setAttribute("recipe-for-disaster:pirate-on-floor", true);
  f.p.setHitpoints(0);
  f.p.appendDeath();
  for (let i = 0; i < 15; i++) core.World.process();
  assert.equal(f.p.getLocation().getZ(), 0, "respawned");
  assert.equal(f.p.getAttribute("recipe-for-disaster:pirate-rocks"), 0);
  assert.equal(f.p.getAttribute("recipe-for-disaster:pirate-on-floor"), false);
  assert.ok(f.messages.includes("You have lost all of the rocks you had collected."));
});


for (const legendsStage of [0, 1, 2, 4, 5, 75]) {
  test(`Sir Amik inspection accepts started Legends' Quest at stage ${legendsStage}`, async t => {
    const f = councilActor(t);
    completeLegendsPrerequisites(f.p);
    questOf("legends_quest").setStage(f.p, legendsStage);
    f.p.setAttribute("quest.points", 107);
    await inspectGuest(f, sirAmik);
    if (legendsStage === 0) {
      assert.ok(f.messages.some(text => text.includes("Legends' Quest prerequisites")));
      assert.equal(f.p.getDialogueManager().getCurrent(), undefined);
      assert.ok(!f.p.getAttribute("recipe-for-disaster:amik-state"));
    } else {
      const lines = await readCouncil(f);
      assert.match(lines[0] ?? "", /To protect this noble knight/);
      assert.equal(f.p.getAttribute("recipe-for-disaster:amik-state"), 1);
    }
    assert.equal(questOf("legends_quest").getStage(f.p), legendsStage, 'inspection does not advance Legends');
  });
}

test("started Legends does not bypass Sir Amik's completed-quest prerequisites", async t => {
  const f = councilActor(t);
  completeLegendsPrerequisites(f.p);
  questOf("family_crest").setStage(f.p, 0);
  f.p.setAttribute("quest.points", 107);
  await inspectGuest(f, sirAmik);
  assert.ok(f.messages.some(text => text.includes("Legends' Quest prerequisites")));
  assert.equal(f.p.getDialogueManager().getCurrent(), undefined);
  assert.ok(!f.p.getAttribute("recipe-for-disaster:amik-state"));
});

const COOK_ADVICE_PAGE = "Recipe for Disaster/Another Cook's Quest";
const PIRATE_ADVICE_PAGE = 'Recipe for Disaster/Freeing Pirate Pete';
const RFD_COOK_ID = 4626; // Cook, as named in both generated transcripts.
function cookVariant(p) {
  return PM.emitNpcDialogueVariant({player:p,npcId:RFD_COOK_ID,definition:core.NpcDefinition.forId(RFD_COOK_ID),
    pages:[{page:COOK_ADVICE_PAGE,variants:['recipe-for-success']},{page:PIRATE_ADVICE_PAGE,variants:['starting-out-talking-to-the-cook','finishing-up-talking-to-the-cook']}]});
}

for(const rescuedFlags of [4,63]){
  test(`Cook's full menu and Sir Amik recipe remain reachable after freeing Pirate Pete (flags ${rescuedFlags})`,async t=>{
    const f=councilActor(t,{flags:rescuedFlags});
    f.p.setAttribute('recipe-for-disaster:pirate-state',1023);
    f.p.setAttribute('recipe-for-disaster:timebubble-exposition',true);
    completeLegendsPrerequisites(f.p);f.p.setAttribute('quest.points',107);
    await inspectGuest(f,sirAmik);await readCouncil(f);
    const variant=cookVariant(f.p);
    assert.deepEqual(variant,{page:COOK_ADVICE_PAGE,variant:'recipe-for-success'});
    assert.equal(QuestRuntime.startTranscript(PM.createApi('RecipeForDisaster'),f.p,RFD_COOK_ID,variant.page,variant.variant),true);
    const spoken=[];
    async function menu(){
      for(let i=0;i<90;i++){
        const pending=core.MultiChatboxPrompt.getPending(f.p);if(pending)return pending.options;
        const entry=f.p.getDialogueManager().getCurrent();if(!entry)return null;
        if(entry.getText?.())spoken.push(entry.getText());
        const group=f.p.getPacketSender().getChatboxGroupId();
        await councilSend(f,{type:'dialogue_continue',widgetId:(group<<16)|([217,231].includes(group)?5:0),childIndex:-1},1);
      }
      assert.fail('Cook dialogue did not reach a menu');
    }
    async function choose(label){
      const pending=core.MultiChatboxPrompt.getPending(f.p);
      const slot=pending?.options.indexOf(label)+1;assert.ok(slot>0,`offered ${label}`);
      await councilSend(f,{type:'dialogue_continue',widgetId:core.MultiChatboxPrompt.OPTIONS_WIDGET_ID,childIndex:slot},1);
      return menu();
    }
    assert.deepEqual(await menu(),['Protecting the Dwarf','Protecting the Goblins','Protecting the Pirate','More...']);
    const second=await choose('More...');assert.ok(second?.includes('Protecting the Lumbridge Guide'));
    const third=await choose('More...');assert.ok(third?.includes('Protecting Sir Amik Varze'));
    // Back through both pages, then forward again: navigation itself must not close the conversation.
    assert.ok((await choose('Previous...'))?.includes('Protecting the Lumbridge Guide'));
    assert.ok((await choose('Previous...'))?.includes('Protecting the Dwarf'));
    await choose('More...');await choose('More...');
    await choose('Protecting Sir Amik Varze');
    assert.ok(spoken.some(line=>/blend together.*milk and some cream/i.test(line)),'Cook actually explains the recipe');
    assert.ok(spoken.some(line=>/cornflour/i.test(line)),'the explanation is not just an empty menu option');
    assert.equal(f.p.getAttribute('recipe-for-disaster:rescues'),rescuedFlags,'asking advice grants no rescue');
    assert.equal(questOf('legends_quest').getStage(f.p),questOf('legends_quest').startedValue);
  });
}
