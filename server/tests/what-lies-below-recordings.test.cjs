// What Lies Below against public recordings: rsprox.com 3250b988 (the whole quest) and seven more, rsprox.net 3172, 3216,
// 3221 and 1636. Each test names the ticks it follows. Talks and clicks are packets; each tick runs as World.process does.
const { before, after, test } = require("node:test");
const { DIARIES } = require("../plugins/achievements/diaries/Data.AchievementDiaries");
const { h, assert, RAT, LIBRARY, SHOP, STATUE, TUNNEL, setup, enter, beside, play } = require("./what-lies-below-harness.cjs");

let PendingHit;
before(async () => {
  await setup();
  ({ PendingHit } = require("../dist/game/content/combat/hit/PendingHit"));
});
after(h.teardown);

const LETTER_GIVEN = 30, LETTER_BURNT = 40, SECRET = 45, BRIEFED = 50, ARREST = 110, FIGHT = 120, COMPLETE = 150;
const STATUE_LOC = 23096, STATUE_LOC_TILE = [3283, 3468]; // the multiloc on the map
const EXCAVATE = 1, ENTER = 1;
const TUNNEL_ATTRIBUTE = "what-lies-below:tunnel";
/** Each line's chat head and words, as the client's packets had them. */
const heads = (lines) => lines.map(({ sent, head }) => [head, sent]);

test("Rat's talk after the quest has the recorded chat heads (3172 ticks 1989-1994)", async (t) => {
  const f = enter(t, { stage: COMPLETE, at: RAT, name: "ratfriend" });
  await h.talk(f, beside(f, h.core.NpcIdentifiers.RAT_BURGISS));
  assert.deepEqual(heads(await play(f)), [
    [567, "Hi, Rat!"],
    [569, "Ah! ratfriend! You did a fine service for us. You might make a good member of the VPSG one day, with a little training and a bit more muscle!"],
    [554, "So, do you have any more jobs for me to do?"],
    [591, "At the moment, no. Things seem pretty quiet. However, I have heard a rumour about something strange going on in...hmm, no, I think we can handle this one for now."],
    [568, "But, who knows? We may need your assistance again soon. Thank you, ratfriend."],
    [567, "Any time, Rat!"],
  ]);
});

test("the talk as the tunnel opens has the recorded chat heads (28f8b7c0 ticks 1384-1388, 71635062 ticks 1429-1433)", async (t) => {
  const f = enter(t, { stage: BRIEFED, at: STATUE, items: ["BRONZE_PICKAXE"] });
  await h.clickObject(f, STATUE_LOC, STATUE_LOC_TILE, EXCAVATE);
  assert.deepEqual(heads(await play(f)), [
    [567, "You did it! Oh, well done! How exciting!"],
    [567, "Right, well, I better see what's down there, then."],
  ]);
});

test("Anna's talk after the dig has the recorded chat heads (3221 ticks 1908-1912)", async (t) => {
  const f = enter(t, { stage: COMPLETE, at: STATUE, attributes: { [TUNNEL_ATTRIBUTE]: 1 } });
  await h.talk(f, beside(f, h.core.NpcIdentifiers.ANNA_JONES));
  assert.deepEqual(heads(await play(f)), [
    [567, "You opened the tunnel; well done!"],
    [554, "Aren't you going to go inside?"],
    [613, "I'd better not. My orders were to open up the entrance and wait for Surok to arrive. When he gets here, we'll go in together. He promised me a lot of gold for this job!"],
    [588, "Okay, then. I'm going in to have a look!"],
  ]);
});

test("Zaff's talk about battlestaves after the quest has the recorded chat heads (3216 ticks 1286-1287)", async (t) => {
  const battlestaves = "Have you any extra stock of battlestaffs I can buy?";
  // He sells them only after a Varrock diary tier (Wiki: Zaff).
  const easy = DIARIES.find(({ key }) => key === "varrock").tiers.easy.tasks.map(({ key }) => key);
  const f = enter(t, { stage: COMPLETE, at: SHOP, attributes: { "achievement-diaries:tasks": { varrock: easy } } });
  await h.talk(f, beside(f, h.core.NpcIdentifiers.ZAFF));
  const opening = await play(f);
  assert.ok(opening.menu?.split("|").includes(battlestaves), opening.menu);
  const lines = heads(await play(f, [battlestaves]));
  assert.deepEqual(lines.slice(0, 2), [
    [554, battlestaves],
    [593, "For you, my friend, maybe. Take a look in the barrel in the corner."],
  ]);
});

const RESEARCH = "In my research, I have uncovered a most astounding spell that will allow me to transform simple clay into solid gold bars!";
const GOLD = "Now I am ready to use the spell to create all the gold I...uh...the city wants. I would gladly share this gold with you; I simply need a few more things!";
const NEED = "Okay, what do you need?";

for (const [name, stage, items, picks] of [
  ["asked with \"Go on, then!\"", LETTER_GIVEN, ["LETTER_TO_SUROK"], ["Go on, then!"]],
  ["asked with \"Is it a BIG secret?\"", LETTER_GIVEN, ["LETTER_TO_SUROK"], ["Is it a BIG secret?"]],
  ["asked after the letter burnt in an earlier talk", LETTER_BURNT, [], ["Go on, then!"]],
  ["picked up where an earlier talk stopped", SECRET, [], []],
]) {
  test(`Surok tells of the gold once, ${name} (3250b988 ticks 15866-15880, 38f9b57f tick 745)`, async (t) => {
    const f = enter(t, { stage, at: LIBRARY, items });
    await h.talk(f, beside(f, h.core.NpcIdentifiers.SUROK_MAGIS));
    const lines = heads(await play(f, picks));
    const at = lines.findIndex(([, text]) => text === RESEARCH);
    assert.deepEqual(lines.slice(at, at + 3), [[590, RESEARCH], [590, GOLD], [588, NEED]]);
    assert.equal(lines.filter(([, text]) => text === GOLD).length, 1);
    assert.equal(h.stage(f), BRIEFED);
  });
}

const VARBIT_SUROK_VIS = 9654;
const SUROK_IN_LIBRARY = 6186; // the multinpc on the map
const DEFENDER = "defender_of_varrock", DREAM = 36, INVASION = 38, DEFENDER_COMPLETE = 56;

const surokVis = (f) => f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === VARBIT_SUROK_VIS).at(-1)?.args[1];

test("Surok is gone from the library from the invasion in Defender of Varrock on (1636 tick 3534; 3172 and 482 at login)", async (t) => {
  const f = enter(t, { stage: COMPLETE, at: LIBRARY });
  const surok = beside(f, SUROK_IN_LIBRARY);
  h.quest(DEFENDER).setStage(f.player, DREAM);
  assert.equal(surokVis(f), 1);
  await h.talk(f, surok);
  assert.ok(h.shown(f), "he still answers before the invasion");
  await play(f);

  h.quest(DEFENDER).setStage(f.player, INVASION);
  assert.equal(surokVis(f), 2);
  await h.talk(f, surok);
  assert.equal(h.shown(f), null, "nobody is there to talk to");

  h.quest(DEFENDER).setStage(f.player, DEFENDER_COMPLETE);
  f.calls.length = 0;
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(surokVis(f), 2);
});

const DIG_ANIMATION = 625, CLIMB_ANIMATION = 6103;
const ELSEWHERE = [3222, 3218, 0];

const tile = ({ player }) => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];
const moveTo = (f, to) => f.player.moveTo(new h.core.Location(...to));

/** Clicks the statue and plays on until the player's animation shows the work has begun. */
async function atStatue(f, clickType, animation) {
  await h.clickObject(f, STATUE_LOC, STATUE_LOC_TILE, clickType);
  for (let i = 0; i < 10 && !f.animations.some(({ id }) => id === animation); i++) h.tick(f);
  assert.ok(f.animations.some(({ id }) => id === animation), "the statue answers");
}

test("the dig opens the tunnel after 17 ticks (3250b988 ticks 16068-16088)", async (t) => {
  const f = enter(t, { stage: BRIEFED, at: STATUE, items: ["BRONZE_PICKAXE"] });
  await atStatue(f, EXCAVATE, DIG_ANIMATION);
  const began = f.animations.find(({ id }) => id === DIG_ANIMATION).tick;
  h.ticks(f, 20);
  const opened = f.messages.find(({ text }) => text.startsWith("The tunnel shudders"));
  assert.equal(opened.tick - began, 17);
  assert.deepEqual(f.animations.filter(({ id }) => [857, 6102].includes(id)).map(({ id, tick }) => [id, tick - began]), [[857, 9], [6102, 12]]);
});

test("the dig stops for a player who is moved from the statue, who can walk again and dig later", async (t) => {
  const f = enter(t, { stage: BRIEFED, at: STATUE, items: ["BRONZE_PICKAXE"] });
  await h.dispatch(f, { type: "object_option", id: STATUE_LOC, x: STATUE_LOC_TILE[0], y: STATUE_LOC_TILE[1], clickType: EXCAVATE });
  for (let i = 0; i < 10 && !f.animations.some(({ id }) => id === DIG_ANIMATION); i++) h.tick(f);
  moveTo(f, ELSEWHERE);
  h.ticks(f, 2);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  h.ticks(f, 20);
  assert.equal(Number(f.player.getAttribute(TUNNEL_ATTRIBUTE)) || 0, 0);
  assert.equal(h.shown(f), null);
  assert.ok(!f.animations.some(({ id }) => id === 857));
});

test("the climb into the tunnel lands after 2 ticks, but not for a player who has left the statue", async (t) => {
  for (const [left, expected] of [[false, TUNNEL], [true, ELSEWHERE]]) {
    const f = enter(t, { stage: BRIEFED, at: STATUE, attributes: { [TUNNEL_ATTRIBUTE]: 1 } });
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    await h.dispatch(f, { type: "object_option", id: STATUE_LOC, x: STATUE_LOC_TILE[0], y: STATUE_LOC_TILE[1], clickType: ENTER });
    for (let i = 0; i < 10 && !f.animations.some(({ id }) => id === CLIMB_ANIMATION); i++) h.tick(f);
    assert.ok(f.animations.some(({ id }) => id === CLIMB_ANIMATION));
    if (left) moveTo(f, ELSEWHERE);
    h.ticks(f, 4);
    assert.deepEqual(tile(f), expected);
  }
});

/** Kills the player and ticks to the respawn; until then the death holds them, whatever they were in the middle of. */
function dieAndRespawn(f) {
  f.player.setHitpoints(0);
  f.player.appendDeath();
  h.tick(f);
  let held = 0;
  for (; held < 20 && f.player.isDyingReturn(); held++) {
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, `held on tick ${held} of the death`);
    assert.equal(f.player.isUntargetable(), true, `untargetable on tick ${held} of the death`);
    h.tick(f);
  }
  assert.ok(held > 3 && !f.player.isDyingReturn(), "the death ran its course");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(f.player.isUntargetable(), false);
}

/**
 * Starts a teleport the player did not ask for, as the ring of life's, and ticks to its landing; until then it holds them
 * where they are, with no box open, whatever they were in the middle of.
 */
function teleportAway(f, name) {
  const { TeleportHandler, TeleportType } = h.core;
  const at = tile(f), area = f.player.getPrivateArea();
  TeleportHandler.teleport(f.player, new h.core.Location(...ELSEWHERE), TeleportType.NORMAL, false);
  let held = 0;
  for (; held < 10 && f.player.isTeleportingReturn(); held++) {
    assert.deepEqual(tile(f), at, `${name}: still there on tick ${held} of the teleport`);
    assert.equal(f.player.getPrivateArea(), area, `${name}: no other area on tick ${held} of the teleport`);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, `${name}: held on tick ${held} of the teleport`);
    assert.equal(f.player.isUntargetable(), true, `${name}: untargetable on tick ${held} of the teleport`);
    assert.ok(!h.shown(f)?.text, `${name}: no box on tick ${held} of the teleport`);
    h.tick(f);
  }
  assert.ok(held > 1 && !f.player.isTeleportingReturn(), `${name}: the teleport ran its course`);
  h.ticks(f, 6);
  assert.deepEqual(tile(f), ELSEWHERE, name);
  assert.equal(f.player.getPrivateArea(), null, name);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, name);
  assert.equal(f.player.isUntargetable(), false, name);
  assert.equal(h.shown(f), null, name);
}

test("a teleport that starts on any tick of the dig runs its course, and no tunnel opens", async (t) => {
  for (let ticks = 0; ticks < 17; ticks++) {
    const f = enter(t, { stage: BRIEFED, at: STATUE, items: ["BRONZE_PICKAXE"] });
    await h.dispatch(f, { type: "object_option", id: STATUE_LOC, x: STATUE_LOC_TILE[0], y: STATUE_LOC_TILE[1], clickType: EXCAVATE });
    for (let i = 0; i < 10 && !f.animations.some(({ id }) => id === DIG_ANIMATION); i++) h.tick(f);
    const began = f.animations.find(({ id }) => id === DIG_ANIMATION).tick;
    while (f.tick < began + ticks) h.tick(f);
    teleportAway(f, `${ticks} ticks into the dig`);
    h.ticks(f, 20);
    assert.equal(Number(f.player.getAttribute(TUNNEL_ATTRIBUTE)) || 0, 0);
    assert.equal(h.shown(f), null);
  }
});

test("a player who dies at the dig is held by the death to the end, and no tunnel opens", async (t) => {
  const f = enter(t, { stage: BRIEFED, at: STATUE, items: ["BRONZE_PICKAXE"] });
  await h.dispatch(f, { type: "object_option", id: STATUE_LOC, x: STATUE_LOC_TILE[0], y: STATUE_LOC_TILE[1], clickType: EXCAVATE });
  for (let i = 0; i < 10 && !f.animations.some(({ id }) => id === DIG_ANIMATION); i++) h.tick(f);
  h.tick(f);
  dieAndRespawn(f);
  h.ticks(f, 20);
  assert.equal(Number(f.player.getAttribute(TUNNEL_ATTRIBUTE)) || 0, 0);
  assert.equal(h.shown(f), null);
});

/** Arrests Surok up to the fade before the fight. */
async function libraryGoesDark(t) {
  const f = enter(t, { stage: ARREST, at: LIBRARY, items: ["BEACON_RING"] });
  await h.talk(f, beside(f, h.core.NpcIdentifiers.SUROK_MAGIS_2));
  const lines = await play(f);
  if (lines.menu) await play(f, [lines.menu.split("|")[0]], ({ text }) => text.startsWith("I am a Dagon'hai!"));
  for (let i = 0; i < 5 && h.stage(f) !== FIGHT; i++) await h.continueLine(f);
  assert.equal(h.stage(f), FIGHT);
  await h.continueLine(f);
  assert.ok(f.calls.some(({ args }) => args.some((arg) => String(arg).startsWith("The room grows dark"))), "the fade has begun");
  return f;
}

test("a player who dies while the library goes dark is held by the death to the end, and there is no fight", async (t) => {
  for (const ticks of [0, 1, 2]) {
    const f = await libraryGoesDark(t);
    h.ticks(f, ticks);
    dieAndRespawn(f);
    const at = tile(f);
    h.ticks(f, 6);
    assert.deepEqual(tile(f), at);
    assert.equal(h.stage(f), ARREST);
    assert.equal(h.shown(f), null);
    assert.equal(f.player.getPrivateArea(), null);
  }
});

test("a teleport that starts on any tick of the library going dark runs its course, and there is no fight", async (t) => {
  for (const ticks of [0, 1, 2]) {
    const f = await libraryGoesDark(t);
    h.ticks(f, ticks);
    teleportAway(f, `${ticks} ticks into the fade`);
    assert.equal(h.stage(f), ARREST);
  }
});

test("a player moved away while the library goes dark is not pulled into the fight", async (t) => {
  const f = await libraryGoesDark(t);
  moveTo(f, ELSEWHERE);
  h.ticks(f, 6);
  assert.deepEqual(tile(f), ELSEWHERE);
  assert.equal(h.stage(f), ARREST);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(h.shown(f), null);
});

const KING = 4163;
const EVIL_KING = "Uh oh! King Roald looks evil!";

/** Arrests Surok and plays the opening of the fight up to the player's "Uh oh!", left open; `f.king` is the King. */
async function facingTheKing(t) {
  const f = enter(t, { stage: ARREST, at: LIBRARY, items: ["BEACON_RING"] });
  const { World } = h.core;
  await h.talk(f, beside(f, h.core.NpcIdentifiers.SUROK_MAGIS_2));
  await play(f, ["Bring it on!"], ({ text }) => text === EVIL_KING);
  f.king = [...World.getNpcs()].find((npc) => npc?.getId?.() === KING && npc.getPrivateArea() === f.player.getPrivateArea());
  f.shouts = [];
  const say = f.king.forceChat.bind(f.king);
  f.king.forceChat = (text) => { f.shouts.push(f.tick); return say(text); };
  return f;
}

test("the King waits for the player to continue \"Uh oh!\", and his shouts count from it (3250b988 ticks 16994-17044, 38f9b57f 2159-2209)", async (t) => {
  const f = await facingTheKing(t);
  assert.equal(h.shown(f).text, EVIL_KING);
  const line = f.tick;
  const target = () => f.king.getCombat().getTarget();
  h.ticks(f, 10);
  assert.equal(h.shown(f)?.text, EVIL_KING, "the line stays until it is continued");
  assert.equal(target(), null, "the King has not begun");
  await h.continueLine(f);
  h.ticks(f, 1);
  assert.equal(target(), f.player);
  assert.equal(h.shown(f), null);
  while (f.tick < line + 52) h.tick(f);
  assert.deepEqual(f.shouts.map((tick) => tick - line), [25, 50]);
});

const MINIMAP_STATE = 6719, MINIMAP_OFF = 2;
const ATTACK = 2, PRAYER_BOOK = 541;
const varbit = (f, id) => f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === id).at(-1)?.args[1];

/** Sends a click while "Uh oh!" is open, without the harness's own continue. */
const click = async (f, packet) => { await f.connection.dispatch([packet]); h.tick(f); };

test("Attack on the King closes \"Uh oh!\" and starts the fight, with the minimap still off (e091c3bf ticks 1709-1711)", async (t) => {
  const f = await facingTheKing(t);
  assert.equal(varbit(f, MINIMAP_STATE), MINIMAP_OFF);
  await click(f, { type: "npc_option", index: f.king.getIndex(), clickType: ATTACK });
  assert.equal(h.shown(f), null, "the line closes with the click");
  assert.equal(f.player.getCombat().getTarget(), f.king, "the player attacks him");
  h.ticks(f, 1);
  assert.equal(f.king.getCombat().getTarget(), f.player, "and he the player");
  assert.equal(varbit(f, MINIMAP_STATE), MINIMAP_OFF);
});

test("a prayer the player cannot use, a walk and Escape each close \"Uh oh!\" for good, and the player can walk", async (t) => {
  const { PrayerHandler } = h.core;
  for (const [name, packet, box] of [
    ["prayer", ({ player }) => {
      const childId = PrayerHandler.childForPrayer(PrayerHandler.PROTECT_FROM_MELEE, player);
      return { type: "widget_action", widgetId: (PRAYER_BOOK << 16) | childId, groupId: PRAYER_BOOK, childId, buttonNum: 1 };
    }, /^You need a .*Prayer.* level of 43/],
    ["walk", ({ player }) => ({ type: "move", worldX: player.getLocation().getX() - 1, worldY: player.getLocation().getY(), modifierFlags: 0, run: false })],
    ["escape", () => ({ type: "interface_close" })],
  ]) {
    const f = await facingTheKing(t);
    const from = tile(f);
    await click(f, packet(f));
    if (box) assert.match(h.shown(f)?.text ?? "", box, name);
    else assert.equal(h.shown(f), null, name);
    if (name === "walk") assert.deepEqual(tile(f), [from[0] - 1, from[1], from[2]]);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, name);
    h.ticks(f, 2);
    assert.equal(f.king.getCombat().getTarget(), f.player, name);
    h.ticks(f, 8);
    assert.notEqual(h.shown(f)?.text, EVIL_KING, `${name}: the line does not come back`);
  }
});

test("the King shouts on through Zaff's cure, 25 ticks after his last shout (4a6117eb ticks 2278-2303, 28f8b7c0 tick 2185, 5d4fad13 tick 12670)", async (t) => {
  const f = await facingTheKing(t);
  const line = f.tick;
  await h.continueLine(f);
  while (f.tick < line + 43) h.tick(f);
  f.king.setHitpoints(1);
  await f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, option: "Operate", itemId: h.core.ItemIdentifiers.BEACON_RING,
    slot: f.player.getInventory().getSlotForItemId(h.core.ItemIdentifiers.BEACON_RING) }]);
  const ring = f.tick;
  while (f.tick < line + 80) h.tick(f);
  assert.deepEqual(f.shouts.map((tick) => tick - line), [25, 50, ring + 10 - line], "25, 50 and his \"Wh...!\"; none once he is gone");
});

const WEAK = 3, INVENTORY_WIDGET = 149 << 16;

/** Plays the fight to its end: the King at `WEAK` hitpoints and the ring operated. */
async function ringForZaff(f) {
  const { BEACON_RING } = h.core.ItemIdentifiers;
  await h.continueLine(f);
  h.ticks(f, 2);
  f.king.setHitpoints(WEAK);
  await f.connection.dispatch([{ type: "inventory_action", widgetId: INVENTORY_WIDGET, option: "Operate", itemId: BEACON_RING,
    slot: f.player.getInventory().getSlotForItemId(BEACON_RING) }]);
}

const SUMMON = "Now would be a good time to summon Zaff!", HIT_DELAY = 3;

/** The fight under way, the King at `hitpoints` and only the test's own hits on him. */
async function fighting(t, hitpoints) {
  const f = await facingTheKing(t);
  await h.continueLine(f);
  h.ticks(f, 2);
  f.king.setHitpoints(hitpoints);
  f.hints = [];
  const send = f.player.sendMessage.bind(f.player);
  f.player.sendMessage = (text) => { if (text === SUMMON) f.hints.push(f.tick); return send(text); };
  return f;
}

/** A player's attack for `damage` this tick, landing HIT_DELAY ticks and an NPC's one later; returns the hit. */
function strike(f, damage) {
  const { CombatFactory } = h.core;
  const hit = new PendingHit(f.player, f.king, CombatFactory.MELEE_COMBAT, { delay: HIT_DELAY, damage, rollAccuracy: false });
  CombatFactory.addPendingHit(hit);
  return hit;
}

/** Ticks on until such a hit has landed; the King's turn runs his hit queue, as World.process does. */
function land(f) {
  for (let i = 0; i < HIT_DELAY + 2; i++) {
    h.tick(f);
    f.king.getCombat().getHitQueue().process(h.core.World.getProcessCycle());
  }
}

test("the summon message comes with the attack that leaves the King on 1, before it lands (38f9b57f ticks 2202-2209, 3250b988 17084-17091)", async (t) => {
  const f = await fighting(t, 13);
  strike(f, 10);
  land(f);
  assert.equal(f.king.getHitpoints(), 3);
  assert.deepEqual(f.hints, [], "a hit that leaves him 3 brings no message");
  const attack = f.tick;
  strike(f, 9);
  assert.deepEqual(f.hints, [attack]);
  assert.equal(f.king.getHitpoints(), 3, "the hit is still on its way");
  land(f);
  assert.equal(f.king.getHitpoints(), 1);
  strike(f, 9);
  land(f);
  assert.deepEqual(f.hints, [attack], "one message for the whole fight");
});

test("the ring works on the tick of the summon message, while the hit that brought it is on its way (71635062 ticks 2247-2248)", async (t) => {
  const f = await fighting(t, 13);
  const { BEACON_RING } = h.core.ItemIdentifiers;
  strike(f, 12);
  assert.deepEqual(f.hints, [f.tick]);
  assert.equal(f.king.getHitpoints(), 13, "the hit is still on its way");
  const from = f.tick, said = listen(f, from);
  await f.connection.dispatch([{ type: "inventory_action", widgetId: INVENTORY_WIDGET, option: "Operate", itemId: BEACON_RING,
    slot: f.player.getInventory().getSlotForItemId(BEACON_RING) }]);
  land(f);
  assert.equal(f.king.getHitpoints(), 13, "no blow lands during the cure");
  const lines = await play(f, [], ({ text }) => text.startsWith("The king's mind"));
  assert.match(lines.at(-1)?.text ?? "", /^The king's mind has been restored to him/);
  assert.equal(Number(f.player.getAttribute("what-lies-below:failed")) || 0, 0, "the call was not too soon");
  assert.equal(h.stage(f), FIGHT);
  assert.ok(said.some(([, text]) => text === "Wh...!"));
});

const THRALL = 10880, THRALL_ATTACK = 11101; // the greater ghostly thrall
const BOOK_OF_THE_DEAD = 25818;

/** One tick with the King's turn, which runs his hit queue. */
function turn(f) {
  h.tick(f);
  f.king.getCombat().getHitQueue().process(h.core.World.getProcessCycle());
}

/** The fight with a greater ghostly thrall, cast by the player, that has hit the King and has its next shot in the air. */
async function thrallShooting(t) {
  const f = await fighting(t, 70);
  const { ArceuusSpells, Item, ItemIdentifiers, MagicSpellbook, Skill, World } = h.core;
  f.player.setSpellbook(MagicSpellbook.ARCEUUS);
  for (const skill of [Skill.MAGIC, Skill.PRAYER]) {
    f.player.getSkillManager().setMaxLevels(skill, 99);
    f.player.getSkillManager().setCurrentLevel(skill, 99, false);
  }
  for (const [id, amount] of [[BOOK_OF_THE_DEAD, 1], [ItemIdentifiers.BLOOD_RUNE, 5], [ItemIdentifiers.FIRE_RUNE, 10], [ItemIdentifiers.COSMIC_RUNE, 1]]) {
    f.player.getInventory().add(new Item(id, amount), false);
  }
  h.quest("a_kingdom_divided").setStage(f.player, h.quest("a_kingdom_divided").completionValue);
  ArceuusSpells.handleSpell(f.player, "resurrect greater ghost");
  const queue = World.getAddNPCQueue(), at = queue.findIndex((npc) => npc.getId() === THRALL);
  assert.ok(at >= 0, `the thrall rises: ${f.messages.at(-1)?.text}`);
  const [thrall] = queue.splice(at, 1);
  World.getNpcs().add(thrall);
  f.npcs.push(thrall);
  f.thrall = { attacks: [], hits: [] };
  const animate = thrall.performAnimation.bind(thrall), hitQueue = f.king.getCombat().getHitQueue(), add = hitQueue.addPendingDamage.bind(hitQueue);
  thrall.performAnimation = (animation) => { if (animation.getId() === THRALL_ATTACK) f.thrall.attacks.push(f.tick); return animate(animation); };
  hitQueue.addPendingDamage = (hits) => { f.thrall.hits.push(...hits.filter((hit) => hit.getOrigin?.() === "thrall").map(() => f.tick)); return add(hits); };
  strike(f, 2);
  for (let i = 0; i < 20 && !(f.thrall.hits.length && f.thrall.attacks.at(-1) === f.tick); i++) turn(f);
  assert.ok(f.thrall.hits.length && f.thrall.attacks.at(-1) === f.tick, "it has hit him, and shoots again on this tick");
  return f;
}

const operateRing = (f) => f.connection.dispatch([{ type: "inventory_action", widgetId: INVENTORY_WIDGET, option: "Operate",
  itemId: h.core.ItemIdentifiers.BEACON_RING, slot: f.player.getInventory().getSlotForItemId(h.core.ItemIdentifiers.BEACON_RING) }]);

test("a summoned thrall does not hurt the King once the ring is operated, neither in the cure nor when it is too soon", async (t) => {
  for (const [name, hitpoints, failed] of [["the cure", 4, 0], ["too soon", 60, 1]]) {
    const f = await thrallShooting(t);
    f.king.setHitpoints(hitpoints);
    const before = { attacks: [...f.thrall.attacks], hits: [...f.thrall.hits] };
    await operateRing(f);
    for (let i = 0; i < 10; i++) {
      turn(f);
      assert.equal(f.king.getHitpoints(), hitpoints, `${name}: ${i + 1} ticks after the ring`);
    }
    assert.deepEqual(f.thrall, before, `${name}: no shot lands and none follows`);
    assert.equal(Number(f.player.getAttribute("what-lies-below:failed")) || 0, failed, name);
  }
});

test("no hit takes the King below 1, and a hit on him there is a 0 without Hitpoints XP (e091c3bf ticks 1750-1767, 38f9b57f 2207-2214)", async (t) => {
  const f = await fighting(t, 6);
  const { Skill } = h.core;
  const experience = () => f.player.getSkillManager().getExperience(Skill.HITPOINTS);
  assert.equal(strike(f, 20).getTotalDamage(), 5);
  land(f);
  assert.equal(f.king.getHitpoints(), 1);
  const before = experience();
  assert.equal(strike(f, 20).getTotalDamage(), 0);
  land(f);
  assert.equal(f.king.getHitpoints(), 1);
  assert.equal(experience(), before);
});

test("two hits on their way together also leave the King on 1, with one message", async (t) => {
  const f = await fighting(t, 10);
  strike(f, 6);
  h.tick(f);
  const second = strike(f, 6);
  assert.deepEqual(f.hints, [], "neither attack is his last by itself");
  land(f);
  assert.equal(f.king.getHitpoints(), 1);
  assert.equal(second.getTotalDamage(), 3);
  assert.equal(f.hints.length, 1);
});

test("damage dealt straight to the King, as a thrall's is, also stops at his last hitpoint and brings the message", async (t) => {
  const { HitDamage } = require("../dist/game/content/combat/hit/HitDamage");
  const { HitMask } = require("../dist/game/content/combat/hit/HitMask");
  for (const origin of ["thrall", "recoil", "vengeance", null]) {
    const f = await fighting(t, 5);
    /** The splat and its colour for `damage` from `origin`, landed as ArceuusThralls lands its own. */
    const direct = (damage) => {
      const hit = new HitDamage(damage, HitMask.RED).setSource(f.player).setOrigin(origin);
      f.king.getCombat().getHitQueue().addPendingDamage([hit]);
      h.tick(f);
      f.king.getCombat().getHitQueue().process(h.core.World.getProcessCycle());
      return [hit.getDamage(), hit.getHitmask()];
    };
    assert.deepEqual(direct(2), [2, HitMask.RED], origin);
    assert.deepEqual([f.king.getHitpoints(), f.hints.length], [3, 0], origin);
    assert.deepEqual(direct(3), [2, HitMask.RED], `${origin}: only what leaves him on 1 shows`);
    assert.deepEqual([f.king.getHitpoints(), f.hints.length], [1, 1], origin);
    assert.deepEqual(direct(3), [0, HitMask.BLUE], `${origin}: a 0 on his last hitpoint`);
    assert.deepEqual([f.king.getHitpoints(), f.hints.length], [1, 1], origin);
  }
});

/** Every overhead line of the fight's actors from here on, as [ticks since `from`, text]. */
function listen(f, from) {
  const said = [];
  for (const npc of h.core.World.getNpcs()) {
    if (!npc || npc.getPrivateArea() !== f.player.getPrivateArea()) continue;
    const say = npc.forceChat.bind(npc);
    npc.forceChat = (text) => { said.push([f.tick - from, text]); return say(text); };
  }
  return said;
}

test("Surok tries to teleport away 10 ticks after Zaff's threat is continued (3250b988 ticks 17121-17139, 38f9b57f 2239-2257)", async (t) => {
  const f = await facingTheKing(t);
  await ringForZaff(f);
  await play(f, [], ({ text }) => text === "You will not escape justice this time, Surok!");
  await h.continueLine(f);
  const from = f.tick, said = listen(f, from);
  while (f.tick < from + 18) h.tick(f);
  assert.deepEqual(said, [[10, "Mirra din namus!!"], [12, "Stop!!"], [14, "Noooooooo!!"]]);
  assert.match(h.shown(f).text, /^Your teleport spell has been corrupted, Surok!/);
  assert.equal(f.messages.find(({ text }) => text === "Surok looks like he's trying to teleport away.").tick - from, 10);
});

const DARK_AGAIN = "The room grows dark again and you sense objects moving...";
const SEALED = 140;
const LIBRARY_AFTER = [3208, 3496, 0], ZAFF_SHOP = [3204, 3434, 0];

/** Plays from the ring to the continue of Zaff's farewell; `f.tick` is then the tick the room goes dark. */
async function farewell(t) {
  const f = await facingTheKing(t);
  await ringForZaff(f);
  await play(f, [], ({ text }) => text.startsWith("Thank you for your help"));
  assert.equal(h.stage(f), SEALED);
  await h.continueLine(f);
  h.ticks(f, 1);
  return f;
}

test("the library lights up behind \"The room grows dark again\", which the player continues (3250b988 ticks 17158-17167)", async (t) => {
  const f = await farewell(t);
  const dark = f.tick;
  h.ticks(f, 3);
  assert.deepEqual(tile(f), LIBRARY_AFTER);
  assert.ok(!h.shown(f)?.text, "no continue while it is dark");
  h.ticks(f, 1);
  assert.equal(f.tick - dark, 4);
  assert.equal(h.shown(f)?.text, DARK_AGAIN);
  h.ticks(f, 10);
  assert.equal(h.shown(f)?.text, DARK_AGAIN, "it stays until it is continued");
  await h.continueLine(f);
  assert.equal(h.shown(f), null);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

const CUTSCENE_STATUS = 542, INVENTORY_TAB = 149, FADE = (161 << 16) | 1; // the client's toplevel

/** From here on, the ticks at which the inventory tab is mounted, the camera reset and the fade overlay closed. */
function watchScreen(f) {
  const seen = { tab: [], camera: [], fade: [] }, sender = f.player.getPacketSender();
  for (const [name, key, wanted] of [["sendTabInterface", "tab", (args) => args[1] === INVENTORY_TAB], ["sendCameraReset", "camera", () => true],
    ["closeSubInterface", "fade", (args) => args[0] === FADE]]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { if (wanted(args)) seen[key].push(f.tick); return original(...args); };
  }
  return seen;
}

test("the tabs, the minimap, the camera and the controls come back as the library lights up, not before (e091c3bf ticks 1828-1830)", async (t) => {
  const f = await farewell(t);
  const seen = watchScreen(f);
  h.ticks(f, 3);
  assert.deepEqual(tile(f), LIBRARY_AFTER, "back in the library, still dark");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true);
  assert.deepEqual([varbit(f, CUTSCENE_STATUS), varbit(f, MINIMAP_STATE)], [1, MINIMAP_OFF]);
  assert.deepEqual([seen.tab, seen.camera], [[], []]);
  h.ticks(f, 1);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(f.player.isUntargetable(), false);
  assert.deepEqual([varbit(f, CUTSCENE_STATUS), varbit(f, MINIMAP_STATE)], [0, 0]);
  assert.deepEqual([seen.tab, seen.camera], [[f.tick], [f.tick]]);
});

test("a player who dies in the dark after the fight is held by the death to the end, then sees and walks again", async (t) => {
  for (const ticks of [0, 1, 2, 3]) {
    const f = await farewell(t);
    const seen = watchScreen(f);
    h.ticks(f, ticks);
    dieAndRespawn(f);
    const at = tile(f);
    h.ticks(f, 6);
    assert.deepEqual(tile(f), at, `${ticks} ticks into the dark: nothing moves them after the respawn`);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    assert.deepEqual([varbit(f, CUTSCENE_STATUS), varbit(f, MINIMAP_STATE)], [0, 0]);
    assert.ok(seen.tab.length && seen.camera.length && seen.fade.length, "the tabs, the camera and the light are back");
    assert.equal(h.shown(f), null);
    assert.equal(h.stage(f), SEALED);
  }
});

test("a teleport that starts on any tick of the dark after the fight runs its course, then the player sees and walks again", async (t) => {
  for (const ticks of [0, 1, 2, 3]) {
    const f = await farewell(t);
    const seen = watchScreen(f);
    h.ticks(f, ticks);
    teleportAway(f, `${ticks} ticks into the dark`);
    assert.deepEqual([varbit(f, CUTSCENE_STATUS), varbit(f, MINIMAP_STATE)], [0, 0]);
    assert.ok(seen.tab.length && seen.camera.length && seen.fade.length, "the tabs, the camera and the light are back");
    assert.equal(h.stage(f), SEALED);
  }
});

test("a player moved out of the library while it is dark gets the light back without the message", async (t) => {
  const f = await farewell(t);
  h.ticks(f, 3);
  moveTo(f, ELSEWHERE);
  const seen = watchScreen(f);
  h.ticks(f, 6);
  assert.equal(h.shown(f), null);
  assert.deepEqual(tile(f), ELSEWHERE);
  assert.ok(seen.tab.length && seen.fade.length);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

/** The real tile a tile of the fight's copy stands for. */
const LIBRARY_CORNER = [3200, 3480];
const realTile = (area, [x, y, z]) => [x - area.getBaseX() + LIBRARY_CORNER[0], y - area.getBaseY() + LIBRARY_CORNER[1], z];

/** Moves the player one tile along the library, inside the fight's copy, at once or with a teleport they did not ask for. */
const NUDGES = {
  "a move": (f, to) => moveTo(f, to),
  "a teleport": (f, to) => h.core.TeleportHandler.teleport(f.player, new h.core.Location(...to), h.core.TeleportType.NORMAL, false),
};

/** Whatever happened to them, the player is out of the scene and can see, click and walk. */
function assertFree(f, name) {
  assert.ok(!f.player.getPrivateArea(), `${name}: the private area is gone`); // not `equal`, whose message would print the area
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${name}: they can walk`);
  assert.equal(f.player.isUntargetable(), false, name);
  assert.deepEqual([varbit(f, CUTSCENE_STATUS) ?? 0, varbit(f, MINIMAP_STATE) ?? 0], [0, 0], name);
  assert.equal(f.player.getDialogueManager().isActive(), false, `${name}: no box is open`);
}

test("a player moved within the copied library while it goes dark leaves the scene with the screen and controls back", async (t) => {
  const f = await farewell(t);
  const seen = watchScreen(f), area = f.player.getPrivateArea();
  const [x, y, z] = tile(f);
  moveTo(f, [x + 1, y, z]);
  h.ticks(f, 30);
  assertFree(f, "moved");
  assert.deepEqual(tile(f), realTile(area, [x + 1, y, z]), "on the real tile of where they were moved to");
  assert.deepEqual([seen.tab.length, seen.camera.length, seen.fade.length], [1, 1, 1]);
  assert.equal(h.stage(f), SEALED);
});

test("a move or a teleport to the next tile of the copied library on any tick of the dark ends the scene once it has landed", async (t) => {
  for (const [kind, nudge] of Object.entries(NUDGES)) {
    for (const ticks of [0, 1]) {
      const name = `${kind}, ${ticks} ticks into the dark`;
      const f = await farewell(t);
      const seen = watchScreen(f), area = f.player.getPrivateArea();
      h.ticks(f, ticks);
      const [x, y, z] = tile(f), to = [x + 1, y, z];
      nudge(f, to);
      for (let held = 0; held < 10 && f.player.isTeleportingReturn(); held++) {
        assert.ok(f.player.getPrivateArea() === area, `${name}: the scene waits for the landing`);
        assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, name);
        h.tick(f);
      }
      h.ticks(f, 4);
      assertFree(f, name);
      assert.deepEqual(tile(f), realTile(area, to), name);
      assert.ok(seen.tab.length && seen.camera.length && seen.fade.length, name);
      assert.equal(h.stage(f), SEALED);
    }
  }
});

test("a player moved out of the copied library while it goes dark is let go there, with no box left open", async (t) => {
  for (const ticks of [0, 1]) {
    const f = await farewell(t);
    const seen = watchScreen(f);
    h.ticks(f, ticks);
    moveTo(f, ELSEWHERE);
    h.ticks(f, 6);
    assertFree(f, `${ticks} ticks into the dark`);
    assert.deepEqual(tile(f), ELSEWHERE);
    assert.ok(seen.tab.length && seen.camera.length && seen.fade.length);
  }
});

test("a move to the next tile stops the dig, the climb down and the dark before the fight, and the player can walk", async (t) => {
  for (const [kind, nudge] of Object.entries(NUDGES)) {
    for (const [name, clickType, animation, attributes] of [["dig", EXCAVATE, DIG_ANIMATION, {}], ["climb", ENTER, CLIMB_ANIMATION, { [TUNNEL_ATTRIBUTE]: 1 }]]) {
      const f = enter(t, { stage: BRIEFED, at: STATUE, items: ["BRONZE_PICKAXE"], attributes });
      h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
      await h.dispatch(f, { type: "object_option", id: STATUE_LOC, x: STATUE_LOC_TILE[0], y: STATUE_LOC_TILE[1], clickType });
      for (let i = 0; i < 10 && !f.animations.some(({ id }) => id === animation); i++) h.tick(f);
      assert.ok(f.animations.some(({ id }) => id === animation), name);
      const [x, y, z] = tile(f), to = [x + 1, y, z];
      nudge(f, to);
      h.ticks(f, 30);
      assertFree(f, `${name}, ${kind}`);
      assert.deepEqual(tile(f), to);
      assert.equal(Number(f.player.getAttribute(TUNNEL_ATTRIBUTE)) || 0, attributes[TUNNEL_ATTRIBUTE] ?? 0);
    }
    const f = await libraryGoesDark(t);
    const [x, y, z] = tile(f), to = [x + 1, y, z];
    nudge(f, to);
    h.ticks(f, 30);
    assertFree(f, `the dark before the fight, ${kind}`);
    assert.deepEqual(tile(f), to);
    assert.equal(h.stage(f), ARREST);
  }
});

/** The tile east of the player. */
const nextTile = (f) => { const [x, y, z] = tile(f); return [x + 1, y, z]; };

test("a player moved within the copied library before or at \"Uh oh!\" still gets the fight, and can walk in it", async (t) => {
  for (const [kind, nudge] of Object.entries(NUDGES)) {
    for (const ticks of [4, 8, 12, null]) {
      const name = `${kind}, ${ticks === null ? "at the line" : `${ticks} ticks after the dark`}`;
      let f;
      if (ticks === null) {
        f = await facingTheKing(t);
        nudge(f, nextTile(f));
      } else {
        f = await libraryGoesDark(t);
        h.ticks(f, ticks);
        assert.ok(f.player.getPrivateArea(), name);
        nudge(f, nextTile(f));
      }
      for (let i = 0; i < 30; i++) {
        if (h.shown(f)?.text === EVIL_KING) await h.continueLine(f);
        else h.tick(f);
      }
      const king = [...h.core.World.getNpcs()].find((npc) => npc?.getId?.() === KING && npc.getPrivateArea() === f.player.getPrivateArea());
      assert.ok(f.player.getPrivateArea() && king, `${name}: the fight goes on`);
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, name);
      assert.equal(f.player.isUntargetable(), false, name);
      assert.ok(king.getCombat().getTarget() === f.player, `${name}: the King fights`);
    }
  }
});

test("a player moved within the copied library on any tick of the cure still sees it to its end and is let go", async (t) => {
  for (const [kind, nudge] of Object.entries(NUDGES)) {
    for (const ticks of [1, 2, 6, 13, 16, 22, 28, 34]) {
      const name = `${kind}, ${ticks} ticks after the ring`;
      const f = await facingTheKing(t);
      await ringForZaff(f);
      const until = f.tick + ticks;
      while (f.tick < until) if (h.shown(f)?.text) await h.continueLine(f); else h.tick(f);
      nudge(f, nextTile(f));
      const lines = await play(f);
      assert.equal(lines.at(-1)?.text, DARK_AGAIN, `${name}: to the last message`);
      assertFree(f, name);
      assert.deepEqual(tile(f), LIBRARY_AFTER, name);
      assert.equal(h.stage(f), SEALED);
    }
  }
});

test("a player moved within the copied library as Zaff pulls them out is still sent to his shop", async (t) => {
  for (const [kind, nudge] of Object.entries(NUDGES)) {
    for (const ticks of [1, 2, 4]) {
      const name = `${kind}, ${ticks} ticks after the ring`;
      const f = await facingTheKing(t);
      await h.continueLine(f);
      h.ticks(f, 2);
      await operateRing(f);
      h.ticks(f, ticks);
      nudge(f, nextTile(f));
      const lines = await play(f);
      assert.ok(lines.length, name);
      h.ticks(f, 4);
      assertFree(f, name);
      assert.deepEqual(tile(f), ZAFF_SHOP, name);
      assert.equal(h.stage(f), ARREST);
    }
  }
});

/** Continues whatever is still open, as a player would, and ticks on. */
async function clickOn(f, ticks) {
  for (let i = 0; i < ticks; i++) if (f.player.getDialogueManager().isActive()) await h.continueLine(f); else h.tick(f);
}

/** The ways out of the scene the quest does not choose; each returns the tile the player ends on. */
const WAYS_OUT = {
  "a move": (f) => { moveTo(f, ELSEWHERE); return ELSEWHERE; },
  "a teleport": (f) => {
    const { TeleportHandler, TeleportType } = h.core;
    TeleportHandler.teleport(f.player, new h.core.Location(...ELSEWHERE), TeleportType.NORMAL, false);
    for (let i = 0; i < 10 && f.player.isTeleportingReturn(); i++) h.tick(f);
    return ELSEWHERE;
  },
  "a death": (f) => { dieAndRespawn(f); return tile(f); },
};

test("a player who leaves the library at a line of the cure stays where they are, and the scene does not go on around them", async (t) => {
  for (const [way, leave] of Object.entries(WAYS_OUT)) {
    for (const start of ["The king's mind", "No! All is lost!", "You will not escape", "Your teleport spell"]) {
      const name = `${way} at "${start}"`;
      const f = await facingTheKing(t);
      await ringForZaff(f);
      const lines = await play(f, [], ({ text }) => text.startsWith(start));
      assert.ok(lines.at(-1)?.text.startsWith(start), name);
      const at = leave(f);
      await clickOn(f, 40);
      assertFree(f, name);
      assert.deepEqual(tile(f), at, name);
      assert.equal(h.stage(f), ARREST, `${name}: Surok is not sealed in`);
    }
  }
});

test("a player who leaves the library as Zaff explains why he pulls them out is not taken to his shop", async (t) => {
  for (const [way, leave] of Object.entries(WAYS_OUT)) {
    const f = await facingTheKing(t);
    await h.continueLine(f);
    h.ticks(f, 2);
    await operateRing(f);
    for (let i = 0; i < 10 && !h.shown(f)?.text; i++) h.tick(f);
    assert.ok(h.shown(f)?.text, `${way}: he explains`);
    const at = leave(f);
    await clickOn(f, 20);
    assertFree(f, way);
    assert.deepEqual(tile(f), at, way);
    assert.equal(h.stage(f), ARREST);
  }
});

test("the reward scroll shows the ring at live's size and place, with live's jingle (3250b988 tick 17373)", async (t) => {
  const f = enter(t, { stage: SEALED, at: RAT });
  const sender = f.player.getPacketSender(), positions = [], jingles = [];
  for (const [name, sent] of [["sendInterfacePosition", positions], ["sendJingle", jingles]]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { sent.push(args); return original(...args); };
  }
  await h.talk(f, beside(f, h.core.NpcIdentifiers.RAT_BURGISS));
  await play(f, ["Yes, give me the experience."]);
  assert.equal(h.stage(f), COMPLETE);
  const [, itemId, zoom] = f.calls.find(({ name }) => name === "sendItemOnInterfaces").args;
  assert.deepEqual([itemId, zoom], [h.core.ItemIdentifiers.BEACON_RING, 400]);
  assert.deepEqual(positions.map(([, x, y]) => [x, y]), [[78, 128]]);
  assert.deepEqual(jingles.at(-1), [152, 6325]);
});

// Wiki: Hat of the Eye functions as its attuned tiara; Tunnel of Chaos accepts chaos and catalytic tiaras.
const HAT_ATTUNEMENT = "hat-of-the-eye:tiara";
function tunnelPortal() {
  const { MapObjects, Location, ObjectIdentifiers } = h.core;
  for (let x = 3136; x < 3200; x++) for (let y = 5184; y < 5248; y++) {
    const object = MapObjects.get(ObjectIdentifiers.PORTAL_60, new Location(x, y, 0), null);
    if (object) return [x, y];
  }
  assert.fail("the cache map contains the Tunnel of Chaos portal");
}

async function clickTunnelPortal(f) {
  const [x, y] = tunnelPortal();
  await h.clickObject(f, h.core.ObjectIdentifiers.PORTAL_60, [x, y]);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "the portal leaves no movement lock");
}

function tunnelActor(t) {
  const [x, y] = tunnelPortal();
  return enter(t, { stage: BRIEFED, at: [x + 1, y, 0] });
}

function attuneTunnelHat(f, hatId, tiaraId) {
  const { UseItemPacketListener } = require("../dist/net/packet/impl/UseItemPacketListener");
  const inventory = f.player.getInventory();
  inventory.setItem(0, new h.core.Item(hatId, 1));
  inventory.setItem(1, new h.core.Item(tiaraId, 1));
  UseItemPacketListener.itemOnItem(f.player, 1, 0, tiaraId, hatId);
  assert.equal(Number(f.player.getAttribute(HAT_ATTUNEMENT)), tiaraId, "the native item-use path attunes the hat");
  assert.equal(inventory.getAmount(tiaraId), 1, "attunement keeps the tiara");
  f.player.getPacketSender().sendInterfaceRemoval();
  f.player.getDialogueManager().reset();
  inventory.delete(tiaraId, 1);
}

test("Tunnel portal accepts every hat colour attuned to chaos or catalytic, carried or worn", async (t) => {
  const I = h.core.ItemIdentifiers;
  for (const hat of [I.HAT_OF_THE_EYE, I.HAT_OF_THE_EYE_RED_, I.HAT_OF_THE_EYE_GREEN_, I.HAT_OF_THE_EYE_BLUE_]) {
    for (const tiara of [I.CHAOS_TIARA, I.CATALYTIC_TIARA]) for (const worn of [false, true]) {
      const f = tunnelActor(t);
      attuneTunnelHat(f, hat, tiara);
      if (worn) {
        f.player.getInventory().delete(hat, 1);
        f.player.getEquipment().setItem(h.core.Equipment.HEAD_SLOT, new h.core.Item(hat, 1));
      }
      await clickTunnelPortal(f);
      assert.deepEqual(tile(f), [2270, 4836, 1], `hat ${hat}, tiara ${tiara}, worn ${worn}`);
      assert.ok(!f.messages.some(({ text }) => text.includes("to pass through this portal")));
    }
  }
});

test("Tunnel portal refuses unattuned, wrong-attuned, banked and absent hats", async (t) => {
  const I = h.core.ItemIdentifiers;
  for (const [tiara, where] of [[0, "worn"], [I.AIR_TIARA, "worn"], [I.ELEMENTAL_TIARA, "carried"],
    [I.CHAOS_TIARA, "bank"], [I.CATALYTIC_TIARA, "bank"], [I.CHAOS_TIARA, "absent"], [99999, "worn"]]) {
    const f = tunnelActor(t), start = tile(f);
    if (tiara && tiara !== 99999) attuneTunnelHat(f, I.HAT_OF_THE_EYE, tiara);
    else f.player.setAttribute(HAT_ATTUNEMENT, tiara);
    f.player.getInventory().delete(I.HAT_OF_THE_EYE, 1);
    if (where === "worn") f.player.getEquipment().setItem(h.core.Equipment.HEAD_SLOT, new h.core.Item(I.HAT_OF_THE_EYE, 1));
    if (where === "carried") f.player.getInventory().add(new h.core.Item(I.HAT_OF_THE_EYE, 1), false);
    if (where === "bank") f.player.getBank(0).add(new h.core.Item(I.HAT_OF_THE_EYE, 1), false);
    await clickTunnelPortal(f);
    assert.deepEqual(tile(f), start, `tiara ${tiara}, hat ${where}`);
    assert.ok(f.messages.some(({ text }) => text === "You need a chaos talisman or a chaos tiara to pass through this portal."));
  }
});

test("the library bookcases give the diary and the tome, then their second-search lines (3222 t950/t953/t1939/t1941)", async (t) => {
  const I = h.core.ItemIdentifiers;
  const f = enter(t, { stage: BRIEFED, at: LIBRARY });
  const said = () => f.messages.map(({ text }) => text);
  await h.clickObject(f, 23092, [3216, 3494], 1);
  assert.equal(f.player.getInventory().getAmount(I.SINKETHS_DIARY), 1, said().join(" / "));
  assert.ok(said().includes("You find an old diary."), said().join(" / "));
  await h.clickObject(f, 23092, [3216, 3494], 1);
  assert.ok(said().includes("'The King of Varrock and I', 'Moby Richard the Pirate', 'A Series of Catastrophic and Highly Unpredictable Occurrences', 'Found', 'Conan the Librarian'. Nothing here that interests you..."), said().join(" / "));
  await h.clickObject(f, 23091, [3215, 3494], 1);
  assert.equal(f.player.getInventory().getAmount(I.DAGONHAI_HISTORY), 1, said().join(" / "));
  assert.ok(said().includes("You find a musty old tome."), said().join(" / "));
  await h.clickObject(f, 23091, [3215, 3494], 1);
  assert.ok(said().includes("You see a little family of ants climbing up the spine of a book called 'I Conquered White Wolf Mountain', but nothing else of interest."), said().join(" / "));

  // A banked diary counts as found, as the history bookcase's banked branch: no second diary.
  const banked = enter(t, { stage: BRIEFED, at: LIBRARY, name: "bankeddiary" });
  banked.player.getBank(0).add(new h.core.Item(I.SINKETHS_DIARY, 1), false);
  await h.clickObject(banked, 23092, [3216, 3494], 1);
  assert.equal(banked.player.getInventory().getAmount(I.SINKETHS_DIARY), 0, "no second diary from the bookcase");
  const bankedSaid = () => banked.messages.map(({ text }) => text);
  assert.ok(bankedSaid().includes("You search the bookcase but find nothing of interest."), bankedSaid().join(" / "));
});

test("Tunnel portal retains the existing talisman, tiara and Runecraft cape passes", async (t) => {
  const I = h.core.ItemIdentifiers;
  for (const id of [I.CHAOS_TALISMAN, I.CHAOS_TIARA, I.CATALYTIC_TIARA, I.RUNECRAFT_CAPE]) {
    const f = tunnelActor(t);
    f.player.getInventory().add(new h.core.Item(id, 1), false);
    await clickTunnelPortal(f);
    assert.deepEqual(tile(f), [2270, 4836, 1], `existing pass ${id}`);
  }
});
