// node --test tests/forthos-temple-key.test.cjs
// Forthos Dungeon's temple key, through the real transcript, item-on-object, bone altar loop and ground pickup
// (Wiki: Temple key, Olbertus, Stone Relief, Sacred Bone Burner). The Wiki is the only source: no recording exists.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { GameConstants } = require("../dist/game/GameConstants");

let core;
let next = 3100;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  GameConstants.setWorldProfile("league");
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function character(t, at = [1799, 9951, 0]) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`forthos${next}`);
  player.setProfile("league");
  player.setRegistered(true);
  player.setLocation(new core.Location(...at));
  player.needsPlacement = false;
  const connection = new ClientConnection(channel);
  connection.player = player;
  PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: true, profile: "league" });
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  player.setAttribute("league:tutorial-stage", 14);
  player.setAttribute("league:type", 6);
  player.setAttribute("league:areas", [20]);
  player.moveTo(new core.Location(...at));
  player.needsPlacement = false;
  player.getInventory().resetItems();
  player.getPacketSender().sendInterfaceRemoval();
  const messages = [];
  const sendMessage = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => (messages.push(String(text)), sendMessage(text, ...rest));
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  return { player, connection, messages };
}

async function send(f, packet) {
  await f.connection.dispatch([packet]);
  f.connection.processTurnPackets();
  core.TaskManager.process();
}

/** Talks to Olbertus and plays the transcript, picking each menu's option by its text, in order. */
async function talkOlbertus(f, picks) {
  const npc = core.NPC.create(core.CacheDefinitions.getNpcId("hosdun_olbertus_corrupted"), f.player.getLocation().clone());
  PM.emitNpcInteraction({ player: f.player, npc, npcId: npc.getContentId(f.player), action: "Talk-to", clickType: 1, handled: false });
  const options = () => core.MultiChatboxPrompt.getPending(f.player)?.options ?? [];
  const lines = [];
  for (let i = 0; i < 60 && (f.player.getDialogueManager().getCurrent() || options().length); i++) {
    if (options().length) {
      const wanted = picks.shift();
      const index = options().indexOf(wanted);
      assert.ok(index >= 0, `option "${wanted}" in ${JSON.stringify(options())}`);
      await send(f, { type: "dialogue_continue", widgetId: core.OptionDialogue.OPTIONS_WIDGET_ID, childIndex: index + 1 });
      continue;
    }
    const text = f.player.getDialogueManager().getCurrent().getText?.();
    if (text) lines.push(text);
    const group = f.player.getPacketSender().getChatboxGroupId();
    await send(f, { type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : 0), childIndex: -1 });
  }
  return lines;
}

const itemId = (name) => core.CacheDefinitions.getObjId(name);
const COIN = () => itemId("hosdun_temple_coin");

test("Olbertus trades the coin for five dragonstones, once, and gives it again when it is lost", async (t) => {
  const f = character(t);
  const inventory = f.player.getInventory();
  inventory.add(new core.Item(core.ItemIdentifiers.DRAGONSTONE, 4), false);
  await talkOlbertus(f, ["I don't want it, I have something better."]);
  assert.equal(inventory.getAmount(COIN()), 0, "four stones buy nothing");
  assert.equal(inventory.getAmount(core.ItemIdentifiers.DRAGONSTONE), 4);
  inventory.add(new core.Item(core.ItemIdentifiers.DRAGONSTONE, 1), false);
  await talkOlbertus(f, ["I don't want it, I have something better.", "No, don't give him your dragonstones."]);
  assert.equal(inventory.getAmount(COIN()), 0, "declined");
  const played = await talkOlbertus(f, ["I don't want it, I have something better.", "Yes, give him your dragonstones."]);
  console.log("LINES", JSON.stringify(played));
  assert.equal(inventory.getAmount(core.ItemIdentifiers.DRAGONSTONE), 0);
  assert.equal(inventory.getAmount(COIN()), 1);
  inventory.delete(COIN(), 1);
  await talkOlbertus(f, []);
  assert.equal(inventory.getAmount(COIN()), 1, "the lost coin comes back");
  await talkOlbertus(f, []);
  assert.equal(inventory.getAmount(COIN()), 1, "not a second one while one is held");
});

test("the coin opens the Stone Relief for good, and bones on the burner raise the faith to a key on the ground that completes the task", async (t) => {
  const f = character(t);
  const inventory = f.player.getInventory();
  const useId = (id, objectName, objectId, x, y) => {
    const object = new core.GameObject(objectId, new core.Location(x, y, 0), 10, 0, null);
    core.ObjectManager.register(object, true);
    t.after(() => core.ObjectManager.deregister(object, true));
    const item = inventory.getItems().find((i) => i?.getId() === id);
    return PM.emitItemOnObject({ player: f.player, object, objectId, item, itemId: item.getId(), slot: inventory.getItems().indexOf(item), location: object.getLocation(), handled: false });
  };
  const relief = core.CacheDefinitions.getLocId("hosdun_stone_relief_closed");
  const burner = core.CacheDefinitions.getLocId("hosdun_bone_burner");
  const use = (name, objectName, objectId, x, y) => useId(itemId(name), objectName, objectId, x, y);
  f.player.setAttribute("forthos:olbertus-traded", 1);
  f.player.setAttribute("forthos:faith", 172); // 28 bones, one a slot, reach 200
  inventory.add(new core.Item(COIN(), 1), false);
  use("hosdun_temple_coin", "Stone Relief", relief, 1809, 9959);
  assert.equal(inventory.getAmount(COIN()), 0, "the coin is spent");
  assert.equal(f.player.getAttribute("forthos:relief-open"), 1);

  f.player.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 99, false).setMaxLevels(core.Skill.PRAYER, 99, false);
  inventory.add(new core.Item(core.ItemIdentifiers.DRAGON_BONES, 28), false);
  const before = f.player.getSkillManager().getExperience(core.Skill.PRAYER);
  useId(core.ItemIdentifiers.DRAGON_BONES, "Sacred Bone Burner", burner, 1810, 9951);
  for (let i = 0; i < 3000 && f.player.getAttribute("forthos:faith") < 200; i++) core.TaskManager.process();
  assert.equal(f.player.getAttribute("forthos:faith"), 200, "28 dragon bones, a point each");
  assert.ok(f.player.getSkillManager().getExperience(core.Skill.PRAYER) > before, "300% experience from 100 points");
  const key = itemId("hosdun_temple_key");
  const ground = core.World.getItems().find((i) => i.getItem().getId() === key);
  assert.ok(ground, "the key lies on the ground");
  f.player.moveTo(new core.Location(1810, 9951, 0));
  core.ItemOnGroundManager.pickup(f.player, ground);
  assert.equal(inventory.getAmount(key), 1);
  assert.equal(f.player.getAttribute("forthos:temple-key-received"), 1);
  const query = { player: f.player, ids: [] };
  PM.emitCustomEvent("league:completed-tasks", query);
  assert.ok(query.ids.includes("obtain-the-temple-key"));
});
