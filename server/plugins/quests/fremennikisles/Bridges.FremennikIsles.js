/**
 * The Fremennik Isles: repairing the two broken rope bridges north of Neitiznot (#6715 item 3).
 *
 * Crossing them is the Agility shortcut "Rope bridge (Neitiznot)" (agility-shortcuts.json); the quest only says when it
 * may start.
 *
 * Sources:
 *  - The repair's steps and ticks: live footage, frame by frame. V1 (https://www.youtube.com/watch?v=lN7lmxbMYfQ, real
 *    time) from 10:13 (west bridge) and 10:58 (middle bridge), the same on both; V2
 *    (https://www.youtube.com/watch?v=HcZR9PLnh_s, 9:01-9:08, sped up) agrees. No chat message. The animations were
 *    matched by playing the candidates in our client.
 *  - The bridges' state: the cache's 21628/21629 (varbit 3313) and 21630/21631 (varbit 3314) show 21510 (broken) at 0 and
 *    21509 (whole) at 1. rsprox capture 3026 (after the quest): both are 1. The runite bridge's 3315 is still 0 there,
 *    so nothing here sets it.
 *  - Wiki (The Fremennik Isles, Bridge repairs): Construction 20 is boostable; prayers can't be activated during the
 *    repair, but last if they were on before; the damage taken meanwhile lands at once after it.
 *
 * Ours: from the north end the same steps run southwards (every repair seen starts from the south). Logging out waits for
 * the repair, and the inventory, worn items and spells do nothing until it ends, as the player is in a script.
 */
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");

const WEST = 1;
const MIDDLE = 2;

/** `south` and `north` are the bridge's ends, `gap` the multiloc on its two middle tiles. */
const BRIDGES = Object.freeze([
  Object.freeze({ bit: WEST, varbit: 3313, x: 2314, south: 21310, north: 21311, gap: 21628 }),
  Object.freeze({ bit: MIDDLE, varbit: 3314, x: 2355, south: 21312, north: 21313, gap: 21630 }),
]);
const SOUTH_END_Y = 3840;
const NORTH_END_Y = 3847;
const WHOLE_PLANKS = 21509;

/** `human_pickupfloor`: crouched, both hands empty, over the logs and then the rope. */
const LAY = 827;
/** `human_woodcrafting_knife`: its two loops last just over 7 ticks. */
const WORK = 5756;
/** Longer than the repair, which ends the delay itself. */
const DELAY_TICKS = 40;

const REPAIR_LEVEL = 20;
/** Two of each for each of the two gaps. */
const PER_GAP = 2;
const GAPS = 2;

/** The interfaces whose buttons do nothing meanwhile: a dropped log would otherwise be laid all the same. */
const HELD_INTERFACES = ["inventory", "wornitems", "magic_spellbook", "prayerbook"];
/** The quick-prayer orb is held too; its setup (its other options) only opens an interface. */
const PRAYER_ORBS = ["orbs:prayerbutton", "orbs_nomap:prayerbutton", "orbs_osm:prayerbutton"];

/**
 * `repaired(player)`: the saved bits, with those a finished repair stage implies; `setRepaired(player, bit)` saves one.
 */
function createBridges(api, { repaired, setRepaired }) {
  const { CacheDefinitions, GameObject, ItemIdentifiers, Location, MapObjects, Skill } = api.core;
  const MATERIALS = [ItemIdentifiers.SPLIT_LOG, ItemIdentifiers.ROPE];
  /** The repair each player is on, until it ends: how much of each material it has used. */
  const repairing = new Map();

  const at = (objectId) => BRIDGES.find((bridge) => bridge.south === objectId || bridge.north === objectId) ?? null;

  /** Shows the player each bridge as they left it. */
  function sync(player) {
    const bits = repaired(player);
    for (const { bit, varbit } of BRIDGES) player.getPacketSender().sendVarbit(varbit, bits & bit ? 1 : 0);
  }

  /** Why the player can't repair a bridge, or null. The lines are the Wiki transcript's. */
  function refusal(player) {
    const inventory = player.getInventory();
    const skills = player.getSkillManager();
    const level = Math.max(skills.getMaxLevel(Skill.CONSTRUCTION), skills.getCurrentLevel(Skill.CONSTRUCTION));
    const [logs, rope] = MATERIALS.map((id) => inventory.getAmount(id));
    if (!inventory.contains(ItemIdentifiers.KNIFE)) return "You will need a knife to repair the bridge.";
    if (level < REPAIR_LEVEL) return "You need a Construction level of 20 to repair the bridge.";
    if (logs < PER_GAP * GAPS) return "You need four split logs to repair the bridge.";
    if (rope < PER_GAP * GAPS) return "You need four lengths of rope to repair the bridge.";
    return null;
  }

  function use(player, itemId, amount) {
    const used = repairing.get(player);
    player.getInventory().deleteNumber(itemId, amount);
    used.set(itemId, (used.get(itemId) ?? 0) + amount);
  }

  /**
   * One varbit covers both gaps, but the near one is whole 13 ticks before the far one: until then only this player is
   * sent whole planks there.
   */
  function showGap(player, bridge, y, whole) {
    const gap = MapObjects.get(bridge.gap, new Location(bridge.x, y, 0), null);
    if (!gap) return;
    player.getPacketSender().sendObject(whole
      ? new GameObject(WHOLE_PLANKS, gap.getLocation().clone(), gap.getType(), gap.getFace(), null)
      : gap);
  }

  /** The bridge is whole: saved, and shown by its varbit alone. */
  function mend(player, bridge, near) {
    setRepaired(player, bridge.bit);
    sync(player);
    showGap(player, bridge, near, false);
  }

  /**
   * Repairs the bridge from the end the player clicked, then walks them off the other one. Ticks from the first logs:
   * 0 logs, 4 the near gap is whole, 5 rope, 6-13 knife work, 14 logs, 17 the far gap is whole, 19 rope, 20-27 knife
   * work, 28 on along the bridge.
   */
  function repair(player, bridge, objectId) {
    if (ObstacleRunner.isBusy(player)) return;
    const northwards = objectId === bridge.south;
    const step = northwards ? 1 : -1;
    const first = northwards ? SOUTH_END_Y : NORTH_END_Y;
    const along = northwards ? "north" : "south";
    /** The bridge's tile `n` tiles past the end the player starts at. */
    const tile = (n) => [bridge.x, first + n * step];
    const near = tile(3)[1];
    const [logs, rope] = MATERIALS;
    const lay = (itemId) => [{ anim: LAY }, { run: () => use(player, itemId, PER_GAP) }];

    repairing.set(player, new Map());
    player.getCombat().holdFullStall(true);
    player.delayFor(DELAY_TICKS);
    ObstacleRunner.run({ player }, [
      { walk: [tile(-1), tile(0), tile(1), tile(2)] },
      ...lay(logs),
      { wait: 4 },
      { run: () => showGap(player, bridge, near, true) },
      { walk: [tile(3)] },
      { faceDir: "east" },
      ...lay(rope),
      { wait: 1 },
      { anim: WORK },
      { wait: 8 },
      { faceDir: along },
      ...lay(logs),
      { wait: 3 },
      { run: () => mend(player, bridge, near) },
      { walk: [tile(4)] },
      { faceDir: "west" },
      { wait: 1 },
      ...lay(rope),
      { wait: 1 },
      { anim: WORK },
      { wait: 8 },
      { faceDir: along },
      { wait: 1 },
      { walk: [tile(5), tile(6), tile(7), tile(8)] },
    ], { onFinish: (completed) => finish(player, bridge, near, new Location(...tile(-1), 0), completed) });
  }

  /**
   * The repair's end, played out or cut short (a kick or a lost connection runs its walk through; an admin's teleport or
   * a death stops it where it is). Once the first logs are down it counts as done, and takes the rest of the materials.
   * Before that nothing happened: a player who leaves the game there is back where they started.
   */
  function finish(player, bridge, near, start, completed) {
    const used = repairing.get(player);
    repairing.delete(player);
    player.endDelay();
    player.getCombat().releaseFullStall();
    if (!used?.size) {
      if (completed) player.setLocation(start);
      return;
    }
    for (const itemId of MATERIALS) {
      const left = PER_GAP * GAPS - (used.get(itemId) ?? 0);
      if (left > 0) player.getInventory().deleteNumber(itemId, left);
    }
    if (!(repaired(player) & bridge.bit)) mend(player, bridge, near);
  }

  let held;
  /** Wiki: prayers can't be activated during the repair. */
  function holdButtons(event) {
    const { player, packet } = event;
    if (!packet || !repairing.has(player)) return;
    const ids = (names, lookup) => new Set(names.map((name) => lookup.call(CacheDefinitions, name)).filter(Number.isInteger));
    held ??= {
      groups: ids(HELD_INTERFACES, CacheDefinitions.getInterfaceId),
      orbs: ids(PRAYER_ORBS, CacheDefinitions.getComponentId),
    };
    if (held.groups.has(packet.groupId) || (held.orbs.has(packet.widgetId) && packet.buttonNum === 1)) event.handled = true;
  }

  function holdLogout(event) {
    if (repairing.has(event.player)) event.allow = false;
  }

  function register() {
    api.onCustomEvent("player:widget-action", holdButtons);
    api.onCanLogout(holdLogout);
  }

  return { at, refusal, register, repair, sync };
}

module.exports = { WEST, MIDDLE, createBridges };
