/**
 * Larry and Joe (pvptut_sa_npc_partner_8 and _9), whom the update of 25 November 2026 added to Special Attacks' extended
 * training along with "use of Vengeance ... against" them. The cache has them wield an Armadyl godsword and a Voidwaker,
 * with 99 hitpoints, so they can be beaten where Kevin can't, and with defences of their own. They strike back at a
 * player who attacks them: three ordinary blows, then the weapon's special, which is the one to have Vengeance up for.
 * No source says how they fight; that and the numbers in data/pete-kayers-challenges.json are ours.
 */
const Common = require("./Common.PeteKayer");
const Session = require("./Session.PeteKayer");
const Blows = require("./Blows.PeteKayer");
const Talk = require("./Talk.PeteKayer");

const { special, vengeance } = Common.data;
const { fighters } = special.practice;
/** The cache's params for what armour adds against stab, slash, crush, magic and ranged, in the engine's order. */
const DEFENCES = [5, 6, 7, 8, 9];

/** His next blow. The specials are those of Taste Vengeance. */
function nextBlow({ blows, made }) {
  const name = blows[made % blows.length];
  return fighters.blows[name] ?? vengeance.attacks[name];
}

/** `entry`: the cache's name for him, his tile, and his blows in turn. */
function enter(session, entry) {
  const [name, tile, blows] = entry;
  const { CacheDefinitions } = Common.core;
  const npc = Session.opponent(session, name, tile);
  const { params } = CacheDefinitions.getNpc(CacheDefinitions.getNpcId(name));
  npc.setDefenceBonusOverrides(DEFENCES.map((param) => Number(params.get(param)) || 0));
  return { npc, entry, blows, prayer: null, falls: null, down: 0, made: 0, due: 0 };
}

/** The player's attack on an opponent: one of these two strikes back, and whoever was fighting the player before lets go. */
function attacked(session, foe) {
  if (!foe.blows) return letGo(session);
  if (session.fighting !== foe) Object.assign(foe, { made: 0, due: session.tick + fighters.firstTicks });
  Object.assign(session, { fighting: foe, attackedAt: session.tick });
}

function letGo(session) {
  session.fighting = null;
}

function live(session, foe) {
  const { npc } = foe;
  if (foe.down > 0) {
    if (--foe.down === 0) comeBack(session, foe);
    return;
  }
  if (npc.getHitpoints() <= 0) return fall(session, foe);
  npc.setPositionToFace(session.player.getLocation());
  if (session.fighting === foe && session.tick - session.attackedAt > fighters.patience) letGo(session);
  if (session.fighting === foe) fight(session, foe);
  else rest(session, foe);
}

function fight(session, foe) {
  const { player, tick } = session;
  const { npc } = foe;
  if (Talk.listening(session)) foe.due = Math.max(foe.due, tick + fighters.firstTicks);
  const blow = nextBlow(foe);
  npc.getMovementQueue().reset();
  const reaches = Blows.closeIn(session, npc, blow, taken(session, npc));
  if (tick < foe.due || !reaches) return;
  Blows.show(npc, player, blow);
  Blows.land(player, npc, blow, Blows.roll(blow.damage));
  foe.made++;
  foe.due = tick + blow.ticks;
}

/** Left alone he is whole again, and walks back to where he stood, or waits while somebody is on that tile. */
function rest(session, { npc, entry }) {
  Session.mend(npc);
  const home = session.area.at(entry[1]);
  const at = npc.getLocation().clone();
  if (at.equals(home)) return;
  const isTaken = taken(session, npc, session.player);
  const [next] = isTaken(home) ? [] : Session.wayTo(session, at, (tile) => tile.equals(home), (tile) => !isTaken(tile));
  npc.getMovementQueue().reset();
  if (next) npc.getMovementQueue().walkStep(next.getX() - at.getX(), next.getY() - at.getY());
}

/** Whether somebody else stands there: a step into them would only wait. */
function taken({ npcs }, npc, ...others) {
  const there = [...npcs, ...others].filter((other) => other !== npc);
  return (tile) => there.some((other) => other.getLocation().equals(tile));
}

function fall(session, foe) {
  Session.fell(session, foe.npc);
  foe.down = special.downTicks;
  if (session.fighting === foe) letGo(session);
}

function comeBack(session, foe) {
  Session.despawn(session, foe.npc);
  session.foes[session.foes.indexOf(foe)] = enter(session, foe.entry);
}

module.exports = { enter, attacked, letGo, live, taken };
