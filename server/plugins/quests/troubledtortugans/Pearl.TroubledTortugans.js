/**
 * The Little Pearl (RSProx 235/3456 ticks 2418-2589): disembarking at its mooring plays the
 * arrival cutscene (the red-sailed ship leaving while Korel, Hubber and Root fight), then the
 * Shellbane fight in the player's own copy of the island, and the elders' talk after it.
 *
 * Stages: 36 the cutscene, 38 the fight, 40 the gryphon dead. The gryphon's specials are the
 * Shellbane boss's (bosses/shellbane), asked for by "shellbane-gryphon:quest-fight".
 */
const StaticShips = require("../../skills/sailing/StaticShips.Sailing");
const CameraShake = require("../../interface/CameraShake.plugin");

const DOCK = "the_little_pearl";
const MOORING = { x: 3354, y: 2216 };
const LANDING = [3354, 2214, 0];
const BOUNDS = [[3320, 3400, 2160, 2250, 0]];
const SCENE_NAME = "Little Pearl";
// While the gryphon lives the mooring is Escape / Quick-escape (tt_pearl_mooring_point_fight).
const FIGHT_MOORING = { id: 58444, x: MOORING.x, y: MOORING.y, type: 10, face: 2 };

const GRYPHON_ID = 15010; // tt_pearl_gryphon
const SAILOR_ID = 15001; // tt_pearl_cutscene_sailor
const ELDERS = [
  { key: "korel", id: 14999, doneId: 15000, cutscene: [3352, 2211], fight: [3351, 2210], done: [3360, 2212], reach: [-1, 3] },
  { key: "hubber", id: 15004, doneId: 15005, cutscene: [3359, 2213], fight: [3359, 2210], done: [3358, 2208], reach: [4, 2] },
  { key: "root", id: 15007, doneId: 15008, cutscene: [3361, 2208], fight: [3358, 2207], done: [3360, 2211], reach: [4, 0] },
];
const GRYPHON_CUTSCENE_AT = [3356, 2208];
const GRYPHON_AT = [3353, 2207];

const SHIP_ID = "tt_red_sail_ship";
const SAILOR_DECK = { x: 3, y: 19 };
const SHIP_ANGLE = 1024; // bow north
const SHIP_STEP = 256; // fine units a tick, due north
const SHIP_LAST_TICK = 29;

const STAGE_BRIEFED = 34;
const STAGE_CUTSCENE = 36;
const STAGE_FIGHT = 38;
const STAGE_DEAD = 40;
const SAILING_LEVEL = 45;

const STAFF_ANIMATION = 12596; // tortugan_staff_stab
const GRYPHON_SLAM_ANIMATION = 12552; // gryphon_boss_melee_attack01
const ELDER_ATTACK_TICKS = 5;
const ELDER_MAX_HIT = 7; // the hits the elders landed ran 1-7
const ELDER_HP_FLOOR = 20; // Wiki: the Tortugans can bring it down to 20 hitpoints, no lower
const MUSIC_WHAT_THE_SHELL = 842;
const ASHORE_TICKS = 2;
const VICTORY_LINE = "Excellent work! The beast is well and truly dead!";
const CUTSCENE_LINE = "What's all that about?";
const BOARD_SOUND = 10754;

module.exports = function createTortugansPearl({ api, Scenes, getQuest }) {
  const {
    Animation, DialogueChainBuilder, HitDamage, HitMask, Location, ObjectManager, PlayerDialogue, Sailing, Skill,
  } = api.core;
  const states = new WeakMap();
  const arriving = new WeakSet();

  const stateOf = (player) => states.get(player) ?? null;
  const inPearl = (location) => BOUNDS.some(([minX, maxX, minY, maxY, z]) => location.getZ() === z
    && location.getX() >= minX && location.getX() <= maxX && location.getY() >= minY && location.getY() <= maxY);
  const tile = ([x, y]) => [x, y, 0];

  // ==========================================================================
  // The scene
  // ==========================================================================

  function openPearl(player) {
    const state = { phase: "opening", elders: {}, boss: null, fight: null, ship: null, mooring: null, ticks: 0 };
    state.scene = Scenes.open(player, SCENE_NAME, BOUNDS, {
      canTeleport: () => (stateOf(player)?.phase === "cutscene" ? false : null),
      multi: true,
      musicTrack: MUSIC_WHAT_THE_SHELL,
      process: (mobile) => { if (mobile === player) tick(player); },
      beforeEnd: () => dispose(player, state),
    });
    states.set(player, state);
    return state;
  }

  function dispose(player, state) {
    state.fight?.stop();
    state.fight = null;
    disposeShip(state);
    if (state.phase === "cutscene") Scenes.restoreTabs?.(player);
    if (states.get(player) === state) states.delete(player);
  }

  function disposeShip(state) {
    if (state.ship) StaticShips.dispose(state.ship);
    state.ship = null;
  }

  function spawnElders(state, positions, done = false) {
    for (const elder of ELDERS) {
      if (state.elders[elder.key]) Scenes.removeActor(state.scene, state.elders[elder.key]);
      state.elders[elder.key] = Scenes.actor(state.scene, done ? elder.doneId : elder.id, tile(elder[positions]), GRYPHON_AT);
    }
  }

  function spawnGryphon(state, at) {
    if (state.boss) Scenes.removeActor(state.scene, state.boss);
    state.boss = Scenes.actor(state.scene, GRYPHON_ID, tile(at), [LANDING[0], LANDING[1]]);
    return state.boss;
  }

  function stab(state) {
    for (const npc of Object.values(state.elders)) npc?.performAnimation?.(new Animation(STAFF_ANIMATION));
  }

  // ==========================================================================
  // Arrival
  // ==========================================================================

  /** Disembarking at the Pearl's mooring while the gryphon is still to be dealt with. */
  function beforeMooring(event) {
    const { player, object, option } = event;
    // The packet's option is lower-cased.
    if (event.handled || option?.toLowerCase() !== "disembark" || !object) return;
    const at = object.getLocation();
    if (at.getX() !== MOORING.x || at.getY() !== MOORING.y) return;
    const quest = getQuest();
    const stage = quest.getStage(player);
    if (quest.isComplete(player) || stage < STAGE_BRIEFED || stage > STAGE_FIGHT) return;
    // Anything Sailing would refuse is left to its own handler.
    if (player.getSkillManager().getMaxLevel(Skill.SAILING) < SAILING_LEVEL) return;
    if (!Sailing.instanceAboard(player) || !Sailing.boatNearDock(player, DOCK)) return;
    event.handled = true;
    comeAshore(player);
  }

  function comeAshore(player) {
    if (arriving.has(player)) return;
    arriving.add(player);
    Scenes.fade(player, true);
    Scenes.later(player, ASHORE_TICKS, () => {
      arriving.delete(player);
      const refused = Sailing.instanceAboard(player) ? Sailing.disembark(player, DOCK) : null;
      if (refused) {
        Scenes.fade(player, false);
        player.sendMessage(refused);
        return;
      }
      player.moveTo(new Location(...LANDING));
      if (getQuest().getStage(player) < STAGE_FIGHT) startCutscene(player);
      else startFight(player, true);
    });
  }

  function startCutscene(player) {
    const quest = getQuest();
    const state = openPearl(player);
    const { scene } = state;
    state.phase = "cutscene";
    if (quest.getStage(player) < STAGE_CUTSCENE) quest.setStage(player, STAGE_CUTSCENE);
    Scenes.hideTabs(player);
    Scenes.controls(player, true, true);
    Scenes.hold(player);
    const sender = player.getPacketSender();
    const at = (ticks, action) => Scenes.later(scene, ticks, action);

    at(1, () => {
      spawnElders(state, "cutscene");
      spawnGryphon(state, GRYPHON_CUTSCENE_AT).performAnimation(new Animation(GRYPHON_SLAM_ANIMATION, 180));
      Scenes.camera(player, [3336, 2207, 1024], [3336, 2192, 1023]);
      // The five zeroed cam_shake packets that open the scene.
      for (let axis = 0; axis < 5; axis++) CameraShake.send(sender, "atmospheric", axis, 0, 0, 0);
    });
    at(2, () => {
      Scenes.fade(player, false);
      sailShip(player, state);
      Scenes.walk(state.elders.korel, [3355, 2211, 0]);
      stab(state);
    });
    for (let beat = 7; beat <= 27; beat += ELDER_ATTACK_TICKS) at(beat, () => stab(state));
    at(7, () => {
      Scenes.camera(player, [3366, 2232, 1024], [3336, 2197, 1023]);
      sender.sendCameraMoveTo(3369, 2225, 1024, { cycles: 300, easing: "ease_out_sine", ignoreTerrain: true });
      sender.sendCameraRotateToCoordinate(3336, 2223, 1023, 300, "ease_out_sine");
    });
    at(17, () => Scenes.camera(player, [3372, 2223, 1536], [3367, 2223, 1023]));
    at(18, () => player.getDialogueManager().startDialogues(
      new DialogueChainBuilder().add(new PlayerDialogue(0, CUTSCENE_LINE))));
    at(20, () => Scenes.hold(player));
    at(22, () => {
      sender.sendCameraMoveTo(3377, 2228, 1536, { cycles: 150, easing: "ease_out_sine", ignoreTerrain: true });
      sender.sendCameraRotateToCoordinate(3356, 2208, 1023, 150, "ease_out_sine");
      state.boss?.performAnimation(new Animation(GRYPHON_SLAM_ANIMATION, 90));
    });
    at(29, () => {
      quest.setStage(player, STAGE_FIGHT);
      Scenes.fade(player, true);
    });
    at(31, () => {
      endCutsceneView(player, state);
      startFight(player, false);
    });
    at(33, () => Scenes.fade(player, false));
  }

  /** The red-sailed ship (a world entity) sailing north past the island with one sailor aboard. */
  function sailShip(player, state) {
    state.ship = StaticShips.spawn(SHIP_ID, { owner: player, ownerOnly: true, angle: SHIP_ANGLE }) ?? null;
    if (!state.ship) return;
    StaticShips.addDeckNpc(state.ship, SAILOR_ID, SAILOR_DECK.x, SAILOR_DECK.y, player);
    const ship = state.ship;
    for (let step = 1; step <= SHIP_LAST_TICK - 2; step++) {
      Scenes.later(state.scene, step, () => {
        if (state.ship === ship) ship.boat.fineY += SHIP_STEP;
      });
    }
  }

  function endCutsceneView(player, state) {
    disposeShip(state);
    state.phase = "opening";
    Scenes.restoreTabs(player);
    player.getDialogueManager().reset?.();
    player.getPacketSender().sendInterfaceRemoval?.();
    player.getPacketSender().sendCameraUnlock(false).sendCameraReset();
    Scenes.controls(player, false, true);
  }

  // ==========================================================================
  // The fight
  // ==========================================================================

  /** Starts (or restarts, after leaving) the Shellbane fight; `fadeIn` when nothing else will. */
  function startFight(player, fadeIn) {
    const state = stateOf(player) ?? openPearl(player);
    state.phase = "fight";
    state.ticks = 0;
    player.moveTo(new Location(...LANDING));
    spawnElders(state, "fight");
    const boss = spawnGryphon(state, GRYPHON_AT);
    const { scene } = state;
    const request = { player, npc: boss, area: scene.area, contains: inPearl, fight: null };
    api.emitCustomEvent("shellbane-gryphon:quest-fight", request);
    state.fight = request.fight;
    if (!state.mooring) state.mooring = Scenes.loc(scene, FIGHT_MOORING);
    if (fadeIn) Scenes.fade(player, false);
  }

  function tick(player) {
    const state = stateOf(player);
    if (!state || state.phase !== "fight") return;
    const { boss } = state;
    if (!boss?.isRegistered?.() || boss.getHitpoints() <= 0) return;
    if (boss.getCombat().getTarget?.() !== player) boss.getCombat().attack(player);
    state.fight?.tick();
    state.ticks += 1;
    elderAttacks(state, boss);
  }

  /** The three elders close on the gryphon and stab it every five ticks, one after another. */
  function elderAttacks(state, boss) {
    const base = boss.getLocation();
    ELDERS.forEach((elder, index) => {
      const npc = state.elders[elder.key];
      if (!npc?.isRegistered?.()) return;
      const here = npc.getLocation();
      const to = [base.getX() + elder.reach[0], base.getY() + elder.reach[1], 0];
      if (Math.max(Math.abs(here.getX() - to[0]), Math.abs(here.getY() - to[1])) > 1) Scenes.walk(npc, to);
      if ((state.ticks + index * 2) % ELDER_ATTACK_TICKS !== 0) return;
      npc.setPositionToFace?.(base);
      npc.performAnimation?.(new Animation(STAFF_ANIMATION));
      const room = Math.max(0, boss.getHitpoints() - ELDER_HP_FLOOR);
      const damage = Math.min(room, Math.floor(Math.random() * (ELDER_MAX_HIT + 1)));
      boss.getCombat().getHitQueue?.().addPendingDamage([new HitDamage(damage, damage > 0 ? HitMask.RED : HitMask.BLUE)]);
    });
  }

  /**
   * Returns whether the death was this player's Shellbane gryphon. The death event comes once
   * it has gone, which is when Korel calls out and the elders turn (capture ticks 2542-2547).
   */
  function death({ killer, npc }) {
    const state = killer && stateOf(killer);
    if (!state || state.boss !== npc || state.phase !== "fight") return false;
    state.fight?.stop();
    state.fight = null;
    victory(killer, state);
    return true;
  }

  function victory(player, state) {
    const quest = getQuest();
    if (quest.getStage(player) === STAGE_FIGHT) quest.setStage(player, STAGE_DEAD);
    state.phase = "after";
    state.boss = null;
    state.elders.korel?.forceChat?.(VICTORY_LINE);
    for (const elder of ELDERS) {
      const npc = state.elders[elder.key];
      npc?.setNpcTransformationId?.(elder.doneId);
      if (npc) Scenes.walk(npc, tile(elder.done));
    }
    removeFightMooring(player, state);
  }

  function removeFightMooring(player, state) {
    if (!state.mooring) return;
    const index = state.scene.locs.indexOf(state.mooring);
    if (index >= 0) state.scene.locs.splice(index, 1);
    ObjectManager.deregister(state.mooring, true);
    state.mooring = null;
  }

  /** Escape / Quick-escape at the mooring mid-fight: back aboard, the fight waiting for later. */
  function escape({ player, objectId }) {
    if (objectId !== FIGHT_MOORING.id || !stateOf(player)) return false;
    Scenes.fade(player, true);
    Scenes.later(player, 1, () => {
      Scenes.end(player, false);
      const refused = Sailing.board(player, DOCK);
      if (refused) player.sendMessage(refused);
      else {
        player.getPacketSender().sendSoundEffect(BOARD_SOUND, 1, 0, 0);
        player.sendMessage("You board your boat.");
      }
      Scenes.later(player, 1, () => Scenes.fade(player, false));
    });
    return true;
  }

  // ==========================================================================
  // After the fight, and coming back
  // ==========================================================================

  function showElders(player) {
    const state = stateOf(player) ?? openPearl(player);
    state.phase = "after";
    spawnElders(state, "done", true);
  }

  /** Landing again after the kill (before the elders have been heard) finds them still there. */
  function left(player, boatTile) {
    if (getQuest().getStage(player) !== STAGE_DEAD || stateOf(player)) return;
    if (!boatTile || !inPearl(new Location(boatTile.x, boatTile.y, 0))) return;
    // The disembark event comes before the player stands ashore.
    Scenes.later(player, 1, () => {
      if (inPearl(player.getLocation())) showElders(player);
    });
  }

  /** A relog on the island picks the scene up where the stage left it. */
  function login(player) {
    const quest = getQuest();
    if (quest.isComplete(player) || !inPearl(player.getLocation())) return;
    const stage = quest.getStage(player);
    if (stage === STAGE_CUTSCENE) startCutscene(player);
    else if (stage === STAGE_FIGHT) startFight(player, false);
    else if (stage === STAGE_DEAD) showElders(player);
  }

  function logout(player) {
    arriving.delete(player);
    if (stateOf(player)) Scenes.end(player, true);
  }

  return { beforeMooring, death, escape, left, login, logout };
};
