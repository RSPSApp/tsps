"use strict";

/**
 * The inner section of Zemouregal's Base in The Curse of Arrav: the sewer between the kitchen and the vault's
 * corridor, and the storage room's chest.
 *
 * RSProx capture 20261225T122747-4522a0d (rev 243), ticks 10906-11027:
 * - A pipe fades the screen out, puts the player at its other end three ticks later and fades back in a tick after
 *   that: the kitchen's 50523 to 3741,4592 (10907-10911), the sewer's 50525 to 3607,4579 (10992-10996). The two
 *   the capture did not use (50524 and 50526) lead back the same way; rsprox 3227 comes out of the sewer on 3609,4599.
 * - 26 generators (14134) stand in the sewer. In all 61 discharges the player had stood within five tiles and in sight
 *   the tick before; 61 of the 79 generator-ticks like that had one, so they fire on three ticks in four. Half
 *   are on the generator's own tile (map anim 2657, area sound 7816), half a bolt five tiles north, east, south or
 *   west with one of four other sounds.
 * - Without insulated boots the tick after the first discharge in range shocks the player (10916 and 10939): the
 *   message, 13 and 12 damage, and the kitchen's end of the pipe a tick later. With them the whole way was unharmed.
 * - The chest takes three ticks to pick, failed once (11013-11016) and opened once (11020-11023), with no
 *   lockpick in the pack.
 *
 * Ours, from that one run: the shock's formula (a tenth of the player's hitpoints and 5, which gives both hits at 87
 * and 74) and that it never kills; and the chest's one in two. With a lockpick the chest never fails: the Wiki (The Curse of
 * Arrav, recommended items) has it "to avoid small lockpick fails".
 */
const { createQuestScenes } = require("../QuestScenes");
const PlayerHitSounds = require("../../combat/PlayerHitSounds.plugin");

const PIPES = new Map([
  [50523, [3741, 4592]], // mah3_sewer_wall_entrance, the kitchen's
  [50524, [3609, 4599]], // its other end, in the sewer
  [50525, [3607, 4579]], // mah3_sewer_wall_exit2, in the sewer
  [50526, [3740, 4573]], // the corridor's
]);
const SEWER_EXIT_PIPE = 50525;
const KITCHEN = [3609, 4599];
const PIPE_TICKS = { arrive: 3, fadeIn: 1 };

const SEWER_ZONE = { minX: 3726, maxX: 3762, minY: 4555, maxY: 4598, levels: [0] };
const GENERATOR_NPC_ID = 14134; // coa_electricty_generator
const GENERATORS = [
  [3741, 4584], [3748, 4584], [3751, 4588], [3733, 4578], [3734, 4579], [3736, 4579], [3743, 4583], [3746, 4579], [3752, 4583],
  [3754, 4580], [3734, 4576], [3736, 4576], [3754, 4576], [3738, 4573], [3734, 4572], [3754, 4570], [3744, 4566], [3747, 4566],
  [3757, 4566], [3741, 4562], [3753, 4562], [3744, 4558], [3747, 4558], [3735, 4562], [3734, 4566], [3730, 4565],
];
const DISCHARGE = {
  range: 5, chance: 3 / 4, bolt: 1 / 2, graphic: 2657, length: 5, cycles: 60, angle: 2,
  sound: 7816, boltSounds: [7792, 7790, 7830, 7803], soundRange: 6,
};
const DIRECTIONS = [[0, 1], [1, 0], [0, -1], [-1, 0]];
const SHOCK = {
  message: "The energy surges in the area force you to flee...", graphic: 560, animation: 11808, sound: 577, fadeCycles: 15, fadeIn: 2,
};

const CHEST = {
  closed: 50530, open: 50531, ticks: 3, openTicks: 2, chance: 1 / 2, pickAnimation: 10095, openAnimation: 536,
  trying: "You attempt to pick the lock on the chest...", failed: "You fail to pick the lock on the chest.",
};
const SOUND = { PICK: 2407, LOCKED: 2402, UNLOCK: 2419, CHEST_OPEN: 52, CHEST_CLOSE: 51 };

module.exports = function registerBase(api, heist) {
  const { Animation, CountdownTask, GameObject, Graphic, HitDamage, HitMask, ItemIdentifiers, Location, RegionManager, TaskManager,
    TimedObjectReplacementTask, World } = api.core;
  const Scenes = createQuestScenes(api);
  /** Players a pipe, a shock or the chest's lock holds, each with the tile it holds them on. */
  const held = new WeakMap();
  /** Players in the sewer. */
  const sewer = new Set();
  let running = false;

  const tile = ([x, y]) => new Location(x, y, 0);
  const sound = (player, id, delay = 0) => player.getPacketSender().sendSoundEffect(id, 1, delay, 255);
  const animate = (player, id, delay = 0) => player.performAnimation(new Animation(id, delay));

  function hold(player) {
    const generation = player.getMovementQueue().reset().setBlockMovement(true).getBlockMovementGeneration();
    held.set(player, { generation, serial: player.getTeleportSerial(), at: player.getLocation().clone() });
  }

  /** Whether `player` is still alive where they were held; one who has died or been moved off is let go. */
  function stillHeld(player) {
    const own = held.get(player);
    if (own && player.getHitpoints() > 0 && player.getTeleportSerial() === own.serial && player.getLocation().equals(own.at)) return true;
    letGo(player);
    return false;
  }

  /** Lets the player walk again, unless something else holds them by now. */
  function letGo(player) {
    const own = held.get(player);
    if (!held.delete(player)) return;
    const queue = player.getMovementQueue();
    if (queue.getBlockMovementGeneration() === own.generation) queue.setBlockMovement(false);
  }

  /** The screen goes dark and the player is at `to` `ticks` later; it comes back `fadeIn` after that. */
  function carry(player, to, ticks, fadeIn, cycles, arrived) {
    Scenes.fade(player, true, cycles);
    Scenes.later(player, ticks, () => {
      if (!stillHeld(player)) return void Scenes.fade(player, false);
      player.moveTo(tile(to));
      Object.assign(held.get(player), { serial: player.getTeleportSerial(), at: player.getLocation().clone() });
      arrived?.();
      Scenes.later(player, fadeIn, () => {
        letGo(player);
        Scenes.fade(player, false);
      });
    });
  }

  function handlePipe({ player, objectId }) {
    const to = PIPES.get(objectId);
    if (!to) return false;
    // rsprox 3227 ticks 720-785: a finished account still goes through.
    if (!heist.begun(player) || held.has(player)) return true;
    hold(player);
    carry(player, to, PIPE_TICKS.arrive, PIPE_TICKS.fadeIn, undefined, () => {
      if (objectId === SEWER_EXIT_PIPE) heist.sewerCrossed(player);
    });
    return true;
  }

  // ------------------------------------------------------------------ the generators

  function enterSewer({ player }) {
    sewer.add(player);
    if (running) return;
    running = true;
    const tick = () => TaskManager.submit(new CountdownTask(sewer, 1, () => {
      for (const player of sewer) if (player.isRegistered() === false) sewer.delete(player);
      running = sewer.size > 0;
      if (!running) return;
      tick();
      for (const generator of GENERATORS) discharge(generator);
    }));
    tick();
  }

  function inReach([x, y], player) {
    const at = player.getLocation();
    return player.getHitpoints() > 0 && Math.max(Math.abs(at.getX() - x), Math.abs(at.getY() - y)) <= DISCHARGE.range
      && RegionManager.canProjectileMove(at.getX(), at.getY(), x, y, 0, 1, 1, null);
  }

  /** Runs before the tick's movement, so a player's tile here is where the last tick left them. */
  function discharge(generator, random = Math.random) {
    const near = [...sewer].filter((player) => inReach(generator, player));
    if (near.length === 0 || random() >= DISCHARGE.chance) return;
    const [x, y] = generator, from = tile(generator);
    const bolt = random() < DISCHARGE.bolt ? DIRECTIONS[Math.floor(random() * DIRECTIONS.length)] : null;
    const heard = bolt ? DISCHARGE.boltSounds[Math.floor(random() * DISCHARGE.boltSounds.length)] : DISCHARGE.sound;
    for (const viewer of sewer) {
      const sender = viewer.getPacketSender();
      if (!from.isViewableFrom(viewer.getLocation())) continue;
      if (bolt) {
        const to = tile([x + bolt[0] * DISCHARGE.length, y + bolt[1] * DISCHARGE.length]);
        sender.sendProjectile(from, to, 0, DISCHARGE.cycles, DISCHARGE.graphic, 0, 0, null, 0, DISCHARGE.angle, 0);
      } else {
        sender.sendGraphic(new Graphic(DISCHARGE.graphic), from);
      }
      sender.sendAreaSound(heard, x, y, 0, 1, 0, DISCHARGE.soundRange);
    }
    for (const player of near) {
      if (insulated(player) || held.has(player)) continue;
      Scenes.later(player, 1, () => shock(player));
    }
  }

  const insulated = (player) => player.getEquipment().contains(ItemIdentifiers.INSULATED_BOOTS);

  function shock(player) {
    if (held.has(player) || !sewer.has(player) || player.getHitpoints() <= 0) return;
    hold(player);
    player.sendMessage(SHOCK.message);
    player.performGraphic(new Graphic(SHOCK.graphic));
    animate(player, SHOCK.animation);
    sound(player, SHOCK.sound);
    const damage = Math.min(Math.floor(player.getHitpoints() / 10) + 5, player.getHitpoints() - 1);
    const hit = new HitDamage(damage, damage > 0 ? HitMask.RED : HitMask.BLUE).onApplied((taken) => {
      if (taken > 0) PlayerHitSounds.playOwnHurtSound(player);
    });
    player.getCombat().getHitQueue().addPendingDamage([hit]);
    carry(player, KITCHEN, 1, SHOCK.fadeIn, SHOCK.fadeCycles, () => animate(player, -1));
  }

  // ------------------------------------------------------------------ the storage room's chest

  function pickChest(player, chest) {
    if (held.has(player)) return;
    hold(player);
    player.sendMessage(CHEST.trying);
    animate(player, CHEST.pickAnimation);
    sound(player, SOUND.PICK, 5);
    Scenes.later(player, CHEST.ticks, () => {
      if (!stillHeld(player)) return;
      if (!player.getInventory().contains(ItemIdentifiers.LOCKPICK) && Math.random() >= CHEST.chance) {
        letGo(player);
        player.sendMessage(CHEST.failed);
        sound(player, SOUND.LOCKED);
        return;
      }
      animate(player, CHEST.openAnimation, 10);
      sound(player, SOUND.UNLOCK);
      sound(player, SOUND.CHEST_OPEN, 10);
      Scenes.later(player, 1, () => {
        if (!stillHeld(player)) return;
        letGo(player);
        sound(player, SOUND.CHEST_CLOSE, 45);
        heist.chestOpened(player);
      });
      if (!chest || chest.getId() !== CHEST.closed || opened.has(chest)) return;
      opened.add(chest);
      const open = new GameObject(CHEST.open, chest.getLocation().clone(), chest.getType(), chest.getFace(), null);
      TaskManager.submit(new TimedObjectReplacementTask(chest, open, CHEST.openTicks));
      TaskManager.submit(new CountdownTask(chest, CHEST.openTicks + 1, () => opened.delete(chest)));
    });
  }
  /** The chest while someone has it open. */
  const opened = new Set();

  // ------------------------------------------------------------------ registration

  function placeGenerators() {
    const placed = new Set();
    for (const npc of World.getNpcs()) if (npc?.getId?.() === GENERATOR_NPC_ID) placed.add(`${npc.getLocation().getX()},${npc.getLocation().getY()}`);
    for (const [x, y] of GENERATORS) if (!placed.has(`${x},${y}`)) api.spawnNpc({ id: GENERATOR_NPC_ID, x, y, z: 0, wanderRadius: 0 });
  }

  api.onServerStartup(placeGenerators);
  api.onZoneEnter(SEWER_ZONE, enterSewer);
  api.onZoneExit(SEWER_ZONE, ({ player }) => sewer.delete(player));
  api.onPlayerLogout(({ player }) => sewer.delete(player));

  return { handlePipe, pickChest };
};

module.exports._test = { DISCHARGE, GENERATORS, CHEST };
