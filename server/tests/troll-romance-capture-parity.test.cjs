// Run after `yarn build`: node --test tests/troll-romance-capture-parity.test.cjs
//
// Troll Romance as the recorded playthrough sends it (rsprox local capture 106000): when each
// stage and hand-in happens, Dunstan's menus, the wax, the waxed sled and its two slides, and
// the reward. Real engine: every plugin loaded, a real Player, the real transcript runner.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { NpcDialogue } = require("../dist/game/model/dialogues/entries/impl/NpcDialogue");
const { PlayerDialogue } = require("../dist/game/model/dialogues/entries/impl/PlayerDialogue");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { UseItemPacketListener } = require("../dist/net/packet/impl/UseItemPacketListener");
const runtime = require("../plugins/quests/QuestRuntime");

const FLOWER_GIVEN_LINE = "I suppose I am a bit of a legend. Ok I'll do it!";
let core;
let next = 6400;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  require("../plugins/items/ItemDefinitionLoader.plugin").register({ log() {}, onPlayerLogin() {}, registerContentEndpoint() {} });
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PluginManager.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  PluginManager.emitServerStartup({});
});

const quest = (key) => runtime.getRegisteredQuests().findLast((entry) => entry.key === key);
const romance = () => quest("troll_romance");

function actor(stage, items = [], at = [2827, 10066, 1]) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername("romance" + player.getIndex());
  player.setRegistered(true);
  player.setLocation(new core.Location(...at));
  player.needsPlacement = false;
  quest("death_plateau").setStage(player, quest("death_plateau").completionValue);
  quest("troll_stronghold").setStage(player, quest("troll_stronghold").completionValue);
  romance().setStage(player, stage);
  for (const id of items) player.getInventory().adds(id, 1);
  return player;
}

const count = (player, id) => player.getInventory().getAmount(id);

function talk(player, npcId) {
  const at = player.getLocation();
  const npc = core.NPC.create(npcId, new core.Location(at.getX(), at.getY() + 1, at.getZ()));
  const clickType = npc.getDefinition().getActions().indexOf("Talk-to") + 1;
  assert.ok(clickType > 0);
  assert.ok(PluginManager.emitNpcInteraction({
    player, npc, npcId: npc.getId(), definition: npc.getDefinition(), clickType, handled: false,
  }));
}

/** Continues to the next menu or the end; `onLine` sees each line while it is showing. */
function untilMenu(player, onLine = () => {}) {
  const lines = [];
  const manager = player.getDialogueManager();
  for (let i = 0; i < 60 && manager.isActive(); i++) {
    const current = manager.getCurrent();
    if (current instanceof NpcDialogue || current instanceof PlayerDialogue) {
      lines.push(current.getText());
      onLine(current.getText().replace(/<br>/g, " "));
    }
    if (core.MultiChatboxPrompt.getPending(player)) break;
    manager.advance();
  }
  return { lines, options: core.MultiChatboxPrompt.getPending(player)?.options ?? null };
}

function choose(player, options, text) {
  const index = options.indexOf(text);
  assert.ok(index >= 0, `"${text}" is offered: ${JSON.stringify(options)}`);
  core.MultiChatboxPrompt.handleInterfaceActionClick({
    player, buttonId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, slot: index + 1, action: index + 1,
  });
}

test("Aga's love life moves the quest on only after her last line", () => {
  const player = actor(5);
  talk(player, core.NpcIdentifiers.AGA);
  const first = untilMenu(player);
  choose(player, first.options, "So... how's your... um... love life?");
  let stageWhileShowing;
  untilMenu(player, (line) => {
    if (line.startsWith("He very strong")) stageWhileShowing = romance().getStage(player);
  });
  assert.equal(stageWhileShowing, 5);
  assert.equal(romance().getStage(player), 10);
});

test("Dunstan takes the materials and gives the sled as he finishes, then drops each wax question once asked", () => {
  const I = core.ItemIdentifiers;
  const player = actor(20, [I.MAPLE_LOGS, I.IRON_BAR, I.ROPE]);
  talk(player, core.NpcIdentifiers.DUNSTAN);
  const first = untilMenu(player);
  choose(player, first.options, "Talk about a quest.");
  let sledEarly = false;
  const wax = untilMenu(player, () => { sledEarly ||= count(player, I.SLED) > 0; });
  assert.equal(sledEarly, false, "not handed over before the last line is continued");
  assert.equal(count(player, I.SLED), 1);
  for (const id of [I.MAPLE_LOGS, I.IRON_BAR, I.ROPE]) assert.equal(count(player, id), 0);
  assert.equal(romance().getStage(player), 22);
  assert.deepEqual(wax.options, ["Where can I get wax from?", "Where can I get swamp tar from?", "What else do I need?"]);

  choose(player, wax.options, "Where can I get wax from?");
  const again = untilMenu(player);
  assert.deepEqual(again.options, ["Where can I get swamp tar from?", "What else do I need?", "See you!"]);
  choose(player, again.options, "Where can I get swamp tar from?");
  assert.deepEqual(untilMenu(player).options, ["Where can I get wax from?", "What else do I need?", "See you!"]);
});

test("'Talk about something else.' during the quest is Dunstan's usual menu", () => {
  const player = actor(20);
  talk(player, core.NpcIdentifiers.DUNSTAN);
  const first = untilMenu(player);
  choose(player, first.options, "Talk about something else.");
  const usual = untilMenu(player);
  assert.ok(usual.options?.includes("How is your son getting on?"), JSON.stringify(usual));
  choose(player, usual.options, "How is your son getting on?");
  assert.ok(untilMenu(player).lines.some((line) => /promoted to Sergeant/.test(line.replace(/<br>/g, " "))));
});

test("wax takes the bucket, tar and tin, and waxing the sled gives the tin back", () => {
  const I = core.ItemIdentifiers;
  const player = actor(22, [I.SLED, I.BUCKET_OF_WAX, I.SWAMP_TAR, I.CAKE_TIN]);
  const use = (usedId, withId) => {
    const inventory = player.getInventory();
    const usedItemSlot = inventory.getSlotForItemId(usedId);
    const usedWithItemSlot = inventory.getSlotForItemId(withId);
    const event = {
      player, usedItemId: usedId, usedWithItemId: withId, usedItemSlot, usedWithItemSlot,
      usedItem: inventory.getItems()[usedItemSlot], usedWithItem: inventory.getItems()[usedWithItemSlot], handled: false,
    };
    PluginManager.emitItemOnItem(event);
    assert.equal(event.handled, true);
  };
  use(I.BUCKET_OF_WAX, I.SWAMP_TAR);
  assert.equal(count(player, I.WAX), 1);
  for (const id of [I.BUCKET_OF_WAX, I.SWAMP_TAR, I.CAKE_TIN]) assert.equal(count(player, id), 0);
  use(I.SLED, I.WAX);
  assert.equal(player.getInventory().get(0).getId(), I.SLED_2);
  assert.equal(player.getInventory().get(1).getId(), I.CAKE_TIN);
  assert.equal(count(player, I.SLED_2), 1);
  assert.equal(count(player, I.CAKE_TIN), 1);
  assert.equal(count(player, I.SLED) + count(player, I.WAX), 0);
  assert.equal(romance().getStage(player), 25);
});

// Normal world 8fa6a718, t1565 and t1570. The wax is earlier than the sled.
test("waxing puts the finished sled in slot 0 and the cake tin in slot 9", () => {
  const I = core.ItemIdentifiers;
  const player = actor(22, [I.BUCKET_OF_WAX, ...Array(8).fill(I.LOGS), I.SLED, I.CAKE_TIN,
    ...Array(5).fill(I.LOGS), I.SWAMP_TAR]);
  const inv = player.getInventory();
  UseItemPacketListener.itemOnItem(player, 16, 0, I.SWAMP_TAR, I.BUCKET_OF_WAX);
  assert.equal(inv.get(0).getId(), I.WAX);
  UseItemPacketListener.itemOnItem(player, 0, 9, I.WAX, I.SLED);
  assert.deepEqual([0, 9].map(slot => inv.get(slot).getId()), [I.SLED_2, I.CAKE_TIN]);
  assert.equal(romance().getStage(player), 25);
});

for (const [from, to] of [[3, 4], [4, 3]]) {
  test(`mixing sled wax with slots ${from} on ${to} keeps the spare bucket and uses one tar`, () => {
    const I = core.ItemIdentifiers;
    const player = actor(22, [I.BUCKET_OF_WAX, I.SLED, I.CAKE_TIN, I.BUCKET_OF_WAX, I.SWAMP_TAR, I.SWAMP_TAR]);
    const inv = player.getInventory();
    UseItemPacketListener.itemOnItem(player, from, to);
    assert.deepEqual([0, 1, 2, 3, 4].map(slot => inv.get(slot).getId()),
      [I.BUCKET_OF_WAX, I.SLED, I.WAX, -1, I.SWAMP_TAR]);
    assert.equal(count(player, I.SWAMP_TAR), 1);
    assert.equal(romance().getStage(player), 22);
  });
}

test("Ug takes the Trollweiss only after the last line", () => {
  const I = core.ItemIdentifiers;
  const player = actor(30, [I.TROLLWEISS]);
  talk(player, core.NpcIdentifiers.UG);
  let heldAtLastLine;
  untilMenu(player, (line) => {
    if (line === FLOWER_GIVEN_LINE) heldAtLastLine = count(player, I.TROLLWEISS);
  });
  assert.equal(heldAtLastLine, 1);
  assert.equal(count(player, I.TROLLWEISS), 0);
  assert.equal(romance().getStage(player), 35);
});

test("the waxed sled is ridden two-handed, slides the captured route for 25 XP and comes off the mountain in the pack", () => {
  const I = core.ItemIdentifiers;
  const player = actor(25, [I.SLED_2], [2771, 3836, 0]);
  player.getSkillManager().setCurrentLevel(core.Skill.AGILITY, 28);
  const slot = player.getInventory().getSlotForItemId(I.SLED_2);
  PluginManager.emitItemAction({
    player, interfaceId: core.Inventory.INTERFACE_ID, item: player.getInventory().getItems()[slot],
    itemId: I.SLED_2, slot, clickType: 2, option: "Ride", handled: false,
  });
  const weapon = () => player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT].getId();
  assert.equal(weapon(), I.SLED_2);
  assert.deepEqual(player.getRenderAnimations(), [1461, 1468, 1468, 1468, 1468, 1468, 1468]);

  const before = player.getSkillManager().getExperience(core.Skill.AGILITY);
  const object = new core.GameObject(5015, new core.Location(2772, 3835, 0), 10, 0);
  assert.equal(PluginManager.emitObjectInteraction({
    player, object, objectId: 5015, clickType: 1, location: { x: 2772, y: 3835, z: 0 }, handled: false,
  }), true);
  const tile = () => `${player.getLocation().getX()},${player.getLocation().getY()}`;
  // The click's own tick is the ride's first.
  const seen = [tile()];
  for (let tick = 0; tick < 22; tick++) {
    TaskManager.process();
    seen.push(tile());
  }
  assert.equal(seen[0], "2772,3834");
  for (const passed of ["2769,3818", "2779,3808", "2786,3800"]) assert.ok(seen.includes(passed), passed);
  assert.equal(seen.at(-1), "2790,3794");
  assert.equal(player.getSkillManager().getExperience(core.Skill.AGILITY) - before, 25);
  assert.equal(player.getMovementQueue().isMovementBlocked(), false);

  AreaManager.process(player);
  player.setLocation(new core.Location(2799, 10134, 0));
  AreaManager.process(player);
  assert.equal(weapon(), -1);
  assert.equal(count(player, I.SLED_2), 1);
  assert.equal(player.getRenderAnimations(), null);
});

test("finishing gives the experience and gems, and no second sled", () => {
  const I = core.ItemIdentifiers;
  const player = actor(40);
  const agility = player.getSkillManager().getExperience(core.Skill.AGILITY);
  romance().complete(player);
  assert.equal(romance().getStage(player), 45);
  assert.equal(player.getSkillManager().getExperience(core.Skill.AGILITY) - agility, 8000);
  assert.deepEqual([I.UNCUT_DIAMOND, I.UNCUT_RUBY, I.UNCUT_EMERALD].map((id) => count(player, id)), [1, 2, 4]);
  assert.equal(count(player, I.SLED) + count(player, I.SLED_2), 0);
  assert.deepEqual(runtime.rewardLines(romance(), player),
    ["You are awarded:", "2 Quest Points", "8,000 Agility XP", "4,000 Strength XP", "7 Uncut Gems"]);
});

test("Ug's start gate counts a boosted Agility level, and refuses one that is still short", () => {
  const start = (player) => PluginManager.emitCustomEvent("npc-dialogue:hook",
    { player, npcId: core.NpcIdentifiers.UG, hook: "quest:troll-romance:start" });
  const skills = (player) => player.getSkillManager();

  // Wiki: 28 Agility is boostable. Real level 20, boosted to 28.
  const boosted = actor(0);
  skills(boosted).setMaxLevel(core.Skill.AGILITY, 20);
  skills(boosted).setCurrentLevel(core.Skill.AGILITY, 28);
  start(boosted);
  assert.equal(romance().getStage(boosted), 5, "a boosted 28 starts the quest");

  const short = actor(0);
  skills(short).setMaxLevel(core.Skill.AGILITY, 40);
  skills(short).setCurrentLevel(core.Skill.AGILITY, 27);
  start(short);
  assert.equal(romance().getStage(short), 0, "a drained 27 is still refused");
});
