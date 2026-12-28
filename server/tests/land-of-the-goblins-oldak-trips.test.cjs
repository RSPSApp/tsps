// Run after `yarn build`: node --test tests/land-of-the-goblins-oldak-trips.test.cjs
// Land of the Goblins: Oldak's trips to the Goblin Cave. The first is free and takes Zanik along (rsprox 1694, revision
// 226, ticks 558-569: the chat closes, the sphere-break animation, spot animation and sound, Zanik's own, and the
// arrival at 2610,9807 11 ticks later, when the stage moves to 10). After it, "Can you teleport me to the temple
// again?" costs two law runes and a piece of molten glass, paid on "Okay." with "Never mind, I'll walk." to decline
// (Transcript:Land of the Goblins), and gives no sphere. Real engine: every plugin loaded, a real Player, the
// transcripts through Talk-to and the client's packets through ClientConnection.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, afterEach, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");

let core;
let I;
let index = 9600;
const cleanups = [];
const OLDAK = 11384;
const ZANIK = 11260;
const LAB = [2704, 5366, 0];
const ARRIVAL = [2610, 9807, 0];
const BITS = "quest.land_of_the_goblins.bits";
const ASKED_OLDAK = 1 << 4;
const AGAIN = "Can you teleport me to the temple again?";
const PRICE = "I can, but I can't afford to keep doing it for free. If you get me two law runes and a piece of molten glass, I'll make a sphere to take you there.";

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));
afterEach(() => {
  while (cleanups.length) cleanups.pop()();
});

function actor({ stage, bits = 0, items = [] }) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(index++);
  p.setUsername("trip" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  core.RegionManager.loadMapFiles(LAB[0], LAB[1]);
  p.setLocation(new core.Location(...LAB));
  p.needsPlacement = false;
  p.setAttribute("quest.land_of_the_goblins.stage", stage);
  p.setAttribute(BITS, bits);
  p.setAttribute("quest.another_slice_of_ham.stage", 11);
  p.setAttribute("land-of-the-goblins:migration", 3); // a current save: its stages are not an old one's
  items.forEach((item, slot) => p.getInventory().setItem(slot, item));
  const connection = new ClientConnection(channel);
  connection.player = p;
  const npc = core.NPC.create(OLDAK, new core.Location(LAB[0] - 1, LAB[1] + 1, 0));
  npc.isRegistered = () => true;
  const lines = [];
  const messages = [];
  const sounds = [];
  const animations = [];
  const graphics = [];
  const sender = p.getPacketSender();
  const wrap = (target, name, record) => {
    const original = target[name].bind(target);
    target[name] = (...args) => { record(...args); return original(...args); };
  };
  wrap(sender, "sendString", (text, uid) => { if ([(231 << 16) | 6, (217 << 16) | 6].includes(uid)) lines.push(String(text)); });
  wrap(sender, "sendMessage", (text) => messages.push(String(text)));
  wrap(sender, "sendSoundEffect", (id, _loops, delay) => sounds.push([id, delay]));
  wrap(p, "performAnimation", (a) => animations.push(a ? [a.getId(), a.getDelay?.() ?? a.delay] : null));
  wrap(p, "performGraphic", (g) => graphics.push(g ? [g.getId(), g.getDelay?.() ?? g.delay] : null));
  PM.emitPlayerLogin({ player: p, username: p.getUsername() });
  cleanups.push(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.closeInterruptibleInterfaces();
    core.TaskManager.cancelTasks(p);
    core.TaskManager.cancelTasks(p.getIndex());
    p.setRegistered(false);
  });
  const send = async (packet) => { await connection.dispatch([packet]); connection.processTurnPackets(); };
  const next = () => send({ type: "dialogue_continue", widgetId: (sender.getChatboxGroupId() << 16) | 5, childIndex: -1 });
  async function choose(text) {
    for (let n = 0; n < 30 && p.getDialogueManager().getCurrent() && !MultiChatboxPrompt.getPending(p); n++) await next();
    const prompt = MultiChatboxPrompt.getPending(p);
    assert.ok(prompt?.options.includes(text), `"${text}" offered: ${JSON.stringify(prompt?.options)} (lines ${JSON.stringify(lines)})`);
    await send({ type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: prompt.options.indexOf(text) + 1 });
    return prompt;
  }
  async function toMenuOrEnd() {
    for (let n = 0; n < 30 && p.getDialogueManager().getCurrent() && !MultiChatboxPrompt.getPending(p); n++) await next();
    return MultiChatboxPrompt.getPending(p)?.options ?? null;
  }
  const talkTo = () => PM.emitNpcInteraction({ player: p, npc, npcId: OLDAK, action: "Talk-to", clickType: 1, handled: false });
  const zanik = () => [...core.World.getNpcs()].find((other) => other?.getId?.() === ZANIK && other.getOwner?.() === p);
  return { p, inv: p.getInventory(), lines, messages, sounds, animations, graphics, next, choose, toMenuOrEnd, talkTo, zanik,
    count: (id) => p.getInventory().getAmount(id), stage: () => p.getAttribute("quest.land_of_the_goblins.stage"),
    at: () => [p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()] };
}

const item = (id, amount) => new core.Item(id, amount);
const tick = (n) => { for (let i = 0; i < n; i++) core.TaskManager.process(); };
const chatOpen = (f) => f.p.getPacketSender().getChatboxGroupId() >= 0 || !!MultiChatboxPrompt.getPending(f.p);

/** Talks to Oldak and asks for the trip again; returns the options offered after his price. */
async function askAgain(f) {
  f.talkTo();
  await f.choose(AGAIN);
  return f.toMenuOrEnd();
}

/** The captured sphere break: the animation, spot animation and sound with client delay 22, the sound again without. */
function assertTripStarts(f) {
  assert.deepEqual(f.animations[0], [6064, 22]);
  assert.deepEqual(f.graphics[0], [1034, 22]);
  assert.deepEqual(f.sounds.filter(([id]) => id === 3496), [[3496, 22], [3496, 0]]);
  assert.equal(chatOpen(f), false, "the chat closes on the click");
}

test("the free trip: Zanik's \"I'm ready.\" breaks the spheres, and the player and Zanik arrive 11 ticks later at stage 10 (rsprox 1694)", async () => {
  const f = actor({ stage: 8 });
  const zanik = f.zanik();
  assert.ok(zanik, "Zanik waits in the lab");
  const zanikAnimations = [];
  const zanikGraphics = [];
  const animate = zanik.performAnimation.bind(zanik);
  const graphic = zanik.performGraphic.bind(zanik);
  zanik.performAnimation = (a) => { zanikAnimations.push(a.getId()); return animate(a); };
  zanik.performGraphic = (g) => { zanikGraphics.push(g.getId()); return graphic(g); };
  PM.emitNpcInteraction({ player: f.p, npc: zanik, npcId: ZANIK, action: "Talk-to", clickType: 1, handled: false });
  await f.choose("I'm ready.");
  await f.toMenuOrEnd();
  assertTripStarts(f);
  assert.deepEqual(zanikAnimations, [6084]);
  assert.deepEqual(zanikGraphics, [1034]);
  tick(10);
  assert.deepEqual(f.at(), LAB, "still in the lab on the 10th tick");
  assert.equal(f.stage(), 8);
  tick(1);
  assert.deepEqual(f.at(), ARRIVAL);
  assert.equal(f.stage(), 10);
  tick(2);
  assert.equal(f.animations.filter((a) => a?.[0] === 65535).length, 1, "the animation reset is sent once (rsprox 1694 ticks 569-570)");
  assert.deepEqual(f.zanik() ? null : "gone", "gone", "the lab Zanik is gone");
  const arrived = core.NPC.ownedBy(f.p).find((npc) => npc.getId() === 11261);
  assert.deepEqual([arrived?.getLocation().getX(), arrived?.getLocation().getY()], [2611, 9807], "Zanik arrives beside the player");
  assert.equal(arrived.getFace().getDirection(), core.Direction.WEST, "facing west, towards the player (rsprox 1694 tick 569)");
  for (const guard of core.NPC.ownedBy(f.p).filter((npc) => [11314, 11315].includes(npc.getId()))) {
    assert.equal(guard.getFace().getDirection(), core.Direction.SOUTH, "the other quest NPCs keep the default facing");
  }
  assert.equal(core.NPC.ownedBy(f.p).filter((npc) => [11314, 11315].includes(npc.getId())).length, 2, "both entrance guards");
});

test("Oldak's Talk-to at stage 8 gives the same \"I'm ready.\" and the same free trip", async () => {
  const f = actor({ stage: 8 });
  f.talkTo();
  await f.choose("I'm ready.");
  await f.toMenuOrEnd();
  assertTripStarts(f);
  tick(11);
  assert.deepEqual(f.at(), ARRIVAL);
  assert.equal(f.stage(), 10);
});

for (const [stage, bits, name] of [
  [10, 0, "before entering the temple"],
  [12, 0, "the first talk after the guards refused"],
  [12, ASKED_OLDAK, "after the guards, again"],
  [14, 0, "after the Makeover Mage"],
  [18, 0, "in the Temple of Tribes"],
  [30, 0, "after the test"],
]) {
  test(`the paid trip ${name}: the price, then "Okay." pays two law runes and a glass and gives no sphere`, async () => {
    const f = actor({ stage, bits, items: [item(I.LAW_RUNE, 5), item(I.MOLTEN_GLASS, 1), item(I.MOLTEN_GLASS, 1)] });
    const options = await askAgain(f);
    assert.ok(f.lines.includes(PRICE), JSON.stringify(f.lines));
    assert.deepEqual(options, ["Okay.", "Never mind, I'll walk."]);
    assert.equal(f.count(I.LAW_RUNE), 5, "nothing is paid before \"Okay.\"");
    assert.deepEqual(f.at(), LAB, "no trip before \"Okay.\"");
    await f.choose("Okay.");
    assertTripStarts(f);
    assert.equal(f.count(I.LAW_RUNE), 3);
    assert.equal(f.count(I.MOLTEN_GLASS), 1);
    assert.equal(f.count(I.DORGESH_KAAN_SPHERE), 0, "no sphere to keep");
    tick(11);
    assert.deepEqual(f.at(), ARRIVAL);
    assert.equal(f.stage(), stage, "the stage stays");
    assert.deepEqual(f.messages, []);
  });
}

test("\"Never mind, I'll walk.\" pays nothing and stays", async () => {
  const f = actor({ stage: 14, items: [item(I.LAW_RUNE, 2), item(I.MOLTEN_GLASS, 1)] });
  await askAgain(f);
  await f.choose("Never mind, I'll walk.");
  await f.toMenuOrEnd();
  assert.equal(f.lines.at(-1), "Never mind, I'll walk.");
  tick(12);
  assert.equal(f.count(I.LAW_RUNE), 2);
  assert.equal(f.count(I.MOLTEN_GLASS), 1);
  assert.deepEqual(f.at(), LAB);
});

test("without the materials the player goes to get them, with no game message and no trip", async () => {
  for (const items of [[], [item(I.LAW_RUNE, 1), item(I.MOLTEN_GLASS, 1)], [item(I.LAW_RUNE, 4)]]) {
    const f = actor({ stage: 14, items });
    const options = await askAgain(f);
    assert.equal(options, null, "no Okay menu");
    assert.equal(f.lines.at(-1), "I'll have to go get some law runes and molten glass then.");
    assert.deepEqual(f.messages, []);
    tick(12);
    assert.deepEqual(f.at(), LAB);
  }
});

test("noted molten glass pays for the trip too, the unnoted first", async () => {
  const f = actor({ stage: 12, items: [item(I.LAW_RUNE, 4), item(I.MOLTEN_GLASS_2, 3)] });
  await askAgain(f);
  await f.choose("Okay.");
  assert.equal(f.count(I.MOLTEN_GLASS_2), 2);
  assert.equal(f.count(I.LAW_RUNE), 2);
  const g = actor({ stage: 12, items: [item(I.LAW_RUNE, 4), item(I.MOLTEN_GLASS, 1), item(I.MOLTEN_GLASS_2, 3)] });
  await askAgain(g);
  await g.choose("Okay.");
  assert.equal(g.count(I.MOLTEN_GLASS), 0);
  assert.equal(g.count(I.MOLTEN_GLASS_2), 3);
});

test("materials gone by \"Okay.\": no trip and nothing taken", async () => {
  const f = actor({ stage: 14, items: [item(I.LAW_RUNE, 2), item(I.MOLTEN_GLASS, 1)] });
  await askAgain(f);
  f.inv.delete(I.MOLTEN_GLASS, 1);
  await f.choose("Okay.");
  tick(12);
  assert.deepEqual(f.at(), LAB);
  assert.equal(f.count(I.LAW_RUNE), 2);
  assert.equal(chatOpen(f), false);
});
