/**
 * Romeo & Juliet, from the user's RSProx capture Romeo&Juliet.bin (revision 243, rjquest 0 -> 100,
 * ticks 190-2290) and the Wiki; the facts and their ticks are in docs/quests/romeo-and-juliet/README.md.
 *
 * Talks play the "Romeo & Juliet" transcript variants (npc-dialogues.json); this file picks them, answers
 * their conditions, hands the items over as live does, and plays the sermon, the potion mixing, the
 * drink at the Apothecary's and the two cutscenes (Juliet's room and the crypt) at the recorded ticks.
 */
const CameraShake = require("../../interface/CameraShake.plugin");
const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");
const CHATHEADS = require("../data/romeo-and-juliet-chatheads.json").npcs;

module.exports = function registerRomeoAndJulietQuest(api) {
  const { Animation, Graphic, World, TaskManager, CountdownTask, DialogueChainBuilder, ActionDialogue, StatementDialogue,
    ItemStatementDialogue, Item, ItemIdentifiers, NpcIdentifiers } = api.core;
  const { registerQuest, startTranscript, questStartMessage } = require("../QuestRuntime");

  const ROMEO = NpcIdentifiers.ROMEO;
  /** juliet_multi_visible: the Juliet players click (multinpc on romjul_juliet_visible); live heads her lines with it. */
  const JULIET_MULTI = 6268;
  /** juliet: the cutscene's Juliet. */
  const JULIET = NpcIdentifiers.JULIET;
  const JULIET_IDS = new Set([JULIET_MULTI, JULIET]);
  const FATHER_LAWRENCE = NpcIdentifiers.FATHER_LAWRENCE;
  const APOTHECARY = NpcIdentifiers.APOTHECARY;
  const PHILLIPA = NpcIdentifiers.PHILLIPA;
  const DRAUL = NpcIdentifiers.DRAUL_LEPTOC;
  /** romeo_juliet_pew_sleeping_man / _woman: Father Lawrence's congregation. */
  const SLEEPING_MAN = 5042;
  const SLEEPING_WOMAN = 5041;
  const QUEST_NPCS = new Set([ROMEO, FATHER_LAWRENCE, APOTHECARY, PHILLIPA, DRAUL, ...JULIET_IDS]);

  const VARP = 144; // rjquest
  const STAGE = { STARTED: 10, MESSAGE: 20, DELIVERED: 30, LAWRENCE: 40, APOTHECARY: 50, CRYPT: 60, COMPLETE: 100 };
  /** romjul_juliet_visible: 0 Juliet at home, 1 gone to the crypt (stage 60), 2 back after the quest. */
  const JULIET_VARBIT = 1838;
  const DOOR = api.core.CacheDefinitions.getLocId("fai_varrock_castle_door"); // 11773, Juliet's door

  const BERRIES = ItemIdentifiers.CADAVA_BERRIES;
  const MESSAGE = ItemIdentifiers.MESSAGE;
  const POTION = ItemIdentifiers.CADAVA_POTION;

  /**
   * Saves from before this capture: the message went at Romeo's hand-over box and the berries at the
   * Apothecary's, with these attributes standing in for them. Live keeps both items until later
   * (ticks 670 and 1116), so the attributes are only read, to carry such a save on.
   */
  const LEGACY_MESSAGE = "romeo-and-juliet:message-delivered";
  const LEGACY_BERRIES = "romeo-and-juliet:berries-handed-over";
  /** The real tile a player saved inside a cutscene copy comes back to. */
  const SCENE_EXIT = "romeo-and-juliet:scene-exit";

  const RJ = (variant) => ({ page: "Romeo & Juliet", variant });
  /** Romeo gives another lamp for one lost before it was used. */
  const LAMP_VARIANT = RJ("post-quest-claiming-an-antique-lamp-from-romeo");
  const lamps = require("../../items/Replacements.QuestRewardLamps")(api, {
    lamp: "ROMEO_AND_JULIET", count: 1, attribute: "romeo-and-juliet:unused-lamps", ...LAMP_VARIANT,
    isComplete: (player) => quest.isComplete(player),
  });
  const POTION_VARIANT = "delivering-the-potion-talking-to-juliet";
  const CRYPT_VARIANT = "rescuing-juliet-talking-to-romeo";
  const APOTHECARY_FIRST = "making-the-cadava-potion-talking-to-the-apothecary";
  const APOTHECARY_AGAIN = `${APOTHECARY_FIRST}-again`;
  const LOOK_VARIANT = `${APOTHECARY_AGAIN}-look-at-the-potion`;
  const DRINK_VARIANT = `${APOTHECARY_AGAIN}-drinking-the-potion-at-the-apothecary-s`;
  const OUTSIDE_VARIANT = `${APOTHECARY_AGAIN}-attempting-to-drink-the-potion-elsewhere`;

  /** Step ids in the "Romeo & Juliet" transcript. */
  const STEP = {
    JULIET_GIVES_MESSAGE: "2xqCe8", JULIET_GIVES_ANOTHER: "KmL5hw", DRAUL_NOTICES_MESSAGE: "mHvTuS",
    ROMEO_TAKES_MESSAGE: "azqQuD", ROMEO_FOLDS_MESSAGE: "nn0y_2",
    SERMON: "QBkmu3",
    APOTHECARY_TAKES_BERRIES: "3oxHI6", APOTHECARY_TAKES_BERRIES_AGAIN: "Be9l32", APOTHECARY_MIXES: "oQbceL",
    APOTHECARY_GIVES_POTION: "eeTqTE", APOTHECARY_GIVES_POTION_AGAIN: "Cw477j",
    ROMEO_SPOTS_POTION: "nla3Gs", DRAUL_NOTICES_POTION: "CtX0-_",
    LOOK_AT_POTION: "JoDYXh", DRINK_OUTSIDE: "kLjElL", DRINK: "tS4Bn9",
    ROMEO_APPROACHES: "jeOC21",
    JULIET_TAKES_POTION: "9YlDKS", JULIET_SCENE: "LEub3y", CRYPT_SCENE: "UCaOJi", QUEST_COMPLETE: "PO2Wli",
  };

  const ANIM = { APOTHECARY_MIX: 3283, DRINK_CADAVA: 3284, EAT: 829, DEATH: 836 };
  const GFX = { HEART: 574, ZEDS: 277, SMOKEPUFF_LARGE: 188, DRINK_CADAVA: 1618 };
  const SOUND = { SMOKEPUFF: 1930, LIQUID: 2401, FEMALE_DEATH: 505, WALK_AWAY: 1815, WALK_TOWARD: 1816 };
  const JINGLE = { JULIET_DIES: 120, ROMEO_CUTSCENE: 168 };
  const CHAT = { SLEEP: 13977, BORED3: 564, SHOCK1: 571 };
  const STILL = { rate: 100, rate2: 100, heightRelative: false };
  const glide = (rate) => ({ rate, rate2: rate, heightRelative: false });

  /** Lines Romeo or Juliet says with trollromance_heart over their head (capture ticks 237-2015). */
  const HEART_LINES = new Set([
    "Oh yes, Juliet!",
    "Ahh, yes Juliet, she's my one true love. Well, one of my one true loves! If you see her, could you tell her that she is the love of my long and that I life to be with her?",
    "Oh yes, Juliet is very different...please tell her that she is the love of my long and that I life to be with her?",
    "Oh, I remember how she loved it when I would sing up to her balcony! She would reward me with her own personal items...",
    "Oh, there is so much to tell...she is my true love, we intend to spend together forever...I can tell you so much about her..",
    "Oh, a message! A message! I've never had a message before...",
    "Me too! I can't wait! Do you think it will be soon?",
    "Her cousin and I are getting on well though. Thanks for your help.",
    "Oh how my heart soars to hear this news! Please take this message to him with great haste.",
  ]);
  /** Juliet's greeting has the heart only while the player still has her message (tick 551, not 558). */
  const JULIET_ASKS_ABOUT_MESSAGE = "Hello there...have you delivered the message to Romeo yet? What news do you have from my loved one?";

  let quest;
  const Scenes = createQuestScenes(api, { recoveryAttribute: SCENE_EXIT });
  /** Per-player timers of the sermon and the drink, so an Escape or logout can stop them. */
  const timers = new Map();
  /** Players in Juliet's scene or the crypt, from its first fade out until the controls are back. */
  const inCutscene = new WeakSet();
  /** Players on the drink's wake-up line, with its spent fade overlay still mounted. */
  const wakeUp = new WeakSet();
  /** This conversation's berry hand-over, so a potion is given once per hand-over. */
  const berryHandover = new WeakSet();
  const mixed = new WeakSet();

  const normalize = (text) => String(text ?? "").replace(/\s+/g, " ").trim();
  const held = (player, id) => player.getInventory().getAmount(id) > 0;
  const stageOf = (player) => quest.getStage(player);
  const hasMessage = (player) => held(player, MESSAGE) || Boolean(player.getAttribute(LEGACY_MESSAGE));
  const hasBerries = (player) => held(player, BERRIES) || Boolean(player.getAttribute(LEGACY_BERRIES));

  // ------------------------------------------------------------------------------------------
  // Journal (captured at stages 10-60; ticks 351, 548, 710, 794, 1381, 1723)
  // ------------------------------------------------------------------------------------------

  const DONE = [
    ["I have agreed to find Juliet for Romeo and tell her how he", "feels. For some reason he can't just do this himself."],
    ["I found Juliet on the Western edge of Varrock, and told her", "about Romeo. She gave me a message to take back."],
    ["I delivered the message to Romeo, and he was sad to hear", "that Juliet's father opposed their marriage. However, he said",
      "that Father Lawrence might be able to overcome this."],
    ["I found Father Lawrence and he suggested the use of a", "potion to fool Juliet's father that she is dead so that Romeo",
      "and Juliet can be together in peace."],
    ["I went to the Apothecary regarding making this cadava potion,", "and he told me to bring him some cadava berries."],
    ["After the Apothecary made me the potion, I delivered it to", "Juliet. She asked me to tell Romeo the plan."],
  ];
  const N = "@qj_normal@", H = "@qj_highlight@";
  const CURRENT = {
    [STAGE.STARTED]: [`${N}I should go and speak to ${H}Juliet${N}. I can find her ${H}west${N} of ${H}Varrock.`],
    [STAGE.MESSAGE]: [`${N}I should take the ${H}message${N} from ${H}Juliet${N} to ${H}Romeo${N} in ${H}Varrock${N}`, `${H}${N}central square.`],
    [STAGE.DELIVERED]: [`${N}I should find ${H}Father Lawrence${N} and see how we can help. I can`,
      `${H}${N}find him in his ${H}church${N} in the ${H}north-east${N} of ${H}Varrock.`],
    [STAGE.LAWRENCE]: [`${N}I need to find the ${H}Apothecary${N} to make a ${H}cadava potion${N}. Maybe`,
      `${H}${N}${H}Romeo${N} will know where the ${H}Apothecary${N} is.`],
    [STAGE.CRYPT]: [`${N}I have to find ${H}Romeo${N} and tell him what's happened.`],
  };

  function buildJournal(player) {
    const stage = stageOf(player);
    const struck = (count) => DONE.slice(0, count).flat().map((line) => `<str>${line}`);
    if (stage >= STAGE.COMPLETE) {
      // Ours: no capture shows the finished journal; every recorded line struck, then the server's usual close.
      return [...struck(6), "", "<col=ff0000>QUEST COMPLETE!"];
    }
    if (stage >= STAGE.CRYPT) return [...struck(6), ...CURRENT[STAGE.CRYPT]];
    if (stage >= STAGE.APOTHECARY) {
      // Ours: only the line with the potion is recorded (tick 1381); without it, the Apothecary's errand.
      return [...struck(5), held(player, POTION)
        ? `${N}I should take this ${H}cadava potion${N} to ${H}Juliet.`
        : `${N}I need to bring some ${H}cadava berries${N} to the ${H}Apothecary.`];
    }
    for (const stageValue of [STAGE.LAWRENCE, STAGE.DELIVERED, STAGE.MESSAGE, STAGE.STARTED]) {
      if (stage >= stageValue) return [...struck(stageValue / 10 - 1), ...CURRENT[stageValue]];
    }
    // Ours: the unstarted page is not recorded.
    return [`${N}I can start this quest by speaking to ${H}Romeo${N} in ${H}Varrock${N} central square.`];
  }

  // ------------------------------------------------------------------------------------------
  // Which talk plays
  // ------------------------------------------------------------------------------------------

  function romeoVariant(stage, player) {
    if (stage >= STAGE.COMPLETE) return lamps.missing(player) > 0 ? LAMP_VARIANT : { page: "Romeo" };
    if (stage >= STAGE.CRYPT) return RJ(CRYPT_VARIANT);
    if (stage >= STAGE.APOTHECARY) return RJ("making-the-cadava-potion-talking-to-romeo");
    if (stage >= STAGE.LAWRENCE) return RJ("finding-father-lawrence-talking-to-romeo-after-father-lawrence");
    if (stage >= STAGE.DELIVERED) return RJ("delivering-the-message-talking-to-romeo-again");
    if (stage >= STAGE.MESSAGE) return RJ("delivering-the-message-talking-to-romeo");
    if (stage >= STAGE.STARTED) return RJ("starting-out-talking-to-romeo-again");
    return RJ("starting-out-talking-to-romeo");
  }

  function julietVariant(stage) {
    if (stage >= STAGE.CRYPT) return { page: "Juliet", variant: "standard-dialogue-after-romeo-juliet" };
    if (stage >= STAGE.APOTHECARY) return RJ(POTION_VARIANT);
    if (stage >= STAGE.LAWRENCE) return RJ("finding-father-lawrence-talking-to-juliet-after-father-lawrence");
    if (stage >= STAGE.DELIVERED) return RJ("delivering-the-message-talking-to-juliet");
    if (stage >= STAGE.MESSAGE) return RJ("finding-juliet-talking-to-juliet-again");
    if (stage >= STAGE.STARTED) return RJ("finding-juliet-talking-to-juliet");
    return { page: "Juliet", variant: "standard-dialogue-before-romeo-juliet" };
  }

  function fatherVariant(stage) {
    if (stage >= STAGE.CRYPT) return { page: "Father Lawrence", variant: "standard-dialogue" };
    if (stage >= STAGE.APOTHECARY) return RJ("making-the-cadava-potion-talking-to-father-lawrence");
    if (stage >= STAGE.LAWRENCE) return RJ("finding-father-lawrence-talking-to-father-lawrence-again");
    if (stage >= STAGE.STARTED) return RJ("finding-father-lawrence-talking-to-father-lawrence");
    return { page: "Father Lawrence", variant: "standard-dialogue" };
  }

  /** The Apothecary's own talk until Father Lawrence sends the player, and after the quest (ticks 2042-2060). */
  function apothecaryVariant(stage, player) {
    if (stage === STAGE.LAWRENCE) return RJ(APOTHECARY_FIRST);
    // Stages 50 and 60 (ticks 1103-1143, 1454, 1762): the same talk, its branch picked by what the player carries.
    // A Tail of Two Cats' hat errand (its stages 30 and 40) has him first, as Bone Voyage lets it.
    if ((stage === STAGE.APOTHECARY || stage === STAGE.CRYPT) && !tailOfTwoCatsOwnsApothecary(player)) return RJ(APOTHECARY_AGAIN);
    return null;
  }

  function tailOfTwoCatsOwnsApothecary(player) {
    const request = { player, key: "a_tail_of_two_cats", stage: null };
    api.emitCustomEvent("quest:get-stage", request);
    return request.stage === 30 || request.stage === 40;
  }

  function phillipaVariant(stage) {
    if (stage >= STAGE.COMPLETE) return { page: "Phillipa", variant: "standard-dialogue-after-romeo-juliet" };
    if (stage >= STAGE.CRYPT) return RJ("rescuing-juliet-talking-to-phillipa");
    if (stage >= STAGE.MESSAGE) return RJ("finding-juliet-talking-to-phillipa-after-agreeing-to-deliver-the-message");
    if (stage >= STAGE.STARTED) return RJ("finding-juliet-talking-to-phillipa");
    return { page: "Phillipa", variant: "standard-dialogue-before-romeo-juliet" };
  }

  function draulVariant(stage) {
    if (stage >= STAGE.COMPLETE) return { page: "Draul Leptoc", variant: "after-romeo-juliet" };
    if (stage >= STAGE.CRYPT) return RJ("rescuing-juliet-talking-to-draul-leptoc");
    if (stage >= STAGE.APOTHECARY) return RJ("making-the-cadava-potion-talking-to-draul-leptoc");
    if (stage >= STAGE.DELIVERED) return RJ("delivering-the-message-talking-to-draul-leptoc");
    if (stage >= STAGE.MESSAGE) return RJ("finding-juliet-talking-to-draul-leptoc-after-agreeing-to-deliver-the-message");
    if (stage >= STAGE.STARTED) return RJ("finding-juliet-talking-to-draul-leptoc");
    return { page: "Draul Leptoc", variant: "before-romeo-juliet" };
  }

  function selectVariant({ npcId, player }) {
    const stage = stageOf(player);
    if (npcId === ROMEO) return romeoVariant(stage, player);
    if (JULIET_IDS.has(npcId)) return julietVariant(stage);
    if (npcId === FATHER_LAWRENCE) return fatherVariant(stage);
    if (npcId === APOTHECARY) return apothecaryVariant(stage, player);
    if (npcId === PHILLIPA) return phillipaVariant(stage);
    if (npcId === DRAUL) return draulVariant(stage);
    return null;
  }

  function answerCondition({ npcId, player, text }) {
    const value = String(text).toLowerCase();
    const stage = stageOf(player);
    if (npcId === DRAUL) {
      if (value.includes("has the message")) return held(player, MESSAGE);
      if (value.includes("currently has the cadava potion")) return held(player, POTION);
      return null;
    }
    if (npcId === ROMEO) {
      // The record's condition has no steps of its own, so the whole talk sits under it; its message
      // (ROMEO_APPROACHES) is what live leaves out on a Talk-to.
      if (value.includes("nearby romeo")) return true;
      if (value.includes("has not started romeo & juliet")) return stage < STAGE.STARTED;
      if (value.includes("has completed romeo & juliet")) return stage >= STAGE.COMPLETE;
      if (value.includes("does not have juliet's message")) return !hasMessage(player);
      if (value.includes("has juliet's message")) return hasMessage(player);
      if (value.includes("not carrying a cadava potion")) return !held(player, POTION);
      if (value.includes("is carrying a cadava potion")) return held(player, POTION);
      return null;
    }
    if (JULIET_IDS.has(npcId)) {
      if (value.includes("still has the message")) return hasMessage(player);
      if (value.includes("lost the message")) return !hasMessage(player);
      if (value.includes("doesn't have a cadava potion")) return !held(player, POTION);
      if (value.includes("has a cadava potion")) return held(player, POTION);
      return null;
    }
    if (npcId === FATHER_LAWRENCE) {
      if (value.includes("has not made a cadava potion")) return !held(player, POTION);
      if (value.includes("not carrying a cadava potion")) return !held(player, POTION);
      if (value.includes("is carrying a cadava potion")) return held(player, POTION);
      if (value.includes("has not started romeo & juliet")) return stage < STAGE.STARTED;
      if (value.includes("has started romeo & juliet and talked to juliet")) return stage >= STAGE.MESSAGE && stage < STAGE.CRYPT;
      if (value.includes("has given a cadava potion to juliet")) return stage >= STAGE.CRYPT;
      return null;
    }
    if (npcId === APOTHECARY) {
      if (value.includes("has not started romeo & juliet")) return stage < STAGE.STARTED;
      if (value.includes("has completed romeo & juliet")) return stage >= STAGE.COMPLETE;
      // His own menu's quest option (ticks 1065-1762); after the quest the gossip takes its place (2042).
      if (value.includes("has started the romeo & juliet quest and talked to father lawrence")) {
        return stage >= STAGE.LAWRENCE && stage < STAGE.COMPLETE;
      }
      if (value.includes("does not have cadava berries")) return !hasBerries(player);
      if (value.includes("has cadava berries")) return hasBerries(player);
      // Stage 50 only: at 60 the player who carries berries still reports the potion given (tick 1762).
      if (value.includes("without any cadava berries")) return stage === STAGE.APOTHECARY && !hasBerries(player) && !held(player, POTION);
      if (value.includes("with some cadava berries")) return stage === STAGE.APOTHECARY && hasBerries(player);
      if (value.includes("with the cadava potion")) return stage === STAGE.APOTHECARY && held(player, POTION);
      if (value.includes("after giving juliet the cadava potion")) return stage >= STAGE.CRYPT;
      // His own page opens on the Adventure Paths voucher; no voucher rewards are given here (ticks 1065, 2042 show the menu).
      if (value.includes("combat path voucher and hasn't received all possible rewards")) return false;
      if (value.includes("isn't carrying a combat path voucher")) return true;
      return null;
    }
    return null;
  }

  // ------------------------------------------------------------------------------------------
  // Lines: heads, animations, hearts, stage changes and the scenes' timing
  // ------------------------------------------------------------------------------------------

  /** The NPC talked to, as the chathead data keys it: Juliet is always the multinpc players click. */
  const talkedTo = (npcId) => (JULIET_IDS.has(npcId) ? JULIET_MULTI : npcId);

  /** The head live shows: Juliet at home is the multinpc the player clicked, in the cutscene the actor. */
  function headOf(event) {
    if (typeof event.step.player === "string") return "player";
    const ids = event.step.speaker_ids;
    const id = Array.isArray(ids) && ids.length ? ids[0] : event.npcId;
    if (JULIET_IDS.has(id) && JULIET_IDS.has(event.npcId) && !Scenes.get(event.player)) return JULIET_MULTI;
    return id;
  }

  function capturedExpression(event, head) {
    const speech = normalize(event.step.player ?? event.step.npc ?? event.step.text);
    const entry = CHATHEADS[String(talkedTo(event.npcId))]?.[String(head)]?.[speech];
    if (entry === undefined || typeof entry === "number") return entry;
    return entry[event.playing?.variant] ?? entry["*"];
  }

  function handleDialogueLine(event) {
    const { player, npcId, text } = event;
    if (!QUEST_NPCS.has(npcId)) return;
    const head = headOf(event);
    // Live heads her as juliet_multi_visible, whose cache name is "null", and names the line "Juliet".
    if (head === JULIET_MULTI) { event.speakerId = JULIET_MULTI; event.speakerName = "Juliet"; }
    const expression = capturedExpression(event, head);
    if (expression !== undefined) event.expression = expression;

    const speech = normalize(text);
    if (HEART_LINES.has(speech) || (speech === JULIET_ASKS_ABOUT_MESSAGE && hasMessage(player))) {
      const speaker = event.npc;
      chainBefore(event, () => speaker?.performGraphic?.(new Graphic(GFX.HEART)));
    }

    // Stage changes on the recorded lines.
    if (npcId === ROMEO && speech === "Oh great! And tell her that I want to kiss her a give.") {
      // Tick 296: the start, and its message, come as this line is continued.
      chainAfter(event, () => {
        if (stageOf(player) === 0 && startOffered.has(player)) {
          quest.setStage(player, STAGE.STARTED);
          player.sendMessage(questStartMessage(player, "Romeo & Juliet"));
        }
        startOffered.delete(player);
      });
    }
    if (npcId === ROMEO && speech === "Father Lawrence?") {
      // Tick 670: the message goes, and the stage moves, as this line shows.
      chainBefore(event, () => {
        if (stageOf(player) !== STAGE.MESSAGE || !hasMessage(player)) return;
        if (held(player, MESSAGE)) player.getInventory().deleteNumber(MESSAGE, 1);
        player.setAttribute(LEGACY_MESSAGE, 0);
        quest.setStage(player, STAGE.DELIVERED);
      });
    }
    if (npcId === FATHER_LAWRENCE && speech.startsWith("Then Romeo can collect her from the crypt!")) {
      chainBefore(event, () => { if (stageOf(player) === STAGE.DELIVERED) quest.setStage(player, STAGE.LAWRENCE); });
    }
    if (npcId === APOTHECARY && speech === "I have all that, but I need some Cadava berries.") {
      // Tick 1074: stage 50, and the tailored bush is full again.
      chainBefore(event, () => {
        if (stageOf(player) !== STAGE.LAWRENCE) return;
        quest.setStage(player, STAGE.APOTHECARY);
        api.emitCustomEvent("berry-bushes:fill-tailored", { player });
      });
    }
    if (npcId === APOTHECARY && speech === "Phew! Here is what you need.") chainBefore(event, () => mixPotion(event));
    if (npcId === APOTHECARY && speech.startsWith("Blimey... you've been out for hours!")) {
      // Tick 1451: the fade overlay goes as this line is continued (or closed: handleClosed).
      chainBefore(event, () => wakeUp.add(player));
      chainAfter(event, () => clearWakeUp(player));
    }

    const scene = Scenes.get(player);
    if (scene) sceneLine(event, scene, speech);
  }

  function chainBefore(event, fn) {
    const previous = event.before;
    event.before = previous ? () => { previous(); fn(); } : fn;
  }
  function chainAfter(event, fn) {
    const previous = event.after;
    event.after = previous ? () => { previous(); fn(); } : fn;
  }

  // The crypt walks' turns as recorded (ticks 1955-1965 and 1964-1968); Phillipa's last tile is where she stands.
  const ROMEO_CRYPT_PATH = [[2327, 4645, 0], [2326, 4644, 0], [2325, 4644, 0], [2324, 4643, 0], [2323, 4643, 0]];
  const PHILLIPA_CRYPT_PATH = [[2327, 4645, 0], [2326, 4644, 0], [2325, 4644, 0]];
  function walkPath(scene, npc, path) {
    if (!npc?.isRegistered?.() || !scene.actors.includes(npc)) return;
    for (const tile of path) Scenes.walk(npc, tile);
  }

  /** A scene's actor by NPC id. */
  const actorOf = (scene, id) => scene.actors.find((npc) => npc?.getId?.() === id) ?? null;

  /** Timing inside the two cutscenes: what happens as each line is continued (ticks in the README). */
  function sceneLine(event, scene, speech) {
    const { player } = event;
    if (scene.name === "juliet") {
      if (speech === "Right...bottoms up!") {
        // Continued at 1637: she drinks at 1638 and says "Urk!" at 1640.
        event.pauseTicks = 3;
        chainAfter(event, () => Scenes.later(scene, 1, () => {
          const juliet = actorOf(scene, JULIET);
          juliet?.performAnimation(new Animation(ANIM.DRINK_CADAVA));
          juliet?.performGraphic(new Graphic(GFX.DRINK_CADAVA));
          player.getPacketSender().sendSoundEffect(SOUND.LIQUID, 1, 0);
        }));
      } else if (speech === "Urk!" && event.npcId !== undefined && typeof event.step.player !== "string") {
        // Continued at 1642: she falls at 1643; Phillipa speaks at 1645.
        event.pauseTicks = 3;
        chainAfter(event, () => Scenes.later(scene, 1, () => {
          actorOf(scene, JULIET)?.performAnimation(new Animation(ANIM.DEATH));
          player.getPacketSender().sendSoundEffect(SOUND.FEMALE_DEATH, 1, 0);
        }));
      } else if (speech.startsWith("OH NO...JULIET HAS...DIED?")) {
        // Continued at 1674: Draul comes in at 1675 behind the door, which goes (loc_del, rotation 1), and the
        // camera glides to it.
        chainAfter(event, () => {
          Scenes.actor(scene, DRAUL, [3158, 3427, 1], [3158, 3426]);
          // The copy's door goes for this player only, with its collision, so Draul can step through (1679).
          const door = new api.core.GameObject(DOOR, Scenes.tileFor(scene, [3158, 3426, 1]), 0, 1, scene.area);
          api.core.ObjectManager.deregister(door, false);
          api.core.RegionManager.removeObjectClipping(door);
          player.getPacketSender().sendObjectRemoval(door);
          Scenes.camera(player, [3156, 3421, 425], [3157, 3426, 125], glide(5));
        });
      } else if (speech === "What's all that screaming?") {
        chainAfter(event, () => { const draul = actorOf(scene, DRAUL); if (draul) Scenes.walk(draul, [3158, 3426, 1]); });
      }
      return;
    }
    if (scene.name !== "crypt") return;
    if (speech === "Oh, be quiet...") {
      // Continued at 1925: the fade in, then at 1928 the footsteps and the first shot, "We're here" at 1930.
      event.pauseTicks = 5;
      chainAfter(event, () => {
        Scenes.fade(player, false);
        Scenes.later(scene, 3, () => {
          player.getPacketSender().sendSoundEffect(SOUND.WALK_TOWARD, 1, 0);
          Scenes.camera(player, [2330, 4641, 400], [2342, 4655, 25], STILL);
        });
      });
    } else if (speech === "We're here. Look, Juliet is over there!") {
      // Continued at 1932: the camera looks round the crypt and comes back at 1947; the next line at 1948.
      event.pauseTicks = 16;
      chainAfter(event, () => {
        Scenes.camera(player, [2334, 4647, 375], [2322, 4639, 250], glide(10));
        Scenes.later(scene, 5, () => Scenes.camera(player, [2330, 4647, 375], [2320, 4639, 250], glide(5)));
        Scenes.later(scene, 8, () => Scenes.camera(player, [2324, 4644, 250], [2320, 4639, 200], glide(5)));
        Scenes.later(scene, 15, () => Scenes.camera(player, [2330, 4641, 400], [2342, 4655, 25], STILL));
      });
    } else if (speech === "Ohhh, ok then...") {
      // Continued at 1953: Romeo is put on 2330,4645 at 1954 and walks from 1955, west along the coffins and then
      // down to Juliet (1965); Phillipa comes in at 1963 and walks from 1964; Romeo speaks at 1967. A teleport or a
      // spawn clears the queue on its own tick, so each walk starts the tick after, through the recorded turns.
      event.pauseTicks = 14;
      chainAfter(event, () => {
        Scenes.later(scene, 1, () => {
          const romeo = actorOf(scene, ROMEO);
          romeo?.moveTo(Scenes.tileFor(scene, [2330, 4645, 0]));
          Scenes.camera(player, [2322, 4639, 300], [2328, 4654, 25], STILL);
          Scenes.later(scene, 1, () => walkPath(scene, romeo, ROMEO_CRYPT_PATH));
        });
        Scenes.later(scene, 10, () => {
          const cousin = Scenes.actor(scene, PHILLIPA, [2331, 4645, 0]);
          Scenes.later(scene, 1, () => walkPath(scene, cousin, PHILLIPA_CRYPT_PATH));
        });
      });
    }
  }

  // ------------------------------------------------------------------------------------------
  // Hand-overs and actions
  // ------------------------------------------------------------------------------------------

  const startOffered = new WeakSet();
  function handleStartHook({ player, npcId, hook }) {
    if (npcId === ROMEO && hook === "quest:romeo-juliet:start" && stageOf(player) === 0) startOffered.add(player);
  }

  function handleDialogueAction(event) {
    if (!QUEST_NPCS.has(event.npcId)) return;
    const { player, stepId } = event;
    switch (stepId) {
      // "Romeo approaches you..." comes only when he walks up himself (tick 190), never on Talk-to (253, 259, 277).
      case STEP.ROMEO_APPROACHES: event.handled = true; return;
      case STEP.SERMON: event.handled = true; sermon(player); return;
      case STEP.JULIET_SCENE: event.handled = true; julietScene(player); return;
      case STEP.CRYPT_SCENE: event.handled = true; cryptScene(player, event.npcId); return;
      case STEP.QUEST_COMPLETE: event.handled = true; cryptEnding(player); return;
      case STEP.DRINK: event.handled = true; drinkPotion(event); return;
      // The mixing is played as "Phew!" shows (mixPotion): live's blank box, smoke and pause.
      case STEP.APOTHECARY_MIXES: event.handled = true; return;
      case STEP.LOOK_AT_POTION: case STEP.DRINK_OUTSIDE:
      case STEP.ROMEO_SPOTS_POTION: case STEP.DRAUL_NOTICES_POTION:
        event.box = { items: [POTION] };
        return;
      case STEP.DRAUL_NOTICES_MESSAGE: case STEP.ROMEO_FOLDS_MESSAGE:
        event.box = { items: [MESSAGE] };
        return;
      default: break;
    }

    if (stepId === STEP.JULIET_GIVES_MESSAGE || stepId === STEP.JULIET_GIVES_ANOTHER) {
      event.handled = true;
      event.end = false;
      if (held(player, MESSAGE)) return;
      if (player.getInventory().isFull()) {
        // Ours: no capture or Wiki line for a full inventory here; the server's usual full-inventory message,
        // and the message waits for a free slot (talking to her again gives it).
        player.sendMessage("You don't have enough inventory space.");
        event.end = true;
        return;
      }
      player.getInventory().adds(MESSAGE, 1);
      event.box = { items: [MESSAGE] };
      if (stageOf(player) < STAGE.MESSAGE) quest.setStage(player, STAGE.MESSAGE);
      return;
    }

    if (stepId === STEP.ROMEO_TAKES_MESSAGE) {
      // Tick 646: the box shows the message; it stays in the inventory until "Father Lawrence?" (670).
      if (stageOf(player) !== STAGE.MESSAGE || !hasMessage(player)) return;
      event.box = { items: [MESSAGE] };
      return;
    }

    if (stepId === STEP.APOTHECARY_TAKES_BERRIES || stepId === STEP.APOTHECARY_TAKES_BERRIES_AGAIN) {
      // Tick 1109: the box shows the berries; they stay in their slot until the potion replaces them (1116).
      if (!hasBerries(player)) return;
      berryHandover.add(player);
      mixed.delete(player);
      event.box = { items: [BERRIES] };
      return;
    }

    if (stepId === STEP.APOTHECARY_GIVES_POTION || stepId === STEP.APOTHECARY_GIVES_POTION_AGAIN) {
      event.handled = true;
      event.end = false;
      if (!berryHandover.has(player) || !givePotion(player)) { event.end = true; return; }
      event.box = { items: [POTION] };
      if (stageOf(player) < STAGE.APOTHECARY) quest.setStage(player, STAGE.APOTHECARY);
      return;
    }

    if (stepId === STEP.JULIET_TAKES_POTION) {
      // Tick 1611: she takes it in her cutscene; it leaves the inventory at "Poor Juliet..." (1688).
      if (stageOf(player) !== STAGE.APOTHECARY || !held(player, POTION)) return;
      event.box = { items: [POTION] };
    }
  }

  /** Tick 1116: the potion takes the berries' slot. */
  function givePotion(player) {
    berryHandover.delete(player);
    mixed.delete(player);
    const inventory = player.getInventory();
    const slot = inventory.getSlotForItemId(BERRIES);
    if (slot >= 0) {
      const berries = inventory.getItems()[slot];
      if (berries.getAmount() > 1) {
        // Ours: a stack of berries never happens on live (they don't stack); kept for safety.
        if (inventory.isFull()) return false;
        inventory.deleteNumber(BERRIES, 1);
        inventory.adds(POTION, 1);
        return true;
      }
      inventory.setItem(slot, new Item(POTION, 1));
      inventory.refreshItems();
      return true;
    }
    // A save from before this change: berries already taken at the hand-over box.
    if (player.getAttribute(LEGACY_BERRIES) && !inventory.isFull()) {
      player.setAttribute(LEGACY_BERRIES, 0);
      inventory.adds(POTION, 1);
      return true;
    }
    return false;
  }

  function later(key, ticks, fn) { TaskManager.submit(new CountdownTask(key, ticks, fn)); }

  /** A timed chatbox line (no "Click here to continue"), as the sermon and the drink send them. */
  function timedLine(player, speakerId, text, animation, name) {
    const sender = player.getPacketSender();
    const group = speakerId === null ? 217 : 231;
    api.core.NpcDialogue.sendDialogueChatLine(player, name ?? (speakerId === null ? player.getDisplayName() : ""), text);
    sender.sendChatboxInterface(group).sendString(text, (group << 16) | 6).sendString("", (group << 16) | 5)
      .sendInterfaceFlagsRange((group << 16) | 5, -1, -1, 0);
    if (speakerId === null) sender.sendPlayerHeadOnInterface((group << 16) | 2).sendString(player.getDisplayName(), (group << 16) | 4);
    else sender.sendNpcHeadOnInterface(speakerId, (group << 16) | 2).sendString(name ?? "", (group << 16) | 4);
    sender.sendInterfaceAnimation((group << 16) | 2, animation);
  }

  function hold(player, show = () => StatementDialogue.send(player, "", false)) {
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ActionDialogue(0, { execute: show }, true)));
  }

  function tail(steps, anchor) {
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      if (step.id === anchor || step.text === anchor || step.player === anchor) return steps.slice(i + 1);
      for (const nested of [step.steps, ...(step.options ?? []).map((option) => option.steps)]) {
        const found = nested && tail(nested, anchor);
        if (found) return found;
      }
    }
    return null;
  }

  /** Plays the rest of a variant after `anchor` (a step id or text); `include` replays an anchoring line too. */
  function resume(player, npcId, variant, anchor, include = null) {
    startTranscript(api, player, npcId, "Romeo & Juliet", variant, (steps) => {
      const rest = tail(steps, anchor) ?? [];
      return include ? [include, ...rest] : rest;
    });
  }

  function cancelTimers(player) {
    const key = timers.get(player);
    if (key) TaskManager.cancelTasks(key);
    timers.delete(player);
  }

  /**
   * Tick 751 on: the camera turns to the congregation; "Zzzzzzzzz" and the player's answer are timed
   * lines, the answer said overhead in three parts; the camera comes back and the talk goes on at 765.
   */
  function sermon(player) {
    cancelTimers(player);
    const key = {};
    timers.set(player, key);
    hold(player, () => timedLine(player, SLEEPING_MAN, "Zzzzzzzzz", CHAT.SLEEP, "Congregation"));
    player.getMovementQueue().reset().setBlockMovement(true);
    player.getPacketSender().sendCameraMoveTo(3254, 3486, 325, STILL).sendCameraLookAt(3256, 3476, 25, STILL);
    later(key, 5, () => {
      player.forceChat("Yes, well, it certainly seems");
      timedLine(player, null, "Yes, well, it certainly seems like you have a captive audience!", CHAT.BORED3);
    });
    later(key, 7, () => player.forceChat("like you have a captive"));
    later(key, 9, () => player.forceChat("audience!"));
    later(key, 14, () => {
      timers.delete(player);
      player.getMovementQueue().setBlockMovement(false);
      player.getPacketSender().sendCameraReset();
      startTranscript(api, player, FATHER_LAWRENCE, "Romeo & Juliet", "finding-father-lawrence-talking-to-father-lawrence", (steps) => {
        const at = steps.findIndex((step) => /^Ok, ok/.test(String(step.text ?? step.npc ?? "")));
        return at >= 0 ? steps.slice(at) : [];
      });
    });
  }

  /**
   * Ticks 1111-1114: as "Phew!" is due, a blank box holds the chat; a tick later the Apothecary mixes
   * (seq 3283, spotanim 188 at height 64, area sound 1930 over 10 tiles); "Phew!" shows two ticks after.
   */
  function mixPotion(event) {
    const { player } = event;
    if (!berryHandover.has(player) || mixed.has(player)) return;
    mixed.add(player);
    cancelTimers(player);
    const key = {};
    timers.set(player, key);
    hold(player);
    player.getMovementQueue().reset().setBlockMovement(true);
    later(key, 1, () => {
      const npc = event.npc?.isRegistered?.() ? event.npc
        : World.getNpcsNear?.(player.getLocation(), 16, null)?.find((near) => near?.getId() === APOTHECARY);
      if (!npc) return;
      npc.performAnimation(new Animation(ANIM.APOTHECARY_MIX));
      npc.performGraphic(new Graphic(GFX.SMOKEPUFF_LARGE, 0, 64));
      const at = npc.getLocation();
      api.core.Sounds.playAreaSound({ soundId: SOUND.SMOKEPUFF, x: at.getX(), y: at.getY(), level: at.getZ(), radius: 10, source: npc });
    });
    later(key, 3, () => {
      timers.delete(player);
      player.getMovementQueue().setBlockMovement(false);
      const variant = event.playing?.variant === APOTHECARY_FIRST ? APOTHECARY_FIRST : APOTHECARY_AGAIN;
      resume(player, APOTHECARY, variant, "Phew! Here is what you need.", { type: "line", speaker: "Apothecary", text: "Phew! Here is what you need.", speaker_ids: [APOTHECARY] });
    });
  }

  /**
   * Ticks 1422-1451, from the "In defiance..." box (no continue): the vial at +4, the swaying at +6,
   * "Urk!" and the fall at +9 (its box gone at +12), "Oh dear...you are nearly dead." and the fade at +15, back up at +18,
   * "Some time later....." as the screen comes back at +20, and the Apothecary at +22.
   */
  function drinkPotion(event) {
    const { player } = event;
    if (!held(player, POTION)) return;
    cancelTimers(player);
    const key = {};
    timers.set(player, key);
    const text = "In defiance of Father Lawrence's warnings, you drink the entire contents of the potion.";
    hold(player, () => ItemStatementDialogue.send(player, POTION, text, false));
    player.getMovementQueue().reset().setBlockMovement(true);
    player.setUntargetable(true);
    later(key, 4, () => {
      const inventory = player.getInventory();
      const slot = inventory.getSlotForItemId(POTION);
      if (slot < 0) { endDrink(player); return; }
      inventory.setItem(slot, new Item(ItemIdentifiers.VIAL, 1));
      inventory.refreshItems();
      player.performAnimation(new Animation(ANIM.EAT));
      player.getPacketSender().sendSoundEffect(SOUND.LIQUID, 1, 0);
    });
    later(key, 6, () => CameraShake.send(player.getPacketSender(), "atmospheric", 3, 0, 20, 2));
    later(key, 9, () => {
      player.forceChat("Urk!");
      player.performAnimation(new Animation(ANIM.DEATH));
      player.getPacketSender().withChatboxOwner(key, () => timedLine(player, null, "Urk!", CHAT.SHOCK1));
    });
    // Tick 1434: only the box goes; the held dialogue stays until the Apothecary speaks.
    later(key, 12, () => player.getPacketSender().closeChatboxFor(key));
    later(key, 15, () => {
      player.sendMessage("Oh dear...you are nearly dead.");
      Scenes.fade(player, true);
    });
    later(key, 18, () => player.performAnimation(Animation.DEFAULT_RESET_ANIMATION));
    later(key, 20, () => {
      fadeIn(player);
      hold(player, () => StatementDialogue.send(player, "Some time later.....", false));
    });
    later(key, 22, () => {
      timers.delete(player);
      player.getMovementQueue().setBlockMovement(false);
      player.setUntargetable(false);
      player.getPacketSender().sendCameraReset();
      resume(player, APOTHECARY, DRINK_VARIANT, "eAglYz");
    });
  }

  /** chat_left, the Apothecary's wake-up line. */
  const WAKE_UP_GROUP = 231;

  /** Fades back in and leaves the overlay up, as the drink does until "Blimey..." is continued. */
  function fadeIn(player) {
    player.getPacketSender().sendSubInterface((161 << 16) | 1, 174, 1, { postScripts: [{ scriptId: 948, args: [0, 0, 0, 255, 50] }] });
  }

  function clearWakeUp(player) {
    if (wakeUp.delete(player)) Scenes.closeFade(player);
  }

  /** The wake-up line closed without a continue (Escape, walking off). */
  function handleClosed({ player, interfaceId }) {
    if (interfaceId === WAKE_UP_GROUP) clearWakeUp(player);
  }

  function endDrink(player) {
    cancelTimers(player);
    player.getMovementQueue().setBlockMovement(false);
    player.setUntargetable(false);
    player.getPacketSender().sendCameraReset();
    Scenes.closeFade(player);
  }

  // ------------------------------------------------------------------------------------------
  // The cutscenes (instances, as live's rebuild_region at ticks 1625 and 1918)
  // ------------------------------------------------------------------------------------------

  function resetShakes(player) {
    for (let axis = 0; axis < 5; axis++) CameraShake.send(player.getPacketSender(), "atmospheric", axis, 0, 0, 0);
  }

  // Sent with cutscene_status as each scene starts and ends (ticks 1622, 1691, 1918, 1997).
  const SCENE_VARBITS = [["fov_clamp", 1], ["draw_distance_max_override", 1]];
  const SCENE_VARPS = [["option_areasounds_override", 56], ["areasounds_override", 1]];
  const SETTINGS_SET_DRAW_DISTANCE_SCRIPT = 6021;
  function sceneVars(player, on) {
    const sender = player.getPacketSender();
    const { CacheDefinitions } = api.core;
    for (const [name, value] of SCENE_VARBITS) sender.sendVarbit(CacheDefinitions.getVarbitId(name), on ? value : 0);
    for (const [name, value] of SCENE_VARPS) sender.sendConfig(CacheDefinitions.getVarpId(name), on ? value : 0);
    sender.sendInterfaceScript(SETTINGS_SET_DRAW_DISTANCE_SCRIPT);
  }

  function cutsceneOn(player) {
    Scenes.controls(player, true, true);
    sceneVars(player, true);
    Scenes.hideTabs(player);
    resetShakes(player);
  }

  function cutsceneOff(player) {
    inCutscene.delete(player);
    Scenes.controls(player, false);
    sceneVars(player, false);
    Scenes.restoreTabs(player);
    player.getPacketSender().sendCameraUnlock(false).sendCameraReset();
  }

  /**
   * "Please go to Romeo..." continued (tick 1622): the cutscene starts and the screen fades out; at 1625
   * the player is in a copy of Juliet's room with Juliet and Phillipa, the jingle plays and the screen
   * fades in; at 1628 the camera is set and Juliet speaks.
   */
  function julietScene(player) {
    if (Scenes.get(player) || stageOf(player) !== STAGE.APOTHECARY || !held(player, POTION)) return;
    inCutscene.add(player);
    hold(player);
    cutsceneOn(player);
    Scenes.fade(player, true);
    later(player, 3, () => {
      if (!player.isRegistered() || !inCutscene.has(player)) return;
      const scene = Scenes.open(player, "juliet", [[3144, 3175, 3416, 3447, 1]], {},
        { instance: { sourceChunk: [388, 422] }, at: [3157, 3425, 1], exit: [3157, 3425, 1] });
      Scenes.actor(scene, JULIET, [3157, 3426, 1], [3157, 3425]);
      Scenes.actor(scene, PHILLIPA, [3156, 3426, 1], [3157, 3425]);
      cutsceneOn(player);
      Scenes.fade(player, false);
      player.getPacketSender().sendJingle(JINGLE.JULIET_DIES);
      hold(player);
      Scenes.later(scene, 3, () => {
        Scenes.camera(player, [3153, 3422, 375], [3156, 3425, 175], STILL);
        resume(player, JULIET_MULTI, POTION_VARIANT, STEP.JULIET_SCENE);
      });
    });
  }

  /**
   * "Poor Juliet..." continued (tick 1687): stage 60, Juliet gone from her room and the potion from the
   * inventory at 1688 with the fade out; at 1691 the player is back in the real room with the controls;
   * the screen comes back at 1696.
   */
  function julietSceneEnd(player) {
    const scene = Scenes.get(player);
    if (!scene || scene.name !== "juliet") return;
    if (stageOf(player) === STAGE.APOTHECARY && held(player, POTION)) {
      player.getPacketSender().sendVarbit(JULIET_VARBIT, 1);
      quest.setStage(player, STAGE.CRYPT);
      player.getInventory().deleteNumber(POTION, 1);
    }
    Scenes.fade(player, true);
    hold(player);
    Scenes.later(scene, 3, () => {
      Scenes.end(player, false);
      player.moveTo(new api.core.Location(3157, 3425, 1));
      cutsceneOff(player);
      player.getDialogueManager().reset();
      player.getPacketSender().sendInterfaceRemoval();
      later(player, 5, () => Scenes.fade(player, false));
    });
  }

  /**
   * "Oh, ok...come on!" continued (tick 1915): the fade out and the walking-away sound; at 1918 the
   * cutscene starts in a copy of the crypt with Romeo, the jingle plays and Romeo speaks (the screen
   * still black until "Oh, be quiet..." is continued).
   */
  function cryptScene(player, npcId) {
    if (Scenes.get(player) || stageOf(player) !== STAGE.CRYPT) return;
    const from = player.getLocation();
    const exit = [from.getX(), from.getY(), from.getZ()];
    inCutscene.add(player);
    hold(player);
    player.getMovementQueue().reset().setBlockMovement(true);
    Scenes.fade(player, true);
    player.getPacketSender().sendSoundEffect(SOUND.WALK_AWAY, 1, 0);
    later(player, 3, () => {
      if (!player.isRegistered() || !inCutscene.has(player)) return;
      const scene = Scenes.open(player, "crypt", [[2312, 2343, 4624, 4663, 0]], {},
        { instance: { sourceChunk: [284, 573] }, at: [2333, 4646, 0], exit });
      Scenes.actor(scene, ROMEO, [2333, 4645, 0], [2333, 4646]);
      cutsceneOn(player);
      player.getPacketSender().sendJingle(JINGLE.ROMEO_CUTSCENE);
      resume(player, npcId, CRYPT_VARIANT, STEP.CRYPT_SCENE);
    });
  }

  /**
   * "Who's Juliet?" continued (tick 1987): the fade out; at 1991 back on the tile the talk started on
   * with the camera reset; at 1997 the controls, tabs and screen; at 1999 the quest completes.
   */
  function cryptEnding(player) {
    const scene = Scenes.get(player);
    if (!scene || scene.name !== "crypt") return;
    const exit = scene.exit;
    hold(player);
    Scenes.fade(player, true);
    Scenes.later(scene, 3, () => {
      Scenes.end(player, false, { release: false });
      player.moveTo(new api.core.Location(...exit));
      player.getPacketSender().sendCameraReset();
      later(player, 6, () => {
        if (!player.isRegistered() || !inCutscene.has(player)) return;
        cutsceneOff(player);
        player.getDialogueManager().reset();
        player.getPacketSender().sendInterfaceRemoval();
        Scenes.fade(player, false);
        later(player, 2, () => {
          if (!player.isRegistered() || stageOf(player) !== STAGE.CRYPT) return;
          player.getPacketSender().sendVarbit(JULIET_VARBIT, 2);
          quest.complete(player);
        });
      });
    });
  }

  /** "Poor Juliet..." ends the room scene as it is continued. */
  function handleSceneEnds(event) {
    if (event.text && normalize(event.text).startsWith("Poor Juliet...make preparations")) {
      chainAfter(event, () => julietSceneEnd(event.player));
    }
  }

  // ------------------------------------------------------------------------------------------
  // The potion's own options, the sleepers, login and logout
  // ------------------------------------------------------------------------------------------

  function handleItemAction(event) {
    if (event.itemId !== POTION) return;
    const action = String(event.option ?? event.item?.getDefinition?.()?.getInventoryActions?.()?.[event.clickType - 1] ?? "").toLowerCase();
    if (action !== "look-at" && action !== "drink") return;
    event.handled = true;
    const at = event.player.getLocation();
    const inShop = at.getZ() === 0 && at.getX() >= 3189 && at.getX() <= 3197 && at.getY() >= 3400 && at.getY() <= 3407;
    startTranscript(api, event.player, APOTHECARY, "Romeo & Juliet", action === "look-at" ? LOOK_VARIANT : inShop ? DRINK_VARIANT : OUTSIDE_VARIANT);
  }

  /**
   * The congregation snores: troll_zeds over each sleeper every 11-19 ticks (the gaps in the capture,
   * ticks 750-2135; Ours: drawn evenly from that range).
   */
  function snore(npc) {
    if (!npc?.isRegistered?.()) return;
    npc.performGraphic(new Graphic(GFX.ZEDS));
    later(npc, 11 + Math.floor(Math.random() * 9), () => snore(npc));
  }
  const snoring = new WeakSet();
  function findSleepers() {
    for (const npc of World.getNpcs()) {
      if (!npc || snoring.has(npc) || (npc.getId() !== SLEEPING_MAN && npc.getId() !== SLEEPING_WOMAN)) continue;
      snoring.add(npc);
      later(npc, 1 + Math.floor(Math.random() * 19), () => snore(npc));
    }
    later(findSleepers, 100, findSleepers);
  }

  function handleLogout({ player }) {
    cancelTimers(player);
    berryHandover.delete(player);
    mixed.delete(player);
    startOffered.delete(player);
    inCutscene.delete(player);
    if (Scenes.get(player)) Scenes.end(player, true);
  }

  /**
   * A death (poison) ends the sermon, the mix, the drink or a cutscene there, with its stage and items as they
   * were. A cutscene's death happens on its real exit tile, not in the copy, so what it drops can be reached.
   */
  function handleDying({ player }) {
    const cutscene = inCutscene.has(player);
    if (!cutscene && !timers.has(player)) return;
    cancelTimers(player);
    berryHandover.delete(player);
    mixed.delete(player);
    if (cutscene) {
      const exit = Scenes.get(player)?.exit;
      Scenes.end(player, false);
      if (exit) player.moveTo(new api.core.Location(...exit));
      cutsceneOff(player);
      // PlayerDeath has already stopped the player; it lets go at the respawn.
      player.getMovementQueue().setBlockMovement(true);
      player.setUntargetable(true);
    } else player.getPacketSender().sendCameraReset();
    Scenes.closeFade(player);
  }

  /**
   * Juliet's scene, the crypt or a timed sequence (sermon, mix, drink): the scene only moves on as its lines are
   * continued, so no click closes the chat.
   */
  const inHeldTalk = (player) => !!Scenes.get(player) || timers.has(player);

  function restoreJuliet({ player }) {
    const stage = stageOf(player);
    player.getPacketSender().sendVarbit(JULIET_VARBIT, stage >= STAGE.COMPLETE ? 2 : stage >= STAGE.CRYPT ? 1 : 0);
  }

  // The 3 November 2026 update's quest XP: lamps (plugins/items/QuestRewardLamps.plugin.js) (Wiki: Update:Quest Month Kick Off, TFA Tweaks & More),
  // paid on completion.
  function grantCompletionLamps(player, _quest, options) {
    lamps.pay(player, options);
  }

  quest = registerQuest(api, {
    key: "romeo_and_juliet",
    name: "Romeo & Juliet",
    varpId: VARP,
    startedValue: STAGE.STARTED,
    completionValue: STAGE.COMPLETE,
    questPoints: 5,
    // The scroll (tick 1999): the potion as its model, and only the lines "5 Quest Points" and "An Antique Lamp".
    otherRewards: ["An Antique Lamp"],
    completionJingleId: 154,
    completionJingleLengthMs: 5869,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    xpRewards: [],
    scrollItemId: POTION,
    buildJournal,
    onReward: grantCompletionLamps,
  });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:line", handleDialogueLine);
  api.onCustomEvent("npc-dialogue:line", handleSceneEnds);
  api.onCustomEvent("npc-dialogue:action", handleDialogueAction);
  api.onItemAction(handleItemAction);
  api.persistAttribute(LEGACY_MESSAGE, 0);
  api.persistAttribute(LEGACY_BERRIES, 0);
  api.onPlayerLogin(restoreJuliet);
  api.onPlayerLogout(handleLogout);
  holdSceneClicks(api, inHeldTalk);
  api.onCustomEvent("interface:closed", handleClosed);
  api.onCustomEvent("player:death-held", handleDying);
  api.onServerStartup?.(() => later(findSleepers, 5, findSleepers));
};
