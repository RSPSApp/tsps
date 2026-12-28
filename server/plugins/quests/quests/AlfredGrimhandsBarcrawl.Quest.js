/**
 * Alfred Grimhand's Barcrawl (members miniquest).
 *
 * Live: Bandit-HaxUnit's rsprox capture AlfredGrimhandsBarcrawl (rev 243), the whole crawl from the guard to the
 * course (docs/quests/alfred-grimhands-barcrawl/README.md): every bar's lines, expressions, drink ticks and signing
 * tick, the card's scroll, varp 77's bits and the hand-in. Words not recorded: OSRS Wiki "Transcript:Alfred
 * Grimhand's Barcrawl" and the bar transcripts (208 coins in total). Cache: varp 77 barcrawl (VARP_BARCRAWL), varbit
 * 13714 barcrawl_progress (quest status), varbit 5668 auto_smash_vials, NPC transforms 5227 -> 7285 (every value but
 * 2) / 7724 (2) and item 455.
 *
 * The guard, the ten drinks and the card are played here because the imported
 * transcripts have no executable hand-out for the card and several bar pages
 * omit the Barcrawl option. A bar offers its drink only while the player carries
 * the card and has not yet been signed there (the Wiki's Flying Horse transcript;
 * Lost City at every bar), or after the crawl, which the drink then starts over
 * (Wiki: Barcrawl card). The bartender's usual menu gets the Barcrawl option,
 * worded and placed as the Wiki's Barcrawl transcript has it; Blurberry goes
 * straight to it and the Rising Sun's barmaids open with that transcript's menu
 * (Recipe for Disaster's Golden Nectar menu, when that talk applies, gets the
 * option instead). Using the card on the bartender starts it too (the Wiki's
 * Flying Horse transcript; Lost City at the other bars). Per-bar signatures are a
 * persisted attribute; varp 77 and varbit 13714 are the native client/quest
 * surfaces and are re-sent on login.
 *
 * Stages: 0 unstarted, 1 card held, 2 handed in (cache DB row 4 endstate 2).
 *
 * The drinks: once the price line is continued the box closes, the coins go, and the drink plays out tick by tick
 * (each bar's `drinking`), signing the card on its way. Stat drops: the Wiki's "Temporary skill drain" table (5 plus
 * 5% of the current level, Fire Brandy 5 plus 10%) and the Barcrawl page's effects column (also Supergrog's Prayer).
 * Hitpoints: the Wiki (Heart Stopper 25%, Fire Toad Blast 5% of the current level); for Gutrot and the Hand of Death,
 * 3% fits OSRS guide footage (78 to 76 and 77 to 75 Hitpoints). A share that rounds to 0 is a blue hit of 0
 * (osrs-docs: Hit mask; 2018 guide footage). The ticks and which lines are filterable were measured in guide footage
 * from 2018, 2021 and 2024 (docs/barcrawl-drinks.md); a filterable line is sent as chat type 105, the only type the
 * client's Game: Filtered hides ([proc,filtertest]). The Hand of Death's sway swings the screen left and right (Wiki
 * transcript; RSProx's CamShake message, type 0) and is sent whatever the atmospheric camera shake setting, as the
 * cache's atmospheric group leaves it out (an inference).
 *
 * The drink runs under a held full stall that ends with its last step (Wiki: Animation stall), see playDrink. Run
 * energy waits (Wiki: Energy, an inference); poison, venom and disease halt at 0 (osrs-docs: Timers); Prayer drain,
 * restores, boost decay and special energy go on (osrs-docs: Timers, soft timers; Wiki: Special attacks, an
 * inference).
 *
 * Not from OSRS (server/AGENTS.md rule 10) and Ours: docs/barcrawl-drinks.md; the comments below name Lost City or
 * Ours where they apply.
 */
const CameraShake = require("../../interface/CameraShake.plugin");
module.exports = function registerAlfredGrimhandsBarcrawlQuest(api) {
  const {
    ItemIdentifiers,
    DialogueChainBuilder,
    Skill,
    HitDamage,
    HitMask,
    TaskManager,
    CountdownTask,
  } = api.core;
  const { lowerSkillByCurrent } = require("../../items/ConsumableEffects");
  const { registerQuest, questNamed } = require("../QuestRuntime");
  const { startDialogue } = require("../../npcs/NpcDialogues.plugin.js");
  const { CONTACT_SELECTED, CONTACTS, answerContact } = require("../../interface/npccontact/Contacts.NpcContact");

  const CARD = ItemIdentifiers.BARCRAWL_CARD;
  const COINS = ItemIdentifiers.COINS;
  /**
   * varp 77 barcrawl, as live sends it (rsprox capture AlfredGrimhandsBarcrawl, rev 243): 0 before the crawl, then bit 0
   * (started), one bit per signed bar from bit 3 in the card's (alphabetical) order, and bit 2 once the card is read
   * with all ten signed; 2 when the card is handed in. The guard's multinpc (5227) is 7285 for every value but 2.
   * Completing Scorpion Catcher sends it back to 0 (rsprox 3f36c1561aa94790844c8031213e9995 tick 1352 and
   * 5fbe0e5802594c26bc370ccee2875537 tick 1278); the crawl itself stays done (varbit 13714 is not touched).
   */
  const VARP_BARCRAWL = 77;
  const SCORPION_CATCHER = "scorpion_catcher";
  const VARP_STARTED = 1;
  const VARP_TOO_DRUNK = 1 << 2;
  const VARP_FIRST_BAR = 3;
  /** The head live sends for every guard line, before and after the crawl (barbguard1_postcrawl). */
  const GUARD_HEAD = 7724;
  const VARBIT_PROGRESS = 13714; // barcrawl_progress, 0 unstarted / 1 during / 2 complete
  const VARBIT_AUTO_SMASH = 5668; // auto_smash_vials
  const BARS_ATTRIBUTE = "alfred-grimhands-barcrawl:bars";
  /** The journal's struck-through opening (the capture, tick 285). */
  const JOURNAL_STORY = [
    "The guard at the Barbarian Outpost said I could enter the",
    "outpost if I proved myself to be a barbarian by completing",
    "the Alfred Grimhand Barcrawl, which was first completed by",
    "Alfred Grimhand.",
    "He gave me a barcrawl card to track my progress.",
  ];
  const TOO_DRUNK_ATTRIBUTE = "alfred-grimhands-barcrawl:too-drunk";
  const AUTO_SMASH_ATTRIBUTE = "alfred-grimhands-barcrawl:auto-smash";
  /** All Settings > Gameplay: "Automatically smash empty vials", locked until the crawl is done. */
  const AUTO_SMASH_SETTING = 380;
  const AUTO_SMASH_LOCKED = "You must have completed the Alfred Grimhand's Barcrawl miniquest to access this setting.";
  const BARBARIAN_GATE_IDS = new Set([2115, 2116]); // barbariangatel/r, 2545,3569-3570

  const ACTION_START = "barcrawl:start";
  const ACTION_RESTART = "barcrawl:restart";
  const ACTION_DRINK = "barcrawl:drink";
  const ACTION_COMPLETE = "barcrawl:complete";
  const ACTION_AUTO_SMASH_ON = "barcrawl:auto-smash-on";
  const ACTION_AUTO_SMASH_OFF = "barcrawl:auto-smash-off";
  const DRINK_PREFIX = `${ACTION_DRINK}:`;
  const ACTION_ALES = "barcrawl:ales";
  const ACTION_DWARVES = "barcrawl:dwarves";
  const ALES_OPTION = "What ales are you serving?";
  const DWARVES_OPTION = "What can you tell me about dwarves and ale?";
  const BLURBERRY_BARMAN = 6532;
  /** Chathead animations, by the capture's if_setanim. */
  const EXPRESSION = {
    quiz1: 554, quiz2: 555, hap1: 567, hap2: 568, hap3: 569, con1: 575, neu1: 588, neu2: 589, neu3: 590,
    shifty1: 592, shifty2: 593, shifty3: 594, laugh1: 605, sad1: 610, sad2: 611, ang1: 614,
  };
  /** The card's Read: messagescroll (220) lines 1-15, the bar lines from line 4 (rsprox capture ticks 98-1225). */
  const SCROLL = "messagescroll";
  const SCROLL_TITLE = "<col=ffffff>The Official Alfred Grimhand Barcrawl!";
  const SCRIPT_MAINMODAL_OPEN = 2524;
  const BUSY_VARBIT = 12393;
  const TOO_DRUNK = "You are too drunk to be able to read the barcrawl card.";
  /** Wiki: a drained stat drops by 5 plus a share of its current level. */
  const DRAIN_FLAT = 5;
  const DRAIN_SHARE = 0.05;
  /**
   * The Hand of Death's sway: axis 0, random 0, amplitude 15, rate 2 (rsprox capture tick 495, Lost City's too); a
   * camera reset ends it.
   */
  const SHAKE = [0, 0, 15, 2];
  /**
   * What stays open while the drink plays. osrs-docs (Delays): interface clicks reach their scripts during a delay,
   * the music player works and unequipping is ignored. The rest is Lost City's: its delay drops every click on the
   * inventory and worn items (an engine check) and every button whose script needs the player (p_finduid: prayers,
   * spells, emotes, combat options). Its settings, music, quest list and Skills tab buttons do not check it, nor do
   * its friends, ignore, chat and report-abuse messages or its tab buttons, so OSRS's interfaces for those stay open,
   * with the chatbox. Its special attack bar turns the special on or off (SPECIAL_BARS). Ours: OSRS's buttons that
   * Lost City does not have are held, except the clan chat, the chat channel setup, the world map and its orb, and
   * the quick-prayer setup; the quick-prayer orb is held as the prayers are, and the special attack orb works as the
   * bar.
   */
  const OPEN_INTERFACES = [
    "settings_side", "settings", "music", "questlist", "side_journal", "questjournal", "stats", "skill_guide",
    "skill_guide_v2", "friends", "ignore", "chatchannel_current", "chatchannel_setup", "clans_sidepanel",
    "clans_guest_sidepanel", "chatbox", "reportabuse", "worldmap", "quickprayer", "toplevel", "toplevel_osrs_stretch",
    "toplevel_pre_eoc", "toplevel_osm",
  ];
  const OPEN_COMPONENTS = ["orbs:worldmap", "orbs_nomap:worldmap", "orbs_osm:worldmap"];
  const COMBAT_OPTIONS = 593;
  const PRAYER_ORBS = ["orbs:prayerbutton", "orbs_osm:prayerbutton"];
  const SPECIAL_ORBS = ["orbs:specbutton", "orbs_nomap:specbutton", "orbs_osm:specbutton", "orbs_osm_nomap:specbutton"];
  /**
   * The weapon's special attack bars on the combat options, which turn the special on or off during the drink as
   * Lost City's do (67, the offhand's, only acts on the press).
   */
  const SPECIAL_BARS = new Set([41, 57]);
  /** The settings the client changes itself before it tells the server: attack style, auto retaliate (Lost City). */
  const HELD_VARPS = [43, 172];
  const SPECIAL_VARP = 301;
  const RUN_VARP = 173;

  /**
   * Each bar's drink after the price line, by tick from the box closing: `text` a game message (`filtered`: one the
   * chat's Game: Filtered hides, rsprox's type=spam), `sign` the card's signature, `drain` the stat drops, `damage` the
   * hit, `overhead` the player's shout, `player` the player's chatbox line, `shake` the sway on (`true`) or the camera
   * reset that ends it (`false`). `signed(name)` words the line from the NPC's name. `option` is the bartender's menu
   * option and `menu` the usual conversation's menu it joins (`in`: one of its options; `before`: the option it
   * precedes, else it goes last); Blurberry has none and the Rising Sun's barmaids get their own. `card` and `where`
   * are the card's line for the bar, `say` the expression of the player's "I'm doing..." line, `offer` the bartender's
   * lines with their expressions. Ticks, lines, types, expressions and signing ticks: rsprox capture
   * AlfredGrimhandsBarcrawl (rev 243), every bar; Rising Sun with Emily.
   */
  const BARS = [
    {
      key: "blue-moon", journal: { todo: "I must visit the <col=800000>Blue Moon Inn</col>.", done: "I drank Uncle Humphrey's Gutrot at the Blue Moon Inn." },
      bit: 1 << 0, name: "Blue Moon Inn", npcs: [1312],
      card: "Blue Moon Inn", where: "Varrock",
      drink: "Uncle Humphrey's Gutrot", cost: 50,
      option: "I'm doing Alfred Grimhand's Barcrawl.", say: EXPRESSION.hap1,
      menu: { in: "A glass of your finest ale please." },
      effects: { drains: [Skill.ATTACK, Skill.DEFENCE, Skill.STRENGTH, Skill.SMITHING], damage: 0.03 },
      offer: [
        { npc: "Oh no not another of you guys. These barbarian barcrawls cause too much damage to my bar.", expression: EXPRESSION.sad2 },
        { npc: "You're going to have to pay 50 gold for the Uncle Humphrey's Gutrot.", expression: EXPRESSION.neu2 },
      ],
      decline: "I don't have 50 coins.", declineExpression: EXPRESSION.sad1,
      drinking: [
        { tick: 0, text: "You buy some Uncle Humphrey's Gutrot." },
        { tick: 3, text: "You drink the Uncle Humphrey's Gutrot." },
        { tick: 6, text: "Your insides feel terrible.", drain: true },
        { tick: 9, text: "The bartender signs your card.", sign: true },
        { tick: 12, damage: true, overhead: "Blearrgh!" },
      ],
    },
    {
      key: "blurberry", journal: { todo: "I must visit <col=800000>Blurberry's Bar</col>.", done: "I drank a Fire Toad Blast at Blurberry's Bar." },
      bit: 1 << 1, name: "Blurberry Bar", npcs: [6531],
      card: "Blurberry's Bar", where: "Gnome Stronghold",
      drink: "Fire Toad Blast", cost: 10, say: EXPRESSION.neu1,
      effects: { damage: 0.05 },
      offer: [
        { npc: "Ah, you've come to the best stop on your list! I'll give you my famous Fire Toad Blast! It'll cost you 10 coins.", expression: EXPRESSION.neu3 },
      ],
      decline: "I don't have 10 coins right now.",
      drinking: [
        { tick: 0, text: "You buy a Fire Toad Blast.", filtered: true },
        { tick: 3, text: "Your mouth and throat burn as you gulp it down.", filtered: true },
        { tick: 6, text: "Blurberry signs your card.", sign: true },
        // The hit lands with the line and closes it on the same tick (rsprox capture tick 1223).
        { tick: 9, player: "Danks bery mush...", damage: true },
      ],
    },
    {
      key: "dead-mans-chest", journal: { todo: "I must visit the <col=800000>Dead Man's Chest</col>.", done: "I drank the old Supergrog at the Dead Man's Chest." },
      bit: 1 << 2, name: "Dead Man's Chest", npcs: [1314],
      card: "Dead Man's Chest", where: "Brimhaven",
      drink: "Supergrog", cost: 15,
      option: "I'm doing Alfred Grimhand's Barcrawl.", say: EXPRESSION.hap1,
      menu: { in: "Nothing, thank you." },
      effects: { drains: [Skill.ATTACK, Skill.DEFENCE, Skill.COOKING, Skill.HERBLORE, Skill.PRAYER] },
      offer: [
        { npc: "Haha time to be breaking out the old Supergrog. That'll be 15 coins please.", expression: EXPRESSION.hap2 },
      ],
      decline: "Sorry I don't have 15 coins.",
      drinking: [
        { tick: 0, text: "The bartender serves you a glass of strange thick dark liquid." },
        { tick: 3, text: "You wince and drink it.", filtered: true },
        { tick: 7, text: "You stagger backwards.", filtered: true, drain: true },
        { tick: 10, text: "You think you see 2 bartenders signing 2 barcrawl cards.", sign: true },
      ],
    },
    {
      key: "dragon-inn", journal: { todo: "I must visit the <col=800000>Dragon Inn</col>.", done: "I drank the Fire Brandy at the Dragon Inn." },
      bit: 1 << 3, name: "Dragon Inn", npcs: [1320],
      card: "Dragon Inn", where: "Yanille",
      drink: "Fire Brandy", cost: 12,
      option: "I'm doing Alfred Grimhand's Barcrawl.", say: EXPRESSION.hap1,
      menu: { in: "I'll give it a miss I think.", before: "One cheap beer please!" },
      effects: { drains: [Skill.ATTACK, Skill.DEFENCE], share: 0.1 },
      offer: [
        { npc: "I suppose you'll be wanting some Fire Brandy. That'll cost you 12 coins.", expression: EXPRESSION.hap2 },
      ],
      decline: "Sorry I don't have 12 coins.",
      drinking: [
        { tick: 0, text: "The bartender hands you a small glass and sets light to the contents." },
        { tick: 3, text: "You blow out the flame and drink it.", filtered: true },
        { tick: 7, text: "Your vision blurs and you stagger slightly.", filtered: true, drain: true },
        { tick: 10, text: "You can just about make out the bartender signing your barcrawl card.", sign: true },
      ],
    },
    {
      key: "flying-horse", journal: { todo: "I must visit the <col=800000>Flying Horse Inn</col>.", done: "I drank the Heart Stopper at the Flying Horse Inn." },
      bit: 1 << 4, name: "Flying Horse Inn", npcs: [1319],
      card: "Flying Horse Inn", where: "Ardougne",
      drink: "Heart Stopper", cost: 8,
      option: "I'm doing Alfred Grimhand's Barcrawl.", say: EXPRESSION.hap1,
      menu: { in: "I'll have a beer then." },
      effects: { damage: 0.25 },
      offer: [
        { npc: "Fancy a bit of Heart Stopper then do you? It'll only be 8 coins.", expression: EXPRESSION.hap2 },
      ],
      decline: "Sorry, I don't have 8 coins.",
      drinking: [
        { tick: 0, text: "The bartender hands you a shot of Heart Stopper." },
        { tick: 3, text: "You grimace and drink it.", filtered: true },
        { tick: 7, text: "You clutch your chest.", filtered: true },
        { tick: 10, text: "Through your tears you see the bartender..." },
        { tick: 10, text: "signing your barcrawl card", sign: true, damage: true },
      ],
    },
    {
      key: "foresters-arms", journal: { todo: "I must visit the <col=800000>Forester's Arms</col>.", done: "I drank the Liverbane Ale at the Forester's Arms." },
      bit: 1 << 5, name: "Forester's Arms", npcs: [1318],
      card: "Forester's Arms", where: "Seers' Village",
      drink: "Liverbane Ale", cost: 18,
      option: "I'm doing Alfred Grimhand's Barcrawl.", say: EXPRESSION.hap1,
      menu: { in: "What do you have?", before: "I don't really want anything thanks." },
      effects: { drains: [Skill.ATTACK, Skill.DEFENCE, Skill.FIREMAKING, Skill.FLETCHING, Skill.WOODCUTTING] },
      offer: [
        { npc: "Oh you're a barbarian then. Now which of these barrels contained the Liverbane Ale? That'll be 18 coins please.", expression: EXPRESSION.neu2 },
      ],
      decline: "Sorry, I don't have 18 coins.",
      drinking: [
        { tick: 0, text: "The bartender gives you a glass of Liverbane Ale." },
        { tick: 3, text: "You gulp it down.", filtered: true },
        { tick: 7, text: "The room seems to be swaying.", drain: true },
        { tick: 10, text: "The bartender scrawls his signature on your card.", sign: true },
      ],
    },
    {
      key: "jolly-boar", journal: { todo: "I must visit the <col=800000>Jolly Boar Inn</col>.", done: "I drank the Olde Suspiciouse at the Jolly Boar Inn." },
      bit: 1 << 6, name: "Jolly Boar Inn", npcs: [1310],
      card: "Jolly Boar Inn", where: "north-east of Varrock",
      drink: "Olde Suspiciouse", cost: 10,
      option: "I'm doing Alfred Grimhands Barcrawl.", say: EXPRESSION.neu1,
      menu: { in: "I'll have a beer please." },
      effects: { drains: [Skill.ATTACK, Skill.DEFENCE, Skill.CRAFTING, Skill.MINING, Skill.MAGIC] },
      offer: [
        { npc: "Ah, there seems to be a fair few doing that one these days. My supply of Olde Suspiciouse is starting to run low, it'll cost you 10 coins.", expression: EXPRESSION.neu3 },
      ],
      decline: "I don't have 10 coins right now.",
      drinking: [
        { tick: 0, text: "You buy a pint of Olde Suspiciouse.", filtered: true },
        { tick: 3, text: "You gulp it down.", filtered: true },
        { tick: 6, text: "Your head is spinning.", filtered: true, drain: true },
        { tick: 9, text: "The bartender signs your card.", sign: true },
        { tick: 12, player: "Thanksh very mush..." },
      ],
    },
    {
      key: "karamja", journal: { todo: "I must visit the <col=800000>Karamja Spirits Bar</col>.", done: "I drank the Ape Bite Liqueur at the Karamja Spirits Bar." },
      bit: 1 << 7, name: "Karamja Spirits Bar", npcs: [13655],
      card: "Karamja Spirits Bar", where: "Musa Point",
      drink: "Ape Bite Liqueur", cost: 7,
      option: "I'm doing Alfred Grimhand's barcrawl.", say: EXPRESSION.neu1,
      menu: { in: "Yes please." },
      offer: [
        { npc: "Ah, you'll be wanting some Ape Bite Liqueur then. It's got a lovely banana taste, and it'll only cost you 7 coins.", expression: EXPRESSION.neu3 },
      ],
      decline: "I don't have 7 coins right now.",
      drinking: [
        { tick: 0, text: "You buy some Ape Bite Liqueur.", filtered: true },
        { tick: 3, text: "You swirl it around and swallow it.", filtered: true },
        { tick: 6, text: "Zembo signs your card.", sign: true },
        { tick: 9, player: "Mmmmm, dat was luverly..." },
      ],
    },
    {
      key: "rising-sun", journal: { todo: "I must visit the <col=800000>Rising Sun Inn</col>.", done: "I drank the Hand of Death cocktail at the Rising Sun Inn." },
      bit: 1 << 8, name: "Rising Sun", npcs: [1317, 10668, 1315, 1316],
      card: "Rising Sun Inn", where: "Falador",
      drink: "Hand of Death Cocktail", cost: 70,
      option: "I'm doing Alfred Grimhand's barcrawl.", say: EXPRESSION.hap1,
      ownMenu: true,
      menu: { in: DWARVES_OPTION, before: DWARVES_OPTION },
      effects: { drains: [Skill.ATTACK, Skill.DEFENCE, Skill.FISHING, Skill.RANGED], damage: 0.03 },
      offer: [
        { npc: "Heehee, this'll be fun!", expression: EXPRESSION.laugh1 },
        { npc: "You'll be after our Hand of Death cocktail, then. Lots of expensive parts to the cocktail, though, so it will cost you 70 coins.", expression: EXPRESSION.shifty3 },
      ],
      decline: "I don't have that much money on me.",
      drinking: [
        { tick: 0, text: "You buy a Hand of Death cocktail.", filtered: true },
        { tick: 3, text: "You drink the cocktail.", filtered: true, drain: true },
        { tick: 6, text: "You stumble around the room.", filtered: true, shake: true },
        { tick: 10, signed: (name) => `${name} giggles and signs your card.`, sign: true, shake: false, damage: true },
      ],
    },
    {
      key: "rusty-anchor", journal: { todo: "I must visit the <col=800000>Rusty Anchor Inn</col>.", done: "I drank the Black Skull Ale at the Rusty Anchor Inn." },
      bit: 1 << 9, name: "Rusty Anchor", npcs: [1313],
      card: "Rusty Anchor Inn", where: "Port Sarim",
      drink: "Black Skull Ale", cost: 8,
      option: "I'm doing Alfred Grimhand's Barcrawl.", say: EXPRESSION.hap1,
      menu: { in: "Could I buy a beer please?" },
      offer: [
        { npc: "Are you sure?  You look a bit skinny for that.", expression: EXPRESSION.con1 },
        { player: "Just give me whatever I need to drink here.", expression: EXPRESSION.neu1 },
        { npc: "Ok one Black Skull Ale coming up, 8 coins please.", expression: EXPRESSION.hap1 },
      ],
      decline: "I don't have 8 coins with me.",
      drinking: [
        { tick: 0, text: "You buy a Black Skull Ale.", filtered: true, sign: true },
        { tick: 3, text: "You drink your Black Skull Ale...", filtered: true },
        { tick: 6, text: "Your vision blurs.", filtered: true },
        { tick: 9, text: "The bartender signs your card.", overhead: "Hiccup!" },
      ],
    },
  ];
  const ALL_BARS_MASK = BARS.reduce((mask, bar) => mask | bar.bit, 0);
  const BAR_BY_KEY = new Map(BARS.map((bar) => [bar.key, bar]));
  const BAR_BY_NPC_ID = new Map(BARS.flatMap((bar) => bar.npcs.map((id) => [id, bar])));

  let quest;

  const inventory = (player) => player.getInventory();
  const has = (player, itemId) => inventory(player).getAmount(itemId) > 0;
  const freeSlot = (player) => !inventory(player).isFull();
  const bankHasCard = (player) => (player.getBanks?.() ?? [])
    .some((bank) => Number(bank?.getAmount?.(CARD) ?? 0) > 0);

  /**
   * Wiki (the Kandarin pages of Trailblazer 2020, Reloaded, Raging Echoes and Demonic Pacts): the Rising Sun and the
   * Rusty Anchor, in Asgarnia's Falador and Port Sarim, are "automatically completed" on the Barcrawl in a league;
   * Demonic Pacts' Kandarin page adds the Blue Moon Inn and the Jolly Boar Inn (Varrock).
   */
  const ASGARNIA_BARS = (1 << 8) | (1 << 9);
  const LEAGUE_BARS = { 2: ASGARNIA_BARS, 4: ASGARNIA_BARS, 5: ASGARNIA_BARS, 6: ASGARNIA_BARS | (1 << 0) | (1 << 6) };

  function leagueBars(player) {
    const query = { player, league: null };
    api.emitCustomEvent("league:profile", query);
    return LEAGUE_BARS[Number(query.league)] ?? 0;
  }

  function barMask(player) {
    return (Number(player.getAttribute(BARS_ATTRIBUTE)) | 0) | leagueBars(player);
  }

  function isSigned(player, bar) {
    return (barMask(player) & bar.bit) !== 0;
  }

  function signedCount(player) {
    return BARS.filter((bar) => isSigned(player, bar)).length;
  }

  function scorpionCatcherComplete(player) {
    const request = { player, key: SCORPION_CATCHER, complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  /** varp 77's value for the player's state (VARP_BARCRAWL). */
  function varpValue(player, stage) {
    if (stage >= 2) return scorpionCatcherComplete(player) ? 0 : 2;
    if (stage < 1) return 0;
    const drunk = player.getAttribute(TOO_DRUNK_ATTRIBUTE) === true ? VARP_TOO_DRUNK : 0;
    return VARP_STARTED | drunk | ((barMask(player) & ALL_BARS_MASK) << VARP_FIRST_BAR);
  }

  function sendVar(player, stage) {
    const sender = player.getPacketSender();
    sender.sendConfig(VARP_BARCRAWL, varpValue(player, stage));
    sender.sendVarbit(VARBIT_PROGRESS, stage >= 2 ? 2 : stage >= 1 ? 1 : 0);
  }

  /** A fresh card: no signatures and the "too drunk" bit cleared. */
  function clearCard(player) {
    player.setAttribute(BARS_ATTRIBUTE, 0);
    player.setAttribute(TOO_DRUNK_ATTRIBUTE, false);
  }

  function syncVars({ player }) {
    if (!player || !quest) return;
    sendVar(player, quest.getStage(player));
    player.getPacketSender().sendVarbit(VARBIT_AUTO_SMASH, player.getAttribute(AUTO_SMASH_ATTRIBUTE) === true ? 1 : 0);
  }

  function giveCard(player) {
    if (!has(player, CARD)) inventory(player).adds(CARD, 1);
  }

  function startCrawl(player) {
    if (quest.getStage(player) >= 1 || !freeSlot(player)) return false;
    clearCard(player);
    quest.setStage(player, 1);
    sendVar(player, 1);
    giveCard(player);
    return true;
  }

  function restartCrawl(player) {
    if (quest.getStage(player) !== 1 || !freeSlot(player)) return false;
    clearCard(player);
    sendVar(player, 1);
    giveCard(player);
    return true;
  }

  /** Takes the coins, then plays the drink (`name`: the serving NPC's, for its line), which signs the card. */
  function drinkAt(player, bar, name = "") {
    if (!bar || !offers(player, bar)) return false;
    if (inventory(player).getAmount(COINS) < bar.cost) return false;
    inventory(player).deleteNumber(COINS, bar.cost);
    if (quest.getStage(player) >= 2) redo(player);
    playDrink(player, bar, name);
    return true;
  }

  /**
   * Wiki (Barcrawl card, revision 15360753, trivia): a card taken to a bar after the crawl starts it over, so the
   * guard keeps the course shut until it is handed in again.
   */
  function redo(player) {
    clearCard(player);
    quest.setStage(player, 1);
    sendVar(player, 1);
  }

  /** The bar's signature, sent at once as its bit of varp 77 (live sends it on the signing tick). */
  function sign(player, bar) {
    player.setAttribute(BARS_ATTRIBUTE, (Number(player.getAttribute(BARS_ATTRIBUTE)) | 0) | bar.bit);
    if (quest.getStage(player) === 1) sendVar(player, 1);
  }

  function drain(player, bar) {
    const { drains = [], share = DRAIN_SHARE } = bar.effects ?? {};
    for (const skill of drains) lowerSkillByCurrent(player, skill, DRAIN_FLAT, share);
  }

  function damageOf(player, bar) {
    return Math.floor(player.getSkillManager().getCurrentLevel(Skill.HITPOINTS) * bar.effects.damage);
  }

  /** The drink each player is having (`{ token, bar, played }`: the last tick played), until its last step. */
  const drinking = new Map();
  /** The drink's own hit until it lands, which is after the drink ends on its last step's tick. */
  const landing = new WeakMap();

  function stop(player, drink) {
    drinking.delete(player);
    player.endDelay();
    player.getCombat().releaseFullStall();
    TaskManager.cancelTasks(drink.token);
    // A sway that started and was not stopped yet ends as the drink's own end does, with a camera reset.
    const { drinking: steps } = drink.bar;
    if (steps.some((step) => step.shake === true && step.tick <= drink.played)
      && steps.some((step) => step.shake === false && step.tick > drink.played)) {
      player.getPacketSender().sendCameraReset();
    }
  }

  /**
   * The drink's steps on their ticks, under a held full stall that ends with the last step (Wiki: Animation stall):
   * world clicks and new walks are dropped, and hits from others and the player's own damage wait until then
   * (osrs-docs: Queues). The delay (Player.delayFor) halts poison, venom and disease at 0 (osrs-docs: Timers) and holds
   * run energy (an inference). The buttons (dropButton, dropSetting) and the Logout button (holdLogout) follow Lost
   * City.
   */
  function playDrink(player, bar, name) {
    const drink = { token: {}, bar, played: -1 };
    drinking.set(player, drink);
    const last = Math.max(...bar.drinking.map((step) => step.tick));
    player.getCombat().holdFullStall(true);
    player.getCombat().getHitQueue().holdIncomingFor(last, { ownDamage: true });
    player.delayFor(last);
    const end = () => {
      player.getCombat().releaseFullStall();
      drinking.delete(player);
    };
    for (const tick of new Set(bar.drinking.map((step) => step.tick))) {
      const steps = bar.drinking.filter((step) => step.tick === tick);
      const run = () => {
        drink.played = tick;
        for (const step of steps) playStep(player, bar, step, name);
        if (tick === last) end();
      };
      if (tick === 0) run();
      else TaskManager.submit(new CountdownTask(drink.token, tick, run));
    }
  }

  function playStep(player, bar, step, name) {
    if (step.sign) sign(player, bar);
    const text = step.signed ? step.signed(name) : step.text;
    if (text && step.filtered) player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, text);
    else if (text) player.sendMessage(text);
    if (step.drain) drain(player, bar);
    // The sway ends with cam_reset (rsprox capture tick 499), not a zero shake.
    if (step.shake === true) CameraShake.send(player.getPacketSender(), "ungated", ...SHAKE);
    else if (step.shake === false) player.getPacketSender().sendCameraReset();
    if (step.overhead) player.forceChat(step.overhead);
    // The drunk lines use chatcon1 (rsprox capture ticks 440, 756, 1223).
    if (step.player) {
      player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new api.core.PlayerDialogue(0, step.player, EXPRESSION.con1)));
    }
    if (step.damage) {
      const damage = damageOf(player, bar);
      const hit = new HitDamage(damage, damage > 0 ? HitMask.RED : HitMask.BLUE);
      landing.set(player, hit.onApplied(() => {
        if (landing.get(player) === hit) landing.delete(player);
        closeChat(player);
      }));
      player.getCombat().getHitQueue().addPendingDamage([hit]);
    }
  }

  /**
   * The drink's hit is a strong queue, which closes what the player has open as it lands: Blurberry's "Danks bery
   * mush..." opens and closes on the hit's tick (rsprox capture tick 1223).
   */
  function closeChat(player) {
    const sender = player.getPacketSender();
    if (!(sender.getChatboxGroupId?.() > 0) && !player.getDialogueManager().getCurrent?.()) return;
    player.getDialogueManager().reset();
    sender.sendInterfaceRemoval();
  }

  /**
   * Lost City: the buttons and drags the drink holds (all but OPEN_INTERFACES), sending back what the client already
   * changed, as its scripts do; an inventory drag goes back, as its engine does. A special that acts on the press
   * (the dragon battleaxe's, Excalibur's) does nothing, after the energy check; Lost City's script says in a comment
   * that OSRS strong-queues these specials, which no source confirms.
   */
  function dropButton(event) {
    const { player, packet } = event;
    if (!drinking.has(player) || !packet) return;
    if (packet.type === "widget_drag" || packet.type === "inventory_move") {
      event.handled = true;
      player.getInventory().refreshItems();
      return;
    }
    const { groups, components, prayer, special } = openInterfaces();
    if (groups.has(packet.groupId) || components.has(packet.widgetId) || togglesSpecial(player, packet)) return;
    if (prayer.has(packet.widgetId) && packet.buttonNum !== 1) return; // the quick-prayer setup
    event.handled = true;
    if (weaponSpecialPress(packet) && !affordsSpecial(player)) player.sendMessage("You don't have enough power left.");
    if (packet.groupId !== COMBAT_OPTIONS && !special.has(packet.widgetId)) return;
    const sender = player.getPacketSender();
    for (const varp of [...HELD_VARPS, SPECIAL_VARP]) sender.sendConfig(varp, sender.getVarp(varp));
  }

  /** A press of the weapon's special attack bar or of the special attack orb's first option. */
  function weaponSpecialPress(packet) {
    if (packet.groupId === COMBAT_OPTIONS) return SPECIAL_BARS.has(packet.childId);
    return openInterfaces().special.has(packet.widgetId) && packet.buttonNum === 1;
  }

  /** A weapon special press that only turns the special on or off. */
  function togglesSpecial(player, packet) {
    if (!weaponSpecialPress(packet)) return false;
    return player.isSpecialActivated() || player.getCombatSpecial()?.getTraits?.()?.skipAttack !== true;
  }

  function affordsSpecial(player) {
    const spec = player.getCombatSpecial();
    const weapon = player.getEquipment().get(api.core.Equipment.WEAPON_SLOT)?.getId?.();
    return !spec || api.core.CombatSpecial.affordable(player, spec, spec.getDrainAmountForWeaponId(weapon));
  }

  /** Lost City: the run, attack-style and auto-retaliate settings the client sends are refused and sent back. */
  function dropSetting(event) {
    if (!drinking.has(event.player) || (event.varpId !== RUN_VARP && !HELD_VARPS.includes(event.varpId))) return;
    event.handled = true;
    const sender = event.player.getPacketSender();
    if (event.varpId === RUN_VARP) sender.sendRunStatus();
    else sender.sendConfig(event.varpId, sender.getVarp(event.varpId));
  }

  let openIds;
  function openInterfaces() {
    const cache = api.core.CacheDefinitions;
    const ids = (names, lookup) => new Set(names.map((name) => lookup.call(cache, name)).filter(Number.isInteger));
    openIds ??= {
      groups: ids(OPEN_INTERFACES, cache.getInterfaceId),
      components: ids(OPEN_COMPONENTS, cache.getComponentId),
      prayer: ids(PRAYER_ORBS, cache.getComponentId),
      special: ids(SPECIAL_ORBS, cache.getComponentId),
    };
    return openIds;
  }

  /** Lost City's Logout button does nothing until the drink's last step; TSPS refuses it with its usual line. */
  function holdLogout(event) {
    if (drinking.has(event.player)) event.allow = false;
  }

  /**
   * Lost City: a dropped connection or a kick before the drink ends gets its lasting steps (the signature, the stat
   * drops, the Hitpoints) at once, as Lost City plays the drink to its end before the player leaves. At a server
   * shutdown Lost City removes the player at once and the rest is lost, as it is here.
   */
  function finishNow({ player }) {
    const hit = player && landing.get(player);
    if (hit) {
      landing.delete(player);
      player.setHitpoints(Math.max(0, player.getHitpoints() - hit.getDamage()));
    }
    const drink = player && drinking.get(player);
    if (!drink) return;
    stop(player, drink);
    for (const step of drink.bar.drinking) {
      if (step.tick <= drink.played) continue;
      if (step.sign) sign(player, drink.bar);
      if (step.drain) drain(player, drink.bar);
      if (step.damage) player.setHitpoints(Math.max(0, player.getHitpoints() - damageOf(player, drink.bar)));
    }
  }

  /**
   * Ours, a safety net: a death mid-drink stops the drink, and its card is signed. Damage is a strong queue, which
   * waits during a delay, and an item script such as a divine potion's deals damage outside it (osrs-docs:
   * Queues); here, too, only content that takes Hitpoints outside the hit queue can cause such a death.
   */
  function stopOnDeath({ player }) {
    // A death drops the drink's queued hit without it landing.
    if (player) landing.delete(player);
    const drink = player && drinking.get(player);
    if (!drink) return;
    stop(player, drink);
    sign(player, drink.bar);
  }

  function setAutoSmash(player, on) {
    player.setAttribute(AUTO_SMASH_ATTRIBUTE, on === true);
    player.getPacketSender().sendVarbit(VARBIT_AUTO_SMASH, on === true ? 1 : 0);
  }

  /** `vials:auto-smash` { player, on?, enabled }: content reads the toggle, or sets it with `on` (Trailblazer Reloaded's Sage). */
  function autoSmashRequest(request) {
    if (request.on !== undefined) setAutoSmash(request.player, request.on);
    request.enabled = request.player.getAttribute(AUTO_SMASH_ATTRIBUTE) === true;
  }

  /**
   * The row's lock text is the cache's own (the setting's locked message). The cache unlocks the row while the crawl
   * is done or Scorpion Catcher is ([proc,settings_custom_dependency], setting 380), so a crawl started over keeps it
   * open after Scorpion Catcher.
   */
  function autoSmashSettingClicked(request) {
    if (request.settingId !== AUTO_SMASH_SETTING) return;
    request.handled = true;
    const { player } = request;
    if (quest.getStage(player) < 2 && !questNamed("Scorpion Catcher")?.isComplete(player)) {
      player.sendMessage(AUTO_SMASH_LOCKED);
      return;
    }
    setAutoSmash(player, player.getAttribute(AUTO_SMASH_ATTRIBUTE) !== true);
  }

  function completeCrawl(player) {
    if (quest.getStage(player) >= 2) return false;
    if (signedCount(player) !== BARS.length || !has(player, CARD)) return false;
    inventory(player).deleteNumber(CARD, 1);
    sendVar(player, 2);
    quest.complete(player, { scroll: false, announce: false });
    return true;
  }

  /**
   * The hand-in, as live plays it (rsprox capture ticks 1387-1403): the card goes and varp 77 turns 2 as the player's
   * line is continued, with the box showing the card; the vial smashing varbit goes on as "Yes please" is continued.
   * Live sends no game message for it here.
   */
  function completionSteps() {
    return [
      { npc: "So, how's the Barcrawl coming along?", expression: EXPRESSION.quiz1 },
      { player: "I tink I jusht 'bout done dem all... but I losht count...", expression: EXPRESSION.con1 },
      { type: "action", action: ACTION_COMPLETE, id: "barcrawl:complete" },
      { type: "message", text: "You give the card to the barbarian.", id: "barcrawl:give-card" },
      { npc: "Yep that seems fine, you can come in now. I never learned to read, but you look like you've drunk plenty. Also, one more thing...", expression: EXPRESSION.hap3 },
      { npc: "Since you drink like a barbarian, I can show you how to smash your vials when you finish them. Do you want to do that?", expression: EXPRESSION.hap3 },
      {
        type: "choice",
        options: [
          {
            text: "Yes please, I want to smash my vials.",
            steps: [
              { player: "Yes please, I want to smash my vials.", expression: EXPRESSION.hap1 },
              { type: "action", action: ACTION_AUTO_SMASH_ON, id: "barcrawl:auto-smash-on" },
              { npc: "It's all part of drinking like a barbarian! Okay, you will now smash your vials as you drink your potions.", expression: EXPRESSION.hap2 },
            ],
          },
          {
            text: "No thank you, I'd rather keep my vials.",
            steps: [{ player: "No thank you, I'd rather keep my vials." }],
          },
        ],
      },
    ];
  }

  function duringSteps(player) {
    const opening = [{ npc: "So, how's the Barcrawl coming along?", expression: EXPRESSION.quiz1 }];
    if (has(player, CARD)) {
      if (signedCount(player) === BARS.length) return completionSteps();
      return [
        ...opening,
        { player: "I haven't finished it yet.", expression: EXPRESSION.sad1 },
        { npc: "Well come back when you have, you lightweight.", expression: EXPRESSION.neu1 },
      ];
    }
    if (bankHasCard(player)) {
      return [
        ...opening,
        { player: "Not too bad. I've got my barcrawl card stored somewhere for safe-keeping." },
        { npc: "You need to take it with you when you're going on a barcrawl." },
      ];
    }
    if (!freeSlot(player)) {
      return [
        ...opening,
        { player: "I've lost my barcrawl card..." },
        { type: "message", text: "You need more inventory space." },
      ];
    }
    return [
      ...opening,
      { player: "I've lost my barcrawl card..." },
      { npc: "What are you like? You're gonna have to start all over now." },
      { type: "action", action: ACTION_RESTART, id: "barcrawl:restart" },
      { type: "message", text: "The guard hands you a Barcrawl card.", id: "barcrawl:card-given" },
    ];
  }

  /** Before the crawl (rsprox capture ticks 38-90): lines and expressions as recorded. */
  function preCrawlSteps(player) {
    const barbarian = freeSlot(player)
      ? [
        { player: "Looks can be deceiving, I am in fact a barbarian.", expression: EXPRESSION.shifty1 },
        { npc: "If you're a barbarian you need to be able to drink like one. We barbarians like a good drink.", expression: EXPRESSION.shifty2 },
        { npc: "I have the perfect challenge for you... The Alfred Grimhand Barcrawl! First completed by Alfred Grimhand.", expression: EXPRESSION.hap3 },
        { type: "action", action: ACTION_START, id: "barcrawl:start" },
        { type: "message", text: "The guard hands you a Barcrawl card.", id: "barcrawl:card-given" },
        { npc: "Take that card to each of the bars named on it. The bartenders will know what it means. We're kinda well known.", expression: EXPRESSION.neu3 },
        { npc: "They'll give you their strongest drink and sign your card. When you've done all that, we'll be happy to let you in.", expression: EXPRESSION.neu3 },
      ]
      : [
        { player: "Looks can be deceiving, I am in fact a barbarian.", expression: EXPRESSION.shifty1 },
        { npc: "Are you, now? Free up some space so you can carry something, and we'll see how barbarian you really are." },
      ];
    return [
      { npc: "Oi, whaddya want?", expression: EXPRESSION.neu1 },
      {
        type: "choice",
        options: [
          {
            text: "I want to come through this gate.",
            steps: [
              { player: "I want to come through this gate.", expression: EXPRESSION.neu1 },
              { npc: "Barbarians only. Are you a barbarian? You don't look like one.", expression: EXPRESSION.neu2 },
              {
                type: "choice",
                options: [
                  { text: "Hmm, yep you've got me there.", steps: [{ player: "Hmm, yep you've got me there.", expression: EXPRESSION.sad1 }] },
                  { text: "Looks can be deceiving, I am in fact a barbarian.", steps: barbarian },
                ],
              },
            ],
          },
          {
            text: "I want some money.",
            steps: [
              { player: "I want some money.", expression: EXPRESSION.neu1 },
              { npc: "Do I look like a bank to you?", expression: EXPRESSION.ang1 },
            ],
          },
        ],
      },
    ];
  }

  /**
   * After the crawl: the Wiki's vial smashing talk (Transcript:Barbarian guard). Turning smashing on sends no game
   * message, as the hand-in's identical "Yes please" shows on live (rsprox capture tick 1402) and the Wiki's post-crawl
   * branch agrees; turning it off ends on "Vial smashing is now turned off.", as the Wiki's "stop smashing" branch has
   * it (no recording covers that branch). Toggle-vials sends both messages.
   */
  function postCrawlSteps(player, greeting = "'Ello friend.") {
    if (player.getAttribute(AUTO_SMASH_ATTRIBUTE) === true) {
      return [
        { npc: `${greeting} I see you're drinking like a barbarian - do you want to stop smashing your vials when you finish them?` },
        {
          type: "choice",
          options: [
            {
              text: "Yes please, I want to stop smashing my vials.",
              steps: [
                { player: "Yes please, I want to stop smashing my vials." },
                { type: "action", action: ACTION_AUTO_SMASH_OFF, id: "barcrawl:auto-smash-off" },
                { npc: "You're a funny sort of barbarian! But okay, you will no longer smash your vials as you drink your potions." },
                { type: "message", text: "Vial smashing is now turned off." },
              ],
            },
            {
              text: "No thank you, I like smashing them.",
              steps: [
                { player: "No thank you, I like smashing them." },
                { npc: "That's a proper barbarian spirit, that is." },
              ],
            },
          ],
        },
      ];
    }
    return [
      { npc: `${greeting} Do you want me to show you how to smash your vials when you finish drinking them?` },
      {
        type: "choice",
        options: [
          {
            text: "Yes please, I want to smash my vials.",
            steps: [
              { player: "Yes please, I want to smash my vials.", expression: EXPRESSION.hap1 },
              { type: "action", action: ACTION_AUTO_SMASH_ON, id: "barcrawl:auto-smash-on" },
              { npc: "It's all part of drinking like a barbarian! Okay, you will now smash your vials as you drink your potions.", expression: EXPRESSION.hap2 },
            ],
          },
          {
            text: "No thank you, I'd rather keep my vials.",
            steps: [{ player: "No thank you, I'd rather keep my vials." }],
          },
        ],
      },
    ];
  }

  /** By NPC Contact (docs/npc-contact.md), which has him from the end of the crawl on: the same question about vials. */
  function contactGuard({ player }) {
    return quest.getStage(player) >= 2 ? { steps: postCrawlSteps(player, "'Ello again, wherever you are!") } : null;
  }

  /** Every guard line shows barbguard1_postcrawl's head, whatever form the guard has (rsprox capture, every line). */
  function talkGuard(event) {
    if (!event?.player) return;
    event.handled = true;
    const stage = quest.getStage(event.player);
    const steps = stage >= 2 ? postCrawlSteps(event.player)
      : stage === 1 ? duringSteps(event.player)
        : preCrawlSteps(event.player);
    startDialogue(api, { ...event, definition: api.core.NpcDefinition.forId(GUARD_HEAD) ?? event.definition }, steps);
  }

  /**
   * Whether the bar offers its drink: with the card held, mid-crawl at a bar not yet signed (the Wiki's Flying Horse
   * transcript; Lost City at every bar), or at any bar after the crawl (see redo).
   */
  function offers(player, bar) {
    if (!has(player, CARD) || drinking.has(player)) return false;
    const stage = quest.getStage(player);
    return stage >= 2 || (stage === 1 && !isSigned(player, bar));
  }

  /** The Barcrawl option's conversation; the price line's continue buys the drink, or gets the bar's decline. */
  function drinkSteps(bar) {
    return [
      { player: "I'm doing Alfred Grimhand's Barcrawl.", expression: bar.say },
      ...bar.offer,
      { type: "action", action: ACTION_DRINK, id: `${DRINK_PREFIX}${bar.key}` },
      { type: "end" },
    ];
  }

  /**
   * The Rising Sun's menu (`greeting`: "Heya! What can I get you?" before it, with no box, rsprox 3241 and 1636;
   * `dwarves`: Recipe for Disaster's "What can you tell me about dwarves and ale?", which the barmaids keep after its
   * dwarf step, rsprox 3241 and 1636, and which follows the Barcrawl option as in the Wiki's Barcrawl transcript).
   */
  function risingSunSteps(bar, greeting, dwarves) {
    return [
      ...(greeting ? [{ npc: "Heya! What can I get you?", expression: EXPRESSION.hap1 }] : []),
      {
        type: "choice",
        options: [
          { text: ALES_OPTION, steps: [{ type: "action", action: ACTION_ALES, id: ACTION_ALES }] },
          { text: bar.option, steps: drinkSteps(bar) },
          ...(dwarves ? [{ text: DWARVES_OPTION, steps: [{ type: "action", action: ACTION_DWARVES, id: ACTION_DWARVES }] }] : []),
        ],
      },
    ];
  }

  /**
   * Recipe for Disaster's answer for a barmaid: `applies` while its Golden Nectar talk is her Talk-to (its menu then
   * gets the Barcrawl option), `again` (a function playing its "again" dwarves talk) once that step is done.
   */
  function dwarfTalk(player, npcId) {
    const query = { player, npcId, applies: false, again: null };
    api.emitCustomEvent("recipe-for-disaster:dwarf-talk", query);
    return query;
  }

  /**
   * Blurberry goes straight to the Barcrawl (Wiki transcript); the Rising Sun's barmaids open with the Wiki
   * transcript's menu, whose "What ales are you serving?" plays the barmaid's own ales talk, unless Recipe for
   * Disaster's Golden Nectar talk takes Talk-to (barMenu adds the option there); after that step the menu keeps the
   * quest's dwarves option (risingSunSteps). Every other bar keeps its usual conversation, whose menu gets the
   * Barcrawl option (barMenu).
   */
  function talkBar(event, bar) {
    if (!bar || !event.player || (bar.menu && !bar.ownMenu) || !offers(event.player, bar)) return;
    const rfd = bar.ownMenu ? dwarfTalk(event.player, event.npcId) : null;
    if (rfd?.applies) return;
    event.handled = true;
    startDialogue(api, event, bar.ownMenu ? risingSunSteps(bar, true, !!rfd.again) : drinkSteps(bar));
  }

  /**
   * Using the card on a bartender while the bar offers the drink: the Barcrawl at once (the Wiki's Flying Horse
   * transcript; Lost City at the other bars), the Rising Sun's menu without its greeting (Lost City; ours during the
   * Golden Nectar step, where it has no dwarves option), and the Blurberry Bar's barman's pointer to Blurberry (Lost
   * City). Otherwise the barmaids answer "No thanks, I don't need that." (their Wiki transcripts, for any other item)
   * and at the others the player gets the game message "Nothing interesting happens." (Wiki: Choose Option).
   */
  function cardOnBartender(event) {
    const { player, npcId } = event;
    if (event.item?.getId?.() !== CARD || !player) return;
    const conversation = { player, npc: event.target, npcId, definition: event.definition };
    const bar = BAR_BY_NPC_ID.get(npcId);
    if (npcId === BLURBERRY_BARMAN && offers(player, BAR_BY_KEY.get("blurberry"))) {
      event.handled = true;
      api.emitCustomEvent("npc-dialogue:start", { ...conversation, select: barmanSteps });
    } else if (bar && offers(player, bar)) {
      event.handled = true;
      const again = bar.ownMenu && !!dwarfTalk(player, npcId).again;
      startDialogue(api, conversation, bar.ownMenu ? risingSunSteps(bar, false, again) : drinkSteps(bar));
    } else if (bar?.ownMenu) {
      event.handled = true;
      startDialogue(api, conversation, [{ npc: "No thanks, I don't need that." }]);
    } else if (bar || npcId === BLURBERRY_BARMAN) {
      event.handled = true;
      player.sendMessage("Nothing interesting happens.");
    }
  }

  /** The Blurberry Bar's barman's Barcrawl talk, from his transcript. */
  function barmanSteps(steps) {
    for (const step of steps ?? []) {
      const option = step?.type === "choice" && step.options?.find(isBarcrawlOption);
      if (option) return option.steps;
    }
    return null;
  }

  const isBarcrawlOption = (option) => /alfred grimhand'?s barcrawl/i.test(String(option?.text ?? ""));

  /**
   * The bar's usual menu: its Barcrawl option shows only while the bar offers the drink, worded and placed as the
   * Wiki's Barcrawl transcript has it, and leads into the drink. The imported transcripts' own Barcrawl options
   * (Flying Horse, Rusty Anchor, Zembo) are replaced by it.
   */
  function barMenu(notice) {
    const bar = BAR_BY_NPC_ID.get(notice.npcId);
    if (!bar?.menu || !notice.player) return;
    const options = notice.options ?? [];
    if (!options.some((option) => option.text === bar.menu.in)) return;
    const at = options.findIndex(isBarcrawlOption);
    const kept = options.filter((option) => !isBarcrawlOption(option));
    if (!offers(notice.player, bar)) {
      if (at >= 0) notice.options = kept;
      return;
    }
    const before = bar.menu.before ? kept.findIndex((option) => option.text === bar.menu.before) : -1;
    const index = at >= 0 ? at : before >= 0 ? before : kept.length;
    notice.options = [...kept.slice(0, index), { text: bar.option, steps: drinkSteps(bar) }, ...kept.slice(index)];
  }

  /** The Blurberry Bar's barman points the player to Blurberry, while Blurberry offers the drink (Lost City). */
  function barmanCondition(event) {
    if (event.npcId !== BLURBERRY_BARMAN || event.text !== "During Alfred Grimhand's Barcrawl") return null;
    return offers(event.player, BAR_BY_KEY.get("blurberry"));
  }

  /** The barmaid's own ales talk, from her transcript: the option, or the branch that starts with its line. */
  function alesSteps(steps) {
    for (const step of steps ?? []) {
      if (step?.type === "choice") {
        const option = step.options?.find((candidate) => candidate.text === ALES_OPTION);
        if (option) return option.steps;
      }
      if (step?.type === "condition" && step.steps?.[0]?.player === ALES_OPTION) return step.steps;
    }
    return null;
  }

  function npcOption(event) {
    const index = Number(event.clickType) - 1;
    return index >= 0 ? event.definition?.getActions?.()[index] ?? null : null;
  }

  function handleNpcInteraction(event) {
    if (!event?.player) return;
    const option = npcOption(event);
    if (event.npcId === 7285 || event.npcId === 7724 || event.definition?.getName?.() === "Barbarian guard") {
      if (option === "Toggle-vials") {
        event.handled = true;
        const on = event.player.getAttribute(AUTO_SMASH_ATTRIBUTE) !== true;
        setAutoSmash(event.player, on);
        event.player.sendMessage(on ? "Vial smashing is now turned on." : "Vial smashing is now turned off.");
        return;
      }
      if (option === "Talk-to") talkGuard(event);
      return;
    }
    const bar = BAR_BY_NPC_ID.get(event.npcId);
    if (bar && option === "Talk-to") talkBar(event, bar);
  }

  function handleAction(event) {
    if (!event?.player) return;
    if (event.kind === "message") {
      // Both boxes show the card (rsprox capture ticks 87 and 1389).
      if (event.stepId === "barcrawl:card-given" || event.stepId === "barcrawl:give-card") event.box = { items: [CARD] };
      return;
    }
    const player = event.player;
    if (event.action === ACTION_START) {
      event.handled = true;
      startCrawl(player);
    } else if (event.action === ACTION_RESTART) {
      event.handled = true;
      restartCrawl(player);
    } else if (event.action === ACTION_DRINK) {
      event.handled = true;
      const bar = BAR_BY_KEY.get(String(event.stepId ?? "").slice(DRINK_PREFIX.length));
      // The Wiki's transcripts check the coins after the price line.
      if (bar && offers(player, bar) && inventory(player).getAmount(COINS) < bar.cost) event.steps = [{ player: bar.decline, expression: bar.declineExpression }];
      else drinkAt(player, bar, event.definition?.getName?.() ?? "");
    } else if (event.action === ACTION_ALES) {
      event.handled = true;
      api.emitCustomEvent("npc-dialogue:start", { player, npc: event.npc, npcId: event.npcId, select: alesSteps });
    } else if (event.action === ACTION_DWARVES) {
      event.handled = true;
      dwarfTalk(player, event.npcId).again?.();
    } else if (event.action === ACTION_COMPLETE) {
      event.handled = true;
      completeCrawl(player);
    } else if (event.action === ACTION_AUTO_SMASH_ON) {
      event.handled = true;
      setAutoSmash(player, true);
    } else if (event.action === ACTION_AUTO_SMASH_OFF) {
      event.handled = true;
      setAutoSmash(player, false);
    }
  }

  /**
   * Read: the card's scroll (messagescroll, 220), every line written and then opened as the main modal with busy set
   * (rsprox capture ticks 98-101): the title, and each bar red with its place or green "Completed!". With all ten
   * signed, or on a card kept after the hand-in, the player is too drunk instead: a game message, and the first such
   * Read during the crawl sets varp 77's bit 2 (tick 1327).
   */
  function readCard(event) {
    const player = event?.player;
    if (!player) return;
    const stage = quest.getStage(player);
    if (stage >= 2 || (stage === 1 && signedCount(player) === BARS.length)) {
      if (stage === 1 && player.getAttribute(TOO_DRUNK_ATTRIBUTE) !== true) {
        player.setAttribute(TOO_DRUNK_ATTRIBUTE, true);
        sendVar(player, 1);
      }
      player.sendMessage(TOO_DRUNK);
      return;
    }
    const sender = player.getPacketSender();
    const cache = api.core.CacheDefinitions;
    const lines = ["", SCROLL_TITLE, " ", ...BARS.map((bar) => cardLine(player, bar)), " ", ""];
    lines.forEach((line, index) => sender.sendString(line, cache.getComponentId(`${SCROLL}:messcroll${index + 1}`)));
    sender.sendClientScript(SCRIPT_MAINMODAL_OPEN, -1, -1);
    sender.sendInterface(cache.getInterfaceId(SCROLL));
    sender.sendVarbit(BUSY_VARBIT, 1);
    reading.add(player);
  }

  function cardLine(player, bar) {
    return isSigned(player, bar) ? `<col=00ff00>${bar.card} - Completed!` : `<col=7f0000>${bar.card} (${bar.where})`;
  }

  const reading = new WeakSet();
  function scrollClosed({ player, interfaceId }) {
    if (interfaceId !== api.core.CacheDefinitions.getInterfaceId(SCROLL) || !reading.delete(player)) return;
    player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
  }

  function handleGateToggle(request) {
    if (!request?.player || !BARBARIAN_GATE_IDS.has(Number(request.objectId))) return;
    if (quest.getStage(request.player) >= 2) return;
    const gate = request.location ?? request.object?.getLocation?.();
    if (!gate) return;
    const gateX = Number(gate.getX?.() ?? gate.x);
    const playerX = Number(request.player.getLocation?.().getX?.() ?? 0);
    // The course is east of the gate: block a player on or west of it (opening a
    // gate walks the player onto its west tile first, so `==` is still outside).
    if (playerX > gateX) return;
    request.handled = true;
    request.player.sendMessage("You need to complete Alfred Grimhand's Barcrawl to enter.");
  }

  /**
   * The journal (119) as the capture sends it (ticks 285, 1000, 1336): the story struck through, then each bar in
   * the card's order, struck through once drunk or "I must visit ..." with the bar highlighted, and "I got quite
   * drunk." once all ten are signed. Blue Moon's unvisited line follows the others' pattern in the Wiki's journal
   * transcript (the capture signed it first). Where the Wiki's wording differs (Dead Man's "Bar", "the Supergrog"), the
   * recorded text is kept; docs/quests/alfred-grimhands-barcrawl/README.md lists the differences. After the hand-in the Wiki's journal transcript ends on QUEST
   * COMPLETE! under the bars (not capture-verified).
   */
  function buildJournal(player) {
    const stage = quest.getStage(player);
    if (stage < 1) return [];
    const lines = JOURNAL_STORY.map((line) => `<str>${line}`);
    for (const bar of BARS) {
      lines.push(stage >= 2 || isSigned(player, bar) ? `<str>${bar.journal.done}` : bar.journal.todo);
    }
    if (stage >= 2) return [...lines, "", "<col=ff0000>QUEST COMPLETE!</col>"];
    if (signedCount(player) === BARS.length) lines.push("I got <col=800000>quite drunk</col>.");
    return lines;
  }

  quest = registerQuest(api, {
    key: "alfred-grimhands-barcrawl",
    name: "Alfred Grimhand's Barcrawl",
    varbitId: VARBIT_PROGRESS,
    startedValue: 1,
    completionValue: 2,
    questPoints: 0,
    buildJournal,
  });
  api.persistAttribute(BARS_ATTRIBUTE, 0);
  api.persistAttribute(TOO_DRUNK_ATTRIBUTE, false);
  api.persistAttribute(AUTO_SMASH_ATTRIBUTE, false);

  api.onNpcInteraction(handleNpcInteraction);
  api.onCustomEvent(CONTACT_SELECTED, answerContact.bind(null, api, CONTACTS.BARBARIAN_GUARD, contactGuard));
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:menu", barMenu);
  api.onNpcDialogueCondition(barmanCondition);
  api.onItemOnNpc(cardOnBartender);
  api.onItemAction("Barcrawl card", { Read: readCard });
  api.onCustomEvent("interface:closed", scrollClosed);
  api.onCustomEvent("door:toggle", handleGateToggle);
  api.onPlayerLogin(syncVars);
  api.onCustomEvent("player:bootstrap-complete", syncVars);
  api.onCustomEvent("quest:stage-changed", ({ player, key }) => {
    if (key === SCORPION_CATCHER) sendVar(player, quest.getStage(player));
  });
  api.onCustomEvent("settings:setting-clicked", autoSmashSettingClicked);
  api.onCustomEvent("vials:auto-smash", autoSmashRequest);
  api.onCustomEvent("player:widget-action", dropButton);
  api.onCustomEvent("player:inventory-move", dropButton);
  api.onCustomEvent("player:varp-transmit", dropSetting);
  api.onCanLogout(holdLogout);
  api.onPlayerLogout(finishNow);
  // From the death's first tick, not its animation some ticks later: the drink may not go on in between.
  api.onCustomEvent("player:death-held", stopOnDeath);

  const internals = {
    BARS,
    ALL_BARS_MASK,
    barMask,
    isSigned,
    signedCount,
    startCrawl,
    restartCrawl,
    drinkAt,
    completeCrawl,
    setAutoSmash,
    autoSmashSettingClicked,
    handleAction,
    handleGateToggle,
    syncVars,
  };
  return internals;
};

