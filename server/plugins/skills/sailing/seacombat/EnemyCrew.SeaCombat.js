// The crew of an enemy ship (The Red Reef's two pirate ships), fought across the water with ranged and magic.
// Wiki (The Red Reef): "players must either kill all of the crew onboard or sink the ship; the former requires magic or
// ranged attacks". Its captain "will directly attack the player with ranged attacks", its helmsman steers, and its two
// cannoneers man the cannons and shoot only as the last of the crew.
// Recorded (rsprox 238/4152 ticks 749-1085, 241/900144 ticks 3854-4037): shots at the crew from the player's own deck at
// the weapon's own range (a Scorching bow at ten tiles, tick 3864); the captains' iron arrow every five ticks, from up to
// seven tiles, at a player who has not attacked them (tick 3854), and the last cannoneer's (4152 tick 893); the ship going
// down as its last crewman is gone, and counted seven ticks later (ticks 896 and 903).
const common = require("./Common.SeaCombat");
const StaticShips = require("../StaticShips.Sailing");
const { later } = require("../SailingContent.Sailing");

const BOW_RANGE = 7;
const SINKING_TICKS = 7;

/** Killed, and gone or about to be. */
const fallen = new WeakSet();

/** The enemy ship an NPC is of the crew of, or undefined. */
function shipOf(npc) {
  const boat = npc?.isNpc?.() ? common.core().BoatManager.getBoatAboard(npc) : undefined;
  const ship = boat ? StaticShips.get(boat.entityIndex) : undefined;
  return ship?.definition.hostile && ship.crew.has(npc) ? ship : undefined;
}

const standing = (ship) => [...ship.crew.keys()].filter((npc) => !fallen.has(npc) && !npc.isDyingFunction?.());

/** Whether one of them has a bow in hand: the captain, and the last one left. */
function shoots(npc, ship) {
  const crew = standing(ship);
  return crew.includes(npc) && (ship.crew.get(npc) === "captain" || crew.length === 1);
}

/** Whether a cannoneer is still at the ship's cannons. */
function mansCannons(ship) {
  const crew = standing(ship);
  return crew.length > 1 && crew.some((npc) => ship.crew.get(npc) === "cannons");
}

/**
 * Those with a bow start on a player who comes within its range. The crew fight as in multicombat wherever the ships are:
 * both ships' captains shoot one player while that player shoots others of the crew (241/900144 ticks 3890-3933).
 */
function shootAt(ship, player, { CombatPosition }) {
  for (const npc of standing(ship)) {
    npc.setMultiCombat(true);
    if (!shoots(npc, ship) || npc.getCombat().getTarget() || CombatPosition.edgeDistance(npc, player) > BOW_RANGE) continue;
    npc.getCombat().attack(player);
  }
}

function crewmanDied({ npc, killer }) {
  const ship = shipOf(npc);
  if (!ship) return;
  fallen.add(npc);
  if (standing(ship).length) return;
  const player = npc.getOwner?.() ?? killer;
  if (!player?.isPlayer?.()) return;
  later(player, SINKING_TICKS, () => {
    if (StaticShips.get(ship.boat.entityIndex) !== ship) return;
    common.core().PluginManager.emitCustomEvent("sailing:ship-sunk", { player, ship });
    if (StaticShips.get(ship.boat.entityIndex) === ship) StaticShips.dispose(ship);
  });
}

function attach(api) {
  common.init(api);
  const { NpcIdentifiers: N, RangedCombatMethod } = api.core;
  const crew = [
    N.OAKY_DOAK, N.BOATSWAIN_BILL_TEAK, N.MISTER_U, N.OLD_JACK, N.MUTE_JACK, N.BLOODY_JACK, N.CAPTAIN_RUBAN_ACER, N.CAPTAIN_JACK,
  ];
  api.registerNpcCombatMethodProvider(crew, class CrewBow extends RangedCombatMethod {
    attackDistance() { return BOW_RANGE; }
  });
  api.onNpcDeath(crewmanDied);
}

module.exports = attach;
Object.assign(module.exports, { shipOf, shoots, mansCannons, shootAt });
