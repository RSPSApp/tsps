/**
 * The amulet of avarice and Forinthry surge (Wiki: Revenant Caves, Revenant maledictus):
 *
 * - Worn in the caves, the amulet adds 20% accuracy and damage against revenants. Worn anywhere,
 *   it keeps its wearer skulled, and the skull lasts 20 minutes after it comes off (Wiki: Amulet
 *   of avarice, Skull (status)).
 * - Forinthry surge, from killing the maledictus with the amulet on, adds another 15% for 30
 *   minutes, or until the amulet comes off. Applied one after the other here (the Wiki doesn't
 *   say how they combine). It has its own skull (SkullType.FORINTHRY_SURGE); LootKeys draws the
 *   keys on it.
 */
const { REVENANT_IDS, MALEDICTUS_ID: MALEDICTUS, ITEMS, inCaves } = require("./Data.Revenants");

const AMULET_SLOT = 2;
const SURGE_ATTRIBUTE = "revenants:forinthry-surge-until";
const SURGE_MS = 30 * 60_000;
const MINUTE_MS = 60_000;
/** Minutes left at which the player is warned (rsprox 3395, ticks 969, 1269 and 1368). */
const SURGE_WARNINGS = [1, 2, 5];

/** Each surged player's time left at the last check, so a warning goes out once, as its minute is passed. */
const surgeLeft = new WeakMap();

let core = null;
let emitCustomEvent = null;

function asPlayer(entity) {
  return entity?.isPlayer?.() ? entity.getAsPlayer() : null;
}

function wearsAvarice(player) {
  return player?.getEquipment?.()?.getItems?.()[AMULET_SLOT]?.getId?.() === ITEMS.AMULET_OF_AVARICE;
}

function surgeActive(player) {
  return Date.now() < Number(player?.getAttribute?.(SURGE_ATTRIBUTE) ?? 0);
}

function grant(player) {
  if (!wearsAvarice(player)) {
    // Captured when the maledictus dies under a player without the amulet (rsprox_transcripts/235/03387.txt, 03388.txt).
    player.sendMessage("<col=7f007f>You can't have Forinthry Surge without wearing an Amulet of Avarice</col>");
    return;
  }
  player.setAttribute(SURGE_ATTRIBUTE, Date.now() + SURGE_MS);
  showSurgeSkull(player, true);
  // Captured (rsprox_transcripts/235/03393.txt, 03396.txt). No recording shows it granted while a surge is already active.
  player.sendMessage("<col=006000>You feel the power of Forinthry Surge granting you additional strength against the revenants.</col>");
}

/** Swaps the white skull for the surge's, or back. A red skull stays red: it marks that Protect Item is off. */
function showSurgeSkull(player, surged) {
  const { SkullType, Flag } = core;
  const [from, to] = surged ? [SkullType.WHITE_SKULL, SkullType.FORINTHRY_SURGE] : [SkullType.FORINTHRY_SURGE, SkullType.WHITE_SKULL];
  if (player.getSkullType() !== from) return;
  player.setSkullType(to);
  player.getUpdateFlag().flag(Flag.APPEARANCE);
  emitCustomEvent("forinthry-surge:skull-changed", { player }); // LootKeys draws its keys on the new one
}

/**
 * Ends the surge once its time is up or the amulet is off (Wiki: "Taking the amulet off will remove the buff"), warns
 * as it runs out, and keeps the skull in step: a login, a death or another skull may have put the white one back.
 * The warnings, and the last line with the skull changing on the same tick, are captured as the time ran out (rsprox
 * 3395, tick 1471). The amulet coming off ends it at once here, with the same line; rsprox 3396 (a Grid Master world)
 * gives 30 seconds to put it back on first (docs/revenants.md, Follow-ups).
 */
function keepSurge({ player }) {
  const until = Number(player.getAttribute(SURGE_ATTRIBUTE) ?? 0);
  const left = until - Date.now();
  const surged = left > 0 && wearsAvarice(player);
  if (surged) {
    const before = surgeLeft.get(player) ?? left;
    const minutes = SURGE_WARNINGS.find((warning) => left <= warning * MINUTE_MS && before > warning * MINUTE_MS);
    if (minutes) {
      player.getPacketSender().sendTypedMessage(core.ChatType.SPAM,
        `<col=7f007f>You have ${minutes} min${minutes === 1 ? "" : "s"} of Forinthry Surge left.</col>`);
    }
    surgeLeft.set(player, left);
  } else if (until) {
    player.setAttribute(SURGE_ATTRIBUTE, undefined);
    surgeLeft.delete(player);
    player.sendMessage("<col=7f007f>You have lost your Forinthry Surge.</col>");
  }
  showSurgeSkull(player, surged);
}

/** A surge that ran out while logged out ends without a word: saves from before it was cleared hold one long gone. */
function restoreSurge({ player }) {
  if (player.getAttribute(SURGE_ATTRIBUTE) && !surgeActive(player)) player.setAttribute(SURGE_ATTRIBUTE, undefined);
  keepSurge({ player });
}

/**
 * Check on the worn amulet (Wiki: it "can be checked to show the Surge's time remaining"). Captured in rsprox 3394, tick
 * 236 (rev 235, a Grid Master world): "26 mins" with 25 min 9.5 s left (the end is in varp 3347), so the minutes are
 * rounded up. "1 min" is ours, after the warning's. Without a surge no source has an answer, so the click stays unhandled.
 */
function checkSurge({ player }) {
  const left = Number(player.getAttribute(SURGE_ATTRIBUTE) ?? 0) - Date.now();
  if (!(left > 0)) return false;
  const minutes = Math.ceil(left / MINUTE_MS);
  player.sendMessage(`You have less than ${minutes} min${minutes === 1 ? "" : "s"} of Forinthry surge left.`);
}

/** Whether the amulet's bonus applies: worn, in the caves, against a revenant. */
function applies(player) {
  const target = player?.getCombat?.()?.getTarget?.();
  const id = target?.isNpc?.() ? target.getAsNpc().getId() : -1;
  return Boolean(player) && wearsAvarice(player) && inCaves(player.getLocation()) && (REVENANT_IDS.includes(id) || id === MALEDICTUS);
}

/** Accuracy and damage x1.2 with the amulet against a revenant in the caves, x1.15 more with surge. */
function boost(entity, value) {
  const player = asPlayer(entity);
  if (!applies(player)) {
    return value;
  }
  let boosted = Math.floor((value * 6) / 5);
  if (surgeActive(player)) boosted = Math.floor((boosted * 23) / 20);
  return boosted;
}

/** Skulled while the amulet is worn, for 20 minutes after it comes off. */
function keepSkulled({ player }) {
  if (!wearsAvarice(player)) return;
  const { CombatFactory, SkullType } = core;
  if (player.isSkulled()) CombatFactory.extendSkull(player, CombatFactory.ITEM_SKULL_SECONDS);
  else CombatFactory.skull(player, SkullType.WHITE_SKULL, CombatFactory.ITEM_SKULL_SECONDS);
}

module.exports = function attachAvarice(api) {
  core = api.core;
  emitCustomEvent = api.emitCustomEvent;
  api.persistAttribute(SURGE_ATTRIBUTE);
  for (const style of ["Melee", "Ranged", "Magic"]) {
    api[`register${style}AttackAccuracyModifier`](boost);
    api[`register${style}HitModifier`](boost);
  }
  api.onPlayerProcess(keepSkulled);
  api.onPlayerProcess(keepSurge);
  api.onPlayerLogin(restoreSurge);
  api.onCustomEvent("equipment:changed", keepSurge);
  api.onItemAction("Amulet of avarice", { Check: checkSurge });
  // Wiki (Amulet of avarice): "The effects of the amulet do not stack with the Slayer helmet (i)": like a salve, it
  // stands in for the helmet's on-task bonus against revenants.
  api.onCustomEvent("slayer-helmet:superseded", (query) => { if (applies(query.player)) query.superseded = true; });
};

Object.assign(module.exports, { applies, grant, boost, keepSkulled, keepSurge, wearsAvarice, surgeActive, SURGE_ATTRIBUTE });
