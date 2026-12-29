"use strict";

/**
 * Prayers that Prayer level alone does not unlock.
 *
 * Wiki:
 *  - Chivalry: King's Ransom, the Knight Waves, 60 Prayer and 65 Defence.
 *  - Piety: King's Ransom, the Knight Waves, 70 Prayer and 70 Defence.
 *  - Rigour: read a dexterous prayer scroll (21034), 74 Prayer and 70 Defence.
 *  - Augury: read an arcane prayer scroll (21079), 77 Prayer and 70 Defence.
 *  - Preserve: read a torn prayer scroll (21047), 55 Prayer.
 *  - Deadeye / Mystic Vigour: read a Deadeye (30626) / Mystic vigour (30627) prayer scroll, 62 /
 *    63 Prayer. They don't add a prayer: they replace Eagle Eye / Mystic Might in the book, so the
 *    slot's own prayer stays usable and PrayerHandler applies the upgrade (Wiki: Deadeye, Mystic
 *    Vigour).
 *
 * King's Ransom and the Knight Waves Training Ground are both required. The activity answers
 * "knight-waves:is-complete" and "knight-waves:progress"; if it is disabled, King's Ransom
 * completion is the fallback so a world without the plugin keeps the old behaviour.
 *
 * Events:
 *  - "prayer:unlocks-bypass" { player, prayer, bypass } -> in: a mode or minigame that hands
 *    the prayers out answers with bypass = true. It never writes the earned attributes.
 *  - "prayer:unlock" { player, prayer } -> in: the admin command grants a scroll prayer.
 *  - "prayer:sync-unlocks" { player } -> in: a bypass just started or ended, so re-send the
 *    client flags for its new effective state.
 *  - "ironman:mode-changed" { player } -> in: the account type decides PvP mode's bypass (an
 *    Ironman, so every league character, gets none), so re-send the flags too.
 */

const PRESERVE_UNLOCKED_ATTRIBUTE = "prayer:preserve-unlocked";
const RIGOUR_UNLOCKED_ATTRIBUTE = "prayer:rigour-unlocked";
const AUGURY_UNLOCKED_ATTRIBUTE = "prayer:augury-unlocked";

const PRESERVE_UNLOCKED_VARBIT = 5453;
const RIGOUR_UNLOCKED_VARBIT = 5451;
const AUGURY_UNLOCKED_VARBIT = 5452;
const DEADEYE_UNLOCKED_VARBIT = 16097; // prayer_deadeye_unlocked
const MYSTIC_VIGOUR_UNLOCKED_VARBIT = 16098; // prayer_mystic_vigour_unlocked
// The client reveals Chivalry and Piety when KR_KNIGHTWAVES_STATE reaches 8.
const KNIGHT_WAVES_STATE_VARBIT = 3909;
const KNIGHT_WAVES_COMPLETE = 8;

const KINGS_RANSOM_KEY = "kings_ransom";

// OSRS Wiki, each scroll's Transcript page, and rsprox 235/03398.txt [474]-[477]: the text in an
// objectbox of the scroll, then the menu under its own title.
const SCROLL_INTRO = "You can make out some faded words on the ancient parchment. "
  + "It appears to be an archaic invocation of the gods! Would you like to absorb its power?";
const SCROLL_CONFIRM = "This will consume the scroll.";
// rsprox 235/03398.txt [479]/[736]: the Learn synth, and toplevel_sidebutton_switch's prayer tab.
const SCROLL_LEARNED_SOUND = 2655;
const PRAYER_TAB = 5;
const LEARNED_COLOUR = "<col=7f0000>";
const ALREADY_LEARNED = "You can make out some faded words on the ancient parchment. "
  + "It appears to be an archaic invocation of the gods. However there's nothing more for you to learn.";
// The Torn scroll's Transcript page; rsprox 227/910547 [4136] shows it for the dexterous scroll too.
const ALREADY_LEARNED_ITS = "You can make out some faded words on the ancient parchment. "
  + "It's an archaic invocation of the gods. However there's nothing more for you to learn.";

/**
 * The recorded refusal a scroll prayer that has not been learnt gets, as a messagebox. It names
 * every requirement whichever is missing, Defence only where the prayer needs it: Rigour
 * (rsprox 227/1000311 and 1000340), Augury (local 1001226 ticks 4308-4318) and Preserve (local
 * 1001221; the older 228/02246 and 02270 read "level of 55, and"). The <br>s the captures carry
 * are the messagebox's own line wrapping, so they are left out as in knightPrayerLocked.
 */
function scrollPrayerLocked(prayer) {
  const defence = prayer === core.PrayerData.PRESERVE ? "" : ", a <col=000080>Defence</col> level of 70,";
  return `You need a <col=000080>Prayer</col> level of ${prayer.requirement}${defence} and to have learnt `
    + `the prayer in order to use <col=000080>${prayer.getPrayerName()}</col>.`;
}

let api = null;
let core = null;

/** The scroll, prayer and state for a prayer that is learned from a scroll. */
function scrolls() {
  const { ItemIdentifiers, PrayerData } = core;
  return [
    { itemId: ItemIdentifiers.TORN_PRAYER_SCROLL, prayer: PrayerData.PRESERVE, name: "Preserve",
      prompt: "to Preserve", // Transcript:Torn prayer scroll: "Learn to Preserve"
      known: ALREADY_LEARNED_ITS,
      attribute: PRESERVE_UNLOCKED_ATTRIBUTE, varbit: PRESERVE_UNLOCKED_VARBIT },
    { itemId: ItemIdentifiers.DEXTEROUS_PRAYER_SCROLL, prayer: PrayerData.RIGOUR, name: "Rigour",
      known: ALREADY_LEARNED_ITS,
      attribute: RIGOUR_UNLOCKED_ATTRIBUTE, varbit: RIGOUR_UNLOCKED_VARBIT },
    { itemId: ItemIdentifiers.ARCANE_PRAYER_SCROLL, prayer: PrayerData.AUGURY, name: "Augury",
      known: ALREADY_LEARNED, // Transcript:Arcane prayer scroll
      attribute: AUGURY_UNLOCKED_ATTRIBUTE, varbit: AUGURY_UNLOCKED_VARBIT, learned: { seq: 7403 } },
    ...upgradeScrolls(),
  ];
}

/**
 * Scrolls that upgrade a book slot's prayer rather than unlock one (`upgrades` is the slot's prayer id).
 * rsprox 235/03398.txt ticks [477]-[479] (Mystic vigour) and [735]-[736] (Deadeye): the menu reads
 * "Learn Mystic vigour" (`prompt`), and Learn plays `learned` (human_male_prayer_scroll_read_01_*,
 * vfx_human_prayer_scroll_read_0*_*) with synth 2655.
 */
function upgradeScrolls() {
  const { ItemIdentifiers, PrayerData, PrayerHandler } = core;
  return [
    { itemId: ItemIdentifiers.DEADEYE_PRAYER_SCROLL, prayer: PrayerData.EAGLE_EYE, name: "Deadeye",
      attribute: PrayerHandler.DEADEYE_UNLOCKED_ATTRIBUTE, bypassAttribute: PrayerHandler.DEADEYE_BYPASS_ATTRIBUTE,
      varbit: DEADEYE_UNLOCKED_VARBIT, upgrades: PrayerHandler.EAGLE_EYE,
      readLevel: 62, learned: { seq: 12019, spotanim: 3228 } },
    { itemId: ItemIdentifiers.MYSTIC_VIGOUR_PRAYER_SCROLL, prayer: PrayerData.MYSTIC_MIGHT, name: "Mystic Vigour",
      prompt: "Mystic vigour", attribute: PrayerHandler.MYSTIC_VIGOUR_UNLOCKED_ATTRIBUTE,
      bypassAttribute: PrayerHandler.MYSTIC_VIGOUR_BYPASS_ATTRIBUTE, varbit: MYSTIC_VIGOUR_UNLOCKED_VARBIT,
      // Transcript:Mystic vigour prayer scroll, "archaic" without "an" as the Wiki marks it ({{sic}}).
      known: "You can make out some faded words on the ancient parchment. It's archaic invocation of the gods. "
        + "There is nothing more you can learn from this.",
      upgrades: PrayerHandler.MYSTIC_MIGHT, readLevel: 63, learned: { seq: 12020, spotanim: 3229 } },
  ];
}

/** A scroll that locks its prayer until read (not an upgrade: Eagle Eye works without Deadeye). */
function lockingScroll(prayer) {
  return scrolls().find((candidate) => candidate.prayer === prayer && candidate.upgrades === undefined) ?? null;
}

function scrollFor(itemId) {
  return scrolls().find((scroll) => scroll.itemId === itemId) ?? null;
}

/** Disabled or unavailable quests impose no requirement, as with quest equipment. */
function kingsRansomComplete(player) {
  const request = { player, key: KINGS_RANSOM_KEY, complete: null };
  api.emitCustomEvent("quest:is-complete", request);
  return request.complete !== false;
}

/**
 * Modes and minigames that hand the prayers out (PvP-mode presets, Last Man Standing) answer
 * this. The bypass is never persisted: it only changes the effective state while it applies.
 */
function unlocksBypassed(player, prayer) {
  const event = { player, prayer, bypass: false };
  api.emitCustomEvent("prayer:unlocks-bypass", event);
  return event.bypass === true;
}

/**
 * What the server lets the player use: the earned scroll, or a live bypass. A bypass that hands
 * out the book also shows Deadeye and Mystic Vigour in those slots. PrayerHandler applies them
 * from the bypass attributes set in syncUnlocks, which are not saved.
 */
function scrollUnlocked(player, scroll) {
  if (player.getAttribute(scroll.attribute) === true) return true;
  return unlocksBypassed(player, scroll.prayer);
}

/** The varbit is shared by Chivalry and Piety, so a bypass on either reveals both. */
function knightWavesUnlocked(player) {
  if (unlocksBypassed(player, core.PrayerData.CHIVALRY)
    || unlocksBypassed(player, core.PrayerData.PIETY)) return true;
  const request = { player, complete: null };
  api.emitCustomEvent("knight-waves:is-complete", request);
  if (request.complete === true) return true;
  // No listener: the plugin is off on this world, so the quest remains the stand-in.
  if (request.complete === false) return false;
  return kingsRansomComplete(player);
}

function sendUnlock(player, scroll) {
  player.getPacketSender().sendVarbit(scroll.varbit, scrollUnlocked(player, scroll) ? 1 : 0);
}

function sendKnightWaves(player) {
  // A mode that hands the prayers out (PvP presets, Last Man Standing, the Leagues grimoire) must
  // not show 0-7: the book would lock what the server allows. The activity's progress only
  // describes earned waves, so the bypass answers first.
  if (unlocksBypassed(player, core.PrayerData.CHIVALRY)
    || unlocksBypassed(player, core.PrayerData.PIETY)) {
    player.getPacketSender().sendVarbit(KNIGHT_WAVES_STATE_VARBIT, KNIGHT_WAVES_COMPLETE);
    return;
  }
  const request = { player, progress: null };
  api.emitCustomEvent("knight-waves:progress", request);
  const value = Number.isInteger(request.progress)
    ? request.progress
    : (knightWavesUnlocked(player) ? KNIGHT_WAVES_COMPLETE : 0);
  player.getPacketSender().sendVarbit(KNIGHT_WAVES_STATE_VARBIT, value);
}

function syncUnlocks({ player }) {
  sendKnightWaves(player);
  for (const scroll of scrolls()) {
    if (scroll.bypassAttribute) {
      const handed = player.getAttribute(scroll.attribute) !== true && unlocksBypassed(player, scroll.prayer);
      if (handed || player.getAttribute(scroll.bypassAttribute) === true) {
        player.setAttribute(scroll.bypassAttribute, handed);
      }
    }
    sendUnlock(player, scroll);
    if (scroll.upgrades !== undefined && player.getPrayerActive) core.PrayerHandler.syncUpgrade(player, scroll.upgrades);
  }
  deactivateLocked(player);
}

/** A prayer whose unlock just went away (a relic reset, becoming an Ironman) does not stay on. */
function deactivateLocked(player) {
  const { PrayerHandler, PrayerData } = core;
  const active = player.getPrayerActive?.();
  if (!active || !PrayerHandler) return;
  for (const name of ["CHIVALRY", "PIETY", "RIGOUR", "AUGURY", "PRESERVE"]) {
    if (active[PrayerHandler[name]] !== true) continue;
    const event = { player, prayer: PrayerData[name], disabled: null };
    prayerRequirements(event);
    if (event.disabled === true) PrayerHandler.deactivatePrayer(player, PrayerHandler[name]);
  }
}

/** King's Ransom stands in for the Knight Waves, so its stage drives the varbit. */
function kingsRansomStageChanged({ player, key }) {
  if (key !== KINGS_RANSOM_KEY) return;
  sendKnightWaves(player);
}

/**
 * The recorded refusal a locked Chivalry or Piety gets, as a messagebox (rsprox 227/910291.txt and
 * 227/910403.txt for Chivalry, 231/911282.txt [1154] and 237/01107.txt for Piety). The same line
 * names every requirement, so it is the answer whether King's Ransom or the Knight Waves is the
 * part still missing.
 */
function knightPrayerLocked(prayer) {
  const defence = prayer === core.PrayerData.CHIVALRY ? 65 : 70;
  return `<col=000080>${prayer.getPrayerName()}</col> requires `
    + `<col=000080>level ${prayer.requirement} Prayer</col>, `
    + `<col=000080>level ${defence} Defence</col> and completion of the King's Ransom `
    + `<col=000080>Knight Waves</col>.`;
}

function prayerRequirements(event) {
  const { prayer, player } = event;
  const knightPrayer = prayer === core.PrayerData.CHIVALRY || prayer === core.PrayerData.PIETY;
  const scroll = knightPrayer ? null : lockingScroll(prayer);
  if (!knightPrayer && !scroll) return;
  // Minigames that hand everyone the prayers (Last Man Standing) and PvP mode say so here.
  if (unlocksBypassed(player, prayer)) return;
  if (knightPrayer) {
    if (knightWavesUnlocked(player)) return;
    event.message = knightPrayerLocked(prayer);
    event.messageBox = true;
    event.disabled = true;
    return;
  }
  if (player.getAttribute(scroll.attribute) !== true) {
    event.message = scrollPrayerLocked(prayer);
    event.messageBox = true;
    event.disabled = true;
  }
}

/** Admin command: grant a scroll prayer without going through the scroll. */
function unlockPrayer(event) {
  const { player, prayer } = event;
  const scroll = lockingScroll(prayer);
  if (!scroll) return;
  player.setAttribute(scroll.attribute, true);
  sendUnlock(player, scroll);
  event.handled = true;
}

/**
 * Wiki (Deadeye prayer scroll): "Reading it requires level 62 Prayer" (Mystic Vigour's 63). Read
 * below it, the slot would ask for a level the player lacks and Eagle Eye would be lost.
 */
function belowReadLevel(player, scroll) {
  return scroll.readLevel !== undefined
    && player.getSkillManager().getMaxLevel(core.Skill.PRAYER) < scroll.readLevel;
}

// Ours: the Wiki gives the requirement but not the refusal's wording.
function readLevelMessage(scroll) {
  return `You need a Prayer level of at least ${scroll.readLevel} to learn ${scroll.name}.`;
}

function learnScroll(player, scroll) {
  if (player.getAttribute(scroll.attribute) === true) return;
  if (belowReadLevel(player, scroll)) {
    player.sendMessage(readLevelMessage(scroll));
    return;
  }
  if (!player.getInventory().contains(scroll.itemId)) return;
  player.getInventory().deleteNumber(scroll.itemId, 1);
  player.setAttribute(scroll.attribute, true);
  sendUnlock(player, scroll);
  if (scroll.upgrades !== undefined) core.PrayerHandler.syncUpgrade(player, scroll.upgrades);
  showLearned(player, scroll);
  // "prayer:scroll-read" { player, itemId }: a prayer scroll read, its prayer learnt.
  api.emitCustomEvent("prayer:scroll-read", { player, itemId: scroll.itemId });
}

/**
 * rsprox 235/03398.txt [479]/[736]: the line in chat (mesbox) with the name in dark red, the read
 * animation and graphic, synth 2655, the prayer tab, then the same line in an objectbox of the scroll.
 * Rigour, Augury and Preserve get the same box (their Transcript pages; rsprox 227/910486 [7959] for Augury).
 */
function showLearned(player, scroll) {
  const { Animation, Graphic } = core;
  const name = scroll.name.split(" ").map((word) => `${LEARNED_COLOUR}${word}`).join(" ");
  const line = `You study the scroll and learn a new prayer: ${name}</col>`;
  if (scroll.learned) {
    player.performAnimation(new Animation(scroll.learned.seq));
    if (scroll.learned.spotanim !== undefined) player.performGraphic(new Graphic(scroll.learned.spotanim));
    player.getPacketSender().sendSoundEffect(SCROLL_LEARNED_SOUND, 1, 0, 1);
    player.getPacketSender().sendTab(PRAYER_TAB);
  }
  showScroll(player, scroll, line);
}

/** One objectbox of the scroll. */
function showScroll(player, scroll, text) {
  const { DialogueChainBuilder, ItemStatementDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new ItemStatementDialogue(0, scroll.itemId, text)));
}

function readScroll(event) {
  const scroll = scrollFor(event.itemId);
  if (!scroll) return false;
  if (event.player.busy()) {
    event.player.sendMessage("You cannot do that right now.");
    return true;
  }
  if (event.player.getAttribute(scroll.attribute) === true) {
    if (scroll.known) showScroll(event.player, scroll, scroll.known);
    else event.player.sendMessage(ALREADY_LEARNED); // ours for Deadeye: no source shows its answer
    return true;
  }
  if (belowReadLevel(event.player, scroll)) {
    event.player.sendMessage(readLevelMessage(scroll));
    return true;
  }
  const { ActionDialogue, DialogueChainBuilder, ItemStatementDialogue } = core;
  event.player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new ItemStatementDialogue(0, scroll.itemId, SCROLL_INTRO),
    new ActionDialogue(1, { execute: () => api.sendMultiChatboxPrompt(event.player, SCROLL_CONFIRM,
      `Learn ${scroll.prompt ?? scroll.name}`, () => learnScroll(event.player, scroll),
      "Cancel", () => {}) }),
  ));
  return true;
}

const SCROLL_ITEM_NAMES = [
  "Dexterous prayer scroll", "Arcane prayer scroll", "Torn prayer scroll",
  "Deadeye prayer scroll", "Mystic vigour prayer scroll",
];

module.exports = {
  name: "PrayerUnlocks",
  description: "Gates prayers that need more than a level: Chivalry and Piety via King's Ransom, and Rigour, Augury and Preserve via scrolls; Deadeye and Mystic Vigour scrolls upgrade Eagle Eye and Mystic Might.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    pluginApi.persistAttribute(PRESERVE_UNLOCKED_ATTRIBUTE, false);
    pluginApi.persistAttribute(RIGOUR_UNLOCKED_ATTRIBUTE, false);
    pluginApi.persistAttribute(AUGURY_UNLOCKED_ATTRIBUTE, false);
    pluginApi.persistAttribute(pluginApi.core.PrayerHandler.DEADEYE_UNLOCKED_ATTRIBUTE, false);
    pluginApi.persistAttribute(pluginApi.core.PrayerHandler.MYSTIC_VIGOUR_UNLOCKED_ATTRIBUTE, false);
    pluginApi.onPlayerLogin(syncUnlocks);
    pluginApi.onPrayerDisabled(prayerRequirements);
    pluginApi.onCustomEvent("prayer:unlock", unlockPrayer);
    pluginApi.onCustomEvent("prayer:sync-unlocks", syncUnlocks);
    pluginApi.onCustomEvent("ironman:mode-changed", syncUnlocks);
    pluginApi.onCustomEvent("quest:stage-changed", kingsRansomStageChanged);
    for (const name of SCROLL_ITEM_NAMES) {
      pluginApi.onItemAction(name, { Read: readScroll });
    }
  },
};

module.exports._test = {
  prayerRequirements,
  scrollPrayerLocked,
  readScroll,
  learnScroll,
  syncUnlocks,
  unlockPrayer,
  kingsRansomStageChanged,
  kingsRansomComplete,
  unlocksBypassed,
  scrollUnlocked,
  knightWavesUnlocked,
  scrolls,
};
