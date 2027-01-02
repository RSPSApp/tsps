"use strict";

// Logs a bot into the world: a player with a session that has no client, its save
// loaded when it has one, a random look when it has none. Everything goes through api.core.

/** The player attribute that marks a bot (the old bots plugin never sets it). */
const SCRIPT_BOT_ATTRIBUTE = "bots:bot";
/** The core's own attribute (World, PlayerPersistence): a player whose save is not written while it is set. */
const SKIP_PERSISTENCE_ATTRIBUTE = "bot-skip-persistence";
/** Set on a bot that logged in from a save (a returning account), not a new one. */
const LOADED_ATTRIBUTE = "bots:loaded";
/** What the password hash of a saved bot account starts with; no player's does. */
const BOT_PASSWORD = "bot:";
/** The script whose pool a saved bot account belongs to. */
const POOL_ATTRIBUTE = "bots:pool";
/** The bots whose loaded save was the bots' own (ownsAccount). */
const ownAccounts = new WeakSet();

const storedPassword = (of) => String(of.getPasswordHashWithSalt?.() ?? "").trim();
/** Whether a player or a save is of the bots' own accounts, which no one logs in to. */
const hasBotPassword = (of) => storedPassword(of).startsWith(BOT_PASSWORD);

const COLOUR_RANGES = [[0, 11], [0, 15], [0, 15], [0, 5], [0, 7]];
const MALE = { head: [0, 8], beard: [10, 17], chest: [18, 25], arms: [26, 31], hands: [33, 34], legs: [36, 40], feet: [42, 43] };
const FEMALE = { head: [45, 54], beard: [-1, -1], chest: [56, 60], arms: [61, 65], hands: [67, 68], legs: [70, 77], feet: [79, 80] };

const roll = ([min, max]) => Math.floor(Math.random() * (Math.max(min, max) - Math.min(min, max) + 1)) + Math.min(min, max);

function randomLook(Appearance) {
  const gender = Math.random() < 0.5 ? 0 : 1;
  const kit = gender === 0 ? MALE : FEMALE;
  const look = new Array(13).fill(0);
  look[Appearance.GENDER] = gender;
  look[Appearance.HEAD] = roll(kit.head);
  look[Appearance.CHEST] = roll(kit.chest);
  look[Appearance.ARMS] = roll(kit.arms);
  look[Appearance.HANDS] = roll(kit.hands);
  look[Appearance.LEGS] = roll(kit.legs);
  look[Appearance.FEET] = roll(kit.feet);
  look[Appearance.BEARD] = roll(kit.beard);
  look[Appearance.HAIR_COLOUR] = roll(COLOUR_RANGES[0]);
  look[Appearance.TORSO_COLOUR] = roll(COLOUR_RANGES[1]);
  look[Appearance.LEG_COLOUR] = roll(COLOUR_RANGES[2]);
  look[Appearance.FEET_COLOUR] = roll(COLOUR_RANGES[3]);
  look[Appearance.SKIN_COLOUR] = roll(COLOUR_RANGES[4]);
  return look;
}

/** Whether a player of that name is online or logging in. */
function nameTaken(core, username) {
  const World = core.World;
  return !!World.getPlayerByName(username) ||
    World.getAddPlayerQueue().some((player) => player?.getUsername?.().toLowerCase() === username.toLowerCase());
}

/**
 * Logs a bot in at `at` ({ x, y, z }). With `persistent` its save is loaded (a returning bot, which with
 * `resume` logs in where it left) and written back on logout, as for any account; otherwise it starts fresh. Returns the player, or
 * null when the name is taken.
 */
function spawnBot(core, username, at, { persistent = true, resume = false } = {}) {
  if (nameTaken(core, username)) return null;
  // Its unsaved progress waits in a recovery file: playing on, it could no longer be restored.
  if (persistent && core.GameConstants.PLAYER_PERSISTENCE?.heldFromLogin?.(username)) return null;
  const location = new core.Location(at.x, at.y, at.z ?? 0);
  const bot = new core.Player(new core.BotPlayerSession(), location.clone());
  bot.setUsername(username);
  bot.setLongUsername(core.Misc.stringToLongBigInt(username));
  bot.setHostAddress("bot");
  bot.setAutoRetaliate(false);
  bot.setAttribute(SCRIPT_BOT_ATTRIBUTE, true);

  let loaded = false;
  let ownAccount = false;
  let savedLook = false;
  if (persistent) {
    try {
      const save = core.GameConstants.PLAYER_PERSISTENCE?.load?.(username);
      if (save && typeof save.applyToPlayer === "function") {
        const look = typeof save.getAppearance === "function" ? save.getAppearance() : save.appearance;
        savedLook = Array.isArray(look) && look.length >= 13;
        // Whose account it is, by the save itself: nothing set below can make a player's account the bots' own.
        ownAccount = hasBotPassword(save);
        save.applyToPlayer(bot);
        loaded = true;
      }
    } catch (error) {
      // Not a new account: playing on would save over the one that could not be read.
      console.error(`[Bots] could not load ${username}'s save, so it does not log in`, error);
      return null;
    }
  }
  // A bot with no save starts every persisted attribute at its default, as a new account does.
  if (!loaded) core.PlayerSave.applyAttributeDefaults(bot);
  bot.setAttribute(SCRIPT_BOT_ATTRIBUTE, true);
  // A server bot: no client, input through the SDK's client queue (Player.isPlayerBot).
  bot.setPlayerBot(true);
  if (!persistent) bot.setAttribute(SKIP_PERSISTENCE_ATTRIBUTE, true);
  // A saved bot account has no password anyone knows: a hash no typed password matches, so no one logs in as it. Only a new account
  // or one of the script pools gets it: a player's own password stays, also one from before hashing (no ":") or none yet.
  else if (!storedPassword(bot) && (!loaded || bot.getAttribute(POOL_ATTRIBUTE))) bot.setPasswordHashWithSalt(`${BOT_PASSWORD}${require("node:crypto").randomBytes(24).toString("hex")}`);
  bot.setAttribute(LOADED_ATTRIBUTE, loaded);
  if (ownAccount) ownAccounts.add(bot);
  bot.setRunning(true);
  bot.setRunEnergy(100);
  if (!savedLook) bot.getAppearance().setLookArray(randomLook(core.Appearance));
  // A returning account (resume) logs in where it left; everything else where it was asked to.
  if (!(resume && loaded)) {
    bot.setLocation(location.clone());
    bot.setLastKnownRegion(location.clone());
  } else bot.setLastKnownRegion(bot.getLocation().clone());
  bot.getUpdateFlag().flag(core.Flag.APPEARANCE);
  core.World.getAddPlayerQueue().push(bot);
  return bot;
}

/** Whether a bot plays a saved account of the bots' own: its save, as it was loaded, had the password hash no player's account has. */
function ownsAccount(player) {
  return ownAccounts.has(player);
}

/** Whether a player is a bot. */
function isScriptedBot(player) {
  return player?.isPlayerBot?.() === true && player.getAttribute?.(SCRIPT_BOT_ATTRIBUTE) === true;
}

/** "player:can-answer" { player, canAnswer }: a bot has nobody to answer what another player asks it, unless the script it runs says it does (`answersPlayers`). */
function answerForBot(query) {
  if (query.player?.isPlayerBot?.() !== true) return;
  const run = require("../player-sdk/runtime/Runner.PlayerSdk").current(query.player.getUsername?.());
  if (run?.status !== "running" || run.live?.script.answersPlayers !== true) query.canAnswer = false;
}

/** "revenant-caves:counts-as-pvp" { player, pvp }. Ours: a bot's death to no player keeps its grave, so bots don't stock the floor. */
function keepBotGrave(request) {
  if (request.player?.isPlayerBot?.() === true) request.pvp = false;
}

module.exports = { LOADED_ATTRIBUTE, POOL_ATTRIBUTE, SKIP_PERSISTENCE_ATTRIBUTE, spawnBot, answerForBot, keepBotGrave, isScriptedBot, ownsAccount, hasBotPassword, nameTaken, SCRIPT_BOT_ATTRIBUTE };
