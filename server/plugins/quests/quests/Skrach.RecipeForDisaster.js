/**
 * Recipe for Disaster: Freeing Skrach Uglogwee, as the user's live capture RFD-SkrachUglogwee (rev 243.1) plays it.
 * docs/quests/recipe-for-disaster/README.md lists the capture facts; the progress varbit 1904 follows the capture:
 *
 *   10 Aris's "Oh Ok then, I guess I'll talk to Rantz."   20 Rantz's "Skrach...he big boss?" line
 *   30 Rantz's "Ok, I'll do it."                           40 the tree cutscene starts, 50 it ends
 *   60 the roots trimmed, 70 the tree hollowed             80 Rantz's arrow lands (after the bow shot)
 *   90 a chompy spit-roasted on Karamja beach              100 Fycie and Bugs swim the boat over
 *   110 Rantz explains the balloon toad                    120 the first balloon toad, 130 the first bait
 *   140 a jubbly comes down, 150 it is killed              160 its meat roasted, 170 Skrach freed
 *
 * The other varbits of varp 684 follow from it (RecipeForDisaster.Quest.js syncSkrachQuestVarbits): 1905 shows
 * Rantz by the tree from 30, 1906 is the tree's look, 1907 the arrow, 1908 the boat from 100 and 1909 the free ride.
 *
 * Ours (no capture): the scenes play in a private area at the real tiles, where live rebuilds an instance; a balloon
 * toad that draws no jubbly in its four rolls floats off the same way as one that does; a jubbly that is not killed
 * flies off after 100 ticks; the burn chance on the spit-roast is the old one.
 */
module.exports = function createSkrach(api, rfd) {
  const {
    ActionDialogue, Animation, CountdownTask, DialogueChainBuilder, GameObject, Graphic, Item, ItemIdentifiers,
    ItemOnGroundManager, Location, NpcDialogue, NpcIdentifiers, ObjectIdentifiers, ObjectManager, PlayerDialogue,
    Skill, StatementDialogue, TaskManager,
  } = api.core;
  const { settleAtShutdown } = require("../QuestShutdown");
  const { hold } = require("../../interface/WindowItems");
  const startTranscript = (...args) => require("../QuestRuntime").startTranscript(...args);
  const { createQuestScenes } = require("../QuestScenes");
  const { progress, setProgress, setBit, active, freeRideTaken, FREE_RIDE_BIT } = rfd;

  const PAGE = "Recipe for Disaster/Freeing Skrach Uglogwee";
  /** Rantz in his cave (1470; 14793/14794 are later copies) and by the tree (multinpc 6259 showing 4855). */
  const CAVE_RANTZ = new Set([1470, NpcIdentifiers.RANTZ, NpcIdentifiers.RANTZ_5]);
  const TREE_RANTZ = new Set([6259, NpcIdentifiers.RANTZ_2, NpcIdentifiers.RANTZ_3, NpcIdentifiers.RANTZ_4]);
  const RANTZ_IDS = new Set([...CAVE_RANTZ, ...TREE_RANTZ]);
  /** The boat's dock forms: 6260 (showing 4859) on the Feldip coast, 6261 (showing 4858) on Karamja beach. */
  const FELDIP_BOAT = new Set([6260, NpcIdentifiers.OGRE_BOAT_2]);
  const KARAMJA_BOAT = new Set([6261, NpcIdentifiers.OGRE_BOAT]);
  const OGRE_BOAT_IDS = new Set([...FELDIP_BOAT, ...KARAMJA_BOAT]);

  const ARIS_AGREED = "Oh Ok then, I guess I'll talk to Rantz.";
  const RANTZ_AGREED = "Ok, I'll do it.";
  const FREE_RIDE = "Yes please, I'll get a lift back with you.";

  /** The old tree Rantz kicks over: multiloc 12549 (varbit 1906) at 2653,2963, 4x4. */
  const TREE_IDS = new Set([12549, ObjectIdentifiers.OLD_TREE, ObjectIdentifiers.OLD_TREE_2,
    ObjectIdentifiers.OLD_TREE_3, ObjectIdentifiers.OLD_TREE_4, ObjectIdentifiers.CRUDE_BOAT, ObjectIdentifiers.ROOTS_27]);
  const TREE_TILE = { x: 2653, y: 2963 };
  const TREE_VARBIT = 1906;
  /** Swamp rock piles 12564-12567 (swamp_rock1-4): three rocks, then empty until the pile comes back. */
  const ROCK_STAGES = [ObjectIdentifiers.PILE_OF_ROCK_5, ObjectIdentifiers.PILE_OF_ROCK_6,
    ObjectIdentifiers.PILE_OF_ROCK_7, ObjectIdentifiers.PILE_OF_ROCK_8];
  const SWAMP_ROCK = ItemIdentifiers.ROCK_3; // swamprocks1 (1480)
  const ROCK_RESPAWN_TICKS = 9;
  const SPIT_ROAST_VARBIT = 1770;
  const BUSY_VARBIT = 12393;
  const HINT_ARROW_VARBIT = 14192;
  const IGNORE_CLIPPING_FLAG = "movement:ignore-clipping"; // MovementQueue.IGNORE_CLIPPING_FLAG
  const JUBBLY = NpcIdentifiers.JUBBLY_BIRD; // 4863
  const DEAD_JUBBLY = NpcIdentifiers.JUBBLY_BIRD_2; // 4864, op4 Pluck
  const BAIT = NpcIdentifiers.BALLOON_TOAD; // 4860
  const BAIT_DEFLATED = NpcIdentifiers.BALLOON_TOAD_3; // 4862
  /** Wiki (Balloon toad): a roll of 1 in 5 every 25 ticks, four times; the capture's jubbly came on the 99th tick. */
  const BAIT_ROLLS = [24, 49, 74, 99];
  const JUBBLY_LANDS_TICKS = 5;
  const BAIT_LEAVES_TICKS = 10;
  const JUBBLY_LIFETIME = 100;
  const CARCASS_TICKS = 200;
  const BELLOWS = [ItemIdentifiers.OGRE_BELLOWS_3_, ItemIdentifiers.OGRE_BELLOWS_2_, ItemIdentifiers.OGRE_BELLOWS_1_];
  const EMPTIER = new Map([[ItemIdentifiers.OGRE_BELLOWS_3_, ItemIdentifiers.OGRE_BELLOWS_2_],
    [ItemIdentifiers.OGRE_BELLOWS_2_, ItemIdentifiers.OGRE_BELLOWS_1_], [ItemIdentifiers.OGRE_BELLOWS_1_, ItemIdentifiers.OGRE_BELLOWS]]);
  /** Wiki (Balloon toad): the ball of wool is used up one time in fifteen (the capture's two toads kept it). */
  const WOOL_USED_CHANCE = 1 / 15;
  const BRUTAL_ARROWS = new Set([ItemIdentifiers.BRONZE_BRUTAL, ItemIdentifiers.IRON_BRUTAL, ItemIdentifiers.STEEL_BRUTAL,
    ItemIdentifiers.BLACK_BRUTAL, ItemIdentifiers.MITHRIL_BRUTAL, ItemIdentifiers.ADAMANT_BRUTAL, ItemIdentifiers.RUNE_BRUTAL]);
  /** Karamja beach by Rantz's arrow (the palm at about 2760,3090); the capture's fire was at 2760,3080. */
  const KARAMJA_BEACH = { minX: 2740, maxX: 2780, minY: 3068, maxY: 3100 };
  const FELDIP = { minX: 2510, maxX: 2680, minY: 2890, maxY: 3050 };

  const Scenes = createQuestScenes(api, { onEnd: sceneEnded });
  const busyKeys = new WeakMap();
  const baits = new Map();
  const jubblies = new Map();
  const carcasses = new Map();
  const rocks = new Map();
  const freeRiders = new WeakSet();

  const sender = (player) => player.getPacketSender();
  const has = (player, id) => player.getInventory().getAmount(id) > 0;
  const within = (location, box) => location.getX() >= box.minX && location.getX() <= box.maxX
    && location.getY() >= box.minY && location.getY() <= box.maxY && location.getZ() === 0;
  const keyFor = (player) => {
    let key = busyKeys.get(player);
    if (!key) busyKeys.set(player, key = {});
    return key;
  };
  /** Runs `run` after `ticks` while the player is still online. */
  function later(player, ticks, run) {
    TaskManager.submit(new CountdownTask(keyFor(player), ticks, () => {
      if (player.isRegistered?.() !== false) run();
    }));
  }
  const acting = new WeakSet();
  function busy(player, on) {
    if (on) acting.add(player);
    else acting.delete(player);
    sender(player).sendVarbit(BUSY_VARBIT, on ? 1 : 0);
    player.getMovementQueue().reset().setBlockMovement(on);
  }
  const isBusy = (player) => acting.has(player);
  /**
   * A box that keeps the player held until it is gone (the axe's box, Bugs's last line): live releases on its
   * Continue (ticks 692-698). Any other close (a drop, a wield, an inventory click, a logout) releases too.
   */
  const holds = new WeakMap();
  function holdUntilClosed(player, release) {
    holds.set(player, release);
  }
  function endHold(player) {
    const release = holds.get(player);
    if (!release) return;
    holds.delete(player);
    release();
  }
  function boxClosed({ player }) {
    if (player) endHold(player);
  }
  // Steps already paid for whose result is still to come, settled on a logout: "boat" (the chompy is cooked, the
  // scene not yet open) and "roast" (the raw jubbly is on the spit).
  const pending = new WeakMap();

  /** A deep copy of transcript steps with the first step matching `match` (at any depth) rewritten by `replace`. */
  function rewrite(raw, match, replace) {
    const steps = JSON.parse(JSON.stringify(raw));
    const walk = (node) => {
      if (Array.isArray(node)) {
        const index = node.findIndex((step) => step && typeof step === "object" && match(step));
        if (index >= 0) {
          replace(node, index);
          return true;
        }
        return node.some(walk);
      }
      return node && typeof node === "object" ? Object.values(node).some(walk) : false;
    };
    walk(steps);
    return steps;
  }

  // ---- Talk ---------------------------------------------------------------------------------------------------

  /**
   * Rantz's talk by progress and by which Rantz (the capture's): in his cave, the first ask, the ask again after
   * refusing (20), then the reminder with no greeting once agreed; by the tree, a variant per step.
   */
  function rantzTalk(event) {
    const { player, npcId } = event;
    // Big Chompy Bird Hunting owns Rantz until it is complete, and One Small Favour during its Rantz steps.
    if (!RANTZ_IDS.has(npcId) || !active(player) || progress(player) < 10 || !rfd.rantzFree(player)) return false;
    if (event.definition?.getActions?.()?.[event.clickType - 1] !== "Talk-to") return false;
    const value = progress(player);
    let variant;
    let select;
    if (CAVE_RANTZ.has(npcId)) {
      if (value < 20) variant = "ranting-with-rantz-talking-to-rantz";
      else if (value < 30) variant = "ranting-with-rantz-talking-to-rantz-after-refusing-to-help-him";
      else {
        variant = "ranting-with-rantz-talking-to-rantz-near-his-cave-after-agreeing-to-help-him";
        // The capture opens on the menu: no "t'anks for da chompy" greeting once he has been asked.
        select = (raw) => raw.filter((step, index) => !(index === 0 && step.type === "line"));
      }
    } else if (value < 50) {
      variant = "ranting-with-rantz-talking-to-rantz-near-the-large-tree";
      // From "Close!... But perhaps a tree would be better?" the cutscene plays its lines itself, without continues.
      select = (raw) => rewrite(raw, (step) => step.player?.startsWith("Close!"),
        (steps, index) => steps.splice(index, steps.length - index, { type: "action", id: "6X9u3T", text: "Screen fades to a cutscene." }));
    } else if (value < 60) variant = "ranting-with-rantz-talking-to-rantz-again";
    else if (value < 70) variant = "ranting-with-rantz-talking-to-rantz-after-trimming-the-log-s-roots";
    else if (value < 80) {
      variant = "ranting-with-rantz-talking-to-rantz-after-hollowing-out-the-boat";
      // The box and the shot are one timed step, so the box has no continue (capture tick 732).
      select = (raw) => rewrite(raw, (step) => step.id === "U8KwHx",
        (steps, index) => steps.splice(index, 2, { type: "action", id: "rPhLu8", text: "Rantz shoots an arrow out to sea." }));
    } else if (value < 100) variant = "ranting-with-rantz-talking-to-rantz-again-2";
    else variant = "ranting-with-rantz-talking-to-rantz-after-arriving-on-the-ogre-boat";
    event.handled = true;
    startTranscript(api, player, npcId, PAGE, variant, select, event.npc ?? null);
    return true;
  }

  function boatBoard(event) {
    const { player, npcId } = event;
    if (!OGRE_BOAT_IDS.has(npcId) || !active(player) || progress(player) < 100) return false;
    if (event.definition?.getActions?.()?.[event.clickType - 1] !== "Board") return false;
    event.handled = true;
    if (KARAMJA_BOAT.has(npcId) && !freeRideTaken(player)) {
      // The capture's "Yes please" goes straight to the ride: no player line.
      startTranscript(api, player, NpcIdentifiers.OGRE_BOAT, PAGE, "ranting-with-rantz-boarding-the-ogre-boat",
        (raw) => rewrite(raw, (step) => step.player === FREE_RIDE, (steps, index) => steps.splice(index, 1)), event.npc ?? null);
      return true;
    }
    const karamja = KARAMJA_BOAT.has(npcId);
    startTranscript(api, player, karamja ? NpcIdentifiers.OGRE_BOAT : NpcIdentifiers.OGRE_BOAT_2, "Ogre boat",
      karamja ? "at-karamja" : "at-the-feldip-hills", undefined, event.npc ?? null);
    return true;
  }

  function dialogueLine(request) {
    const { player, npcId, text } = request;
    if (!RANTZ_IDS.has(npcId) || !active(player)) return;
    // The chain emits its lines as it is built; `before` runs as each is reached, as live sets the value.
    // 20 comes as Rantz's "Skrach...he big boss?" is continued, with the player's next line (capture tick 547);
    // the refused variant's "You's creatures says dis before!" jumps to the same line. 110 comes with Rantz's
    // balloon toad line (tick 1306).
    if (text?.startsWith("Ok, so can you help me get some Jubbly Chompy?")) request.before = () => setProgress(player, 20);
    else if (text?.startsWith("Ok then you's creature...you's use da big blowers")) request.before = () => setProgress(player, 110);
  }

  function dialogueChoice({ player, npcId, option }) {
    if (!active(player)) return;
    if (option === ARIS_AGREED) setProgress(player, 10);
    else if (RANTZ_IDS.has(npcId) && option === RANTZ_AGREED) {
      setBit(player, 1);
      setProgress(player, 30);
    }
  }

  function dialogueAction(event) {
    const { player, stepId } = event;
    if (!player || !active(player)) return;
    if (stepId === "6X9u3T") {
      event.wait = (resume) => treeScene(player, resume);
    } else if (stepId === "rPhLu8") {
      const npc = event.npc;
      event.wait = (resume) => bowShot(player, npc, resume);
    } else if (stepId === "tOD_lg") {
      // The free ride (capture tick 1062): the game message, the minimap off and the trip.
      travel(event, "ogre-boat-feldip", () => {
        player.sendMessage("You accept a free ride from Fycie and Bugs on the makeshift boat.");
        sender(player).sendVarbit(6719, 2);
        freeRiders.add(player);
      });
    } else if (stepId === "f2OXgM") {
      travel(event, "ogre-boat-karamja", () => pay(player, true));
    } else if (stepId === "w1q9SW") {
      // "You hand over two herbs...": the message, the herbs and the trip are one step.
      const { text } = event;
      travel(event, "ogre-boat-feldip", () => {
        pay(player, false);
        player.sendMessage(text);
      });
    } else if (["oKXrmY", "DVr1eu", "LoE3tE", "Lt1Y5S", "b7QvlK"].includes(stepId)) {
      // The trip itself says the arrival once it lands; the capture has no "ogre-propelled" line.
      event.handled = true;
    }
  }

  function pay(player, chompies) {
    const inventory = player.getInventory();
    const items = chompies
      ? [ItemIdentifiers.RAW_CHOMPY, ItemIdentifiers.RAW_CHOMPY_2, ItemIdentifiers.COOKED_CHOMPY, ItemIdentifiers.COOKED_CHOMPY_2,
        ItemIdentifiers.COOKED_CHOMPY_3, ItemIdentifiers.COOKED_CHOMPY_4, ItemIdentifiers.COOKED_CHOMPY_5, ItemIdentifiers.COOKED_CHOMPY_6]
      : [ItemIdentifiers.SNAKE_WEED, ItemIdentifiers.SNAKE_WEED_2, ItemIdentifiers.ROGUES_PURSE, ItemIdentifiers.ROGUES_PURSE_2];
    let remaining = 2;
    for (const id of items) {
      const amount = Math.min(remaining, inventory.getAmount(id));
      if (amount) inventory.deleteNumber(id, amount);
      remaining -= amount;
      if (!remaining) break;
    }
  }

  /** What the ogre boat takes and says as it leaves, by player. */
  const boarding = new WeakMap();

  /** A talk's step that sails; `leaves` runs when the boat does. */
  function travel(event, route, leaves) {
    const { player, npc, startedOn } = event;
    event.handled = true;
    boarding.set(player, { route, leaves });
    const request = { player, route, npc, startedOn, handled: undefined };
    api.emitCustomEvent("ferries:travel", request);
    if (request.handled) return;
    boarding.delete(player);
    event.end = true;
  }

  function ferryDeparted({ player, route }) {
    const trip = boarding.get(player);
    if (trip?.route !== route) return;
    boarding.delete(player);
    trip.leaves();
  }

  /** The free ride lands at the Feldip Hills (tick 1073): the minimap back and varbit 1909 set. */
  function ferryArrived({ player, route }) {
    if (route === "ogre-boat-feldip" && freeRideOver(player)) setBit(player, FREE_RIDE_BIT | 8);
  }

  /** The minimap comes back however the free ride ends; false when the player isn't on it. */
  function freeRideOver(player) {
    if (!freeRiders.delete(player)) return false;
    sender(player).sendVarbit(6719, 0);
    return true;
  }

  // ---- Scenes -------------------------------------------------------------------------------------------------

  /**
   * The tree cutscene (capture ticks 643-666), from the "Close!" line shown without a continue: the fade out at +2,
   * at +5 the player beside the tree with Rantz (4855) and 40, the fade in at +7 with the camera and Rantz's line,
   * his turn at +11, the kick (3462, sound 999) at +12, the tree falling (1906 1, 2) at +14 and +16 with the
   * player's "...very good...", 50 at +20 with both back where they stood, and everything back at +23.
   */
  function treeScene(player, resume) {
    const origin = player.getLocation().clone();
    busy(player, true);
    new PlayerDialogue(0, "Close!... But perhaps a tree would be better?").sendHeld(player);
    later(player, 2, () => Scenes.fade(player, true));
    later(player, 5, () => {
      const scene = Scenes.open(player, "skrach-tree", [[2630, 2680, 2940, 2990, 0]]);
      scene.origin = [origin.getX(), origin.getY(), origin.getZ()];
      scene.resume = resume;
      Scenes.controls(player, true, true);
      Scenes.place(player, [2653, 2962, 0]);
      scene.rantz = Scenes.actor(scene, NpcIdentifiers.RANTZ_2, [2652, 2963, 0]);
      setProgress(player, 40);
      later(player, 2, () => {
        Scenes.fade(player, false);
        Scenes.camera(player, [2656, 2968, 400], [2650, 2956, 25], { rate: 100, rate2: 100 });
        new NpcDialogue(0, NpcIdentifiers.RANTZ_2, "Me finks me has found one...", "Rantz").sendHeld(player);
      });
      later(player, 6, () => scene.rantz && Scenes.face(scene.rantz, [2657, 2963]));
      later(player, 7, () => {
        scene.rantz?.performAnimation(new Animation(3462));
        sender(player).sendSound(999, 255, 13);
        sender(player).sendCameraMoveTo(2656, 2968, 375, { rate: 100, rate2: 100 });
      });
      later(player, 9, () => {
        sender(player).sendVarbit(TREE_VARBIT, 1).sendCameraMoveTo(2656, 2968, 400, { rate: 100, rate2: 100 });
        // Marked as well as sent: back at the cave the area is the same, and only a changed track starts its song again (rsprox 243/975759 ticks 675-676).
        Scenes.song(player, api.core.Music.SILENCE_TRACK);
        Scenes.stopSong(player);
      });
      later(player, 11, () => {
        sender(player).sendVarbit(TREE_VARBIT, 2);
        new PlayerDialogue(0, "...very good...").sendHeld(player);
      });
      later(player, 15, () => {
        setProgress(player, 50);
        Scenes.end(player, false, { release: false });
        player.moveTo(new Location(...scene.origin));
      });
      later(player, 18, () => {
        release(player);
        resume();
      });
    });
  }

  /**
   * The bow shot (capture ticks 730-740), from the player's "???": the box without a continue at +2, Rantz turning
   * at +3 and +5, the launch (spotanim 588, anim 3460) at +7, the arrow (242) out to sea at +8, then 80 (1907 on)
   * and his "Ok you's person...goes find da stabber!" at +10.
   */
  function bowShot(player, npc, resume) {
    busy(player, true);
    later(player, 2, () => StatementDialogue.send(player, "Rantz prepares to shoot the bow...", false));
    later(player, 3, () => npc?.setPositionToFace(new Location(2659, 2972, 0)));
    later(player, 5, () => npc?.setPositionToFace(new Location(2669, 2984, 0)));
    later(player, 7, () => {
      npc?.performGraphic(new Graphic(588));
      npc?.performAnimation(new Animation(3460));
    });
    later(player, 8, () => {
      if (npc) sender(player).sendProjectile(npc.getLocation(), new Location(2669, 2984, 0), 0, 146, 242, 155 / 4, 146 / 4, null, 41, 20, 11, npc);
    });
    later(player, 10, () => {
      setProgress(player, 80);
      npc?.setPositionToFace(player.getLocation());
      busy(player, false);
      resume();
    });
  }

  /**
   * The boat comes over (capture ticks 1011-1043), from the chompy coming off the spit: at +2 90, the box without a
   * continue, the fade out, jingle 115 and sound 2731; at +4 the player at 2761,3082 and the boat (4859) out at sea;
   * at +7 the fade in and the swimming sound, 16 times over; at +8 the camera; the boat ashore by +18 (the box gone
   * at +17); at +20 100 and Bugs's line without a continue, and the tick after the boat turns back; at +25 the fade
   * out, the player back at the fire and the real boat; at +29 the fade in and Bugs's last line, whose continue gives
   * everything back.
   *
   * The boat comes in as teleports with the jump flag clear (ticks 1021-1029), which clients walk it over: it swims
   * (its walk animation, 100_jubbly_swimming). A plain moveTo drops and re-adds it, so it jumped from spot to spot.
   */
  function boatScene(player) {
    busy(player, true);
    pending.set(player, "boat");
    later(player, 2, () => {
      setProgress(player, 90);
      StatementDialogue.send(player, "You hear a commotion out to sea...", false);
      Scenes.fade(player, true);
      sender(player).sendSong(147).sendJingle(115, 0).sendSound(2731, 255, 0);
    });
    later(player, 4, () => {
      pending.delete(player);
      const scene = Scenes.open(player, "skrach-boat", [[2730, 2790, 3060, 3110, 0]]);
      scene.origin = [2759, 3080, 0];
      Scenes.controls(player, true, true);
      Scenes.place(player, [2761, 3082, 0]);
      const boat = scene.boat = Scenes.actor(scene, NpcIdentifiers.OGRE_BOAT_2, [2744, 3084, 0], [2761, 3082]);
      // 5x5, it lies partly over the beach, where collision would hold it when it turns back.
      boat?.setFlag(IGNORE_CLIPPING_FLAG, true);
      Scenes.walk(boat, [2746, 3084, 0]);
      later(player, 3, () => {
        Scenes.fade(player, false);
        sender(player).sendSoundEffect(998, 16, 0, 255);
      });
      later(player, 4, () => Scenes.camera(player, [2765, 3081, 350], [2750, 3084, 200], { rate: 100, rate2: 100 }));
      [[6, [2748, 3084]], [8, [2750, 3084]], [10, [2752, 3084]], [12, [2754, 3082]], [14, [2754, 3080]]]
        .forEach(([ticks, [x, y]]) => later(player, ticks, () => boat?.isRegistered() && boat.teleportInView(new Location(x, y, 0))));
      later(player, 13, () => sender(player).sendInterfaceRemoval());
      later(player, 16, () => {
        setProgress(player, 100);
        new NpcDialogue(0, NpcIdentifiers.OGRE_BOAT, "Hey there...we's could smell da Chompy from ages back...it smells lish!", "Bugs", 589)
          .sendHeld(player);
      });
      // Two west along the shore, then out to sea: steps on ticks 1032-1035, from the tick after the line.
      later(player, 17, () => {
        Scenes.walk(boat, [2752, 3080, 0]);
        Scenes.walk(boat, [2750, 3082, 0]);
      });
      later(player, 21, () => {
        Scenes.fade(player, true);
        Scenes.end(player, false, { release: false });
        player.moveTo(new Location(2759, 3080, 0));
      });
      later(player, 25, () => {
        Scenes.fade(player, false);
        player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
          new NpcDialogue(0, NpcIdentifiers.OGRE_BOAT, "Dad says you can get a lift back with us if you want?", "Bugs", 588),
          new ActionDialogue(1, { execute: () => {
            endHold(player);
            sender(player).sendInterfaceRemoval();
          } }),
        ));
        holdUntilClosed(player, () => release(player));
      });
    });
  }

  function release(player) {
    busy(player, false);
    Scenes.controls(player, false);
    Scenes.closeFade(player);
    sender(player).sendCameraReset();
  }

  /** A logout (or a walk away) inside a scene still leaves the step it was showing done. */
  function sceneEnded(player, scene, logout) {
    if (scene.name === "skrach-tree") setProgress(player, 50);
    if (scene.name === "skrach-boat") setProgress(player, 100);
    if (logout) {
      if (scene.origin) player.setLocation?.(new Location(...scene.origin));
      busy(player, false);
    }
  }

  // ---- The boat: the tree and the chompy ----------------------------------------------------------------------

  /**
   * An axe on the fallen tree (capture ticks 691-713): the axe's swing on the use and two ticks later (with the
   * canoe sound for the hollowing), then four ticks after the use the next look and step and its box.
   */
  function treeWork(event) {
    const { player, itemId, objectId } = event;
    if (!TREE_IDS.has(objectId) || !active(player)) return;
    const at = event.object?.getLocation?.();
    if (at && (at.getX() !== TREE_TILE.x || at.getY() !== TREE_TILE.y)) return;
    const value = progress(player);
    if (value !== 50 && value !== 60) return;
    const request = { player, itemId, axe: null };
    api.emitCustomEvent("woodcutting:axe", request);
    if (!request.axe || request.axe.itemId !== undefined && request.axe.itemId !== itemId) {
      if (!request.axe) return;
    }
    event.handled = true;
    if (isBusy(player)) return;
    const trim = value === 50;
    player.setPositionToFace(new Location(TREE_TILE.x, TREE_TILE.y, 0));
    player.performAnimation(new Animation(request.axe.animationId));
    if (!trim) sender(player).sendSound(2729, 255, 0);
    later(player, 1, () => busy(player, true));
    later(player, 2, () => player.performAnimation(new Animation(request.axe.animationId)));
    later(player, 4, () => {
      setProgress(player, trim ? 60 : 70);
      setBit(player, trim ? 2 : 4);
      player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
        new StatementDialogue(0, trim ? "You trim the roots of the tree back." : "You hollow out a bit of the boat..."),
        new ActionDialogue(1, { execute: () => {
          endHold(player);
          sender(player).sendInterfaceRemoval();
        } }),
      ));
      holdUntilClosed(player, () => busy(player, false));
    });
  }

  /** The skewered chompy roasted on a fire by Rantz's arrow brings the boat (tick 1011). */
  function chompyCooked({ player, itemId }) {
    if (itemId !== ItemIdentifiers.COOKED_CHOMPY || !active(player)) return;
    const value = progress(player);
    // From 90 too: a save made during the boat's lead-in (90 at +2, the scene at +4) plays it again.
    if (value < 80 || value >= 100 || !within(player.getLocation(), KARAMJA_BEACH) || isBusy(player)) return;
    // The scene interrupts the cooking: left running, each skewered chompy of a cook-menu batch would cook
    // under the open scene and restart it.
    api.emitCustomEvent("player:interaction-cleared", { player, reason: "interface" });
    // No legacy bit 16 here: it reads as 90 at once, and the capture moves to 90 two ticks later with the box.
    boatScene(player);
  }

  // ---- The jubbly hunt ----------------------------------------------------------------------------------------

  /**
   * Mine on a swamp rock pile (capture ticks 1404-1412): "You swing your pick at the rock." with the pickaxe's
   * swing, two ticks later "You manage to mine a rock.", the rock, 1 Mining XP, sound 3600 and the pile a stage
   * lower. The last stage only takes the swing; the pile is back nine ticks after it empties.
   */
  function mineRock(event) {
    const { player, object, objectId } = event;
    const stage = ROCK_STAGES.indexOf(objectId);
    const at = object?.getLocation?.();
    if (stage < 0 || !at || !within(at, FELDIP)) return;
    if (event.definition?.getActions?.()?.[event.clickType - 1] !== "Mine") return;
    event.handled = true;
    if (isBusy(player)) return;
    const request = { player, pickaxe: null };
    api.emitCustomEvent("mining:best-pickaxe", request);
    if (!request.pickaxe) {
      player.sendMessage("You need a pickaxe to mine this rock. You do not have a pickaxe which you have the Mining level to use.");
      return;
    }
    player.setPositionToFace(at);
    player.performAnimation(request.pickaxe.animation);
    sender(player).sendTypedMessage(api.core.ChatType.SPAM, "You swing your pick at the rock.");
    if (stage === ROCK_STAGES.length - 1) return;
    const start = player.getLocation().clone();
    later(player, 2, () => {
      if (!player.getLocation().equals(start)) return;
      const current = rocks.get(key(at)) ?? object;
      if (current.getId() !== objectId) return;
      if (player.getInventory().getFreeSlots() <= 0) {
        player.sendMessage("Your inventory is too full to hold any more rocks.");
        return;
      }
      player.performAnimation(new Animation(-1));
      player.sendMessage("You manage to mine a rock.");
      player.getInventory().adds(SWAMP_ROCK, 1);
      player.getSkillManager().addExperiences(Skill.MINING, 1);
      sender(player).sendSound(3600, 255, 0);
      const next = new GameObject(ROCK_STAGES[stage + 1], at.clone(), current.getType(), current.getFace(), null);
      ObjectManager.deregister(current, true);
      ObjectManager.register(next, true);
      rocks.set(key(at), next);
      if (stage + 1 === ROCK_STAGES.length - 1) {
        TaskManager.submit(new CountdownTask(next, ROCK_RESPAWN_TICKS, () => {
          if (rocks.get(key(at)) !== next) return;
          const full = new GameObject(ROCK_STAGES[0], at.clone(), next.getType(), next.getFace(), null);
          ObjectManager.deregister(next, true);
          ObjectManager.register(full, true);
          rocks.set(key(at), full);
        }));
      }
    });
  }
  const key = (at) => `${at.getX()},${at.getY()},${at.getZ()}`;

  /**
   * Filled bellows on a bloated toad (capture ticks 1493-1497): "You manage to inflate a bloated toad with the swamp
   * gas." with the balloon spotanim and inflating anim; four ticks later "You blow the bloated toad up into a balloon
   * toad.", the bellows a load lighter, the toad a balloon toad in its slot and the rock gone (120 the first time).
   */
  function makeBalloonToad(event) {
    const { player, usedItemId, usedWithItemId } = event;
    const pair = [usedItemId, usedWithItemId];
    if (!pair.includes(ItemIdentifiers.BLOATED_TOAD) || !pair.some((id) => id === ItemIdentifiers.OGRE_BELLOWS || BELLOWS.includes(id))) return;
    if (!active(player) || progress(player) < 110) return;
    event.handled = true;
    if (isBusy(player)) return;
    const bellows = pair.find((id) => id !== ItemIdentifiers.BLOATED_TOAD);
    if (!BELLOWS.includes(bellows)) {
      player.sendMessage("The ogre bellows need to be filled with swamp bubbles first.");
      return;
    }
    // Ours: the refusal (the capture always carried both).
    if (!has(player, SWAMP_ROCK) || !has(player, ItemIdentifiers.BALL_OF_WOOL)) {
      player.sendMessage("A rock and a ball of wool will hold the balloon toad together.");
      return;
    }
    busy(player, true);
    player.sendMessage("You manage to inflate a bloated toad with the swamp gas.");
    player.performGraphic(new Graphic(587, 30, 95));
    player.performAnimation(new Animation(3471, 30));
    sender(player).sendSound(1455, 255, 30);
    later(player, 4, () => {
      busy(player, false);
      const inventory = player.getInventory();
      const items = inventory.getItems();
      const bellowsSlot = items.findIndex((item) => item?.getId?.() === bellows);
      const toadSlot = items.findIndex((item) => item?.getId?.() === ItemIdentifiers.BLOATED_TOAD);
      if (bellowsSlot < 0 || toadSlot < 0 || !has(player, SWAMP_ROCK) || !has(player, ItemIdentifiers.BALL_OF_WOOL)) return;
      setProgress(player, 120);
      player.sendMessage("You blow the bloated toad up into a balloon toad.");
      inventory.setItem(bellowsSlot, new Item(EMPTIER.get(bellows), 1));
      inventory.setItem(toadSlot, new Item(ItemIdentifiers.BALLOON_TOAD, 1));
      inventory.deleteNumber(SWAMP_ROCK, 1);
      if (Math.random() < WOOL_USED_CHANCE) inventory.deleteNumber(ItemIdentifiers.BALL_OF_WOOL, 1);
      inventory.refreshItems();
    });
  }

  /** Drop places the balloon toad as bait (tick 1527): 130 the first time, the message, the pickup anim, NPC 4860. */
  function placeBait(event) {
    const { player } = event;
    if (event.itemId !== ItemIdentifiers.BALLOON_TOAD) return;
    event.handled = true;
    if (!active(player) || progress(player) < 110) {
      player.sendMessage("You're not sure what to do with the balloon toad. Maybe Rantz knows.");
      return;
    }
    if (isBusy(player)) return;
    const at = player.getLocation().clone();
    if (!within(at, FELDIP)) {
      player.sendMessage("Rantz said to place the balloon toad near his cave or the Feldip Hills chompy grounds.");
      return;
    }
    if ([...baits.values()].some((bait) => bait.at.equals(at))) {
      player.sendMessage("There is a balloon toad already placed at this location.");
      return;
    }
    const slot = Number.isInteger(event.slot) && player.getInventory().getItems()[event.slot]?.getId?.() === ItemIdentifiers.BALLOON_TOAD
      ? event.slot : player.getInventory().getItems().findIndex((item) => item?.getId?.() === ItemIdentifiers.BALLOON_TOAD);
    if (slot < 0) return;
    const npc = api.spawnNpc({ id: BAIT, x: at.getX(), y: at.getY(), z: 0, wanderRadius: 0, owner: player });
    if (!npc) return;
    npc.__skipDefaultRespawn = true;
    player.getInventory().deleteAtSlot(slot);
    setProgress(player, 130);
    player.sendMessage("You carefully place the balloon toad bait.");
    player.performAnimation(new Animation(827));
    busy(player, true);
    later(player, 2, () => busy(player, false));
    const bait = { npc, player, at, age: 0 };
    baits.set(npc, bait);
    for (const ticks of BAIT_ROLLS) {
      TaskManager.submit(new CountdownTask(bait, ticks, () => {
        if (!baits.has(npc) || bait.done) return;
        const last = ticks === BAIT_ROLLS[BAIT_ROLLS.length - 1];
        if (Math.random() < 1 / 5) deflate(bait, true);
        else if (last) deflate(bait, false);
      }));
    }
  }

  /** "Release" lets the toad go (capture). Release-all lets every balloon toad go. */
  function releaseToad(event, all = false) {
    const { player } = event;
    const inventory = player.getInventory();
    if (all) {
      for (let slot = 0; slot < inventory.capacity(); slot++) {
        if (inventory.getItems()[slot]?.getId?.() === ItemIdentifiers.BALLOON_TOAD) inventory.deleteAtSlot(slot);
      }
    } else if (inventory.getItems()[event.slot]?.getId?.() === ItemIdentifiers.BALLOON_TOAD) inventory.deleteAtSlot(event.slot);
    else return true;
    player.sendMessage("You release the toad and see it hop off into the distance.");
    return true;
  }

  /**
   * The bait's toad floats off (tick 1626): the deflating form, rock and string left for a tick and sound 997; it
   * drifts away and is gone ten ticks later. When it drew a jubbly, the bird comes down two tiles off five ticks
   * after (1631) with "Sqwark!", sound 1453 and a hint arrow, and the step is 140.
   */
  function deflate(bait, attracted) {
    bait.done = true;
    const { npc, player, at } = bait;
    if (!npc.isRegistered()) {
      baits.delete(npc);
      return;
    }
    npc.setNpcTransformationId(BAIT_DEFLATED);
    api.core.Sounds.playAreaSound({ soundId: 997, x: at.getX(), y: at.getY(), level: 0, radius: 5, source: npc });
    const rope = new GameObject(ObjectIdentifiers.ROCK_AND_STRING, at.clone(), 10, 0, null);
    ObjectManager.register(rope, true);
    TaskManager.submit(new CountdownTask(bait, 1, () => ObjectManager.deregister(rope, true)));
    TaskManager.submit(new CountdownTask(bait, 2, () => npc.isRegistered() && npc.getMovementQueue()
      .addCheckpoint(new Location(at.getX() + 6, at.getY() - 6, 0))));
    TaskManager.submit(new CountdownTask(bait, BAIT_LEAVES_TICKS, () => {
      baits.delete(npc);
      if (npc.isRegistered()) api.removeNpc(npc);
    }));
    if (!attracted) return;
    TaskManager.submit(new CountdownTask(bait, JUBBLY_LANDS_TICKS, () => {
      if (!player.isRegistered() || !active(player)) return;
      const bird = api.spawnNpc({ id: JUBBLY, x: at.getX() - 2, y: at.getY() - 2, z: 0, wanderRadius: 3, owner: player });
      if (!bird) return;
      bird.__skipDefaultRespawn = true;
      jubblies.set(bird, { player, age: 0 });
      bird.forceChat("Sqwark!");
      bird.performAnimation(new Animation(6805));
      api.core.Sounds.playAreaSound({ soundId: 1453, x: at.getX() - 1, y: at.getY() + 2, level: 0, radius: 5, source: bird });
      sender(player).sendVarbit(HINT_ARROW_VARBIT, 7).clearHintArrow().sendEntityHint(bird);
      setProgress(player, 140);
      TaskManager.submit(new CountdownTask(bird, JUBBLY_LIFETIME, () => {
        if (!jubblies.has(bird) || bird.getHitpoints() <= 0) return;
        jubblies.delete(bird);
        if (player.isRegistered()) sender(player).sendVarbit(HINT_ARROW_VARBIT, 0).clearHintArrow();
        if (bird.isRegistered()) api.removeNpc(bird);
      }));
    }));
  }

  /**
   * Only the bait's owner hunts its jubbly, with an ogre bow or comp ogre bow and ogre arrows (the old check; Wiki:
   * Jubbly bird), and the carcass can't be attacked.
   */
  function canAttack(event) {
    const { attacker, target } = event;
    if (!attacker?.isPlayer?.() || !target) return;
    if (carcasses.has(target)) {
      event.allow = false;
      return;
    }
    const bird = jubblies.get(target);
    if (!bird) return;
    if (bird.player !== attacker) {
      event.allow = false;
      return;
    }
    const { Equipment } = api.core;
    const weapon = attacker.getEquipment().get(Equipment.WEAPON_SLOT)?.getId?.();
    const arrows = attacker.getEquipment().get(Equipment.AMMUNITION_SLOT)?.getId?.();
    // The Wiki's Items required: ogre arrows with either bow, or brutal arrows with the comp ogre bow.
    const ogreArrows = arrows === ItemIdentifiers.OGRE_ARROW && [ItemIdentifiers.OGRE_BOW, ItemIdentifiers.COMP_OGRE_BOW].includes(weapon);
    const brutal = BRUTAL_ARROWS.has(arrows) && weapon === ItemIdentifiers.COMP_OGRE_BOW;
    if (!ogreArrows && !brutal) {
      event.allow = false;
      event.message = "Jubblies can only be hunted with an ogre bow and ogre arrows.";
    }
  }

  /** The kill (tick 1655): the carcass form (4864) where it fell, the hint gone, the notch message and 150. */
  function jubblyDied(event) {
    const npc = event.npc;
    const bird = jubblies.get(npc);
    if (!bird) return;
    jubblies.delete(npc);
    const player = bird.player;
    sender(player).sendVarbit(HINT_ARROW_VARBIT, 0).clearHintArrow();
    if (!player.isRegistered()) return;
    sender(player).sendTypedMessage(api.core.ChatType.SPAM, "You scratch a notch on your bow for the jubbly bird kill.");
    setProgress(player, 150);
    event.remains = { ticks: CARCASS_TICKS + 1, respawnTicks: 0 };
    npc.setNpcTransformationId(DEAD_JUBBLY);
    npc.setHitpoints?.(1);
    carcasses.set(npc, { player });
    TaskManager.submit(new CountdownTask(npc, CARCASS_TICKS, () => {
      if (!carcasses.delete(npc)) return;
      if (npc.isRegistered()) api.removeNpc(npc);
    }));
  }

  /** The bird drops nothing as it dies: its meat, bones and feathers come from the pluck. */
  function dropClaim(claim) {
    if (jubblies.has(claim.npc) || carcasses.has(claim.npc)) claim.handled = true;
  }

  /**
   * Pluck (capture): "You start plucking the Jubbly bird." and the pickup anim; two ticks later the carcass is gone,
   * the raw jubbly and big bones on its tile and the feathers (17 there; Wiki: 15-45) in the pack. No Hunter XP.
   */
  function pluck(event) {
    const { player, npc } = event;
    const carcass = carcasses.get(npc);
    if (!carcass || event.definition?.getActions?.()?.[event.clickType - 1] !== "Pluck") return false;
    event.handled = true;
    if (carcass.player !== player || carcass.plucking || isBusy(player)) return true;
    carcass.plucking = true;
    busy(player, true);
    player.sendMessage("You start plucking the Jubbly bird.");
    player.performAnimation(new Animation(827));
    later(player, 2, () => {
      busy(player, false);
      if (!carcasses.delete(npc) || !npc.isRegistered()) return;
      const at = npc.getLocation().clone();
      api.removeNpc(npc);
      ItemOnGroundManager.registerLocation(player, new Item(ItemIdentifiers.RAW_JUBBLY, 1), at);
      ItemOnGroundManager.registerLocation(player, new Item(ItemIdentifiers.BIG_BONES, 1), at);
      const feathers = new Item(ItemIdentifiers.FEATHER, 15 + Math.floor(Math.random() * 31));
      if (player.getInventory().getAddableAmount?.(feathers) >= feathers.getAmount()) player.getInventory().add(feathers);
      else ItemOnGroundManager.registerLocation(player, feathers, at);
    });
    return true;
  }

  /**
   * The raw jubbly on Rantz's spit-roast (capture ticks 1730-1738): on arrival "You carefully place the Jubbly on the
   * spit-roast.", the roaster at 6, the cooking anim and two spit_roast sounds; three ticks later "You start to cook
   * the Jubbly...it takes some time." with the roaster at 7; two more and "Eventually the Jubbly is nicely cooked.",
   * the pickup anim, the cooked jubbly and 160 Cooking XP; a tick after that the roaster empty and 160.
   */
  function roastJubbly(event) {
    const { player, itemId } = event;
    if (itemId !== ItemIdentifiers.RAW_JUBBLY || !rfd.isSpitRoast(event.objectId)) return;
    event.handled = true;
    if (isBusy(player) || !has(player, ItemIdentifiers.RAW_JUBBLY)) return;
    busy(player, true);
    player.getInventory().deleteNumber(ItemIdentifiers.RAW_JUBBLY, 1);
    pending.set(player, "roast");
    sender(player).sendVarbit(SPIT_ROAST_VARBIT, 6).sendSound(1456, 255, 30).sendSound(1456, 255, 30);
    player.sendMessage("You carefully place the Jubbly on the spit-roast.");
    player.performAnimation(new Animation(896));
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      busy(player, false);
      sender(player).sendVarbit(SPIT_ROAST_VARBIT, 0);
    };
    later(player, 3, () => {
      player.sendMessage("You start to cook the Jubbly...it takes some time.");
      sender(player).sendVarbit(SPIT_ROAST_VARBIT, 7);
      player.performAnimation(new Animation(896));
    });
    later(player, 5, () => {
      pending.delete(player);
      const burnt = Math.random() < Math.max(0, (41 - player.getSkillManager().getCurrentLevel(Skill.COOKING)) * 0.02);
      player.performAnimation(new Animation(832));
      if (burnt) {
        // Ours: no capture burned one.
        player.sendMessage("You accidentally burn the Jubbly.");
        player.getInventory().adds(ItemIdentifiers.BURNT_JUBBLY, 1);
        return;
      }
      player.sendMessage("Eventually the Jubbly is nicely cooked.");
      player.getInventory().adds(ItemIdentifiers.COOKED_JUBBLY, 1);
      player.getSkillManager().addExperiences(Skill.COOKING, 160);
      later(player, 1, () => {
        finish();
        if (active(player)) setProgress(player, 160);
      });
    });
    later(player, 6, finish);
  }

  /**
   * Eat on a cooked jubbly asks first (RFD-SkrachUglogwee); No shows the bird in an item box. It is
   * asked whatever the quest stage, as live.
   */
  function confirmJubblyEat(request) {
    const { player, itemId } = request;
    if (itemId !== ItemIdentifiers.COOKED_JUBBLY) return;
    request.held = true;
    api.sendMultiChatboxPrompt(player, "Are you sure you want to eat this?",
      "Yes", () => request.eat(),
      "No", () => player.getDialogueManager().startDialogues(new DialogueChainBuilder()
        .add(new api.core.ItemStatementDialogue(0, ItemIdentifiers.COOKED_JUBBLY, "You decided not to eat the jubbly bird."))));
  }

  function boatCame(player) {
    if (pending.get(player) === "boat" && active(player)) setProgress(player, 100);
  }

  /** "persistence:window-items": a save made while the jubbly roasts has it raw with the player, as a logout does. */
  function jubblyOnSpit({ player, items }) {
    if (pending.get(player) === "roast") items.push(new Item(ItemIdentifiers.RAW_JUBBLY, 1));
  }

  function logout({ player }) {
    TaskManager.cancelTasks(keyFor(player));
    // The chompy was cooked: the boat came, as a logout inside the scene leaves it. The jubbly comes off the spit raw.
    boatCame(player);
    if (pending.get(player) === "roast") hold(player, [new Item(ItemIdentifiers.RAW_JUBBLY, 1)]);
    pending.delete(player);
    holds.delete(player);
    // The ferries land a passenger who logs out, some of them after this: a ride the player logs out of counts too.
    ferryArrived({ player, route: "ogre-boat-feldip" });
    for (const [npc, bait] of [...baits]) {
      if (bait.player !== player) continue;
      baits.delete(npc);
      TaskManager.cancelTasks(bait);
      if (npc.isRegistered()) api.removeNpc(npc);
    }
    for (const map of [jubblies, carcasses]) {
      for (const [npc, owner] of [...map]) {
        if (owner.player !== player) continue;
        map.delete(npc);
        if (npc.isRegistered()) api.removeNpc(npc);
      }
    }
  }

  api.onCustomEvent("npc-dialogue:line", dialogueLine);
  api.onCustomEvent("npc-dialogue:choice", dialogueChoice);
  api.onCustomEvent("npc-dialogue:action", dialogueAction);
  api.onCustomEvent("ferries:departed", ferryDeparted);
  api.onCustomEvent("ferries:arrived", ferryArrived);
  // A passenger who dies doesn't land.
  api.onCustomEvent("player:death-began", ({ player }) => freeRideOver(player));
  api.onCustomEvent("cooking:success", chompyCooked);
  api.onCustomEvent("npc-drops:claim", dropClaim);
  api.onCustomEvent("food:confirm", confirmJubblyEat);
  api.onCustomEvent("interface:closed", boxClosed);
  api.onNpcInteraction("Rantz", { "Talk-to": rantzTalk });
  api.onNpcInteraction(boatBoard);
  api.onNpcInteraction(pluck);
  api.onItemOnObject(treeWork, { noted: false });
  api.onItemOnObject(roastJubbly, { noted: false });
  api.onObjectInteraction(mineRock);
  api.onItemOnItem(makeBalloonToad, { noted: false });
  api.onItemAction("Balloon toad", {
    Drop: placeBait,
    Release: (event) => releaseToad(event),
    "Release-all": (event) => releaseToad(event, true),
  });
  api.onItemDropPolicy(placeBait);
  api.onNpcDeath(jubblyDied);
  api.onCanAttack(canAttack);
  api.onPlayerLogout(logout);
  settleAtShutdown(api, boatCame);
  api.onCustomEvent("persistence:window-items", jubblyOnSpit);

  return { RANTZ_IDS, OGRE_BOAT_IDS, rewrite };
};
