/**
 * The General's Shadow: the crack in the Goblin Cave and the fight with Bouncer's ghost.
 *
 * Timed from rsprox 1694 (rev 226, the only local capture of the miniquest). Ticks below count
 * from the "Yes" on "Do you want to enter the cavern?" (5738) and from the finisher (5782).
 *
 * - The screen fades out and the minimap goes (T0), the private copy of the ghost's room is built
 *   with Bouncer (T+3), the camera and the fade back in (T+4), the second camera move and the
 *   player's lines (T+7), then "An evil presence..." hands the controls back for the fight.
 * - Prayers are off in the room and the minimap stays hidden until the player leaves it.
 * - A hit that would take Bouncer to 10 hitpoints or less leaves him on 10 and starts the finisher:
 *   the cutscene Bouncer runs in, the player throws the severed leg, strikes him for the last 10,
 *   and the miniquest completes. (Live rebuilds a second copy for this; here the same copy is used.)
 */
const { createQuestScenes } = require("../QuestScenes");
const { startTranscript } = require("../QuestRuntime");

const PAGE = "The General's Shadow";
const ENTERING = "entering-the-crevice-in-the-goblin-caves";
const NO_LEG = "entering-the-crevice-in-the-goblin-caves-trying-to-enter-the-crevice-without-the-severed-leg";
/** Only the player and message boxes speak at the crack; the transcript still needs an NPC definition. */
const TRANSCRIPT_NPC = 3510;

const SCENE_NAME = "generals-shadow-bouncer";
const SCENE_EXIT_ATTRIBUTE = "generals-shadow:scene-exit";
const ENTER_ACTION = "generals-shadow:enter-cavern";
const FIGHT_ACTION = "generals-shadow:fight";

/** The Goblin Cave's crack (shadow_maj, loc 21800) and the tile the player stands on to use it. */
const CRACK = 21800;
const CAVE_CRACK = [2617, 9827];
const CAVE_SIDE = [2617, 9828, 0];
/** The guardian's room: its own crack, where the player comes in, and the walkable box. */
const ROOM_CRACK = [1759, 4712];
const ROOM_ENTRY = [1759, 4711, 0];
const ROOM_BOUNDS = [[1752, 1771, 4694, 4715, 0]];
/** 13 x 13 chunks around the room. */
const INSTANCE = { sourceChunk: [(1759 >> 3) - 6, (4711 >> 3) - 6], size: 13 };

const BOUNCER = 3509; // shadow_maj_bouncer
const BOUNCER_CUTSCENE = 3508; // shadow_maj_bouncer_cutscene
const BOUNCER_SPAWN = [1760, 4699, 0];
const BOUNCER_FACE = [1762, 4708];
/** The finisher's marks: where the player stands, and where the cutscene Bouncer starts and charges. */
const THROW_TILE = [1761, 4706, 0];
const CHARGE_FROM = [1760, 4702, 0];
const CHARGE_TO = [1761, 4704, 0];
const LEG_LANDS = [1761, 4702, 0];
const FINISH_HITPOINTS = 10;

const MUSIC_DOGFIGHT = 233;
const MUSIC_REWARD = 147;
const JINGLE_REWARD = 152;
/** The cache's generalsshadow synth rows, and the two sounds the capture plays besides. */
const SOUND = { DOG_ATTACK: 3409, DOG_DEATH: 3410, DOG_HIT: 3411, LEG_THROW: 2708, LEG_DROP: 3416 };
const ANIM = { DOG_ATTACK: 6572, DOG_DEFEND: 6573, THROW_LEG: 5812 };
const LEG_PROJECTILE = 1024;
const MINIMAP_STATE_VARBIT = 6719;
const MINIMAP_HIDDEN = 2;

const PRAYER_BLOCKED = "An evil presence in the cave prevents your prayers from being heard.";
const THREW_LEG = "You grab the severed leg and throw it to distract the hound.";
const BATTLE_CRY = "Away, darn spot!";
const REWARD_TEXT = "You receive a shadow sword and 2000 Slayer xp.";

/**
 * `quest` is the registered miniquest. `stages` { leg, complete }, `legId`, `swordId` and
 * `complete(player)` come from the quest file.
 */
function createBouncerFight(api, { quest, stages, legId, swordId, complete }) {
  const {
    Animation, DialogueChainBuilder, ActionDialogue, HitDamage, HitMask, Item, ItemOnGroundManager,
    ItemStatementDialogue, PrayerHandler, Projectile,
  } = api.core;
  const fights = new WeakMap();
  const Scenes = createQuestScenes(api, { onEnd: sceneEnded, recoveryAttribute: SCENE_EXIT_ATTRIBUTE });

  const inRoom = (player) => Scenes.get(player)?.name === SCENE_NAME;
  const hasLeg = (player) => player.getInventory().contains(legId);
  const at = (location, [x, y]) => location.x === x && location.y === y;

  function playCrack(player, variant, select) {
    startTranscript(api, player, TRANSCRIPT_NPC, PAGE, variant, select);
  }

  /** Enter on any "Crack": only loc 21800 in the Goblin Cave, the guardian's room and its copy. */
  function enterCrack(event) {
    const { player, objectId, location } = event;
    if (objectId !== CRACK) return false;
    if (inRoom(player)) return leaveCopy(player);
    if (at(location, ROOM_CRACK)) {
      player.moveTo(new api.core.Location(...CAVE_SIDE));
      return true;
    }
    if (!at(location, CAVE_CRACK)) return false;
    const stage = quest.getStage(player);
    if (stage >= stages.complete) {
      player.moveTo(new api.core.Location(...ROOM_ENTRY));
    } else if (stage < stages.leg) {
      playCrack(player, ENTERING, (steps) => steps.filter((step) => step.type === "message").slice(0, 1));
    } else if (!hasLeg(player)) {
      playCrack(player, NO_LEG);
    } else {
      playCrack(player, ENTERING, offerCavern);
    }
    return true;
  }

  /** The bad feeling and the question; "Yes" goes to the scene, which speaks the option's lines later. */
  function offerCavern(steps) {
    return steps.map((step) => step.type !== "choice" ? step : {
      ...step,
      options: step.options.map((option) => option.text !== "Yes" ? option
        : { text: option.text, steps: [{ type: "action", action: ENTER_ACTION }] }),
    });
  }

  /** The "Yes" option's own lines (spoken inside the room), then the fight. */
  function cavernLines(steps) {
    const choice = steps.find((step) => step.type === "choice");
    const yes = choice?.options?.find((option) => option.text === "Yes")?.steps ?? [];
    return [...yes, { type: "action", action: FIGHT_ACTION }];
  }

  function answerAction(event) {
    if (event.action !== ENTER_ACTION && event.action !== FIGHT_ACTION) return;
    event.handled = true;
    event.end = true;
    if (event.action === ENTER_ACTION) enterCavern(event.player);
    else startFight(event.player);
  }

  function holdControls(player) {
    player.getMovementQueue().reset().setBlockMovement(true);
    player.getPacketSender().sendVarbit(MINIMAP_STATE_VARBIT, MINIMAP_HIDDEN);
  }

  function enterCavern(player) {
    if (inRoom(player) || quest.getStage(player) !== stages.leg || !hasLeg(player)) return;
    holdControls(player);
    PrayerHandler.deactivatePrayers(player);
    api.emitCustomEvent("music:unlock-track", { player, trackId: MUSIC_DOGFIGHT });
    player.getPacketSender().sendSong(MUSIC_DOGFIGHT);
    Scenes.fade(player, true);
    Scenes.later(player, 3, () => buildRoom(player));
  }

  /** A teleport during the fade leaves the cave: give the controls back instead of pulling the player in. */
  function stillAtCrack(player) {
    const location = player.getLocation();
    return Math.abs(location.getX() - CAVE_SIDE[0]) <= 2 && Math.abs(location.getY() - CAVE_SIDE[1]) <= 2;
  }

  function buildRoom(player) {
    if (quest.getStage(player) !== stages.leg || !stillAtCrack(player)) {
      player.getMovementQueue().setBlockMovement(false);
      player.getPacketSender().sendVarbit(MINIMAP_STATE_VARBIT, 0);
      Scenes.closeFade(player);
      return;
    }
    const scene = Scenes.open(player, SCENE_NAME, ROOM_BOUNDS, {
      // Free to teleport out of the fight, not out of the finisher.
      canTeleport: () => fights.get(player)?.finishing ? false : null,
      musicTrack: MUSIC_DOGFIGHT,
      allowSummonPet: false,
      barsFollowers: true,
    }, { instance: INSTANCE, at: ROOM_ENTRY, exit: CAVE_SIDE });
    holdControls(player);
    const bouncer = Scenes.actor(scene, BOUNCER, BOUNCER_SPAWN, BOUNCER_FACE);
    const fight = { player, scene, bouncer, fighting: false, finishing: false, finalBlow: false };
    if (bouncer) bouncer.__generalsShadow = fight;
    fights.set(player, fight);
    Scenes.later(scene, 1, () => {
      Scenes.camera(player, [1763, 4706, 500], [1752, 4717, 125], { rate: 1, rate2: 90 }, { rate: 90, rate2: 90 });
      Scenes.fade(player, false);
    });
    Scenes.later(scene, 4, () => {
      Scenes.camera(player, [1763, 4706, 500], [1759, 4696, 125], { rate: 1, rate2: 50 }, { rate: 50, rate2: 50 });
      playCrack(player, ENTERING, cavernLines);
    });
    // A player who closes the lines instead of continuing them still gets the fight.
    Scenes.later(scene, 40, () => startFight(player));
  }

  function startFight(player) {
    const fight = fights.get(player);
    if (!fight || fight.fighting || !inRoom(player) || !fight.bouncer) return;
    fight.fighting = true;
    player.getPacketSender().sendCameraReset();
    Scenes.closeFade(player);
    player.getMovementQueue().setBlockMovement(false);
    fight.bouncer.getCombat().attack(player);
  }

  function leaveCopy(player) {
    Scenes.end(player, false);
    player.moveTo(new api.core.Location(...CAVE_SIDE));
    return true;
  }

  function sceneEnded(player) {
    fights.delete(player);
  }

  function blockPrayer(event) {
    if (!inRoom(event.player)) return;
    event.disabled = true;
    event.message = PRAYER_BLOCKED;
  }

  /** Bouncer stops at 10 hitpoints, where the severed leg takes over. */
  function bouncerHit({ npc, hit }) {
    const fight = npc?.__generalsShadow;
    if (!fight || fight.finalBlow) return;
    const hitpoints = npc.getHitpoints();
    let remaining = fight.finishing ? 0 : Math.max(0, hitpoints - FINISH_HITPOINTS);
    for (const part of hit.getHits()) {
      const damage = Math.min(part.getDamage(), remaining);
      part.setDamage(damage);
      remaining -= damage;
    }
    hit.updateTotalDamage();
    if (hit.getTotalDamage() > 0) fight.player.getPacketSender().sendSound(SOUND.DOG_HIT, 1, 0);
    if (hitpoints - hit.getTotalDamage() <= FINISH_HITPOINTS) queueFinisher(fight);
  }

  function bouncerBeforeDeath(event) {
    const fight = event.npc?.__generalsShadow;
    if (!fight || fight.finalBlow) return;
    event.preventDeath = true;
    event.npc.setHitpoints(FINISH_HITPOINTS);
    queueFinisher(fight);
  }

  function bouncerAttacks({ attacker }) {
    const fight = attacker?.__generalsShadow;
    if (fight) fight.player.getPacketSender().sendSound(SOUND.DOG_ATTACK, 1, 0);
  }

  function queueFinisher(fight) {
    if (fight.finishing || !hasLeg(fight.player)) return;
    fight.finishing = true;
    Scenes.later(fight.scene, 1, () => finisher(fight));
  }

  function finisher(fight) {
    const { player, scene } = fight;
    if (!inRoom(player) || !hasLeg(player)) {
      fight.finishing = false;
      return;
    }
    player.getCombat().reset();
    player.setUntargetable(true);
    player.getDialogueManager().reset();
    player.getPacketSender().sendInterfaceRemoval();
    holdControls(player);
    fight.bouncer.getCombat().reset();
    Scenes.removeActor(scene, fight.bouncer);
    Scenes.place(player, THROW_TILE);
    const hound = Scenes.actor(scene, BOUNCER_CUTSCENE, CHARGE_FROM, THROW_TILE);
    hound.__generalsShadow = fight;
    hound.setHitpoints(FINISH_HITPOINTS);
    fight.bouncer = hound;
    Scenes.walk(hound, CHARGE_TO);

    const sender = () => player.getPacketSender();
    const tile = (target) => Scenes.tileFor(scene, target);
    Scenes.later(scene, 2, () => {
      hound.performAnimation(new Animation(ANIM.DOG_ATTACK));
      sender().sendSound(SOUND.DOG_ATTACK, 1, 0);
    });
    Scenes.later(scene, 3, () => {
      player.sendMessage(THREW_LEG);
      player.forceChat(BATTLE_CRY);
      player.performAnimation(new Animation(ANIM.THROW_LEG));
      Scenes.face(player, hound.getLocation().clone());
      Scenes.face(hound, player.getLocation().clone());
      sender().sendSound(SOUND.LEG_THROW, 1, 0);
    });
    Scenes.later(scene, 5, () => {
      new Projectile(tile(THROW_TILE), tile(LEG_LANDS), null, LEG_PROJECTILE, 0, 100, 25, 5, player.getPrivateArea())
        .withAngle(2).withProgress(45).sendProjectile();
    });
    Scenes.later(scene, 6, () => Scenes.walk(hound, CHARGE_FROM));
    let leg = null;
    Scenes.later(scene, 8, () => {
      player.getInventory().deleteNumber(legId, 1);
      leg = Scenes.prop(ItemOnGroundManager.registerLocation(player, new Item(legId, 1), tile(LEG_LANDS), player.getPrivateArea(), { goesGlobal: false }));
      sender().sendSound(SOUND.LEG_DROP, 1, 0);
    });
    Scenes.later(scene, 10, () => hound.performAnimation(new Animation(ANIM.DOG_DEFEND)));
    Scenes.later(scene, 11, () => {
      if (leg) ItemOnGroundManager.deregister(leg);
      leg = null;
      Scenes.face(player, hound.getLocation().clone());
      player.performAnimation(new Animation(player.getAttackAnim(hound)));
      fight.finalBlow = true;
      hound.getCombat().getHitQueue().addPendingDamage([new HitDamage(FINISH_HITPOINTS, HitMask.RED)]);
    });
    Scenes.later(scene, 12, () => sender().sendSound(SOUND.DOG_DEATH, 1, 0));
    Scenes.later(scene, 16, () => finish(fight));
  }

  function finish(fight) {
    const { player } = fight;
    player.setUntargetable(false);
    player.getMovementQueue().setBlockMovement(false);
    if (!complete(player)) return;
    const sender = player.getPacketSender();
    sender.sendSong(MUSIC_REWARD);
    sender.sendJingle(JINGLE_REWARD);
    player.getDialogueManager().startDialogues(new DialogueChainBuilder()
      .add(new ItemStatementDialogue(0, swordId, REWARD_TEXT))
      .add(new ActionDialogue(1, { execute: () => player.getPacketSender().sendInterfaceRemoval() })));
  }

  return { inRoom, enterCrack, answerAction, blockPrayer, bouncerHit, bouncerBeforeDeath, bouncerAttacks };
}

module.exports = { createBouncerFight, SCENE_NAME };
