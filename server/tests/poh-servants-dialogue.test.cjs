// Run after `yarn build`: node --test tests/poh-servants-dialogue.test.cjs
// House servants' conversations (Wiki: Servant; rsprox recordings): each servant's own lines at the guild, in the
// house and on items used on it; the in-house menus; the poh_servant_pay counter (16 on hire, 2 an errand, 1 a cup
// of tea) and poh_servant_lasttasktype; the wage demanded when the work runs out, and the money bag paying it.
// Real engine: every plugin loaded, a real Player; the house is a PlayerHouseInstance stand-in and the servant a
// stand-in NPC. Conversations are read from the dialogue chains and menus the module sends.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test, mock } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core, I, N, Servants, Instance, Core, Ids, PAY, TYPE, LAST;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const config = require("../dist/game/definition/WorldDefinition");
  const readConfig = config.readWorldConfig;
  const noAdmin = mock.method(config, "readWorldConfig", (...args) => {
    const actual = readConfig(...args);
    return { ...actual, plugins: { ...actual.plugins, PvpMode: false, TutorialIsland: false, WorldAdmin: false } };
  });
  try { PM.loadFromDirectory(path.resolve(__dirname, "../plugins")); }
  finally { noAdmin.mock.restore(); }
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  N = core.NpcIdentifiers;
  Servants = require("../plugins/skills/construction/Servants.Construction");
  Instance = require("../plugins/skills/construction/Instance.Construction");
  Core = require("../plugins/skills/construction/Core.Construction");
  Ids = require("../plugins/skills/construction/Ids.Construction");
  PAY = Ids.varbit("poh_servant_pay");
  TYPE = Ids.varbit("poh_servant_type");
  LAST = Ids.varbit("poh_servant_lasttasktype");
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const BEDROOMS = () => [{ roomKey: "BEDROOM", furniture: { a: "WOODEN_BED" } }, { roomKey: "BEDROOM", furniture: { a: "WOODEN_BED" } }];
let next = 9910;
/** A player whose chatbox is recorded: lines, menus and the amount prompt, answered by the test. */
function actor(t, save) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("servants" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  t.after(() => p.setRegistered(false));
  p.setLocation(new core.Location(2662, 3333, 0));
  p.getSkillManager().setMaxLevel(core.Skill.CONSTRUCTION, 99);
  p.setAttribute("construction:house", save);
  p.getBank(0);
  const log = [], varbits = new Map(), messages = [];
  let chainEnd = null, choices = null, amount = null;
  t.mock.method(p.getDialogueManager(), "startDialogues", (builder) => {
    for (const d of builder.getDialogues().values()) {
      const kind = d.constructor.name;
      if (kind === "NpcDialogue") log.push({ npc: d.npcId, text: d.text, face: d.expression });
      else if (kind === "PlayerDialogue") log.push({ player: d.text, face: d.expression });
      else if (kind === "StatementDialogue") log.push({ mesbox: d.text });
      else if (kind === "ActionDialogue") chainEnd = d;
    }
  });
  t.mock.method(Core.api, "sendMultiChatboxPrompt", (player, title, ...pairs) => {
    log.push({ menu: title, options: pairs.filter(x => typeof x === "string") });
    choices = pairs.filter(x => typeof x === "function");
    return true;
  });
  t.mock.method(p, "setEnteredAmountAction", (action) => { amount = action; });
  const sender = p.getPacketSender();
  const varbit = sender.sendVarbit.bind(sender);
  t.mock.method(sender, "sendVarbit", (id, value) => { varbits.set(id, value); return varbit(id, value); });
  const msg = sender.sendMessage.bind(sender);
  t.mock.method(sender, "sendMessage", (text, ...rest) => { messages.push(text); return msg(text, ...rest); });
  return {
    p, log, varbits, messages,
    /** Continues the shown chain (its last line). */
    next() { const end = chainEnd; chainEnd = null; assert.ok(end, "a chain waits for a continue"); end.send(p); },
    choose(n) { const list = choices; choices = null; assert.ok(list, "a menu is open"); list[n - 1](p, n - 1, ""); },
    enter(n) { const action = amount; amount = null; assert.ok(action, "the amount prompt is open"); action.execute(n); },
    clear() { log.length = 0; messages.length = 0; },
  };
}
/** The actor in its own house with its servant standing by. */
function inHouse(t, servant, extra = []) {
  const save = { rooms: [[[...BEDROOMS(), ...extra]]], servant };
  const f = actor(t, save);
  const location = f.p.getLocation();
  const house = Object.assign(Object.create(Instance.PlayerHouseInstance.prototype), {
    owner: f.p, save, isDestroyed: () => false, enter() {}, leave() {}, getPlayers: () => [f.p], getEntryLocation: () => location,
  });
  const npc = { id: servant.id, getId() { return this.transformed ?? this.id; }, getPrivateArea: () => house, getLocation: () => location, getMovementQueue: () => ({ reset() {} }),
    moveTo() {}, setFollowing() {}, forceChat() {}, setNpcTransformationId(id) { this.transformed = id === -1 ? undefined : id; } };
  t.mock.method(f.p, "getPrivateArea", () => house);
  t.mock.method(PM, "spawnNpc", (spec) => { npc.id = spec.id; npc.transformed = undefined; return npc; });
  t.mock.method(PM, "removeNpc", () => {});
  Servants.enterServantHouse(f.p, house);
  return { ...f, save, house, npc };
}
function talkTo(player, npc, npcId) { return Servants.talk({ player, npc, npcId }); }
function useOn(f, slot) { Servants.itemOnServant({ player: f.p, target: f.npc, slot, itemId: f.p.getInventory().getItems()[slot].getId() }); }
/** The servant's errand ends: the game cycle moves past its trip. */
function returnNow(t, f) {
  const cycle = core.World.getProcessCycle() + 1000;
  t.mock.method(core.World, "getProcessCycle", () => cycle);
  Servants.processServant(f.p);
}
const lines = (f) => f.log.map(e => e.npc !== undefined ? e.text : e.player ?? e.mesbox ?? `[${e.menu}] ${e.options.join("|")}`);
const seq = (name) => Ids.seq(name);

test("the guild's Rick greets with his own line and offers what he can do, his jobs and hiring", (t) => {
  const f = actor(t, { rooms: [[[...BEDROOMS()]]] });
  const npc = { getPrivateArea: () => null, getLocation: () => f.p.getLocation() };
  talkTo(f.p, npc, N.RICK + 1);
  assert.deepEqual(f.log[0], { npc: N.RICK + 1, text: "'Allo mate! Got a job going? Only 500 coins!", face: seq("chathap1") });
  f.next();
  assert.deepEqual(f.log[1], { menu: "Select an option", options: ["What can you do?", "Tell me about your previous jobs", "You're hired!"] });
});

test("hiring: the Butler's level refusal, the second-bedroom message box, the no-coins exchange, then the hire", (t) => {
  const f = actor(t, { rooms: [[[]]] });
  const npc = { getPrivateArea: () => null, getLocation: () => f.p.getLocation() };
  f.p.getSkillManager().setMaxLevel(core.Skill.CONSTRUCTION, 39);
  talkTo(f.p, npc, N.BUTLER + 1); f.next(); f.clear(); f.choose(3);
  assert.deepEqual(lines(f), ["I must respectfully decline, sir. I offer a very exclusive service and will only work for people with over level 40 Construction."]);
  f.p.getSkillManager().setMaxLevel(core.Skill.CONSTRUCTION, 99);
  f.clear(); talkTo(f.p, npc, N.BUTLER + 1); f.next(); f.clear(); f.choose(3);
  assert.deepEqual(lines(f), ["You need a second bedroom with a bed for your servant to sleep in."]);
  f.p.getAttribute("construction:house").rooms = [[[...BEDROOMS()]]];
  f.clear(); talkTo(f.p, npc, N.BUTLER + 1); f.next(); f.clear(); f.choose(3);
  assert.deepEqual(lines(f), ["You're hired... well, I don't have the money on me, but can I owe you? I'm good for it, honest.",
    "I regret that I cannot agree to begin my duties until I have been paid."]);
  f.p.getInventory().add(new core.Item(I.COINS, 6000));
  f.clear(); talkTo(f.p, npc, N.BUTLER + 1); f.next(); f.clear(); f.choose(3);
  assert.deepEqual(lines(f), ["You're hired!"]);
  assert.equal(f.p.getInventory().getAmount(I.COINS), 6000, "not paid until You're hired! is continued");
  f.clear(); f.next();
  assert.deepEqual(lines(f), ["Thank you, sir. I can start work immediately."]);
  assert.equal(f.p.getInventory().getAmount(I.COINS), 1000, "paid as the hired line appears (rsprox 305 tick 111)");
  assert.equal(f.varbits.get(TYPE), 6);
  assert.equal(f.varbits.get(PAY), 16, "a new servant has 16 points of work");
});

test("the Chief servant offers dismissal only to someone with a servant, and dismisses on yes", (t) => {
  const f = actor(t, { rooms: [[[...BEDROOMS()]]] });
  const npc = { getPrivateArea: () => null, getLocation: () => f.p.getLocation() };
  talkTo(f.p, npc, N.CHIEF_SERVANT); f.next();
  assert.deepEqual(f.log.at(-1).options, ["Tell me about servants.", "Can I hire a servant?", "Thank you."]);
  f.clear(); f.choose(2);
  assert.deepEqual(lines(f), ["Can I hire a servant?", "Certainly! We have a number of servants here now looking for work. Why not have a chat to them and see which one you would like to hire?"]);
  f.p.getAttribute("construction:house").servant = { id: N.MAID, pay: 16 };
  f.clear(); talkTo(f.p, npc, N.CHIEF_SERVANT); f.next();
  assert.deepEqual(f.log.at(-1).options, ["I'd like to dismiss my servant, please.", "Can I hire a servant?", "Thank you."]);
  f.choose(1); f.next(); f.clear(); f.choose(1); f.next();
  assert.deepEqual(lines(f), ["Yes, I want to dismiss my servant.", "Very well, you no longer have a servant."]);
  assert.equal(f.p.getAttribute("construction:house").servant, undefined);
});

test("in the house: with no task to repeat, Rick says 'Yes, guv?' and shows the five-option menu", (t) => {
  const f = inHouse(t, { id: N.RICK, pay: 16 });
  talkTo(f.p, f.npc, N.RICK);
  assert.deepEqual(f.log[0], { npc: N.RICK, text: "Yes, guv?", face: seq("chatquiz1") });
  f.next();
  assert.deepEqual(f.log[1], { menu: "Select an option", options: ["Serve...", "Go to the bank...", "Go to the sawmill...", "Greet guests", "You're fired"] });
  f.clear(); f.choose(3);
  assert.deepEqual(lines(f), ["Where, guv? Don't know where the sawmill is, I'm afraid!"]);
});

test("a noted item: the Demon butler's question, a zero amount, then an un-note that costs 2 and becomes the repeat", (t) => {
  const f = inHouse(t, { id: N.DEMON_BUTLER, pay: 16 });
  f.p.getInventory().setItem(0, new core.Item(I.LOGS + 1, 5));
  useOn(f, 0);
  assert.match(lines(f)[0], /^<col=000080>Dost thou wish me to exchange that certificate for the <col=000080>item that it represents\?$/);
  f.next();
  assert.deepEqual(f.log.at(-1).options, ["Yes", "No, just take it to the bank.", "No, never mind."]);
  f.clear(); f.choose(1); f.enter(0);
  assert.deepEqual(lines(f), ["<col=000080>You wish me to fetch you nothing? But, master, I <col=000080>already have it here!"]);
  useOn(f, 0); f.next(); f.choose(1); f.enter(3);
  assert.equal(f.varbits.get(PAY), 14);
  assert.equal(f.varbits.get(LAST), 2, "un-note");
  assert.equal(f.save.servant.cargo.amount, 3);
  f.p.getInventory().setItem(1, new core.Item(I.LOGS, 3));
  returnNow(t, f);
  assert.equal(f.p.getInventory().getAmount(I.LOGS), 6, "the un-noted logs handed over");
  assert.deepEqual(lines(f).at(-1), "<col=000080>Master, I have returned with what you asked me to <col=000080>retrieve.");
  f.clear(); talkTo(f.p, f.npc, N.DEMON_BUTLER);
  assert.deepEqual(f.log[0], { menu: "Repeat last task?", options: ["Un-note: 3 x Logs", "Something else..."] });
});

test("bones get each servant's own refusal", (t) => {
  for (const [id, text] of [[N.RICK, "Eww, no way mate. I ain't touching no bones."], [N.MAID, "EEEK! Um, I'm sorry sir, but I just CAN'T handle bones."],
    [N.COOK, "I refuse to handle those unhygenic bones!"], [N.BUTLER, "Out of respect for the dead, I must refuse to transport bones, sir."]]) {
    const f = inHouse(t, { id, pay: 16 });
    f.p.getInventory().setItem(0, new core.Item(I.BIG_BONES + 1, 2));
    useOn(f, 0);
    assert.deepEqual(lines(f), [text]);
  }
});

test("logs on the Cook: sawmill, the fee she names and the confirmation, then her line and the errand", (t) => {
  const f = inHouse(t, { id: N.COOK, pay: 16 });
  f.p.getInventory().setItem(0, new core.Item(I.LOGS, 1));
  f.p.getInventory().setItem(1, new core.Item(I.COINS, 500));
  useOn(f, 0);
  assert.deepEqual(lines(f), ["Okay, do you want me to take those to the sawmill, or the bank?"]);
  f.next(); f.clear(); f.choose(1); f.enter(18);
  assert.deepEqual(lines(f), ["That would cost 100 coins, you know!"]);
  f.next();
  assert.deepEqual(f.log.at(-1), { menu: "Convert the planks for 100 coins?", options: ["Yes", "No"] });
  f.clear(); f.choose(1);
  assert.deepEqual(lines(f), ["One of Gielinor's finest chefs reduced to a builder's mate. All right, I'll be back soon."]);
  f.next();
  assert.equal(f.p.getInventory().getAmount(I.COINS), 400);
  assert.equal(f.varbits.get(LAST), 4, "sawmill");
  assert.equal(f.varbits.get(PAY), 14);
});

test("the fetch list: the servant's reply, the live labels in three pages, and 'More...' wrapping round", (t) => {
  const f = inHouse(t, { id: N.RICK, pay: 16 });
  talkTo(f.p, f.npc, N.RICK); f.next(); f.choose(2);
  assert.deepEqual(f.log.at(-1).options, ["Take something to the bank", "Bring something from the bank"]);
  f.clear(); f.choose(2); f.next();
  assert.deepEqual(lines(f).slice(0, 2), ["Can you fetch something from the bank for me?", "Sure thing, guv. What'll it be?"]);
  f.next();
  assert.deepEqual(f.log.at(-1).options, ["Wooden planks", "Oak planks", "Teak planks", "Mahogany planks", "More..."]);
  f.choose(5);
  assert.deepEqual(f.log.at(-1).options, ["Soft clay", "Limestone brick", "Steel bar", "Cloth", "More..."]);
  f.choose(5);
  assert.deepEqual(f.log.at(-1).options, ["Gold leaf", "Marble block", "Magic housing stone", "More..."]);
  f.choose(4);
  assert.deepEqual(f.log.at(-1).options.slice(0, 1), ["Wooden planks"]);
  f.clear(); f.choose(1);
  assert.deepEqual(lines(f), ["You having a laugh, mate? You ain't got none of them in your bank!"]);
});

test("tea: Rick's line, 1 point of work, and without the kitchen his refusal and the kitchen message box", (t) => {
  const f = inHouse(t, { id: N.RICK, pay: 7 });
  talkTo(f.p, f.npc, N.RICK); f.next(); f.choose(1);
  assert.deepEqual(f.log.at(-1).options, ["Tea", "Dinner", "Drinks"]);
  f.clear(); f.choose(1);
  assert.deepEqual(lines(f), ["I'll make yer a cuppa."]);
  f.next();
  assert.equal(f.varbits.get(PAY), 6);
  assert.deepEqual(lines(f).slice(1), ["You having a laugh, mate? I can't work without proper kitchen equipment.",
    "Your kitchen must contain:<br><col=800000>A larder<br><col=800000>A stove<br><col=800000>A sink<br><col=800000>Kitchen shelves"]);
});

test("the work runs out: the Demon butler asks for his wage; without the coins only 'later' or firing", (t) => {
  const f = inHouse(t, { id: N.DEMON_BUTLER, pay: 0 }, [{ roomKey: "STUDY", furniture: { bag: "SERVANTS_MONEYBAG" } }]);
  talkTo(f.p, f.npc, N.DEMON_BUTLER);
  assert.deepEqual(lines(f), ["<col=000080>Master, if thou desirest my continued service, thou <col=000080>must render unto me the 10,000 coins that are due <col=000080>me! The money bag does not contain enough."]);
  f.next();
  assert.deepEqual(f.log.at(-1).options, ["I'll pay you later.", "You're fired!"]);
  f.p.getInventory().setItem(0, new core.Item(I.COINS, 10000));
  f.clear(); talkTo(f.p, f.npc, N.DEMON_BUTLER); f.next();
  assert.deepEqual(f.log.at(-1).options, ["Okay, here's 10,000 coins.", "I'll pay you later.", "You're fired!"]);
  f.clear(); f.choose(1); f.next();
  assert.deepEqual(lines(f), ["Okay, here's 10,000 coins.", "<col=000080>Thank you, Master. Thou hast my unfailing service."]);
  assert.equal(f.p.getInventory().getAmount(I.COINS), 0);
  assert.equal(f.varbits.get(PAY), 16);
});

test("a money bag that holds the wage pays it on the servant's return, with the game message", (t) => {
  const f = inHouse(t, { id: N.RICK, pay: 1 }, [{ roomKey: "STUDY", furniture: { bag: "SERVANTS_MONEYBAG" } }]);
  f.save.servantMoney = 3000000;
  f.p.getBank(0).add(new core.Item(I.PLANK, 5), false);
  assert.equal(Servants.startServantTask(f.p, { kind: "fetch", itemId: I.PLANK, amount: 2 }), true);
  assert.equal(f.varbits.get(PAY), 0, "the last point of work is used");
  f.clear();
  returnNow(t, f);
  assert.deepEqual(f.messages, ["<col=ef1020>Your servant takes some payment from the money bag. 2,999,500 coins remain.</col>"]);
  assert.deepEqual(lines(f), ["Here you go, mate. Got a bit lost on the way back, sorry 'bout that."]);
  assert.equal(f.p.getInventory().getAmount(I.PLANK), 2);
  assert.equal(f.varbits.get(PAY), 16);
});

test("a save from before the counter: 3 uses of 8 leaves 10 points of work", (t) => {
  const f = inHouse(t, { id: N.MAID, uses: 3 });
  talkTo(f.p, f.npc, N.MAID);
  assert.equal(f.save.servant.pay, 10);
  assert.equal(f.save.servant.uses, undefined);
});

test("dinner waits on the table until a seated diner has room for it", (t) => {
  const dining = { roomKey: "DINING_ROOM", furniture: { t: "WOOD_DINING_TABLE" } };
  const kitchen = { roomKey: "KITCHEN", furniture: { a: "WOODEN_LARDER", b: "WOODEN_SHELVES_1", c: "FIREPIT_WITH_HOOK", d: "PUMP_AND_DRAIN" } };
  const f = inHouse(t, { id: N.RICK, pay: 16 }, [dining, kitchen]);
  const House = require("../plugins/skills/construction/House.Construction");
  t.mock.method(House, "isSeatedForDinner", () => true);
  f.house.getRoomPositionAt = () => ({});
  f.house.getRoom = () => dining;
  for (let slot = 0; slot < 28; slot++) f.p.getInventory().setItem(slot, new core.Item(I.BRONZE_SHORTSWORD, 1));
  talkTo(f.p, f.npc, N.RICK); f.next(); f.choose(1); f.choose(2);
  assert.deepEqual(lines(f).at(-1), "I'll rustle up something tasty.");
  f.next();
  assert.equal(f.varbits.get(PAY), 14, "dinner costs 2");
  returnNow(t, f);
  assert.equal(f.p.getInventory().getAmount(I.SHRIMPS), 0);
  f.p.getInventory().delete(I.BRONZE_SHORTSWORD, 1);
  Servants.processServant(f.p);
  assert.equal(f.p.getInventory().getAmount(I.SHRIMPS), 1, "served once there is room");
});

const KITCHEN = () => ({ roomKey: "KITCHEN", furniture: { a: "WOODEN_LARDER", b: "WOODEN_SHELVES_1", c: "FIREPIT_WITH_HOOK", d: "PUMP_AND_DRAIN" } });
/** Rick takes a tea order: Serve... -> Tea, and the line continued. */
function orderTea(f) {
  talkTo(f.p, f.npc, N.RICK); f.next(); f.choose(1); f.choose(1); f.next();
}

test("while the tea is made no second order is taken: one charge, one cup", (t) => {
  const f = inHouse(t, { id: N.RICK, pay: 16 }, [KITCHEN()]);
  orderTea(f);
  assert.equal(f.varbits.get(PAY), 15);
  f.clear(); talkTo(f.p, f.npc, N.RICK);
  assert.deepEqual(f.log, [], "the servant is busy in the kitchen");
  returnNow(t, f);
  assert.deepEqual(lines(f)[0], "Tea's up, guv. You want milk?");
  f.next(); f.choose(1); f.next();
  assert.equal(f.p.getInventory().getAmount(I.CUP_OF_TEA_9 + 1), 1);
  assert.equal(f.varbits.get(PAY), 15, "charged once");
});

test("an errand is refused while the tea is made, so the tea is not lost", (t) => {
  const f = inHouse(t, { id: N.RICK, pay: 16 }, [KITCHEN()]);
  f.p.getBank(0).add(new core.Item(I.PLANK, 5), false);
  orderTea(f);
  assert.equal(Servants.startServantTask(f.p, { kind: "fetch", itemId: I.PLANK, amount: 1 }), false);
  assert.equal(f.varbits.get(PAY), 15);
  f.clear(); returnNow(t, f);
  assert.deepEqual(lines(f)[0], "Tea's up, guv. You want milk?");
});

test("a dinner waiting on the table takes no second dinner order: one charge, one plate", (t) => {
  const dining = { roomKey: "DINING_ROOM", furniture: { t: "WOOD_DINING_TABLE" } };
  const f = inHouse(t, { id: N.RICK, pay: 16 }, [dining, KITCHEN()]);
  const House = require("../plugins/skills/construction/House.Construction");
  let seated = false;
  t.mock.method(House, "isSeatedForDinner", () => seated);
  f.house.getRoomPositionAt = () => ({});
  f.house.getRoom = () => dining;
  const orderDinner = () => { talkTo(f.p, f.npc, N.RICK); f.next(); f.choose(1); f.choose(2); f.next(); };
  orderDinner();
  assert.equal(f.varbits.get(PAY), 14);
  returnNow(t, f);
  f.clear(); talkTo(f.p, f.npc, N.RICK); f.next(); f.choose(1); f.choose(2);
  assert.ok(!lines(f).includes("I'll rustle up something tasty."), "no second dinner is taken");
  assert.equal(f.varbits.get(PAY), 14);
  seated = true;
  Servants.processServant(f.p);
  assert.equal(f.p.getInventory().getAmount(I.SHRIMPS), 1);
  orderDinner();
  assert.equal(f.varbits.get(PAY), 12, "once eaten, dinner can be asked for again");
});

/** The Demon butler is back from fetching 5 planks for a player with one free slot, and holds the other 4. */
function holdingPlanks(t) {
  const f = inHouse(t, { id: N.DEMON_BUTLER, pay: 16 });
  const inventory = f.p.getInventory();
  f.p.getBank(0).add(new core.Item(I.PLANK, 5), false);
  inventory.setItem(0, new core.Item(I.OAK_LOGS, 1));
  inventory.setItem(1, new core.Item(I.LOGS + 1, 4));
  inventory.setItem(2, new core.Item(I.COINS, 5000));
  for (let slot = 3; slot < 27; slot++) inventory.setItem(slot, new core.Item(I.BRONZE_DAGGER, 1));
  assert.equal(Servants.startServantTask(f.p, { kind: "fetch", itemId: I.PLANK, amount: 5 }), true);
  returnNow(t, f);
  assert.equal(f.save.servant.cargo.amount, 4);
  assert.equal(f.varbits.get(PAY), 14);
  return f;
}
const waiting = (count) => `<col=000080>Master, I have returned with what thou asked me to <col=000080>retrieve. As I see thy inventory is full, I shall wait with <col=000080>these ${count} items until thou art ready.`;
const RETURNED = "<col=000080>Master, I have returned with what you asked me to <col=000080>retrieve.";

test("a servant still holding goods answers an item used on it as it answers Talk-to: no order is taken until they are handed over", (t) => {
  const f = holdingPlanks(t);
  const inventory = f.p.getInventory();
  for (const [slot, what] of [[0, "logs, for the sawmill"], [1, "a note"], [3, "an item for the bank"]]) {
    f.clear(); useOn(f, slot);
    assert.deepEqual(lines(f), [waiting(4)], what);
    assert.deepEqual(f.messages, ["You don't have enough inventory space."], what);
    f.next();
    assert.deepEqual(f.log.at(-1).options, ["Take them back to the bank", "Thanks"], what);
  }
  for (let slot = 3; slot < 8; slot++) inventory.setItem(slot, new core.Item(-1, 0));
  f.clear(); useOn(f, 0);
  assert.deepEqual(lines(f), [RETURNED]);
  assert.equal(inventory.getAmount(I.PLANK), 5, "with room, the goods are handed over");
  assert.equal(inventory.getAmount(I.OAK_LOGS), 1, "and the item used stays");
  assert.equal(f.varbits.get(PAY), 14, "no order was charged");
  f.clear(); useOn(f, 0);
  assert.deepEqual(lines(f), ["<col=000080>Dost thou wish me to take those logs to the sawmill and <col=000080>bring back the planks, Master?"]);
  f.next(); f.choose(1); f.enter(1); f.next(); f.choose(1); f.next();
  returnNow(t, f);
  assert.equal(inventory.getAmount(I.OAK_PLANK), 1, "then takes the next order");
});

test("an order confirmed in a menu left open while the servant was away hands over the held goods instead of going unanswered", (t) => {
  const f = holdingPlanks(t);
  f.clear();
  assert.equal(Servants.startServantTask(f.p, { kind: "sawmill", itemId: I.OAK_LOGS, amount: 1 }), false);
  assert.deepEqual(lines(f), [waiting(4)]);
  assert.equal(f.p.getInventory().getAmount(I.OAK_LOGS), 1);
  assert.equal(f.p.getInventory().getAmount(I.COINS), 5000);
});

test("goods the bank has no room for are offered to it again before a new order, which is refused aloud while it is full", (t) => {
  const f = holdingPlanks(t);
  const bank = f.p.getBank(0);
  const full = [t.mock.method(core.Bank.prototype, "getFreeSlots", () => 0), t.mock.method(bank, "getItems", () => [])];
  f.clear(); talkTo(f.p, f.npc, N.DEMON_BUTLER); f.next(); f.choose(1); f.next();
  returnNow(t, f);
  assert.deepEqual(f.save.servant.cargo, { itemId: I.PLANK, amount: 4, bank: true, meta: null });
  f.clear();
  assert.equal(Servants.startServantTask(f.p, { kind: "sawmill", itemId: I.OAK_LOGS, amount: 1 }), false);
  assert.deepEqual(lines(f), ["<col=000080>I fear there is no free space in your bank for that."]);
  for (const mock of full) mock.mock.restore();
  assert.equal(Servants.startServantTask(f.p, { kind: "sawmill", itemId: I.OAK_LOGS, amount: 1 }), true);
  assert.equal(bank.getAmount(I.PLANK), 4);
});

test("hiring the Demon butler pays when the hired line appears and that line ends the conversation", (t) => {
  const f = actor(t, { rooms: [[[...BEDROOMS()]]] });
  const npc = { getPrivateArea: () => null, getLocation: () => f.p.getLocation() };
  f.p.getInventory().add(new core.Item(I.COINS, 10000));
  talkTo(f.p, npc, N.DEMON_BUTLER + 1); f.next(); f.clear(); f.choose(3);
  assert.deepEqual(lines(f), ["You're hired!"]);
  f.clear(); f.next();
  assert.deepEqual(lines(f), ["<col=000080>I shall devote my every art to thy service, my Master."]);
  assert.equal(f.p.getInventory().getAmount(I.COINS), 0);
  assert.equal(f.save?.servant?.id ?? f.p.getAttribute("construction:house").servant.id, N.DEMON_BUTLER);
});

test("reading the Demonic pacts scroll unlocks Outfits, and the Demon butler can wear the Leagues VI form", (t) => {
  const f = inHouse(t, { id: N.DEMON_BUTLER, pay: 16 });
  f.p.getInventory().setItem(0, new core.Item(Ids.obj("league_6_butler_scroll"), 1));
  Servants.readScroll({ player: f.p, itemId: Ids.obj("league_6_butler_scroll"), slot: 0 });
  assert.deepEqual(lines(f), [
    "Reading this scroll will allow you to change the appearance of your Demon Butler inside your Player Owned House to that of the Butler's Bell Demonic Servant from Leagues VI - Demonic Pacts.",
    "Once read, the scroll will be consumed.",
  ]);
  f.next();
  assert.deepEqual(f.log.at(-1).options, ["Read and consume the scroll.", "Close the scroll."]);
  f.clear(); f.choose(1);
  assert.equal(f.p.getInventory().getAmount(Ids.obj("league_6_butler_scroll")), 0);
  assert.equal(f.p.getAttribute("construction:demon-butler-outfits"), true);
  assert.deepEqual(lines(f), ["You may change the Demon Butlers appearance by talking to them inside your Player Owned House."]);
  f.clear(); talkTo(f.p, f.npc, N.DEMON_BUTLER); f.next();
  assert.deepEqual(f.log.at(-1).options, ["Serve...", "Go to the bank...", "Go to the sawmill...", "More options..."]);
  f.clear(); f.choose(4);
  assert.deepEqual(f.log.at(-1).options, ["Greet guests", "You're fired", "Outfits", "Previous options..."]);
  f.clear(); f.choose(3);
  assert.equal(lines(f)[0], "So, Alathazdrar, I've been thinking about your wardrobe.");
  f.next();
  assert.ok(lines(f).includes("<col=000080>My... wardrobe, sir?"));
  f.clear(); f.choose(2);
  assert.equal(lines(f).at(-1), "<col=000080>Of course not sir. Whatever you require.");
  f.next();
  assert.equal(f.save.servant.outfit, 1);
  assert.equal(f.npc.id, N.DEMON_BUTLER, "the spawned servant stays the base Demon butler");
  assert.equal(f.npc.getId(), Ids.npc("poh_servant_demon_leagues_6"));
  assert.equal(f.varbits.get(Ids.varbit("league_6_butler_unlocked")), 1);
  assert.equal(f.varbits.get(Ids.varbit("poh_demon_butler_cosmetics")), 1);
  Servants.leaveServantHouse(f.p, f.house);
  Servants.enterServantHouse(f.p, f.house);
  assert.equal(f.npc.id, N.DEMON_BUTLER);
  assert.equal(f.npc.getId(), Ids.npc("poh_servant_demon_leagues_6"), "re-entry wears the saved outfit as a transformation");
  f.clear(); talkTo(f.p, f.npc, f.npc.getId()); f.next(); f.choose(4); f.clear(); f.choose(3); f.next(); f.choose(1); f.next();
  assert.equal(f.save.servant.outfit, 0);
  assert.equal(f.npc.getId(), N.DEMON_BUTLER, "Default appearance clears the transformation back to 229");
  assert.equal(f.varbits.get(Ids.varbit("poh_demon_butler_cosmetics")), 0);
});

test("one continue of the last outfit line changes the Demon butler and closes the dialogue", (t) => {
  const save = { rooms: [[[...BEDROOMS()]]], servant: { id: N.DEMON_BUTLER, pay: 16, outfit: 1 } };
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("outfitclose" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  t.after(() => p.setRegistered(false));
  p.setLocation(new core.Location(2662, 3333, 0));
  p.setAttribute("construction:house", save);
  p.setAttribute("construction:demon-butler-outfits", true);
  const location = p.getLocation();
  const house = Object.assign(Object.create(Instance.PlayerHouseInstance.prototype), {
    owner: p, save, isDestroyed: () => false, enter() {}, leave() {}, getPlayers: () => [p], getEntryLocation: () => location,
  });
  const npc = { id: N.DEMON_BUTLER, transformed: Ids.npc("poh_servant_demon_leagues_6"),
    getId() { return this.transformed ?? this.id; }, getPrivateArea: () => house, getLocation: () => location,
    getMovementQueue: () => ({ reset() {} }), moveTo() {}, setFollowing() {}, forceChat() {},
    setNpcTransformationId(id) { this.transformed = id === -1 ? undefined : id; } };
  t.mock.method(p, "getPrivateArea", () => house);
  t.mock.method(PM, "spawnNpc", () => npc);
  t.mock.method(PM, "removeNpc", () => {});
  let choices = null;
  t.mock.method(Core.api, "sendMultiChatboxPrompt", (player, title, ...pairs) => {
    choices = pairs.filter(x => typeof x === "function");
    return true;
  });
  Servants.enterServantHouse(p, house);
  const cont = () => { choices = null; p.getDialogueManager().advance(); };
  const choose = (n) => { const list = choices; choices = null; assert.ok(list, "a menu is open"); list[n - 1](p, n - 1, ""); };
  const openOutfits = () => {
    talkTo(p, npc, npc.getId());
    cont();
    choose(4);
    choose(3);
    cont();
    cont();
  };
  openOutfits();
  choose(1);
  cont();
  assert.equal(p.getDialogueManager().getCurrent()?.getText?.(), "<col=000080>You wish is my command sir.");
  cont();
  assert.equal(save.servant.outfit, 0);
  assert.equal(npc.getId(), N.DEMON_BUTLER);
  assert.equal(p.getDialogueManager().isActive(), false, "one continue of the classic-look line closes the dialogue");
  assert.equal(p.getPacketSender().getChatboxGroupId(), -1);
  openOutfits();
  choose(2);
  for (let i = 0; i < 7; i++) cont();
  assert.equal(p.getDialogueManager().getCurrent()?.getText?.(), "<col=000080>Of course not sir. Whatever you require.");
  cont();
  assert.equal(save.servant.outfit, 1);
  assert.equal(npc.getId(), Ids.npc("poh_servant_demon_leagues_6"));
  assert.equal(p.getDialogueManager().isActive(), false, "one continue of the Leagues line closes the dialogue");
  assert.equal(p.getPacketSender().getChatboxGroupId(), -1);
});

test("a male pronoun choice says sir even when the body type is female", (t) => {
  const f = inHouse(t, { id: N.DEMON_BUTLER, pay: 16 });
  f.p.getAppearance().look[0] = 1;
  f.p.getAppearance().setPronouns(0);
  f.p.setAttribute("construction:demon-butler-outfits", true);
  talkTo(f.p, f.npc, N.DEMON_BUTLER); f.next(); f.choose(4); f.choose(3); f.next();
  assert.ok(lines(f).includes("<col=000080>My... wardrobe, sir?"));
});
