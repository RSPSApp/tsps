/**
 * Snow from a reindeer hat's Prance or a snow globe's Snow (Wiki: Snow, Reindeer hat, Snow globe; rsprox rev 223
 * recording 1375: click, then 7 ticks later "You made some snow fall!" and a Snow loc under the player, deleted 24
 * ticks after it appeared). Take on the pile gives snowballs in batches of 3: the first 2 ticks after starting, then
 * every 4 (Wiki), and delays the skilling timer 3 ticks, the F2P tick-manipulation method (Wiki Tick_manipulation).
 * One pile per 8x8 zone, and the zone needs a tick clear before the next (Wiki). The hat's Prance animation is the
 * cache's gub_reindeer_emote and the snowball-making animation the Christmas event's; neither is captured. Snow-
 * restricted areas (Soul Wars, Fairy rings ...) and tiles that already hold scenery are not checked.
 */
const SkillActions = require("../../skills/SkillActions");

const PILE_IDS = [15615, 15616, 15617, 26703, 26704];
const SNOWBALL = 10501;
const APPEAR_TICKS = 7;
const LAST_TICKS = 24;
const FIRST_BATCH_TICKS = 2;
const BATCH_TICKS = 4;
const BATCH = 3;
const MESSAGE = "You made some snow fall!";

let api = null;
let core = null;
const zones = new Set();
const piles = new Set();
const sessions = new Map();

const zoneKey = (location, area) => `${location.getX() >> 3},${location.getY() >> 3},${location.getZ()},${area ? 1 : 0}`;
const later = (ticks, run) => core.TaskManager.submit(new core.CountdownTask(null, ticks, run));

/** The pile starts to fall: `player` stands where it will land in 7 ticks. */
function conjure(player) {
  later(APPEAR_TICKS, () => {
    if (!player.isRegistered() || player.getHitpoints() <= 0) return;
    const location = player.getLocation().clone();
    const area = player.getPrivateArea();
    const key = zoneKey(location, area);
    if (zones.has(key)) return;
    zones.add(key);
    const id = PILE_IDS[Math.floor(Math.random() * PILE_IDS.length)];
    const pile = new core.GameObject(id, location, 10, Math.floor(Math.random() * 4), area);
    core.ObjectManager.register(pile, true);
    piles.add(pile);
    player.sendMessage(MESSAGE);
    later(LAST_TICKS, () => {
      piles.delete(pile);
      core.ObjectManager.deregister(pile, true);
      // The zone takes a new pile only after a tick with none.
      later(1, () => zones.delete(key));
    });
  });
}

function stop(player) {
  sessions.get(player)?.stop();
}

/** Take: batches of 3 snowballs, the first 2 ticks in then every 4, until the pile melts or the player leaves. */
function take({ player, object }) {
  if (!piles.has(object)) return false;
  stop(player);
  SkillActions.delaySkilling(api, player, 3);
  const seq = core.CacheDefinitions.getSeqId("gub_xmas_human_snowball_making");
  let tick = 0;
  const animate = () => player.performAnimation(new core.Animation(seq));
  const task = new (class extends core.Task {
    constructor() { super(1, player.getIndex(), false); }
    execute() {
      if (sessions.get(player) !== this) return this.stop();
      if (!player.isRegistered() || player.getHitpoints() <= 0 || !piles.has(object) || player.busy()) return this.stop();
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
      if (sessions.get(player) === this) sessions.delete(player);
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
