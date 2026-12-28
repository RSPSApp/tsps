"use strict";

/** What the superiors' fights share (../SuperiorSlayerMonsters.plugin.js). */
const CloseIn = require("../CloseIn");

let core = null;

function bind(api) {
  core = api.core;
}

/** Tiles between a monster's footprint and its target: 1 beside it. */
function tilesAway(npc, target) {
  const [ax, ay, bx, by] = CloseIn.footprint(npc);
  const [cx, cy, dx, dy] = CloseIn.footprint(target);
  return Math.max(0, cx - bx, ax - dx, cy - by, ay - dy);
}

/** Shoots from the monster's centre at `to`, a player to follow or a tile (`end` in client cycles). */
function shoot(npc, to, shot, end = shot.end) {
  const following = to.isPlayer ? to : null;
  new core.Projectile(core.Projectile.centreOf(npc), following ? to.getLocation() : to, following, shot.id, shot.start,
    end, shot.startHeight / 4, shot.endHeight / 4, npc.getPrivateArea())
    .withSource(npc).withAngle(shot.angle).withProgress(shot.progress).sendProjectile();
}

function sound(target, id, delay = 0) {
  if (target.isPlayer()) core.Sounds.sendSound(target, new core.Sound(id, 1, delay, 0));
}

const play = (npc, id) => npc.performAnimation(new core.Animation(id));

const later = (ticks, action) => core.TaskManager.submit(new core.CountdownTask(null, ticks, action));

/** Whether an attack in the air still finds its target: both alive, in the same world, the player not teleporting away. */
const stillFighting = (npc, player) => npc.isRegistered() && npc.getHitpoints() > 0
  && player.isRegistered() && player.getHitpoints() > 0 && !player.isUntargetable() && npc.getPrivateArea() === player.getPrivateArea();

const roll = ([low, high]) => core.Misc.randomInclusive(low, high);

module.exports = { bind, core: () => core, tilesAway, shoot, sound, play, later, stillFighting, roll };
