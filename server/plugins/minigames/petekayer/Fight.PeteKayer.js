/**
 * Pete's Penultimate Challenge (pvptut_boss_medium) and Pete's Final Challenge (pvptut_boss_expert): a fight with Pete
 * himself, in a room of their own, with the player's Intermediate or Expert load-out. The course of it and Pete's words
 * are the Wiki's page and Transcript:Pete Kayer's Challenges; how he fights is Rival.PeteKayer.js. The words and numbers
 * are in data/pete-kayers-challenges.json, under `fights`.
 */
const Common = require("./Common.PeteKayer");
const Session = require("./Session.PeteKayer");
const Completion = require("./Completion.PeteKayer");
const Loadouts = require("./Loadouts.PeteKayer");
const Rival = require("./Rival.PeteKayer");
const Talk = require("./Talk.PeteKayer");
const { withDoses } = require("../../items/ItemCopies");

const { data } = Common;
const { fights } = data;
const { ask, overhead } = fights;
const NAMES = Object.keys(fights.kinds);
const [PENULTIMATE, FINAL] = NAMES;
/** The cache's worn and carried inventories, as in a row's kit. */
const WORN = 94;
const CARRIED = 93;

const kindOf = (session) => fights.kinds[session.row.name];

function fightSession(player) {
  const session = Session.sessionOf(player);
  return session && kindOf(session) ? session : null;
}

function begin(session) {
  const { player } = session;
  const { CacheDefinitions } = Common.core;
  const { loadout, hello } = kindOf(session);
  const flowers = fights.picked.map((name) => CacheDefinitions.getObjId(name));
  Object.assign(session, {
    handsOut: new Set([...withDoses(Common.core, Loadouts.offered(loadout)), ...flowers]),
    process, talkTo: askPete, rival: null, starts: null, fellAt: null, down: 0, dealt: 0,
  });
  Session.useSpellbook(player, fights.spellbooks[Loadouts.spellbook(player, loadout)]);
  Session.giveKit(session, kitOf(session));
  showDamage(session, 0);
  host(session);
  Talk.converse(session, hello);
}

/** The player's load-out, as a row's kit. What the list has by the thousand comes in the amount either fight's row gives. */
function kitOf(session) {
  const { worn, inventory } = Loadouts.kit(session.player, kindOf(session).loadout);
  const amounts = new Map(NAMES.flatMap((name) => Common.row(name).items.map(([, , id, amount]) => [id, amount])));
  const items = (where, half) => half.map(([slot, id]) => [where, slot, id, amounts.get(id) ?? 1]);
  return [...items(WORN, worn), ...items(CARRIED, inventory)];
}

/** Pete between fights, there to be talked to. */
function host(session) {
  session.pete = Session.spawn(session, Common.core.CacheDefinitions.getNpcId(fights.host), fights.arena.opponent);
}

function showDamage(session, dealt) {
  session.dealt = dealt;
  Common.varbit(session.player, fights.damage, dealt);
}

function process(session) {
  const { rival, tick } = session;
  if (!rival) {
    Session.recover(session);
    if (session.starts !== null && tick >= session.starts) startFight(session);
    return;
  }
  if (session.down > 0) {
    if (--session.down === 0) wrapUp(session, kindOf(session).won);
    return;
  }
  const lost = Rival.takeStock(rival);
  if (lost > 0) showDamage(session, session.dealt + lost);
  if (rival.npc.getHitpoints() <= 0) win(session);
  else if (session.fallen) fallen(session);
  else Rival.act(session, rival);
}

/** Pete, told that the player is ready, or asked by his own Fight option. */
function getReady(session) {
  if (session.rival || session.starts !== null) return;
  session.starts = session.tick + fights.getReadyTicks;
  session.pete.forceChat(overhead.ready);
}

function startFight(session) {
  const at = session.pete.getLocation().clone();
  Session.despawn(session, session.pete);
  Object.assign(session, { pete: null, starts: null, fallen: false, fellAt: null });
  session.rival = Rival.enter(session, kindOf(session), at);
  session.rival.npc.forceChat(overhead.start);
  showDamage(session, 0);
}

/** Wiki: "If both you and Pete die at the same time, the challenge will be completed in your favour." What the player's last hitpoints did to him is on its way for a tick. */
function fallen(session) {
  if (session.fellAt === null) session.fellAt = session.tick;
  else lose(session);
}

function win(session) {
  Session.fell(session, session.rival.npc);
  session.down = fights.downTicks;
  Session.clearCombat(session.player);
  Session.refill(session.player);
  Completion.win(session.player, session.row.name);
}

function lose(session) {
  const { player, area, dealt } = session;
  const [, line] = kindOf(session).lost.findLast(([from]) => dealt >= from);
  player.moveTo(area.at(fights.arena.player));
  wrapUp(session, [[fights.host, line], [fights.host, fights.leaving]]);
}

/**
 * After a fight, either way: Pete is there to talk to again, and the player has their levels and load-out back. Their
 * prayers and a special they had ready go out, as when the challenge began, or the next fight would start on them.
 */
function wrapUp(session, lines) {
  const { player, row } = session;
  Session.despawn(session, session.rival.npc);
  Object.assign(session, { rival: null, fallen: false, fellAt: null });
  Session.clearCombat(player);
  Common.core.PrayerHandler.deactivatePrayers(player);
  player.setSpecialActivated(false);
  player.setHasVengeance(false);
  clearGround(session);
  Session.giveStats(player, row);
  Session.swapKit(session, kitOf(session));
  host(session);
  Talk.converse(session, lines);
}

/** Wiki: "Planted mithril seeds are now fully cleared in between fights". So is food put aside for the next one. */
function clearGround({ player, area }) {
  const { ItemOnGroundManager, ObjectIdentifiers, ObjectManager } = Common.core;
  const [west, south, east, north] = fights.arena.room;
  for (let x = west; x <= east; x++) {
    for (let y = south; y <= north; y++) {
      const flowers = ObjectManager.objectsAt(area.at([x, y])).filter((object) => object.getPrivateArea() === area && object.getId() === ObjectIdentifiers[fights.flower]);
      for (const flower of flowers) ObjectManager.deregister(flower, true);
    }
  }
  const { handsOut } = Session.sessionOf(player);
  for (const ground of Session.onTheGround(player, area)) if (handsOut.has(ground.getItem().getId())) ItemOnGroundManager.deregister(ground);
}

function askPete(session) {
  if (session.starts !== null) return;
  const { explain } = kindOf(session);
  const say = (lines) => () => Talk.converse(session, lines);
  Talk.converse(session, [], { options: [
    [ask.explain, say([["player", ask.explain], ...explain])],
    [ask.ready, () => getReady(session)],
    [ask.leave, () => askToLeave(session)],
    [ask.good, say([["player", ask.good]])],
  ] });
}

function askToLeave(session) {
  const { player, row } = session;
  const leave = () => Session.end(player);
  const asked = ["player", ask.leave];
  if (Common.saved(player, data.challenges[row.name].complete)) Talk.converse(session, [asked, [fights.host, kindOf(session).farewell]], { then: leave });
  else Talk.converse(session, [asked, [fights.host, ask.sure]], { title: ask.title, options: [[ask.yes, leave], [ask.no, () => {}]] });
}

function fight({ player }) {
  const session = fightSession(player);
  if (!session) return false;
  getReady(session);
  return true;
}

const isPortal = (objectId) => objectId === Common.core.CacheDefinitions.getLocId(fights.portal);

/** Pete: "you can use the portals on either side of the arena", in the middle of a fight as well. */
function throughPortal({ player, objectId }) {
  if (!isPortal(objectId) || !fightSession(player)) return false;
  Session.end(player);
  return true;
}

/** The portals stand behind the room's side walls, out of reach: the tile beside the wall will do. */
function toPortal(event) {
  const session = isPortal(event.objectId) ? fightSession(event.player) : null;
  if (!session) return;
  const [west, , east] = fights.arena.room;
  const [middle] = fights.arena.player;
  const tile = session.area.at([event.object.getLocation().getX() < session.area.at([middle, 0]).getX() ? west : east, fights.arena.portalRow]);
  event.destination = { x: tile.getX(), y: tile.getY(), z: tile.getZ() };
}

/** Wiki: "unlimited runes" for two of Ancient Magicks' spells or for Vengeance, and that one only after Taste Vengeance. */
function freeSpells(cost) {
  if (!fightSession(cost.player)) return;
  const { CombatSpells, EffectSpells } = Common.core;
  const vengeance = cost.spell === EffectSpells.VENGEANCE && Common.saved(cost.player, fights.vengeanceNeeds) > 0;
  if (vengeance || fights.freeSpells.some((name) => CombatSpells[name].getSpell() === cost.spell)) cost.items = [];
}

/** Wiki: frozen with Pete under them, a player can "plant mithril seeds". */
function plantOverPete(planting) {
  if (fightSession(planting.player)?.rival?.npc === planting.npc) planting.allow = true;
}

function attachFight(api) {
  api.onNpcInteraction("Pete Kayer", { Fight: fight });
  api.onObjectInteraction("Portal", { Exit: throughPortal });
  api.onObjectRoute(toPortal);
  api.onCustomEvent("magic:spell-cost", freeSpells);
  api.onCustomEvent("mithril-seeds:npc-on-tile", plantOverPete);
}

module.exports = { NAMES, PENULTIMATE, FINAL, attachFight, begin, _test: { getReady, kitOf } };
