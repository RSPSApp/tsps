const { died } = require("../../world/Landing");
const { ownsAnywhere } = require("../../quests/OwnedItems.Quests");
const Common = require('./Common.Whisperer');
const { Fight, canFreeze } = require('./Fight.Whisperer');
const Travel = require('./Travel.Whisperer');
const Records = require('./Records.Whisperer');
const sessions = Common.sessions;
const RECLAIM_VARIANT = 'the-whisperer-talking-to-ketla-with-the-ring-of-visibility-reclaiming-the-blackstone-fragment';
const RECLAIM_STEP = '5mQjA2';
let AreaClass;
function areaClass() {
  if (AreaClass)
    return AreaClass;
  const { PrivateArea, Boundary } = Common.core;
  AreaClass = class WhispererCathedral extends PrivateArea {
    /** A freeze on her during a chase is the fight's to time (Fight.freezeBoss). */
    canFreeze(character, source) {
      return canFreeze(character, source);
    }
    constructor(session) {
      const [minX, maxX, minY, maxY, plane] = Common.data.site.arena, offset = Common.data.site.realmOffset;
      super([new Boundary(minX, maxX, minY, maxY, plane), new Boundary(minX - offset, maxX - offset, minY, maxY, plane)]);
      this.session = session;
    }
    getName() {
      return 'Sunken Cathedral';
    }
    /**
     * The doorway cathedral plays its silence track from arrival (rsprox 20261209T204010). Resolved as the area's music,
     * the selection falls back to the surrounding area's track when the player leaves instead of staying silent.
     */
    getMusicTrack() {
      return this.session?.doorway ? Common.data.entrySong : null;
    }
    isMulti() {
      return true;
    }
    allowSummonPet() {
      return false;
    }
    canAttack(attacker, target) {
      const { player, fight } = this.session;
      if (attacker === player)
        return (!fight?.waking && target === fight?.boss) || (target?.__whispererFight === fight && target.__whispererSoul != null && fight.shadow);
      return target === player && attacker === fight?.boss;
    }
    process(mobile) {
      if (mobile === this.session.player)
        this.session.fight?.process();
    }
    postLeave(mobile, logout) {
      if (mobile === this.session.player) {
        if (logout)
          mobile.setLocation(Common.location(Common.data.site.outside));
        this.session.end();
      }
      super.postLeave(mobile, logout);
    }
  };
  return AreaClass;
}
class Session {
  constructor(player) {
    this.player = player;
    this.ended = false;
    this.area = new (areaClass())(this);
    this.fight = null;
    this.figure = null;
    /** The world cycle the player arrived in the cathedral: the sanity grid's anchor (ordinary-world run 38 -> 130,
     *  452 -> 512; 4-tick cadence). */
    this.startedAt = Common.core.World.getProcessCycle();
    /** The client's 15065 (whisperer_shadow_realm_visited) state, across fights in this session. */
    this.visited = false;
  }
  spawn(id, x, y) {
    const npc = Common.api.spawnNpc({ id, x, y, z: 0, owner: this.player, ownerOnly: true, wanderRadius: 0 });
    if (!npc)
      return null;
    npc.__skipDefaultRespawn = true;
    npc.setFlag('combat:no-regen');
    npc.setScriptedMovement(true);
    this.area.add(npc);
    return npc;
  }
  start() {
    if (this.ended || this.fight?.alive())
      return;
    const figure = this.figure;
    this.figure = null;
    const [x, y] = Common.data.site.boss, { boss } = Common.formsOf(this);
    const npc = figure ?? this.spawn(boss, x, y);
    if (!npc)
      return;
    npc.setNpcTransformationId(boss);
    const awakened = this.awakened ? Common.data.awakened : null;
    const hitpoints = (awakened ?? (this.quest ? Common.data.questFight : null))?.hitpoints ?? 900;
    npc.setCombatOverride(awakened ? { stats: Common.awakenedStats(awakened) } : null);
    npc.setStatDrainImmune(!!awakened);
    npc.setMaxHitpoints(hitpoints);
    npc.setHitpoints(hitpoints);
    this.fight = new Fight(this, npc);
    const known = { player: this.player, monster: Common.MONSTER, total: 0 };
    Common.api.emitCustomEvent('combat-achievements:count', known);
    if (Number(known.total) > (Number(this.player.getAttribute(Common.KILLS_ATTRIBUTE)) || 0))
      this.player.setAttribute(Common.KILLS_ATTRIBUTE, known.total);
    npc.__whispererFight = this.fight;
    this.player.getPacketSender().sendSubInterface(Common.data.sanity.helper, Common.data.sanity.interface, 1);
    this.fight.wake();
    Common.fragment(this.fight, false);
    Common.api.emitCustomEvent('boss-hud:show', { player: this.player, npcId: boss, current: hitpoints, maximum: hitpoints });
  }
  begin() {
    if (this.ended || this.starting || this.fight?.alive())
      return;
    this.player.getMovementQueue().reset();
    this.player.performAnimation(new Common.core.Animation(Common.data.animations.pickup));
    // She wakes a tick after the pickup, or its animation swallows the knock-back's (9/9).
    this.starting = true;
    Common.later(1, () => {
      this.starting = false;
      if (this.ended || this.fight?.alive())
        return;
      this.start();
      Common.sound(this.player, Common.data.sounds.disturb);
      this.player.getPacketSender().sendSong(Common.data.song);
    });
  }
  respawn() {
    // An orb buys one awakened kill.
    this.awakened = false;
    respawn(this);
  }
  /** The nine entrance/exit tentacles, registered per realm so a scene rebuild re-sends them (capture 3285 20981:
   *  every reachable realm's tentacles appear on its teleport tick; 3281 2670 holds 47584 again after leaving). */
  setEntrance(id, shadow = false, rotation = null) {
    const key = shadow ? 'shadow' : 'normal';
    const current = this.entranceSets?.get(key);
    if (current?.id === id)
      return;
    // Registering over a tile's loc replaces it: live sends the new one alone, with no removal first.
    this.entranceSets ??= new Map();
    const offset = shadow ? Common.data.site.realmOffset : 0;
    const objects = Common.data.objects.entrance.map(([x, y, stored]) =>
      Common.registerObject(this.area, id, x - offset, y, rotation ?? stored));
    this.entranceSets.set(key, { id, objects });
  }
  entrance(id, rotation = null) {
    this.setEntrance(id, false, rotation);
  }
  clearEntrance() {
    for (const set of this.entranceSets?.values() ?? [])
      for (const object of set.objects)
        Common.deregisterObject(object);
    this.entranceSets?.clear();
  }
  end() {
    if (this.ended)
      return;
    this.ended = true;
    this.player.setForceMovement(null);
    sessions.delete(this.player);
    const sanity = this.fight?.sanity;
    this.fight?.stop();
    this.fight = null;
    this.clearEntrance();
    Common.clearLeftLocs(this);
    this.player.setAttribute(Common.INSIDE_ATTRIBUTE, false);
    // A death or an exit resets the sanity HUD before it closes (ordinary-world run 341: sanity 1 -> 100, then
    // the interface closes).
    if (sanity != null && sanity < 100)
      this.player.getPacketSender().sendVarbit(Common.data.sanity.varbit, 100);
    closeSanity(this.player);
    Common.api.emitCustomEvent('boss-hud:hide', { player: this.player, fade: false, afterTicks: 0 });
    if (!this.area.isDestroyed())
      this.area.destroy();
  }
}
const sessionOf = Common.sessionOf;
/**
 * The sanity HUD shares the overlay slot with the fade (every capture: 834 on toplevel component 1), so a session
 * ending behind a fade leaves the fade alone.
 */
function closeSanity(player) {
  const sender = player.getPacketSender();
  const mounted = sender.getSubInterfaceAt?.(Common.data.sanity.helper)?.groupId;
  if (mounted === undefined || mounted === Common.data.sanity.interface)
    sender.closeSubInterface(Common.data.sanity.helper);
}
function complete(player) {
  const request = { player, key: Common.data.quest, complete: false };
  Common.api.emitCustomEvent('quest:is-complete', request);
  return request.complete === true;
}
function fragments() {
  return [Common.data.items.fragmentActive, Common.data.items.fragment];
}
function hasFragment(player) {
  return fragments().some(id => player.getInventory().contains(id));
}
/** Still theirs anywhere (OwnedItems.Quests.js), so Ketla doesn't give another. A bank placeholder owns nothing. */
function ownsFragment(player) {
  return fragments().some(id => ownsAnywhere(Common.api, player, id));
}
/** Desert Treasure II's Whisperer chapter answers whether this player's disturb is the quest fight. */
function questFight(player) {
  const request = { player, allow: false };
  Common.api.emitCustomEvent('whisperer:quest-eligible', request);
  return request.allow === true;
}
function disturb({ player, npc }) {
  if (npc?.getId() !== Common.data.npcs.figure && npc?.getContentId?.(player) !== Common.data.npcs.figure)
    return false;
  const quest = !complete(player) && questFight(player);
  if (!complete(player) && !quest)
    return false;
  // The quest kill is the ordinary fight without the awakener's orb (rsprox 1703, 16251).
  const offer = quest ? (_player, begin) => begin(false) : offerAwakening;
  if (!hasFragment(player)) {
    Common.objectBox(player, Common.data.items.fragment, Common.data.messages.noFragment);
    return true;
  }
  // Walking leaves the prompt open, so the answer checks the player has not moved from where they were asked.
  const asked = player.getLocation().clone();
  const atFigure = () => player.getLocation().equals(asked);
  const existing = sessionOf(player);
  if (existing) {
    if (existing.figure === npc)
      offer(player, awakened => {
        if (sessionOf(player) !== existing || existing.ended || existing.fight?.alive() || !atFigure())
          return false;
        existing.awakened = awakened;
        existing.begin();
        return true;
      });
    return true;
  }
  const p = npc.getLocation();
  if (!Common.inBounds(Common.data.site.arena, p))
    return false;
  offer(player, awakened => {
    if (sessionOf(player) || !atFigure())
      return false;
    const session = new Session(player);
    session.quest = quest;
    session.awakened = awakened;
    sessions.set(player, session);
    session.area.enter(player);
    player.setAttribute(Common.INSIDE_ATTRIBUTE, true);
    session.begin();
    return true;
  });
  return true;
}
/** Wiki (Awakener's orb): asked on disturbing the Odd Figure. Wording as Vardorvis's. */
function offerAwakening(player, begin) {
  const orb = Common.data.items.awakenerOrb;
  if (!player.getInventory().contains(orb))
    return begin(false);
  Common.api.sendMultiChatboxPrompt(player, "Consume the awakener's orb to awaken the Whisperer?", 'Yes.', () => {
    player.getPacketSender().sendInterfaceRemoval();
    if (player.getInventory().contains(orb) && begin(true))
      player.getInventory().delete(orb, 1);
  }, 'No.', () => {
    player.getPacketSender().sendInterfaceRemoval();
    begin(false);
  });
}
function leave({ player }) {
  const session = sessionOf(player);
  if (!session)
    return false;
  player.getMovementQueue().reset();
  player.moveTo(Common.location(Common.data.site.outside));
  session.area.leave(player, false);
  return true;
}
const entering = new WeakSet();
/**
 * rsprox 20261209T204010: a step from 6385 onto the doorway row is never taken. The player stays put behind the fade
 * and arrives in a cathedral of their own, the Odd Figure asleep in it. The quest's own fight keeps the open cathedral.
 */
function enter(player, awakened = false) {
  if (entering.has(player) || sessionOf(player) || !complete(player))
    return false;
  entering.add(player);
  const at = player.getLocation().clone();
  Common.travel(player, () => {
    entering.delete(player);
    if (died(player) || sessionOf(player) || !complete(player) || player.getLocation().getDistance(at) > 1)
      return;
    const session = new Session(player);
    session.awakened = awakened;
    session.doorway = true;
    sessions.set(player, session);
    session.area.enter(player);
    player.setAttribute(Common.INSIDE_ATTRIBUTE, true);
    player.getMovementQueue().reset();
    player.moveTo(Common.location(Common.data.site.arrival));
    respawn(session);
    session.entrance(Common.data.objects.exit);
  }, () => {
    if (sessionOf(player) && !sessionOf(player).ended) {
      // Full before she wakes: the client's varbit starts at 0, which the HUD reads as Insane.
      player.getPacketSender().sendVarbit(Common.data.sanity.varbit, 100);
      player.getPacketSender().sendSubInterface(Common.data.sanity.helper, Common.data.sanity.interface, 1);
    }
  });
  return true;
}
/** A step, walked or run: a teleport from north of the doorway (the Earth Altar is in its columns) doesn't go through it. */
const STEP_TILES = 2;
function doorway({ player, previous, location }) {
  const [minX, maxX, y] = Common.data.site.doorway;
  if (!previous || previous.getDistance(location) > STEP_TILES || entering.has(player) || location.getZ() !== 0 || previous.getY() <= y || location.getY() > y ||
    location.getX() < minX || location.getX() > maxX || player.getPrivateArea?.() || sessionOf(player) || !complete(player))
    return;
  player.getMovementQueue().reset();
  player.moveTo(previous.clone());
  enter(player, false);
}
/** The exit tentacle's Leave (rsprox 20261209T204010): out behind the same fade, a tick of it before the move. */
function leaveByTentacle(event) {
  const session = sessionOf(event.player);
  if (!session)
    return false;
  if (session.leaving)
    return true;
  session.leaving = true;
  event.player.getMovementQueue().reset();
  Common.travel(event.player, () => {
    if (sessionOf(event.player) === session && !died(event.player))
      leave(event);
  });
  return true;
}
function fragmentAction(event) {
  const session = sessionOf(event.player);
  if (!session || !fragments().includes(event.itemId) || !['activate', 'use'].includes(String(event.option).toLowerCase()))
    return false;
  const fight = session.fight;
  if (!fight?.alive())
    return true;
  event.handled = true;
  if (fight.enraged) {
    event.player.sendMessage('You cannot leave the Shadow Realm during the Whisperer\'s final stand.');
    return true;
  }
  if (!fight.special?.switchAllowed) {
    event.player.sendMessage(Common.data.messages.unresponsive);
    return true;
  }
  fight.switchRealm(!fight.shadow);
  return true;
}
function ketlaVariant({ player, npcId }) {
  const { NpcIdentifiers } = Common.core;
  if (![NpcIdentifiers.KETLA, NpcIdentifiers.KETLA_2].includes(npcId) || !complete(player) || ownsFragment(player))
    return null;
  return { page: 'Transcript:Desert Treasure II - The Fallen Empire', variant: RECLAIM_VARIANT };
}
function reclaim(event) {
  const { player, npcId, stepId } = event, { NpcIdentifiers } = Common.core;
  if (stepId !== RECLAIM_STEP || ![NpcIdentifiers.KETLA, NpcIdentifiers.KETLA_2].includes(npcId) || !complete(player))
    return;
  if (ownsFragment(player)) {
    event.handled = true;
    return;
  }
  if (player.getInventory().getFreeSlots() <= 0) {
    event.text = 'You need an inventory space for the blackstone fragment.';
    event.box = { statement: true };
    return;
  }
  player.getInventory().adds(Common.data.items.fragment, 1);
  event.box = { items: [Common.data.items.fragment] };
}
function respawn(session) {
  if (session.ended)
    return;
  session.fight?.stop();
  const [x, y] = Common.data.site.boss;
  session.figure = session.spawn(Common.data.npcs.boss, x, y);
  session.figure?.setNpcTransformationId(Common.data.npcs.figure);
  // The Odd Figure watches the player until disturbed (9/9).
  session.figure?.setFlag('interaction:keep');
  session.figure?.setMobileInteraction(session.player);
  session.figure?.performAnimation(new Common.core.Animation(Common.data.animations.figureIdle));
  Common.api.emitCustomEvent('boss-hud:hide', { player: session.player, fade: false, afterTicks: 0 });
}
function recover({ player }) {
  const awakenedKills = Number(player.getAttribute(Common.AWAKENED_KILLS_ATTRIBUTE)) || 0;
  if (awakenedKills > 0) player.getPacketSender().sendConfig(Common.data.awakenedKillCountVarp, awakenedKills);
  if (player.getAttribute(Common.INSIDE_ATTRIBUTE) && !sessionOf(player)) {
    player.setAttribute(Common.INSIDE_ATTRIBUTE, false);
    player.moveTo(Common.location(Common.data.site.outside));
    closeSanity(player);
  }
}
function grave(request) {
  if (!sessionOf(request.player))
    return;
  const [x, y, z] = Common.data.site.grave;
  request.tile = { x, y, z };
  if ((Number(request.player.getAttribute(Common.KILLS_ATTRIBUTE)) || 0) < 5)
    request.feeMultiplier = .25;
}
/**
 * She is only ever spawned for a fight, in its private area. The map's own copies stay out: the quest's one stood in the
 * Shadow Realm's cathedral, outside any fight.
 */
function suppressSpawn(event) {
  const { npcs, questFight, site } = Common.data, [minX, maxX, ...rest] = site.arena;
  const arenas = [site.arena, [minX - site.realmOffset, maxX - site.realmOffset, ...rest]];
  if ([npcs.boss, questFight.npcs.boss].includes(event.npcId) && arenas.some(arena => Common.inBounds(arena, event.location)))
    event.allow = false;
}
function startup() {
  const [x, y, z] = Common.data.site.boss;
  const figure = Common.api.spawnNpc({ id: Common.data.npcs.figure, x, y, z, wanderRadius: 0 });
  figure?.setObserverFilter(seesFigure);
}
/**
 * Desert Treasure II's player sees her from the end of the cathedral's cutscene until the kill (rsprox 1703: 12203 from
 * 15829, none from 16251 until they leave Lassar), and again once the quest is done.
 */
function seesFigure(player) {
  return complete(player) || questFight(player);
}
function counts({ player, counts }) {
  counts[Common.MONSTER] = Number(player.getAttribute(Common.KILLS_ATTRIBUTE)) || 0;
}
function recordDeath({ player }) {
  const fight = sessionOf(player)?.fight;
  if (!fight?.alive() || fight.deathRecorded)
    return;
  fight.deathRecorded = true;
  Records.died(player);
}
function best(request) {
  if (request.monster === Common.MONSTER)
    request.best = Number(request.player.getAttribute(Common.BEST_ATTRIBUTE)) || 0;
}
function attach(api) {
  Travel.attach(api);
  Records.attach(api);
  api.persistAttribute(Common.INSIDE_ATTRIBUTE, false, { boundToPlace: true });
  api.persistAttribute(Common.KILLS_ATTRIBUTE, 0);
  api.persistAttribute(Common.AWAKENED_KILLS_ATTRIBUTE, 0);
  api.persistAttribute(Common.BEST_ATTRIBUTE, 0);
  api.onCanSpawnNpc(suppressSpawn);
  api.onServerStartup(startup);
  api.onNpcInteraction('Odd Figure', { Disturb: disturb });
  api.onNpcDialogueVariant(ketlaVariant);
  api.onCustomEvent('npc-dialogue:action', reclaim);
  api.onObjectInteraction('Tentacle', { Escape: leave, 'Quick-escape': leave, Leave: leaveByTentacle });
  api.onPlayerLocationChange(doorway);
  api.onItemAction('Blackstone fragment', { Activate: fragmentAction, Use: fragmentAction });
  api.onPlayerLogin(recover);
  api.onPlayerDeath(recordDeath);
  api.onCustomEvent('gravestones:grave-location', grave);
  api.onCustomEvent('combat-achievements:kill-count', counts);
  api.onCustomEvent('combat-achievements:personal-best', best);
}
module.exports = { attach, Session, sessionOf, disturb, questFight, enter, doorway, leave, leaveByTentacle, fragmentAction, fragments, respawn, grave, suppressSpawn, reclaim, travel: Travel.travel };
