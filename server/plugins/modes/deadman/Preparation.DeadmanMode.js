"use strict";

// Stat-setting preparation locks; experience lives in Experience.DeadmanMode, PvP in Attack.DeadmanMode.
const PROFILE = "deadman";
/** The world list's type bit of a Deadman world (rsprox 241/911399: flags 536870913 with the members bit); an iteration's `worldType` can say more. */
const DEADMAN_WORLD_FLAG = 1 << 29;
const PROTECTION_END_ATTRIBUTE = "deadman:protection-end-online";
const HOUR_MS = 60 * 60 * 1000;
const FIVE_MINUTES_MS = 5 * 60 * 1000;
const ONE_MINUTE_MS = 60 * 1000;
const PAGE = "Doomsayer";
const VARIANT = "deadman-mode-worlds";
const REMOVE_OPTION = "I'd like to remove my PvP protection.";
const NOW_OPTION = "Yes, remove my PvP protection right now.";
const MINUTE_OPTION = "Yes, arrange for my PvP protection to end in 1 minute.";
let api;
let modeVarbit;

function participant(player) {
  return player?.getProfile?.() === PROFILE;
}

function onlineTime(player) {
  const request = { player, milliseconds: null };
  api.emitCustomEvent("account:play-time", request);
  if (!Number.isFinite(request.milliseconds) || request.milliseconds < 0) {
    throw new Error("Deadman preparation requires the canonical online-time query");
  }
  return request.milliseconds;
}

/** The iteration's starting protection (data/iterations.json), in online time. */
function protectionMs() {
  return require("./Common.DeadmanMode").iteration(api).protectionHours * HOUR_MS;
}

function protectionEnd(player) {
  const value = player.getAttribute(PROTECTION_END_ATTRIBUTE);
  return Number.isFinite(value) && value >= 0 ? value : protectionMs();
}

function remaining(player) {
  return Math.max(0, protectionEnd(player) - onlineTime(player));
}

function login({ player }) {
  if (!participant(player)) {
    throw new Error("Deadman preparation did not obtain its isolated character profile");
  }
  // The canonical fresh profile's online clock starts at its first login. No main progress is copied.
  onlineTime(player);
  player.getPacketSender().sendVarbit(modeVarbit, 1);
  player.sendMessage("Deadman source preparation is unfinished.");
}

function blockUnqualifiedStatSetting(request) {
  request.allow = false;
  request.message = "Deadman preparation is unfinished. Skill levels cannot be set.";
}

function blockUnqualifiedPresets(request) {
  request.allow = false;
  request.message = "Deadman preparation is unfinished. Presets cannot be loaded.";
}

function queryProtection(request) {
  if (!participant(request.player)) return;
  request.remainingMilliseconds = remaining(request.player);
}

function doomsayer(event) {
  if (!participant(event.player)) return false;
  return event.definition?.getName?.() === PAGE
    || event.pages?.some((page) => page.page === PAGE);
}

function selectVariant(event) {
  if (!doomsayer(event)) return null;
  return { page: PAGE, variant: VARIANT };
}

function condition(event) {
  if (!doomsayer(event)) return null;
  const left = remaining(event.player);
  if (event.text === "No protection left:") return left === 0;
  if (event.text === "Have less than 5 minutes of protection left:") return left > 0 && left < FIVE_MINUTES_MS;
  if (event.text === "Have more than 5 minutes of protection left:") return left > FIVE_MINUTES_MS;
  return null; // At exactly five minutes neither ungrounded boundary branch is invented.
}

function choice(event) {
  if (!doomsayer(event) || (event.option !== NOW_OPTION && event.option !== MINUTE_OPTION)) return;
  // Revalidate at choice time: an old menu cannot extend or repeatedly renew a one-minute deadline.
  const now = onlineTime(event.player);
  if (protectionEnd(event.player) - now <= FIVE_MINUTES_MS) {
    event.end = true;
    event.player.sendMessage("Your protection can no longer be shortened here.");
    return;
  }
  event.player.setAttribute(PROTECTION_END_ATTRIBUTE,
    Math.min(protectionEnd(event.player), now + (event.option === NOW_OPTION ? 0 : ONE_MINUTE_MS)));
}

function removalSteps(steps) {
  for (const step of steps) {
    const option = step.options?.find((entry) => entry.text === REMOVE_OPTION);
    if (option) return option.steps;
  }
  return []; // Missing source transcript is not replaced with invented dialogue.
}

function removeProtection(event) {
  if (!participant(event.player)) return false;
  api.emitCustomEvent("npc-dialogue:start", {
    player: event.player, npc: event.npc, npcId: event.npcId,
    variant: { page: PAGE, variant: VARIANT }, exact: true, select: removalSteps,
  });
  return true;
}

/** Protected players neither attack nor are attacked, on every iteration that gives protection (Attack is permanent's). */
function protectedCombat(event) {
  const { attacker, target } = event;
  if (!attacker?.isPlayer?.() || !target?.isPlayer?.()) return;
  const remaining = (player) => {
    const request = { player, remainingMilliseconds: 0 };
    api.emitCustomEvent("deadman:protection", request);
    return request.remainingMilliseconds;
  };
  if (remaining(attacker) > 0 || remaining(target) > 0) event.allow = false;
}

module.exports = function attach(pluginApi) {
  if (pluginApi.getPluginConfig("DeadmanMode:enabled", false) !== true) return;
  api = pluginApi;
  // The experience gate (Experience.DeadmanMode) fails closed for non-Deadman profiles; installed before claiming a profile.
  // The XP rates are the permanent world's; the seasonal iterations have per-bracket tables, not built.
  if (require("./Common.DeadmanMode").includes("Experience", pluginApi)) require("./Experience.DeadmanMode")(api);
  api.onCustomEvent("skills:can-set-level", blockUnqualifiedStatSetting);
  api.onCustomEvent("presets:can-use", blockUnqualifiedPresets);
  api.setWorldProfile(PROFILE);
  const { name, worldType = { label: "DEADMAN", activity: name } } = require("./Common.DeadmanMode").iteration(pluginApi);
  api.setWorldType({ flags: DEADMAN_WORLD_FLAG, ...worldType });
  modeVarbit = api.core.CacheDefinitions.getVarbitId("deadman_mode");
  if (!Number.isInteger(modeVarbit) || modeVarbit < 0) throw new Error("Missing deadman_mode cache identity");
  api.persistAttribute(PROTECTION_END_ATTRIBUTE, protectionMs());
  api.onPlayerLogin(login);
  api.onCustomEvent("deadman:protection", queryProtection);
  // `Attack` checks protection itself and says why in a guarded town; only cover the iterations without it.
  if (!require("./Common.DeadmanMode").includes("Attack", pluginApi)) api.onCanAttack(protectedCombat);
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(condition);
  api.onCustomEvent("npc-dialogue:choice", choice);
  api.onNpcInteraction(PAGE, { "Remove-protection": removeProtection });
};
