const fs = require("fs");
const path = require("path");
const INSIDE_ATTRIBUTE = "leviathan:inside";
const KILLS_ATTRIBUTE = "leviathan:kills";
const AWAKENED_KILLS_ATTRIBUTE = "leviathan:awakened-kills";
/** How many of the awakened kills the normal count does not hold (Rewards.Leviathan, separateAwakened). */
const AWAKENED_APART_ATTRIBUTE = "leviathan:awakened-kills-apart";
const BEST_ATTRIBUTE = "leviathan:best-ticks";
const DEATHS_ATTRIBUTE = 'leviathan:deaths';
const AWAKENED_BEST_ATTRIBUTE = "leviathan:awakened-best-ticks";
const MONSTER = "Leviathan, The";
/** ForceMovement's directions. */
const NORTH = 0, EAST = 1, SOUTH = 2, WEST = 3;
let api, core, data, ids;

function init(pluginApi) {
  api = pluginApi;
  core = api.core;
  data = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "leviathan.json"), "utf8"));
  const C = core.CacheDefinitions;
  const lookup = { npcs: name => C.getNpcId(name), locs: name => C.getLocId(name), seqs: name => C.getSeqId(name),
    gfx: name => C.getSpotanimId(name), varps: name => C.getVarpId(name), interfaces: name => C.getInterfaceId(name) };
  ids = {};
  for (const [group, values] of Object.entries(data.cache)) {
    ids[group] = {};
    for (const [key, name] of Object.entries(values)) {
      const id = lookup[group](name);
      if (!Number.isInteger(id) || id < 0) throw new Error(`Leviathan: missing ${group} ${name}`);
      ids[group][key] = id;
    }
  }
  ids.awakenerOrb = C.getObjId("dt2_awakener_orb");
  // The gameval spelling is cache-authoritative; the identifier fallback is also cache-derived.
  if (!Number.isInteger(ids.awakenerOrb)) ids.awakenerOrb = core.ItemIdentifiers.AWAKENERS_ORB;
}
const random = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
const pick = list => list[random(0, list.length - 1)];
const count = (player, key) => Math.max(0, Math.trunc(Number(player.getAttribute(key)) || 0));
function normalKills(player) {
  const request = { player, monster: MONSTER, total: 0 };
  api.emitCustomEvent('combat-achievements:count', request);
  return Math.max(count(player, KILLS_ATTRIBUTE), Math.max(0, Math.trunc(Number(request.total) || 0)));
}
const location = ([x, y, z = 0]) => new core.Location(x, y, z);
/** The source tile a copy's south-west corner stands for: the quest's copy starts a chunk further east than the island's. */
function corner(area) {
  const { sourceChunkX, sourceChunkY } = area.getChunk(0, 0, 0) ?? data.instance;
  return [sourceChunkX * 8, sourceChunkY * 8];
}
function tile(area, [x, y, z = 0]) {
  const [west, south] = corner(area);
  return area.tile(x - west, y - south, z);
}
function sourceTile(area, at) {
  const [west, south] = corner(area);
  return [at.getX() - area.getBaseX() + west, at.getY() - area.getBaseY() + south, at.getZ()];
}
/**
 * One tile over 30 client cycles, with seq 1114 and the player turned away from the boss: rsprox 227, 20 of 20. Five
 * stood within 22.5 degrees of due north of its centre and face north, 15 further west face west; the other sides mirror those.
 */
function shove(player, [dx, dy], [x, y]) {
  const [west, south] = [data.arena.centre[0] - x, data.arena.centre[1] - y];
  const facing = Math.abs(west) > Math.abs(south) * Math.tan(Math.PI / 8) ? (west > 0 ? WEST : EAST) : south > 0 ? SOUTH : NORTH;
  const { Animation, ForceMovement, Location } = core, from = player.getLocation().clone();
  player.getCombat().reset();
  player.moveTo(new Location(from.getX() + dx, from.getY() + dy, from.getZ()));
  const slide = new ForceMovement(from, new Location(dx, dy), 0, 30, facing, ids.seqs.shoved);
  player.setForceMovement(slide);
  player.performAnimation(new Animation(ids.seqs.shoved));
  // Not on the fight's clock: a kill on this tick stops that, and the player has to be let go.
  later(1, () => { if (player.getForceMovement() === slide) player.setForceMovement(null); });
}
function later(ticks, action) {
  const { Task, TaskManager } = core;
  TaskManager.submit(new (class extends Task {
    constructor() { super(Math.max(1, ticks), null, false); }
    execute() { this.stop(); action(); }
  })());
}
const animate = (npc, name) => npc.performAnimation(new core.Animation(ids.seqs[name]));
function graphic(name, delay = 0) {
  const result = new core.Graphic(ids.gfx[name]);
  // Graphic's overloaded second argument treats 50 as a height enum.
  result.delay = delay;
  return result;
}
function tileGraphic(player, area, at, name, delay = 0, height = 0) {
  const shown = height ? core.Graphic.delayed(ids.gfx[name], delay, height) : graphic(name, delay);
  player.getPacketSender().sendGraphic(shown, tile(area, at));
}
/** A private synth, as live sends the encounter's sounds to the player in the fight. */
function sound(player, name, delay = 0, loops = 1) {
  player.getPacketSender().sendSoundEffect(data.sounds[name], loops, delay, 0);
}
/** A game message in live's highlight colours, which follow the player's chatbox (opaque or transparent). */
function message(player, text) {
  const transparent = player.getPacketSender().getVarbit(4608) === 1; // chatbox_transparency
  player.sendMessage(core.resolveChatHighlights(text, transparent));
}
/** A positioned sound at an arena source tile (the boss's hit and death sounds, radius 15). */
function areaSound(player, area, at, name, radius = data.sounds.areaRadius) {
  const where = tile(area, at);
  player.getPacketSender().sendAreaSound(data.sounds[name], where.getX(), where.getY(), where.getZ(), 1, 0, radius);
}
/**
 * Swaps the loc of a shape on an arena tile (the handholds, the island rowboat) for another, as one
 * loc_add_change. Returns the new loc, or null when the tile has nothing of that shape.
 */
function replaceLoc(area, at, id, shape = 10) {
  const location = tile(area, at);
  const current = core.ObjectManager.objectsAt(location).find(o => o.getType() === shape && o.getPrivateArea() === area)
    ?? area.getTemplateObject?.(location, shape);
  if (current?.getId() === id) return current;
  const object = new core.GameObject(id, location, shape, current?.getFace() ?? 0, area);
  if (current) core.ObjectManager.replaceInPlace(current, object);
  else core.ObjectManager.register(object, true);
  area.add?.(object);
  return object;
}
/**
 * `reason` is the Perfect Leviathan failure line for this damage, where a capture shows it
 * (rsprox 227/00555: "You took damage from the falling rubble."); other sources fail it silently.
 */
function damage(fight, amount, avoidable = true, reason = null) {
  if (fight.stopped || fight.over || fight.session.ended || fight.session.fight !== fight || fight.player.getHitpoints() <= 0) return;
  const hit = new core.HitDamage(Math.max(0, Math.floor(amount)), core.HitMask.RED);
  trackDamage(fight, hit, avoidable, reason);
  const combat = fight.player.getCombat();
  // It skips the ordinary hit path, so it starts the logout timer itself.
  hit.onApplied(() => combat.markHeldHit(fight.boss));
  combat.getHitQueue().addPendingDamage([hit]);
}
function trackDamage(fight, hit, avoidable = true, reason = null) {
  hit.setSource(fight.boss);
  fight.pendingDamage.add(hit);
  hit.onApplied(taken => {
    fight.pendingDamage.delete(hit);
    if (taken > 0 && avoidable && !fight.stopped && !fight.over && !fight.session.ended && fight.session.fight === fight) {
      const wasPerfect = fight.perfect;
      fight.perfect = false;
      if (wasPerfect && reason && !fight.awakened && !fight.quest)
        api.emitCustomEvent("combat-achievements:failed", { player: fight.player, task: "Perfect Leviathan", reason });
    }
  });
}
/** The engine reads the prayer in the player's turn on the bite's own tick (CombatFactory.addPendingHit), whenever it lands. */
function biteDamage(fight, amount, delay = 0) {
  if (!fight.alive()) return;
  const { CombatMethod, CombatType, PendingHit, CombatFactory } = core;
  const method = new (class extends CombatMethod { type() { return CombatType.MELEE; } hits() { return []; } })();
  // Only the physical bite enters ordinary combat resolution: its recoil and
  // Vengeance are part of the documented normal speed-running strategy.
  const hit = new PendingHit(fight.boss, fight.player, method,
    { delay, damage: amount, rollAccuracy: false, experience: false, handleAfterHitEffects: false });
  for (const part of hit.getHits()) trackDamage(fight, part);
  // Area processing follows the player's HP pass. Resolve through the next
  // actual player queue pass, so HP/perfect grading precedes a lethal reflected
  // hit on the following NPC turn. Immediate executeHit reflects too early.
  CombatFactory.addPendingHit(hit);
}
function protectedFrom(player, style) {
  const prayer = { magic: "PROTECT_FROM_MAGIC", ranged: "PROTECT_FROM_MISSILES", melee: "PROTECT_FROM_MELEE" }[style];
  return core.PrayerHandler.isActivated(player, core.PrayerHandler[prayer]);
}
function mouthFor([px, py]) {
  const [cx, cy] = data.arena.centre;
  // Original NPC packets select a mouth on the side(s) outside the 7x7 body,
  // rather than starting every orb at the NPC's ground-level centre.
  return [cx + (Math.abs(px - cx) > 3 ? Math.sign(px - cx) * 2 : 0),
    cy + (Math.abs(py - cy) > 3 ? Math.sign(py - cy) * 2 : 0)];
}
function projectile(fight, style, flight, startup = true) {
  const { Projectile } = core;
  const mouth = mouthFor(fight.hazards.playerTile());
  fight.boss.performGraphic(graphic(`${style}Launch${startup ? 'Start' : ''}`));
  // Recorded launch 30, landing on the impact tick. A one-tick flight can't land at 30 after a
  // 30-cycle launch (the client drew it on the mouth), so it launches at once instead (#1862).
  const launch = flight > 1 ? 30 : 0;
  new Projectile(fight.session.tile(mouth), Projectile.centreOf(fight.player), fight.player,
    ids.gfx[style], launch, flight * 30, 137.5, 25, fight.session.area).withAngle(30).withProgress(124).sendProjectile();
}
function tileProjectile(fight, target, flight, name) {
  // Ordinary footage distinguishes traveling rocks and cyan side orbs from
  // their landing effects. Their source-specific height/slope/progress fields
  // remain unmeasured; reuse recorded ordinary-orb geometry as a bounded arc.
  new core.Projectile(fight.session.tile(mouthFor(target)), fight.session.tile(target), null,
    ids.gfx[name], 0, flight * 30, 137.5, 0, fight.session.area).withAngle(30).withProgress(124).sendProjectile();
}
function shadowSpell(spell) {
  return ["SHADOW_RUSH", "SHADOW_BURST", "SHADOW_BLITZ", "SHADOW_BARRAGE"].some(name =>
    core.CombatSpells[name].getSpell().spellId() === spell?.spellId?.());
}
module.exports = { init, random, pick, count, normalKills, MONSTER, location, tile, sourceTile, later, animate, graphic, tileGraphic, sound, areaSound, message, replaceLoc, shove, damage, biteDamage, protectedFrom, projectile, tileProjectile,
  shadowSpell,
  INSIDE_ATTRIBUTE, KILLS_ATTRIBUTE, AWAKENED_KILLS_ATTRIBUTE, AWAKENED_APART_ATTRIBUTE, BEST_ATTRIBUTE, AWAKENED_BEST_ATTRIBUTE, DEATHS_ATTRIBUTE,
  get api() { return api; }, get core() { return core; }, get data() { return data; }, get ids() { return ids; } };
