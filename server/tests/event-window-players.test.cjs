// Run after `yarn build`: node --test tests/event-window-players.test.cjs
// What a seasonal event's opening and end do to a player in the middle of something: its own question is over at the end, a
// talk that isn't the event's goes on, and nobody comes back from elsewhere into the event's scenery.
// Players in the running world with every plugin, the packets their client sends, whole World ticks.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("event-window-players");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const { setWindow } = require("./helpers/event-window.cjs");
const Halloween = require("../plugins/world/seasonal/Progress.AllTrickNoTreats");
const Christmas = require("../plugins/world/seasonal/Progress.ChristmasDinner");
const RandomEvents = require("../plugins/npcs/random-events/Teleports.RandomEvents");
const { riddle } = require("../plugins/world/seasonal/data/halloween-2026-scene.json");

const BOXES = [231, 217, 193, 229, 11], EVENTS = ["christmas-2025", "christmas-2026", "easter-2026", "anniversary-2026", "halloween-2024", "halloween-2025", "halloween-2026"];
let core, chemist, bartender, next = 1;
const failed = [], report = console.error;

before(async () => {
  console.error = (...line) => { if (/hook failed|^\[tasks\]/i.test(String(line[0]))) failed.push(line.join(" ")); report(...line); };
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({ timestamp: Date.now() });
  // Whatever the calendar says today, only the event under test runs.
  for (const key of EVENTS) setWindow(PM, key, false);
  const spawn = (symbol, x, y) => PM.createApi("EventWindowPlayersTest").spawnNpc({ id: core.CacheDefinitions.getNpcId(symbol), x, y, z: 0, wanderRadius: 0 });
  chemist = spawn("chemist", 2933, 3210);
  bartender = spawn("bluemoon_bartender", 3226, 3399);
});
after(() => {
  PM.emitServerShutdown({});
  console.error = report;
  assert.deepEqual(failed, [], "nothing fails on the way");
});

const tick = (count = 1) => { for (let n = 0; n < count; n++) core.World.process(); };
const send = (f, packet) => f.connection.dispatch([packet]);
const talkTo = (f, npc) => send(f, { type: "npc_option", index: npc.getIndex(), clickType: 1 });
const answer = async (f, amount) => { await send(f, { type: "dialogue_amount", amount }); tick(); };
const asked = f => MultiChatboxPrompt.getPending(f.player);
const boxOpen = f => f.player.getPacketSender().hasInputPrompt();
function join(t, attribute, value, [x, y]) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setUsername("eventplayer" + next++);
  player.setAttribute("bot-skip-persistence", true);
  player.setAttribute(attribute, value);
  player.setLocation(new core.Location(x, y, 0));
  for (const dx of [-64, 0, 64]) for (const dy of [-64, 0, 64]) core.RegionManager.loadMapFiles(x + dx, y + dy);
  assert.equal(core.World.getPlayers().add(player), true);
  player.needsPlacement = false;
  const connection = new ClientConnection(channel);
  connection.player = player;
  player.getSession().setTurnPacketProcessor(() => connection.processTurnPackets(), () => connection.hasTurnInput(), () => connection.lastQueuedWorldClick());
  t.after(() => {
    player.getPacketSender().sendInterfaceRemoval();
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.World.getPlayers().remove(player);
  });
  tick();
  core.World.wakeRegions();
  return { player, connection };
}
/** The line in the chatbox, or a menu's options; "" while there is neither. */
function line(f) {
  if (asked(f)) return asked(f).options.join(" / ");
  if (!BOXES.some(group => f.player.getPacketSender().isChatboxInterface(group))) return "";
  const current = f.player.getDialogueManager().getCurrent(), words = current?.getText?.() ?? current?.text ?? current?.lines ?? "";
  return (Array.isArray(words) ? words.join(" ") : String(words)).replace(/<br>/g, " ").replace(/\s+/g, " ");
}
async function goOn(f, option = 1) {
  if (asked(f)) return send(f, { type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: option });
  const group = BOXES.find(value => f.player.getPacketSender().isChatboxInterface(value));
  if (group !== undefined) await send(f, { type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 });
}
/** Reads on, with the first answer to every menu, until `done`. Returns the lines. */
async function readUntil(f, done) {
  const lines = [];
  for (let n = 0; n < 200; n++) {
    if (line(f) && lines.at(-1) !== line(f)) lines.push(line(f));
    if (done()) return lines;
    await goOn(f);
    tick();
  }
  assert.fail(`nothing came of it: "${lines.at(-1)}"`);
}
const between = { "never opens again": () => {}, "opens again at once": () => setWindow(PM, "halloween-2026", true),
  "opens again a tick later": () => { tick(); setWindow(PM, "halloween-2026", true); }, "opens again five ticks later": () => { tick(5); setWindow(PM, "halloween-2026", true); } };

function atTheRiddle(t) {
  setWindow(PM, "halloween-2026", true);
  t.after(() => setWindow(PM, "halloween-2026", false));
  tick(2);
  return join(t, Halloween.PROGRESS_ATTRIBUTE, { ...Halloween.initial(), stage: Halloween.STAGE.RIDDLE, smashed: 255, spooked: 31 }, [2933, 3209]);
}
const stage = f => Object.keys(Halloween.STAGE).find(key => Halloween.STAGE[key] === Halloween.read(f.player).stage);

for (const [name, reopen] of Object.entries(between)) test(`the 2026 Halloween event ends while the Chemist's riddle is asked, and ${name}: the box closes and an answer counts for nothing`, async t => {
  const f = atTheRiddle(t);
  await talkTo(f, chemist);
  await readUntil(f, () => boxOpen(f));
  setWindow(PM, "halloween-2026", false);
  assert.equal(boxOpen(f), false, "the event's question is over");
  reopen();
  await answer(f, riddle.answer);
  tick(2);
  assert.equal(stage(f), "RIDDLE");
  assert.equal(line(f), "");
  // Asked again while the event runs, the same answer is right.
  setWindow(PM, "halloween-2026", true);
  await talkTo(f, chemist);
  await readUntil(f, () => boxOpen(f));
  await answer(f, riddle.answer);
  assert.equal(stage(f), "ONIONS");
});

test("a number box that isn't the riddle's stays open when the 2026 Halloween event ends", async t => {
  const f = atTheRiddle(t), given = [];
  await talkTo(f, chemist);
  await readUntil(f, () => boxOpen(f));
  // Another box takes the riddle's place, as a "Withdraw-X" does.
  f.player.setEnteredAmountAction({ execute: amount => given.push(amount) });
  f.player.getPacketSender().sendEnterAmountPrompt("Enter amount:");
  tick();
  setWindow(PM, "halloween-2026", false);
  assert.equal(boxOpen(f), true);
  await answer(f, 5);
  assert.deepEqual(given, [5]);
  assert.equal(stage(f), "RIDDLE");
});

const DINNER = "christmas-2025", PINT = "A glass of your finest ale please.";
/** Beside the Blue Moon Inn's bartender during the 2025 Christmas event, whose greeting comes before his usual menu. */
function atTheBar(t, coins = 0) {
  setWindow(PM, DINNER, true);
  t.after(() => setWindow(PM, DINNER, false));
  tick(2);
  const f = join(t, Christmas.PROGRESS_ATTRIBUTE, Christmas.initial(), [3226, 3398]);
  if (coins) f.player.getInventory().addItem(new core.Item(core.ItemIdentifiers.COINS, coins));
  return f;
}
const carried = (f, item) => f.player.getInventory().getAmount(core.ItemIdentifiers[item]);

test("the 2025 Christmas event ends while the bartender talks about his usual business: he goes on, and sells the beer once", async t => {
  for (const boxes of [1, 2]) {
    const f = atTheBar(t, 10);
    await talkTo(f, bartender);
    await readUntil(f, () => Boolean(asked(f)));
    assert.equal(asked(f).options[0], PINT);
    await goOn(f);
    tick();
    for (let n = 1; n < boxes; n++) { await goOn(f); tick(); }
    const words = line(f);
    assert.ok(words, "his usual talk is open");
    setWindow(PM, DINNER, false);
    assert.equal(line(f), words, "it stays");
    tick(3);
    assert.equal(line(f), words);
    await readUntil(f, () => !line(f));
    assert.deepEqual([carried(f, "BEER"), carried(f, "COINS")], [1, 8], `ended at box ${boxes}`);
  }
});

test("the end of the 2025 Christmas event leaves the bartender's further questions open", async t => {
  const f = atTheBar(t);
  await talkTo(f, bartender);
  await readUntil(f, () => Boolean(asked(f)));
  await goOn(f, 2);
  tick();
  await readUntil(f, () => Boolean(asked(f)));
  const { options } = asked(f);
  setWindow(PM, DINNER, false);
  assert.deepEqual(asked(f)?.options, options);
  await goOn(f, 1);
  tick();
  assert.equal(line(f), options[0]);
});

test("the bartender's Christmas greeting closes when the 2025 Christmas event ends", async t => {
  const f = atTheBar(t);
  await talkTo(f, bartender);
  for (let n = 0; n < 10 && !line(f); n++) tick();
  assert.match(line(f), /festive rush/);
  setWindow(PM, DINNER, false);
  assert.equal(line(f), "");
  await talkTo(f, bartender);
  for (let n = 0; n < 10 && !line(f); n++) tick();
  assert.equal(line(f), "What can I do yer for?");
});

const MIME_BUTTONS = 188, FIRST_BUTTON = 2, MIME_EMOTES = ["Think", "Laugh", "Climb rope", "Glass box", "Cry", "Dance", "Lean", "Glass wall"];
/** Goes with the Mime, copies him four times and is sent back; `away` runs on his stage. */
async function mimeShow(f, away) {
  const list = { events: [] };
  PM.emitCustomEvent("random-events:list", list);
  PM.emitCustomEvent("random-events:start", { player: f.player, index: list.events.findIndex(({ name }) => /mime/i.test(name)) });
  tick(3);
  await talkTo(f, [...core.World.getNpcs()].find(npc => npc?.isRegistered() && npc.getOwner?.() === f.player));
  await readUntil(f, () => RandomEvents.hasSession(f.player));
  away();
  for (let n = 0; n < 400 && RandomEvents.hasSession(f.player); n++) {
    const { data } = RandomEvents.sessionOf(f.player), childId = FIRST_BUTTON + MIME_EMOTES.indexOf(data.emote?.name);
    if (data.phase === "intro") await goOn(f);
    if (data.phase === "answering") await send(f, { type: "widget_action", widgetId: (MIME_BUTTONS << 16) | childId, groupId: MIME_BUTTONS, childId, buttonNum: 1, simple: true });
    tick();
  }
  assert.equal(RandomEvents.hasSession(f.player), false, "the show is over");
  tick(2);
}
const at = f => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];

for (const [name, key, from, beside] of [
  ["2026 Halloween event", "halloween-2026", [2971, 3213], [2972, 3214]],
  ["2026 Christmas event", "christmas-2026", [3215, 3408], [3214, 3407]],
  ["birthday event", "anniversary-2026", [2945, 3388], [2944, 3387]],
]) test(`a player who is with the Mime when the ${name} opens comes back beside its scenery, not into it`, async t => {
  t.after(() => setWindow(PM, key, false));
  const f = join(t, "event-window-players", true, from);
  await mimeShow(f, () => {});
  assert.deepEqual(at(f), [...from, 0], "back where they were while there is no event");
  await mimeShow(f, () => setWindow(PM, key, true));
  assert.deepEqual(at(f), [...beside, 0]);
});
