/**
 * Quetzal whistles (Wiki: Basic/Enhanced/Perfected quetzal whistle and their blueprints), as
 * RSProx recording 237/4002 plays them:
 *
 * - Signal opens the whistle's own map (quetzalwhistle_menu) the way Renu's opens, with busy set
 *   at once. With the Gameplay setting settings_quetzalwhistle_default_tp on, it flies straight
 *   to the Hunter Guild. Last-destination flies to quetzal_last_destination.
 * - A site plays the whistle animation and its spotanim and closes the map; seven ticks later
 *   the minimap goes and the screen fades out fast, the player lands on the eighth, and on the
 *   ninth the charge is told, quetzal_last_destination set, busy cleared and the screen fades back
 *   in (the overlay closed two ticks later).
 * - The whistle reaches every site the system has (client script 5015) without Renu, and works
 *   up to level 20 Wilderness. A whistle holds 5 / 20 / 50 charges by tier, the (i) unlimited;
 *   charges are kept per tier. Soar Leader Pitri recharges them (Pitri.Quetzals.js).
 * - Craft on a blueprint makes a whistle from a knife and one set of logs; the enhanced and
 *   perfected blueprints upgrade the whistle before them, keeping its charges.
 */
const Common = require("./Common.Quetzals");

const Boarding = require("./Boarding.Quetzals");
const { sceneLayers } = require("../AtmosphereOverlay");
const MENU = "quetzalwhistle_menu";
const CHARGES_ATTRIBUTE = "quetzals:whistle-charges";
const DEFAULT_TP_VARBIT = "settings_quetzalwhistle_default_tp";
const WHISTLE_SEQ = "human_quetzal_whistle";
const WHISTLE_SPOTANIM = "spotanim_whistle_quetzal_backpack01";
const HUNTER_GUILD_SITE = 4;
const WILDERNESS_LIMIT = 20;
const FADE_OUT_TICKS = 7;
const LAND_TICKS = 8;
const ARRIVE_TICKS = 9;
const CLOSE_OVERLAY_TICKS = 11;
const FADE_OUT_CYCLES = 15;
const FADE_IN_CYCLES = 50;

const flights = new WeakSet();
const MINIMAP_OFF = 2;

/** The whistle tiers by item id: { id, obj, tier, charges }. */
function whistles() {
  return Common.data.whistles.map((entry) => ({ ...entry, id: Common.obj(entry.obj) }));
}

function whistleOf(itemId) {
  return whistles().find((entry) => entry.id === itemId) ?? null;
}

function chargesOf(player, whistle) {
  if (whistle.charges == null) return Infinity;
  const charges = player.getAttribute(CHARGES_ATTRIBUTE)?.[whistle.tier];
  return Number.isInteger(charges) && charges >= 0 && charges <= whistle.charges ? charges : 0;
}

function setCharges(player, whistle, charges) {
  if (whistle.charges == null) return;
  const stored = {};
  for (const tier of whistles()) {
    const current = chargesOf(player, tier);
    if (tier.charges != null && current) stored[tier.tier] = current;
  }
  stored[whistle.tier] = Number.isInteger(charges) ? Math.max(0, Math.min(whistle.charges, charges)) : 0;
  player.setAttribute(CHARGES_ATTRIBUTE, stored);
}

function tellCharges(player, whistle) {
  player.sendMessage(Common.message("charges", { charges: chargesOf(player, whistle) }));
}

/** Wiki: not above level 20 Wilderness, with the whistle's own two lines. */
function tooDeep(player) {
  if (Number(player.getWildernessLevel?.() ?? 0) <= WILDERNESS_LIMIT) return false;
  player.sendMessage(Common.message("wildernessFar"));
  player.sendMessage(Common.message("wildernessLevel"));
  return true;
}

/** The Wilderness limit, then the usual teleport rules (busy, teleblock). */
function mayTeleport(player, site) {
  if (tooDeep(player)) return false;
  return Common.core.TeleportHandler.checkReqs(player, new Common.core.Location(site.x, site.y, site.z), WILDERNESS_LIMIT);
}

function charged(player, whistle) {
  if (chargesOf(player, whistle) > 0) return true;
  tellCharges(player, whistle);
  return false;
}

function carriedWhistle({ player, itemId, slot }) {
  if (player.isLeavingWorld?.() || player.getMovementQueue().isMovementBlocked?.()) return null;
  const whistle = whistleOf(itemId);
  const items = player.getInventory().getItems();
  const index = slot ?? items.findIndex(item => item?.getId() === itemId);
  const item = items[index];
  if (!whistle || item?.getId() !== itemId) return null;
  return { ...whistle, carried: () => player.getInventory().getItems()[index] === item
    && item.getId() === itemId && item.getAmount() > 0 };
}

function signal(event) {
  const { player } = event;
  const whistle = carriedWhistle(event);
  if (!whistle || flights.has(player) || tooDeep(player) || !charged(player, whistle)) return true;
  if (Common.varbit(player, DEFAULT_TP_VARBIT) === 1) {
    const guild = Common.siteById(HUNTER_GUILD_SITE);
    if (guild && mayTeleport(player, guild)) confirmFlight(player, whistle, guild);
    return true;
  }
  Boarding.open({ player }, whistle);
  return true;
}

function check(event) {
  const whistle = whistleOf(event.itemId);
  if (whistle) tellCharges(event.player, whistle);
  return true;
}

function lastDestination(event) {
  const { player } = event;
  const whistle = carriedWhistle(event);
  if (!whistle || flights.has(player) || !charged(player, whistle)) return true;
  const site = Common.siteById(Common.varbit(player, Common.LAST_DESTINATION));
  if (!Common.siteUsable(player, site)) return signal(event);
  if (mayTeleport(player, site)) confirmFlight(player, whistle, site);
  return true;
}

function chooseSite(event) {
  const site = Common.clickedSite(event, MENU);
  if (site === undefined) return;
  const { player } = event;
  const map = Boarding.mapFor(player);
  if (!map?.whistle || (map.mount && "clickedMount" in event && event.clickedMount !== map.mount)) return;
  if (!map.current()) return Boarding.close(player);
  if (!Common.siteUsable(player, site) || flights.has(player)) return;
  const { whistle } = map;
  const release = Boarding.close(player, true);
  if (charged(player, whistle) && mayTeleport(player, site)) confirmFlight(player, whistle, site, release);
  else release?.();
}

/** The flight once content has had its say (TeleportHandler.confirm: the boat-at-sea warning). */
function confirmFlight(player, whistle, site, release) {
  const at = new Common.core.Location(site.x, site.y, site.z);
  const here = Boarding.checkpoint(player, false, true);
  Common.core.TeleportHandler.confirm(player, at, () => {
    if (!here() || !whistle.carried() || !charged(player, whistle) || !Common.siteUsable(player, site)) return;
    fly(player, whistle, site, release);
    release = null;
  }, WILDERNESS_LIMIT, { item: whistle.id });
  // A deferred boat warning owns its own interface until the player answers.
  release?.();
  release = null;
}

/** The captured whistle flight; the charge goes as the player lands. */
function fly(player, whistle, site, release) {
  if (flights.has(player)) return;
  flights.add(player);

  const { core } = Common;
  const sender = player.getPacketSender();
  const releaseBusy = release ?? Boarding.keepBusy(player);
  const seq = core.CacheDefinitions.getSeqId(WHISTLE_SEQ);
  const spotanim = core.CacheDefinitions.getSpotanimId(WHISTLE_SPOTANIM);
  if (seq != null) player.performAnimation(new core.Animation(seq));
  if (spotanim != null) player.performGraphic(new core.Graphic(spotanim));
  const layers = sceneLayers(player);
  const here = Boarding.checkpoint(player);
  let landed = false, minimapWrite = null, released = false;
  function restoreMap() {
    if (minimapWrite !== null && minimapWrite === sender.getMinimapStateWrites?.()
        && Common.varbit(player, "minimap_state") === MINIMAP_OFF) Common.minimap(player, false);
    minimapWrite = null;
  }
  Common.timeline(player, {
    [FADE_OUT_TICKS]: () => {
      if (!Common.varbit(player, "minimap_state")) {
        Common.minimap(player, true);
        minimapWrite = sender.getMinimapStateWrites?.();
      }
      layers.darken(() => Common.fade(player, true, FADE_OUT_CYCLES));
    },
    [LAND_TICKS]: () => {
      restoreMap();
      // Content may keep the charge ("quetzals:whistle-charge" { player, itemId, kept }, a league relic).
      const charge = { player, itemId: whistle.id, kept: false };
      Common.api?.emitCustomEvent("quetzals:whistle-charge", charge);
      if (player.isLeavingWorld?.() || !whistle.carried() || !charged(player, whistle)) return Common.endTimeline({ player });
      landed = true;
      if (!charge.kept) setCharges(player, whistle, chargesOf(player, whistle) - 1);
      player.moveTo(new core.Location(site.x, site.y, site.z));
    },
    [ARRIVE_TICKS]: release => {
      if (whistle.charges != null) tellCharges(player, whistle);
      Common.setVarbits(player, { [Common.LAST_DESTINATION]: site.id });
      release();
      released = true;
      releaseBusy?.();
      layers.lift(() => Common.fade(player, false, FADE_IN_CYCLES), false);
    },
    [CLOSE_OVERLAY_TICKS]: layers.close,
  }, {
    valid: () => landed || (here() && whistle.carried() && chargesOf(player, whistle) > 0 && Common.siteUsable(player, site)),
    onEnd() {
      flights.delete(player);
      restoreMap();
      if (!released) releaseBusy?.();
      layers.close();
    },
  });
}

/** The blueprints by item id, with their logs, the whistle they upgrade and the one they make. */
function blueprintOf(itemId) {
  const entry = Common.data.blueprints.find((blueprint) => Common.obj(blueprint.obj) === itemId);
  return entry ? { ...entry, id: itemId } : null;
}

function checkBlueprint(event) {
  const blueprint = blueprintOf(event.itemId);
  if (blueprint) event.player.sendMessage(blueprint.check);
  return true;
}

function article(name) {
  return /^[aeiou]/i.test(name) ? "an" : "a";
}

function craft(event) {
  const { player } = event;
  const blueprint = blueprintOf(event.itemId);
  if (!blueprint || player.isLeavingWorld?.()) return true;
  const inventory = player.getInventory();
  const [knife, logs] = [Common.obj("knife"), Common.obj(blueprint.logs)];
  if (!inventory.contains(knife) || !inventory.contains(logs)) {
    player.sendMessage(blueprint.check);
    return true;
  }
  const from = blueprint.from ? whistleOf(Common.obj(blueprint.from)) : null;
  if (from && !inventory.contains(from.id)) {
    const name = Common.core.CacheDefinitions.getItem(from.id)?.name?.toLowerCase() ?? "quetzal whistle";
    player.sendMessage(Common.message("needsWhistle", { article: article(name), whistle: name }));
    return true;
  }
  const made = whistleOf(Common.obj(blueprint.makes));
  const charges = from ? chargesOf(player, from) : 0;
  inventory.delete(blueprint.id, 1);
  inventory.delete(logs, 1);
  if (from) {
    inventory.delete(from.id, 1);
    setCharges(player, from, 0);
  }
  inventory.add(new Common.core.Item(made.id, 1), true);
  inventory.refreshItems?.();
  setCharges(player, made, charges);
  // `quetzals:whistle-crafted` { player, itemId } (a league's "Create a Quetzal Whistle").
  Common.api.emitCustomEvent("quetzals:whistle-crafted", { player, itemId: made.id });
  player.sendMessage(blueprint.made);
  return true;
}

function attach(api) {
  api.persistAttribute(CHARGES_ATTRIBUTE, null);
  for (const { name } of Common.data.whistles) api.onItemAction(name, { Signal: signal, Check: check, "Last-destination": lastDestination });
  for (const { name } of Common.data.blueprints) api.onItemAction(name, { Check: checkBlueprint, Craft: craft });
  api.onInterfaceActionClick(chooseSite);
}

module.exports = {
  attach, signal, check, lastDestination, chooseSite, craft, checkBlueprint, fly,
  whistles, whistleOf, chargesOf, setCharges, CHARGES_ATTRIBUTE,
};
