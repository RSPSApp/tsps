"use strict";

/**
 * Home teleports (https://oldschool.runescape.wiki/w/Home_Teleport): the standard, Ancient, Lunar
 * and Arceuus spellbooks' free teleport home. It plays the long home teleport cast
 * (HomeTeleportSequence) and has one 30-minute cooldown shared by all four, kept as the minute
 * of the last one (varp 892, as OSRS sends varp 888 for the minigame teleports). The world.json
 * `pluginConfig` setting `HomeTeleports:cooldownMinutes` changes the cooldown.
 */

const { CacheDefinitions } = require("../../src/main/typescript/elvarg/game/cache/CacheDefinitions");
const { invalidateChannels, startHomeTeleport, endCast, endCastOnInput, endCastOnJournal, dateMinutes, TOGGLES_ATTRIBUTE } = require("./HomeTeleportSequence");

const COOLDOWN_CONFIG = "HomeTeleports:cooldownMinutes";
const COOLDOWN_MINUTES = 30;
/** The client greys the spell until 30 minutes after the minute in varp 892 (CS2 2614). */
const CLIENT_COOLDOWN_MINUTES = 30;
const LAST_HOME_TELEPORT_VARP = 892;
const LAST_HOME_TELEPORT_ATTRIBUTE = "home-teleport:last-minute";
// Cache: animation_picker, CS2 7707/1196/1197, home_tele_anim_toggle_list.
const ANIMATION_PICKER = 525;
const ANIMATION_PICKER_INIT = 7707;
const ANIMATION_TOGGLE_CHILD = 8;
/** Which picker list the player has open (its DB row); AnimationOverrides.plugin.js shares the interface. */
const PICKER_ATTRIBUTE = "animation-picker:category";
const LAST_ANIMATION_SLOT = 10;
const TRANSMIT_OP1 = 1 << 1;
const ANIMATION_CATEGORY_VARP = 4559;
const HOME_ANIMATION_CATEGORY = 4093;
const HOME_ANIMATION_TOGGLES_VARP = 4560;
const UNLOCKED_ATTRIBUTE = "home-teleport:animations-unlocked";
/** `magic:home-teleport-landed` { player, to }: a home teleport arrived, whichever spellbook's or league's. */
const HOME_TELEPORT_LANDED = "magic:home-teleport-landed";

/**
 * The league scrolls (Read): picker bit (CS2 7758), unlock varbit, read animation, and the Wiki's
 * texts (Twisted/Trailblazer/Shattered/Trailblazer reloaded teleport scroll pages; the Echo and Impish
 * scrolls reuse them).
 */
const SCROLLS = [
  { item: "TWISTED_TELEPORT_SCROLL", bit: 4, varbit: 10112, animation: 8535,
    incantation: "a Xerician incantation", name: "Leagues I - Twisted" },
  { item: "TRAILBLAZER_TELEPORT_SCROLL", bit: 5, varbit: 11761, animation: 8890,
    incantation: "an incantation", name: "Leagues II - Trailblazer" },
  { item: "SHATTERED_TELEPORT_SCROLL", bit: 6, varbit: 13343, animation: 9247,
    incantation: "an incantation", name: "Leagues III - Shattered Relics" },
  { item: "TRAILBLAZER_RELOADED_HOME_TELEPORT_SCROLL", bit: 7, varbit: 17329, animation: 10625,
    incantation: "an incantation", name: "Leagues IV - Trailblazer Reloaded" },
  { item: "ECHO_HOME_TELEPORT_SCROLL", bit: 8, varbit: 17584, animation: 11886,
    incantation: "an incantation", name: "Leagues V - Raging Echoes" },
  { item: "IMPISH_RITUAL_SCROLL", bit: 10, varbit: 13332, animation: 13902,
    incantation: "an incantation", name: "Leagues VI - Demonic Pacts" },
];

/** Destinations (Wiki): a tile, or a random tile in an area. */
const HOMES = new Map([
  ["lumbridge home teleport", { book: "Standard spellbook", x: 3222, y: 3218, members: false }],
  ["edgeville home teleport", { book: "Ancient spellbook", x: 3087, y: 3501, width: 4, height: 4 }],
  ["lunar home teleport", { book: "Lunar spellbook", x: 2094, y: 3913 }],
  ["arceuus home teleport", { book: "Arceuus spellbook", x: 1698, y: 3880, width: 5, height: 5 }],
]);

let core;
let pluginApi;

function spellName(event) {
  const itemId = event.itemId ?? -1;
  const packed = Number.isInteger(event.groupId) && Number.isInteger(event.childId)
    ? (event.groupId << 16) | (event.childId & 0xffff)
    : -1;
  return (CacheDefinitions.getSpellName(event.buttonId, itemId)
    ?? CacheDefinitions.getSpellName(packed, itemId)
    ?? "").toLowerCase();
}

function destinationFor(home) {
  const dx = home.width ? Math.floor(Math.random() * home.width) : 0;
  const dy = home.height ? Math.floor(Math.random() * home.height) : 0;
  return new core.Location(home.x + dx, home.y + dy, 0);
}

/** The configured cooldown in minutes: 30 as in OSRS, 0 for none. */
function cooldownMinutes() {
  const configured = Number(pluginApi?.getPluginConfig(COOLDOWN_CONFIG, COOLDOWN_MINUTES));
  return Number.isInteger(configured) && configured >= 0 ? configured : COOLDOWN_MINUTES;
}

/**
 * The minute to send in varp 892 for a home teleport cast at `minute`: shifted by the difference
 * from the client's 30 minutes, so the spell greys out for the configured cooldown. Unchanged at 30.
 */
function clientMinute(minute, cooldown = cooldownMinutes()) {
  return minute - (CLIENT_COOLDOWN_MINUTES - cooldown);
}

/** Minutes left of the cooldown that started at `lastMinute`; 0 when it has passed. */
function minutesLeft(lastMinute, cooldown, now = dateMinutes()) {
  if (!Number.isFinite(lastMinute) || lastMinute <= 0) return 0;
  return Math.max(0, cooldown - (now - lastMinute));
}

function castHomeTeleport(event) {
  const home = HOMES.get(spellName(event));
  if (!home) return;
  event.handled = true;
  const { player } = event;
  const op = event.opId ?? event.action ?? 1;
  if (op === 10) {
    player.getPacketSender()
      .sendConfig(ANIMATION_CATEGORY_VARP, HOME_ANIMATION_CATEGORY)
      .sendConfig(HOME_ANIMATION_TOGGLES_VARP, toggles(player))
      .sendInterface(ANIMATION_PICKER)
      .sendInterfaceFlagsRange((ANIMATION_PICKER << 16) | ANIMATION_TOGGLE_CHILD, 0, LAST_ANIMATION_SLOT, TRANSMIT_OP1)
      .sendClientScript(ANIMATION_PICKER_INIT);
    player.setAttribute(PICKER_ATTRIBUTE, HOME_ANIMATION_CATEGORY);
    return;
  }
  if (op !== 1) return;
  const left = minutesLeft(Number(player.getAttribute(LAST_HOME_TELEPORT_ATTRIBUTE)), cooldownMinutes());
  if (left > 0) {
    player.sendMessage(`You need to wait another ${left} minutes to cast this spell.`);
    return;
  }
  if (home.members !== false && !core.WorldDefinition.isMembersWorld()) {
    player.sendMessage("You need to be on a members' world to use this spell.");
    return;
  }
  // `magic:home-teleport-destination` { player, destination }: a game mode may send its players elsewhere.
  const request = { player, destination: destinationFor(home) };
  core.PluginManager?.emitCustomEvent?.("magic:home-teleport-destination", request);
  const { destination } = request;
  if (!core.TeleportHandler.checkReqs(player, destination)) return;
  if (core.CombatFactory.inCombat(player)) {
    player.sendMessage("You can't use this spell during combat.");
    return;
  }
  core.TeleportHandler.confirm(player, destination, () => {
    if (core.CombatFactory.inCombat(player)) {
      player.sendMessage("You can't use this spell during combat.");
      return;
    }
    startHomeTeleport(core, player, destination, () => {
      // The landing: the league's "Cast Home Teleport" completes here (rsprox 237/1098 tick 4444).
      core.PluginManager?.emitCustomEvent?.(HOME_TELEPORT_LANDED, { player, to: destination });
      const minute = dateMinutes();
      player.setAttribute(LAST_HOME_TELEPORT_ATTRIBUTE, minute);
      player.getPacketSender().sendConfig(LAST_HOME_TELEPORT_VARP, clientMinute(minute));
    });
  });
}

const toggles = (player) => Number(player.getAttribute(TOGGLES_ATTRIBUTE) ?? 1);
const unlocked = (player) => Number(player.getAttribute(UNLOCKED_ATTRIBUTE) ?? 0);

/** Read: the scroll's text, then "learn the incantation?"; Yes consumes it and unlocks its animation. */
function readScroll({ player, itemId }) {
  const scroll = SCROLLS.find((entry) => core.ItemIdentifiers[entry.item] === itemId);
  const { DialogueChainBuilder, ItemStatementDialogue, OptionDialogue } = core;
  if (unlocked(player) & (1 << scroll.bit)) {
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0, itemId,
      `This scroll contains ${scroll.incantation} which unlocks the ${scroll.name} home teleport animation. `
      + "However you have already unlocked this animation.")));
    return;
  }
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new ItemStatementDialogue(0, itemId,
      `This scroll contains ${scroll.incantation} which will unlock a new home teleport animation.`),
    new OptionDialogue(1, {
      executeOption(option) {
        player.getPacketSender().sendInterfaceRemoval();
        if (Number(option) === 1) learnIncantation(player, scroll, itemId);
      },
    }, "Yes.", "No.").setTitle("Would you like to learn the incantation?"),
  ));
}

function learnIncantation(player, scroll, itemId) {
  const inventory = player.getInventory();
  if (!inventory.contains(itemId)) return;
  inventory.deleteNumber(itemId, 1);
  player.performAnimation(new core.Animation(scroll.animation));
  player.setAttribute(UNLOCKED_ATTRIBUTE, unlocked(player) | (1 << scroll.bit));
  player.getPacketSender().sendVarbit(scroll.varbit, 1);
}

/** The picker's "Toggle" on animation `slot`: as CS2 7756, a locked one, or the last one enabled, stays. */
function toggleAnimation(event) {
  if (event.groupId !== ANIMATION_PICKER || event.childId !== ANIMATION_TOGGLE_CHILD
      || (event.opId ?? event.action ?? 1) !== 1
      || !Number.isInteger(event.slot) || event.slot < 0 || event.slot > LAST_ANIMATION_SLOT) return;
  const { player, slot } = event;
  if ((player.getAttribute(PICKER_ATTRIBUTE) ?? HOME_ANIMATION_CATEGORY) !== HOME_ANIMATION_CATEGORY) return;
  event.handled = true;
  const next = toggles(player) ^ (1 << slot);
  if (next <= 0 || (slot > 0 && !(unlocked(player) & (1 << slot)))) return;
  player.setAttribute(TOGGLES_ATTRIBUTE, next);
  player.getPacketSender().sendConfig(HOME_ANIMATION_TOGGLES_VARP, next);
}

function sendLastHomeTeleport({ player }) {
  const minute = Number(player.getAttribute(LAST_HOME_TELEPORT_ATTRIBUTE) ?? 0);
  if (minute > 0) player.getPacketSender().sendConfig(LAST_HOME_TELEPORT_VARP, clientMinute(minute));
  player.getPacketSender().sendConfig(HOME_ANIMATION_TOGGLES_VARP, toggles(player));
  for (const scroll of SCROLLS) {
    if (unlocked(player) & (1 << scroll.bit)) player.getPacketSender().sendVarbit(scroll.varbit, 1);
  }
}

function describeTeleports({ list }) {
  for (const [key, home] of HOMES) {
    list.push({ path: ["Spellbooks", home.book], key,
      name: home.width || home.height ? `${key} (landing area origin)` : key, tile: [home.x, home.y, 0] });
  }
}

module.exports = {
  name: "HomeTeleports",
  description: "The free home teleport of the standard, Ancient, Lunar and Arceuus spellbooks, with the long cast and one shared 30-minute cooldown.",
  config: {
    "HomeTeleports:cooldownMinutes": {
      type: "number", label: "Home teleport cooldown (minutes)", default: 30, min: 0, integer: true,
      help: "Minutes between home teleports, shared by every spellbook. 30 as in OSRS; 0 removes the cooldown. The spellbook greys the spell for the same time.",
    },
  },
  register(api) {
    core = api.core;
    pluginApi = api;
    api.persistAttribute(LAST_HOME_TELEPORT_ATTRIBUTE);
    api.persistAttribute(UNLOCKED_ATTRIBUTE, 0);
    api.persistAttribute(TOGGLES_ATTRIBUTE, 1);
    api.onServerShutdown?.(invalidateChannels);
    api.onInterfaceActionClick(castHomeTeleport);
    api.onInterfaceActionClick(toggleAnimation);
    api.onCustomEvent("player:interaction-cleared", endCast);
    api.onCustomEvent("player:input", endCastOnInput.bind(null, core));
    api.onCustomEvent("interface:opened", endCastOnJournal);
    api.onItemAction("Twisted teleport scroll", { Read: readScroll });
    api.onItemAction("Trailblazer teleport scroll", { Read: readScroll });
    api.onItemAction("Shattered teleport scroll", { Read: readScroll });
    api.onItemAction("Trailblazer reloaded home teleport scroll", { Read: readScroll });
    api.onItemAction("Echo home teleport scroll", { Read: readScroll });
    api.onItemAction("Impish ritual scroll", { Read: readScroll });
    api.onPlayerLogin(sendLastHomeTeleport);
    api.onCustomEvent("adminpanel:teleport-destinations", describeTeleports);
  },
};

module.exports._test = { toggleAnimation, castHomeTeleport, minutesLeft, clientMinute, sendLastHomeTeleport, HOMES, LAST_HOME_TELEPORT_ATTRIBUTE };
