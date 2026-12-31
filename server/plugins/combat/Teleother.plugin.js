// OSRS Wiki: Teleother Lumbridge / Falador / Camelot (14 March 2005; 16 March 2017 PvP restriction).
// Cache spell objs supply the Magic level and runes; XP is the Wiki infobox (84 / 92 / 100).
// Confirmation is cache interface teleport_other (326): casters_name, teleport_location, Accept, Decline
// (Joshua-F/osrs-dumps 853150e3f75e1463391b470f98caf5d3bf796339/interface/teleport_other.if).
const SPELLS = new Map([
  ["teleother lumbridge", { teleport: "lumbridge teleport", place: "Lumbridge", xp: 84 }],
  ["teleother falador", { teleport: "falador teleport", place: "Falador", xp: 92 }],
  ["teleother camelot", { teleport: "camelot teleport", place: "Camelot", xp: 100 }],
]);
// The Lunar Tele Group spells ask each player beside the caster in a window too (Wiki, Tele Group Moonclan); it is
// this one, the cache's only such window ("teleport:offer" { caster, target, place, accept }).
// Wiki (Tele Group Moonclan): only a player who has been to Lunar Isle gets its window. Lunar Diplomacy's stage once
// Captain Bentley has sailed them there, the only way to the island before the quest is done.
const LUNAR_ISLE_STAGE = 125;
const CAST_TICKS = 10;
const TARGET_RANGE = 10;
const COOLDOWN_ATTRIBUTE = "teleother:next-cast-at";
// Wiki List of sound IDs/0–1000: 199 tele_other_cast.
const CAST_SOUND = 199;
// Same recorded Accept Aid refusal as Lunar Cure Group (rsprox rec 820); wiki Teleother does not quote a line.
const NOT_ACCEPTING_AID = (name) => `That spell cannot be cast on ${name} as they are not accepting aid.`;
const pending = new WeakMap();
let shutdownGeneration = 0;

function invalidateOffers() {
  shutdownGeneration++;
}
const MAIN_MODAL = (161 << 16) | 16;
const spells = new WeakMap();
let impactTeleport;

function mustId(id, name) {
  if (id == null) throw new Error(`Teleother: cache has no ${name}`);
  return id;
}

function component(api, name) {
  return mustId(api.core.CacheDefinitions.getComponentId(name), name);
}

/** A target who can't answer the window ("player:can-answer") is refused as one who isn't accepting aid, and nothing is spent. */
function acceptsAid(api, player) {
  if (player.getAttribute("accept-aid") === false) return false;
  const query = { player, canAnswer: true };
  api.emitCustomEvent("player:can-answer", query);
  return query.canAnswer;
}

function inDuel(player) {
  return player?.getDueling?.()?.inDuel?.() === true;
}

function sameInstance(player, target) {
  return (player.getPrivateArea() ?? null) === (target.getPrivateArea() ?? null);
}

/** Wiki 16 March 2017: single-way PvP (and single-way Wilderness) blocks Teleother. */
function inSingleWayPvp(api, player) {
  // "magic:single-way-restricted": a world rule that treats this spot as single-way PvP (Deadman).
  const request = { player, restricted: false };
  api.emitCustomEvent("magic:single-way-restricted", request);
  return request.restricted || (api.core.Wilderness.isIn(player) && !api.getAreaManager().inMulti(player));
}

function spellFor(core, name, data) {
  let cache = spells.get(core);
  if (!cache) {
    cache = new Map();
    spells.set(core, cache);
  }
  if (cache.has(name)) return cache.get(name);
  const widget = core.CacheDefinitions.getSpellByName(name);
  const requirements = core.CacheDefinitions.getSpellRequirements(name);
  if (!widget || !requirements) throw new Error(`Missing cache spell: ${name}`);
  class TeleotherSpell extends core.Spell {
    constructor() {
      super();
      this.members = true;
    }
    spellId() { return widget.widgetId; }
    levelRequired() { return requirements.level; }
    baseExperience() { return data.xp; }
    itemsRequired() { return requirements.runes.map((rune) => new core.Item(rune.id, rune.amount)); }
    equipmentRequired() { return []; }
    startCast() {}
    getSpellbook() { return core.MagicSpellbook.NORMAL; }
    getCastCooldown() {
      return {
        attribute: COOLDOWN_ATTRIBUTE,
        duration: CAST_TICKS * core.GameConstants.GAME_ENGINE_PROCESSING_CYCLE_RATE,
      };
    }
  }
  const spell = new TeleotherSpell();
  cache.set(name, spell);
  return spell;
}

/** Lands on the matching standard teleport's 5x5 square (SpellTeleports "spell:landing-tile"). */
function landing(api, name) {
  const request = { name, tile: undefined };
  api.emitCustomEvent("spell:landing-tile", request);
  if (request.tile) return request.tile;
  return api.core.SpellTeleports.getTeleportDestinations().find((spell) => spell.name === name)?.destination;
}

function impactType(core) {
  if (impactTeleport) return impactTeleport;
  const cache = core.CacheDefinitions;
  const seq = mustId(cache.getSeqId("human_teleport_other_impact"), "human_teleport_other_impact");
  const gfx = mustId(cache.getSpotanimId("teleport_other_impact"), "teleport_other_impact");
  // Same 1816 start as Lunar teleports (rsprox); gfx 342 at height 92 and area sound 200 range 10
  // (Hallowvale Aeonisig teleother, rsprox rev 242 t4177).
  impactTeleport = new core.TeleportType(
    4,
    new core.Animation(seq, core.Priority.HIGH),
    null,
    core.Animation.DEFAULT_RESET_ANIMATION,
    core.Graphic.atHeight(gfx, 92),
    null,
    null,
    { areaSoundRange: 10 },
  );
  return impactTeleport;
}

function visitedLunarIsle(api, player) {
  const quest = { player, key: "lunar_diplomacy", stage: null };
  api.emitCustomEvent("quest:get-stage", quest);
  return quest.stage === null || quest.stage >= LUNAR_ISLE_STAGE;
}

/** Asks `target`; `accept` runs once, on their Accept. */
function showOffer(api, { caster, target, place, accept }) {
  if (target.isLeavingWorld?.() || api.core.Server.isShuttingDown()) return;
  if (place === "Moonclan" && !visitedLunarIsle(api, target)) return;
  const cache = api.core.CacheDefinitions;
  const group = mustId(cache.getInterfaceId("teleport_other"), "teleport_other");
  const sender = target.getPacketSender();
  sender.sendInterface(group);
  pending.set(target, {
    accept, mount: sender.getSubInterfaceAt(MAIN_MODAL), shutdownGeneration,
    force: target.getForceMovementGeneration(), block: target.getMovementQueue().getBlockMovementGeneration(),
  });
  sender.sendString(caster.getDisplayName(), component(api, "teleport_other:casters_name"), true);
  sender.sendString(place, component(api, "teleport_other:teleport_location"), true);
}

function onCast(api, event) {
  const name = event.spellName?.trim().toLowerCase();
  const data = SPELLS.get(name);
  if (!data || event.handled) return;
  event.handled = true;
  const { player, target } = event;
  if (!target || target === player || player.isLeavingWorld() || target.isLeavingWorld() || api.core.Server.isShuttingDown()) return;
  if (!acceptsAid(api, target)) {
    player.sendMessage(NOT_ACCEPTING_AID(target.getDisplayName()));
    return;
  }
  if (inDuel(player) || inDuel(target) || !sameInstance(player, target) || target.getHitpoints() <= 0) return;
  if (!player.getLocation().isWithinDistance(target.getLocation(), TARGET_RANGE)) return;
  if (inSingleWayPvp(api, player) || inSingleWayPvp(api, target)) return;
  if (target.busy?.()) return;
  const core = api.core;
  const spell = spellFor(core, name, data);
  if (!spell.canCast(player, false) || !spell.canCast(player, true)) return;
  const cache = core.CacheDefinitions;
  player.setPositionToFace(target.getLocation());
  player.performAnimation(new core.Animation(
    mustId(cache.getSeqId("human_teleport_other_casting"), "human_teleport_other_casting"),
    core.Priority.HIGH,
  ));
  player.performGraphic(new core.Graphic(mustId(cache.getSpotanimId("teleport_other_casting"), "teleport_other_casting")));
  player.getPacketSender().sendSoundEffect(CAST_SOUND, 1, 0, 255);
  player.getSkillManager().addExperiences(core.Skill.MAGIC, spell.baseExperience());
  showOffer(api, { caster: player, target, place: data.place, accept: () => teleport(api, target, data.teleport) });
}

function teleport(api, player, name) {
  const destination = landing(api, name);
  if (!destination) return;
  const core = api.core;
  if (!core.TeleportHandler.checkReqs(player, destination)) return;
  core.TeleportHandler.confirm(player, destination, () => {
    core.TeleportHandler.teleport(player, destination, impactType(core), false);
  });
}

function answerOffer(accepted, { player, clickedMount }) {
  const offer = pending.get(player);
  if (!offer) return false;
  const sender = player.getPacketSender();
  // Another caster can have opened the same window before this turn runs.
  if (!offer.mount || sender.getSubInterfaceAt(MAIN_MODAL) !== offer.mount
      || (clickedMount !== undefined && clickedMount !== offer.mount)) return true;
  pending.delete(player);
  sender.sendInterfaceRemoval();
  if (accepted && offer.shutdownGeneration === shutdownGeneration && !player.isLeavingWorld()
      && player.getForceMovement() == null && player.getForceMovementGeneration() === offer.force
      && player.getMovementQueue().getBlockMovementGeneration() === offer.block) offer.accept();
  return true;
}

function onClosed(api, event) {
  if (event.interfaceId !== api.core.CacheDefinitions.getInterfaceId("teleport_other")) return;
  pending.delete(event.player);
}

function onLogout({ player }) {
  pending.delete(player);
}

module.exports = {
  SPELLS,
  name: "Teleother",
  description: "The standard-spellbook Teleother Lumbridge, Falador and Camelot spells, and the window Tele Group spells ask with.",
  members: true,
  register(api) {
    api.onCustomEvent("magic:spell-on-player", onCast.bind(null, api));
    api.onCustomEvent("teleport:offer", showOffer.bind(null, api));
    api.onInterfaceActionButton(component(api, "teleport_other:teleport_accept"), answerOffer.bind(null, true));
    api.onInterfaceActionButton(component(api, "teleport_other:teleport_decline"), answerOffer.bind(null, false));
    api.onCustomEvent("interface:closed", onClosed.bind(null, api));
    api.onPlayerLogout(onLogout);
    api.onServerShutdown(invalidateOffers);
  },
};
