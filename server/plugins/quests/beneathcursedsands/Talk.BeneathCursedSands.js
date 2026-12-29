/**
 * Beneath Cursed Sands: its conversations. The words are the dump's ("Beneath Cursed Sands"); this unit picks the
 * variant for each NPC by stage, answers the prose conditions and runs what a step does when the capture does it
 * (user capture "BeneathCursedSands", rev 243; ticks below are that recording's):
 *
 * - Jamila: "Okay, let's have a look." then "Jamila shows you a gold ring." sets stage 2 with the start message and
 *   the gold ring's objectbox (t125-t126); the slipped message is an objectbox_double (message, ring) with stage 4
 *   (t132). Asked again with the message lost, she slips another (t177).
 * - Maisa at the camp: stage 8 as "Right... so what are these strange happenings?" shows (t352), 10 as "Well let me
 *   know when you're ready" shows (t381); "Let's go." starts the necropolis scene (Scenes, t398). Back from the
 *   guard: stage 24 as "Fair enough... so what are our leads?" shows (t1500); "Maisa leaves the camp." fades and
 *   sets 26 (t1541-t1545).
 * - The necropolis citizens and guards: "The work must be completed..." with the hypnotised chathead animation
 *   13989; the first one sets bcs_investigated_citizens (t505); with the entry inspected too, the guard scene.
 * - Mehhar: 50 on "I see. If you are an enemy of the Devourer" (t3316), 52 on "Then I need to get into that tomb"
 *   (t3414), 54 on "You will find a key to the upper chamber" (t3451); after the High Priest is freed,
 *   bcs_mehhar_returned on "Continue your fight against the Devourer" (t6171).
 * - The High Priest of Scabaras: 64 on "Argh!" (t5777), 66 on "I'll find a way." (t5803), 68 on "Good to hear."
 *   (t5817).
 * - Maisa in Nardah: 70 and bcs_met_zahur on "Well that leads on to what I discovered" (t6966); "Maisa departs."
 *   fades and sets 72 (t7088-t7091). Zahur takes the lily (80, t7456) and explains the equipment (82, t7462);
 *   bcs_lily_type goes back to 0 as Maisa's "Hey. You should help Zahur" shows (t7468). The burner's end plays
 *   "Excellent! I think I have it!" (t7524), "Maisa departs for the necropolis." (86, t7537-t7540) and the crate
 *   (88, t7547).
 * - The High Priest in Sophanem: the crate's objectbox and 90 (t7776), 92 on "Right... Well I have some things to
 *   do down at the necropolis." (t7800).
 * - Maisa at the necropolis: 94 on "Let's not waste any more time then." (t8449), then the finale scene.
 * - Osman after the Akh: "Osman departs." fades and sets 102 (t9169-t9172).
 * - Maisa or the High Priest in Sophanem: 104 on "Please do join us for the meeting." (t9318), then the ending scene.
 * - Every line carries the chathead animation live sent with it (data/lines.json) and the speaker's head.
 *
 * Wiki only (not capture-verified): the requirement refusal, a full pack at each hand-over, the lost message, crate
 * and the owed partisan and circlet; Zahur's own herb and potion options are his own page's.
 */
const V = Object.freeze({
  JAMILA: "starting-off-talking-to-jamila",
  JAMILA_RING: "starting-off-talking-to-jamila-talking-to-jamilia-again-before-trying-on-the-ring",
  JAMILA_MESSAGE: "starting-off-talking-to-jamila-talking-to-jamila-after-getting-the-message-once",
  MAISA_START: "starting-off-talking-to-maisa",
  MAISA_HAPPENINGS: "starting-off-talking-to-maisa-talking-to-maisa-again-before-hearing-about-the-strange-happenings",
  MAISA_READY: "starting-off-talking-to-maisa-talking-to-maisa-again-before-the-cutscene",
  JAMILA_AFTER: "starting-off-talking-to-jamila-after-talking-to-maisa",
  MAISA_NECROPOLIS: "starting-off-talking-to-maisa-at-the-necropolis",
  ENTRY_BEFORE: "starting-off-inspecting-the-blocked-entry-before-finishing-the-cutscene",
  ENTRY: "starting-off-inspecting-the-blocked-entry-after-finishing-the-cutscene",
  CITIZEN: "starting-off-talking-to-a-citizen",
  GUARD: "starting-off-talking-to-a-menaphite-guard",
  GUARD_SCENE: "starting-off-guard-cutscene",
  GUARD_PRAYER: "starting-off-guard-cutscene-using-an-overhead-prayer-during-the-head-menaphite-guard-fight",
  GUARD_FLEE: "starting-off-guard-cutscene-running-away-from-the-head-menaphite-guard-fight",
  MAISA_FLED: "starting-off-guard-cutscene-talking-to-maisa-after-fleeing-head-menaphite-guard-fight",
  AFTERMATH: "starting-off-talking-to-maisa-after-defeating-the-head-menaphite-guard",
  CITIZEN_AFTER: "starting-off-talking-to-maisa-after-defeating-the-head-menaphite-guard-talking-to-citizen-after-killing-the-head-menaphite-guard",
  GUARD_AFTER: "starting-off-talking-to-maisa-after-defeating-the-head-menaphite-guard-talking-to-menaphite-guard-after-killing-the-head-menaphite-guard",
  ENTRY_AFTER: "starting-off-talking-to-maisa-after-defeating-the-head-menaphite-guard-inspecting-the-blocked-entry-after-killing-the-head-menaphite-guard",
  MAISA_LEADS: "the-ruins-of-ullek-talking-to-maisa",
  MAISA_LEADS_AGAIN: "the-ruins-of-ullek-talking-to-maisa-talking-to-maisa-again-before-hearing-about-the-leads",
  CAMPING: "the-ruins-of-ullek-talking-to-maisa-searching-the-camping-equipment",
  RUINS_ENTRY: "the-ruins-of-ullek-interacting-with-objects-entry",
  PILLAR: "the-ruins-of-ullek-interacting-with-objects-pillar",
  FURNACE_INSPECT: "the-ruins-of-ullek-interacting-with-objects-furnace-inspect-furnace",
  FURNACE_TINDERBOX_EARLY: "the-ruins-of-ullek-interacting-with-objects-furnace-using-tinderbox-on-furnace-before-adding-coal",
  FURNACE_REFUEL: "the-ruins-of-ullek-interacting-with-objects-furnace-refuel-furnace",
  FURNACE_LIGHT: "the-ruins-of-ullek-interacting-with-objects-furnace-light-furnace",
  MOULD_REGULAR_FURNACE: "the-ruins-of-ullek-interacting-with-objects-furnace-using-scarab-mould-on-a-regular-furnace",
  FURNACE_SMELT: "the-ruins-of-ullek-interacting-with-objects-furnace-smelt-furnace",
  WELL: "the-ruins-of-ullek-interacting-with-objects-well",
  DIG: "the-ruins-of-ullek-digging-under-the-ritual-pillar",
  CHEST: "the-ruins-of-ullek-opening-the-chest",
  PILLAR_CONFIRM: "the-ruins-of-ullek-confirming-the-scarab-emblem-in-the-pillar",
  LEVER_FIRST: "the-ruins-of-ullek-pulling-levers-pulling-the-first-lever",
  LEVER_RESET: "the-ruins-of-ullek-pulling-levers-when-the-lever-resets",
  LEVER_SECOND: "the-ruins-of-ullek-pulling-levers-pulling-the-second-lever",
  DARTS: "the-ruins-of-ullek-pulling-levers-getting-hit-by-darts",
  PLAQUE: [null,
    "the-ruins-of-ullek-inspecting-the-south-west-plaque-if-1-emblem-is-in-the-plaque",
    "the-ruins-of-ullek-inspecting-the-south-west-plaque-if-2-emblems-are-in-the-plaque",
    "the-ruins-of-ullek-inspecting-the-south-west-plaque-if-3-emblems-are-in-the-plaque",
    "the-ruins-of-ullek-inspecting-the-south-west-plaque-if-4-emblems-are-in-the-plaque"],
  URN_EMPTY: "the-ruins-of-ullek-urns-inspecting-an-empty-urn",
  URN_EMBLEM_EMPTY: "the-ruins-of-ullek-urns-using-an-emblem-on-an-empty-urn",
  URN_FULL: "the-ruins-of-ullek-urns-inspecting-a-full-urn",
  URN_EMBLEM_FULL: "the-ruins-of-ullek-urns-using-an-emblem-on-a-full-urn",
  URN_LEVER: "the-ruins-of-ullek-pulling-the-lever-by-the-urns",
  DOOR_DOWNSTAIRS: "the-ruins-of-ullek-opening-the-downstairs-locked-door",
  DOOR_UPSTAIRS: "the-ruins-of-ullek-opening-the-upstairs-locked-door",
  MEHHAR: "the-ruins-of-ullek-talking-to-the-spirit",
  MEHHAR_TOMB: "the-ruins-of-ullek-talking-to-the-spirit-talking-to-mehhar-again-before-learning-about-the-tomb",
  MEHHAR_INCANTATION: "the-ruins-of-ullek-talking-to-the-spirit-talking-to-mehhar-again-before-hearing-the-incantation",
  MEHHAR_AGAIN: "the-ruins-of-ullek-talking-to-the-spirit-talking-to-mehhar-again",
  KEY_URN: "the-ruins-of-ullek-searching-the-urn-by-mehhar",
  CHAMPION: "the-ruins-of-ullek-the-champion-of-scabaras",
  MEHHAR_FREE_HIM: "the-ruins-of-ullek-talking-to-mehhar-after-killing-the-high-priest-of-scabaras",
  PRIEST: "the-ruins-of-ullek-talking-to-the-high-priest-of-scabaras",
  PRIEST_KEMESIS: "the-ruins-of-ullek-talking-to-the-high-priest-of-scabaras-talking-to-the-high-priest-again-before-learning-about-pharaoh-kemesis",
  PRIEST_FREED: "the-ruins-of-ullek-talking-to-the-high-priest-of-scabaras-talking-to-the-high-priest-after-saying-the-incantation",
  PRIEST_AGAIN: "the-ruins-of-ullek-talking-to-the-high-priest-of-scabaras-talking-to-the-high-priest-again",
  MEHHAR_FREED: "the-ruins-of-ullek-talking-to-mehhar-after-saying-the-incantation",
  MEHHAR_FREED_AGAIN: "the-ruins-of-ullek-talking-to-mehhar-after-saying-the-incantation-talking-to-mehhar-again",
  NARDAH: "cure-me-pox-talking-to-maisa-or-zahur",
  NARDAH_AGAIN: "cure-me-pox-talking-to-maisa-or-zahur-talking-to-zahur-or-maisa-after-interrupting-the-previous-conversation",
  ZAHUR_LILY: "cure-me-pox-talking-to-maisa-or-zahur-talking-to-zahur-again",
  ROGER: "cure-me-pox-crossing-the-river-to-the-island",
  ROGER_NO_MEAT: "cure-me-pox-crossing-the-river-to-the-island-crossing-river-again-without-meat",
  ROGER_MEAT: "cure-me-pox-crossing-the-river-to-the-island-crossing-river-while-holding-meat",
  LILY: "cure-me-pox-crossing-the-river-to-the-island-picking-the-lily",
  ZAHUR_RETURN: "cure-me-pox-returning-to-zahur",
  ZAHUR_EQUIPMENT: "cure-me-pox-returning-to-zahur-talking-to-zahur-before-explaining-the-equipment",
  MAISA_HELP_ZAHUR: "cure-me-pox-talking-to-maisa-after-zahur-explains-the-equipment",
  ZAHUR_EQUIPMENT_AGAIN: "cure-me-pox-talking-to-maisa-after-zahur-explains-the-equipment-talking-to-zahur-again",
  CURE_MADE: "cure-me-pox-warming-up-the-equipment",
  ZAHUR_BATCH: "cure-me-pox-warming-up-the-equipment-talking-to-zahur-before-getting-the-crate",
  ZAHUR_LOST_CRATE: "cure-me-pox-warming-up-the-equipment-talking-to-zahur-after-losing-the-crate",
  ZAHUR_CRATE_AGAIN: "cure-me-pox-warming-up-the-equipment-talking-to-zahur-again",
  HIGH_PRIEST: "cure-me-pox-talking-to-the-high-priest-of-sophanem",
  HIGH_PRIEST_CRATE: "cure-me-pox-talking-to-the-high-priest-of-sophanem-talking-to-the-high-priest-after-giving-the-crate",
  HIGH_PRIEST_AGAIN: "cure-me-pox-talking-to-the-high-priest-of-sophanem-talking-to-the-high-priest-again",
  FINALE: "fight-with-the-menaphite-akh-talking-to-maisa-at-the-necropolis",
  FINALE_AGAIN: "fight-with-the-menaphite-akh-talking-to-maisa-at-the-necropolis-talking-to-maisa-after-the-cutscene-starts",
  TOMB_ENTER: "the-ruins-of-ullek-entering-the-ruins",
  PLAQUE_TAKE_ALL: "the-ruins-of-ullek-taking-emblems-from-the-plaque",
  ENTRY_MINING: "fight-with-the-menaphite-akh-talking-to-maisa-at-the-necropolis-inspecting-the-blocked-entry-after-the-citizens-start-mining",
  CAMP_AGAIN: "fight-with-the-menaphite-akh-talking-to-maisa-at-the-necropolis-talking-to-maisa-after-the-cutscene-moves-to-maisa-s-camp",
  ESCAPE_FIRE: "fight-with-the-menaphite-akh-talking-to-maisa-at-the-necropolis-escape-fire-during-the-fight-with-the-menaphite-akh",
  OSMAN: "fight-with-the-menaphite-akh-defeating-the-menaphite-akh",
  ENDING: "fight-with-the-menaphite-akh-talking-to-maisa-or-the-high-priest",
  ENDING_AGAIN: "fight-with-the-menaphite-akh-talking-to-maisa-or-the-high-priest-talking-to-the-high-priest-after-the-cutscene-starts",
  CIRCLET_OWED: "fight-with-the-menaphite-akh-talking-to-maisa-or-the-high-priest-talking-to-high-priest-before-getting-the-reward",
  TENT: "fight-with-the-menaphite-akh-talking-to-maisa-or-the-high-priest-search-tent-before-getting-the-reward",
});

/** Step ids of the dump (they hash the step, so stay put across regeneration). */
const STEP = Object.freeze({
  // Jamila
  REQUIREMENTS: "EG72ae", JAMILA_FULL: "176ymE", LOW_COMBAT: "0aobeO", COMBAT_WARNING: "alnlAq",
  SHOWS_RING: "dtfEep", SLIPS_MESSAGE: "BJhYfb", SHOWS_RING_AGAIN: "nLmC8R",
  LOST_MESSAGE: "M6NQTY", LOST_MESSAGE_FULL: "aflncp", KEPT_MESSAGE: "DR6Lnb", SLIPS_AGAIN: "L-uj6w",
  // The necropolis
  ARRIVAL: "xBeK96", ARRIVAL_END: "jclHjw",
  ENTRY_TALKED: "pweUPy", ENTRY_SCENE: "fyqclq", ENTRY_TEXT: "CJv03-",
  CITIZEN_TALKED: "EwD3ed", CITIZEN_NO_ENTRY: "6GtkAE", CITIZEN_ENTRY: "otoVHH", CITIZEN_SCENE: "QG4tPj",
  GUARD_TALKED: "cXwwUr", GUARD_NO_ENTRY: "Y9BVuZ", GUARD_ENTRY: "csB9eU", GUARD_SCENE: "tpcVMZ",
  GUARD_SCENE_START: "gJ2TJX", MAISA_KILLS: "H9ZpS7", FIGHT: "V9HUjH", FLEE: "IDLAQq",
  // The ruins
  MAISA_LEAVES: "Jpi6NF",
  TINDERBOX_HELD: "l_rzqL", TINDERBOX_FULL: "Ht5ARY", TINDERBOX: "LFeGB9", TINDERBOX_FULL_BOX: "VxcA3c",
  FURNACE_HAS_COAL: "cWPPhg", FURNACE_REFUEL_NEXT: "C4FAas", FURNACE_NO_COAL: "9x3Scj", FURNACE_REFUELLED: "g3vgUM",
  FURNACE_HAS_TINDERBOX: "4rYAMe", FURNACE_LIGHT_NEXT: "sY4_lV", FURNACE_NO_TINDERBOX: "YRqiPW", FURNACE_LIT: "e40eIt",
  MOULD_NO_BAR: "CxM9SO", MOULD_BAR: "KjOFbT", NO_MOULD: "1trNvq", NO_BAR_BOX: "2MvrLQ", EMBLEM: "_1f0Kx",
  SMELTING: "A5DbB7",
  HAS_TABLET: "J92bm-", WELL_FULL: "JIC2N1", WELL_FULL_BOX: "HJF-nP", TABLET: "PCiLey",
  DIG_FULL: "7ccfXt", DIG_FULL_BOX: "jGi1sR", CHEST: "D9NBz-",
  CHEST_WRONG: "Kk61U_", CHEST_RIGHT: "9yObmB", CHEST_WRONG_BOX: "nWv5pH", MOULD: "12eLMo",
  ROTATION_WRONG: "jQruRe", ROTATION_RIGHT: "Svxtqy", ROTATION_WRONG_BOX: "0yuJOF", CLICK: "dPVj3O",
  PILLAR_TEXT: "1v5lgh", EMBLEM_PLACED: "aCMKC-", RUINS_ENTRY_TEXT: "OrT-8e",
  // The tomb
  LEVER_FIRST: "uR0DBK", LEVER_RESET: "NIVXPZ", LEVER_SECOND: "yjewNp", DARTS: "2mFa74",
  PLAQUE_FULL: ["", "7q3z7C", "AWKbyb", "ua-ZfM", "XKu47B"], PLAQUE_ROOM: ["", "sg2p6r", "nZBmJn", "OUV0Vd", "XRq9X9"],
  PLAQUE_FULL_BOX: ["", "6fx0DV", "bz6ZDs", "9lJNvL", "lNqvxZ"], PLAQUE_TAKE: ["", "_onuq-", "wN1zKf", "rpaQeU", "lSrEUy"],
  NO_EMBLEMS: "GFogDe", URN_EMPTY_BOX: "RpCul3",
  PUT: { 1: "Gu8Ien", 2: "1VnAt1", 3: "itrHbI", 4: "s3vs8q" }, PUT_OPTION: { "7LNV6Q": 1, mFLiCX: 2, j9c5d8: 3, thAUeM: 4 },
  PUT_USED: "5dkyEm",
  REMOVE_FULL: "m--_AB", REMOVE_ROOM: "GOB2aj", REMOVE_FULL_BOX: "OEScYL", REMOVE: "T-XWqk",
  SWAP: { 1: "5n8so9", 2: "-ZAIcb", 3: "PvgO3l", 4: "OzGmtr" }, SWAP_OPTION: { LML8SH: 1, "r2KX-h": 2, "7ODbS0": 3, AM3YM7: 4 },
  SWAP_USED: "FAgFDW",
  URNS_WRONG: "Ux0IjG", URNS_RIGHT: "vpecUI", URNS_WRONG_BOX: "JbDH5j", URNS_CLICK: "vRtBKz",
  DOOR_LOCKED: "wYz3LQ", NO_KEY: "-7Dfe4", KEY: "xRL6nI", NO_KEY_BOX: "9OacvB", KEY_USED: "MQFYdD", KEY_SCENE: "PSXfsQ",
  SPIRIT: "FOCrmL",
  KEY_FULL: "hdWHUJ", KEY_ROOM: "9hvCES", KEY_FULL_BOX: "7J7kXu", KEY_FOUND: "ppIMnm",
  // Nardah
  MAKING_FRIENDS: "JJI9Wx", MAISA_DEPARTS: "EHRsdS",
  ROGER_STARES: "9uWlJt", HAS_MEAT: "snpALd", ROGER_MEAT_NEXT: "7-ND2G", NO_MEAT: "YjFSvu",
  RAW_BEEF: "2DTyEf", COOKED_MEAT: "6qxKzP", FED_BEEF: "V1ApkO", FED_MEAT: "kg3k8k",
  LILY_ROOM: "8u604D", LILY_FULL: "cAYF2b", LILY_PICKED: "eAnITS", LILY: "L2Rz7X", LILY_FULL_BOX: "tOjA9Z",
  LILY_GONE_BOX: "wmj8Ne",
  NO_LILY: "1ER9T9", LILY_GIVEN: "WBMQxe",
  MAISA_TO_NECROPOLIS: "n8xF8w", CRATE_FULL: "SgNX8k", CRATE_FULL_BOX: "VDbnPU", CRATE: "sL-wqm",
  BATCH_FULL: "XDgX9t", BATCH_FULL_BOX: "JkEZCN", BATCH: "K9LyD1",
  LOST_CRATE_FULL: "lIK3NS", LOST_CRATE_FULL_BOX: "HUqgyl", LOST_CRATE: "qV0q-G",
  NO_CRATE: "INWKVN", CRATE_GIVEN: "e-KOmi",
  // The finale
  FINALE_SCENE: "PZPIrV", PAN_ENTRY: "wZfoQl", CITIZENS_APPROACH: "8Ely5Q", PAN_CAMP: "31LmTQ", OSMAN_VISIBLE: "tZvVKm",
  MAISA_WALKS: "sAArCQ", GROUND_SHAKES: "sNbW5e", AKH_FIGHT: "VNowdJ",
  OSMAN_DEPARTS: "1WDBi3",
  ENDING_SCENE: "8DrXyN", SHOWS_SPEAR: "aHisly", SPEAR_FULL: "C_iYsX", SPEAR_ROOM: "RUKNjm", SHOWS_CIRCLET: "VenWhi",
  CIRCLET_FULL: "HwxhdO", PAN_BRIDGE: "jcNb9Q", COMPLETE: "oyt_LF",
  OWED_CIRCLET_FULL: "ay1nNZ", OWED_CIRCLET_FULL_BOX: "mOmEF3", OWED_CIRCLET: "MCAnTF",
  TENT_FULL: "a3FBE8", TENT_FULL_BOX: "9ktNJu", TENT_SPEAR: "eRrcx2",
});

function register(api, common) {
  const { questStartMessage, startTranscript, loadTranscripts } = require("../QuestRuntime");
  const { PAGE, STAGE, NPC, ITEM, FIELD } = common;
  const { Skill } = api.core;

  /** Selim's own page. LINES: what live has of his first talk, with its chathead animations. */
  const SELIM = Object.freeze({
    PAGE: "Selim", FIRST: "initial-dialogue", USUAL: "subsequent-dialogue",
    HELP: "Is there anything I can help you with?", SQIRKS: "I'd like to talk about sq'irks.", BYE: "I'm good, thanks.",
    LINES: Object.freeze({
      "You're not Osman. Who are you?": { animation: 554 }, // chatquiz1
      "My name is Selim. Osman is currently on a diplomatic visit. I expect to be filling in for him for the forseeable future.": { animation: 590 }, // chatneu3
      "Okay... But where is he really?": { animation: 575 }, // chatcon1
      "I have told you all that I can.": { animation: 555, text: "I have told you all that I can. Now, do you need something?" }, // chatquiz2
    }),
    LEFT_OUT: Object.freeze([
      "But who should I take my sq'irk juice to now?",
      "I am partial to that juice myself. I will happily take any off your hands.",
      "Now, do you need something?",
    ]),
  });

  // ---- who is who ------------------------------------------------------------------------------
  const IDS = Object.freeze({
    JAMILA: [NPC.JAMILA, 3892],
    MAISA_CAMP: [NPC.MAISA_CAMP], MAISA_OUTER: [NPC.MAISA_OUTER], MAISA_NARDAH: [NPC.MAISA_NARDAH],
    MAISA_SOPHANEM: [NPC.MAISA_SOPHANEM],
    CITIZEN: [...NPC.CITIZENS, 5290, 5291, 6190, 6191, 11533, 11534, 11535, 11536, 11537, 11538, 11539, 11540],
    GUARD: [...NPC.GUARDS, 11515, 11516, 11517, 11518],
    MEHHAR: [NPC.MEHHAR, 11478, 11479],
    PRIEST: [NPC.PRIEST],
    ZAHUR: [NPC.ZAHUR],
    TOWN_PRIEST: [NPC.TOWN_PRIEST, 4206, NPC.HIGH_PRIEST_NOSPOTS],
    OSMAN: [NPC.OSMAN], OSMAN_CAMP: [NPC.OSMAN_CAMP],
    CARPENTER: [NPC.CARPENTER, NPC.CARPENTER_2],
  });
  const GROUP = new Map();
  for (const [name, ids] of Object.entries(IDS)) for (const id of ids) GROUP.set(id, name);
  const groupOf = (npc, npcId) => GROUP.get(npc?.getId?.() ?? npcId) ?? GROUP.get(npcId);

  const stage = (player) => common.stage(player);
  const bcs = (variant) => ({ page: PAGE, variant });

  // ---- dump helpers ----------------------------------------------------------------------------
  function steps(variant) {
    const found = loadTranscripts(api)?.[PAGE]?.variants?.[variant];
    if (!Array.isArray(found)) throw new Error(`${PAGE}: no "${variant}" transcript`);
    return found;
  }
  function flat(list, out = []) {
    for (const step of list ?? []) {
      out.push(step);
      flat(step.steps, out);
      for (const option of step.options ?? []) flat(option.steps, out);
    }
    return out;
  }
  const lineOf = (variant, match) => {
    const step = flat(steps(variant)).find((entry) => (entry.type === "line" || typeof entry.player === "string")
      && match.test(entry.player ?? entry.text ?? ""));
    if (!step) throw new Error(`${PAGE}: no line ${match} in "${variant}"`);
    return step.player ?? step.text;
  };
  /** The dump's own words for a message step, with its [placeholders] filled in. */
  /** `[key]` placeholders; a list fills its key's places in order (a swap names the old emblem, then the new). */
  function fillIn(text, fill = {}) {
    const used = {};
    return String(text ?? "").replace(/\[(\w+)\]/g, (whole, key) => {
      const value = fill[key];
      if (!Array.isArray(value)) return value ?? whole;
      const index = used[key] = (used[key] ?? -1) + 1;
      return value[Math.min(index, value.length - 1)] ?? whole;
    });
  }
  function textOf(stepId, fill = {}) {
    const variants = loadTranscripts(api)?.[PAGE]?.variants ?? {};
    for (const list of Object.values(variants)) {
      const step = flat(list).find((entry) => entry.id === stepId);
      if (step) return fillIn(step.text, fill);
    }
    throw new Error(`${PAGE}: no step ${stepId}`);
  }
  /** The steps after `stepId` in `variant` (a scene picks its conversation up there). */
  function after(variant, stepId) {
    const list = steps(variant);
    const index = list.findIndex((step) => step.id === stepId);
    return index >= 0 ? list.slice(index + 1) : [];
  }
  function before(variant, stepId) {
    const list = steps(variant);
    const index = list.findIndex((step) => step.id === stepId);
    return index >= 0 ? list.slice(0, index) : list;
  }

  // ---- variants ------------------------------------------------------------------------------
  function jamila(player) {
    const s = stage(player);
    if (s === STAGE.NOT_STARTED) return bcs(V.JAMILA);
    if (s === STAGE.STARTED) return bcs(V.JAMILA_RING);
    if (s < STAGE.MAISA_MET) return bcs(V.JAMILA_MESSAGE);
    if (s < STAGE.COMPLETE) return bcs(V.JAMILA_AFTER);
    return null;
  }
  function maisa(player, group) {
    const s = stage(player);
    if (group === "MAISA_CAMP") {
      if (s >= STAGE.MESSAGE && s < STAGE.MAISA_MET) return bcs(V.MAISA_START);
      if (s === STAGE.MAISA_MET) return bcs(V.MAISA_HAPPENINGS);
      if (s === STAGE.CAMP || s === STAGE.NECROPOLIS_SCENE) return bcs(V.MAISA_READY);
      if (s === STAGE.GUARD_TALKED) return bcs(V.MAISA_LEADS);
      if (s === STAGE.LEADS) return bcs(V.MAISA_LEADS_AGAIN);
      return null;
    }
    if (group === "MAISA_OUTER") {
      if (s === STAGE.NECROPOLIS || s === STAGE.GUARD_SCENE) return bcs(V.MAISA_NECROPOLIS);
      if (s === STAGE.GUARD_FIGHT) return bcs(V.MAISA_FLED);
      if (s === STAGE.GUARD_DEFEATED) return bcs(V.AFTERMATH);
      if (s === STAGE.PRIEST_TALKED) return bcs(V.FINALE);
      // Ours: a finale cut off (a logout) plays again from its start; Scenes restarts the camp part itself.
      if (s === STAGE.FINALE_SCENE) return bcs(V.FINALE);
      return null;
    }
    if (group === "MAISA_NARDAH") {
      if (s === STAGE.PRIEST_DONE) return bcs(V.NARDAH);
      if (s === STAGE.NARDAH) return bcs(V.NARDAH_AGAIN);
      if (s === STAGE.BURNER) return bcs(V.MAISA_HELP_ZAHUR);
      if (s === STAGE.CURE_MADE) return bcs(V.CURE_MADE);
      return null;
    }
    if (group === "MAISA_SOPHANEM") {
      if (s === STAGE.OSMAN_LEFT) return bcs(V.ENDING);
      if (s === STAGE.ENDING_SCENE || s === STAGE.ENDING) return bcs(V.ENDING);
    }
    return null;
  }
  function necropolitan(player, group) {
    const s = stage(player);
    if (s >= STAGE.NECROPOLIS && s <= STAGE.GUARD_SCENE) return bcs(group === "GUARD" ? V.GUARD : V.CITIZEN);
    if (s >= STAGE.GUARD_DEFEATED && s < STAGE.FINALE_SCENE) return bcs(group === "GUARD" ? V.GUARD_AFTER : V.CITIZEN_AFTER);
    return null;
  }
  function mehhar(player) {
    const s = stage(player);
    if (s === STAGE.URNS) return bcs(V.MEHHAR);
    if (s === STAGE.MEHHAR) return bcs(V.MEHHAR_TOMB);
    if (s === STAGE.MEHHAR_TOMB) return bcs(V.MEHHAR_INCANTATION);
    if (s >= STAGE.MEHHAR_INCANTATION && s < STAGE.CHAMPION_DEAD) return bcs(V.MEHHAR_AGAIN);
    if (s === STAGE.CHAMPION_DEAD) return bcs(V.MEHHAR_FREE_HIM);
    if (s >= STAGE.PRIEST_FREED) return bcs(common.flag(player, "MEHHAR_RETURNED") ? V.MEHHAR_FREED_AGAIN : V.MEHHAR_FREED);
    return null;
  }
  function priest(player) {
    const s = stage(player);
    if (s === STAGE.CHAMPION_DEAD) return bcs(V.PRIEST);
    if (s === STAGE.PRIEST_FREED) return bcs(V.PRIEST_FREED);
    if (s === STAGE.PRIEST_INFO) return bcs(V.PRIEST_KEMESIS);
    if (s >= STAGE.PRIEST_DONE) return bcs(V.PRIEST_AGAIN);
    return null;
  }
  function zahur(player) {
    const s = stage(player);
    if (s === STAGE.PRIEST_DONE) return bcs(V.NARDAH);
    if (s === STAGE.NARDAH) return bcs(V.NARDAH_AGAIN);
    if (s >= STAGE.MAISA_LEFT && s <= STAGE.LILY) {
      return bcs(common.has(player, ITEM.LILY) ? V.ZAHUR_RETURN : V.ZAHUR_LILY);
    }
    if (s === STAGE.LILY_GIVEN) return bcs(V.ZAHUR_EQUIPMENT);
    if (s === STAGE.BURNER) return bcs(V.ZAHUR_EQUIPMENT_AGAIN);
    if (s === STAGE.CURE_MADE) return bcs(V.CURE_MADE);
    if (s === STAGE.MAISA_NECROPOLIS) return bcs(V.ZAHUR_BATCH);
    if (s === STAGE.CRATE) return bcs(common.owns(player, ITEM.CRATE) ? V.ZAHUR_CRATE_AGAIN : V.ZAHUR_LOST_CRATE);
    return null;
  }
  function townPriest(player) {
    const s = stage(player);
    if (s === STAGE.CRATE && common.has(player, ITEM.CRATE)) return bcs(V.HIGH_PRIEST);
    if (s === STAGE.CRATE_DELIVERED) return bcs(V.HIGH_PRIEST_CRATE);
    if (s >= STAGE.PRIEST_TALKED && s < STAGE.OSMAN_LEFT) return bcs(V.HIGH_PRIEST_AGAIN);
    if (s === STAGE.OSMAN_LEFT) return bcs(V.ENDING);
    if (s === STAGE.ENDING_SCENE || s === STAGE.ENDING) return bcs(V.ENDING);
    if (s >= STAGE.COMPLETE && common.flag(player, "OWED_CIRCLET")) return bcs(V.CIRCLET_OWED);
    return null;
  }
  function conversationFor(player, npc, npcId) {
    const group = groupOf(npc, npcId);
    switch (group) {
      case "JAMILA": return jamila(player);
      case "MAISA_CAMP": case "MAISA_OUTER": case "MAISA_NARDAH": case "MAISA_SOPHANEM": return maisa(player, group);
      case "CITIZEN": case "GUARD": return necropolitan(player, group);
      case "MEHHAR": return mehhar(player);
      case "PRIEST": return priest(player);
      case "ZAHUR": return zahur(player);
      case "TOWN_PRIEST": return townPriest(player);
      // Ours: at the camp after a logout or the fire's Leave at 100, Osman there has the talk the copy's Osman had.
      case "OSMAN": case "OSMAN_CAMP": return stage(player) === STAGE.AKH_DEAD ? bcs(V.OSMAN) : null;
      // After the quest he is relieved the spots are gone (Transcript:Carpenter,
      // "standard-dialogue-after-finishing-beneath-cursed-sands"; capture 331 ticks 6943-6944,
      // with the spot-free 11597 portrait speaking while the world NPC stays the target).
      case "CARPENTER": return stage(player) >= STAGE.COMPLETE
        ? { page: "Carpenter", variant: "standard-dialogue-after-finishing-beneath-cursed-sands", speaker: NPC.CARPENTER_2 } : null;
      default: return null;
    }
  }
  function selectVariant(event) {
    const { player } = event;
    if (!player) return null;
    if (meetsSelim(player, event.npcId)) return { page: SELIM.PAGE, variant: SELIM.FIRST };
    return conversationFor(player, event.npc, event.npcId);
  }

  // ---- Selim, after the quest --------------------------------------------------------------------
  /**
   * The first talk with him (rsprox.net recording 3170, revision 232, a normal world, ticks 4452-4457), for a player
   * nobody has asked for sq'irk juice yet. His transcript's first talk also asks where the juice goes now: live leaves
   * that out here, joins the lines around it and offers help instead. Someone Osman asked keeps the usual talk: no
   * public recording shows their first one.
   */
  const juiceAsked = (player) => {
    const status = { player, asked: false };
    api.emitCustomEvent("sorceress-s-garden:osman-help-status", status);
    return status.asked;
  };
  const meetsSelim = (player, npcId) => npcId === NPC.SELIM_SHOWN && stage(player) >= STAGE.COMPLETE
    && !common.flag(player, "MET_SELIM") && !juiceAsked(player);
  function selimLine(request) {
    const { player, playing } = request;
    if (!player || playing?.page !== SELIM.PAGE || playing.variant !== SELIM.FIRST) return;
    const text = String(request.text ?? "");
    if (SELIM.LEFT_OUT.includes(text)) {
      request.skip = true;
      return;
    }
    const line = SELIM.LINES[text];
    if (!line) return;
    request.expression = line.animation;
    if (!line.text) return;
    request.text = line.text;
    // Tick 4456: varbit 13852 goes out with this line.
    const earlier = request.before;
    request.before = () => {
      earlier?.();
      common.setFlag(player, "MET_SELIM");
    };
  }
  /** The first talk's own menu has the sq'irk topic; before the ask live offers help there (tick 4457). */
  function selimMenu(notice) {
    const options = Array.isArray(notice.options) ? notice.options : [];
    const offered = (text) => options.some((option) => option?.text === text);
    if (notice.npcId !== NPC.SELIM_SHOWN || !offered(SELIM.BYE) || offered(SELIM.HELP) || juiceAsked(notice.player)) return;
    const usual = loadTranscripts(api)?.[SELIM.PAGE]?.variants?.[SELIM.USUAL]?.find((step) => step.type === "choice")?.options;
    const help = usual?.find((option) => option.text === SELIM.HELP);
    if (help) notice.options = [help, ...options.filter((option) => option?.text !== SELIM.SQIRKS)];
  }

  // ---- conditions ----------------------------------------------------------------------------
  const full = (player, slots = 1) => common.freeSlots(player) < slots;
  const lilyPicked = (player) => common.field(player, "LILY_TYPE") === 2 || common.owns(player, ITEM.LILY) || stage(player) >= STAGE.LILY_GIVEN;
  const emblemsHeld = (player) => common.EMBLEMS.filter((entry) => entry && common.has(player, entry.item)).length;
  /**
   * Roger eats "any raw or cooked meat" but fish, raw bird meat, yak, pyre fox, chompy and t-bones (Wiki); raw beef has
   * its own box (the dump's "If the player has raw beef"), the rest the cooked meat's.
   */
  const MEATS = Object.freeze({
    RAW_BEEF: [2132],
    COOKED: [2142, 2134, 2136, 2138, 2140, 3226, 3228, 1859, 1861, 25833, 24782, 24785],
  });
  const meatHeld = (player) => [...MEATS.RAW_BEEF, ...MEATS.COOKED].find((id) => common.has(player, id)) ?? null;
  /** Context a caller sets before playing a loc's variant (the chest's code, the urn clicked, ...). */
  const context = new WeakMap();
  function answer(player, stepId) {
    const ctx = context.get(player) ?? {};
    switch (stepId) {
      case STEP.REQUIREMENTS: return !common.meetsRequirements(player);
      case STEP.JAMILA_FULL: case STEP.LOST_MESSAGE_FULL: return full(player);
      case STEP.LOW_COMBAT: return (player.getSkillManager().getCombatLevel?.() ?? 3) < 85;
      case STEP.LOST_MESSAGE: return !common.owns(player, ITEM.MESSAGE);
      case STEP.KEPT_MESSAGE: return common.owns(player, ITEM.MESSAGE);
      case STEP.ENTRY_TALKED: return common.flag(player, "INVESTIGATED_CITIZENS");
      case STEP.CITIZEN_TALKED: case STEP.GUARD_TALKED: return ctx.talkedBefore === true;
      case STEP.CITIZEN_NO_ENTRY: case STEP.GUARD_NO_ENTRY: return !common.flag(player, "INVESTIGATED_ENTRY");
      case STEP.CITIZEN_ENTRY: case STEP.GUARD_ENTRY: return common.flag(player, "INVESTIGATED_ENTRY");
      case STEP.TINDERBOX_HELD: return common.has(player, ITEM.TINDERBOX);
      case STEP.TINDERBOX_FULL: case STEP.WELL_FULL: case STEP.DIG_FULL: case STEP.KEY_FULL:
      case STEP.LILY_FULL: return full(player) && !lilyPicked(player);
      case STEP.CRATE_FULL: case STEP.BATCH_FULL: case STEP.LOST_CRATE_FULL:
      case STEP.OWED_CIRCLET_FULL: case STEP.TENT_FULL: case STEP.SPEAR_FULL:
      case STEP.REMOVE_FULL:
        return full(player);
      // The spear still due at the completion takes a slot of its own (both arrive then, t9447).
      case STEP.CIRCLET_FULL: return full(player, rewarded(player, "partisan") ? 1 : 2);
      // The lily's room boxes come before "already picked" in the transcript: a picked lily answers neither.
      case STEP.LILY_ROOM: return !full(player) && !lilyPicked(player);
      case STEP.SPEAR_ROOM: case STEP.KEY_ROOM: case STEP.REMOVE_ROOM: return !full(player);
      case STEP.FURNACE_HAS_COAL: return common.has(player, ITEM.COAL);
      case STEP.FURNACE_NO_COAL: return !common.has(player, ITEM.COAL);
      case STEP.FURNACE_HAS_TINDERBOX: return common.has(player, ITEM.TINDERBOX);
      case STEP.FURNACE_NO_TINDERBOX: return !common.has(player, ITEM.TINDERBOX);
      case STEP.MOULD_NO_BAR: return common.has(player, ITEM.MOULD) && !common.has(player, ITEM.IRON_BAR);
      case STEP.MOULD_BAR: return common.has(player, ITEM.MOULD) && common.has(player, ITEM.IRON_BAR);
      case STEP.NO_MOULD: return !common.has(player, ITEM.MOULD);
      case STEP.HAS_TABLET: return common.owns(player, ITEM.TABLET);
      case STEP.CHEST_WRONG: return ctx.code !== CHEST_CODE;
      case STEP.CHEST_RIGHT: return ctx.code === CHEST_CODE;
      case STEP.ROTATION_WRONG: return common.field(player, "EMBLEM_ROTATION") !== ROTATION_SOLVED;
      case STEP.ROTATION_RIGHT: return common.field(player, "EMBLEM_ROTATION") === ROTATION_SOLVED;
      case STEP.NO_EMBLEMS: return emblemsHeld(player) === 0;
      case STEP.URNS_WRONG: return !ctx.urnsSolved;
      case STEP.URNS_RIGHT: return ctx.urnsSolved === true;
      case STEP.NO_KEY: return !common.has(player, ITEM.KEY);
      case STEP.KEY: return common.has(player, ITEM.KEY);
      case STEP.MAKING_FRIENDS: return common.questComplete(player, "making_friends_with_my_arm");
      case STEP.HAS_MEAT: return (ctx.meat != null && common.has(player, ctx.meat)) || meatHeld(player) != null;
      case STEP.RAW_BEEF: return (ctx.meat ?? meatHeld(player)) === ITEM.RAW_BEEF;
      case STEP.COOKED_MEAT: return (ctx.meat ?? meatHeld(player)) !== ITEM.RAW_BEEF;
      case STEP.LILY_PICKED: return lilyPicked(player);
      case STEP.NO_LILY: return !common.has(player, ITEM.LILY);
      case STEP.NO_CRATE: return !common.has(player, ITEM.CRATE);
      default: {
        const plaque = STEP.PLAQUE_FULL.indexOf(stepId);
        if (plaque > 0) return full(player);
        if (STEP.PLAQUE_ROOM.indexOf(stepId) > 0) return !full(player);
        return null;
      }
    }
  }
  function answerCondition({ player, stepId, pages }) {
    if (!player || !stepId || (pages && !pages.some((entry) => entry.page === PAGE))) return null;
    const result = answer(player, stepId);
    return typeof result === "boolean" ? result : null;
  }

  // ---- what lines do ---------------------------------------------------------------------------
  const at = (stages, run) => (player) => { if ([].concat(stages).includes(stage(player))) run(player); };
  const toStage = (from, to) => at(from, (player) => common.advance(player, to));

  let effects = null;
  function table() {
    if (effects) return effects;
    const SHOWN = new Map(), AFTER = new Map();
    const add = (map, text, run) => map.set(text, [...(map.get(text) ?? []), run]);
    // t352: the stage moves and Maisa's message leaves the inventory as the line shows.
    add(SHOWN, lineOf(V.MAISA_START, /^Right\.\.\. so what are these strange happenings\?/), at([STAGE.MESSAGE, STAGE.READ], (player) => {
      const held = player.getInventory().getAmount(ITEM.MESSAGE);
      if (held > 0) common.take(player, ITEM.MESSAGE, held);
      common.advance(player, STAGE.MAISA_MET);
    }));
    add(SHOWN, lineOf(V.MAISA_START, /^Well let me know when you're ready/), toStage([STAGE.MESSAGE, STAGE.READ, STAGE.MAISA_MET], STAGE.CAMP));
    add(SHOWN, lineOf(V.MAISA_LEADS, /^Fair enough\.\.\. so what are our leads\?/), toStage(STAGE.GUARD_TALKED, STAGE.LEADS));
    add(SHOWN, lineOf(V.MEHHAR, /^I see\. If you are an enemy of the Devourer/), toStage(STAGE.URNS, STAGE.MEHHAR));
    add(SHOWN, lineOf(V.MEHHAR, /^Then I need to get into that tomb and stop her/), toStage([STAGE.URNS, STAGE.MEHHAR], STAGE.MEHHAR_TOMB));
    add(SHOWN, lineOf(V.MEHHAR, /^You will find a key to the upper chamber/), toStage([STAGE.URNS, STAGE.MEHHAR, STAGE.MEHHAR_TOMB], STAGE.MEHHAR_INCANTATION));
    add(SHOWN, lineOf(V.MEHHAR_FREED, /^Continue your fight against the Devourer/), (player) => common.setFlag(player, "MEHHAR_RETURNED"));
    add(SHOWN, lineOf(V.PRIEST, /^Argh!/), toStage(STAGE.CHAMPION_DEAD, STAGE.PRIEST_FREED));
    add(SHOWN, lineOf(V.PRIEST, /^I'll find a way\. Do you have any other information/), toStage([STAGE.CHAMPION_DEAD, STAGE.PRIEST_FREED], STAGE.PRIEST_INFO));
    add(SHOWN, lineOf(V.PRIEST, /^Good to hear\. Now, I'd better head over to Nardah/), toStage([STAGE.CHAMPION_DEAD, STAGE.PRIEST_FREED, STAGE.PRIEST_INFO], STAGE.PRIEST_DONE));
    add(SHOWN, lineOf(V.NARDAH, /^Well that leads on to what I discovered/), at(STAGE.PRIEST_DONE, (player) => {
      common.advance(player, STAGE.NARDAH);
      player.getPacketSender().sendVarbit(common.VARBIT.MET_ZAHUR, 1);
    }));
    // t7106: asking where the lily grows shows Roger and the lily (bcs_lily_type 1).
    add(SHOWN, lineOf(V.ZAHUR_LILY, /^Where can I get a Lily of the Elid\?/), (player) => {
      if (common.field(player, "LILY_TYPE") === 0 && stage(player) < STAGE.LILY_GIVEN) common.setField(player, "LILY_TYPE", 1);
    });
    add(SHOWN, lineOf(V.MAISA_HELP_ZAHUR, /^Hey\. You should help Zahur/), (player) => common.setField(player, "LILY_TYPE", 0));
    add(SHOWN, lineOf(V.ZAHUR_RETURN, /^Just adjust the individual heats/), toStage(STAGE.LILY_GIVEN, STAGE.BURNER));
    add(SHOWN, lineOf(V.HIGH_PRIEST, /^Right\.\.\. Well I have some things to do down at the/), toStage(STAGE.CRATE_DELIVERED, STAGE.PRIEST_TALKED));
    add(SHOWN, lineOf(V.FINALE, /^Let's not waste any more time then\./), toStage(STAGE.PRIEST_TALKED, STAGE.FINALE_SCENE));
    add(SHOWN, lineOf(V.ENDING, /^Please do join us for the meeting/), toStage(STAGE.OSMAN_LEFT, STAGE.ENDING_SCENE));
    // Scene cues the Scenes unit plays on (the guard scene's Maisa, the head guard waking, the camp scene's turns).
    for (const [variant, match, cue] of SCENE_CUES) add(SHOWN, lineOf(variant, match), (player) => api.emitCustomEvent("bcs:cue", { player, cue }));
    for (const [variant, match, cue] of SCENE_CUES_AFTER) add(AFTER, lineOf(variant, match), (player) => api.emitCustomEvent("bcs:cue", { player, cue }));
    effects = { SHOWN, AFTER };
    return effects;
  }

  /** The head live sends for each speaker (if_setnpchead), where the clicked NPC is not the speaker. */
  const HEAD = Object.freeze({ Jamila: NPC.JAMILA, Zahur: NPC.ZAHUR, Spirit: NPC.MEHHAR, Mehhar: NPC.MEHHAR });
  // A conversation a plugin plays itself has no `playing` page: it is not this quest's (the barcrawl's card box).
  const ours = (event) => event.playing?.page === PAGE;

  function handleLine(request) {
    const { player } = request;
    if (!player || !ours(request)) return;
    const own = typeof request.step?.player === "string";
    const text = String(request.text ?? "");
    const speaker = request.step?.speaker ?? request.definition?.getName?.();
    if (!own) {
      const scripted = headFor(player, speaker, request.step?.text ?? text);
      const head = scripted ?? HEAD[speaker];
      if (head != null) request.speakerId = head;
    }
    const raw = request.step?.text ?? request.step?.npc ?? request.step?.player;
    const anim = common.lineAnim(own ? "player" : speaker, raw ?? text) ?? common.lineAnim(own ? "player" : speaker, text);
    if (Number.isInteger(anim)) request.expression = anim;
    const { SHOWN, AFTER } = table();
    for (const [map, slot] of [[SHOWN, "before"], [AFTER, "after"]]) {
      const runs = map.get(text) ?? (typeof raw === "string" ? map.get(raw) : undefined);
      if (!runs) continue;
      const earlier = request[slot];
      request[slot] = () => { earlier?.(); runs.forEach((run) => run(player)); };
    }
  }
  /** A scene's actors speak with their own heads (t409: bcs_maisa_cutscene 11475; t967: the injured guard 11532). */
  const heads = new WeakMap();
  const headFor = (player, speaker, text) => {
    const map = heads.get(player);
    return typeof map === "function" ? map(speaker, text) : map?.[speaker];
  };
  const setHeads = (player, map) => { if (map) heads.set(player, map); else heads.delete(player); };

  // ---- boxes and actions -----------------------------------------------------------------------
  const giveIfMissing = (player, id) => { if (!common.has(player, id)) common.give(player, id); };
  function start(player) {
    if (stage(player) >= STAGE.STARTED) return;
    common.advance(player, STAGE.STARTED);
    // Ours: the excavation (13843 1: the necropolis citizens and guards shown) is already 1 at the capture's login
    // (t0); the quest's start is the earliest point it can matter.
    common.setField(player, "EXCAVATION", 1);
    player.sendMessage(questStartMessage(player, "Beneath Cursed Sands"));
  }
  const emit = (name, extra = {}) => (player, event) => api.emitCustomEvent(name, { player, npc: event?.npc ?? null, ...extra });
  const BOXES = new Map([
    [STEP.SHOWS_RING, { items: [ITEM.GOLD_RING], run: start }],
    [STEP.SHOWS_RING_AGAIN, { items: [ITEM.GOLD_RING], run: start }],
    [STEP.SLIPS_MESSAGE, { items: [ITEM.MESSAGE, ITEM.GOLD_RING], run: (player) => {
      giveIfMissing(player, ITEM.MESSAGE);
      common.advance(player, STAGE.MESSAGE);
    } }],
    [STEP.SLIPS_AGAIN, { items: [ITEM.MESSAGE, ITEM.GOLD_RING], run: (player) => giveIfMissing(player, ITEM.MESSAGE) }],
    [STEP.COMBAT_WARNING, { statement: true }],
    [STEP.ENTRY_TEXT, { statement: true }],
    // The ruins (Ruins plays these variants).
    [STEP.TINDERBOX, { items: [ITEM.TINDERBOX], run: (player) => {
      common.give(player, ITEM.TINDERBOX);
      common.sound(player, common.SOUND.PICK);
    } }],
    [STEP.TINDERBOX_FULL_BOX, { items: [ITEM.TINDERBOX] }],
    [STEP.FURNACE_REFUELLED, { items: [ITEM.COAL], run: emit("bcs:furnace-refuelled") }],
    [STEP.FURNACE_LIT, { items: [ITEM.TINDERBOX], run: emit("bcs:furnace-lit") }],
    [STEP.NO_BAR_BOX, { items: [ITEM.MOULD] }],
    [STEP.EMBLEM, { items: [ITEM.EMBLEM], run: emit("bcs:emblem-crafted") }],
    [STEP.WELL_FULL_BOX, { items: [ITEM.TABLET] }],
    [STEP.TABLET, { items: [ITEM.TABLET], run: (player) => {
      common.give(player, ITEM.TABLET);
      if (common.field(player, "FOUND_MOULD") < 1) common.setField(player, "FOUND_MOULD", 1);
      common.sound(player, common.SOUND.PICK);
    } }],
    [STEP.DIG_FULL_BOX, { items: [ITEM.CHEST] }],
    [STEP.CHEST, { items: [ITEM.CHEST], run: (player) => {
      common.give(player, ITEM.CHEST);
      if (common.field(player, "FOUND_MOULD") < 3) common.setField(player, "FOUND_MOULD", 3);
    } }],
    [STEP.CHEST_WRONG_BOX, { items: [ITEM.CHEST] }],
    [STEP.MOULD, { items: [ITEM.MOULD], run: (player) => {
      if (!common.replaceInSlot(player, ITEM.CHEST, ITEM.MOULD)) giveIfMissing(player, ITEM.MOULD);
      common.setField(player, "FOUND_MOULD", 4);
      common.sound(player, common.SOUND.UNLOCK);
    } }],
    [STEP.EMBLEM_PLACED, { items: [ITEM.EMBLEM], run: emit("bcs:emblem-placed") }],
    [STEP.CLICK, { statement: true, run: emit("bcs:pillar-solved") }],
    // The tomb.
    [STEP.KEY_FOUND, { items: [ITEM.KEY], run: (player) => {
      giveIfMissing(player, ITEM.KEY);
      common.advance(player, STAGE.KEY);
      common.sound(player, common.SOUND.FIND_KEY);
    } }],
    [STEP.KEY_FULL_BOX, { items: [ITEM.KEY] }],
    [STEP.KEY_USED, { items: [ITEM.KEY], run: (player) => {
      common.take(player, ITEM.KEY); // t3625: its slot empties as the box shows
      common.advance(player, STAGE.UPPER_DOOR);
      common.sound(player, common.SOUND.UNLOCK);
    } }],
    [STEP.SPIRIT, { statement: true, run: (player) => common.sound(player, common.SOUND.SPIRIT) }],
    // t1541-t1545: the box with a fade; stage 26 and Maisa gone from the camp as it lifts.
    [STEP.MAISA_LEAVES, { statement: true, run: emit("bcs:maisa-departs", { to: STAGE.RUINS }) }],
    // Nardah.
    [STEP.MAISA_DEPARTS, { statement: true, run: emit("bcs:maisa-departs", { to: STAGE.MAISA_LEFT }) }],
    [STEP.LILY_GIVEN, { items: [ITEM.LILY], run: (player) => {
      common.take(player, ITEM.LILY);
      common.advance(player, STAGE.LILY_GIVEN);
    } }],
    [STEP.MAISA_TO_NECROPOLIS, { statement: true, run: emit("bcs:maisa-departs", { to: STAGE.MAISA_NECROPOLIS }) }],
    [STEP.CRATE, { items: [ITEM.CRATE], run: (player) => { giveIfMissing(player, ITEM.CRATE); common.advance(player, STAGE.CRATE); } }],
    [STEP.BATCH, { items: [ITEM.CRATE], run: (player) => { giveIfMissing(player, ITEM.CRATE); common.advance(player, STAGE.CRATE); } }],
    [STEP.LOST_CRATE, { items: [ITEM.CRATE], run: (player) => giveIfMissing(player, ITEM.CRATE) }],
    [STEP.CRATE_FULL_BOX, { items: [ITEM.CRATE] }], [STEP.BATCH_FULL_BOX, { items: [ITEM.CRATE] }],
    [STEP.LOST_CRATE_FULL_BOX, { items: [ITEM.CRATE] }],
    [STEP.CRATE_GIVEN, { items: [ITEM.CRATE], run: (player) => {
      common.take(player, ITEM.CRATE);
      common.advance(player, STAGE.CRATE_DELIVERED);
    } }],
    // The ending.
    [STEP.OSMAN_DEPARTS, { statement: true, run: emit("bcs:osman-departs") }],
    // Maisa only shows them (t9358, t9376); both arrive with the completion (t9447, giveRewards). With no room the
    // Wiki's branches hold: the spear waits in her camp's tent, the circlet with the High Priest.
    [STEP.SHOWS_SPEAR, { items: [ITEM.KERIS_PARTISAN], run: (player) => {
      if (rewarded(player, "partisan") || !full(player)) return;
      markRewarded(player, "partisan");
      common.setFlag(player, "OWED_PARTISAN");
    } }],
    [STEP.SHOWS_CIRCLET, { items: [ITEM.CIRCLET], run: (player) => {
      if (rewarded(player, "circlet") || !full(player, rewarded(player, "partisan") ? 1 : 2)) return;
      markRewarded(player, "circlet");
      common.setFlag(player, "OWED_CIRCLET");
    } }],
    [STEP.OWED_CIRCLET, { items: [ITEM.CIRCLET], run: (player) => {
      if (!common.flag(player, "OWED_CIRCLET")) return;
      common.setFlag(player, "OWED_CIRCLET", false);
      common.give(player, ITEM.CIRCLET);
    } }],
    [STEP.OWED_CIRCLET_FULL_BOX, { items: [ITEM.CIRCLET] }],
    [STEP.TENT_SPEAR, { items: [ITEM.KERIS_PARTISAN], run: (player) => {
      if (!common.flag(player, "OWED_PARTISAN")) return;
      common.setFlag(player, "OWED_PARTISAN", false);
      common.give(player, ITEM.KERIS_PARTISAN);
    } }],
    [STEP.TENT_FULL_BOX, { items: [ITEM.KERIS_PARTISAN] }],
  ]);
  // The urn and plaque boxes carry the emblem; Tomb fills in their words.
  for (let count = 1; count <= 4; count++) {
    BOXES.set(STEP.PLAQUE_TAKE[count], { emblems: true, run: emit("bcs:plaque-taken") });
    BOXES.set(STEP.PLAQUE_FULL_BOX[count], { emblems: true });
  }
  for (const id of [...Object.values(STEP.PUT), ...Object.values(STEP.SWAP), STEP.PUT_USED, STEP.SWAP_USED, STEP.REMOVE, STEP.REMOVE_FULL_BOX, STEP.URN_EMPTY_BOX]) {
    // Tomb applies the urn's change and fills the box's words and emblem as it shows (bcs:urn-box).
    BOXES.set(id, { urn: true, run: (player) => api.emitCustomEvent("bcs:urn-box", { player, stepId: id }) });
  }
  BOXES.set(STEP.URNS_WRONG_BOX, { statement: true, run: emit("bcs:urn-lever", { solved: false }) });
  BOXES.set(STEP.URNS_CLICK, { statement: true, run: emit("bcs:urn-lever", { solved: true }) });
  BOXES.set(STEP.ROTATION_WRONG_BOX, { statement: true });
  BOXES.set(STEP.LEVER_FIRST, { statement: true }); BOXES.set(STEP.LEVER_SECOND, { statement: true });
  BOXES.set(STEP.LILY, { items: [ITEM.LILY], run: emit("bcs:lily-picked") });
  BOXES.set(STEP.LILY_FULL_BOX, { statement: true }); BOXES.set(STEP.LILY_GONE_BOX, { statement: true });
  BOXES.set(STEP.ROGER_STARES, { statement: true, run: (player) => common.advance(player, STAGE.ROGER) });
  BOXES.set(STEP.NO_MEAT, { statement: true });
  BOXES.set(STEP.FED_BEEF, { statement: true, run: emit("bcs:roger-fed", { meat: ITEM.RAW_BEEF }) });
  BOXES.set(STEP.FED_MEAT, { statement: true, run: emit("bcs:roger-fed", { meat: ITEM.COOKED_MEAT }) });
  for (const id of [STEP.RUINS_ENTRY_TEXT, STEP.PILLAR_TEXT, STEP.DOOR_LOCKED, STEP.NO_KEY_BOX, STEP.URN_EMPTY_BOX]) {
    if (!BOXES.has(id)) BOXES.set(id, { statement: true });
  }

  /** The once-only rewards of the ending (the box repeats on a replayed scene). */
  const REWARDED_ATTRIBUTE = "quest.beneath_cursed_sands.rewarded";
  api.persistAttribute(REWARDED_ATTRIBUTE, null);
  const rewarded = (player, key) => (player.getAttribute(REWARDED_ATTRIBUTE) ?? []).includes(key);
  const markRewarded = (player, key) => player.setAttribute(REWARDED_ATTRIBUTE, [...(player.getAttribute(REWARDED_ATTRIBUTE) ?? []), key]);

  /** Prose actions a scene plays on (Scenes subscribes to `bcs:action`). */
  const SCENE_ACTIONS = new Set([
    STEP.ARRIVAL, STEP.ARRIVAL_END, STEP.ENTRY_SCENE, STEP.CITIZEN_SCENE, STEP.GUARD_SCENE, STEP.GUARD_SCENE_START,
    STEP.MAISA_KILLS, STEP.FIGHT, STEP.FINALE_SCENE, STEP.PAN_ENTRY, STEP.CITIZENS_APPROACH, STEP.PAN_CAMP,
    STEP.OSMAN_VISIBLE, STEP.MAISA_WALKS, STEP.GROUND_SHAKES, STEP.AKH_FIGHT, STEP.ENDING_SCENE, STEP.PAN_BRIDGE,
    STEP.COMPLETE, STEP.KEY_SCENE, STEP.FURNACE_REFUEL_NEXT, STEP.FURNACE_LIGHT_NEXT, STEP.ROGER_MEAT_NEXT, STEP.SMELTING,
  ]);
  /** Steps that end the conversation for a scene to carry on. */
  const ENDS = new Set([
    STEP.ARRIVAL, STEP.ARRIVAL_END, STEP.ENTRY_SCENE, STEP.CITIZEN_SCENE, STEP.GUARD_SCENE, STEP.MAISA_KILLS, STEP.FIGHT,
    STEP.FINALE_SCENE, STEP.PAN_ENTRY, STEP.CITIZENS_APPROACH, STEP.PAN_CAMP, STEP.OSMAN_VISIBLE, STEP.MAISA_WALKS,
    STEP.GROUND_SHAKES, STEP.AKH_FIGHT, STEP.ENDING_SCENE, STEP.PAN_BRIDGE, STEP.COMPLETE, STEP.KEY_SCENE,
    STEP.FURNACE_REFUEL_NEXT, STEP.FURNACE_LIGHT_NEXT, STEP.ROGER_MEAT_NEXT, STEP.SMELTING,
  ]);

  function handleAction(event) {
    const { player } = event;
    if (!player || !ours(event)) return;
    const id = event.stepId;
    if (event.kind === "message") {
      // Every message step of this page is a box on live (mesbox or objectbox), none a chat line.
      const box = BOXES.get(id) ?? { statement: true };
      box.run?.(player, event);
      const fill = context.get(player)?.fill;
      if (fill) event.text = textOf(id, fill);
      const items = box.items ?? (box.emblems ? context.get(player)?.emblemItems : box.urn ? context.get(player)?.urnItems : null);
      event.box = items?.length ? { items } : { statement: true };
      return;
    }
    const segment = typeof id === "string" && id.startsWith("bcs:");
    if (!segment && !SCENE_ACTIONS.has(id)) return;
    event.handled = true;
    if (segment || ENDS.has(id)) event.end = true;
    const npc = event.npc ?? null;
    queueMicrotask(() => api.emitCustomEvent("bcs:action", { player, stepId: id, npc }));
  }

  // ---- menus -------------------------------------------------------------------------------------
  /**
   * The urn menus list only the emblems held (t2615: three "Put" options, then "Do nothing."; t2631: one). The
   * full urn's swaps leave out the emblem it holds (dump) and any not held (ours, from the empty urn's rule).
   */
  const MEHHAR_WAR = "Tell me more about the war you mentioned.";
  function handleMenu(notice) {
    const { player } = notice;
    if (!player) return;
    const options = Array.isArray(notice.options) ? notice.options : [];
    // Mehhar's "other options" are his menu without the one just asked (capture t3458-t3535), not the full menu again.
    if (notice.via === "other" && notice.chosen && options.some((option) => option?.text === MEHHAR_WAR)) {
      notice.options = options.filter((option) => option?.text !== notice.chosen);
      return;
    }
    // The menu notice names no page: ours are the urn menus (their option ids) and prompts with our placeholders.
    const urnMenu = options.some((option) => STEP.PUT_OPTION[option.id] || STEP.SWAP_OPTION[option.id]);
    if (!urnMenu && !(context.get(player)?.fill && /\[(location|type|number)\]/.test(String(notice.prompt)))) return;
    const urn = context.get(player)?.urn;
    const held = (type) => common.has(player, common.EMBLEMS[type].item) && type !== urn?.type;
    const kept = options.filter((option) => {
      const put = STEP.PUT_OPTION[option.id] ?? STEP.SWAP_OPTION[option.id];
      if (put) return held(put);
      const match = /^(?:Put|Swap it for) the (\w+) emblem/.exec(String(option.text));
      if (!match) return true;
      const type = common.EMBLEMS.findIndex((entry) => entry?.name === match[1]);
      return type > 0 ? held(type) : true;
    });
    if (kept.length !== options.length) notice.options = kept;
    const fill = context.get(player)?.fill;
    if (fill && typeof notice.prompt === "string") notice.prompt = fillIn(notice.prompt, fill);
  }

  /** The urn options' picks: which emblem goes in (Tomb applies it). */
  function handleChoice(choice) {
    const { player } = choice;
    if (!player || choice.playing?.page !== PAGE) return;
    const put = STEP.PUT_OPTION[choice.stepId] ?? STEP.SWAP_OPTION[choice.stepId]
      ?? (/^(?:Put|Swap it for) the (\w+) emblem/.exec(String(choice.option)) ?? [])[1];
    if (put == null) return;
    const type = typeof put === "number" ? put : common.EMBLEMS.findIndex((entry) => entry?.name === put);
    const ctx = context.get(player);
    if (ctx) ctx.chosen = type;
  }

  // ---- clicks -------------------------------------------------------------------------------------
  /** Talk-to on a necropolis citizen or guard: bcs_investigated_citizens as the first one talks (t505). */
  /** The clicked option's name, as the shown definition has it. */
  function optionOf(event) {
    const definition = event.definition ?? api.core.NpcDefinition.forId(event.npcId);
    return String(definition?.getActions?.()?.[event.clickType - 1] ?? "").toLowerCase();
  }
  function npcInteraction(event) {
    const { player, npc } = event;
    if (!player || !npc || optionOf(event) !== "talk-to") return;
    const group = groupOf(npc);
    const s = stage(player);
    if ((group === "CITIZEN" || group === "GUARD") && s >= STAGE.NECROPOLIS && s <= STAGE.GUARD_SCENE) {
      context.set(player, { talkedBefore: common.flag(player, "INVESTIGATED_CITIZENS") });
      common.setFlag(player, "INVESTIGATED_CITIZENS");
    }
    // Wiki (Beneath Cursed Sands, Rewards): Osman at the camp restarts the Akh fight after leaving it.
    if (group === "OSMAN_CAMP" && s === STAGE.AKH_FIGHT) {
      event.handled = true;
      api.emitCustomEvent("bcs:restart-akh", { player, npc });
    }
    // Ours: the necropolis scene cut off (a logout) at 12 leaves the player at its exit, where the cache shows only
    // this Maisa (3886 at 12; the camp's 3885 is hidden): she plays it again.
    if (group === "MAISA_OUTER" && s === STAGE.NECROPOLIS_SCENE) {
      event.handled = true;
      api.emitCustomEvent("bcs:restart-arrival", { player, npc });
      return;
    }
    // Ours: likewise the aftermath at 20 (the guard down, the talk with him cut off).
    if (group === "MAISA_OUTER" && s === STAGE.GUARD_DEFEATED) {
      event.handled = true;
      api.emitCustomEvent("bcs:restart-aftermath", { player, npc });
      return;
    }
    // Ours: the camp scene cut off (a logout) starts again from Maisa at the necropolis.
    if (group === "MAISA_OUTER" && s === STAGE.CAMP_SCENE) {
      event.handled = true;
      api.emitCustomEvent("bcs:restart-camp", { player, npc });
      return;
    }
    // The dialogue index (generated) has no row for some shown ids (Mehhar unnamed 11478, Osman 11486/11488, Roger
    // 11513): NpcDialogues never asks this page for them, so their quest talk starts here.
    const shown = npc.getContentId?.(player) ?? event.npcId;
    if (!indexed(shown)) {
      const chosen = conversationFor(player, npc, shown);
      if (chosen) {
        event.handled = true;
        play(player, chosen.variant, { npc, npcId: shown, page: chosen.page, speaker: chosen.speaker });
      }
    }
  }
  let index = null;
  function indexed(id) {
    if (!index) {
      try { index = require("../../../data/definitions/npc-dialogue-index.json"); } catch { index = {}; }
    }
    return (index[id] ?? []).some((entry) => entry?.page === `Transcript:${PAGE}`);
  }

  /** Plays one of the quest's variants for a loc or an NPC, with the context its conditions read. */
  function play(player, variant, { npcId = NPC.MAISA_CAMP, npc = null, select, page = PAGE, speaker = null, ...ctx } = {}) {
    context.set(player, ctx);
    return startTranscript(api, player, speaker ?? npc?.getContentId?.(player) ?? npcId, page, variant, select, npc) !== false;
  }

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onBeforeNpcInteraction(npcInteraction);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-dialogue:line", selimLine);
  api.onCustomEvent("npc-dialogue:menu", selimMenu);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:menu", handleMenu);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  // t125: the quest starts on the start prompt's Yes. (its hook), before the player's first line.
  api.onCustomEvent("npc-dialogue:hook", ({ player, hook }) => {
    if (player && hook === "quest:beneath-cursed-sands:start") start(player);
  });

  /** t9447: the spear and the circlet not already owed, once; no room now leaves them owed as the Wiki's branches do. */
  function giveRewards(player) {
    for (const [key, item, flag] of [["partisan", ITEM.KERIS_PARTISAN, "OWED_PARTISAN"], ["circlet", ITEM.CIRCLET, "OWED_CIRCLET"]]) {
      if (rewarded(player, key)) continue;
      markRewarded(player, key);
      if (common.freeSlots(player) > 0) common.give(player, item);
      else common.setFlag(player, flag);
    }
  }

  return {
    V, STEP, IDS, groupOf, conversationFor, answer, play, start, steps, after, before, textOf, lineOf, setHeads, context,
    meatHeld, MEATS, giveRewards,
  };
}

const CHEST_CODE = 1118513; // Wiki: Akhem by alphabet position (A1 K11 H8 E5 M13); capture t1790
const ROTATION_SOLVED = 15; // t1885-t1886: confirmed at 15, "You hear a click from the nearby entry."

/**
 * Lines a scene moves on (`bcs:cue`): shown as the line appears, `after` as it is continued.
 * [variant, the line's words, cue name]
 */
const SCENE_CUES = [
  [V.AFTERMATH, /^Urgh\.\.\./, "guard-wakes"], // t967: the guard becomes injured with seq 9434
  [V.CAMP_AGAIN, /^Stop!/, "camp-stop"],
];
const SCENE_CUES_AFTER = [
  [V.AFTERMATH, /^Will do\./, "aftermath-done"], // t1015
  [V.MAISA_START, /^Hmm\.\.\./, "arrival-done"], // t429
  [V.GUARD_SCENE, /^You know too much\.\.\. you must be removed\.\.\./, "maisa-strikes"],
  [V.GUARD_SCENE, /^Die\.\.\./, "guard-fight"], // t582
  [V.CHAMPION, /^Fine\. We'll do it your way\./, "champion-fight"], // t3648
  [V.OSMAN, /^That's what I thought\. Thanks, Osman\./, "osman-done"],
  [V.MAISA_FLED, /^Come on\. We'd better get back down there\./, "guard-restart"], // ours: the fight again
];

module.exports = { register, V, STEP, CHEST_CODE, ROTATION_SOLVED };
