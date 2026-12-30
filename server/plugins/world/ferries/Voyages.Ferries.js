/**
 * The ways an NPC ferry travels, as rsprox recordings show them (tick 0 is the click, or
 * the player's arrival beside the NPC):
 *
 * - ship_journey (Monks of Entrana 239/4283, Void Knight squires 237/4012): the player alone on
 *   the ship at sea (an instance of the 3064,3208 chunk), interface 299 with script 1131's route,
 *   song 147 and jingle 172, the side tabs closed; the deck N ticks later with a message box.
 *   (PiratesTreasure.Quest.js's Karamja boats left it for the fade style in rev 227+ captures.)
 * - longship (Jarvald 229/2714, the Sailor 229/2703, Mord and Maria Gunnars 231/3027, 229/2722):
 *   the same ship at sea under misc_shipjourney (224), its model playing the route's animation;
 *   song 147 and jingle 171 on the Waterbirth and Miscellania ships only; no message box.
 * - galleon (Captain Bentley to Lunar Isle, 229/2710): quest_lunar_galleon (431) with its sail
 *   animation and jingle 171 while the player waits on deck, then Lunar Isle 11 ticks later.
 * - deck (Barnaby and Kourend, including Rimmington, rsprox.com 93016b8ba75f4a3390e0351f3ffc9e04 t2010-16): busy from
 *   +1 until fade-in. Fade-in varies (+4 here, +5 in ba7ba008e2e84947a5ee401cb30b2ea4 t5316-23),
 *   so keep fade-in at +4. Close at +6 for trips to Rimmington and +7 for the six Barnaby and Kourend directions.
 * - fade (Veos's ship 224/1434, Lokar and Bentley's return 231/3024, Torfinn 238/4136, the
 *   barge's Quick-Travel 239/4263, Andras's Slepe boat 231/372, the Morytania boats 231/392):
 *   fade_overlay out, the move a few ticks later (facing the route's `face` tile, if it has one),
 *   back in. A route may add song 147 with its own `jingle`, an empty `messageBox` held until the
 *   fade back in, and its `message` on any tick of the trip. A `box` is a message box with its text
 *   and no continue from the click: it gains its continue on tick `box.continue` (Kathy Corkat's
 *   boat, from a video) or closes on tick `box.close` (Sandicrahb's, rsprox 231/3028).
 *   `cycles` is how long the two fades take when they aren't 50 (the Aranei scouts: 30 out, 15 in, a recording of revision 243).
 * - rowing (Jeb, 224/1434; Holgart in Sea Slug, 20261110T112750): fade out, then seaslug_boat_travel
 *   (461) over the platform with the route's layer, jingle 172 and the minimap off; six ticks later
 *   (the route's `arriveTick` from the click, when its leg is longer) the message box and fade in.
 *   A route with `song` plays it first (Sea Slug's legs send song 147, silence, before the jingle).
 *
 * The player is held still for the trip; a logout or a server shutdown lands them. A death ends the trip
 * instead (each trip's `abandon`): what it closed or changed comes back, nobody lands, and the respawn
 * decides where they are.
 */
const { sceneLayers } = require("../AtmosphereOverlay");
const { taken } = require("../Landing");
const Common = require("./Common.Ferries");

const TOPLEVEL = 161;
const MAIN_MODAL_OPEN = 2524;
const OVERLAY_ATMOSPHERE_UID = (TOPLEVEL << 16) | 1;
const FADE_OVERLAY = 174;
const FADE_SCRIPT = 948;
const FADE_CYCLES = 50;
const SHIP_AT_SEA_CHUNK = { sourceChunkX: 3064 >> 3, sourceChunkY: 3208 >> 3, sourcePlane: 1, rotation: 0 };
/** Live opens ship_journey on its own brown (0x2a1e06) filling the screen (rev241/242 captures, toplevel_mainmodal_open). */
const SHIP_JOURNEY = { interface: 299, script: 1131, jingle: 172, open: [0x2a1e06, 0] };
/** No background: live sends it before the next modal; we clear it on landing, as our other modals don't. */
const NO_MODAL_BACKGROUND = [-1, -1];
const LONGSHIP = { interface: "misc_shipjourney", model: "misc_shipjourney:misc_shipmodel", open: [4404769, 0], jingle: 171 };
const GALLEON = { interface: "quest_lunar_galleon", model: "quest_lunar_galleon:lunar_galleon", open: [2631714, 0], jingle: 171 };
const ROWING = { interface: "seaslug_boat_travel", open: [3750175, 42], jingle: 172, travel: 2, arrive: 8, closeOverlay: 10 };
const LARRY_DEPART_SOUND = 717;
const LARRY_ROW_SOUND = 2841;
const LARRY_WEISS_SONG = 203;
const SEA_SONG = 147;
const SEA_JINGLE = 171;
const MINIMAP_STATE_VARBIT = "minimap_state";
const MINIMAP_OFF = 2;
const BUSY_VARBIT = "busy";
/** Side tabs the ship at sea closes (combat to magic, logout to music), with the group each gets back. */
const SHIP_TABS = [[77, 320], [78, 629], [79, 149], [80, 387], [86, 182], [87, 116], [88, 216], [89, 239]];
const COMBAT_TAB = 76;
const PRAYER_TAB = 81;
const MAGIC_TAB = 82;

let ShipAtSea = null;

/** The ship at sea: one chunk, the player alone on it until the ship arrives. */
function shipClass() {
  if (ShipAtSea) return ShipAtSea;
  const { TemplatedInstanceArea, TaskManager } = Common.core;
  ShipAtSea = class extends TemplatedInstanceArea {
    constructor(player, land) {
      super(1, 1);
      this.owner = player;
      this.land = land;
      this.setChunk(0, 0, 0, SHIP_AT_SEA_CHUNK);
    }

    canTeleport() { return false; }

    canAttack() { return false; }

    postLeave(mobile, logout) {
      if (mobile === this.owner) {
        TaskManager.cancelTasks(this);
        if (Common.travelling(mobile)) this.land(logout);
      }
      super.postLeave(mobile, logout);
    }
  };
  return ShipAtSea;
}

function sender(player) {
  return player.getPacketSender();
}

function setMinimap(player, off) {
  const id = Common.core.CacheDefinitions.getVarbitId(MINIMAP_STATE_VARBIT);
  if (id != null) sender(player).sendVarbit(id, off ? MINIMAP_OFF : 0);
}

function setBusy(player, busy) {
  const id = Common.core.CacheDefinitions.getVarbitId(BUSY_VARBIT);
  if (id != null) sender(player).sendVarbit(id, busy ? 1 : 0);
}

function fade(player, out, cycles = FADE_CYCLES) {
  const args = out ? [0, 255, 0, 0, cycles] : [0, 0, 0, 255, cycles];
  return sender(player).mountSubInterface(OVERLAY_ATMOSPHERE_UID, FADE_OVERLAY, 1, { postScripts: [{ scriptId: FADE_SCRIPT, args }] });
}

function hold(player, held) {
  const movement = player.getMovementQueue();
  if (held) movement.reset();
  movement.setBlockMovement(held);
  player.setUntargetable?.(held);
}

function message(player, text, spam = false) {
  if (!text) return;
  if (spam) sender(player).sendTypedMessage(Common.core.ChatType.SPAM, text);
  else player.sendMessage(text);
}

function messageBox(player, text) {
  if (text) Common.core.StatementDialogue.send(player, text);
}

/**
 * A route's `box`: its text without a continue as a conversation of its own (so a transcript that
 * started the trip leaves it open), then the same box with its continue if the route gives it one.
 * Returns what moves it on to that or closes it, which does nothing once the player has closed it.
 */
function heldBox(player, box) {
  const { ActionDialogue, DialogueChainBuilder, StatementDialogue } = Common.core;
  const manager = player.getDialogueManager();
  const held = new ActionDialogue(0, { execute: () => StatementDialogue.send(player, box.text, false) }, true);
  const chain = new DialogueChainBuilder().add(held);
  if (box.continue != null) chain.add(new StatementDialogue(1, box.text));
  manager.startDialogues(chain);
  return () => {
    if (manager.getCurrent?.() === held) manager.advance();
  };
}

function seaSounds(player, jingle) {
  sender(player).sendSong(SEA_SONG).sendJingle(jingle, 0);
}

function closeShipTabs(player) {
  for (const slot of [COMBAT_TAB, PRAYER_TAB, MAGIC_TAB, ...SHIP_TABS.map(([tab]) => tab)]) {
    sender(player).closeSubInterface((TOPLEVEL << 16) | slot);
  }
}

/**
 * Combat, prayer and the spellbook come back by tab index. A re-mount drops the flags the login
 * gave each tab, so every re-mounted content tab gets its login setup again (the inventory's
 * `if_setevents 149:0 0-27` among them); otherwise its item options stop transmitting until a
 * relog. The tab-mounted event lets the plugins that own the other tabs restore their flags too.
 */
function reopenShipTabs(player) {
  const out = sender(player);
  out.sendTabInterface(0, 593);
  // Live writes the tab's "Category: <name>" straight after re-mounting it (rsprox 239/04283 t113).
  Common.core.WeaponInterfaceManager.sendCategoryText(player);
  out.sendTabInterface(5, 541);
  out.sendTabInterface(6, player.getSpellbook().getInterfaceId());
  for (const [slot, group] of SHIP_TABS) {
    out.sendTabInterface(slot, group).sendGameframeTabSetup(group);
    Common.api.emitCustomEvent("gameframe:tab-mounted", { player, group });
  }
  player.getInventory().refreshItems();
  player.getEquipment().refreshItems();
}

function runTicks(player, steps) {
  for (const [tick, action] of Object.entries(steps)) Common.later(player, Number(tick), action);
}

/** Closes the trip's modal and message box. */
function closeModal(player) {
  sender(player).sendInterfaceRemoval().sendInterfaceScript(MAIN_MODAL_OPEN, NO_MODAL_BACKGROUND);
}

function closeOverlay(player) {
  sender(player).closeSubInterface(OVERLAY_ATMOSPHERE_UID);
}

function isCurrent(player, pending) {
  return Common.trips.get(player) === pending;
}

/** Ends a trip its passenger died on: their controls and anything `restore` puts back, but no landing. */
function abandon(player, pending, restore) {
  if (!isCurrent(player, pending)) return;
  Common.end(player);
  hold(player, false);
  closeModal(player);
  restore?.();
}

/** Puts the player on the ship at sea with a modal over it; `land` brings them ashore. `onEnd` runs however it ends. */
function boardShip(player, trip, modal, onLand, onEnd) {
  const Ship = shipClass();
  let landed = false;
  const land = (logout) => {
    if (landed) return;
    landed = true;
    Common.end(player);
    player.moveTo(Common.toLocation(trip.to));
    Common.arrived(player, trip.routeName);
    hold(player, false);
    onEnd?.(false);
    if (logout) return;
    reopenShipTabs(player);
    closeModal(player);
    onLand?.();
  };
  const ship = new Ship(player, land);
  player.getDialogueManager().reset();
  hold(player, true);
  player.moveTo(ship.tile(0, 0, 0));
  ship.enter(player);
  modal();
  closeShipTabs(player);
  const pending = { land, abandon: () => abandon(player, pending, () => {
    // They stay on the ship, which is theirs alone, until the respawn takes them off it.
    landed = true;
    Common.core.TaskManager.cancelTasks(ship);
    onEnd?.(true);
    reopenShipTabs(player);
  }) };
  Common.begin(player, pending);
  Common.core.TaskManager.submit(new Common.core.CountdownTask(ship, trip.ticks, () => {
    land(false);
    ship.leave(player, false);
  }));
}

function shipJourney(player, trip) {
  message(player, trip.board);
  boardShip(player, trip, () => {
    seaSounds(player, SHIP_JOURNEY.jingle);
    sender(player).sendInterfaceScript(MAIN_MODAL_OPEN, SHIP_JOURNEY.open)
      .sendInterface(SHIP_JOURNEY.interface).sendClientScript(SHIP_JOURNEY.script, trip.route);
  }, () => (trip.arriveMessage ? message(player, trip.arrive) : messageBox(player, trip.arrive)));
}

function longship(player, trip) {
  const { CacheDefinitions } = Common.core;
  message(player, trip.board, true);
  boardShip(player, trip, () => {
    const out = sender(player);
    out.sendInterfaceScript(MAIN_MODAL_OPEN, LONGSHIP.open);
    out.sendInterface(CacheDefinitions.getInterfaceId(LONGSHIP.interface));
    out.sendInterfaceAnimation(CacheDefinitions.getComponentId(LONGSHIP.model), CacheDefinitions.getSeqId(trip.seq));
    if (trip.jingleLengthMs) out.sendJingle(SEA_JINGLE, trip.jingleLengthMs, { silenceFirst: true });
    else if (trip.sea) seaSounds(player, SEA_JINGLE);
  }, () => message(player, trip.arrive, true));
}

/** The galleon sails with the player on deck; nothing moves them until it arrives. */
function galleon(player, trip) {
  const { CacheDefinitions } = Common.core;
  const out = sender(player);
  player.getDialogueManager().reset();
  hold(player, true);
  out.sendInterfaceScript(MAIN_MODAL_OPEN, GALLEON.open);
  out.sendInterface(CacheDefinitions.getInterfaceId(GALLEON.interface));
  out.sendInterfaceAnimation(CacheDefinitions.getComponentId(GALLEON.model), CacheDefinitions.getSeqId(trip.seq));
  seaSounds(player, GALLEON.jingle);
  const land = () => {
    if (!isCurrent(player, pending)) return;
    Common.end(player);
    player.moveTo(Common.toLocation(trip.to));
    Common.arrived(player, trip.routeName);
    hold(player, false);
    closeModal(player);
  };
  const pending = { land, abandon: () => abandon(player, pending) };
  Common.begin(player, pending);
  Common.later(player, trip.ticks, land);
}

/**
 * A deck crossing releases the passenger as the screen brightens, so Cross can
 * already start while the overlay is still up. A logout or shutdown can settle
 * the trip on either side of that move. Never land or award arrival twice.
 */
function deckTrip(player, trip) {
  const { Task, TaskManager, Bank } = Common.core;
  const out = sender(player), movement = player.getMovementQueue();
  const layers = sceneLayers(player);
  const from = player.getLocation().clone();
  const serial = player.getTeleportSerial?.();
  const wasUntargetable = player.isUntargetable?.() ?? false;
  let landed = false, busyWrite, tick = 0;
  // A force can start and stop after our tick, before update flags reset.
  const force = player.getForceMovementGeneration();
  // Logout hooks clear movement before landNow settles an accepted fare.
  const aboard = (logout = false) => !taken(player) && !player.getForceMovement?.()
    && force === player.getForceMovementGeneration()
    && (generation === movement.getBlockMovementGeneration?.() || (logout && !movement.isMovementBlocked()))
    && serial === player.getTeleportSerial?.() && from.equals(player.getLocation());
  const pending = {
    inheritBusy(write) { busyWrite = write; },
    land(offline, reason) {
      if (!landed && aboard(reason === "logout")) land();
      task.stop();
    },
    abandon() { task.stop(); },
  };

  function land() {
    landed = true;
    player.moveTo(Common.toLocation(trip.to));
    Common.arrived(player, trip.routeName);
    message(player, trip.message.text ?? trip.message);
  }

  // A later write (even another 1) takes ownership. A movement-only hold
  // merely delays cleanup, and another deck crossing can release at its own fade.
  function finishBusy() {
    if (out.getBusyWrites() !== busyWrite) return true;
    if (player.isTeleportingReturn()) return false;
    const next = Common.trips.get(player);
    if (next?.inheritBusy) next.inheritBusy(busyWrite);
    else if (next || movement.isMovementBlocked()) return false;
    else if (!out.isBusyModal?.() && player.getInterfaceId?.() !== Bank?.MAIN_INTERFACE_ID) setBusy(player, false);
    return true;
  }

  function releaseBusy() {
    if (finishBusy()) return;
    // Cancelling player tasks must still let us settle a cancelled teleport.
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, pending, false); }
      execute() {
        if (!player.isRegistered() || finishBusy()) this.stop();
      }
    })());
  }

  function release() {
    if (!isCurrent(player, pending)) return;
    Common.end(player);
    if (generation === movement.getBlockMovementGeneration?.()) movement.setBlockMovement(false);
    if (!player.isTeleportingReturn() && !Common.dying(player)) player.setUntargetable(wasUntargetable);
    if (busyWrite != null) releaseBusy();
  }

  const task = new (class extends Task {
    constructor() { super(1, player, false); }
    execute() {
      tick++;
      if (!player.isRegistered() || (!landed && !aboard())) return this.stop();
      if (tick === trip.busyAt && out.getVarbit?.(Common.core.CacheDefinitions.getVarbitId(BUSY_VARBIT)) === 0) {
        setBusy(player, true);
        busyWrite = out.getBusyWrites();
      }
      if (tick === trip.teleport) land();
      if (tick === trip.fadeIn) {
        layers.lift(() => fade(player, false), false);
        release();
      }
      if (tick === trip.close) this.stop();
    }
    stop() {
      super.stop();
      release();
      layers.close();
    }
  })();
  hold(player, true);
  const generation = movement.getBlockMovementGeneration?.();
  Common.begin(player, pending);
  out.sendJingle(SEA_JINGLE, trip.jingleLengthMs, { silenceFirst: true });
  layers.darken(() => fade(player, true));
  TaskManager.submit(task);
}

function fadeTrip(player, trip) {
  const out = sender(player);
  const [minimapOff, minimapOn] = trip.minimap ?? [];
  const [busyOn, busyOff] = trip.busy ?? [];
  const [cyclesOut, cyclesIn] = trip.cycles ?? [];
  let abandoned = false;
  const pending = { land: () => { land(); finish(); }, abandon: () => abandon(player, pending, () => {
    abandoned = true;
    restore();
    closeOverlay(player);
  }) };
  const current = () => isCurrent(player, pending);
  let fadeInMount = null;
  const land = () => {
    if (!current()) return;
    player.moveTo(Common.toLocation(trip.to));
    if (trip.face) player.setPositionToFace(Common.toLocation([...trip.face, trip.to[2] ?? 0]));
    Common.arrived(player, trip.routeName);
    if (trip.message?.at === trip.teleport) message(player, trip.message.text, trip.message.spam);
  };
  // `messageBox`: an empty message box held over the trip, closed as the screen fades back in
  // (the Morytania boats, 231/392).
  const box = trip.messageBox != null ? {} : null;
  hold(player, true);
  if (trip.sea) seaSounds(player, SEA_JINGLE);
  else if (trip.jingle != null) seaSounds(player, trip.jingle);
  if (trip.message?.at === 0) message(player, trip.message.text, trip.message.spam);
  if (minimapOff === 0) setMinimap(player, true);
  fade(player, true, cyclesOut);
  if (box) out.withChatboxOwner(box, () => Common.core.StatementDialogue.send(player, trip.messageBox, false));
  const moveBoxOn = trip.box ? heldBox(player, trip.box) : null;
  Common.begin(player, pending);
  const restore = () => {
    if (box) out.closeChatboxFor(box);
    if (minimapOn != null) setMinimap(player, false);
    if (busyOff != null) setBusy(player, false);
  };
  const finish = () => {
    if (!current()) return;
    Common.end(player);
    hold(player, false);
    restore();
  };
  const steps = {};
  /** Adds an action to a tick, after those already on it. */
  const at = (tick, action) => {
    const previous = steps[tick];
    steps[tick] = () => { previous?.(); action(); };
  };
  at(trip.teleport, land);
  at(trip.fadeIn, () => {
    if (!current()) return;
    if (minimapOn === trip.fadeIn) setMinimap(player, false);
    fadeInMount = fade(player, false, cyclesIn);
    finish();
  });
  at(trip.close, () => {
    if (abandoned) return;
    // A back-to-back trip can mount its own fade before this delayed close fires. Only
    // close the mount this trip created; closeSubInterfaceMount refuses another trip's.
    if (fadeInMount) out.closeSubInterfaceMount(fadeInMount);
    else out.closeSubInterface(OVERLAY_ATMOSPHERE_UID);
  });
  const messageAt = trip.message?.at;
  if (messageAt > 0 && messageAt !== trip.teleport) {
    at(messageAt, () => {
      if (current()) message(player, trip.message.text, trip.message.spam);
    });
  }
  if (moveBoxOn) at(trip.box.continue ?? trip.box.close, moveBoxOn);
  if (minimapOff > 0) at(minimapOff, () => { if (current()) setMinimap(player, true); });
  if (busyOn != null) at(busyOn, () => { if (current()) setBusy(player, true); });
  runTicks(player, steps);
}

/** Jeb's rowing boat: fade, the boat crossing over the platform's map, then the message box. */
function rowing(player, trip) {
  const { CacheDefinitions } = Common.core;
  const out = sender(player);
  hold(player, true);
  fade(player, true);
  let abandoned = false;
  const land = () => {
    if (!isCurrent(player, pending)) return;
    player.moveTo(Common.toLocation(trip.to));
    Common.arrived(player, trip.routeName);
  };
  const finish = () => {
    if (!isCurrent(player, pending)) return;
    Common.end(player);
    hold(player, false);
    setMinimap(player, false);
  };
  const pending = { land: () => { land(); finish(); }, abandon: () => abandon(player, pending, () => {
    abandoned = true;
    setMinimap(player, false);
    closeOverlay(player);
  }) };
  Common.begin(player, pending);
  const arrive = trip.arriveTick ?? ROWING.arrive;
  runTicks(player, {
    [ROWING.travel]: () => {
      if (abandoned) return;
      setMinimap(player, true);
      land();
      if (trip.song != null) out.sendSong(trip.song);
      out.sendJingle(ROWING.jingle, 0);
      out.sendInterfaceScript(MAIN_MODAL_OPEN, ROWING.open);
      out.sendInterface(CacheDefinitions.getInterfaceId(ROWING.interface));
      out.sendInterfaceDisplayState(CacheDefinitions.getComponentId(trip.layer), false);
    },
    [arrive]: () => {
      if (abandoned) return;
      closeModal(player);
      finish();
      fade(player, false);
      messageBox(player, trip.arrive);
    },
    [arrive + ROWING.closeOverlay - ROWING.arrive]: () => { if (!abandoned) closeOverlay(player); },
  });
}

/** Larry's boat uses the same isolated ship, with a different interface for each destination. */
function larryVoyage(player, trip, weiss) {
  const out = sender(player);
  const { CacheDefinitions, DialogueChainBuilder, StatementDialogue } = Common.core;
  const journeyVarp = CacheDefinitions.getVarpId("journey_number");
  const voyageText = trip.message ?? "You navigate Larry's boat to the coast near Weiss...";
  hold(player, true);
  const pending = { land: () => {
    if (!Common.travelling(player)) return;
    Common.end(player);
    player.moveTo(Common.toLocation(trip.to));
    hold(player, false);
  }, abandon: () => abandon(player, pending, () => closeOverlay(player)) };
  Common.begin(player, pending);
  if (weiss) {
    // The way back from Weiss (`"sounds": false`) sends none (rsprox 227/910597 ticks 21746-21758).
    if (trip.sounds !== false) out.sendSoundEffect(LARRY_DEPART_SOUND, 1, 0).sendSoundEffect(LARRY_ROW_SOUND, 1, 20);
    Common.later(player, 1, () => {
      if (!isCurrent(player, pending)) return;
      StatementDialogue.send(player, voyageText, false);
      out.sendSong(LARRY_WEISS_SONG);
      fade(player, true);
    });
  } else {
    fade(player, true);
  }
  Common.later(player, 2, () => {
    if (!isCurrent(player, pending)) return;
    boardShip(player, trip, () => {
      if (weiss) {
        if (journeyVarp != null) out.sendConfig(journeyVarp, trip.journey ?? -1);
        out.sendSubInterface(OVERLAY_ATMOSPHERE_UID, CacheDefinitions.getInterfaceId("my2arm_boatride"), 1);
      } else {
        out.sendInterfaceScript(MAIN_MODAL_OPEN, [0, 0]);
        out.sendInterface(CacheDefinitions.getInterfaceId("peng_ship_journey"));
      }
    }, () => {
      Common.later(player, 1, () => {
        if (Common.travelling(player)) return;
        // Dying, or already somewhere else: no box, and nothing left over the screen.
        if (Common.dying(player) || !player.getLocation().equals(Common.toLocation(trip.to))) {
          closeOverlay(player);
          return;
        }
        fade(player, false);
        if (weiss) player.getDialogueManager().startDialogues(new DialogueChainBuilder()
          .add(new StatementDialogue(0, voyageText)));
      });
    }, (died) => {
      if (weiss && journeyVarp != null) out.sendConfig(journeyVarp, 0);
      if (died) closeOverlay(player);
    });
  });
}

function larryWeiss(player, trip) { larryVoyage(player, trip, true); }
function larryIceberg(player, trip) { larryVoyage(player, trip, false); }

const STYLES = { larry_weiss: larryWeiss, larry_iceberg: larryIceberg, ship_journey: shipJourney, longship, galleon, fade: fadeTrip, deck: deckTrip, rowing };

/**
 * Whether the passenger may go where the route lands: a league area still locked refuses, with its own line, through
 * the content checks teleports ask (TeleportHandler.destinationAllowed, as the charter ships do; not checkReqs, which
 * would end a running teleblock), so a trip never starts (nor a fare goes) only to be sent back on landing.
 * Nobody dying sets out either.
 */
function canGo(player, routeName) {
  if (Common.dying(player)) return false;
  const route = Common.route(routeName);
  if (route?.gate && !Common.passes(player, route.gate)) return false;
  if (!route?.to) return true;
  return Common.core.TeleportHandler.destinationAllowed(player, Common.toLocation(route.to));
}

/**
 * Sends the player on a route by name; false if they're already travelling, it's unknown or they may not go.
 * `boxText` replaces the words of the route's `box` (Sandicrahb names the fare).
 */
function travel(player, routeName, boxText = null) {
  const route = Common.route(routeName);
  if (!route || !player || Common.travelling(player)) return false;
  if (!canGo(player, routeName)) return false;
  const trip = { ...route, routeName };
  if (boxText != null) trip.box = { ...route.box, text: boxText };
  const from = player.getLocation().clone();
  // A destination may be shared with a different departure (notably Land's End).
  // Only use the recorded deck sequence in the listed docks' map squares.
  if (trip.deckFrom?.some(([x, y]) => (x >> 6) === (from.getX() >> 6) && (y >> 6) === (from.getY() >> 6))) {
    trip.style = "deck";
  }
  if (trip.style === "deck" && (player.isLeavingWorld?.() || player.getMovementQueue().isMovementBlocked?.()
    || taken(player) || player.getForceMovement?.() || player.getUpdateFlag?.().flagged(Common.core.Flag.FORCED_MOVEMENT))) return false;
  STYLES[trip.style](player, trip);
  Common.api.emitCustomEvent("ferries:departed", { player, route: routeName, from });
  return true;
}

/** A logout or shutdown mid-trip: the player lands where the trip was going. */
function landNow({ player }) {
  Common.trips.get(player)?.land?.(true, "logout");
}

/** The killing blow (`player:death-began`), before the trip's next step. */
function abandonNow({ player }) {
  Common.trips.get(player)?.abandon?.();
}

function landEveryone() {
  for (const [player, trip] of [...Common.trips]) trip.land?.(true);
}

module.exports = { travel, canGo, landNow, abandonNow, landEveryone, STYLES };
