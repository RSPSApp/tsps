/**
 * The Great Brain Robbery: its two cutscenes, in copies of the map (RSProx 20261225T122747-4522a0d, revision 243).
 *
 * - Outside Rufus' shop the player wonders where to get the cats, and a passer-by's clockwork cat gives the idea
 *   (ticks 2006-2058).
 * - In the castle's tower Rufus answers the whistle and inspects the crate (2608-2667).
 *
 * The words are the transcript's. The player cannot leave either scene; one that is cut short by a logout or a death still
 * gives what the player had been promised in it (`owed`).
 */
const createHold = require("./Hold.GreatBrainRobbery");
const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");
const { settleAtShutdown } = require("../QuestShutdown");

const STILL = { rate: 232, rate2: 0 };
const SLOW = { rate: 1, rate2: 0 };
const SMOKE = 86, SMOKE_HEIGHT = 12, SMOKE_SOUND = 1930;
const THINK = 857, WAVE = 863;

const CATS = {
  copy: { sourceChunk: [431, 430], size: 13 },
  bounds: [[3490, 3515, 3480, 3505, 0]],
  at: [3503, 3492, 0],
  box: 10891, // brain_inv_wooden_cat
};
const PASSER_BY = 539, TOY_CAT = 540; // brain_npc_pc, brain_toy_cat
const CAT_SOUND = 3466;
const IDEA = { animation: 4276, graphic: 712, sound: 3459 }; // emote_lightbulb, emote_lightbulb_spot, brain_idea

const TOWER = {
  copy: { sourceChunk: [437, 438], size: 13 },
  bounds: [[3540, 3558, 3546, 3560, 2]],
  at: [3549, 3556, 2],
  back: [3549, 3555, 2],
  rufus: [3549, 3554, 2],
  crate: [3550, 3554, 2],
};
const RUFUS = 546; // brain_rufus
const WHISTLE = { animation: 5863, sound: 3474 }; // brain_player_blow_whistle, brain_whistle
/** Whose head a line has. Rufus is named elsewhere too, with the one of the player's talk. */
const HEADS = { Rufus: RUFUS, "Box of cats": 541, "Fenkenstrain in a box": 1269 };
const PAGE = "The Great Brain Robbery";
const INSPECTION = "smuggling-dr-fenkenstrain-out-of-the-castle-summoning-rufus";
const GOODBYE = "Yeah, Rufus, see you around!";
const SHIPPING_ORDER_LINE = "Herrre is the shipping orderrr.";

/**
 * `play(player, steps, then)` shows transcript steps and runs `then` once they are over; `catSteps()` are the first scene's
 * steps; `catsPlanned(player)` and `inspected(player)` move the quest on; `handOver(player)` swaps the whistle for the order.
 */
module.exports = function createScenes(api, { recoveryAttribute, play, catSteps, catsPlanned, handOver, inspected }) {
  const { Animation, DialogueChainBuilder, Graphic, ItemStatementDialogue, Location } = api.core;
  /** What a scene still has to do for the quest, however it ends. */
  const owed = new WeakMap();

  const Scenes = createQuestScenes(api, {
    recoveryAttribute,
    ownHold: true,
    onEnd: (player, scene, logout) => {
      if (scene.left || logout) {
        letGo(player);
      }
    },
  });
  const Hold = createHold(api, Scenes);
  holdSceneClicks(api, inScene, letGo);

  function inScene(player) {
    return Hold.has(player) || Scenes.get(player) !== null;
  }

  function pay(player) {
    const debt = owed.get(player);
    owed.delete(player);
    debt?.();
  }

  /** Something else has the player now: they are let go, and get what the scene owed them. */
  function letGo(player) {
    Hold.cancel(player);
    pay(player);
  }

  /** Fades out and opens the scene `ticks` later; a player who died or was moved meanwhile stays where they are. */
  function enter(player, name, ticks, { copy, bounds, at, exit = at }, begin) {
    Hold.start(player, () => pay(player));
    Hold.fadeOut(player);
    Hold.later(player, ticks, () => {
      Hold.drop(player);
      Scenes.adopt(player);
      begin(Scenes.open(player, name, bounds, {}, { instance: copy, at, exit }));
    });
  }

  /** Fades out, puts the player at `back` after `ticks` and gives them the screen and their legs back `more` ticks later. */
  function leave(player, back, ticks, more, then) {
    const free = () => {
      Scenes.controls(player, false);
      player.getPacketSender().sendCameraReset();
    };
    Hold.start(player, () => {
      // A death in the copy ends the scene with the respawn.
      if (Scenes.get(player) === null) free();
      else if (player.getHitpoints() > 0) Scenes.end(player, false);
      pay(player);
    });
    Hold.fadeOut(player);
    Hold.later(player, ticks, () => {
      Scenes.end(player, false, { release: false });
      Hold.move(player, back);
      Hold.later(player, more, () => {
        Hold.finish(player);
        free();
        Hold.fadeIn(player);
        then();
      });
    });
  }

  /** The scene's talk goes on (`resume`), but not for a player who is dying: it would be open at their respawn. */
  function talk(player, resume) {
    return () => { if (player.getHitpoints() > 0) resume(); };
  }

  function sound(player, id, loops = 1) {
    player.getPacketSender().sendSoundEffect(id, loops, 0);
  }

  function smoke(player, tile) {
    player.getPacketSender().sendGlobalGraphic(Graphic.atHeight(SMOKE, SMOKE_HEIGHT), Scenes.tileFor(player, tile));
    sound(player, SMOKE_SOUND);
  }

  // --- The cats ---

  function cats(player) {
    if (inScene(player)) return;
    const { thoughts, passing, idea, box } = catSteps();
    owed.set(player, () => catsPlanned(player));
    enter(player, "cats", 3, CATS, (scene) => {
      Scenes.later(scene, 2, () => {
        Scenes.controls(player, true, true);
        Scenes.camera(player, [3497, 3492, 300], [3508, 3492, 100], STILL);
        Hold.fadeIn(player);
      });
      Scenes.later(scene, 8, () => Scenes.face(player, [3502, 3492]));
      Scenes.later(scene, 10, talk(player, () => play(player, thoughts, () => passBy(player, scene, passing, idea, box))));
    });
  }

  function passBy(player, scene, [call, answer], idea, box) {
    const stranger = Scenes.actor(scene, PASSER_BY, [3501, 3497, 0]);
    const cat = Scenes.actor(scene, TOY_CAT, [3500, 3498, 0]);
    sound(player, CAT_SOUND, 9);
    Scenes.later(scene, 1, () => {
      const to = Scenes.tileFor(player, [3496, 3492, 0]);
      player.getPacketSender().sendCameraMoveTo(to.getX(), to.getY(), 400, SLOW);
      Scenes.walk(stranger, [3502, 3492, 0]);
    });
    Scenes.later(scene, 2, () => {
      player.performAnimation(new Animation(THINK));
      Scenes.walk(cat, [3502, 3493, 0]);
    });
    Scenes.later(scene, 6, () => stranger.forceChat(call));
    Scenes.later(scene, 8, () => cat.forceChat(answer));
    Scenes.later(scene, 11, () => {
      Scenes.walk(stranger, [3499, 3489, 0]);
      Scenes.walk(cat, [3499, 3490, 0]);
    });
    Scenes.later(scene, 16, () => {
      Scenes.removeActor(scene, stranger);
      Scenes.removeActor(scene, cat);
    });
    Scenes.later(scene, 19, talk(player, () => {
      player.performAnimation(new Animation(IDEA.animation));
      player.performGraphic(new Graphic(IDEA.graphic));
      sound(player, IDEA.sound);
      play(player, idea, () => leave(player, CATS.at, 3, 2, () => {
        const serial = player.getTeleportSerial();
        Scenes.later(player, 3, () => {
          pay(player);
          if (player.getHitpoints() <= 0 || player.getTeleportSerial() !== serial) return;
          player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0, CATS.box, box)));
        });
      }));
    }));
  }

  // --- The inspection ---

  function summon(player, resume) {
    if (inScene(player)) return;
    enter(player, "inspection", 2, TOWER, (scene) => {
      Scenes.controls(player, true, true);
      Scenes.later(scene, 1, () => {
        Scenes.camera(player, [3545, 3556, 300], [3553, 3553, 100]);
        Scenes.face(player, [3549, 3554]);
        Hold.fadeIn(player);
      });
      Scenes.later(scene, 3, () => {
        player.performAnimation(new Animation(WHISTLE.animation));
        sound(player, WHISTLE.sound);
      });
      Scenes.later(scene, 6, () => {
        scene.rufus = Scenes.actor(scene, RUFUS, TOWER.rufus, TOWER.at);
        smoke(player, TOWER.rufus);
      });
      Scenes.later(scene, 8, talk(player, resume));
    });
  }

  function lookAtCrate(player, resume) {
    const scene = Scenes.get(player);
    if (!scene?.rufus) return resume();
    Scenes.face(scene.rufus, TOWER.crate);
    Scenes.later(scene, 2, () => scene.rufus.performAnimation(new Animation(THINK)));
    Scenes.later(scene, 4, () => Scenes.face(scene.rufus, TOWER.at));
    Scenes.later(scene, 6, talk(player, resume));
  }

  function rufusLeaves(player) {
    const scene = Scenes.get(player);
    if (!scene?.rufus) return;
    scene.rufus.performAnimation(new Animation(WAVE));
    Scenes.later(scene, 2, () => {
      Scenes.removeActor(scene, scene.rufus);
      smoke(player, TOWER.rufus);
    });
  }

  function onLine(event) {
    const { player, step, text, playing } = event;
    if (playing?.page !== PAGE) return;
    const inspection = playing.variant === INSPECTION;
    if (HEADS[step.speaker] && (inspection || step.speaker !== "Rufus")) event.speakerId = HEADS[step.speaker];
    if (!inspection) return;
    if (text.startsWith(SHIPPING_ORDER_LINE)) {
      event.before = () => {
        handOver(player);
        owed.set(player, () => inspected(player));
      };
    } else if (text === GOODBYE) {
      event.after = () => rufusLeaves(player);
      event.pauseTicks = 4;
    }
  }

  /** The inspection's own steps; true when it was one of them. */
  function onAction(event) {
    if (event.playing?.variant !== INSPECTION) return false;
    const { player } = event;
    switch (event.stepId) {
      case "c9bmGx": // the cutscene begins
        event.handled = true;
        event.wait = (resume) => summon(player, resume);
        return true;
      case "xhXXz0": // "Rufus pauses and looks around in shock."
        event.handled = true;
        event.box = { statement: true };
        return true;
      case "0HlBOo": // Rufus looks at the crate
        event.handled = true;
        event.wait = (resume) => lookAtCrate(player, resume);
        return true;
      case "0ckhw5": // the order for the whistle: onLine has it with his words
        event.handled = true;
        return true;
      case "C2JcKC": // the cutscene ends
        event.handled = event.end = true;
        leave(player, TOWER.back, 2, 1, () => pay(player));
        return true;
      default:
        return false;
    }
  }

  api.onCustomEvent("npc-dialogue:line", onLine);
  api.onPlayerLogout(({ player }) => {
    letGo(player);
  });

  /** A server stop: the copy goes with the server, so the player is saved where a logout leaves them, with what they were owed. */
  settleAtShutdown(api, (player) => {
    if (!inScene(player)) return pay(player);
    const exit = Scenes.get(player)?.exit;
    letGo(player);
    if (player.getHitpoints() <= 0) return; // their death goes on
    Scenes.end(player, false);
    Scenes.controls(player, false);
    player.getPacketSender().sendCameraReset(); // in its last fade the scene is over, but the camera is not back yet
    if (exit) player.moveTo(new Location(...exit));
    player.getPacketSender().sendInterfaceRemoval();
  });

  return { Scenes, inScene, cats, onAction };
};
