/**
 * The sea trolls outside the colony's gate (4308), from RSProx 20261226T164607-dc3eca5 (revision 243), ticks 2945-3255:
 *
 * - The player and the Wise Old Man are through the tunnel. Three ticks on he hears something, and five after that the first
 *   troll rises, then one every two ticks: three in all. Each leaps ashore with a "Grrr!" and comes for the player, who is held
 *   until the first does.
 * - Seven in all, three at a time: as one dies the next rises, and leaps ashore three ticks later. They rise on 2349,3656 and
 *   2349,3657, and in rsprox 243/976020 on 2349,3658 too (tick 1649).
 *
 * Ours: which of the three tiles a later one rises on, and that a player who comes back to the battle has the same opening
 * again, with those still to be beaten.
 */
const createHold = require("./Hold.GreatBrainRobbery");

const TROLLS = 7;
const AT_ONCE = 3;
const SEA_TROLL = 4308; // swan_troll_ambush
const WARNS_AFTER = 3, RISES_AFTER = 5;
/** `at`: ticks from the first one's rise; `leaps`: from its own to its leap from the sea to `to`. */
const FIRST = [
  { from: [2349, 3659], to: [2347, 3658], at: 0, leaps: 6 },
  { from: [2349, 3657], to: [2347, 3658], at: 2, leaps: 5 },
  { from: [2349, 3655], to: [2347, 3656], at: 4, leaps: 4 },
];
const NEXT = { x: 2349, rows: [3656, 3657, 3658], leaps: 3 };
const CAMERA = { at: [2344, 3658, 900], look: [2346, 3658, 400] };
const RISE_ANIMATION = 3983; // swan_seatroll_water_rise
const RISE_SOUND = 850, LEAP_SOUND = 853; // sea_troll_appear, sea_troll_attack
const SOUND_RADIUS = 5;

module.exports = function createTrolls(api) {
  const { Animation, CacheDefinitions, CountdownTask, Location, TaskManager } = api.core;
  const Hold = createHold(api, null);
  /** Each player's trolls that are not dead yet. */
  const trolls = new Map();

  const setBusy = (player, on) => player.getPacketSender().sendVarbit(CacheDefinitions.getVarbitId("busy"), on ? 1 : 0);

  function rise(player, { from: [x, y], to, leaps }) {
    const troll = api.spawnNpc({ id: SEA_TROLL, x, y, z: 0, wanderRadius: 0, owner: player, ownerOnly: true });
    if (!troll) return;
    trolls.get(player).push(troll);
    troll.getMovementQueue().setBlockMovement(true);
    troll.setPositionToFace(player.getLocation());
    troll.performAnimation(new Animation(RISE_ANIMATION));
    TaskManager.submit(new CountdownTask({}, leaps, () => {
      if (!trolls.get(player)?.includes(troll) || troll.getHitpoints() <= 0) return;
      player.getPacketSender().sendAreaSound(LEAP_SOUND, x, y, 0, 1, 0, SOUND_RADIUS);
      troll.teleportInView(new Location(...to, 0));
      troll.forceChat("Grrr!");
      troll.getMovementQueue().setBlockMovement(false);
      troll.getCombat().attack(player);
    }));
  }

  /**
   * The battle begins, or begins again, with `count` still to be beaten. `warn` has the Wise Old Man hear them; `broken`
   * runs if the player is gone before the first is ashore.
   */
  function open(player, { count, warn, broken }) {
    const mine = [], sender = player.getPacketSender();
    trolls.set(player, mine);
    Hold.start(player, () => {
      if (player.isRegistered()) release(player);
      broken();
    });
    setBusy(player, true);
    Hold.later(player, WARNS_AFTER, warn);
    Hold.later(player, WARNS_AFTER + RISES_AFTER, () => {
      sender.sendInterfaceRemoval();
      const [x, y, height] = CAMERA.at, [lookX, lookY, lookHeight] = CAMERA.look;
      sender.sendCameraMoveTo(x, y, height, { rate: 100, rate2: 100 });
      sender.sendCameraLookAt(lookX, lookY, lookHeight, { rate: 100, rate2: 100 });
      for (const row of FIRST.slice(0, count)) {
        const come = () => {
          if (trolls.get(player) !== mine) return;
          sender.sendAreaSound(RISE_SOUND, ...row.from, 0, 1, 0, SOUND_RADIUS);
          rise(player, row);
        };
        if (row.at === 0) come();
        else TaskManager.submit(new CountdownTask({}, row.at, come));
      }
    });
    Hold.later(player, WARNS_AFTER + RISES_AFTER + FIRST[0].leaps, () => {
      Hold.finish(player);
      release(player);
    });
  }

  function release(player) {
    player.getPacketSender().sendCameraReset();
    setBusy(player, false);
  }

  /** `troll` is dead; false if it is none of the player's, or was counted before. */
  function fell(player, troll) {
    const mine = trolls.get(player), index = mine?.indexOf(troll) ?? -1;
    if (index === -1) return false;
    mine.splice(index, 1);
    return true;
  }

  /** The next one rises, with `left` to be beaten, unless as many are there already. */
  function next(player, left) {
    if (trolls.get(player).length >= Math.min(left, AT_ONCE)) return;
    const { x, rows, leaps } = NEXT, y = rows[Math.floor(Math.random() * rows.length)];
    player.getPacketSender().sendSoundEffect(RISE_SOUND, 1, 0, 255);
    rise(player, { from: [x, y], to: [x - 1, y], leaps });
  }

  function remove(player) {
    Hold.finish(player);
    for (const troll of trolls.get(player) ?? []) api.removeNpc(troll);
    trolls.delete(player);
  }

  return { TROLLS, WARNS_AFTER, open, fell, next, remove, has: (player) => trolls.has(player), of: (player) => trolls.get(player) ?? [] };
};
