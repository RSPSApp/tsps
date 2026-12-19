/**
 * The H.A.M. base with Zanik in disguise: what she makes of it, the trapdoor she spots, the cell the player wakes in,
 * and her body outside. The room under the trapdoor is Infiltration.DeathToTheDorgeshuun; picking the cell's lock and
 * the base's ladder are the base's own (HamHideout.Thieving, LocTeleports).
 */
const { STAGE, BIT } = require("./Script.DeathToTheDorgeshuun");
const { inside } = require("./Tour.DeathToTheDorgeshuun");

const BASE = { minX: 3100, maxX: 3192, minY: 9595, maxY: 9665 };
const DEACON = [3165, 9628], TRAPDOOR_TILE = [3166, 9622, 0];
const SPEAKER_RANGE = 8, RUBBLE_RANGE = 6;
const CELL = [3185, 9609, 0], CELL_DOOR = { x: 3183, y: 9611 }, OUTSIDE_DOOR = [3182, 9611, 0];
const ZANIK_AT_DOOR = [3182, 9612, 0];
const REAL_STORE_ROOM = [2568, 5185, 0];
const VARBIT = { TRAPDOOR_STATE: 2270, SIGMUND_PRESENT: 2273 };
const ANIM = { POINT: 5992, OPEN_CELL: 5997 };
const SOUND = { LOCKED: 2402, IRON_DOOR: 71, BODY: 1092 };
const MESSAGE = {
  LOCKED: "You try to open the trap door.<br>This trapdoor seems totally locked.",
  PICKED: "You pick the lock on the trapdoor.",
  NOTHING: "Nothing interesting happens.",
};
const THIEVING_LEVEL = 23;
const PICK_SEQ = "human_openchest";
const GOBLIN_QUESTION = "Are you planning to do anything about the cave goblins?";

/** Ticks from the climb up out of the camp to Zanik being missed. */
const CLIMBED_OUT_DELAY = 6;

function createHideout(api, ctx) {
  const { Animation, CacheDefinitions, CountdownTask, ForceMovement, ForceMovementTask, GameObject, ItemIdentifiers, Location, NpcIdentifiers: N, ObjectIdentifiers: O, Skill, TaskManager } = api.core;
  const { script: S, stagehand, follower } = ctx;
  const SIGMUNDS = new Set([N.SIGMUND_13, N.SIGMUND_14]);

  const inBase = (player) => inside(player, BASE);
  const near = (player, [x, y], range) => {
    const at = player.getLocation();
    return inBase(player) && Math.max(Math.abs(at.getX() - x), Math.abs(at.getY() - y)) <= range;
  };

  function sync(player) {
    const stage = ctx.stage(player);
    const state = stage < STAGE.TRAPDOOR ? 0 : ctx.hasBit(player, BIT.UNLOCKED) ? 2 : 1;
    // Sigmund is in the base until he has Zanik (captured, as the player wakes in the cell).
    player.getPacketSender().sendVarbit(VARBIT.TRAPDOOR_STATE, state)
      .sendVarbit(VARBIT.SIGMUND_PRESENT, stage >= STAGE.STARTED && stage < STAGE.JAILED ? 1 : 0);
  }

  // --- The people of the base

  function talkZanik(player, npcId, npc) {
    let name;
    if (!ctx.wearingHam(player)) name = "ham-infiltrators-talking-to-zanik-without-the-ham-disguise";
    else if (!inBase(player)) name = "ham-infiltrators-talking-to-zanik-while-in-disguise";
    else if (ctx.stage(player) === STAGE.TRAPDOOR) return S.play(player, npcId, trapdoorFound(), npc);
    else if (!ctx.hasBit(player, BIT.TALKED_GUARD) || !ctx.hasBit(player, BIT.TALKED_JOHANHUS)) {
      name = "ham-infiltrators-talking-to-zanik-without-talking-to-all-the-hams";
    } else name = "ham-infiltrators-after-talking-to-hams";
    return S.talk(player, npcId, name, undefined, npc);
  }

  /** The Wiki's "Talking to Zanik after finding the trapdoor", which npc-dialogues.json lacks. */
  function trapdoorFound() {
    const how = "How do you know they're down there?";
    return [
      S.say("Zanik", "What are we waiting for? We ought to go down that trapdoor and find out where the HAM people are making their plans!"),
      S.menu(
        S.option("out-of-the-dark-talking-to-zanik-after-giving-her-the-disguise", "I need to do something else for a bit."),
        { text: how, steps: [S.say("Player", how), S.say("Zanik", "It's got to be somewhere. Down there is worth a try!")] },
      ),
    ];
  }

  /** A guard or an ordinary member; the page has the guard's words for both. */
  function talkMember({ player, npcId, npc, definition }) {
    if (!inBase(player)) return false;
    const stage = ctx.stage(player);
    const asked = (steps) => steps.map((step) => ({
      ...step,
      ...(step.speaker === "H.A.M. Guard" ? { speaker: definition.getName() } : {}),
      ...(Array.isArray(step.steps) ? { steps: asked(step.steps) } : {}),
    }));
    if (stage === STAGE.INFILTRATING && follower.isFollowing(player) && !ctx.hasBit(player, BIT.TALKED_GUARD)) {
      return S.talk(player, npcId, "ham-infiltrators-talking-to-ham-guard-near-the-door", asked, npc);
    }
    if (stage === STAGE.JAILED) return S.talk(player, npcId, "the-power-of-the-tears-talking-to-a-ham-guard", asked, npc);
    return false;
  }

  function talkJohanhus({ player, npcId, npc }) {
    const stage = ctx.stage(player);
    if ((stage === STAGE.INFILTRATING || stage === STAGE.TRAPDOOR) && follower.isFollowing(player)) {
      return S.talk(player, npcId, "ham-infiltrators-talking-to-johanhus-ulsbrecht", (steps) => S.withLine(steps,
        "And I've heard that there's a whole city", S.say("Johanhus Ulsbrecht", "We've got to get them before they get us!")), npc);
    }
    if (stage >= STAGE.JAILED && stage < STAGE.REVIVED) {
      return S.talk(player, npcId, "the-power-of-the-tears-talking-to-johanhus-ulsbrecht", undefined, npc);
    }
    return false;
  }

  /** Captured: he is not asked about the cave goblins until Zanik has heard the deacon. */
  function menu(notice) {
    const { player } = notice;
    if (ctx.stage(player) !== STAGE.INFILTRATING || ctx.hasBit(player, BIT.HEARD_DEACON)) return;
    const options = notice.options ?? notice.step?.options;
    if (!options?.some((option) => option.text === GOBLIN_QUESTION)) return;
    notice.options = options.filter((option) => option.text !== GOBLIN_QUESTION);
  }

  function talkSigmund({ player, npcId, npc }) {
    if (!SIGMUNDS.has(npcId) || ctx.stage(player) !== STAGE.INFILTRATING || !follower.isFollowing(player)) return false;
    return S.talk(player, npcId, "ham-infiltrators-talking-to-sigmund", undefined, npc);
  }

  function talkJimmy({ player, npcId, npc }) {
    if (ctx.stage(player) !== STAGE.JAILED) return false;
    return S.talk(player, npcId, "the-power-of-the-tears-talking-to-jimmy-the-chisel", undefined, npc);
  }

  function handleLine(request) {
    const { player, step } = request;
    if (ctx.stage(player) !== STAGE.INFILTRATING || !S.onPage(request)) return;
    const words = String(step?.text ?? "");
    const bit = words.startsWith("You should know, brother") ? BIT.TALKED_JOHANHUS
      : words.startsWith("No... I'm sure the threat will be dealt with") ? BIT.TALKED_GUARD : 0;
    if (!bit) return;
    const previous = request.after;
    request.after = () => { previous?.(); ctx.setBit(player, bit); };
  }

  // --- What Zanik notices

  function hearDeacon(player) {
    if (S.chatOpen(player)) return false;
    ctx.setBit(player, BIT.HEARD_DEACON);
    return S.talk(player, N.ZANIK_8, "ham-infiltrators-walking-near-the-ham-deacon");
  }

  function spotTrapdoor(player) {
    if (S.chatOpen(player)) return false;
    const name = "ham-infiltrators-walking-near-the-rubble";
    const state = stagehand.begin(player, "rubble", { withFollower: true });
    stagehand.speak(player, state, N.ZANIK_8, [
      S.pick(name, "Look, there."),
      S.pick(name, "Where?"),
      S.run(() => {
        const zanik = follower.npc(player);
        zanik?.setPositionToFace(new Location(...TRAPDOOR_TILE));
        stagehand.anim(zanik, ANIM.POINT);
        stagehand.Scenes.camera(player, [3170, 9626, 400], [3166, 9622, 300], { rate: 5, rate2: 5 });
      }),
      S.pick(name, "Over there."),
      S.run(() => foundTrapdoor(player)),
      S.pick(name, "You cave goblins must have better eyesight"),
    ], () => {
      foundTrapdoor(player);
      stagehand.free(player, state);
    });
    return true;
  }

  function foundTrapdoor(player) {
    if (ctx.stage(player) !== STAGE.INFILTRATING) return;
    ctx.setBit(player, BIT.TRAPDOOR);
    ctx.advance(player, STAGE.TRAPDOOR);
  }

  function tick(player) {
    const stage = ctx.stage(player);
    if (stage < STAGE.TOUR_DONE || stage > STAGE.INFILTRATING || !follower.isFollowing(player) || !inBase(player)) return;
    if (stage === STAGE.TOUR_DONE) {
      ctx.advance(player, STAGE.INFILTRATING);
      return;
    }
    if (!ctx.hasBit(player, BIT.HEARD_DEACON)) {
      ctx.tour.once(player, "deacon", near(player, DEACON, SPEAKER_RANGE), () => hearDeacon(player));
      return;
    }
    if (!ctx.hasBit(player, BIT.TALKED_JOHANHUS) || !ctx.hasBit(player, BIT.TALKED_GUARD)) return;
    ctx.tour.once(player, "rubble", near(player, TRAPDOOR_TILE, RUBBLE_RANGE), () => spotTrapdoor(player));
  }

  // --- The hidden trapdoor

  function useTrapdoor(event) {
    const { player } = event;
    const id = event.definition?.id;
    const stage = ctx.stage(player);
    event.handled = true;
    if (id === O.TRAPDOOR_66) {
      climbDown(player);
      return;
    }
    if (id !== O.HIDDEN_TRAPDOOR || stage < STAGE.TRAPDOOR) {
      player.sendMessage(id === O.HIDDEN_TRAPDOOR ? MESSAGE.LOCKED : MESSAGE.NOTHING);
      return;
    }
    if (!/pick/i.test(event.option ?? "")) {
      player.sendMessage(MESSAGE.LOCKED);
      player.getPacketSender().sendSound(SOUND.LOCKED, 1, 0);
      return;
    }
    if (player.getSkillManager().getCurrentLevel(Skill.THIEVING) < THIEVING_LEVEL) {
      S.talk(player, N.ZANIK_8, "ham-infiltrators-trying-to-pick-the-lock-without-23-thieving",
        (steps) => (follower.isFollowing(player) ? steps : steps.slice(0, 1)));
      return;
    }
    // The crouch, then the lock a tick later (Bandit-HaxUnit's recording 1000109, ticks 81-82).
    player.performAnimation(new Animation(CacheDefinitions.getSeqId(PICK_SEQ)));
    const from = player.getLocation().clone();
    // Keyed to the player, so their next click drops it.
    TaskManager.submit(new CountdownTask(player.getIndex(), 1, () => {
      if (!player.isRegistered() || player.getHitpoints() <= 0 || !player.getLocation().equals(from) || ctx.stage(player) !== stage) return;
      player.sendMessage(MESSAGE.PICKED);
      player.getPacketSender().sendSound(SOUND.LOCKED, 1, 0);
      ctx.setBit(player, BIT.UNLOCKED);
    }));
  }

  function climbDown(player) {
    if (ctx.stage(player) >= STAGE.CAUGHT) {
      if (!ctx.hasBit(player, BIT.UNLOCKED)) return void player.sendMessage(MESSAGE.NOTHING);
      player.moveTo(new Location(...REAL_STORE_ROOM));
      ctx.setBit(player, BIT.UNLOCKED, false);
      return;
    }
    if (ctx.stage(player) !== STAGE.TRAPDOOR) return;
    if (!follower.isFollowing(player)) {
      S.play(player, N.ZANIK_8, [S.pick("the-power-of-the-tears-a-rude-awakening", "Where's Zanik?")]);
      return;
    }
    ctx.infiltration.enter(player);
  }

  // --- The cell

  function sendDoor(player, open) {
    const sender = player.getPacketSender();
    const loc = (id, [x, y], rotation) => new GameObject(id, new Location(x, y, 0), 0, rotation, null);
    const door = [CELL_DOOR.x, CELL_DOOR.y];
    if (open) sender.sendObject(loc(38848, door, 0)).sendObject(loc(5502, OUTSIDE_DOOR, 1));
    else sender.sendObject(loc(O.DOOR_148, door, 0)).sendObjectRemoval(loc(5502, OUTSIDE_DOOR, 1));
  }

  /**
   * Caught under the trapdoor: the player comes round in the cell, their guards all back at their posts. The first
   * times Zanik got away and lets them out; after the meeting room's door she is gone (`taken`).
   */
  function wakeInCell(player, state, taken) {
    stagehand.Scenes.fade(player, true);
    ctx.setGuards(player, 0);
    ctx.setBit(player, BIT.WARNED, false);
    if (taken) ctx.advance(player, STAGE.CAUGHT);
    stagehand.at(player, state, 4, () => {
      stagehand.leave(player, state, CELL);
      const cell = stagehand.begin(player, "cell", { onEnd: () => cellOver(player, taken) });
      stagehand.open(player, cell, { name: "dttd-cell", bounds: [[BASE.minX, BASE.maxX, BASE.minY, BASE.maxY, 0]] });
      stagehand.Scenes.controls(player, true, true);
      if (taken) stagehand.at(player, cell, 4, () => wakeAlone(player, cell));
      else {
        stagehand.at(player, cell, 3, () => stagehand.actor(cell, "zanik", N.ZANIK_8, ZANIK_AT_DOOR, CELL));
        stagehand.at(player, cell, 7, () => letOut(player, cell));
      }
    });
  }

  function cellOver(player, taken) {
    ctx.setBit(player, BIT.UNLOCKED, false);
    if (taken) ctx.advance(player, STAGE.JAILED);
  }

  function wakeAlone(player, cell) {
    ctx.advance(player, STAGE.JAILED);
    stagehand.Scenes.fade(player, false);
    stagehand.speak(player, cell, N.ZANIK_8, S.variant("the-power-of-the-tears-a-rude-awakening"), () => {
      cellOver(player, true);
      stagehand.free(player, cell);
    });
  }

  function letOut(player, cell) {
    const name = "ham-seek-getting-caught-by-the-guards";
    const groans = ["Bwuh?", "Uuuurgh...", "Where am I?"];
    stagehand.Scenes.fade(player, false);
    stagehand.speak(player, cell, N.ZANIK_8, [
      S.pick(name, "[player name]! Wake up!"),
      S.pick(name, groans[Math.floor(Math.random() * groans.length)]),
      S.pick(name, "The guards caught you but I managed to slip away."),
      S.wait((resume) => {
        stagehand.at(player, cell, 2, () => {
          stagehand.anim(cell.cast.zanik, ANIM.OPEN_CELL, 30);
          stagehand.sound(player, SOUND.LOCKED);
          player.getMovementQueue().setBlockMovement(false);
          stagehand.Scenes.walk(player, [CELL_DOOR.x, CELL_DOOR.y, 0]);
        });
        stagehand.at(player, cell, 4, () => {
          sendDoor(player, true);
          stagehand.sound(player, SOUND.IRON_DOOR);
          resume();
        });
        stagehand.at(player, cell, 5, () => {
          player.getMovementQueue().reset();
          const at = player.getLocation();
          if (at.getX() === CELL_DOOR.x && at.getY() === CELL_DOOR.y) {
            TaskManager.submit(new ForceMovementTask(player, 1, new ForceMovement(at.clone(), new Location(-1, 0, 0), 0, 30, 3, 819)));
          }
        });
        stagehand.at(player, cell, 7, () => outOfCell(player));
      }),
      S.pick(name, "Let's go!"),
    ], () => {
      outOfCell(player);
      cellOver(player, false);
      stagehand.free(player, cell);
      follower.sync(player);
    });
  }

  /** Whatever became of the walk, the player ends on the passage side of the door, shut again behind them. */
  function outOfCell(player) {
    if (inBase(player) && player.getLocation().getX() >= CELL_DOOR.x) player.moveTo(new Location(...OUTSIDE_DOOR));
    sendDoor(player, false);
  }

  /** `loc-teleports:arrived`: up the base's ladder for the first time since the cell. */
  function climbedOut({ player, objectId }) {
    if (objectId !== O.LADDER_58 || ctx.stage(player) !== STAGE.JAILED || ctx.hasBit(player, BIT.ESCAPED)) return;
    if (stagehand.isPlaying(player)) return;
    const name = "the-power-of-the-tears-climbing-out-the-ladder";
    const state = stagehand.begin(player, "surface");
    // Six ticks after the climb (1002637 ticks 2472-2478), once the client has drawn the surface: an earlier camera
    // move swept through the ground the client still showed (issue #8247).
    stagehand.at(player, state, CLIMBED_OUT_DELAY, () => {
      stagehand.Scenes.camera(player, [3162, 3246, 350], [3165, 3251, 100]);
      player.getPacketSender().sendCameraMoveTo(3159, 3243, 500, { rate: 1, rate2: 1 });
      stagehand.speak(player, state, N.ZANIK_8, S.variant(name), () => {
        ctx.setBit(player, BIT.ESCAPED);
        stagehand.free(player, state);
      });
    });
  }

  // --- Her body

  const BODY = ItemIdentifiers.ZANIK;
  const hasBody = (player) => player.getInventory().getAmount(BODY) > 0;
  const bankedBody = (player) => (player.getBanks?.() ?? []).some((tab) => tab?.contains?.(BODY));
  /** It lies outside the base until it is picked up, and again if a death has cost the player it. */
  const bodyLies = (player) => {
    const stage = ctx.stage(player);
    return stage === STAGE.JAILED || (stage === STAGE.BODY && !hasBody(player) && !bankedBody(player));
  };

  function inspectBody(event) {
    const { player } = event;
    event.handled = true;
    if (!bodyLies(player)) return;
    S.talk(player, N.ZANIK_7, "the-power-of-the-tears-inspecting-zanik");
  }

  function handleAction(event) {
    const { player, stepId } = event;
    if (stepId === "EbQ7MS") event.box = { statement: true };
    else if (stepId === "CX0zvB") event.box = { items: [BODY] };
    else if (stepId === "yBEB0S" || stepId === "CBanxP") event.box = { statement: true };
    else if (stepId === "8TfJKO") {
      // Its own "no free space" lines follow when it can't be taken.
      event.handled = true;
      if (!bodyLies(player) || ctx.freeSlots(player) < 1) return;
      player.getInventory().adds(BODY, 1);
      player.sendMessage(event.text);
      stagehand.sound(player, SOUND.BODY);
      ctx.setBit(player, BIT.BODY_TAKEN);
      ctx.advance(player, STAGE.BODY);
      ctx.sync(player);
    }
  }

  function answer({ player, stepId }) {
    if (stepId === "S5VUdE") return !hasBody(player);
    if (stepId === "IsXND5") return ctx.wearingHam(player);
    return null;
  }

  function dropBody(event) {
    event.handled = true;
    S.talk(event.player, N.ZANIK_7, "the-power-of-the-tears-attempting-to-drop-zanik-s-body");
  }

  function castOnBody(event) {
    if (event.itemId !== BODY || !/alchemy/i.test(event.spellName ?? "")) return;
    event.handled = true;
    event.player.sendMessage(S.variant("the-power-of-the-tears-attempting-to-use-alchemy-spells-on-zanik")[0].text);
  }

  return {
    sync, talkZanik, talkMember, talkJohanhus, menu, talkSigmund, talkJimmy, handleLine, tick, useTrapdoor, wakeInCell,
    climbedOut, inspectBody, bodyLies, hasBody, handleAction, answer, dropBody, castOnBody, inBase,
    CELL, TRAPDOOR_TILE,
  };
}

module.exports = { createHideout };
