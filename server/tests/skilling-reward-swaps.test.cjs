const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");

require("./helpers/isolated-plugin-runtime.cjs")("reward-swaps");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const core = PM.getCoreApi();
const { ItemIdentifiers: I, NpcIdentifiers: N, ObjectIdentifiers: O, Item, Location, TaskManager } = core;
const Dispenser = require("../plugins/skills/AgilityDispenser.plugin");
const DispenserData = require("../plugins/skills/data/agility-dispenser.json");
const { recipeItemFacts } = require("../plugins/skills/SkillActions");

const casesByPlayer = new WeakMap();
const provider = PM.createApi("RewardSwapTest");
let nextIndex = 2000;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3226, 3218);
  PM.emitServerStartup({});
  provider.onCustomEvent("skilling:recipe-output", request => {
    const trial = casesByPlayer.get(request.player);
    if (!trial || request.itemId !== trial.original) return;
    if (trial.key && trial.key !== request.recipeKey) return;
    trial.key = request.recipeKey;
    trial.attempts.push(request.bonus);
    if (trial.active !== false) request.itemId = trial.output;
  });
  provider.onCustomEvent("skilling:recipe-granted", request => {
    casesByPlayer.get(request.player)?.grants.push(request);
  });
  provider.onCustomEvent("storage:room", request => {
    casesByPlayer.get(request.player)?.storageChecks.push(request.itemId);
  });
});

after(() => PM.emitServerShutdown({}));

function actor(t, row, full) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel), new Location(3226, 3218, 0));
  player.setIndex(nextIndex++);
  player.setUsername("swaps" + player.getIndex());
  player.setRegistered(true);
  player.setNeedsPlacement(false);
  player.setAttribute("bot-skip-persistence", true);
  player.setHitpoints(99);
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    TaskManager.cancelTasks(player);
    TaskManager.cancelTasks(player.getIndex());
    player.setRegistered(false);
  });

  const level = row.level ?? 99;
  const skill = core.Skill[row.skill];
  player.getSkillManager().setMaxLevels(skill, level, false).setCurrentLevel(skill, level, false)
    .setExperiences(skill, core.SkillManager.getExperienceForLevel(level), false);
  for (const [id, amount = 1] of row.inputs ?? []) player.getInventory().add(new Item(id, amount), false);
  row.prepare?.(player, t);
  if (full) {
    for (const [id, amount] of row.fill ?? []) player.getInventory().add(new Item(id, amount), false);
    player.getInventory().add(new Item(I.LOGS, player.getInventory().getFreeSlots()), false);
    assert.equal(player.getInventory().getFreeSlots(), 0);
  }
  return player;
}

function gameObject(player, objectId, t) {
  const at = player.getLocation().clone();
  const target = new core.GameObject(objectId, at, 10, 0, null);
  if (t) {
    core.ObjectManager.register(target, true);
    t.after(() => core.ObjectManager.deregister(target, true));
  }
  return target;
}

function object(player, objectId, option, t) {
  const target = gameObject(player, objectId, t);
  const definition = core.ObjectDefinition.forPlayer(objectId, player);
  const clickType = (definition.getInteractions()?.indexOf(option) ?? -1) + 1;
  assert.ok(clickType > 0, `${definition.getName()} has a ${option} action`);
  assert.equal(PM.emitObjectInteraction({
    player, object: target, objectId, definition, option, clickType, location: target.getLocation(),
  }), true);
}

function npc(player, npcId, option, t) {
  const target = core.NPC.create(npcId, player.getLocation().clone());
  assert.ok(core.World.getNpcs().add(target), "NPC registered");
  target.setNeedsPlacement(false);
  player.setMobileInteraction(target);
  t.after(() => {
    core.World.getNpcs().removes(target);
    core.World.getNpcs().releaseHeldSlots();
  });
  const definition = target.getCurrentDefinition(player);
  const clickType = (definition.getActions().indexOf(option) ?? -1) + 1;
  assert.ok(clickType > 0, `${definition.getName()} has a ${option} action`);
  assert.equal(PM.emitNpcInteraction({ player, npc: target, npcId, definition, clickType, option }), true);
}

function combine(player, usedItemId, usedWithItemId) {
  const inventory = player.getInventory();
  const usedItemSlot = inventory.getSlotForItemId(usedItemId);
  const usedWithItemSlot = inventory.getSlotForItemId(usedWithItemId);
  assert.equal(PM.emitItemOnItem({
    player, usedItemSlot, usedWithItemSlot,
    usedItemId, usedWithItemId,
    usedItem: inventory.getItems()[usedItemSlot], usedWithItem: inventory.getItems()[usedWithItemSlot],
  }), true);
}

function tickUntilGrant(trial) {
  for (let i = 0; i < 16 && !trial.grants.length; i++) TaskManager.process();
}

const obj = name => core.CacheDefinitions.getObjId(name);

function farmingRow() {
  const Patches = require("../plugins/skills/farming/Patches.Farming");
  const FarmingModel = require("../plugins/skills/farming/Model.Farming");
  const FarmingData = require("../plugins/skills/farming/Data.Farming");
  const patch = FarmingData.CACHE.patches.find(entry => entry.type === "HOPS");
  const crop = FarmingData.CROPS.get("FLAX");
  return {
    name: "Farming harvest", skill: "FARMING", original: crop.produce, output: I.HEMP,
    inputs: [[I.SPADE]], refusal: true,
    prepare(player) {
      player.setLocation(new Location(patch.x, patch.y, patch.z));
      const farm = { offset: 0, patches: {}, tools: {} };
      farm.patches[FarmingData.patchKey(patch)] = {
        ...FarmingModel.emptyPatch(Date.now(), farm), crop: crop.key, status: "grown", stage: crop.stages, lives: 1,
      };
      player.setAttribute(Patches.FARM_ATTRIBUTE, farm);
    },
    action(player, t) {
      const definition = core.ObjectDefinition.forPlayer(patch.id, player);
      const interactions = definition.getInteractions();
      t.mock.method(definition, "getInteractions", () => ["Pick", ...interactions.slice(1)]);
      object(player, patch.id, "Pick");
      Patches.tick();
    },
  };
}

function constructionRow() {
  const Workbench = require("../plugins/skills/construction/Workbench.Construction")._test;
  const HouseData = require("../plugins/skills/construction/Data.Construction");
  const buildable = HouseData.BUILDABLE_BY_KEY.get("OAK_CHAIR");
  return {
    name: "Construction flatpack", skill: "CONSTRUCTION",
    original: Workbench.FLATPACK_OF.get(buildable.key), output: I.OAK_ARMCHAIR,
    inputs: [[I.HAMMER], [I.SAW], ...buildable.materials.map(material => [material.itemId, material.amount])],
    action(player, t) {
      const house = { furnitureObjects: [], getPlayers: () => [player] };
      const House = require("../plugins/skills/construction/House.Construction");
      t.mock.method(House, "houseFor", () => house);
      Workbench.makeFlatpack(player, { house, limit: 99 }, buildable);
    },
  };
}

function slayerRow() {
  const amounts = core.CacheDefinitions.getEnumValues(841);
  const items = core.CacheDefinitions.getEnumValues(840);
  const [slot, original] = [...items].find(([, itemId]) => core.ItemDefinition.forId(itemId).isStackable());
  return {
    name: "Slayer reward purchase", skill: "SLAYER", original, output: I.MITHRIL_BOLTS,
    amount: amounts.get(original) ?? 1, fill: [[original, 1]], refusal: true,
    prepare(player) {
      player.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId("slayer_points"), 1000);
      player.getPacketSender().sendInterface(426);
    },
    action(player) {
      assert.equal(PM.emitInterfaceActionClick({ player, groupId: 426, childId: 25, buttonId: (426 << 16) | 25, slot, action: 2, opId: 2 }), true);
    },
  };
}

function agilityRow() {
  return {
    name: "Agility dispenser extra", skill: "AGILITY",
    original: DispenserData.extra[0][0], output: I.SHARK,
    inputs: [[I.LOOTING_BAG_2]], refusal: true, roll: 0.05,
    prepare(player) {
      player.setLocation(new Location(3004, 3938, 0));
      for (const key of ["deposit", "reward", "ticket", "streak"]) player.setAttribute(Dispenser.ATTRIBUTES[key], 1);
    },
    action(player) { object(player, O.AGILITY_DISPENSER, "Tag"); },
  };
}

function rows() {
  return [
    {
      name: "Fishing catch", skill: "FISHING", original: I.RAW_LOBSTER, output: I.RAW_SWORDFISH,
      inputs: [[I.LOBSTER_POT]], refusal: true, checkStorageId: true,
      action: (p, t) => npc(p, N.FISHING_SPOT_10, "Cage", t),
    },
    {
      name: "Mining ore", skill: "MINING", original: I.COPPER_ORE, output: I.TIN_ORE,
      inputs: [[I.RUNE_PICKAXE]], refusal: true, checkStorageId: true,
      action: (p, t) => object(p, O.COPPER_ROCKS, "Mine", t),
    },
    {
      name: "Woodcutting logs", skill: "WOODCUTTING", original: I.MAPLE_LOGS, output: I.YEW_LOGS,
      inputs: [[I.RUNE_AXE]], refusal: true, checkStorageId: true,
      action: (p, t) => object(p, O.MAPLE_TREE, "Chop down", t),
    },
    {
      name: "Cooking fish", skill: "COOKING", original: I.LOBSTER, output: I.SWORDFISH,
      inputs: [[I.RAW_LOBSTER]],
      action(player, t) {
        const fire = gameObject(player, O.FIRE, t);
        const inventory = player.getInventory();
        const itemSlot = inventory.getSlotForItemId(I.RAW_LOBSTER);
        assert.equal(PM.emitItemOnObject({
          player, object: fire, objectId: fire.getId(), location: fire.getLocation(),
          itemId: I.RAW_LOBSTER, itemSlot, item: inventory.getItems()[itemSlot],
        }), true);
      },
    },
    {
      name: "Thieving stall", skill: "THIEVING", original: I.SPICE, output: I.SILK,
      refusal: true, action: (p, t) => object(p, O.SPICE_STALL_3, "Steal-from", t),
    },
    {
      name: "Thieving pickpocket", skill: "THIEVING", original: I.POTATO_SEED, output: I.ONION_SEED,
      refusal: true, action: (p, t) => npc(p, N.MASTER_FARMER, "Pickpocket", t),
    },
    {
      name: "Crafting battlestaff", skill: "CRAFTING", original: I.AIR_BATTLESTAFF, output: I.WATER_BATTLESTAFF,
      inputs: [[I.BATTLESTAFF], [I.AIR_ORB]],
      action(p, t) {
        let menu;
        t.mock.method(p.getPacketSender(), "sendCreationMenu", value => { menu = value; });
        combine(p, I.BATTLESTAFF, I.AIR_ORB);
        menu.execute(I.AIR_BATTLESTAFF, 1);
      },
    },
    {
      name: "Fletching crossbow", skill: "FLETCHING", original: I.RUNE_CROSSBOW, output: I.ADAMANT_CROSSBOW,
      inputs: [[I.RUNITE_CROSSBOW_U_], [I.CROSSBOW_STRING]],
      action: p => combine(p, I.RUNITE_CROSSBOW_U_, I.CROSSBOW_STRING),
    },
    {
      name: "Herblore potion", skill: "HERBLORE", original: obj("3doseprayerrestore"), output: obj("3doseantipoison"),
      inputs: [[obj("ranarrvial")], [I.SNAPE_GRASS]],
      prepare(player) {
        const quest = require("../plugins/quests/QuestRuntime").questNamed("Druidic Ritual");
        quest.complete(player, { scroll: false, announce: false, prompts: false });
      },
      action: p => combine(p, obj("ranarrvial"), I.SNAPE_GRASS),
    },
    {
      name: "Hunter butterfly", skill: "HUNTER", original: I.RUBY_HARVEST, output: I.SAPPHIRE_GLACIALIS,
      inputs: [[I.BUTTERFLY_JAR]],
      prepare: p => p.getEquipment().set(core.Equipment.WEAPON_SLOT, new Item(I.BUTTERFLY_NET)),
      action: (p, t) => npc(p, N.RUBY_HARVEST, "Catch", t),
    },
    farmingRow(),
    {
      name: "Firemaking firelighter", skill: "FIREMAKING", original: I.RED_LOGS, output: I.BLUE_LOGS,
      inputs: [[I.RED_FIRELIGHTER], [I.LOGS]],
      action: p => combine(p, I.RED_FIRELIGHTER, I.LOGS),
    },
    {
      name: "Runecrafting altar", skill: "RUNECRAFTING", level: 14, original: I.FIRE_RUNE, output: I.WATER_RUNE,
      inputs: [[I.PURE_ESSENCE, 2]], amount: 2,
      action: p => object(p, O.ALTAR_37, "Craft-rune"),
    },
    constructionRow(),
    slayerRow(),
    agilityRow(),
  ];
}

test("built-in skills deliver reward swaps with original-item provenance", async t => {
  const catalog = { recipes: [] };
  PM.emitCustomEvent("skilling:recipe-catalog", catalog);
  for (const row of rows()) {
    for (const full of [false, true]) {
      await t.test(`${row.name} with ${full ? "a full inventory" : "room"}`, t => {
        assert.ok(recipeItemFacts(provider, row.original), "original exists");
        assert.ok(recipeItemFacts(provider, row.output), "replacement exists");
        t.mock.method(Math, "random", () => row.roll ?? 0.01);
        const player = actor(t, row, full);
        const inventory = player.getInventory();
        const messages = [];
        t.mock.method(player, "sendMessage", message => messages.push(message));
        const originalBefore = inventory.getAmount(row.original);
        const replacementBefore = inventory.getAmount(row.output);
        const trial = { ...row, attempts: [], grants: [], storageChecks: [] };
        casesByPlayer.set(player, trial);
        row.action(player, t);
        tickUntilGrant(trial);

        const amount = full && row.refusal ? 0 : row.amount ?? 1;
        assert.equal(inventory.getAmount(row.output) - replacementBefore, amount, `swap attempts: ${trial.attempts}; messages: ${messages.join(" | ")}`);
        assert.equal(inventory.getAmount(row.original), originalBefore, "original was not granted");
        assert.ok(trial.attempts.every(bonus => bonus === false), "replacement never asks for a recipe bonus");
        if (!amount) {
          assert.deepEqual(trial.grants, [], "capacity refused the grant");
          if (row.checkStorageId) assert.ok(trial.storageChecks.includes(row.output), "capacity checked the replacement ID");
          return;
        }
        assert.ok(catalog.recipes.some(({ key, itemId }) => key === trial.key && itemId === row.original),
          "the swap uses the recipe key published for the original reward");
        assert.deepEqual(trial.grants.map(({ player: recipient, ...grant }) => {
          assert.equal(recipient === player, true);
          return grant;
        }), [{ recipeKey: trial.key, originalItemId: row.original, itemId: row.output, amount, bonus: false }]);
      });
    }
  }
});

test("Nature offerings duplicate the delivered Woodcutting reward", t => {
  t.mock.method(Math, "random", () => 0.3);
  const row = rows().find(row => row.skill === "WOODCUTTING");
  const player = actor(t, { ...row, inputs: [...row.inputs, [I.NATURE_OFFERINGS, 2]] }, false);
  const trial = { ...row, attempts: [], grants: [], storageChecks: [] };
  casesByPlayer.set(player, trial);
  row.action(player, t);
  tickUntilGrant(trial);

  const inventory = player.getInventory();
  assert.equal(trial.grants.length, 1, "one chop finished");
  assert.equal(inventory.getAmount(I.NATURE_OFFERINGS), 1, "the chop spent one offering");
  assert.equal(inventory.getAmount(row.original), 0, "an offering cannot grant the original log");
  assert.equal(inventory.getAmount(row.output), 2, "the chop and the offering grant the same replacement");
});

test("Mining resolves an already-started action against the current reward rules", t => {
  t.mock.method(Math, "random", () => 0.01);
  const row = rows().find(row => row.skill === "MINING");
  const player = actor(t, row, false);
  const trial = { ...row, attempts: [], grants: [], storageChecks: [] };
  casesByPlayer.set(player, trial);
  row.action(player, t);
  assert.ok(trial.attempts.length > 0, "the action started with a replacement available");
  trial.active = false;
  for (let i = 0; i < 16 && !player.getInventory().contains(row.original); i++) TaskManager.process();
  assert.equal(player.getInventory().getAmount(row.original), 1);
  assert.equal(player.getInventory().getAmount(row.output), 0);
  assert.deepEqual(trial.grants.map(({ itemId }) => itemId), []);
});
