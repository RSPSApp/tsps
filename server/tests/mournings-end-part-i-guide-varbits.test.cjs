// Run after `yarn build`: node --test tests/mournings-end-part-i-guide-varbits.test.cjs
//
// Mourning's End Part I tells the client how far each errand is: varp 518 "mourning_quest_bits". The gnome's rack (8794) and
// his world spawn (6287) both transform on varbit 799, and accounts past the quest log in with 799 = 9, 805 = 4, 9155 = 1
// (rsprox 2, 303, 304, 310). Real clicks and items; the quest stage is set directly.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const GNOME = 799, AMMO = 804, ELENA = 805, DYE_CHAT = 9155, STORES = [806, 807, 808];
const RACK = { id: 8794, x: 2035, y: 4629 };
const RECRUIT = 6, FIXED_DEVICE = 7, ELENA_STAGE = 10, TOXIN = 11;
let core, I, next = 8900;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const quest = () => QuestRuntime.getRegisteredQuests().find((q) => q.key === "mournings_end_part_i");
function actor(t, stage, ...items) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("guidebits" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(RACK.x + 1, RACK.y, 0));
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  quest().setStage(p, stage);
  for (const id of items) p.getInventory().adds(id, 1);
  return p;
}
const bit = (p, id) => p.getPacketSender().getVarbit(id) ?? 0;
const rack = (id) => new core.GameObject(id, new core.Location(RACK.x, RACK.y, 0), 10, 0, null);
const useOn = (player, itemId, objectId) => {
  const event = { player, itemId, objectId, object: rack(objectId), location: { ...RACK, z: 0 }, handled: false };
  PM.emitItemOnObject(event);
  return event.handled;
};
const click = (player, clickType) => {
  const object = rack(RACK.id);
  const event = { player, object, objectId: RACK.id, clickType, definition: core.ObjectDefinition.forPlayer(RACK.id, player), location: object.getLocation(), handled: false };
  PM.emitObjectInteraction(event);
  return event.handled;
};

test("the gnome's varbit follows the bargain, the tickling, the errand and his release", (t) => {
  const p = actor(t, RECRUIT, I.FEATHER, I.TOAD_CRUNCHIES, I.BROKEN_DEVICE);
  assert.equal(bit(p, GNOME), 0);
  PM.emitCustomEvent("npc-dialogue:choice", { player: p, npcId: 5309, option: "You talked about toad crunchies and being tickled." });
  assert.equal(bit(p, GNOME), 3, "his weaknesses are known");
  assert.equal(useOn(p, I.FEATHER, 8794), true, "the feather is used on the rack he lies on");
  assert.equal(bit(p, GNOME), 5, "tickled");
  click(p, 1);
  assert.equal(bit(p, GNOME), 5, "not everything yet");
  p.getInventory().adds(I.MAGIC_LOGS, 1);
  p.getInventory().adds(I.LEATHER, 1);
  click(p, 1);
  assert.equal(bit(p, GNOME), 6, "told that it has everything");
  quest().setStage(p, FIXED_DEVICE);
  assert.equal(bit(p, GNOME), 9, "released, the device mended");
  assert.equal(core.ObjectDefinition.forPlayer(RACK.id, p).getName(), "Empty rack");
  assert.equal(bit(p, DYE_CHAT), 0, "nothing said of toads yet");
});

test("the toad's colour, Elena's sieve and each poisoned store are shown", (t) => {
  const p = actor(t, FIXED_DEVICE);
  for (const [colour, value] of [["red", 1], ["green", 2], ["blue", 3], ["yellow", 4], ["", 0]]) {
    p.setAttribute("quest.mournings_end_part_i.loaded", colour);
    PM.emitPlayerLogin({ player: p, username: p.getUsername(), isNewAccount: false });
    assert.equal(bit(p, AMMO), value, colour || "empty");
  }
  assert.equal(bit(p, ELENA), 0);
  quest().setStage(p, ELENA_STAGE);
  assert.deepEqual([bit(p, ELENA), bit(p, DYE_CHAT)], [4, 1]);
  quest().setStage(p, TOXIN);
  p.getInventory().adds(I.TOXIC_POWDER, 1);
  assert.equal(useOn(p, I.TOXIC_POWDER, 37332), true);
  assert.deepEqual(STORES.map((id) => bit(p, id)), [0, 0, 1]);
});
