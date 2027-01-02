// Kolodion and Mage Arena II's talk, hand-ins and imbuing (issue #3701). Run after `yarn build`:
// node --test tests/mage-arena-kolodion.test.cjs
// Every plugin is loaded through the real PluginManager; a real Player talks to Kolodion through the
// real transcript runtime, its real DialogueManager and native chatbox prompts. Only the network is stubbed.
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { PluginManager } = require("../dist/plugins/PluginManager");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { NpcDefinition } = require("../dist/game/definition/NpcDefinition");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const { OptionDialogue } = require("../dist/game/model/dialogues/entries/impl/OptionDialogue");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const core = PluginManager.getCoreApi();
const Items = core.ItemIdentifiers;
const KOLODION = core.NpcIdentifiers.KOLODION;
let MageArena;
let MageArenaII;
let Statues;
let Spells;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core.RegionManager.init();
  new NpcDefinitionLoader().load();
  await PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  // What GameBuilder does after loading: plugins that read the core API in onServerStartup need it before any hook runs.
  PluginManager.emitServerStartup({ timestamp: Date.now() });
  MageArena = require("../plugins/minigames/MageArena.plugin");
  MageArenaII = require("../plugins/minigames/magearena/MageArenaII.MageArena");
  Statues = require("../plugins/minigames/magearena/Statues.MageArena");
  Spells = require("../plugins/minigames/magearena/Spells.MageArena");
});

function makePlayer({ magic = 99, cape = true, casts = [100, 100, 100], stage = 0, components = 0, inventory = [] } = {}) {
  const player = new Player(null);
  player.getSession = () => ({ sendClientPacket: () => true, write() {} });
  player.setUsername("ma2 tester");
  player.setRegistered(true);
  const messages = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (message) => { messages.push(message); return send(message); };
  player.messages = messages;
  const skills = player.getSkillManager();
  skills.setExperience(core.Skill.MAGIC, core.SkillManager.getExperienceForLevel(magic));
  skills.setMaxLevel(core.Skill.MAGIC, magic, false).setCurrentLevel(core.Skill.MAGIC, magic, false);
  if (cape) player.setAttribute(Statues.CAPE_RECEIVED_ATTRIBUTE, true);
  Spells.GODS.forEach((god, i) => player.setAttribute(god.counter, casts[i]));
  if (stage) MageArenaII.setStage(player, stage);
  MageArenaII.setComponents(player, components);
  for (const id of inventory) player.getInventory().adds(id, 1);
  return player;
}

/** Plays whatever is on screen, picking `choices` in order at each menu; returns what was said. */
function play(player, choices = []) {
  const lines = [];
  const manager = player.getDialogueManager();
  const picks = [...choices];
  for (let guard = 0; guard < 80; guard++) {
    const prompt = MultiChatboxPrompt.getPending(player);
    if (prompt) {
      const wanted = picks.shift();
      const index = prompt.options.indexOf(wanted);
      assert.ok(index >= 0, `menu ${JSON.stringify(prompt.options)} offers ${wanted}`);
      lines.push(`> ${wanted}`);
      MultiChatboxPrompt.handleInterfaceActionClick({ player, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, slot: index + 1 });
      continue;
    }
    const current = manager.getCurrent();
    if (!current) break;
    if (current instanceof OptionDialogue) {
      const wanted = picks.shift();
      const index = current.getOptions().indexOf(wanted);
      assert.ok(index >= 0, `options ${JSON.stringify(current.getOptions())} offer ${wanted}`);
      lines.push(`> ${wanted}`);
      manager.handleOption(index + 1);
      continue;
    }
    if (typeof current.getText === "function") lines.push(String(current.getText()).replace(/\s+/g, " "));
    manager.advance();
  }
  return lines;
}

function talk(player, choices) {
  const request = { player, npc: null, npcId: KOLODION, handled: false };
  PluginManager.emitCustomEvent("npc-dialogue:start", request);
  assert.equal(request.handled, true, "Kolodion's transcript plays");
  return play(player, choices);
}

function useOnKolodion(player, itemId, choices) {
  const target = new core.NPC(KOLODION, new core.Location(2542, 4715, 0));
  const event = { player, target, definition: NpcDefinition.forId(KOLODION), npcId: KOLODION, itemId, item: new core.Item(itemId, 1), slot: 0, handled: false };
  const handled = PluginManager.emitItemOnNpc(event);
  return { handled, lines: handled ? play(player, choices) : [] };
}

const CHALLENGES = "Are there any more challenges available?";
const ACCEPT = "Great, I've been waiting for an improvement!";
const PROGRESS = "How can I use my new spells outside of the arena?";
const said = (lines, pattern) => lines.some((line) => pattern.test(line));

test("Kolodion's fallback dialogue refuses a player below 60 base Magic", () => {
  const lines = talk(makePlayer({ magic: 59, cape: false }));
  assert.ok(said(lines, /A wizard of your level\? Don't be absurd\./));
});

function talkInWorld(player, npcId, choices = []) {
  const npc = new core.NPC(npcId, player.getLocation());
  if (!PluginManager.emitNpcInteraction({ player, npc, npcId, clickType: 1, handled: false })) return null;
  return play(player, choices);
}

const ARENA_STAGE = "quest.mage_arena_i.stage";
const LEGACY_STAFF = "mage-arena-i:staff-received";
const miniquestCount = player => player.getPacketSender().getVarbit(14162);

test("Mage Arena I: base Magic gates the duel and a refusal keeps it unstarted", () => {
  const boosted = makePlayer({ magic: 59, cape: false });
  boosted.getSkillManager().setCurrentLevel(core.Skill.MAGIC, 70, false);
  assert.ok(said(talkInWorld(boosted, KOLODION), /A wizard of your level/));

  const player = makePlayer({ magic: 60, cape: false });
  const choices = ["Can I fight here?", "Yes indeedy."];
  assert.ok(said(talkInWorld(player, KOLODION, [...choices, "No thanks."]), /^Before I can accept you in, we must duel/));
  assert.ok(!player.getAttribute(ARENA_STAGE));
  assert.ok(said(talkInWorld(player, KOLODION, [...choices, "Okay, let's fight."]), /prove yourself against me/));
  assert.equal(player.getAttribute(ARENA_STAGE), 1);
  core.TaskManager.cancelTasks(player);
});

/** Runs `count` game ticks of scheduled tasks. */
function ticks(count) {
  for (let i = 0; i < count; i++) core.TaskManager.process();
}

test("Mage Arena I: the owner's magic-only fight resumes after reload and returns to the bank", (t) => {
  const player = makePlayer({ magic: 60, cape: false });
  const arena = new core.Location(3105, 3934, 0);
  const outside = new core.Location(3105, 3951, 0);
  const bank = new core.Location(2541, 4717, 0);
  const fight = owner => [...core.World.getNpcs()].find(npc => npc?.getOwner() === owner);
  t.after(() => PluginManager.emitPlayerLogout({ player, username: player.getUsername() }));

  player.setAttribute(ARENA_STAGE, 1);
  player.setLocation(arena);
  PluginManager.updatePlayerZones(player);
  ticks(4);
  assert.equal(fight(player), undefined, "he arrives five ticks after the player (rsprox 3344)");
  ticks(1);
  const human = fight(player);
  assert.ok(human?.isOwnerOnly());
  assert.equal(human.isAggressiveTo(player), false, "no attack before he has spoken");
  assert.equal(human.getId(), core.NpcIdentifiers.KOLODION_3);
  const melee = { type: () => core.CombatType.MELEE };
  const magic = { type: () => core.CombatType.MAGIC };
  assert.equal(PluginManager.emitCanAttack(player, human, magic), false, "not before his line");
  assert.equal(PluginManager.emitCanAttack(human, player, magic), false);
  const battleMage = new core.NPC(core.NpcIdentifiers.BATTLE_MAGE, arena);
  assert.equal(PluginManager.emitCanAttack(battleMage, player, magic), false, "a regular mage cannot lock the duelist out");
  assert.equal(PluginManager.emitCanAttack(player, battleMage, magic), false, "a duelist cannot farm mages that cannot retaliate");

  ticks(2);
  assert.equal(PluginManager.emitCanAttack(player, human, melee), false);
  assert.equal(PluginManager.emitCanAttack(makePlayer(), human, magic), false);
  assert.notEqual(PluginManager.emitCanAttack(player, human, magic), false);
  human.setHitpoints(0);
  assert.equal(player.getAttribute(ARENA_STAGE), 2);
  assert.equal(human.getCurrentDefinition().getId(), core.NpcIdentifiers.KOLODION_3, "the human form leaves first");
  assert.equal(PluginManager.emitCanAttack(player, human, magic), false, "no attack between two forms");
  assert.equal(PluginManager.emitCanAttack(human, player, magic), false);
  ticks(3);
  assert.equal(human.getCurrentDefinition().getId(), core.NpcIdentifiers.KOLODION_3);
  ticks(1);
  assert.equal(human.getCurrentDefinition().getId(), core.NpcIdentifiers.KOLODION_4);
  assert.equal(human.getHitpoints(), human.getMaxHitpoints());
  ticks(2);
  assert.equal(PluginManager.emitCanAttack(player, human, magic), false, "the new form has not spoken yet");
  assert.equal(PluginManager.emitCanAttack(human, player, magic), false);
  ticks(1);
  assert.notEqual(PluginManager.emitCanAttack(player, human, magic), false);
  assert.notEqual(PluginManager.emitCanAttack(human, player, magic), false);
  player.setLocation(outside);
  PluginManager.updatePlayerZones(player);
  assert.equal(fight(player), undefined);

  const restored = makePlayer({ magic: 60, cape: false });
  t.after(() => PluginManager.emitPlayerLogout({ player: restored, username: restored.getUsername() }));
  PlayerSave.fromPlayer(player).applyToPlayer(restored);
  assert.equal(restored.getAttribute(ARENA_STAGE), 2);
  restored.setLocation(arena);
  PluginManager.updatePlayerZones(restored);
  ticks(7);
  const resumed = fight(restored);
  assert.equal(resumed.getId(), core.NpcIdentifiers.KOLODION_4);
  for (const [phase, id] of [[2, 1606], [3, 1607], [4, 1608], [5, 1609]]) {
    assert.equal(restored.getAttribute(ARENA_STAGE), phase);
    assert.equal(resumed.getNpcTransformationId() > 0 ? resumed.getNpcTransformationId() : resumed.getId(), id);
    assert.equal(resumed.getHitpoints(), resumed.getMaxHitpoints());
    assert.equal(core.CombatFactory.getMethod(resumed).type(), core.CombatType.MAGIC);
    resumed.setHitpoints(0);
    if (phase < 5) ticks(7);
  }

  assert.equal(restored.getAttribute(ARENA_STAGE), 6);
  const mage = new core.NPC(core.NpcIdentifiers.BATTLE_MAGE, arena);
  assert.equal(PluginManager.emitCanAttack(mage, restored, magic), false, "still his duelist while the demon leaves");
  ticks(6);
  assert.equal(restored.getLocation().equals(bank), false, "the teleport cast starts three ticks after the defeat");
  ticks(2);
  assert.equal(restored.getLocation().equals(bank), true);
  PluginManager.updatePlayerZones(restored);
  assert.equal(fight(restored), undefined);
  assert.ok(said(play(restored), /^Well done, young adventurer/));
});

test("Mage Arena I: logging out while the last form leaves saves the player back in the bank", () => {
  const player = makePlayer({ magic: 60, cape: false });
  player.setAttribute(ARENA_STAGE, 5);
  player.setLocation(new core.Location(3105, 3934, 0));
  PluginManager.updatePlayerZones(player);
  ticks(7);
  const demon = [...core.World.getNpcs()].find(npc => npc?.getOwner() === player);
  demon.setHitpoints(0);
  ticks(2);
  PluginManager.emitPlayerLogout({ player, username: player.getUsername() });

  const restored = makePlayer({ magic: 60, cape: false });
  PlayerSave.fromPlayer(player).applyToPlayer(restored);
  assert.equal(restored.getAttribute(ARENA_STAGE), 6);
  assert.equal(restored.getLocation().equals(new core.Location(2541, 4717, 0)), true);
});

for (const [god, statue, cape, x, y] of [
  ["Saradomin", 2873, Items.SARADOMIN_CAPE, 2500, 4720],
  ["Zamorak", 2874, Items.ZAMORAK_CAPE, 2516, 4720],
  ["Guthix", 2875, Items.GUTHIX_CAPE, 2507, 4723],
]) {
  test(`Mage Arena I: the first ${god} cape stays private for its 50 ticks`, async (t) => {
    const { ClientConnection } = require("../dist/net/NetworkBuilder");
    const { PlayerSession } = require("../dist/net/PlayerSession");
    const channel = {
      kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
      close() {}, onData() {}, onError() {}, onClose() {},
    };
    const player = new Player(new PlayerSession(channel));
    player.setUsername("statue tester");
    player.setIndex(7400);
    player.setRegistered(true);
    player.setAttribute(ARENA_STAGE, 6);
    player.setLocation(new core.Location(x, y - 1, 0));
    player.needsPlacement = false;
    core.RegionManager.loadMapFiles(x, y);
    const connection = new ClientConnection(channel);
    connection.player = player;
    const manager = core.ItemOnGroundManager;
    const drop = () => manager.getGroundItem(player.getUsername(), cape, new core.Location(x, y, 0), player.getPrivateArea());
    let stack;
    t.after(() => {
      const items = core.World.getItems();
      const index = items.indexOf(stack);
      if (index !== -1) {
        if (!stack.isPendingRemoval()) manager.deregister(stack);
        items.splice(index, 1);
      }
      PluginManager.emitPlayerLogout({ player, username: player.getUsername() });
      player.setRegistered(false);
    });
    await connection.dispatch([{ type: "object_option", id: statue, x, y, clickType: 1 }]);
    connection.processTurnPackets();
    for (let i = 0; i < 10 && !stack; i++) {
      core.TaskManager.processWalkTo(player.getIndex());
      player.getMovementQueue().process();
      core.World.process();
      stack = drop();
    }
    assert.ok(stack, "the first prayer drops the cape at the statue");
    assert.equal(player.getAttribute(ARENA_STAGE), 7);
    const other = makePlayer();
    other.setLocation(player.getLocation().clone());
    assert.equal(manager.canInteract(other, stack, "pickup"), false);
    assert.equal(manager.canInteract(player, stack, "pickup"), true);

    // Read the owner's GROUND_ITEMS snapshot after the six-byte serial/count header.
    const packets = [];
    player.getSession().sendClientPacket = packet => { packets.push(packet); return true; };
    manager.onRegionChange(player);
    const snapshot = packets.find(packet => packet[0] === 54);
    assert.ok(snapshot);
    const entry = snapshot.subarray(9);
    assert.equal(entry.readUInt16BE(4), cape);
    assert.deepEqual([entry[31], entry[32]], [1, 1], "private and owned by this player");
    assert.equal(entry.readInt32BE(19), 0, "no public reveal");
    assert.equal(entry.readInt32BE(23) - entry.readInt32BE(15), 50);

    // The add counts as tick one. Rev 243 shows add at 3001 and deletion at 3050.
    assert.equal(stack.getTick(), 1);
    for (let elapsed = 1; elapsed <= 48; elapsed++) core.World.process();
    assert.ok(core.World.getItems().includes(stack));
    assert.equal(manager.canInteract(player, stack, "pickup"), true);
    core.World.process();
    assert.ok(!core.World.getItems().includes(stack));
    assert.equal(manager.canInteract(player, stack, "pickup"), false);
  });
}

after(() => {
  const capes = [Items.SARADOMIN_CAPE, Items.ZAMORAK_CAPE, Items.GUTHIX_CAPE];
  const pending = core.World.getItems().filter(item => item.isPendingRemoval() && capes.includes(item.getItem().getId()));
  assert.equal(pending.length, 0, "no pending god capes remain");
});

test("Mage Arena I: only the matching first staff completes the miniquest and updates the count", () => {
  const player = makePlayer({ inventory: [Items.GUTHIX_CAPE] });
  const arena = QuestRuntime.questNamed("Mage Arena I");
  arena.setStage(player, 6);
  const count = miniquestCount(player);
  require("../plugins/minigames/magearena/MageArenaI.MageArena").recordCapeChoice(player);
  assert.equal(arena.getStage(player), 7);
  assert.equal(arena.isComplete(player), false);
  assert.match(arena.buildJournal(player).join(" "), /Chamber guardian.*staff/);
  assert.equal(miniquestCount(player), count);

  const inventory = player.getInventory();
  for (let slot = 1; slot < 28; slot++) inventory.setItem(slot, new core.Item(Items.BONES, 1));
  const guardian = core.NpcIdentifiers.CHAMBER_GUARDIAN;
  assert.ok(said(talkInWorld(player, guardian), /present you with a magic staff/));
  assert.equal(inventory.getAmount(Items.GUTHIX_STAFF), 0);
  assert.equal(arena.getStage(player), 7);
  assert.equal(miniquestCount(player), count);

  inventory.deleteNumber(Items.BONES, 1);
  assert.ok(said(talkInWorld(player, guardian), /hands you an ornate magic staff/));
  assert.equal(inventory.getAmount(Items.GUTHIX_STAFF), 1);
  assert.equal(player.getPacketSender().getVarp(267), 8);
  assert.equal(arena.isComplete(player), true);
  assert.match(arena.buildJournal(player).join(" "), /MINIQUEST COMPLETE/);
  assert.equal(miniquestCount(player), count + 1);

  assert.ok(said(talkInWorld(player, guardian, ["No thanks."]), /are you looking for another staff\?/));
  assert.equal(inventory.getAmount(Items.GUTHIX_STAFF), 1);
  assert.equal(miniquestCount(player), count + 1);
});

test("Mage Arena I: old cape and staff saves restore their separate reward stages", () => {
  const arena = QuestRuntime.questNamed("Mage Arena I");
  const guardian = core.NpcIdentifiers.CHAMBER_GUARDIAN;
  for (const { staff, expected } of [{ staff: false, expected: 7 }, { staff: true, expected: 8 }]) {
    const original = makePlayer({ inventory: [Items.GUTHIX_CAPE, ...(staff ? [Items.GUTHIX_STAFF] : [])] });
    if (staff) {
      original.setAttribute(ARENA_STAGE, 7);
      original.setAttribute(LEGACY_STAFF, true);
    }
    const restored = makePlayer({ cape: false });
    PlayerSave.fromPlayer(original).applyToPlayer(restored);
    PluginManager.emitPlayerLogin({ player: restored, username: restored.getUsername(), isNewAccount: false });
    PluginManager.emitCustomEvent("player:bootstrap-complete", { player: restored });
    assert.equal(arena.getStage(restored), expected);
    assert.equal(restored.getPacketSender().getVarp(267), expected);
    assert.equal(miniquestCount(restored), staff ? 1 : 0);
    assert.equal(PlayerSave.fromPlayer(restored).attributes[LEGACY_STAFF], undefined);

    if (staff) {
      talkInWorld(restored, guardian, ["No thanks."]);
      assert.equal(restored.getInventory().getAmount(Items.GUTHIX_STAFF), 1);
      assert.equal(miniquestCount(restored), 1);
    }
  }
});

test("after Mage Arena I: one progress line per god spell from its arena casts", () => {
  const lines = talk(makePlayer({ casts: [50, 89, 100] }), [PROGRESS]);
  assert.ok(said(lines, /^You still need to train with the strike spell/));
  assert.ok(said(lines, /^You have completed over half of the training needed to use the claw spell/));
  assert.ok(said(lines, /^You're experienced enough to use the flame spell anywhere\./));
  assert.equal(lines.filter((line) => /spell (inside|outside|anywhere)/.test(line)).length, 3);
  const edges = talk(makePlayer({ casts: [51, 90, 99] }), [PROGRESS]);
  assert.ok(said(edges, /over half of the training needed to use the strike spell/));
  assert.ok(said(edges, /almost ready to use the claw spell/));
  assert.ok(said(edges, /almost ready to use the flame spell/));
});

test("more challenges: spells first, then 75 base Magic", () => {
  assert.ok(said(talk(makePlayer({ casts: [100, 100, 99] }), [CHALLENGES]), /still need to learn how to cast all god spells/));
  const boosted = makePlayer({ magic: 74 });
  boosted.getSkillManager().setCurrentLevel(core.Skill.MAGIC, 80, false);
  assert.ok(said(talk(boosted, [CHALLENGES]), /a wizard of your level wouldn't stand a chance/));
  assert.equal(MageArenaII.stageOf(boosted), MageArenaII.STAGE.NOT_STARTED);
});

test("starting Mage Arena II hands over one enchanted symbol", () => {
  const player = makePlayer();
  const lines = talk(player, [CHALLENGES, ACCEPT, "Thanks, bye."]);
  assert.ok(said(lines, /^Kolodion hands you an enchanted symbol\.$/), "the hand-out shows as its item box");
  assert.equal(player.getInventory().getAmount(Items.ENCHANTED_SYMBOL), 1);
  assert.equal(MageArenaII.stageOf(player), MageArenaII.STAGE.HUNTING);
  // Talking again with it owned hands out no second one.
  talk(player, ["Thanks, bye."]);
  assert.equal(player.getInventory().getAmount(Items.ENCHANTED_SYMBOL), 1);
});

test("a full pack gets the symbol on the next talk, once there's room", () => {
  const player = makePlayer();
  player.getInventory().adds(Items.COINS, 1);
  for (let i = player.getInventory().getFreeSlots(); i > 0; i--) player.getInventory().adds(Items.BONES, 1);
  const lines = talk(player, [CHALLENGES, ACCEPT]);
  assert.ok(said(lines, /free up an inventory space/));
  assert.equal(MageArenaII.stageOf(player), MageArenaII.STAGE.STARTED);
  assert.equal(player.getInventory().contains(Items.ENCHANTED_SYMBOL), false);
  player.getInventory().delete(Items.BONES, 1);
  talk(player, ["Thanks, bye."]);
  assert.equal(player.getInventory().getAmount(Items.ENCHANTED_SYMBOL), 1);
  assert.equal(MageArenaII.stageOf(player), MageArenaII.STAGE.HUNTING);
});

test("a lost symbol is replaced; a banked one isn't", () => {
  const lost = makePlayer({ stage: MageArenaII.STAGE.HUNTING });
  talk(lost, ["Thanks, bye."]);
  assert.equal(lost.getInventory().getAmount(Items.ENCHANTED_SYMBOL), 1);
  const banked = makePlayer({ stage: MageArenaII.STAGE.HUNTING });
  banked.getBank(0).add(new core.Item(Items.ENCHANTED_SYMBOL, 1), false);
  talk(banked, ["Thanks, bye."]);
  assert.equal(banked.getInventory().contains(Items.ENCHANTED_SYMBOL), false);
});

test("a lone remains is handed in with the hand-in's own ending", () => {
  const player = makePlayer({ stage: MageArenaII.STAGE.HUNTING, inventory: [Items.ENCHANTED_SYMBOL, Items.JUSTICIARS_HAND, Items.JUSTICIARS_HAND] });
  const lines = talk(player, ["Thanks, bye."]);
  assert.ok(said(lines, /^I've got the remains of the Saradominist justiciar\.$/));
  assert.ok(said(lines, /^Kolodion takes the Justiciar's remains\.$/), "its item box");
  assert.ok(said(lines, /but we aren't finished yet/));
  assert.equal(player.getInventory().contains(Items.JUSTICIARS_HAND), false, "duplicates are all taken (Wiki)");
  assert.ok(player.messages.includes("You hand Kolodion the remains of the Saradominist justiciar."));
  assert.equal(MageArenaII.components(player), 1);
  assert.equal(MageArenaII.stageOf(player), MageArenaII.STAGE.HUNTING);
});

test("all carried remains go in one conversation, straight on to the god cape (capture 3344)", () => {
  const player = makePlayer({ stage: MageArenaII.STAGE.HUNTING, inventory: [Items.ENCHANTED_SYMBOL, Items.JUSTICIARS_HAND, Items.ENTS_ROOTS, Items.DEMONS_HEART] });
  const lines = talk(player, []);
  const handed = lines.filter((line) => /^I've got the remains of /.test(line));
  assert.deepEqual(handed, [
    "I've got the remains of the Saradominist justiciar.",
    "I've got the remains of the Guthixian Ent.",
    "I've got the remains of the Zamorakian Demon.",
  ]);
  assert.equal(said(lines, /but we aren't finished yet/), false);
  assert.deepEqual(lines.filter((line) => /^Kolodion takes the /.test(line)), [
    "Kolodion takes the Justiciar's remains.",
    "Kolodion takes the Ent's remains.",
    "Kolodion takes the Demon's remains.",
  ], "as live, the Demon's too");
  assert.ok(said(lines, /now you just need to hand me the god cape you wish to have imbued/));
  assert.equal(MageArenaII.stageOf(player), MageArenaII.STAGE.ALL_REMAINS);
  assert.equal(MageArenaII.components(player), MageArenaII.ALL_COMPONENTS);
  assert.equal(player.messages.filter((m) => /^You hand Kolodion the remains of /.test(m)).length, 3);
});

test("the stage moves as the last hand-in's box is continued (capture 3344), or at the next talk", () => {
  const player = makePlayer({ stage: MageArenaII.STAGE.HUNTING, components: 3, inventory: [Items.ENCHANTED_SYMBOL, Items.DEMONS_HEART] });
  const request = { player, npc: null, npcId: KOLODION, handled: false };
  PluginManager.emitCustomEvent("npc-dialogue:start", request);
  const manager = player.getDialogueManager();
  const text = () => String(manager.getCurrent()?.getText?.() ?? "").replace(/\s+/g, " ");
  for (let i = 0; i < 5 && !/takes the Demon's remains/.test(text()); i++) manager.advance();
  assert.match(text(), /takes the Demon's remains/);
  assert.equal(MageArenaII.components(player), MageArenaII.ALL_COMPONENTS);
  assert.equal(MageArenaII.stageOf(player), MageArenaII.STAGE.HUNTING, "not before the box is continued");
  // The box is closed instead of continued: the next talk moves it.
  player.getPacketSender().sendInterfaceRemoval();
  const lines = talk(player, []);
  assert.ok(said(lines, /now you just need to hand me the god cape/));
  assert.equal(MageArenaII.stageOf(player), MageArenaII.STAGE.ALL_REMAINS);
});

/** Kolodion holding all three after the last hand-in's box was closed: the stage hasn't moved. */
const closedBoxPlayer = (inventory) =>
  makePlayer({ stage: MageArenaII.STAGE.HUNTING, components: MageArenaII.ALL_COMPONENTS, inventory });

test("after the last hand-in's box is closed, a god cape on him is imbued without talking first", () => {
  const player = makePlayer({ stage: MageArenaII.STAGE.HUNTING, components: 3,
    inventory: [Items.ENCHANTED_SYMBOL, Items.DEMONS_HEART, Items.ZAMORAK_CAPE] });
  const request = { player, npc: null, npcId: KOLODION, handled: false };
  PluginManager.emitCustomEvent("npc-dialogue:start", request);
  const manager = player.getDialogueManager();
  const text = () => String(manager.getCurrent()?.getText?.() ?? "").replace(/\s+/g, " ");
  for (let i = 0; i < 5 && !/takes the Demon's remains/.test(text()); i++) manager.advance();
  assert.match(text(), /takes the Demon's remains/);
  player.getPacketSender().sendInterfaceRemoval();
  const { handled } = useOnKolodion(player, Items.ZAMORAK_CAPE, ["Yes."]);
  assert.equal(handled, true);
  assert.equal(player.getInventory().contains(Items.IMBUED_ZAMORAK_CAPE), true);
  assert.equal(MageArenaII.stageOf(player), MageArenaII.STAGE.COMPLETE);
});

test("with all three held, the journal asks for the cape and a login moves the stage", () => {
  const { buildJournal, syncOnLogin } = MageArenaII._test;
  const player = closedBoxPlayer([]);
  assert.match(buildJournal(player).at(-1), /god cape/);
  assert.equal(MageArenaII.stageOf(player), MageArenaII.STAGE.HUNTING, "reading the journal moves nothing");
  syncOnLogin({ player });
  assert.equal(MageArenaII.stageOf(player), MageArenaII.STAGE.ALL_REMAINS);
  const partway = makePlayer({ stage: MageArenaII.STAGE.HUNTING, components: 3 });
  syncOnLogin({ player: partway });
  assert.equal(MageArenaII.stageOf(partway), MageArenaII.STAGE.HUNTING);
  assert.doesNotMatch(buildJournal(partway).join(" "), /god cape/);
});

test("both miniquests marked complete without the statue cape's flag still get his talk (#3701)", () => {
  const player = makePlayer({ cape: false, stage: MageArenaII.STAGE.COMPLETE });
  QuestRuntime.questNamed("Mage Arena I").setStage(player, 8);
  const lines = talkInWorld(player, KOLODION, ["Thanks, bye."]);
  assert.ok(said(lines, /^Here, take this enchanted symbol of the gods\./), String(lines?.join(" | ")));
  assert.equal(player.getInventory().contains(Items.ENCHANTED_SYMBOL), true);
});

test("a god cape before all three remains is nothing to Kolodion", () => {
  const player = makePlayer({ stage: MageArenaII.STAGE.HUNTING, inventory: [Items.ZAMORAK_CAPE] });
  assert.equal(useOnKolodion(player, Items.ZAMORAK_CAPE).handled, false);
});

test("the first imbue takes the three remains and quietly completes the miniquest", () => {
  const player = makePlayer({ stage: MageArenaII.STAGE.ALL_REMAINS, components: 7, inventory: [Items.ZAMORAK_CAPE] });
  const { handled, lines } = useOnKolodion(player, Items.ZAMORAK_CAPE, ["Yes."]);
  assert.equal(handled, true);
  assert.ok(said(lines, /^Kolodion takes your cape and imbues it with the power of the gods/));
  assert.equal(player.getInventory().contains(Items.ZAMORAK_CAPE), false);
  assert.equal(player.getInventory().getAmount(Items.IMBUED_ZAMORAK_CAPE), 1);
  assert.equal(MageArenaII.stageOf(player), MageArenaII.STAGE.COMPLETE);
  assert.equal(MageArenaII.components(player), 0);
  assert.equal(player.messages.some((message) => /completed a quest/.test(message)), false, "no announcement, as live");
});

test('choosing "No." keeps the cape', () => {
  const player = makePlayer({ stage: MageArenaII.STAGE.ALL_REMAINS, components: 7, inventory: [Items.GUTHIX_CAPE] });
  useOnKolodion(player, Items.GUTHIX_CAPE, ["No."]);
  assert.equal(player.getInventory().contains(Items.GUTHIX_CAPE), true);
  assert.equal(MageArenaII.stageOf(player), MageArenaII.STAGE.ALL_REMAINS);
});

test("after the miniquest each further cape needs its own follower's remains", () => {
  const player = makePlayer({ stage: MageArenaII.STAGE.COMPLETE, inventory: [Items.SARADOMIN_CAPE] });
  const refused = useOnKolodion(player, Items.SARADOMIN_CAPE, []);
  assert.ok(said(refused.lines, /You'll have to bring me the Saradomin creature's remains to imbue this cape\./));
  assert.equal(said(refused.lines, /^> /), false, "no Yes/No menu");
  assert.equal(player.getInventory().contains(Items.SARADOMIN_CAPE), true);

  player.getInventory().adds(Items.JUSTICIARS_HAND, 1);
  useOnKolodion(player, Items.SARADOMIN_CAPE, ["Yes."]);
  assert.equal(player.getInventory().getAmount(Items.IMBUED_SARADOMIN_CAPE), 1);
  assert.equal(player.getInventory().contains(Items.JUSTICIARS_HAND), false);
  assert.equal(MageArenaII.components(player), 0);
});

test("after the miniquest Kolodion keeps carried remains and names the capes he can imbue", () => {
  const player = makePlayer({ stage: MageArenaII.STAGE.COMPLETE, inventory: [Items.ENCHANTED_SYMBOL, Items.ENTS_ROOTS] });
  const lines = talk(player, []);
  assert.equal(player.getInventory().contains(Items.ENTS_ROOTS), false);
  assert.equal(MageArenaII.components(player), 2);
  assert.ok(lines.includes("You may currently have a Guthix cape imbued, just hand over the cape when you're ready."));
});

test("after the miniquest a symbol is offered again when none is owned", () => {
  const player = makePlayer({ stage: MageArenaII.STAGE.COMPLETE });
  talk(player, ["Thanks, bye."]);
  assert.equal(player.getInventory().getAmount(Items.ENCHANTED_SYMBOL), 1);
});

test("Mage Arena II is a registered miniquest with the cache row's stages", () => {
  const QuestRuntime = require("../plugins/quests/QuestRuntime");
  const quest = QuestRuntime.questNamed("Mage Arena II");
  assert.ok(quest);
  assert.equal(quest.varbitId, 6067);
  assert.equal(quest.completionValue, 4);
  assert.equal(quest.questPoints, 0);
  assert.ok(MageArena.members);
  // Lost Property's imbued god cape rows ask this (lost-property.json "quest": "Mage Arena II").
  const ask = (player) => {
    const request = { player, name: "Mage Arena II", complete: null };
    PluginManager.emitCustomEvent("quest:is-complete", request);
    return request.complete;
  };
  assert.equal(ask(makePlayer({ stage: MageArenaII.STAGE.ALL_REMAINS })), false);
  assert.equal(ask(makePlayer({ stage: MageArenaII.STAGE.COMPLETE })), true);
});

// Issue #4374: the journal's lines fit its width. Live's completed journal (RSProx 3344 rev 235
// t163174-163188), line for line; no line at any stage is longer than live's longest.
test("Mage Arena I: the journal is live's short lines, so nothing runs past the box", () => {
  const arena = QuestRuntime.questNamed("Mage Arena I");
  const player = makePlayer();
  arena.setStage(player, 8);
  assert.deepEqual(arena.buildJournal(player), [
    "<str>I spoke to Kolodion in the Mage Arena basement. He said I",
    "<str>could train in the Mage Arena if I dueled him.",
    "<str>I have killed Kolodion's human form.",
    "<str>I have killed Kolodion's ogre form.",
    "<str>I have killed Kolodion's spider form.",
    "<str>I have killed Kolodion's ethereal form.",
    "<str>I have killed Kolodion's demonic form and finally defeated",
    "<str>Kolodion.",
    "<str>I travelled through the magical pool to find a chamber",
    "<str>containing statues of the gods. I chanted at the statue of my",
    "<str>chosen god and received a cape.",
    "<str>The Chamber Guardian presented me with a staff of my",
    "<str>chosen god.",
    "",
    "<col=ff0000>MINIQUEST COMPLETE!",
    "",
    "<str>I can cast Claws of Guthix outside the Arena.",
    "<str>I can cast Saradomin Strike outside the Arena.",
    "<str>I can cast Flames of Zamorak outside the Arena.",
  ]);
  const { textWidth, JOURNAL_WIDTH } = require("../plugins/minigames/magearena/MageArenaI.MageArena")._test;
  for (let stage = 0; stage <= 8; stage++) {
    arena.setStage(player, stage);
    const lines = arena.buildJournal(player);
    assert.ok(lines.length > 0, `stage ${stage}`);
    for (const line of lines) {
      assert.ok(textWidth(line) <= JOURNAL_WIDTH, `stage ${stage}: "${line}"`);
    }
  }
  arena.setStage(player, 3);
  assert.deepEqual(arena.buildJournal(player).slice(-2), [
    "I have killed Kolodion's human form.",
    "I have killed Kolodion's ogre form.",
  ], "the forms killed so far, not yet struck");
});

// The god-spell charge lines under MINIQUEST COMPLETE!, as live wraps them (RSProx 3344 rev 235
// t163190-163195: 56 Claws of Guthix casts; t169106-169110: Guthix charged, 59 Saradomin Strike casts).
test("Mage Arena I: the completed journal lists each god spell's casts left, struck once charged", () => {
  const arena = QuestRuntime.questNamed("Mage Arena I");
  const player = makePlayer({ casts: [0, 56, 0] });
  arena.setStage(player, 8);
  assert.deepEqual(arena.buildJournal(player).slice(15), [
    "",
    "<col=000080>If I cast <col=800000>Claws of Guthix<col=000080> in the Mage Arena <col=800000>44 more times<col=000080>, I will",
    "<col=000080>be able to use it elsewhere.",
    "<col=000080>If I cast <col=800000>Saradomin Strike<col=000080> in the Mage Arena <col=800000>100 more times<col=000080>, I",
    "<col=000080>will be able to use it elsewhere.",
    "<col=000080>If I cast <col=800000>Flames of Zamorak<col=000080> in the Mage Arena <col=800000>100 more",
    "<col=800000>times<col=000080>, I will be able to use it elsewhere.",
  ]);
  Spells.GODS.forEach((god, i) => player.setAttribute(god.counter, [59, 100, 0][i]));
  assert.deepEqual(arena.buildJournal(player).slice(15), [
    "",
    "<str>I can cast Claws of Guthix outside the Arena.",
    "<col=000080>If I cast <col=800000>Saradomin Strike<col=000080> in the Mage Arena <col=800000>41 more times<col=000080>, I",
    "<col=000080>will be able to use it elsewhere.",
    "<col=000080>If I cast <col=800000>Flames of Zamorak<col=000080> in the Mage Arena <col=800000>100 more",
    "<col=800000>times<col=000080>, I will be able to use it elsewhere.",
  ]);
  arena.setStage(player, 7);
  assert.ok(!arena.buildJournal(player).some((line) => line.includes("Mage Arena <col")), "only once complete");
});

// The text sent opens on one navy tag, as RSProx 3344 rev 235 t163190 qj17-qj20 (PR #5487 review).
test("Mage Arena I: the sent charge lines carry one navy tag, not two", () => {
  const arena = QuestRuntime.questNamed("Mage Arena I");
  const player = makePlayer({ casts: [0, 56, 0] });
  arena.setStage(player, 8);
  const sent = QuestRuntime.journalWidgets(arena, player)[1].staticChildren.map((child) => child.text).slice(16, 20);
  assert.deepEqual(sent, [
    "<col=000080>If I cast <col=800000>Claws of Guthix<col=000080> in the Mage Arena <col=800000>44 more times<col=000080>, I will",
    "<col=000080>be able to use it elsewhere.",
    "<col=000080>If I cast <col=800000>Saradomin Strike<col=000080> in the Mage Arena <col=800000>100 more times<col=000080>, I",
    "<col=000080>will be able to use it elsewhere.",
  ]);
  assert.ok(QuestRuntime.journalWidgets(arena, player)[1].staticChildren.every((child) => !child.text.includes("<col=000080><col=000080>")));
});

// Real mounts and player tasks. Every case also cleans up when run against the old plugin.
function visitor(t, stage = 6, inventory = []) {
  const player = makePlayer({ cape: stage >= 7, inventory });
  player.setAttribute(ARENA_STAGE, stage);
  player.setLocation(new core.Location(2500, 4719, 0));
  t.after(() => {
    PluginManager.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    ticks(8);
    for (const item of [...core.World.getItems()]) {
      if (![2412, 2413, 2414].includes(item.getItem().getId())) continue;
      const items = core.World.getItems();
      core.ItemOnGroundManager.deregister(item);
      if (items.includes(item)) items.splice(items.indexOf(item), 1);
    }
    assert.ok(![...core.World.getNpcs()].some(npc => npc?.getOwner() === player));
  });
  return player;
}

const pray = (player, objectId = 2873) => Statues._test.prayAt({ player, objectId });
const drops = () => core.World.getItems().filter(item => [2412, 2413, 2414].includes(item.getItem().getId()));
const mount = player => player.getPacketSender().getSubInterfaceAt((162 << 16) | 568);
function beginTalk(player, npcId = core.NpcIdentifiers.CHAMBER_GUARDIAN) {
  const npc = new core.NPC(npcId, player.getLocation());
  assert.ok(PluginManager.emitNpcInteraction({ player, npc, npcId, clickType: 1, handled: false }));
}

function reply(player, packet, clickedMount = mount(player)) {
  const input = { player, packet, clickedMount, handled: false };
  PluginManager.emitCustomEvent("player:input", input);
  return input.handled;
}

test("Arena ownership: smoke records the choice before delivery and a saved interruption can retry", t => {
  const player = visitor(t);
  const sender = player.getPacketSender();
  const effects = [];
  sender.sendGraphic = graphic => effects.push(graphic.getId());
  sender.sendSoundEffect = sound => effects.push(sound);
  pray(player);
  ticks(1);
  assert.equal(player.getAttribute(ARENA_STAGE), 6);
  ticks(1);
  assert.equal(sender.getVarp(267), 7);
  assert.deepEqual(effects, [188, 1930]);
  assert.ok(!player.getAttribute(Statues.CAPE_RECEIVED_ATTRIBUTE));
  assert.equal(drops().length, 0);
  PluginManager.emitPlayerLogout({ player, username: player.getUsername() });
  const restored = visitor(t);
  PlayerSave.fromPlayer(player).applyToPlayer(restored);
  ticks(1);
  assert.equal(drops().length, 0);
  pray(restored);
  ticks(3);
  assert.deepEqual(drops().map(item => item.getItem().getId()), [2412]);
  assert.equal(restored.getAttribute(Statues.CAPE_RECEIVED_ATTRIBUTE), true);
});

test("Arena ownership: a second statue during a chant changes nothing", t => {
  const player = visitor(t);
  pray(player);
  pray(player, 2875);
  ticks(3);
  assert.deepEqual(drops().map(item => item.getItem().getId()), [2412]);
});

for (const [reason, interrupt] of [
  ["teleport", p => p.moveTo(p.getLocation().clone())],
  ["forced move", p => { p.getForceMovement = () => ({}); }],
  ["death", p => { p.isDyingReturn = () => true; }],
  ["leaving", p => { p.isLeavingWorld = () => true; }],
]) {
  test("Arena ownership: " + reason + " interrupts both the drop and the staff handoff", t => {
    const player = visitor(t);
    const other = visitor(t, 7, [Items.GUTHIX_CAPE]);
    pray(player);
    beginTalk(other);
    const manager = other.getDialogueManager();
    for (let i = 0; i < 3; i++) manager.advance();
    ticks(2);
    interrupt(player);
    interrupt(other);
    if (manager.isActive()) manager.advance();
    ticks(1);
    assert.equal(drops().length, 0);
    assert.equal(other.getInventory().getAmount(Items.GUTHIX_STAFF), 0);
    assert.equal(other.getAttribute(ARENA_STAGE), 7);
    assert.equal(player.getPacketSender().getVarbit(12393), 0);
  });
}

test("Arena ownership: a step away ends the staff handoff", t => {
  const player = visitor(t, 7, [Items.GUTHIX_CAPE]);
  beginTalk(player);
  const manager = player.getDialogueManager();
  for (let i = 0; i < 3; i++) manager.advance();
  player.setLocation(new core.Location(2501, 4719, 0));
  if (manager.isActive()) manager.advance();
  ticks(1);
  assert.equal(player.getInventory().getAmount(Items.GUTHIX_STAFF), 0);
  assert.equal(player.getAttribute(ARENA_STAGE), 7);
});

test("Arena ownership: another message and its newer busy write survive the chant until the cape lands", t => {
  const player = visitor(t);
  pray(player);
  ticks(1);
  core.StatementDialogue.send(player, "Replacement");
  const replacement = mount(player);
  player.getPacketSender().sendVarbit(12393, 1);
  ticks(1);
  assert.ok(mount(player) === replacement);
  ticks(1);
  assert.equal(player.getPacketSender().getVarbit(12393), 1);
  assert.equal(drops().length, 1);
});

test("Arena ownership: the repeat menu is single use, bounded by current space and replaceable", t => {
  const player = visitor(t, 7);
  pray(player);
  ticks(3);
  const old = player.getCreationMenu();
  pray(player, 2875);
  ticks(3);
  const menu = player.getCreationMenu();
  old.execute(2412, 2);
  assert.equal(player.getInventory().getAmount(2412), 0);
  for (let i = 0; i < 27; i++) player.getInventory().adds(Items.BONES, 1);
  const packet = { type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 5 };
  assert.equal(reply(player, packet), false);
  player.getPacketSender().closeCreationMenu();
  menu.execute(2413, 5);
  player.getInventory().deleteNumber(Items.BONES, 2);
  menu.execute(2413, 5);
  assert.equal(player.getInventory().getAmount(2413), 1);
});

test("Arena ownership: swapping the offered cape requires a fresh guardian conversation", t => {
  const player = visitor(t, 7, [Items.GUTHIX_CAPE]);
  beginTalk(player);
  const inventory = player.getInventory();
  inventory.deleteNumber(Items.GUTHIX_CAPE, 1);
  inventory.adds(Items.ZAMORAK_CAPE, 1);
  play(player);
  assert.equal(player.getAttribute(ARENA_STAGE), 7);
  assert.equal(inventory.getAmount(Items.ZAMORAK_STAFF), 0);
  beginTalk(player);
  for (let i = 1; i < 28; i++) inventory.adds(Items.BONES, 1);
  play(player);
  assert.equal(player.getAttribute(ARENA_STAGE), 7);
  inventory.deleteNumber(Items.BONES, 1);
  beginTalk(player);
  play(player);
  assert.equal(inventory.getAmount(Items.ZAMORAK_STAFF), 1);
});

for (const id of [KOLODION, core.NpcIdentifiers.CHAMBER_GUARDIAN]) {
  test("Arena ownership: queued lines and split widget ids across Play at npc " + id, t => {
    const player = visitor(t, id === KOLODION ? 0 : 7, [Items.SARADOMIN_CAPE]);
    beginTalk(player, id);
    const old = mount(player);
    const sender = player.getPacketSender();
    sender.forgetClosedSubInterfaces();
    player.getDialogueManager().refreshCurrent();
    PluginManager.emitCustomEvent("gameframe:ready", { player });
    const now = mount(player);
    assert.ok(now !== old);
    const widgetId = (now.groupId << 16) | 5;
    assert.equal(reply(player, { type: "dialogue_continue", widgetId }, old), true);
    assert.equal(reply(player, { type: "dialogue_continue", widgetId }), false);
    assert.equal(reply(player, { type: "dialogue_continue", widgetId: now.groupId << 16 }), false);
    for (const [groupId, packed] of [[now.groupId, 231], [231, now.groupId]]) {
      assert.equal(reply(player, { type: "widget_action", groupId, widgetId: packed << 16 }), true);
    }
    player.getDialogueManager().advance();
    assert.equal(mount(player).groupId, 231);
    if (id === KOLODION) {
      player.getDialogueManager().advance();
      assert.equal(mount(player).groupId, 219);
      for (const type of ["dialogue_continue", "widget_action"]) {
        const option = { type, groupId: 219, widgetId: (219 << 16) | 1 };
        assert.equal(reply(player, option, old), true);
        assert.equal(reply(player, option), false);
      }
    }
  });
}

for (const [objectId, x, y, to] of [[2878, 2541, 4719, [2509, 4689]], [2879, 2508, 4686, [2542, 4718]]]) {
  test("Arena ownership: busy from pool message through jump, splash and landing " + objectId, t => {
    const player = visitor(t);
    player.setLocation(new core.Location(x, y - 1, 0));
    const sender = player.getPacketSender();
    const effects = [];
    player.performAnimation = animation => effects.push(animation.getId());
    player.performGraphic = graphic => effects.push(graphic.getId());
    sender.sendSoundEffect = sound => effects.push(sound);
    MageArena._test.levers.stepIntoPool({ player, objectId, location: { x, y } });
    ticks(1);
    assert.equal(sender.getVarbit(12393), 1);
    const writes = sender.getBusyWrites();
    player.getDialogueManager().advance();
    ticks(1);
    assert.deepEqual(effects, [741]);
    ticks(2);
    assert.deepEqual(effects, [741, 68, 804, 1658]);
    ticks(1);
    assert.equal(sender.getBusyWrites(), writes);
    ticks(1);
    assert.ok(player.getLocation().equals(new core.Location(...to, 0)));
    assert.equal(sender.getVarbit(12393), 0);
  });
}

test("Arena ownership: no spawn after an exit before zone reconciliation", t => {
  const player = visitor(t, 1);
  player.setLocation(new core.Location(3105, 3934, 0));
  PluginManager.updatePlayerZones(player);
  ticks(4);
  player.setLocation(new core.Location(3105, 3951, 0));
  ticks(3);
  assert.ok(![...core.World.getNpcs()].some(npc => npc?.getOwner() === player));
});

test("Arena ownership: a won duel holds busy for the return cast and settles on shutdown", t => {
  const player = visitor(t, 5);
  player.setLocation(new core.Location(3105, 3934, 0));
  PluginManager.updatePlayerZones(player);
  ticks(7);
  const demon = [...core.World.getNpcs()].find(npc => npc?.getOwner() === player);
  demon.setHitpoints(0);
  ticks(3);
  assert.equal(player.getPacketSender().getVarbit(12393), 1);
  PluginManager.emitServerShutdown({ timestamp: Date.now() });
  assert.ok(player.getLocation().equals(new core.Location(2541, 4717, 0)));
  assert.ok(![...core.World.getNpcs()].includes(demon));
  ticks(1);
  assert.equal(player.getPacketSender().getVarbit(12393), 0);
  ticks(4);
  assert.equal(player.getDialogueManager().isActive(), false);
});

test("Arena ownership: replacing a jump with a forced move keeps the new move", t => {
  const player = visitor(t);
  MageArena._test.levers.stepIntoPool({ player, objectId: 2878, location: { x: 2541, y: 4719 } });
  player.getDialogueManager().advance();
  ticks(1);
  const other = {};
  player.setForceMovement(other);
  ticks(5);
  assert.ok(player.getForceMovement() === other);
  assert.equal(player.getPacketSender().getVarbit(12393), 0);
  player.setForceMovement(null);
});

function queuedClient(player) {
  const { ClientConnection } = require("../dist/net/NetworkBuilder");
  const client = new ClientConnection({
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  });
  client.player = player;
  return client;
}

// Live, rsprox.com cb49e38e67da4cf9895ab29063b09a3d t716, t718 and t1501: two Continues in one tick pass two lines of an NPC.
// On an NPC's line before a player's, a menu or an item box the second one does nothing (t1857, t2061).
for (const clicks of [2, 3]) test(`Arena ownership: ${clicks} Continues in one tick pass the lines of one speaker`, async t => {
  const player = visitor(t);
  const client = queuedClient(player);
  beginTalk(player);
  const seen = [];
  for (let i = 0; i < 9 && mount(player); i++) {
    const { groupId } = mount(player);
    seen.push([groupId, player.getDialogueManager().getCurrent().text.slice(0, 12)]);
    await client.dispatch(Array.from({ length: clicks }, () => ({ type: "dialogue_continue", widgetId: (groupId << 16) | 5, childIndex: -1 })));
    client.processTurnPackets();
    ticks(1);
  }
  assert.deepEqual(seen, [[217, "Hello my fri"], [231, "Sssshhh... t"], [217, "Erm... ok!"], [231, "Go chant at "]]);
});

const lines = [
  [217, 5, 0, () => new core.PlayerDialogue(0, "Another player line")],
  [231, 5, 1, () => new core.NpcDialogue(0, KOLODION, "Another NPC line")],
  [193, 0, 4, () => new core.ItemStatementDialogue(0, 2415, "Another item")],
  [229, 4, 0, () => new core.StatementDialogue(0, "Another message")],
];

for (const [groupId, childId, advances, replacement] of lines) {
  for (const type of ["dialogue_continue", "widget_action"]) {
    test("Arena ownership: retired " + groupId + " cannot close its replacement via " + type, async t => {
      for (const delay of [0, 1]) {
        const player = visitor(t, 7, [Items.GUTHIX_CAPE]);
        const client = queuedClient(player);
        const manager = player.getDialogueManager();
        if (groupId === 229) pray(player);
        else beginTalk(player);
        for (let i = 0; i < advances; i++) manager.advance();
        assert.equal(mount(player).groupId, groupId);
        const widgetId = (groupId << 16) | childId;
        const packet = type === "dialogue_continue" ? { type, widgetId, childIndex: 1 }
          : { type, widgetId, groupId, childId, buttonNum: 1, slot: 1 };
        await client.dispatch([packet]);
        manager.startDialogues(new core.DialogueChainBuilder().add(replacement()));
        const fresh = mount(player);
        assert.equal(fresh.groupId, groupId);
        ticks(delay);
        client.processTurnPackets();
        assert.ok(mount(player) === fresh);
        await client.dispatch([{ ...packet }]);
        client.processTurnPackets();
        assert.ok(mount(player) !== fresh);
      }
    });
  }
}

test("Arena ownership: only a fresh quantity resume executes a replacement menu", async t => {
  for (const delay of [0, 1]) {
    const player = visitor(t, 7);
    const client = queuedClient(player);
    pray(player);
    ticks(3);
    const packet = { type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 2 };
    const old = mount(player);
    await client.dispatch([packet]);
    const calls = [];
    const menu = new core.CreationMenu("Replacement", [2414], { execute: (...args) => calls.push(args) },
      { mode: 23, maxAmount: 5, lastAmount: 1 });
    player.getPacketSender().sendCreationMenu(menu);
    ticks(delay);
    client.processTurnPackets();
    assert.equal(calls.length, 0);
    assert.ok(player.getCreationMenu() === menu);
    assert.equal(reply(player, { type: "widget_action", groupId: 270, childId: 15 }, old), true);
    await client.dispatch([{ ...packet }]);
    client.processTurnPackets();
    assert.equal(calls.length, 1);
    assert.equal(calls[0][1], 2);
    assert.ok(!player.getCreationMenu());
  }
});

for (const [reason, interrupt] of [
  ["stopped force", player => {
    const move = new core.ForceMovement(player.getLocation().clone(), new core.Location(1, 0, 0), 0, 30, 0, -1);
    new core.ForceMovementTask(player, 4, move).stop();
    assert.ok(!player.getForceMovement());
  }],
  ["another trip", player => require("../plugins/skills/agility/ObstacleRunner.Agility").run({ player }, [{ wait: 4 }])],
]) {
  // A trip of its own only takes over another trip. An item that plays one (a bullroarer) ends no prayer or talk.
  if (reason !== "another trip") test("Arena ownership: " + reason + " before cape delivery", t => {
    const player = visitor(t);
    pray(player);
    ticks(2);
    interrupt(player);
    ticks(1);
    assert.equal(drops().length, 0);
    assert.ok(!player.getAttribute(Statues.CAPE_RECEIVED_ATTRIBUTE));
  });

  if (reason !== "another trip") test("Arena ownership: " + reason + " before staff handoff survives Play", t => {
    const player = visitor(t, 7, [Items.GUTHIX_CAPE]);
    beginTalk(player);
    const manager = player.getDialogueManager();
    for (let i = 0; i < 3; i++) manager.advance();
    interrupt(player);
    player.getPacketSender().forgetClosedSubInterfaces();
    manager.refreshCurrent();
    PluginManager.emitCustomEvent("gameframe:ready", { player });
    manager.advance();
    assert.equal(player.getAttribute(ARENA_STAGE), 7);
    assert.equal(player.getInventory().getAmount(Items.GUTHIX_STAFF), 0);
  });

  test("Arena ownership: " + reason + " replaces the pool jump", t => {
    const player = visitor(t);
    player.setLocation(new core.Location(2541, 4718, 0));
    MageArena._test.levers.stepIntoPool({ player, objectId: 2878, location: { x: 2541, y: 4719 } });
    player.getDialogueManager().advance();
    ticks(1);
    const other = interrupt(player);
    ticks(1);
    assert.equal(player.getPacketSender().getVarbit(12393), 0);
    if (other) assert.ok(player.getMovementQueue().isMovementBlocked());
    ticks(5);
    assert.ok(player.getLocation().equals(new core.Location(2541, 4718, 0)));
    assert.ok(!player.getForceMovement());
  });
}

for (const [reason, interrupt] of [
  ["bank", player => player.getPacketSender().sendInterface(12)],
  ["same-tile move", player => player.moveTo(player.getLocation().clone())],
]) {
  for (const [phase, delay] of [["before smoke", 0], ["before spawn", 4], ["before engagement", 6]]) {
    test("Arena ownership: " + reason + " " + phase + " leaves the fight to go on", t => {
      const player = visitor(t, 1);
      player.setLocation(new core.Location(3105, 3934, 0));
      PluginManager.updatePlayerZones(player);
      ticks(delay);
      interrupt(player);
      ticks(8);
      const opponents = [...core.World.getNpcs()].filter(npc => npc?.getOwner() === player);
      assert.deepEqual(opponents.map(npc => npc.getId()), [1605]);
      assert.ok(opponents[0].getCombat().getTarget() === player);
      if (reason === "bank") assert.equal(player.getInterfaceId(), 12);
    });
  }
  for (const delay of [0, 3, 4]) {
    test("Arena ownership: " + reason + " at +" + delay + " settles a win without resuming the cast", t => {
      const player = visitor(t, 5);
      player.setLocation(new core.Location(3105, 3934, 0));
      PluginManager.updatePlayerZones(player);
      ticks(7);
      const demon = [...core.World.getNpcs()].find(npc => npc?.getOwner() === player);
      demon.setHitpoints(0);
      ticks(delay);
      interrupt(player);
      ticks(8);
      PluginManager.updatePlayerZones(player);
      assert.equal(player.getAttribute(ARENA_STAGE), 6);
      assert.ok(player.getLocation().equals(new core.Location(2541, 4717, 0)));
      assert.ok(![...core.World.getNpcs()].includes(demon));
      assert.equal(player.getPacketSender().getVarbit(12393), 0);
      assert.equal(player.getDialogueManager().isActive(), false);
      if (reason === "bank") assert.equal(player.getInterfaceId(), 12);
    });
  }
}

test("Arena ownership: split widget fields agree on both lines and quantities", t => {
  const player = visitor(t, 7, [Items.GUTHIX_CAPE]);
  for (const [groupId, childId] of [[217, 5], [270, 15]]) {
    if (groupId === 217) beginTalk(player);
    else { pray(player); ticks(3); }
    const action = { type: "widget_action", groupId, childId, buttonNum: 1, slot: 1 };
    const widgetId = (groupId << 16) | childId;
    assert.equal(reply(player, action), false);
    assert.equal(reply(player, { type: "dialogue_continue", widgetId }), false);
    assert.equal(reply(player, { ...action, childId: 99, widgetId }), true);
    assert.equal(reply(player, { ...action, widgetId: (groupId << 16) | 99 }), true);
    assert.equal(reply(player, { ...action, groupId: 239, widgetId }), true);
    assert.equal(reply(player, { ...action, widgetId: (239 << 16) | childId }), true);
    for (const [tab, child] of [[239, 15], [161, 62]]) {
      assert.equal(reply(player, { ...action, groupId: tab, childId: child, widgetId: (tab << 16) | child }), false);
    }
  }
});

test("Arena ownership: a later trip keeps its movement lock and destination after a win", t => {
  const player = visitor(t, 5);
  player.setLocation(new core.Location(3105, 3934, 0));
  PluginManager.updatePlayerZones(player);
  ticks(7);
  const demon = [...core.World.getNpcs()].find(npc => npc?.getOwner() === player);
  demon.setHitpoints(0);
  ticks(3);
  const runner = require("../plugins/skills/agility/ObstacleRunner.Agility");
  runner.run({ player }, [{ wait: 4 }, { tele: [3105, 3951, 0] }]);
  ticks(1);
  assert.ok(player.getMovementQueue().isMovementBlocked());
  assert.equal(player.getPacketSender().getVarbit(12393), 0);
  ticks(6);
  assert.ok(player.getLocation().equals(new core.Location(3105, 3951, 0)));
  assert.ok(![...core.World.getNpcs()].includes(demon));
  assert.equal(player.getAttribute(ARENA_STAGE), 6);
  assert.equal(player.getDialogueManager().isActive(), false);
});

for (const type of ["widget_action", "dialogue_continue"]) {
  for (const replaced of [false, true]) {
    test("Arena ownership: conflicting 219 fields on a " + (replaced ? "replaced" : "live") + " line via " + type, async t => {
      for (const route of [217, 219]) {
        const player = visitor(t, 7, [Items.GUTHIX_CAPE]);
        beginTalk(player);
        const client = queuedClient(player);
        const other = route === 217 ? 219 : 217;
        const groupId = type === "widget_action" ? route : other;
        const packed = type === "widget_action" ? other : route;
        const packet = { type, groupId, childId: 5, widgetId: (packed << 16) | 5, buttonNum: 1, childIndex: 1, slot: 1 };
        const clicked = mount(player);
        assert.equal(clicked.groupId, 217);
        await client.dispatch([packet]);
        if (replaced) {
          player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.PlayerDialogue(0, "Replacement")));
        }
        const shown = mount(player);
        assert.equal(shown.groupId, 217);
        assert.equal(shown !== clicked, replaced);
        client.processTurnPackets();
        assert.ok(mount(player) === shown, "route " + route + " must leave the line intact");
        assert.equal(reply(player, packet, clicked), replaced || route === 217);
      }
    });
  }
}
