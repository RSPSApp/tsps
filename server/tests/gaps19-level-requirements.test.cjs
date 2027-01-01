// Run after `yarn build`: node --test tests/gaps19-level-requirements.test.cjs
//
// Wiki skill requirements that are boostable, and requirements the Wiki marks not
// required to start: a boosted level passes a boostable gate and a drained one is
// refused, real levels count where the Wiki says not boostable, and a skill that is
// not required to start no longer refuses the offer (the step that needs it gates).
// Real plugins, real PluginManager dispatch, as in troll-romance-capture-parity.
process.env.DISABLE_PLAYER_BOTS = "1";
require("./helpers/isolated-plugin-runtime.cjs")("gaps19-level-requirements");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const runtime = require("../plugins/quests/QuestRuntime");
const { EquipmentRequirements } = require("../dist/game/model/equipment/EquipmentRequirements");

let core;
let next = 17500;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, at = [3200, 3200, 0]) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setIndex(next++);
  player.setUsername(`reqcheck${next}`);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(...at));
  const messages = [];
  player.sendMessage = (text) => messages.push(String(text));
  t.after(() => {
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
  });
  return { player, messages };
}

const setLevels = (player, skill, max, current) => {
  player.getSkillManager().setMaxLevel(skill, max);
  player.getSkillManager().setCurrentLevel(skill, current);
};
const questOf = (key) => runtime.getRegisteredQuests().findLast((entry) => entry.key === key);
const stageOf = (key, player) => questOf(key).getStage(player);
const completeQuest = (player, key) => questOf(key).setStage(player, questOf(key).completionValue);
const ask = (name, request) => { PM.emitCustomEvent(name, request); return request; };
const ticks = (count) => { for (let i = 0; i < count; i++) core.TaskManager.process(); };

test("In Search of the Myreque: a boosted 25 Agility starts it, a drained 24 is refused", (t) => {
  const start = (player) => ask("npc-dialogue:hook", {
    player, npcId: core.NpcIdentifiers.VANSTROM_KLAUSE_8, hook: "quest:in-search-of-the-myreque:start",
  });

  const boosted = actor(t);
  completeQuest(boosted.player, "nature_spirit");
  setLevels(boosted.player, core.Skill.AGILITY, 20, 25);
  assert.notEqual(start(boosted.player).end, true, "boosted 25 Agility is not refused");
  assert.equal(stageOf("in_search_of_the_myreque", boosted.player), 5);

  const drained = actor(t);
  completeQuest(drained.player, "nature_spirit");
  setLevels(drained.player, core.Skill.AGILITY, 40, 24);
  assert.equal(start(drained.player).end, true, "a drained 24 Agility is refused");
  assert.equal(stageOf("in_search_of_the_myreque", drained.player), 0);
  assert.ok(drained.messages.some((text) => text.includes("Agility level of at least 25")));
});

test("Between a Rock...: the offer is refused only by its prerequisite quests, not its wiki skills", (t) => {
  const npcId = core.NpcIdentifiers.DONDAKAN_THE_DWARF;
  const accept = (player) => {
    const line = ask("npc-dialogue:line", { player, npcId, text: "Sure, sounds interesting!" });
    line.after?.();
  };

  const low = actor(t);
  completeQuest(low.player, "dwarf_cannon");
  completeQuest(low.player, "fishing_contest");
  for (const skill of ["SMITHING", "MINING", "DEFENCE"]) setLevels(low.player, core.Skill[skill], 1, 1);
  const hook = ask("npc-dialogue:hook", { player: low.player, npcId, hook: "quest:between-a-rock:start" });
  assert.notEqual(hook.end, true, "1 in every wiki skill still opens the offer");
  accept(low.player);
  assert.equal(stageOf("between_a_rock", low.player), 10);
  assert.ok(!low.messages.some((text) => text.includes("to start this quest")));

  const blocked = actor(t);
  completeQuest(blocked.player, "dwarf_cannon");
  const blockedHook = ask("npc-dialogue:hook", { player: blocked.player, npcId, hook: "quest:between-a-rock:start" });
  assert.equal(blockedHook.end, true, "without Fishing Contest the offer is refused");
  accept(blocked.player);
  assert.equal(stageOf("between_a_rock", blocked.player), 0);

  // Wearing the golden helmet: the Wiki's boost exception, so current 30 Defence wears
  // it below a real 30, current 29 does not, and a real 30 wears it as before.
  const helmet = core.ItemDefinition.forId(core.ItemIdentifiers.GOLD_HELMET);
  const wearCase = (max, current) => {
    const f = actor(t);
    setLevels(f.player, core.Skill.DEFENCE, max, current);
    return EquipmentRequirements.getUnmet(f.player, helmet);
  };
  assert.equal(wearCase(29, 30), null, "boosted to 30 Defence wears the golden helmet");
  assert.deepEqual(wearCase(29, 29), { label: "Defence", level: 30 }, "at 29 Defence the helmet is refused");
  assert.equal(wearCase(30, 30), null, "a real 30 Defence wears the golden helmet");
});

test("The Giant Dwarf: the boatman does not refuse a player below the wiki skills", (t) => {
  const { player, messages } = actor(t);
  for (const skill of ["CRAFTING", "FIREMAKING", "MAGIC", "THIEVING"]) setLevels(player, core.Skill[skill], 1, 1);
  const choice = ask("npc-dialogue:choice", { player, npcId: core.NpcIdentifiers.DWARVEN_BOATMAN, option: "Yes." });
  assert.notEqual(choice.end, true);
  assert.equal(stageOf("giant_dwarf", player), 5);
  assert.ok(!messages.some((text) => text.includes("to start The Giant Dwarf")));
});

test("Enakhra's Lament: Lazim does not refuse the offer over the wiki skills", (t) => {
  const { player, messages } = actor(t);
  for (const skill of ["CRAFTING", "FIREMAKING", "PRAYER", "MAGIC"]) setLevels(player, core.Skill[skill], 1, 1);
  const choice = ask("npc-dialogue:choice", { player, npcId: core.NpcIdentifiers.LAZIM, option: "Yes." });
  assert.notEqual(choice.end, true);
  assert.equal(stageOf("enakhras_lament", player), 1);
  assert.ok(!messages.some((text) => text.includes("to start this quest")));
});

test("Enakhra's Lament: sculpting counts real Crafting level, not a boost", (t) => {
  const I = core.ItemIdentifiers;
  const sculpt = (player) => PM.emitItemOnItem({
    player, usedItemId: I.CHISEL, usedWithItemId: I.SANDSTONE_32KG_, usedItem: new core.Item(I.CHISEL, 1), usedWithItem: new core.Item(I.SANDSTONE_32KG_, 1), usedItemSlot: 0, usedWithItemSlot: 1, handled: false,
  });
  const geared = () => {
    const f = actor(t);
    f.player.getInventory().add(new core.Item(I.CHISEL, 1), false);
    f.player.getInventory().add(new core.Item(I.SANDSTONE_32KG_, 1), false);
    return f;
  };

  const boosted = geared();
  setLevels(boosted.player, core.Skill.CRAFTING, 49, 80);
  sculpt(boosted.player);
  assert.equal(boosted.player.getInventory().getAmount(I.SANDSTONE_32KG_), 1, "a boosted 49 keeps his block");
  assert.equal(boosted.player.getInventory().getAmount(I.SANDSTONE_BASE), 0);
  assert.ok(boosted.messages.some((text) => text.includes("Crafting level of 50")));

  const real = geared();
  setLevels(real.player, core.Skill.CRAFTING, 50, 50);
  sculpt(real.player);
  assert.equal(real.player.getInventory().getAmount(I.SANDSTONE_BASE), 1, "a real 50 sculpts the base");
  assert.equal(stageOf("enakhras_lament", real.player), 3);
});

test("Enakhra's Lament: investigating a brazier counts a boosted 45 Firemaking, and refuses a drained one", (t) => {
  const objectId = 11011; // the logs brazier, middle floor south-west
  const at = new core.Location(3114, 9306, 1);
  core.RegionManager.loadMapFiles(3114, 9306);
  const object = core.MapObjects.get(objectId, at, null);
  assert.ok(object, "the logs brazier at 3114,9306");
  const investigate = (player) => {
    const clickType = core.ObjectDefinition.forPlayer(objectId, player).getInteractions().indexOf("Investigate") + 1;
    assert.ok(clickType >= 1, "the brazier offers Investigate as its first option");
    const location = { x: 3114, y: 9306, z: 1 };
    PM.emitObjectInteraction({
      player, object, objectId, clickType, definition: core.ObjectDefinition.forPlayer(objectId, player), location, sourceLocation: location, handled: false,
    });
    // Investigating records the brazier for its transcript, whose logs-brazier
    // condition (pSGPuU) reads that record: it answers true only when the
    // Firemaking gate let the investigate through.
    return PM.emitNpcDialogueCondition({
      player, npcId: core.NpcIdentifiers.LAZIM, text: "", stepId: "pSGPuU",
    }) === true;
  };

  const boosted = actor(t, [3114, 9306, 1]).player;
  setLevels(boosted, core.Skill.FIREMAKING, 44, 45);
  assert.equal(investigate(boosted), true, "a boosted 45 Firemaking sees what the brazier took");

  const drained = actor(t, [3114, 9306, 1]).player;
  setLevels(drained, core.Skill.FIREMAKING, 99, 44);
  assert.equal(investigate(drained), false, "a drained 44 Firemaking sees nothing");
});

test("Big Chompy Bird Hunting: the warning counts boosted Cooking and Fletching, but real Ranged", (t) => {
  const warn = (player) => PM.emitNpcDialogueCondition({
    player, npcId: core.NpcIdentifiers.RANTZ, text: "If the player is missing at least one requirement:", stepId: "THE8iv",
  });
  const ready = () => {
    const { player } = actor(t);
    setLevels(player, core.Skill.RANGED, 30, 30);
    setLevels(player, core.Skill.COOKING, 30, 30);
    setLevels(player, core.Skill.FLETCHING, 5, 5);
    return player;
  };

  const boostedCooking = ready();
  setLevels(boostedCooking, core.Skill.COOKING, 28, 30);
  assert.equal(warn(boostedCooking), false, "Cooking boosted to 30 needs no warning");

  const boostedFletching = ready();
  setLevels(boostedFletching, core.Skill.FLETCHING, 4, 5);
  assert.equal(warn(boostedFletching), false, "Fletching boosted to 5 needs no warning");

  const drainedCooking = ready();
  setLevels(drainedCooking, core.Skill.COOKING, 99, 29);
  assert.equal(warn(drainedCooking), true, "Cooking drained to 29 warns");

  const boostedRanged = ready();
  setLevels(boostedRanged, core.Skill.RANGED, 29, 99);
  assert.equal(warn(boostedRanged), true, "Ranged boosted to 99 still warns below a real 30");
});
