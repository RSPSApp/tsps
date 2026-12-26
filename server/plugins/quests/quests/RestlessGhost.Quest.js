/**
 * The Restless Ghost: quest state, coffin/skull encounter and river scene as live plays them
 * (RSProx 105338 and 105419 for the route, 105336 and 3171 for the coffin before and after it).
 * See docs/f2p-varrock-parity.md.
 */
const CameraShake = require("../../interface/CameraShake.plugin");
const { setCutsceneInterface } = require("../QuestScenes");

module.exports = function registerRestlessGhostQuest(api) {
  const { Skill, Equipment, Location, GameObject, ObjectManager, Animation, TemplatedInstanceArea, TaskManager, CountdownTask, DialogueChainBuilder, ItemStatementDialogue, ActionDialogue, StatementDialogue, ItemIdentifiers, NpcIdentifiers, ObjectIdentifiers } = api.core;
  const { registerQuest } = require("../QuestRuntime");
  const { ownsAnywhere } = require("../OwnedItems.Quests");

  const VARP_RESTLESS_GHOST = 107;
  const STAGE_STARTED = 1;
  const STAGE_SPOKEN_URHNEY = 2;
  const STAGE_SPOKEN_GHOST = 3;
  const STAGE_OBTAINED_SKULL = 4;
  const STAGE_COMPLETE = 5;

  const GHOSTSPEAK_AMULET_ID = ItemIdentifiers.GHOSTSPEAK_AMULET;
  const GHOSTS_SKULL_ID = ItemIdentifiers.GHOSTS_SKULL;

  /** Object id 2146 has no generated ObjectIdentifiers member; value kept from the original plugin. */
  const SKULL_ALTAR_OBJECT_ID = 2146;
  /** Skull altar in the Wizards' Tower: a varbit loc that resolves to one of these. */
  const SKULL_ALTAR_IDS = [SKULL_ALTAR_OBJECT_ID, ObjectIdentifiers.ALTAR_41, ObjectIdentifiers.ALTAR_42];

  const GOODBYE_BEFORE_ASKING = "BMkvmv";
  const GOODBYE_AFTER_ASKING = "lHju5O";
  const QUEST_START_HOOK = "quest:the-restless-ghost:start";
  /** "Father Urhney hands you an amulet." on page "The Restless Ghost". */
  const URHNEY_GIVE_AMULET_MESSAGE_ID = "-lD7kh";
  /** Lost-amulet "ghostspeak amulet" action, on both Urhney pages. */
  const URHNEY_GIVE_AMULET_ACTION_IDS = new Set(["TkNeQZ", "z2bQM2"]);
  /** Where the ghost rises: the tile just south of the graveyard coffin (3249, 3192). */
  const GHOST_SPAWN_X = 3250;
  const GHOST_SPAWN_Y = 3195;
  /** The ghost never leaves its tile in any of its five recorded risings (up to its full 100 ticks). */
  const GHOST_WANDER_RADIUS = 0;
  const COFFIN_CLOSE_SOUND = 53;
  const GHOST_RISE_COFFIN_SOUND = 1743;
  const OPEN_COFFIN_ID = 15061; // cache restless_coffin_open, transforms on varbit2129
  const SKULL_TAKEN_VARBIT = 2130;
  const COFFIN_SKULL_VARBIT = 2129;
  const SKELETON_HIDDEN_VARBIT = 2128;
  const FINISH_ATTRIBUTE = "restless-ghost:release-pending";
  const ghostByPlayer = new Map(), scenes = new Map(), opening = new WeakMap();
  let skeleton = null;
  let quest;

  function later(key, ticks, fn) { TaskManager.submit(new CountdownTask(key, ticks, fn)); }
  function statement(player, text, item) {
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(item === undefined ? new StatementDialogue(0, text) : new ItemStatementDialogue(0, item, text)));
  }
  const carriesGhostspeakAmulet = (player) => {
    if (player.getInventory().getAmount(GHOSTSPEAK_AMULET_ID) > 0) return true;
    return player.getEquipment().get(Equipment.AMULET_SLOT)?.getId?.() === GHOSTSPEAK_AMULET_ID;
  };

  /**
   * Carried, worn, banked, in a grave, at Death's Office or with an item retrieval service (Wiki, Transcript:Father Urhney:
   * "stored in a bank, Death's Office, Item Retrieval Service"). One on the ground does not count: the Wiki's drop trick
   * gets a second one.
   */
  const ownsGhostspeakAmulet = (player) => ownsAnywhere(api, player, GHOSTSPEAK_AMULET_ID, { ground: false });

  const wearingGhostspeakAmulet = (player) =>
    player.getEquipment().get(Equipment.AMULET_SLOT)?.getId?.() === GHOSTSPEAK_AMULET_ID;

  function giveGhostspeakAmulet(player) {
    if (ownsGhostspeakAmulet(player)) return false;
    if (player.getInventory().isFull()) {
      player.sendMessage("You need some free inventory space before Father Urhney can give you the amulet.");
      return false;
    }
    player.getInventory().adds(GHOSTSPEAK_AMULET_ID, 1);
    return true;
  }

  /** Rise the ghost from the coffin for this player, once, until the quest ends. */
  function ensureGhost(player) {
    if (quest.getStage(player) >= STAGE_COMPLETE) return;
    if (ghostByPlayer.has(player)) return;
    const npc = api.spawnNpc({
      id: NpcIdentifiers.RESTLESS_GHOST,
      x: GHOST_SPAWN_X,
      y: GHOST_SPAWN_Y,
      z: 0,
      wanderRadius: GHOST_WANDER_RADIUS,
      owner: player,
      ownerOnly: true,
    });
    if (npc) {
      ghostByPlayer.set(player, npc);
      npc.performAnimation(new Animation(4019));
      player.getPacketSender().sendSoundEffect(1595, 1, 0);
      later(npc, 100, () => { if (ghostByPlayer.get(player) === npc) removeGhost(player); });
    }
  }

  function removeGhost(player) {
    const npc = ghostByPlayer.get(player);
    if (!npc) return;
    ghostByPlayer.delete(player);
    TaskManager.cancelTasks(npc);
    api.removeNpc(npc);
  }

  /** The private ghost follows its owner; drop it on logout like the other quest NPCs. */
  function handleLogout({ player }) {
    if (!player) return;
    removeGhost(player);
    const scene = scenes.get(player);
    if (scene) { scenes.delete(player); scene.leave(player, true); }
    const pending = opening.get(player); if (pending) TaskManager.cancelTasks(pending);
    opening.delete(player);
  }

  /** Swap a coffin object for another id in place (the reference's loc change). */
  function replaceObject(object, newId) {
    const location = object.getLocation();
    ObjectManager.deregister(object, true);
    ObjectManager.register(
      new GameObject(
        newId,
        new Location(location.getX(), location.getY(), location.getZ()),
        object.getType(),
        object.getFace(),
        object.getPrivateArea() ?? null
      ),
      true
    );
  }

  // The journal as live sends it, line for line, stray <str> tags included (105338 ticks 645, 860,
  // 1094, 1269 and 1635; 105419 tick 2665 for the finished one).
  const NAVY = "<col=000080>", RED = "<col=800000>";
  const JOURNAL_AERECK = ["<str>Father Aereck asked me to help him deal with the Ghost <str>in the", "<str>graveyard next to the church."];
  const JOURNAL_AERECK_LUMBRIDGE = [JOURNAL_AERECK[0], "<str>graveyard next to the church in Lumbridge."];
  const JOURNAL_URHNEY = [
    "<str>I found Father Urhney in the far west of the swamp south of",
    "<str>Lumbridge. <str>He gave me an Amulet of Ghostspeak to talk to the",
    "<str>ghost.",
  ];
  const JOURNAL_GHOST = [
    "<str>I spoke to the Ghost and he told me he could not rest in <str>peace",
    "<str>because an evil wizard had stolen his skull.",
  ];
  const JOURNAL_BY_STAGE = {
    [STAGE_STARTED]: [
      ...JOURNAL_AERECK,
      `${NAVY}I should find ${RED}Father Urhney${NAVY} who is an expert on ${RED}ghosts${NAVY}.`,
      `${NAVY}He lives in a ${RED}shack${NAVY} in the far west of ${RED}Lumbridge Swamp${NAVY}.`,
    ],
    [STAGE_SPOKEN_URHNEY]: [
      ...JOURNAL_AERECK,
      ...JOURNAL_URHNEY,
      `${NAVY}I should talk to the ${RED}Ghost${NAVY} in the graveyard next to the church`,
      `${NAVY}in Lumbridge to find out why it is haunting the ${RED}graveyard`,
      `${RED}crypt.`,
    ],
    [STAGE_SPOKEN_GHOST]: [
      ...JOURNAL_AERECK_LUMBRIDGE,
      ...JOURNAL_URHNEY,
      ...JOURNAL_GHOST,
      `${NAVY}I should go and search the ${RED}Wizards' Tower ${RED}South West of`,
      `${RED}Lumbridge${NAVY} for the ${RED}Ghost's Skull.`,
    ],
    [STAGE_OBTAINED_SKULL]: [
      ...JOURNAL_AERECK_LUMBRIDGE,
      ...JOURNAL_URHNEY,
      ...JOURNAL_GHOST,
      "<str>I found the Ghost's Skull in the basement of the Wizards'",
      "<str><str>Tower. It was guarded by a skeleton, but I took it anyway.",
      `${NAVY}I should take the ${RED}Skull${NAVY} back to the ${RED}Ghost${NAVY} coffin so it can rest.`,
    ],
    [STAGE_COMPLETE]: [
      ...JOURNAL_AERECK,
      "<str>I found Father Urhney in the swamp south of Lumbridge. <str>He",
      "<str>gave me an Amulet of Ghostspeak to talk to the ghost.",
      ...JOURNAL_GHOST,
      "<str>I found the Ghost's Skull in the basement of the Wizard's",
      "<str><str>Tower. It was guarded by a skeleton, but I took it anyway.",
      "<str>I placed the Skull in the Ghost's coffin, and allowed it <str>to rest",
      "<str>in peace once more, with gratitude for my help.",
      "",
      "<col=ff0000>QUEST COMPLETE!",
    ],
  };

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    // Not started: only the overview's start sentence is read from this line (105338 tick 579).
    if (stage < STAGE_STARTED) return [`I can start this quest by talking to ${RED}Father Aereck</col> in the chapel in ${RED}Lumbridge</col>.`];
    return JOURNAL_BY_STAGE[Math.min(stage, STAGE_COMPLETE)];
  }

  function reward(player) {
    player.getSkillManager().addExperiences(Skill.PRAYER, 1125);
  }

  function selectVariant({ npcId, player }) {
    const stage = quest.getStage(player);

    if (npcId === NpcIdentifiers.FATHER_AERECK) {
      if (stage >= STAGE_COMPLETE) {
        return { page: "Father Aereck", variant: "after-completion-of-the-restless-ghost" };
      }
      if (stage === STAGE_STARTED) {
        return { page: "The Restless Ghost", variant: "starting-out-talking-to-father-aereck-again" };
      }
      if (stage === STAGE_SPOKEN_URHNEY) {
        return { page: "The Restless Ghost", variant: "talking-to-father-urhney-talking-to-father-aereck" };
      }
      if (stage === STAGE_SPOKEN_GHOST) {
        return { page: "The Restless Ghost", variant: "talking-to-the-restless-ghost-talking-to-father-aereck" };
      }
      if (stage >= STAGE_OBTAINED_SKULL) {
        // No dump variant for "skull found but not carried"; use the found branch.
        return { page: "The Restless Ghost", variant: "after-retrieving-the-skull-talking-to-father-aereck-with-the-skull" };
      }
      return { page: "The Restless Ghost", variant: "starting-out" };
    }

    if (npcId === NpcIdentifiers.FATHER_URHNEY) {
      if (stage === STAGE_STARTED) {
        return { page: "The Restless Ghost", variant: "talking-to-father-urhney" };
      }
      if (stage >= STAGE_COMPLETE) {
        return { page: "Father Urhney", variant: "after-the-restless-ghost" };
      }
      if (stage >= STAGE_SPOKEN_URHNEY) {
        return { page: "The Restless Ghost", variant: "talking-to-father-urhney-if-the-ghostspeak-amulet-is-ever-lost" };
      }
      return { page: "Father Urhney", variant: "before-the-restless-ghost" };
    }

    if (npcId === NpcIdentifiers.RESTLESS_GHOST) {
      if (stage === 0 || stage >= STAGE_COMPLETE) {
        // Stage 0 = the dump's only ghost page; completion has no variant.
        return { page: "Restless ghost", variant: "before-the-restless-ghost" };
      }
      if (!wearingGhostspeakAmulet(player)) {
        return {
          page: "The Restless Ghost",
          variant: stage > STAGE_SPOKEN_URHNEY
            ? "talking-to-the-restless-ghost-talking-to-the-restless-ghost-again-without-the-amulet-of-ghostspeak"
            : "talking-to-the-restless-ghost-without-wearing-the-amulet-of-ghostspeak",
        };
      }
      if (stage === STAGE_SPOKEN_URHNEY) {
        return { page: "The Restless Ghost", variant: "talking-to-the-restless-ghost-while-wearing-the-amulet-of-ghostspeak" };
      }
      if (stage === STAGE_SPOKEN_GHOST) {
        return { page: "The Restless Ghost", variant: "talking-to-the-restless-ghost-talking-to-the-restless-ghost-again-with-the-amulet-of-ghostspeak" };
      }
      return { page: "The Restless Ghost", variant: "after-retrieving-the-skull-talking-to-the-restless-ghost" };
    }

    return null;
  }

  function answerCondition({ npcId, player, text }) {
    if (npcId !== NpcIdentifiers.FATHER_URHNEY) return null;
    const value = String(text).toLowerCase();
    if (value.includes("currently has it in their inventory")) return carriesGhostspeakAmulet(player);
    if (value.includes("stored in a bank")) return ownsGhostspeakAmulet(player);
    if (value.includes("does not have inventory space")) return player.getInventory().isFull();
    if (value.includes("has inventory space")) return !player.getInventory().isFull();
    return null;
  }

  function warnBeforeStart(event) {
    if (event.npcId === NpcIdentifiers.FATHER_AERECK && event.prompt === "Start The Restless Ghost quest?" && event.player.getSkillManager().getCombatLevel() < 10) {
      event.warning = "Before starting this quest, be aware that your combat level is lower than the recommended level of 10.";
    }
  }

  /** Aereck's "Thank you, but I'd better be going." is for a player who has asked him nothing yet (Wiki transcript). */
  function goodbyeOption(notice) {
    if (notice.npcId !== NpcIdentifiers.FATHER_AERECK) return;
    const unused = notice.chosen ? GOODBYE_BEFORE_ASKING : GOODBYE_AFTER_ASKING;
    if (notice.options.some((option) => option.id === unused)) notice.options = notice.options.filter((option) => option.id !== unused);
  }

  function handleStartHook({ player, npcId, hook }) {
    if (npcId !== NpcIdentifiers.FATHER_AERECK || hook !== QUEST_START_HOOK) return;
    if (quest.getStage(player) >= STAGE_STARTED) return;
    quest.setStage(player, STAGE_STARTED);
  }

  function handleAction(event) {
    const { player, npcId, stepId } = event;
    if (npcId !== NpcIdentifiers.FATHER_URHNEY) return;
    if (stepId === "d7Bg2n") { event.text = "Father Urhney sighs."; event.box = { statement: true }; return; }
    if (stepId === URHNEY_GIVE_AMULET_MESSAGE_ID || stepId === "xk28r_" || URHNEY_GIVE_AMULET_ACTION_IDS.has(stepId)) {
      event.handled = true;
      if (stepId === "xk28r_") event.text = "Father Urhney hands you an amulet of ghostspeak.";
      // An amulet the player already owns counts as given: without this the stage stayed at the start and
      // every later talk replayed Urhney's whole introduction.
      const owned = ownsGhostspeakAmulet(player);
      const given = !owned && giveGhostspeakAmulet(player);
      if (given) event.box = { items: [GHOSTSPEAK_AMULET_ID] };
      if ((owned || given) && quest.getStage(player) === STAGE_STARTED) quest.setStage(player, STAGE_SPOKEN_URHNEY);
    }
  }

  function handleDialogueLine(event) {
    if (event.npcId !== NpcIdentifiers.RESTLESS_GHOST || event.text !== "Ooh, thank you. That would be such a great relief!") return;
    event.after = () => { if (quest.getStage(event.player) === STAGE_SPOKEN_URHNEY) quest.setStage(event.player, STAGE_SPOKEN_GHOST); };
  }

  function atCoffin(event) {
    const at = event.object.getLocation();
    return at.getX() === 3249 && at.getY() === 3192 && at.getZ() === 0;
  }
  function openCoffin(event) {
    if (!atCoffin(event) || opening.has(event.player)) return;
    const { player } = event;
    const pending = {}; opening.set(player, pending);
    player.sendMessage("You open the coffin.");
    player.getMovementQueue().setBlockMovement(true);
    later(pending, 1, () => { player.performAnimation(new Animation(536)); player.getPacketSender().sendSoundEffect(54, 1, 0); });
    // The second sound belongs to the rising ghost: a finished quest's coffin opens without it (3171 tick 389).
    const rises = !quest.isComplete(player) && !ghostByPlayer.has(player);
    later(pending, 2, () => { replaceObject(event.object, OPEN_COFFIN_ID); if (rises) player.getPacketSender().sendSoundEffect(GHOST_RISE_COFFIN_SOUND, 1, 0); });
    later(pending, 4, () => { opening.delete(player); player.getMovementQueue().setBlockMovement(false); if (player.isRegistered()) ensureGhost(player); });
  }
  /**
   * Search: with the skull it goes into the coffin, as both route captures finish the quest (105338
   * tick 1570, 105419 tick 2632). Otherwise a game message until the ghost has told its story
   * (105336 before the quest, 105338 tick 899 at stage 2), the Wiki transcript's box after that,
   * and the complete skeleton once it rests (105338 tick 1625). Clicks during the opening do nothing,
   * as live (105419: Search at tick 2477 inside the open from 2473 gets no answer).
   */
  function searchOpenCoffin(event) {
    if (!atCoffin(event) || opening.has(event.player)) return;
    const { player } = event;
    if (quest.isComplete(player)) { statement(player, "There's a nice and complete skeleton in here!"); return; }
    if (placeSkull(player)) return;
    ensureGhost(player);
    if (quest.getStage(player) >= STAGE_SPOKEN_GHOST) statement(player, "There's a skeleton without a skull in here.");
    else player.sendMessage("You search the coffin and find some human remains.");
  }
  function closeCoffin(event) {
    if (!atCoffin(event) || opening.has(event.player)) return;
    event.player.sendMessage("You close the coffin.");
    event.player.getPacketSender().sendSoundEffect(COFFIN_CLOSE_SOUND, 1, 0);
    replaceObject(event.object, ObjectIdentifiers.COFFIN_4);
  }
  function takeSkullFromAltar({ player }) {
    const stage = quest.getStage(player);
    if (player.getInventory().getAmount(GHOSTS_SKULL_ID) > 0) { statement(player, "You already have the Ghost's skull."); return; }
    if (stage >= STAGE_COMPLETE) { statement(player, "Surprisingly, this altar is empty. Probably because you took the skull off it earlier."); return; }
    if (stage < STAGE_SPOKEN_GHOST) { statement(player, "That skull looks scary. You have no reason to take it."); return; }
    if (player.getInventory().isFull()) { player.sendMessage("You don't have enough inventory space for the skull."); return; }
    player.getInventory().adds(GHOSTS_SKULL_ID, 1);
    quest.setStage(player, STAGE_OBTAINED_SKULL);
    player.getPacketSender().sendVarbit(SKULL_TAKEN_VARBIT, 1).sendVarbit(SKELETON_HIDDEN_VARBIT, 1).sendSoundEffect(1746, 1, 0);
    player.sendMessage("The skeleton in the corner suddenly comes to life!");
    if (skeleton) api.removeNpc(skeleton);
    // It strolls a tile from its corner once it has lost the player (105338 ticks 1258-1329).
    skeleton = api.spawnNpc({ id: NpcIdentifiers.SKELETON_16, x: 3120, y: 9569, z: 0, wanderRadius: 1 });
    if (!skeleton) return;
    const npc = skeleton;
    npc.__skipDefaultRespawn = true;
    npc.performAnimation(new Animation(4017));
    later(npc, 2, () => { if (npc.isRegistered()) npc.getCombat().attack(player); });
    later(npc, 100, () => { if (skeleton === npc) { api.removeNpc(npc); skeleton = null; } });
  }

  class ReleaseScene extends TemplatedInstanceArea {
    constructor(player) {
      super(4, 4); this.owner = player;
      for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) this.setChunk(0, x, y, { sourceChunkX: 404 + x, sourceChunkY: 397 + y, sourcePlane: 0, rotation: 0 });
    }
    sourceTile(x, y) { return this.tile(x - 3232, y - 3176, 0); }
    canTeleport() { return false; }
    canAttack() { return false; }
    destroy() { if (this.ghost) api.removeNpc(this.ghost); super.destroy(); }
    postLeave(actor, logout) {
      if (actor === this.owner) {
        scenes.delete(actor); TaskManager.cancelTasks(this);
        actor.getMovementQueue().setBlockMovement(false); actor.setUntargetable(false);
        setCutsceneInterface(actor, false);
        actor.getPacketSender().sendVarbit(12393, 0).sendCameraUnlock(false).sendCameraReset().closeSubInterface((161 << 16) | 1);
      }
      super.postLeave(actor, logout);
    }
  }
  function sceneCamera(player, scene, camera, look, rate = 100) {
    const c = scene.sourceTile(camera[0], camera[1]), l = scene.sourceTile(look[0], look[1]);
    const options={rate,rate2:rate,heightRelative:false};
    player.getPacketSender().sendCameraMoveTo(c.getX(), c.getY(), camera[2], options).sendCameraLookAt(l.getX(), l.getY(), look[2], options);
  }
  function fade(player, out) { player.getPacketSender().sendSubInterface((161 << 16) | 1, 174, 1, { postScripts: [{ scriptId: 948, args: out ? [0, 255, 0, 0, 50] : [0, 0, 0, 255, 50] }] }); }
  function releaseSpirit(player) {
    const scene = new ReleaseScene(player); scenes.set(player, scene);
    player.getMovementQueue().reset().setBlockMovement(true); player.setUntargetable(true);
    // Menus hidden and side tabs closed for the scene, back as it ends (105419 ticks 2635 and 2654).
    setCutsceneInterface(player, true);
    player.getPacketSender().sendVarbit(12393, 1);
    for(let axis=0;axis<5;axis++)CameraShake.send(player.getPacketSender(), "atmospheric", axis,0,0,0);
    fade(player, true);
    player.moveTo(scene.sourceTile(3248, 3192)); scene.enter(player);
    later(scene, 2, () => {
      const tile = scene.sourceTile(3248, 3193);
      const ghost = api.spawnNpc({ id: NpcIdentifiers.RESTLESS_GHOST, x: tile.getX(), y: tile.getY(), z: 0, owner: player, ownerOnly: true, wanderRadius: 0 });
      scene.ghost = ghost; if (ghost) { scene.enter(ghost); ghost.forceChat("Release! Thank you"); }
      fade(player, false); sceneCamera(player, scene, [3252, 3193, 350], [3246, 3193, 200]);
      api.core.NpcDialogue.sendDialogueChatLine(player, "Restless ghost", "Release! Thank you stranger..");
      player.getPacketSender().sendChatboxInterface(231).sendNpcHeadOnInterface(NpcIdentifiers.RESTLESS_GHOST, (231 << 16) | 2)
        .sendString("Restless ghost", (231 << 16) | 4).sendString("Release! Thank you stranger..", (231 << 16) | 6)
        .sendString("", (231 << 16) | 5).sendInterfaceFlagsRange((231 << 16) | 5, -1, -1, 0);
    });
    later(scene, 6, () => scene.ghost?.forceChat("stranger.."));
    for (const [tick, from, to, cycles] of [[10, [3248,3193], [3244,3193],60], [12,[3244,3193],[3244,3190],60], [14,[3244,3190],[3253,3181],95]]) later(scene, tick, () => {
      if (tick === 10) { scene.ghost?.performAnimation(new Animation(4018)); player.getPacketSender().sendSoundEffect(748, 1, 0); }
      player.getPacketSender().sendProjectile(scene.sourceTile(...from), scene.sourceTile(...to), 0, cycles, 668, 50, 50, null, 0, 30, 0);
      if (tick === 12) sceneCamera(player, scene, [3240,3193,900], [3243,3191,25]);
      if (tick === 14) { const l=scene.sourceTile(3253,3181); player.getPacketSender().sendCameraLookAt(l.getX(),l.getY(),25,{rate:5,rate2:5,heightRelative:false}); }
    });
    later(scene, 19, () => {
      if (scene.ghost) api.removeNpc(scene.ghost);
      scene.leave(player, false); player.moveTo(new Location(3247,3193,0)); player.getPacketSender().sendInterfaceRemoval();
      later(player, 3, () => finishRelease(player));
    });
  }
  function finishRelease(player) {
    if (!player.getAttribute(FINISH_ATTRIBUTE)) return;
    player.setAttribute(FINISH_ATTRIBUTE, 0); quest.complete(player);
  }
  function putSkullInCoffin(event) {
    if (event.itemId !== GHOSTS_SKULL_ID || !atCoffin(event)) return;
    if (opening.has(event.player)) { event.handled = true; return; }
    if (event.objectId === ObjectIdentifiers.COFFIN_4) { statement(event.player, "Maybe I should open it first."); event.handled = true; return; }
    if (![OPEN_COFFIN_ID, ObjectIdentifiers.COFFIN_12, ObjectIdentifiers.COFFIN_13].includes(event.objectId)) return;
    event.handled = true;
    placeSkull(event.player);
  }
  /** The skull goes into the open coffin and the release begins. False when this player has none to place. */
  function placeSkull(player) {
    if (quest.getStage(player) !== STAGE_OBTAINED_SKULL || player.getAttribute(FINISH_ATTRIBUTE) || player.getInventory().getAmount(GHOSTS_SKULL_ID) <= 0) return false;
    player.sendMessage("You put the skull in the coffin."); player.performAnimation(new Animation(832));
    player.getPacketSender().sendSoundEffect(1744, 1, 0);
    player.getInventory().deleteNumber(GHOSTS_SKULL_ID, 1);
    player.setAttribute(FINISH_ATTRIBUTE, 1);
    player.getPacketSender().sendConfig(VARP_RESTLESS_GHOST, STAGE_COMPLETE).sendVarbit(COFFIN_SKULL_VARBIT, 1);
    removeGhost(player); later(player, 1, () => { if (player.isRegistered()) releaseSpirit(player); });
    return true;
  }
  function inspectSkull({ player }) { statement(player, "It's the skull of the ghost that is haunting Lumbridge graveyard. Maybe I should return this back to the ghost's coffin.", GHOSTS_SKULL_ID); return true; }
  function dropSkull(event) {
    if (event.itemId !== GHOSTS_SKULL_ID) return;
    event.handled = true;
    const player=event.player;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0, GHOSTS_SKULL_ID, "Dropping this skull here will destroy it!"))
      .add(new ActionDialogue(1, { execute: () => {
        player.getDialogueManager().reset();
        api.sendMultiChatboxPrompt(player, "Are you sure you want to drop the skull?", "Yes.", () => {
          if (player.getInventory().getAmount(GHOSTS_SKULL_ID) > 0) player.getInventory().deleteNumber(GHOSTS_SKULL_ID, 1);
          player.getPacketSender().sendVarbit(SKULL_TAKEN_VARBIT, 0).sendInterfaceRemoval();
        }, "No.", () => player.getPacketSender().sendInterfaceRemoval());
      } })));
  }
  function restoreState({ player }) {
    player.getPacketSender().sendVarbit(SKULL_TAKEN_VARBIT, Number(quest.isComplete(player) || player.getInventory().getAmount(GHOSTS_SKULL_ID) > 0))
      .sendVarbit(COFFIN_SKULL_VARBIT, Number(quest.isComplete(player) || Boolean(player.getAttribute(FINISH_ATTRIBUTE)))).sendVarbit(SKELETON_HIDDEN_VARBIT, 0);
    finishRelease(player);
  }

  function giveSkullToGhost(event) {
    if (event.itemId !== GHOSTS_SKULL_ID) return;
    if ((event.npcId ?? event.target.getId?.()) !== NpcIdentifiers.RESTLESS_GHOST) return;
    event.player.sendMessage("I can't give it to him. It goes right through him.");
    event.handled = true;
  }

  quest = registerQuest(api, {
    key: "the_restless_ghost",
    name: "The Restless Ghost",
    varpId: VARP_RESTLESS_GHOST,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    completionJingleId: 152,
    completionJingleLengthMs: 6325,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    questPoints: 1,
    varpValue: (stage, player) => player.getAttribute(FINISH_ATTRIBUTE) ? STAGE_COMPLETE : stage,
    xpRewards: [{ skillId: Skill.PRAYER.getIndex(), amount: 1125, label: "Prayer" }],
    scrollItemId: GHOSTS_SKULL_ID,
    otherRewards: ["A Ghostspeak Amulet"],
    journalAsSent: true,
    buildJournal,
    onReward: reward,
  });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:menu", warnBeforeStart);
  api.onCustomEvent("npc-dialogue:menu", goodbyeOption);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:line", handleDialogueLine);
  api.persistAttribute(FINISH_ATTRIBUTE, 0);
  api.onPlayerLogin(restoreState);
  api.onPlayerLogout(handleLogout);
  api.onObjectFirstClick(ObjectIdentifiers.COFFIN_4, openCoffin);
  api.onObjectFirstClick([OPEN_COFFIN_ID, ObjectIdentifiers.COFFIN_12, ObjectIdentifiers.COFFIN_13], searchOpenCoffin);
  api.onObjectSecondClick([OPEN_COFFIN_ID, ObjectIdentifiers.COFFIN_12, ObjectIdentifiers.COFFIN_13], closeCoffin);
  api.onObjectFirstClick(SKULL_ALTAR_IDS, takeSkullFromAltar);
  api.onItemOnObject(putSkullInCoffin);
  api.onItemOnNpc(giveSkullToGhost);
  api.onItemAction("Ghost's skull", { Inspect: inspectSkull });
  api.onItemDropPolicy(dropSkull);
};
