/**
 * The ninja Monkey Guards a native calls down on a human.
 *
 * Sources: rsprox capture local 1003132 (rev 243) tick 5358: two guards and a third puff of smoke,
 * six ticks after the aunt's shout, after the player from the next tick. Wiki, Monkey Guard (ninja):
 * "If they hit the player, the player will appear in the Ape Atoll prison"; a human may fight and kill
 * them; they disappear once the player is a monkey, and after a while.
 */
const GUARD = 5271;
const SMOKE = Object.freeze({ graphic: 86, height: 50, sound: 1930 });
const ARRIVAL_TICKS = 6;
/** Ours: "after a while" (Wiki); the recording lost sight of them 12 ticks on. */
const LIFETIME_TICKS = 100;
const GIVE_UP_DISTANCE = 20;
const KNOCKED_OUT_TEXT = "You are knocked unconscious by a blow to the head!";

module.exports = function createGuards(api, common, jail) {
  const { CountdownTask, Graphic, Location, RegionManager, TaskManager } = api.core;
  /** player -> their guards: { npcs, ticks }. */
  const hunts = new Map();

  /** Free tiles two to four tiles off, for a call with no recorded spot. */
  function tilesNear(player) {
    const at = player.getLocation();
    const tiles = [];
    for (let dx = -4; dx <= 4; dx++) for (let dy = -4; dy <= 4; dy++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 2) continue;
      const tile = at.transform(dx, dy);
      if (!RegionManager.blocked(tile, null) && RegionManager.canProjectileAttackReturn(tile, at, 1, null)) tiles.push(tile);
    }
    return tiles.sort(() => Math.random() - 0.5).slice(0, 3);
  }

  function puff(player, tile) {
    player.getPacketSender().sendGlobalGraphic(Graphic.delayed(SMOKE.graphic, 0, SMOKE.height), tile);
    common.sound(player, SMOKE.sound);
  }

  /** Two guards appear by `tiles` (the third only leaves smoke, as recorded) and hunt this player. */
  function call(player, tiles = null) {
    if (hunts.has(player) || jail.isCaught(player)) return false;
    const hunt = { npcs: [], ticks: 0 };
    hunts.set(player, hunt);
    TaskManager.submit(new CountdownTask(player, ARRIVAL_TICKS, () => {
      if (hunts.get(player) !== hunt) return;
      if (!common.hunted(player) || jail.isCaught(player)) return dismiss(player);
      const spots = tiles ? tiles.map(([x, y]) => new Location(x, y, 0)) : tilesNear(player);
      spots.forEach((tile, index) => {
        puff(player, tile);
        if (index > 1) return;
        const npc = api.spawnNpc({ id: GUARD, x: tile.getX(), y: tile.getY(), z: tile.getZ(), owner: player, wanderRadius: 0 });
        if (!npc) return;
        npc.__skipDefaultRespawn = true;
        npc.getCombat().attack(player);
        hunt.npcs.push(npc);
      });
      common.everyTick(() => chase(player, hunt));
    }));
    return true;
  }

  function chase(player, hunt) {
    if (hunts.get(player) !== hunt) return false;
    hunt.npcs = hunt.npcs.filter((npc) => npc.isRegistered?.() !== false && npc.getHitpoints() > 0);
    const lost = hunt.npcs.every((npc) => common.distance(npc, player) > GIVE_UP_DISTANCE);
    if (++hunt.ticks > LIFETIME_TICKS || lost || !common.hunted(player) || jail.isCaught(player)) {
      dismiss(player);
      return false;
    }
    for (const npc of hunt.npcs) if (npc.getCombat().getTarget?.() !== player) npc.getCombat().attack(player);
    return true;
  }

  function dismiss(player) {
    const hunt = hunts.get(player);
    if (!hunt) return;
    hunts.delete(player);
    for (const npc of hunt.npcs) if (npc.isRegistered?.() !== false && npc.getHitpoints() > 0) api.removeNpc(npc);
  }

  /** Any blow that lands knocks the player out (Wiki); one that Protect from Melee stops does not. */
  function hitLanded({ target, hit }) {
    const hunt = hunts.get(target);
    if (!hunt || !hunt.npcs.includes(hit?.getAttacker?.()) || !(hit.getHealthLost?.() > 0)) return;
    dismiss(target);
    if (target.getHitpoints() > 0) jail.strike(target, { message: { text: KNOCKED_OUT_TEXT } });
  }

  api.onCustomEvent("combat:damage-applied", hitLanded);
  api.onPlayerLogout(({ player }) => dismiss(player));

  return { call, dismiss, isHunting: (player) => hunts.has(player) };
};

module.exports._test = { GUARD, ARRIVAL_TICKS, LIFETIME_TICKS };
