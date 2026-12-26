"use strict";

/**
 * The Blood Moon Rises: what the player reads, and the two warnings the quest shows before going on.
 *
 * Books (data/the-blood-moon-rises-books.json, `books`), each in book 392 with its page turning:
 * - Squire's journal and Ivandis' writings: every spread as recorded (rsprox 4288 rev 239, ticks 1828-1830 and
 *   2470-2476). Reading the journal turns myq6 28 -> 30 and the writings 42 -> 44 on the tick of the Read; the
 *   quest file keeps that progress.
 * - Essiandar's notes: as recorded (Blood_moon_rises_p1, rev 241, ticks 1829-1843). Scruffy notebook, Pious
 *   Proceedings, The Life of Friar and From Misthalin to Morytania: the Wiki's words, laid out as the recorded books
 *   are (the data file says how). Ours: their book titles are the item names.
 * - Sarl's journal opens no book: the Wiki gives one box, "While the cover of this book ... totally illegible."
 *   Ours: it is a plain statement box (no recording of the Read).
 * - The forest's Tattered journal and Rotten diary are read through items/ReadingBooks.plugin.js, from the same
 *   recording (ticks 19533, 19992).
 *
 * The quest journal (119) is built from the recorded paragraphs (`journal` in the data file): each paragraph shows
 * struck through once its step is done and in navy while it is the current step. The myq6 value at which each one
 * is struck follows what it tells and the step the quest file advances myq6 at (Ours: only five opens are recorded).
 * Steps with no recorded current wording keep this server's own two lines; the finished journal ends on the
 * recorded struck paragraphs and QUEST COMPLETE! (the closing graveyard and Vampyrium paragraphs are in no recording).
 *
 * Warnings (warning_interface 959, set up by script warning_interface_setup 9637):
 * - "Suggested Settings" opens in place of Sarius Guile's "Start The Blood Moon Rises quest?" (rsprox 4288 ticks
 *   82-117; p1 ticks 50-54). "Use Suggested Settings" (pausebutton_2) sets myq6_suggested_settings, raises each
 *   volume below its suggestion to it (4288: master 63 -> 100, music 0 -> 20, sound effects 10 -> 45, area sounds
 *   0 -> 25; p1: music 11 -> 20 only), runs settings_set_draw_distance_specific_if_lower(50), then asks the
 *   question. Ours: "Keep Current Settings" (pausebutton_1, never clicked in a recording) sets the varbit and asks
 *   the question with the settings left alone; Music Mode has no packet in either recording and is not changed.
 * - "Vampyrium awaits..." opens in place of the lobby portal's "Use the portal?" (4288 ticks 2978-3047; p1
 *   3342-3363). "Acknowledge" (pausebutton_1) sets vampyrium_warning and asks the question.
 * Both texts are the newest recorded wording, p1 (rev 241) lines 4406 and 53735; rev 239 (4288 lines 5775, 47370)
 * worded them differently. Each shows until answered (its varbit is 1 in every later recording). Closing it (Escape,
 * walking) ends the talk with nothing changed; the next talk or portal shows it again.
 */
const DATA = require("../data/the-blood-moon-rises-books.json");
const { openBook, bookPagesFromSpreads, startTranscript } = require("../QuestRuntime");

const PAGE = "The Blood Moon Rises";
const BOOKS = Object.freeze(Object.fromEntries(Object.entries(DATA.books)
  .filter(([key, book]) => !key.startsWith("_") && book?.spreads)
  .map(([key, { title, spreads }]) => [key, Object.freeze({ title, pages: bookPagesFromSpreads(spreads) })])));
const SARLS_JOURNAL_TEXT = DATA.books.sarls_journal_box;
const PARAGRAPHS = DATA.journal.paragraphs;

/** The myq6 value from which each paragraph shows struck through, in journal order. */
const STRUCK_FROM = Object.freeze([
  ["cathedral", 4], // Sarius's talk ends
  ["hideout-trip", 10], // Ivan has packed for Darkmeyer
  ["gathering", 14], // back in the hideout
  ["escape-plan", 16], // off to Slepe
  ["slepe", 26], // Ivan leaves for Paterdomus
  ["paterdomus-journal", 32], // the journal read and talked over
  ["writings", 44], // the writings read
  ["veliaf-returns", 46], // back in the mausoleum with Veliaf
  ["tomb-lab", 70], // through the portal
  ["vampyrium-arrival", 74], // Veliaf found
  ["dungeon-freed", 80], // the stockpile destroyed
  ["stockpile-flight", 84], // fled into the wilds
  ["sangvesti-drawbridge", 88], // the cog fitted
  ["crossed-forest", 98], // Efaritay's rescue
  ["efaritay-palace", 100], // the palace's preparations begin
  ["prep-long", 116], // the siege begins
  ["check-in", 116],
  ["palace-attack", 124], // back in Morytania
  ["return-morytania", 132], // set off for Ver Sinhaza
  ["nylocas-queen", 140], // the Theatre's scene closes
  ["ruined-building", 150], // Safalaan's trail found
  ["final-return", 164], // Sugadinti's crowd addressed
]);
/** The preparations' current wording: recorded at myq6 112, before and after Vanescula's talk. */
const PREP_BLOCKS = Object.freeze([
  ["prep-helped", (prep) => prep.flail],
  ["prep-sarei", (prep) => prep.stakesConversationComplete],
]);
const QUEST_COMPLETE = "<col=ff0000>QUEST COMPLETE!</col>";
const NOT_STARTED = "I can start this quest by talking to <col=800000>Sarius Guile</col> in the <col=800000>Icyene Graveyard</col>.";

const WARNING_INTERFACE = 959; // warning_interface
const WARNING_SETUP_SCRIPT = 9637; // warning_interface_setup
const MAIN_MODAL_OPEN_SCRIPT = 2524; // toplevel_mainmodal_open
const PAUSEBUTTON_1 = (WARNING_INTERFACE << 16) | 1; // warning_interface:pausebutton_1
const PAUSEBUTTON_2 = (WARNING_INTERFACE << 16) | 2; // warning_interface:pausebutton_2
const DRAW_DISTANCE_IF_LOWER_SCRIPT = 9624; // settings_set_draw_distance_specific_if_lower
const SUGGESTED_DRAW_DISTANCE = 50;
/** option_master_volume, option_music, option_sounds, option_areasounds and what each is raised to. */
const SUGGESTED_VOLUMES = Object.freeze([[3796, 100], [168, 20], [169, 45], [872, 25]]);

const WARNINGS = Object.freeze({
  settings: Object.freeze({
    prompt: "Start The Blood Moon Rises quest?",
    attribute: "the-blood-moon-rises:suggested-settings",
    varbit: 15484, // myq6_suggested_settings
    strings: Object.freeze(["Suggested Settings",
      "Before you begin The Blood Moon Rises, you may wish to use the following recommended settings:<br><br>Master Volume - 100%<br>Music Volume - 20% or greater<br>Sound Effects Volume - 45% or greater<br>Area Sounds Volume - 25% or greater<br>Music Mode - Area<br>View Distance - 50 or greater",
      "Keep Current Settings", "<col=0dc10d>Use Suggested Settings</col>"]),
  }),
  vampyrium: Object.freeze({
    prompt: "Use the portal?",
    attribute: "the-blood-moon-rises:vampyrium-warning",
    varbit: 15483, // vampyrium_warning
    strings: Object.freeze(["Vampyrium awaits...",
      "The land of Vampyrium awaits, but before you depart, you should be aware of the following:<br><br>If you die in Vampyrium, you will respawn there with all of your items. However, these deaths are not considered safe. As such, Hardcore status will be lost.<br><br>Bank depositing is available in Vampyrium, but withdrawing is not. Because of this, you should make sure you're well equipped before your journey begins. That said, grit and perseverance will matter far more than your weapons and armour.<br><br>All the key items you need to be successful in your journey can be found while in Vampyrium. Consumable supplies such as food and potions will also be available.<br><br>If you do have to leave, you can do so by teleporting. Your Home Teleport spell will always be available.<br><br>If you do leave, the story will act as if you never did. It will instead treat your journey as having been completed without interruptions.",
      "Acknowledge", ""]),
  }),
});

/**
 * `myq6(player)` is the quest's native stage, `kept(player)` this server's own lines for a step with no recorded
 * wording, `prep(player)` the preparations' progress and `stage`/`STAGE`/`quest()` the quest's own.
 */
module.exports = function registerBooks({ api, quest, stage, STAGE, myq6, prep, kept }) {
  /** player -> { warning, npcId, npc, variant }: a warning open in place of its question. */
  const pendingWarnings = new WeakMap();

  function read(player, key) {
    const book = BOOKS[key];
    if (book) openBook(player, book.title, book.pages);
  }

  function readSarlsJournal(player) {
    const { DialogueChainBuilder, StatementDialogue } = api.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, SARLS_JOURNAL_TEXT)));
  }

  function preparationLines(player) {
    const progress = prep(player);
    if (progress.vanesculaTalkComplete && PREP_BLOCKS.every(([, done]) => done(progress))) {
      return [...PARAGRAPHS["prep-long"].current, ...PARAGRAPHS["check-in"].current];
    }
    const lines = [...PARAGRAPHS["prep-short"].current];
    for (const [id, done] of PREP_BLOCKS) if (done(progress)) lines.push("", ...PARAGRAPHS[id].struck);
    // Ours: Veliaf's first talk is the step that sends the player down to her.
    if (progress.veliafFirstTalkComplete && !progress.vanesculaTalkComplete) {
      lines.push("", ...PARAGRAPHS["dungeon-vanescula-short"].current);
    }
    return lines;
  }

  function currentLines(player, value) {
    const current = stage(player);
    if (value === 78) return PARAGRAPHS["dungeon-freed"].current;
    if (current === STAGE.PREPARATIONS && value >= 100) return preparationLines(player);
    if (current === STAGE.WYRDS) return PARAGRAPHS["ruined-building"].current;
    if (value === 164) return PARAGRAPHS["castle-end"].current;
    return kept(player);
  }

  function journal(player) {
    if (!quest().isStarted(player)) return [NOT_STARTED];
    const complete = quest().isComplete(player);
    const value = complete ? Infinity : myq6(player);
    const lines = [];
    for (const [id, from] of STRUCK_FROM) if (value >= from) lines.push(...PARAGRAPHS[id].struck);
    return complete ? [...lines, "", QUEST_COMPLETE] : [...lines, ...currentLines(player, value)];
  }

  // --- warnings

  function openWarning(player, warning) {
    const packet = player.getPacketSender();
    packet.sendInterfaceScript(MAIN_MODAL_OPEN_SCRIPT, [-1, -1]);
    packet.sendInterface(WARNING_INTERFACE);
    packet.sendInterfaceScript(WARNING_SETUP_SCRIPT, [...warning.strings]);
    packet.closeChatForPlayerAction();
  }

  /** The question a warning stands in front of: shown in its place until the warning is answered. */
  function warnBeforeQuestion(notice) {
    const player = notice?.player;
    if (!player || notice.playing?.page !== PAGE || notice.handled) return;
    const warning = Object.values(WARNINGS).find(({ prompt }) => prompt === notice.prompt);
    if (!warning || player.getAttribute(warning.attribute)) return;
    if (warning === WARNINGS.settings ? stage(player) !== STAGE.NOT_STARTED : stage(player) !== STAGE.CASTLE) return;
    notice.handled = true;
    pendingWarnings.set(player, { warning, npcId: notice.npcId, npc: notice.npc, variant: notice.playing.variant,
      stage: stage(player) });
    openWarning(player, warning);
  }

  function raiseToSuggested(player) {
    const packet = player.getPacketSender();
    const audio = player.getAudioSettings?.() ?? {};
    for (const [varpId, suggested] of SUGGESTED_VOLUMES) {
      if ((Number(audio[varpId]) || 0) >= suggested) continue;
      player.applyAudioSettingFromClient?.(varpId, suggested);
      packet.sendConfig(varpId, suggested);
    }
    packet.sendInterfaceScript(DRAW_DISTANCE_IF_LOWER_SCRIPT, [SUGGESTED_DRAW_DISTANCE]);
  }

  function answerWarning(event) {
    const { player, buttonId } = event;
    const pending = pendingWarnings.get(player);
    if (!pending) return;
    event.handled = true;
    const { warning } = pending;
    // Only the settings warning has a second button.
    if (buttonId === PAUSEBUTTON_2 && warning !== WARNINGS.settings) return;
    pendingWarnings.delete(player);
    if (stage(player) !== pending.stage) {
      player.getPacketSender().sendInterfaceRemoval();
      return;
    }
    player.setAttribute(warning.attribute, true);
    player.getPacketSender().sendVarbit(warning.varbit, 1);
    if (buttonId === PAUSEBUTTON_2) raiseToSuggested(player);
    player.getPacketSender().sendInterfaceRemoval();
    startTranscript(api, player, pending.npcId, PAGE, pending.variant, (steps) => {
      const at = steps.findIndex((step) => step?.type === "choice" && step.prompt === warning.prompt);
      return at < 0 ? [] : steps.slice(at);
    }, pending.npc ?? null);
  }

  /** The warning closed unanswered (Escape, walking, a teleport): the question is never asked. */
  function dropWarning({ player, interfaceId }) {
    if (interfaceId === WARNING_INTERFACE) pendingWarnings.delete(player);
  }

  function forgetWarning({ player }) {
    if (player) pendingWarnings.delete(player);
  }

  function sendWarningVarbits({ player }) {
    if (!player) return;
    for (const { attribute, varbit } of Object.values(WARNINGS)) {
      if (player.getAttribute(attribute)) player.getPacketSender().sendVarbit(varbit, 1);
    }
  }

  for (const { attribute } of Object.values(WARNINGS)) api.persistAttribute(attribute, false);
  api.onCustomEvent("npc-dialogue:menu", warnBeforeQuestion);
  api.onInterfaceActionButton([PAUSEBUTTON_1, PAUSEBUTTON_2], answerWarning);
  api.onCustomEvent("interface:closed", dropWarning);
  api.onPlayerLogout?.(forgetWarning);
  api.onCustomEvent("player:bootstrap-complete", sendWarningVarbits);

  return { read, readSarlsJournal, journal };
};

module.exports.STRUCK_FROM = STRUCK_FROM;
