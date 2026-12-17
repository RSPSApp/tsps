"use strict";
const Common = require('./Common.DukeSucellus');
const Model = require('./Model.DukeSucellus');
function gas(fight, tile, preparation = false) {
  const s = fight.session, t = Common.data.timing, g = Common.data.graphics;
  const spawnDelay = preparation ? 0 : 2;
  const spawn = () => {
    const vent = s.spawnPassive(Common.data.npcs.vent, [tile[0] - 1, tile[1] - 1], 0);
    if (!vent)
      return;
    const warning = preparation ? 4 : 1, end = preparation ? 11 : t.combatGasMinTicks + Common.random(t.combatGasMaxTicks - t.combatGasMinTicks);
    s.passiveExpiry.set(vent, s.tick + end + 4);
    vent.performGraphic(Common.core.Graphic.delayed(g.gasSpawn, warning * 30));
    const sounds = Common.data.sounds;
    Common.areaSound(s, sounds.ventSpawn, tile);
    for (let tick = warning + 2; tick < end; tick += 2)
      fight.at(tick, () => {
        vent.performGraphic(new Common.core.Graphic(g.gasIdle));
        Common.areaSound(s, sounds.ventIdle, tile);
      });
    for (let tick = warning + 1; tick < end; tick++)
      fight.at(tick, () => {
        if (Model.near(Common.source(s, s.player.getLocation()), tile)) {
          Common.hurt(fight, Common.faceCovered(s.player) ? 4 : (preparation ? 12 : fight.stats?.gas ?? 12));
          Common.drainPrayer(s.player, 4);
        }
      });
    fight.at(end, () => vent.performGraphic(new Common.core.Graphic(g.gasEnd)));
  };
  if (spawnDelay)
    fight.at(spawnDelay, spawn);
  else
    spawn();
}
function eye(fight, ordinal) {
  const s = fight.session;
  for (const index of [ordinal, ordinal + 3]) {
    const spec = Common.data.extremities[index], west = spec.face === 3, variant = west ? ordinal : [2, 0, 1][ordinal];
    const object = s.place(spec.id, spec.tile, spec.face);
    s.player.getPacketSender().sendObjectAnimation(object, new Common.core.Animation(Common.data.animations.eyeRouse[variant]));
    const cone = s.spawnPassive(Common.data.npcs.cones[variant], [Common.data.preparation.eyeConeX[west ? "west" : "east"], spec.tile[1] - 1], (west ? Common.core.Direction.EAST : Common.core.Direction.WEST).getId());
    if (cone)
      s.passiveExpiry.set(cone, s.tick + 4);
    fight.at(5, () => {
      if (Model.extremityHit(spec, Common.source(s, s.player.getLocation()))) {
        const protectedMagic = Common.protectedFrom(s.player, 'PROTECT_FROM_MAGIC');
        Common.hurt(fight, protectedMagic ? 55 : 70, { min: protectedMagic ? 40 : 50 });
        Common.drainPrayer(s.player, Math.floor(s.player.getSkillManager().getCurrentLevel(Common.core.Skill.PRAYER) / 4));
        fight.freeze(5);
      }
      s.player.getPacketSender().sendObjectAnimation(object, new Common.core.Animation(Common.data.animations.eyeSleep));
    });
  }
}
function ice(fight, tile) {
  const s = fight.session;
  Common.graphic(s, Common.data.graphics.iceWarning, tile);
  fight.at(Common.data.timing.iceWarning, () => {
    Common.graphic(s, Common.data.graphics.iceImpact, tile);
    Common.areaSound(s, Common.data.sounds.iceImpact, tile);
    if (Model.near(Common.source(s, s.player.getLocation()), tile, 0)) {
      Common.hurt(fight, 18);
      fight.freeze(2, true);
    }
  });
}
function preparation(fight) {
  const s = fight.session, tick = s.tick;
  // Independent room clocks, observed repeatedly in normal-variant actors in event captures 1751/1827.
  const eyePhase = (tick - 2) % 15;
  if (tick >= 2 && [0, 2, 4].includes(eyePhase))
    eye(fight, eyePhase / 2);
  if (tick >= 15 && (tick - 15) % 25 === 0) {
    const phase = Math.floor((tick - 15) / 25) % 3;
    for (let row = 0; row < 3; row++)
      gas(fight, Common.data.vents[row * 3 + ((2 - row + phase) % 3)], true);
  }
  if (tick >= 4 && [0, 4, 5].includes(tick % 6)) {
    const iceArea = Common.data.preparation.ice;
    for (const x of iceArea.columns)
      for (let y = iceArea.minY; y <= iceArea.maxY; y++) {
        if (y === iceArea.skipY)
          continue;
        // The corridor widens by one tile at its southern entrance (1703/1827).
        if (iceArea.entranceColumns.includes(x) && y > iceArea.entranceMaxY)
          continue;
        // Empirical density, not a claim to recover Jagex's unpublished RNG.
        if (Common.random(19) === 0)
          ice(fight, [x, y]);
      }
  }
}
function clear(fight) {
  for (const npc of [...fight.session.passive])
    if (npc.getId() !== Common.data.npcs.vatTimer) {
      if (npc.getId() === Common.data.npcs.vent) {
        npc.performGraphic(new Common.core.Graphic(Common.data.graphics.gasEnd));
        fight.session.passiveExpiry.set(npc, fight.session.tick + 4);
      }
      else
        fight.session.removePassive(npc);
    }
}
const BILE_LINE = "<col=e00a19>Duke Sucellus covers you in bile. It slowly drips off your body and onto the floor.</col>";
/** Awakened: the player drips pools for `bileTicks`. */
function bile(fight) {
  fight.bileUntil = fight.session.tick + fight.stats.bileTicks;
  fight.bileFrom = null;
  fight.player.sendMessage(BILE_LINE);
}
/**
 * Awakened, each tick (Wiki Duke Sucellus/Strategies): pools left by the bile hurt 9-12 a tick, and
 * below about 32% health an Orb of Darkness crosses the row in front of him from either side,
 * hitting up to 27 and draining every combat stat by 8.
 */
function awakened(fight) {
  const s = fight.session, stats = fight.stats;
  const here = Common.source(s, s.player.getLocation());
  const key = here.join(",");
  for (const [tile, pool] of fight.pools)
    if (s.tick >= pool.until)
      removePool(fight, tile);
  if (fight.pools.has(key)) {
    Common.hurt(fight, 12, { min: 9, mask: Common.core.HitMask.GREEN });
    // Poisons from 2 damage unless immune (Wiki; rsprox 1000277).
    Common.core.CombatFactory.poisonEntity(s.player, stats.poisonSeverity);
  }
  if (s.tick < fight.bileUntil) {
    // A run step drips on its middle tile too, and a pool is not renewed (rsprox 1000277).
    // The tick the bile lands drips where the player stands, not on the step that led there.
    const via = fight.bileFrom && s.runVia ? Common.source(s, s.runVia) : null;
    for (const tile of via ? [via, here] : [here]) {
      if (!fight.pools.has(tile.join(",")))
        fight.pools.set(tile.join(","), { until: s.tick + stats.poolTicks, loc: s.place(stats.poolLoc, tile) });
    }
    fight.bileFrom = here;
  }
  if (fight.orb) {
    const orb = fight.orb;
    orb.x += orb.step;
    if (orb.x < orb.west || orb.x > orb.east)
      return clearOrb(fight);
    // rsprox 3285: a tile a tick as a teleport with the jump flag clear, in view the whole way;
    // a plain moveTo drops it from view every tick and it flickers across the room.
    orb.npc.teleportInView(s.tile([orb.x, orb.y]));
    if (!orb.hit && here[0] === orb.x && here[1] === orb.y) {
      orb.hit = true;
      Common.hurt(fight, stats.orbHit);
      const skills = s.player.getSkillManager();
      const { Skill } = Common.core;
      for (const skill of [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE, Skill.RANGED, Skill.MAGIC])
        skills.setCurrentLevel(skill, Math.max(0, skills.getCurrentLevel(skill) - stats.orbDrain), true);
    }
    return;
  }
  if (fight.boss.getHitpoints() > stats.hitpoints * 0.32 || s.tick < fight.nextOrb)
    return;
  const [west, east] = stats.orbColumns, y = stats.orbRow;
  const step = Common.random(1) === 0 ? 1 : -1;
  const x = step === 1 ? west : east;
  const npc = s.spawnPassive(stats.orbNpc, [x, y], 0);
  if (!npc)
    return;
  fight.nextOrb = s.tick + stats.orbEveryTicks;
  fight.orb = { npc, x, y, step, west, east, hit: false };
}
function clearOrb(fight) {
  if (!fight.orb)
    return;
  fight.session.removePassive(fight.orb.npc);
  fight.orb = null;
}
function removePool(fight, tile) {
  Common.core.ObjectManager.deregister(fight.pools.get(tile).loc, true);
  fight.pools.delete(tile);
}
function clearAwakened(fight) {
  clearOrb(fight);
  for (const tile of [...fight.pools.keys()])
    removePool(fight, tile);
  fight.bileUntil = 0;
}
module.exports = { gas, eye, ice, preparation, clear, bile, awakened, clearAwakened };
