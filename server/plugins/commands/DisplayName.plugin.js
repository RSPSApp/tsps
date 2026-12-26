const { DisplayNames } = require("../../src/main/typescript/elvarg/game/entity/impl/player/DisplayNames");
const NameChanger = require("./NameChanger.DisplayName");
const TutorialScreen = require("./TutorialScreen.DisplayName");

/**
 * ::displayname <new name> - the name other players see; the login name stays the account's key
 * (DisplayNames). OSRS rules: at most 12 characters, never "mod", a new name only every 28 days,
 * and the name given up held for its old owner for 35 days. Both periods are world.json
 * `pluginConfig` settings.
 */

const MAX_LENGTH = 12;
const DAY_MS = 24 * 60 * 60 * 1000;
const COOLDOWN_DAYS_CONFIG = "DisplayName:cooldownDays";
const HOLD_DAYS_CONFIG = "DisplayName:holdDays";
const NAME_CHANGER_BUTTON = (109 << 16) | 51; // Account: "Name Changer" in the cache.

let pluginApi = null;

/** As the login screen treats names: underscores are spaces, and spaces don't pile up. */
function cleanName(raw) {
  return String(raw ?? "").replace(/_/g, " ").trim().replace(/\s+/g, " ");
}

function days(config, fallback) {
  const value = Number(pluginApi.getPluginConfig(config, fallback));
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

function daysLeft(ms) {
  const count = Math.ceil(ms / DAY_MS);
  return `${count} day${count === 1 ? "" : "s"}`;
}

/** Ms until the player may change name again (0 when they may now). */
function cooldownLeft(player, now) {
  const changedAt = DisplayNames.entryOf(player.getUsername())?.changedAt ?? 0;
  if (!changedAt) return 0;
  return Math.max(0, changedAt + days(COOLDOWN_DAYS_CONFIG, 28) * DAY_MS - now);
}

/**
 * Why the player can't take `name` now, or null: { kind, text }, the kind being "invalid",
 * "unavailable" (a moderator's name), "taken" or "cooldown" (the name changer's answers).
 */
function problemOf(player, name, now) {
  const problem = (kind, text) => ({ kind, text });
  if (name.length < 1) return problem("invalid", "Usage: ::displayname <new name>");
  if (name.length > MAX_LENGTH) return problem("invalid", `Display names can be at most ${MAX_LENGTH} characters long.`);
  if (!/^[A-Za-z0-9 ]+$/.test(name)) return problem("invalid", "Display names can only use letters, numbers and spaces.");
  // OSRS: nobody may pass as a moderator; staff are the moderators.
  if (!player.isStaff() && name.replace(/ /g, "").toLowerCase().includes("mod")) {
    return problem("unavailable", "Display names can't contain \"mod\".");
  }
  if (name === player.getDisplayName()) return problem("taken", "That is already your display name.");
  const taken = DisplayNames.refusal(player.getUsername(), name, now);
  if (taken) return problem("taken", taken);
  const wait = cooldownLeft(player, now);
  if (wait > 0) return problem("cooldown", `You can change your display name again in ${daysLeft(wait)}.`);
  return null;
}

/** Why the player can't take `name` now (a message), or null. */
function refusal(player, name, now) {
  return problemOf(player, name, now)?.text ?? null;
}

function showDisplayName(player, now) {
  player.sendMessage(`Your display name is ${player.getDisplayName()}.`);
  const wait = cooldownLeft(player, now);
  player.sendMessage(wait > 0
    ? `You can change it again in ${daysLeft(wait)}.`
    : "Change it with ::displayname <new name>.");
}

/** True once the name is changed. */
function changeDisplayName(player, name) {
  const now = Date.now();
  // Checked again: the name may have been taken while the prompt was open.
  const problem = refusal(player, name, now);
  if (problem) {
    player.sendMessage(problem);
    return false;
  }
  const previous = player.getDisplayName();
  try {
    DisplayNames.set(player.getUsername(), name, now, days(HOLD_DAYS_CONFIG, 35) * DAY_MS);
  } catch (error) {
    console.error(`[display-name] failed to save ${player.getUsername()}'s new name`, error);
    player.sendMessage("Your display name could not be changed. Please try again later.");
    return false;
  }
  player.setDisplayName(name);
  player.sendMessage(`Your display name is now ${name}.`);
  pluginApi.emitCustomEvent("display-names:changed", { player, previous, name });
  return true;
}

function requestDisplayName(player, raw) {
  if (raw.includes("\r") || raw.includes("\n")) return true;
  const now = Date.now();
  const name = cleanName(raw);
  if (!name) return true;
  const problem = refusal(player, name, now);
  if (problem) {
    player.sendMessage(problem);
    return true;
  }
  // Wiki (Bank_PIN): changing your display name needs the PIN, as the Name Changer does.
  const pin = { player, feature: "display-name", resume: () => requestDisplayName(player, raw) };
  pluginApi.emitCustomEvent("bank-pin:guard", pin);
  if (pin.locked) return true;
  const cooldown = days(COOLDOWN_DAYS_CONFIG, 28);
  if (cooldown > 0) player.sendMessage(`You won't be able to change it again for ${daysLeft(cooldown * DAY_MS)}.`);
  pluginApi.sendMultiChatboxPrompt(
    player,
    `Change your display name to ${name}?`,
    "Yes",
    () => changeDisplayName(player, name),
    "No",
    () => {}
  );
  return true;
}

function displayNameCommand({ player, raw }) {
  if (raw.includes("\r") || raw.includes("\n")) return true;
  // Everything after the command word, which may have come as "::displayname" or "/displayname".
  const name = cleanName(raw.replace(/^\S+/, ""));
  if (!name) showDisplayName(player, Date.now());
  else requestDisplayName(player, name);
  return true;
}

NameChanger.useRules({ cleanName, problemOf, cooldownLeft, change: changeDisplayName, daysText: daysLeft });
TutorialScreen.useRules({ cleanName, problemOf });

module.exports = {
  name: "DisplayName",
  description: "The ::displayname command, setting the name other players see within the 12-character, 28-day and 35-day reservation rules, and a new account's Set display name screen.",
  config: {
    [TutorialScreen.ENABLED_CONFIG]: {
      type: "boolean", label: "New accounts set a display name", default: true,
      help: "New accounts pick their display name on the Set display name screen before designing their character. Off, they show their login name.",
    },
    "DisplayName:cooldownDays": {
      type: "number", label: "Display name change cooldown (days)", default: 28, min: 0,
      help: "Days a player waits between display name changes. 0 lets them change at any time.",
    },
    [NameChanger.SESSION_MINUTES_CONFIG]: {
      type: "number", label: "Name changer session (minutes)", default: 10, min: 1,
      help: "How long a Name Changer session lasts after Look up names, before it has to be started again.",
    },
    "DisplayName:holdDays": {
      type: "number", label: "Old display name hold (days)", default: 35, min: 0,
      help: "Days a name a player gave up stays held for its old owner.",
    },
  },
  register(api) {
    pluginApi = api;
    api.registerCommand("displayname", displayNameCommand, api.core.PlayerRights.NONE, "Change the name other players see");
    NameChanger.attach(api);
    api.onInterfaceActionButton(NAME_CHANGER_BUTTON, NameChanger.openNameChanger);
    api.onInterfaceActionButton(NameChanger.BONDS_UID, NameChanger.redeemBonds);
    api.onCustomEvent("network:plugin-message", NameChanger.receiveRequest);
    api.onCustomEvent("interface:closed", NameChanger.closed);
    api.onPlayerLogout(NameChanger.loggedOut);
    TutorialScreen.attach(api);
    api.persistAttribute(TutorialScreen.PENDING_ATTRIBUTE, false);
    api.onCustomEvent("account:initial-name", TutorialScreen.initialName);
    api.onCustomEvent("account:creation-pending", TutorialScreen.creationPending);
    api.onCustomEvent("welcome-screen:skip", TutorialScreen.skipWelcome);
    api.onPlayerLogin(TutorialScreen.login);
    api.onInterfaceActionButton(TutorialScreen.uid(TutorialScreen.COMPONENT.NAME), TutorialScreen.enterName);
    api.onInterfaceActionButton(TutorialScreen.uid(TutorialScreen.COMPONENT.LOOK_UP), TutorialScreen.lookUp);
    api.onInterfaceActionButton(TutorialScreen.uid(TutorialScreen.COMPONENT.SET_NAME), TutorialScreen.setName);
    for (const child of TutorialScreen.COMPONENT.SUGGESTION) api.onInterfaceActionButton(TutorialScreen.uid(child), TutorialScreen.setSuggestion);
    api.onCustomEvent("interface:closed", TutorialScreen.closed);
    api.onCustomEvent("account:skip-onboarding", TutorialScreen.skip);
    api.onPlayerLogout(TutorialScreen.loggedOut);
  },
};
