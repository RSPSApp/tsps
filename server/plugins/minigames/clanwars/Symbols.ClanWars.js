/**
 * Ethereal's mystic symbols: "used to teleport around the arena", active "once the fight begins", and kept so by the
 * energy sprites, which come back "in exactly one minute" (Wiki: Clan Wars rev 15379109, Mystic symbol rev 14836902,
 * Energy sprite rev 15199689). The sixteen symbols lie across the gaps in facing pairs, so each leads to the one it
 * faces. A sprite for each symbol, where it hovers, and the tile a teleport ends on are TSPS choices (Layout.ClanWars.js).
 */
const C = require("./Common.ClanWars");
const Restrictions = require("./Restrictions.ClanWars");

const ACTIVE = "clanwars_teleporter_active";
const INERT = "clanwars_teleporter_broken";
const SPRITE = "clanwars_teleport_power";
const SYMBOL_TYPE = 22;
const SPRITE_RESPAWN_TICKS = 100;
const sprites = new WeakMap(); // npc -> { game, symbol }, kept after death for the hits and callbacks still under way

function swap(game, symbol, name) {
  const next = new C.core.GameObject(C.loc(name), symbol.object.getLocation().clone(), SYMBOL_TYPE, symbol.object.getFace(), game.area);
  C.core.ObjectManager.replaceInPlace(symbol.object, next);
  symbol.object = next;
}
function wake(game, symbol) {
  const at = game.area.at(symbol.sprite);
  const npc = C.api.spawnNpc({ id: C.core.CacheDefinitions.getNpcId(SPRITE), x: at.getX(), y: at.getY(), z: at.getZ(), wanderRadius: 0 });
  if (!npc) return; // Asked again next tick.
  npc.__skipDefaultRespawn = true;
  npc.setFlag("combat:no-retaliate", true); // Wiki: "doesn't attack".
  sprites.set(npc, { game, symbol });
  symbol.npc = npc;
  symbol.returnsAt = null;
  game.area.add(npc);
  swap(game, symbol, ACTIVE);
}
function sleep(game, symbol) {
  symbol.npc = null;
  symbol.returnsAt = C.now() + SPRITE_RESPAWN_TICKS;
  swap(game, symbol, INERT);
}
function prepare(game) {
  if (!game.layout.symbols) return;
  game.symbols = game.layout.symbols.map((symbol) => ({ ...symbol, npc: null, returnsAt: C.now(),
    object: game.area.getTemplateObject(game.area.at(symbol.at), SYMBOL_TYPE) }));
  tick(game);
}
function tick(game) {
  for (const symbol of game.symbols ?? []) {
    if (symbol.npc && !symbol.npc.isRegistered() && !C.core.World.getAddNPCQueue().includes(symbol.npc)) sleep(game, symbol);
    if (!symbol.npc && C.now() >= symbol.returnsAt) wake(game, symbol);
  }
}
/** World's add queue gives a sprite its slot a tick later; the area's own member list needs it by then. */
function registered(game, npc) {
  if (sprites.get(npc)?.symbol.npc === npc && npc.isRegistered() && !game.area.hasMember(npc)) game.area.enter(npc);
}
function died({ npc }) {
  const record = sprites.get(npc);
  if (record?.symbol.npc === npc && record.game.phase === "combat") sleep(record.game, record.symbol);
}
function stop(game) {
  for (const symbol of game.symbols ?? []) {
    const npc = symbol.npc;
    symbol.npc = null;
    if (npc) C.api.removeNpc(npc);
  }
}
/** Either team may cut a symbol off, by whatever means the battle allows. */
function canAttack(game, attacker, target, method) {
  return attacker.isPlayer() && sprites.get(target)?.symbol.npc === target && target.isRegistered()
    && C.fighting(game, attacker) && Restrictions.canAttack(attacker, target, method, game.rules);
}
function use({ player, object }) {
  const game = C.matches.get(player);
  const symbol = game?.symbols?.find((candidate) => candidate.object === object
    || candidate.object.getLocation().equals(object.getLocation()));
  if (!game?.layout.symbols) return false;
  if (!symbol?.npc || !C.fighting(game, player)) {
    player.sendMessage("The symbol is inert.");
    return true;
  }
  player.getCombat().reset();
  player.moveTo(game.area.at(game.symbols[symbol.to].landing));
  return true;
}
function claimDrops(event) { if (sprites.has(event.npc)) event.handled = true; }
function attach(api) {
  api.onNpcDeath(died);
  api.onCustomEvent("npc-drops:claim", claimDrops);
  api.onObjectInteraction("Mystic symbol", { Use: use });
}
module.exports = { prepare, tick, stop, registered, canAttack, attach };
