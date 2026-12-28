/**
 * Shared pieces of Desert Treasure II's Ghorrock Prison and Duke Sucellus' asylum, as rsprox 1703
 * records them (lines 166900-232300): the fades, boxes and sounds, the prison lock interfaces
 * (811, 809, 810), gates that open for one crossing, and the asylum's preparation (vats, mushrooms,
 * grinding, salt and the sleeping Duke's hazards), which reuses the Duke Sucellus boss plugin.
 *
 * Source coordinates are the cache's (the quest instance copies chunks from 2872,6336).
 */
const Common = require("../../bosses/dukesucellus/Common.DukeSucellus");
const Model = require("../../bosses/dukesucellus/Model.DukeSucellus");
const Preparation = require("../../bosses/dukesucellus/Preparation.DukeSucellus");
const Hazards = require("../../bosses/dukesucellus/Hazards.DukeSucellus");
const AtmosphereOverlay = require("../../world/AtmosphereOverlay");
const { onTheWay } = require("../../world/Landing");

const SOURCE_ORIGIN = [2872, 6336];
const OVERLAY_ATMOSPHERE = (161 << 16) | 1;
const FADE_OVERLAY = 174, FADE_SCRIPT = 948;
const PRISON_DUSK = 97; // darkness_light
const MAIN_MODAL_BACKGROUND_SCRIPT = 2524;
const WHITE_FLASH = 16119285;
const UNLOCK_SOUND = 2419, WRONG_CODE_SOUND = 2402, GATE_SOUND = 71;
const WRONG_CODE = "That didn't seem to work.";
const uid = (group, component) => (group << 16) | component;

/**
 * The prison locks, as 1703 opens them: the padlock is lock_tumbler (811, script 6994, whose 7th to
 * 10th args are the tumbler count, the failed attempts, the last guess and its per-tumbler result);
 * the chests are lock_letters/lock_numbers (809, script 6963) and the ruby chest lock_arrows (810,
 * script 1799). Each answer is the ResumePCountDialog count the solved lock sent.
 */
const LOCKS = {
  padlock: { group: 811, script: 6994, answer: 36131, digits: 6,
    args: (s) => [uid(811, 1), uid(811, 9), uid(811, 4), uid(811, 14), uid(811, 10), uid(811, 15), 6, s.attempts, s.last, s.hint] },
  sapphire: { group: 809, script: 6963, answer: 214013, args: () => [uid(809, 1), uid(809, 4), 6, 3413, 1] },
  emerald: { group: 809, script: 6963, answer: 41500, args: () => [uid(809, 1), uid(809, 4), 4, 2340, 1] },
  ruby: { group: 810, script: 1799, answer: 4366, args: () => [4949] },
  diamond: { group: 809, script: 6963, answer: 235950, args: () => [uid(809, 1), uid(809, 4), 5, 2340, 1] },
};

/** lock_tumbler's result arg: base 3, one digit per tumbler (least significant first), 2 when it is right. */
function tumblerHint(guess, answer, digits = 6) {
  let hint = 0;
  for (let i = 0, g = guess, a = answer, place = 1; i < digits; i++, g = Math.floor(g / 6), a = Math.floor(a / 6), place *= 3) {
    if (g % 6 === a % 6) hint += 2 * place;
  }
  return hint;
}

/** One wall gate opening for a crossing: closed id -> open leaf (id + 1) on the tile it swings to. */
const GATE_SWING = [[-1, 0], [0, 1], [1, 0], [0, -1]];
/** inviswall: stands in the open gate's place, so the gateway stays shut to all but the crossing (1703, 176630). */
const INVISIBLE_WALL = 38848;
const IGNORE_CLIPPING_FLAG = "movement:ignore-clipping";
const GATE_OPEN_TICKS = 2;
/** dt2_ghorrock_chest_open: every prison chest shows it while its box is up, then shuts two ticks later (1703). */
const CHEST_OPEN = 49117;
const CHEST_OPEN_TICKS = 2;
/** What one powder adds to the sleeping Duke's poison bar, of 200. */
const POWDER_METER = 5;

module.exports = function createGhorrock(api) {
  const core = () => api.core;
  const lockStates = new WeakMap();

  function later(player, ticks, action) {
    const { Task, TaskManager } = core();
    TaskManager.submit(new (class extends Task {
      constructor() { super(ticks, player); }
      execute() { this.stop(); if (player.isRegistered?.() !== false) action(); }
    })());
  }
  function sound(player, id, delay = 0) {
    player.getPacketSender().sendSoundEffect(id, 1, delay, 1);
  }
  /**
   * 948 fades overlay_atmosphere to `colour` (black, or 1703's white flash at the knockout). Live's
   * DT2 fades are opaque (255) everywhere but inside Ghorrock Prison, which fades to 200 (rsprox
   * 1703 [8966]-[10228]); those callers pass `opacity`. Returns the fade's mount, for `reopen`.
   */
  function fadeOut(player, colour = 0, cycles = 50, opacity = 255) {
    return player.getPacketSender().mountSubInterface(OVERLAY_ATMOSPHERE, FADE_OVERLAY, 1,
      { postScripts: [{ scriptId: FADE_SCRIPT, args: [0, opacity, colour, 0, cycles] }] });
  }
  function fadeIn(player, colour = 0, cycles = 50, opacity = 255) {
    const sender = player.getPacketSender();
    const mount = sender.mountSubInterface(OVERLAY_ATMOSPHERE, FADE_OVERLAY, 1,
      { postScripts: [{ scriptId: FADE_SCRIPT, args: [colour, 0, 0, opacity, cycles] }] });
    // Only this fade: Vardorvis' title takes the overlay on the tick this one is closed.
    later(player, Math.max(1, Math.ceil(cycles / 30)), () => sender.closeSubInterfaceMount(mount));
    return mount;
  }
  /**
   * A scene the player left (a teleport, a death) stops short of its own fade in: its `black`, the mount `fadeOut` returned,
   * lifts all the same. What has taken the overlay since stays, another scene's fade too.
   */
  function reopen(player, black, colour = 0, cycles = 50, opacity = 255) {
    if (AtmosphereOverlay.holds(player, black)) fadeIn(player, colour, cycles, opacity);
  }
  /**
   * The dusk over the whole prison, from the tick its title closes to the stairs up to the asylum, which has none (1703,
   * 9029 to 10228). Asked every tick: a fade or a title has the overlay first, and the dusk comes back as it closes.
   */
  function dusk(player, inPrison) {
    AtmosphereOverlay.hold(player, inPrison ? PRISON_DUSK : null, [PRISON_DUSK]);
  }
  /**
   * A scene's black, the first of its `sceneLayers`. `lift` opens the screen again: for a player still in the scene (`here`)
   * unless somebody else's layer is there, for one who has left it only from the scene's own black.
   */
  function blackout(player, colour = 0, cycles = 50, opacity = 255) {
    const screen = AtmosphereOverlay.sceneLayers(player, fadeOut(player, colour, cycles, opacity));
    return { ...screen, lift: (here = true, from = opacity) => screen.lift(() => fadeIn(player, colour, cycles, from), here) };
  }
  /** Fade out, run `move` after `ticks` for a player who is still there, then fade back in. */
  function fadeMove(player, ticks, move, colour = 0, cycles = 50, opacity = 255) {
    const stillComing = onTheWay(player), screen = blackout(player, colour, cycles, opacity);
    later(player, ticks, () => {
      const here = stillComing();
      if (here) move();
      screen.lift(here);
    });
  }
  function chain(player, entry, then) {
    const { DialogueChainBuilder, ActionDialogue } = core();
    const builder = new DialogueChainBuilder().add(entry);
    if (then) builder.add(new ActionDialogue(1, { execute() { player.getDialogueManager().reset(); then(); } }));
    player.getDialogueManager().startDialogues(builder);
  }
  /** objectbox (193): one item and its text. */
  function objectbox(player, itemId, text, then) {
    chain(player, new (core().ItemStatementDialogue)(0, itemId, text), then);
  }
  /** objectbox_double (11). */
  function doubleObjectbox(player, first, second, text, then) {
    chain(player, new (core().DoubleItemStatementDialogue)(0, first, second, text), then);
  }
  /** mesbox (229). */
  function mesbox(player, text, then) {
    chain(player, new (core().StatementDialogue)(0, text), then);
  }
  /** A Yes./No. choice (219), as the prison's crevices and the firecrackers ask. */
  function confirm(player, prompt, yes) {
    api.sendMultiChatboxPrompt(player, prompt, "Yes.", yes, "No.", () => {});
  }

  function openLock(player, key, onSolved) {
    const spec = LOCKS[key];
    const previous = lockStates.get(player);
    const state = previous?.key === key ? previous : { key, attempts: 0, last: 0, hint: 0 };
    lockStates.set(player, state);
    const sender = player.getPacketSender();
    sender.sendInterfaceScript(MAIN_MODAL_BACKGROUND_SCRIPT, [-1, -1]);
    sender.sendInterface(spec.group);
    sender.sendInterfaceScript(spec.script, spec.args(state));
    player.setEnteredAmountAction({ acceptsZero: true, execute: (count) => answerLock(player, key, Number(count) || 0, onSolved) });
  }
  function answerLock(player, key, count, onSolved) {
    const spec = LOCKS[key];
    const state = lockStates.get(player) ?? { key, attempts: 0, last: 0, hint: 0 };
    if (count === spec.answer) {
      lockStates.delete(player);
      sound(player, UNLOCK_SOUND);
      player.getPacketSender().sendInterfaceRemoval();
      sound(player, UNLOCK_SOUND);
      onSolved();
      return true;
    }
    player.sendMessage(WRONG_CODE);
    sound(player, WRONG_CODE_SOUND);
    player.getPacketSender().sendInterfaceRemoval();
    state.attempts++;
    state.last = count;
    state.hint = spec.digits ? tumblerHint(count, spec.answer, spec.digits) : 0;
    lockStates.set(player, state);
    openLock(player, key, onSolved);
    return false;
  }

  /**
   * A prison gate or cell door opening for one crossing (1703, 174563, 176629-176730): the leaf
   * swings to the next tile (closed id + 1, turned once), the closed gate's place becomes an
   * inviswall (38848, same shape and turn) so the gateway stays shut to everyone else, sound 71,
   * the player steps through and the gate is back two ticks later (1703, 176630/176637,
   * 176730/176731).
   */
  function passGate(player, area, object) {
    const { GameObject, ObjectManager, Location } = core();
    const location = object.getLocation();
    const x = location.getX(), y = location.getY(), z = location.getZ();
    const id = object.getId(), type = object.getType?.() ?? 0, face = object.getFace?.() ?? 0;
    const [dx, dy] = GATE_SWING[face & 3];
    const swung = new Location(x + dx, y + dy, z);
    const wall = new GameObject(INVISIBLE_WALL, new Location(x, y, z), type, face, area);
    ObjectManager.replaceInPlace(object, wall);
    const leaf = new GameObject(id + 1, swung, type, (face + 1) & 3, area);
    ObjectManager.register(leaf, true);
    sound(player, GATE_SOUND);
    const here = player.getLocation();
    const onGate = here.getX() === x && here.getY() === y;
    const destination = onGate ? swung : new Location(x, y, z);
    const queue = player.getMovementQueue?.();
    queue?.reset?.();
    // The crossing walks through the inviswall, as live's does.
    player.setFlag?.(IGNORE_CLIPPING_FLAG, true);
    if (queue?.addSteps) queue.addSteps(destination);
    else player.moveTo(destination);
    worldLater(GATE_OPEN_TICKS, () => {
      player.removeFlag?.(IGNORE_CLIPPING_FLAG);
      ObjectManager.deregister(leaf, true);
      ObjectManager.replaceInPlace(wall, new GameObject(id, new Location(x, y, z), type, face, area));
    });
    return destination;
  }
  /** A world task that runs whether or not its player is still logged in (a loc put back). */
  function worldLater(ticks, action) {
    const { Task, TaskManager } = core();
    TaskManager.submit(new (class extends Task {
      constructor() { super(ticks, false); }
      execute() { this.stop(); action(); }
    })());
  }
  /**
   * A prison chest's box: the chest shows dt2_ghorrock_chest_open (49117) in its own shape and
   * turn on the box's tick, and shuts again two ticks later (1703: sapphire 179994/180020, emerald
   * 183755/183887, ruby 186400/186485, diamond 188391/188486, gear 191323/191420, medallion
   * 230176/230208).
   */
  function showOpenChest(object, area = null) {
    if (!object?.getLocation) return;
    const { GameObject, ObjectManager, Location } = core();
    const location = object.getLocation();
    const at = () => new Location(location.getX(), location.getY(), location.getZ());
    const id = object.getId(), type = object.getType?.() ?? 10, face = object.getFace?.() ?? 0;
    area = object.getPrivateArea?.() ?? area;
    const open = new GameObject(CHEST_OPEN, at(), type, face, area);
    ObjectManager.replaceInPlace(object, open);
    worldLater(CHEST_OPEN_TICKS, () => ObjectManager.replaceInPlace(open, new GameObject(id, at(), type, face, area)));
  }

  /**
   * The asylum's preparation inside the quest instance, as a Duke Sucellus session the boss
   * plugin's Preparation and Hazards accept: its tiles are the cache's, `origin` maps them.
   */
  class ArenaPrep {
    constructor(player, area) {
      this.player = player;
      this.area = area;
      this.origin = SOURCE_ORIGIN;
      this.ended = false;
      this.tick = 0;
      this.vats = new Map();
      this.tools = new Set();
      this.picks = { arder: 0, musca: 0 };
      // The quest's patches never run out: rsprox 91 picks well past the boss's 8 with no "picked clean".
      this.pickLimit = Infinity;
      this.passive = new Set();
      this.passiveExpiry = new Map();
      this.action = null;
      this.meter = 0;
      this.stats = Model.statsFor(false);
      const prep = this;
      this.fight = {
        session: prep, player, active: false, over: false, stopped: false, wokeAt: Infinity, events: [], pending: new Set(), stats: { gas: 12 },
        at(delay, action) { this.events.push({ due: prep.tick + delay, action }); },
        freeze(ticks, by) { freezePlayer(player, ticks, by); },
        // Preparation.process wakes him (and sends "awakens") the tick after the bar fills.
        wake() { wakeArena(prep); prep.onWake?.(); },
      };
    }
    tile([x, y, z = 0]) {
      return this.area.tile(x - SOURCE_ORIGIN[0], y - SOURCE_ORIGIN[1], z);
    }
    place(id, tile, rotation = 0) {
      const { GameObject, ObjectManager } = core();
      const object = new GameObject(id, this.tile(tile), 10, rotation, this.area);
      ObjectManager.register(object, true);
      return object;
    }
    spawnPassive(id, tile, face = 0) {
      const at = this.tile(tile);
      const npc = api.spawnNpc({ id, x: at.getX(), y: at.getY(), z: at.getZ(), owner: this.player, wanderRadius: 0, face });
      if (!npc) return null;
      npc.__skipDefaultRespawn = true;
      npc.setFlag?.("combat:no-regen");
      npc.setScriptedMovement?.(true);
      npc.setUntargetable?.(true);
      npc.setFlag?.("combat:no-retaliate");
      this.area.add(npc);
      this.passive.add(npc);
      return npc;
    }
    removePassive(npc) {
      if (!npc || !this.passive.delete(npc)) return;
      this.passiveExpiry.delete(npc);
      this.area.detach?.(npc) ?? this.area.remove?.(npc);
      api.removeNpc(npc);
    }
    /** As the boss's visit: the player sees him from the entrance (Common.widenView), until they leave the asylum. */
    widenView() {
      if (this.viewWidened) return;
      this.viewWidened = true;
      this.previousNpcViewDistance = Common.widenView(this.player);
    }
    restoreView() {
      if (!this.viewWidened) return;
      this.viewWidened = false;
      this.player.setNpcViewDistance(this.previousNpcViewDistance);
    }
    end() {
      if (this.ended) return;
      this.ended = true;
      this.restoreView();
      for (const npc of [...this.passive]) this.removePassive(npc);
    }
  }

  /** As the boss's Fight.freeze: `by` 'eye' adds the ice barrage impact and the beam's sounds, 'ice' only the stun sound (1703 ticks 10479, 10490). */
  function freezePlayer(player, ticks, by) {
    const { graphics, preparation, messages, sounds } = Common.data;
    const { Graphic, TimerKey } = core();
    player.getTimers().registers(TimerKey.FREEZE, ticks);
    player.sendMessage(messages.frozen);
    player.performGraphicInSlot(preparation.freezeSlot, new Graphic(graphics.freeze, 0, preparation.freezeHeight));
    if (by === "eye") {
      player.performGraphicInSlot(preparation.eyeFreezeSlot, new Graphic(graphics.eyeFreeze));
      for (const id of sounds.eyeFreeze) sound(player, id);
    } else sound(player, sounds.iceFreeze);
  }

  /**
   * The supplies on arrival, two ticks after the rebuild as in the boss's room (1703 ticks 10463 and 10465), active
   * while the Duke sleeps and inactive once he wakes (1703, 219579-219599). Tick 0 is the arrival's: the room is not
   * processed again in the world cycle it starts in, whichever phase started it.
   */
  function startArena(player, area) {
    const prep = new ArenaPrep(player, area);
    prep.startedCycle = core().World.getProcessCycle();
    prep.roomDue = Common.data.timing.roomPlaced;
    return prep;
  }
  /** One tick of the sleeping Duke's room: passives expire, vats ferment, hazards run. */
  function processArena(prep) {
    if (!prep || prep.ended || prep.startedCycle === core().World.getProcessCycle()) return;
    prep.tick++;
    for (const [npc, due] of prep.passiveExpiry) if (prep.tick >= due) prep.removePassive(npc);
    if (prep.roomDue != null && prep.tick >= prep.roomDue) {
      prep.roomDue = null;
      Preparation.refresh(prep);
    }
    Preparation.process(prep);
    const fight = prep.fight;
    const due = fight.events.filter(event => event.due <= prep.tick);
    fight.events = fight.events.filter(event => event.due > prep.tick);
    for (const event of due) event.action();
    if (!fight.active && !fight.over && prep.player.getHitpoints?.() > 0) Hazards.preparation(fight);
    // 1703: the awake idle loop on all six extremities from the tick after he wakes to the lethal hit's (10936-11230).
    if (fight.active && !fight.over && prep.tick > fight.wokeAt) Common.animateEyes(prep, Common.data.animations.eyeAwake);
    if (prep.gaze) processGaze(prep);
  }
  /** Object clicks in the asylum, through the boss plugin's handlers. */
  function arenaObject(prep, event) {
    if (!prep || prep.ended) return false;
    const { objects: o, resources: r } = Common.data;
    const id = event.definition?.id ?? event.objectId;
    const at = Common.source(prep, event.location ?? event.object?.getLocation());
    const supplies = [o.arder, o.musca, o.salt, o.vat, o.readyVat, o.pestle, o.pickaxe];
    if (!supplies.includes(id) && ![o.inactiveArder, o.inactiveMusca, o.inactiveSalt, o.inactiveVat].includes(id)) return false;
    if (prep.fight.active || prep.fight.over) return true;
    if (id === o.arder) return Preparation.pick(prep, "arder");
    if (id === o.musca) return Preparation.pick(prep, "musca");
    if (id === o.salt) return Preparation.mine(prep, at);
    const vat = r.vats.find(tile => Model.near(tile, at, 0));
    if (vat && (id === o.vat || id === o.readyVat)) {
      const option = String(event.option ?? "").toLowerCase();
      if (option === "empty") return Preparation.empty(prep, vat);
      if (option === "check") return Preparation.check(prep, vat);
      return id === o.readyVat ? Preparation.collect(prep, vat) : Preparation.fill(prep, vat);
    }
    if ((id === o.pestle || id === o.pickaxe) && Model.near(Common.source(prep, prep.player.getLocation()), at) && !prep.tools.has(id)) {
      // 1703 (211069, 213147): "You take a Pestle and mortar." / "You take a Iron pickaxe." (spam), sound 2582.
      const item = id === o.pestle ? Common.data.items.pestle : Common.data.items.ironPickaxe;
      if (Common.give(prep.player, item)) {
        prep.tools.add(id);
        prep.place(id === o.pestle ? o.inactivePestle : o.inactivePickaxe, at, 1);
        sound(prep.player, 2582);
        prep.player.getPacketSender().sendTypedMessage(core().ChatType.SPAM, id === o.pestle ? "You take a Pestle and mortar." : "You take a Iron pickaxe.");
      }
      return true;
    }
    return false;
  }
  function arenaGrind(prep, event) {
    if (!prep || prep.ended) return false;
    const ids = new Set([event.usedItemId ?? event.itemId1, event.usedWithItemId ?? event.itemId2]);
    const { items } = Common.data;
    if (!ids.has(items.pestle)) return false;
    const raw = ids.has(items.arder) ? items.arder : ids.has(items.musca) ? items.musca : null;
    if (raw == null) return false;
    core().TaskManager.cancelTasks(prep.player.getIndex());
    if (!Preparation.grindOne(prep, raw)) return true;
    let wait = 3;
    const { Task, TaskManager } = core();
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, prep.player.getIndex(), false); }
      execute() {
        if (prep.ended || !prep.player.isRegistered() || prep.player.getHitpoints() <= 0) return this.stop();
        if (--wait > 0) return;
        wait = 3;
        if (!Preparation.grindOne(prep, raw)) this.stop();
      }
    })());
    return true;
  }
  /**
   * A poison on the sleeping Duke (1703, 219475-219566): anim 9401, the feeding's facing and roar (Common.fed) and the
   * poison bar up by 125 of 200; full, he wakes the next tick. A powder is worth 5 (Wiki, the quest's page, rev
   * 15401542: "each powder inflicts 5 damage to him"), one a tick, as the boss's.
   */
  function feedDuke(prep, boss, item = Common.data.items.poison) {
    const { items, normal, meters, messages } = Common.data;
    const player = prep.player;
    if (player.getInventory().getAmount(item) < 1) return false;
    const powder = item !== items.poison;
    if (powder && prep.lastPowderTick === prep.tick) return false;
    const result = Model.feed(prep.meter, powder ? POWDER_METER : normal.poison, normal.meter);
    if (!result.consumed) return false;
    if (powder) prep.lastPowderTick = prep.tick;
    player.getInventory().deleteNumber(item, 1);
    player.performAnimation(new (core().Animation)(9401));
    Common.fed(player, boss);
    prep.meter = result.meter;
    boss.setDisplayedHealth?.({ current: prep.meter, max: normal.meter, bar: meters.poison });
    api.emitCustomEvent("boss-hud:update", { player, current: prep.meter });
    if (result.awake) {
      player.sendMessage(messages.wakingUp);
      prep.wakeAt = prep.tick + 1;
    }
    return true;
  }
  /**
   * The Duke wakes: the hazards clear, the supplies go inactive, his gaze starts (1703, 219579). The extremities play
   * their wake animation and become their awake locs a tick later (1703 ticks 10935, 10936), as the boss's; when the
   * player comes back to a fight already started (`animate` false), they are awake at once.
   */
  function wakeArena(prep, animate = true) {
    const fight = prep.fight;
    if (fight.active) return;
    Hazards.clear(fight);
    fight.events = [];
    fight.active = true;
    fight.wokeAt = prep.tick;
    const { animations, objects } = Common.data;
    if (animate) {
      Common.animateEyes(prep, animations.eyeWake);
      fight.at(1, () => Common.placeEyes(prep, objects.eyeAwakeOffset));
    } else Common.placeEyes(prep, objects.eyeAwakeOffset);
    Preparation.refresh(prep);
    // 1703: the first gaze 30 ticks after he wakes (10935 -> 10965), then every 36-38 ticks.
    prep.gaze = { next: prep.tick + 30, resolveAt: null, hideAt: null };
  }
  /** The player's hit on the awake Duke: his positioned hit sound, once a tick, as the boss's (1703: 57 hit ticks). */
  function arenaHit(prep, hit) {
    if (!prep || prep.ended || !prep.fight.active || prep.fight.over) return;
    Common.hitSound(prep, hit);
  }
  /**
   * His death animation (1703 tick 11231, the tick after the lethal hit): the idle loop stops, the extremities close
   * (10190) on this tick and the next and become their dead locs two ticks after it (11233), as the boss's. The death
   * task runs before the room's tick, so `fight.at(1)` is this tick.
   */
  function arenaDeathAnimation(prep) {
    const fight = prep?.fight;
    if (!fight || prep.ended || fight.over) return;
    fight.over = true;
    prep.gaze = null;
    const { animations, objects } = Common.data;
    const close = () => Common.animateEyes(prep, animations.eyeDeath);
    fight.at(1, close);
    fight.at(2, close);
    fight.at(3, () => Common.placeEyes(prep, objects.eyeDeadOffset));
  }
  const GAZE_INTERVAL = 36;
  function processGaze(prep) {
    const gaze = prep.gaze;
    const player = prep.player;
    const { gazeOverlay: overlay, messages, sounds, timing, animations, graphics, preparation } = Common.data;
    const sender = player.getPacketSender();
    if (gaze.hideAt != null && prep.tick >= gaze.hideAt) {
      gaze.hideAt = null;
      if (sender.isSubInterfaceOpen?.(overlay.group) !== false) sender.closeSubInterface((overlay.targetGroup << 16) | overlay.targetComponent);
    }
    if (gaze.resolveAt != null && prep.tick >= gaze.resolveAt) {
      gaze.resolveAt = null;
      sound(player, sounds.gazeResolved);
      if (Model.hidden(Common.source(prep, player.getLocation()))) {
        sender.sendTypedMessage(core().ChatType.SPAM, messages.gazeAvoided);
      } else {
        sender.sendTypedMessage(core().ChatType.SPAM, messages.gazeFailed);
        player.performGraphicInSlot(preparation.eyeFreezeSlot, new (core().Graphic)(graphics.gazeFail));
        later(player, 1, () => {
          player.getTimers().registers(core().TimerKey.FREEZE, timing.gazeFreeze);
          player.sendMessage(messages.gazeFrozen);
          const hit = new (core().HitDamage)(Common.random(prep.stats.gaze), core().HitMask.RED).markAttack();
          player.getCombat().getHitQueue().addPendingDamage([hit]);
        });
      }
    }
    if (prep.tick < gaze.next || !prep.boss || prep.boss.getHitpoints?.() <= 0) return;
    gaze.next = prep.tick + GAZE_INTERVAL;
    sender.sendSubInterface((overlay.targetGroup << 16) | overlay.targetComponent, overlay.group, 1);
    prep.boss.performAnimation?.(new (core().Animation)(animations.gaze));
    player.sendMessage(messages.gaze);
    sound(player, sounds.gazeStart);
    gaze.resolveAt = prep.tick + timing.gazeWarning;
    gaze.hideAt = prep.tick + timing.gaze;
  }

  return {
    LOCKS, WRONG_CODE, WHITE_FLASH, SOURCE_ORIGIN, tumblerHint,
    later, sound, fadeOut, fadeIn, reopen, dusk, blackout, fadeMove, objectbox, doubleObjectbox, mesbox, confirm,
    openLock, answerLock, passGate, showOpenChest,
    ArenaPrep, startArena, processArena, arenaObject, arenaGrind, feedDuke, wakeArena, arenaHit, arenaDeathAnimation, processGaze,
  };
};
module.exports.LOCKS = LOCKS;
module.exports.tumblerHint = tumblerHint;
