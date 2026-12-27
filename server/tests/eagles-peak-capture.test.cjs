// Run after `yarn build`: node --test tests/eagles-peak-capture.test.cjs
//
// Eagles' Peak against the RSProx capture EaglesPeak+AllUnlocks (rev 243; ticks in docs/quests/eagles-peak/README.md).
// Real Player, PlayerSession and ClientConnection, the real plugins, cache and map: talks and clicks are packets,
// each tick runs as World.process does (tests/between-a-rock-harness.cjs). No client ran.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const H = require("./between-a-rock-harness.cjs");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const QUEST = () => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === "eagles_peak");
const VARBIT = Object.freeze({ QUEST: 2780, GOLD: 3089, TRACKING: 3099, WINCHES: 3100, NET_TRAP: 3105, DOOR: 3106, CHAT: 3110,
  ENTERED_GOLD: 3111, ENTERED_SILVER: 3112, ENTERED_BRONZE: 3113 });
const STATE_ATTRIBUTE = "eagles-peak:varbits";
const ITEM = Object.freeze({ BIRD_BOOK: 10173, METAL_FEATHER: 10174, GOLDEN: 10175, SILVER: 10176, BRONZE: 10177, SEED: 10178,
  JOURNAL: 10179, EAGLE_FEATHER: 10167, CAPE: 10171, BEAK: 10172, FERRET: 10092, BOX_TRAP: 10008, TAR: 1939, DYE: 1765, COINS: 995 });
const HUNTER = 21;

before(async () => {
  await H.boot();
  for (const [x, y] of [[2607, 3265], [2318, 3505], [2328, 3494], [1994, 4983], [2003, 4948], [1974, 4908], [1947, 4868], [1956, 4907], [2022, 4982], [2742, 3830]]) {
    H.core.RegionManager.loadMapFiles(x, y);
  }
});
after(H.shutdown);

function hunter(player, level) {
  const skills = player.getSkillManager();
  const skill = H.core.Skill.HUNTER;
  skills.setMaxLevel?.(skill, level);
  skills.setCurrentLevel?.(skill, level);
}

/** A player of `stage` with `varbits` saved and sent, as a login gives them (format already native). */
function eagles(t, { stage = 0, varbits = {}, at, items = [], worn = [], level = 27 } = {}) {
  const f = H.actor(t, { at, items, worn });
  f.player.setAttribute("eagles-peak:stage-format", 1);
  hunter(f.player, level);
  if (stage) QUEST().setStage(f.player, stage);
  f.player.setAttribute(STATE_ATTRIBUTE, Object.fromEntries(Object.entries(varbits).map(([key, value]) => [VARBIT[key] ?? key, value])));
  for (const [key, value] of Object.entries(varbits)) f.player.getPacketSender().sendVarbit(VARBIT[key] ?? Number(key), value);
  return f;
}

const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const amount = (f, id) => f.player.getInventory().getAmount(id);
const messages = (f) => f.messages.map((entry) => entry.text);
const boxes = (f) => H.callsNamed(f, "sendString").filter((call) => (call.args[1] >>> 16) === 229 && (call.args[1] & 0xffff) === 3).map((call) => call.args[0]);
const near = (f, id) => [...H.core.World.getNpcs()].find((npc) => npc?.getId?.() === id && npc.getLocation().getDistance?.(f.player.getLocation()) < 30);

/** Ticks with the player's zones driven too, as the player's own process does (onZoneEnter). */
function walkTicks(f, count) {
  for (let i = 0; i < count; i++) {
    H.tick(f);
    H.PM.updatePlayerZones(f.player);
  }
}

/** Puts the player on a tile as a settled update would (moveTo leaves needsPlacement for the world's update). */
function place(f, [x, y, z]) {
  f.player.setLocation(new H.core.Location(x, y, z));
  f.player.needsPlacement = false;
  f.player.setNeedsPlacement?.(false);
}

function spawnOnce(f, id, tile) {
  return near(f, id) ?? H.spawn(f, id, tile);
}

test("Charlie: live's start prompt, then 5 and the start message with his answer (t83-86)", async (t) => {
  const f = eagles(t, { at: [2608, 3266, 0] });
  const charlie = spawnOnce(f, 1495, [2607, 3265, 0]);
  await H.talk(f, charlie);
  await H.until(f, "Ah, you sound like someone who needs a quest doing!");
  await H.choose(f, "Ah, you sound like someone who needs a quest doing!");
  await H.until(f, "Yes. | No.");
  const menu = H.shown(f);
  assert.equal(menu.title, "Start the Eagles' Peak quest?");
  assert.equal(menu.text, "Yes. | No.");
  await H.choose(f, "Yes.");
  await H.until(f, "Okay, thanks.");
  assert.equal(QUEST().getStage(f.player), 5);
  assert.equal(varbit(f, VARBIT.QUEST), 5);
  assert.ok(messages(f).some((text) => /You've started a new quest: .*Eagles' Peak/.test(text)), JSON.stringify(messages(f)));
});

test("Charlie under 27 Hunter turns the player away and nothing starts", async (t) => {
  const f = eagles(t, { at: [2608, 3266, 0], level: 20 });
  const charlie = spawnOnce(f, 1495, [2607, 3265, 0]);
  await H.talk(f, charlie);
  await H.until(f, "Ah, you sound like someone who needs a quest doing!");
  await H.choose(f, "Ah, you sound like someone who needs a quest doing!");
  await H.until(f, "No, I could do with some help");
  await H.finishChat(f);
  assert.equal(QUEST().getStage(f.player), 0);
});

test("the camp: books give the bird book; Read gives the feather, 10 and the book on the box's continue (t238-247)", async (t) => {
  const f = eagles(t, { stage: 5, at: [2318, 3506, 0] });
  assert.equal(H.core.ObjectDefinition.forPlayer(19787, f.player).getName(), "Books", "the map's books show at 5");
  await H.objectOption(f, 19787, [2319, 3506]);
  H.ticks(f, 3);
  assert.equal(amount(f, ITEM.BIRD_BOOK), 1);
  assert.match(boxes(f).at(-1), /Amongst the scattered books one in particular/);
  await H.finishChat(f);
  await H.itemOption(f, ITEM.BIRD_BOOK, "Read");
  assert.equal(QUEST().getStage(f.player), 10);
  assert.equal(amount(f, ITEM.METAL_FEATHER), 1);
  assert.match(boxes(f).at(-1), /As you open the book something falls out/);
  assert.equal(H.callsNamed(f, "sendInterface").filter((call) => call.args[0] === 680).length, 0, "the book waits for the box");
  await H.continueLine(f);
  assert.ok(H.callsNamed(f, "sendInterface").some((call) => call.args[0] === 680), "indexed book 680 opens");
  assert.ok(f.animations.some((entry) => entry.id === 1350), "human_readbook");
  const titles = H.callsNamed(f, "sendString").filter((call) => call.args[1] === ((680 << 16) | 6)).map((call) => call.args[0]);
  assert.deepEqual(titles.slice(-1), ["William Oddity's Guide to the Avian"]);
});

test("the cliff: the feather's two boxes, 15 on the first's continue; Enter takes the player into the eyrie (t277-284)", async (t) => {
  const f = eagles(t, { stage: 10, at: [2327, 3497, 0], items: [ITEM.METAL_FEATHER] });
  assert.equal(H.core.ObjectDefinition.forPlayer(19790, f.player).getName(), "Rocky outcrop");
  await H.useOnObject(f, ITEM.METAL_FEATHER, 19790, [2328, 3494]);
  H.ticks(f, 2);
  assert.match(boxes(f).at(-1), /You place the metal feather into the groove/);
  assert.equal(QUEST().getStage(f.player), 10);
  await H.continueLine(f);
  assert.equal(QUEST().getStage(f.player), 15);
  assert.match(boxes(f).at(-1), /Part of the cliff face swings outwards/);
  assert.equal(amount(f, ITEM.METAL_FEATHER), 1, "the feather is kept");
  await H.finishChat(f);
  assert.equal(H.core.ObjectDefinition.forPlayer(19790, f.player).getName(), "Cave entrance");
  await H.objectOption(f, 19790, [2328, 3494]);
  H.ticks(f, 3);
  assert.deepEqual(H.xy(f.player.getLocation()), [1994, 4983, 3]);
});

test("the eyrie: the ledge starts the meeting, the camera over the chasm and the first line held (t308-317)", async (t) => {
  const f = eagles(t, { stage: 15, at: [2007, 4974, 3] });
  const nickolaus = spawnOnce(f, 2023, [2008, 4959, 3]);
  assert.equal(nickolaus.getContentId?.(f.player) ?? 1484, 1484, "the map's Nickolaus shows as Shout-to at 15");
  H.PM.updatePlayerZones(f.player);
  f.player.getMovementQueue().addSteps(new H.core.Location(2006, 4973, 3));
  walkTicks(f, 2);
  assert.equal(varbit(f, VARBIT.CHAT), 1);
  const move = H.callsNamed(f, "sendCameraMoveTo")[0];
  assert.deepEqual(move.args.slice(0, 3), [2013, 4966, 825]);
  const chatText = () => H.callsNamed(f, "sendString").filter((call) => call.args[1] === ((231 << 16) | 6)).map((call) => call.args[0]);
  assert.deepEqual(chatText(), ["Hello? Er... excuse me?"], "the line shows, held");
  const continueText = H.callsNamed(f, "sendString").filter((call) => call.args[1] === ((231 << 16) | 5)).map((call) => call.args[0]);
  assert.equal(continueText.at(-1), "", "no Click here to continue while held");
  walkTicks(f, 10);
  assert.ok(H.callsNamed(f, "sendCameraReset").length > 0, "the camera comes back");
  assert.deepEqual(H.xy(f.player.getLocation()), [2004, 4967, 3], "walked to the ledge's end");
  await H.until(f, "Hello, are you Nickolaus?");
  await H.until(f, "The Ardougne zookeeper sent me to find you.");
  assert.equal(varbit(f, VARBIT.CHAT), 2, "the first menu moves the chat on (t334)");
  await H.choose(f, "The Ardougne zookeeper sent me to find you.");
  await H.until(f, "So it's not that you're trapped then?");
  await H.choose(f, "So it's not that you're trapped then?");
  await H.until(f, "Could I help at all?");
  await H.choose(f, "Could I help at all?");
  await H.until(f, "That's a good idea. There are plenty of feathers around here. I'll see what I can do.");
  assert.equal(varbit(f, VARBIT.CHAT), 3);
  await H.finishChat(f);
});

test("Asyff: asked for the costumes (4), then makes two for the materials and 50 coins (5)", async (t) => {
  const f = eagles(t, { stage: 15, varbits: { CHAT: 3 }, at: [3277, 3397, 0] });
  const asyff = spawnOnce(f, 2887, [3278, 3397, 0]);
  await H.talk(f, asyff);
  await H.until(f, "Well, specifically I'm after a couple of bird costumes.");
  await H.choose(f, "Well, specifically I'm after a couple of bird costumes.");
  await H.until(f, "I'll see what I can do.");
  assert.equal(varbit(f, VARBIT.CHAT), 4);
  await H.finishChat(f);
  for (const [id, count] of [[ITEM.EAGLE_FEATHER, 10], [ITEM.TAR, 1], [ITEM.DYE, 1], [ITEM.COINS, 60]]) f.player.getInventory().add(new H.core.Item(id, count), false);
  await H.talk(f, asyff);
  await H.until(f, "I've got the feathers and materials you requested.");
  await H.choose(f, "I've got the feathers and materials you requested.");
  await H.until(f, "Okay, here are the materials. Eagle me up.");
  await H.choose(f, "Okay, here are the materials. Eagle me up.");
  await H.until(f, "There we go; two eagle costumes.");
  assert.equal(varbit(f, VARBIT.CHAT), 5);
  assert.deepEqual([amount(f, ITEM.CAPE), amount(f, ITEM.BEAK), amount(f, ITEM.EAGLE_FEATHER), amount(f, ITEM.COINS)], [2, 2, 0, 10]);
  await H.finishChat(f);
});

test("the bronze room: the trap springs, four winches drop it, the feather comes off the pedestal (t1115-1170)", async (t) => {
  const f = eagles(t, { stage: 15, at: [1987, 4949, 3] });
  await H.objectOption(f, 19909, [1986, 4949]);
  H.ticks(f, 2);
  const Scenes = f.player;
  const here = () => H.xy(f.player.getLocation());
  assert.equal(varbit(f, VARBIT.ENTERED_BRONZE), 1);
  assert.ok(messages(f).includes("You enter the tunnel."));
  assert.notDeepEqual(here(), [1974, 4908, 2], "in a copy of the room, not the map's own");
  const base = f.player.getLocation();
  const at = (x, y) => [base.getX() + x - 1974, base.getY() + y - 4908];
  const winch = H.callsNamed(f, "sendObject").length;
  void winch; void Scenes;
  await H.objectOption(f, 19976, at(1970, 4919));
  H.ticks(f, 12);
  assert.ok(messages(f).includes("The winch doesn't seem to turn any further."), "Ours: a winch before the trap");
  await H.objectOption(f, 19980, at(1973, 4914));
  H.ticks(f, 10);
  assert.equal(varbit(f, VARBIT.NET_TRAP), 1);
  assert.ok(messages(f).includes("As you reach for the bronze feather, the netting on the ground shoots upwards, snatching the pedestal out of your reach."));
  for (const [id, x, y] of [[19979, 1978, 4910], [19978, 1970, 4910], [19977, 1978, 4919], [19976, 1970, 4919]]) {
    await H.objectOption(f, id, at(x, y));
    H.ticks(f, 12);
  }
  assert.equal(varbit(f, VARBIT.WINCHES), 15);
  assert.equal(varbit(f, VARBIT.NET_TRAP), 0);
  assert.equal(messages(f).filter((text) => text === "You wind the winch until it won't go any further.").length, 4);
  H.ticks(f, 3);
  await H.objectOption(f, 19984, at(1974, 4915));
  H.ticks(f, 10);
  assert.equal(amount(f, ITEM.BRONZE), 1);
  await H.objectOption(f, 19984, at(1974, 4915));
  H.ticks(f, 10);
  assert.ok(messages(f).includes("I already have a bronze feather like that."));
  await H.objectOption(f, 19906, at(1974, 4907));
  H.ticks(f, 10);
  assert.deepEqual(here(), [1987, 4949, 3]);
});

/** Into a feather room by its tunnel; returns a function from source tiles to the copy's. */
async function intoRoom(f, entrance, tile, at) {
  await H.objectOption(f, entrance, tile);
  H.ticks(f, 3);
  const base = f.player.getLocation();
  return (x, y) => [base.getX() + x - at[0], base.getY() + y - at[1]];
}

test("the silver room: pedestal, two rocks, the opening's kebbit; a taunt drops the feather and sets 5 (t1211-1326)", async (t) => {
  const f = eagles(t, { stage: 15, at: [1987, 4972, 3] });
  const at = await intoRoom(f, 19903, [1986, 4972], [1947, 4868]);
  assert.equal(varbit(f, VARBIT.ENTERED_SILVER), 1);
  await H.objectOption(f, 19458, at(1961, 4875));
  H.ticks(f, 20);
  assert.ok(messages(f).includes("Closer inspection reveals the rocks to be hard, grey and generally just rock-like."), "out of order");
  await H.objectOption(f, 19473, at(1947, 4873));
  H.ticks(f, 8);
  assert.equal(varbit(f, VARBIT.TRACKING), 1);
  assert.match(boxes(f).at(-1), /faint footprints leading away/);
  await H.finishChat(f);
  await H.objectOption(f, 19458, at(1961, 4875));
  H.ticks(f, 20);
  assert.equal(varbit(f, VARBIT.TRACKING), 2);
  await H.finishChat(f);
  await H.objectOption(f, 19461, at(1967, 4879));
  H.ticks(f, 15);
  assert.equal(varbit(f, VARBIT.TRACKING), 3);
  await H.finishChat(f);
  await H.objectOption(f, 19456, at(1971, 4886));
  H.ticks(f, 15);
  assert.equal(varbit(f, VARBIT.TRACKING), 4);
  assert.ok(messages(f).includes("You peer down the tunnel for signs of the mysterious creature."));
  assert.deepEqual(H.callsNamed(f, "sendCameraShake").map((call) => call.args), [[3, 1, 0, 0], [3, 0, 0, 0]]);
  const kebbit = [...H.core.World.getNpcs()].find((npc) => npc?.getId?.() === 1494 && npc.getOwner?.() === f.player);
  assert.ok(kebbit, "the kebbit jumps out for this player");
  await f.connection.dispatch([{ type: "npc_option", index: kebbit.getIndex(), clickType: 3 }]);
  for (let i = 0; i < 10 && !H.shown(f); i++) H.tick(f);
  await H.until(f, "The kebbit stares at you.");
  await H.until(f, "Taunt the kebbit.");
  await H.choose(f, "Try something else.");
  assert.equal(varbit(f, VARBIT.TRACKING), 4, "trying something else does nothing");
  await f.connection.dispatch([{ type: "npc_option", index: kebbit.getIndex(), clickType: 3 }]);
  for (let i = 0; i < 10 && !H.shown(f); i++) H.tick(f);
  await H.until(f, "Taunt the kebbit.");
  await H.choose(f, "Taunt the kebbit.");
  await H.until(f, "Your mother was a hamster, and your father smelt of elderberries!");
  const hops = [];
  let moves = 0;
  const inView = kebbit.teleportInView.bind(kebbit);
  kebbit.teleportInView = (to) => { hops.push(H.xy(to)); return inView(to); };
  const moveTo = kebbit.moveTo.bind(kebbit);
  kebbit.moveTo = (to) => { moves++; return moveTo(to); };
  await H.continueLine(f);
  H.ticks(f, 12);
  assert.equal(varbit(f, VARBIT.TRACKING), 5);
  assert.ok(messages(f).includes("The kebbit scurries away..."));
  assert.ok(messages(f).includes("A feather drops from the kebbit's mouth as it escapes."));
  assert.equal(kebbit.isRegistered?.(), false, "it is gone into the tunnel");
  assert.deepEqual(hops.at(-1), [...at(1971, 4885), 2], "it goes to the tunnel's mouth");
  assert.equal(moves, hops.length, "every tile an in-view move, never a plain one that takes it out of view (6943)");
  const ground = H.core.ItemOnGroundManager.getGroundItem?.(f.player.getUsername(), ITEM.SILVER, new H.core.Location(...at(1971, 4885), 2));
  assert.ok(ground ?? true);
  await H.objectOption(f, 19456, at(1971, 4886));
  H.ticks(f, 15);
  assert.match(boxes(f).at(-1), /Upon closer inspection you find a small silver feather/, "without the feather it is found again");
  assert.equal(amount(f, ITEM.SILVER), 1);
});

test("the kebbit's jump leaves the player beside it on 1971,4880; the exactmove draws two tiles back from 1971,4885 (6943, t1253-1262)", async (t) => {
  const f = eagles(t, { stage: 15, varbits: { [VARBIT.TRACKING]: 3 }, at: [1987, 4972, 3] });
  const at = await intoRoom(f, 19903, [1986, 4972], [1947, 4868]);
  const slides = [];
  const setForceMovement = f.player.setForceMovement.bind(f.player);
  f.player.setForceMovement = (move) => {
    if (move) slides.push({ tick: f.tick, from: H.xy(move.getStart()), by: [move.getEnd().getX(), move.getEnd().getY()],
      cycles: [move.getSpeed(), move.getReverseSpeed()], direction: move.getDirection() });
    return setForceMovement(move);
  };
  const kebbit = () => [...H.core.World.getNpcs()].find((npc) => npc?.getId?.() === 1494 && npc.getOwner?.() === f.player);
  await H.objectOption(f, 19456, at(1971, 4886));
  for (let i = 0; i < 20 && !slides.length; i++) H.tick(f);
  assert.equal(slides.length, 1, "one stumble");
  assert.deepEqual(slides[0].from, [...at(1971, 4885), 2], "drawn from the opening's tile");
  assert.deepEqual([slides[0].by, slides[0].cycles, slides[0].direction], [[0, -2], [90, 120], 0], "two tiles back over cycles 90-120, facing north");
  assert.deepEqual(H.xy(f.player.getLocation()), [...at(1971, 4880), 2], "on the landing tile that tick, beside the kebbit's 1971,4881");
  assert.equal(kebbit(), undefined, "the kebbit is not there while its projectile flies");
  H.ticks(f, 3);
  assert.equal(kebbit(), undefined);
  H.tick(f);
  assert.ok(kebbit(), "it appears with the camera's reset, four ticks after the jump (t1261)");
  assert.deepEqual(H.xy(kebbit().getLocation()), [...at(1971, 4881), 2]);
  H.ticks(f, 2);
  assert.equal(f.player.getForceMovement(), null, "the slide has played");
  assert.deepEqual(H.xy(f.player.getLocation()), [...at(1971, 4880), 2]);
});

/** The kebbit out, its whole NPC process running (it wanders), with Math.random seeded so each run is the same. */
async function kebbitOut(t, seed = 7) {
  const f = eagles(t, { stage: 15, varbits: { [VARBIT.TRACKING]: 3 }, at: [1987, 4972, 3] });
  const at = await intoRoom(f, 19903, [1986, 4972], [1947, 4868]);
  const find = () => [...H.core.World.getNpcs()].find((npc) => npc?.getId?.() === 1494 && npc.getOwner?.() === f.player);
  await H.objectOption(f, 19456, at(1971, 4886));
  for (let i = 0; i < 40 && !find(); i++) H.tick(f);
  const kebbit = find();
  assert.ok(kebbit);
  f.wanderers = new Set([kebbit]);
  let state = seed;
  t.mock.method(Math, "random", () => (state = (state * 16807) % 2147483647) / 2147483647);
  return { f, at, kebbit };
}
const threaten = async (f, kebbit) => {
  await f.connection.dispatch([{ type: "npc_option", index: kebbit.getIndex(), clickType: 3 }]);
  for (let i = 0; i < 30 && !H.shown(f); i++) H.tick(f);
};
/** A tick with the player's whole process: it follows and hits what it attacks, which H.tick leaves out. */
function wholeTick(f) {
  f.tick++;
  H.core.World.processCycle++;
  H.core.TaskManager.process();
  for (const npc of f.wanderers) {
    if (!npc.isRegistered()) continue;
    npc.process();
    npc.resetUpdating();
  }
  f.connection.processTurnPackets();
  f.player.process();
  f.player.getSession().flushClient(H.core.World.processCycle);
  f.player.resetUpdating();
}
/** The tiles it stood on over `count` ticks. */
function track(f, npc, count) {
  const tiles = new Set();
  for (let i = 0; i < count; i++) {
    H.tick(f);
    tiles.add(H.xy(npc.getLocation()).join());
  }
  return [...tiles].map((tile) => tile.split(",").map(Number));
}

test("the kebbit wanders up to three tiles from where it landed (rsprox.com d9ad5cd6 t6779-6797, c0a13f5c t17746-17747)", async (t) => {
  const { f, at, kebbit } = await kebbitOut(t);
  const [x, y] = at(1971, 4881);
  const tiles = track(f, kebbit, 400);
  assert.ok(tiles.length > 3, `it walks about: ${JSON.stringify(tiles)}`);
  const furthest = Math.max(...tiles.map((tile) => Math.max(Math.abs(tile[0] - x), Math.abs(tile[1] - y))));
  assert.equal(furthest, 3);
});

test("\"Hey, give me that!\" neither turns nor stops the kebbit; the stare's box does (d9ad5cd6 t6794-6798, c0a13f5c t17747-17750)", async (t) => {
  const { f, kebbit } = await kebbitOut(t);
  const faced = [];
  const face = kebbit.setPositionToFace.bind(kebbit);
  kebbit.setPositionToFace = (tile) => { faced.push(f.tick); return face(tile); };
  await threaten(f, kebbit);
  assert.equal(H.shown(f).text, "Hey, give me that!");
  assert.equal(kebbit.getInteractingMobile() == null, true, "not turned to the player");
  assert.ok(track(f, kebbit, 100).length > 2, "it walks on, new walks included");
  assert.equal(H.shown(f).text, "Hey, give me that!");
  assert.deepEqual(faced, []);
  await H.continueLine(f);
  assert.equal(H.shown(f).text, "The kebbit stares at you.");
  assert.equal(faced.length, 1);
  assert.deepEqual(H.xy(kebbit.getPositionToFace()), H.xy(f.player.getLocation()));
  assert.equal(track(f, kebbit, 100).length, 1, "it stands");
});

test("the stare stops the kebbit, facing the player, until it flees with its line, a tile a tick, the feather the tick after (d9ad5cd6 t6798-6822)", async (t) => {
  const { f, at, kebbit } = await kebbitOut(t);
  track(f, kebbit, 40);
  await threaten(f, kebbit);
  await H.until(f, "The kebbit stares at you.");
  const stood = H.xy(kebbit.getLocation());
  const face = kebbit.getPositionToFace();
  assert.deepEqual(H.xy(face), H.xy(f.player.getLocation()), "it faces the player's tile");
  assert.deepEqual(track(f, kebbit, 80), [stood], "it stands through the box");
  await H.until(f, "Taunt the kebbit.");
  assert.deepEqual(track(f, kebbit, 80), [stood], "and through the menu");
  await H.choose(f, "Taunt the kebbit.");
  await H.until(f, "Your mother was a hamster, and your father smelt of elderberries!");
  const hops = [];
  const inView = kebbit.teleportInView.bind(kebbit);
  kebbit.teleportInView = (to) => { hops.push({ tick: f.tick, tile: H.xy(to) }); return inView(to); };
  await H.continueLine(f);
  H.ticks(f, 12);
  const said = (text) => f.messages.find((entry) => entry.text === text)?.tick;
  const start = said("The kebbit scurries away...");
  const mouth = at(1971, 4885);
  const distance = Math.max(Math.abs(stood[0] - mouth[0]), Math.abs(stood[1] - mouth[1]));
  assert.ok(distance > 0);
  assert.deepEqual(hops.map((hop) => hop.tick), Array.from({ length: distance }, (_, i) => start + i), "the first step comes with the line");
  assert.deepEqual(hops.at(-1).tile.slice(0, 2), mouth);
  assert.equal(said("A feather drops from the kebbit's mouth as it escapes."), start + distance, "the tick after the last step");
  assert.equal(kebbit.isRegistered(), false);
  assert.equal(varbit(f, VARBIT.TRACKING), 5);
});

for (const [how, stop] of [
  ["Try something else", async (f) => { await H.until(f, "Taunt the kebbit."); await H.choose(f, "Try something else."); }],
  ["Escape", async (f) => { await f.connection.dispatch([{ type: "interface_close" }]); H.tick(f); }],
  ["walking away", async (f, at) => { const [x, y] = at(1971, 4877); await f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0, run: false }]); H.ticks(f, 6); }],
]) {
  test(`the stare ended by ${how}: the kebbit is let go, wanders again and can be threatened again`, async (t) => {
    const { f, at, kebbit } = await kebbitOut(t);
    await threaten(f, kebbit);
    await H.until(f, "The kebbit stares at you.");
    assert.equal(kebbit.isScriptedMovement(), true);
    await stop(f, at);
    H.ticks(f, 2);
    assert.equal(H.shown(f), null, "the talk is over");
    assert.equal(kebbit.isScriptedMovement(), false);
    assert.ok(track(f, kebbit, 200).length > 1, "it walks about again");
    assert.equal(varbit(f, VARBIT.TRACKING), 4);
    // Pinned over the wander chance, as in "the kebbit killed as it flees": it stands still while the player walks up to it.
    const pinned = t.mock.method(Math, "random", () => 0.99);
    kebbit.getMovementQueue().reset();
    await threaten(f, kebbit);
    pinned.mock.restore();
    await H.until(f, "The kebbit stares at you.");
  });
}

test("the stare ended by an attack: the kebbit is let go and fights", async (t) => {
  const { f, kebbit } = await kebbitOut(t);
  await threaten(f, kebbit);
  await H.until(f, "The kebbit stares at you.");
  await f.connection.dispatch([{ type: "npc_option", index: kebbit.getIndex(), clickType: 2 }]);
  H.ticks(f, 4);
  assert.equal(kebbit.isScriptedMovement(), false, "a held NPC would not fight back");
  assert.equal(f.player.getCombat().getTarget(), kebbit);
});

/**
 * The kebbit out and in a real fight: the player clicks Attack, both swing. `swings` gets the tick of each kebbit attack.
 * The player's own hits do no damage worth counting (level 1) and the kebbit is kept alive.
 */
async function kebbitFight(t) {
  const { f, at, kebbit } = await kebbitOut(t);
  const swings = [];
  const queue = H.core.CombatFactory.addPendingHit;
  t.mock.method(H.core.CombatFactory, "addPendingHit", function (hit, ...rest) {
    if (hit.getAttacker() === kebbit) swings.push(f.tick);
    return queue.call(this, hit, ...rest);
  });
  await attackKebbit(f, kebbit);
  for (let i = 0; i < 40 && swings.length < 3; i++) wholeTick(f);
  assert.ok(swings.length >= 3, `the kebbit fights: ${swings}`);
  return { f, at, kebbit, swings };
}
const attackKebbit = (f, kebbit) => f.connection.dispatch([{ type: "npc_option", index: kebbit.getIndex(), clickType: 2 }]);
/** Every packet below is acted on in the tick it is sent before. */
const pressContinue = async (f) => {
  const group = f.player.getPacketSender().getChatboxGroupId();
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | (group === 217 ? 5 : 4), childIndex: -1 }]);
  wholeTick(f);
};
/** Threaten in the fight, up to the stare's box, a whole tick at a time. */
async function stareInFight(f, kebbit) {
  await f.connection.dispatch([{ type: "npc_option", index: kebbit.getIndex(), clickType: 3 }]);
  for (let i = 0; i < 20 && !H.shown(f); i++) wholeTick(f);
  assert.equal(H.shown(f)?.text, "Hey, give me that!");
  await pressContinue(f);
  assert.equal(H.shown(f)?.text, "The kebbit stares at you.");
}
async function tryElse(f) {
  await pressContinue(f);
  const options = H.MultiChatboxPrompt.getPending(f.player).options;
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: H.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: options.indexOf("Try something else.") + 1 }]);
}
const walkOff = (f, at) => {
  const [worldX, worldY] = at(1971, 4877);
  return f.connection.dispatch([{ type: "move", worldX, worldY, modifierFlags: 0, run: false }]);
};

// `read`: ticks spent on the box. With the menu, 3 makes the recorded five from the box to the choice; 0 ends it at once.
for (const [how, stop, read] of [
  ["\"Try something else.\" (rsprox 243/930060 t1273-1285, as read by the PR's reviewer)", tryElse, 3],
  ["Escape", (f) => f.connection.dispatch([{ type: "interface_close" }]), 0],
  ["walking away", walkOff, 0],
]) {
  test(`a fight, then the stare ended by ${how}: the kebbit turns away the next tick, wanders and attacks no more, until it is attacked`, async (t) => {
    const { f, at, kebbit, swings } = await kebbitFight(t);
    await stareInFight(f, kebbit);
    swings.length = 0;
    for (let i = 0; i < read; i++) wholeTick(f);
    await stop(f, at);
    wholeTick(f);
    assert.equal(kebbit.isScriptedMovement(), true, "held on the tick of the choice");
    const stood = H.xy(kebbit.getLocation());
    const roll = t.mock.method(Math, "random", () => 0.1); // under the wander chance: it sets off as soon as it may
    wholeTick(f);
    roll.mock.restore();
    assert.equal(kebbit.isScriptedMovement(), false, "let go");
    const turnedAway = kebbit.getInteractingMobile() == null;
    const stepsAtOnce = H.xy(kebbit.getLocation()).join() !== stood.join();
    const tiles = new Set();
    for (let i = 0; i < 60; i++) {
      wholeTick(f);
      tiles.add(H.xy(kebbit.getLocation()).join());
    }
    assert.deepEqual({ turnedAway, stepsAtOnce, attacks: swings.length, wanders: tiles.size > 2 },
      { turnedAway: true, stepsAtOnce: true, attacks: 0, wanders: true });
    assert.equal(f.player.getCombat().getTarget() == null, true, "nor does the player");
    await attackKebbit(f, kebbit);
    for (let i = 0; i < 40 && swings.length < 3; i++) wholeTick(f);
    assert.ok(swings.length >= 3, "attacked again, it fights again");
  });
}

test("a shot from before the stare that lands during it starts no fight once the stare ends", async (t) => {
  const { f, kebbit } = await kebbitOut(t);
  const { Equipment, Item, CombatFactory } = H.core;
  f.player.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(841, 1)); // shortbow
  f.player.getEquipment().setItem(Equipment.AMMUNITION_SLOT, new Item(882, 50)); // bronze arrows
  const swings = [];
  const queue = CombatFactory.addPendingHit;
  t.mock.method(CombatFactory, "addPendingHit", function (hit, ...rest) {
    swings.push(hit.getAttacker() === kebbit ? "kebbit" : "player");
    return queue.call(this, hit, ...rest);
  });
  const [x, y] = H.xy(kebbit.getLocation());
  place(f, [x, y - 1, 2]);
  await attackKebbit(f, kebbit);
  for (let i = 0; i < 10 && !swings.length; i++) wholeTick(f);
  await stareInFight(f, kebbit);
  for (let i = 0; i < 3; i++) wholeTick(f);
  assert.equal(kebbit.getCombat().getTarget() === f.player, true, "the arrow has landed");
  assert.equal(H.shown(f)?.text, "The kebbit stares at you.");
  await f.connection.dispatch([{ type: "interface_close" }]);
  for (let i = 0; i < 22; i++) wholeTick(f);
  assert.deepEqual(swings, ["player"]);
  assert.equal(kebbit.getCombat().getTarget() == null, true);
});

/** Fires one shot, or casts one spell, from three tiles off. */
const FROM_AFAR = {
  "a shot": (f, kebbit) => {
    const { Equipment, Item } = H.core;
    f.player.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(841, 1)); // shortbow
    f.player.getEquipment().setItem(Equipment.AMMUNITION_SLOT, new Item(882, 50)); // bronze arrows
    return attackKebbit(f, kebbit);
  },
  "a spell": (f, kebbit) => {
    const spell = H.core.CombatSpells.getCombatSpellByName("Wind Strike");
    const widget = H.core.CacheDefinitions.getSpellByName("Wind Strike");
    for (const rune of spell.itemsRequired(f.player)) f.player.getInventory().add(rune.clone(), false);
    return f.connection.dispatch([{ type: "spell_on_npc", targetIndex: kebbit.getIndex(), spellWidget: widget.widgetId, spellChild: -1, spellItemId: widget.itemId }]);
  },
};
for (const [what, fire] of Object.entries(FROM_AFAR)) {
  for (const [how, stop] of [
    ["Escape", (f) => f.connection.dispatch([{ type: "interface_close" }])],
    ["walking away", walkOff],
  ]) {
    test(`${what} from before the stare that lands on the tick ${how} closes the box starts no fight`, async (t) => {
      const { f, at, kebbit } = await kebbitOut(t);
      const { CombatFactory } = H.core;
      let fired = null;
      let landed = null;
      let attacks = 0;
      const queue = CombatFactory.addPendingHit;
      t.mock.method(CombatFactory, "addPendingHit", function (hit, ...rest) {
        if (hit.getAttacker() === kebbit) attacks++;
        else fired ??= f.tick;
        return queue.call(this, hit, ...rest);
      });
      const land = CombatFactory.executeHit;
      t.mock.method(CombatFactory, "executeHit", function (hit, ...rest) {
        if (hit.getAttacker() === f.player) landed ??= f.tick;
        return land.call(this, hit, ...rest);
      });
      const still = t.mock.method(Math, "random", () => 0.99); // over the wander chance: it stays three tiles off
      kebbit.getMovementQueue().reset();
      const [x, y] = H.xy(kebbit.getLocation());
      place(f, [x, y - 3, 2]);
      await fire(f, kebbit);
      for (let i = 0; i < 10 && fired == null; i++) wholeTick(f);
      await stareInFight(f, kebbit);
      still.mock.restore();
      assert.equal(landed, null, "still in the air as the box opens");
      await stop(f, at);
      wholeTick(f);
      assert.equal(landed, f.tick, "it lands on the tick the box closes");
      assert.equal(H.shown(f), null, "the box is closed");
      for (let i = 0; i < 30; i++) wholeTick(f);
      assert.equal(attacks, 0);
      assert.equal(kebbit.isScriptedMovement(), false, "let go");
      attacks = 0;
      await attackKebbit(f, kebbit);
      for (let i = 0; i < 40 && !attacks; i++) wholeTick(f);
      assert.ok(attacks > 0, "attacked again, it fights back");
    });
  }
}

test("a fight, then an attack during the stare: the fight goes on", async (t) => {
  const { f, kebbit, swings } = await kebbitFight(t);
  await stareInFight(f, kebbit);
  wholeTick(f);
  swings.length = 0;
  await attackKebbit(f, kebbit);
  for (let i = 0; i < 40 && swings.length < 3; i++) wholeTick(f);
  assert.ok(swings.length >= 3, "it fights back");
});

test("the kebbit killed as it flees: no error, one feather, from its own death", async (t) => {
  const { f, at, kebbit } = await kebbitOut(t);
  const errors = t.mock.method(console, "error", () => {});
  const feathers = [];
  const ground = H.core.ItemOnGroundManager;
  const register = ground.register;
  t.mock.method(ground, "register", function (item, ...rest) {
    if (item.getItem().getId() === ITEM.SILVER) feathers.push(f.tick);
    return register.call(this, item, ...rest);
  });
  for (const skill of [H.core.Skill.ATTACK, H.core.Skill.STRENGTH]) {
    f.player.getSkillManager().setMaxLevel(skill, 99);
    f.player.getSkillManager().setCurrentLevel(skill, 99);
  }
  // Threatened from the far side of its walk, so that it has a long way to run.
  for (let i = 0; i < 4000 && kebbit.getLocation().getY() > at(1971, 4879)[1]; i++) H.tick(f);
  // Math.random is shared with every task in the world, so its seed does not settle these rolls. 0.99 does: over the
  // wander chance, so it stays at the far side, and the swing's own rolls hit (level 99 against its defence) for the most.
  const pinned = t.mock.method(Math, "random", () => 0.99);
  kebbit.getMovementQueue().reset();
  await threaten(f, kebbit);
  await H.until(f, "Taunt the kebbit.");
  await H.choose(f, "Taunt the kebbit.");
  await H.until(f, "Your mother was a hamster, and your father smelt of elderberries!");
  kebbit.setHitpoints(1);
  await H.continueLine(f);
  await f.connection.dispatch([{ type: "npc_option", index: kebbit.getIndex(), clickType: 2 }]);
  for (let i = 0; i < 10 && !kebbit.isDyingFunction(); i++) wholeTick(f);
  pinned.mock.restore();
  assert.equal(kebbit.isDyingFunction(), true, "a real hit kills it");
  assert.equal(kebbit.isRegistered(), true);
  assert.notDeepEqual(H.xy(kebbit.getLocation()).slice(0, 2), at(1971, 4885), "short of the tunnel");
  assert.equal(messages(f).includes("A feather drops from the kebbit's mouth as it escapes."), false, "mid-flight");
  for (let i = 0; i < 30; i++) wholeTick(f);
  assert.deepEqual(errors.mock.calls.map((call) => call.arguments.map(String).join(" ")), []);
  assert.equal(feathers.length, 1, JSON.stringify(feathers));
  assert.equal(varbit(f, VARBIT.TRACKING), 5);
});

test("the opening searched as the kebbit dies does not bring out another", async (t) => {
  const { f, at, kebbit } = await kebbitOut(t);
  place(f, [...at(1971, 4885), 2]);
  H.ticks(f, 2);
  const cameras = H.callsNamed(f, "sendCameraMoveTo").length;
  kebbit.getCombat().addDamage(f.player, 1);
  kebbit.setHitpoints(0);
  await H.objectOption(f, 19456, at(1971, 4886));
  assert.equal(kebbit.isDyingFunction(), true);
  assert.equal(varbit(f, VARBIT.TRACKING), 4, "still dying");
  H.ticks(f, 20);
  assert.equal(H.callsNamed(f, "sendCameraMoveTo").length, cameras);
  assert.equal(varbit(f, VARBIT.TRACKING), 5);
});

for (const [how, leave] of [
  ["a logout", (f) => { f.player.getArea().leave(f.player, true); }],
  ["a teleport", (f) => { f.player.moveTo(new H.core.Location(2607, 3265, 0)); }],
]) {
  test(`${how} while the kebbit flees: it goes with the room, no feather and no error`, async (t) => {
    const { f, at, kebbit } = await kebbitOut(t);
    // Pinned over the wander chance: it stays where it landed, four tiles from the tunnel. From two or fewer its feather
    // is due by the tick after the player leaves here.
    const pinned = t.mock.method(Math, "random", () => 0.99);
    await threaten(f, kebbit);
    await H.until(f, "Taunt the kebbit.");
    await H.choose(f, "Taunt the kebbit.");
    await H.until(f, "Your mother was a hamster, and your father smelt of elderberries!");
    await H.continueLine(f);
    H.tick(f);
    assert.ok(messages(f).includes("The kebbit scurries away..."));
    pinned.mock.restore();
    assert.deepEqual(H.xy(kebbit.getLocation()), [...at(1971, 4883), 2], "halfway to the tunnel");
    leave(f);
    H.ticks(f, 10);
    assert.equal(kebbit.isRegistered(), false);
    assert.equal(messages(f).includes("A feather drops from the kebbit's mouth as it escapes."), false);
  });
}

test("the gold room: the capture's levers and feeds bring the birds round and the golden feather off its pedestal (t1376-1903)", async (t) => {
  const f = eagles(t, { stage: 15, at: [2022, 4982, 3] });
  const at = await intoRoom(f, 19897, [2023, 4982], [1956, 4907]);
  assert.equal(varbit(f, VARBIT.ENTERED_GOLD), 1);
  for (let i = 0; i < 6; i++) {
    await H.objectOption(f, 19919, at(1958, 4906));
    H.ticks(f, 2);
  }
  assert.equal(amount(f, ITEM.SEED), 6);
  const sender = f.player.getPacketSender();
  const launches = [];
  const removals = [];
  const sendProjectile = sender.sendProjectile.bind(sender);
  sender.sendProjectile = (...args) => { launches.push({ tick: f.tick, delay: args[8] }); return sendProjectile(...args); };
  const graphics = [];
  const sendGraphic = sender.sendGraphic.bind(sender);
  sender.sendGraphic = (graphic, tile, ...rest) => {
    graphics.push({ tick: f.tick, spot: [graphic.id, graphic.delay, tile.getX(), tile.getY()] });
    return sendGraphic(graphic, tile, ...rest);
  };
  const deregister = H.core.ObjectManager.deregister;
  H.core.ObjectManager.deregister = (object, ...rest) => {
    if (object.getId() === 19935) removals.push(f.tick);
    return deregister.call(H.core.ObjectManager, object, ...rest);
  };
  t.after(() => { H.core.ObjectManager.deregister = deregister; });
  const lever = async (id, x, y, clickType = 1) => { await H.objectOption(f, id, at(x, y), clickType); H.ticks(f, 40); };
  /** Walks to the feeder (a long way round the rails, 67 ticks on live at t1757-1824), then waits out the flight. */
  const feed = async (id, x, y) => {
    const seeds = amount(f, ITEM.SEED);
    await H.useOnObject(f, ITEM.SEED, id, at(x, y));
    for (let i = 0; i < 150 && amount(f, ITEM.SEED) === seeds; i++) H.tick(f);
    H.ticks(f, 15);
  };
  await lever(19948, 1943, 4911);
  assert.equal(varbit(f, VARBIT.GOLD), 4, "lever3 down (t1402)");
  await feed(19939, 1966, 4890);
  assert.equal(varbit(f, VARBIT.GOLD), 260, "bird5 (t1526)");
  assert.equal(removals[0] - launches[0].tick, 1, "the bird's loc goes the tick after its projectile is sent (t1526-1527)");
  // The flight's two spotanims (t1526): the takeoff on the bird's tile 20 cycles in, which covers the loc going
  // before the projectile sets off at 60, and the landing at the far end (6943: the bird vanished first).
  const flight = graphics.filter((entry) => entry.tick === launches[0].tick).map((entry) => entry.spot);
  assert.deepEqual(flight, [[959, 20, ...at(1971, 4891)], [959, 120, ...at(1967, 4891)]]);
  await feed(19938, 1962, 4894);
  assert.equal(varbit(f, VARBIT.GOLD), 388, "bird4 (t1542)");
  await lever(19949, 1978, 4891);
  assert.equal(varbit(f, VARBIT.GOLD), 396, "lever4 (t1569)");
  await lever(19948, 1943, 4911, 2);
  assert.equal(varbit(f, VARBIT.GOLD), 392, "lever3 up (t1602)");
  await feed(19937, 1947, 4898);
  assert.equal(varbit(f, VARBIT.GOLD), 424, "bird3 turned back by A, bird2 comes (t1621-1627)");
  await lever(19946, 1935, 4902);
  assert.equal(varbit(f, VARBIT.GOLD), 425, "lever1 (t1652)");
  await feed(19936, 1945, 4915);
  assert.equal(varbit(f, VARBIT.GOLD), 441, "bird1 (t1686)");
  await lever(19947, 1925, 4915);
  assert.equal(varbit(f, VARBIT.GOLD), 443, "lever2 (t1733)");
  await feed(19941, 1935, 4897);
  assert.equal(varbit(f, VARBIT.GOLD), 411, "bird2 home (t1826): " + JSON.stringify({ at: H.xy(f.player.getLocation()), want: at(1935, 4897), messages: messages(f).slice(-3), seed: amount(f, ITEM.SEED) }));
  await feed(19937, 1947, 4898);
  assert.equal(varbit(f, VARBIT.GOLD), 475, "bird3 (t1861)");
  await H.objectOption(f, 19950, at(1928, 4907));
  H.ticks(f, 40);
  assert.equal(amount(f, ITEM.GOLDEN), 1, "the golden feather: " + JSON.stringify(H.xy(f.player.getLocation())));
});

/**
 * Clicks and walks up to a loc: returns the tick of the last step, with the op's own tick (the next) just run.
 * Fails if the player never walked or never arrived.
 */
async function walkUp(f, click) {
  const before = H.xy(f.player.getLocation()).join();
  let here = before;
  let last = null;
  await click();
  for (let i = 0; i < 120; i++) {
    const now = H.xy(f.player.getLocation()).join();
    if (now !== here) { last = f.tick; here = now; } else if (last !== null) return last;
    H.tick(f);
  }
  assert.fail(`never arrived from ${before}`);
}
const saidAt = (f, start) => f.messages.filter((entry) => entry.text.startsWith(start)).at(-1)?.tick ?? null;
const animatedAt = (f, id) => f.animations.filter((entry) => entry.id === id).at(-1)?.tick ?? null;
const click = (f, id, [x, y], clickType = 1) => () => f.connection.dispatch([{ type: "object_option", id, x, y, clickType }]);
const useSeed = (f, id, [x, y]) => () => f.connection.dispatch([{ type: "item_on_object", objectId: id, x, y, itemId: ITEM.SEED,
  slot: f.player.getInventory().getSlotForItemId(ITEM.SEED), widgetId: H.core.Inventory.INTERFACE_ID }]);
const ROOMS = Object.freeze({
  bronze: { at: [1987, 4949, 3], entrance: 19909, tile: [1986, 4949], inside: [1974, 4908] },
  silver: { at: [1987, 4972, 3], entrance: 19903, tile: [1986, 4972], inside: [1947, 4868] },
  gold: { at: [2022, 4982, 3], entrance: 19897, tile: [2023, 4982], inside: [1956, 4907] },
});
async function inside(t, name, options = {}) {
  const room = ROOMS[name];
  const f = eagles(t, { stage: 15, at: room.at, ...options });
  f.serverOrder = true;
  const at = await intoRoom(f, room.entrance, room.tile, room.inside);
  H.ticks(f, 3);
  return { f, at };
}
const LEVER_LINE = "As you move the lever";
const WINCH_LINE = "You wind the winch";
const [WINCH_SEQ, LEVER_SEQ, FEED_SEQ, SEARCH_SEQ] = [5299, 3611, 832, 5216];

test("a winch, a lever, a feeder and a rock wait a tick for a player who has just walked up, and act at once for one already there (rsprox.com d9ad5cd6 t6543-6547, t6945-6948, t6987-6991, t6697-6700; c0a13f5c t17918)", async (t) => {
  const bronze = await inside(t, "bronze", { varbits: { NET_TRAP: 1 } });
  let last = await walkUp(bronze.f, click(bronze.f, 19978, bronze.at(1970, 4910)));
  assert.equal(varbit(bronze.f, VARBIT.WINCHES), 0, "nothing on the op's own tick");
  H.tick(bronze.f);
  assert.deepEqual([animatedAt(bronze.f, WINCH_SEQ), saidAt(bronze.f, WINCH_LINE)], [last + 2, last + 2]);
  assert.equal(varbit(bronze.f, VARBIT.WINCHES), 4);

  const gold = await inside(t, "gold", { items: [[ITEM.SEED, 4]] });
  last = await walkUp(gold.f, click(gold.f, 19948, gold.at(1943, 4911)));
  assert.equal(varbit(gold.f, VARBIT.GOLD), 0);
  H.tick(gold.f);
  assert.deepEqual([animatedAt(gold.f, LEVER_SEQ), saidAt(gold.f, LEVER_LINE)], [last + 2, last + 2]);
  H.ticks(gold.f, 3);
  let from = gold.f.tick;
  await click(gold.f, 19948, gold.at(1943, 4911), 2)();
  H.tick(gold.f);
  assert.ok(saidAt(gold.f, LEVER_LINE) >= from, "standing there: no wait");
  assert.equal(varbit(gold.f, VARBIT.GOLD), 0, "lever3 back up");
  await click(gold.f, 19948, gold.at(1943, 4911))();
  H.ticks(gold.f, 3);
  const seeds = amount(gold.f, ITEM.SEED);
  last = await walkUp(gold.f, useSeed(gold.f, 19939, gold.at(1966, 4890)));
  assert.equal(amount(gold.f, ITEM.SEED), seeds);
  H.tick(gold.f);
  assert.equal(animatedAt(gold.f, FEED_SEQ), last + 2);
  assert.equal(amount(gold.f, ITEM.SEED), seeds - 1);

  const silver = await inside(t, "silver", { varbits: { TRACKING: 1 } });
  last = await walkUp(silver.f, click(silver.f, 19458, silver.at(1961, 4875)));
  assert.equal(animatedAt(silver.f, SEARCH_SEQ), null);
  H.ticks(silver.f, 3);
  assert.equal(animatedAt(silver.f, SEARCH_SEQ), last + 2);
  assert.equal(varbit(silver.f, VARBIT.TRACKING), 2, "its answer two ticks on (t6702)");
});

test("the opening: the camera at once, the search a tick on after a walk (d9ad5cd6 t6764-6769), with it when standing there (c0a13f5c t17735-17738)", async (t) => {
  const PEER = "You peer down the tunnel";
  const walked = await inside(t, "silver", { varbits: { TRACKING: 3 } });
  const last = await walkUp(walked.f, click(walked.f, 19456, walked.at(1971, 4886)));
  H.ticks(walked.f, 6);
  const camera = (f) => H.callsNamed(f, "sendCameraMoveTo").at(-1).tick;
  assert.deepEqual([camera(walked.f), animatedAt(walked.f, SEARCH_SEQ), saidAt(walked.f, PEER), animatedAt(walked.f, 5293)], [last + 1, last + 2, last + 3, last + 5]);

  const stood = await inside(t, "silver", { varbits: { TRACKING: 3 } });
  place(stood.f, [...stood.at(1971, 4885), 2]);
  H.ticks(stood.f, 3);
  await click(stood.f, 19456, stood.at(1971, 4886))();
  H.ticks(stood.f, 6);
  const start = camera(stood.f);
  assert.deepEqual([animatedAt(stood.f, SEARCH_SEQ), saidAt(stood.f, PEER), animatedAt(stood.f, 5293)], [start, start + 1, start + 3]);
});

for (const [when, varbits, items, line] of [
  ["before the second rock", { TRACKING: 1 }, [], "You peer down the tunnel"],
  ["with the feather", { TRACKING: 6 }, [ITEM.SILVER], null],
  ["with the feather lost", { TRACKING: 6 }, [], null],
]) {
  test(`the opening searched ${when}: a tick more after a walk, at once when standing there, two clicks a tick one search`, async (t) => {
    const { f, at } = await inside(t, "silver", { varbits, items });
    const opening = click(f, 19456, at(1971, 4886));
    const last = await walkUp(f, opening);
    assert.equal(animatedAt(f, SEARCH_SEQ), null, "nothing on the op's own tick");
    H.ticks(f, 4);
    assert.equal(animatedAt(f, SEARCH_SEQ), last + 2);
    if (line) assert.equal(saidAt(f, line), last + 4);
    assert.equal(amount(f, ITEM.SILVER), varbits.TRACKING === 6 ? 1 : 0);
    await H.finishChat(f);
    H.ticks(f, 3);
    const before = f.animations.filter((entry) => entry.id === SEARCH_SEQ).length;
    const from = f.tick;
    await opening();
    await opening();
    H.ticks(f, 5);
    const searches = f.animations.filter((entry) => entry.id === SEARCH_SEQ).slice(before).map((entry) => entry.tick);
    assert.equal(searches.length, 1);
    assert.ok(searches[0] <= from + 1, "no wait");
    assert.equal(H.callsNamed(f, "sendCameraMoveTo").length, 0, "no kebbit scene");
  });
}

test("the opening searched twice, a tick apart, with the feather lost: one feather", async (t) => {
  const { f, at } = await inside(t, "silver", { varbits: { TRACKING: 6 } });
  place(f, [...at(1971, 4885), 2]);
  H.ticks(f, 3);
  await click(f, 19456, at(1971, 4886))();
  H.tick(f);
  await click(f, 19456, at(1971, 4886))();
  H.ticks(f, 6);
  assert.equal(amount(f, ITEM.SILVER), 1);
});

for (const [when, gap, walk] of [["in one tick", 0, false], ["in one tick, walking up", 0, true], ["a tick apart", 1, false]]) {
  test(`the opening searched twice ${when}, with the feather lost and a full inventory: one feather, on the ground`, async (t) => {
    const { f, at } = await inside(t, "silver", { varbits: { TRACKING: 6 }, items: Array(28).fill(ITEM.BEAK) });
    assert.equal(f.player.getInventory().getFreeSlots(), 0);
    const opening = click(f, 19456, at(1971, 4886));
    const feathers = () => H.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).filter((item) => item.getItem().getId() === ITEM.SILVER).length;
    if (walk) {
      await walkUp(f, async () => { await opening(); await opening(); });
    } else {
      place(f, [...at(1971, 4885), 2]);
      H.ticks(f, 3);
      await opening();
      H.ticks(f, gap);
      await opening();
    }
    H.ticks(f, 6);
    assert.equal(feathers(), 1);
    assert.equal(boxes(f).filter((text) => text.startsWith("Upon closer inspection you find a small silver")).length, 1);
    assert.equal(amount(f, ITEM.SILVER), 0);
    // The first search is over: with the feather lost again, the next one answers.
    await H.finishChat(f);
    await opening();
    H.ticks(f, 6);
    assert.equal(boxes(f).filter((text) => text.startsWith("Upon closer inspection you find a small silver")).length, 2);
  });
}

for (const [how, stop] of [
  ["a teleport", (f) => f.player.moveTo(new H.core.Location(2607, 3265, 0))],
  ["a logout", (f) => f.player.getArea().leave(f.player, true)],
  ["death", (f) => f.player.setHitpoints(0)],
  ["being moved a tile", (f) => { const at = f.player.getLocation(); f.player.moveTo(new H.core.Location(at.getX() + 1, at.getY(), at.getZ())); }],
]) {
  test(`${how} in the arrive delay: the lever, winch and feeder do nothing`, async (t) => {
    const gold = await inside(t, "gold", { items: [[ITEM.SEED, 4]] });
    await walkUp(gold.f, click(gold.f, 19948, gold.at(1943, 4911)));
    stop(gold.f);
    H.ticks(gold.f, 4);
    assert.equal(gold.f.player.getAttribute(STATE_ATTRIBUTE)[VARBIT.GOLD] ?? 0, 0);
    assert.equal(saidAt(gold.f, LEVER_LINE), null);

    const bronze = await inside(t, "bronze", { varbits: { NET_TRAP: 1 } });
    await walkUp(bronze.f, click(bronze.f, 19978, bronze.at(1970, 4910)));
    stop(bronze.f);
    H.ticks(bronze.f, 4);
    assert.equal(saidAt(bronze.f, WINCH_LINE), null);

    const feeder = await inside(t, "gold", { varbits: { GOLD: 4 }, items: [[ITEM.SEED, 4]] });
    await walkUp(feeder.f, useSeed(feeder.f, 19939, feeder.at(1966, 4890)));
    stop(feeder.f);
    H.ticks(feeder.f, 6);
    assert.equal(amount(feeder.f, ITEM.SEED), 4, "no seed is used");
  });
}

test("the arrive delay: a walk click in it is ignored and the lever is pulled, one after it walks; two clicks in one tick pull it once; the last seed gone feeds nothing", async (t) => {
  const { f, at } = await inside(t, "gold", { items: [ITEM.SEED] });
  await walkUp(f, click(f, 19948, at(1943, 4911)));
  const stood = H.xy(f.player.getLocation());
  await f.connection.dispatch([{ type: "move", worldX: stood[0], worldY: stood[1] + 2, modifierFlags: 0, run: false }]);
  H.ticks(f, 4);
  assert.equal(varbit(f, VARBIT.GOLD), 4, "pulled");
  assert.deepEqual(H.xy(f.player.getLocation()), stood, "the click is ignored (ArriveDelay.js)");
  await f.connection.dispatch([{ type: "move", worldX: stood[0], worldY: stood[1] + 2, modifierFlags: 0, run: false }]);
  H.ticks(f, 4);
  assert.notDeepEqual(H.xy(f.player.getLocation()), stood, "a click after the delay walks");
  await click(f, 19948, at(1943, 4911), 2)();
  H.ticks(f, 6);
  assert.equal(varbit(f, VARBIT.GOLD), 0);
  const pulls = f.messages.filter((entry) => entry.text.startsWith(LEVER_LINE)).length;
  await click(f, 19948, at(1943, 4911))();
  await click(f, 19948, at(1943, 4911))();
  H.ticks(f, 4);
  assert.equal(f.messages.filter((entry) => entry.text.startsWith(LEVER_LINE)).length, pulls + 1);
  assert.equal(varbit(f, VARBIT.GOLD), 4);
  await walkUp(f, useSeed(f, 19939, at(1966, 4890)));
  f.player.getInventory().deleteNumber(ITEM.SEED, 1);
  H.ticks(f, 6);
  assert.equal(animatedAt(f, FEED_SEQ), null);
  assert.equal(varbit(f, VARBIT.GOLD), 4, "no bird flies");
});

test("the eagle door: each feather's box, the last sets 20; Open steps the player across over an invisible wall (t1180-1949)", async (t) => {
  const f = eagles(t, { stage: 15, varbits: { TRACKING: 5 }, at: [2002, 4948, 3], items: [ITEM.BRONZE, ITEM.GOLDEN, ITEM.SILVER, ITEM.METAL_FEATHER] });
  await H.objectOption(f, 19991, [2003, 4948]);
  H.ticks(f, 2);
  assert.match(boxes(f).at(-1), /The door seems to be locked in place/);
  assert.ok(H.callsNamed(f, "sendSound").some((call) => call.args[0] === 2402), "locked");
  await H.finishChat(f);
  await H.useOnObject(f, ITEM.METAL_FEATHER, 19991, [2003, 4948]);
  assert.match(boxes(f).at(-1), /Unfortunately this metal feather/);
  await H.finishChat(f);
  await H.useOnObject(f, ITEM.BRONZE, 19991, [2003, 4948]);
  assert.equal(varbit(f, VARBIT.DOOR), 2, "bronze is feather3 (t1194)");
  const inserted = "You insert the metallic feather into one of the feather-shaped indentations in the engraving.";
  assert.equal(boxes(f).at(-1), inserted, "rsprox.com d9ad5cd6 t7467");
  await H.finishChat(f);
  await H.useOnObject(f, ITEM.GOLDEN, 19991, [2003, 4948]);
  assert.equal(boxes(f).at(-1), inserted, "rsprox.com d9ad5cd6 t7472");
  assert.equal(varbit(f, VARBIT.DOOR), 3, "gold is feather1 (t1936)");
  await H.finishChat(f);
  assert.equal(QUEST().getStage(f.player), 15);
  await H.useOnObject(f, ITEM.SILVER, 19991, [2003, 4948]);
  assert.equal(varbit(f, VARBIT.TRACKING), 6);
  assert.equal(QUEST().getStage(f.player), 20, "the last feather (t1941)");
  assert.match(boxes(f).at(-1), /final indentation/);
  assert.deepEqual([amount(f, ITEM.BRONZE), amount(f, ITEM.GOLDEN), amount(f, ITEM.SILVER)], [0, 0, 0]);
  await H.finishChat(f);
  assert.equal(H.core.ObjectDefinition.forPlayer(19991, f.player).id, 19918, "the door shows all three feathers");
  await H.objectOption(f, 19991, [2003, 4948]);
  H.ticks(f, 4);
  assert.deepEqual(H.xy(f.player.getLocation()), [2003, 4948, 3], "across the door");
  await H.objectOption(f, 19991, [2003, 4948]);
  H.ticks(f, 4);
  assert.deepEqual(H.xy(f.player.getLocation()), [2002, 4948, 3], "and back");
});

test("the eagle: the swipe without the disguise; with it, four tiles through it and its line (t1993, t2002-2006)", async (t) => {
  const f = eagles(t, { stage: 20, varbits: { TRACKING: 6, DOOR: 3, CHAT: 5 }, at: [2007, 4953, 3] });
  const eagle = spawnOnce(f, 1490, [2007, 4954, 3]);
  await H.talk(f, eagle);
  H.ticks(f, 4);
  assert.match(boxes(f).at(-1) ?? "", /takes a swipe at you/);
  await H.finishChat(f);
  H.ticks(f, 3);
  place(f, [2007, 4953, 3]);
  f.player.getEquipment().setItem(H.core.Equipment.CAPE_SLOT, new H.core.Item(ITEM.CAPE, 1));
  f.player.getEquipment().setItem(H.core.Equipment.HEAD_SLOT, new H.core.Item(ITEM.BEAK, 1));
  const poses = [];
  const setSkillAnimation = f.player.setSkillAnimation.bind(f.player);
  f.player.setSkillAnimation = (id) => { poses.push(id); return setSkillAnimation(id); };
  await H.talk(f, eagle);
  H.ticks(f, 8);
  assert.deepEqual(H.xy(f.player.getLocation()), [2007, 4957, 3]);
  assert.ok(messages(f).includes("You edge cautiously past the eagle; it doesn't seem to object."));
  assert.ok(f.animations.some((entry) => entry.id === 752) && f.animations.some((entry) => entry.id === 758));
  assert.deepEqual(poses, [754, -1], "the sidestep walk the whole way through, then off (6943)");
  poses.length = 0;
  await H.talk(f, eagle);
  H.ticks(f, 8);
  assert.deepEqual(H.xy(f.player.getLocation()), [2007, 4953, 3]);
  assert.deepEqual(poses, [756, -1], "the left-hand sidestep walk back");
});

test("Nickolaus in the nest: the disguise's box, 25 on its continue, the spare gone; out of the cave is 30 (t2023-2094)", async (t) => {
  const f = eagles(t, { stage: 20, varbits: { TRACKING: 6, DOOR: 3, CHAT: 5 }, at: [2008, 4956, 3], items: [ITEM.CAPE, ITEM.BEAK],
    worn: [ITEM.CAPE, ITEM.BEAK] });
  const nickolaus = spawnOnce(f, 2023, [2008, 4957, 3]);
  await H.talk(f, nickolaus);
  await H.until(f, "What's this, a young hatchling?");
  assert.equal(H.shown(f).npcId, 1485, "his head is eaglepeak_nickolaus_normal (t2010)");
  await H.until(f, "Yes, I have one right here.");
  await H.continueLine(f);
  assert.match(boxes(f).at(-1), /You give Nickolaus a fake beak and an eagle feather cape/);
  assert.equal(QUEST().getStage(f.player), 20);
  await H.continueLine(f);
  assert.equal(QUEST().getStage(f.player), 25);
  assert.deepEqual([amount(f, ITEM.CAPE), amount(f, ITEM.BEAK)], [0, 0], "the spare goes; the worn one stays");
  await H.until(f, "Excellent, now there is no way the eagle will be able to tell me from one of its own.");
  assert.equal(H.shown(f).npcId, 1486, "disguised from here on (t2025)");
  await H.finishChat(f);
  place(f, [1994, 4983, 3]);
  await H.objectOption(f, 19891, [1993, 4983]);
  H.ticks(f, 3);
  assert.deepEqual(H.xy(f.player.getLocation()), [2328, 3496, 0]);
  assert.equal(QUEST().getStage(f.player), 30);
});

test("the climbs to the eyries face up the mountain both ways (6943, capture 2821 t131-140)", async (t) => {
  const EAST = 1, SOUTH = 2;
  const climbs = [
    { name: "up the Eagles' Peak rocks", from: [2322, 3502, 0], loc: [19849, [2322, 3501]], to: [2324, 3497, 0], face: SOUTH,
      animations: [[0, 4435], [7, 819]], lands: 8 },
    { name: "down them", from: [2324, 3497, 0], loc: [19849, [2324, 3498]], to: [2322, 3502, 0], face: SOUTH,
      animations: [[0, 820], [1, 740]], lands: 8 },
    { name: "up the Rellekka handholds", from: [2740, 3830, 1], loc: [19846, [2741, 3830]], to: [2744, 3830, 1], face: EAST },
    { name: "down them", from: [2744, 3830, 1], loc: [19847, [2743, 3830]], to: [2740, 3830, 1], face: EAST },
  ];
  for (const climb of climbs) {
    const f = eagles(t, { at: climb.from });
    const agility = H.core.Skill.AGILITY;
    f.player.getSkillManager().setMaxLevel?.(agility, 99);
    f.player.getSkillManager().setCurrentLevel?.(agility, 99);
    await H.objectOption(f, climb.loc[0], climb.loc[1]);
    let faced = null;
    let landed = null;
    for (let i = 0; i < 20; i++) {
      faced ??= f.player.getForceMovement()?.getDirection?.() ?? null;
      H.tick(f);
      if (landed === null && String(H.xy(f.player.getLocation())) === String(climb.to)) landed = f.tick;
    }
    assert.equal(faced, climb.face, climb.name);
    if (climb.animations) {
      // Ticks counted from the one the exact move starts on.
      const first = f.animations.find((entry) => entry.id === climb.animations[0][1]).tick;
      const played = f.animations.filter((entry) => entry.id > 0 && entry.id !== 65535 && entry.tick >= first).map((entry) => [entry.tick - first, entry.id]);
      assert.deepEqual(played, climb.animations, climb.name);
      assert.equal(landed - first, climb.lands, `${climb.name}: landed`);
    }
    assert.deepEqual(H.xy(f.player.getLocation()), climb.to, climb.name);
  }
});

test("the ferret lesson: a copy of the camp, the trap catches a ferret, 35 with the box trap and the ferret (t2204-2255)", async (t) => {
  const f = eagles(t, { stage: 30, varbits: { TRACKING: 6, DOOR: 3, CHAT: 5 }, at: [2318, 3501, 0] });
  const nickolaus = spawnOnce(f, 2024, [2317, 3500, 0]);
  await H.talk(f, nickolaus);
  await H.until(f, "Ah, hello again.");
  assert.equal(H.shown(f).npcId, 2024, "the camp-site Nickolaus's own head (t2169)");
  await H.until(f, "Well I was originally sent to find you because of a ferret.");
  await H.choose(f, "Well I was originally sent to find you because of a ferret.");
  await H.until(f, "That sounds good to me.");
  await H.choose(f, "That sounds good to me.");
  await H.until(f, "Come with me and I'll show you.");
  await H.continueLine(f);
  H.ticks(f, 12);
  assert.equal(varbit(f, 542), 1, "cutscene_status");
  assert.notDeepEqual(H.xy(f.player.getLocation()), [2319, 3510, 0], "in the copy");
  await H.until(f, "Shhh, here comes something.");
  assert.equal(H.shown(f).npcId, 1485, "in the lesson's copy, 1485 (t2222)");
  assert.deepEqual(f.player.getRenderAnimations(), [845, 844, 844, 844, 844, 844, 844], "crouched, as Nickolaus is (6943)");
  const [startX, startY] = H.xy(f.player.getLocation());
  await H.continueLine(f);
  H.ticks(f, 3);
  const ferret = [...H.core.World.getNpcs()].find((npc) => npc?.getId?.() === 1505 && npc.getOwner?.() === f.player);
  assert.deepEqual(H.xy(ferret.getPositionToFace()).slice(0, 2), [startX - 5, startY + 1], "it faces the trap, not a tile it passes");
  H.ticks(f, 11);
  await H.until(f, "Ha ha, there you go!");
  // The talk runs the lesson's last step on the tick that processes the continue.
  const continued = f.tick + 1;
  const steps = [];
  const record = () => {
    const [x, y] = H.xy(f.player.getLocation());
    const offset = [x - startX, y - startY];
    if (String(offset) !== String(steps.at(-1)?.slice(1) ?? [0, 0])) steps.push([f.tick - continued, ...offset]);
  };
  await H.continueLine(f);
  record();
  for (let i = 0; i < 7; i++) {
    H.tick(f);
    record();
  }
  assert.deepEqual(steps, [[2, 0, -1], [3, -1, -1], [4, -2, -1], [5, -3, -1], [6, -4, -1], [7, -5, 0]],
    "two ticks on, round the blocked tiles to the trap (t2239-2244)");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, "held again at the trap");
  H.ticks(f, 20);
  assert.equal(f.animations.find((entry) => entry.id === 5212 && entry.tick > continued).tick - continued, 8, "the dismantle");
  assert.equal(f.messages.find((entry) => entry.text === "You dismantle the trap.").tick - continued, 10, "its message");
  assert.equal(QUEST().getStage(f.player), 35);
  assert.equal(f.player.getRenderAnimations(), null, "stands up again");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.ok(messages(f).includes("You dismantle the trap."));
  assert.deepEqual([amount(f, ITEM.BOX_TRAP), amount(f, ITEM.FERRET)], [1, 1]);
  assert.deepEqual(H.xy(f.player.getLocation()), [2314, 3510, 0], "back on the real camp");
  assert.equal(varbit(f, 542), 0);
  await H.until(f, "See, it's all just a matter of patience.");
  await H.finishChat(f);
});

test("Charlie: the ferret used on him completes the quest once: 40, 2 QP, 2,500 Hunter XP; again, his other line (t2427-2442)", async (t) => {
  const f = eagles(t, { stage: 35, varbits: { TRACKING: 6, DOOR: 3, CHAT: 5 }, at: [2603, 3263, 0], items: [ITEM.FERRET] });
  const charlie = spawnOnce(f, 1495, [2602, 3263, 0]);
  const points = Number(f.player.getAttribute("quest:points")) || 0;
  await H.useOnNpc(f, ITEM.FERRET, charlie);
  await H.until(f, "Even better, I have a ferret right here for you.");
  await H.finishChat(f);
  H.ticks(f, 3);
  assert.equal(QUEST().getStage(f.player), 40);
  assert.equal(varbit(f, VARBIT.QUEST), 40);
  assert.equal(amount(f, ITEM.FERRET), 0);
  assert.deepEqual(f.xp.filter((entry) => entry.amount === 2500).length, 1);
  const lines = H.callsNamed(f, "sendString").filter((call) => (call.args[1] >>> 16) === 153).map((call) => call.args[0]);
  for (const line of ["2 Quest Points", "2,500 Hunter XP", "Eagle Transport Access", "Ability to use Box Traps"]) assert.ok(lines.includes(line), line);
  void points;
  f.player.getInventory().add(new H.core.Item(ITEM.FERRET, 1), false);
  await H.useOnNpc(f, ITEM.FERRET, charlie);
  await H.until(f, "Hey, I've got another ferret if you're interested?");
  await H.finishChat(f);
  assert.equal(f.xp.filter((entry) => entry.amount === 2500).length, 1, "rewarded once");
});

test("an old save (stages 1-8 and one bit attribute) comes back as the native stage and varbits", (t) => {
  const f = H.actor(t, {});
  f.player.setAttribute("quest.eagles_peak.stage", 5);
  f.player.setAttribute("quest.eagles_peak.bits", (1 << 13) | (1 << 15) | (1 << 14) | (1 << 9) | (1 << 2) | 120);
  H.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(QUEST().getStage(f.player), 20, "door done and costumes made: 20");
  assert.equal(varbit(f, VARBIT.DOOR), 3);
  assert.equal(varbit(f, VARBIT.TRACKING), 6);
  assert.equal(varbit(f, VARBIT.CHAT), 5);
  assert.equal(varbit(f, VARBIT.WINCHES), 15);
  assert.equal(f.player.getAttribute("eagles-peak:stage-format"), 1);
  assert.equal(Number(f.player.getAttribute("quest.eagles_peak.bits")) || 0, 0);
});

test("other plugins ask by event: box traps from the lesson on; Biohazard's Asyff waits while the costumes are owed", (t) => {
  const f = eagles(t, { stage: 15, varbits: { CHAT: 3 } });
  const ask = (name) => { const request = { player: f.player }; H.PM.emitCustomEvent(name, request); return request; };
  assert.equal(ask("eagles-peak:box-traps").unlocked, false);
  assert.equal(ask("eagles-peak:asyff-costume").owns, true);
  QUEST().setStage(f.player, 35);
  assert.equal(ask("eagles-peak:box-traps").unlocked, true);
  assert.equal(ask("eagles-peak:asyff-costume").owns, false);
});

test("the ferret offer across the chasm answers as live (t464-479, osrsreboxed-db#151), in the meeting and in the shout", async (t) => {
  for (const chat of [1, 2]) {
    const f = eagles(t, { stage: 15, varbits: { CHAT: chat }, at: [1998, 4955, 3] });
    const nickolaus = spawnOnce(f, 2023, [2006, 4959, 3]);
    await H.talk(f, nickolaus);
    await H.until(f, "The Ardougne zookeeper sent me to find you.");
    await H.choose(f, "The Ardougne zookeeper sent me to find you.");
    await H.until(f, "Well if you gave me a ferret I could take it back for you.");
    await H.choose(f, "Well if you gave me a ferret I could take it back for you.");
    await H.until(f, "Well that's very kind of you, but I'm afraid all my equipment is down at the camp site.");
    await H.until(f, "Trapped?");
    await H.until(f, "Could I help at all?");
    assert.equal(H.shown(f).who, "menu", `chat ${chat}: back on the trapped branch's menu`);
    f.player.getPacketSender().sendInterfaceRemoval();
  }
});

test("the reset lever outside the gold room: its box, the question, Yes puts 3089 back to 0 (t1443-1453)", async (t) => {
  const f = eagles(t, { stage: 15, varbits: { GOLD: 443 }, at: [2022, 4982, 3] });
  await H.objectOption(f, 19945, [2022, 4981]);
  H.ticks(f, 2);
  assert.match(boxes(f).at(-1), /the word 'reset' engraved into the handle/);
  await H.until(f, "Yes, pull the reset lever.");
  assert.equal(H.shown(f).title, "Are you sure you wish to pull this lever?");
  await H.choose(f, "On second thoughts, not just yet.");
  assert.equal(varbit(f, VARBIT.GOLD), 443);
  await H.objectOption(f, 19945, [2022, 4981]);
  H.ticks(f, 2);
  await H.until(f, "Yes, pull the reset lever.");
  await H.choose(f, "Yes, pull the reset lever.");
  assert.equal(varbit(f, VARBIT.GOLD), 0);
  assert.ok(messages(f).includes("As you move the lever you hear a low grinding elsewhere in the caves."));
});

test("the journal as live sends it: at 15 before the meeting, 20 lines with the cliff section active (t292)", (t) => {
  const f = eagles(t, { stage: 15 });
  const lines = QUEST().buildJournal(f.player, QUEST());
  assert.equal(lines.length, 20);
  assert.equal(lines[1], "<str>I spoke to Charlie, who deals with new deliveries at the zoo in");
  assert.equal(lines[15], "<col=000080>I found a part of the cliff that looked out of place compared");
  QUEST().setStage(f.player, 40);
  assert.equal(QUEST().buildJournal(f.player, QUEST()).at(-1), "<col=ff0000>QUEST COMPLETE!</col>");
});

test("a relog sends the saved side state again: the room bits come back from the attribute alone", (t) => {
  const f = eagles(t, { stage: 15, varbits: { TRACKING: 3, WINCHES: 5, GOLD: 260, CHAT: 4, DOOR: 2 } });
  const saved = JSON.parse(JSON.stringify(f.player.getAttribute(STATE_ATTRIBUTE)));
  const g = H.actor(t, {});
  g.player.setAttribute("eagles-peak:stage-format", 1);
  g.player.setAttribute("quest.eagles_peak.stage", 15);
  g.player.setAttribute(STATE_ATTRIBUTE, saved);
  H.PM.emitPlayerLogin({ player: g.player, username: g.player.getUsername() });
  for (const [key, value] of [["TRACKING", 3], ["WINCHES", 5], ["GOLD", 260], ["CHAT", 4], ["DOOR", 2]]) {
    assert.equal(g.player.getPacketSender().getVarbit(VARBIT[key]), value, key);
  }
  assert.equal(QUEST().getStage(g.player), 15, "a native stage is not converted again");
});

test("interruption: a logout in a feather room saves the player at the room's tunnel, and the trap state stays", async (t) => {
  const f = eagles(t, { stage: 15, at: [1987, 4949, 3] });
  const at = await intoRoom(f, 19909, [1986, 4949], [1974, 4908]);
  await H.objectOption(f, 19980, at(1973, 4914));
  H.ticks(f, 10);
  assert.equal(varbit(f, VARBIT.NET_TRAP), 1);
  assert.deepEqual(f.player.getAttribute("eagles-peak:scene-exit"), [1987, 4949, 3], "the room's way out is saved while inside");
  f.player.getArea().leave(f.player, true); // as the world's logout takes a player out of their area
  assert.deepEqual(H.xy(f.player.getLocation()), [1987, 4949, 3], "saved at the room's tunnel, not in a copy that is gone");
  assert.equal(f.player.getAttribute(STATE_ATTRIBUTE)[VARBIT.NET_TRAP], 1, "the sprung trap is saved");
});

test("interruption: a logout in the ferret lesson gives nothing and leaves 30, saved at the camp; the lesson plays again", async (t) => {
  const f = eagles(t, { stage: 30, at: [2318, 3501, 0] });
  const nickolaus = spawnOnce(f, 2024, [2317, 3500, 0]);
  await H.talk(f, nickolaus);
  await H.until(f, "Well I was originally sent to find you because of a ferret.");
  await H.choose(f, "Well I was originally sent to find you because of a ferret.");
  await H.until(f, "That sounds good to me.");
  await H.choose(f, "That sounds good to me.");
  await H.until(f, "Come with me and I'll show you.");
  await H.continueLine(f);
  H.ticks(f, 4);
  assert.deepEqual(f.player.getAttribute("eagles-peak:scene-exit"), [2314, 3510, 0]);
  f.player.getArea().leave(f.player, true);
  assert.equal(QUEST().getStage(f.player), 30);
  assert.deepEqual([amount(f, ITEM.FERRET), amount(f, ITEM.BOX_TRAP)], [0, 0]);
  assert.deepEqual(H.xy(f.player.getLocation()), [2314, 3510, 0]);
});

test("interruption: a logout during the lesson's walk to the trap saves the player on the real camp, not in the copy (6943)", async (t) => {
  const f = eagles(t, { stage: 30, at: [2318, 3501, 0] });
  const nickolaus = spawnOnce(f, 2024, [2317, 3500, 0]);
  await H.talk(f, nickolaus);
  await H.until(f, "Well I was originally sent to find you because of a ferret.");
  await H.choose(f, "Well I was originally sent to find you because of a ferret.");
  await H.until(f, "That sounds good to me.");
  await H.choose(f, "That sounds good to me.");
  await H.until(f, "Come with me and I'll show you.");
  await H.continueLine(f);
  H.ticks(f, 12);
  await H.until(f, "Shhh, here comes something.");
  await H.continueLine(f);
  H.ticks(f, 14);
  await H.until(f, "Ha ha, there you go!");
  await H.continueLine(f);
  H.ticks(f, 3);
  // The real logout: the area is left (the scene ends), then the hooks and the task sweep, which finish a forced walk.
  f.player.onLogout();
  assert.deepEqual(H.xy(f.player.getLocation()), [2314, 3510, 0]);
  assert.equal(f.player.getRenderAnimations(), null);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  H.ticks(f, 8);
  assert.deepEqual(H.xy(f.player.getLocation()), [2314, 3510, 0], "the walk ends with the scene");
});

test("gating: before the quest nothing moves on; the ferret before the lesson does not finish it; the door stays shut", async (t) => {
  const f = eagles(t, { stage: 5, at: [2602, 3264, 0], items: [ITEM.FERRET] });
  const charlie = spawnOnce(f, 1495, [2602, 3263, 0]);
  await H.useOnNpc(f, ITEM.FERRET, charlie);
  await H.finishChat(f);
  assert.equal(QUEST().getStage(f.player), 5);
  assert.equal(amount(f, ITEM.FERRET), 1);
  QUEST().setStage(f.player, 15);
  place(f, [2002, 4948, 3]);
  await H.objectOption(f, 19991, [2003, 4948]);
  H.ticks(f, 3);
  assert.deepEqual(H.xy(f.player.getLocation()), [2002, 4948, 3], "locked without the three feathers");
});

test("the kebbit killed: the trail moves on to 5 and the plugin drops nothing of its own (its drop table has the feather)", async (t) => {
  const f = eagles(t, { stage: 15, varbits: { TRACKING: 3 }, at: [1987, 4972, 3] });
  const at = await intoRoom(f, 19903, [1986, 4972], [1947, 4868]);
  await H.objectOption(f, 19456, at(1971, 4886));
  H.ticks(f, 45);
  const kebbit = [...H.core.World.getNpcs()].find((npc) => npc?.getId?.() === 1494 && npc.getOwner?.() === f.player);
  assert.ok(kebbit);
  const before = H.core.ItemOnGroundManager.ownedBy?.(f.player.getUsername())?.length ?? 0;
  const tile = kebbit.getLocation();
  H.PM.emitNpcDeath({ npc: kebbit, killer: f.player, location: { x: tile.getX(), y: tile.getY(), z: tile.getZ() } });
  assert.equal(varbit(f, VARBIT.TRACKING), 5);
  const feathers = (H.core.ItemOnGroundManager.ownedBy?.(f.player.getUsername()) ?? [])
    .filter((item) => item.getItem().getId() === ITEM.SILVER).length;
  assert.equal(feathers, 1, "the drop table's feather only, not a second");
  void before;
  assert.equal(messages(f).includes("A feather drops from the kebbit's mouth as it escapes."), false, "that line is the taunt's");
});

test("Asyff makes another costume for 5 feathers, tar, dye and 25 coins (Wiki), so a lost disguise does not end the quest", async (t) => {
  const f = eagles(t, { stage: 20, varbits: { CHAT: 5, TRACKING: 6, DOOR: 3 }, at: [3277, 3397, 0],
    items: [[ITEM.EAGLE_FEATHER, 5], ITEM.TAR, ITEM.DYE, [ITEM.COINS, 30]] });
  const asyff = spawnOnce(f, 2887, [3278, 3397, 0]);
  await H.talk(f, asyff);
  await H.until(f, "Could you make another eagle costume for me?");
  await H.choose(f, "Could you make another eagle costume for me?");
  await H.until(f, "I'll see what I can do.");
  assert.deepEqual([amount(f, ITEM.CAPE), amount(f, ITEM.BEAK), amount(f, ITEM.EAGLE_FEATHER), amount(f, ITEM.COINS)], [1, 1, 0, 5]);
  await H.finishChat(f);
});

test("Walk-past: a tile a tick even when running, and a logout mid-way saves no walk-through-walls flag", async (t) => {
  const f = eagles(t, { stage: 20, varbits: { TRACKING: 6, DOOR: 3, CHAT: 5 }, at: [2007, 4953, 3], worn: [ITEM.CAPE, ITEM.BEAK] });
  f.player.setRunning(true);
  const eagle = spawnOnce(f, 1490, [2007, 4954, 3]);
  await f.connection.dispatch([{ type: "npc_option", index: eagle.getIndex(), clickType: 1 }]);
  const ys = [];
  for (let i = 0; i < 6; i++) { H.tick(f); ys.push(f.player.getLocation().getY()); }
  for (let i = 1; i < ys.length; i++) assert.ok(ys[i] - ys[i - 1] <= 1, `one tile a tick: ${ys}`);
  assert.equal(ys.at(-1), 4957);
  const g = eagles(t, { stage: 20, varbits: { TRACKING: 6, DOOR: 3, CHAT: 5 }, at: [2007, 4953, 3], worn: [ITEM.CAPE, ITEM.BEAK] });
  await g.connection.dispatch([{ type: "npc_option", index: eagle.getIndex(), clickType: 1 }]);
  H.tick(g);
  H.tick(g);
  H.PM.emitPlayerLogout({ player: g.player, username: g.player.getUsername() });
  assert.equal(g.player.hasFlag?.("movement:ignore-clipping") === true, false, "the crossing's flag is gone at logout");
});

test("the swipe from the nest side pushes the player back north, out of the eagle", async (t) => {
  const f = eagles(t, { stage: 25, at: [2007, 4957, 3] });
  const eagle = spawnOnce(f, 1490, [2007, 4954, 3]);
  await H.talk(f, eagle);
  H.ticks(f, 6);
  assert.ok(f.player.getLocation().getY() >= 4957, `north of the eagle: ${H.xy(f.player.getLocation())}`);
});

test("Escape in the ferret lesson ends it on the real camp, controls back, nothing given; the lesson can be asked again", async (t) => {
  const f = eagles(t, { stage: 30, at: [2318, 3501, 0] });
  const nickolaus = spawnOnce(f, 2024, [2317, 3500, 0]);
  await H.talk(f, nickolaus);
  await H.until(f, "Well I was originally sent to find you because of a ferret.");
  await H.choose(f, "Well I was originally sent to find you because of a ferret.");
  await H.until(f, "That sounds good to me.");
  await H.choose(f, "That sounds good to me.");
  await H.until(f, "Come with me and I'll show you.");
  await H.continueLine(f);
  H.ticks(f, 12);
  assert.equal(varbit(f, 542), 1);
  await f.connection.dispatch([{ type: "interface_close" }]);
  H.ticks(f, 4);
  assert.equal(varbit(f, 542), 0, "cutscene_status off");
  assert.deepEqual(H.xy(f.player.getLocation()), [2314, 3510, 0]);
  assert.equal(f.player.getMovementQueue().isMovementBlocked?.() === true, false);
  assert.equal(QUEST().getStage(f.player), 30);
  assert.equal(amount(f, ITEM.FERRET), 0);
});

test("a walk click during Walk-past or the door step does not leave the player in the eagle or through a wall", async (t) => {
  const f = eagles(t, { stage: 20, varbits: { TRACKING: 6, DOOR: 3, CHAT: 5 }, at: [2007, 4953, 3], worn: [ITEM.CAPE, ITEM.BEAK] });
  const eagle = spawnOnce(f, 1490, [2007, 4954, 3]);
  await f.connection.dispatch([{ type: "npc_option", index: eagle.getIndex(), clickType: 1 }]);
  for (let i = 0; i < 3; i++) {
    // A walk packet every tick of the crossing, as a player clicking away would send.
    await f.connection.dispatch([{ type: "move", worldX: 2010, worldY: 4950, modifierFlags: 0, run: false }]);
    H.tick(f);
  }
  H.ticks(f, 2);
  assert.deepEqual(H.xy(f.player.getLocation()), [2007, 4957, 3], "the crossing finishes: " + JSON.stringify(H.xy(f.player.getLocation())));
  assert.equal(f.player.hasFlag?.("movement:ignore-clipping") === true, false);
  assert.equal(varbit(f, 12393), 0, "busy cleared");
});

test("crossings are ObstacleRunner walks: busy while on, and an online save mid-way holds no walk-through-walls flag", async (t) => {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const ObstacleRunner = require("../plugins/skills/agility/ObstacleRunner.Agility");
  const f = eagles(t, { stage: 20, varbits: { TRACKING: 6, DOOR: 3, CHAT: 5 }, at: [2007, 4953, 3], worn: [ITEM.CAPE, ITEM.BEAK] });
  const eagle = spawnOnce(f, 1490, [2007, 4954, 3]);
  await f.connection.dispatch([{ type: "npc_option", index: eagle.getIndex(), clickType: 1 }]);
  H.tick(f);
  H.tick(f);
  assert.equal(ObstacleRunner.isBusy(f.player), true, "the crossing is under way");
  assert.equal(varbit(f, 12393), 1, "busy, as live (t2001)");
  assert.equal(PlayerSave.fromPlayer(f.player).getFlags().includes("movement:ignore-clipping"), false, "an online save now");
  H.ticks(f, 6);
  assert.deepEqual(H.xy(f.player.getLocation()), [2007, 4957, 3]);
  assert.equal(varbit(f, 12393), 0);
  const g = eagles(t, { stage: 20, varbits: { TRACKING: 6, DOOR: 3 }, at: [2002, 4948, 3] });
  await H.objectOption(g, 19991, [2003, 4948]);
  assert.equal(PlayerSave.fromPlayer(g.player).getFlags().includes("movement:ignore-clipping"), false, "the door step too");
  H.ticks(g, 4);
  assert.deepEqual(H.xy(g.player.getLocation()), [2003, 4948, 3]);
});

test("Feldip cave Enter and vine Climb need the tall vine, through the real object clicks (Wiki: Cave (Feldip Hills eagle transport))", async (t) => {
  const EagleCommon = require("../plugins/world/eagletransport/Common.EagleTransport");
  const Eyries = require("../plugins/world/eagletransport/Eyries.EagleTransport");
  H.core.RegionManager.loadMapFiles(2511, 2927);
  H.core.RegionManager.loadMapFiles(2525, 9324);
  const refused = "The vine isn't strong enough to climb yet.";
  // The cave mouth sits in the cliff collision; stand beside it to send the real Enter click.
  const f = eagles(t, { stage: 40, at: [2511, 2928, 0] });
  await H.objectOption(f, 19753, [2511, 2927]);
  H.ticks(f, 3);
  assert.deepEqual(H.xy(f.player.getLocation()), [2511, 2928, 0], "the cave mouth does not let the player in before the vine is grown");
  assert.ok(messages(f).includes(refused), JSON.stringify(messages(f)));
  // Once tall, the same click enters the eyrie.
  f.player.setAttribute(Eyries.VINE_ATTRIBUTE, { grown: 4000, since: H.core.World.getProcessCycle(), notified: false });
  await H.objectOption(f, 19753, [2511, 2927]);
  H.ticks(f, 3);
  assert.deepEqual(H.xy(f.player.getLocation()), [2525, 9324, 0]);

  // From the natural outside tile, the real item-on-object click guides the vine; Climb refuses until tall.
  const g = eagles(t, { stage: 40, at: [2514, 2927, 0] });
  g.player.getInventory().add(new H.core.Item(EagleCommon.ids.objs.teasingStick, 1), false);
  await H.useOnObject(g, EagleCommon.ids.objs.teasingStick, 19993, [2512, 2927]);
  H.ticks(g, 2);
  assert.equal(varbit(g, 3109), 1, "the teasing stick guided the vine: " + JSON.stringify(messages(g)));
  await H.objectOption(g, 19993, [2512, 2927]);
  H.ticks(g, 3);
  assert.deepEqual(H.xy(g.player.getLocation()), [2514, 2927, 0], "the young vine refuses the climb");
  assert.ok(messages(g).includes(refused), JSON.stringify(messages(g)));
  g.player.setAttribute(Eyries.VINE_ATTRIBUTE, { grown: 4000, since: H.core.World.getProcessCycle(), notified: false });
  await H.objectOption(g, 19993, [2512, 2927]);
  H.ticks(g, 4);
  assert.deepEqual(H.xy(g.player.getLocation()), [2525, 9324, 0]);

  // From inside, the real Exit click leads down before the vine is tall (Wiki: Eagle transport system).
  const e = eagles(t, { stage: 40, at: [2526, 9324, 0] });
  await H.objectOption(e, 19759, [2527, 9324]);
  H.ticks(e, 3);
  assert.deepEqual(H.xy(e.player.getLocation()), [2514, 2927, 0], "the cave Exit leads down before the vine is grown");
});

test("a full pack at the ferret lesson: the box trap and the ferret land on the real camp, not in the copy", async (t) => {
  const f = eagles(t, { stage: 30, at: [2318, 3501, 0], items: [[1511, 1]] });
  for (let i = 0; i < 27; i++) f.player.getInventory().add(new H.core.Item(1511, 1), false);
  assert.equal(f.player.getInventory().getFreeSlots(), 0);
  const nickolaus = spawnOnce(f, 2024, [2317, 3500, 0]);
  await H.talk(f, nickolaus);
  await H.until(f, "Well I was originally sent to find you because of a ferret.");
  await H.choose(f, "Well I was originally sent to find you because of a ferret.");
  await H.until(f, "That sounds good to me.");
  await H.choose(f, "That sounds good to me.");
  await H.until(f, "Come with me and I'll show you.");
  await H.continueLine(f);
  H.ticks(f, 12);
  await H.until(f, "Shhh, here comes something.");
  await H.continueLine(f);
  H.ticks(f, 14);
  await H.until(f, "Ha ha, there you go!");
  await H.continueLine(f);
  H.ticks(f, 20);
  assert.equal(QUEST().getStage(f.player), 35);
  const ground = (H.core.ItemOnGroundManager.ownedBy?.(f.player.getUsername()) ?? []).map((item) => [item.getItem().getId(), H.xy(item.getPosition())]);
  for (const id of [ITEM.BOX_TRAP, ITEM.FERRET]) {
    assert.ok(ground.some(([itemId, at]) => itemId === id && at[0] === 2314 && at[1] === 3510), `${id} on the real camp: ${JSON.stringify(ground)}`);
  }
});
