"use strict";

const Runtime = require("./hunter/Runtime.Hunter");
const Traps = require("./hunter/Traps.Hunter");
const Catching = require("./hunter/Catching.Hunter");
const Birdhouses = require("./hunter/Birdhouses.Hunter");
const Tracking = require("./hunter/Tracking.Hunter");
const Pitfalls = require("./hunter/Pitfalls.Hunter");
const Aerial = require("./hunter/Aerial.Hunter");
const MagicBoxes = require("./hunter/MagicBoxes.Hunter");

const Rabbits = require("./hunter/Rabbits.Hunter");
const Herbiboar = require("./hunter/Herbiboar.Hunter");
const Crabs = require("./hunter/Crabs.Hunter");
const Sandworms = require("./hunter/Sandworms.Hunter");
const DriftNets = require("./hunter/DriftNets.Hunter");
const Dungeon = require("./hunter/Dungeon.Hunter");
const Rumours = require("./hunter/Rumours.Hunter");
const Broavs = require("./hunter/Broavs.Hunter");
const Overworld = require("./hunter/Overworld.Hunter");
const Ceto = require("./hunter/Ceto.Hunter");
const Annette = require("./hunter/Annette.Hunter");
const Matthias = require("./hunter/Matthias.Hunter");
const ImplingTracker = require("./hunter/ImplingTracker.Hunter");
const Context = require("./hunter/Context.Hunter");
const Supplies = require("./hunter/Supplies.Hunter");
const Goats = require("./hunter/Goats.Hunter");

// Ground traps are "Take" (op3) and "Lay"/"Activate" (op4) in the cache.
const LAY_GROUND_OPTION = 4;

module.exports = {
  name: "Hunter",
  config: {
    "Hunter:tickRateMultiplier": require("./SkillActions").tickRateConfig("idle trap lure checks"),
  },
  description: "Hunter: traps, birdhouses, crabs, drift nets, implings, rumours, tracking, aerial fishing, herbiboar and goats.",
  members: true,
  register(api) {
    api.onCustomEvent("hunter:register-creature", require("./hunter/Data.Hunter").registerCreature);
    api.onServerStartup(Runtime.start.bind(null, api));
    api.onServerShutdown(Runtime.shutdown);
    api.persistAttribute(Birdhouses.ATTRIBUTE, {});
    api.persistAttribute(Crabs.ATTRIBUTE, {});
    api.persistAttribute(DriftNets.ATTRIBUTE, { nets: {}, stored: 0, until: 0 });
    api.persistAttribute(Rumours.ATTRIBUTE);
    api.persistAttribute(Tracking.ATTRIBUTE);
    api.persistAttribute(Aerial.ATTRIBUTE);
    api.persistAttribute("hunter.herbiboars");
    api.persistAttribute(Herbiboar.IGNORE_WARNING_ATTRIBUTE, false);
    api.persistAttribute(Matthias.ATTRIBUTE, false);
    api.persistAttribute(Goats.ATTRIBUTE, {});
    api.persistAttribute(ImplingTracker.TOTALS_ATTRIBUTE, {});
    api.onCustomEvent("hunter:success", Rumours.success);
    api.onCustomEvent("equipment:effects", Context.addOutfitSetText);
    api.onCustomEvent("hunter:impling-caught", Overworld.caught);
    api.onCustomEvent("hunter:impling-caught", ImplingTracker.caught);
    api.onCustomEvent("hunter:rumours-completed", Rumours.completedCount);
    api.onPlayerLogin(Runtime.login);
    api.onCustomEvent("teleport:landed", Catching.leaveGrounds);
    api.onCustomEvent("player:death-announce", Catching.died);
    api.onCustomEvent("agent:advance-time", Birdhouses.advanceTime);
    api.onPlayerLogout(Runtime.leave);
    api.onPlayerDisconnect(Runtime.leave);
    api.onPlayerDeath(Runtime.cleanup);
    api.onCanEquip(Runtime.equipment);
    api.onCanUnequip(Runtime.equipment);
    api.onNpcRoute(Runtime.npcRoute);
    api.onAnyNpcInteraction({ Catch: Runtime.catchNpc, Tease: Pitfalls.tease, Retrieve: Catching.retrieve });
    api.onNpcInteraction("Matthias", { "Quick-falcon": Catching.hire, Falconry: Catching.hire });
    api.onNpcInteraction("Alry the Angler", { "Get bird": Aerial.borrow, "Talk-to": Aerial.talk });
    api.onItemAction("Bird snare", { Lay: Traps.activate });
    api.onItemAction("Box trap", { Lay: Traps.activate });
    api.onItemAction("Rabbit snare", { Lay: Traps.activate });
    api.onObjectInteraction("Sandworm castings", { Dig: Sandworms.dig });
    api.onItemAction("Bucket of sandworms", { "Take-grubs": Sandworms.takeGrubs });
    api.onObjectInteraction("Rabbit snare", { Check: Traps.check, Dismantle: Traps.dismantle, Reset: Traps.reset });
    api.onObjectInteraction("Rabbit hole", { Flush: Rabbits.flush });
    for (const name of ["Insect net", "Magic insect net"])
      api.onItemAction(name, { "Check totals": ImplingTracker.checkTotals, "Check Totals": ImplingTracker.checkTotals });
    api.onItemAction("Ring of pursuit", { Check: Tracking.checkRing, Break: Tracking.breakRing });
    api.onNpcInteraction("Herbiboar", { Harvest: Herbiboar.harvest });
    api.onObjectInteraction("Rock", { Trap: Dungeon.rock });
    api.onObjectInteraction("Bush", { Rustle: Dungeon.rustle });
    api.onObjectInteraction("Pit trap", { Bait: Broavs.bait, Dismantle: Broavs.dismantle });
    api.onNpcInteraction("Broav", { "Pick-up": Broavs.pickup });
    for (const name of ["Broav", "Unconscious broav"]) api.onItemAction(name, { Drop: Broavs.release, Release: Broavs.release });
    api.onItemAction("Magic box", { Activate: Traps.activate });
    api.onGroundItemClick([api.core.ItemIdentifiers.BIRD_SNARE, api.core.ItemIdentifiers.BOX_TRAP, api.core.ItemIdentifiers.MAGIC_BOX, api.core.ItemIdentifiers.RABBIT_SNARE], LAY_GROUND_OPTION, Traps.groundActivate);
    for (const name of ["Bird snare", "Box trap", "Shaking box", "Magic box", "Magic box failed", "Deadfall", "Boulder", "Large boulder", "Monkey trap", "Net trap", "Young tree", "Collapsed trap"])
      api.onObjectInteraction(name, { Check: Traps.check, Retrieve: Traps.check, Dismantle: Runtime.dismantle, Deactivate: Traps.dismantle, Reset: Traps.reset, Investigate: Traps.investigate, "Set-trap": Traps.build, Trap: Traps.build });
    api.onObjectInteraction("Pit", { Trap: Runtime.pitBuild });
    api.onObjectInteraction(Supplies.NAME, { Take: Supplies.take });
    api.onObjectInteraction("Goat Pit", { Line: Goats.line, Check: Goats.check, Clear: Goats.clear, Inspect: Goats.inspect });
    api.onObjectInteraction("Spikes supply", { Take: Goats.takeSpikes.bind(null, 1), "Take-5": Goats.takeSpikes.bind(null, 5),
      "Take-10": Goats.takeSpikes.bind(null, 10), "Take-X": Goats.takeSpikesX });
    api.onObjectInteraction("Cattle prod supply", { Take: Goats.takeCattleprod });
    api.onNpcInteraction("Wyrmscraig Goat", { Prod: Goats.prod });
    api.onSpellOnNpc(Goats.cast);
    api.onCustomEvent("player:world-input", Goats.clicked);
    api.onNpcDialogueVariant(Goats.geoffVariant);
    api.onNpcDialogueCondition(Goats.geoffCondition);
    api.onCustomEvent("npc-dialogue:line", Goats.geoffLine);
    api.onCustomEvent("npc-dialogue:action", Goats.geoffMessage);
    api.onCanBankItem(Goats.canBank);
    api.onPlayerLevelUp(Goats.levelUp);
    api.onObjectInteraction("Roots", { "Take-log": Supplies.takeRootLog });
    api.onObjectInteraction("Spiked pit", { Jump: Pitfalls.jump, Dismantle: Traps.dismantle });
    for (const name of ["Burrow", "Bush", "Plant", "Snow drift", "Disturbed sand", "Tunnel", "Hollow log", "Cactus", "Rockslide", "Jungle plant", "Rock", "Mushroom", "Smelly mushroom", "Muddy patch", "Seaweed", "Driftwood"])
      api.onObjectInteraction(name, { Inspect: Runtime.inspect, Search: Runtime.inspect, Attack: Runtime.attack, "Check count": Herbiboar.checkCount, "Toggle warning": Herbiboar.toggleWarning });
    api.onObjectInteraction("Space", { Build: Birdhouses.build });
    for (const name of ["Birdhouse", "Oak birdhouse", "Willow birdhouse", "Teak birdhouse", "Maple birdhouse", "Mahogany birdhouse", "Yew birdhouse", "Magic birdhouse", "Redwood birdhouse", "Birdhouse (empty)", "Oak birdhouse (empty)", "Willow birdhouse (empty)", "Teak birdhouse (empty)", "Maple birdhouse (empty)", "Mahogany birdhouse (empty)", "Yew birdhouse (empty)", "Magic birdhouse (empty)", "Redwood birdhouse (empty)"])
      api.onObjectInteraction(name, { Interact: Birdhouses.interact, Empty: Birdhouses.empty, Reset: Birdhouses.reset, Seeds: Birdhouses.seeds, Dismantle: Birdhouses.dismantle });
    for (const name of ["Ruby harvest", "Sapphire glacialis", "Snowy knight", "Black warlock", "Sunlight moth", "Moonlight moth"])
      api.onItemAction(name, { Release: Catching.release });
    for (const name of ["Baby impling jar", "Young impling jar", "Gourmet impling jar", "Earth impling jar", "Essence impling jar", "Eclectic impling jar", "Nature impling jar", "Magpie impling jar", "Ninja impling jar", "Dragon impling jar", "Crystal impling jar", "Lucky impling jar"])
      api.onItemAction(name, { Loot: Catching.loot });
    for (const name of ["Ferret", "Swamp lizard", "Orange salamander", "Red salamander", "Black salamander", "Tecu salamander", "Immature tecu salamander"])
      api.onItemAction(name, { Release: Runtime.release });
    for (const name of ["Imp-in-a-box(2)", "Imp-in-a-box(1)"])
      api.onItemAction(name, { "Bank-all": MagicBoxes.explain, Bank: MagicBoxes.open, "Talk-to": MagicBoxes.explain, Release: MagicBoxes.release });
    api.onObjectInteraction("Hole", { Inspect: Runtime.inspect, "Build-trap": Crabs.build });
    api.onObjectInteraction("Crab trap (empty)", { Bait: Crabs.bait });
    for (const name of ["Crab trap (baited)", "Crab trap (full)"]) api.onObjectInteraction(name, { Empty: Crabs.empty });
    api.onNpcInteraction("Ceto", { Pay: Ceto.pay });
    api.onObjectInteraction("Tunnel", { Enter: Ceto.tunnelEnter, Pay: Ceto.tunnelPay });
    api.onNpcDialogueCondition(Ceto.condition);
    api.onCustomEvent("npc-dialogue:action", Ceto.action);
    api.onCustomEvent("npc-dialogue:action", Annette.action);
    api.onNpcDialogueCondition(Matthias.condition);
    api.onNpcDialogueCondition(Rumours.milestoneCondition);
    api.onCustomEvent("npc-dialogue:action", Rumours.milestoneReward);
    api.onObjectInteraction("Bookshelf", { Search: Rumours.searchLoreShelf });
    api.onCustomEvent("hunter:verity-introduction", Rumours.verityIntroduction);
    api.onCustomEvent("npc-dialogue:action", Matthias.action);
    api.onCustomEvent("npc-dialogue:action", Catching.dialogueLend);
    api.onCustomEvent("npc-dialogue:action", Catching.dialogueReturn);
    api.onNpcDialogueVariant(Catching.matthiasVariant);
    api.onCustomEvent("npc-dialogue:line", Ceto.line);
    api.onNpcInteraction("Fish shoal", { Chase: DriftNets.chase });
    for (const name of ["Drift net anchors", "Drift net (full)"]) api.onObjectInteraction(name, {
      "Set up": DriftNets.setup, "Take down": DriftNets.takeDown, Harvest: DriftNets.harvest, Inspect: DriftNets.inspect });
    api.onObjectInteraction("<col=ffff00>Annette</col>", { "Talk-to": Annette.talk, Nets: Annette.nets });
    api.onInterfaceActionButton(Annette.STORED_NETS_UID, Annette.storedClick);
    api.onInterfaceActionButton(Annette.SIDE_ITEMS_UID, Annette.sideClick);
    api.onObjectInteraction("Plant door", { Navigate: DriftNets.exit });
    api.onCustomEvent("gravestones:grave-location", DriftNets.graveOutside);
    api.onCustomEvent("treasure-trails:unclaimed", DriftNets.unclaimed);
    for (const name of ["Huntmaster Gilman (Novice)", "Guild Hunter Cervus (Adept)", "Guild Hunter Ornus (Adept)",
      "Guild Hunter Aco (Expert)", "Guild Hunter Teco (Expert)", "Guild Hunter Wolf (Master)"])
      api.onNpcInteraction(name, { "Talk-to": Rumours.interact, Rumour: Rumours.rumour });
    api.onNpcInteraction("Guild Scribe Verity", { "Talk-to": Rumours.verity, "Rumour-settings": Rumours.verity });
    for (const name of ["Hunters' loot sack (basic)", "Hunters' loot sack (adept)", "Hunters' loot sack (expert)", "Hunters' loot sack (master)"])
      api.onItemAction(name, { Open: Rumours.open });
    for (const name of ["Basic quetzal whistle", "Enhanced quetzal whistle", "Perfected quetzal whistle", "Perfected quetzal whistle(i)"])
      api.onItemAction(name, { Rumour: Rumours.check });
    api.onInterfaceActionButton(MagicBoxes.FORM_INVENTORY_UID, MagicBoxes.formClick);
    api.onItemOnObject(Runtime.objectUse, { noted: false });
    api.onItemOnObject("Drift net", "<col=ffff00>Annette</col>", Annette.use, { noted: true });
    api.onItemOnItem(Runtime.itemUse, { noted: false });
    api.onItemOnPlayer(Catching.boost, { noted: false });
    api.onServerStartup(Catching.registerMixes);
    api.onItemOnNpc(Runtime.npcUse, { noted: false });
  },
};
