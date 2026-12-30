const fs = require("fs");
const path = require("path");
const { isIP } = require("net");
const { Location } = require("../../src/main/typescript/elvarg/game/model/Location");
const { Server } = require("../../src/main/typescript/elvarg/Server");
const { GameConstants } = require("../../src/main/typescript/elvarg/game/GameConstants");
const { PlayerRights } = require("../../src/main/typescript/elvarg/game/model/rights/PlayerRights");
const { PluginManager } = require("../../src/main/typescript/elvarg/plugins/PluginManager");
// The owner's noclip flag, the same key the movement code reads (game/model/movement/Noclip.ts).
const { NOCLIP_ATTRIBUTE } = require("../../src/main/typescript/elvarg/game/model/movement/Noclip");
const { Skill } = require("../../src/main/typescript/elvarg/game/model/Skill");
const AccountActions = require("../accounts/setup/Actions.AccountSetup");
const { MagicSpellbook } = require("../../src/main/typescript/elvarg/game/model/MagicSpellbook");
const { WeaponInterfaceManager } = require("../../src/main/typescript/elvarg/game/content/combat/WeaponInterfaceManager");
const { Flag } = require("../../src/main/typescript/elvarg/game/model/Flag");
const { NPC } = require("../../src/main/typescript/elvarg/game/entity/impl/npc/NPC");
const { GameObject } = require("../../src/main/typescript/elvarg/game/entity/impl/object/GameObject");
const { Bank } = require("../../src/main/typescript/elvarg/game/model/container/impl/Bank");
const { ItemDefinition } = require("../../src/main/typescript/elvarg/game/definition/ItemDefinition");
const { CombatSpecial } = require("../../src/main/typescript/elvarg/game/content/combat/CombatSpecial");
const { Sound } = require("../../src/main/typescript/elvarg/game/Sound");
const { Sounds } = require("../../src/main/typescript/elvarg/game/Sounds");
const { Animation } = require("../../src/main/typescript/elvarg/game/model/Animation");
const { Graphic } = require("../../src/main/typescript/elvarg/game/model/Graphic");
const { Task } = require("../../src/main/typescript/elvarg/game/task/Task");
const { PlayerSave } = require("../../src/main/typescript/elvarg/game/entity/impl/player/persistence/PlayerSave");
const { DamageFormulas } = require("../../src/main/typescript/elvarg/game/content/combat/formula/DamageFormulas");
const { ServerLogger } = require("../../src/main/typescript/elvarg/util/ServerLogger");
const {
  DefinitionLoader,
} = require("../../src/main/typescript/elvarg/game/definition/loader/DefinitionLoader");
const {
  NpcSpawnDefinitionLoader,
} = require("../../src/main/typescript/elvarg/game/definition/loader/impl/NpcSpawnDefinitionLoader");
const { NpcDefinition } = require("../../src/main/typescript/elvarg/game/definition/NpcDefinition");
const { CacheDefinitions } = require("../../src/main/typescript/elvarg/game/cache/CacheDefinitions");
const { findNpcRigAnimations, getLastSequenceId } = require("../../src/main/typescript/elvarg/game/cache/NpcAnimationScanner");
const {
  ShopDefinitionLoader,
} = require("../../src/main/typescript/elvarg/game/definition/loader/impl/ShopDefinitionLoader");
const {
  ShopManager,
} = require("../../src/main/typescript/elvarg/game/model/container/shop/ShopManager");

/** Read by Mobile.ts and PlayerDeath.ts: a developer with it set takes damage and loses items on death. */
const MORTAL_DEVELOPER_ATTRIBUTE = "dev:mortal";

const ATTACK_RANGE_DEBUG_GRAPHIC = new Graphic(332, 0);
const MAX_NPC_COMMAND_SPAWNS = 20;
const MAX_NPC_TYPE_ID = 0xffff; // NPC updates encode the definition id in 16 bits.
const INFINITE_HEALTH_ATTRIBUTE = "admin:infinite-health";
const INFINITE_RUN_ENERGY_ATTRIBUTE = "admin:infinite-run-energy";
const INFINITE_PRAYER_ATTRIBUTE = "admin:infinite-prayer";
const INFINITE_RUNES_ATTRIBUTE = "admin:infinite-runes";
const INFINITE_SPECIAL_ATTRIBUTE = "admin:infinite-special";
const INVISIBLE_ATTRIBUTE = "admin:invisible";
const hiddenBeforeGodmode = new WeakMap();
const RUNE_IDS = [554, 555, 556, 557, 558, 559, 560, 561, 562, 563, 564, 565, 566, 9075, 21880, 28929];
const FULL_RUN_ENERGY = 100;
const MAX_PANEL_TEST_NPCS = 100;
const panelTestNpcs = new WeakMap();
const PanelSpawns = require("./Spawns.AdminCommands");
const {
  BROADCAST_POLL_SUFFIX,
  BROADCAST_NEWS_SUFFIX,
  prepareBroadcastMessage,
} = require("./BroadcastText.AdminCommands");
// Short forms ::setlevel takes that aren't the start of the skill's name (att, str, pray are).
const SKILL_ALIASES = new Map([
  ["hp", "hitpoints"],
  ["rc", "runecrafting"],
  ["wc", "woodcutting"],
  ["fm", "firemaking"],
  ["mage", "magic"],
]);
const NPC_SPAWN_FILE_CANDIDATES = [
  path.join(process.cwd(), "data", "definitions", "npc-spawns.json"),
];
const NPC_ANIMATION_ROLES = ["attack", "block", "death", "spawn", "other"];
const NPC_ANIMATION_FILES = Object.freeze({
  possible: path.resolve(GameConstants.DEFINITIONS_DIRECTORY, "npc-animations.json"),
  combat: path.resolve(GameConstants.DEFINITIONS_DIRECTORY, "npc-combat-defs.json"),
});
const NPC_FACING_BY_NAME = Object.freeze({
  NORTH_WEST: 5,
  NORTH: 6,
  NORTH_EAST: 7,
  WEST: 3,
  EAST: 4,
  SOUTH_WEST: 0,
  SOUTH: 1,
  SOUTH_EAST: 2,
});
const NPC_FACING_ALIASES = Object.freeze({
  N: "NORTH",
  NORTH: "NORTH",
  S: "SOUTH",
  SOUTH: "SOUTH",
  E: "EAST",
  EAST: "EAST",
  W: "WEST",
  WEST: "WEST",
  NW: "NORTH_WEST",
  NORTHWEST: "NORTH_WEST",
  NORTH_WEST: "NORTH_WEST",
  NE: "NORTH_EAST",
  NORTHEAST: "NORTH_EAST",
  NORTH_EAST: "NORTH_EAST",
  SW: "SOUTH_WEST",
  SOUTHWEST: "SOUTH_WEST",
  SOUTH_WEST: "SOUTH_WEST",
  SE: "SOUTH_EAST",
  SOUTHEAST: "SOUTH_EAST",
  SOUTH_EAST: "SOUTH_EAST",
});
const GLOW_PRESET_ATTRIBUTE = "visual:glow-preset";
const GLOW_INTENSITY_ATTRIBUTE = "visual:glow-intensity";
const GLOW_CYCLE_TASK_KEY_ATTRIBUTE = "visual:glow-cycle-task-key";
const GLOW_CYCLE_PRESETS = Object.freeze([
  "blood",
  "toxic",
  "ice",
  "gold",
  "royal",
  "infernal",
]);
const GLOW_CYCLE_STEP_TICKS = 5;
const GLOW_CYCLE_INTENSITY = 2;
const GLOW_PRESETS = Object.freeze({
  off: 0,
  none: 0,
  blood: 1,
  gold: 2,
  toxic: 3,
  ice: 4,
  royal: 5,
  infernal: 6,
});

function cancelGlowCycle(target) {
  const cycleTaskKey = target?.getAttribute?.(GLOW_CYCLE_TASK_KEY_ATTRIBUTE);
  if (!cycleTaskKey) {
    return false;
  }
  TaskManager.cancelTasks(cycleTaskKey);
  target.setAttribute?.(GLOW_CYCLE_TASK_KEY_ATTRIBUTE, null);
  return true;
}

function applyGlowState(target, glowPreset, glowIntensity) {
  target.setAttribute(GLOW_PRESET_ATTRIBUTE, glowPreset);
  target.setAttribute(GLOW_INTENSITY_ATTRIBUTE, glowIntensity);
  target.getUpdateFlag().flag(Flag.APPEARANCE);
}

function startGlowCycle(target) {
  cancelGlowCycle(target);
  const cycleTaskKey = {};
  target.setAttribute?.(GLOW_CYCLE_TASK_KEY_ATTRIBUTE, cycleTaskKey);

  let presetIndex = 0;
  const applyCurrentPreset = () => {
    const presetName = GLOW_CYCLE_PRESETS[presetIndex % GLOW_CYCLE_PRESETS.length];
    const glowPreset = GLOW_PRESETS[presetName] ?? GLOW_PRESETS.off;
    applyGlowState(target, glowPreset, GLOW_CYCLE_INTENSITY);
    presetIndex++;
  };

  applyCurrentPreset();

  TaskManager.submit(
    new (class extends Task {
      constructor() {
        super(GLOW_CYCLE_STEP_TICKS, cycleTaskKey, false);
      }

      execute() {
        if (!target?.isRegistered?.() || target.getAttribute?.(GLOW_CYCLE_TASK_KEY_ATTRIBUTE) !== cycleTaskKey) {
          this.stop();
          return;
        }
        applyCurrentPreset();
      }
    })()
  );
}

function parseIntArg(value) {
  const parsed = Number.parseInt(value, 10);
  return Number.isNaN(parsed) ? null : parsed;
}

function normalizeFacingToken(value) {
  if (typeof value !== "string") {
    return null;
  }
  const normalized = value.trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (normalized.length === 0) {
    return null;
  }
  return NPC_FACING_ALIASES[normalized] ?? null;
}

function parseFacingArg(value) {
  if (value == null) {
    return { id: -1, label: "default" };
  }
  const parsedNumeric = parseIntArg(value);
  if (parsedNumeric !== null && parsedNumeric >= -1 && parsedNumeric <= 7) {
    return {
      id: parsedNumeric,
      label: parsedNumeric === -1 ? "default" : String(parsedNumeric),
    };
  }
  const directionName = normalizeFacingToken(value);
  if (!directionName) {
    return null;
  }
  return { id: NPC_FACING_BY_NAME[directionName], label: directionName.toLowerCase() };
}

function resolveNpcSpawnFileForWrite() {
  for (const candidate of NPC_SPAWN_FILE_CANDIDATES) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return NPC_SPAWN_FILE_CANDIDATES[0];
}

function appendPersistentNpcSpawn(spawnEntry) {
  const file = resolveNpcSpawnFileForWrite();
  const directory = path.dirname(file);
  fs.mkdirSync(directory, { recursive: true });

  let existing = [];
  if (fs.existsSync(file)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
      if (Array.isArray(parsed)) {
        existing = parsed;
      }
    } catch (error) {
      throw new Error(`Failed to parse npc spawns file (${file}): ${error?.message ?? error}`);
    }
  }

  existing.push(spawnEntry);
  fs.writeFileSync(file, `${JSON.stringify(existing, null, 2)}\n`, "utf8");
  return file;
}

function parseCsvArgs(parts, start = 1) {
  return parts
    .slice(start)
    .join(" ")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0);
}

function commandTail(raw, parts) {
  return raw.substring(parts[0].length).trim();
}

function normalizePlayerCommandName(value) {
  if (typeof value !== "string") {
    return "";
  }
  return value.trim().replace(/^\[+|\]+$/g, "");
}

function resolvePlayerByCommandTail(raw, parts) {
  return findOnlinePlayer(commandTail(raw, parts));
}

/** The online player with this name, or else the only one whose name starts with it. */
function findOnlinePlayer(name) {
  const targetName = normalizePlayerCommandName(name);
  if (!targetName) {
    return null;
  }
  const exact = World.getPlayerByName(targetName);
  if (exact) {
    return exact;
  }

  const formatted = String(targetName).trim().toLowerCase();
  let prefixMatch = null;
  let prefixCount = 0;
  World.getPlayers().forEach((player) => {
    const username = player?.getUsername?.();
    if (typeof username !== "string" || username.length === 0) {
      return;
    }
    const candidate = username.toLowerCase();
    if (candidate === formatted) {
      prefixMatch = player;
      prefixCount = 1;
      return;
    }
    if (candidate.startsWith(formatted)) {
      prefixMatch = player;
      prefixCount++;
    }
  });

  return prefixCount === 1 ? prefixMatch : null;
}

function ownerOrDev(player) {
  const rights = player?.getRights?.();
  return rights === PlayerRights.OWNER || rights === PlayerRights.DEVELOPER;
}

function devOnly(player) {
  return player?.getRights?.() === PlayerRights.DEVELOPER;
}

function validateNpcSpawn(player, id) {
  if (!Number.isInteger(id) || id < 0 || id > MAX_NPC_TYPE_ID || CacheDefinitions.hasDefinition("npc", id) !== true) {
    player.sendMessage(`NPC ${id} is not loaded in this world. For custom NPCs, save your changes, restart the world and reconnect, then try again.`);
    return false;
  }
  return true;
}

function spawnNpcs(player, id, amount = 1, onSpawn = null, xOffset = 0, yOffset = 0, locations = null) {
  if (!validateNpcSpawn(player, id)) return 0;
  const origin = player.getLocation().clone();
  origin.add(xOffset, yOffset);
  const spawnCount = Math.min(Math.max(1, amount), MAX_NPC_COMMAND_SPAWNS);
  let spawned = 0;

  for (let i = 0; i < spawnCount; i++) {
    const spawn = locations ? locations[i].clone() : origin.clone();
    if (!locations && i > 0) {
      const offsetX = (i % 3) - 1;
      const offsetY = ((Math.floor(i / 3)) % 3) - 1;
      spawn.setX(origin.getX() + offsetX);
      spawn.setY(origin.getY() + offsetY);
    }

    const npc = NPC.create(id, spawn);
    const currentHp = npc.getHitpoints?.();
    if (!Number.isFinite(currentHp) || currentHp <= 0) {
      npc.setHitpoints(10);
    }

    // Register now so feedback reflects a real world slot, not a queue entry that can fail later.
    const npcs = World.getNpcs();
    if (!npcs.add(npc)) {
      player.sendMessage(`Cannot spawn more NPCs: the world NPC limit has been reached (${npcs.sizeReturn()}/${npcs.capacityReturn() - 1}). Remove NPCs and try again.`);
      break;
    }
    if (player.getPrivateArea()) {
      player.getPrivateArea().add(npc);
    }
    onSpawn?.(npc);
    spawned++;
  }

  if (spawned > 0) {
    const count = spawned === amount ? String(spawned) : `${spawned} of ${amount}`;
    const limit = amount > MAX_NPC_COMMAND_SPAWNS ? ` (limit: ${MAX_NPC_COMMAND_SPAWNS} per command)` : "";
    player.sendMessage(`Spawned ${count} x ${NpcDefinition.forId(id).getName()} (${id}) at ${origin.getX()},${origin.getY()},${origin.getZ()}${limit}.`);
    if (!CacheDefinitions.resolveNpc(id, player.getPacketSender())?.modelIds?.length) {
      player.sendMessage(`NPC ${id} is registered, but its current form has no visible model. Check the NPC's models and transforms.`);
    }
    if (player.getLocalNpcs().length + spawned > World.MAX_LOCAL_NPCS) {
      player.sendMessage(`You are at the nearby NPC display limit (${World.MAX_LOCAL_NPCS}); some spawns may be hidden. Remove nearby NPCs or move to a quieter area.`);
    }
  }
  return spawned;
}

function npcSpawnCommand({ player, parts }) {
  const id = parseIntArg(parts[1]);
  const amount = parts.length >= 3 ? parseIntArg(parts[2]) : 1;
  if (id === null || id < 0 || amount === null || amount < 1) {
    player.sendMessage("Usage: ::npc id [amount]");
    return true;
  }
  spawnNpcs(player, id, amount);
  return true;
}

function permanentNpcSpawnCommand({ player, parts }) {
  const id = parseIntArg(parts[1]);
  let radiusArg = null;
  let facingArg = null;
  if (parts.length >= 3) {
    const maybeRadius = parseIntArg(parts[2]);
    if (maybeRadius !== null) {
      radiusArg = maybeRadius;
      facingArg = parts.length >= 4 ? parts[3] : null;
    } else {
      facingArg = parts[2];
    }
  }
  if (id === null || id < 0) {
    player.sendMessage("Usage: ::npcperm id [radius] [north|south|east|west|0-7]");
    return true;
  }

  if (radiusArg !== null && radiusArg < 0) {
    player.sendMessage("Radius must be 0 or higher.");
    return true;
  }

  const facing = parseFacingArg(facingArg);
  if (facingArg != null && facing == null) {
    player
      .sendMessage("Invalid facing. Use north/south/east/west (or north_east etc) or -1..7.");
    return true;
  }

  if (!validateNpcSpawn(player, id)) return true;

  const location = player.getLocation();
  const spawnEntry = {
    id,
    x: location.getX(),
    y: location.getY(),
    level: location.getZ(),
    wanderRadius: radiusArg == null ? 0 : radiusArg,
    ...(facing?.id == null || facing.id < 0 ? {} : { direction: facing.id }),
  };

  let file;
  try {
    file = appendPersistentNpcSpawn(spawnEntry);
  } catch (error) {
    console.error(error);
    player.sendMessage("Failed to append persistent npc spawn.");
    return true;
  }

  const spawned = spawnNpcs(player, id, 1);
  player.sendMessage(
    `Saved permanent NPC spawn (id=${id}) to ${file} at ${location.getX()},${location.getY()},${location.getZ()} (radius=${spawnEntry.wanderRadius}, facing=${facing?.label ?? "default"}).${spawned ? "" : " It has not spawned; free capacity and use ::reloadnpcspawns to retry."}`
  );
  return true;
}

// The cache's chatbox search (clientscript 750) searches names client side and resumes the
// dialogue with what was picked - everything a spawner needs, without a server-drawn
// interface. The title tells the client which types to search and to put the spawn amounts
// on each row, so a pick arrives as "<id> <op>".
const SEARCH_SCRIPT = 750;
const SEARCH_CLOSE_SCRIPT = 138;
const ITEM_SEARCH_TITLE = "Item Search";
const NPC_SEARCH_TITLE = "NPC Search";
// Item param 403 is 1 on the Last Man Standing copies of real gear (Dragon defender 23597) and the PvP tutorial's
// crate. The item spawner hides them; Last Man Standing rewards don't carry it.
const LMS_COPY_PARAM = 403;
const SPAWN_OP_AMOUNTS = [1, 5, 10];
const SPAWN_OP_X = SPAWN_OP_AMOUNTS.length + 1;
const MAX_SPAWN_AMOUNT = 2147483647;
const spawnSearches = new WeakMap();

// The armed pick says what is searched, so a tool answering it knows it takes an id. Each pick arms a new action
// object (the input handler clears the one it called); they share a token so the open search's question stays theirs.
function armSpawnSearch(player, search, searchToken = {}) {
  player.setEnteredSyntaxAction({ search, searchToken, execute: (input) => spawnSearchPick(player, input) });
}

function openSpawnSearch(player, title, spawn, clientArgs = []) {
  spawnSearches.set(player, spawn);
  armSpawnSearch(player, title === NPC_SEARCH_TITLE ? "npc" : "item");
  player.getPacketSender().sendInterfaceScript(SEARCH_SCRIPT, [title, 0, -1, 0, ...clientArgs]);
}

function endSpawnSearch(player) {
  spawnSearches.delete(player);
  player.setEnteredSyntaxAction(null);
}

function closeSpawnSearch(player) {
  if (!spawnSearches.has(player)) {
    return;
  }
  endSpawnSearch(player);
  player.getPacketSender().sendClientScript(SEARCH_CLOSE_SCRIPT);
}

// Walking away closes it, the same as any other interface.
function closeSpawnSearchOnMove({ player }) {
  if (spawnSearches.has(player) && player.getMovementQueue()?.didMoveThisCycle?.()) {
    closeSpawnSearch(player);
  }
}

function spawnSearchPick(player, input) {
  const spawn = spawnSearches.get(player);
  const [idPart, opPart] = String(input).split(" ");
  const id = parseIntArg(idPart);
  const op = parseIntArg(opPart) ?? 1;
  if (!spawn || id === null || id < 0) {
    return;
  }
  // Re-arm: the client keeps the results open, so later picks must still reach us
  // (the input handler clears the action unless it was replaced during the call).
  const armed = player.getEnteredSyntaxAction();
  if (armed) armSpawnSearch(player, armed.search, armed.searchToken);
  if (op === SPAWN_OP_X) {
    player.setEnteredAmountAction({ execute: (amount) => spawnEnteredAmount(spawn, amount, id) });
    player.getPacketSender().sendEnterAmountPrompt("Enter the amount to spawn.");
    return;
  }
  spawn(id, SPAWN_OP_AMOUNTS[op - 1] ?? 1);
}

function spawnEnteredAmount(spawn, amount, id) {
  const requested = Math.floor(Number(amount));
  if (Number.isFinite(requested) && requested >= 1) {
    spawn(id, Math.min(requested, MAX_SPAWN_AMOUNT));
  }
}

function spawnSearchedItem(player, id, amount) {
  // Re-checked here: the pick arrives on a later tick, and this is a privileged action.
  if (!PluginManager.playerHasCommandRights(player, "items") || !CacheDefinitions.hasItem(id)) {
    return;
  }
  // Stacks are a signed 32-bit value; the container clamps and stops on a full inventory.
  player.getInventory().adds(id, amount);
  player
    .sendMessage(`Spawned ${amount} x ${ItemDefinition.forId(id)?.getName?.() ?? "item"} (${id}).`);
}

function spawnSearchedNpc(player, id, amount) {
  if (!PluginManager.playerHasCommandRights(player, "npcs")) return;
  spawnNpcs(player, id, amount);
}

function itemSearchCommand({ player }) {
  // An older client passes the extra argument on to the script, which then fails: it gets the unfiltered search.
  const canHide = player.getAttribute(PluginManager.getCoreApi().SEARCH_HIDE_PARAM_ATTRIBUTE) === true;
  openSpawnSearch(player, ITEM_SEARCH_TITLE, (id, amount) => spawnSearchedItem(player, id, amount),
    canHide ? [LMS_COPY_PARAM] : []);
  return true;
}

function npcSearchCommand({ player }) {
  openSpawnSearch(player, NPC_SEARCH_TITLE, (id, amount) => spawnSearchedNpc(player, id, amount));
  return true;
}

/** ::infrun - run energy stays full until ::infrun again or logging out. */
function masterCommand({ player }) {
  AccountActions.setAllLevels(player, true);
  return true;
}

function resetSkillsCommand({ player }) {
  AccountActions.setAllLevels(player, false);
  return true;
}

/** ::sethp <hitpoints> [npc index or name] - an NPC's hitpoints: your target's, or the nearest by name or index. */
function setNpcHpCommand({ player, parts }) {
  const hitpoints = Number(parts[1]);
  const which = parts.slice(2).join(" ").trim();
  let npc = null;
  if (/^\d+$/.test(which)) npc = World.getNpcs().get(Number(which));
  else if (which) {
    const wanted = which.toLowerCase();
    npc = World.getNpcsNear(player.getLocation(), 20, player.getPrivateArea?.() ?? null)
      .filter((candidate) => candidate.getDefinition?.()?.getName?.().toLowerCase().includes(wanted))
      .sort((a, b) => a.getLocation().getDistance(player.getLocation()) - b.getLocation().getDistance(player.getLocation()))[0] ?? null;
  } else npc = player.getCombat?.()?.getTarget?.() ?? null;
  if (!npc?.getHitpoints) {
    player.sendMessage("::sethp <hitpoints> [npc index or name]: fight it first, or name it");
    return true;
  }
  try {
    const set = AccountActions.setNpcHitpoints(npc, hitpoints);
    player.sendMessage(`${npc.getDefinition?.()?.getName?.() ?? "NPC"} hitpoints: ${set.hitpoints}/${set.max}`);
  } catch (error) {
    player.sendMessage(error.message);
  }
  return true;
}

/** ::infhp - the panel's infinite-health testing mode, on or off. */
function infiniteHealthCommand({ player }) {
  const invulnerable = !AccountActions.godmode(player, "health");
  AccountActions.setGodmode(player, "health", invulnerable);
  player.sendMessage(`Invulnerable: ${invulnerable}`);
  return true;
}

function infiniteRunEnergyCommand({ player }) {
  const infinite = !AccountActions.godmode(player, "run");
  AccountActions.setGodmode(player, "run", infinite);
  player.sendMessage(infinite
    ? "Your run energy now stays full. ::infrun again to stop."
    : "Your run energy drains as normal again.");
  return true;
}

// Plugins process after the player's movement each tick, so this tops up what that step
// drained before the tick's packets go out.
function keepRunEnergyFull({ player }) {
  if (player.getAttribute(INFINITE_RUN_ENERGY_ATTRIBUTE) === true && player.getRunEnergy() < FULL_RUN_ENERGY) {
    player.setRunEnergy(FULL_RUN_ENERGY);
    player.getPacketSender().sendRunEnergy();
  }
}

/** Read/set the existing session testing modes without impersonating a command. */
function testingModes(event) {
  const { actor, player } = event;
  // `system`: set by server code (an account setup), not by a player, so no rights apply.
  if ((!actor && event.system !== true) || !player) return;
  const { PlayerRights, PluginManager } = pluginApi.core;
  const owner = event.system === true || actor.getRights().getId() >= PlayerRights.OWNER.getId();
  const may = (command) => event.system === true || (owner && PluginManager.playerHasCommandRights(actor, command));
  event.allowed = {
    health: may("infhp"),
    run: may("infrun"),
    noclip: may("noclip"),
    ...Object.fromEntries(["prayer", "runes", "invisible", "special"].map(key => [key, may("admin")])),
  };
  event.health = player.getAttribute(INFINITE_HEALTH_ATTRIBUTE) === true;
  event.run = player.getAttribute(INFINITE_RUN_ENERGY_ATTRIBUTE) === true;
  event.noclip = player.getAttribute(NOCLIP_ATTRIBUTE) === true;
  event.prayer = player.getAttribute(INFINITE_PRAYER_ATTRIBUTE) === true;
  event.runes = player.getAttribute(INFINITE_RUNES_ATTRIBUTE) === true;
  event.invisible = player.getAttribute(INVISIBLE_ATTRIBUTE) === true;
  event.special = player.getAttribute(INFINITE_SPECIAL_ATTRIBUTE) === true;
  if (event.action !== "set") return;
  if (!Object.hasOwn(event.allowed, event.mode) || !event.allowed[event.mode] || typeof event.enabled !== "boolean") {
    event.error = "Only an owner with the corresponding command permission can change this testing mode.";
    return;
  }
  const key = { health: INFINITE_HEALTH_ATTRIBUTE, run: INFINITE_RUN_ENERGY_ATTRIBUTE, noclip: NOCLIP_ATTRIBUTE,
    prayer: INFINITE_PRAYER_ATTRIBUTE, runes: INFINITE_RUNES_ATTRIBUTE, invisible: INVISIBLE_ATTRIBUTE, special: INFINITE_SPECIAL_ATTRIBUTE }[event.mode];
  player.setAttribute(key, event.enabled ? true : null);
  if (event.mode === "run") keepRunEnergyFull({ player });
  if (event.mode === "invisible") {
    if (event.enabled && !hiddenBeforeGodmode.has(player)) hiddenBeforeGodmode.set(player, player.isAppearanceHidden());
    player.setAppearanceHidden(event.enabled || hiddenBeforeGodmode.get(player) === true);
    if (!event.enabled) hiddenBeforeGodmode.delete(player);
  }
  if (event.mode === "health" && event.enabled) {
    const skills = player.getSkillManager();
    skills.setCurrentLevels(pluginApi.core.Skill.HITPOINTS, skills.getMaxLevel(pluginApi.core.Skill.HITPOINTS));
  }
  if (event.mode === "runes") pluginApi.emitCustomEvent("magic:sync-rune-display", { player });
  keepTestingResourcesFull({ player });
  event.handled = true;
}

function bypassTestingRunes(event) {
  if (event.player.getAttribute(INFINITE_RUNES_ATTRIBUTE) === true) event.bypass = true;
}

function infiniteRuneDisplay(event) {
  if (event.player.getAttribute(INFINITE_RUNES_ATTRIBUTE) === true) event.active = true;
}

function testingPrayerDrain(player, amount) {
  return player.getAttribute?.(INFINITE_PRAYER_ATTRIBUTE) === true ? 0 : amount;
}

function testingSpecialCost(player, amount) {
  return player.getAttribute?.(INFINITE_SPECIAL_ATTRIBUTE) === true ? 0 : amount;
}

function keepTestingResourcesFull({ player }) {
  if (player.getAttribute(INFINITE_PRAYER_ATTRIBUTE) === true) {
    const skills = player.getSkillManager(), prayer = pluginApi.core.Skill.PRAYER;
    if (skills.getCurrentLevel(prayer) < skills.getMaxLevel(prayer)) skills.setCurrentLevels(prayer, skills.getMaxLevel(prayer));
  }
  if (player.getAttribute(INFINITE_SPECIAL_ATTRIBUTE) === true && player.getSpecialPercentage() < 100) {
    player.setSpecialPercentage(100);
    pluginApi.core.CombatSpecial.updateBar(player);
  }
  if (player.getAttribute(INVISIBLE_ATTRIBUTE) === true) player.setAppearanceHidden(true);
}

function resetTestingModes({ player }) {
  for (const key of [INFINITE_HEALTH_ATTRIBUTE, INFINITE_RUN_ENERGY_ATTRIBUTE, NOCLIP_ATTRIBUTE,
    INFINITE_PRAYER_ATTRIBUTE, INFINITE_RUNES_ATTRIBUTE, INFINITE_SPECIAL_ATTRIBUTE, INVISIBLE_ATTRIBUTE]) player.setAttribute(key, null);
  if (hiddenBeforeGodmode.has(player)) player.setAppearanceHidden(hiddenBeforeGodmode.get(player));
  hiddenBeforeGodmode.delete(player);
}

function activePanelNpcs(player) {
  const spawned = panelTestNpcs.get(player);
  if (spawned) for (const npc of spawned) if (!npc.isRegistered()) spawned.delete(npc);
  return spawned;
}

function removePanelNpcs({ player }) {
  const spawned = panelTestNpcs.get(player);
  const queue = pluginApi.core.World.getRemoveNPCQueue();
  let removed = 0;
  if (spawned) for (const npc of spawned) if (npc.isRegistered() && !queue.includes(npc)) {
    npc.getCombat().reset();
    queue.push(npc);
    removed++;
  }
  panelTestNpcs.delete(player);
  return removed;
}

/** NPCs created here are temporary, bounded, and tracked by their admin, never by an index. */
function testingTools(event) {
  const { actor, player } = event;
  if (!actor || !player) return;
  const { PlayerRights, PluginManager } = pluginApi.core;
  const owner = actor.getRights().getId() >= PlayerRights.OWNER.getId();
  event.allowed = { npc: owner && PluginManager.playerHasCommandRights(actor, "npc"),
    item: PlayerRights.hasAdminRights(actor) && PluginManager.playerHasCommandRights(actor, "item") };
  event.spawned = activePanelNpcs(actor)?.size ?? 0;
  if (!event.action) return;
  const itemSpawn = event.action === "spawn-items";
  if (!event.allowed[itemSpawn ? "item" : "npc"]) {
    event.error = itemSpawn ? "Admin rank and ::item permission are required." : "Owner rank and ::npc permission are required."; return;
  }
  // Planned panel spawns always originate from the authenticated actor. No client
  // coordinates or selected-player location can supply their placement.
  let locations = null;
  if (event.placement != null || itemSpawn) {
    const core = pluginApi.core;
    if (player !== actor || !actor.isRegistered() || core.World.getPlayerByName(actor.getUsername()) !== actor
      || !PlayerRights.hasAdminRights(actor) || !PluginManager.playerHasCommandRights(actor, "admin")) {
      event.error = "Reopen Admin from your own live player session."; return;
    }
    if (core.Server.isShuttingDown() || actor.isDyingReturn() || actor.getHitpoints() <= 0 || actor.isTeleportingReturn()) {
      event.error = "Wait until you are alive, have finished teleporting and the world is running."; return;
    }
    if (actor.getProfile() !== (core.GameConstants.WORLD_PROFILE ?? "main")) { event.error = "Your player is on a different world profile."; return; }
    if (!["near-actor", "under-actor"].includes(event.placement)) { event.error = "Choose Spawn 1 under me or Spawn X."; return; }
    if (!Number.isInteger(event.id) || event.id < 0 || event.id > MAX_NPC_TYPE_ID
      || (itemSpawn ? !core.CacheDefinitions.hasItem(event.id) || core.CacheDefinitions.getItem(event.id).placeholderTemplate >= 0
        : core.CacheDefinitions.hasDefinition("npc", event.id) !== true)) {
      event.error = `Choose a loaded ${itemSpawn ? "item" : "NPC"}.`; return;
    }
    try {
      locations = PanelSpawns.planLocations(core, actor, { size: itemSpawn ? 1 : core.NpcDefinition.forId(event.id).getSize(),
        count: event.amount, random: event.placement === "near-actor" });
    } catch (error) { event.error = error.message; return; }
  }
  if (event.action === "remove-npcs") event.message = `Queued ${removePanelNpcs({ player: actor })} panel test NPCs for removal.`;
  else if (itemSpawn) {
    for (const location of locations) pluginApi.core.ItemOnGroundManager.registerLocation(actor, new pluginApi.core.Item(event.id, 1), location);
    event.count = locations.length;
    event.message = `Spawned ${event.count} x ${pluginApi.core.ItemDefinition.forId(event.id).getName()} ${event.placement === "under-actor" ? "under you" : "on distinct reachable tiles within 10 tiles of you"}.`;
  }
  else if (event.action === "spawn-npcs") {
    if (!Number.isInteger(event.id) || !Number.isInteger(event.amount) || event.amount < 1 || event.amount > MAX_NPC_COMMAND_SPAWNS || !validateNpcSpawn(actor, event.id)) {
      event.error = `Choose a loaded NPC ID and a count from 1 to ${MAX_NPC_COMMAND_SPAWNS}.`; return;
    }
    if (event.spawned + event.amount > MAX_PANEL_TEST_NPCS) { event.error = `Remove your panel test NPCs before exceeding ${MAX_PANEL_TEST_NPCS}.`; return; }
    const spawned = activePanelNpcs(actor) ?? new Set();
    panelTestNpcs.set(actor, spawned);
    const count = spawnNpcs(player, event.id, event.amount, npc => {
      npc.__skipDefaultRespawn = true;
      spawned.add(npc);
    }, 0, 0, locations);
    event.count = count;
    event.message = locations ? `Spawned ${count}/${event.amount} test NPCs ${event.placement === "under-actor" ? "under you" : "on distinct reachable tiles within 10 tiles of you"}. Clear my NPCs removes only your panel spawns.`
      : `Spawned ${count}/${event.amount} test NPCs at ${player.getUsername()}'s location. Remove test NPCs clears only your panel spawns.`;
  } else { event.error = "Choose an available testing tool."; return; }
  event.handled = true;
}

/** ::give id [amount] player - puts items in an online player's inventory, as ::item does in yours. */
function giveItemCommand(core, { player, parts }) {
  const id = parseIntArg(parts[1]);
  // A number before the name is the amount: ::give 4151 1 5 Guys gives one whip to "5 Guys".
  const hasAmount = parts.length > 3 && /^\d+$/.test(parts[2]);
  const amount = hasAmount ? Math.min(Number(parts[2]), MAX_SPAWN_AMOUNT) : 1;
  const name = parts.slice(hasAmount ? 3 : 2).join(" ");
  if (id === null || amount < 1 || !name) {
    player.sendMessage("Usage: ::give id [amount] player");
    return true;
  }
  if (!CacheDefinitions.hasItem(id)) {
    player.sendMessage(`There is no item ${id}.`);
    return true;
  }
  const target = findOnlinePlayer(name);
  if (!target) {
    player.sendMessage(`Player ${name} is not online.`);
    return true;
  }
  // Only what fits, as ::runes does, so the container never tells the target they
  // "couldn't hold all those items" without saying who sent them.
  const given = AccountActions.giveItem(target, id, amount);
  if (given <= 0) {
    player.sendMessage(`${target.getDisplayName()}'s inventory is full.`);
    return true;
  }
  const gift = `${given} x ${ItemDefinition.forId(id)?.getName?.() ?? "item"}`;
  if (target !== player) {
    target.sendMessage(`${player.getDisplayName()} gave you ${gift}.`);
  }
  const fit = given < amount ? `; only ${given} of ${amount} fit` : "";
  player.sendMessage(`Gave ${target.getDisplayName()} ${gift} (${id})${fit}.`);
  return true;
}

/** A skill by name, by short form (hp, rc, wc, fm, mage) or by the start of one skill's name. */
function findSkill(token) {
  const wanted = String(token ?? "").toLowerCase();
  const name = SKILL_ALIASES.get(wanted) ?? wanted;
  if (!name) {
    return null;
  }
  const matches = Skill.values().filter((skill) => skill.getName().toLowerCase().startsWith(name));
  return matches.find((skill) => skill.getName().toLowerCase() === name) ?? (matches.length === 1 ? matches[0] : null);
}

/** ::setlevel skill level [player] - sets a skill's level and experience, yours or an online player's. */
function setLevelCommand({ player, parts }) {
  const skill = findSkill(parts[1]);
  const level = parseIntArg(parts[2]);
  const name = parts.slice(3).join(" ");
  if (!skill || level === null) {
    player.sendMessage("Usage: ::setlevel skill level [player]");
    return true;
  }
  const minimum = skill === Skill.HITPOINTS ? 10 : 1;
  const maximum = SkillManager.getMaxAchievingLevel(skill);
  if (level < minimum || level > maximum) {
    player.sendMessage(`${skill.getName()} can be set from ${minimum} to ${maximum}.`);
    return true;
  }
  const target = name ? findOnlinePlayer(name) : player;
  if (!target) {
    player.sendMessage(`Player ${name} is not online.`);
    return true;
  }
  // What ::master does to every skill, for this one: boosts and drains go too.
  AccountActions.setLevel(target, skill, level);
  AccountActions.refreshLook(target);
  if (target !== player) {
    target.sendMessage(`${player.getDisplayName()} set your ${skill.getName()} level to ${level}.`);
  }
  player.sendMessage(`Set ${target.getDisplayName()}'s ${skill.getName()} level to ${level}.`);
  return true;
}

function getNpcCachedAnimations(npc) {
  return [...new Set([
    npc?.idleSeqId,
    npc?.walkSeqId,
    npc?.walkBackSeqId,
    npc?.walkLeftSeqId,
    npc?.walkRightSeqId,
    npc?.turnLeftSeqId,
    npc?.turnRightSeqId,
    npc?.runSeqId,
    npc?.runBackSeqId,
    npc?.runLeftSeqId,
    npc?.runRightSeqId,
  ].filter((id) => Number.isInteger(id) && id >= 0 && id < 65535))];
}

function getNpcPossibleAnimations(npcId, file = NPC_ANIMATION_FILES.possible) {
  let cached = [];
  try {
    cached = getNpcCachedAnimations(CacheDefinitions.getNpc(npcId));
  } catch {
    // The cache is not available in offline tooling; use the collected fallback.
  }
  const source = JSON.parse(fs.readFileSync(file, "utf8"));
  const possible = source?.[String(npcId)];
  const observed = Array.isArray(possible)
    ? possible.filter((id) => Number.isInteger(id) && id >= 0 && id < 65535)
    : [];
  return [...new Set([...observed, ...cached])];
}

function getNpcIdsWithSamePossibleAnimations(npcId, file = NPC_ANIMATION_FILES.possible) {
  const source = JSON.parse(fs.readFileSync(file, "utf8"));
  const possible = source?.[String(npcId)];
  if (!Array.isArray(possible)) {
    return [npcId];
  }
  return Object.entries(source)
    .filter(([id, candidate]) =>
      Number.isInteger(Number(id)) &&
      Array.isArray(candidate) &&
      candidate.length === possible.length &&
      candidate.every((animationId, index) => animationId === possible[index])
    )
    .map(([id]) => Number(id));
}

function writeNpcCombatAnimations(npcIds, animations, file = NPC_ANIMATION_FILES.combat, name = null) {
  const definitions = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!definitions || typeof definitions !== "object" || !definitions.npcs || typeof definitions.npcs !== "object") {
    throw new Error("Invalid npc-combat-defs.json");
  }

  for (const npcId of Array.isArray(npcIds) ? npcIds : [npcIds]) {
    const key = String(npcId);
    const current = definitions.npcs[key] ?? {};
    const npcName = typeof name === "function" ? name(npcId) : name;
    definitions.npcs[key] = {
      ...current,
      name: typeof npcName === "string" && npcName.trim().length > 0 ? npcName : current.name ?? `NPC ${npcId}`,
      anims: { ...(current.anims ?? {}), ...animations },
    };
  }
  fs.writeFileSync(file, `${JSON.stringify(definitions, null, 2)}\n`, "utf8");
}

function applyNpcCombatAnimations(npcIds, animations, definitionForId = (id) => NpcDefinition.definitions.get(id)) {
  const fields = { attack: "attackAnim", block: "defenceAnim", death: "deathAnim", spawn: "spawnAnim" };
  for (const npcId of Array.isArray(npcIds) ? npcIds : [npcIds]) {
    const definition = definitionForId(npcId);
    if (!definition) continue;
    for (const [role, field] of Object.entries(fields)) {
      if (Number.isInteger(animations[role])) definition[field] = animations[role];
    }
  }
}

function normalizeNpcAnimationProperty(value) {
  const property = String(value ?? "").trim();
  return /^[A-Za-z][A-Za-z0-9_]*$/.test(property) ? property : null;
}

function loopNpcAnimation(npc, animationId, key, resetFirst = true) {
  TaskManager.cancelTasks(key);
  npc.performAnimation(resetFirst ? Animation.DEFAULT_RESET_ANIMATION : new Animation(animationId));
  let playNext = resetFirst;
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(resetFirst ? 1 : 5, key);
    }

    execute() {
      npc.performAnimation(playNext ? new Animation(animationId) : Animation.DEFAULT_RESET_ANIMATION);
      playNext = !playNext;
      this.setDelay(playNext ? 1 : 5);
    }
  })());
}

function startNpcAnimationQuestionnaire(api, player, npcId, possibleAnimations) {
  let npc = null;
  spawnNpcs(player, npcId, 1, (spawned) => {
    npc = spawned;
    // Keep the test dummy passive so it does not attack while animating.
    npc.getDefinition().aggressive = false;
  }, 1);
  if (!npc) return;

  const assignments = {};
  const animationLoopKey = {};
  let index = 0;
  const ask = (animationId) => {
    api.sendMultiChatboxPrompt(
      player,
      "Which animation is this?",
      ...NPC_ANIMATION_ROLES.flatMap((role) => [role, () => {
        if (role !== "other") {
          assignments[role] = animationId;
          next();
          return;
        }
        player.setEnteredSyntaxAction({
          execute: (rawInput) => {
            const property = normalizeNpcAnimationProperty(rawInput);
            if (!property) {
              player.sendMessage("Enter a property name using letters, numbers, and underscores.");
              ask(animationId);
              return;
            }
            assignments[property] = animationId;
            next();
          },
        });
        player.getPacketSender().sendEnterInputPrompt("Enter animation property name.");
      }])
    );
  };
  const next = () => {
    if (index >= possibleAnimations.length) {
      TaskManager.cancelTasks(animationLoopKey);
      npc.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
      const matchingNpcIds = getNpcIdsWithSamePossibleAnimations(npcId);
      writeNpcCombatAnimations(
        matchingNpcIds,
        assignments,
        NPC_ANIMATION_FILES.combat,
        (matchingNpcId) => NpcDefinition.forId(matchingNpcId)?.getName?.()
      );
      applyNpcCombatAnimations(matchingNpcIds, assignments);
      player.sendMessage(`Saved animation definitions for ${matchingNpcIds.length} NPC${matchingNpcIds.length === 1 ? "" : "s"} to npc-combat-defs.json.`);
      return;
    }

    const animationId = possibleAnimations[index++];
    loopNpcAnimation(npc, animationId, animationLoopKey);
    player.sendMessage(
      `NPC ${npcId}: animation ${animationId} (${index}/${possibleAnimations.length}).`
    );
    ask(animationId);
  };

  next();
}

function startNpcAnimationScanner(api, player, npcId, possibleAnimations) {
  let npc = null;
  spawnNpcs(player, npcId, 1, (spawned) => {
    npc = spawned;
  }, 1);
  if (!npc) return;

  const animationLoopKey = {};
  const assignments = {};
  let index = 0;
  const stop = () => {
    TaskManager.cancelTasks(animationLoopKey);
    npc.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
  };
  const next = () => {
    if (index >= possibleAnimations.length) {
      save();
      return;
    }

    const animationId = possibleAnimations[index++];
    loopNpcAnimation(npc, animationId, animationLoopKey);
    player.sendMessage(`NPC ${npcId}: compatible animation ${animationId} (${index}/${possibleAnimations.length}).`);
    api.sendMultiChatboxPrompt(
      player,
      "Choose an action for this animation.",
      "Assign", () => assign(animationId),
      "Skip", next,
      "Save & stop", save
    );
  };
  const save = () => {
    stop();
    if (Object.keys(assignments).length === 0) {
      player.sendMessage("No animation assignments saved.");
      return;
    }
    const matchingNpcIds = getNpcIdsWithSamePossibleAnimations(npcId);
    writeNpcCombatAnimations(matchingNpcIds, assignments);
    applyNpcCombatAnimations(matchingNpcIds, assignments);
    player.sendMessage(`Saved ${Object.keys(assignments).join(", ")} animations for ${matchingNpcIds.length} matching NPC${matchingNpcIds.length === 1 ? "" : "s"}.`);
  };
  const assign = (animationId) => {
    api.sendMultiChatboxPrompt(
      player,
      "Which animation role is this?",
      "Attack", () => { assignments.attack = animationId; next(); },
      "Block / defence", () => { assignments.block = animationId; next(); },
      "Death", () => { assignments.death = animationId; next(); },
      "Spawn", () => { assignments.spawn = animationId; next(); }
    );
  };
  next();
}

/** Resolve an exact account or display name; destructive commands must never use prefix matching. */
function moderationTarget(raw, parts) {
  const { DisplayNames } = PluginManager.getCoreApi();
  const name = DisplayNames.key(normalizePlayerCommandName(commandTail(raw, parts)));
  const account = DisplayNames.ownerOf(name) ?? name;
  return { name: account, target: World.getPlayerByName(account) };
}

function accountPunishmentCommand({ player, raw, parts }) {
  const command = parts[0].toLowerCase();
  const { name, target } = moderationTarget(raw, parts);
  if (!name) {
    player.sendMessage(`Usage: ::${command} player`);
    return true;
  }
  const removing = command.startsWith("un");
  const mute = command.endsWith("mute");
  const status = mute ? "muted" : "banned";
  const active = PlayerPunishment[status](name);
  if (!removing && !target && !GameConstants.PLAYER_PERSISTENCE.exists(name, worldProfile())) {
    player.sendMessage(`Player ${name} does not exist.`);
    return true;
  }
  if (removing ? active : !active) {
    PlayerPunishment[command](name);
    player.sendMessage(`Player ${name} is now ${removing ? (mute ? "unmuted" : "unbanned") : status}.`);
    // "account:banned" { name }: bans here are permanent; content may follow up (a Group Ironman group's prestige).
    if (command === "ban") pluginApi?.emitCustomEvent("account:banned", { name });
    if (target && mute) target.sendMessage(removing ? "You have been unmuted." : "You have been muted.");
  } else {
    player.sendMessage(`Player ${name} ${removing ? `is not ${status}` : `is already ${status}`}.`);
  }
  if (!mute && !removing && target) target.requestLogout();
  return true;
}

function ipPunishmentCommand({ player, raw, parts }) {
  const command = parts[0].toLowerCase();
  const removing = command.startsWith("un");
  const mute = command.endsWith("mute");
  const input = commandTail(raw, parts);
  if (!input) {
    player.sendMessage(`Usage: ::${command} ${removing ? "player|ip" : "player"}`);
    return true;
  }
  const { target } = moderationTarget(raw, parts);
  const address = PlayerPunishment.canonicalIP(target?.getHostAddress() || (removing && isIP(input) ? input : ""));
  if (!isIP(address)) {
    player.sendMessage(target ? "This player has no IP address." : `Player ${input} is not online.${removing ? " Use their IP address instead." : ""}`);
    return true;
  }
  // The login IP gate has no staff exemption: your own or a proxy's loopback address would lock out you or everyone behind it.
  if (!removing && (address === PlayerPunishment.canonicalIP(player.getHostAddress()) || /^(127\.|::1$)/.test(address))) {
    player.sendMessage(`Refusing to IP ${mute ? "mute" : "ban"} ${address}: it is your own or a loopback address.`);
    return true;
  }
  const status = mute ? "muted" : "banned";
  const active = mute ? PlayerPunishment.IPMuted(address) : PlayerPunishment.IPBanned(address);
  if (removing ? active : !active) {
    if (mute) {
      if (removing) PlayerPunishment.removeMutedIP(address);
      else PlayerPunishment.addMutedIP(address);
    } else {
      if (removing) PlayerPunishment.removeBannedIP(address);
      else PlayerPunishment.addBannedIP(address);
    }
    player.sendMessage(`IP address ${address} is now ${removing ? (mute ? "unmuted" : "unbanned") : status}.`);
  } else {
    player.sendMessage(`IP address ${address} ${removing ? `is not ${status}` : `is already ${status}`}.`);
  }
  if (!mute && !removing) {
    World.getPlayers().forEach((other) => {
      if (other && PlayerPunishment.canonicalIP(other.getHostAddress()) === address) other.requestLogout();
    });
  }
  return true;
}

function kickCommand({ player, raw, parts }) {
  const { name, target } = moderationTarget(raw, parts);
  if (!name) player.sendMessage("Usage: ::kick player");
  else if (!target) player.sendMessage(`Player ${name} is not online.`);
  else {
    target.requestLogout();
    player.sendMessage(`Disconnected player ${name}.`);
  }
  return true;
}

/** The character a name means on this world: the one every login here gets (the league character on a league world, docs/leagues.md). */
function worldProfile() {
  return GameConstants.WORLD_PROFILE;
}

function resolveSaveFilePathForUsername(username) {
  const persistence = GameConstants.PLAYER_PERSISTENCE;
  if (persistence && typeof persistence.resolveFilePath === "function") {
    return persistence.resolveFilePath(username, worldProfile());
  }
  return null;
}

class UpdateTask extends Task {
  constructor(ticks, fn) {
    super(ticks);
    this.fn = fn;
  }

  execute() {
    this.fn();
    this.stop();
  }
}

function commandMessage(raw, base) {
  const stripped = String(raw ?? "").replace(/^[:/]+/, "").trim();
  if (stripped.length <= base.length) {
    return "";
  }
  return stripped.slice(base.length).trim();
}

function sendBroadcast(player, message) {
  player.getPacketSender().sendTypedMessage(pluginApi.core.ChatType.BROADCAST, message);
}

function preparedBroadcast(player, raw, base, usage, suffix) {
  const typed = commandMessage(raw, base);
  if (!typed) {
    player.sendMessage(usage);
    return "";
  }
  const prepared = prepareBroadcastMessage(typed, suffix);
  if (prepared.error) {
    player.sendMessage(prepared.error);
    return "";
  }
  return prepared.message;
}

function broadcastToWorld(message) {
  World.getPlayers().forEach((other) => {
    if (other) {
      sendBroadcast(other, message);
    }
  });
}

function broadcastCommand({ player, raw, base }) {
  const message = preparedBroadcast(player, raw, base, "Usage: ::broadcast message");
  if (!message) {
    return true;
  }
  broadcastToWorld(message);
  player.sendMessage("Broadcast sent.");
  return true;
}

function broadcastMeCommand({ player, raw, base }) {
  const message = preparedBroadcast(player, raw, base, "Usage: ::broadcastme message");
  if (!message) {
    return true;
  }
  sendBroadcast(player, message);
  return true;
}

function broadcastPollCommand({ player, raw, base }) {
  const message = preparedBroadcast(player, raw, base, "Usage: ::broadcastpoll message", BROADCAST_POLL_SUFFIX);
  if (!message) {
    return true;
  }
  broadcastToWorld(message);
  player.sendMessage("Poll broadcast sent.");
  return true;
}

function broadcastNewsCommand({ player, raw, base }) {
  const message = preparedBroadcast(player, raw, base, "Usage: ::broadcastnews message", BROADCAST_NEWS_SUFFIX);
  if (!message) {
    return true;
  }
  broadcastToWorld(message);
  player.sendMessage("Newspost broadcast sent.");
  return true;
}

let World;
let SkillManager;
let ObjectManager;
let CombatFactory;
let TaskManager;
let RegionManager;
let PlayerPunishment;
let pluginApi;

module.exports = {
  name: "AdminCommands",
  description: "Staff commands: teleporting, items and spawns, levels, kicks, mutes and bans, reloading data, and logging and debug tools.",
  register(api) {
    World = api.getWorld();
    SkillManager = api.getSkillManager();
    ObjectManager = api.getObjectManager();
    CombatFactory = api.getCombatFactory();
    TaskManager = api.getTaskManager();
    RegionManager = api.getRegionManager();
    PlayerPunishment = api.getPlayerPunishment();
    pluginApi = api;
    AccountActions.init(api.core);
    api.registerCommand("tele", ({ player, parts }) => {
      if (parts.length < 3 || parts.length > 4) {
        player.sendMessage("Usage: ::tele x y [z]");
        return true;
      }
      const x = parseIntArg(parts[1]);
      const y = parseIntArg(parts[2]);
      const z = parts.length === 4 ? parseIntArg(parts[3]) : player.getLocation().getZ();
      if (x === null || y === null || z === null) {
        player.sendMessage("Usage: ::tele x y [z]");
        return true;
      }
      AccountActions.moveTo(player, x, y, z);
      return true;
    }, PlayerRights.ADMINISTRATOR, "Teleport to coordinates");

    // Developers take no damage; this turns it on (and off again) to test fights for real.
    api.registerCommand("mortal", ({ player }) => {
      const mortal = player.getAttribute(MORTAL_DEVELOPER_ATTRIBUTE) !== true;
      player.setAttribute(MORTAL_DEVELOPER_ATTRIBUTE, mortal ? true : null);
      player.sendMessage(mortal
        ? "You now take damage and lose items on death, like any player. ::mortal again to stop."
        : "You no longer take damage, and keep everything on death.");
      return true;
    }, PlayerRights.DEVELOPER, "Toggle taking damage and losing items on death as a developer (this session)");

    api.registerCommand("coords", ({ player }) => {
      const location = player.getLocation();
      player.sendMessage(`Coords: ${location.getX()}, ${location.getY()}, ${location.getZ()}`);
      return true;
    }, PlayerRights.ADMINISTRATOR, "Show your coordinates");

    api.registerCommand("glow", ({ player, raw, parts }) => {
      const presetToken = String(parts[1] ?? "").trim().toLowerCase();
      if (!presetToken) {
        player
          .sendMessage("Usage: ::glow off|blood|gold|toxic|ice|royal|infernal|cycle [1-5] [player]");
        return true;
      }

      if (presetToken === "cycle") {
        cancelGlowCycle(player);
        startGlowCycle(player);
        player.sendMessage("You are now cycling through the killstreak glows every 3 seconds.");
        return true;
      }

      let glowPreset = GLOW_PRESETS[presetToken];
      if (glowPreset === undefined) {
        const parsedPreset = parseIntArg(presetToken);
        if (parsedPreset === null || parsedPreset < 0 || parsedPreset > 6) {
          player.sendMessage("Glow presets: off, blood, gold, toxic, ice, royal, infernal, cycle");
          return true;
        }
        glowPreset = parsedPreset;
      }

      let glowIntensity = 5;
      let target = player;
      const rawTail = commandTail(raw, parts);
      let targetTail = rawTail.substring(presetToken.length).trim();
      if (targetTail.length > 0) {
        const firstTailToken = String(targetTail.split(/\s+/)[0] ?? "").trim();
        const parsedIntensity = parseIntArg(firstTailToken);
        if (parsedIntensity !== null) {
          if (parsedIntensity < 1 || parsedIntensity > 5) {
            player.sendMessage("Glow intensity must be between 1 and 5.");
            return true;
          }
          glowIntensity = parsedIntensity;
          targetTail = targetTail.substring(firstTailToken.length).trim();
        }
      }
      if (targetTail.length > 0) {
        target = resolvePlayerByCommandTail(`glow ${targetTail}`, ["glow"]);
        if (!target) {
          player.sendMessage(`Player ${targetTail} is not online.`);
          return true;
        }
      }

      cancelGlowCycle(target);
      applyGlowState(target, glowPreset, glowIntensity);

      const targetLabel = target === player ? "You" : target.getDisplayName();
      const presetLabel =
        Object.keys(GLOW_PRESETS).find((key) => GLOW_PRESETS[key] === glowPreset && key !== "none") ??
        String(glowPreset);
      player.sendMessage(
        `${targetLabel} ${
          glowPreset === 0
            ? "no longer have a glow"
            : `now use ${presetLabel} glow at intensity ${glowIntensity}`
        }.`
      );
      return true;
    }, PlayerRights.ADMINISTRATOR, "Set glow");

    api.registerCommand("teleto", ({ player, raw, parts }) => {
      const target = resolvePlayerByCommandTail(raw, parts);
      if (!target) {
        player.sendMessage("Usage: ::teleto [playername]");
        return true;
      }
      player.moveTo(target.getLocation().clone());
      return true;
    }, PlayerRights.ADMINISTRATOR, "Teleport to a player");

    api.registerCommand("teletome", ({ player, raw, parts }) => {
      const target = resolvePlayerByCommandTail(raw, parts);
      if (!target) {
        player.sendMessage("Usage: ::teletome [playername]");
        return true;
      }
      target.moveTo(player.getLocation().clone());
      return true;
    }, PlayerRights.ADMINISTRATOR, "Teleport a player to you");

    api.registerCommand("kick", kickCommand, PlayerRights.OWNER, "Disconnect player");

    api.registerCommand("exit", ({ player, raw, parts }) => {
      const targetName = commandTail(raw, parts);
      const target = World.getPlayerByName(targetName);
      if (!target) {
        player.sendMessage(`Player ${targetName} is not online.`);
        return true;
      }
      if (CombatFactory.inCombat(target)) {
        player.sendMessage(`Player ${targetName} is in combat!`);
        return true;
      }
      target.getPacketSender().sendExit();
      player.sendMessage("Closed other player's client.");
      return true;
    }, PlayerRights.OWNER, "Close player client");

    api.registerCommand("copybank", ({ player, raw, parts }) => {
      const target = World.getPlayerByName(commandTail(raw, parts));
      if (!target) {
        return true;
      }
      for (let i = 0; i < Bank.TOTAL_BANK_TABS; i++) {
        player.getBank(i).resetItems();
      }
      for (let i = 0; i < Bank.TOTAL_BANK_TABS; i++) {
        for (const item of target.getBank(i).getValidItems()) {
          player.getBank(i).add(item, false);
        }
      }
      api.emitCustomEvent("persistence:save", { player, reason: "bank-copy" });
      return true;
    }, PlayerRights.OWNER, "Copy player bank");

    api.registerCommand("bank", ({ player }) => {
      player.getBank(player.getCurrentBankTab()).open();
      return true;
    }, PlayerRights.OWNER, "Open bank");

    api.registerCommand("runes", ({ player }) => {
      const inventory = player.getInventory();
      let given = 0;
      for (const rune of RUNE_IDS) {
        // Each new rune type needs its own slot; skip the ones that cannot fit
        // instead of letting the container spam "You couldn't hold all those
        // items." once per rune.
        if (!inventory.contains(rune) && inventory.getFreeSlots() <= 0) {
          continue;
        }
        inventory.adds(rune, 1000);
        given++;
      }
      player.sendMessage(
        given === RUNE_IDS.length
          ? "Spawned 1,000 of each rune type."
          : `Spawned ${given}/${RUNE_IDS.length} rune types - free up inventory space for the rest.`
      );
      return true;
    }, PlayerRights.OWNER, "Add runes");

    function registerSpellbookCommand(command, spellbook) {
      api.registerCommand(command, ({ player }) => {
        MagicSpellbook.changeSpellbook(player, spellbook, true);
        return true;
      }, PlayerRights.DEVELOPER, "Change your spellbook");
    }

    registerSpellbookCommand("normal", MagicSpellbook.NORMAL);
    registerSpellbookCommand("lunar", MagicSpellbook.LUNAR);
    registerSpellbookCommand("ancients", MagicSpellbook.ANCIENT);
    registerSpellbookCommand("arceuus", MagicSpellbook.ARCEUUS);

    api.registerCommand("master", masterCommand, PlayerRights.OWNER, "Max all skills");
    api.registerCommand("reset", resetSkillsCommand, PlayerRights.OWNER, "Reset skills");

    api.registerCommand("setlevel", setLevelCommand, PlayerRights.OWNER, "Set a skill level (skill level [player])");

    api.registerCommand("pnpc", ({ player, parts }) => {
      const id = parseIntArg(parts[1]);
      if (id === null || id < -1 || id > 65535) {
        player.sendMessage("Usage: ::pnpc npc-id (-1 to reset)");
        return true;
      }
      player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
      player.setNpcTransformationId(id);
      return true;
    }, PlayerRights.OWNER, "Transform into NPC");

    api.registerCommand("items", itemSearchCommand, PlayerRights.ADMINISTRATOR, "Open item spawner");
    api.registerCommand("npcs", npcSearchCommand, PlayerRights.OWNER, "Search and spawn NPCs");
    api.registerCommand("sethp", setNpcHpCommand, PlayerRights.OWNER, "Set an NPC's hitpoints (hitpoints [npc index or name])");
    api.onPlayerProcess(closeSpawnSearchOnMove);

    api.registerCommand("npc", npcSpawnCommand, PlayerRights.OWNER, "Spawn NPC");

    const npcAnimationCommand = ({ player, parts }) => {
      const id = parseIntArg(parts[1]);
      if (id === null || id < 0) {
        player.sendMessage("Usage: ::npcanims npc-id");
        return true;
      }

      let possibleAnimations;
      try {
        possibleAnimations = getNpcPossibleAnimations(id);
      } catch (error) {
        console.error(error);
        player.sendMessage("Unable to read NPC animations.");
        return true;
      }
      if (possibleAnimations.length === 0) {
        player.sendMessage(`No possible animations found for NPC ${id}.`);
        return true;
      }

      try {
        startNpcAnimationQuestionnaire(api, player, id, possibleAnimations);
      } catch (error) {
        console.error(error);
        player.sendMessage("Unable to start NPC animation questionnaire.");
      }
      return true;
    };
    api.registerCommand("npcanim", npcAnimationCommand, PlayerRights.OWNER, "Set NPC animations");
    api.registerCommand("npcanims", npcAnimationCommand, PlayerRights.OWNER, "Set NPC animations");

    api.registerCommand("npcanimscan", ({ player, parts }) => {
      const id = parseIntArg(parts[1]);
      if (id === null || id < 0) {
        player.sendMessage("Usage: ::npcanimscan npc-id [first-sequence last-sequence]");
        return true;
      }

      try {
        const baseAnimations = getNpcCachedAnimations(CacheDefinitions.getNpc(id));
        const minimumId = parts.length >= 4 ? parseIntArg(parts[2]) : 0;
        const maximumId = parts.length >= 4 ? parseIntArg(parts[3]) : getLastSequenceId();
        if (baseAnimations.length === 0 || minimumId === null || maximumId === null || minimumId < 0 || maximumId < minimumId) {
          player.sendMessage("Use a valid sequence range.");
          return true;
        }
        player.sendMessage(`Scanning cache animations ${minimumId}-${maximumId}...`);
        void findNpcRigAnimations(baseAnimations, minimumId, maximumId)
          .then((possibleAnimations) => {
            if (possibleAnimations.length === 0) {
              player.sendMessage(`No compatible animations found for NPC ${id} in ${minimumId}-${maximumId}.`);
              return;
            }
            startNpcAnimationScanner(api, player, id, possibleAnimations);
          })
          .catch((error) => {
            console.error(error);
            player.sendMessage("Unable to scan cache animation data.");
          });
      } catch (error) {
        console.error(error);
        player.sendMessage("Unable to scan cache animation data.");
      }
      return true;
    }, PlayerRights.OWNER, "Scan animations");

    api.registerCommand("npcperm", permanentNpcSpawnCommand, PlayerRights.OWNER, "Spawn permanent NPC");

    api.registerCommand("object", ({ player, parts }) => {
      const id = parseIntArg(parts[1]);
      const type = parts.length >= 3 ? parseIntArg(parts[2]) : 10;
      const face = parts.length >= 4 ? parseIntArg(parts[3]) : 0;
      if (id === null || type === null || face === null) {
        return true;
      }
      const gameObject = new GameObject(id, player.getLocation().clone(), type, face, player.getPrivateArea());
      ObjectManager.register(gameObject, true);
      return true;
    }, PlayerRights.OWNER, "Spawn object");

    api.registerCommand("mypos", ({ player }) => {
      player.sendMessage(player.getLocation().toString());
      return true;
    }, PlayerRights.OWNER, "Show current location");

    api.registerCommand("config", ({ player, parts }) => {
      const id = parseIntArg(parts[1]);
      const state = parseIntArg(parts[2]);
      if (id === null || state === null) {
        return true;
      }
      player.getPacketSender().sendConfig(id, state);
      player.sendMessage("Sent config");
      return true;
    }, PlayerRights.OWNER, "Send config");

    api.registerCommand("spec", ({ player, parts }) => {
      const amount = parts.length > 1 ? parseIntArg(parts[1]) : 100;
      player.setSpecialPercentage(amount ?? 100);
      CombatSpecial.updateBar(player);
      return true;
    }, PlayerRights.OWNER, "Set special energy");

    api.registerCommand("gfx", ({ player, parts }) => {
      const id = parseIntArg(parts[1]);
      if (id !== null) {
        player.performGraphic(new Graphic(id, 0));
      }
      return true;
    }, PlayerRights.OWNER, "Play graphic");

    api.registerCommand("sound", ({ player, parts }) => {
      const input = parts[1];
      if (!input) {
        player.sendMessage("Usage: ::sound <id|SOUND_NAME> [volume=1] [delay=0] [loop=1]");
        return true;
      }

      const directId = parseIntArg(input);
      const resolvedSound =
        directId !== null ? Sounds.resolveKnownSound(directId) : Sounds.resolveKnownSound(input);
      const id = resolvedSound ? resolvedSound.getId() : directId;
      if (id === null) {
        player
          .sendMessage("Unknown sound id/name. Example: ::sound 386 or ::sound MAGIC_SHORTBOW_SPECIAL");
        return true;
      }

      const volume = parts.length > 2 ? parseIntArg(parts[2]) : 1;
      const delay = parts.length > 3 ? parseIntArg(parts[3]) : 0;
      const loopType = parts.length > 4 ? parseIntArg(parts[4]) : 1;
      player
        .getPacketSender()
        .sendSoundEffect(
          id,
          Number.isInteger(loopType) ? loopType : 1,
          Number.isInteger(delay) ? delay : 0,
          Number.isInteger(volume) ? volume : 1
        );
      if (resolvedSound) {
        const soundName =
          Object.entries(Sound).find(([, value]) => value === resolvedSound)?.[0] ?? "UNKNOWN";
        player.sendMessage(`Played ${soundName} (${id}).`);
      }
      return true;
    }, PlayerRights.OWNER, "Play sound");

    api.registerCommand("anim", ({ player, parts }) => {
      const id = parseIntArg(parts[1]);
      if (id !== null) {
        player.performAnimation(new Animation(id));
      }
      return true;
    }, PlayerRights.OWNER, "Play animation");

    api.registerCommand("interface", ({ player, parts }) => {
      const id = parseIntArg(parts[1]);
      if (id !== null) {
        player.getPacketSender().sendInterface(id);
      }
      return true;
    }, PlayerRights.OWNER, "Open interface");

    api.registerCommand("chatboxinterface", ({ player, parts }) => {
      const id = parseIntArg(parts[1]);
      if (id !== null) {
        player.getPacketSender().sendChatboxInterface(id);
      }
      return true;
    }, PlayerRights.OWNER, "Open chatbox interface");

    api.registerCommand("update", ({ player, parts }) => {
      const ticks = parseIntArg(parts[1]);
      if (ticks === null || ticks <= 0) {
        return true;
      }
      Server.setUpdating(true);
      for (const p of World.getPlayers()) {
        if (p) {
          // The system update packet carries whole seconds (tick = 600ms).
          p.getPacketSender().sendSystemUpdate(Math.round(ticks * 0.6));
        }
      }
      TaskManager.submit(
        new UpdateTask(ticks, () => {
          for (const p of World.getPlayers()) {
            if (p) {
              p.requestLogout();
            }
          }
          Server.getLogger().info("Update task finished!");
        })
      );
      return true;
    }, PlayerRights.OWNER, "Start server update");

    api.registerCommand("broadcast", broadcastCommand, PlayerRights.ADMINISTRATOR, "Send a yellow broadcast above the chat box to every online player");
    api.registerCommand("broadcastme", broadcastMeCommand, PlayerRights.ADMINISTRATOR, "Send a yellow broadcast above the chat box to yourself");
    api.registerCommand("broadcastpoll", broadcastPollCommand, PlayerRights.ADMINISTRATOR, "Send a yellow poll broadcast (|p) to every online player");
    api.registerCommand("broadcastnews", broadcastNewsCommand, PlayerRights.ADMINISTRATOR, "Send a yellow newspost broadcast (|4) to every online player");

    api.registerCommand("area", ({ player }) => {
      if (player.getArea()) {
        player.sendMessage("");
        player.sendMessage(`Area: ${player.getArea().constructor.name}`);
      } else {
        player.sendMessage("No area found for your coordinates.");
      }
      return true;
    }, PlayerRights.OWNER, "Show current area");

    api.registerCommand("infhp", infiniteHealthCommand, PlayerRights.OWNER, "Toggle infinite health");

    api.registerCommand("infrun", infiniteRunEnergyCommand, PlayerRights.OWNER, "Toggle infinite run energy");
    api.onPlayerProcess(keepRunEnergyFull);
    api.onPlayerProcess(keepTestingResourcesFull);
    api.onCustomEvent("admin:testing-modes", testingModes);
    api.onCustomEvent("admin:testing-tools", testingTools);
    api.onCustomEvent("magic:infinite-rune-display", infiniteRuneDisplay);
    api.onSpellRuneBypass(bypassTestingRunes);
    api.registerPrayerDrainModifier(testingPrayerDrain);
    api.registerPrayerDrainRateModifier(testingPrayerDrain);
    api.registerSpecialEnergyCostModifier(testingSpecialCost);
    api.onPlayerLogout(removePanelNpcs);
    api.onPlayerLogout(resetTestingModes);

    api.registerCommand("poisonme", ({ player, parts }) => {
      const typeToken = String(parts?.[1] ?? "super").trim().toLowerCase();
      const poisonSeverity =
        typeToken === "veryweak" || typeToken === "very_weak" || typeToken === "vw"
          ? 6
          : typeToken === "weak" || typeToken === "w"
            ? 11
            : typeToken === "mild" || typeToken === "m"
              ? 20
              : typeToken === "extra" || typeToken === "e"
                ? 25
                : typeToken === "venom" || typeToken === "v"
                  ? 12
                  : 30;

      AccountActions.poison(player, 0);
      if (typeToken === "venom" || typeToken === "v") AccountActions.venom(player, true);
      else AccountActions.poison(player, poisonSeverity);
      player.sendMessage(`Poison test applied: ${typeToken}.`);
      return true;
    }, PlayerRights.OWNER, "Apply poison");

    api.registerCommand("taskdebug", ({ player }) => {
      player.sendMessage(`Active tasks :${TaskManager.getTaskAmount()}.`);
      return true;
    }, PlayerRights.OWNER, "Show task count");

    // Toggles the owner's noclip flag (NOCLIP_ATTRIBUTE; not persisted). No packet: PlayerSession.write is a no-op.
    api.registerCommand("noclip", ({ player }) => {
      const enabling = player.getAttribute(NOCLIP_ATTRIBUTE) !== true;
      player.setAttribute(NOCLIP_ATTRIBUTE, enabling);
      player.sendMessage(enabling ? "Noclip enabled." : "Noclip disabled.");
      return true;
    }, PlayerRights.OWNER, "Toggle noclip");

    api.registerCommand("up", ({ player }) => {
      const current = player.getLocation();
      if (current.getZ() >= 3) {
        player.sendMessage("You are already on the highest plane.");
        return true;
      }
      player.moveTo(current.clone().setZ(current.getZ() + 1));
      return true;
    }, PlayerRights.OWNER, "Move up one plane at the same coordinates");

    api.registerCommand("down", ({ player }) => {
      const current = player.getLocation();
      if (current.getZ() <= 0) {
        player.sendMessage("You are already on the lowest plane.");
        return true;
      }
      player.moveTo(current.clone().setZ(current.getZ() - 1));
      return true;
    }, PlayerRights.OWNER, "Move down one plane at the same coordinates");

    api.registerCommand("save", ({ player }) => {
      GameConstants.PLAYER_PERSISTENCE.save(player);
      player.sendMessage("Queued player save.");
      return true;
    }, PlayerRights.OWNER, "Save your account");

    api.registerCommand("reprocorruptsave", ({ player, raw, parts }) => {
      const requested = commandTail(raw, parts);
      const targetName = requested.length > 0 ? requested : player.getUsername();
      if (!targetName) {
        player.sendMessage("Usage: ::reprocorruptsave [username]");
        return true;
      }

      const corruptTargetSave = (overrideJson = null) => {
        const filePath = resolveSaveFilePathForUsername(targetName);
        if (!filePath) {
          player
            .sendMessage("This command is only available with the legacy file-based save provider.");
          return;
        }
        if (!fs.existsSync(filePath)) {
          player.sendMessage(`No save file found for ${targetName} at ${filePath}.`);
          return;
        }

        const backupPath = `${filePath}.repro.bak.${Date.now()}`;
        const original = fs.readFileSync(filePath, "utf8");
        if (original.length < 4) {
          player.sendMessage(`Save file is too small to corrupt safely: ${filePath}`);
          return;
        }

        fs.writeFileSync(backupPath, original, "utf8");
        const sourceJson = overrideJson ?? original;
        const partialLength = Math.max(1, Math.floor(sourceJson.length * 0.45));
        const partialJson = sourceJson.slice(0, partialLength);
        // Simulate legacy non-atomic truncate+partial write interruption.
        const fd = fs.openSync(filePath, "w");
        try {
          fs.writeFileSync(fd, partialJson, "utf8");
          fs.fsyncSync(fd);
        } finally {
          fs.closeSync(fd);
        }

        ServerLogger.info(
          `[admin] reprocorruptsave target=${targetName} mode=partial_non_atomic file=${filePath} backup=${backupPath} bytes=${partialLength}/${sourceJson.length}`
        );

        player.sendMessage(
          `Simulated interrupted save for ${targetName}. Backup: ${backupPath}`
        );
        player.sendMessage(
          "Relog target to reproduce persistence_load_failed from partial JSON."
        );
      };

      const onlineTarget = World.getPlayerByName(targetName);
      if (onlineTarget) {
        const serializedLiveSave = JSON.stringify(PlayerSave.fromPlayer(onlineTarget), null, 2);
        player.sendMessage(
          `Forcing ${targetName} logout, then simulating interrupted non-atomic save write...`
        );
        onlineTarget.requestLogout();
        TaskManager.submit(
          new UpdateTask(2, () => {
            if (World.getPlayerByName(targetName)) {
              player.sendMessage(
                `Target ${targetName} is still online. Run ::reprocorruptsave again in a moment.`
              );
              return;
            }
            corruptTargetSave(serializedLiveSave);
          })
        );
        return true;
      }

      corruptTargetSave();
      return true;
    }, PlayerRights.OWNER, "Corrupt save test");

    api.registerCommand("saveall", ({ player }) => {
      World.savePlayers("saveall");
      player.sendMessage("Queued save for all players.");
      return true;
    }, PlayerRights.ADMINISTRATOR, "Save all players");

    api.registerCommand("cwar", ({ player, parts }) => {
      const x = parseIntArg(parts[1]);
      const y = parseIntArg(parts[2]);
      if (x === null || y === null) {
        return true;
      }
      player.getPacketSender().sendInterface(11169);
      player.getPacketSender().sendInterfaceComponentMoval(x, y, 11332);
      player.sendMessage(`Sending RedX to X=${x}, Y=${y}`);
      return true;
    }, PlayerRights.DEVELOPER, "Move clan-war interface");

    api.registerCommand("listsizes", ({ player }) => {
      player.sendMessage(
        `Players: ${Array.from(World.getPlayers()).length}, NPCs: ${World.getNpcs().sizeReturn()}, Objects: ${World.getObjects().length}, GroundItems: ${World.getItems().length}.`
      );
      return true;
    }, PlayerRights.OWNER, "Show world counts");

    const attackRangeFn = ({ player, parts }) => {
      const distance = parts.length === 2 ? parseIntArg(parts[1]) : CombatFactory.getMethod(player).attackDistance(player);
      if (distance === null) {
        return true;
      }
      const playerLocation = player.getLocation().clone();
      const start = player.getLocation().clone().translate(-(distance + 5), -(distance + 5), 0);
      const end = player.getLocation().clone().translate(distance + 5, distance + 5, 0);
      const deltas = new Set();

      for (let x = start.getX(); x <= end.getX(); x++) {
        for (let y = start.getY(); y <= end.getY(); y++) {
          const tile = new Location(x, y);
          if (tile.getDistance(playerLocation) !== distance) {
            continue;
          }
          deltas.add(Location.delta(playerLocation, tile));
          player.getPacketSender().sendGraphic(ATTACK_RANGE_DEBUG_GRAPHIC, tile);
        }
      }

      if (devOnly(player)) {
        console.log(`Deltas for distance of ${distance}:`);
        console.log(deltas);
      }
      return true;
    };

    api.registerCommand("atkrange", attackRangeFn, PlayerRights.OWNER, "Show attack range");
    api.registerCommand("attackrange", attackRangeFn, PlayerRights.OWNER, "Show attack range");

    api.registerCommand("item", ({ player, parts }) => {
      const id = parseIntArg(parts[1]);
      const amount = parts.length > 2 ? parseIntArg(parts[2]) : 1;
      if (id === null || amount === null || id < 0 || amount <= 0) {
        player.sendMessage("Usage: ::item id [amount]");
        return true;
      }
      const cappedAmount = Math.min(amount, Number.MAX_SAFE_INTEGER);
      AccountActions.addItem(player, id, cappedAmount);
      player.sendMessage(`Spawned item ${id} x${cappedAmount}.`);
      return true;
    }, PlayerRights.ADMINISTRATOR, "Spawn an item");

    api.registerCommand("give", giveItemCommand.bind(null, api.core), PlayerRights.ADMINISTRATOR, "Give a player an item (id [amount] player)");

    api.registerCommand("clearinv", ({ player }) => {
      AccountActions.clear(player, "inventory");
      player.sendMessage("Your inventory has been cleared.");
      api.emitCustomEvent("persistence:save", { player, reason: "inventory-clear" });
      return true;
    }, PlayerRights.ADMINISTRATOR, "Clear your inventory");

    api.registerCommand("unlockprayers", ({ player, parts }) => {
      const { PrayerData } = api.core;
      const prayer = [PrayerData.PRESERVE, PrayerData.RIGOUR, PrayerData.AUGURY][parseIntArg(parts[1])];
      api.emitCustomEvent("prayer:unlock", { player, prayer });
      return true;
    }, PlayerRights.OWNER, "Unlock prayer");

    api.registerCommand("gesell", ({ player, parts }) => {
      const id = parseIntArg(parts[1]);
      if (id === null) {
        return true;
      }
      const def = ItemDefinition.forId(id);
      player
        .getPacketSender()
        .sendItemOnInterfaces(24780, id, 1)
        .sendString(def.getName(), 24769)
        .sendString(def.getExamine(), 24770);
      return true;
    }, PlayerRights.OWNER, "Preview Grand Exchange item");

    api.registerCommand("flood", ({ player, parts }) => {
      const amount = parseIntArg(parts[1]);
      if (amount !== null) {
        Server.getFlooder().login(amount);
      }
      return true;
    }, PlayerRights.OWNER, "Start login flood");

    api.registerCommand("reloadpunishments", ({ player }) => {
      PlayerPunishment.init();
      player.sendMessage("Reloaded");
      return true;
    }, PlayerRights.OWNER, "Reload punishments");

    api.registerCommand("reloadshops", ({ player }) => {
      try {
        const loaded = new ShopDefinitionLoader().load();
        const shopCount = ShopManager.reload();
        if (loaded === false) {
          player.sendMessage(
            "Some plugin shop definition sources failed to reload."
          );
        }
        player.sendMessage(`Reloaded shops (${shopCount}).`);
      } catch (error) {
        console.error(error);
        player.sendMessage("Error reloading shops.");
      }
      return true;
    }, PlayerRights.OWNER, "Reload shops");

    api.registerCommand("shop", ({ player, parts }) => {
      const shopId = parseIntArg(parts[1]);
      if (shopId === null || shopId < 0) {
        player.sendMessage("Usage: ::shop [id]");
        return true;
      }
      if (!ShopManager.open(player, shopId)) {
        player.sendMessage(`Shop ${shopId} does not exist.`);
      }
      return true;
    }, PlayerRights.OWNER, "Open a shop for testing");

    api.registerCommand("reloadnpcspawns", ({ player }) => {
      try {
        const loader = new NpcSpawnDefinitionLoader();
        const loaded = loader.load();
        if (loaded === false) {
          player.sendMessage("Error reloading npc spawns.");
          return true;
        }

        const source = DefinitionLoader.getSourceNames(
          NpcSpawnDefinitionLoader.DEFINITION_TYPE
        ).join("+") || "none";
        player.sendMessage(`Reloaded npc spawns from: ${source}.`);
      } catch (error) {
        console.error(error);
        player.sendMessage("Error reloading npc spawns.");
      }
      return true;
    }, PlayerRights.OWNER, "Reload NPC spawns");

    api.registerCommand("reloadnpcdefs", ({ player }) => {
      player.sendMessage("Reloaded npc defs.");
      return true;
    }, PlayerRights.OWNER, "Reload NPC definitions");

    api.registerCommand("logstatus", ({ player }) => {
      const levels = ServerLogger.getEnabledLevels().join(",") || "(none)";
      const enabledTypes = ServerLogger.getEnabledTypes().join(",") || "(none)";
      const disabledTypes = ServerLogger.getDisabledTypes().join(",") || "(none)";
      player.sendMessage(`Log levels: ${levels}`);
      player.sendMessage(`Enabled types: ${enabledTypes}`);
      player.sendMessage(`Disabled types: ${disabledTypes}`);
      return true;
    }, PlayerRights.DEVELOPER, "Show log settings");

    api.registerCommand("loglevels", ({ player, parts }) => {
      const values = parseCsvArgs(parts, 1);
      if (values.length === 0) {
        player.sendMessage("Usage: ::loglevels debug,info,warn,error");
        return true;
      }
      const valid = values.filter((value) =>
        value === "debug" || value === "info" || value === "warn" || value === "error"
      );
      ServerLogger.setEnabledLevels(valid);
      player.sendMessage(`Updated log levels: ${valid.join(",") || "(none)"}`);
      return true;
    }, PlayerRights.DEVELOPER, "Set log levels");

    api.registerCommand("logtypeon", ({ player, parts }) => {
      const values = parseCsvArgs(parts, 1);
      if (values.length === 0) {
        player.sendMessage("Usage: ::logtypeon plugin,packet.out,world");
        return true;
      }
      const merged = new Set([...(ServerLogger.getEnabledTypes() || []), ...values]);
      ServerLogger.setEnabledTypes(Array.from(merged));
      player.sendMessage(`Enabled log types: ${Array.from(merged).join(",")}`);
      return true;
    }, PlayerRights.DEVELOPER, "Enable log types");

    api.registerCommand("logtypeoff", ({ player, parts }) => {
      const values = parseCsvArgs(parts, 1);
      if (values.length === 0) {
        player.sendMessage("Usage: ::logtypeoff plugin,packet.out,world");
        return true;
      }
      const merged = new Set([...(ServerLogger.getDisabledTypes() || []), ...values]);
      ServerLogger.setDisabledTypes(Array.from(merged));
      player.sendMessage(`Disabled log types: ${Array.from(merged).join(",")}`);
      return true;
    }, PlayerRights.DEVELOPER, "Disable log types");

    api.registerCommand("logtypeclear", ({ player, parts }) => {
      const mode = String(parts[1] || "all").toLowerCase();
      if (mode === "enabled" || mode === "all") {
        ServerLogger.setEnabledTypes([]);
      }
      if (mode === "disabled" || mode === "all") {
        ServerLogger.setDisabledTypes([]);
      }
      player.sendMessage(
        `Cleared log type filters (${mode}). Enabled: ${ServerLogger.getEnabledTypes().join(",") || "(none)"} Disabled: ${ServerLogger.getDisabledTypes().join(",") || "(none)"}`
      );
      return true;
    }, PlayerRights.DEVELOPER, "Clear log types");

    api.registerCommand("reloaditems", ({ player }) => {
      player.sendMessage("Reloaded item defs");
      return true;
    }, PlayerRights.OWNER, "Reload item definitions");

    api.registerCommand("mute", accountPunishmentCommand, PlayerRights.OWNER, "Mute player");
    api.registerCommand("unmute", accountPunishmentCommand, PlayerRights.OWNER, "Unmute player");
    api.registerCommand("ban", accountPunishmentCommand, PlayerRights.OWNER, "Ban player");
    api.registerCommand("unban", accountPunishmentCommand, PlayerRights.OWNER, "Unban player");
    api.registerCommand("ipmute", ipPunishmentCommand, PlayerRights.OWNER, "IP mute online player");
    api.registerCommand("unipmute", ipPunishmentCommand, PlayerRights.OWNER, "Remove IP mute (player or IP address)");
    api.registerCommand("ipban", ipPunishmentCommand, PlayerRights.OWNER, "IP ban online player");
    api.registerCommand("unipban", ipPunishmentCommand, PlayerRights.OWNER, "Remove IP ban (player or IP address)");

    if (!Server.PRODUCTION) {
      api.registerCommand("t", ({ player }) => {
        console.log(RegionManager.wallsExist(player.getLocation().clone(), player.getPrivateArea()));
        return true;
      }, PlayerRights.DEVELOPER, "Test wall collision");
    }
  },
  _test: {
    itemSearchCommand,
    npcSearchCommand,
    closeSpawnSearchOnMove,
    getNpcPossibleAnimations,
    getNpcCachedAnimations,
    getNpcIdsWithSamePossibleAnimations,
    normalizeNpcAnimationProperty,
    writeNpcCombatAnimations,
    applyNpcCombatAnimations,
  },
};
