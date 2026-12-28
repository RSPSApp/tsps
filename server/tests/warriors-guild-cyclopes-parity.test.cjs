// Run after `yarn build`: node --test tests/warriors-guild-cyclopes-parity.test.cjs
//
// Warriors' Guild cyclops rooms against live rev 242/243 normal-world rsprox.com captures:
// - 6b0bfc11 (rev 242, world 440), 23aa1883 (rev 242, world 602), d2db050d (rev 242, world 442),
//   4bdb1923 (rev 242, world 516), fe1eb0e6 (rev 243, world 509), 6f2d0236 (rev 243, world 489).
//
// Real engine: every plugin loaded, real Players, real MapObjects and ObjectActionPacketListener,
// real PacketSender.sendVarbit / sendTypedMessage / sendSound, real MovementQueue and TaskManager.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");

const TOP_SOUTH = 24306;
const TOP_NORTH = 24309;
const TOP_SOUTH_OPEN = 24308;
const TOP_NORTH_OPEN = 24311;
const BASEMENT_DOOR = 10043;
const BASEMENT_DOOR_OPEN = 10044;
const BASEMENT_LADDER_DOWN = 10042;
const INVISWALL = 38848;

let core;
let I;
let next = 9920;
const activePlayers = new Set();

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PluginManager.getCoreApi();
  I = core.ItemIdentifiers;
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(2847, 3540);
  core.RegionManager.loadMapFiles(2911, 9968);
  core.RegionManager.loadMapFiles(2833, 3542);
  PluginManager.emitServerStartup({});
});

after(() => PluginManager.emitServerShutdown({}));

function actor(t, x, y, z) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("wgcyc" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(x, y, z));
  p.needsPlacement = false;
  activePlayers.add(p);

  const sent = { messages: [], typed: [], sounds: [], varbits: [], animations: [], dialogues: [] };
  const sender = p.getPacketSender();
  const wrap = (name, record) => {
    const orig = sender[name];
    t.mock.method(sender, name, function (...args) {
      record(...args);
      return orig.apply(this, args);
    });
  };
  wrap("sendMessage", (text) => sent.messages.push(text));
  wrap("sendTypedMessage", (type, text) => sent.typed.push({ type, text }));
  wrap("sendSoundEffect", (id, loops, delay, volume) => sent.sounds.push({ id, loops, delay, volume }));
  wrap("sendVarbit", (id, value) => sent.varbits.push({ id, value }));
  const origAnim = p.performAnimation;
  t.mock.method(p, "performAnimation", function (anim) {
    sent.animations.push(anim.getId());
    return origAnim.call(this, anim);
  });
  const origStart = p.getDialogueManager().startDialogues;
  t.mock.method(p.getDialogueManager(), "startDialogues", function (chain) {
    sent.dialogues.push(chain);
    return origStart.call(this, chain);
  });

  t.after(() => {
    activePlayers.delete(p);
    PluginManager.emitPlayerLogout({ player: p, username: p.getUsername() });
    core.TaskManager.cancelTasks(p);
    p.setRegistered(false);
  });
  return { p, sent };
}

function tick(count = 1) {
  for (let i = 0; i < count; i++) {
    core.World.processCycle++;
    // Match World.ts: TaskManager.process() runs at the start of each tick, before player movement and walk-to.
    core.TaskManager.process();
    for (const p of activePlayers) {
      p.getMovementQueue().process();
      core.TaskManager.processWalkTo(p.getIndex());
      PluginManager.emitPlayerProcess({ player: p });
    }
    for (const p of activePlayers) p.resetUpdating();
  }
}

function locAt(id, x, y, z) {
  for (const list of core.MapObjects.mapObjects.values()) {
    for (const object of list) {
      const w = object.getLocation();
      if (object.getId() === id && w.getX() === x && w.getY() === y && w.getZ() === z) return object;
    }
  }
  return null;
}

const topOpen = () => locAt(TOP_SOUTH_OPEN, 2846, 3540, 2) && locAt(TOP_NORTH_OPEN, 2846, 3541, 2)
  && locAt(INVISWALL, 2847, 3540, 2) && locAt(INVISWALL, 2847, 3541, 2);
const topShut = () => !locAt(TOP_SOUTH_OPEN, 2846, 3540, 2) && !locAt(TOP_NORTH_OPEN, 2846, 3541, 2)
  && locAt(TOP_SOUTH, 2847, 3540, 2) && locAt(TOP_NORTH, 2847, 3541, 2);
const basementOpen = () => locAt(BASEMENT_DOOR_OPEN, 2912, 9968, 0) && locAt(INVISWALL, 2911, 9968, 0);
const basementShut = () => !locAt(BASEMENT_DOOR_OPEN, 2912, 9968, 0) && locAt(BASEMENT_DOOR, 2911, 9968, 0);

const clickObj = (p, id, x, y) => new ObjectActionPacketListener().executeAction(p, id, x, y, 1);
const spamOf = (sent) => sent.typed.filter((m) => m.type === core.ChatType.SPAM);
const showItemToNpc = (p, npcId, itemId) => {
  const npc = new core.NPC(npcId, p.getLocation().clone());
  const item = new core.Item(itemId, 1);
  return PluginManager.emitItemOnNpc({
    player: p,
    target: npc,
    npcId,
    definition: npc.getCurrentDefinition(p),
    targetIndex: 0,
    item,
    itemId,
    slot: 0,
    interfaceId: 149 << 16,
    handled: false,
  });
};
const coords = (p) => [p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()];
const tokensOf = (p) => p.getInventory().getAmount(I.WARRIOR_GUILD_TOKEN);

test("Kamfreena door click 1 keeps player outside and sets varbit 2248; click 2 takes 10 spam tokens, opens double door with synth 44, closes +2t", (t) => {
  tick(4);
  const { p, sent } = actor(t, 2846, 3541, 2);
  p.getInventory().adds(I.WARRIOR_GUILD_TOKEN, 100);

  // Click 1 (6b0bfc11 t2470): stays outside, varbit 2248 = 1 (bronze), no tokens deducted, door stays shut.
  clickObj(p, TOP_NORTH, 2847, 3541);
  tick(1);
  assert.deepEqual(coords(p), [2846, 3541, 2], "click 1 stays in lobby");
  assert.equal(tokensOf(p), 100, "click 1 charges no tokens");
  assert.ok(topShut(), "door stays shut on click 1");
  assert.ok(sent.varbits.some((v) => v.id === 2248 && v.value === 1), "varbit 2248 = 1 (bronze)");
  assert.equal(spamOf(sent).length, 0, "no crumble spam on click 1");
  assert.equal(sent.sounds.length, 0, "no door sound on click 1");

  // Click 2 (6b0bfc11 t2482-2485): spam crumble, both leaves open + inviswalls + synth 44, 1-tick walk step (no ForceMovement), closes +2t.
  clickObj(p, TOP_NORTH, 2847, 3541);
  tick(1);
  assert.ok(topOpen(), "both open leaves (24308/24311) and inviswalls (38848) spawned");
  assert.equal(locAt(TOP_SOUTH_OPEN, 2846, 3540, 2).getFace(), 3);
  assert.equal(locAt(TOP_NORTH_OPEN, 2846, 3541, 2).getFace(), 1);
  assert.equal(p.getForceMovement() ?? null, null, "normal walk step, no ForceMovementTask");
  assert.equal(tokensOf(p), 90, "10 tokens deducted on entry");
  assert.deepEqual(
    sent.typed.filter((m) => m.text === "10 of your tokens crumble away."),
    [{ type: core.ChatType.SPAM, text: "10 of your tokens crumble away." }],
  );
  assert.ok(sent.sounds.some((s) => s.id === 44), "private synth 44 (big_wooden_door_open)");

  tick(1);
  assert.deepEqual(coords(p), [2847, 3541, 2], "stepped 1 tile into cyclops room");
  assert.ok(topOpen(), "door stays open at +1t");
  tick(1);
  assert.ok(topShut(), "both closed leaves restored exactly 2 ticks after opening");
});

test("leaving Kamfreena's room swings both leaves with synth 44, resets clearance, and returning with bronze defender sets varbit 2248 = 2", (t) => {
  tick(4);
  const { p, sent } = actor(t, 2847, 3540, 2);
  p.getInventory().adds(I.WARRIOR_GUILD_TOKEN, 100);
  p.getInventory().adds(I.BRONZE_DEFENDER, 1);

  // Leave (6b0bfc11 t7078-7080): open leaves + synth 44 + 1-tick walk west + closes +2t.
  clickObj(p, TOP_SOUTH, 2847, 3540);
  tick(1);
  assert.ok(topOpen(), "leaving opens both leaves");
  assert.ok(sent.sounds.some((s) => s.id === 44), "leaving plays synth 44");
  tick(1);
  assert.deepEqual(coords(p), [2846, 3540, 2], "stepped out to lobby");
  assert.ok(topOpen(), "leaving door stays open at +1t");
  tick(1);
  assert.ok(topShut(), "closed exactly 2 ticks later");

  // Re-enter with Bronze defender (6b0bfc11 t7083-7100): click 1 sets varbit 2248 = 2 (iron) and stays outside.
  sent.varbits.length = 0;
  clickObj(p, TOP_SOUTH, 2847, 3540);
  tick(1);
  assert.deepEqual(coords(p), [2846, 3540, 2], "click 1 after leaving stops outside again");
  assert.ok(sent.varbits.some((v) => v.id === 2248 && v.value === 2), "varbit 2248 = 2 (iron)");
  assert.equal(tokensOf(p), 100);

  // Click 2 enters.
  clickObj(p, TOP_SOUTH, 2847, 3540);
  tick(2);
  assert.deepEqual(coords(p), [2847, 3540, 2], "click 2 steps inside");
  assert.equal(tokensOf(p), 90);
  tick(2);
  assert.ok(topShut());
});

test("showing a defender to Kamfreena sets varbit 2248 and clears the player for immediate door entry", (t) => {
  tick(4);
  const { p, sent } = actor(t, 2846, 3540, 2);
  p.getInventory().adds(I.WARRIOR_GUILD_TOKEN, 100);
  p.getInventory().adds(I.STEEL_DEFENDER, 1);

  const handled = showItemToNpc(p, core.NpcIdentifiers.KAMFREENA, I.STEEL_DEFENDER);
  assert.equal(handled, true);
  assert.ok(sent.varbits.some((v) => v.id === 2248 && v.value === 4), "varbit 2248 = 4 (black)");

  // Single click now enters straight through because Kamfreena already released the cyclopes.
  clickObj(p, TOP_SOUTH, 2847, 3540);
  tick(2);
  assert.deepEqual(coords(p), [2847, 3540, 2]);
  assert.equal(tokensOf(p), 90);
  tick(2);
  assert.ok(topShut());
});

test("exact 100-tick token crumble and 100-tick post-final-crumble 'Your time is up' gamemessage + dialogue", (t) => {
  tick(4);
  const { p, sent } = actor(t, 2846, 3540, 2);
  p.getInventory().adds(I.WARRIOR_GUILD_TOKEN, 105);

  // Enter (2 clicks)
  clickObj(p, TOP_SOUTH, 2847, 3540);
  tick(1);
  clickObj(p, TOP_SOUTH, 2847, 3540);
  tick(1); // entry tick: 10 tokens deducted, arriving=1 consumes outside-room check on this tick
  assert.equal(tokensOf(p), 95);
  assert.equal(sent.typed.filter((m) => m.type === core.ChatType.SPAM && m.text === "10 of your tokens crumble away.").length, 1);

  // 99 more ticks: still 95 tokens; tick 100: 85 tokens (6b0bfc11 t2483 -> t2583).
  tick(99);
  assert.equal(tokensOf(p), 95, "not crumbled before tick 100");
  tick(1);
  assert.equal(tokensOf(p), 85, "crumbled at exact tick 100");
  assert.equal(sent.typed.filter((m) => m.type === core.ChatType.SPAM && m.text === "10 of your tokens crumble away.").length, 2);

  // 8 more minutes (800 ticks) -> 9th minute crumble leaves 5 tokens; NO time-is-up yet (23aa1883 t6109 -> t6209).
  tick(800);
  assert.equal(tokensOf(p), 5);
  assert.ok(!sent.messages.includes("Your time is up, please make your way to the exit."), "no warning on final crumble tick");

  // 99 ticks later: still no warning. On tick +100: BOTH gamemessage AND dialogue fire.
  tick(99);
  assert.ok(!sent.messages.includes("Your time is up, please make your way to the exit."));
  const dialoguesBefore = sent.dialogues.length;
  tick(1);
  assert.ok(sent.messages.includes("Your time is up, please make your way to the exit."), "gamemessage sent");
  assert.ok(sent.dialogues.length > dialoguesBefore, "Kamfreena modal dialogue also sent");

  // 100 ticks of grace later: moved out to lobby at exact +100t.
  tick(99);
  assert.deepEqual(coords(p), [2847, 3540, 2], "still inside on tick 99 of grace");
  tick(1);
  assert.deepEqual(coords(p), [2846, 3540, 2], "moved out at exact tick 100 when grace expires");
});

test("unqualified bystander cannot walk through another player's open cyclops door (inviswall 38848)", (t) => {
  tick(4);
  const { p: opener } = actor(t, 2846, 3541, 2);
  opener.getInventory().adds(I.WARRIOR_GUILD_TOKEN, 100);
  const { p: bystander } = actor(t, 2846, 3540, 2);

  clickObj(opener, TOP_NORTH, 2847, 3541);
  tick(1);
  clickObj(opener, TOP_NORTH, 2847, 3541);
  tick(1);
  assert.ok(topOpen());
  bystander.getMovementQueue().addSteps(new core.Location(2848, 3540, 2));
  tick(3);
  assert.equal(opener.getLocation().getX(), 2847, "opener crossed");
  assert.ok(bystander.getLocation().getX() < 2847, `bystander blocked by inviswall: ${coords(bystander)}`);
  assert.ok(topShut());
});

test("blocked movement on door click 2 leaves door shut, charges 0 tokens, and preserves clearance", (t) => {
  tick(4);
  const { p, sent } = actor(t, 2846, 3540, 2);
  p.getInventory().adds(I.WARRIOR_GUILD_TOKEN, 100);
  clickObj(p, TOP_SOUTH, 2847, 3540);
  tick(1);
  assert.deepEqual(coords(p), [2846, 3540, 2]);

  p.getMovementQueue().setBlockMovement(true);
  clickObj(p, TOP_SOUTH, 2847, 3540);
  tick(1);
  assert.ok(topShut(), "strictCrossing keeps door shut while movement is blocked");
  assert.equal(tokensOf(p), 100, "no tokens deducted when crossing rejected");
  assert.equal(spamOf(sent).length, 0, "no crumble spam when crossing rejected");

  // Once unblocked, click enters without re-triggering click 1 dialogue.
  p.getMovementQueue().setBlockMovement(false);
  clickObj(p, TOP_SOUTH, 2847, 3540);
  tick(2);
  assert.deepEqual(coords(p), [2847, 3540, 2]);
  assert.equal(tokensOf(p), 90);
  tick(2);
  assert.ok(topShut());
});

test("basement ladder 10042 plays seq 828, Lorelai unlock sends varbit 994 (persisted across relog), and door 10043 opens with 10044 + synth 79", (t) => {
  tick(4);
  const { p, sent } = actor(t, 2834, 3542, 0);
  p.getInventory().adds(I.WARRIOR_GUILD_TOKEN, 100);
  p.getInventory().adds(I.RUNE_DEFENDER, 1);

  // Climb down ladder 10042 (4bdb1923 t752-753, t1964-1965): seq 828 on tick 0, teleports +1t to (2907, 9968, 0).
  clickObj(p, BASEMENT_LADDER_DOWN, 2833, 3542);
  tick(1);
  assert.equal(sent.animations.at(-1), 828, "ladder down uses seq 828");
  assert.deepEqual(coords(p), [2834, 3542, 0], "still at top of ladder on seq 828 tick");
  tick(1);
  assert.deepEqual(coords(p), [2907, 9968, 0], "teleported to basement on tick +1");

  // Show Rune defender to Lorelai -> varbit 994 = 1 (4bdb1923 t795, fe1eb0e6 t7591).
  const showed = showItemToNpc(p, core.NpcIdentifiers.LORELAI, I.RUNE_DEFENDER);
  assert.equal(showed, true);
  assert.ok(sent.varbits.some((v) => v.id === 994 && v.value === 1), "varbit 994 = 1 on Lorelai unlock");

  // Enter basement door 10043 (4bdb1923 t807-810, fe1eb0e6 t7603-7606): spam crumble, 38848 + 10044 (rot 3) + synth 79, closes +2t.
  p.setLocation(new core.Location(2911, 9968, 0));
  clickObj(p, BASEMENT_DOOR, 2911, 9968);
  tick(1);
  assert.ok(basementOpen(), "door 10043 swapped to inviswall 38848 + open leaf 10044");
  assert.equal(locAt(BASEMENT_DOOR_OPEN, 2912, 9968, 0).getFace(), 3);
  assert.ok(sent.sounds.some((s) => s.id === 79), "private synth 79 (new_door_open)");
  assert.equal(tokensOf(p), 90);
  assert.deepEqual(
    sent.typed.filter((m) => m.text === "10 of your tokens crumble away."),
    [{ type: core.ChatType.SPAM, text: "10 of your tokens crumble away." }],
  );
  tick(1);
  assert.deepEqual(coords(p), [2912, 9968, 0], "stepped into basement cyclops room");
  assert.ok(basementOpen(), "basement door stays open at +1t");
  tick(1);
  assert.ok(basementShut(), "closed exactly 2 ticks later");

  // 98 more ticks = exact 100 ticks since entry tick -> next 10 tokens crumble (4bdb1923 t807 -> t907).
  tick(97);
  assert.equal(tokensOf(p), 90);
  tick(1);
  assert.equal(tokensOf(p), 80);

  // Leave basement door -> swings open with synth 79 and steps back to (2911, 9968, 0), closing +2t.
  sent.sounds.length = 0;
  clickObj(p, BASEMENT_DOOR, 2911, 9968);
  tick(1);
  assert.ok(basementOpen());
  assert.ok(sent.sounds.some((s) => s.id === 79));
  tick(1);
  assert.deepEqual(coords(p), [2911, 9968, 0]);
  assert.ok(basementOpen(), "leaving basement door stays open at +1t");
  tick(1);
  assert.ok(basementShut());

  // Drive released-tier through Kamfreena's real producer (Rune defender -> varbit 2248 = 7) and verify save/login resync.
  assert.equal(showItemToNpc(p, core.NpcIdentifiers.KAMFREENA, I.RUNE_DEFENDER), true);
  assert.ok(sent.varbits.some((v) => v.id === 2248 && v.value === 7), "Kamfreena sets varbit 2248 = 7 for Rune defender");
  const save = PlayerSave.fromPlayer(p);
  const { p: relogged, sent: relogSent } = actor(t, 2907, 9968, 0);
  save.applyToPlayer(relogged);
  PluginManager.emitPlayerLogin({ player: relogged, username: relogged.getUsername(), isNewAccount: false });
  assert.ok(relogSent.varbits.some((v) => v.id === 2248 && v.value === 7), "login resyncs varbit 2248");
  assert.ok(relogSent.varbits.some((v) => v.id === 994 && v.value === 1), "login resyncs varbit 994");
});

// rsprox 1451 (rev 224) tick 74-76 and 1685 (rev 226) tick 268-269, normal world 367, in a max cape: the door opens with
// the game message, and no token crumbles.
test("Lorelai lets a skillcape wearer in free and says so as her door opens", (t) => {
  tick(4);
  const { p, sent } = actor(t, 2911, 9968, 0);
  p.setAttribute("warriors-guild:basement-unlocked", true);
  p.getEquipment().setItem(core.Equipment.CAPE_SLOT, new core.Item(I.MAX_CAPE_3, 1));
  clickObj(p, BASEMENT_DOOR, 2911, 9968);
  tick(1);
  assert.ok(basementOpen(), "the door opens without tokens");
  const said = [...sent.messages, ...sent.typed.map((m) => m.text)];
  assert.deepEqual(said.filter((text) => /skillcape/.test(text)),
    ["Lorelai recognizes your skillcape and allows you to enter without tokens."]);
  assert.ok(!said.includes("10 of your tokens crumble away."));
  tick(3);
  assert.deepEqual(coords(p), [2912, 9968, 0]);

  // Without a cape, 100 tokens pay the way in and she says nothing of a skillcape.
  const { p: paying, sent: paid } = actor(t, 2911, 9968, 0);
  paying.setAttribute("warriors-guild:basement-unlocked", true);
  paying.getInventory().adds(I.WARRIOR_GUILD_TOKEN, 100);
  clickObj(paying, BASEMENT_DOOR, 2911, 9968);
  tick(1);
  assert.ok(![...paid.messages, ...paid.typed.map((m) => m.text)].some((text) => /skillcape/.test(text)));
  assert.equal(tokensOf(paying), 90);
});

test("warriors-guild:released-tier defaults to 0 on new saves and is omitted when 0", (t) => {
  const { p } = actor(t, 2846, 3540, 2);
  PlayerSave.applyAttributeDefaults(p);
  assert.equal(p.getAttribute("warriors-guild:released-tier"), 0, "defaults to 0");
  const save = PlayerSave.fromPlayer(p);
  assert.equal(Object.prototype.hasOwnProperty.call(save.attributes ?? {}, "warriors-guild:released-tier"), false,
    "default 0 is omitted from serialized save");
});

test("clicking locked basement door 10043 with a Rune defender unlocks cleanly without clobbering dialogue or entering mid-dialogue", (t) => {
  tick(4);
  // Case 1: < 100 tokens — unlocks (varbit 994 = 1), starts only Lorelai's unlock dialogue (no same-tick clobber), stays outside.
  const { p: low, sent: lowSent } = actor(t, 2911, 9968, 0);
  low.getInventory().adds(I.RUNE_DEFENDER, 1);
  low.getInventory().adds(I.WARRIOR_GUILD_TOKEN, 50);
  clickObj(low, BASEMENT_DOOR, 2911, 9968);
  tick(1);
  assert.equal(low.getAttribute("warriors-guild:basement-unlocked"), true);
  assert.ok(lowSent.varbits.some((v) => v.id === 994 && v.value === 1), "varbit 994 = 1");
  assert.equal(lowSent.dialogues.length, 1, "only unlock dialogue started (not clobbered by token refusal)");
  assert.deepEqual(coords(low), [2911, 9968, 0]);
  assert.ok(basementShut());

  // Case 2: >= 100 tokens — click 1 unlocks and stays outside for dialogue; click 2 enters cleanly.
  const { p: ready, sent: readySent } = actor(t, 2911, 9968, 0);
  ready.getInventory().adds(I.RUNE_DEFENDER, 1);
  ready.getInventory().adds(I.WARRIOR_GUILD_TOKEN, 100);
  clickObj(ready, BASEMENT_DOOR, 2911, 9968);
  tick(1);
  assert.equal(ready.getAttribute("warriors-guild:basement-unlocked"), true);
  assert.ok(readySent.varbits.some((v) => v.id === 994 && v.value === 1));
  assert.equal(readySent.dialogues.length, 1);
  assert.equal(tokensOf(ready), 100, "click 1 unlock charges no tokens");
  assert.deepEqual(coords(ready), [2911, 9968, 0], "click 1 unlock stays outside");
  assert.ok(basementShut());

  clickObj(ready, BASEMENT_DOOR, 2911, 9968);
  tick(1);
  assert.ok(basementOpen());
  assert.equal(tokensOf(ready), 90);
  tick(1);
  assert.deepEqual(coords(ready), [2912, 9968, 0], "click 2 enters basement");
  assert.ok(basementOpen(), "stays open at +1t");
  tick(1);
  assert.ok(basementShut(), "closes at +2t");
});

test("leaving the top floor after click 1 clears Kamfreena's entry clearance", (t) => {
  tick(4);
  const { p } = actor(t, 2846, 3540, 2);
  p.getInventory().adds(I.WARRIOR_GUILD_TOKEN, 100);

  clickObj(p, TOP_SOUTH, 2847, 3540);
  tick(1);
  assert.deepEqual(coords(p), [2846, 3540, 2]);

  // Go downstairs, process 1 tick, then return to top floor.
  p.setLocation(new core.Location(2846, 3540, 0));
  tick(1);
  p.setLocation(new core.Location(2846, 3540, 2));

  // Next click must stop outside again (clearance was reset when leaving z=2).
  clickObj(p, TOP_SOUTH, 2847, 3540);
  tick(1);
  assert.deepEqual(coords(p), [2846, 3540, 2], "clearance reset after leaving top floor");
  assert.equal(tokensOf(p), 100);
});
