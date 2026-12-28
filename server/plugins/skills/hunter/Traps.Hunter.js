"use strict";

const { scaledTicks } = require("../SkillActions");
const SkillingTimer = require("../SkillingTimer");
const C = require("./Context.Hunter");
const { recipeItemFacts, recipeOutput, recipeGranted, giveRecipeBonus } = require("../SkillActions");
const Rumours = require("./Rumours.Hunter");
const { H, ANIM, level, requireLevel, hasTool, distance, nearby, active, available, roll, rewardItems,
  exchange, catchExchange, catchRefusal, drop, xp, chance, begin, finish, hide, removeObject, questComplete } = C;

// The trap timer the client draws over a laid trap (cache script add_overlaytimer_loc): coord, loc,
// shape, timer id, ticks, colour, 1. Yellow while it waits, green on a catch, red when it failed
// (rsprox captures 119, 1102, 1104, 1108, 1871, 4002).
const TIMER_SCRIPT = 5474;
const TIMER_ID = 4;
const TIMER_COLOURS = { idle: 16765184, caught: 2031427, failed: 16711696 };
// A caught or missed creature shows the trapping/failing loc this many ticks before the full or failed one, unless its
// trap data sets failingTicks for a miss.
const CLOSING_TICKS = 2;
// Reset lays the trap again three ticks after the dismantle (captures 1108, 1871, 4002).
const RESET_LAY_TICKS = 3;
// The skilling timer a laid trap sets (Wiki Tick_manipulation).
const TRAP_TIMER_TICKS = 4;
const DISMANTLE_SOUND = 2632;
// A full net trap's Check and Reset play the dismantle sound with the animation, 25 client cycles late;
// dismantling a set net trap plays it at once.
const NET_DISMANTLE_SOUND_DELAY = 25;
// Trap area sounds (setting up, trapping, full, dismantling a caught box) reach 5 tiles.
const TRAP_SOUND_RADIUS = 5;
const TRAP_LIFETIME_TICKS = 100;
// A bird reaches the snare, plays its landing 3 ticks later and is caught or missed a tick after that (rsprox captures,
// rev 230-243: 496 catches, 408 misses). It is seen on the snare the tick after it steps there, so both count one less.
const LANDING_ANIMATION_TICKS = 2;
const LANDED_TICKS = 3;
// Ticks between an idle trap's looks for prey, unless its trap data sets lureTicks (firstLureTicks: from standing to the first look).
const LURE_TICKS = 5;
// What a deadfall asks the log basket's logs for (LogBasket.StorageItems lets nothing else take them).
const BASKET_USE = "deadfall";
// Pitfalls are the map's 2x2 multiloc, driven by its own varbit (hunt_pitfall_state<n>): 0 Pit, 1 Spiked pit,
// 2 collapsing, 3 and 4 the full pit for either jump direction. Each state change clears the coord timer
// (script 6678) and a set or full pit draws add_overlaytimer_coord (5478): coord, timer id, ticks, colour, 1.
// A set pit lasts 300 ticks (rsprox captures 1108, 1757, 1858, 4046, 4051), a full one 140: the main-game larupia
// capture's timer is 141 and the pit collapses 140 ticks after filling (Leagues captures show 143 and 142).
const PIT_VALUES = { idle: 1, closing: 2, caught: 3 };
const PIT_TICKS = { idle: 300, caught: 140 };
const COORD_TIMER_SCRIPT = 5478;
const CLEAR_COORD_TIMER_SCRIPT = 6678;

function find(object) {
  for (const trap of H.traps) {
    if (trap.area === object.getPrivateArea() && trap.objects.some(o => o.getLocation().equals(object.getLocation()))) return trap;
  }
  return null;
}

function owned(player, object) {
  const trap = find(object);
  if (!trap) return null;
  if (trap.player !== player) { player.sendMessage("This isn't your trap."); return null; }
  if (!trap.objects.some(o => o.getId() === object.getId() && o.getLocation().equals(object.getLocation()))) return null;
  return trap;
}

function limit(player, kind) {
  if (kind === "rabbit") return Math.min(5, Math.max(2, 1 + Math.floor(level(player) / 20)));
  if (H.data.traps[kind].max) return H.data.traps[kind].max;
  // The 19 August 2026 Hunter update permits two traps from level 1.
  return Math.min(5, Math.max(2, 1 + Math.floor(level(player) / 20)))
    + (player.getWildernessLevel() > 0 ? 1 : 0);
}

const LOG_KINDS = ["LOGS", "OAK_LOGS", "WILLOW_LOGS", "TEAK_LOGS", "MAPLE_LOGS", "MAHOGANY_LOGS", "YEW_LOGS", "MAGIC_LOGS"];

function materials(def, player) {
  const I = H.core.ItemIdentifiers;
  if (def.inputs) return def.inputs;
  if (def.tree) return [[I.NET_TRAP, 1]];
  if (def.logs) return [[player ? LOG_KINDS.map(key => I[key]).find(id => player.getInventory().contains(id)) ?? I.LOGS : I.LOGS, 1]];
  return [[def.item, 1]];
}

/** The log a trap with `basketLogs` finds in a carried or worn log basket, or null ("storage:amount"). */
function basketLog(def, player) {
  if (!def.basketLogs) return null;
  return LOG_KINDS.map(key => H.core.ItemIdentifiers[key]).find(itemId => {
    const request = { player, itemId, amount: 0, use: BASKET_USE };
    H.api.emitCustomEvent("storage:amount", request);
    return request.amount > 0;
  }) ?? null;
}

/** Whether the player has the trap's materials; with `commit` they are used, the inventory's before the log basket's. */
function useMaterials(def, player, commit) {
  if (exchange(player, materials(def, player), [], commit)) return true;
  const itemId = basketLog(def, player);
  if (itemId === null || !commit) return itemId !== null;
  const request = { player, itemId, amount: 1, taken: 0, use: BASKET_USE };
  H.api.emitCustomEvent("storage:take", request);
  return request.taken === 1;
}

// The Wiki asks for partial completion of Eagles' Peak: Nickolaus teaches box traps at the camp. The quest
// answers "eagles-peak:box-traps" (unlocked once his lesson is over), so no stage number lives here.
// ponytail: no captured refusal; the message is ours.
function boxTrapsUnlocked(player) {
  const request = { player, unlocked: false };
  H.api.emitCustomEvent("eagles-peak:box-traps", request);
  return request.unlocked === true;
}

function groundTileOccupied(player, kind, location) {
  const area = player.getPrivateArea();
  if (H.core.RegionManager.blocked(location, area)) return true;
  if (kind === "box" || kind === "bird") {
    return H.core.ObjectManager.objectsAt(location).some(object => object.getPrivateArea() === area
      && !object.getOwner() && (object.getType() === 10 || object.getType() === 22));
  }
  return H.core.MapObjects.getType(location, 10, area) || H.core.MapObjects.getType(location, 22, area);
}

/** Whether the player rides a gorilla in the hunter area (quests/monkeymadnessii/Ride.MonkeyMadnessII). */
function ridesGorilla(player) {
  const request = { player, riding: false };
  H.api.emitCustomEvent("maniacal-monkey:riding", request);
  return request.riding;
}

function canLay(player, kind, location, base, ground) {
  const def = H.data.traps[kind];
  const pit = kind === "pit" && base ? H.data.creatures.find(c => c.trap === "pit"
    && H.core.CacheDefinitions.getObject(base.getId()).transforms?.includes(c.caught)) : null;
  if (!active(player) || !requireLevel(player, pit ? pit.level : def.level)) return false;
  if (def.knife && !hasTool(player, H.core.ItemIdentifiers.KNIFE)) { player.sendMessage(def.refusal ?? "You need a knife and logs to build this trap."); return false; }
  const traps = [...H.traps].filter(t => t.player === player);
  const count = def.max ? traps.filter(t => t.kind === kind).length : traps.filter(t => !H.data.traps[t.kind].max).length;
  const max = limit(player, kind);
  if (count >= max) { player.sendMessage(def.limitMessage ?? `You may set up only ${max === 1 ? "one trap" : `${max} traps`} at a time at your Hunter level.`); return false; }
  if (base ? !H.core.MapObjects.exists(base) || find(base) : groundTileOccupied(player, kind, location)) {
    player.sendMessage("You can't set up a trap here."); return false;
  }
  if (kind === "monkey" && (!hasTool(player, H.core.ItemIdentifiers.KRUK_MONKEY_GREEGREE) || !questComplete(player, "monkey_madness_ii"))) {
    player.sendMessage("You need Monkey Madness II and a Kruk monkey greegree to hunt here."); return false;
  }
  // Wiki (Maniacal monkey (Hunter)): "To set a trap, mount a stunted demonic gorilla". The refusal's words are ours.
  if (kind === "monkey" && !ridesGorilla(player)) {
    player.sendMessage("You need to be riding a stunted demonic gorilla to set this trap."); return false;
  }
  if (kind === "box" && !boxTrapsUnlocked(player)) {
    player.sendMessage("You need to learn how to use box traps from Nickolaus during Eagles' Peak."); return false;
  }
  // The trap the player laid (or clicked) must still be on the floor; another one on the same tile doesn't count.
  if (ground) return !ground.isPendingRemoval?.();
  if (!useMaterials(def, player, false)) { player.sendMessage(def.refusal ?? "You don't have the materials to set this trap."); return false; }
  return true;
}

function spawn(trap, id, location, type = 10, face = 0) {
  const object = new H.core.GameObject(id, location.clone(), type, face, trap.area);
  H.core.ObjectManager.register(object, true);
  trap.objects.push(object);
  return object;
}

/** Whether the trap is a map pit whose state the player's varbit draws (every Hunter pitfall). */
function varbitPit(trap) {
  return trap.kind === "pit" && !!trap.base && (pitVarbit(trap.base) ?? -1) !== -1;
}

function pitVarbit(base) {
  return H.core.CacheDefinitions.getObject(base.getId())?.transformVarbit;
}

function pitCoordinate(trap) {
  const at = trap.base.getLocation();
  return (at.getZ() << 28) | (at.getX() << 14) | at.getY();
}

/**
 * Moves a pit to a state: the map loc stays and the owner's varbit picks what it shows. `value` overrides the
 * state's varbit value (4, the full pit for the other jump direction). Only a set or full pit restarts its timer.
 */
function setPitState(trap, state, creature = null, value = PIT_VALUES[state]) {
  trap.objects.length = 0;
  trap.objects.push(trap.base);
  trap.state = state;
  trap.creature = creature;
  if (PIT_TICKS[state]) trap.expires = H.tick + PIT_TICKS[state];
  const sender = trap.player.getPacketSender();
  sender.sendVarbit(pitVarbit(trap.base), value);
  sender.sendClientScript(CLEAR_COORD_TIMER_SCRIPT, pitCoordinate(trap));
  const colour = TIMER_COLOURS[state];
  if (PIT_TICKS[state] && colour !== undefined) {
    sender.sendClientScript(COORD_TIMER_SCRIPT, pitCoordinate(trap), TIMER_ID, trap.expires - H.tick + 1, colour, 1);
  }
}

function setState(trap, state, creature = null, animatedId = null, ticks = TRAP_LIFETIME_TICKS) {
  if (varbitPit(trap)) { setPitState(trap, state, creature); return; }
  for (const object of trap.objects) removeObject(object);
  trap.objects.length = 0;
  trap.state = state;
  trap.creature = creature;
  trap.expires = H.tick + ticks;
  const def = H.data.traps[trap.kind];
  const id = animatedId ?? (state === "caught" ? creature.caught : state === "failed" ? def.fail : def.idle);
  const base = trap.base;
  if (def.tree && (state === "idle" || state === "failed")) {
    // A set net trap stands as the set tree and its net. Since the 7 October 2026 update a missed one stands as the reset
    // tree and net (Dismantle, Reset) two ticks after the failing loc (rsprox 241/911545, 242/911710, 242/912180), then
    // collapses after the Wiki's minute (no recording shows the collapse).
    spawn(trap, state === "idle" ? def.idleTree : def.failTree, base.getLocation(), base.getType(), base.getFace());
    spawn(trap, id, netTile(trap), base.getType(), base.getFace());
  } else if (def.tree) {
    // The closing and caught nets are one 1x2 loc over the tree and net tiles, placed on the south-west one.
    const tree = base.getLocation(), net = netTile(trap);
    const loc = new H.core.Location(Math.min(tree.getX(), net.getX()), Math.min(tree.getY(), net.getY()), tree.getZ());
    spawn(trap, id, loc, base.getType(), base.getFace());
  } else {
    spawn(trap, id, trap.location, base?.getType() ?? 10, base?.getFace() ?? def.face ?? 0);
  }
  sendTimer(trap);
}

/** A net trap's net tile: beside its young tree, on the side the tree faces. */
function netTile(trap) {
  const [dx, dy] = [[0, 1], [1, 0], [0, -1], [-1, 0]][trap.base.getFace() & 3];
  return trap.base.getLocation().clone().add(dx, dy);
}

/** Where the trap's own area sounds play and its items fall: a net trap's net tile, else the trap's loc. */
function trapTile(trap) {
  if (H.data.traps[trap.kind]?.tree && trap.base) return netTile(trap);
  return trap.objects.at(-1)?.getLocation() ?? trap.location;
}

function sendTimer(trap) {
  const colour = TIMER_COLOURS[trap.state];
  if (colour === undefined) return;
  const object = trap.objects.at(-1), at = object.getLocation();
  const coordinate = (at.getZ() << 28) | (at.getX() << 14) | at.getY();
  trap.player.getPacketSender().sendClientScript(TIMER_SCRIPT, coordinate, object.getId(), object.getType(), TIMER_ID,
    trap.expires - H.tick + 1, colour, 1);
}

function trapSound(trap, soundId, at = trapTile(trap)) {
  if (!soundId) return;
  H.core.Sounds.playAreaSound({ soundId, x: at.getX(), y: at.getY(), level: at.getZ(), radius: TRAP_SOUND_RADIUS, source: trap.player });
}

/**
 * Laying, from rsprox captures (box 4002, 1104, 1108; bird snare 70, 1102, 1788; nets 1108, 1115, 1858;
 * deadfall 1105, 1108, 1757): the animation, the set-up sound and the spam line come at once. A trap
 * from the inventory goes on the floor until the loc replaces it (box 2 ticks, bird snare 3); a tree
 * or boulder turns into its setting loc and the trap stands a tick later. With `lead`, the setting loc
 * goes up that many ticks before the animation, sound and line (a net trap's Reset).
 *
 * A `laysOnTimer` trap (the bird snare) goes by the skilling timer (local 1002659 ticks 339-354, 566-581, 1009-1016):
 * with the timer run out it stands 3 ticks later; with it running, or up this very tick, it stands when the timer is
 * up, with the line but no set-up animation or sound. Standing sets the timer to 4, so snares go down 4 ticks apart.
 */
function lay(player, kind, location, base = null, ground = null, layTicks = null, lead = 0) {
  if (!nearby(player, base ?? { getPrivateArea: () => player.getPrivateArea(), getLocation: () => location }, 2)
    || !canLay(player, kind, location, base, ground)) return;
  const def = H.data.traps[kind];
  let placed = ground, setting = null;
  const restore = () => {
    if (!setting) return;
    removeObject(setting); setting = null;
    H.core.ObjectManager.register(base, true);
  };
  const announce = () => {
    if (setting && def.settingAnimation) {
      for (const viewer of new Set([player, ...(H.core.World.getNearbyPlayersForUpdate?.(player) ?? [])])) {
        viewer.getPacketSender().sendObjectAnimation(setting, new H.core.Animation(def.settingAnimation));
      }
    }
    if (def.laySound && kind !== "pit" && !onTimer) {
      if (def.layAreaSound) trapSound({ player, objects: [], location: base?.getLocation() ?? location }, def.laySound);
      else player.getPacketSender().sendSound(def.laySound, 1, 0);
    }
    const message = def.layMessage ?? (def.item ? "You begin setting up the trap." : null);
    if (message) player.getPacketSender().sendTypedMessage(H.core.ChatType.SPAM, message);
  };
  const step = lead ? { ticks: lead, run: () => { player.performAnimation(new H.core.Animation(def.animation)); announce(); } } : null;
  // Wiki (Tick manipulation): laying a trap runs on the skilling timer, 4 ticks by default: it waits out a timer a
  // delay (herb tar) left, and sets it for the next action. Ours: the captured lay time is the floor.
  const ready = SkillingTimer.readyAt(player, H.tick);
  const timerLeft = Math.max(0, (ready ?? 0) - H.tick);
  const onTimer = !!def.laysOnTimer && ready !== undefined && ready >= H.tick;
  const wait = onTimer ? timerLeft : Math.max((layTicks ?? def.layTicks ?? 3) + lead, timerLeft);
  if (!begin(player, wait, lead || onTimer ? null : def.animation, () => {
    restore();
    if (!canLay(player, kind, location, base, placed)) return;
    if (placed) {
      H.core.ItemOnGroundManager.deregister(placed);
      if (placed.getItem().getAmount() > 1) drop(player, [[placed.getItem().getId(), placed.getItem().getAmount() - 1]], location);
    } else if (!(def.keepLogChance && Math.random() < def.keepLogChance) && !useMaterials(def, player, true)) return;
    const trap = { player, kind, location: location.clone(), area: player.getPrivateArea(), base, objects: [],
      state: "idle", expires: H.tick + TRAP_LIFETIME_TICKS, next: H.tick + scaledTicks(H.api, "Hunter", def.firstLureTicks ?? def.lureTicks ?? LURE_TICKS), npc: null, bait: null, smoked: false, rewards: null };
    if (!["rabbit","pit"].includes(kind) && !def.noSmoke && player.getInventory().contains(H.core.ItemIdentifiers.ANTI_ODOUR_SALT)
      && exchange(player, [[H.core.ItemIdentifiers.ANTI_ODOUR_SALT, 1]], [])) trap.smoked = true;
    H.traps.add(trap);
    if (base && !varbitPit(trap)) H.core.ObjectManager.deregister(base, true);
    const duration = { player, kind, ticks: TRAP_LIFETIME_TICKS };
    H.api.emitCustomEvent("hunter:trap-duration", duration);
    const ticks = Number.isSafeInteger(duration.ticks) && duration.ticks > 0 ? duration.ticks : TRAP_LIFETIME_TICKS;
    setState(trap, "idle", null, null, ticks);
    if (def.laysOnTimer) SkillingTimer.roll(player, H.tick + TRAP_TIMER_TICKS, H.tick);
    if (def.item) player.performAnimation(new H.core.Animation(def.animation));
    if (kind === "pit") player.getPacketSender().sendSound(def.laySound, 1, 0);
    if (!base) {
      const queue = player.getMovementQueue();
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        if (queue.canWalk(dx, dy)) { queue.walkStep(dx, dy); break; }
      }
    }
  }, restore, { reset: !def.keepsAnimation, step })) return;
  SkillingTimer.roll(player, def.laysOnTimer ? H.tick + wait : Math.max(H.tick + TRAP_TIMER_TICKS, timerLeft + H.tick), H.tick);
  if (!placed && def.item && exchange(player, [[def.item, 1]], [])) {
    placed = H.core.ItemOnGroundManager.registerLocation(player, new H.core.Item(def.item, 1), location.clone());
  }
  if (base && def.setting) {
    H.core.ObjectManager.deregister(base, true);
    setting = new H.core.GameObject(def.setting, base.getLocation().clone(), base.getType(), base.getFace(), base.getPrivateArea());
    H.core.ObjectManager.register(setting, true);
  }
  if (!lead) announce();
  // In combat it is left to processActions, which cancels it like any other set-up.
  if (onTimer && wait === 0 && !player.getCombat().getTarget() && !player.getCombat().getAttacker()) finish(player);
}

function releasePrey(trap) {
  if (trap.npc && H.reserved.get(trap.npc) === trap) {
    H.reserved.delete(trap.npc);
    trap.npc.getMovementQueue().reset();
    if (trap.landing) trap.npc.getMovementQueue().setBlockMovement(trap.landing.blocked);
  }
  trap.npc = null;
  trap.landing = null;
}

function remove(trap) {
  releasePrey(trap);
  H.traps.delete(trap);
  if (varbitPit(trap)) {
    trap.objects.length = 0;
    const sender = trap.player.getPacketSender();
    sender.sendVarbit(pitVarbit(trap.base), 0);
    sender.sendClientScript(CLEAR_COORD_TIMER_SCRIPT, pitCoordinate(trap));
    return;
  }
  for (const object of trap.objects) removeObject(object);
  trap.objects.length = 0;
  if (trap.base) H.core.ObjectManager.register(trap.base, true);
}

function returnedItems(trap) {
  const def = H.data.traps[trap.kind];
  const items = def.logs || def.inputs ? [] : materials(def);
  if (trap.state === "caught" && trap.kind === "magic") return [];
  if (trap.bait && trap.state !== "caught") items.push([trap.bait.id, trap.bait.amount]);
  return items;
}

/**
 * Check, Dismantle and Reset, from rsprox captures (box 119, 120, 1108, 4051; bird snare 1102, 1788;
 * nets 1108, 1128, 1858; deadfall 1105, 1757; pitfalls 1108, 1757): the trap's own dismantle animation,
 * then two ticks later the dismantle sound, "You dismantle the trap." and the named catch, all spam.
 * Pitfalls send the dismantle line at once and the catch a tick later. Reset lays it again after that.
 */
function collect(event, reset = false, check = true) {
  const { player, object } = event;
  if (!find(object)) return false;
  const trap = owned(player, object);
  if (!trap || !nearby(player, object)) return true;
  // A pitfall's trap-trick creature (Pitfalls.trickOpen) still crossing counts as closing.
  if (["luring", "closing"].includes(trap.state) || trap.trick) { player.sendMessage("Wait until the creature has finished investigating your trap."); return true; }
  if (check && trap.state !== "caught") return true;
  const rewards = trap.state === "caught" ? (trap.rewards ??= rewardsFor(player, trap)) : [];
  const outputs = rewards.map(([originalId, amount]) => {
    const key = trapRecipe(trap.creature, originalId) ? gatheringKey(trap.creature, originalId) : null;
    const itemId = key ? recipeOutput(H.api, player, key, originalId, amount) : originalId;
    return { key, originalId, itemId, amount };
  });
  const items = returnedItems(trap).concat(outputs.map(({ itemId, amount }) => [itemId, amount]));
  if (!catchExchange(player, [], items, false)) { catchRefusal(player, [], items); return true; }
  const def = H.data.traps[trap.kind];
  // Content's lines for the catch (`hunter:rewards` `lines`), sent once, when it is collected: never on a refused Check.
  const rewardLines = () => {
    for (const line of trap.rewardLines ?? []) player.getPacketSender().sendTypedMessage(H.core.ChatType.SPAM, line);
    trap.rewardLines = null;
  };
  if (!begin(player, def.dismantleTicks ?? 2, def.dismantle ?? ANIM.TAKE, () => {
    if (!H.traps.has(trap) || !owned(player, object) || !catchExchange(player, [], items)) return;
    if (trap.state === "caught") {
      recoverBait(player, trap);
      for (const { key, originalId, itemId, amount } of outputs) {
        if (!key) continue;
        recipeGranted(H.api, player, key, originalId, itemId, amount);
        if (itemId === originalId) giveRecipeBonus(H.api, player, key, itemId, amount);
      }
    }
    const { kind, location, base } = trap;
    const caught = trap.state === "caught";
    // A pitfall holding a second, trap-trick catch stays full for it (Wiki, Pitfall: dismantle each in turn).
    const next = caught ? trap.extra : null;
    if (next) trap.extra = null; else remove(trap);
    if (caught && def.caughtDismantleAreaSound) trapSound(trap, def.dismantleSound ?? DISMANTLE_SOUND);
    else if (!def.dismantleSoundFirst) player.getPacketSender().sendSound(def.dismantleSound ?? DISMANTLE_SOUND, 1, 0);
    const success = () => xp(player, trap.xp ?? trap.creature.xp, trap.kind, trap.creature.npc,
      { catches: trap.catches ?? 1, partRolled: def.partBeforeLines === true });
    if (caught && def.partBeforeLines) Rumours.rollPart({ player, method: trap.kind, npcId: trap.creature.npc });
    if (caught && def.successBeforeLines) success();
    if (caught && def.dismantleTicks !== 1) rewardLines();
    for (const line of dismantleLines(trap).slice(def.dismantleTicks === 1 ? 1 : 0)) {
      player.getPacketSender().sendTypedMessage(H.core.ChatType.SPAM, line);
    }
    // After the lines for most traps: live's diary message for a first catch follows them (local 1002659 tick 600).
    if (caught && !def.successBeforeLines) success();
    if (next) {
      Object.assign(trap, { creature: next, rewards: null, rewardLines: null, xp: undefined, catches: undefined });
      return;
    }
    if (reset) begin(player, def.resetDelay ?? RESET_LAY_TICKS, null,
      () => lay(player, kind, location, base, null, def.resetLayTicks ?? null, def.resetSettingLead ?? 0), undefined, { reset: !def.keepsAnimation });
  }, undefined, { reset: !def.keepsAnimation })) return true;
  if (def.dismantleSoundFirst) player.getPacketSender().sendSound(DISMANTLE_SOUND, 1, trap.state === "caught" ? NET_DISMANTLE_SOUND_DELAY : 0);
  if (def.dismantleTicks === 1) {
    if (trap.state === "caught") rewardLines();
    player.getPacketSender().sendTypedMessage(H.core.ChatType.SPAM, "You dismantle the trap.");
  }
  return true;
}

/** "You dismantle the trap." and, for a catch, the creature it held. */
function dismantleLines(trap) {
  if (trap.state !== "caught") return ["You dismantle the trap."];
  // Wiki (Monkey tail): the 1 in 5,000 undamaged tail has its own line.
  if (trap.rewards?.some(([id]) => id === H.core.ItemIdentifiers.MONKEY_TAIL)) {
    return ["You dismantle the trap.", "You've caught a monkey's tail. Other than the missing monkey, it's in perfect condition!"];
  }
  const custom = H.data.catchLines[trap.creature.npc];
  if (custom) return custom;
  const name = String(trap.creature.name ?? H.core.CacheDefinitions.getNpc(trap.creature.npc)?.name ?? "creature").toLowerCase();
  const article = /^[aeiou]/.test(name) ? "an" : "a";
  return ["You dismantle the trap.", `You've caught ${article} ${name}${H.data.traps[trap.kind].caughtSuffix ?? "."}`];
}

function check(event) { return collect(event, false, true); }
function dismantle(event) { return collect(event, false, false); }
function reset(event) { return collect(event, true, false); }

function recoverBait(player, trap) {
  const itemId = trap.usedBaitId;
  if (itemId == null) return;
  const bait = { player, kind: trap.kind, itemId, recover: false };
  H.api.emitCustomEvent("hunter:recover-bait", bait);
  if (bait.recover && exchange(player, [], [[itemId, 1]])) {
    player.getPacketSender().sendTypedMessage(H.core.ChatType.SPAM, "You recover one piece of bait.");
  }
}

/**
 * Investigate: one line for the bait, then one for the scent (rsprox captures: box trap rev 227/237
 * on Leagues V/VI worlds, local 1000275/1000405; net trap rev 227 Leagues V, local 1000412 ticks
 * 3114/3702; deadfall rev 242 normal world, local 1002597 tick 602, local 1002600 tick 26). Only
 * unbaited, unsmoked traps were investigated in them, and the unsmoked line differs: a deadfall says
 * its scent lingers, box and net traps say they haven't been smoked. Read here as a per-trap split;
 * it could instead be a Leagues or revision difference.
 */
const INVESTIGATE_LINES = {
  unbaited: "This trap has been set without any bait.",
  // Ours: no recording or Wiki page has the line for a baited or a smoked trap.
  baited: "This trap has been baited.",
  smoked: "This trap has been smoked.",
  unsmoked: "This trap hasn't been smoked.",
  lingers: "Your scent lingers around this trap.",
};

function investigateLines(trap) {
  const L = INVESTIGATE_LINES;
  const scent = trap.smoked ? L.smoked : trap.kind === "deadfall" ? L.lingers : L.unsmoked;
  // A monkey trap is set with its banana.
  return [trap.bait || trap.kind === "monkey" ? L.baited : L.unbaited, scent];
}

function investigate({ player, object }) {
  if (!find(object)) return false;
  const trap = owned(player, object);
  if (trap) for (const line of investigateLines(trap)) player.sendMessage(line);
  return true;
}

function activate({ player, itemId }) {
  const kind = Object.keys(H.data.traps).find(key => H.data.traps[key].item === itemId);
  if (!kind) return false;
  lay(player, kind, player.getLocation());
  return true;
}

/**
 * A trap lying on the ground is laid as it is taken: whoever may not take it may not lay it either. Ours for traps;
 * live answers an Ironman so for another player's logs, on Take, Light and a tinderbox alike (recording 1613).
 */
function groundActivate({ player, groundItem, groundItemId }) {
  const kind = Object.keys(H.data.traps).find(key => H.data.traps[key].item === groundItemId);
  if (!kind) return false;
  const permission = { player, groundItem, allow: true };
  H.api.emitCustomEvent("ground-item:can-store", permission);
  if (!permission.allow) return true;
  lay(player, kind, groundItem.getPosition(), null, groundItem);
  return true;
}

function build({ player, object, objectId }) {
  const O = H.core.ObjectIdentifiers;
  const kind = Object.keys(H.data.traps).find(key => H.data.traps[key].tree === objectId)
    ?? ([O.BOULDER_14, O.BOULDER_15].includes(objectId) ? "deadfall" : objectId === O.LARGE_BOULDER ? "monkey" : null);
  if (!kind) return false;
  lay(player, kind, object.getLocation(), object);
  return true;
}

function useNet(event) {
  if (event.itemId !== H.core.ItemIdentifiers.NET_TRAP
    || !Object.values(H.data.traps).some(def => def.tree === event.objectId)) return;
  event.handled = true;
  build(event);
}

/** Hunter level to make a net trap from a rope and a small fishing net (Wiki: Net trap (item), 29). */
const NET_TRAP_LEVEL = 29;

function combineNet(event) {
  const I = H.core.ItemIdentifiers;
  const pair = [event.usedItemId, event.usedWithItemId];
  if (!pair.includes(I.ROPE) || !pair.includes(I.SMALL_FISHING_NET)) return;
  event.handled = true;
  const { player } = event;
  if (H.core.WorldDefinition.isMembersWorld() === false) {
    // FreeToPlay's existing members-item refusal (chat type4); the two inputs themselves are F2P.
    player.getPacketSender().sendTypedMessage(4, "To use this item please login to a members' server.");
    return;
  }
  if (!active(player) || player.busy() || H.actions.has(player) || !requireLevel(player, NET_TRAP_LEVEL)) return;
  if (!exchange(player, [[I.ROPE, 1], [I.SMALL_FISHING_NET, 1]], [[I.NET_TRAP, 1]])) {
    player.sendMessage("You need a rope and a small fishing net, and room for the net trap.");
  }
}

function bait(event) {
  const { player, object, itemId } = event;
  if (!find(object)) return;
  event.handled = true;
  const trap = owned(player, object);
  if (!trap || trap.state !== "idle" || !nearby(player, object)) return;
  const I = H.core.ItemIdentifiers;
  const def = H.data.traps[trap.kind];
  if ([I.LIT_TORCH, I.BRUMA_TORCH].includes(itemId)) {
    // TSPS wording: no recording shows the refusal on a tecu salamander's trap.
    if (def.noSmoke) { player.sendMessage("Nothing interesting happens."); return; }
    trap.smoked = true;
    player.performAnimation(new H.core.Animation(ANIM.SMALL));
    player.sendMessage("You mask your scent with smoke.");
    return;
  }
  if (itemId === I.UNLIT_TORCH) { player.sendMessage("You must light the torch first."); return; }
  // Wiki preferred bait per creature: deadfall kebbits/pyre fox, box chinchompas.
  const N = H.core.NpcIdentifiers;
  const deadfallBaits = { [N.WILD_KEBBIT]: I.RAW_BEEF,
    [N.BARB_TAILED_KEBBIT]: I.RAW_RAINBOW_FISH,
    [N.PRICKLY_KEBBIT]: I.BARLEY,
    [N.SABRE_TOOTHED_KEBBIT]: I.RAW_BEEF,
    [N.PYRE_FOX]: I.JERBOA_TAIL };
  const boxBaits = { [N.CHINCHOMPA]: I.SPICY_TOMATO,
    [N.CARNIVOROUS_CHINCHOMPA]: I.SPICY_MINCED_MEAT,
    [N.BLACK_CHINCHOMPA]: I.SPICY_MINCED_MEAT };
  const baits = { ...deadfallBaits, ...boxBaits };
  const accepted = def.noBait ? false : def.bait ? itemId === def.bait
    : trap.kind === "magic" ? [I.RED_BEAD, I.YELLOW_BEAD, I.BLACK_BEAD, I.WHITE_BEAD].includes(itemId)
    : Object.values(trap.kind === "deadfall" ? deadfallBaits : trap.kind === "box" ? boxBaits : {}).includes(itemId);
  if (!accepted) { player.sendMessage("That isn't suitable bait for this trap."); return; }
  if (trap.bait) { player.sendMessage("This trap is already baited."); return; }
  const amount = def.bait ? 5 : 1;
  if (!exchange(player, [[itemId, amount]], [])) { player.sendMessage(`You need ${amount} of that bait.`); return; }
  trap.bait = { id: itemId, amount, baits };
  player.performAnimation(new H.core.Animation(ANIM.SMALL));
  // rsprox captures (pyre-fur-and-smallpouch-1, rev 242): "You lay the jerboa tail beneath the deadfall
  // as bait."; the other deadfall baits take the same line. Other traps keep this server's wording.
  if (trap.kind === "deadfall") player.sendMessage(`You lay the ${H.core.CacheDefinitions.getItem(itemId).name.toLowerCase()} beneath the deadfall as bait.`);
  else player.sendMessage("You bait the trap.");
}

function eligible(trap, npc, creature) {
  if (!creature || creature.trap !== trap.kind || !available(npc) || npc.getPrivateArea() !== trap.area || level(trap.player) < creature.level) return false;
  if (trap.kind === "box" && !boxTrapsUnlocked(trap.player)) return false;
  if (trap.player.getLocation().equals(trap.location)) return false;
  if (trap.base && trap.kind === "pit" && !H.core.CacheDefinitions.getObject(trap.base.getId()).transforms?.includes(creature.caught)) return false;
  if (npc.getCombat().getTarget() || npc.getCombat().getAttacker()) return false;
  return distance(npc.getLocation(), trap.location) <= (H.data.traps[trap.kind].lureRange ?? 3);
}

/**
 * The creature an NPC is for the trap's owner: its own id, else the form a multinpc takes for them (Bea's farm's
 * buzzards are 16878/16880 to everyone and Honey Buzzards only to a player far enough into The Birds and the Wasps).
 */
function creatureFor(npc, player) {
  const own = H.data.creatures.find(c => c.npc === npc.getId());
  if (own || typeof npc.getContentId !== "function") return own;
  const shown = npc.getContentId(player);
  return shown === npc.getId() ? undefined : H.data.creatures.find(c => c.npc === shown);
}

/**
 * A catch shows the creature's trapping loc and a miss the failing loc, with the trap's catch sound,
 * then the full or failed trap two ticks later (rsprox captures: box 1104, 1108, 1871, 4051; bird
 * snare 1102; nets 1108, 1858; deadfall 1105). Live sends no message for either.
 */
function attempt(trap) {
  const { npc } = trap;
  const creature = creatureFor(npc, trap.player);
  if (!creature) { releasePrey(trap); setState(trap, "idle"); return; }
  const bonus = trap.bait && (trap.kind === "magic" || H.data.traps[trap.kind].bait || trap.bait.baits?.[creature.npc] === trap.bait.id) ? 3 / 256 : 0;
  const success = chance(trap.player, creature, bonus + (trap.smoked ? 2 / 256 : 0));
  releasePrey(trap);
  const closing = closingLoc(trap, creature, success);
  if (closing) {
    const def = H.data.traps[trap.kind];
    trap.closing = { due: H.tick + (success ? CLOSING_TICKS : def.failingTicks ?? CLOSING_TICKS), success, creature };
    // A miss on a net trap also plays the trapping sound on the failing loc's tile when that isn't the net's.
    setState(trap, "closing", null, closing);
    const at = trap.objects.at(-1).getLocation();
    if (!success && def.tree && !at.equals(trapTile(trap))) trapSound(trap, def.trappingSound, at);
    if (success) trapSound(trap, def.catchSound);
    trapSound(trap, def.trappingSound);
  } else setState(trap, success ? "caught" : "failed", success ? creature : null);
  if (success) {
    hide(npc, H.data.traps[trap.kind].respawnTicks);
    trap.usedBaitId = trap.bait?.id;
    trap.bait = null;
  }
}

/** The loc a trap shows while it closes: the cache's trapping/catching loc of the catch, or the trap's failing loc. */
function closingLoc(trap, creature, success) {
  const def = H.data.traps[trap.kind];
  if (!success) return def.failing ?? null;
  const full = H.core.CacheDefinitions.getLocNames().get(creature.caught) ?? "";
  const stage = full.replace(/_full_/, full.startsWith("hunting_sapling_") ? "_catching_" : "_trapping_");
  if (stage === full) return null;
  return H.core.CacheDefinitions.getLocId(trap.kind === "box" ? `${stage}_${heading(trap)}` : stage) ?? null;
}

/**
 * The closing loc's suffix: the side opposite the one the creature was lured from, as the loc stands at rotation 2
 * (rsprox captures, rev 230-243: 1,299 catches, `_s` from the north, `_w` from the east; 18 others).
 */
function heading(trap) {
  const from = trap.luredFrom ?? trap.location;
  const dx = from.getX() - trap.location.getX(), dy = from.getY() - trap.location.getY();
  return Math.abs(dy) >= Math.abs(dx) ? (dy > 0 ? "s" : "n") : (dx > 0 ? "w" : "e");
}

/** Whether the lured creature has reached the trap: beside a tree's net or a boulder, on any other trap's own tile. */
function atTrap(trap, npc) {
  // The monkey's boulder is 2x2 and solid.
  if (trap.kind === "monkey") return C.footprintDistance(npc.getLocation(), trap.objects[0]) <= 1;
  return distance(npc.getLocation(), trap.location) <= (H.data.traps[trap.kind].tree || trap.kind === "deadfall" ? 1 : 0);
}

function process() {
  for (const trap of H.traps) {
    if (trap.area !== trap.player.getPrivateArea()) {
      // The owner changed instance: recover reusable tools rather than leave them in an
      // inaccessible area.
      for (const item of returnedItems(trap)) if (!exchange(trap.player, [], [item])) drop(trap.player, [item], trap.player.getLocation());
      remove(trap);
      continue;
    }
    if (H.tick >= trap.expires) {
      drop(trap.player, returnedItems(trap), H.data.traps[trap.kind].tree ? netTile(trap) : trap.location, trap.area);
      remove(trap);
      const [message, type] = H.data.traps[trap.kind].collapse ?? ["Your trap has collapsed.", H.core.ChatType.GAME];
      trap.player.getPacketSender().sendTypedMessage(type, message);
      continue;
    }
    if (trap.state === "closing") {
      // A pitfall's collapse is timed by Pitfalls, with the creature's fall.
      if (trap.closing && H.tick >= trap.closing.due) {
        const { success, creature } = trap.closing;
        trap.closing = null;
        if (!success && H.data.traps[trap.kind].freeOnMiss) {
          // Ours: the bait is left where the trap was, as when a trap collapses.
          drop(trap.player, returnedItems(trap), trap.location, trap.area);
          remove(trap);
          continue;
        }
        setState(trap, success ? "caught" : "failed", success ? creature : null);
        if (success) trapSound(trap, H.data.traps[trap.kind].fullSound);
      }
    } else if (trap.state === "luring") {
      const npc = trap.npc;
      if (!npc?.isRegistered() || !npc.isVisible() || npc.getHitpoints() <= 0 || (!trap.landing && H.tick - trap.luredAt >= 12)) {
        releasePrey(trap); setState(trap, "idle");
      } else if (trap.landing) {
        if (H.tick - trap.landing.at === LANDING_ANIMATION_TICKS) npc.performAnimation(new H.core.Animation(H.data.traps[trap.kind].landing));
        else if (H.tick - trap.landing.at >= LANDED_TICKS) attempt(trap);
      } else if (H.data.traps[trap.kind].landing && distance(npc.getLocation(), trap.location) === 0) {
        const queue = npc.getMovementQueue();
        trap.landing = { at: H.tick, blocked: queue.isMovementBlocked() };
        queue.reset();
        queue.setBlockMovement(true);
      } else if (atTrap(trap, npc)) attempt(trap);
    } else if (trap.state === "idle" && !["pit", "rabbit"].includes(trap.kind) && H.tick >= trap.next) {
      trap.next = H.tick + lureInterval(trap);
      for (const npc of H.core.World.getNearbyNpcsForUpdate(trap.objects[0])) {
        const creature = creatureFor(npc, trap.player);
        if (!eligible(trap, npc, creature)) continue;
        H.reserved.set(npc, trap);
        trap.npc = npc;
        trap.state = "luring";
        trap.luredAt = H.tick;
        trap.luredFrom = npc.getLocation().clone();
        H.core.PathFinder.calculateWalkRoute(npc, trap.location.getX(), trap.location.getY());
        break;
      }
    }
  }
}

function gatheringKey(creature, itemId) {
  return `hunter:trap:${creature.npc}:${itemId}`;
}

function trapRecipe(creature, itemId) {
  return creature.loot.find(([id, min, max]) => id === itemId && (max == null || min === max))?.[1];
}

function collectGatheringRecipes({ recipes }) {
  for (const creature of H.data?.creatures ?? []) {
    for (const [itemId] of creature.loot) {
      const amount = trapRecipe(creature, itemId);
      const trap = H.data.traps[creature.trap];
      if (!amount || !trap) continue;
      const facts = recipeItemFacts(H.api, itemId);
      if (!facts) continue;
      recipes.push({
        ...facts, key: gatheringKey(creature, itemId), itemId, level: Math.max(creature.level, trap.level),
        skill: "hunter", source: "trap", label: creature.trap, members: true, amount, category: "gathering",
      });
    }
  }
}

/** The catch's loot and XP, as content may change them ("hunter:rewards", a league relic's doubled box traps). */
function rewardsFor(player, trap) {
  const request = { player, kind: trap.kind, npcId: trap.creature.npc, rewards: catchRewards(trap), xp: trap.creature.xp, catches: 1, lines: [] };
  H.api.emitCustomEvent("hunter:rewards", request);
  trap.xp = request.xp;
  // `lines`: chat lines content adds for the catch (Woodsman's seed and banked lines), sent when it is collected, before "You dismantle the trap.".
  trap.rewardLines = request.lines;
  // `catches`: how many creatures the catch counts as (a league relic's doubled box traps; rsprox 120: the task count rises by 2).
  trap.catches = request.catches;
  return request.rewards;
}

/** Ticks between an idle trap's looks for prey, as content may shorten them ("hunter:lure-interval"). */
function lureInterval(trap) {
  const request = { player: trap.player, kind: trap.kind, ticks: H.data.traps[trap.kind].lureTicks ?? LURE_TICKS };
  H.api.emitCustomEvent("hunter:lure-interval", request);
  return scaledTicks(H.api, "Hunter", request.ticks | 0);
}

/** The adult tecu salamander's row on a league's Boosted drops page, and its 1-in-n. */
const TECU_SOURCE = "Hunting";
const TECU_CHANCE = 1000;

function catchRewards(trap) {
  const I = H.core.ItemIdentifiers, N = H.core.NpcIdentifiers;
  const items = rewardItems(trap.creature.loot);
  // A tecu salamander is 1 in 1,000 (a league's boosted drops: "drops:chance", source "Hunting").
  if (trap.kind === "tecu" && roll(1, TECU_CHANCE) <= C.dropMultiplier(trap.player, TECU_SOURCE, I.TECU_SALAMANDER)) items[0][0] = I.TECU_SALAMANDER;
  if (trap.kind === "monkey" && roll(1, 5000) === 1) items[0][0] = I.MONKEY_TAIL;
  const furs = { [N.SPINED_LARUPIA]: [I.LARUPIA_FUR, I.TATTY_LARUPIA_FUR, I.RAW_LARUPIA],
    [N.HORNED_GRAAHK]: [I.GRAAHK_FUR, I.TATTY_GRAAHK_FUR, I.RAW_GRAAHK],
    [N.SABRE_TOOTHED_KYATT]: [I.KYATT_FUR, I.TATTY_KYATT_FUR, I.RAW_KYATT] };
  const fur = furs[trap.creature.npc];
  if (fur) {
    // ponytail: no published tatty-fur curve; a linear 0-255 level roll is an estimate.
    if (Math.random() >= C.probability(0, 255, level(trap.player))) items.find(item => item[0] === fur[0])[0] = fur[1];
    items.push([fur[2], 1]);
  }
  return items;
}

function cleanup({ player }) {
  for (const trap of H.traps) {
    if (trap.player !== player) continue;
    drop(player, returnedItems(trap), trap.location, trap.area);
    remove(trap);
  }
}

module.exports = { NET_TRAP_LEVEL, activate, groundActivate, build, useNet, combineNet, check, dismantle, reset, investigate, bait, process, cleanup,
  find, owned, limit, materials, remove, lay, setState, setPitState, returnedItems, catchRewards, collectGatheringRecipes, creatureFor, dismantleLines };
