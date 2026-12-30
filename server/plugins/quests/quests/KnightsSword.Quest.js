/** The Knight's Sword: revision 240 capture 20260817T113003 and the OSRS Wiki. */
module.exports = function registerKnightsSwordQuest(api) {
  const { Skill, Equipment, Location, GameObject, ObjectManager, Animation, CountdownTask, TaskManager, World, DialogueChainBuilder, ActionDialogue, StatementDialogue, ItemStatementDialogue, NpcDialogue, Item, ItemOnGroundManager, ItemIdentifiers, NpcIdentifiers, ObjectIdentifiers } = api.core;
  const { registerQuest, startTranscript, questStartMessage } = require("../QuestRuntime");
  const { ownsAnywhere } = require("../OwnedItems.Quests");

  const SQUIRE_NPC_ID = NpcIdentifiers.SQUIRE_14;
  const THURGO_NPC_ID = NpcIdentifiers.THURGO;
  const RELDO_NPC_IDS = new Set([NpcIdentifiers.RELDO, NpcIdentifiers.RELDO_2]);

  const VARP_KNIGHTS_SWORD = 122;
  const STAGE_NOT_STARTED = 0;
  const STAGE_FIND_RELDO = 1;
  const STAGE_FIND_IMCANDO_DWARF = 2;
  const STAGE_GAVE_THURGO_PIE = 3;
  const STAGE_ASK_SQUIRE_FOR_PORTRAIT = 4;
  const STAGE_FIND_PORTRAIT = 5;
  const STAGE_FIND_MATERIALS = 6;
  const STAGE_COMPLETE = 7;

  const PORTRAIT_ITEM_ID = ItemIdentifiers.PORTRAIT;
  const BLURITE_SWORD_ITEM_ID = ItemIdentifiers.BLURITE_SWORD;
  const BLURITE_ORE_ITEM_ID = ItemIdentifiers.BLURITE_ORE;
  const REDBERRY_PIE_ITEM_ID = ItemIdentifiers.REDBERRY_PIE;
  const IRON_BAR_ITEM_ID = ItemIdentifiers.IRON_BAR;
  const GIANT_DWARF_PIE_ATTRIBUTE = "quest.giant_dwarf.pie";
  const SIR_VYVIN_NPC_ID = NpcIdentifiers.SIR_VYVIN;
  const GIANT_DWARF_AXE_ITEM_IDS = new Set([
    ItemIdentifiers.DWARVEN_BATTLEAXE,
    ItemIdentifiers.DWARVEN_BATTLEAXE_2,
    ItemIdentifiers.DWARVEN_BATTLEAXE_3,
    ItemIdentifiers.DWARVEN_BATTLEAXE_4,
  ]);

  const CUPBOARD_CLOSED_ID = ObjectIdentifiers.CUPBOARD_8;
  const CUPBOARD_OPEN_ID = ObjectIdentifiers.CUPBOARD_9;
  // Capture 105344: open plays 536 + sound 58, shut 535 + sound 57; the pie eat box plays 2393.
  // Capture 105412: Sir Vyvin catching the player uses chathead anim 615 and no sound; both turn to face.
  const CUPBOARD_OPEN_ANIM = 536;
  const CUPBOARD_SHUT_ANIM = 535;
  const CUPBOARD_OPEN_SOUND = 58;
  const CUPBOARD_SHUT_SOUND = 57;
  const PIE_EAT_SOUND = 2393;
  const VYVIN_ANGRY_ANIM = 615;


  const QUEST_START_HOOK = "quest:the-knight-s-sword:start";
  const PIE_HANDOVER_MESSAGE_ID = "1U_fgy"; // "You hand over the pie."
  const PORTRAIT_GIVE_ACTION_ID = "3_D_pF"; // action "Portrait"
  // Thurgo's own page, after the quest: another pie, and another sword.
  const ANOTHER_PIE_OPTION = "Would you like a redberry pie?";
  const ANOTHER_PIE_MESSAGE_ID = "-NgeFj"; // "You hand over the pie. ..."
  const ANOTHER_SWORD_ACTION_ID = "Pxwbxo";
  const ANOTHER_SWORD_CONDITIONS = { Uhwcdt: true, "9KLZO4": false }; // step id -> answer with the ore and bars
  const ANOTHER_PIE_CONDITIONS = { xdHeYu: true, YtsiqS: false }; // when "Another? By Guthix, ..." plays isn't known
  const SWORD_SMITH_MESSAGE_ID = "7zBX9C"; // "You give the blurite ore and iron bars…"
  const SWORD_HANDIN_ACTION_ID = "7-huYO"; // action "Blurite sword"

  const PAGE_SQUIRE = "Squire";
  const PAGE_QUESTS = "The Knight's Sword";
  const PAGE_THURGO = "Thurgo";

  const VARIANT_AFTER_QUEST = "standard-dialogue-after-the-knight-s-sword";
  const VARIANT_SQUIRE_START = "talking-to-the-squire";
  const VARIANT_SQUIRE_EARLY =
    "talking-to-the-squire-talking-to-the-squire-again-after-starting-the-quest-but-before-talking-to-thurgo";
  const VARIANT_SQUIRE_AFTER_PIE = "talking-to-the-squire-after-giving-thurgo-a-redberry-pie";
  const VARIANT_SQUIRE_WITH_PORTRAIT =
    "talking-to-the-squire-after-giving-thurgo-a-redberry-pie-talking-to-the-squire-again-after-finding-the-portrait";
  const VARIANT_SQUIRE_WITHOUT_PORTRAIT =
    "talking-to-the-squire-after-giving-thurgo-a-redberry-pie-talking-to-the-squire-again-before-finding-the-portrait";
  const VARIANT_SQUIRE_GIVE_SWORD = "giving-the-sword-to-the-squire";
  const VARIANT_SQUIRE_BEFORE_SWORD = "creating-the-sword-talking-to-the-squire-before-making-the-sword";
  const VARIANT_THURGO_BEFORE_RELDO = "talking-to-the-squire-talking-to-thurgo-before-talking-to-reldo";
  const VARIANT_THURGO_WITH_PIE = "talking-to-thurgo-talking-to-thurgo-with-a-redberry-pie";
  const VARIANT_THURGO_WITHOUT_PIE = "talking-to-thurgo-talking-to-thurgo-without-a-redberry-pie";
  const VARIANT_THURGO_GIVE_PORTRAIT = "giving-thurgo-the-portrait";
  const VARIANT_THURGO_WITHOUT_PORTRAIT = "talking-to-thurgo-talking-to-thurgo-again-without-the-portrait";
  const VARIANT_SWORD_MADE = "creating-the-sword-after-the-sword-has-been-made";
  const VARIANT_SWORD_BOTH = "creating-the-sword-giving-both-the-iron-bars-and-blurite-to-thurgo";
  const VARIANT_SWORD_BARS_ONLY = "creating-the-sword-talking-to-thurgo-with-only-the-iron-bars";
  const VARIANT_SWORD_ORE_ONLY = "creating-the-sword-talking-to-thurgo-with-only-the-blurite";
  const VARIANT_SWORD_NO_MATERIALS = "creating-the-sword-talking-to-thurgo-without-the-materials";
  const VARIANT_RELDO = "talking-to-reldo";

  const CONDITION_NOT_MET_THURGO = "hasn't met thurgo";
  const CONDITION_MET_THURGO = "already met thurgo";
  const CONDITION_WITHOUT_10_MINING = "without 10 mining";
  const CONDITION_WIELDING_SWORD = "wielding the sword";
  const CONDITION_SWORD_IN_INVENTORY = "sword is in the player's inventory";
  const CONDITION_NOT_ALREADY_MET_THURGO = "hasn't already met thurgo";

  const CHOICE_IMCANDO_DWARVES = "What do you know about the Imcando dwarves?";
  const LINE_PICTURE_REQUEST = "Could you bring me a picture";

  let quest;

  const hasItem = (player, itemId, amount = 1) =>
    player.getInventory().getAmount(itemId) >= amount;

  const isWieldingSword = (player) =>
    player.getEquipment().get(Equipment.WEAPON_SLOT)?.getId?.() === BLURITE_SWORD_ITEM_ID;

  const ownsSword = (player) =>
    hasItem(player, BLURITE_SWORD_ITEM_ID) || isWieldingSword(player);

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

  // Journal text from captures 105410 (stages 1-2), 105412 (stages 3-5, 7) and 105344 (stage 6
  // with the sword). Stage 6 before the sword is not captured; it keeps the stage-6 history
  // and states Thurgo's request from his dialogue.
  const START_HISTORY = [
    "<str>I told the Squire I would help him to replace the sword <str>he had",
    "<str>lost. It could only be made by an Imcando Dwarf.",
  ];
  const PIE_HISTORY = [
    "<str>I found an Imcando Dwarf named Thurgo thanks to <str>information",
    "<str>provided by Reldo. He wasn't very talkative <str>until I gave him a",
  ];
  const PORTRAIT_HISTORY = [
    "<str>Redberry pie, which he gobbled up. <str>Thurgo needed a picture of",
  ];

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage === STAGE_NOT_STARTED) {
      return [
        "I can start this quest by talking to the <col=800000>Squire</col>",
        "in the courtyard of the <col=800000>White Knights' Castle</col>.",
        "",
        "I need <col=800000>level 10 Mining</col> to obtain blurite ore.",
      ];
    }
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>Thurgo needed a picture of the sword before he could start",
        "<str>work on a replacement. I took him a portrait of it. After",
        "<str>bringing Thurgo two iron bars and some blurite ore he made",
        "<str>me a fine replica of Sir Vyvin's Sword, which I returned to the",
        "<str>Squire for a reward.",
        "",
        "<col=ff0000>QUEST COMPLETE!",
      ];
    }
    const lines = [...START_HISTORY];
    if (stage === STAGE_FIND_RELDO) {
      lines.push(
        "<col=000080>The Squire suggests I speak to <col=800000>Reldo<col=000080> in the <col=800000>Varrock <col=800000>Palace",
        "<col=800000>Library<col=000080> for information about the <col=800000>Imcando Dwarves."
      );
      return lines;
    }
    if (stage === STAGE_FIND_IMCANDO_DWARF) {
      lines.push(
        "<col=000080>Reldo couldn't give me much information about the <col=800000>Imcando",
        "<col=800000><col=000080>except a few live on the <col=800000>southern peninsula of Asgarnia, <col=000080>they",
        "<col=000080>dislike strangers, and LOVE <col=800000>redberry pies."
      );
      return lines;
    }
    lines.push(...PIE_HISTORY);
    if (stage === STAGE_GAVE_THURGO_PIE) {
      lines.push("<str>Redberry pie, which he gobbled up.", "<col=000080>He will help me now I have gained his trust through <col=800000>pie.");
    } else if (stage === STAGE_ASK_SQUIRE_FOR_PORTRAIT) {
      lines.push(
        "<str>Redberry pie, which he gobbled up.",
        "<col=800000>Thurgo<col=000080> needs a <col=800000>picture of the sword<col=000080> before he can help.",
        "<col=000080>I should probably ask the <col=800000>Squire<col=000080> about obtaining one."
      );
    } else if (stage === STAGE_FIND_PORTRAIT) {
      lines.push(...PORTRAIT_HISTORY, "<str>the sword to replace.");
      if (hasItem(player, PORTRAIT_ITEM_ID)) {
        lines.push(
          "<col=000080>I now have a picture of the <col=800000>Knight's Sword<col=000080> - I should take it to",
          "<col=000080><col=800000>Thurgo<col=000080> so that he can duplicate it."
        );
      } else {
        lines.push(
          "<col=000080>The Squire told me about a <col=800000>portrait<col=000080> of Sir Vyvin's father which",
          "<col=000080>has a <col=800000>picture of the sword<col=000080> in <col=800000>Sir Vyvin's room."
        );
      }
    } else if (stage === STAGE_FIND_MATERIALS) {
      lines.push(
        ...PORTRAIT_HISTORY,
        "<str>the sword before he could <str>start work on a replacement. I took",
        "<str>him a portrait of it."
      );
      if (ownsSword(player)) {
        lines.push(
          "<str>Thurgo has now smithed me a replica of Sir Vyvin's sword.",
          "",
          "<col=000080>I should return it to the <col=800000>Squire<col=000080> for my <col=800000>reward."
        );
      } else {
        lines.push(
          "",
          "<col=800000>Thurgo<col=000080> needs <col=800000>two iron bars<col=000080> and some <col=800000>blurite ore<col=000080> to make",
          "<col=000080>the sword. Blurite can be found in the caves below his home."
        );
      }
    }
    return lines;
  }

  function reward(player) {
    player.getSkillManager().addExperiences(Skill.SMITHING, 12725);
  }

  function selectVariant({ npcId, player }) {
    const stage = quest.getStage(player);

    if (npcId === SQUIRE_NPC_ID) {
      if (stage >= STAGE_COMPLETE) {
        return { page: PAGE_SQUIRE, variant: VARIANT_AFTER_QUEST };
      }
      if (stage === STAGE_NOT_STARTED) {
        return { page: PAGE_QUESTS, variant: VARIANT_SQUIRE_START };
      }
      if (stage <= STAGE_FIND_IMCANDO_DWARF) {
        return { page: PAGE_QUESTS, variant: VARIANT_SQUIRE_EARLY };
      }
      if (stage <= STAGE_ASK_SQUIRE_FOR_PORTRAIT) {
        // Keep old stage-3 saves resumable; the line callback commits the portrait request.
        return { page: PAGE_QUESTS, variant: VARIANT_SQUIRE_AFTER_PIE };
      }
      if (stage === STAGE_FIND_PORTRAIT) {
        return hasItem(player, PORTRAIT_ITEM_ID)
          ? { page: PAGE_QUESTS, variant: VARIANT_SQUIRE_WITH_PORTRAIT }
          : { page: PAGE_QUESTS, variant: VARIANT_SQUIRE_WITHOUT_PORTRAIT };
      }
      return ownsSword(player)
        ? { page: PAGE_QUESTS, variant: VARIANT_SQUIRE_GIVE_SWORD }
        : { page: PAGE_QUESTS, variant: VARIANT_SQUIRE_BEFORE_SWORD };
    }

    if (npcId === THURGO_NPC_ID) {
      if (stage === STAGE_NOT_STARTED) return null;
      if (stage >= STAGE_COMPLETE) {
        return { page: PAGE_THURGO, variant: VARIANT_AFTER_QUEST };
      }
      if (stage === STAGE_FIND_RELDO) {
        return { page: PAGE_QUESTS, variant: VARIANT_THURGO_BEFORE_RELDO };
      }
      if (stage === STAGE_FIND_IMCANDO_DWARF) {
        return hasItem(player, REDBERRY_PIE_ITEM_ID)
          ? { page: PAGE_QUESTS, variant: VARIANT_THURGO_WITH_PIE }
          : { page: PAGE_QUESTS, variant: VARIANT_THURGO_WITHOUT_PIE };
      }
      if (stage <= STAGE_FIND_PORTRAIT) {
        if (stage === STAGE_FIND_PORTRAIT && hasItem(player, PORTRAIT_ITEM_ID)) {
          return { page: PAGE_QUESTS, variant: VARIANT_THURGO_GIVE_PORTRAIT };
        }
        return { page: PAGE_QUESTS, variant: VARIANT_THURGO_WITHOUT_PORTRAIT };
      }
      // Stage 6: pick by what the player is carrying.
      if (ownsSword(player)) {
        return { page: PAGE_QUESTS, variant: VARIANT_SWORD_MADE };
      }
      const hasBars = hasItem(player, IRON_BAR_ITEM_ID, 2);
      const hasOre = hasItem(player, BLURITE_ORE_ITEM_ID);
      if (hasBars && hasOre) {
        return { page: PAGE_QUESTS, variant: VARIANT_SWORD_BOTH };
      }
      if (hasBars) {
        return { page: PAGE_QUESTS, variant: VARIANT_SWORD_BARS_ONLY };
      }
      if (hasOre) {
        return { page: PAGE_QUESTS, variant: VARIANT_SWORD_ORE_ONLY };
      }
      return { page: PAGE_QUESTS, variant: VARIANT_SWORD_NO_MATERIALS };
    }

    if (RELDO_NPC_IDS.has(npcId) && stage === STAGE_FIND_RELDO) {
      return { page: PAGE_QUESTS, variant: VARIANT_RELDO };
    }
    return null;
  }

  const hasSwordMaterials = (player) => hasItem(player, BLURITE_ORE_ITEM_ID) && hasItem(player, IRON_BAR_ITEM_ID, 2);

  function answerCondition({ npcId, player, text, stepId }) {
    const value = String(text).toLowerCase();
    if (npcId === SQUIRE_NPC_ID) {
      if (value.includes(CONDITION_NOT_MET_THURGO)) return !metThurgo(player);
      if (value.includes(CONDITION_MET_THURGO)) return metThurgo(player);
      if (value.includes(CONDITION_WITHOUT_10_MINING)) {
        if (value.includes("20 combat")) return false; // The menu hook supplies the appropriate warning once.
        return player.getSkillManager().getCurrentLevel(Skill.MINING) < 10;
      }
      if (value.includes(CONDITION_WIELDING_SWORD)) return isWieldingSword(player);
      if (value.includes(CONDITION_SWORD_IN_INVENTORY)) {
        return hasItem(player, BLURITE_SWORD_ITEM_ID);
      }
      return null;
    }
    if (npcId === THURGO_NPC_ID) {
      if (Object.hasOwn(ANOTHER_SWORD_CONDITIONS, stepId)) return hasSwordMaterials(player) === ANOTHER_SWORD_CONDITIONS[stepId];
      if (Object.hasOwn(ANOTHER_PIE_CONDITIONS, stepId)) return ANOTHER_PIE_CONDITIONS[stepId];
      if (value.includes(CONDITION_NOT_ALREADY_MET_THURGO)) return !metThurgo(player);
      if (value.includes(CONDITION_MET_THURGO)) return metThurgo(player);
      return null;
    }
    return null;
  }

  // "Yes." on "Start The Knight's Sword quest?".
  function handleStartHook({ player, npcId, hook }) {
    if (npcId !== SQUIRE_NPC_ID || hook !== QUEST_START_HOOK) return;
    if (quest.getStage(player) >= STAGE_FIND_RELDO) return;
    quest.setStage(player, metThurgo(player) ? STAGE_FIND_IMCANDO_DWARF : STAGE_FIND_RELDO);
    player.sendMessage(questStartMessage(player, "The Knight's Sword"));
  }

  function metThurgo(player) {
    const request = { player, key: "giant_dwarf", complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete || Boolean(player.getAttribute(GIANT_DWARF_PIE_ATTRIBUTE));
  }

  function handleQuestLine(event) {
    const { player, npcId, text } = event;
    if (RELDO_NPC_IDS.has(npcId) && String(text).startsWith("Well, not totally random.") && quest.getStage(player) === STAGE_FIND_RELDO) {
      event.before = () => quest.setStage(player, STAGE_FIND_IMCANDO_DWARF);
    }
    if (npcId === THURGO_NPC_ID && quest.getStage(player) === STAGE_GAVE_THURGO_PIE && String(text).includes(LINE_PICTURE_REQUEST)) {
      event.before = () => quest.setStage(player, STAGE_ASK_SQUIRE_FOR_PORTRAIT);
    }
    if (npcId === SQUIRE_NPC_ID && text === "Ok, I'll try and get that then." && quest.getStage(player) >= STAGE_GAVE_THURGO_PIE && quest.getStage(player) <= STAGE_ASK_SQUIRE_FOR_PORTRAIT) {
      event.before = () => quest.setStage(player, STAGE_FIND_PORTRAIT);
    }
  }

  /** After the quest he is offered a pie only by someone carrying one (rsprox 232/03131: no such option without). */
  function offerAnotherPie(event) {
    if (event.npcId !== THURGO_NPC_ID || quest.getStage(event.player) < STAGE_COMPLETE || !Array.isArray(event.options)) return;
    if (!hasItem(event.player, REDBERRY_PIE_ITEM_ID)) event.options = event.options.filter(({ text }) => text !== ANOTHER_PIE_OPTION);
  }

  function warnBeforeStart(event) {
    if (event.npcId !== SQUIRE_NPC_ID || !String(event.prompt).includes("Start The Knight's Sword")) return;
    const mining = event.player.getSkillManager().getCurrentLevel(Skill.MINING) < 10;
    const combat = event.player.getSkillManager().getCombatLevel() < 20;
    if (mining && combat) event.warning = "Before starting this quest, be aware that one or more of your skill levels are lower than what is required to fully complete it. Your combat level is also lower than the recommended level of 20.";
    else if (mining) event.warning = "Before starting this quest, be aware that one or more of your skill levels are lower than what is required to fully complete it.";
    else if (combat) event.warning = "Before starting this quest, be aware that your combat level is lower than the recommended level of 20.";
  }

  function findTail(steps, id) {
    for (let i = 0; i < steps.length; i++) {
      if (steps[i].id === id) return steps.slice(i + 1);
      for (const option of steps[i].options ?? []) {
        const tail = findTail(option.steps ?? [], id);
        if (tail) return tail;
      }
      const tail = findTail(steps[i].steps ?? [], id);
      if (tail) return tail;
    }
    return null;
  }

  /**
   * GiantDwarf owns Thurgo only while it actually has a Thurgo conversation for this player,
   * mirroring its own variant selector: the items stage with the rusty axe awaiting its iron
   * bar, a repairable axe in hand, or the repaired axe lost. With the axe fully restored and
   * kept, there is no repair to discuss and the sword request resumes.
   */
  function giantDwarfOwnsThurgo(player) {
    const request = { player, key: "giant_dwarf", stage: null };
    api.emitCustomEvent("quest:get-stage", request);
    const stage = Number(request.stage) || 0;
    if (stage < 20 || stage >= 50) return false;
    const [rusty, sharpened, sapphires] = GIANT_DWARF_AXE_ITEM_IDS;
    const unrepaired = hasItem(player, rusty) || hasItem(player, sapphires);
    if (unrepaired && Boolean(player.getAttribute(GIANT_DWARF_PIE_ATTRIBUTE))) return true;
    if (unrepaired || hasItem(player, sharpened)) return true;
    const repaired = player.getAttribute("quest.giant_dwarf.axe-repaired") === true
      || player.getAttribute("quest.giant_dwarf.fixed-axe") === true;
    if (!repaired) return false;
    const ownsAxe = [...GIANT_DWARF_AXE_ITEM_IDS].some((itemId) => ownsAnywhere(api, player, itemId));
    const modelBit = (Number(player.getAttribute("quest.giant_dwarf.model")) || 0) & 4;
    return !ownsAxe && !modelBit;
  }

  // A pie handover sets stage 3 before the captured sword-request tail is shown. If the
  // player cancels/logs out before that tail, replay it from WITH_PIE without a second pie.
  function thurgoTalkTo(event) {
    const npcId = event.npcId ?? event.npc?.getId?.();
    if (npcId !== THURGO_NPC_ID || quest.getStage(event.player) !== STAGE_GAVE_THURGO_PIE) return false;
    if (giantDwarfOwnsThurgo(event.player)) return false;
    event.handled = true;
    startTranscript(api, event.player, THURGO_NPC_ID, PAGE_QUESTS, VARIANT_THURGO_WITH_PIE,
      (steps) => findTail(steps, "QZPa_e") ?? []);
    return true;
  }

  function feedThurgo(event) {
    const { player } = event;
    event.handled = true;
    if (quest.getStage(player) !== STAGE_FIND_IMCANDO_DWARF || !hasItem(player, REDBERRY_PIE_ITEM_ID)) { event.end = true; return; }
    quest.setStage(player, STAGE_GAVE_THURGO_PIE);
    eatPie(player, () => startTranscript(api, player, THURGO_NPC_ID, PAGE_QUESTS, VARIANT_THURGO_WITH_PIE,
      steps => findTail(steps, "QZPa_e") ?? []));
  }

  /** Any later pie: the same three boxes, then his thanks on his own page. */
  function feedThurgoAgain(event) {
    const { player } = event;
    event.handled = true;
    if (quest.getStage(player) < STAGE_COMPLETE || !hasItem(player, REDBERRY_PIE_ITEM_ID)) { event.end = true; return; }
    eatPie(player, () => startTranscript(api, player, THURGO_NPC_ID, PAGE_THURGO, VARIANT_AFTER_QUEST,
      steps => [...(findTail(steps, ANOTHER_PIE_MESSAGE_ID) ?? []).slice(0, 1), ...steps])); // his thanks, then his menu again
  }

  /** Takes a pie; he eats it over nine ticks (rsprox 227/910356, 241/911425), then `thanks` plays. */
  function eatPie(player, thanks) {
    player.getInventory().deleteNumber(REDBERRY_PIE_ITEM_ID, 1);
    api.emitCustomEvent("knights-sword:pie-given", { player });
    const manager = player.getDialogueManager(), chain = new DialogueChainBuilder();
    chain.add(new ItemStatementDialogue(0, REDBERRY_PIE_ITEM_ID, "You hand over the pie.<br> <br> "));
    manager.startDialogues(chain);
    const current = manager.getCurrent();
    const valid = () => player.isRegistered?.() !== false && manager.getCurrent() === current;
    const disableContinue = () => player.getPacketSender().sendInterfaceFlagsRange((193 << 16), -1, -1, 0).sendInterfaceScript(2868, [""]);
    disableContinue();
    TaskManager.submit(new CountdownTask(player, 3, () => {
      if (!valid()) return;
      ItemStatementDialogue.send(player, REDBERRY_PIE_ITEM_ID, "You hand over the pie.<br>Thurgo eats the pie.<br> ");
      player.getPacketSender().sendSound(PIE_EAT_SOUND, 1, 0);
      disableContinue();
    }));
    TaskManager.submit(new CountdownTask(player, 9, () => {
      if (!valid()) return;
      const done = new DialogueChainBuilder();
      done.add(new ItemStatementDialogue(0, REDBERRY_PIE_ITEM_ID, "You hand over the pie.<br>Thurgo eats the pie.<br>Thurgo pats his stomach."));
      done.add(new ActionDialogue(1, { execute: thanks }));
      manager.startDialogues(done);
    }));
  }

  function handleDialogueAction(event) {
    const { player, npcId, stepId } = event;

    if (npcId === THURGO_NPC_ID) {
      if (stepId === PIE_HANDOVER_MESSAGE_ID) return feedThurgo(event);
      if (stepId === ANOTHER_PIE_MESSAGE_ID) return feedThurgoAgain(event);
      if (stepId === ANOTHER_SWORD_ACTION_ID) {
        event.handled = true;
        if (quest.getStage(player) < STAGE_COMPLETE || !hasSwordMaterials(player)) { event.end = true; return; }
        player.getInventory().deleteNumber(BLURITE_ORE_ITEM_ID, 1);
        player.getInventory().deleteNumber(IRON_BAR_ITEM_ID, 2);
        player.getInventory().adds(BLURITE_SWORD_ITEM_ID, 1);
        return;
      }
      if (stepId === "4UKOc3" || stepId === "EWOYJR") { event.box = { statement: true }; return; }
      if (stepId === "KYiD0w") {
        if (!hasItem(player, PORTRAIT_ITEM_ID)) { event.end = true; return; }
        event.text = "You give the portrait to Thurgo. Thurgo studies the portrait.";
        event.box = { items: [PORTRAIT_ITEM_ID] };
        return;
      }
      if (stepId === PORTRAIT_GIVE_ACTION_ID) {
        if (quest.getStage(player) !== STAGE_FIND_PORTRAIT || !hasItem(player, PORTRAIT_ITEM_ID)) { event.end = true; event.handled = true; return; }
        player.getInventory().deleteNumber(PORTRAIT_ITEM_ID, player.getInventory().getAmount(PORTRAIT_ITEM_ID)); // Wiki Portrait: Thurgo takes every copy
        quest.setStage(player, STAGE_FIND_MATERIALS);
        event.handled = true;
        return;
      }
      if (stepId === SWORD_SMITH_MESSAGE_ID) {
        if (quest.getStage(player) !== STAGE_FIND_MATERIALS || !hasItem(player, BLURITE_ORE_ITEM_ID) || !hasItem(player, IRON_BAR_ITEM_ID, 2) || ownsSword(player)) { event.end = true; return; }
        event.box = { items: [BLURITE_SWORD_ITEM_ID] };
        if (hasItem(player, BLURITE_ORE_ITEM_ID) && hasItem(player, IRON_BAR_ITEM_ID, 2)) {
          player.getInventory().deleteNumber(BLURITE_ORE_ITEM_ID, 1);
          player.getInventory().deleteNumber(IRON_BAR_ITEM_ID, 2);
          player.getInventory().adds(BLURITE_SWORD_ITEM_ID, 1);
        }
        return; // leave handled false so the message still shows
      }
      return;
    }

    if (npcId === SQUIRE_NPC_ID && stepId === "40MG6g") { event.box = { statement: true }; return; }
    if (npcId === SQUIRE_NPC_ID && stepId === SWORD_HANDIN_ACTION_ID) {
      event.handled = true;
      event.end = true;
      if (quest.getStage(player) !== STAGE_FIND_MATERIALS || !hasItem(player, BLURITE_SWORD_ITEM_ID)) return;
      if (hasItem(player, BLURITE_SWORD_ITEM_ID)) {
        player.getInventory().deleteNumber(BLURITE_SWORD_ITEM_ID, 1);
      }
      quest.complete(player);
      event.handled = true;
      event.end = true;
    }
  }

  function statement(player, text) {
    const chain = new DialogueChainBuilder();
    chain.add(new StatementDialogue(0, text));
    player.getDialogueManager().startDialogues(chain);
  }

  // Capture 105412: Sir Vyvin's line (anim 615), then a statement; player and Vyvin face each other.
  function caughtByVyvin(player, vyvin) {
    player.setPositionToFace?.(vyvin.getLocation());
    // Face the player for the catch only: a kept tile face would make the watch gate below
    // treat Sir Vyvin as looking at that tile after he walks away.
    const at = player.getLocation().clone();
    vyvin.setPositionToFace?.(at);
    TaskManager.submit(new CountdownTask(vyvin, 1, () => {
      if (vyvin.getPositionToFace?.()?.equals?.(at)) vyvin.setPositionToFace(null);
    }));
    const chain = new DialogueChainBuilder();
    chain.add(new NpcDialogue(0, SIR_VYVIN_NPC_ID, "HEY! Just WHAT do you THINK you are DOING??? STAY OUT of MY cupboard!", undefined, VYVIN_ANGRY_ANIM));
    chain.add(new StatementDialogue(1, "Maybe you need to get Sir Vyvin further away from his cupboard..."));
    player.getDialogueManager().startDialogues(chain);
  }

  function searchCupboard(player) {
    // Capture 105412: both outside the portrait stage and while already holding the portrait
    // the search gives this statement box, not a chat message.
    if (quest.getStage(player) !== STAGE_FIND_PORTRAIT || hasItem(player, PORTRAIT_ITEM_ID)) {
      statement(player, "There is just a load of junk in here.");
      return;
    }
    for (const npc of World.getNpcs()) {
      if (npc.getId() !== SIR_VYVIN_NPC_ID) continue;
      const at = npc.getLocation();
      if (at.getZ() !== 2 || at.getX() < 2983 || at.getX() > 2989 || at.getY() < 3333 || at.getY() > 3337) continue;
      const target = npc.getInteractingMobile?.()?.getLocation() ?? npc.getPositionToFace?.();
      const face = npc.getFace?.().getDirection();
      const dx = target ? target.getX() - at.getX() : face?.getX() ?? 0;
      const dy = target ? target.getY() - at.getY() : face?.getY() ?? 0;
      if ((player.getLocation().getX() - at.getX()) * dx + (player.getLocation().getY() - at.getY()) * dy >= 0) {
        caughtByVyvin(player, npc);
        return;
      }
    }
    const chain = new DialogueChainBuilder();
    chain.add(new StatementDialogue(0, "You find a small portrait in here which you take."));
    chain.add(new ActionDialogue(1, { execute: () => {
      if (!hasItem(player, PORTRAIT_ITEM_ID) && quest.getStage(player) >= STAGE_FIND_PORTRAIT && !quest.isComplete(player)) {
        // Capture 105412 tick 4473: a full inventory drops the portrait on the player's tile.
        if (!player.getInventory().isFull()) player.getInventory().adds(PORTRAIT_ITEM_ID, 1);
        else ItemOnGroundManager.registerLocation(player, new Item(PORTRAIT_ITEM_ID, 1), player.getLocation().clone(), undefined, { goesGlobal: false, despawnDelay: 200 });
      }
      player.getDialogueManager().reset();
    } }));
    player.getDialogueManager().startDialogues(chain);
  }

  // Sir Vyvin's cupboard (id 2271 closed, 2272 open): open swaps the model,
  // search hands over the portrait once the squire has pointed to it.
  function openCupboard(event) {
    if (event.objectId !== CUPBOARD_CLOSED_ID) return false;
    event.handled = true;
    event.player.performAnimation(new Animation(CUPBOARD_OPEN_ANIM));
    event.player.getPacketSender().sendSound(CUPBOARD_OPEN_SOUND, 1, 0);
    replaceObject(event.object, CUPBOARD_OPEN_ID);
    return true;
  }

  function searchCupboardObject(event) {
    if (event.objectId !== CUPBOARD_OPEN_ID) return false;
    event.handled = true;
    searchCupboard(event.player);
    return true;
  }

  function shutCupboard(event) {
    if (event.objectId !== CUPBOARD_OPEN_ID) return false;
    event.handled = true;
    event.player.performAnimation(new Animation(CUPBOARD_SHUT_ANIM));
    event.player.getPacketSender().sendSound(CUPBOARD_SHUT_SOUND, 1, 0);
    replaceObject(event.object, CUPBOARD_CLOSED_ID);
    return true;
  }

  function handleItemOnNpc(event) {
    const { player, npcId, itemId } = event;
    let variant;
    if (npcId === THURGO_NPC_ID && itemId === PORTRAIT_ITEM_ID && quest.getStage(player) === STAGE_FIND_PORTRAIT) variant = VARIANT_THURGO_GIVE_PORTRAIT;
    if (npcId === THURGO_NPC_ID && itemId === REDBERRY_PIE_ITEM_ID && quest.getStage(player) === STAGE_FIND_IMCANDO_DWARF) variant = VARIANT_THURGO_WITH_PIE;
    if (npcId === THURGO_NPC_ID && [BLURITE_ORE_ITEM_ID, IRON_BAR_ITEM_ID].includes(itemId) && quest.getStage(player) === STAGE_FIND_MATERIALS) variant = selectVariant({ player, npcId }).variant;
    if (npcId === SQUIRE_NPC_ID && itemId === BLURITE_SWORD_ITEM_ID && quest.getStage(player) === STAGE_FIND_MATERIALS) variant = VARIANT_SQUIRE_GIVE_SWORD;
    if (!variant) return;
    event.handled = true;
    startTranscript(api, player, npcId, PAGE_QUESTS, variant);
  }

  quest = registerQuest(api, {
    key: "the_knights_sword",
    name: "The Knight's Sword",
    varpId: VARP_KNIGHTS_SWORD,
    startedValue: STAGE_FIND_RELDO,
    completionValue: STAGE_COMPLETE,
    questPoints: 1,
    completionJingleId: 153,
    completionJingleLengthMs: 9955,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    xpRewards: [{ skillId: Skill.SMITHING.getIndex(), amount: 12725, label: "Smithing" }],
    scrollItemId: BLURITE_SWORD_ITEM_ID,
    buildJournal,
    onReward: reward,
  });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:line", handleQuestLine);
  api.onCustomEvent("npc-dialogue:menu", warnBeforeStart);
  api.onCustomEvent("npc-dialogue:menu", offerAnotherPie);
  api.onCustomEvent("npc-dialogue:action", handleDialogueAction);
  api.onObjectInteraction("Cupboard", { Open: openCupboard, Search: searchCupboardObject, Shut: shutCupboard });
  api.onNpcInteraction("Thurgo", { "Talk-to": thurgoTalkTo });
  api.onItemOnNpc(handleItemOnNpc);
};
