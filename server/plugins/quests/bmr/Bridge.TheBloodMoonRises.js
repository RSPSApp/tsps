/**
 * The Blood Moon Rises: the defence of the bridge (myq6 116), as rsprox 239/4288 plays it (ticks 23530-23718) and the
 * second recording (p2, rev 241) agrees. t = 0 is the tick the "Defender Integrity" bar opens (4288 tick 23540).
 *
 * Eight aranei hold the barrier spell. Their hitpoints, 80 each, are the bar: 640 at the start, and every blood blast
 * that lands on one takes its damage off. Lowerniel's portals open on the recorded clock, each firing three blasts two
 * ticks after it opens (three for the second of a pair; the first portal, open before the bar, at t 4) and then every
 * six ticks (five from t = 155). The player is handed the silvthrill ballista with
 * 2,000 javelins in place of their weapon, and one javelin (50) closes a portal. The bar's timer counts 150 ticks down;
 * an aranei at 0 hitpoints ends its spell and dies the next tick, and when the last one does the defence is over (stage 118).
 *
 * The Wiki's guide (Drakan's Siege) adds the one rule no recording shows: a player who does not take part fails the
 * defence before the bar reaches about 60%. Every value below is recorded unless its comment starts with `Ours:`.
 */
const { attackWeaponId } = require("../../combat/effects/AttackWeapon");

// [id, x, y]: the eight aranei added at 23536, all facing the barrier.
const ARANEI = [
  [16249, 2968, 7681], [16245, 2970, 7683], [16244, 2972, 7684], [16250, 2973, 7681],
  [16246, 2976, 7682], [16247, 2978, 7684], [16243, 2980, 7682], [16248, 2982, 7683],
];
const ARANEI_HP = 80; // headbar fill 26/30 after 11 (23547); every aranei dies at exactly 80 taken
const INTEGRITY_MAX = ARANEI.length * ARANEI_HP; // 640, the bar's maximum (23540)
const TIMER = 150; // the bar's fourth value; the third counts down from 151 (23540) to 0 (23691)
const LOWERNIEL = [16241, 2974, 7697];
const SAREI = [16242, 2978, 7680];
const FACE = [2975, 7695];
// The barrier and the three blockers in front of it (loc_add_change at 23536).
const SCENERY = [[62168, 2975, 7695], [26209, 2974, 7686], [26209, 2975, 7687], [26209, 2976, 7686]];
const PLAYER_AT = [2975, 7682]; // 23537
const PORTAL = 16251;
const PORTAL_HP = 50; // one javelin, a 50 splat, empties its bar (23552)
// [t, x, y]: every portal the recording opens. The first is already open when the bar comes up.
const PORTALS = [
  [0, 2970, 7692], [11, 2967, 7691], [21, 2979, 7692], [31, 2983, 7691], [31, 2970, 7692], [41, 2987, 7691],
  [50, 2963, 7692], [59, 2970, 7692], [68, 2963, 7692], [68, 2987, 7691], [76, 2979, 7692], [84, 2967, 7691],
  [92, 2979, 7692], [92, 2987, 7691], [100, 2963, 7692], [107, 2979, 7692], [107, 2970, 7692], [114, 2967, 7691],
  [121, 2987, 7691], [121, 2979, 7692], [128, 2983, 7691], [128, 2963, 7692], [135, 2970, 7692], [135, 2967, 7691],
  [141, 2987, 7691], [141, 2979, 7692], [147, 2983, 7691], [152, 2963, 7692], [157, 2967, 7691], [162, 2970, 7692],
  [167, 2979, 7692], [172, 2983, 7691],
];
const PORTAL_TILES = [[2963, 7692], [2967, 7691], [2970, 7692], [2979, 7692], [2983, 7691], [2987, 7691]];
const LAST_PORTAL = PORTALS[PORTALS.length - 1][0];
const PORTAL_EVERY_AFTER = 5; // Ours: the recording ends at t 178; past its last portal one more opens every 5 ticks
const FIRST_SHOT = 2; // a portal fires two ticks after it opens (the second of a pair, three): 23551 -> 23553
const FIRST_PORTAL_SHOT = 4; // the first portal, open since 23536, fires at 23544 (t 4) and 23550 (t 10)
const FIRE_EVERY = 6, FIRE_EVERY_LATE = 5, LATE_FROM = 155;
const BLAST = {
  projectile: 1784, impact: 1785, flight: 3, // blood_blast_travel 0-90 cycles; blood_blast_impact three ticks on
  fireSound: 4401, impactSound: 163,
  araneiHit: [10, 12], playerHit: [8, 10], // every splat on an aranei is 10-12, on the player 8 or 10 (23638, 23644, 23692)
  splat: 17,
  spread: 3, // the other two blasts of a volley land within three tiles of the aranei it aims at
};
const ANIM = { portalOpen: 14174, portalClose: 14175, araneiDie: 14105 };
// synth_sound, delay 2: a portal opens (23551, 23561, 23571) and closes one tick after the killing hit (hit 23552, sound 23553);
// sound_area range 10 on an aranei's tile as it starts to die (23693, 23694, 23700, 23703, 23709, 23713, 23718).
const SOUND = { portalOpen: 11654, portalClose: 11653, delay: 2, araneiDie: 11631, araneiDieRange: 10 };
// Lowerniel's two spotanim slots (23536 on): the barrier loop in slot 8 every tick, the summon in slot 7 every 4 ticks.
const SUMMON = { spot: 3953, slot: 7, delay: 20, every: 4 };
const BARRIER = { spot: 3952, slot: 8 };
const DIE_REMOVE = 2; // an aranei is removed two ticks after it starts to die (23693 -> 23695)
const BAR = { overlay: (161 << 16) | 8, id: 968, title: 6, timer: 13, script: 9674 };
// Wiki: taking part "up until the defender integrity reaches ~60%" is enough. Ours: three portals closed is taking part.
const QUALIFY_AT = Math.floor(INTEGRITY_MAX * 0.6), MIN_SHOTS = 3;
const ZONE = { minX: 2963, maxX: 2989, minY: 7678, maxY: 7710 };

module.exports = function registerBridge({ api, stage, attribute, ready, play, sync, random = Math.random }) {
  const {
    PrivateArea, Boundary, Location, ItemIdentifiers: I, NpcIdentifiers: N, Equipment, CombatType, World, Animation,
    Graphic, Projectile, GameObject, ObjectManager, Item, HitDamage, HitMask,
  } = api.core;
  const sessions = new WeakMap(), portals = new WeakMap();
  const SIEGE = 70;
  const state = p => p.getAttribute(attribute);
  const equipped = p => p.getEquipment().getItems()[Equipment.WEAPON_SLOT]?.getId() === I.SILVTHRILL_BALLISTA;
  const roll = ([low, high]) => low + Math.floor(random() * (high - low + 1));
  const sender = p => p.getPacketSender?.();

  function freshState() {
    return { phase: 'bridge', integrity: INTEGRITY_MAX, timer: TIMER + 1, shots: 0, qualified: false, hp: ARANEI.map(() => ARANEI_HP) };
  }

  function publish(player, current, open = false) {
    const out = sender(player);
    if (!out) return;
    if (open) {
      out.sendSubInterface?.(BAR.overlay, BAR.id, 1);
      out.sendString?.("Defender Integrity", (BAR.id << 16) | BAR.title);
      out.sendInterfaceDisplayState?.((BAR.id << 16) | BAR.timer, true);
    }
    out.sendClientScript?.(BAR.script, current.integrity, INTEGRITY_MAX, current.timer, TIMER);
  }

  const SWAP_SLOTS = [Equipment.WEAPON_SLOT, Equipment.SHIELD_SLOT, Equipment.AMMUNITION_SLOT];
  const LENT = [I.SILVTHRILL_BALLISTA, I.SILVTHRILL_JAVELIN];

  /**
   * The ballista and 2,000 javelins go on in place of the weapon, shield and ammunition (23530-23532). The player's own
   * three are kept in the persisted state, metadata (charges, attributes) and all, until `disarm` gives them back:
   * a logout, a crash's next login, a death or the end. Only the first arm records them; a restart keeps that record.
   */
  function arm(player, current) {
    const eq = player.getEquipment();
    if (!current.worn) {
      current.worn = SWAP_SLOTS.map(slot => {
        const item = eq.getItems()[slot];
        const id = item?.getId?.() ?? -1;
        return id > 0 && !LENT.includes(id) ? [slot, id, item.getAmount(), Item.cloneMeta?.(item.meta) ?? null] : null;
      }).filter(Boolean);
    }
    eq.set?.(Equipment.WEAPON_SLOT, new Item(I.SILVTHRILL_BALLISTA, 1));
    eq.set?.(Equipment.SHIELD_SLOT, new Item(-1, 0));
    eq.set?.(Equipment.AMMUNITION_SLOT, new Item(I.SILVTHRILL_JAVELIN, 2000));
    refreshGear(player);
  }

  /** Every ballista and javelin goes, wherever it is: worn, in the pack or in the bank. */
  function strip(player) {
    const eq = player.getEquipment();
    eq.getItems().forEach((item, slot) => { if (LENT.includes(item?.getId?.())) eq.set?.(slot, new Item(-1, 0)); });
    for (const container of [player.getInventory?.(), ...(player.getBanks?.() ?? [])]) {
      if (!container?.getAmount) continue;
      for (const id of LENT) {
        const amount = container.getAmount(id);
        if (amount > 0) { container.delete(id, amount); container.refreshItems?.(); }
      }
    }
  }

  /**
   * The defence over (23720) or left: the ballista and javelins go, the player's own gear comes back exactly once (the
   * record is cleared as it is given). An item whose slot is somehow taken goes to the pack, or the bank if that is full.
   */
  function disarm(player, current) {
    strip(player);
    const eq = player.getEquipment(), inventory = player.getInventory?.();
    // Ours: live puts the weapon back and leaves a shield in the pack; here each item goes back to its own slot.
    for (const [slot, id, amount, meta] of current?.worn ?? []) {
      const item = new Item(id, amount, meta ?? null);
      if (!((eq.getItems()[slot]?.getId?.() ?? -1) > 0)) eq.set?.(slot, item);
      else if (inventory?.canTake?.(item)) inventory.add(item);
      else player.getBank(api.core.Bank.getTabForItem(player, id)).add(item, false);
    }
    if (current) delete current.worn;
    refreshGear(player);
  }

  /** Ours: no recording tries; the three swapped slots stay as they are during the defence, without a message. */
  function holdSlots(event) {
    if (sessions.has(event.player) && state(event.player)?.phase === 'bridge' && SWAP_SLOTS.includes(event.slot)) event.allow = false;
  }

  /** One javelin per shot leaves the stack and none lands on the floor (4288 ticks 23549-23714: 2,000 down to 1,971, no obj_add). */
  function spendJavelin(player, pos, amount) {
    if (!sessions.has(player) || !equipped(player)) return false;
    const eq = player.getEquipment(), ammo = eq.getItems()[Equipment.AMMUNITION_SLOT];
    if (ammo?.getId?.() !== I.SILVTHRILL_JAVELIN) return false;
    const left = ammo.getAmount() - amount;
    eq.set?.(Equipment.AMMUNITION_SLOT, left > 0 ? new Item(I.SILVTHRILL_JAVELIN, left) : new Item(-1, 0));
    eq.refreshItems?.();
    return true;
  }

  /** Saved on the bridge and never logged out (a server stop, a crash), mid-defence or with Sarei's fall-back talk open: the lent gear goes, the player's own comes back and they are in the hall, as after a logout. */
  function recoverLogin({ player }) {
    const current = player && state(player);
    const onBridge = current?.phase === 'bridge' || current?.phase === 'fall-back';
    if (!current || sessions.has(player) || (!onBridge && !current.worn)) return;
    // The fall-back talk opens with the gear already handed back.
    if (current.phase === 'bridge' || current.worn) { disarm(player, current); player.setAttribute(attribute, current); }
    const at = player.getLocation();
    if (onBridge && at.getZ() === 0 && at.getX() >= ZONE.minX && at.getX() <= ZONE.maxX &&
      at.getY() >= ZONE.minY && at.getY() <= ZONE.maxY) player.moveTo(new Location(3168, 7855, 1));
  }

  function refreshGear(player) {
    api.core.WeaponInterfaceManager?.assign?.(player);
    api.core.BonusManager?.update?.(player);
    player.getUpdateFlag?.()?.flag?.(api.core.Flag?.APPEARANCE);
    player.getEquipment().refreshItems?.();
  }

  class BridgeArea extends PrivateArea {
    constructor(player) {
      super([new Boundary(ZONE.minX, ZONE.maxX, ZONE.minY, ZONE.maxY, 0)]);
      this.player = player; this.cast = new Set(); this.aranei = []; this.objects = [];
      this.start = World.getProcessCycle(); this.next = 0; this.blasts = [];
    }
    isMulti() { return true; }
    canAttack(attacker, target) {
      return attacker === this.player && portals.has(target) ? null : false;
    }
    tile(x, y) { return new Location(x, y, 0); }
    process(member) {
      if (member !== this.player) return;
      const current = state(member);
      if (stage(member) !== SIEGE || current?.phase !== 'bridge') return;
      const t = World.getProcessCycle() - this.start;
      if (t === this.lastTick) return;
      this.lastTick = t;
      tick(this, member, current, t);
    }
    postLeave(member, logout) {
      if (member === this.player) {
        clear(this); sessions.delete(member);
        const current = state(member);
        if (current?.phase === 'bridge') { disarm(member, current); member.setAttribute(attribute, current); }
        sender(member)?.closeSubInterface?.(BAR.overlay);
        if (logout) member.moveTo(new Location(3168, 7855, 1));
      }
      super.postLeave(member, logout);
    }
  }

  function clear(area) {
    for (const npc of area.cast) { portals.delete(npc); api.removeNpc(npc); }
    area.cast.clear();
    for (const entry of area.aranei) if (entry.npc) api.removeNpc(entry.npc);
    area.aranei = [];
    for (const npc of [area.lowerniel, area.sarei]) if (npc) api.removeNpc(npc);
    area.lowerniel = area.sarei = null;
    for (const object of area.objects) ObjectManager?.deregister?.(object, true);
    area.objects = [];
    area.blasts = [];
  }

  function actor(area, player, [id, x, y]) {
    const npc = api.spawnNpc({ id, x, y, z: 0, wanderRadius: 0, owner: player, ownerOnly: true });
    if (!npc) return null;
    npc.setScriptedMovement?.(true);
    npc.getMovementQueue?.().setBlockMovement?.(true);
    area.enter(npc);
    return npc;
  }

  /** Everyone on the bridge as the bar opens (23536-23540). */
  function stageBridge(area, player, current) {
    clear(area);
    area.start = World.getProcessCycle(); area.next = 0; area.lastTick = undefined;
    area.lowerniel = actor(area, player, LOWERNIEL);
    area.sarei = actor(area, player, SAREI);
    area.sarei?.setPositionToFace?.(area.tile(...FACE));
    area.aranei = ARANEI.map((def, index) => {
      if (current.hp[index] <= 0) return { index, npc: null, dying: null };
      const npc = actor(area, player, def);
      npc?.setPositionToFace?.(area.tile(...FACE));
      return { index, npc, dying: null };
    });
    for (const [id, x, y] of SCENERY) {
      if (!GameObject || !ObjectManager) break;
      const object = new GameObject(id, new Location(x, y, 0), 10, 0, area);
      ObjectManager.register(object, true);
      area.objects.push(object);
    }
    publish(player, current, true);
  }

  function openPortal(area, player, x, y, t, firstShot) {
    for (const npc of area.cast) {
      const at = npc.getLocation?.();
      if (at && at.getX() === x && at.getY() === y) return false; // Ours: one portal to a tile
    }
    const npc = api.spawnNpc({ id: PORTAL, x, y, z: 0, wanderRadius: 0, owner: player, ownerOnly: true });
    if (!npc) return false;
    npc.setMaxHitpoints(PORTAL_HP).setHitpoints(PORTAL_HP); npc.setScriptedMovement(true);
    npc.getMovementQueue().setBlockMovement(true); area.enter(npc); area.cast.add(npc);
    npc.performAnimation?.(new Animation(ANIM.portalOpen));
    npc.setPositionToFace?.(area.tile(2975, 7679));
    portals.set(npc, { fireAt: t + firstShot, closeSoundAt: null });
    return true;
  }

  function fire(area, player, npc, t) {
    const living = area.aranei.filter(entry => entry.npc && !entry.dying && (state(player)?.hp?.[entry.index] ?? 0) > 0);
    if (!living.length) return;
    const aim = ARANEI[living[Math.floor(random() * living.length)].index];
    const targets = [[aim[1], aim[2]]];
    while (targets.length < 3) {
      const dx = Math.floor(random() * (BLAST.spread * 2 + 1)) - BLAST.spread;
      const dy = Math.floor(random() * (BLAST.spread * 2 + 1)) - BLAST.spread;
      targets.push([aim[1] + dx, Math.max(ZONE.minY, aim[2] + dy)]);
    }
    const at = npc.getLocation(), source = area.tile(at.getX() + 1, at.getY() + 1);
    for (const [x, y] of targets) {
      new Projectile(source, area.tile(x, y), null, BLAST.projectile, 0, 90, 180, 102, area)
        .withAngle?.(12).withProgress?.(0).sendProjectile?.();
    }
    sender(player)?.sendAreaSound?.(BLAST.fireSound, at.getX(), at.getY(), 0, 1, 0, 30);
    area.blasts.push({ at: t + BLAST.flight, targets });
  }

  function land(area, player, current, targets) {
    const out = sender(player);
    targets.forEach(([x, y], i) => {
      out?.sendGraphic?.(new Graphic(BLAST.impact, 0, 102), area.tile(x, y));
      if (i === 0) out?.sendAreaSound?.(BLAST.impactSound, x, y, 0, 1, 0, 14);
      for (const entry of area.aranei) {
        const [, ax, ay] = ARANEI[entry.index];
        if (!entry.npc || entry.dying || ax !== x || ay !== y || current.hp[entry.index] <= 0) continue;
        const damage = Math.min(current.hp[entry.index], roll(BLAST.araneiHit));
        current.hp[entry.index] -= damage;
        entry.npc.showHitsplat?.(damage, { mine: BLAST.splat, others: BLAST.splat }, { current: current.hp[entry.index], max: ARANEI_HP });
      }
      const p = player.getLocation?.();
      if (p && p.getX() === x && p.getY() === y && HitDamage) {
        player.getCombat().getHitQueue?.().addPendingDamage?.([new HitDamage(roll(BLAST.playerHit), HitMask.RED)]);
      }
    });
  }

  function tick(area, player, current, t) {
    if (!area.aranei.length) stageBridge(area, player, current);
    current.timer = Math.max(0, current.timer - (t === 0 ? 0 : 1));
    area.lowerniel?.performGraphicInSlot?.(BARRIER.slot, new Graphic(BARRIER.spot));
    if (t % SUMMON.every === 0) area.lowerniel?.performGraphicInSlot?.(SUMMON.slot, new Graphic(SUMMON.spot, SUMMON.delay));
    let opened = false;
    while (area.next < PORTALS.length && PORTALS[area.next][0] <= t) {
      const [at, x, y] = PORTALS[area.next++];
      const second = area.next >= 2 && PORTALS[area.next - 2][0] === at;
      opened = openPortal(area, player, x, y, t, area.next === 1 ? FIRST_PORTAL_SHOT : FIRST_SHOT + (second ? 1 : 0)) || opened;
    }
    if (t > LAST_PORTAL && (t - LAST_PORTAL) % PORTAL_EVERY_AFTER === 0) {
      const [x, y] = PORTAL_TILES[Math.floor(random() * PORTAL_TILES.length)];
      opened = openPortal(area, player, x, y, t, FIRST_SHOT) || opened;
    }
    // One opening sound per tick, however many portals open (rsprox 239/4288 tick 23571).
    // The first portal is already open when the bar comes up, so it makes no opening sound.
    if (opened && t > 0) sender(player)?.sendSound?.(SOUND.portalOpen, 1, SOUND.delay);
    const cycle = area.start + t;
    for (const npc of area.cast) {
      const portal = portals.get(npc);
      if (portal?.closeSoundAt === cycle) sender(player)?.sendSound?.(SOUND.portalClose, 1, SOUND.delay);
      if (!portal || npc.getHitpoints() <= 0 || t < portal.fireAt) continue;
      fire(area, player, npc, t);
      portal.fireAt = t + (t >= LATE_FROM ? FIRE_EVERY_LATE : FIRE_EVERY);
    }
    // An aranei hit to 0 starts to die the tick after the hit (16244: last hit 23692, 14105 at 23693, gone at 23695),
    // so the dying are read before this tick's blasts land.
    for (const entry of area.aranei) {
      if (!entry.npc) continue;
      if (entry.dying === null && current.hp[entry.index] <= 0) {
        entry.dying = t;
        entry.npc.performAnimation?.(new Animation(ANIM.araneiDie));
        const [, x, y] = ARANEI[entry.index];
        sender(player)?.sendAreaSound?.(SOUND.araneiDie, x, y, 0, 1, 0, SOUND.araneiDieRange);
      } else if (entry.dying !== null && t - entry.dying >= DIE_REMOVE) {
        api.removeNpc(entry.npc); entry.npc = null;
      }
    }
    const landing = area.blasts.filter(blast => blast.at <= t);
    area.blasts = area.blasts.filter(blast => blast.at > t);
    for (const blast of landing) land(area, player, current, blast.targets);
    current.integrity = current.hp.reduce((sum, hp) => sum + Math.max(0, hp), 0);
    if (current.integrity <= QUALIFY_AT && !current.qualified) {
      if ((current.shots ?? 0) < MIN_SHOTS) {
        // Ours: no recording fails, and the Wiki gives no line, so the defence quietly starts again.
        const fresh = { ...freshState(), worn: current.worn };
        player.setAttribute(attribute, fresh);
        player.getCombat().reset();
        stageBridge(area, player, fresh);
        return;
      }
      current.qualified = true;
    }
    publish(player, current);
    if (area.aranei.every(entry => !entry.npc || entry.dying !== null)) {
      // 23718: the last aranei starts to die (its final hit was 23717), the bar closes and the stage moves on to Sarei's fall-back.
      sender(player)?.closeSubInterface?.(BAR.overlay);
      disarm(player, current);
      clear(area); current.phase = 'fall-back'; player.setAttribute(attribute, current);
      sync?.(player);
      player.getCombat().reset();
      play(player, N.SAREI_5, 'drakan-s-siege-upon-reaching-0-defender-integrity');
      return;
    }
    player.setAttribute(attribute, current);
  }

  function start(player) {
    if (stage(player) !== SIEGE || !ready(player) || sessions.has(player)) return false;
    const before = state(player);
    if (before?.worn) disarm(player, before); // a record a login did not clear yet
    const current = freshState();
    arm(player, current);
    player.setAttribute(attribute, current);
    const area = new BridgeArea(player); sessions.set(player, area); area.enter(player);
    player.getCombat().reset(); player.moveTo(new Location(...PLAYER_AT, 0));
    return true;
  }
  function finish(player) {
    if (state(player)?.phase !== 'fall-back') return false;
    // A logout removes the private BridgeArea but keeps the persisted fall-back
    // phase. The canonical vqg4qO conversation must still finish that phase and
    // land the player back in the hall, so do not require a live area.
    const area = sessions.get(player);
    if (area) area.leave(player, false);
    player.moveTo(new Location(3168, 7855, 1));
    return true;
  }
  function hit({ npc, hit }) {
    if (!portals.has(npc)) return;
    const player = hit.getAttacker();
    const damage = sessions.get(player)?.cast.has(npc) && attackWeaponId(hit, player) === I.SILVTHRILL_BALLISTA && hit.getCombatType() === CombatType.RANGED ? PORTAL_HP : 0;
    hit.setTotalDamage(damage);
    // The closing sound comes one tick after the killing hit, with the NPC's own 14175 (23552 -> 23553).
    if (damage > 0) portals.get(npc).closeSoundAt = World.getProcessCycle() + 1;
  }
  function rollHit(event) {
    if (portals.has(event.target) && sessions.get(event.attacker)?.cast.has(event.target) && equipped(event.attacker)) event.forceAccurate = true;
  }
  function death({ npc, killer }) {
    if (!portals.has(npc)) return;
    const owner = npc.getOwner(), area = owner && sessions.get(owner);
    portals.delete(npc); area?.cast.delete(npc);
    npc.performAnimation?.(new Animation(ANIM.portalClose));
    if (area && killer === owner) { const current = state(owner); current.shots = (current.shots ?? 0) + 1; owner.setAttribute(attribute, current); }
  }
  function doors(event) {
    const p = event.player, id = event.definition?.id ?? event.objectId, { x, y, z } = event.location ?? {};
    if (!p || stage(p) < 60 || stage(p) > SIEGE) return false;
    if (id === api.core.ObjectIdentifiers.DOORS_46 && x === 3167 && y === 7860 && z === 1) {
      if (stage(p) === 60) {
        if (ready(p)) play(p, N.SAREI_5, 'drakan-s-siege-going-outside');
        else p.moveTo(new Location(2975, 7683, 0));
      } else if (!state(p) || state(p)?.phase === 'bridge') start(p);
      else p.moveTo(new Location(2975, 7683, 0));
      return true;
    }
    if (id === api.core.ObjectIdentifiers.DOORS_43 && x === 2974 && y === 7677 && z === 0) {
      // Ours: no recording clicks the doors during the defence; they stay shut until it is over.
      if (!sessions.has(p)) p.moveTo(new Location(3168, 7859, 1));
      return true;
    }
    return false;
  }
  api.onNpcHitModify(hit); api.onCombatHitRoll(rollHit); api.onNpcDeath(death);
  api.onCanEquip(holdSlots); api.onCanUnequip(holdSlots);
  api.registerRangedAmmoHandler?.({ checkAmmo: () => null, decrementAmmo: spendJavelin });
  api.onPlayerLogin(recoverLogin);
  api.onObjectInteraction('Doors', { Enter: doors });
  return { start, finish, hit, roll: rollHit, death, doors, recoverLogin, sessions, portals, BridgeArea, INTEGRITY_MAX, TIMER };
};
