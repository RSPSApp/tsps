/**
 * Recipe for Disaster, Defeating the Culinaromancer: the portal in Lumbridge's dining room, the Culinaromancer's
 * dimension and its six fights, the last talk with Aris and the quest's end.
 *
 * From the user's rsprox recording RFD-Finish (rev 243.1, 2026-12-17; ticks below are its own). It starts with
 * all eight council members freed (1850 = 4, 1852 = 8, 1854 = 1):
 * - Aris (hundred_aris2, multinpc 4848 on 1850: Aris 11890 at 4, hidden otherwise) wanders the real dining room
 *   (3209-3212, 3223-3226). Talk-to is the transcript's "starting-off-talking-to-aris-again".
 * - The portal is the map's own hundred_portal_multi (12354) at 3209,3218, shown while 1850 is 4. Its first use
 *   (hundred_finale_warning_spam, 1856, still 0) plays Aris's warning (head 4847, chatshock3 573, 591, 589); 1856
 *   is set as the third line shows (tick 136). On its continue the screen fades out (137); three ticks later
 *   "Chef Surprise" (583) is unlocked and plays and the player stands at 1900,5366,2 in a copy of the 5x5 chunks
 *   from 1880,5336, all four planes (140); the screen fades in a tick later. Later uses fade on the click.
 * - The Culinaromancer, a flying book (4872-4877, 4878 to fight, 4879 dead), is on 1900,5358 facing south in the
 *   form for hundred_minionskilled_tally (1855): 4872 + tally, 4878 once five minions are dead. Two ticks after
 *   the rebuild he speaks (head 4877): ENTRY_LINES. When that line goes (a continue or a close, tick 633), he
 *   says SUMMON_SAYS, plays book_chuck (3353) under spotanim 590 (height 70), turns to his next form and throws a
 *   projectile (589, 12 to 86, heights 110 to 2) at the minion, which appears on a tile about him (seen 1896-1904,
 *   5353-5361) with 2708 and 1038 and a hint arrow over it.
 * - A minion's death: "NOOOooo..." (head 4877, 614) and 1855 one higher; when that line goes the next is
 *   summoned. After the Gelatinnoth Mother (1855 = 5): "You have caused me enough grief! I guess I'll have to
 *   finish you off myself!" (head 4872, 615), and on its continue the book is 4878 (Attack, level 75).
 * - The Culinaromancer's death (his tile 1897,5349, the kill at tick 2340): +2 the dead form (4879); +3 the camera
 *   from y-2 (225) looking at him (225), then out to y-7 (800); +7 map_anim 591 on his tile with 1037; +8 he goes
 *   and the camera looks at him from y-7 (800, look 400); +15 desserts fly (projectiles 592-595, 602) as the
 *   camera comes in to 450; +19 Aris: "Good work [name]! I think that will be the last we'll see of him! You'd
 *   better come back now." (head 4847, 590) and the camera resets. On its continue the player is back on the tile
 *   they went in from; four ticks later the quest completes: 1850 = 5, "Congratulations, you've completed a quest",
 *   the lamp (7498) and the scroll (lamp at zoom 400, 77,128; "1 Quest Point", "An Antique Lamp", "Full
 *   Culinaromancer's", "Chest Access").
 * - Leaving by any exit portal (12356 at 1889,5355, 1899,5366, 1900,5345, 1910,5356) puts the player back on the
 *   tile they went in from. The tally stays, and the next visit summons the next minion.
 * - The prayer tab: on arrival the side tab is closed and its stone button loses its ops (tick 140); every way back
 *   opens it again with OP1/OP2 (tick 326).
 * - Agrith-Na-Na pulls a player who is not beside him with a telegrab of his own (ticks 160, 172, 254, 266): in place of
 *   a fire blast he casts (3502) projectile telegrab_travel (143) with area sound telegrab_all (192), and no hit. When
 *   it lands (4-5 ticks later: 164, 176, 259, 271) the player is teleported next to him (spotanim abyssal_demon_teleport
 *   409, area sound golem_teleport 1851). 4 of his 20 casts were telegrabs.
 * - Karamel's every cast (ticks 797, 927): she says "Semolina-Go!", every stat but Hitpoints drops by 3, special
 *   attack and run energy go to 0 (run turns off as the player next moves) and "The freezing magic saps your
 *   abilities!"; the player stands still for two ticks. Dessourt says "Hssssssssssss" with his magic
 *   attack (dessourt_tot_attack, tick 1092). The Gelatinnoth Mother's colour cycle starts as she appears (spawn
 *   1809, first change 1839); GelatinnothMother.plugin.js says her lines.
 *
 * Agrith's attacks: every 4 ticks he stands and casts fire blast (agrith_nana_ranged_attack 3502, projectile 130 from
 * cycle 51 to 46 + 10 a tile from his nearest edge, sound 155) at a player who is not beside him, and hits beside him
 * (3501); a splash shows failedspell_impact (85) with 227.
 *
 * Karamel's attacks: she casts (zaros_vertical_casting 1979, ice_cast 171) every 3 ticks from where she stands; the player
 * shows ice_barrage_impact (369) and their tile icebeam_impact (359); every hit in the recording is 7. Beside the player
 * she uses her ranged attack instead (the Wiki: max 20, very inaccurate, Karil's crossbow animation 2075, as the
 * generated npc-animations has it), which does not drain; the recording never stood next to her.
 *
 * Ours: the desserts at +15 are not thrown (the camera still moves); the death sequence's offsets count from the
 * death hook (after the death animation), not from the killing hit. A death in the dimension leaves the grave on
 * the tile the player went in from. Agrith's telegrab is rolled at 1 in 5 of his casts (the recording's rate), and it
 * lands the player on the free tile beside him nearest them (the recording's land on his west side, once a tile
 * further out); the pull comes round(flight / 30) + 1 ticks after the cast, which matches all four. Both fights are
 * taken up again a tick after the pull, so on a 4-tick pull his next attack (melee, as the player is now beside him)
 * comes a tick later than the recording's fire blast on the pull tick (164, 176). His fire blast
 * impact (131) and max hit (16) are the Wiki's: every cast in the recording splashed. Karamel's ranged attack sends
 * no projectile (none is recorded or named), and its accuracy is the engine's roll from her dump stats. Karamel's four legends_lightbeam (353) tile projectiles are not sent,
 * and her hit lands a tick after the cast (the recording's land 0-6 ticks after).
 *
 * The tally is kept in the old `recipe-for-disaster:culinaromancer-wave` attribute so older saves carry on: the
 * wave is the tally + 1 once Aris has given her warning (1856), nothing or -1 before.
 */
const { createQuestScenes } = require("../QuestScenes");

const PORTAL = 12354; // hundred_portal_multi
const PORTAL_TILE = [3209, 3218, 0];
const EXIT_PORTAL = 12356; // hundred_exit_portal, ObjectIdentifiers.PORTAL_38 ("Portal")
const EXIT_ATTRIBUTE = "recipe-for-disaster:finale-exit";
const ROOM = { sourceChunk: [1880 >> 3, 5336 >> 3], size: [5, 5] };
const ROOM_BOUNDS = [[1889, 1910, 5345, 5366, 2]];
/** The old private room's box in the real map, where an older save can still stand. */
const OLD_ROOM = { minX: 1889, maxX: 1910, minY: 5345, maxY: 5366, z: 2 };
const OLD_ROOM_EXIT = [3208, 3218, 0];
const ARRIVAL = [1900, 5366, 2];
const BOOK_TILE = [1900, 5358, 2];
const SUMMON_AREA = { minX: 1896, maxX: 1904, minY: 5353, maxY: 5361 };
const MUSIC = 583; // Chef Surprise
const TALLY_VARBIT = 1855; // hundred_minionskilled_tally
const WARNING_VARBIT = 1856; // hundred_finale_warning_spam
const ARIS_HEAD = 11890; // the form live's head 4847 shows at 1850 = 4
const BOOK_HEAD = 4877;
const BOOK_FORMS = [4872, 4873, 4874, 4875, 4876, 4877];
const BOSS = 4878;
const DEAD = 4879;
const AGRITH = 4880, FLAMBEED = 4881, KARAMEL = 4882, DESSOURT = 4883, MOTHER = 4884;
const MINIONS = [AGRITH, FLAMBEED, KARAMEL, DESSOURT, MOTHER];
const MOTHER_FORMS = new Set([4884, 4885, 4886, 4887, 4888, 4889]);
const ENTRY_LINES = [
  ["You DARE come HERE?!?!", 614],
  ["You will regret following me!", 614],
  ["You should not meddle in affairs that do not concern you!", 615],
  ["This will be your death!", 614],
  ["I still have a few tricks left!", 614],
  ["It seems I will have to deal with you myself!", 614],
];
const SUMMON_SAYS = [
  "Say hello to my little friend!",
  "I will not be thwarted by you!",
  "I have waited a long time for my revenge!",
  "Let's see how you deal with this!",
  "You've been lucky so far... but no more!",
];
const ARIS_WARNING = [
  ["[name], I must warn you, inside that dimension you will have no assistance from the gods, and your prayers will not work at all!", 573],
  ["Also be aware that he will use his powers to draw upon the might of foes you have fought before, and that dimensional instability means that your lost items will be irretrievable should you die...", 591],
  ["Take care, I suspect the culinaromancer will not give up so easily!", 589],
];
const FAST = { rate: 232, rate2: 232, heightRelative: false };
/** The prayer side tab and its stone button (toplevel_osrs_stretch:side5; stone5 per gameframe root, as captured). */
const SIDE_PRAYER_UID = (161 << 16) | 81;
const PRAYERBOOK = 541;
const STONE_PRAYER_CHILD = { 161: 64, 548: 69, 164: 57 };
const STONE_OPS = (1 << 1) | (1 << 2); // OP1, OP2
/** Agrith-Na-Na's attacks (RFD-Finish ticks 148-271): fire blast at range, melee beside him. */
const AGRITH_ATTACK = {
  melee: 3501, // agrith_nana_attack
  magic: 3502, // agrith_nana_ranged_attack
  projectile: { id: 130, start: 51, angle: 16, progress: 64, startHeight: 172, endHeight: 124 }, // fireblast_travel
  castSound: 155, // fireblast_cast_and_fire
  splash: { graphic: 85, height: 124, sound: 227 }, // failedspell_impact, spellfail
  impact: { graphic: 131, height: 124 }, // fireblast_hit
  maxHit: 16, // the Wiki's max hit
  range: 10, // the usual magic reach; the recording's longest cast was from 7 tiles
};
/** Karamel's freezing cast (RFD-Finish ticks 797, 927-1005): every 3 ticks from range; each hit is 7. */
const KARAMEL_ATTACK = {
  anim: 1979, // zaros_vertical_casting
  castSound: 171, // ice_cast
  impact: { graphic: 369, delay: 10 }, // ice_barrage_impact, on the player
  tileGraphic: { graphic: 359, delay: 1 }, // icebeam_impact, on the player's tile
  impactSound: { id: 168, delay: 10 }, // ice_barrage_impact
  damage: 7, // all 24 of the recording's hits
  range: 10,
  ranged: { anim: 2075, maxHit: 20 }, // beside the player (Wiki; barrows_repeating_crossbow_fire)
};
/** Agrith's telegrab: 4 of his 20 casts in RFD-Finish (ticks 160, 172, 254, 266). */
const PULL_CHANCE = 1 / 5;
const TELEGRAB = { id: 143, sound: 192 }; // telegrab_travel, telegrab_all
const PULL_GRAPHIC = 409; // abyssal_demon_teleport
const PULL_SOUND = 1851; // golem_teleport

module.exports = function createCulinaromancer(api, { canBegin, allFreed, isComplete, complete, waveAttribute, defeatedAttribute, sync }) {
  const { ActionDialogue, Animation, DialogueChainBuilder, Graphic, Location, NpcDialogue, Projectile, Skill } = api.core;
  const Scenes = createQuestScenes(api, { onEnd: sceneEnded });
  /** player -> { origin, book, minion, dead, finishing, leaving } */
  const states = new WeakMap();
  /** NPC -> its player, for the death hook. */
  const owners = new WeakMap();

  function wave(player) { return Number(player.getAttribute(waveAttribute)) || 0; }
  function tally(player) {
    if (player.getAttribute(defeatedAttribute) === true || isComplete(player)) return 5;
    return wave(player) >= 1 ? Math.min(5, wave(player) - 1) : 0;
  }
  function warned(player) {
    return wave(player) >= 1 || player.getAttribute(defeatedAttribute) === true || isComplete(player);
  }
  function setTally(player, value) {
    player.setAttribute(waveAttribute, value + 1);
    sync(player);
  }

  /** The quest's varbit sync: the tally (1855) and the warning (1856). */
  function syncVarbits(player) {
    const sender = player.getPacketSender();
    sender.sendVarbit(TALLY_VARBIT, warned(player) ? tally(player) : 0);
    sender.sendVarbit(WARNING_VARBIT, warned(player) ? 1 : 0);
  }

  function name(text, player) { return text.replace("[name]", player.getDisplayName()); }

  /** Lines in a row; `then` runs on the last one's continue. */
  function talk(player, lines, then) {
    const builder = new DialogueChainBuilder();
    lines.forEach((line, index) => builder.add(new NpcDialogue(index, line.head, name(line.text, player), line.name, line.anim)));
    if (then) builder.add(new ActionDialogue(lines.length, { execute: then }));
    player.getDialogueManager().startDialogues(builder);
  }

  /** A line whose going (a continue or a close: capture tick 633) moves the scene on. */
  function line(player, head, text, anim, then) {
    talk(player, [{ head, text, anim, name: head === ARIS_HEAD ? "Aris" : "Culinaromancer" }]);
    waitForChat(player, then);
  }
  function waitForChat(player, then) {
    const scene = Scenes.get(player);
    if (!scene) return;
    Scenes.later(scene, 1, () => {
      if (Scenes.get(player) !== scene) return;
      if (Scenes.chatOpen(player)) waitForChat(player, then);
      else then();
    });
  }
  function later(player, ticks, run) {
    const scene = Scenes.get(player);
    if (!scene) return;
    Scenes.later(scene, ticks, () => { if (Scenes.get(player) === scene) run(scene); });
  }
  function sound(player, id) { player.getPacketSender().sendSoundEffect(id, 1, 0, 255); }

  /** Op1 on the dining room's portal (capture tick 133); false leaves the click to others. */
  function usePortal(event) {
    const { player, objectId, location } = event;
    if (event.handled || objectId !== PORTAL || !location) return false;
    if (location.x !== PORTAL_TILE[0] || location.y !== PORTAL_TILE[1] || location.z !== PORTAL_TILE[2]) return false;
    if (!allFreed(player) || isComplete(player)) return false;
    event.handled = true;
    if (!canBegin(player)) {
      player.sendMessage("You need at least 175 quest points, Desert Treasure I and Horror from the Deep before facing the Culinaromancer.");
      return true;
    }
    if (states.has(player) || Scenes.get(player)) return true;
    const here = player.getLocation();
    const origin = [here.getX(), here.getY(), here.getZ()];
    if (warned(player)) {
      go(player, origin);
      return true;
    }
    const [first, second, third] = ARIS_WARNING.map(([text, anim]) => ({ head: ARIS_HEAD, name: "Aris", text, anim }));
    talk(player, [first, second], () => {
      // Set as the third line shows (tick 136).
      if (wave(player) < 1) setTally(player, 0);
      talk(player, [third], () => go(player, origin));
    });
    return true;
  }

  function go(player, origin) {
    if (states.has(player)) return;
    states.set(player, { origin, book: null, minion: null, dead: null, finishing: false, leaving: false });
    // Saved before anything moves, so a save landing anywhere in the visit has the real tile to come back to.
    player.setAttribute(EXIT_ATTRIBUTE, origin);
    player.getPacketSender().sendInterfaceRemoval();
    Scenes.controls(player, true);
    Scenes.fade(player, true);
    Scenes.later(player, 3, () => arrive(player));
  }

  function arrive(player) {
    const state = states.get(player);
    if (!state) return;
    const here = player.getLocation();
    if (player.getHitpoints() <= 0 || here.getX() !== state.origin[0] || here.getY() !== state.origin[1] || here.getZ() !== state.origin[2]) {
      cancel(player);
      return;
    }
    const scene = Scenes.open(player, "Recipe for Disaster: Culinaromancer", ROOM_BOUNDS, {
      musicTrack: MUSIC, canTeleport: () => null, npcAggression: () => null,
    }, { instance: ROOM, at: ARRIVAL, exit: state.origin });
    Scenes.controls(player, true);
    api.emitCustomEvent("music:unlock-track", { player, trackId: MUSIC });
    player.getPacketSender().sendSong(MUSIC);
    api.core.PrayerHandler?.deactivatePrayers?.(player);
    hidePrayerTab(player);
    const count = tally(player);
    state.book = Scenes.actor(scene, count >= 5 ? BOSS : BOOK_FORMS[count], BOOK_TILE, [BOOK_TILE[0], BOOK_TILE[1] - 1]);
    if (state.book) owners.set(state.book, player);
    later(player, 1, () => {
      Scenes.fade(player, false);
      Scenes.controls(player, false);
    });
    later(player, 2, () => {
      const [text, anim] = ENTRY_LINES[count];
      line(player, BOOK_HEAD, text, anim, () => (count >= 5 ? fightBook(player) : summon(player, count)));
    });
  }

  function stonePrayerUid(player) {
    const root = api.core.resolveGameframeRoot(player);
    return (root << 16) | (STONE_PRAYER_CHILD[root] ?? STONE_PRAYER_CHILD[161]);
  }

  /** Arrival (capture tick 140): the prayer tab closes and its button loses its ops. */
  function hidePrayerTab(player) {
    const state = states.get(player);
    if (state) state.prayerHidden = true;
    player.getPacketSender()
      .closeSubInterface(SIDE_PRAYER_UID)
      .sendInterfaceFlagsRange(stonePrayerUid(player), -1, -1, 0);
  }

  /** Every way back (capture tick 326): the tab opens again and its button gets OP1/OP2 back. */
  function showPrayerTab(player) {
    const sender = player.getPacketSender();
    sender.sendTabInterface(5, PRAYERBOOK);
    sender.sendInterfaceFlagsRange(stonePrayerUid(player), -1, -1, STONE_OPS);
  }

  function summon(player, count) {
    const scene = Scenes.get(player);
    const state = states.get(player);
    const book = state?.book;
    if (!scene || !book || state.minion) return;
    book.forceChat(SUMMON_SAYS[count]);
    book.performGraphic(new Graphic(590, 0, 70));
    book.performAnimation(new Animation(3353)); // book_chuck
    book.setNpcTransformationId(BOOK_FORMS[count + 1]);
    const minion = Scenes.actor(scene, MINIONS[count], summonTile(player));
    if (!minion) return;
    state.minion = minion;
    owners.set(minion, player);
    Projectile.createProjectile(book, minion, 589, 12, 74, 110, 2).sendProjectile();
    sound(player, 2708); // thrown
    sound(player, 1038); // 100_summon
    player.getPacketSender().sendEntityHint(minion);
    if (MINIONS[count] === MOTHER) api.emitCustomEvent("gelatinnoth-mother:start-cycle", { npc: minion });
    later(player, 1, () => { if (minion.isRegistered?.() !== false) minion.getCombat().attack(player); });
  }

  /** A tile about the book (seen 1896-1904, 5353-5361), not the book's or the player's. */
  function summonTile(player) {
    const at = Scenes.toSource(player);
    for (let tries = 0; tries < 20; tries++) {
      const x = SUMMON_AREA.minX + Math.floor(Math.random() * (SUMMON_AREA.maxX - SUMMON_AREA.minX + 1));
      const y = SUMMON_AREA.minY + Math.floor(Math.random() * (SUMMON_AREA.maxY - SUMMON_AREA.minY + 1));
      if ((x === BOOK_TILE[0] && y === BOOK_TILE[1]) || (x === at.getX() && y === at.getY())) continue;
      return [x, y, BOOK_TILE[2]];
    }
    return [BOOK_TILE[0], BOOK_TILE[1] - 3, BOOK_TILE[2]];
  }

  /** The book as the boss (4878): he comes for the player. */
  function fightBook(player) {
    const state = states.get(player);
    const book = state?.book;
    if (!book || book.getId?.() !== BOSS) return;
    book.getCombat().attack(player);
  }

  /** After the Mother (1855 = 5): the book becomes the fight (capture: on the grief line's continue). */
  function becomeBoss(player) {
    const scene = Scenes.get(player);
    const state = states.get(player);
    if (!scene || !state) return;
    if (state.book) Scenes.removeActor(scene, state.book);
    state.book = Scenes.actor(scene, BOSS, BOOK_TILE, [BOOK_TILE[0], BOOK_TILE[1] - 1]);
    if (state.book) owners.set(state.book, player);
    fightBook(player);
  }

  function handleNpcDeath(event) {
    const npc = event?.npc;
    const player = npc ? owners.get(npc) : null;
    const state = player ? states.get(player) : null;
    if (!state || !Scenes.get(player)) return;
    if (npc === state.minion) return minionDied(player, state);
    if (npc === state.book && npc.getId?.() === BOSS) return culinaromancerDied(player, state, event.location);
  }

  function minionDied(player, state) {
    state.minion = null;
    player.getPacketSender().clearHintArrow();
    const count = tally(player) + 1;
    setTally(player, count);
    if (count >= 5) {
      line(player, BOOK_FORMS[0], "You have caused me enough grief! I guess I'll have to finish you off myself!", 615, () => becomeBoss(player));
      return;
    }
    line(player, BOOK_HEAD, "NOOOooo...", 614, () => later(player, 1, () => summon(player, count)));
  }

  function culinaromancerDied(player, state, location) {
    state.finishing = true;
    player.setAttribute(defeatedAttribute, true);
    sync(player);
    const scene = Scenes.get(player);
    const at = Scenes.toSource(player, new Location(location.x, location.y, location.z));
    const [x, y, z] = [at.getX(), at.getY(), at.getZ()];
    state.book = null;
    state.dead = Scenes.actor(scene, DEAD, [x, y, z], [x, y - 1]);
    Scenes.controls(player, true, true);
    later(player, 1, (s) => {
      Scenes.camera(player, [x, y - 2, 225], [x, y, 225], FAST);
      const move = Scenes.tileFor(s, [x, y - 7, 0]);
      player.getPacketSender().sendCameraMoveTo(move.getX(), move.getY(), 800, { rate: 2, rate2: 2, heightRelative: false });
    });
    later(player, 5, (s) => {
      player.getPacketSender().sendGraphic(new Graphic(591), Scenes.tileFor(s, [x, y, z]));
      sound(player, 1037);
    });
    later(player, 6, (s) => {
      if (state.dead) Scenes.removeActor(s, state.dead);
      state.dead = null;
      Scenes.camera(player, [x, y - 7, 800], [x, y, 400], FAST);
    });
    later(player, 13, (s) => {
      const move = Scenes.tileFor(s, [x, y - 7, 0]);
      player.getPacketSender().sendCameraMoveTo(move.getX(), move.getY(), 450, { rate: 1, rate2: 1, heightRelative: false });
    });
    later(player, 17, () => {
      player.getPacketSender().sendCameraReset();
      line(player, ARIS_HEAD, "Good work [name]! I think that will be the last we'll see of him! You'd better come back now.", 590,
        () => leave(player, true));
    });
  }

  /** Back on the tile the player went in from; after the Culinaromancer, the quest completes four ticks later. */
  function leave(player, finished = false) {
    const state = states.get(player);
    if (!state || state.leaving) return;
    state.leaving = true;
    const origin = state.origin;
    Scenes.end(player, false);
    player.moveTo(new Location(...origin));
    if (finished) Scenes.later(player, 4, () => finish(player));
  }

  function finish(player) {
    if (isComplete(player) || player.getAttribute(defeatedAttribute) !== true) return;
    complete(player);
  }

  function useExitPortal(event) {
    if (event.handled || event.objectId !== EXIT_PORTAL || !Scenes.get(event.player) || !states.has(event.player)) return false;
    event.handled = true;
    leave(event.player);
    return true;
  }

  function cancel(player) {
    states.delete(player);
    player.setAttribute(EXIT_ATTRIBUTE, null);
    Scenes.controls(player, false);
    Scenes.fade(player, false);
  }

  function sceneEnded(player, _scene, logout) {
    const state = states.get(player);
    player.setAttribute(EXIT_ATTRIBUTE, null);
    player.getPacketSender().clearHintArrow();
    if (state?.prayerHidden) showPrayerTab(player);
    Scenes.closeFade(player);
    states.delete(player);
    // Killed or logged out after the Culinaromancer died: the quest still completes (on the next login if need be).
    if (!logout && state?.finishing && !state.leaving) Scenes.later(player, 4, () => finish(player));
  }

  /** The quest's logout handler: a logout during the fade, before the copy, keeps the player where they were. */
  function logout(player) {
    if (!states.has(player) || Scenes.get(player)) return;
    states.delete(player);
    player.setAttribute(EXIT_ATTRIBUTE, null);
    Scenes.controls(player, false);
  }

  /**
   * The quest's login handler: a player saved inside the copy comes back on their way-in tile; an older save in the
   * old private room (the real map's 1889-1910, 5345-5366, plane 2) comes back beside the portal; a Culinaromancer
   * killed with the quest not done completes it.
   */
  function recover(player) {
    const exit = player?.getAttribute?.(EXIT_ATTRIBUTE);
    if (Array.isArray(exit) && !states.has(player)) {
      player.setAttribute(EXIT_ATTRIBUTE, null);
      player.moveTo(new Location(...exit));
    } else if (!states.has(player)) {
      const at = player.getLocation?.();
      if (at && at.getZ() === OLD_ROOM.z && at.getX() >= OLD_ROOM.minX && at.getX() <= OLD_ROOM.maxX
        && at.getY() >= OLD_ROOM.minY && at.getY() <= OLD_ROOM.maxY) player.moveTo(new Location(...OLD_ROOM_EXIT));
    }
    if (player.getAttribute(defeatedAttribute) === true && !isComplete(player) && canBegin(player)) complete(player);
  }

  /** "gravestones:grave-location": a death in the dimension leaves the grave on the way-in tile. */
  function graveAtExit(request) {
    const state = states.get(request?.player);
    if (!state || !Scenes.get(request.player)) return;
    const [x, y, z = 0] = state.origin;
    request.tile = { x, y, z };
  }

  function inDimension(player) {
    return states.has(player) && !!Scenes.get(player);
  }

  /** The minion the player is fighting now, if any. */
  function minionOf(player) {
    return inDimension(player) ? states.get(player).minion ?? null : null;
  }

  /** Karamel's casts and Dessourt's magic as each swing is made (capture ticks 927, 1092). */
  function minionSwing({ attacker, target, combatType }) {
    if (!attacker?.isNpc?.() || !target?.isPlayer?.() || minionOf(target) !== attacker) return;
    const { CombatType } = api.core;
    if (attacker.getId() === KARAMEL && combatType === CombatType.MAGIC) {
      attacker.forceChat("Semolina-Go!");
      const manager = target.getSkillManager();
      for (const skill of Skill.values()) {
        if (skill === Skill.HITPOINTS) continue;
        manager.setCurrentLevel(skill, Math.max(0, manager.getCurrentLevel(skill) - 3), true);
      }
      target.setSpecialPercentage?.(0);
      api.core.CombatSpecial?.updateBar?.(target);
      target.setRunEnergy?.(0);
      target.sendMessage("The freezing magic saps your abilities!");
      // The player stands still for two ticks (797-798, 927-928; the stun's own graphic and message are not sent).
      api.core.CombatFactory?.stunTicks?.(target, 2, false, { graphic: null, message: false });
    }
    if (attacker.getId() === DESSOURT && combatType === CombatType.MAGIC) attacker.forceChat("Hssssssssssss");
  }

  /** Is `player` on a tile touching `npc` (of its size)? */
  function beside(npc, player) {
    return player.getLocation().getZ() === npc.getLocation().getZ() && distanceTo(npc, player) === 1;
  }

  /** The free tile beside `npc` nearest the player (the captures land on his near side). */
  function pullTile(npc, player) {
    const at = npc.getLocation(), size = npc.size?.() ?? 1, p = player.getLocation(), z = at.getZ();
    const tiles = [];
    for (let x = at.getX() - 1; x <= at.getX() + size; x++) {
      for (let y = at.getY() - 1; y <= at.getY() + size; y++) {
        const inside = x >= at.getX() && x < at.getX() + size && y >= at.getY() && y < at.getY() + size;
        if (!inside) tiles.push(new Location(x, y, z));
      }
    }
    const distance = (tile) => Math.abs(tile.getX() - p.getX()) + Math.abs(tile.getY() - p.getY());
    tiles.sort((a, b) => distance(a) - distance(b));
    return tiles.find((tile) => !api.core.RegionManager?.blocked?.(tile, null)) ?? null;
  }

  /** The telegrab lands (ticks 164, 176, 259, 271): the player is teleported beside Agrith, if both are still there. */
  function telegrabLands(npc, player) {
    if (minionOf(player) !== npc || npc.isRegistered?.() === false || npc.getHitpoints?.() <= 0) return;
    if (player.getHitpoints?.() <= 0 || beside(npc, player)) return;
    const tile = pullTile(npc, player);
    if (!tile) return;
    const fighting = player.getCombat?.().getTarget?.() === npc;
    player.getMovementQueue?.().reset?.();
    player.moveTo(tile);
    player.performGraphic(new Graphic(PULL_GRAPHIC));
    const at = npc.getLocation();
    api.core.Sounds.playAreaSound({ soundId: PULL_SOUND, source: npc, x: at.getX(), y: at.getY(), level: at.getZ(), radius: 10 });
    // The move drops both fights while the player is being placed; live both carry on (RFD-Finish 164-176: the
    // player's crossbow fires from the new tile with no click, and Agrith casts again), so take them up once placed.
    later(player, 1, () => {
      if (minionOf(player) !== npc || npc.getHitpoints?.() <= 0 || player.getHitpoints?.() <= 0) return;
      if (npc.getCombat().getTarget?.() !== player) npc.getCombat().attack(player);
      if (fighting && player.getCombat().getTarget?.() !== npc) player.getCombat().attack(npc);
    });
  }

  /**
   * Agrith-Na-Na fights as the recording shows: fire blast from where he stands, melee beside the player, and on 1 in 5
   * casts a telegrab that queues no hit and pulls the player beside him when it lands.
   */
  function agrithMethod() {
    const { Animation, CombatFactory, CombatMethod, CombatType, PendingHit, Projectile } = api.core;
    return class AgrithNaNaCombat extends CombatMethod {
      constructor() {
        super();
        this.style = CombatType.MAGIC;
        this.telegrab = false;
        this.landing = 0;
      }

      type() { return this.style; }

      attackDistance() { return AGRITH_ATTACK.range; }

      start(npc, target) {
        this.style = beside(npc, target) ? CombatType.MELEE : CombatType.MAGIC;
        this.telegrab = false;
        if (this.style === CombatType.MELEE) {
          npc.performAnimation(new Animation(AGRITH_ATTACK.melee));
          return;
        }
        this.telegrab = target.isPlayer?.() === true && minionOf(target) === npc && Math.random() < PULL_CHANCE;
        npc.performAnimation(new Animation(AGRITH_ATTACK.magic));
        const p = AGRITH_ATTACK.projectile;
        // RFD-Finish: every blast and telegrab ends at 46 + 10 a tile from his nearest edge (76 at 3 ... 136 at 9).
        this.landing = 46 + 10 * Math.max(1, distanceTo(npc, target));
        Projectile.createProjectile(npc, target, this.telegrab ? TELEGRAB.id : p.id, p.start, this.landing, p.startHeight, p.endHeight)
          .withAngle(p.angle).sendProjectile();
        const at = npc.getLocation();
        api.core.Sounds.playAreaSound({ soundId: this.telegrab ? TELEGRAB.sound : AGRITH_ATTACK.castSound, source: npc,
          x: at.getX(), y: at.getY(), level: at.getZ(), radius: 10 });
        // 96 → 4 ticks, 86 → 4, 116 → 5: the recording's four pulls.
        if (this.telegrab) later(target, Math.round(this.landing / 30) + 1, () => telegrabLands(npc, target));
      }

      hits(npc, target) {
        if (this.telegrab) return []; // the telegrab queues no hit (ticks 160, 172, 254, 266)
        const melee = this.style === CombatType.MELEE;
        const hit = new PendingHit(npc, target, this, melee ? 1 : Math.max(1, Math.ceil(this.landing / 30)));
        CombatFactory.applyStyleDamage(hit, AGRITH_ATTACK.maxHit);
        if (!melee && target.isPlayer?.()) {
          const splashed = hit.isAccurate?.() === false;
          const look = splashed ? AGRITH_ATTACK.splash : AGRITH_ATTACK.impact;
          target.performGraphic(Graphic.delayed(look.graphic, this.landing, look.height));
          if (splashed) target.getPacketSender().sendSoundEffect(AGRITH_ATTACK.splash.sound, 1, this.landing);
        }
        return [hit];
      }
    };
  }

  /** Karamel fights as the recording shows: her freezing cast from where she stands, a hit of 7 when it lands. */
  function karamelMethod() {
    const { Animation, CombatFactory, CombatMethod, CombatType, PendingHit } = api.core;
    return class KaramelCombat extends CombatMethod {
      constructor() {
        super();
        this.style = CombatType.MAGIC;
      }

      type() { return this.style; }

      attackDistance() { return KARAMEL_ATTACK.range; }

      start(npc, target) {
        // The Wiki: beside the player she uses her ranged attack, which does not drain.
        this.style = beside(npc, target) ? CombatType.RANGED : CombatType.MAGIC;
        if (this.style === CombatType.RANGED) {
          npc.performAnimation(new Animation(KARAMEL_ATTACK.ranged.anim));
          return;
        }
        npc.performAnimation(new Animation(KARAMEL_ATTACK.anim));
        const at = npc.getLocation();
        api.core.Sounds.playAreaSound({ soundId: KARAMEL_ATTACK.castSound, source: npc, x: at.getX(), y: at.getY(), level: at.getZ(), radius: 10 });
        if (!target.isPlayer?.()) return;
        const tile = target.getLocation().clone();
        target.performGraphic(Graphic.delayed(KARAMEL_ATTACK.impact.graphic, KARAMEL_ATTACK.impact.delay));
        target.getPacketSender().sendGlobalGraphic(Graphic.delayed(KARAMEL_ATTACK.tileGraphic.graphic, KARAMEL_ATTACK.tileGraphic.delay), tile);
        api.core.Sounds.playAreaSound({ soundId: KARAMEL_ATTACK.impactSound.id, source: npc, x: tile.getX(), y: tile.getY(), level: tile.getZ(),
          radius: 10, delay: KARAMEL_ATTACK.impactSound.delay });
      }

      hits(npc, target) {
        const hit = new PendingHit(npc, target, this, 1);
        if (this.style === CombatType.RANGED) CombatFactory.applyStyleDamage(hit, KARAMEL_ATTACK.ranged.maxHit);
        else CombatFactory.applyStyleDamage(hit, KARAMEL_ATTACK.damage, { minHit: KARAMEL_ATTACK.damage });
        return [hit];
      }
    };
  }

  /** Tiles between `npc`'s nearest edge and `player` (Chebyshev). */
  function distanceTo(npc, player) {
    const at = npc.getLocation(), size = npc.size?.() ?? 1, p = player.getLocation();
    const dx = p.getX() < at.getX() ? at.getX() - p.getX() : Math.max(0, p.getX() - (at.getX() + size - 1));
    const dy = p.getY() < at.getY() ? at.getY() - p.getY() : Math.max(0, p.getY() - (at.getY() + size - 1));
    return Math.max(dx, dy);
  }

  api.persistAttribute(EXIT_ATTRIBUTE, null, { boundToPlace: true });
  api.registerNpcCombatMethodProvider([AGRITH], agrithMethod(), { singleton: false });
  api.registerNpcCombatMethodProvider([KARAMEL], karamelMethod(), { singleton: false });
  api.onObjectInteraction(usePortal);
  api.onObjectInteraction("Portal", { Use: useExitPortal }); // 12356, ObjectIdentifiers.PORTAL_38
  api.onNpcDeath(handleNpcDeath);
  api.onCombatHitPrepare(minionSwing);
  api.onCustomEvent("gravestones:grave-location", graveAtExit);

  return {
    syncVarbits, tally, warned, inDimension, minionOf, logout, recover, usePortal, useExitPortal,
    FLAMBEED, MINIONS, MOTHER_FORMS, BOSS, PORTAL, EXIT_PORTAL,
  };
};

Object.assign(module.exports, { ENTRY_LINES, SUMMON_SAYS, ARIS_WARNING, BOOK_FORMS, ROOM, ARRIVAL, BOOK_TILE, PORTAL, EXIT_PORTAL });
