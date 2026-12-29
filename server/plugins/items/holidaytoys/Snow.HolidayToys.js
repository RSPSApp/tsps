/**
 * Snow from a reindeer hat's Prance or a snow globe's Snow (Wiki: Snow, Reindeer hat, Snow globe; rsprox rev 223
 * recording 1375: click, then 7 ticks later "You made some snow fall!" and a Snow loc under the player, deleted 24
 * ticks after it appeared). Take on the pile gives snowballs in batches of 3: the first 2 ticks after starting, then
 * every 4 (Wiki), and delays the skilling timer 3 ticks, the F2P tick-manipulation method (Wiki Tick_manipulation).
 * One pile per 8x8 zone, and the zone needs a tick clear before the next (Wiki). The hat's Prance animation is the
 * cache's gub_reindeer_emote and the snowball-making animation the Christmas event's; neither is captured. Snow does
 * not fall on a tile that already holds scenery (fairy rings, the Puro-Puro portal ...; Wiki, Snow: Prohibited areas),
 * and the hat then says "This is not an appropriate place to play with your hat!". The areas that hold no such scenery
 * ask the "snow:allowed" event (Soul Wars' waiting area and games answer it; the Adventurous' lower deck, Thordur's
 * blackhole and the Basement of Doom curtain view are not in tsps). Each landing also plays the snowfall graphic and area sound (recordings). Take stops when the player leaves the pile's reach, as the
 * Christmas dinner's snowball pile does (it shares that reach check). The large piles a Christmas event lays around a
 * town (Wiki, Snow: Varrock Square in 2026) give snowballs the same way and do not melt.
 */
const SkillActions = require("../../skills/SkillActions");
const { reachable } = require("../../world/seasonal/Snow.ChristmasDinner");

const PILE_IDS = [15615, 15616, 15617, 26703, 26704];
/** The Wiki's "Large" snow: a map's own piles, there for as long as that map is. */
const LASTING_PILE_IDS = new Set([19030, 19031, 19033, 19034, 19035]);
const SNOWBALL = 10501;
const APPEAR_TICKS = 7;
const LAST_TICKS = 24;
const FIRST_BATCH_TICKS = 2;
const BATCH_TICKS = 4;
const BATCH = 3;
const SNOWFALL_SPOTANIM = "gublinch_snow_spell";
const SNOWFALL_HEIGHT = 100;
const SNOWFALL_SOUND = 3295;
const SNOWFALL_SOUND_RADIUS = 3;
/** Wiki sound list: gublinch_make_snowball. The making sequence has no frame sound (cache rev 243).
 * rsprox 227/238 shows other players gathering with no area sound, so the gatherer hears a private synth.
 * No recording has the local Take, so the synth packet itself is uncaptured. */
const MAKE_SOUND = 3287;
const MESSAGE = "You made some snow fall!";
const HAT_REFUSAL = "This is not an appropriate place to play with your hat!";
const SCENERY_TYPES = [10, 11];

let api = null;
let core = null;
const zones = new Set();
const piles = new Set();
const sessions = new Map();

const zoneKey = (location, area) => `${location.getX() >> 3},${location.getY() >> 3},${location.getZ()},${area ? 1 : 0}`;
const later = (ticks, run) => core.TaskManager.submit(new core.CountdownTask(null, ticks, run));

/**
 * "snow:allowed" { player, location, allowed }: an area where the Wiki's Snow page says snow cannot fall (Soul Wars'
 * waiting area and games) sets `allowed` to false.
 */
function areaAllows(player, location) {
  const request = { player, location, allowed: true };
  api.emitCustomEvent("snow:allowed", request);
  return request.allowed !== false;
}

/** Snow needs a bare tile in an allowed area: no scenery (type 10 or 11) in the map or among the runtime objects. */
function fallsAt(player, location) {
  if (!areaAllows(player, location)) return false;
  const area = player.getPrivateArea();
  const isScenery = (object) => SCENERY_TYPES.includes(object.getType());
  return !core.MapObjects.getObjectsAt(location, area).some(isScenery)
    && !core.ObjectManager.objectsAt(location).some((object) => object.getPrivateArea() === area && isScenery(object));
}

/** The pile starts to fall: `player` stands where it will land in 7 ticks. False (and the hat's line) where snow can't fall. */
function conjure(player, hat = false) {
  if (hat && !fallsAt(player, player.getLocation())) {
    player.sendMessage(HAT_REFUSAL);
    return false;
  }
  later(APPEAR_TICKS, () => {
    if (!player.isRegistered() || player.getHitpoints() <= 0) return;
    const location = player.getLocation().clone();
    const area = player.getPrivateArea();
    if (!fallsAt(player, location)) return;
    const key = zoneKey(location, area);
    if (zones.has(key)) return;
    zones.add(key);
    const id = PILE_IDS[Math.floor(Math.random() * PILE_IDS.length)];
    const pile = new core.GameObject(id, location, 10, Math.floor(Math.random() * 4), area);
    core.ObjectManager.register(pile, true);
    piles.add(pile);
    // rsprox 223/01375, 237/04006, 242/912204: every landing sends map_anim 1249 (height 100) and sound_area 3295 range 3.
    const spotanim = core.CacheDefinitions.getSpotanimId(SNOWFALL_SPOTANIM);
    if (spotanim != null) pile.performGraphic(core.Graphic.atHeight(spotanim, SNOWFALL_HEIGHT));
    core.Sounds.playAreaSound({ soundId: SNOWFALL_SOUND, x: location.getX(), y: location.getY(), level: location.getZ(), radius: SNOWFALL_SOUND_RADIUS, source: pile });
    player.sendMessage(MESSAGE);
    later(LAST_TICKS, () => {
      piles.delete(pile);
      core.ObjectManager.deregister(pile, true);
      // The zone takes a new pile only after a tick with none.
      later(1, () => zones.delete(key));
    });
  });
  return true;
}

/** Whether this pile can still be taken from: a conjured one that has not melted, or one that is part of the map. */
function standing(player, object) {
  return piles.has(object) || (LASTING_PILE_IDS.has(object.getId())
    && core.MapObjects.getObjectsAt(object.getLocation(), player.getPrivateArea()).includes(object));
}

function stop(player) {
  sessions.get(player)?.stop();
}

/** Take: batches of 3 snowballs, the first 2 ticks in then every 4, until the pile melts or the player leaves. */
function take({ player, object }) {
  if (!standing(player, object)) return false;
  if (!player.isRegistered() || player.getHitpoints() <= 0 || player.busy() || !reachable(api, player, object)) return true;
  stop(player);
  SkillActions.delaySkilling(api, player, 3);
  const seq = core.CacheDefinitions.getSeqId("gub_xmas_human_snowball_making");
  let tick = 0;
  let animation = null;
  const animate = () => {
    animation = new core.Animation(seq);
    player.performAnimation(animation);
    player.getPacketSender().sendSound(MAKE_SOUND, 1, 0);
  };
  const task = new (class extends core.Task {
    constructor() { super(1, player.getIndex(), false); }
    execute() {
      if (sessions.get(player) !== this) return this.stop();
      if (!player.isRegistered() || player.getHitpoints() <= 0 || !standing(player, object) || player.busy() || !reachable(api, player, object)) return this.stop();
      ++tick;
      if (tick >= FIRST_BATCH_TICKS && (tick - FIRST_BATCH_TICKS) % BATCH_TICKS === 0) {
        const batch = new core.Item(SNOWBALL, BATCH);
        const inventory = player.getInventory();
        if (inventory.getAddableAmount(batch) < BATCH) { inventory.full(SNOWBALL); return this.stop(); }
        inventory.addItem(batch);
      }
      if (tick % BATCH_TICKS === 0) animate();
    }
    stop() {
      super.stop();
      if (sessions.get(player) !== this) return;
      sessions.delete(player);
      if (player.getAnimation() === animation) player.performAnimation(core.Animation.DEFAULT_RESET_ANIMATION);
    }
  })();
  sessions.set(player, task);
  animate();
  core.TaskManager.submit(task);
  return true;
}

function register(pluginApi) {
  api = pluginApi;
  core = api.core;
  api.onObjectInteraction("Snow", { Take: take });
  api.onPlayerLogout(({ player }) => stop(player));
}

module.exports = { register, conjure, PILE_IDS, _test: { piles, zones, take } };
