// Run after `yarn build`: node --test tests/bones-restore-and-offering.test.cjs
// Bones that gave back no Prayer in the Catacombs of Kourend or with a dragonbone necklace, bones whose own Wiki page
// gives other experience, and bones Sinister Offering left out (docs/prayer-bones.md). A whole world: every plugin
// loaded, a real Player, the native client packets and World.process ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("./helpers/isolated-plugin-runtime.cjs")("bones-restore-and-offering");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");

const HOME = [3222, 3218, 0], CATACOMBS = [1666, 10050, 0], CHAOS_TEMPLE_CHURCH = [2950, 3820, 0];
const INVENTORY_WIDGET = 149 << 16;
/** Each bone's item, its burying experience, and the Prayer it gives back. */
const BONES = [
  ["LONG_BONE", 15, 2], ["CURVED_BONE", 15.1, 2], // 2 is on the long bone's page; the curved bone's is ours
  ["BURNT_JOGRE_BONES", 16, 1], ["MONKEY_BONES", 5, 1],
  ["SMALL_NINJA_MONKEY_BONES", 16, 2], ["MEDIUM_NINJA_MONKEY_BONES", 18, 1],
  ["GORILLA_BONES", 18, 1], ["BEARDED_GORILLA_BONES", 20, 1],
  ["SMALL_ZOMBIE_MONKEY_BONES", 5, 1], ["LARGE_ZOMBIE_MONKEY_BONES", 5, 1],
  ["BONES_5", 3, 1], // Ape Atoll's skeletons
];
const NOTHING = "You do not have any suitable remains in your inventory.";
const SPECIAL = "You could find something better to do with your special bone.";
const YES = 1, YES_ALWAYS = 3;

let core, I;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, { at = HOME, items = [], prayer = 10 } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername(`bones${actor.count = (actor.count ?? 0) + 1}`);
  p.setAttribute("bot-skip-persistence", true);
  core.RegionManager.loadMapFiles(at[0], at[1]);
  p.setLocation(new core.Location(...at));
  assert.ok(core.World.getPlayers().add(p), "in the world");
  p.needsPlacement = false;
  p.setRegistered(true);
  const messages = [];
  const sender = p.getPacketSender();
  for (const name of ["sendMessage", "sendTypedMessage"]) {
    const real = sender[name].bind(sender);
    sender[name] = (...args) => { messages.push(args.at(-1)); return real(...args); };
  }
  PM.emitPlayerLogin({ player: p, username: p.getUsername() });
  for (const skill of [core.Skill.MAGIC, core.Skill.PRAYER]) p.getSkillManager().setLevel(skill, 99);
  p.getSkillManager().setCurrentLevel(core.Skill.PRAYER, prayer, false);
  const quest = require("../plugins/quests/QuestRuntime").getRegisteredQuests().find(({ key }) => key === "a_kingdom_divided");
  quest.setStage(p, quest.completionValue); // the offering spells ask for it
  messages.length = 0;
  items.forEach(([id, amount = 1], slot) => p.getInventory().setItem(slot, new core.Item(id, amount)));
  const connection = new ClientConnection(channel);
  connection.player = p;
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    core.TaskManager.cancelTasks(p.getIndex());
    core.World.getPlayers().remove(p);
    p.setRegistered(false);
  });
  const send = async (packet, ticks = 3, now = false) => {
    await connection.dispatch([packet].flat(), now);
    for (let i = 0; i < ticks; i++) {
      connection.processTurnPackets();
      core.World.process();
      p.needsPlacement = false;
    }
  };
  return {
    p, messages, send,
    amount: (id) => p.getInventory().getAmount(id),
    xp: () => p.getSkillManager().getExperience(core.Skill.PRAYER),
    prayer: () => p.getSkillManager().getCurrentLevel(core.Skill.PRAYER),
    bury: (slot = 0) => {
      const itemId = p.getInventory().getItems()[slot].getId();
      const buttonNum = CacheDefinitions.getItem(itemId).inventoryActions.indexOf("Bury") + 1;
      assert.ok(buttonNum > 0, `${itemId} can be buried`);
      return send({ type: "inventory_action", slot, itemId, widgetId: INVENTORY_WIDGET, option: "Bury", optionIndex: buttonNum });
    },
    /** Bury on a pile that lies on the ground: the question, unless the player has said not to be asked. */
    buryFromGround: (pile) => {
      const itemId = pile.getItem().getId(), at = pile.getPosition();
      const optionIndex = CacheDefinitions.getItem(itemId).groundActions.indexOf("Bury") + 1;
      assert.ok(optionIndex > 0, `${itemId} has Bury`);
      return send({ type: "ground_item_action", itemId, x: at.getX(), y: at.getY(), option: "Bury", optionIndex });
    },
    /** An answer to the chatbox question, as the client's frame for it. */
    answer: (choice) => {
      const frame = Buffer.alloc(7);
      frame[0] = 62;
      frame[1] = choice >>> 8;
      frame[2] = (choice + 128) & 255;
      frame.writeInt32BE(MultiChatboxPrompt.OPTIONS_WIDGET_ID, 3);
      return send(decodeClientPackets(frame), 3, true);
    },
    cast: (name) => {
      p.setSpellbook(core.MagicSpellbook.ARCEUUS);
      const { widgetId, itemId } = CacheDefinitions.getSpellByName(name);
      return send({ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, buttonNum: 1, slot: -1, itemId });
    },
  };
}

test("every bone buried in the Catacombs of Kourend gives back some Prayer, and its own page's experience", async (t) => {
  for (const [name, xp, restore] of BONES) {
    const id = I[name];
    const f = actor(t, { at: CATACOMBS, items: [[id]] });
    const before = f.xp();
    await f.bury();
    assert.equal(f.amount(id), 0, `${name} buried`);
    assert.equal(f.xp() - before, Math.floor(xp), `${name}: experience`);
    assert.equal(f.prayer(), 10 + restore, `${name}: Prayer`);
  }
});

test("with a dragonbone necklace too, but nowhere else without one, and never above the player's level", async (t) => {
  for (const [name, , restore] of BONES) {
    const id = I[name];
    const plain = actor(t, { items: [[id]] });
    await plain.bury();
    assert.deepEqual([plain.amount(id), plain.prayer()], [0, 10], `${name}: no necklace`);
    const worn = actor(t, { items: [[id]] });
    worn.p.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(I.DRAGONBONE_NECKLACE));
    await worn.bury();
    assert.deepEqual([worn.amount(id), worn.prayer()], [0, 10 + restore], `${name}: necklace`);
  }
  const full = actor(t, { at: CATACOMBS, items: [[I.LONG_BONE]], prayer: 98 });
  await full.bury();
  assert.equal(full.prayer(), 99);
});

/** The player's own pile of `id` on a tile. */
function pile(t, f, id, [x, y, z]) {
  const ground = core.ItemOnGroundManager.registerLocation(f.p, new core.Item(id), new core.Location(x, y, z), f.p.getPrivateArea());
  t.after(() => core.ItemOnGroundManager.deregister(ground));
  assert.ok(lies(ground), "it lies there");
  return ground;
}
const lies = (ground) => core.World.getItems().includes(ground) && !ground.isPendingRemoval();

test("bull and giant bones, buried on the ground after a question, give back 3 and 5", async (t) => {
  for (const [id, xp, restore] of [[I.BULL_BONES, 40, 3], [I.GIANT_BONES, 150, 5]]) {
    for (const [at, gained] of [[CATACOMBS, restore], [HOME, 0]]) for (const choice of [YES, YES_ALWAYS]) {
      const f = actor(t, { at });
      const ground = pile(t, f, id, at);
      const before = f.xp();
      await f.buryFromGround(ground);
      assert.ok(MultiChatboxPrompt.getPending(f.p), "asked");
      assert.ok(lies(ground), "it lies there until the answer");
      assert.equal(f.prayer(), 10, "asked first");
      await f.answer(choice);
      assert.equal(lies(ground), false, "buried");
      assert.deepEqual([f.xp() - before, f.prayer()], [xp, 10 + gained], `${id} at ${at}`);
      const next = pile(t, f, id, at);
      await f.buryFromGround(next);
      assert.equal(lies(next), choice === YES, choice === YES ? "asked again" : "not asked again");
    }
  }
});

/** What can happen to a player between the question and the answer; a move ends the question. */
const MEANWHILE = {
  "moved a tile": ({ p }) => { const at = p.getLocation(); p.moveTo(new core.Location(at.getX() + 1, at.getY(), at.getZ())); p.needsPlacement = false; },
  "moved away": ({ p }) => { p.moveTo(new core.Location(...HOME)); p.needsPlacement = false; },
  "at 0 Hitpoints": ({ p }) => p.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 0, false),
};

test("a yes to \"Bury the bones?\" counts only while the player stands, alive, where they were asked, with the bones there", async (t) => {
  for (const id of [I.BULL_BONES, I.GIANT_BONES]) for (const choice of [YES, YES_ALWAYS]) {
    for (const [name, happens] of Object.entries(MEANWHILE)) {
      const f = actor(t, { at: CATACOMBS });
      const ground = pile(t, f, id, CATACOMBS);
      const before = f.xp();
      await f.buryFromGround(ground);
      happens(f);
      assert.equal(!!MultiChatboxPrompt.getPending(f.p), !name.startsWith("moved"), `${name}: still asking`);
      await f.answer(choice);
      assert.deepEqual([lies(ground), f.xp() - before, f.prayer()], [true, 0, 10], `${name}: nothing is buried`);
      assert.equal(MultiChatboxPrompt.getPending(f.p) ?? null, null, `${name}: the question closes`);
      // Nor does that yes count for the next pile.
      f.p.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 10, false);
      const at = f.p.getLocation(), next = pile(t, f, id, [at.getX(), at.getY(), at.getZ()]);
      await f.buryFromGround(next);
      assert.ok(MultiChatboxPrompt.getPending(f.p) && lies(next), `${name}: asked again next time`);
    }
    const gone = actor(t, { at: CATACOMBS });
    const taken = pile(t, gone, id, CATACOMBS);
    await gone.buryFromGround(taken);
    core.ItemOnGroundManager.deregister(taken);
    const before = gone.xp();
    await gone.answer(choice);
    assert.deepEqual([gone.xp() - before, gone.prayer()], [0, 10], "the bones are gone");
  }
});

test("a second question takes the first one's place: only the bones it asks about are buried", async (t) => {
  const f = actor(t, { at: CATACOMBS });
  const [bull, giant] = [I.BULL_BONES, I.GIANT_BONES].map((id) => pile(t, f, id, CATACOMBS));
  await f.buryFromGround(bull);
  await f.buryFromGround(giant);
  await f.answer(YES);
  assert.deepEqual([lies(bull), lies(giant), f.prayer()], [true, false, 15]);
  await f.answer(YES);
  assert.deepEqual([lies(bull), f.prayer()], [true, 15], "a second answer has no question left");
});

test("in the Chaos Temple's church too, a yes buries only while the player stands, alive, where they were asked", async (t) => {
  const inTime = actor(t, { at: CHAOS_TEMPLE_CHURCH, items: [[I.BIG_BONES]] });
  await inTime.bury();
  assert.equal(inTime.amount(I.BIG_BONES), 1, "asked first");
  await inTime.answer(YES);
  assert.equal(inTime.amount(I.BIG_BONES), 0, "buried");
  for (const [name, happens] of Object.entries(MEANWHILE)) {
    const f = actor(t, { at: CHAOS_TEMPLE_CHURCH, items: [[I.BIG_BONES]] });
    const before = f.xp();
    await f.bury();
    happens(f);
    assert.equal(!!MultiChatboxPrompt.getPending(f.p), !name.startsWith("moved"), `${name}: still asking`);
    await f.answer(YES);
    assert.deepEqual([f.amount(I.BIG_BONES), f.xp() - before], [1, 0], `${name}: the bones stay`);
  }
});

test("Sinister Offering takes the bones whose own pages list it, for three times their experience and a point each", async (t) => {
  for (const [name, xp] of [["BURNT_BONES", 4.5], ...BONES.slice(2), ["ALANS_BONES", 3]]) {
    const id = I[name];
    const f = actor(t, { items: [[id], [id], [id], [id], [I.BLOOD_RUNE, 5], [I.WRATH_RUNE, 5]] });
    const before = f.xp();
    await f.cast("Sinister Offering");
    assert.deepEqual([f.amount(id), f.amount(I.BLOOD_RUNE), f.amount(I.WRATH_RUNE)], [1, 4, 4], `${name}: three bones, one cast`);
    assert.equal(f.xp() - before, Math.floor(xp * 9), `${name}: experience`);
    assert.equal(f.prayer(), 13, `${name}: Prayer`);
  }
});

test("long and curved bones can't be offered: they have their own line, and no rune is used", async (t) => {
  for (const [items, line] of [[[I.LONG_BONE], SPECIAL], [[I.CURVED_BONE], SPECIAL], [[], NOTHING]]) {
    const f = actor(t, { items: [[I.BLOOD_RUNE, 5], [I.WRATH_RUNE, 5], ...items.map((id) => [id])] });
    await f.cast("Sinister Offering");
    assert.deepEqual(f.messages, [line]);
    assert.deepEqual([f.amount(I.BLOOD_RUNE), f.amount(I.WRATH_RUNE), ...items.map(f.amount)], [5, 5, ...items.map(() => 1)]);
  }
  const demonic = actor(t, { items: [[I.LONG_BONE]] });
  await demonic.cast("Demonic Offering");
  assert.deepEqual(demonic.messages, [NOTHING], "the line is Sinister Offering's");
});
