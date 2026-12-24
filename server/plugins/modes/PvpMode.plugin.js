const { Task } = require("../../src/main/typescript/elvarg/game/task/Task");
const { GameConstants } = require("../../src/main/typescript/elvarg/game/GameConstants");
const Presets = require("./pvp/Presets.PvpMode");

function openPresets({ player }) {
  if (player.busy?.()) {
    player.getPacketSender().sendInterfaceRemoval();
  }
  Presets.openPresetInterface(player);
  return true;
}

const OPEN_PRESETS_DELAY_TICKS = 2;
let TaskManager;
let pluginApi = null;

/** The player's respawn point (RespawnPoints.plugin.js: Edgeville, Ferox Enclave ...), else the world's spawn. */
function respawnPointOf(player) {
  const request = { player, location: null };
  pluginApi?.emitCustomEvent?.("respawn-point:location", request);
  return request.location ?? GameConstants.DEFAULT_LOCATION;
}

function isAtRespawnPoint(player) {
  const location = player?.getLocation?.();
  const respawn = respawnPointOf(player);
  if (!location || !respawn) {
    return false;
  }
  return (
    location.getX?.() === respawn.getX?.() &&
    location.getY?.() === respawn.getY?.() &&
    location.getZ?.() === respawn.getZ?.()
  );
}

class OpenPresetsAfterDeath extends Task {
  constructor(player) {
    super(OPEN_PRESETS_DELAY_TICKS, false);
    this.player = player;
  }

  execute() {
    this.stop();
    const player = this.player;
    if (!player.isRegistered?.() || player.getHitpoints?.() <= 0
        || !Presets.shouldOpenOnDeath(player) || !isAtRespawnPoint(player)) return;
    openPresets({ player });
  }
}

function openPresetsAfterDeath({ victim }) {
  if (!victim || !Presets.shouldOpenOnDeath(victim) || !Presets.canUsePresets(victim, true)) return;
  TaskManager.submit(new OpenPresetsAfterDeath(victim));
}

/**
 * Presets assume the unlocked prayers, so PvP mode hands them out without the quests and scrolls,
 * but only to an account that may load presets: an Ironman (every league character) earns them.
 * Deadeye and Mystic Vigour stay on their scrolls. Those replace Eagle Eye and Mystic Might, so
 * handing the slots out would show the new prayers to anyone who can open presets.
 */
function bypassPrayerUnlocks(event) {
  const name = event.prayer?.getPrayerName?.();
  if (name === "Eagle Eye" || name === "Mystic Might") return;
  if (Presets.accountMayUsePresets(event.player)) event.bypass = true;
}

module.exports = {
  name: "PvpMode",
  description: "Adds the ::presets and ::kits commands, opens presets after a PvP death, and lets accounts that may use presets have their prayers without the unlock quests.",
  _test: { OpenPresetsAfterDeath, isAtRespawnPoint },
  register(api) {
    pluginApi = api;
    TaskManager = api.getTaskManager();
    Presets.register(api);
    api.registerCommand("presets", openPresets, api.core.PlayerRights.NONE, "Open the presets interface");
    api.registerCommand("kits", openPresets, api.core.PlayerRights.NONE, "Open the presets interface");
    api.onPlayerDefeated(openPresetsAfterDeath);
    api.onCustomEvent("presets:open", openPresets);
    api.onCustomEvent("prayer:unlocks-bypass", bypassPrayerUnlocks);
  },
};
