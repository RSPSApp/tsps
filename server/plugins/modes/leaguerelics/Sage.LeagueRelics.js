/**
 * Raging Echoes' and Trailblazer Reloaded's tutor, the Sage, and Trailblazer (2020)'s Leagues Tutor (the cache's, not spawned; data/league-relics.json, league 5, 4 and 2 `sage`): the
 * Wiki's "The Sage (Raging Echoes League)" and "(Trailblazer Reloaded League)" stood in the Lumbridge Castle
 * courtyard on League worlds and gave back the items the character's relics hand out (Reloaded's also the
 * Dramen staff and the crystal of memories: the data's `items`). A world running either spawns it; the cache's NPC (14144) has only
 * Talk-to (the Sage was removed in January 2025), so Collect-items is the first choice of Talk-to here,
 * the other being the Sage's own transcript. What is owed is Collect's `owed`: each item the character's
 * relics hand out that it owns none of, carried, worn or banked, and Raging Echoes' Dramen staff every time, as many as the inventory takes.
 * The transcript's own openings (League Info, Tasks, Areas and Relics interfaces), its collect box and Reloaded's
 * "Can you help me smash vials?" (Wiki "Transcript:The Sage (Trailblazer Reloaded League)") work too.
 */
const Common = require("./Common.LeagueRelics");
const Collect = require("./Collect.LeagueRelics");
const Areas = require("../leagueareas/Interface.LeagueAreaUnlocks");
const Panels = require("../league/Panels.LeagueMode");
const RelicsInterface = require("./Interface.LeagueRelics");

const LEAGUE_TYPE_CONFIG = "league:type";

/** A league's Sage (data `sage`), or null when it has none. */
function config(type) {
  return Common.data.leagues[String(type)]?.sage ?? null;
}

function isSage(npcId) {
  return [2, 4, 5].some((type) => config(type) !== null && Number(npcId) === config(type).npc);
}

/**
 * A league 2, 4 or 5 character talking to its league's Sage (2020's Leagues Tutor is the cache's Lumbridge tutor, multinpc
 * 317 shown as 316: nothing is spawned for it, and only an NPC within `nearDistance` of the data's `near` tile counts).
 */
function eligible(player, npcId, npc) {
  const type = Common.leagueOf(player);
  const sage = config(type);
  if (sage === null || Number(npcId) !== sage.npc) return false;
  if (!sage.nearDistance) return true;
  const [x, y, z] = sage.near ?? sage.spawn;
  const at = npc?.getLocation?.();
  return !!at && at.getZ() === z && Math.abs(at.getX() - x) <= sage.nearDistance && Math.abs(at.getY() - y) <= sage.nearDistance;
}

/** A world running Raging Echoes or Trailblazer Reloaded (plugin config `league:type`) has the Sage in Lumbridge; Trailblazer (2020) has no `spawn`: the cache's tutor serves it. */
function spawn() {
  const type = Number(Common.api.getPluginConfig(LEAGUE_TYPE_CONFIG, 0));
  if (!config(type)?.spawn) return;
  const [x, y, z] = config(type).spawn;
  Common.api.spawnNpc({ id: config(type).npc, x, y, z, wanderRadius: 0 });
}

function say(player, text) {
  const { DialogueChainBuilder, NpcDialogue } = Common.core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new NpcDialogue(0, config(Common.leagueOf(player)).npc, text)));
}

/** Hands over what is owed and fits, once each (a second ask finds the items owned). */
function handOver(player) {
  const { DialogueChainBuilder, StatementDialogue } = Common.core;
  const type = Common.leagueOf(player);
  const messages = config(type).messages;
  const items = Collect.owed(player, type);
  if (items.length === 0) return say(player, messages.nothing);
  const inventory = player.getInventory();
  const given = [];
  for (const id of items) {
    if (inventory.getFreeSlots() < 1) break;
    inventory.adds(id, 1);
    given.push(id);
  }
  const manager = player.getDialogueManager();
  if (given.length === 0) {
    manager.startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, messages.full)));
    return;
  }
  manager.startDialogues(new DialogueChainBuilder().add(Collect.receivedBox(given, given.length === 1 ? (messages.receivedOne ?? messages.received) : messages.received)));
  if (given.length < items.length) player.sendMessage(messages.full);
}

const RECLAIM = "Can I reclaim a pet?";

/** The interfaces a tutor's transcript opens, by the words of its direction. */
const OPENS = [
  [/task/i, (player) => Common.api.emitCustomEvent("league:open-tasks", { player })],
  [/area/i, (player) => Areas.open({ player })],
  [/relic/i, (player) => RelicsInterface.open({ player })],
  [/info/i, (player) => Panels.openInfo({ player })],
];

/** "You receive some items from the Sage." and "(League Tasks interface opens.)". */
function dialogueAction(event) {
  if (!isSage(event.npcId) || Common.leagueOf(event.player) === null) return;
  if (event.kind === "message" && event.text === "You receive some items from the Sage.") {
    event.handled = true;
    event.end = true;
    handOver(event.player);
    return;
  }
  // The coins leave with the hand-over below, so the line before it does nothing on its own.
  if (event.text === "(Player loses 2,277,000 coins.)") {
    event.handled = true;
    return;
  }
  if (event.text === "a max cape and max hood") {
    event.handled = true;
    if (!sellMaxCape(event.player)) event.end = true;
    return;
  }
  if (event.action !== "open_interface") return;
  const open = OPENS.find(([words]) => words.test(event.target))?.[1];
  if (!open) return;
  event.handled = true;
  // The conversation closes first: opened next tick.
  const { player } = event;
  Common.core.TaskManager.submit(new (class extends Common.core.Task {
    execute() {
      this.stop();
      if (player.isRegistered()) open(player);
    }
  })(1));
}

/** Wiki (Transcript:The Sage): at a total level of 2,277 (every skill but Sailing, which leagues disable) she sells a max cape. */
const MAX_TOTAL = 2277;
const MAX_PRICE = 2277000;

function leagueTotal(player) {
  const { Skill } = Common.core;
  const skills = player.getSkillManager();
  return skills.getTotalLevel() - skills.getMaxLevel(Skill.SAILING);
}

/** The transcript's "(Player loses 2,277,000 coins.)" then "receives a max cape and max hood": one exchange. */
function sellMaxCape(player) {
  const { ItemIdentifiers } = Common.core;
  const inventory = player.getInventory();
  if (leagueTotal(player) < MAX_TOTAL || inventory.getFreeSlots() < 2 || inventory.getAmount(ItemIdentifiers.COINS) < MAX_PRICE) return false;
  inventory.delete(ItemIdentifiers.COINS, MAX_PRICE);
  inventory.adds(ItemIdentifiers.MAX_CAPE, 1);
  inventory.adds(ItemIdentifiers.MAX_HOOD, 1);
  return true;
}

function maxCapeCondition(player, text) {
  const coins = () => player.getInventory().getAmount(Common.core.ItemIdentifiers.COINS) >= MAX_PRICE;
  const room = () => player.getInventory().getFreeSlots() >= 2;
  if (text === "If the player has a total level of 2,277:") return leagueTotal(player) >= MAX_TOTAL;
  if (text === "If the player does not have at least two free inventory spaces:") return !room();
  if (text === "If the player doesn't have at least 2,277,000 coins in their inventory:") return !coins();
  if (text === "If the player has at least 2,277,000 coins in their inventory and at least two free inventory spaces:") return coins() && room();
  return null;
}

function smashing(player, on) {
  const request = { player, on, enabled: false };
  Common.api.emitCustomEvent("vials:auto-smash", request);
  return request.enabled;
}

function condition({ player, npcId, text }) {
  if (!isSage(npcId) || Common.leagueOf(player) === null) return null;
  if (text === "If the player does not have smashing vials enabled:") return !smashing(player);
  if (text === "If the player does have smashing vials enabled:") return smashing(player);
  // The box itself says when nothing fits.
  if (text === "If the player has insufficient inventory space:") return false;
  return maxCapeCondition(player, text);
}

/** The Sage's "You will now / no longer smash vials" line is what turns it on or off. */
function dialogueLine({ player, npcId, text }) {
  if (!isSage(npcId) || Common.leagueOf(player) === null) return;
  if (/You will now automatically smash vials/.test(text)) smashing(player, true);
  else if (/You will no longer smash vials automatically/.test(text)) smashing(player, false);
}

/** Talk-to: the collect question, or the Sage's own transcript. */
function talk({ player, npc, npcId }) {
  if (!eligible(player, npcId, npc)) return false;
  const { DialogueChainBuilder, OptionDialogue } = Common.core;
  const manager = player.getDialogueManager();
  let chosen = false;
  const menu = new OptionDialogue(0, { executeOption: (option) => {
    if (chosen || manager.getCurrent() !== menu) return;
    chosen = true;
    if (option === 1) return handOver(player);
    player.getPacketSender().sendInterfaceRemoval();
    // Pet insurance is free and the tutor hands lost pets back (the Sage transcripts, "Let's talk about pets").
    if (option === 3) return Common.api.emitCustomEvent("pets:reclaim-open", { player, npc });
    const { page } = config(Common.leagueOf(player));
    const variant = page ? { page, variant: "standard-dialogue" } : "standard-dialogue";
    Common.api.emitCustomEvent("npc-dialogue:start", { player, npc, npcId, variant, handled: false });
  } }, config(Common.leagueOf(player)).messages.ask, "Talk.", RECLAIM);
  manager.startDialogues(new DialogueChainBuilder().add(menu));
  return true;
}

/** The league tutor's "Check-pets" (NPC 15609): Pet Insurance there (rsprox 237/01107). */
function checkPets({ player, npc }) {
  if (Common.leagueOf(player) === null) return false;
  Common.api.emitCustomEvent("pets:reclaim-open", { player, npc });
  return true;
}

module.exports = function attach(api) {
  api.onServerStartup(spawn);
  api.onNpcDialogueCondition(condition);
  api.onCustomEvent("npc-dialogue:action", dialogueAction);
  api.onCustomEvent("npc-dialogue:line", dialogueLine);
  api.onNpcInteraction("The Sage", { "Talk-to": talk });
  api.onNpcInteraction("Leagues Tutor", { "Talk-to": talk, "Check-pets": checkPets });
};

Object.assign(module.exports, { isSage, spawn, handOver });
