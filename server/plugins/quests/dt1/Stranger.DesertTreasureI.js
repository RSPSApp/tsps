/**
 * The Stranger (685), who comes for a player carrying one of the diamonds.
 *
 * Wiki (Stranger; Desert Treasure I):
 * - He "appears next to you" at random while a diamond is carried, on a timer started by the quest:
 *   1.5-2 minutes after killing Dessous or Fareed, 5-10 minutes after the Ice diamond, a reclaimed
 *   Blood diamond or the mirrors, 10-15 minutes after killing Kamil.
 * - Never in the warriors' areas, underground or upstairs.
 * - "Simply banking the diamonds will prevent him from appearing further": with no diamond carried
 *   when the timer runs out, he does not come.
 * - Afterwards: "I wonder what that was all about?"
 * - He fights with a poisoned dragon dagger; his stats and poison are the NPC's own.
 *
 * Ours, where no source gives it: he goes when his player logs out, or leaves him (another plane,
 * underground, 32 tiles away); a timer started while another runs replaces it. No capture shows him
 * (the recorded run banked its diamonds), and the Wiki quotes none of his own lines, so he says
 * nothing.
 */
module.exports = function createDesertTreasureIStranger(api, { quest, stageHunt, stageComplete, diamondIds, inBossArea }) {
  const { Location, NpcIdentifiers, RegionManager } = api.core;
  const common = require("./Common.DesertTreasureI")(api);
  const { startDialogue } = require("../QuestRuntime");

  const STRANGER_ID = NpcIdentifiers.STRANGER;
  /** Timer ranges in ticks (0.6 s), by what started them. */
  const TIMERS = {
    dessous: [150, 200],
    fareed: [150, 200],
    ice: [500, 1000],
    blood: [500, 1000],
    mirrors: [500, 1000],
    kamil: [1000, 1500],
  };
  const LEASH = 32;
  const AFTERWARDS = "I wonder what that was all about?";

  /** Each player's pending appearance (a task) and their Stranger once he is out. */
  const timers = new Map();
  const strangers = new Map();

  const hunting = (player) => {
    const stage = quest.getStage(player);
    return stage >= stageHunt && stage < stageComplete;
  };
  const carriesDiamond = (player) => diamondIds.some((id) => player.getInventory().contains(id));
  const aboveGround = (location) => location.getZ() === 0 && location.getY() < 6400;

  /** Starts (or restarts) the countdown to his appearance after `reason` (a TIMERS key). */
  function arm(player, reason, random = Math.random) {
    const range = TIMERS[reason];
    if (!range || !hunting(player)) return null;
    timers.get(player)?.stop();
    const ticks = range[0] + Math.floor(random() * (range[1] - range[0] + 1));
    const task = common.later(player, ticks, () => {
      timers.delete(player);
      waitToAppear(player);
    });
    timers.set(player, task);
    return ticks;
  }

  /** Due: he comes as soon as the player is somewhere he can, while they still carry a diamond. */
  function waitToAppear(player) {
    const task = new (class extends api.core.Task {
      constructor() { super(1, player, true); }
      execute() {
        if (player.isRegistered?.() === false || !hunting(player) || strangers.has(player)) {
          this.stop();
          return;
        }
        if (!carriesDiamond(player)) {
          this.stop();
          return;
        }
        if (!canAppear(player)) return;
        this.stop();
        appear(player);
      }
    })();
    timers.set(player, task);
    api.core.TaskManager.submit(task);
  }

  function canAppear(player) {
    const location = player.getLocation();
    return aboveGround(location) && !inBossArea(location) && !!besideTile(location);
  }

  /** A free tile beside the player. */
  function besideTile(location) {
    const x = location.getX(), y = location.getY(), z = location.getZ();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (RegionManager.canMove(x, y, x + dx, y + dy, z, 1, 1, null)) return new Location(x + dx, y + dy, z);
    }
    return null;
  }

  function appear(player) {
    const tile = besideTile(player.getLocation());
    if (!tile) return null;
    const npc = api.spawnNpc({
      id: STRANGER_ID,
      x: tile.getX(),
      y: tile.getY(),
      z: tile.getZ(),
      owner: player,
      ownerOnly: true,
      wanderRadius: 0,
    });
    if (!npc) return null;
    strangers.set(player, npc);
    npc.getCombat?.()?.attack?.(player);
    return npc;
  }

  function strangerOf(player) {
    const npc = strangers.get(player);
    if (npc && npc.isRegistered?.() === false) {
      strangers.delete(player);
      return null;
    }
    return npc ?? null;
  }

  /** He goes when his player is no longer where he can follow. */
  function followStranger({ player }) {
    const npc = strangerOf(player);
    if (!npc || npc.isDyingFunction?.() === true) return;
    const here = player.getLocation();
    if (aboveGround(here) && here.isWithinDistance(npc.getLocation(), LEASH)) return;
    dismiss(player);
  }

  function dismiss(player) {
    const npc = strangers.get(player);
    strangers.delete(player);
    if (npc && npc.isRegistered?.() !== false && npc.isDyingFunction?.() !== true) api.removeNpc(npc);
  }

  function strangerDied({ npc, npcId, killer, player }) {
    if ((npc?.getId?.() ?? npcId) !== STRANGER_ID) return;
    const owner = npc?.getOwner?.() ?? killer ?? player;
    if (!owner || strangers.get(owner) !== npc) return;
    strangers.delete(owner);
    common.whenFree(owner, () => startDialogue(api, owner, { npcId: STRANGER_ID }, [{ player: [AFTERWARDS] }]));
  }

  function forget({ player }) {
    timers.get(player)?.stop();
    timers.delete(player);
    dismiss(player);
  }

  return { STRANGER_ID, TIMERS, arm, appear, canAppear, followStranger, strangerDied, forget, strangers, timers };
};
