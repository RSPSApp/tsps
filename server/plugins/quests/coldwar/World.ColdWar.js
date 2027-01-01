/**
 * Cold War's locs and items, as the user's revision 243.1 capture (ColdWar.bin) plays them; ticks are that
 * recording's.
 *
 * - The bird hide (21246, by peng_multi_hide): the snow patch's line (t289); the oak planks on it fade the screen and
 *   build the structure (t293-299, 10 planks, 10 nails, a hammer); the structure with a spade fades again and the
 *   hide is done (t359-366, stage 10); the snowy hide plays the observation; the destroyed hide its line (t2540).
 * - The avalanche (21158/21159): "You enter the secret lair." and the entrance hall (2658,10371, t2573-2589); a
 *   human is a breach. The hall's exit (21171) is hallExit's; the course doors (21169 "You enter the agility course.",
 *   t2961; and 21170 back) are ours where the capture shows only the click.
 * - The booth (21055) once the guard has gone (peng_multi_kgp 2, t3418-3430): the blast door (21068) opens (5731), the
 *   player walks through and it closes (5733); with the guard there: "Hey, get away from there!" (t2921).
 * - The Icelords' pen door (21167) opens from the first kill (t3535); the chasm (21035) is the way out: "You escape
 *   back to the surface." on 2630,4013,1 (t3567-3576). Before the kill: "The Ice Lords prevent your escape."
 * - The penguin bongos: the leather on a mahogany plank (t3254, seq 5140), at an unboosted 30 Crafting (the Wiki); made the
 *   tick after the click with 25 Crafting XP (normal-world 243/930053, click t3254, made t3255). Play on the instruments
 *   is Instruments.ColdWar.js's. The clockwork book opens its page (503, t603).
 */
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
const Crafting = require("../../skills/crafting/Shared.Crafting");
const { tileOf } = require("../../world/LastClick");
const { STAGE, ATTRIBUTE } = require("./State.ColdWar");
const { died } = require("../../world/Landing");

const SNOW_SPOT = [2669, 3991, 1];
const HALL = [2658, 10371, 0];
/** rsprox.com 07d147fd384b410589451d29498965ee (revision 243, a normal world) t1922. 2638,4010 is a blocked tile. */
const OUTSIDE_AVALANCHE = [2638, 4009, 1];
const COURSE_START = [2643, 4033, 1];
const COURSE_EXIT = [2633, 10403, 0];
const SURFACE = [2630, 4013, 1];
const PEN_EXIT = [[2639, 10424], [2638, 10424]];
const BLAST_DOOR = [2656, 10409, 0];
const BLAST_DOOR_WALK = [[2656, 10408], [2657, 10408], [2658, 10408], [2658, 10409], [2658, 10410]];
const ESPIONAGE_TRACK = 216; // music-areas.json "Espionage"
const PEN = [2645, 10424, 0];
/** The Wiki: unboosted, for the bongos only (a boost starts the quest). */
const BONGOS_CRAFTING = 30;
/** Normal-world 243/930053 t3255: the Crafting stat rises by 25 as the bongos are made. */
const BONGOS_XP = 25;
const WEISS_BOAT = [2843, 3967];
const ICEBERG = { minX: 2600, maxX: 2700, minY: 3960, maxY: 4100 };
const OUTPOST = { minX: 2600, maxX: 2700, minY: 10360, maxY: 10440 };
const COURSE = { minX: 2620, maxX: 2680, minY: 4030, maxY: 4090 };
// RSProx 1858 t15633/15649: one tick after the teleport into the course, the camera sits at
// (2655,4052,500) looking at (2644,4042,300) (move 1/90, look 90/90) and resets 16 ticks on.
const COURSE_CAM_MOVE = [2655, 4052, 500];
const COURSE_CAM_LOOK = [2644, 4042, 300];
const COURSE_CAM_MOVE_RATES = { rate: 1, rate2: 90 };
const COURSE_CAM_LOOK_RATES = { rate: 90, rate2: 90 };

module.exports = function createWorld(api, ids, state, suit, scenes, talk, course, instruments) {
  const { Animation, Graphic, Location } = api.core;
  const { NPC, ITEM, LOC, SEQ, GFX, IF } = ids;
  const { Scenes } = scenes;

  const courseShots = new Set();
  api.onPlayerLogout(({ player }) => {
    if (!courseShots.delete(player)) return;
    Scenes.cancel(player);
    player.getPacketSender().sendCameraReset();
  });
  const stage = (player) => state.getStage(player);
  const has = (player, id, amount = 1) => player.getInventory().getAmount(id) >= amount;
  const tile = ([x, y, z = 0]) => new Location(x, y, z);
  const inside = (location, box) => location.getX() >= box.minX && location.getX() <= box.maxX
    && location.getY() >= box.minY && location.getY() <= box.maxY;
  const inOutpost = (location) => location.getZ() === 0 && inside(location, OUTPOST);
  const onCourse = (location) => inside(location, COURSE) && location.getY() < 4100;

  function resolved(event) {
    return event.definition?.id ?? event.objectId;
  }

  /** Fades out, runs `move` three ticks on, fades back in. */
  function fadeTo(player, move, message) {
    Scenes.controls(player, true);
    Scenes.fade(player, true);
    Scenes.later(player, 3, () => {
      if (!died(player)) {
        if (message) player.sendMessage(message);
        move();
      }
      Scenes.fade(player, false);
      Scenes.controls(player, false);
    });
  }

  const say = (event, text, npcId = NPC.LARRY_ICEBERG) => talk.script(event, [{ player: text }], npcId);

  // ------------------------------------------------------------------------------------------------- the hide

  function hasHideMaterials(player) {
    if (has(player, ITEM.OAK_PLANK, 10) && has(player, ITEM.STEEL_NAILS, 10) && has(player, ITEM.HAMMER)) return true;
    player.sendMessage("You need 10 oak planks, 10 steel nails and a hammer to build the bird hide."); // ours
    return false;
  }

  function buildHide(event) {
    const { player } = event;
    if (stage(player) < STAGE.STARTED || state.hide(player) !== 0) return false;
    if (!hasHideMaterials(player)) return true;
    Scenes.controls(player, true);
    Scenes.fade(player, true);
    Scenes.later(player, 3, () => {
      // Again: the inventory stays usable during the fade.
      if (state.hide(player) === 0 && hasHideMaterials(player)) {
        player.getInventory().deleteNumber(ITEM.OAK_PLANK, 10);
        player.getInventory().deleteNumber(ITEM.STEEL_NAILS, 10);
        state.setHide(player, 1);
        player.sendMessage("You create the bird hide structure.");
      }
      Scenes.later(player, 2, () => {
        Scenes.fade(player, false);
        Scenes.controls(player, false);
      });
    });
    return true;
  }

  function coverHide(event) {
    const { player } = event;
    if (state.hide(player) !== 1) return false;
    if (!has(player, ITEM.SPADE)) {
      say(event, "I need a spade to cover it in snow."); // ours
      return true;
    }
    player.performAnimation(new Animation(SEQ.SHOVEL_SNOW));
    player.getPacketSender().sendGlobalGraphic(Graphic.atHeight(GFX.SNOW_SHOVEL, 1), tile(SNOW_SPOT));
    Scenes.controls(player, true);
    Scenes.fade(player, true);
    Scenes.later(player, 5, () => {
      state.setHide(player, 2);
      state.advance(player, STAGE.STARTED, STAGE.HIDE_BUILT);
      player.sendMessage("You finish the bird hide.");
      Scenes.fade(player, false);
      Scenes.controls(player, false);
    });
    return true;
  }

  function hideClick(event, objectId) {
    const { player } = event;
    if (objectId === LOC.FIRM_SNOW_PATCH) {
      if (stage(player) < STAGE.STARTED) return false;
      say(event, "This looks like a good spot for a bird hide.");
      return true;
    }
    if (objectId === LOC.BIRD_HIDE_STRUCTURE) return coverHide(event);
    if (objectId === LOC.SNOWY_BIRD_HIDE) {
      const value = stage(player);
      if (value < STAGE.HIDE_BUILT || value >= STAGE.SUIT_SHOWN) return false;
      talk.observeFromHide(event);
      return true;
    }
    if (objectId === LOC.DESTROYED_BIRD_HIDE) {
      if (suit.inSuit(player)) return say(event, "I need to get out of this suit first."), true; // t2518
      talk.play(event, "extras-interacting-with-the-destroyed-hideout", null, "Cold War", NPC.LARRY_ICEBERG);
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------------------------------------------- the outpost

  function avalanche(event) {
    const { player } = event;
    const value = stage(player);
    if (value < STAGE.OUTPOST_KNOWN) return false;
    if (!suit.transformed(player)) {
      scenes.breach(player);
      return true;
    }
    if (value < STAGE.ENTRY) {
      talk.talkKgp({ ...event, npc: null, npcId: NPC.KGP_ENTRANCE });
      return true;
    }
    // t2573-2589.
    player.sendMessage("You enter the secret lair.");
    Scenes.controls(player, true);
    Scenes.fade(player, true);
    Scenes.later(player, 3, () => {
      api.emitCustomEvent("music:unlock-track", { player, trackId: ESPIONAGE_TRACK });
      if (!died(player)) player.moveTo(tile(HALL));
      Scenes.fade(player, false);
      Scenes.controls(player, false);
    });
    return true;
  }

  /** The message as the fade starts, the landing three ticks on (rsprox.com 07d147fd, cb49e38e and e11421ff, revision 243). */
  function hallExit(event) {
    event.player.sendMessage("You exit the secret lair.");
    fadeTo(event.player, () => event.player.moveTo(tile(OUTSIDE_AVALANCHE)));
    return true;
  }

  function courseDoor(event) {
    const { player } = event;
    if (stage(player) < STAGE.PHYSICAL) return false;
    fadeTo(player, () => {
      player.moveTo(tile(COURSE_START));
      courseShots.add(player);
      Scenes.later(player, 1, () => {
        if (!courseShots.has(player) || died(player)) return;
        Scenes.camera(player, COURSE_CAM_MOVE, COURSE_CAM_LOOK, COURSE_CAM_MOVE_RATES, COURSE_CAM_LOOK_RATES);
      });
      Scenes.later(player, 17, () => {
        if (!courseShots.delete(player)) return;
        player.getPacketSender().sendCameraReset();
      });
    }, "You enter the agility course.");
    return true;
  }

  function courseExit(event) {
    fadeTo(event.player, () => event.player.moveTo(tile(COURSE_EXIT)));
    return true;
  }

  function blastDoor(event) {
    say(event, "It won't open. I think it's controlled from that booth.");
    return true;
  }

  function booth(event) {
    const { player } = event;
    if (state.kgp(player) < 2) {
      talk.script(event, [{ type: "line", speaker: "KGP Agent", text: "Hey, get away from there!" }], NPC.KGP_AGENT);
      return true;
    }
    const door = api.core.MapObjects?.get?.(LOC.BLAST_DOOR, tile(BLAST_DOOR), null);
    const animate = (seq) => { if (door) player.getPacketSender().sendObjectAnimation(door, new Animation(seq)); };
    animate(SEQ.BLAST_DOORS_OPEN);
    ObstacleRunner.run({ api, player, core: api.core }, [
      { wait: 5 },
      { walk: BLAST_DOOR_WALK },
      { run: () => animate(SEQ.BLAST_DOORS_CLOSE) },
    ]);
    return true;
  }

  function penDoor(event) {
    const { player } = event;
    const value = stage(player);
    if (value < STAGE.CAUGHT) return false;
    if (value === STAGE.CAUGHT) {
      player.sendMessage("The Ice Lords prevent your escape.");
      return true;
    }
    const here = player.getLocation();
    const path = here.getX() >= PEN_EXIT[0][0] ? PEN_EXIT : [...PEN_EXIT].reverse().map(([x, y]) => [x + 1, y]);
    ObstacleRunner.run({ api, player, core: api.core }, [{ walk: path }]);
    return true;
  }

  function chasm(event) {
    const { player } = event;
    if (stage(player) < STAGE.ICELORD_KILLED) return false;
    Scenes.controls(player, true);
    Scenes.later(player, 2, () => Scenes.fade(player, true));
    Scenes.later(player, 5, () => {
      if (!died(player)) {
        player.sendMessage("You escape back to the surface.");
        player.moveTo(tile(SURFACE));
      }
      Scenes.fade(player, false);
      Scenes.controls(player, false);
    });
    return true;
  }

  function crack(event) {
    const { player } = event;
    if (stage(player) < STAGE.ICELORD_KILLED) return false;
    fadeTo(player, () => player.moveTo(tile([2647, 10427, 0]))); // ours: back down to the Icelords
    return true;
  }

  function boat(event, objectId) {
    const { player } = event;
    const location = event.location;
    if (objectId === LOC.COAST_BOAT && location?.x === WEISS_BOAT[0] && location?.y === WEISS_BOAT[1]) {
      const voyage = { player, route: "larry-rellekka", from: tileOf(player), handled: false };
      api.emitCustomEvent("ferries:travel", voyage);
      return voyage.handled === true;
    }
    if (stage(player) < STAGE.STARTED) return false;
    if (objectId === LOC.ICEBERG_BOAT) return scenes.sail(player, false), true;
    const trip = { player, handled: false };
    api.emitCustomEvent("larry:coast-boat", trip); // Making Friends with My Arm sails it to Weiss
    if (trip.handled) return true;
    scenes.sail(player, true);
    return true;
  }

  function objectClick(event) {
    const objectId = resolved(event);
    const { player } = event;
    if (course.objectClick({ ...event, objectId })) return true;
    if ([LOC.FIRM_SNOW_PATCH, LOC.BIRD_HIDE_STRUCTURE, LOC.SNOWY_BIRD_HIDE, LOC.DESTROYED_BIRD_HIDE].includes(objectId)) return hideClick(event, objectId);
    if (LOC.AVALANCHES.has(objectId)) return avalanche(event);
    if (objectId === LOC.HALL_EXIT) return hallExit(event);
    if (objectId === LOC.COURSE_DOUBLE_DOOR) return courseDoor(event);
    if (objectId === LOC.COURSE_EXIT) return courseExit(event);
    if (objectId === LOC.BLAST_DOOR) return blastDoor(event);
    if (objectId === LOC.BOOTH) return booth(event);
    if (objectId === LOC.PEN_DOOR) return penDoor(event);
    if (objectId === LOC.CHASM) return chasm(event);
    if (objectId === LOC.A_CRACK) return crack(event);
    if (objectId === LOC.ICEBERG_BOAT || objectId === LOC.COAST_BOAT) return boat(event, objectId);
    if (objectId === LOC.STILE && suit.inSuit(player)) {
      player.sendMessage("You can't use a stile when in the penguin suit.");
      return true;
    }
    return false;
  }

  function handleObject(event) {
    if (event.handled) return;
    if (objectClick(event)) event.handled = true;
  }

  // ------------------------------------------------------------------------------------------------- items

  function handleItemOnObject(event) {
    const objectId = resolved(event);
    if (event.itemId === ITEM.OAK_PLANK && objectId === LOC.FIRM_SNOW_PATCH) {
      if (buildHide(event)) event.handled = true;
      return;
    }
    if (event.itemId === ITEM.SPADE && objectId === LOC.BIRD_HIDE_STRUCTURE) {
      if (coverHide(event)) event.handled = true;
    }
  }

  function handleItemOnItem(event) {
    const { player, usedItemId, usedWithItemId } = event;
    const pair = new Set([usedItemId, usedWithItemId]);
    if (!pair.has(ITEM.MAHOGANY_PLANK) || !pair.has(ITEM.LEATHER)) return;
    if (stage(player) < STAGE.STARTED) return;
    event.handled = true;
    if (player.getSkillManager().getMaxLevel(api.core.Skill.CRAFTING) < BONGOS_CRAFTING) {
      player.sendMessage(`You need a Crafting level of ${BONGOS_CRAFTING} to make penguin bongos.`); // ours
      return;
    }
    // Made on the tick after the click, as other single item-on-item crafting is (243/930053: click t3254, made t3255).
    Crafting.nextTick(player, () => {
      if (!has(player, ITEM.MAHOGANY_PLANK) || !has(player, ITEM.LEATHER)) return;
      player.getInventory().deleteNumber(ITEM.MAHOGANY_PLANK, 1);
      player.getInventory().deleteNumber(ITEM.LEATHER, 1);
      player.getInventory().adds(ITEM.BONGOS, 1);
      player.performAnimation(new Animation(SEQ.BONGOS_MADE));
      Crafting.addCraftingXp(player, BONGOS_XP);
      player.sendMessage("You use the leather and plank to create penguin bongos.");
    });
  }

  function handleItemAction(event) {
    const { player, itemId } = event;
    if (itemId === ITEM.BOOK && event.option === "Read") {
      event.handled = true;
      player.getPacketSender().sendInterface(IF.BOOK);
      return;
    }
    if (instruments.isInstrument(itemId) && event.option === "Play") {
      event.handled = true;
      instruments.play(player, itemId);
    }
  }

  // ------------------------------------------------------------------------------------------------- the KGP's eyes

  /** The suit off inside the outpost or the course (t3062): the KGP see a human. */
  function detransformed(player, how) {
    if (how === "silent") return;
    const location = player.getLocation();
    if (inOutpost(location) || onCourse(location)) scenes.breach(player);
  }

  /** The war room (t3450): caught at its door once the bards have played. */
  function moved(player) {
    scenes.moved(player);
    const location = player.getLocation();
    // The Wiki: whoever teleports out of the pen before an Icelord is dead is sent back as they arrive on the iceberg.
    if (stage(player) === STAGE.CAUGHT && location.getZ() === 1 && inside(location, ICEBERG) && !scenes.inScene(player)) {
      player.moveTo(tile(PEN));
      return;
    }
    if (stage(player) !== STAGE.BARDS_PLAYED || location.getZ() !== 0) return;
    if (location.getX() < 2672 || location.getX() > 2680 || location.getY() < 10414 || location.getY() > 10422) return;
    if (scenes.inScene(player) || !suit.transformed(player)) return;
    talk.caught(player);
  }

  function icelordDied(event) {
    const player = event?.killer?.isPlayer?.() ? event.killer : null;
    if (!player || !NPC.ICELORDS.has(event.npcId ?? event.npc?.getId?.())) return;
    if (stage(player) < STAGE.CAUGHT) return;
    player.setAttribute(ATTRIBUTE.ICELORD_KILLS, (Number(player.getAttribute(ATTRIBUTE.ICELORD_KILLS)) || 0) + 1);
    state.advance(player, STAGE.CAUGHT, STAGE.ICELORD_KILLED);
  }

  /** The zoo's enclosure door (a pass-through door in Doors): only a penguin goes in. */
  function enclosureDoor(request) {
    if (request.handled || request.objectId !== LOC.ZOO_PEN_DOOR) return;
    const { player } = request;
    if (suit.transformed(player) || player.getLocation().getY() > 3266) return;
    request.handled = true;
    player.sendMessage("The door is locked."); // ours: the capture only opened it in the suit
  }

  return { objectClick, handleObject, enclosureDoor, handleItemOnObject, handleItemOnItem, handleItemAction, detransformed, moved, icelordDied };
};
