const { Skill } = require("../../src/main/typescript/elvarg/game/model/Skill");
const { CombatFactory } = require("../../src/main/typescript/elvarg/game/content/combat/CombatFactory");
const { Wilderness } = require("../../src/main/typescript/elvarg/game/content/wilderness/Wilderness");
const { PlayerRights } = require("../../src/main/typescript/elvarg/game/model/rights/PlayerRights");
const Presets = require("../modes/pvp/Presets.PvpMode");
const SkillGuide = require("./SkillGuide.plugin");

/**
 * On PvP worlds "Set <skill> level" is a settable stat's op 2, the left click (as since #418), so
 * the hover text says what the click does; View guide moves to op 3 (SkillGuide.MOVED_VIEW_GUIDE_OP).
 * Op 1 keeps the cache's "Toggle <skill> XP" on mobile.
 */
const SET_LEVEL_OP = 2;
/** The stats' cache events (ops 1 and 2 transmit) with op 3's, the moved View guide. */
const STAT_EVENTS = (1 << 1) | (1 << SET_LEVEL_OP) | (1 << SkillGuide.MOVED_VIEW_GUIDE_OP);
/** The Welcome Screen's play button: it mounts the gameframe again, and its tabs with it. */
const WELCOME_PLAY_BUTTON = (378 << 16) | 72;

/** This plugin's api.core, kept at register for SkillGuide.statOps and statName. */
let core;

// Skills keyed by their component in the Skills tab (interface 320).
const SKILLS = new Map([
  [1, Skill.ATTACK],
  [2, Skill.STRENGTH],
  [3, Skill.DEFENCE],
  [4, Skill.RANGED],
  [5, Skill.PRAYER],
  [6, Skill.MAGIC],
  [7, Skill.RUNECRAFTING],
  [8, Skill.CONSTRUCTION],
  [9, Skill.HITPOINTS],
  [10, Skill.AGILITY],
  [11, Skill.HERBLORE],
  [12, Skill.THIEVING],
  [13, Skill.CRAFTING],
  [14, Skill.FLETCHING],
  [15, Skill.SLAYER],
  [16, Skill.HUNTER],
  [17, Skill.MINING],
  [18, Skill.SMITHING],
  [19, Skill.FISHING],
  [20, Skill.COOKING],
  [21, Skill.FIREMAKING],
  [22, Skill.WOODCUTTING],
  [23, Skill.FARMING],
  [24, Skill.SAILING],
]);

function isDeveloper(player) {
  return player.getRights?.()?.getId?.() === PlayerRights.DEVELOPER.getId();
}

/** Why this player cannot set stats here, or null when they can. */
function blockReason(player, skill) {
  if (isDeveloper(player)) return null;
  if (!skill.canSetLevel()) return "Only Developers can set non-combat skill levels.";
  if (!Presets.isEnabled()) return "Setting skill levels requires enabled presets.";
  if (player.getEquipment().getItems().some((item) => (item?.getId?.() ?? 0) > 0)) {
    return "You must remove all of your gear to set stats.";
  }
  if (Wilderness.isIn(player)) return "You cannot set stats in the Wilderness.";
  if (CombatFactory.inCombat(player)) return "You cannot set stats while in combat.";
  if (player.busy()) return "You cannot set stats while busy.";
  return null;
}

function promptForLevel(player, skill) {
  const minimum = skill === Skill.HITPOINTS ? 10 : 1;
  player.getPacketSender().sendInterfaceRemoval();
  player.setEnteredAmountAction({
    execute: (amount) => {
      const reason = blockReason(player, skill);
      if (reason) {
        player.sendMessage(reason);
        return;
      }
      const level = Number(amount);
      if (!Number.isInteger(level) || level < minimum || level > 99) {
        player.sendMessage(`Invalid level. Please enter a level from ${minimum} to 99.`);
        return;
      }
      player.getSkillManager().setLevel(skill, level);
    },
  });
  player.getPacketSender().sendEnterAmountPrompt(`Set ${skill.getName()} Level (${minimum}-99)`);
}

/**
 * On PvP worlds (presets enabled), each stat this player may set (combat skills; every skill for
 * developers) is relabelled: op 2, the left click, is "Set <skill> level", and View guide moves to
 * op 3. IF_SETACTIONS replaces all of a stat's ops, so op 1 is the cache's own (SkillGuide.statOps).
 *
 * Script 393 draws the stats' ops as the Skills tab loads, starting with if_clearops, so this is
 * sent once the tab is mounted (after login, the Welcome Screen's play button, or a tab mounted
 * again) and whenever the Skills tab is opened, for a script that loaded late (a cold browser
 * cache) or ran again.
 */
function labelSetLevel(player) {
  if (!Presets.isEnabled()) return;
  const sender = player.getPacketSender();
  for (const [childId, skill] of SKILLS) {
    if (!skill.canSetLevel() && !isDeveloper(player)) continue;
    const uid = (SkillGuide.STATS << 16) | childId;
    const [toggleXp, viewGuide] = SkillGuide.statOps(core, player, childId);
    sender.sendInterfaceActions(uid, [
      toggleXp,
      `Set <col=ff981f>${SkillGuide.statName(core, childId)}</col> level`,
      viewGuide,
    ]);
    sender.sendInterfaceFlags(uid, STAT_EVENTS);
  }
}

/** After the login or play button that mounts the tab: the hooks run before the mount is sent. */
function labelSetLevelLater({ player }) {
  queueMicrotask(() => labelSetLevel(player));
  return false;
}

/** The Skills tab button: script 393 may have redrawn the stats' ops since they were sent. */
function onInterfaceClick(event) {
  if (SkillGuide.SKILLS_TAB_STONES.get(Number(event.groupId)) === Number(event.childId)) {
    labelSetLevel(event.player);
  }
}

/**
 * A stat's op 2 ("Set <skill> level" here), offered by SkillGuide before it opens the guide: on
 * PvP worlds (presets enabled) a settable skill gets the level prompt; everywhere else the guide
 * opens.
 */
function claimStatClick(offer) {
  const { player, childId } = offer;
  if (offer.handled || !Presets.isEnabled()) return;
  const skill = SKILLS.get(Number(childId));
  if (!skill || (!skill.canSetLevel() && !isDeveloper(player))) return;
  offer.handled = true;

  const reason = blockReason(player, skill);
  if (reason) {
    player.sendMessage(reason);
    return;
  }
  promptForLevel(player, skill);
}

module.exports = {
  name: "SetSkillLevel",
  description: "On PvP worlds with presets, clicking a Skills tab stat you may set (combat skills; every skill for developers) prompts you to set that skill's level, with checks against gear, combat and the Wilderness. Its hover text says \"Set <skill> level\", and View guide is the next option.",
  register(api) {
    core = api.core;
    api.onCustomEvent("skills:stat-clicked", claimStatClick);
    api.onInterfaceActionClick(onInterfaceClick);
    api.onPlayerLogin(labelSetLevelLater);
    api.onInterfaceActionButton(WELCOME_PLAY_BUTTON, labelSetLevelLater);
    api.onCustomEvent("gameframe:tab-mounted", (event) => {
      if (event.group === SkillGuide.STATS) labelSetLevelLater(event);
    });
  },
};
