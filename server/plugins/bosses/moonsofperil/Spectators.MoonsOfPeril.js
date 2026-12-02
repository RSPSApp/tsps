"use strict";

/** Lobby-only scenery runs the same special schedule on an unregistered visual actor.
 * It never joins the world's player list, owns no real account, and cannot receive input.
 * Only scene packets are forwarded; health, rewards, equipment and HUD stay private.
 */
const Common = require("./Common.MoonsOfPeril");
const { Fight } = require("./Fight.MoonsOfPeril");
const scenes = new Map();
const PACKETS = new Set(["sendObject", "sendObjectRemoval", "sendObjectAnimation", "sendProjectile", "sendGraphic", "sendAreaSound", "sendSoundEffect"]);
const locKey = loc => { const at = loc.getLocation(); return `${at.getX()},${at.getY()},${at.getZ()},${loc.getType()}`; };

function inside(arena, player) {
  const [x1,x2,y1,y2] = arena.spec.area, at = player.getLocation();
  return at.getZ() === arena.spec.tile[2] && at.getX() >= x1 && at.getX() <= x2 && at.getY() >= y1 && at.getY() <= y2;
}

function visibleNpc(id) {
  const seen = new Set();
  while (!seen.has(id)) {
    seen.add(id);
    const next = Common.core.CacheDefinitions.getNpc(id)?.transforms?.find(value => value >= 0);
    if (next == null) break;
    id = next;
  }
  return id;
}

class Scene extends Fight {
  constructor(arena) {
    const {Player,PlayerSession} = Common.core;
    const actor = new Player(new PlayerSession({kind:"test",remoteAddress:"moon-preview",isOpen:()=>false,send:()=>false,close(){},onData(){},onError(){},onClose(){}}));
    actor.setRegistered(false);
    actor.setIndex(-1);
    actor.setLocation(Common.tileAt(arena.moon,[2,2]));
    super(arena,actor);
    this.preview = true;
    this.viewers = new Set();
    this.locs = new Map();
    this.lastOffset = -1;
    this.statue = null;
    const sender = new Proxy({}, {get:(_,method)=>(...args)=>{this.send(method,args);return sender;}});
    actor.getPacketSender = () => sender;
  }

  // A visual simulation cannot drain, damage, heal, reward or kill a real fighter.
  hurt(){return 0;}
  heal(){}
  damage(){}
  selfDamage(){}
  drain(){}

  send(method,args) {
    if (!PACKETS.has(method)) return;
    if (method === "sendObject") this.locs.set(locKey(args[0]),{loc:args[0],animation:null});
    if (method === "sendObjectRemoval") this.locs.delete(locKey(args[0]));
    if (method === "sendObjectAnimation") {
      const entry = this.locs.get(locKey(args[0]));
      if (entry) entry.animation = args[1];
    }
    if (method === "sendProjectile") {
      args = [...args];
      if (args[7] === this.player) args[7] = null;
      if (args[11] === this.player) args[11] = null;
    }
    for (const viewer of this.viewers) if (viewer.isRegistered()) viewer.getPacketSender()[method](...args);
  }

  spawnVisualNpc(id,offset,{face,anim}) {
    const at = Common.tileAt(this.moon,offset);
    const npc = Common.api.spawnNpc({id:visibleNpc(id),x:at.getX(),y:at.getY(),z:at.getZ(),wanderRadius:0,owner:this.player,ownerOnly:true});
    if (!npc) return null;
    npc.__skipDefaultRespawn = true;
    npc.__moonPreview = true;
    npc.setUntargetable(true);
    npc.setHitpointsLocked(true);
    npc.getMovementQueue().setBlockMovement(true);
    npc.setFlag("combat:keep-facing",true);
    npc.setAdditionalObservers(viewer=>this.viewers.has(viewer));
    // The visual actor has no network index: face its tile rather than a player index.
    npc.setMobileInteraction = target => { npc.forcePositionToFace(target?.getLocation?.() ?? this.player.getLocation()); return npc; };
    if (face) npc.forcePositionToFace(Common.tileAt(this.moon,face));
    if (anim != null) Common.animate(npc,anim);
    (this.state.npcs ??= new Set()).add(npc);
    return npc;
  }

  replay(viewer) {
    for (const {loc,animation} of this.locs.values()) {
      viewer.getPacketSender().sendObject(loc);
      if (animation) viewer.getPacketSender().sendObjectAnimation(loc,animation);
    }
  }

  release(viewer) {
    if (!this.viewers.delete(viewer)) return;
    if (viewer.isRegistered()) for (const {loc} of this.locs.values()) viewer.getPacketSender().sendObjectRemoval(loc);
  }

  locateStatue() {
    if (this.statue) return this.statue;
    const [x1,x2,y1,y2] = this.arena.spec.area;
    for (const x of [x1-16,x2+16]) for (const y of [y1-16,y2+16]) Common.core.RegionManager.loadMapFiles(x,y);
    for (let x=x1-16;x<=x2+16;x++) for (let y=y1-16;y<=y2+16;y++) {
      const objects = Common.core.MapObjects.mapObjects.get(Common.core.MapObjects.getHash(x,y,this.arena.spec.tile[2])) ?? [];
      const statue = objects.find(object=>object.getId() === this.arena.spec.statue);
      if (statue) return this.statue = statue.getLocation().clone();
    }
    return null;
  }

  updateViewers() {
    const statue = this.locateStatue(), wanted = new Set();
    if (statue) for (const player of Common.core.World.getPlayers()) {
      if (!player?.isRegistered() || player.getPrivateArea() != null) continue;
      const arenas = [...require("./Cycle.MoonsOfPeril").arenas.values()];
      if (arenas.some(arena => inside(arena, player))) continue;
      const at = player.getLocation(), range = player.getNpcViewDistance?.() ?? 15;
      if (at.getZ() !== statue.getZ() || at.getDistance(statue) > range) continue;
      // A large world view distance can reach several statues at once. A lobby
      // observer belongs only to their nearest entrance, never neighbouring rooms.
      let nearest = null, distance = Infinity;
      for (const arena of arenas) {
        const entrance = sceneOf(arena).locateStatue();
        if (!entrance || entrance.getZ() !== at.getZ()) continue;
        const next = at.getDistance(entrance);
        if (next < distance) { nearest = arena; distance = next; }
      }
      if (nearest === this.arena) wanted.add(player);
    }
    for (const viewer of [...this.viewers]) if (!wanted.has(viewer)) this.release(viewer);
    for (const viewer of wanted) if (!this.viewers.has(viewer)) { this.viewers.add(viewer); this.replay(viewer); }
    return this.viewers.size > 0;
  }

  clear() {
    this.stopSpecial();
    this.locs.clear();
    this.lastOffset = -1;
  }
}

function sceneOf(arena) {
  let scene = scenes.get(arena);
  if (!scene) scenes.set(arena,scene = new Scene(arena));
  return scene;
}

function prepare(arena) {
  const scene = sceneOf(arena);
  if (scene.updateViewers()) {
    if (!arena.fights.size && scene.lastOffset < 0) {
      const {segment,offset} = arena.position(), spec = Common.data.specials[segment.special];
      arena.setHidden(!!spec && spec.leaveAt != null && offset >= spec.leaveAt && offset < spec.backAt);
    }
    return true;
  }
  scene.clear();
  return false;
}

function process(arena,special,offset) {
  const scene = scenes.get(arena);
  if (!scene?.viewers.size) return;
  if (!special) { scene.clear(); return; }
  if (scene.special !== special || offset < scene.lastOffset) {
    scene.clear();
    scene.player.setLocation(special.landing?.(arena,offset) ?? Common.tileAt(arena.moon,[2,2]));
    scene.startSpecial(special,offset);
  }
  scene.tickSpecial(special,offset);
  special.afterMovement?.(scene);
  scene.lastOffset = offset;
}

function release(player) { for (const scene of scenes.values()) scene.release(player); }
function onDisconnect({player}) { release(player); }
function onRegion({player}) { for (const scene of scenes.values()) if (scene.viewers.has(player)) scene.replay(player); }
function stop() { for (const scene of scenes.values()) { scene.clear(); scene.viewers.clear(); } scenes.clear(); }
function attach(api) {
  api.onPlayerLogout(onDisconnect);
  api.onPlayerDisconnect(onDisconnect);
  api.onPlayerMapSquareChange(onRegion);
  api.onServerShutdown(stop);
}
module.exports = {prepare,process,release,attach};
