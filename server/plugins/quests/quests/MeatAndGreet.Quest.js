/**
 * Meat and Greet (members).
 *
 * Behaviour follows the complete quest in RSProx recording 1695 (revision 226, ticks
 * 7980-8789); the words come from the "Meat and Greet" transcript page. Evidence and
 * remaining gaps: docs/p2p-varlamore-group-2-parity.md.
 *
 * Stages (varbit 11182 "mag", varp 4399), as captured:
 *   0 not started            14 two kebabs for Lelia
 *   2 started                16 Lelia ate one
 *   4 chasing the deliveries 18 ready for the advert
 *   6 both deliveries sorted 20 the minotaur turned on the player
 *   8 working out the recipe 22 minotaur dead
 *  10 a connoisseur loved it 24 Lelia sent the player back to Emelio
 *  12 off to Lelia           26 complete
 * The sibling varbits on varp 4399 carry the deliveries (mag_spice 11183, mag_meat 11184:
 * 1 asked .. 4 sent), the recipe (mag_portions_* 11185-11188, 1-4 portions, 0 before the
 * first "I think so.") and mag_testing_kebab 11189 (the test kebab handed out).
 *
 * Saves from the old 0-7 stage model are mapped onto the captured values once.
 * Rewards per the capture: 1 Quest point, 8,000 Cooking XP and access to Emelio's Kebab Shop.
 */
const { died, taken } = require("../../world/Landing");
const CameraShake = require("../../interface/CameraShake.plugin");

module.exports = function registerMeatAndGreetQuest(api) {
  const {
    ActionDialogue,
    Animation,
    Boundary,
    CombatFactory,
    CombatMethod,
    CombatType,
    CountdownTask,
    DialogueChainBuilder,
    GameObject,
    Graphic,
    ItemIdentifiers,
    Location,
    MultiChatboxPrompt,
    NPC,
    NpcIdentifiers,
    PendingHit,
    PrayerHandler,
    PrivateArea,
    Projectile,
    Skill,
    StatementDialogue,
    TaskManager,
    World,
  } = api.core;
  const { registerQuest, refreshQuestList, loadTranscripts, questStartMessage } = require("../QuestRuntime");
  const ownedCount = require("../meatandgreet/Kebabs.MeatAndGreet");
  const { hideSideTabs, restoreSideTabs, holdSceneClicks } = require("../QuestScenes");
  const { WORDS: LIVE_WORDS, PLAYER_HEADS, LELIA_HEADS, HEADS } = require("../meatandgreet/Lines.MeatAndGreet");

  const PAGE = "Meat and Greet";
  const talks = require("../meatandgreet/Talk.MeatAndGreet")(api, PAGE);
  const START_HOOK = "quest:meat-and-greet:start";
  const CHILDREN_OF_THE_SUN_KEY = "children_of_the_sun";

  const EMELIO_NPC_ID = NpcIdentifiers.EMELIO; // 13804
  const SPICE_MERCHANT_NPC_ID = NpcIdentifiers.SPICE_MERCHANT; // 13337
  const ALBA_NPC_ID = NpcIdentifiers.ALBA; // 13807
  const LELIA_NPC_ID = NpcIdentifiers.LELIA; // 13806
  const ANNOUNCER_NPC_ID = 13811; // gameval mag_announcer
  const DIRE_WOLF_ALPHA_NPC_ID = NpcIdentifiers.DIRE_WOLF_ALPHA; // 13812
  const DIRE_WOLF_NPC_ID = 13813; // gameval mag_direwolf_minion
  const CUTSCENE_MINOTAUR_NPC_ID = NpcIdentifiers.MINOTAUR_6; // 13814, mag_minotaur_cutscene
  const MINOTAUR_NPC_ID = NpcIdentifiers.MINOTAUR_7; // 13815, mag_minotaur
  const CONNOISSEURS = {
    [NpcIdentifiers.LUCAS]: "Lucas", // 13808
    [NpcIdentifiers.RENATA]: "Renata", // 13809
    [NpcIdentifiers.VINCENS]: "Vincens", // 13810
  };

  const TEST_KEBAB_ITEM_ID = ItemIdentifiers.TEST_KEBAB; // 29898, the connoisseurs'
  const LELIA_KEBAB_ITEM_ID = ItemIdentifiers.TEST_KEBAB_2; // 29899, Lelia's and the advert's

  const VARP_MAG = 4399;
  const STAGE_VARBIT = 11182;
  const STAGE_STARTED = 2;
  const STAGE_DELIVERIES = 4;
  const STAGE_INGREDIENTS = 6;
  const STAGE_RECIPE = 8;
  const STAGE_TESTED = 10;
  const STAGE_MARKETING = 12;
  const STAGE_KEBABS = 14;
  const STAGE_LELIA_ATE = 16;
  const STAGE_ADVERT = 18;
  const STAGE_FIGHT = 20;
  const STAGE_MINOTAUR_DEAD = 22;
  const STAGE_TOLD = 24;
  const STAGE_COMPLETE = 26;

  /** Sibling varbits of varp 4399: [varbit, first bit, width]. */
  const VARS = {
    spice: [11183, 7, 4],
    meat: [11184, 11, 4],
    meatPortions: [11185, 15, 3],
    saladPortions: [11186, 18, 3],
    spicePortions: [11187, 21, 3],
    saucePortions: [11188, 24, 3],
    testing: [11189, 27, 1],
  };
  const INGREDIENTS = ["meat", "salad", "spice", "sauce"];
  const RECIPE = { meat: 4, salad: 2, spice: 1, sauce: 3 };
  const WORDS = ["", "one", "two", "three", "four"];

  // Lelia outside the arena with the minotaur still alive: the whole talk once, a short one from then on.
  const BACK_VARIANT = "guerilla-marketing-talking-to-lelia-after-leaving-the-fortis-colosseum-but-before-killing-the-minotaur";
  const BACK_AGAIN_VARIANT = "guerilla-marketing-talking-to-lelia-again-after-leaving-the-fortis-colosseum-but-before-killing-the-minotaur";
  const SENT_BACK_LINE = "Because if you don't, no one will want to buy those kebabs of yours.";
  const SENT_BACK_ATTRIBUTE = "meat-and-greet:sent-back";

  const VARS_ATTRIBUTE = "meat-and-greet:vars";
  const STAGE_VERSION_ATTRIBUTE = "meat-and-greet:stage-version";
  const FAILED_TEST_ATTRIBUTE = "meat-and-greet:failed-test";
  const OLD_BITS_ATTRIBUTE = "quest.meat_and_greet.bits";
  const OLD_RECIPE_ATTRIBUTE = "quest.meat_and_greet.recipe";
  const STAGE_VERSION = 1;

  // The spice box keypad (interface 888, clientscript 7374) and its code, as captured.
  const KEYPAD_INTERFACE = 888;
  const KEYPAD_SCRIPT = 7374;
  const KEYPAD_SCRIPT_ARGS = [(KEYPAD_INTERFACE << 16) | 6, (KEYPAD_INTERFACE << 16) | 5, 2, 5, 4, 6, 2];
  const SPICE_BOX_CODE = 2546;
  const KEYPAD_CLOSE_SENTINEL = 2147483647;
  const UNLOCK_SOUND = 2419;

  // The wolf den: a private copy, the alpha and its exit, and the captured fades.
  const DEN_BOUNDS = [1464, 1495, 9488, 9519, 1];
  const DEN_ENTRY_TILE = [1486, 9502, 1];
  const DEN_EXIT_TILE = [1499, 3130, 0];
  const ALPHA_TILE = [1477, 9501, 1];
  const PACK_WOLF_TILE = [1485, 9502, 1];
  /** Where a called wolf runs to shoot from, tile by tick: past the alpha, or beside the wolf already there. */
  const PACK_WOLF_WALKS = [
    [[1484, 9502], [1483, 9502], [1482, 9502], [1481, 9502], [1480, 9503]],
    [[1484, 9502], [1483, 9502], [1482, 9503], [1481, 9504]],
  ];
  // The instance Cave (54691) over the map's own (54690) at the den mouth, as captured: both
  // Exit and Quick-exit during the fight, Exit alone once the alpha falls.
  const DEN_EXIT_LOC = { id: 54691, x: 1487, y: 9501, z: 1, type: 10, face: 0 }; // direwolf_cave_exit_instance
  // Exit asks while the alpha lives (Wiki, Meat and Greet: "the Wolf Den requires confirmation").
  const LEAVE_PROMPT = "Are you sure you want to leave?";
  const FLEE_TILE = [1485, 9501, 1];
  // The crawl as recorded each way (d53c688b24434f6e8f477502f0e8de91@1580/1634, 8b105f45c5924287a09411ccef9d1f0d@6811/6905):
  // its sound with the animation, the minimap off a tick on, the move after two and the picture back after four.
  const CRAWL_ANIMATION = 11580;
  const CRAWL_SOUND = 2454;
  const CRAWL_SOUND_LOOPS = 3;
  const CRAWL_SOUND_DELAY = 4;
  // The alpha calls with its first swing 12 ticks or more after the player's arrival, and again after 36 more, whatever its
  // hitpoints: calls at +12 and +48 (8b105f45c5924287a09411ccef9d1f0d, at 93% and 71%) and +14 (d53c688b24434f6e8f477502f0e8de91 and
  // rsprox.net 1695), and none with the swings at +8 to +11, +16 to +44 there or at +11 in c610ddfe5d614d4bb1d40b25b10f4007.
  const FIRST_CALL_TICKS = 12;
  const NEXT_CALL_TICKS = 36;
  // The alpha's call sounds 1736 (lycanthropy) in both captures; its sequence there is just its attack.
  const HOWL_SOUND = 1736;
  const BARK_SOUND = 652; // barklike: the alpha's growl and each pack wolf's shot
  const GROWL_RANGE = 15;
  // A pack wolf's shot, as recorded: its lunge, the bark a little later and a scream that lands with the damage.
  const PACK_WOLF_SHOT = {
    animation: 6559, soundDelay: 4, soundRange: 12, projectile: 337, start: 20, perTile: 10, angle: 8, progress: 208, endHeight: 30 / 4, reach: 10,
  };

  // The Colosseum advert and fight, in a private copy of the arena.
  const ARENA_BOUNDS = [1806, 1842, 3088, 3128, 0];
  const LOBBY_TILE = [1820, 9484, 0];
  const ADVERT_TILE = [1824, 3098];
  const FIGHT_TILE = [1824, 3105];
  const CUTSCENE_MINOTAUR_TILE = [1824, 3111];
  const MINOTAUR_TILE = [1824, 3113];
  const ARENA_GATE = { id: 54689, x: 1823, y: 3091, z: 0, type: 10, face: 1 }; // mag_combat_leave
  const ARENA_TRACK_ID = 782; // "Are You Not Entertained?"
  const EAT_ANIMATION = 829;
  const EAT_SOUND = 2393;

  // Recorded minotaur attacks (d53c688b24434f6e8f477502f0e8de91@2402-2484, 8b105f45c5924287a09411ccef9d1f0d@7783-7963, rsprox.net
  // 1695@8608-8694): three melee swings (11584) and the "Moo!" magic (11585, gfx 2950), whose impact comes two ticks on, a hit (2951)
  // or a splash (85) with its sound. Under 50% and 25% hitpoints, not at them (melee at exactly 25%:
  // c610ddfe5d614d4bb1d40b25b10f4007@5876-5887; "Moo!" and magic at exactly 50%: rsprox.net 1695@8661-8671), it shouts "Moooooo!"
  // (11586, sound 9707 and a camera shake): the count starts again, its attacks are a tick faster, and the magic follows every second
  // melee swing. The swing after a magic one takes four ticks at its fastest (464c82fd0640467b905888cfb0ad4607@1120-1254). Not modelled:
  // in every phase it can come sooner when the player hits it as it casts or a tick on. 8035 is its growl at the player's hits.
  const MINOTAUR = {
    melee: 11584, magic: 11585, shout: 11586, cast: 2950, shoutSound: 9707,
    hit: { graphic: 2951, sound: 219 }, splash: { graphic: 85, sound: 227 }, impactHeight: 120, impactTicks: 2, deathTicks: 4,
    speed: 5, shoutSpeed: 3, magicSpeed: 4, answerSpeed: 2, meleeSwings: 3, meleeSwingsAfterShout: 2, thresholds: [0.5, 0.25],
    warningSound: 370, warningRange: 30, warningSize: 15,
  };

  const CYCLES_PER_TICK = 30;
  const FADE_UID = (161 << 16) | 1;
  const CUTSCENE_STATUS_VARBIT = 542;
  const MINIMAP_STATE_VARBIT = 6719;
  const CAMERA_RATES = { rate: 232, rate2: 100 };

  // Transcript step ids and lines the quest acts on.
  const BOX_STEP_IDS = new Set(["gRONbi", "6xwjpY"]);
  const UNLOCKED_STEP = "wKaVhu";
  const TEST_KEBAB_STEP_IDS = new Set(["7WnuHP", "CNNvQb"]);
  const TEST_KEBAB_MESSAGES = new Set(["sw-3DW", "92XhYq"]);
  const TASTE_STEP = "Zu920h";
  const KEBABS_MESSAGE = "NUZMwQ";
  const KEBABS_ACTION = "_LMMpb";
  const LELIA_EATS_STEP = "rFr1Qu";
  const ADVERT_STEP = "8544ms";
  const ADVERT_EAT_STEP = "SnagHV";
  const RESTOCK_MESSAGES = new Set(["SWQ5Sk", "O43OKz"]);
  const START_LINE = "Okay, I guess I can go see where they've got to.";
  const SPICE_LOOK_LINE = "Sure thing!";
  const SPICE_SENT_LINE = "Kuani! You did it! I'll have these sent over to Emelio right away. Thanks for the help.";
  const ALBA_TASK_LINE = "Okay, I'll head over there and deal with this wolf.";
  const ALBA_SENT_LINE = "Kuani! Thank you so much for the help, iknami. While you were gone, I was able to get Emelio's order finished. It's on the way to him now.";
  const RECIPE_TASK_LINE = "Head on out there and have a chat with them to see if you can work out the perfect ratio of meat, salad, spice and sauce.";
  const MARKETING_LINE = "You must visit Lelia at the Colosseum at once. Take her a sample of our fine kebabs, and she will beg us to let her help sell them to the people of Varlamore!";
  const ADVERT_LINE = "Yup. Next contest starts soon and we don't have another slot for weeks.";
  const FIGHT_LINE = "Oh boy...";
  const TOLD_LINE = "Now, I need to get things ready for the next slot. Why don't you go and tell Emelio about the good impression his kebabs made.";
  const DONE_LINE = "Right...";
  const CONNOISSEUR_SPEAKER = "[Lucas/Renata/Vincens]";
  /** The multinpcs (mag_emelio, mag_lucas, mag_renata, mag_vincens) that live names as the head of each of their lines. */
  const LIVE_HEAD_IDS = { [EMELIO_NPC_ID]: 14061, [NpcIdentifiers.LUCAS]: 14062, [NpcIdentifiers.RENATA]: 14063, [NpcIdentifiers.VINCENS]: 14064 };
  const SCENE_SPEAKERS = { "Colosseum Announcer": ANNOUNCER_NPC_ID, Minotaur: CUTSCENE_MINOTAUR_NPC_ID };

  let quest;
  /** Player -> den or arena scene. */
  const scenes = new Map();
  const playerTasks = new WeakMap();
  /** Players on the way into or out of a scene behind a fade: a second click starts nothing more. */
  const moving = new WeakSet();
  /** Player -> the movement hold a scene has put on them: one another feature has put on since is not ours to lift. */
  const holds = new WeakMap();
  /** Players a scene has made untargetable. */
  const untargetable = new WeakSet();
  /** Player -> the owner of the empty box a scene holds them with. */
  const emptyBoxes = new WeakMap();

  // ==========================================================================
  // State
  // ==========================================================================

  function packed(player) {
    return Number(player.getAttribute(VARS_ATTRIBUTE)) || 0;
  }

  function sub(player, name) {
    const [, shift, width] = VARS[name];
    return (packed(player) >>> shift) & ((1 << width) - 1);
  }

  function setSub(player, name, value) {
    const [varbit, shift, width] = VARS[name];
    const mask = ((1 << width) - 1) << shift;
    player.setAttribute(VARS_ATTRIBUTE, ((packed(player) & ~mask) | ((value << shift) & mask)) >>> 0);
    player.getPacketSender().sendVarbit(varbit, value);
  }

  function stage(player) {
    return quest.getStage(player);
  }

  function advance(player, value) {
    if (stage(player) < value) quest.setStage(player, value);
  }

  function heldCount(player, itemId) {
    return player.getInventory().getAmount(itemId);
  }

  /** How many more of the kebabs Emelio is to hand over: none for one the player still has somewhere. */
  function kebabsMissing(player) {
    return Math.max(0, (stage(player) >= STAGE_LELIA_ATE ? 1 : 2) - ownedCount(api, player, LELIA_KEBAB_ITEM_ID));
  }

  function freeSlots(player) {
    return player.getInventory().getFreeSlots();
  }

  function isQuestComplete(player, key) {
    const request = { player, key, complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function portions(player) {
    return Object.fromEntries(INGREDIENTS.map((name) => [name, sub(player, `${name}Portions`)]));
  }

  function recipeCorrect(player) {
    const current = portions(player);
    return INGREDIENTS.every((name) => current[name] === RECIPE[name]);
  }

  function amount(count) {
    return `${WORDS[count]} portion${count === 1 ? "" : "s"}`;
  }

  /** The transcript's "[number] portion[s]" blanks, in meat/salad/spice/sauce order, in words. */
  function fillPortions(player, text) {
    const current = portions(player);
    let index = 0;
    return text.replace(/\[number\] portion\[s\]/g, () => amount(current[INGREDIENTS[index++]] || 1));
  }

  /** Both deliveries sent moves the quest on, whichever finished last. */
  function deliveriesSorted(player) {
    if (sub(player, "spice") === 4 && sub(player, "meat") === 4) advance(player, STAGE_INGREDIENTS);
  }

  function later(key, ticks, callback) {
    if (key?.isPlayer?.()) {
      const player = key;
      key = playerTasks.get(player);
      if (!key) { key = {}; playerTasks.set(player, key); }
    }
    TaskManager.submit(new CountdownTask(key, ticks, callback));
  }

  function variantSteps(variant) {
    return loadTranscripts(api)?.[PAGE]?.variants?.[variant] ?? [];
  }

  /** The step list holding a step id anywhere in a variant, and its index there. */
  function locate(steps, id) {
    for (let index = 0; index < steps.length; index++) {
      const step = steps[index];
      if (step?.id === id) return { list: steps, index };
      for (const nested of [step?.steps, ...(step?.options ?? []).map((option) => option.steps)]) {
        const found = Array.isArray(nested) ? locate(nested, id) : null;
        if (found) return found;
      }
    }
    return null;
  }

  // ==========================================================================
  // Variants
  // ==========================================================================

  function selectEmelio(player) {
    const current = stage(player);
    if (current === 0) return "starting-out-talking-to-emelio";
    if (current <= STAGE_DELIVERIES) {
      if (sub(player, "spice") === 4) return "searching-for-spices-talking-to-emelio-after-unlocking-the-box-before-taking-care-of-the-buffalo-meat";
      if (sub(player, "meat") === 4) return "browsing-for-buffalo-meat-talking-to-emelio-after-taking-care-of-the-buffalo-meat-before-unlocking-the-spice-box";
      return "starting-out-talking-to-emelio-again";
    }
    if (current === STAGE_INGREDIENTS) return "making-the-ultimate-kebab-talking-to-emelio";
    if (current === STAGE_RECIPE) {
      if (sub(player, "testing") === 1) return "making-the-ultimate-kebab-talking-to-emilio-before-getting-a-connoisseur-to-taste-test-the-current-test-kebab";
      if (player.getAttribute(FAILED_TEST_ATTRIBUTE) === true) return "making-the-ultimate-kebab-talking-to-emelio-after-a-failed-taste-test";
      return "making-the-ultimate-kebab-talking-to-emelio-again";
    }
    if (current === STAGE_TESTED) return "making-the-ultimate-kebab-talking-to-emelio-after-a-successful-taste-test";
    if (current === STAGE_MARKETING) return "making-the-ultimate-kebab-talking-to-emelio-again-after-a-successful-taste-test";
    if (current === STAGE_KEBABS) return "making-the-ultimate-kebab-talking-to-emelio-after-receiving-the-two-test-kebabs";
    if (current < STAGE_FIGHT) {
      // Quest Helper's getAnotherKebabFromEmelio leg applies once Lelia has eaten one:
      // the restock dialogue is the stage-10/14 "two test kebabs" variant.
      return kebabsMissing(player) > 0
        ? "making-the-ultimate-kebab-talking-to-emelio-after-receiving-the-two-test-kebabs"
        : "guerilla-marketing-talking-to-emilio-after-giving-leila-a-test-kebab";
    }
    if (current === STAGE_FIGHT) return "guerilla-marketing-talking-to-emilio-after-leaving-the-fortis-colosseum-but-before-killing-the-minotaur";
    if (current < STAGE_COMPLETE) return "wrapping-up";
    return { page: "Emelio", variant: "standard-dialogue-after-meat-and-greet" };
  }

  function selectSpiceMerchant(player) {
    if (stage(player) !== STAGE_DELIVERIES) return null;
    const spice = sub(player, "spice");
    // The unlock scene's final line sends the delivery; resume it if interrupted.
    if (spice === 3) return "searching-for-spices-unlocking-the-box";
    if (spice >= 4) return "searching-for-spices-talking-to-the-spice-merchant-after-unlocking-the-box";
    return spice === 2 ? "searching-for-spices-talking-to-the-spice-merchant-again" : "searching-for-spices";
  }

  function selectAlba(player) {
    const current = stage(player);
    if (current > STAGE_DELIVERIES || (current === STAGE_DELIVERIES && sub(player, "meat") === 4)) return { page: "Alba", variant: "after-meat-and-greet" };
    if (current !== STAGE_DELIVERIES) return { page: "Alba", variant: "before-meat-and-greet" };
    const meat = sub(player, "meat");
    if (meat === 3) return "browsing-for-buffalo-meat-talking-to-alba-after-killing-the-dire-wolf-alpha";
    return meat === 2 ? "browsing-for-buffalo-meat-talking-to-alba-talking-to-alba-again" : "browsing-for-buffalo-meat-talking-to-alba";
  }

  function selectConnoisseur(player, name) {
    const current = stage(player);
    const suffix = name.toLowerCase();
    if (current >= STAGE_TESTED) return `making-the-ultimate-kebab-talking-to-${suffix}-after-a-successful-taste-test`;
    if (current === STAGE_RECIPE) {
      return heldCount(player, TEST_KEBAB_ITEM_ID) > 0
        ? "making-the-ultimate-kebab-getting-the-connoisseurs-to-taste-test-the-current-test-kebab"
        : `making-the-ultimate-kebab-talking-to-${suffix}`;
    }
    return current === STAGE_INGREDIENTS ? `making-the-ultimate-kebab-talking-to-${suffix}-before-emelio` : null;
  }

  function selectLelia(player) {
    const current = stage(player);
    if (current === STAGE_KEBABS) return "guerilla-marketing";
    if (current === STAGE_LELIA_ATE || current === STAGE_ADVERT) return "guerilla-marketing-talking-to-leila-after-being-told-to-market-the-kebab";
    if (current === STAGE_FIGHT) return player.getAttribute(SENT_BACK_ATTRIBUTE) === true ? BACK_AGAIN_VARIANT : BACK_VARIANT;
    if (current === STAGE_MINOTAUR_DEAD) return "guerilla-marketing-talking-to-lelia-after-killing-the-minotaur";
    if (current === STAGE_TOLD) return "guerilla-marketing-talking-to-lelia-again-after-killing-the-minotaur";
    return null;
  }

  function selectVariant({ npcId, player }) {
    if (!quest || !player) return null;
    if (npcId === EMELIO_NPC_ID) return selectEmelio(player);
    if (npcId === SPICE_MERCHANT_NPC_ID) return selectSpiceMerchant(player);
    if (npcId === ALBA_NPC_ID) return selectAlba(player);
    if (npcId === LELIA_NPC_ID) return selectLelia(player);
    if (CONNOISSEURS[npcId]) return selectConnoisseur(player, CONNOISSEURS[npcId]);
    return null;
  }

  /**
   * Repairs the variants whose Wiki "above" jumps the transcript cannot follow, and builds
   * Emelio's recipe menus with the current portions, as captured.
   */
  function shapeVariant(player, variant, steps) {
    if (variant === "guerilla-marketing") return [...steps.slice(0, -1), readyCheck(steps.at(-1))];
    if (variant === "making-the-ultimate-kebab-talking-to-emelio-again") return recipeOpening(player, steps);
    if (variant === "making-the-ultimate-kebab-talking-to-emelio-after-a-failed-taste-test") {
      return [...steps.slice(0, 2), { ...steps[2], text: fillPortions(player, steps[2].text) }, ...recipeMenu(player)];
    }
    if (variant === "making-the-ultimate-kebab-talking-to-emelio-again-after-a-successful-taste-test") {
      const full = variantSteps("making-the-ultimate-kebab-talking-to-emelio-after-a-successful-taste-test");
      return full.slice(full.findIndex((step) => step.text === MARKETING_LINE));
    }
    if (variant === "guerilla-marketing-talking-to-leila-after-being-told-to-market-the-kebab") {
      const conditions = variantSteps("guerilla-marketing").filter((step) => step.type === "condition");
      return [steps[0], ...conditions.slice(0, -1), readyCheck(conditions.at(-1))];
    }
    if (variant === "making-the-ultimate-kebab-talking-to-emelio-after-receiving-the-two-test-kebabs") return oneLost(steps);
    if (variant === BACK_VARIANT || variant === BACK_AGAIN_VARIANT) {
      const lines = variant === BACK_VARIANT ? steps.slice(0, -1) : [{ ...steps[0], steps: undefined }];
      return [...lines, {
        type: "choice",
        options: [
          { text: "I think so.", steps: [{ player: "I think so." }, { type: "action", id: "mag:fight-again" }] },
          { text: "I need to prepare first.", steps: [{ player: "I need to prepare first." }, { type: "line", speaker: "Lelia", text: "Well make it quick." }] },
        ],
      }];
    }
    return steps;
  }

  /** The export has the kebab for a player who lost one inside the condition of a full pack, behind its end: it comes after it. */
  function oneLost(steps) {
    return steps.map((lost) => {
      const full = lost.steps?.find((step) => step.id === "G_sGI4");
      if (!full) return lost;
      const end = full.steps.findIndex((step) => step.type === "end") + 1;
      return { ...lost, steps: lost.steps.flatMap((step) => step === full ? [{ ...full, steps: full.steps.slice(0, end) }, ...full.steps.slice(end)] : [step]) };
    });
  }

  /** Lelia's "ready?" menu, as captured: "I think so." beside "I need to prepare first." (split apart in the export). */
  function readyCheck(condition) {
    const [ready, , prepare] = condition.steps;
    if (ready?.type !== "choice" || prepare?.type !== "choice") return condition;
    return { ...condition, steps: [{ ...ready, options: [...ready.options, ...prepare.options] }] };
  }

  function recipeOpening(player, steps) {
    const [opening, menu] = steps;
    const thinkSo = menu.options[0];
    const firstTime = INGREDIENTS.every((name) => sub(player, `${name}Portions`) === 0);
    const again = variantSteps("making-the-ultimate-kebab-talking-to-emelio-again-after-saying-that-the-ingredient-ratios-were-found")[0];
    const summary = firstTime
      ? [{ type: "action", id: "mag:first-recipe" }, thinkSo.steps[0]]
      : [{ ...again, text: fillPortions(player, again.text) }];
    return [opening, {
      ...menu,
      options: [
        { ...thinkSo, steps: [{ player: "I think so." }, ...summary, { type: "action", id: "mag:recipe-menu" }] },
        ...menu.options.slice(1),
      ],
    }];
  }

  /** Emelio's adjust menu: the current portions in the option text, as captured. */
  function recipeMenu(player) {
    const current = portions(player);
    const adjust = variantSteps("making-the-ultimate-kebab-talking-to-emelio-again")[1].options[0].steps.find((step) => step.type === "choice");
    const perfect = adjust.options.find((option) => option.text === "I think that's perfect!").steps;
    const [said, summary, happy] = perfect;
    return [{
      type: "choice",
      prompt: "Select an option",
      options: [
        ...INGREDIENTS.map((name) => ({
          text: `Adjust ${name} (currently at ${amount(current[name] || 1)}).`,
          steps: [{ type: "action", id: `mag:adjust:${name}` }],
        })),
        {
          text: "I think that's perfect!",
          steps: [said, { ...summary, text: fillPortions(player, summary.text), expression: HEADS.summary }, {
            ...happy,
            options: [happy.options[0], { ...happy.options[1], steps: [...happy.options[1].steps, { type: "action", id: "mag:recipe-menu" }] }],
          }],
        },
      ],
    }];
  }

  function portionMenu(player, name) {
    const current = portions(player)[name] || 1;
    return [{
      type: "choice",
      prompt: `Adjust number of ${name} portions to:`,
      options: [
        ...[1, 2, 3, 4].map((count) => ({
          text: `${WORDS[count][0].toUpperCase()}${WORDS[count].slice(1)}${count === current ? " (current)" : ""}.`,
          steps: [
            { type: "action", id: `mag:set:${name}:${count}` },
            { player: `Let's try ${amount(count)} of ${name}.`, expression: HEADS.portions },
            { type: "line", speaker: "Emelio", text: count === current ? "That's what we have already. Maybe we should change something else." : "Very well. Anything else?" },
            { type: "action", id: "mag:recipe-menu" },
          ],
        })),
        { text: "Cancel.", steps: [{ type: "action", id: "mag:recipe-menu" }] },
      ],
    }];
  }

  /** Talk-to plays the quest's own variant, reshaped where the Wiki export needs it. */
  function talkTo(event, npcId) {
    const { player } = event;
    if (event.npcId !== npcId || scenes.has(player)) return false;
    if (moving.has(player)) return (event.handled = true);
    const choice = selectVariant({ npcId, player });
    if (typeof choice !== "string") return false;
    event.handled = true;
    talks.play(player, npcId, PAGE, choice, (steps) => shapeVariant(player, choice, steps), event.npc ?? null);
    return true;
  }

  // ==========================================================================
  // Conditions, lines and actions
  // ==========================================================================

  function answerCondition({ npcId, player, stepId }) {
    switch (stepId) {
      case "VVK8P_": case "QCbFCI": case "G_sGI4":
        return freeSlots(player) === 0;
      case "PNqiJZ": case "pt89vQ":
        return freeSlots(player) > 0;
      case "xP8rLp":
        return ownedCount(api, player, TEST_KEBAB_ITEM_ID) === 0;
      case "yUPGB0":
        return ownedCount(api, player, TEST_KEBAB_ITEM_ID) > 0;
      case "3_tkee": case "iIEWvT":
        return freeSlots(player) < 2;
      case "r0O40y": case "pii5SL":
        return freeSlots(player) >= 2;
      case "V-2FC1":
        return kebabsMissing(player) === 1;
      case "cL9ltx":
        return kebabsMissing(player) === 2;
      case "iOngTK":
        return kebabsMissing(player) === 0;
      case "nfs5Ro":
        return CONNOISSEURS[npcId] ? !recipeCorrect(player) : null;
      case "qy1Uj2":
        return CONNOISSEURS[npcId] ? recipeCorrect(player) : null;
      case "t1LsOv": case "TK2D06":
        return heldCount(player, LELIA_KEBAB_ITEM_ID) === 0;
      case "1Ji6Ve": case "6jK71j":
        return heldCount(player, LELIA_KEBAB_ITEM_ID) > 0;
      case "Nf11kS": // a lost one has the talk of its own (selectEmelio)
        return false;
      case "6-kSjK":
        return true;
      default:
        return null;
    }
  }

  /** The recorded head of a line that data/chathead-animations.json cannot tell from another's. */
  function headOf({ npcId, step, text }) {
    if (typeof step?.player !== "string") return undefined;
    return npcId === LELIA_NPC_ID && LELIA_HEADS[text] ? LELIA_HEADS[text] : PLAYER_HEADS[text];
  }

  /** Line events fire as a run of lines is queued, so state the capture changes as a line appears goes in `before`. */
  function handleLine(event) {
    const { player, npcId, text, step } = event;
    if (typeof text !== "string") return;
    const at = (expected, action) => { if (text === expected) event.before = action; };
    if (event.playing?.page === PAGE) {
      if (LIVE_WORDS[text]) event.text = LIVE_WORDS[text];
      const head = headOf(event);
      if (head !== undefined) event.expression = head;
      if (LIVE_HEAD_IDS[npcId] && step?.speaker) {
        event.speakerId = LIVE_HEAD_IDS[npcId];
        event.speakerName = CONNOISSEURS[npcId] ?? step.speaker;
      }
    }
    if (text.includes("[number] portion[s]")) event.text = fillPortions(player, text);
    if (SCENE_SPEAKERS[step?.speaker]) {
      event.speakerId = SCENE_SPEAKERS[step.speaker];
      event.speakerName = step.speaker;
    }
    const current = stage(player);
    if (npcId === EMELIO_NPC_ID) {
      if (current === STAGE_STARTED) at(START_LINE, () => {
        advance(player, STAGE_DELIVERIES);
        if (sub(player, "spice") === 0) setSub(player, "spice", 1);
        if (sub(player, "meat") === 0) setSub(player, "meat", 1);
      });
      if (current === STAGE_INGREDIENTS) at(RECIPE_TASK_LINE, () => advance(player, STAGE_RECIPE));
      if (current === STAGE_TESTED) at(MARKETING_LINE, () => advance(player, STAGE_MARKETING));
      // Stage 22 still owes Lelia's "tell Emelio" conversation (24); only the told stage hands in.
      if (current >= STAGE_TOLD && current < STAGE_COMPLETE && text === DONE_LINE) event.after = () => quest.complete(player);
      return;
    }
    if (npcId === SPICE_MERCHANT_NPC_ID) {
      if (sub(player, "spice") === 1) at(SPICE_LOOK_LINE, () => setSub(player, "spice", 2));
      if (sub(player, "spice") === 3) at(SPICE_SENT_LINE, () => { setSub(player, "spice", 4); deliveriesSorted(player); });
      return;
    }
    if (npcId === ALBA_NPC_ID) {
      if (sub(player, "meat") === 1) at(ALBA_TASK_LINE, () => setSub(player, "meat", 2));
      if (sub(player, "meat") === 3) at(ALBA_SENT_LINE, () => { setSub(player, "meat", 4); deliveriesSorted(player); });
      return;
    }
    if (npcId === LELIA_NPC_ID) {
      if (current === STAGE_LELIA_ATE) at(ADVERT_LINE, () => advance(player, STAGE_ADVERT));
      if (current === STAGE_MINOTAUR_DEAD) at(TOLD_LINE, () => advance(player, STAGE_TOLD));
      if (current === STAGE_FIGHT) at(SENT_BACK_LINE, () => player.setAttribute(SENT_BACK_ATTRIBUTE, true));
      if (current === STAGE_ADVERT && text === FIGHT_LINE) event.after = () => startFight(player, true);
    }
  }

  function handleAction(event) {
    const { player, npcId, stepId } = event;
    const id = String(stepId ?? "");
    if (id.startsWith("mag:")) {
      event.handled = true;
      if (id === "mag:first-recipe") for (const name of INGREDIENTS) setSub(player, `${name}Portions`, 1);
      if (id === "mag:recipe-menu") event.steps = recipeMenu(player);
      if (id.startsWith("mag:adjust:")) event.steps = portionMenu(player, id.slice("mag:adjust:".length));
      if (id.startsWith("mag:set:")) {
        const [, , name, count] = id.split(":");
        setSub(player, `${name}Portions`, Number(count));
      }
      if (id === "mag:fight-again") startFight(player, false);
      return;
    }
    if (event.kind === "message") {
      if (TEST_KEBAB_MESSAGES.has(stepId)) event.box = { items: [TEST_KEBAB_ITEM_ID] };
      if (stepId === KEBABS_MESSAGE || stepId === LELIA_EATS_STEP || RESTOCK_MESSAGES.has(stepId)) event.box = { items: [LELIA_KEBAB_ITEM_ID] };
      if (stepId === UNLOCKED_STEP) event.box = { statement: true };
    }
    if (npcId === SPICE_MERCHANT_NPC_ID && BOX_STEP_IDS.has(stepId)) {
      // The keypad opens on the tick of the continue (d53c688b24434f6e8f477502f0e8de91@1342, ba7ba008e2e84947a5ee401cb30b2ea4@627,
      // rsprox.net 1695@8056): the talk closes its own box first.
      talks.endAt(event);
      openSpiceBox(player);
      return;
    }
    if (npcId === EMELIO_NPC_ID) {
      // The pack is counted again as a box hands something over: it can fill up, or a lost kebab turn up, during the talk.
      const handsOver = TEST_KEBAB_MESSAGES.has(stepId) || stepId === KEBABS_MESSAGE || RESTOCK_MESSAGES.has(stepId);
      const handover = !handsOver ? 0 : TEST_KEBAB_MESSAGES.has(stepId) ? 1 - ownedCount(api, player, TEST_KEBAB_ITEM_ID) : kebabsMissing(player);
      if (handsOver && (handover <= 0 || handover > freeSlots(player))) return talks.endAt(event);
      if (TEST_KEBAB_MESSAGES.has(stepId)) {
        player.getInventory().adds(TEST_KEBAB_ITEM_ID, handover);
        setSub(player, "testing", 1);
        player.setAttribute(FAILED_TEST_ATTRIBUTE, false);
      }
      if (TEST_KEBAB_STEP_IDS.has(stepId) || stepId === KEBABS_ACTION) event.handled = true;
      if (stepId === KEBABS_MESSAGE) {
        player.getInventory().adds(LELIA_KEBAB_ITEM_ID, handover);
        advance(player, STAGE_KEBABS);
      }
      if (RESTOCK_MESSAGES.has(stepId)) player.getInventory().adds(LELIA_KEBAB_ITEM_ID, handover);
      return;
    }
    if (CONNOISSEURS[npcId] && stepId === TASTE_STEP) {
      // The one used on them, if it is still where it was; Talk-to takes any.
      const slot = talks.noteOf(event)?.slot, pack = player.getInventory();
      if (slot === undefined ? heldCount(player, TEST_KEBAB_ITEM_ID) === 0 : pack.getItems()[slot]?.getId() !== TEST_KEBAB_ITEM_ID) return talks.endAt(event);
      event.handled = true;
      if (slot === undefined) pack.deleteNumber(TEST_KEBAB_ITEM_ID, 1);
      else pack.deleteAtSlot(slot, 1);
      eatKebab(player, event.npc);
      if (recipeCorrect(player)) {
        advance(player, STAGE_TESTED);
      } else {
        setSub(player, "testing", 0);
        player.setAttribute(FAILED_TEST_ATTRIBUTE, true);
      }
      return;
    }
    if (npcId === LELIA_NPC_ID) {
      if (stepId === LELIA_EATS_STEP && stage(player) === STAGE_KEBABS) {
        // Without a kebab there is nothing to eat: Emelio has more.
        if (heldCount(player, LELIA_KEBAB_ITEM_ID) === 0) return talks.endAt(event);
        player.getInventory().deleteNumber(LELIA_KEBAB_ITEM_ID, 1);
        eatKebab(player, event.npc);
        advance(player, STAGE_LELIA_ATE);
      }
      if (stepId === ADVERT_STEP) {
        talks.endAt(event);
        if (heldCount(player, LELIA_KEBAB_ITEM_ID) === 0) return; // gone since she asked
        // Returning to Lelia after she ate (stage 16) uses the short ready-check variant,
        // which has no "Yup..." line; agreeing there must still mark the advert ready.
        if (stage(player) === STAGE_LELIA_ATE) advance(player, STAGE_ADVERT);
        beginAdvert(player);
      }
      if (stepId === ADVERT_EAT_STEP) {
        event.handled = true;
        eatKebab(player, player);
        // An empty box for a tick, then the minotaur speaks (rsprox 1695, ticks 8596-8597).
        const scene = scenes.get(player);
        if (scene) event.wait = (resume) => {
          player.getPacketSender().withChatboxOwner(player.getDialogueManager().getOwner(), () => StatementDialogue.send(player, "", false));
          later(scene, 1, resume);
        };
      }
    }
  }

  /** Using the test kebab on a connoisseur, as captured, plays the taste test like Talk-to does. */
  function handleItemOnNpc(event) {
    const { player, itemId, npcId, slot } = event;
    if (itemId !== TEST_KEBAB_ITEM_ID || !CONNOISSEURS[npcId] || scenes.has(player) || moving.has(player) || stage(player) !== STAGE_RECIPE) return;
    event.handled = true;
    talks.play(player, npcId, PAGE, "making-the-ultimate-kebab-getting-the-connoisseurs-to-taste-test-the-current-test-kebab", null, event.target ?? null, { slot });
  }

  function handleStartHook(event) {
    const { player, npcId, hook } = event;
    if (npcId !== EMELIO_NPC_ID || hook !== START_HOOK || stage(player) !== 0) return;
    if (!isQuestComplete(player, CHILDREN_OF_THE_SUN_KEY)) {
      event.end = true;
      player.sendMessage("You must complete Children of the Sun before starting this quest.");
      return;
    }
    player.setAttribute(VARS_ATTRIBUTE, 0);
    player.setAttribute(STAGE_VERSION_ATTRIBUTE, STAGE_VERSION);
    quest.setStage(player, STAGE_STARTED);
    player.sendMessage(questStartMessage(player, "Meat and Greet"));
  }

  // ==========================================================================
  // The spice box
  // ==========================================================================

  function openSpiceBox(player) {
    if (stage(player) !== STAGE_DELIVERIES || sub(player, "spice") !== 2) return;
    const open = () => player.getPacketSender().sendInterface(KEYPAD_INTERFACE).sendClientScript(KEYPAD_SCRIPT, ...KEYPAD_SCRIPT_ARGS);
    talks.ask(player, KEYPAD_INTERFACE, open, (value) => enterCode(player, value));
  }

  function enterCode(player, value) {
    if (stage(player) !== STAGE_DELIVERIES || sub(player, "spice") !== 2) return;
    player.getPacketSender().sendInterfaceRemoval();
    // The number pad's close button (number_pad_button_op_close) sends the max 32-bit int: just close.
    if (Number(value) === KEYPAD_CLOSE_SENTINEL) return;
    // ponytail: a wrong code's reply is not recorded; the box just stays shut.
    if (Number(value) !== SPICE_BOX_CODE) {
      player.sendMessage("The box remains locked.");
      return;
    }
    setSub(player, "spice", 3);
    player.getPacketSender().sendSound(UNLOCK_SOUND, 1, 0);
    talks.play(player, SPICE_MERCHANT_NPC_ID, PAGE, "searching-for-spices-unlocking-the-box");
  }

  // ==========================================================================
  // Scenes: the wolf den and the Colosseum
  // ==========================================================================

  class MagScene extends PrivateArea {
    constructor(player, [minX, maxX, minY, maxY, z]) {
      super([new Boundary(minX, maxX, minY, maxY, z)]);
      this.owner = player;
    }
    /** Both are multicombat areas: the indicator comes on in each (d53c688b24434f6e8f477502f0e8de91@1564-1646 and @2402-2493). */
    isMulti() { return true; }
    /** A called wolf runs to its place before it turns on the player, and turns on nobody as it flees. */
    npcAggression(player, npc) { return npc.__packWalk && !npc.__packReady ? false : null; }
    postLeave(mobile, logout) {
      const scene = scenes.get(mobile);
      if (mobile === this.owner && scene?.area === this) {
        scene.area = null;
        endScene(mobile, logout);
      }
      super.postLeave(mobile, logout);
    }
  }

  /** A fade back in leaves the full-screen fade overlay mounted on 161:1 once the script has run (#2640). Take it down then, but only if it is still the interface mounted there: a ladder or transport that mounted something else in the meantime is not ours to close, and a later fade out is a new mount. */
  function fade(player, out) {
    const scene = scenes.get(player);
    if (scene) scene.dark = out;
    const mount = player.getPacketSender().mountSubInterface(FADE_UID, 174, 1, {
      postScripts: [{ scriptId: 948, args: out ? [0, 255, 0, 0, 50] : [0, 0, 0, 255, 50] }],
    });
    if (!out) TaskManager.submit(new CountdownTask(player, 2, () => player.getPacketSender().closeSubInterfaceMount(mount)));
  }

  /** The advert hides NPC and ground-item ops until the fight starts, as captured (its HideLocOps has no packet here yet). */
  function hideOps(player, hidden) {
    player.getPacketSender().sendHideNpcOps(hidden).sendHideObjOps(hidden);
  }

  function stand(player) {
    const queue = player.getMovementQueue();
    queue.reset();
    queue.setBlockMovement(true);
    holds.set(player, { generation: queue.getBlockMovementGeneration?.() });
  }

  function release(player) {
    const queue = player.getMovementQueue(), held = holds.get(player);
    holds.delete(player);
    if (!held || held.generation !== queue.getBlockMovementGeneration?.()) return;
    queue.reset();
    queue.setBlockMovement(false);
  }

  function controls(player, active, cutscene = false) {
    if (active) stand(player);
    else release(player);
    if (active && cutscene) untargetable.add(player);
    if (active ? cutscene : untargetable.delete(player)) player.setUntargetable(active);
    player.getPacketSender().sendVarbit(MINIMAP_STATE_VARBIT, active ? 2 : 0);
    if (cutscene || !active) player.getPacketSender().sendVarbit(CUTSCENE_STATUS_VARBIT, active ? 1 : 0);
  }

  /** The empty box that holds the player behind a fade, with an owner of its own. */
  function hold(player) {
    const owner = Object.freeze({}), sender = player.getPacketSender();
    emptyBoxes.set(player, owner);
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new ActionDialogue(0, { execute: () => sender.withChatboxOwner(owner, () => StatementDialogue.send(player, "", false)) }, true)
    ), owner);
  }

  function face(player, [x, y]) {
    player.setPositionToFace(new Location(x, y, player.getLocation().getZ()));
  }

  function actor(player, scene, id, [x, y, z = 0], faceTile) {
    const npc = api.spawnNpc({ id, x, y, z, owner: player, ownerOnly: true, wanderRadius: 0 });
    if (!npc) return null;
    npc.__skipDefaultRespawn = true;
    npc.__meatAndGreetOwner = player;
    scene.area.add(npc);
    scene.actors.push(npc);
    if (faceTile) npc.setPositionToFace(new Location(faceTile[0], faceTile[1], z));
    return npc;
  }

  /** A loc only this scene shows; `opFlags` hides ops (the den exit once the alpha falls). */
  function sceneLoc(scene, { id, x, y, z, type, face: rotation }, opFlags) {
    const loc = new GameObject(id, new Location(x, y, z), type, rotation, scene.area);
    if (opFlags !== undefined) {
      loc.opFlags = opFlags;
      loc.getOpFlags = () => loc.opFlags;
    }
    scene.area.add(loc);
    scene.locs.push(loc);
    scene.owner.getPacketSender().sendObject(loc);
    return loc;
  }

  /** A bite of the kebab, by an NPC or the player: live sends the animation and the sound on the tick the next box opens. */
  function eatKebab(player, eater) {
    eater?.performAnimation?.(new Animation(EAT_ANIMATION));
    player.getPacketSender().sendSound(EAT_SOUND, 1, 0);
  }

  function openScene(player, name, bounds) {
    const scene = { name, owner: player, actors: [], locs: [], area: new MagScene(player, bounds), dark: true };
    scenes.set(player, scene);
    scene.area.enter(player);
    return scene;
  }

  /** The side tabs come back with the fight, as live reopens them, or with whatever else ends the advert. */
  function showTabs(player, scene) {
    if (!scene.tabsHidden) return;
    scene.tabsHidden = false;
    restoreSideTabs(player);
  }

  /** A kill counts although the player leaves, or logs out, before it has played out. */
  function settle(player, scene) {
    if (scene.alpha?.getHitpoints() <= 0 && sub(player, "meat") === 2) setSub(player, "meat", 3);
    if (scene.minotaur?.getHitpoints() <= 0 && stage(player) === STAGE_FIGHT) advance(player, STAGE_MINOTAUR_DEAD);
  }

  /** What was still to come of the way in or out ends with it. */
  function stopMoving(player) {
    moving.delete(player);
    const key = playerTasks.get(player);
    if (key) TaskManager.cancelTasks(key);
  }

  /** `held`: the player is still on the way out behind a fade, which gives the controls back itself. */
  function endScene(player, logout, held = false) {
    const scene = scenes.get(player);
    if (!scene) return;
    settle(player, scene);
    if (!logout && !held && scene.dark) fade(player, false);
    if (!held) stopMoving(player);
    if (inAdvert(player)) {
      player.getMovementQueue().clearHeldStep?.(); // of the walk-on
      if (!logout) closeBox(player);
    }
    scenes.delete(player);
    TaskManager.cancelTasks(scene);
    for (const npc of scene.actors.splice(0)) {
      TaskManager.cancelTasks(npc);
      if (npc.isRegistered()) api.removeNpc(npc);
    }
    for (const loc of scene.locs.splice(0)) player.getPacketSender().sendObjectRemoval(loc);
    const area = scene.area;
    scene.area = null;
    if (!logout) showTabs(player, scene);
    if (area && player.getArea() === area) area.leave(player, logout);
    if (!held) controls(player, false);
    hideOps(player, false);
    player.getPacketSender().sendCameraReset();
    if (logout) player.moveTo(new Location(...(scene.name === "den" ? DEN_EXIT_TILE : LOBBY_TILE)));
  }

  function minimapOff(player) {
    player.getPacketSender().sendVarbit(MINIMAP_STATE_VARBIT, 2);
  }

  /** Crawling in or out: the crawl and its sound, a fade, the move two ticks on and the fade back two after that. */
  function crawl(player, arrive) {
    moving.add(player);
    const staying = talks.staying(player);
    stand(player);
    player.performAnimation(new Animation(CRAWL_ANIMATION));
    player.getPacketSender().sendSound(CRAWL_SOUND, CRAWL_SOUND_LOOPS, CRAWL_SOUND_DELAY);
    fade(player, true);
    // The move is the crawl's own; anything else that takes the player ends it there, with the picture back.
    let still = staying;
    const next = (ticks, then) => later(player, ticks, () => (still() ? then() : letGo(player)));
    next(1, () => minimapOff(player));
    next(2, () => {
      player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
      arrive();
      still = talks.staying(player);
    });
    next(3, () => {});
    next(4, () => { moving.delete(player); fade(player, false); controls(player, false); });
  }

  /** Behind a fade, but the player has died or been taken away: the picture comes back where they are, and nothing more follows. */
  function letGo(player) {
    stopMoving(player);
    if (scenes.has(player)) scenes.get(player).leaving = false; // still in the den: its exit works again
    fade(player, false);
    controls(player, false);
    closeBox(player);
  }

  /**
   * The same in the arena, for one who is still on its tiles. A death or a teleport takes them out itself, and the scene ends with
   * that; after anything else they would be left on a map with no way out, so they go back to the lobby.
   */
  function cutShort(player) {
    if (taken(player)) return;
    endScene(player, false);
    player.setForceMovement(null);
    player.moveTo(new Location(...LOBBY_TILE));
  }

  /** The alpha's growl, heard from the middle of it (d53c688b24434f6e8f477502f0e8de91@1584, 8b105f45c5924287a09411ccef9d1f0d@6815). */
  function growl(player, alpha) {
    if (!alpha) return;
    alpha.forceChat("Grrr!");
    const at = alpha.getLocation();
    player.getPacketSender().sendAreaSound(BARK_SOUND, at.getX() + 1, at.getY() + 1, at.getZ(), 1, 0, GROWL_RANGE);
  }

  function enterDen(event) {
    const { player } = event;
    if (sub(player, "meat") !== 2 || scenes.has(player)) return false;
    event.handled = true;
    if (moving.has(player)) return true;
    crawl(player, () => {
      const scene = openScene(player, "den", DEN_BOUNDS);
      player.moveTo(new Location(...DEN_ENTRY_TILE));
      face(player, [DEN_ENTRY_TILE[0] - 1, DEN_ENTRY_TILE[1]]);
      scene.alpha = actor(player, scene, DIRE_WOLF_ALPHA_NPC_ID, ALPHA_TILE, [1483, 9501]);
      // No opFlags, as live: both Exit and Quick-exit are offered during the fight.
      scene.exit = sceneLoc(scene, DEN_EXIT_LOC);
      // Both fighters open the fight themselves (rsprox 1695, ticks 8200 and 8608).
      later(scene, 2, () => growl(player, scene.alpha));
      later(scene, 3, () => scene.alpha?.getCombat().attack(player));
      scene.pack = [];
      scene.nextCall = World.getProcessCycle() + FIRST_CALL_TICKS;
      watchAlpha(player, scene);
    });
    return true;
  }

  function leaveDen(event) {
    const { player } = event;
    const scene = scenes.get(player);
    if (scene?.name !== "den") return false;
    event.handled = true;
    // One exit at a time: the click during the crawl does nothing.
    if (scene.leaving) return true;
    const leave = () => {
      if (scenes.get(player) !== scene || scene.leaving || talks.leaving(player)) return;
      scene.leaving = true;
      // An object click does not close the chatbox, so an exit that skips the question must
      // close the one an earlier Exit left open.
      if (MultiChatboxPrompt?.getPending?.(player)?.title === LEAVE_PROMPT) player.getPacketSender().sendInterfaceRemoval();
      crawl(player, () => {
        endScene(player, false, true);
        player.moveTo(new Location(...DEN_EXIT_TILE));
        face(player, [DEN_EXIT_TILE[0] + 1, DEN_EXIT_TILE[1]]);
      });
    };
    // Live's Quick-exit leaves at once, and so does Exit after the kill; only Exit during the
    // fight asks (the Wiki's warning is about being overwhelmed in it).
    const action = String(event.definition?.getInteractions?.()?.[event.clickType - 1] ?? event.option ?? "").toLowerCase();
    if (scene.alphaDown || action === "quick-exit") {
      leave();
      return true;
    }
    // One prompt at a time; if it was dismissed any other way, the next click asks again.
    if (MultiChatboxPrompt?.getPending?.(player)?.title === LEAVE_PROMPT) return true;
    api.sendMultiChatboxPrompt(player, LEAVE_PROMPT, "Yes.", leave, "No.", () => {});
    return true;
  }

  function beginAdvert(player) {
    if (scenes.has(player) || moving.has(player)) return;
    const staying = talks.staying(player);
    moving.add(player);
    hold(player);
    fade(player, true);
    stand(player);
    later(player, 1, () => staying() || letGo(player));
    later(player, 2, () => {
      if (!staying() || talks.foreign(player, emptyBoxes.get(player))) return letGo(player);
      moving.delete(player);
      const scene = openScene(player, "arena", ARENA_BOUNDS);
      // Live drops every prayer with the way in, without a sound (d53c688b24434f6e8f477502f0e8de91@2359, 464c82fd0640467b905888cfb0ad4607@728).
      PrayerHandler.deactivatePrayers(player, false);
      controls(player, true, true);
      hideOps(player, true);
      scene.tabsHidden = true;
      hideSideTabs(player);
      player.moveTo(new Location(...ADVERT_TILE, 0));
      face(player, [ADVERT_TILE[0], ADVERT_TILE[1] + 1]);
      scene.cutscene = actor(player, scene, CUTSCENE_MINOTAUR_NPC_ID, CUTSCENE_MINOTAUR_TILE, [1824, 3105]);
      // The player walks in from behind the camera, a tile a tick from the tick it moves (rsprox 1695,
      // ticks 8589-8595). The controls stay held, so a click cannot turn them round.
      const still = talks.staying(player);
      // Until its first line is up, the empty box is what may not be lost.
      const held = () => still() && !talks.foreign(player, emptyBoxes.get(player));
      for (let step = 1; step < 4; step++) later(scene, step, () => held() || cutShort(player));
      for (let step = 1; step <= FIGHT_TILE[1] - ADVERT_TILE[1]; step++) {
        later(scene, step, () => {
          if (still() && player.getLocation().getY() < FIGHT_TILE[1]) player.getMovementQueue().stepWhileHeld(0, 1);
        });
      }
      later(scene, 1, () => player.getPacketSender().sendCameraMoveTo(1819, 3099, 600, CAMERA_RATES).sendCameraLookAt(1826, 3112, 300, CAMERA_RATES));
      later(scene, 2, () => fade(player, false));
      later(scene, 4, () => {
        if (!held()) return cutShort(player);
        playAdvert(player);
        watchAdvert(player, scene);
      });
    });
  }

  /** Closes the scene's own chatbox, a line of the advert or the empty one that holds the player, and no other. */
  function closeBox(player) {
    talks.drop(player);
    const owner = emptyBoxes.get(player), dialogues = player.getDialogueManager();
    emptyBoxes.delete(player);
    if (!owner) return;
    if (talks.mounted(player.getPacketSender())) player.getPacketSender().closeChatboxFor(owner);
    if (dialogues.getOwner?.() === owner) dialogues.reset();
  }

  /** The advert's lines. */
  function playAdvert(player) {
    closeBox(player);
    talks.play(player, LELIA_NPC_ID, PAGE, "guerilla-marketing", (steps) => {
      const found = locate(steps, ADVERT_STEP);
      return found ? found.list.slice(found.index + 1) : [];
    });
  }

  /**
   * The advert moves on only from the continue of its own lines, and the player's clicks leave those alone. Lost to anything else
   * (another chatbox, a window, a forced move), it is over: the player would stay held in the arena. Lelia starts it again. Ours:
   * no recording tries it.
   */
  function watchAdvert(player, scene) {
    if (stage(player) !== STAGE_ADVERT || taken(player)) return;
    if (!talks.on(player)) return cutShort(player);
    later(scene, 1, () => watchAdvert(player, scene));
  }

  /** From the arrival in the arena to the fight: the next step hangs on the open line. */
  function inAdvert(player) {
    const scene = scenes.get(player);
    return scene?.cutscene !== undefined && !scene.minotaur;
  }

  /** The minotaur turns: fade, the fighting minotaur and the way out; or straight back in. */
  function startFight(player, fromAdvert) {
    if (moving.has(player)) return;
    moving.add(player);
    if (fromAdvert) {
      advance(player, STAGE_FIGHT);
      if (heldCount(player, LELIA_KEBAB_ITEM_ID) > 0) player.getInventory().deleteNumber(LELIA_KEBAB_ITEM_ID, 1);
    }
    closeBox(player);
    hold(player);
    fade(player, true);
    stand(player);
    const staying = talks.staying(player), key = scenes.get(player) ?? player;
    const held = () => staying() && !talks.foreign(player, emptyBoxes.get(player));
    const stop = () => (scenes.has(player) ? cutShort(player) : letGo(player));
    later(key, 1, () => (held() ? minimapOff(player) : stop()));
    later(key, 2, () => {
      if (!held()) return stop();
      moving.delete(player);
      let scene = scenes.get(player);
      if (scene) {
        for (const npc of scene.actors.splice(0)) api.removeNpc(npc);
      } else {
        scene = openScene(player, "arena", ARENA_BOUNDS);
      }
      closeBox(player);
      player.moveTo(new Location(...FIGHT_TILE, 0));
      face(player, [FIGHT_TILE[0], FIGHT_TILE[1] + 1]);
      scene.minotaur = actor(player, scene, MINOTAUR_NPC_ID, MINOTAUR_TILE, FIGHT_TILE);
      // Wiki, Minotaur (Meat and Greet): "this minotaur CANNOT be safespotted, as he can path
      // around the pillars in the corner of the arena" (Combat.SMART_PATHING_FLAG).
      scene.minotaur?.setFlag?.("combat:smart-pathing");
      // It runs (rsprox 1695, 911779).
      scene.minotaur?.setMovementSteps?.(2);
      scene.gate = sceneLoc(scene, ARENA_GATE);
      player.getPacketSender().sendCameraReset().sendVarbit(CUTSCENE_STATUS_VARBIT, 0);
      hideOps(player, false);
      showTabs(player, scene);
      player.setUntargetable(false);
      api.emitCustomEvent("music:unlock-track", { player, trackId: ARENA_TRACK_ID });
      player.getPacketSender().sendSong(ARENA_TRACK_ID);
      later(scene, 2, () => {
        fade(player, false);
        controls(player, false);
        scene.minotaur?.getCombat().attack(player);
      });
    });
  }

  function leaveArena(event) {
    const { player } = event;
    if (scenes.get(player)?.name !== "arena") return false;
    event.handled = true;
    endScene(player, false);
    player.moveTo(new Location(...LOBBY_TILE));
    face(player, [LOBBY_TILE[0], LOBBY_TILE[1] + 1]);
    return true;
  }

  /**
   * A death in the minotaur fight is a Fortis Colosseum death (Wiki, Meat and Greet trivia): a
   * dangerous one, respawning in the lobby where Lelia lets the player back in, with the grave
   * there too. The Colosseum's fee is unconfirmed for the quest, so the usual one applies.
   */
  function graveInLobby(request) {
    if (scenes.get(request.player)?.name !== "arena") return;
    const [x, y, z] = LOBBY_TILE;
    request.tile = { x, y, z };
  }

  function respawnInLobby(event) {
    const { player } = event;
    if (scenes.get(player)?.name !== "arena") return;
    event.handled = true;
    endScene(player, false);
    player.moveTo(new Location(...LOBBY_TILE));
  }

  /** Back to Lelia in the lobby after the kill, and her verdict. */
  function minotaurDefeated(player) {
    const scene = scenes.get(player);
    if (!scene) return;
    const staying = talks.staying(player);
    player.getPacketSender().sendCameraReset();
    later(scene, 1, () => {
      advance(player, STAGE_MINOTAUR_DEAD);
      if (!staying()) return cutShort(player);
      fade(player, true);
      stand(player);
    });
    later(scene, 2, () => (staying() ? minimapOff(player) : cutShort(player)));
    later(scene, 3, () => {
      if (!staying()) return cutShort(player); // one who died has their respawn in the lobby, by this scene
      endScene(player, false, true);
      player.moveTo(new Location(...LOBBY_TILE));
      face(player, [LOBBY_TILE[0], LOBBY_TILE[1] + 1]);
      // Every prayer goes off with the way back, without a sound (d53c688b24434f6e8f477502f0e8de91@2491,
      // 464c82fd0640467b905888cfb0ad4607@1263, c610ddfe5d614d4bb1d40b25b10f4007@6017).
      PrayerHandler.deactivatePrayers(player, false);
      const back = talks.staying(player);
      later(player, 1, () => back() || letGo(player));
      later(player, 2, () => {
        if (!back()) return letGo(player);
        fade(player, false);
        controls(player, false);
        // Lelia says it when they come back to her, if they have walked off or opened something by then.
        talks.later(player, 2, () => speakOfFight(player));
      });
    });
  }

  function speakOfFight(player) {
    const lelia = stepToLelia(player);
    talks.play(player, LELIA_NPC_ID, PAGE, "guerilla-marketing-talking-to-lelia-after-killing-the-minotaur", null, lelia);
  }

  /** The player goes up to Lelia, a step away, as she speaks to them. */
  function stepToLelia(player) {
    const at = player.getLocation();
    const lelia = [...World.getNpcs()].find((npc) => npc?.getId() === LELIA_NPC_ID && npc.getLocation().isWithinDistance(at, 5));
    if (!lelia) return null;
    lelia.setPositionToFace(at);
    const to = lelia.getLocation(), away = (x, y) => Math.abs(to.getX() - x) + Math.abs(to.getY() - y);
    const beside = [[0, 0], [0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]].find(([dx, dy]) => away(at.getX() + dx, at.getY() + dy) === 1);
    if (beside && (beside[0] || beside[1])) player.getMovementQueue().walkStep(...beside);
    return lelia;
  }

  // ==========================================================================
  // Combat: the alpha's pack and the minotaur
  // ==========================================================================

  /** The den's scene while its alpha lives. */
  function alphaScene(npc) {
    const scene = scenes.get(npc?.__meatAndGreetOwner);
    return scene && npc === scene.alpha && !scene.alphaDown ? scene : null;
  }

  /** An alpha kept off the player never swings, and so never calls (Wiki, Meat and Greet). */
  function callWithSwing({ attacker }) {
    const scene = alphaScene(attacker), now = World.getProcessCycle();
    if (!scene || now < scene.nextCall) return;
    scene.nextCall = now + NEXT_CALL_TICKS;
    callPack(scene.owner, scene);
  }

  /** The call goes with a swing of the alpha's own; the wolf it brings comes two ticks later, and sets off two after that. */
  function callPack(player, scene) {
    player.sendMessage("<col=e00a19>The dire wolf calls to its pack!");
    scene.alpha.forceChat("Aarrooooo!");
    player.getPacketSender().sendSound(HOWL_SOUND, 1, 0);
    later(scene, 2, () => {
      if (scene.alphaDown) return;
      const at = player.getLocation(), here = scene.pack.filter(alive);
      const wolf = actor(player, scene, DIRE_WOLF_NPC_ID, PACK_WOLF_TILE, [at.getX(), at.getY()]);
      if (!wolf) return;
      const walk = PACK_WOLF_WALKS.find((tiles) => !here.some((other) => other.__packWalk === tiles)) ?? PACK_WOLF_WALKS.at(-1);
      wolf.__packWalk = walk;
      wolf.setFlag(NPC.WALK_THROUGH_NPCS_FLAG); // it comes up under the alpha and runs out past it
      scene.pack.push(wolf);
      walk.forEach(([x, y], step) => later(wolf, 2 + step, () => wolf.getMovementQueue().addStep(x, y)));
      // The first shot comes two ticks after the last step.
      later(wolf, 3 + walk.length, () => {
        wolf.__packReady = true;
        wolf.getCombat().attack(player);
      });
    });
  }

  function alive(npc) {
    return npc.getHitpoints() > 0 && npc.isRegistered();
  }

  /** The alpha is down on the tick after its last hitpoint goes, whatever took it: a swing, a recoil or Vengeance. */
  function watchAlpha(player, scene) {
    later(scene, 1, () => {
      if (scene.alpha && scene.alpha.getHitpoints() <= 0) alphaDown(player, scene);
      else watchAlpha(player, scene);
    });
  }

  /** Back to where it came in, two tiles a tick: straight along the den and only then across, as recorded. */
  function flee(wolf) {
    const [toX, toY] = FLEE_TILE, queue = wolf.getMovementQueue().reset();
    let { x, y } = wolf.getLocation();
    while (x !== toX || y !== toY) {
      if (Math.abs(toX - x) <= Math.abs(toY - y)) y += Math.sign(toY - y);
      x += Math.sign(toX - x);
      queue.addStep(x, y);
    }
  }

  /** The alpha falls: the meat is sorted, the exit's Quick-exit closes and the pack flees. */
  function alphaDown(player, scene) {
    if (scene.alphaDown) return;
    scene.alphaDown = true;
    setSub(player, "meat", 3);
    if (scene.exit) {
      scene.exit.opFlags = 1;
      scene.exit.getOpFlags = () => 1;
      player.getPacketSender().sendObject(scene.exit);
    }
    for (const wolf of scene.pack.filter(alive)) {
      TaskManager.cancelTasks(wolf);
      wolf.__packReady = false;
      wolf.getCombat().reset?.();
      wolf.forceChat("Aarrooooo!");
      wolf.setMovementSteps(2);
      flee(wolf);
      later(scene, 3, () => {
        api.removeNpc(wolf);
        scene.actors = scene.actors.filter((npc) => npc !== wolf);
      });
    }
  }

  /** A pack wolf stands off and barks at the player, through Protect from Melee. */
  class PackWolfCombat extends CombatMethod {
    type() { return CombatType.RANGED; }
    attackDistance() { return PACK_WOLF_SHOT.reach; }
    playsOwnAttackSound() { return true; }
    end(npc, target) { return Projectile.arrivalCycles(npc, target, PACK_WOLF_SHOT.start, PACK_WOLF_SHOT.perTile); }
    start(npc, target) {
      const shot = PACK_WOLF_SHOT, at = npc.getLocation();
      npc.performAnimation(new Animation(shot.animation));
      target.getPacketSender?.().sendAreaSound(BARK_SOUND, at.getX(), at.getY(), at.getZ(), 1, shot.soundDelay, shot.soundRange);
      Projectile.createProjectile(npc, target, shot.projectile, shot.start, this.end(npc, target), 0, shot.endHeight)
        .withAngle(shot.angle).withProgress(shot.progress).sendProjectile();
    }
    hits(npc, target) { return [new PendingHit(npc, target, this, Math.floor(this.end(npc, target) / CYCLES_PER_TICK))]; }
  }

  /** The minotaur's magic, resolved as it lands. */
  class MinotaurMagic extends CombatMethod {
    type() { return CombatType.MAGIC; }
    start() {}
    hits() { return []; }
  }

  /** The provider builds a method per attack, so the fight's state lives on the minotaur. */
  class QuestMinotaurCombat extends CombatMethod {
    constructor(npc) {
      super();
      this.state = (npc && npc.__minotaurFight) || { melees: 0, speed: MINOTAUR.speed, shouts: 0, current: "melee" };
      if (npc) npc.__minotaurFight = this.state;
    }
    /** What the next swing is; attackSpeed runs before start, so this must not change state. A magic swing already due goes before a shout. */
    kind(npc) {
      const { melees, shouts } = this.state;
      if (melees >= (shouts > 0 ? MINOTAUR.meleeSwingsAfterShout : MINOTAUR.meleeSwings)) return "magic";
      const ratio = npc.getHitpoints() / Math.max(1, npc.getMaxHitpoints());
      return ratio < MINOTAUR.thresholds[shouts] ? "shout" : "melee";
    }
    type() { return CombatType.MELEE; }
    attackSpeed(npc) {
      const kind = this.kind(npc);
      if (kind === "shout") return MINOTAUR.shoutSpeed;
      return kind === "magic" ? Math.max(MINOTAUR.magicSpeed, this.state.speed) : this.state.speed;
    }
    attackDistance() { return 1; }
    start(npc, target) {
      const state = this.state;
      state.current = this.kind(npc);
      if (state.current === "shout") return this.shout(npc, target);
      if (state.current === "magic") return this.cast(npc, target);
      state.melees++;
      npc.performAnimation(new Animation(MINOTAUR.melee));
      // The "Moo!" warning comes half a cycle before the magic swing.
      if (this.kind(npc) === "magic") later(npc, state.speed - Math.floor(state.speed / 2), () => this.warn(npc, target));
      return undefined;
    }
    shout(npc, target) {
      Object.assign(this.state, { melees: 0, shouts: this.state.shouts + 1, speed: this.state.speed - 1 });
      npc.performAnimation(new Animation(MINOTAUR.shout));
      npc.forceChat("Moooooo!");
      const sender = target.getPacketSender?.();
      if (!sender) return;
      sender.sendSound(MINOTAUR.shoutSound, 1, 0);
      for (let axis = 0; axis < 3; axis++) CameraShake.send(sender, "combat", axis, 5, 0, 0);
      later(npc, 2, () => sender.sendCameraReset());
    }
    warn(npc, target) {
      if (!this.fighting(npc, target)) return;
      const at = npc.getLocation();
      npc.forceChat("Moo!");
      target.getPacketSender?.().sendAreaSound(MINOTAUR.warningSound, at.getX(), at.getY(), at.getZ(), 1, 0, MINOTAUR.warningRange, MINOTAUR.warningSize);
    }
    /** Whether the fight still goes on: a swing's later half comes from the living, at the living. */
    fighting(npc, target) {
      return npc.getHitpoints() > 0 && npc.isRegistered?.() !== false && !died(target);
    }
    /** The bolt lands two ticks after the cast, and the prayer that counts is the one up then. */
    cast(npc, target) {
      this.state.melees = 0;
      this.state.castAt = World.getProcessCycle();
      npc.performAnimation(new Animation(MINOTAUR.magic));
      npc.performGraphic(new Graphic(MINOTAUR.cast));
      later(npc, MINOTAUR.impactTicks, () => {
        if (!this.fighting(npc, target) || scenes.get(target)?.minotaur !== npc) return;
        const hit = new PendingHit(npc, target, new MinotaurMagic(), 0);
        const blocked = !hit.isAccurate() || PrayerHandler.isActivated(target, PrayerHandler.PROTECT_FROM_MAGIC);
        const { graphic, sound } = blocked ? MINOTAUR.splash : MINOTAUR.hit;
        target.performGraphic(Graphic.atHeight(graphic, MINOTAUR.impactHeight));
        target.getPacketSender().sendSound(sound, 1, 0);
        if (!blocked) CombatFactory.addPendingHit(hit);
      });
    }
    hits(npc, target) { return this.state.current === "melee" ? [new PendingHit(npc, target, this, 0)] : []; }
  }

  /**
   * What the player lands on it after its magic, a splash too, brings its next swing to two ticks later, never
   * further off (rsprox 226/01695 t8687-8690, 242/911779 t2466-2469, 243/923870 t5632-5636: a spell that splashed).
   */
  function answerHit({ attacker, target }) {
    const fight = target?.__minotaurFight;
    if (!fight || fight.current !== "magic" || attacker !== target.__meatAndGreetOwner || World.getProcessCycle() <= fight.castAt) return;
    const combat = target.getCombat();
    if (combat.getAttackDelay() > MINOTAUR.answerSpeed) combat.setAttackDelay(MINOTAUR.answerSpeed);
  }

  /** The minotaur falls, whoever or whatever has the kill (a recoil's is nobody's), and is gone as its animation ends. */
  function minotaurFalls({ npc }) {
    const owner = npc?.__meatAndGreetOwner, scene = scenes.get(owner);
    if (scene && npc === scene.minotaur && stage(owner) === STAGE_FIGHT) later(scene, MINOTAUR.deathTicks, () => minotaurDefeated(owner));
  }

  // ==========================================================================
  // Saves from the old stage model
  // ==========================================================================

  /** Old stages 1-7 (and their bits) onto the captured values, once. */
  function migrate(player) {
    if (player.getAttribute(STAGE_VERSION_ATTRIBUTE) === STAGE_VERSION) return;
    const old = stage(player);
    player.setAttribute(STAGE_VERSION_ATTRIBUTE, STAGE_VERSION);
    if (old <= 0 || old > 7) return;
    const bits = Number(player.getAttribute(OLD_BITS_ATTRIBUTE)) || 0;
    const has = (bit) => (bits & (1 << bit)) !== 0;
    const mapped = [0, STAGE_DELIVERIES, STAGE_INGREDIENTS, STAGE_RECIPE, STAGE_TESTED,
      has(6) ? STAGE_FIGHT : has(5) ? STAGE_ADVERT : STAGE_KEBABS, STAGE_MINOTAUR_DEAD, STAGE_COMPLETE][old];
    player.setAttribute(VARS_ATTRIBUTE, 0);
    setSub(player, "spice", old > 1 || has(1) ? 4 : has(0) ? 2 : 1);
    setSub(player, "meat", old > 1 || has(4) ? 4 : has(3) ? 3 : has(2) ? 2 : 1);
    if (old >= 3) {
      const recipe = Number(player.getAttribute(OLD_RECIPE_ATTRIBUTE)) || 0;
      INGREDIENTS.forEach((name, index) => setSub(player, `${name}Portions`, ((recipe >> (index * 3)) & 7) || 1));
    }
    quest.setStage(player, mapped);
  }

  function syncVars({ player }) {
    if (!player) return;
    migrate(player);
    for (const name of Object.keys(VARS)) player.getPacketSender().sendVarbit(VARS[name][0], sub(player, name));
  }

  /** Whether a tile is inside the den's map copy (the scene itself is not saved across logins). */
  function insideDen(location) {
    return location.getZ() === DEN_BOUNDS[4] && location.getX() >= DEN_BOUNDS[0] && location.getX() <= DEN_BOUNDS[1]
      && location.getY() >= DEN_BOUNDS[2] && location.getY() <= DEN_BOUNDS[3];
  }

  function handleLogin({ player }) {
    refreshQuestList(player);
    // A login restores the saved tile but not the private scene; put anyone left in the den
    // back at its mouth instead of stranding them on a map with no exit handler.
    if (!scenes.has(player) && insideDen(player.getLocation())) {
      player.moveTo(new Location(...DEN_EXIT_TILE));
      face(player, [DEN_EXIT_TILE[0] + 1, DEN_EXIT_TILE[1]]);
    }
  }

  function handleLogout({ player }) {
    if (!player) return;
    stopMoving(player);
    endScene(player, true);
  }

  // ==========================================================================
  // Journal and reward
  // ==========================================================================

  function deliveryLines(player) {
    const lines = [];
    const spice = sub(player, "spice"), meat = sub(player, "meat");
    if (spice === 4) lines.push("I spoke to the Spice Merchant in the Bazaar and sorted out a missing Spice Delivery.");
    else if (spice >= 2) lines.push("The Spice Merchant told me the Spice Delivery had arrived, but asked me to help open it.");
    else lines.push("I need to speak to the Spice Merchant in the Bazaar about a missing Spice Delivery.");
    if (meat === 4) lines.push("I spoke to Alba at Ortus Farm and sorted out a missing Meat Delivery.");
    else if (meat === 3) lines.push("I dealt with the Wolves at the Den west of Ortus Farm. I should ask Alba to send the Meat Delivery.");
    else if (meat === 2) lines.push("Alba asked me to head to the Den west of the Farm and kill the Largest Wolf.");
    else lines.push("I need to speak to Alba at Ortus Farm about a missing Meat Delivery.");
    return lines;
  }

  function buildJournal(player, questHandle) {
    const current = questHandle.getStage(player);
    const intro = [
      "I spoke to Emelio in Outer Fortis. He asked me for some help in",
      "setting up Varlamore's first Kebab Shop. To do so, I chased up",
      "some Missing Deliveries for him.",
    ];
    const recipe = [
      "With the Missing Deliveries sorted, Emelio and I needed to",
      "perfect the recipe for the Kebabs with the help of some",
      "'Connoisseurs'.",
    ];
    if (current >= STAGE_COMPLETE) {
      return [
        "<str>I spoke to Emelio in Outer Fortis and helped him set up</str>",
        "<str>Varlamore's first Kebab Shop. I sorted out the missing</str>",
        "<str>deliveries, perfected the recipe with the Connoisseurs and</str>",
        "<str>advertised the Kebabs at the Fortis Colosseum.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (current >= STAGE_MINOTAUR_DEAD) {
      return [...intro, ...recipe,
        "Lelia arranged a slot for me to enter the Fortis Colosseum and",
        "advertise the Kebabs. A Minotaur went rogue and I had to defeat",
        "it, but the crowd was still impressed.",
        "I should let Emelio know."];
    }
    if (current >= STAGE_FIGHT) {
      return [...intro, ...recipe,
        "Lelia arranged a slot for me to enter the Fortis Colosseum and",
        "advertise the Kebabs. However, a Minotaur involved in the",
        "advertisement went rogue. I'll need to defeat it."];
    }
    if (current >= STAGE_LELIA_ATE) {
      return [...intro, ...recipe,
        "Lelia at the Fortis Colosseum has arranged a slot for me to",
        "enter the Colosseum and advertise the Kebabs. I should speak",
        "to her when I'm ready to do so."];
    }
    if (current >= STAGE_MARKETING) {
      return [...intro, ...recipe,
        "Before we can start selling the Kebabs, Emelio wants us to",
        "market them to the people of Varlamore. He's asked me to take",
        "some to Lelia in the Fortis Colosseum."];
    }
    if (current >= STAGE_TESTED) {
      return [...intro, ...recipe.slice(0, 2), "'Connoisseurs'. I should see what Emelio needs now."];
    }
    if (current >= STAGE_RECIPE) {
      return [...intro,
        "With the Missing Deliveries sorted, Emelio now needs me to help",
        "perfect the recipe for the Kebabs. He's gathered a selection of",
        "'Connoisseurs' to help with this. I'll need to get their opinions",
        "on the right ratio of Ingredients to create the perfect Kebab."];
    }
    if (current >= STAGE_INGREDIENTS) {
      return [...intro.slice(0, 2), "some Missing Deliveries for him. I should see what he needs now."];
    }
    if (current >= STAGE_STARTED) {
      return [
        "I spoke to Emelio in Outer Fortis. He asked me for help in",
        "setting up Varlamore's first Kebab Shop. To do so, he needs me",
        "to chase up some Missing Deliveries.",
        "",
        ...deliveryLines(player),
      ];
    }
    return [
      "I can start this quest by talking to <col=800000>Emelio</col> at his home",
      "in <col=800000>Outer Fortis</col>.",
      "",
      "I must have completed <col=800000>Children of the Sun</col> first.",
    ];
  }

  function grantReward(player) {
    player.getSkillManager().addExperiences(Skill.COOKING, 8000);
  }

  api.persistAttribute(VARS_ATTRIBUTE, 0);
  api.persistAttribute(STAGE_VERSION_ATTRIBUTE);
  api.persistAttribute(FAILED_TEST_ATTRIBUTE, false);
  api.persistAttribute(SENT_BACK_ATTRIBUTE, false);
  api.persistAttribute(OLD_BITS_ATTRIBUTE);
  api.persistAttribute(OLD_RECIPE_ATTRIBUTE);

  quest = registerQuest(api, {
    key: "meat_and_greet",
    name: "Meat and Greet",
    varpId: VARP_MAG,
    varbitId: STAGE_VARBIT,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    completionJingleId: 152,
    completionJingleLengthMs: 6325,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 127],
    questPoints: 1,
    xpRewards: [{ skillId: Skill.COOKING.getIndex(), amount: 8000, label: "Cooking" }],
    scrollItemId: TEST_KEBAB_ITEM_ID,
    otherRewards: ["Access to Emelio's Kebab", "Shop"],
    buildJournal,
    onReward: grantReward,
  });

  const talkers = [
    ["Emelio", EMELIO_NPC_ID], ["Spice Merchant", SPICE_MERCHANT_NPC_ID], ["Alba", ALBA_NPC_ID], ["Lelia", LELIA_NPC_ID],
    ...Object.entries(CONNOISSEURS).map(([npcId, name]) => [name, Number(npcId)]),
  ];
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  talks.listen("npc-dialogue:action", handleAction);
  talks.listen("npc-dialogue:line", handleLine);
  talks.listen("npc-dialogue:hook", handleStartHook);
  talks.holdAll();
  for (const [name, npcId] of talkers) api.onNpcInteraction(name, { "Talk-to": (event) => talkTo(event, npcId) });
  api.onItemOnNpc(handleItemOnNpc);
  api.onObjectInteraction("Wolf Den", { Enter: enterDen });
  api.onObjectInteraction("Cave", { Exit: leaveDen, "Quick-exit": leaveDen });
  api.onObjectInteraction("Gate", { Exit: leaveArena, "Quick-exit": leaveArena });
  api.registerNpcCombatMethodProvider([MINOTAUR_NPC_ID], QuestMinotaurCombat, { singleton: false });
  api.registerNpcCombatMethodProvider([DIRE_WOLF_NPC_ID], PackWolfCombat, { singleton: false });
  api.onCustomEvent("combat:attack-started", callWithSwing);
  api.onCombatHitResolved(answerHit);
  api.onNpcDeathAnimation(minotaurFalls);
  api.onCustomEvent("player:bootstrap-complete", syncVars);
  api.onCustomEvent("gravestones:grave-location", graveInLobby);
  holdSceneClicks(api, inAdvert);
  api.onPlayerDeath(respawnInLobby);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
};
