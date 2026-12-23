/**
 * The gryphons' knockback, shared by the ordinary gryphons (Gryphons.plugin.js) and the Shellbane
 * gryphon (plugins/bosses/shellbane/): a light player is thrown up to 3 tiles, a heavy one's
 * weight leaves the gryphon stunned, and clicking it then shoves it back a tile. How often, from
 * what weight and for how much damage is each gryphon's own. Values and sources: ../data/gryphons.json.
 */
const fs = require("fs");
const path = require("path");

const DATA = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "gryphons.json"), "utf8"));

/** RegionManager.canMoveIsBlocked's direction for each step. */
const STEP = { "-1,1": 0, "0,1": 1, "1,1": 2, "-1,0": 3, "1,0": 4, "-1,-1": 5, "0,-1": 6, "1,-1": 7 };

let ids = null;

function resolve(core) {
  if (ids) return ids;
  const cache = core.CacheDefinitions;
  ids = {
    thrownSeq: cache.getSeqId(DATA.throw.names.seq),
    thrownSpotanim: cache.getSpotanimId(DATA.throw.names.spotanim),
    busy: cache.getVarbitId(DATA.throw.names.busy),
    stunSpotanim: cache.getSpotanimId(DATA.stun.names.spotanim),
  };
  return ids;
}

/** Runs `action` on the next tick. */
function nextTick(core, action) {
  core.TaskManager.submit(new (class extends core.Task {
    constructor() {
      super(1, null, false);
    }
    execute() {
      this.stop();
      action();
    }
  })());
}

/** Kilograms worn: only equipped items count (Wiki: Gryphon, Shellbane_gryphon/Strategies). */
function wornWeight(core, player) {
  let grams = 0;
  for (const item of player.getEquipment?.()?.getItems?.() ?? []) {
    const id = item?.getId?.() ?? -1;
    if (id >= 0) grams += Number(core.ItemDefinition.forId(id)?.getWeight?.()) || 0;
  }
  return grams / 1000;
}

/** The client's angle for looking along `dx`, `dy`: 0 south, 512 west, 1024 north, 1536 east. */
function angleOf(dx, dy) {
  return (Math.round(1024 + (Math.atan2(dx, dy) * 2048) / (2 * Math.PI)) + 2048) % 2048;
}

/**
 * Where a player at `at` ends up when thrown from `centre` ([x, y], halves allowed): straight or
 * diagonally away, up to 3 tiles, ending at the first step the map doesn't allow. It never slides
 * along a wall (recorded: 2, 1 and 0 tiles into walls).
 */
function landing(core, at, centre, allowed = () => true) {
  const dx = Math.sign(at.getX() - centre[0]);
  const dy = Math.sign(at.getY() - centre[1]);
  let to = at;
  if (!dx && !dy) return { to, dx, dy };
  for (let i = 0; i < DATA.throw.tiles; i++) {
    const next = to.transform(dx, dy);
    if (!allowed(next) || !core.RegionManager.canMoveIsBlocked(to, STEP[`${dx},${dy}`], null)) break;
    to = next;
  }
  return { to, dx, dy };
}

/**
 * Throws the player: the slide, its look and `message` on this tick; the hit is the caller's, on the
 * next. The player's own attack ends with it (recorded: they stand still until they click again).
 */
function throwBack(core, player, { centre, allowed, message = DATA.throw.message, cycles = DATA.throw.cycles }) {
  const { Animation, ForceMovement, Graphic, Location, Sound, Sounds } = core;
  const { thrownSeq, thrownSpotanim, busy } = resolve(core);
  const from = player.getLocation().clone();
  const { to, dx, dy } = landing(core, from, centre, allowed);
  const sender = player.getPacketSender();
  player.sendMessage(message);
  sender.sendVarbit(busy, 1);
  player.getCombat().reset(false);
  let slide = null;
  if (to !== from) {
    const angle = angleOf(-dx, -dy);
    slide = new ForceMovement(
      // ForceMovement reads directions 0-3 as north, east, south and west, so south's angle 0 goes as 2.
      from, new Location(to.getX() - from.getX(), to.getY() - from.getY()), cycles[0], cycles[1], angle === 0 ? 2 : angle, thrownSeq,
    );
    player.setForceMovement(slide);
    player.moveTo(to);
  }
  player.performAnimation(new Animation(thrownSeq));
  player.performGraphic(Graphic.atHeight(thrownSpotanim, DATA.throw.height));
  Sounds.sendSound(player, new Sound(DATA.throw.sound, 1, 0, 0));
  nextTick(core, () => {
    if (slide && player.getForceMovement() === slide) player.setForceMovement(null);
    if (!player.isRegistered()) return;
    sender.sendVarbit(busy, 0);
    player.performAnimation(new Animation(-1));
  });
  return to;
}

/** The player is too heavy: they brace and the gryphon is stunned. */
function showStun(core, npc, player) {
  const { Animation, ChatType, Graphic, Sound, Sounds } = core;
  const { stun } = DATA;
  player.getPacketSender().sendTypedMessage(ChatType.SPAM, stun.message);
  const block = player.getBlockAnim();
  if (block >= 0) player.performAnimation(new Animation(block));
  npc.performGraphic(Graphic.atHeight(resolve(core).stunSpotanim, stun.height, stun.delay));
  Sounds.sendSound(player, new Sound(stun.sound, 1, stun.soundDelay, 0));
}

/** The counter: the gryphon goes one tile straight away from the player, if its whole body has room there. */
function shove(core, npc, player, allowed = () => true) {
  const base = npc.getLocation();
  const size = Math.max(1, npc.getSize?.() ?? 1);
  const at = player.getLocation();
  // Away from the side (or corner) of its body that the player stands beyond.
  const away = (own, from) => (own < from ? 1 : own > from + size - 1 ? -1 : 0);
  const dx = away(at.getX(), base.getX());
  const dy = away(at.getY(), base.getY());
  if (!dx && !dy) return false;
  const to = base.transform(dx, dy);
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      const tile = to.transform(x, y);
      if (!allowed(tile) || core.RegionManager.blocked(tile, null)) return false;
    }
  }
  // In view, so clients walk it there and the player's attack on it isn't dropped (a moveTo does both).
  npc.teleportInView(to);
  return true;
}

module.exports = { DATA, nextTick, wornWeight, angleOf, landing, throwBack, showStun, shove };
