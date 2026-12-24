// Run after `yarn build`: node --test tests/bmr-courtyard.test.cjs
//
// The Blood Moon Rises: talking to Ivan again after the shrine, the trip to Darkmeyer (Lowerniel's speech) and the
// defence of Ivan in the courtyard, against rsprox 4288 (ticks 365-1070). Real quest plugin, real player, real
// transcripts, real tasks and area ticks; no client ran.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { World } = require("../dist/game/World");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const MYQ6 = 15464, SHRINE = "quest.the_blood_moon_rises.hideout-shrine-inspected";
const HIDEOUT = 20, STARTED = 10, RETURNED = 25;
let core, next = 9300, defense;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3568, 3352);
  core.RegionManager.loadMapFiles(3590, 3356); // the castle door
  core.RegionManager.loadMapFiles(3600, 9612);
});
after(() => PM.emitServerShutdown({}));

function hero(t, stage) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("court" + p.getIndex()); p.setRegistered(true);
  p.setLocation(new core.Location(3599, 9615, 0));
  const sender = p.getPacketSender();
  const h = { p, varbits: new Map(), messages: [], cams: [], spawned: [], chats: [], scripts: [] };
  const spawn = PM.spawnNpc;
  t.mock.method(PM, "spawnNpc", (...args) => { const npc = spawn.apply(PM, args); if (npc) h.spawned.push(npc); return npc; });
  t.mock.method(sender, "sendVarbit", (id, value) => { h.varbits.set(id, value); return sender; });
  t.mock.method(sender, "sendMessage", (m) => { h.messages.push(m); return sender; });
  t.mock.method(sender, "sendTypedMessage", (type, m, from) => { h.chats.push([from, m]); return sender; });
  t.mock.method(sender, "sendClientScript", (id, ...args) => { h.scripts.push([id, ...args]); return sender; });
  h.fades = [];
  const mount = sender.mountSubInterface.bind(sender);
  t.mock.method(sender, "mountSubInterface", (...args) => {
    const fade = args[3]?.postScripts?.[0]?.args;
    if (fade) h.fades.push([World.processCycle, fade[1] === 0 ? "in" : "out"]);
    return mount(...args);
  });
  for (const kind of ["sendCameraMoveTo", "sendCameraLookAt", "sendCameraMoveArc", "sendCameraRotateBy", "sendCameraReset"]) {
    const real = sender[kind].bind(sender);
    t.mock.method(sender, kind, (...args) => { h.cams.push([World.processCycle, kind, ...args]); return real(...args); });
  }
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
    core.TaskManager.cancelTasks(p);
  });
  h.quest = QuestRuntime.getRegisteredQuests().find((e) => e.key === "the_blood_moon_rises");
  h.quest.setStage(p, stage);
  return h;
}

function disguise(h) {
  const I = core.ItemIdentifiers, E = core.Equipment, eq = h.p.getEquipment();
  eq.setItem(E.BODY_SLOT, new core.Item(I.VYRE_NOBLE_TOP));
  eq.setItem(E.LEG_SLOT, new core.Item(I.VYRE_NOBLE_LEGS));
  eq.setItem(E.FEET_SLOT, new core.Item(I.VYRE_NOBLE_SHOES));
}

/** One game tick: tasks, the player's hits, the npcs' hits, then the area (as Player.process orders them). */
function turn(h, n = 1) {
  for (let i = 0; i < n; i++) {
    World.processCycle++;
    core.TaskManager.process();
    h.p.getCombat().getHitQueue().process(World.processCycle);
    for (const npc of h.spawned) if (npc.isRegistered?.()) npc.getCombat().getHitQueue().process(World.processCycle);
    AreaManager.process(h.p);
  }
}

/** Ticks until the speech is up; the tick it came. */
function untilSpeech(h) {
  for (let i = 0; i < 100 && !text(h)?.startsWith("It has been a long time"); i++) turn(h);
  assert.ok(text(h)?.startsWith("It has been a long time"), "the speech never came");
  return World.processCycle;
}
const text = (h) => h.p.getDialogueManager().getCurrent()?.getText?.() ?? null;
const options = (h) => MultiChatboxPrompt.getPending(h.p)?.options ?? h.p.getDialogueManager().getCurrent()?.getOptions?.() ?? null;
function continueUntil(h, done, limit = 120) {
  while (!done()) {
    assert.ok(limit-- > 0, `stalled at ${text(h)}`);
    assert.ok(h.p.getDialogueManager().getCurrent(), `dialogue ended before the expected step (last ${text(h)})`);
    h.p.getDialogueManager().advance();
  }
}
function choose(h, label) {
  const list = options(h);
  assert.ok(list, `no menu for ${label}`);
  const index = list.indexOf(label);
  assert.ok(index >= 0, `${label} not in ${list}`);
  if (MultiChatboxPrompt.getPending(h.p)) {
    MultiChatboxPrompt.handleInterfaceActionClick({ player: h.p, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, slot: index + 1 });
  } else {
    h.p.getDialogueManager().handleOption(index);
  }
}

/** Ivan in the hideout (9531, where Bud found him at 3597,9614), clicked Talk-to. */
function talkToIvan(h) {
  h.hideoutIvan ??= PM.spawnNpc({ id: 9531, x: 3597, y: 9614, z: 0 });
  const definition = core.NpcDefinition.forId(9531);
  return PM.emitNpcInteraction({ player: h.p, npc: h.hideoutIvan, npcId: 9531, definition, clickType: 1, option: "Talk-to", handled: false });
}

const name = (h) => h.p.getUsername();
const sceneTile = (h, location = h.p.getLocation()) => {
  const area = h.p.getArea();
  const at = area?.toSource ? area.toSource(location) : location;
  return [at.getX(), at.getY()];
};
const npcTile = (h, npc) => sceneTile(h, npc.getLocation());
const live = (h, id) => h.spawned.filter((n) => n.getId() === id && n.isRegistered());

test("after the shrine, Ivan greets and reopens his menu with 'Are you ready to go to Darkmeyer?' (4288, 471-474)", (t) => {
  const h = hero(t, STARTED);
  h.p.setAttribute(SHRINE, true);
  assert.equal(talkToIvan(h), true);
  assert.equal(text(h), `${name(h)}.`);
  continueUntil(h, () => options(h));
  assert.deepEqual(options(h), ["Are you ready to go to Darkmeyer?", "How have things been here?", "I need another flail.",
    "I need another Drakan's Medallion.", "I'd better get going."]);
});

test("without the disguise Ivan sends the player to the chest; with it, 'I'm ready.' leaves for Darkmeyer", (t) => {
  const h = hero(t, STARTED);
  h.p.setAttribute(SHRINE, true);
  talkToIvan(h);
  continueUntil(h, () => options(h));
  choose(h, "Are you ready to go to Darkmeyer?");
  continueUntil(h, () => text(h)?.startsWith("I am, but it doesn't look like you are."));
  assert.equal(h.quest.getStage(h.p), STARTED);
  h.p.getDialogueManager().reset();
  disguise(h);
  talkToIvan(h);
  continueUntil(h, () => options(h));
  choose(h, "Are you ready to go to Darkmeyer?");
  continueUntil(h, () => options(h));
  assert.deepEqual(options(h), ["I'm ready.", "I need more time to prepare."]);
  choose(h, "I'm ready.");
  assert.equal(h.quest.getStage(h.p), HIDEOUT);
});

test("Ivan packing ('Just give me a moment...') is myq6 10, as live sets it before 'I'm ready.' (4288 tick 365)", (t) => {
  const h = hero(t, STARTED);
  h.p.setLocation(new core.Location(3601, 9614, 0));
  PM.emitCustomEvent("world:object-examine", { player: h.p, objectId: 61174, location: new core.Location(3601, 9614, 0), handled: false });
  assert.equal(h.p.getAttribute(SHRINE), true, "the shrine was inspected");
  continueUntil(h, () => text(h) === "When do we go?");
  assert.equal(h.varbits.get(MYQ6), 8, "the shrine's first line is 8");
  continueUntil(h, () => text(h)?.startsWith("Okay... I think that's everything."));
  assert.equal(h.varbits.get(MYQ6), 10);
});

/** "I'm ready." through to the courtyard, with the speech up. */
function toSpeech(t) {
  const h = hero(t, STARTED);
  h.p.setAttribute(SHRINE, true);
  disguise(h);
  talkToIvan(h);
  continueUntil(h, () => options(h));
  choose(h, "Are you ready to go to Darkmeyer?");
  continueUntil(h, () => options(h));
  choose(h, "I'm ready.");
  continueUntil(h, () => text(h) === "Alright... To Darkmeyer then.");
  h.p.getDialogueManager().advance();
  h.t0 = World.processCycle;
  return h;
}

test("the trip: fade, the copied courtyard, the crowd and captives, the walk, the camera and Lowerniel, then his speech", (t) => {
  const h = toSpeech(t);
  turn(h, 2);
  assert.ok(h.p.getArea()?.toSource, "the player is in a copy of the courtyard");
  assert.deepEqual(sceneTile(h), [3595, 3359], "4288 tick 485");
  const crowd = h.spawned.filter((n) => n.getId() >= 8332 && n.getId() <= 16134 && ![9531, 15860, 15896, 15913, 15919].includes(n.getId()));
  assert.equal(crowd.length, 50, "the 50 vampyres and guards the recording adds at 485-486");
  assert.equal(live(h, 15896).length + live(h, 15913).length, 2, "Safalaan and Vanescula, trapped");
  assert.deepEqual(npcTile(h, live(h, 15860)[0]), [3595, 3357], "Ivan, disguised");
  turn(h, 5);
  const first = h.cams.find(([, kind]) => kind === "sendCameraMoveTo");
  assert.ok(first, "the first shot at tick 490");
  assert.equal(first[0] - h.t0, 7);
  // The recorded spawnangles (4288, 485-486): 16132 north at 3577,3355; Lady Shadum (9715) north-west; 16132 north-east
  // at 3565,3350; Safalaan east; Ivan west.
  const facing = (id, x, y) => h.spawned.find((n) => n.getId() === id && n.isRegistered() && npcTile(h, n).join() === `${x},${y}`)?.getFace();
  const F = require("../dist/game/model/FacingDirection.js").FacingDirection;
  assert.equal(facing(16132, 3577, 3355), F.NORTH);
  assert.equal(facing(9715, 3570, 3353), F.NORTH_WEST);
  assert.equal(facing(16132, 3565, 3350), F.NORTH_EAST);
  assert.equal(facing(16133, 3568, 3350), F.NORTH, "4288 tick 486");
  assert.equal(facing(15896, 3566, 3361), F.EAST);
  assert.equal(facing(15860, 3595, 3357), F.WEST);
  // The walk, 491-510: through the doorway (its walls swapped for live's invisible non-blocking ones) to the crowd.
  h.p.setNeedsPlacement(false); // a real tick clears it after the move into the copy (player update)
  for (let i = 0; i < 25; i++) {
    turn(h);
    h.p.getMovementQueue().process();
    for (const npc of live(h, 15860)) npc.getMovementQueue().process();
  }
  assert.deepEqual(sceneTile(h), [3575, 3359], "the player walks through the castle door to the crowd");
  assert.deepEqual(npcTile(h, live(h, 15860)[0]), [3575, 3358], "and Ivan beside him");
  turn(h, 29);
  assert.equal(live(h, 15919).length, 1, "Lowerniel appears at 544");
  assert.deepEqual(npcTile(h, live(h, 15919)[0]), [3567, 3358]);
  assert.ok(h.cams.some(([, kind]) => kind === "sendCameraMoveArc"), "the arc at 538");
  const speechAt = untilSpeech(h);
  assert.equal(speechAt - h.t0, 83, "the speech at 566");
  assert.ok(text(h)?.startsWith("It has been a long time since I last stood"));
  assert.equal(h.quest.getStage(h.p), HIDEOUT);
});

test("the last line continued: the crowd turns, the fade is myq6 12, and the fight starts in a fresh copy", (t) => {
  const h = toSpeech(t);
  untilSpeech(h);
  continueUntil(h, () => text(h)?.startsWith("As a starting point"));
  const cut = h.cams.length;
  h.p.getDialogueManager().advance();
  turn(h, 3);
  assert.equal(h.varbits.get(MYQ6), 12, "4288 tick 758");
  turn(h, 3);
  assert.ok(h.cams.slice(cut).some(([, kind]) => kind === "sendCameraReset"), "cam_reset at 761");
  assert.deepEqual(sceneTile(h), [3573, 3359], "761");
  const ivan = live(h, 15861)[0];
  assert.ok(ivan, "Ivan, defending");
  assert.deepEqual(npcTile(h, ivan), [3572, 3358]);
  assert.equal(ivan.getHitpoints(), 90, "his cache Hitpoints");
  assert.deepEqual([...live(h, 16141), ...live(h, 16139), ...live(h, 16142)].map((n) => n.getId()).sort(), [16139, 16141, 16142]);
  assert.equal(h.p.getMovementQueue().isMovementBlocked(), false, "the player fights");
  assert.equal(live(h, 15919).length, 0, "the speech's actors are gone");
  assert.ok(h.scripts.some(([id, a, b]) => id === 143 && a === 320 && b === 1664), "cam_forceangle 320, 1664");
});

/** Straight to the fight's first tick. */
function toFight(t) {
  const h = toSpeech(t);
  untilSpeech(h);
  continueUntil(h, () => text(h)?.startsWith("As a starting point"));
  h.p.getDialogueManager().advance();
  turn(h, 6);
  h.f0 = World.processCycle;
  h.ivan = live(h, 15861)[0];
  // The player is not under test here: keep them standing.
  h.p.getSkillManager().setMaxLevel(core.Skill.HITPOINTS, 99).setCurrentLevel(core.Skill.HITPOINTS, 99);
  return h;
}

test("the fight on the recorded clock: lines, attackers, Ivan's casting, then the teleport to the hideout (myq6 14)", (t) => {
  const h = toFight(t);
  // Keep Ivan up: this is the clock, not the danger.
  t.mock.method(h.ivan, "getHitpoints", () => 90);
  turn(h, 6);
  assert.ok(h.chats.some(([from, m]) => from === "Ivan Strom" && m === "Not like this... Not here! Not again!"), "767");
  turn(h, 31);
  assert.equal(live(h, 16142).length >= 2, true, "a second vyrewatch at 798");
  turn(h, 16);
  assert.ok(h.spawned.some((n) => n.getId() === 16143), "the first acidic bloodveld at 814");
  turn(h, 57);
  assert.ok(h.chats.some(([, m]) => m === "I'll try and teleport us out of here! Keep them off me!"), "871");
  turn(h, 192);
  assert.equal(h.quest.getStage(h.p), HIDEOUT, "still in the courtyard at 1063");
  turn(h, 6);
  assert.equal(h.quest.getStage(h.p), RETURNED, "landed: 1068");
  assert.deepEqual([h.p.getLocation().getX(), h.p.getLocation().getY()], [3599, 9615]);
  assert.equal(h.varbits.get(MYQ6), 14);
  assert.equal(h.p.getArea()?.toSource, undefined, "out of the copy");
  // On the recording's clock from the escape's fade out (1066): the fade back in at 1070, the talk at 1072.
  const out = h.fades.filter(([, kind]) => kind === "out").at(-1)[0];
  turn(h, out + 6 - World.processCycle - 1);
  assert.deepEqual(h.fades.filter(([at, kind]) => kind === "in" && at > out).map(([at]) => at - out), [4], "the fade back in at 1070");
  assert.equal(h.p.getDialogueManager().getCurrent() ?? null, null, "nothing open yet at 1071");
  turn(h, 1);
  assert.equal(text(h), "Are you okay, Ivan?", "the talk opens by itself at 1072");
});

test("a save while the scene plays (a server stop) comes back to the hideout at login, not the copy's raw tile", (t) => {
  const h = toFight(t);
  turn(h, 1);
  const saved = h.p.getLocation();
  assert.ok(saved.getX() > 6400, "the copy's raw tile");
  const exit = h.p.getAttribute("quest.the_blood_moon_rises.scene-exit");
  assert.deepEqual(exit, [3599, 9615, 0], "the exit is saved with the player while the scene plays");
  const again = hero(t, HIDEOUT);
  again.p.setLocation(saved);
  again.p.setAttribute("quest.the_blood_moon_rises.scene-exit", exit);
  PM.emitPlayerLogin({ player: again.p, username: again.p.getUsername() });
  assert.deepEqual([again.p.getLocation().getX(), again.p.getLocation().getY(), again.p.getLocation().getZ()], [3599, 9615, 0]);
  assert.equal(again.p.getAttribute("quest.the_blood_moon_rises.scene-exit") ?? null, null, "and the exit is cleared");
});

test("the attackers may hit Ivan (90 HP to 36 by 999 with no healing); the player may not, and Ivan fights no one", (t) => {
  const h = toFight(t);
  turn(h, 1);
  const { CombatFactory, CanAttackResponse } = require("../dist/game/content/combat/CombatFactory");
  const attacker = h.spawned.find((n) => [16139, 16141, 16142].includes(n.getId()) && n.isRegistered());
  assert.ok(attacker, "an attacker from the first wave");
  assert.equal(CombatFactory.canAttackByPolicy(attacker, h.ivan), CanAttackResponse.CAN_ATTACK);
  assert.equal(CombatFactory.canAttackByPolicy(h.p, h.ivan), CanAttackResponse.CANT_ATTACK_IN_AREA);
  assert.equal(CombatFactory.canAttackByPolicy(h.ivan, attacker), CanAttackResponse.CANT_ATTACK_IN_AREA);
  assert.equal(CombatFactory.canAttackByPolicy(h.p, attacker), CanAttackResponse.CAN_ATTACK, "the player fights them off");
});

test("Heal: before Ivan casts he is in shock; after, food from the pack heals him; with none, the transcript's line", (t) => {
  const h = toFight(t);
  PM.emitNpcInteraction({ player: h.p, npc: h.ivan, npcId: 15861, definition: core.NpcDefinition.forId(15861), clickType: 3, option: "Heal", handled: false });
  assert.ok(h.messages.includes("You try to heal Ivan, but he's in shock and doesn't respond."), "850");
  turn(h, 112);
  h.ivan.setHitpoints(40);
  PM.emitNpcInteraction({ player: h.p, npc: h.ivan, npcId: 15861, definition: core.NpcDefinition.forId(15861), clickType: 3, option: "Heal", handled: false });
  assert.ok(h.messages.includes("You don't have anything suitable to heal Ivan with."));
  const splats = [];
  t.mock.method(h.ivan, "showHitsplat", (value, types) => { splats.push([value, types.mine]); });
  // 15 a heal whatever the food (manta rays in 4288 at 1004, 1017, 1054-1057), with "You heal Ivan." and a heal splat.
  h.p.getInventory().add(new core.Item(core.ItemIdentifiers.MANTA_RAY, 1));
  h.p.getInventory().add(new core.Item(core.ItemIdentifiers.SHARK, 1));
  for (const _ of [1, 2]) PM.emitNpcInteraction({ player: h.p, npc: h.ivan, npcId: 15861, definition: core.NpcDefinition.forId(15861), clickType: 3, option: "Heal", handled: false });
  assert.equal(h.ivan.getHitpoints(), 70, "15 each");
  assert.deepEqual(splats, [[15, 6], [15, 6]]);
  assert.equal(h.chats.filter(([, m]) => m === "You heal Ivan.").length, 2);
  assert.equal(h.p.getInventory().getAmount(core.ItemIdentifiers.MANTA_RAY) + h.p.getInventory().getAmount(core.ItemIdentifiers.SHARK), 0);
});

test("an acidic bloodveld that reaches Ivan bursts for 31-33 on him (4288 tick 1051) and is gone", (t) => {
  const h = toFight(t);
  turn(h, 53);
  const veld = live(h, 16143)[0];
  assert.ok(veld);
  const hp = h.ivan.getHitpoints();
  veld.moveTo(core.Location ? h.p.getArea().sourceTile(3573, 3358, 0) : null);
  turn(h, 2);
  const lost = hp - h.ivan.getHitpoints();
  assert.ok(lost >= 31 && lost <= 33, `Ivan lost ${lost}`);
  turn(h, 1);
  assert.equal(veld.isRegistered(), false);
});

test("below half, Ivan asks for food (999, 1051)", (t) => {
  const h = toFight(t);
  turn(h, 1);
  h.ivan.setHitpoints(30);
  turn(h, 1);
  assert.ok(h.chats.some(([, m]) => m === "I'm not looking so good here! I could use some food if you have any!"));
});

test("if Ivan falls the fight ends in the hideout and the stage stays, so Ivan can take them again", (t) => {
  const h = toFight(t);
  h.ivan.setHitpoints(0);
  turn(h, 1);
  assert.equal(h.quest.getStage(h.p), HIDEOUT);
  assert.deepEqual([h.p.getLocation().getX(), h.p.getLocation().getY()], [3599, 9615]);
  assert.ok(h.messages.some((m) => m.startsWith("Ivan falls before he can finish the spell.")));
});

test("coming down to look for Ivan finds the hideout empty, and he is there once he has packed (rsprox 4288 ticks 288-365)", (t) => {
  const h = hero(t, STARTED);
  h.p.setAttribute("the-blood-moon-rises:start-dialogue-complete", true);
  assert.equal(h.varbits.get(15467), 0, "Ivan is away");
  PM.emitPlayerMapSquareChange({ player: h.p });
  turn(h, 2);
  assert.equal(text(h), null, "not before the fade clears");
  turn(h, 1);
  assert.equal(text(h), "Hmm... Looks like Ivan isn't here.");
  assert.equal(h.varbits.get(MYQ6), 6);
  h.p.getDialogueManager().advance();
  PM.emitPlayerMapSquareChange({ player: h.p });
  turn(h, 4);
  assert.equal(text(h), null, "said once");
});
