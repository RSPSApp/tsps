/**
 * Desert Treasure II, Vardorvis' chapter: live's Stranglewood scenes, as rsprox 1703 (lines 37000-83600)
 * shows them. The quest file keeps its rooms and progress; this unit owns what the player sees in
 * between:
 * - the ruins cutscene's steps (14 as it starts, the tendril message and the landing at 1192,3404,
 *   16 as it ends);
 * - the temple's first entry (a fade, 30 then 32, two Strangled and Kasonde 12259 behind them, who
 *   turns to 12258 with 34 once they're dead);
 * - the ritual site, which is the Vardorvis boss plugin's own site and fight (12224, HUD, kill count,
 *   loot), entered behind a fade and the "Vardorvis" title, with 40 as it starts; the Temple key is
 *   an untradeable drop of the kill (42), picked up for 44;
 * - Kasonde taking the key ("You give the key to Kasonde.", 46), then a fade into a new copy of the
 *   temple for the cutscene (Kasonde 12260 come out to meet the player, the camera behind the
 *   player), "Then you leave me no choice..." (48), and a fade into another copy for the fight with
 *   Kasonde 12262 five tiles north ([3971]-[3999]);
 * - the ingredients' guards, a Strangled Boar at the herbs ("Squeee!") and a Strangled Lynx at the
 *   bush ("Hiss!"), who attack as the player reaches for them.
 */
const { setCutsceneInterface } = require("../QuestScenes");

const RUINS_TENDRILS = "<col=e00a19>You disturb some of the Strangler tendrils...</col>";
const RUINS_TENDRIL_SOUND = 1183;
const RUINS_LANDING = [1192, 3404, 0];
/**
 * rsprox 1703's temple, in tiles of the copy (its map starts at 1176,9808): the player lands by the
 * stairs at both entries ([3027], [3959]); the two guards and Kasonde stand in the room south of the
 * Large doors, and he steps a tile west beside the first of them, where he stays once he is freed
 * ([3028], [3055]); back with the key, he is at the player's side of the doors ([3959]); and the
 * player's tile in the copies made for the cutscene and the fight ([3974], [3999]).
 */
const TEMPLE_LANDING = [7, 4];
const TEMPLE_GUARDS = [[12279, 6, 17], [12280, 9, 12]];
const TEMPLE_KASONDE_TRAPPED_TILE = [8, 17];
const TEMPLE_KASONDE_TILE = [7, 17];
const TEMPLE_KASONDE_KEY_TILE = [8, 19];
const TEMPLE_MEETING = [8, 19];
const TEMPLE_KASONDE_FIGHT_TILE = [8, 24];
/**
 * The temple's Large doors, [loc, x, y, face]: the map's own; the pair without Open that live puts in
 * for the cutscene and the fight ([3974], [3999]), until Kasonde falls ([4138]); and the open leaves he
 * walks through ([3978]).
 */
const TEMPLE_DOORS = {
  map: [[48725, 7, 28, 3], [48724, 8, 28, 3]],
  shut: [[48729, 7, 28, 3], [48728, 8, 28, 3]],
  open: [[48727, 7, 27, 0], [48726, 8, 27, 2]],
};
const TEMPLE_DOORS_SOUND = 56;
const KASONDE_TRAPPED = 12259;
const KASONDE_FREED = 12258;
/**
 * rsprox 1703 [3972]-[3983], ticks from the copy and offsets from the player's tile: the cutscene's
 * Kasonde (12260) comes in from 12 north of the player to 4 north, through the Large doors, which open
 * and shut around him; the camera moves to (-2,-7) at height 550 and looks at (1,13) at 350.
 */
const KASONDE_CUTSCENE = { npc: 12260, from: 12, to: 4, move: [-2, -7, 550], look: [1, 13, 350], rates: { rate: 232, rate2: 100 },
  fadeTicks: 2, fadeInTicks: 2, walkTicks: 2, openTicks: 4, shutTicks: 7, talkTicks: 9 };
/** rsprox 1703 [3505]-[3528], the ritual site's cutscene; ticks are from the rocks' fade. */
const ARENA_SCENE = {
  npc: 12228, vardorvisTile: [1128, 3417], face: [-9, 11],
  move: [-9, 1, 670], look: [1, 1, 100], rates: { rate: 232, rate2: 100 },
  arc: { centre: [1, 11], to: [1, -9], height: 670, cycles: 800 },
  fadeTicks: 2, titleTicks: 4, endTicks: 19,
};
const KASONDE_CUTSCENE_STEP = "O69Wrh";
/** rsprox 1703 [2633], [2890]: the guards' overhead lines, in the npc say colour. */
const AMBUSH_RANGE = 6;
/** Kasonde's building's south-east stone chest, "Dt2 Stranglewood Stinkbomb Chest" (cache loc 49550). */
const STINK_BOMB_CHEST = 49550;
const STINK_BOMB_CHEST_TILE = [1196, 3404];
const STINK_BOMBS_PER_SEARCH = 5; // ours: the Wiki says only "some"
const STINK_BOMB_RANGE = 10;
const CHEST_SEARCH_ANIM = 827;
const CHEST_FOUND_SOUND = 2582;
/** The Strangled of the forest and the temple (cache 12268-12290), as Infection.DesertTreasureII.js. */
const STRANGLED_IDS = new Set(Array.from({ length: 23 }, (_, i) => 12268 + i));
const AMBUSH = {
  herb: { npc: 12289, say: "<col=ff7373>Squeee!</col>", offset: [-1, -4] },
  berries: { npc: 12290, say: "<col=ff7373>Hiss!</col>", offset: [3, 0] },
};

const { onTheWay, watchScene } = require("../../world/Landing");
const { sceneLayers } = require("../../world/AtmosphereOverlay");

module.exports = function createStranglewood(api, ctx) {
  const { I, N, keys, inChapter, has, syncNativeProgress, markBossStarted, showChapterTitle, openAfterLanding, ghorrock, spawned, nextTicks } = ctx;
  const progress = (p) => Number(p.getAttribute(keys.VARDORVIS_PROGRESS)) || 0;
  const owned = (p) => {
    let npcs = spawned().get(p);
    if (!npcs) spawned().set(p, npcs = {});
    return npcs;
  };

  // ------------------------------------------------------------------ dt2_stranglewood steps

  /**
   * A live value between two saved steps (the ruins cutscene's 14, the hideout's 20, the temple's
   * 30/32, the key's 46): it holds only while VARDORVIS_PROGRESS stays where it was set.
   */
  const STEP = "desert-treasure-ii:stranglewood-step";
  function setStep(p, value) {
    p.setAttribute(STEP, `${progress(p)}:${value}`);
    syncNativeProgress(p);
  }
  function stepValue(p) {
    const [at, value] = String(p.getAttribute(STEP) ?? "").split(":").map(Number);
    return at === progress(p) ? value || 0 : 0;
  }
  /** Saved: the key went to Kasonde (46) and the argument hasn't ended yet. */
  const KEY_GIVEN = "desert-treasure-ii:temple-key-given";
  function keyGiven(p) {
    return progress(p) === 18 && (stepValue(p) >= 46 || p.getAttribute(KEY_GIVEN) === true);
  }

  // ------------------------------------------------------------------ the ruins

  /** The ruins cutscene's actions (carnifex-maximus-vardorvis-entering-the-stranglewood-ruins). */
  function ruinsAction(p, stepId) {
    if (!inChapter(p, "vardorvis") || progress(p) !== 6) return false;
    if (stepId === "jpx35M") {
      setStep(p, 14); // rsprox 1703 [2043]
      return true;
    }
    if (stepId === "_BZGaE") {
      // rsprox 1703 [2055-2059]: the tendril message and sound, then the hop over the barricade.
      p.sendMessage(RUINS_TENDRILS);
      p.getPacketSender().sendSound(RUINS_TENDRIL_SOUND, 0, 0);
      p.moveTo(new api.core.Location(...RUINS_LANDING));
      return true;
    }
    if (stepId === "o497df") {
      // rsprox 1703 [2070]: 14 -> 16 as the cutscene ends, beside Kasonde at 1191,3404.
      p.setAttribute(keys.STRANGLEWOOD_CITY_ENTERED, true);
      ctx.infection?.reset(p); // the infection back to 0 as well
      if (p.getLocation().getX() !== RUINS_LANDING[0] || p.getLocation().getY() !== RUINS_LANDING[1]) {
        p.moveTo(new api.core.Location(...RUINS_LANDING));
      }
      syncNativeProgress(p);
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ the temple

  /** The temple's first entry (progress 12): the two guards and Kasonde trapped behind them. */
  function guardTemple(p, area) {
    const npcs = owned(p);
    const spawn = (id, x, y) => {
      const npc = api.core.NPC.create(id, area.tile(x, y, 0));
      npc.setOwner?.(p);
      npc.setOwnerOnly?.(true);
      npc.__skipDefaultRespawn = true;
      area.add(npc);
      api.core.World.getAddNPCQueue().push(npc);
      return npc;
    };
    npcs.templeEnemies = TEMPLE_GUARDS.map(([id, x, y]) => {
      const npc = spawn(id, x, y);
      npc.__dt2TempleEnemy = true;
      return npc;
    });
    if (!npcs.templeKasonde?.isRegistered?.()) {
      const kasonde = npcs.templeKasonde = spawn(KASONDE_TRAPPED, ...TEMPLE_KASONDE_TRAPPED_TILE);
      nextTicks(p, 1, () => kasonde.getMovementQueue?.()?.walkStep?.(TEMPLE_KASONDE_TILE[0] - TEMPLE_KASONDE_TRAPPED_TILE[0], 0));
    }
    // rsprox 1703 [3027]: 28 -> 30 -> 32 in one tick.
    setStep(p, 30);
    setStep(p, 32);
  }

  /** Both guards dead: Kasonde turns (12259 -> 12258) and 32 -> 34, with no message (rsprox 1703 [3055]). */
  function templeCleared(p) {
    const kasonde = owned(p).templeKasonde;
    if (kasonde?.isRegistered?.()) kasonde.setNpcTransformationId?.(KASONDE_FREED);
    syncNativeProgress(p);
  }

  /** Where Kasonde stands as the player comes into the temple: freed, waiting for the key, or in the fight and after it. */
  function templeKasondeTile(p) {
    const at = progress(p);
    return at >= 19 ? TEMPLE_KASONDE_FIGHT_TILE : at === 18 ? TEMPLE_KASONDE_KEY_TILE : TEMPLE_KASONDE_TILE;
  }

  /** Puts one of TEMPLE_DOORS' pairs in a copy of the temple, in place of the pair that is there. */
  function setTempleDoors(area, leaves) {
    if (area.isDestroyed()) return;
    const { GameObject, ObjectManager } = api.core;
    const shown = area.templeDoors ?? TEMPLE_DOORS.map.map(([id, x, y]) => area.resolveObject(id, area.tile(x, y, 0)));
    for (const leaf of shown) if (leaf) ObjectManager.deregister(leaf, true);
    area.templeDoors = leaves.map(([id, x, y, face]) => {
      const leaf = new GameObject(id, area.tile(x, y, 0), 0, face, area);
      ObjectManager.register(leaf, true);
      return leaf;
    });
  }

  /**
   * "Maybe it opens these doors...": the Large doors are locked until Kasonde has been through them with the
   * Temple key and lost his fight. Nothing recorded opens them earlier, so there is no line for it.
   */
  function keepTempleLocked(event) {
    const p = event?.player;
    if (p && progress(p) < 20 && TEMPLE_DOORS.map.some(([id]) => id === event.objectId)) event.handled = true;
  }

  // ------------------------------------------------------------------ the ritual site

  const arenaScenes = new WeakMap(); // player -> whether they are still on the way in
  /**
   * Climbing into the ritual site with the serum drunk (or back for a lost key), rsprox 1703
   * [3505-3528]: a fade, then the cutscene of Vardorvis (12228) standing in the site while the camera
   * swings around him and the "Vardorvis" title shows; another fade, and the player lands at the
   * site's arrival with the boss plugin's Vardorvis (12224) risen, 38 -> 40.
   * Live plays the pan in its own copy; ours plays it over the real site (the site's copy is made
   * from it), with the camera placed from 12228's tile: moveto (-9,+1) at 670, lookat (+1,+1) at 100,
   * then moveto_arc around (+1,+11) to (+1,-9) at 670 over 800 client cycles. That 12228 stands on
   * the boss tile is ours. A return for a lost key goes straight in.
   */
  function enterArena(p) {
    const at = progress(p);
    if (!inChapter(p, "vardorvis")) return false;
    // Wiki: "If you die at the same time as Vardorvis or die before picking up the key, it can still
    // be found by searching the rocks." So can a key lost later, until Kasonde has it.
    if ((at === 17 || at === 18) && !has(p, I.TEMPLE_KEY_3) && !keyGiven(p)) {
      if (p.getInventory().getFreeSlots() < 1) {
        p.sendMessage("You need inventory space for the Temple key.");
        return true;
      }
      p.getInventory().adds(I.TEMPLE_KEY_3, 1);
      if (at === 17) {
        p.setAttribute(keys.VARDORVIS_PROGRESS, 18);
        syncNativeProgress(p);
      }
      p.sendMessage("You search the rocks and recover the Temple key.");
      return true;
    }
    if (at !== 16) return false;
    // Another click on the rocks while the scene plays starts nothing; whoever left it is let in anew.
    if (arenaScenes.get(p)?.()) return true;
    p.getMovementQueue?.().reset?.();
    const stillComing = onTheWay(p);
    arenaScenes.set(p, stillComing);
    const screen = sceneLayers(p, ghorrock.fadeOut(p));
    nextTicks(p, ARENA_SCENE.fadeTicks, () => {
      // Teleported out or dead meanwhile: the rocks take them again, and the screen opens.
      if (!stillComing()) return ghorrock.reopen(p, screen.black());
      setCutsceneInterface(p, true);
      const [vx, vy] = ARENA_SCENE.vardorvisTile;
      const vardorvis = api.core.NPC.create(ARENA_SCENE.npc, new api.core.Location(vx, vy, 0));
      vardorvis.setOwner?.(p);
      vardorvis.setOwnerOnly?.(true);
      vardorvis.__skipDefaultRespawn = true;
      vardorvis.setPositionToFace?.(new api.core.Location(vx + ARENA_SCENE.face[0], vy + ARENA_SCENE.face[1], 0));
      api.core.World.getAddNPCQueue().push(vardorvis);
      owned(p).arenaSceneVardorvis = vardorvis;
      let over = false;
      const end = () => {
        over = true;
        if (arenaScenes.get(p) === stillComing) arenaScenes.delete(p);
        if (vardorvis.isRegistered?.()) api.removeNpc?.(vardorvis);
        if (owned(p).arenaSceneVardorvis === vardorvis) owned(p).arenaSceneVardorvis = null;
        setCutsceneInterface(p, false);
        p.getPacketSender().sendCameraReset?.();
      };
      const step = (ticks, action) => nextTicks(p, ticks, () => {
        if (over) return;
        if (stillComing()) return action();
        end();
        ghorrock.reopen(p, screen.black());
      });
      // Asked every tick, so whoever leaves the scene gets their own camera and tabs back at once, not at its end.
      const watch = () => step(1, watch);
      watch();
      step(1, () => {
        const sender = p.getPacketSender();
        sender.sendCameraMoveTo?.(vx + ARENA_SCENE.move[0], vy + ARENA_SCENE.move[1], ARENA_SCENE.move[2], ARENA_SCENE.rates);
        sender.sendCameraLookAt?.(vx + ARENA_SCENE.look[0], vy + ARENA_SCENE.look[1], ARENA_SCENE.look[2], ARENA_SCENE.rates);
      });
      step(2, () => {
        const { centre, to, height, cycles } = ARENA_SCENE.arc;
        p.getPacketSender().sendCameraMoveArc?.(vx + centre[0], vy + centre[1], vx + to[0], vy + to[1], height, cycles);
        screen.show(() => ghorrock.fadeIn(p));
      });
      step(ARENA_SCENE.titleTicks, () => showChapterTitle(p, "Vardorvis", { screen }));
      step(ARENA_SCENE.endTicks, () => screen.darken(() => ghorrock.fadeOut(p)));
      step(ARENA_SCENE.endTicks + ARENA_SCENE.fadeTicks, () => {
        end();
        enterSite(p, screen.black());
      });
    });
    return true;
  }

  function enterSite(p, black) {
    const request = { player: p, session: null, handled: false };
    api.emitCustomEvent("vardorvis:quest-enter", request);
    if (!request.session) {
      openAfterLanding(p, black);
      return;
    }
    p.setAttribute(keys.ATTR_VARDORVIS_AREA, request.session.area);
    markBossStarted(p, "vardorvis");
    syncNativeProgress(p);
    openAfterLanding(p, black);
  }

  /** rsprox 1703 [3754]: the kill sends 40 -> 42; the boss plugin has already counted it. */
  function questKilled({ player: p }) {
    if (!p || !inChapter(p, "vardorvis") || progress(p) !== 16) return;
    p.setAttribute(keys.VARDORVIS_PROGRESS, 17);
    p.setAttribute(keys.ATTR, null);
    syncNativeProgress(p);
  }

  /** rsprox 1703 [3759]: "<col=ef1020>Untradeable drop: Temple key</col>", ahead of the loot. */
  function templeKeyDrop({ player: p, npcId, drops }) {
    if (npcId !== N.VARDORVIS_2 || !p || !Array.isArray(drops) || !inChapter(p, "vardorvis")) return;
    const at = progress(p);
    if (at !== 16 && !(at === 17 && !has(p, I.TEMPLE_KEY_3))) return;
    drops.unshift({ itemId: I.TEMPLE_KEY_3, amount: 1 });
  }

  /** The site the player is in, while it lasts. */
  function arenaOf(p) {
    const area = p.getAttribute(keys.ATTR_VARDORVIS_AREA);
    return area && !area.isDestroyed?.() ? area : null;
  }

  // ------------------------------------------------------------------ Kasonde and the key

  /** carnifex-maximus-vardorvis-entering-the-temple-after-defeating-vardorvis, as live plays it. */
  function keyAction(event) {
    const p = event.player;
    if (!inChapter(p, "vardorvis") || progress(p) !== 18) return false;
    if (event.stepId !== "icxaam") return false;
    // rsprox 1703 [3971]: objectbox (193) with the key, and 44 -> 46.
    if (has(p, I.TEMPLE_KEY_3)) p.getInventory().deleteNumber(I.TEMPLE_KEY_3, 1);
    event.box = { items: [I.TEMPLE_KEY_3] };
    p.setAttribute(KEY_GIVEN, true);
    setStep(p, 46);
    return true;
  }

  /** "Then you leave me no choice..." sends 46 -> 48 (rsprox 1703 [3997]). */
  function keyLine(event) {
    const p = event.player;
    if (!inChapter(p, "vardorvis") || progress(p) !== 18 || event.text !== "Then you leave me no choice...") return false;
    // The line event fires as the chain is built; 48 goes out as the line shows.
    const previous = event.before;
    event.before = () => { previous?.(); setStep(p, 48); };
    return true;
  }

  /**
   * "A cutscene plays. Kasonde exits the locked doors and approaches you." (rsprox 1703 [3972]-[3983]):
   * a fade, a new copy of the temple with the cutscene on and the camera set, the fade lifts two
   * ticks on, and the argument starts nine ticks after the move.
   */
  function kasondeCutscene(event) {
    const p = event.player;
    const stillComing = onTheWay(p);
    if (event.stepId !== KASONDE_CUTSCENE_STEP || !inChapter(p, "vardorvis") || progress(p) !== 18 || !ctx.copyTemple) return false;
    event.wait = (resume) => {
      p.getMovementQueue?.().reset?.();
      const screen = ghorrock.blackout(p);
      nextTicks(p, KASONDE_CUTSCENE.fadeTicks, () => {
        if (!stillComing()) { // a teleport cast before the fade
          p.getDialogueManager().reset();
          screen.lift(false);
          return;
        }
        const area = ctx.copyTemple(p);
        const there = onTheWay(p), playing = () => p.__dt2KasondeScene === true && !area.isDestroyed() && there();
        setCutsceneInterface(p, true);
        const at = (dx, dy) => area.tile(TEMPLE_MEETING[0] + dx, TEMPLE_MEETING[1] + dy, 0);
        p.setPositionToFace?.(at(0, 1));
        const kasonde = api.core.NPC.create(KASONDE_CUTSCENE.npc, at(0, KASONDE_CUTSCENE.from));
        kasonde.setOwner?.(p);
        kasonde.setOwnerOnly?.(true);
        kasonde.__skipDefaultRespawn = true;
        kasonde.setPositionToFace?.(at(0, 0));
        kasonde.setScriptedMovement?.(true);
        area.add(kasonde);
        api.core.World.getAddNPCQueue().push(kasonde);
        owned(p).cutsceneKasonde = kasonde;
        p.__dt2KasondeScene = true; // the quest's inDt2Scene
        const sender = p.getPacketSender();
        const x = (tile) => tile.getX?.() ?? tile.x, y = (tile) => tile.getY?.() ?? tile.y;
        const move = at(KASONDE_CUTSCENE.move[0], KASONDE_CUTSCENE.move[1]), look = at(KASONDE_CUTSCENE.look[0], KASONDE_CUTSCENE.look[1]);
        sender.sendCameraMoveTo?.(x(move), y(move), KASONDE_CUTSCENE.move[2], KASONDE_CUTSCENE.rates);
        sender.sendCameraLookAt?.(x(look), y(look), KASONDE_CUTSCENE.look[2], KASONDE_CUTSCENE.rates);
        nextTicks(p, KASONDE_CUTSCENE.fadeInTicks, () => screen.lift(playing()));
        nextTicks(p, KASONDE_CUTSCENE.walkTicks, () => kasonde.getMovementQueue?.()?.walkStep?.(0, KASONDE_CUTSCENE.to - KASONDE_CUTSCENE.from));
        nextTicks(p, KASONDE_CUTSCENE.openTicks, () => {
          if (!playing()) return;
          setTempleDoors(area, TEMPLE_DOORS.open);
          ghorrock.sound(p, TEMPLE_DOORS_SOUND);
        });
        nextTicks(p, KASONDE_CUTSCENE.shutTicks, () => setTempleDoors(area, TEMPLE_DOORS.shut));
        nextTicks(p, KASONDE_CUTSCENE.talkTicks, () => {
          if (!playing()) return;
          resume();
          // His last word starts the fight. No click closes his talk; should anything else, he stands by the doors again and tells it anew (ours).
          watchScene(p, nextTicks, {
            over: () => p.__dt2KasondeScene !== true || area.isDestroyed() || progress(p) !== 18, there, talking: () => true,
            letGo(here) {
              leaveCutscene(p);
              if (here) ctx.spawnTempleKasonde(p, area);
            },
          });
        });
      });
    };
    return true;
  }

  /** The player left the temple (a teleport cast before it) or died with the cutscene still playing: its chat, camera and Kasonde go. */
  function leaveCutscene(p) {
    if (p.__dt2KasondeScene !== true) return;
    const kasonde = owned(p).cutsceneKasonde;
    if (kasonde?.isRegistered?.()) api.removeNpc?.(kasonde);
    owned(p).cutsceneKasonde = null;
    p.__dt2KasondeScene = false;
    p.getDialogueManager().reset();
    p.getPacketSender().sendInterfaceRemoval();
    setCutsceneInterface(p, false);
    p.getPacketSender().sendCameraReset();
  }

  /** "Then you leave me no choice..." ends the cutscene; the fight's Kasonde (12262) stands five north (rsprox 1703 [3997]-[3999]). */
  function kasondeFight(p, spawnBoss) {
    p.getMovementQueue?.().reset?.();
    const stillComing = onTheWay(p), screen = ghorrock.blackout(p);
    nextTicks(p, KASONDE_CUTSCENE.fadeTicks, () => {
      if (!stillComing()) return screen.lift(false); // left: the fight waits for the next visit
      const previous = owned(p).cutsceneKasonde;
      if (previous?.isRegistered?.()) api.removeNpc?.(previous);
      owned(p).cutsceneKasonde = null;
      p.__dt2KasondeScene = false;
      const area = ctx.copyTemple(p);
      setCutsceneInterface(p, false);
      p.getPacketSender().sendCameraReset?.();
      p.setPositionToFace?.(area.tile(...TEMPLE_KASONDE_FIGHT_TILE, 0));
      spawnBoss(area);
      screen.lift();
    });
  }

  // ------------------------------------------------------------------ the ingredients' guards

  /**
   * The herbs and the bush are each guarded (rsprox 1703 [2627-2637], [2886-2896]): reaching for one
   * wakes its guard, who says its line and attacks, and the pick goes on regardless. Ours: the guard
   * rises beside it as the player reaches (live's already stands there, out of view).
   */
  function ambush(p, which, location) {
    const npcs = owned(p);
    const key = `${which}Guard`;
    if (npcs[key]?.isRegistered?.() && npcs[key].getHitpoints?.() > 0) return;
    const { npc, say, offset } = AMBUSH[which];
    const at = new api.core.Location(location.x + offset[0], location.y + offset[1], 0);
    // The world's own guard (npc-spawns: the boar at 1154,3444, the lynx at 1128,3321) when it is
    // up and free, as live wakes the one standing there; one of our own only while it is down.
    const standing = (p.getLocalNpcs?.() ?? []).find((n) => n?.getId?.() === npc && n.getHitpoints?.() > 0
      && n.getLocation?.()?.getDistance?.(at) <= AMBUSH_RANGE && !n.getCombat?.()?.getTarget?.());
    let guard = standing;
    if (!guard) {
      guard = api.core.NPC.create(npc, at);
      guard.setOwner?.(p);
      guard.setOwnerOnly?.(true);
      guard.__skipDefaultRespawn = true;
      api.core.World.getAddNPCQueue().push(guard);
    }
    npcs[key] = guard;
    nextTicks(p, 1, () => {
      if (!guard.isRegistered?.()) return;
      guard.forceChat?.(say);
      guard.getCombat?.()?.attack?.(p);
    });
  }

  // ------------------------------------------------------------------ the first pursuer meeting

  /**
   * Back at the vault with the first medallion (rsprox 1703 [4258-4297]): a fade, the Mysterious
   * Figure (12298) waiting by the door, the conversation, then she leaves (anim 714, spot anim 111,
   * sound 200), the meeting counts (dt2 50 -> 52) and the player stands at 3499,2971, outside: the
   * vault opens on the next click. Ours plays it on the real map, not in a copy.
   */
  const FIGURE = 12298;
  const FIGURE_TILE = [3506, 2971, 0];
  const MEETING_EXIT = [3499, 2971, 0];
  const FIGURE_EXIT = { anim: 714, animDelay: 18, spot: 111, spotDelay: 19, spotHeight: 92, sound: 200, soundDelay: 18 };
  const MEETING_PENDING = "desert-treasure-ii:first-medallion-meeting-pending";
  /**
   * From the click on the vault's door until her last word. The recording takes the side tabs, the minimap and every option on
   * NPCs, objects and items for that long (1703, 4268 to 4297); nobody tries to close her talk there, so that nothing does is ours.
   */
  const inMeeting = (p) => p.getAttribute(MEETING_PENDING) === true;
  function startPursuerMeeting(p, { talk, setCutscene }) {
    if (inMeeting(p)) return; // a second click on the door, under the black
    const previous = owned(p).meetingFigure;
    if (previous?.isRegistered?.()) api.removeNpc(previous);
    p.setAttribute(MEETING_PENDING, true);
    p.getMovementQueue?.().reset?.();
    const stillComing = onTheWay(p), screen = ghorrock.blackout(p);
    let figure = null, over = false, talking = false;
    const step = (ticks, action) => nextTicks(p, ticks, () => {
      if (over) return;
      // The death (or logout) handler cleared the pending flag under the black: this scene's own black still opens (its `lift` holds nothing else's).
      if (!inMeeting(p)) { over = true; screen.lift(false); return; }
      // Whatever closes a window closes her talk too. It turns its pages within a tick, and her last word ends the meeting itself.
      if (stillComing() && !(talking && p.getDialogueManager().isActive() === false)) return action();
      // Teleported out, dead or without her talk meanwhile: she waits for the next visit.
      over = true;
      p.setAttribute(MEETING_PENDING, false);
      if (figure?.isRegistered?.()) api.removeNpc(figure);
      owned(p).meetingFigure = null;
      p.getDialogueManager().reset();
      p.getPacketSender().sendInterfaceRemoval();
      setCutscene(p, false);
      screen.lift(false);
    });
    // Asked every tick until her last word, as a teleport cast in the black lands during the talk: the screen, the tabs and the
    // minimap are theirs at once.
    const watch = () => step(1, watch);
    watch();
    step(2, () => {
      setCutscene(p, true);
      figure = api.spawnNpc?.({ id: FIGURE, x: FIGURE_TILE[0], y: FIGURE_TILE[1], z: FIGURE_TILE[2], wanderRadius: 0, owner: p, ownerOnly: true });
      owned(p).meetingFigure = figure;
      figure?.setPositionToFace?.(p.getLocation?.());
      screen.lift();
      talk(p, N.MYSTERIOUS_FIGURE_2, "carnifex-maximus-vardorvis-returning-the-first-medallion");
      talking = true;
    });
  }
  function endPursuerMeeting(p, stepId, { countMeeting, setCutscene }) {
    if (stepId !== "NoRYcT" || !p.getAttribute(MEETING_PENDING)) return false;
    p.setAttribute(MEETING_PENDING, false);
    const figure = owned(p).meetingFigure;
    // rsprox 1703 [4290]: anim 714 (delay 18), spot anim 111 (delay 19, height 92), sound 200 (delay 18).
    figure?.performAnimation?.(new api.core.Animation(FIGURE_EXIT.anim, FIGURE_EXIT.animDelay));
    figure?.performGraphic?.(api.core.Graphic.delayed(FIGURE_EXIT.spot, FIGURE_EXIT.spotDelay, FIGURE_EXIT.spotHeight));
    ghorrock.sound(p, FIGURE_EXIT.sound, FIGURE_EXIT.soundDelay);
    const stillThere = onTheWay(p), screen = sceneLayers(p);
    nextTicks(p, 2, () => {
      if (figure?.isRegistered?.()) api.removeNpc(figure);
      owned(p).meetingFigure = null;
      countMeeting(p);
      if (stillThere()) screen.darken(() => ghorrock.fadeOut(p));
      nextTicks(p, 2, () => {
        setCutscene(p, false);
        if (!stillThere()) return ghorrock.reopen(p, screen.black());
        p.moveTo(new api.core.Location(...MEETING_EXIT));
        screen.show(() => ghorrock.fadeIn(p));
      });
    });
    return true;
  }

  // ------------------------------------------------------------------ stink bombs

  /**
   * The south-east stone chest in Kasonde's building (49550 at 1196,3404). Wiki (Desert Treasure II -
   * The Fallen Empire, Breaking The Stranglehold): "take some stink bombs from the south-east stone
   * chest"; Update:Desert Treasure II - Tweaks and Drop Rates: "Within this chest you'll find some Stink
   * bombs". No capture has it: the search is the hideout's open chests' (anim 827, "You search through
   * the chest...", the find and sound 2582 the next tick); how many, and the find's wording, are ours.
   */
  function searchStinkBombChest(event) {
    const { player: p, objectId, location } = event;
    if (objectId !== STINK_BOMB_CHEST || location?.x !== STINK_BOMB_CHEST_TILE[0] || location?.y !== STINK_BOMB_CHEST_TILE[1]) return false;
    if (!inChapter(p, "vardorvis") || !p.getAttribute(keys.STRANGLEWOOD_CITY_ENTERED)) return false;
    if (!has(p, I.STINK_BOMB) && p.getInventory().getFreeSlots() < 1) {
      p.sendMessage("You don't have enough inventory space to hold that item.");
      return true;
    }
    p.performAnimation?.(new api.core.Animation(CHEST_SEARCH_ANIM));
    p.sendMessage("You search through the chest...");
    nextTicks(p, 1, () => {
      if (!has(p, I.STINK_BOMB) && p.getInventory().getFreeSlots() < 1) return;
      p.getInventory().adds(I.STINK_BOMB, STINK_BOMBS_PER_SEARCH);
      p.sendMessage("Inside you find some <col=06600c>Stink bombs</col>.");
      ghorrock.sound(p, CHEST_FOUND_SOUND);
    });
    return true;
  }

  /**
   * Stink bomb "Set-off" (Wiki, Stink bomb): "You set off a stink bomb. It smells as bad as you'd
   * expect."; it "will attract the nearest strangled to the location it was set off", within ten
   * squares (a 21x21 area centred on the bomb). The Strangled drops its fight and walks there.
   */
  function setOffStinkBomb(event) {
    const p = event.player;
    if (event.itemId !== I.STINK_BOMB || !has(p, I.STINK_BOMB)) return false;
    p.getInventory().deleteNumber(I.STINK_BOMB, 1);
    p.sendMessage("You set off a stink bomb. It smells as bad as you'd expect.");
    const at = p.getLocation();
    const distance = (npc) => {
      const l = npc.getLocation?.();
      return l && l.getZ() === at.getZ() ? Math.max(Math.abs(l.getX() - at.getX()), Math.abs(l.getY() - at.getY())) : Infinity;
    };
    const strangled = (p.getLocalNpcs?.() ?? [])
      .filter((npc) => STRANGLED_IDS.has(npc?.getId?.()) && npc.getHitpoints?.() > 0 && distance(npc) <= STINK_BOMB_RANGE)
      .sort((a, b) => distance(a) - distance(b))[0];
    if (!strangled) return true;
    strangled.getCombat?.()?.reset?.();
    strangled.setMobileInteraction?.(null);
    strangled.getMovementQueue?.()?.reset?.();
    api.core.PathFinder?.calculateWalkRoute?.(strangled, at.getX(), at.getY());
    return true;
  }

  api.onCustomEvent("vardorvis:quest-killed", questKilled);
  api.onCustomEvent("npc-drops:roll", templeKeyDrop);
  api.onCustomEvent("door:toggle", keepTempleLocked);
  api.onObjectInteraction("Stone chest", { Search: searchStinkBombChest });
  api.onItemAction("Stink bomb", { "Set-off": setOffStinkBomb });

  return {
    STEP, KEY_GIVEN, setStep, stepValue, keyGiven, inCutscene: (p) => p.__dt2KasondeScene === true,
    leaveCutscene, ruinsAction, guardTemple, templeCleared, templeKasondeTile, setTempleDoors, TEMPLE_LANDING, TEMPLE_MEETING, TEMPLE_DOORS,
    enterArena, arenaOf, keyAction, keyLine, kasondeCutscene, kasondeFight, ambush, startPursuerMeeting, inMeeting, endPursuerMeeting,
  };
};
