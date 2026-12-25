// Run after `yarn build`: node --test tests/event-rewards-room.test.cjs
// The seasonal events' rewards against a full inventory and against stacks that can't take any more: players in the running
// world with every plugin, the packets their client sends, whole World ticks. The 2024 Halloween event has its own tests.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("event-rewards-room");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const { setWindow } = require("./helpers/event-window.cjs");
const seasonal = name => require("../plugins/world/seasonal/" + name);

const MAX = 2147483647, LOGS = 1511, STATEMENT = 229, BOXES = [231, 217, 193, STATEMENT, 11];
const EVENTS = ["christmas-2025", "christmas-2026", "easter-2026", "anniversary-2026", "halloween-2024", "halloween-2025", "halloween-2026"];
let core, next = 1, seconds;
const failed = [], report = console.error;

before(async () => {
  console.error = (...line) => { if (/hook failed|^\[tasks\]/i.test(String(line[0]))) failed.push(line.join(" ")); report(...line); };
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.createApi("EventRewardsRoomTest").onCustomEvent("player:lifetime-seconds", request => { request.seconds = seconds; });
  PM.emitServerStartup({ timestamp: Date.now() });
  // Whatever the calendar says today, only the event under test runs.
  for (const key of EVENTS) setWindow(PM, key, false);
});
after(() => {
  PM.emitServerShutdown({});
  console.error = report;
  assert.deepEqual(failed, [], "nothing fails on the way");
});

const id = item => typeof item === "number" ? item : core.CacheDefinitions.getObjId(item);
const tick = (count = 1) => { for (let n = 0; n < count; n++) core.World.process(); };
const give = (f, item, amount = 1) => f.player.getInventory().addItem(new core.Item(id(item), amount));
const held = f => f.player.getInventory().getItems().filter(item => item?.getId() > 0).map(item => [item.getId(), item.getAmount()]);
const amount = (f, item) => f.player.getInventory().getAmount(id(item));
/** Leaves `free` slots. */
const fill = (f, free) => { while (f.player.getInventory().getFreeSlots() > free) give(f, LOGS); };
const send = (f, packet) => f.connection.dispatch([packet]);

function join(t, attributes, [x, y, z = 0]) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel)), messages = [];
  player.setUsername("eventroom" + next++);
  player.setAttribute("bot-skip-persistence", true);
  for (const [key, value] of Object.entries(attributes)) player.setAttribute(key, structuredClone(value));
  player.setLocation(new core.Location(x, y, z));
  for (const dx of [-64, 0, 64]) for (const dy of [-64, 0, 64]) core.RegionManager.loadMapFiles(x + dx, y + dy);
  assert.equal(core.World.getPlayers().add(player), true);
  player.needsPlacement = false;
  const connection = new ClientConnection(channel);
  connection.player = player;
  player.getSession().setTurnPacketProcessor(() => connection.processTurnPackets(), () => connection.hasTurnInput(), () => connection.lastQueuedWorldClick());
  const sender = player.getPacketSender(), sendMessage = sender.sendMessage.bind(sender);
  t.mock.method(sender, "sendMessage", message => { messages.push(String(message)); return sendMessage(message); });
  tick();
  core.World.wakeRegions();
  PM.emitCustomEvent("birthday-2026:changed", { player });
  return { player, connection, messages };
}
function leave({ player }) {
  player.getPacketSender().sendInterfaceRemoval();
  PM.emitPlayerLogout({ player, username: player.getUsername() });
  core.World.getPlayers().remove(player);
}
/** Everything said from now on until it has been quiet for `quiet` ticks, always with the first answer: { group, text }. */
async function listen(f, quiet = 6) {
  const said = [], sender = f.player.getPacketSender();
  for (let idle = 0, n = 0; idle < quiet; n++) {
    assert.ok(n < 300, "the conversation ends");
    tick();
    if (MultiChatboxPrompt.getPending(f.player)) { await send(f, { type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 }); idle = 0; continue; }
    const group = BOXES.find(value => sender.isChatboxInterface(value)), current = group && f.player.getDialogueManager().getCurrent();
    if (!group) { idle++; continue; }
    idle = 0;
    const words = current?.getText?.() ?? current?.text ?? current?.lines ?? "";
    said.push({ group, text: (Array.isArray(words) ? words.join(" ") : String(words)).replace(/<br>/g, " ").replace(/\s+/g, " ") });
    await send(f, { type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 });
  }
  return said;
}
const about = text => /more|free/.test(text) && /event rewards\.$/.test(text);
/** What the player is told about room, as [where, text]. */
const refusals = (f, said) => [
  ...said.filter(({ text }) => about(text)).map(({ group, text }) => [group === STATEMENT ? "box" : "speech", text]),
  ...f.messages.filter(about).map(text => ["chat", text]),
];
const full = (holiday, ...names) => `You can't carry any more ${names.join(" or ")}. Put some away to receive your ${holiday} event rewards.`;
const red = count => `<col=ff0000>${count}</col>`;

const PUMPKINS = [["cert_pumpkin", "noted pumpkins"], ...["red", "green", "blue"].map(colour => [`cert_halloweenmask_${colour}`, `noted ${colour} halloween masks`])];
const HATS = [...["red", "yellow", "blue", "green", "purple", "white"].map(colour => [`cert_${colour}_partyhat`, `noted ${colour} partyhats`]),
  ["cert_santa_hat", "noted Santa hats"], ["cert_christmas_cracker", "noted Christmas crackers"]];
const spawn = (symbol, x, y) => PM.createApi("EventRewardsRoomTest").spawnNpc({ id: core.CacheDefinitions.getNpcId(symbol), x, y, z: 0, wanderRadius: 0 });
const children = () => spawn("hw18_girl", 2964, 3210), fred = () => spawn("fred_the_farmer", 3190, 3274);
const slots2026 = holiday => count => `You need ${red(count)} more free inventory ${count === 1 ? "slot" : "slots"} to receive your ${holiday} event rewards.`;
const slots2025 = count => `You need ${count} free inventory ${count === 1 ? "slot" : "slots"} to receive your Halloween event rewards.`;
function halloween2026(stage) {
  const P = seasonal("Progress.AllTrickNoTreats");
  return { [P.PROGRESS_ATTRIBUTE]: { ...P.initial(), stage: P.STAGE[stage], smashed: 255, spooked: 31, sickened: 31 } };
}
function christmas2026(stage) {
  const P = seasonal("Progress.ChangeOfClaus");
  return { [P.PROGRESS_ATTRIBUTE]: { ...P.initial(), stage: P.STAGE[stage], decorations: 15, delivered: 7, dusted: 7, briefed: true } };
}
function halloween2025(stage) {
  const P = seasonal("Progress.HalloweenEvents"), done = ["briefed", "picture", "chair", "scarecrow", "lamp", "diangoIntro", "sarahIntro", "sarahEmote", "deathIntro"];
  return { [P.PROGRESS_ATTRIBUTE]: { ...P.initial(), stage: P.STAGE[stage], quiz: 31, ...Object.fromEntries(done.map(key => [key, true])) } };
}
function easter2026() {
  const P = seasonal("Progress.EasterEvents");
  return { [P.PROGRESS_ATTRIBUTE]: P.pack({ started: true, note: 8, read: true, box: 0, caught: true, complete: false }) };
}
function birthday2026() {
  const P = seasonal("Progress.BirthdayAnniversary"), { STOPS } = seasonal("Data.BirthdayAnniversary");
  return { [P.PROGRESS_ATTRIBUTE]: { ...P.initial(), phase: "rewarding", met: true, collected: STOPS.map(stop => stop.key) } };
}
const bunny = () => [...core.World.getNpcs()].find(npc => npc?.isRegistered() && npc.getId() === seasonal("Scene.EasterEvents").npcId({ core }, "easter26_easter_bunny"));
/** `rows` rewards are due, `stacks` of them noted, two each. `where` the player reads that there is no room. */
const TALKS = [
  { name: "the 2026 Halloween event's end", key: "halloween-2026", holiday: "Halloween", progress: () => halloween2026("SAVED"), npc: children, at: [2963, 3210], stacks: PUMPKINS, rows: 8, words: slots2026("Halloween"), where: "box" },
  { name: "the 2026 Halloween event's later pumpkins and masks", key: "halloween-2026", holiday: "Halloween", progress: () => halloween2026("COMPLETE"), npc: children, at: [2963, 3210], stacks: PUMPKINS, rows: 4, words: slots2026("Halloween"), where: "box" },
  { name: "the 2026 Christmas event's end", key: "christmas-2026", holiday: "Christmas", progress: () => christmas2026("RETREAT"), npc: () => seasonal("Actors.ChangeOfClaus").get("start"), stacks: HATS, rows: 11, words: slots2026("Christmas"), where: "box" },
  { name: "the 2026 Christmas event's later hats and crackers", key: "christmas-2026", holiday: "Christmas", progress: () => christmas2026("COMPLETE"), npc: () => seasonal("Actors.ChangeOfClaus").get("start"), stacks: HATS, rows: 8, words: slots2026("Christmas"), where: "box" },
  { name: "the 2026 Easter event's end", key: "easter-2026", holiday: "Easter", progress: easter2026, npc: bunny, also: ["easter26_runaway_egg"], stacks: [["cert_easter_egg", "noted Easter eggs"]], rows: 2, words: count => `You need ${count} more free inventory ${count === 1 ? "slot" : "slots"} to receive your Easter event rewards.`, where: "box" },
  { name: "the birthday event's end", key: "anniversary-2026", holiday: "Birthday", progress: birthday2026, npc: () => seasonal("Actors.BirthdayAnniversary").parentFor({ core }, "realm"), at: [1856, 6211, 2], stacks: [["half_full_wine_jug_2", "noted half full wine jugs"]], rows: 5, words: slots2026("Birthday"), where: "box" },
  { name: "the 2025 Halloween event's end", key: "halloween-2025", holiday: "Halloween", progress: () => halloween2025("JUDGED"), npc: fred, at: [3189, 3274], stacks: PUMPKINS, rows: 9, words: slots2025, where: "chat" },
  { name: "the 2025 Halloween event's later pumpkins and masks", key: "halloween-2025", holiday: "Halloween", progress: () => halloween2025("COMPLETE"), npc: fred, at: [3189, 3274], stacks: PUMPKINS, rows: 4, words: slots2025, where: "chat" },
];

for (const event of TALKS) test(`${event.name}: a stack that is full is named, one that has room needs no slot, and it is all or nothing`, async t => {
  setWindow(PM, event.key, true);
  t.after(() => setWindow(PM, event.key, false));
  tick(2);
  const npc = event.npc(), items = event.stacks.map(([item]) => item === "half_full_wine_jug_2" ? core.ItemIdentifiers.HALF_FULL_WINE_JUG_2 : item);
  const names = event.stacks.map(row => row[1]), [first] = items, [stack] = names, there = npc.getLocation(), { words, rows, holiday } = event;
  const at = event.at ?? [there.getX(), there.getY() - 1, there.getZ()];
  const noRoom = (item, count, free) => f => { if (count) give(f, item, count); fill(f, free); };
  // What the player carries, and what they are told; null where they get everything.
  const cases = [
    ["nothing", () => {}, null],
    ["a full stack", f => give(f, first, MAX), full(holiday, stack)],
    ["a stack one short of it", f => give(f, first, MAX - 1), full(holiday, stack)],
    ["a stack with room for two", f => give(f, first, MAX - 2), null],
    ["a full stack and no free slot", noRoom(first, MAX, 0), full(holiday, stack)],
    ["one of the stack and no free slot", noRoom(first, 1, 0), words(rows - 1)],
    ["one of the stack and a slot too few", noRoom(first, 1, rows - 2), words(1)],
    ["one of the stack and just enough slots", noRoom(first, 1, rows - 1), null],
    ["no free slot", noRoom(first, 0, 0), words(rows)],
    ["just enough slots", noRoom(first, 0, rows), null],
    ...items.slice(1).map((item, index) => [`a full stack of ${names[index + 1]}`, f => give(f, item, MAX), full(holiday, names[index + 1])]),
    ...(items.length > 1 ? [["every stack full", f => { for (const item of items) give(f, item, MAX); }, full(holiday, names.slice(0, -1).join(", "), names.at(-1))]] : []),
  ];
  for (const [name, carry, refusal] of cases) {
    seconds = 90000;
    const f = join(t, event.progress(), at);
    for (const item of event.also ?? []) give(f, item);
    carry(f);
    const before = held(f), had = amount(f, first);
    await send(f, { type: "npc_option", index: npc.getIndex(), clickType: 1 });
    const told = refusals(f, await listen(f));
    assert.deepEqual(told, refusal ? [[event.where, refusal]] : [], `with ${name}`);
    if (refusal) assert.deepEqual(held(f), before, `with ${name}, nothing is given`);
    else for (const item of items) assert.equal(amount(f, item), (item === first ? had : 0) + 2, `with ${name}, two more`);
    if (name === "a full stack") {
      // They put it away and ask again.
      f.player.getInventory().deleteNumber(id(first), MAX);
      f.messages.length = 0;
      await send(f, { type: "npc_option", index: npc.getIndex(), clickType: 1 });
      assert.deepEqual(refusals(f, await listen(f)), [], "with the stack put away");
      assert.equal(amount(f, first), 2);
    }
    leave(f);
  }
  if (rows > items.length && event.key !== "anniversary-2026") {
    // Under 24 hours of play the noted rewards aren't due yet, so their stack is in nobody's way.
    seconds = 3600;
    const f = join(t, event.progress(), at);
    for (const item of event.also ?? []) give(f, item);
    give(f, first, MAX);
    const free = f.player.getInventory().getFreeSlots();
    await send(f, { type: "npc_option", index: npc.getIndex(), clickType: 1 });
    assert.deepEqual(refusals(f, await listen(f)), [], "a new account");
    assert.equal(amount(f, first), MAX);
    assert.equal(free - f.player.getInventory().getFreeSlots(), rows - items.length - (event.also?.length ?? 0), "the rest is given");
    leave(f);
  }
});

test("the 2025 Christmas event's dinner: a full stack is named instead of a table that says nothing", async t => {
  setWindow(PM, "christmas-2025", true);
  t.after(() => setWindow(PM, "christmas-2025", false));
  tick(2);
  const Progress = seasonal("Progress.ChristmasDinner"), api = { core, emitCustomEvent: PM.emitCustomEvent.bind(PM) };
  const table = seasonal("Scene.ChristmasDinner").objects().find(row => row.symbol === "xmas25_table_4").object, at = table.getLocation();
  const HAT = "cert_santa_hat", SETS = "cert_set_partyhat", CRACKER = "cert_christmas_cracker", meal = ["trout", "cabbage", "parsnips", "stuffing"];
  const slots = count => `You need ${count} more free inventory ${count === 1 ? "slot" : "slots"} to receive your Christmas event rewards.`;
  for (const [name, played, carry, refusal] of [
    ["nothing", 90000, () => {}, null],
    ["a full stack", 90000, f => give(f, HAT, MAX), full("Christmas", "noted Santa hats")],
    ["a stack one short of it", 90000, f => give(f, HAT, MAX - 1), full("Christmas", "noted Santa hats")],
    ["a stack with room for two", 90000, f => give(f, HAT, MAX - 2), null],
    ["three full stacks", 90000, f => { for (const item of [HAT, SETS, CRACKER]) give(f, item, MAX); }, full("Christmas", "noted partyhat sets, noted Santa hats", "noted Christmas crackers")],
    ["a full stack and a slot too few", 90000, f => { give(f, HAT, MAX); fill(f, 11); }, full("Christmas", "noted Santa hats")],
    ["a slot too few", 90000, f => fill(f, 11), slots(1)],
    ["no free slot", 90000, f => fill(f, 0), slots(12)],
    ["a full stack on a new account", 3600, f => give(f, HAT, MAX), null],
  ]) {
    seconds = played;
    const f = join(t, {}, [3220, 3397]);
    const step = (action, ...rest) => assert.equal(Progress[action](api, f.player, Progress.read(f.player).revision, ...rest), true, action);
    step("begin");
    for (let guest = 0; guest < 3; guest++) {
      step("greet", guest); step("seat", guest);
      step("orderDrink", "chocolate milk"); step("takeDrink", "chocolate milk"); step("serveDrink", guest);
      step("orderFood", meal[0], meal.slice(1));
      for (const item of meal) step("collect", item);
      step("cook"); step("serveMeal", guest);
    }
    carry(f);
    const before = held(f), had = amount(f, HAT);
    f.messages.length = 0;
    await send(f, { type: "object_option", id: table.getId(), x: at.getX(), y: at.getY(), clickType: 1 });
    const told = refusals(f, await listen(f, 40));
    assert.deepEqual(told, refusal ? [["chat", refusal]] : [], `with ${name}`);
    if (refusal) assert.deepEqual(held(f), before, `with ${name}, nothing is given`);
    else {
      assert.equal(Progress.read(f.player).phase, "complete", `with ${name}, dinner is served`);
      assert.equal(amount(f, HAT), had + (played < 90000 ? 0 : 2), `with ${name}`);
    }
    leave(f);
  }
});
