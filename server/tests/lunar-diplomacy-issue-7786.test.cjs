// tsps#7786's items outside the dream and the ship's stairs (tests/lunar-dream-challenges and lunar-ship-stairs-distance
// have those): the parrot's head, the sigil's facing, the worn Seal of Passage, the town scene's tile, the mine's ladder,
// the emerald lantern's lens and Jack's bank booth. Real engine: every plugin loaded, a real Player.
// Run after `yarn build`: node --test tests/lunar-diplomacy-issue-7786.test.cjs
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const SEAL = 9083;
const ONEIROMANCER = 3835;
const STAGE_SYMBOLS = 110;
const STAGE_LUNAR_ISLE = 125;
const STAGE_TOWN = 130;
let core, lunar, dream;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  for (const [x, y] of [[2100, 3920], [2112, 3915], [2224, 3790], [2330, 10352], [2142, 3944]]) core.RegionManager.loadMapFiles(x, y);
  const quests = require("../plugins/quests/QuestRuntime").getRegisteredQuests();
  lunar = quests.find((quest) => quest.key === "lunar_diplomacy");
  dream = quests.find((quest) => quest.key === "dream_mentor");
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, [x, y, z = 0], { stage = 0 } = {}) {
  const channel = { kind: "test", binaryTransport: true, remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const p = new Player(session, new core.Location(x, y, z));
  session.setPlayer(p);
  const name = `jota${next++}`;
  p.setUsername(name).setLongUsername(core.Misc.stringToLongBigInt(name));
  p.setAttribute("bot-skip-persistence", true);
  t.mock.method(p, "onAdd", () => {}); t.mock.method(p, "onRemove", () => {});
  const messages = [];
  t.mock.method(p, "sendMessage", (message) => { messages.push(message); return p; });
  assert.equal(core.World.getPlayers().add(p), true);
  p.setNeedsPlacement(false);
  lunar.setStage(p, stage);
  t.after(() => {
    core.TaskManager.cancelTasks(p); core.TaskManager.cancelTasks(p.getIndex());
    core.World.getPlayers().remove(p);
  });
  const turn = (ticks = 1) => { for (let i = 0; i < ticks; i++) core.World.process(); };
  const at = () => [p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()];
  const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
  const click = (id, ox, oy, option) => new ObjectActionPacketListener().executeAction(p, id, ox, oy, 0, option);
  return { p, messages, turn, at, click };
}

test("item 1: the parrot's lines carry its own head", (t) => {
  const { p } = actor(t, [2224, 3796, 2], { stage: 30 });
  const line = { player: p, npcId: 3857, step: { type: "line", speaker: "Parrot", text: "Danger! Danger!" }, text: "Danger! Danger!", pages: [] };
  PM.emitCustomEvent("npc-dialogue:line", line);
  assert.equal(line.speakerId, 3853);
});

test("the captain's parrot is drawn with its own head and animation, 7, as recorded (rsprox 243/975238)", (t) => {
  const { p } = actor(t, [2224, 3796, 2], { stage: 30 });
  const sender = p.getPacketSender();
  const heads = [];
  const sendHead = sender.sendNpcHeadOnInterface.bind(sender);
  t.mock.method(sender, "sendNpcHeadOnInterface", (id, uid) => { heads.push({ id }); return sendHead(id, uid); });
  const sendAnimation = sender.sendInterfaceAnimation.bind(sender);
  t.mock.method(sender, "sendInterfaceAnimation", (uid, animation) => {
    if (uid === (231 << 16 | 2) && heads.length) heads.at(-1).animation = animation;
    return sendAnimation(uid, animation);
  });
  const captain = new core.NPC(core.NpcIdentifiers.CAPTAIN_BENTLEY, new core.Location(2224, 3797, 2));
  captain.setRegistered(true);
  PM.emitNpcInteraction({ player: p, npc: captain, npcId: captain.getId(), clickType: 1, handled: false });
  const dialogues = p.getDialogueManager();
  for (let i = 0; i < 12 && dialogues.isActive() && !core.MultiChatboxPrompt.getPending(p); i++) dialogues.advance();
  assert.deepEqual(heads.filter(({ id }) => id === 3853).map(({ animation }) => animation), [7, 7]);
});

test("item 6: the wallchart's sigil is faced on its wall, north of the tile the player stands on", (t) => {
  const { p, turn } = actor(t, [2222, 3790, 2], { stage: STAGE_SYMBOLS });
  const object = { getId: () => 17017, getLocation: () => new core.Location(2222, 3790, 2), getDefinition: () => null };
  PM.emitItemOnObject({ player: p, itemId: 9065, objectId: 17017, object, location: object.getLocation() });
  const faced = p.getPositionToFace();
  assert.deepEqual([faced?.getX(), faced?.getY()], [2222, 3791]);
  turn(8);
});

test("item 8: the town scene is played from 2111,3915 whichever edge the player came in by", (t) => {
  const { p, turn, at } = actor(t, [2112, 3912], { stage: STAGE_LUNAR_ISLE });
  p.moveTo(new core.Location(2112, 3913, 0));
  turn(8);
  assert.deepEqual(at(), [2111, 3915, 0]);
  turn(62);
  assert.equal(lunar.getStage(p), STAGE_TOWN);
  assert.deepEqual(at(), [2111, 3915, 0]);
});

test("item 9: a worn Seal of Passage is one the Oneiromancer recognises", (t) => {
  const { p, messages } = actor(t, [2150, 3866], { stage: STAGE_TOWN });
  const select = () => PM.emitNpcDialogueVariant({ player: p, npcId: ONEIROMANCER, pages: [] });
  select();
  assert.equal(lunar.getStage(p), STAGE_TOWN, "no seal, no ceremony");
  assert.ok(messages.some((line) => line.startsWith("You need your Seal of Passage")));
  p.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(SEAL, 1));
  select();
  assert.ok(lunar.getStage(p) > STAGE_TOWN, "the ceremony begins with the seal worn");
});

test("item 10: the mine's ladder leads back up to the island", (t) => {
  const { turn, at, click } = actor(t, [2330, 10352, 2], { stage: STAGE_TOWN });
  click(14995, 2330, 10353, "Climb-up");
  turn(6);
  assert.deepEqual(at(), [2141, 3944, 0]);
});

test("item 4: an unlit emerald lantern takes a lantern lens or a sapphire and gives the emerald lens back", (t) => {
  const I = core.ItemIdentifiers;
  const { p } = actor(t, [2224, 3796, 2]);
  p.getSkillManager().setMaxLevels(core.Skill.CRAFTING, 99, false).setCurrentLevel(core.Skill.CRAFTING, 99, false);
  for (const [from, insert, to, back] of [
    [I.EMERALD_LANTERN, I.LANTERN_LENS, I.BULLSEYE_LANTERN, I.EMERALD_LENS],
    [I.EMERALD_LANTERN_3, I.LANTERN_LENS, I.BULLSEYE_LANTERN_EMPTY_, I.EMERALD_LENS],
    [I.EMERALD_LANTERN, I.SAPPHIRE, I.SAPPHIRE_LANTERN_2, I.EMERALD_LENS],
    [I.SAPPHIRE_LANTERN_2, I.EMERALD_LENS, I.EMERALD_LANTERN, I.SAPPHIRE],
  ]) {
    const inventory = p.getInventory();
    inventory.resetItems();
    inventory.adds(from, 1); inventory.adds(insert, 1);
    const [lantern, lens] = inventory.getItems();
    PM.emitItemOnItem({ player: p, usedItem: lens, usedWithItem: lantern, usedItemId: insert, usedWithItemId: from, usedSlot: 1, usedWithSlot: 0 });
    assert.deepEqual([from, insert, to, back].map((id) => inventory.getAmount(id)), [0, 0, 1, 1], `${insert} on ${from}`);
  }
});

test("item 17: Jack's booth has nobody at it until Dream Mentor brings him; the next booth banks", (t) => {
  const { p, messages, turn, click } = actor(t, [2099, 3919], { stage: STAGE_TOWN });
  const closed = "There doesn't seem to be anyone working at this booth.";
  for (const option of ["Bank", "Collect"]) {
    click(16700, 2099, 3920, option);
    turn(3);
  }
  assert.deepEqual(messages.filter((line) => line === closed).length, 2);
  assert.equal(core.Bank.isOpen(p), false);
  const { COINS } = core.ItemIdentifiers;
  p.getInventory().adds(COINS, 5000);
  const object = core.MapObjects.mapObjects.get(core.MapObjects.getHash(2099, 3920, 0)).find((loc) => loc.getId() === 16700);
  PM.emitItemOnObject({ player: p, item: p.getInventory().getItems()[0], itemId: COINS, itemSlot: 0, objectId: 16700, object, location: object.getLocation() });
  assert.equal(messages.filter((line) => line === closed).length, 3, "coins used on it");
  assert.equal(p.getDialogueManager().getCurrent() ?? null, null, "no offer to exchange them");
  click(16700, 2098, 3920, "Bank");
  turn(4);
  assert.equal(core.Bank.isOpen(p), true);
  p.getPacketSender().sendInterfaceRemoval();
  dream.setStage(p, dream.completionValue);
  click(16700, 2099, 3920, "Bank");
  turn(4);
  assert.equal(core.Bank.isOpen(p), true);
  assert.equal(messages.filter((line) => line === closed).length, 3);
});
