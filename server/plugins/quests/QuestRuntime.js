/**
 * Shared quest runtime for the quest plugins in this folder.
 *
 * A quest is a plugin: `register(api)` builds one with `registerQuest(api, {...})`
 * and wires its interactions with the normal plugin hooks. The runtime keeps the
 * per-player stage (a persisted player attribute, mirrored to the quest varp so
 * CS2 scripts see it), quest points, the side-journal quest list, the quest
 * journal overlay and the completion scroll - all built on the core dialogue
 * and packet APIs.
 *
 * Stage is the dialogue branch selector: `quest.getStage(player)` decides which
 * conversation a quest starts, and `quest.complete(player)` marks it finished.
 *
 * The dialogue entry classes come from `api.core` (no core source-path imports),
 * so quest plugins load in a plain `node dist/Server.js` process too.
 */

// Native side-journal quest list: cache CS2 owns rows, headers, sorting and filters.
const QUEST_LIST_GROUP = 399;
const QUEST_LIST_ENTRY_UID = (QUEST_LIST_GROUP << 16) | 7;
// The "Quest Points"/"Completed" header lines are rendered by cache CS2 scripts
// (1356/5995) from these varps, not from interface text.
const QUEST_POINTS_TOTAL_VARBIT = 1782; // "Quest Points: X/<total>"
const QUESTS_COMPLETED_VARBIT = 6347; // "Completed: <n>/<total>"
const QUESTS_TOTAL_VARBIT = 11877;
const MINIQUESTS_COMPLETED_VARBIT = 14162;
const QUEST_LIST_ENTRY_FLAGS = 0x3e; // Native OP1–5 (RSProx4267); Pin journal/OP6 is dormant.

// Quest journal overlay (xrsps client/common/ui constants).
const JOURNAL_GROUP = 119;
const JOURNAL_TITLE_CHILD = 5;
// The text layer the line widgets hang under (InterfaceID.Questjournal.TEXTLAYER, 119:6).
const JOURNAL_TEXTLAYER_CHILD = 6;
const JOURNAL_TEXTLAYER = (JOURNAL_GROUP << 16) | JOURNAL_TEXTLAYER_CHILD;
/** Mount type of an interface that walking and other clicks leave open (IF_OPENSUB). */
const OVERLAY = 1;
/** The event mask bit that makes a component a pause button (IF_SETEVENTS). */
const PAUSE_BUTTON = 1 << 0;
const JOURNAL_CLOSE_CHILD = 8;
const JOURNAL_SWITCH_CHILD = 9;
const JOURNAL_FIRST_LINE_CHILD = 11;
const VARP_QJ_LINES = 4398;
const SCRIPT_QJ_RESET = 5240;
const SCRIPT_QJ_SCROLL = 2523;
// Journal text is navy, names and places dark red; the line widgets default to black.
const JOURNAL_TEXT_COLOUR = "<col=000080>";
/** The dark red of a journal's key words (the client's @qj_highlight@). */
const JOURNAL_HIGHLIGHT_COLOUR = "<col=800000>";
/** latest_quest_journal: the quest table row of the journal or overview last opened. */
const LATEST_QUEST_JOURNAL_VARP = 3679;

// Quest overview (questjournal_overview), opened for quests not started yet. Its setup script
// draws the start point, difficulty, length, requirements and recommendations from the quest's
// cache row; the server sends only the start sentence.
const OVERVIEW_GROUP = 782;
const OVERVIEW_UNIVERSE = (OVERVIEW_GROUP << 16) | 1;
const OVERVIEW_INNER = (OVERVIEW_GROUP << 16) | 2;
const OVERVIEW_SCROLL = (OVERVIEW_GROUP << 16) | 3;
const OVERVIEW_CONTAINER = (OVERVIEW_GROUP << 16) | 4;
const OVERVIEW_TITLE = (OVERVIEW_GROUP << 16) | 5;
const OVERVIEW_CONTENT_OUTER = (OVERVIEW_GROUP << 16) | 6;
const OVERVIEW_CONTENT_INNER = (OVERVIEW_GROUP << 16) | 7;
const OVERVIEW_SCROLLBAR = (OVERVIEW_GROUP << 16) | 8;
const OVERVIEW_CLOSE = (OVERVIEW_GROUP << 16) | 9;
/** The setup script's "Show on Map" line is the second child it creates in content_inner. */
const OVERVIEW_SHOW_ON_MAP_SLOT = 1;
const SCRIPT_QJ_OVERVIEW_SETUP = 6821;
const attachRecentQuests = require("./Recent.QuestRuntime");
/** "I can start this quest by " is written by the setup script; the file holds the rest. */
const START_TEXT = require("./data/quest-start-text.json");
const START_SENTENCE = /^I can start this (?:mini)?quest by (.+)$/;
/** A colour tag a journal line opens on, before "I can start this quest by". */
const LEADING_COLOUR = /^\s*<col=[0-9a-f]{6}>/i;

// "Show on Map": the world map, marking the quest's start (script3331 on worldmap:map_noclick).
const WORLD_MAP_NOCLICK = (595 << 16) | 3;
const SCRIPT_WORLD_MAP_MARK = 3331;

// Completion scroll.
const COMPLETED_GROUP = 153;
const COMPLETED_TITLE_CHILD = 3;
const COMPLETED_NAME_CHILD = 4;
const COMPLETED_REWARD_ITEM_CHILD = 5;
const COMPLETED_POINTS_CHILD = 6;
const COMPLETED_FIRST_LINE_CHILD = 8;
const COMPLETED_LINE_COUNT = 8;
const COMPLETED_CLOSE_CHILD = 16;

// Gameframe floater overlay target (ViewportEnumService FLOATER_OVERLAY).
const FLOATER_OVERLAY_UID = (161 << 16) | 18;

const QUEST_POINTS_VARP = 101;
const QUEST_COMPLETE_JINGLE = 238;
const QUEST_POINTS_ATTRIBUTE = "quest.points";
/** Keys of the quests completed with `experience: false`, whose later XP claims pay nothing. */
const EXPERIENCE_WITHHELD_ATTRIBUTE = "quest.experience-withheld";

// Client quest list statuses.
const { listQuest, sameListing, metadata, questMetadata, nativeQuestIndex, questRowById } = require("./QuestList.QuestRuntime");
const { openRating, registerRating, RATING_BUTTONS } = require("./Rating.QuestRuntime");
const { restoreAtCompletion } = require("./Completion.QuestRuntime");
const quests = [];
const sentQuestEvents = new WeakMap();
const openBooks = new WeakMap();
const BOOK_GROUP = 392;
const BOOK_CLOSE = (BOOK_GROUP << 16) | 7;
const BOOK_PREVIOUS = (BOOK_GROUP << 16) | 75;
const BOOK_NEXT = (BOOK_GROUP << 16) | 77;
/** pagepos: the left page of the open spread, 0, 2, 4 ... */
const BOOK_PAGE_VARP = 334;
/** human_readbook_turnright/left with readbook_spotanim_turnright/left at height 92 (ticks 359, 368). */
const BOOK_TURN_RIGHT = { animation: 3140, graphic: 548 };
const BOOK_TURN_LEFT = { animation: 3141, graphic: 549 };
const BOOK_TURN_GRAPHIC_HEIGHT = 92;
/** human_readbook: the reader holds the book open while it is up. */
const BOOK_READ_ANIMATION = 1350;
/** busy: set while the book is open, cleared when it closes. */
const BUSY_VARBIT = 12393;
/** longscroll (625) and longscroll_setup (418): a scroll's title and its <br>-joined lines. */
const LONGSCROLL_GROUP = 625;
const LONGSCROLL_SETUP_SCRIPT = 418;
const openScrolls = new WeakSet();
const READING_ANIMATIONS = new Set([BOOK_READ_ANIMATION, BOOK_TURN_RIGHT.animation, BOOK_TURN_LEFT.animation]);
// indexed_book (680): the two-page book with a contents page (RSProx capture of Atlax's Diary).
const INDEXED_BOOK_GROUP = 680;
const INDEXED_BOOK = {
  title: 6, leftNumber: 10, rightNumber: 11, indexJump: 9, previous: 108, next: 110,
  left: { model: 13, text: 45, index: 77 },
  right: { model: 29, text: 61, index: 93 },
};
const INDEXED_BOOK_LINES = 15;
const indexedUid = (child) => (INDEXED_BOOK_GROUP << 16) | child;
const INDEXED_BOOK_BUTTONS = [INDEXED_BOOK.previous, INDEXED_BOOK.next, INDEXED_BOOK.indexJump,
  ...Array.from({ length: INDEXED_BOOK_LINES }, (_, line) => INDEXED_BOOK.left.index + line),
  ...Array.from({ length: INDEXED_BOOK_LINES }, (_, line) => INDEXED_BOOK.right.index + line)].map(indexedUid);
let widgetsRegistered = false;
let coreApi = null;
/** The plugin api the shared widgets were wired with, for the overview's "quest:closed". */
let widgetsApi = null;

function stageAttribute(questKey) {
  return `quest.${questKey}.stage`;
}


// ============================================================================
// Quest list / journal / completion widgets
// ============================================================================

/** Native quest children are stable cache identities. Reapply events when 399 remounts. */
function sendQuestList(player, forceEvents = false) {
  const ids = [...metadata(coreApi?.CacheDefinitions).values()].map(row => row.id?.[0]).filter(Number.isInteger);
  const max = Math.max(-1, ...ids);
  const previous = sentQuestEvents.get(player);
  if (max >= 0 && (forceEvents || previous !== max)) {
    player.getPacketSender().sendInterfaceFlagsRange(QUEST_LIST_ENTRY_UID, 0, max, QUEST_LIST_ENTRY_FLAGS);
    sentQuestEvents.set(player, max);
  }
  sendQuestHeaderStats(player);
}

/**
 * The "Quest Points: X/Y" and "Completed: X/Y" header lines on both the quest
 * list (399) and character summary (712) are rendered by cache CS2 scripts
 * (1356/5995/3310) from these varps; interface text writes are overwritten.
 */
function sendQuestHeaderStats(player) {
  const all = [...metadata(coreApi?.CacheDefinitions).values()].filter(row => row.release_type?.[0] !== 0);
  const main = all.filter(row => (row.type?.[0] ?? 0) === 0 && !row.parent_quest?.length);
  const packet = player.getPacketSender();
  const completed = type => quests.filter(quest => {
    const row = questMetadata(quest, coreApi?.CacheDefinitions);
    const value = quest.varbitId !== undefined ? packet.getVarbit?.(quest.varbitId) : packet.getVarp?.(quest.varpId);
    const end = row?.endstate?.[0];
    return row && (row.type?.[0] ?? 0) === type && !row.parent_quest?.length
      && Number.isInteger(value) && Number.isInteger(end) && end >= 0 && value >= end;
  }).length;
  // Earned QP remains the saved gameplay value. Native maximum/counts describe the cache list.
  packet.sendConfig(QUEST_POINTS_VARP, Number(player.getAttribute(QUEST_POINTS_ATTRIBUTE)) || 0);
  // Rev 242 renamed the column `questpoints` to `questpoints_override` (same values).
  const questPoints = row => Number((row.questpoints_override ?? row.questpoints)?.[0] ?? 0);
  packet.sendVarbit(QUEST_POINTS_TOTAL_VARBIT, all.reduce((sum, row) => sum + questPoints(row), 0));
  packet.sendVarbit(QUESTS_COMPLETED_VARBIT, completed(0));
  packet.sendVarbit(QUESTS_TOTAL_VARBIT, main.length);
  packet.sendVarbit(MINIQUESTS_COMPLETED_VARBIT, completed(1));
}

/**
 * Players whose login hooks are running: player -> whether a refresh was asked for. Nearly
 * every quest refreshes the list from its login hook, so a login rebuilt and sent the whole
 * list about 140 times; it is sent once instead, after the login bootstrap.
 */
const loginQuestLists = new WeakMap();

/** Sends the quest list and its row flags; call when the quest tab (re)mounts. */
function refreshQuestList(player, forceEvents = false) {
  if (loginQuestLists.has(player)) {
    loginQuestLists.set(player, true);
    return;
  }
  sendQuestList(player, forceEvents);
}

/** Login started: hold quest list refreshes until the bootstrap completes. */
function holdLoginQuestList({ player }) {
  loginQuestLists.set(player, false);
}

/** Login bootstrap done: send the held quest list once, if anything asked for it. */
function sendLoginQuestList({ player }) {
  const requested = loginQuestLists.get(player);
  loginQuestLists.delete(player);
  // Restore post-bootstrap quest varps before deriving native completion counts.
  sendQuestVarps({ player });
  if (requested) sendQuestList(player, true);
}

/** A login that ends before its bootstrap leaves no hold behind. */
function releaseLoginQuestList({ player }) {
  loginQuestLists.delete(player);
  sentQuestEvents.delete(player);
}

function refreshQuestRequirements({ player }) {
  refreshQuestList(player);
}

function journalLines(quest, player, row) {
  return typeof quest.buildJournal === "function" ? quest.buildJournal(player, quest, { row }) : [];
}

function openJournalById(player, id) {
  const quest = nativeQuestIndex(quests, coreApi?.CacheDefinitions).get(id);
  if (quest) openJournal(player, quest, questRowById(id, coreApi?.CacheDefinitions));
}

/**
 * Whether the quest list's "Read journal" opens anything for this quest table id (the cache's
 * `id` column): a released quest that tsps defines, or one it has start text for.
 */
function hasQuestJournal(id) {
  const row = questRowById(id, coreApi?.CacheDefinitions);
  if (!row || row.release_type?.[0] === 0) return false;
  return nativeQuestIndex(quests, coreApi?.CacheDefinitions).has(id) || Boolean(START_TEXT[row.displayname?.[0]]);
}

/** The quest list's "Read journal" by quest table id, for other interfaces that link to a quest. */
function openQuestJournal(player, id) {
  questListAction({ player, slot: id, opId: 2 });
}

/** Native row ops and identities, shared unchanged by the browser and Gateway. */
function questListAction({ player, slot, opId, action }) {
  const op = opId ?? action ?? 2;
  if (op < 1 || op > 5) return; // Pin journal is not enabled by live OP1–5 events.
  const row = questRowById(slot, coreApi?.CacheDefinitions);
  if (!row || row.release_type?.[0] === 0) return;
  if (op === 3) {
    showQuestStartOnMap(player, row);
    return;
  }
  if (op === 4 || op === 5) {
    // RSProx3072: OP5 -> wiki_lookup("Search", "", "", "", "<name>/Quick guide").
    const name = String(row.displayname?.[0] ?? "");
    if (name) player.getPacketSender().sendInterfaceScript(3300, ["Search", "", "", "", name + (op === 5 ? "/Quick guide" : "")]);
    return;
  }
  // A journal or overview takes the place of whatever is open: a chat, a scroll, a book, the bank. While a scene
  // holds its chat box the click does nothing (server/docs/dialogue-click-close.md, "Quest list rows").
  if (player.getPacketSender().isChatboxHeld?.()) return;
  player.closeInterruptibleInterfaces?.();
  const quest = nativeQuestIndex(quests, coreApi?.CacheDefinitions).get(slot);
  let start = START_TEXT[row.displayname?.[0]];
  if (op === 1 && !start && quest) {
    // View info always uses the unstarted journal, without changing the saved stage.
    const view = new Proxy(player, {
      get(target, key) {
        if (key === "getAttribute") return name => name === stageAttribute(quest.key) ? 0 : target.getAttribute(name);
        const value = Reflect.get(target, key, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    start = startSentence(row, journalLines(quest, view, row));
  }
  if (op === 1 && start) {
    openOverview(player, { name: row.displayname[0] }, row, start);
  } else if (quest) {
    openJournal(player, quest, row);
  } else if (start) {
    openOverview(player, { name: row.displayname[0] }, row, start);
  }
}


/**
 * A journal line as live OSRS sends it: navy text, with each highlight returning to navy rather
 * than to the widget's black. Crossed-out lines and the red "QUEST COMPLETE!" keep their own, and
 * a line already opening on navy gets no second one: live never doubles it ("<col=000080><col=000080>"
 * is in no RSProx journal; 235/3344's Mage Arena charge lines open on one navy tag).
 */
function journalText(line, quest = null) {
  const text = String(line ?? "");
  // A quest whose lines were copied from a capture sends them as live wrote each one: a wrapped
  // line that opens on a highlight sometimes carries the navy tag first and sometimes doesn't
  // (local 1001343's Below Ice Mountain journal has both).
  if (quest?.journalAsSent) return text;
  if (!text || text.startsWith("<str>") || text.includes("<col=ff0000>")) return text;
  const opening = text.startsWith(JOURNAL_TEXT_COLOUR) ? "" : JOURNAL_TEXT_COLOUR;
  return opening + text.replace(/<\/col>/g, JOURNAL_TEXT_COLOUR);
}

/**
 * The journal widgets a quest's guide reads, for a snapshot with no client attached. Live sends
 * these when the journal opens (openJournal); a headless evaluation never opens it, so a guide
 * whose conditions are WidgetTextRequirements (Clock Tower's sync, its cog steps) would see
 * nothing and report the route unsupported.
 */
function journalWidgets(quest, player) {
  // A quest with no journal of its own has nothing for a guide to read; leave the snapshot alone.
  if (typeof quest.buildJournal !== "function") return [];
  // The lines are the text layer's static children, as live mounts them: guides read placed-cog
  // and other progress lines with WidgetTextRequirement(TEXTLAYER, checkChildren = true), which
  // walks getStaticChildren() and never looks at a line widget on its own.
  return [
    { id: (JOURNAL_GROUP << 16) | JOURNAL_TITLE_CHILD, text: `<col=7f0000>${quest.name}</col>` },
    {
      id: (JOURNAL_GROUP << 16) | JOURNAL_TEXTLAYER_CHILD,
      staticChildren: journalLines(quest, player).map((line, index) => ({
        id: (JOURNAL_GROUP << 16) | (JOURNAL_FIRST_LINE_CHILD + index),
        text: journalText(line, quest),
      })),
    },
  ];
}

/**
 * How the overview says the quest starts, after "I can start this quest by": from the data file
 * (Wiki journal transcripts and live captures), else from the quest's own not-started journal
 * line, which may wrap over several lines. That line may open on its own colour tag (navy, as live
 * writes journal lines); the setup script colours the sentence itself. Null when neither has one.
 */
function startSentence(row, lines) {
  const known = START_TEXT[row.displayname?.[0]];
  if (known) return known;
  const plain = (line) => String(line ?? "").replace(/<[^>]*>/g, "");
  const coloured = (line) => String(line ?? "").replace(/@qj_normal@/g, JOURNAL_TEXT_COLOUR)
    .replace(/@qj_highlight@/g, JOURNAL_HIGHLIGHT_COLOUR);
  const bare = (line) => coloured(line).replace(LEADING_COLOUR, "");
  const first = lines.findIndex((line) => START_SENTENCE.test(bare(line)));
  if (first < 0) return null;
  let last = first;
  while (last < lines.length - 1 && !/[.!?]\s*$/.test(plain(lines[last])) && plain(lines[last + 1])) last++;
  const sentence = bare(lines.slice(first, last + 1).map(coloured).join(" ").replace(/\s+/g, " ").trim())
    .replace(/<\/col>/g, JOURNAL_TEXT_COLOUR)
    // A tag followed by another (a wrapped line opening on its own colour) is never seen.
    .replace(/<col=[0-9a-f]{6}>(\s*)(<col=[0-9a-f]{6}>)/gi, "$2$1");
  // Nor one repeating the colour already in effect (navy where a wrapped line reopens on it).
  let current = JOURNAL_TEXT_COLOUR;
  const tidy = sentence.replace(/<col=[0-9a-f]{6}>/gi, (tag) => {
    if (tag.toLowerCase() === current) return "";
    current = tag.toLowerCase();
    return tag;
  });
  return START_SENTENCE.exec(tidy)[1];
}

/** Players' open quest overview: player -> the quest's cache row, for "Show on Map". */
const openOverviews = new WeakMap();

/** What the overview adds for a quest the world keeps shut; the wording is ours. */
function closedNote(player, name) {
  const key = questNamed(name)?.key;
  return key && questClosed(widgetsApi, player, key) ? " It can't be started on this world." : "";
}

function openOverview(player, quest, row, start) {
  endJournalSelector(player);
  const packet = player.getPacketSender();
  const updater = player.getFrameUpdater?.();
  const combatLevel = player.getSkillManager?.()?.getCombatLevel?.() ?? 3;
  packet.sendConfig(LATEST_QUEST_JOURNAL_VARP, row.rowId);
  packet.sendSubInterface(FLOATER_OVERLAY_UID, OVERVIEW_GROUP, 0);
  updater?.clear?.(OVERVIEW_TITLE);
  packet.sendString(`<col=7f0000>${quest.name}</col>`, OVERVIEW_TITLE);
  packet.sendInterfaceFlagsRange(OVERVIEW_CONTENT_INNER, OVERVIEW_SHOW_ON_MAP_SLOT, OVERVIEW_SHOW_ON_MAP_SLOT, 1 << 1);
  packet.sendInterfaceScript(SCRIPT_QJ_OVERVIEW_SETUP, [
    row.rowId, start + closedNote(player, quest.name), OVERVIEW_UNIVERSE, OVERVIEW_CONTENT_INNER, OVERVIEW_CONTENT_OUTER,
    OVERVIEW_SCROLLBAR, OVERVIEW_INNER, OVERVIEW_CONTAINER, OVERVIEW_SCROLL, combatLevel,
  ]);
  openOverviews.set(player, row);
}

/** "Show on Map" in the overview: the world map, with the quest's start point marked. */
function showQuestStartOnMap(player, row) {
  const start = row?.startcoord?.[0];
  if (!Number.isInteger(start) || start < 0) return;
  const packet = player.getPacketSender();
  if (!packet.isWorldMapOpen()) packet.toggleWorldMap();
  packet.sendInterfaceScript(SCRIPT_WORLD_MAP_MARK, [WORLD_MAP_NOCLICK, start, row.mapelement?.[0] ?? -1]);
}

function showStartOnMap({ player, slot }) {
  if (slot === OVERVIEW_SHOW_ON_MAP_SLOT) showQuestStartOnMap(player, openOverviews.get(player));
}

/**
 * The quest list's "Read journal": the overview for a quest not started yet (as live OSRS opens
 * it), otherwise the journal (119) with the quest's progress lines. `latest` is the row the player opened,
 * when a choice there led to this one (selectJournal).
 */
function openJournal(player, quest, row = questMetadata(quest, coreApi?.CacheDefinitions), latest = row) {
  const lines = journalLines(quest, player, row);
  if (row && !quest.isStarted(player)) {
    const start = startSentence(row, lines);
    if (start) {
      openOverview(player, { name: row.displayname?.[0] ?? quest.name }, row, start);
      return;
    }
    // A quest that asks for it (`hideEmptyJournal`: The Enchanted Key before Making History) opens
    // nothing while it has no start text and no journal lines, rather than an empty journal.
    if (quest.hideEmptyJournal && lines.length === 0) return;
  }
  const selector = row && quest.journalSelector?.(player, quest, { row });
  if (selector) {
    openJournalSelector(player, quest, row, selector);
    return;
  }
  endJournalSelector(player);
  const packet = player.getPacketSender();
  const updater = player.getFrameUpdater?.();
  // The client remounts the interface blank, but the sender's per-widget text
  // cache still holds the previous open's lines; forget them so they re-send.
  const setText = (uid, text) => {
    updater?.clear?.(uid);
    packet.sendString(String(text ?? ""), uid);
  };
  if (latest) packet.sendConfig(LATEST_QUEST_JOURNAL_VARP, latest.rowId);
  packet.sendConfig(VARP_QJ_LINES, lines.length);
  packet.sendSubInterface(FLOATER_OVERLAY_UID, JOURNAL_GROUP, 0);
  packet.sendInterfaceFlagsRange((JOURNAL_GROUP << 16) | JOURNAL_CLOSE_CHILD, -1, -1, 1 << 1);
  packet.sendInterfaceFlagsRange((JOURNAL_GROUP << 16) | JOURNAL_SWITCH_CHILD, -1, -1, 1 << 1);
  packet.sendInterfaceScript(SCRIPT_QJ_RESET, []);
  setText((JOURNAL_GROUP << 16) | JOURNAL_TITLE_CHILD, `<col=7f0000>${row?.displayname?.[0] ?? quest.name}</col>`);
  lines.forEach((line, index) => {
    setText((JOURNAL_GROUP << 16) | (JOURNAL_FIRST_LINE_CHILD + index), journalText(line, quest));
  });
  packet.sendInterfaceScript(SCRIPT_QJ_SCROLL, [0, lines.length]);
}

/** Players choosing which part of a quest to read: player -> { quest, row, rows } (openJournalSelector). */
const openSelectors = new WeakMap();

/**
 * A journal that asks which part of the quest to read (Recipe for Disaster's council portraits), as live
 * opens it (RFD-Start ticks 1186-1216, all eight; RFD-MountainDwarf ticks 296-300): the journal as an overlay with
 * no lines, the cache script that draws the choices in the text layer, a pause button on each, and busy until one
 * is picked. `selector` is what the quest's `journalSelector(player, quest, { row })` returned:
 * `script`, and `rows`, the quest table display name each choice opens, by slot.
 */
function openJournalSelector(player, quest, row, { script, rows }) {
  const packet = player.getPacketSender();
  packet.sendConfig(LATEST_QUEST_JOURNAL_VARP, row.rowId);
  packet.sendConfig(VARP_QJ_LINES, 0);
  packet.sendSubInterface(FLOATER_OVERLAY_UID, JOURNAL_GROUP, OVERLAY);
  packet.sendInterfaceFlagsRange((JOURNAL_GROUP << 16) | JOURNAL_CLOSE_CHILD, -1, -1, 1 << 1);
  packet.sendInterfaceScript(SCRIPT_QJ_RESET, []);
  player.getFrameUpdater?.()?.clear?.((JOURNAL_GROUP << 16) | JOURNAL_TITLE_CHILD);
  packet.sendString(`<col=7f0000>${row.displayname[0]}</col>`, (JOURNAL_GROUP << 16) | JOURNAL_TITLE_CHILD);
  packet.sendInterfaceScript(script, []);
  packet.sendInterfaceFlagsRange(JOURNAL_TEXTLAYER, 0, rows.length - 1, PAUSE_BUTTON);
  openSelectors.set(player, { quest, row, rows });
  packet.sendVarbit(BUSY_VARBIT, 1);
}

/**
 * The choice is made, or its journal was closed or replaced. Ours on a close: live leaves busy at 1 there (RFD-Start
 * ticks 1026-1032) and no recording shows what ends it without a pick, so ending it here keeps it from sticking.
 */
function endJournalSelector(player) {
  if (openSelectors.delete(player)) player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
}

/** A click on a choice: its pause button resumes with the slot. latest_quest_journal stays on the row clicked first. */
function selectJournal(event) {
  const { player } = event;
  const open = openSelectors.get(player);
  const name = open?.rows[event.slot ?? event.action];
  const row = name && questMetadata({ name }, coreApi?.CacheDefinitions);
  if (row) openJournal(player, open.quest, row, open.row);
}

/** Another floater (the world map, or ::staff's own journal) took the selector's place. */
function endReplacedSelector({ player, targetUid }) {
  if (targetUid === FLOATER_OVERLAY_UID) endJournalSelector(player);
}

/** By name, so `interface:closed` ends a selector; ::staff shares this close button and may take the click first. */
function closeJournal({ player }) {
  player.getPacketSender().closeInterface(JOURNAL_GROUP);
}

/** The scroll's reward groups after the quest points, in live's usual order unless a quest sets its own. */
const DEFAULT_REWARD_ORDER = ["xp", "item", "other"];

function rewardLines(quest, player) {
  const lines = ["You are awarded:"];
  // A quest whose scroll live words its own way (The Fremennik Trials: "2,800 XP each in ...").
  if (Array.isArray(quest.rewardText)) return [...lines, ...quest.rewardText].slice(0, COMPLETED_LINE_COUNT);
  const points = quest.questPoints || 0;
  lines.push(`${points} Quest Point${points === 1 ? "" : "s"}`);
  const groups = {
    xp: (quest.xpRewards ?? []).map((reward) => `${reward.amount.toLocaleString("en-US")} ${reward.label} XP`),
    item: quest.rewardItemLabel ? [quest.rewardItemLabel] : [],
    // A function of the player for a scroll that names what this player got (Daddy's Home: a house, or 1,000 coins).
    other: (typeof quest.otherRewards === "function" ? quest.otherRewards(player) : quest.otherRewards) ?? [],
  };
  for (const group of quest.rewardOrder ?? DEFAULT_REWARD_ORDER) lines.push(...(groups[group] ?? []));
  return lines.slice(0, COMPLETED_LINE_COUNT);
}

/** The key of the quest whose completion scroll each player last opened (completionScrollKey). */
const completionScrolls = new WeakMap();
/** A completion scroll waiting for the open chatbox to close, by player: { quest, questPoints }. */
const pendingCompletedScrolls = new WeakMap();
/** Players whose completion rewards are being applied just before their completion scroll opens. */
const preparingCompletionScrolls = new WeakSet();
/** The cycle a player closed their completion scroll by its button, until its IF_CLOSE is in. */
const scrollButtonCloses = new WeakMap();
/** The cycle a client's IF_CLOSE closed the completion scroll, until the button it came with is in. */
const scrollClientCloses = new WeakMap();
/** Players whose last completion scroll had the rating box beside it. */
const ratedScrolls = new WeakSet();
/** What a quest does once its completion scroll is closed ({ run, asked }: whether the player closed it). */
const afterScrolls = new WeakMap();

/**
 * Runs `run` as the player closes the completion scroll that is opening: by its button, the rating box's or Escape. One
 * who walks off, teleports, dies or logs out instead misses it.
 */
function afterCompletionScroll(player, run) {
  afterScrolls.set(player, { run, asked: false });
}

function askScrollClosed({ player }) {
  const after = afterScrolls.get(player);
  if (after && player.getInterfaceId?.() === COMPLETED_GROUP) after.asked = true;
}

/** "interface:close": the official client sends IF_CLOSE first and the button second, a turn later at most. */
function clientClosesScroll(event) {
  if (event.player.getInterfaceId?.() === COMPLETED_GROUP) scrollClientCloses.set(event.player, coreApi.World.getProcessCycle());
  askScrollClosed(event);
}

function completionScrollClosed({ player, interfaceId }) {
  if (interfaceId !== COMPLETED_GROUP) return;
  const after = afterScrolls.get(player);
  afterScrolls.delete(player);
  if (after?.asked) player.getPacketSender().afterInterfaceRemoval(() => {
    if (player.isRegistered() && !player.isDyingReturn() && player.getInterfaceId() < 0) after.run();
  });
}

/**
 * Which quest's completion scroll the player has (or last had) open: a quest that acts once its
 * scroll closes checks this, so another quest's scroll, or a completion without one, is not taken
 * for its own.
 */
function completionScrollKey(player) {
  return completionScrolls.get(player) ?? null;
}

function openCompletedScroll(player, quest, questPoints) {
  const packet = player.getPacketSender();
  completionScrolls.set(player, quest.key);
  scrollClientCloses.delete(player);
  const updater = player.getFrameUpdater?.();
  const setText = (uid, text) => {
    updater?.clear?.(uid);
    packet.sendString(String(text ?? ""), uid);
  };
  packet.sendInterfaceRemoval();
  // Live opens the scroll with toplevel_mainmodal_open [-1, -1] (Observatory Quest capture
  // 20261110T110141-5ab63b4 tick 1644): the main modal's backdrop goes back to none, so one an
  // earlier modal set (the telescope's black [0, 0], tick 1606) doesn't show around the scroll.
  packet.sendInterfaceScript(2524, [-1, -1]);
  packet.sendInterface(COMPLETED_GROUP);
  packet.sendInterfaceFlagsRange((COMPLETED_GROUP << 16) | COMPLETED_CLOSE_CHILD, -1, -1, 1 << 1);
  setText((COMPLETED_GROUP << 16) | COMPLETED_TITLE_CHILD, "Congratulations!");
  // `scrollTitle`: the quest's own words where live has them ("You have solved the Murder Mystery!").
  setText((COMPLETED_GROUP << 16) | COMPLETED_NAME_CHILD, quest.scrollTitle ?? `You have completed ${quest.name}!`);
  const scrollItemId = typeof quest.scrollItemId === "function"
    ? quest.scrollItemId(player)
    : quest.scrollItemId ?? quest.rewardItemId;
  if (scrollItemId !== undefined) {
    // `scrollItemZoom`: the model's recorded zoom, when live sets one (Recipe for Disaster: 400).
    packet.sendItemOnInterfaces((COMPLETED_GROUP << 16) | COMPLETED_REWARD_ITEM_CHILD, scrollItemId, quest.scrollItemZoom ?? 1);
    // `scrollItemPosition`: where live places the model for this quest (if_setposition), when captured.
    const position = quest.scrollItemPosition;
    if (position) packet.sendInterfacePosition?.((COMPLETED_GROUP << 16) | COMPLETED_REWARD_ITEM_CHILD, position[0], position[1]);
  }
  setText((COMPLETED_GROUP << 16) | COMPLETED_POINTS_CHILD, `Quest points: ${questPoints}`);
  const lines = rewardLines(quest, player);
  for (let i = 0; i < COMPLETED_LINE_COUNT; i++) {
    setText((COMPLETED_GROUP << 16) | (COMPLETED_FIRST_LINE_CHILD + i), lines[i] ?? "");
  }
  if (openRating(player, quest, coreApi?.CacheDefinitions)) ratedScrolls.add(player);
}

/**
 * True while the player has a chatbox up: a running dialogue or a multi-option prompt.
 * Stale dialogue-manager entries after a close are harmless here only because
 * sendInterfaceRemoval resets the manager before this ever sees them.
 */
function chatboxOpen(player) {
  const prompt = coreApi?.MultiChatboxPrompt?.getPending?.(player) ?? null;
  return player.getDialogueManager?.()?.isActive?.() === true || prompt !== null;
}

/**
 * Completion scroll entry point. Rewards, jingle and message fire immediately in
 * complete(); when no chatbox is open the scroll opens immediately too, in the same
 * tick. During a conversation the hand-in dialogue closes the interface right after
 * the action returns (sendInterfaceRemoval), which would wipe a scroll opened inside
 * it, so the scroll waits for that close: the sender's after-removal queue opens it
 * once the turn's interface changes have settled (still that tick), with a one-tick
 * poll fallback for callers whose chatbox is not a real packet sender. A player who
 * logs out while waiting gets no scroll.
 */
function showCompletedScroll(player, quest, questPoints) {
  if (player.isRegistered?.() === false) return;
  if (!chatboxOpen(player)) {
    pendingCompletedScrolls.delete(player);
    openCompletedScroll(player, quest, questPoints);
    return;
  }
  const pending = { quest, questPoints };
  pendingCompletedScrolls.set(player, pending);
  const sender = player.getPacketSender?.();
  if (typeof sender?.afterInterfaceRemoval === "function") {
    sender.afterInterfaceRemoval(() => openPendingCompletedScroll(player));
  }
  const { CountdownTask, TaskManager } = coreApi ?? {};
  if (!CountdownTask || !TaskManager) {
    if (typeof sender?.afterInterfaceRemoval !== "function") {
      pendingCompletedScrolls.delete(player);
      openCompletedScroll(player, quest, questPoints);
    }
    return;
  }
  const poll = () => TaskManager.submit(
    new CountdownTask(player, 1, () => {
      if (pendingCompletedScrolls.get(player) !== pending) return;
      if (player.isRegistered?.() === false) {
        pendingCompletedScrolls.delete(player);
        return;
      }
      if (chatboxOpen(player)) {
        poll();
        return;
      }
      pendingCompletedScrolls.delete(player);
      openCompletedScroll(player, quest, questPoints);
    })
  );
  poll();
}

/** Open a completion scroll queued behind a chatbox once its interface removal has run. */
function openPendingCompletedScroll(player) {
  const pending = pendingCompletedScrolls.get(player);
  if (!pending) return;
  if (chatboxOpen(player)) {
    const sender = player.getPacketSender?.();
    if (typeof sender?.afterInterfaceRemoval === "function") {
      sender.afterInterfaceRemoval(() => openPendingCompletedScroll(player));
    }
    return;
  }
  pendingCompletedScrolls.delete(player);
  if (player.isRegistered?.() === false) return;
  openCompletedScroll(player, pending.quest, pending.questPoints);
}

/**
 * skill-level-up:hold: live keeps a quest reward's level-up (message, graphic and pop-up)
 * back while its completion scroll is being opened, queued or up, announcing it the tick
 * after the player closes the scroll (rsprox 243/921981 t795->t797->t798, 922261
 * t714->t716->t717, 922415 t679->t681->t682).
 */
function holdLevelUpForCompletionScroll(request) {
  const player = request?.player;
  if (!player) return;
  if (preparingCompletionScrolls.has(player) || pendingCompletedScrolls.has(player)
    || player.getInterfaceId?.() === COMPLETED_GROUP) request.hold = true;
}

/**
 * The scroll's button also sends IF_CLOSE. Live's client sends that first (rsprox 243/1003231 t1309); the web client
 * defers if_close to the end of the script, so it comes after the button, when the conversation the scroll held back may
 * already be up. That close was the scroll's, not the conversation's or the menu's.
 */
function keepTalkAfterScroll(event) {
  const { player } = event;
  const cycle = scrollButtonCloses.get(player);
  if (cycle === undefined) return;
  scrollButtonCloses.delete(player);
  if (coreApi.World.getProcessCycle() - cycle <= 1 && player.getInterfaceId?.() !== COMPLETED_GROUP
    && chatboxOpen(player)) event.handled = true;
}

/**
 * quest:is-complete / quest:is-started { player, key | name, complete | started }: answered for
 * quests registered here, by each quest's own stage values, looked up by key or (as the cache's
 * music unlock hints name them) by name. An unknown quest is left unanswered (null).
 */
function requestedQuest(request) {
  if (request?.key !== undefined) return quests.find((entry) => entry.key === request.key);
  return request?.name === undefined ? undefined : questNamed(request.name);
}

function answerIsComplete(request) {
  const quest = requestedQuest(request);
  if (quest && request.player) request.complete = quest.isComplete(request.player);
}

function answerIsStarted(request) {
  const quest = requestedQuest(request);
  if (quest && request.player) request.started = quest.isStarted(request.player);
}

/**
 * "quest:closed" { player, key, closed }: whether a world mode keeps the quest from being started (the leagues
 * have no Sailing, so none of its quests). Asked only before a start; a quest under way goes on.
 */
function questClosed(api, player, key) {
  const request = { player, key, closed: false };
  api?.emitCustomEvent?.("quest:closed", request);
  return request.closed === true;
}

function answerGetStage(request) {
  const quest = requestedQuest(request);
  if (quest && request.player) request.stage = quest.getStage(request.player);
}

/** A shop version named after a quest: "Fremennik Isles", "After Lunar Diplomacy", "Before Contact!". */
const QUEST_SHOP_VERSION = /\((?:(After|During|Before) )?([^()]+)\)$/;

/** Case, a leading "The" and punctuation don't count: "Another Slice of H.A.M" is "Another Slice of H.A.M.". */
const plainQuestName = (text) => String(text).toLowerCase().replace(/^the\s+/, "").replace(/[^a-z0-9]+/g, " ").trim();
// Quests by plain name, rebuilt when one registers (quests are only ever added). Every
// "quest:is-complete" question used to normalise every quest's name: about 5 s per minute of
// logins with hundreds of players online. The first registered quest keeps a shared name.
let questsByPlainName = new Map();
let questsIndexed = 0;
function questNamed(name) {
  if (questsIndexed !== quests.length) {
    questsByPlainName = new Map();
    for (const quest of quests) {
      const key = plainQuestName(quest.name);
      if (!questsByPlainName.has(key)) questsByPlainName.set(key, quest);
    }
    questsIndexed = quests.length;
  }
  return questsByPlainName.get(plainQuestName(name));
}

function questShopVersionApplies(name, player) {
  const match = QUEST_SHOP_VERSION.exec(name);
  const quest = match && questNamed(match[2]);
  if (!quest) return false;
  if (match[1] === "Before") return !quest.isComplete(player);
  if (match[1] === "During") return quest.isStarted(player) && !quest.isComplete(player);
  return quest.isComplete(player);
}

/** npc-dialogue:shop: picks the version of a shop that the player's quest progress unlocks. */
function pickQuestShopVersion(request) {
  if (request.shop || !request.player) return;
  request.shop = request.shops.find((name) => questShopVersionApplies(name, request.player)) ?? null;
}

/** A quest declares only its actual combat opponents, never all its scene actors. */
function describeEncounters(quest, { npcIds }) {
  const ids = typeof quest.combatNpcIds === "function" ? quest.combatNpcIds() : quest.combatNpcIds ?? [];
  for (const id of ids) npcIds.add(id);
}

/** The completion scroll's Close button, and the rating box's, which closes both. Each scroll is heard to close once. */
function closeScroll(event) {
  const { player } = event;
  const cycle = coreApi.World.getProcessCycle();
  const clientClosed = scrollClientCloses.get(player);
  scrollClientCloses.delete(player);
  if (player.getInterfaceId?.() === COMPLETED_GROUP) {
    scrollButtonCloses.set(player, cycle);
    askScrollClosed(event);
    player.getPacketSender().sendInterfaceRemoval();
  } else if (clientClosed === undefined || cycle - clientClosed > 1 || chatboxOpen(player)) {
    // No scroll went with this click, or a conversation or menu has the chatbox by now. A window that is open is not
    // the scroll's either way, and stays.
    return;
  }
  widgetsApi.emitCustomEvent("quest:completed-scroll-closed", { player, key: completionScrollKey(player) });
}

/** Each completion scroll starts without the box, those Recipe for Disaster's rescues and Hazeel Cult open themselves too. */
function completionScrollOpened({ player, groupId }) {
  if (groupId === COMPLETED_GROUP) ratedScrolls.delete(player);
}

/** A button of the rating box, which may be an earlier scroll's when the one open now has no box. */
function closeRatedScroll(event) {
  if (ratedScrolls.has(event.player)) closeScroll(event);
}

function registerQuestWidgets(api) {
  coreApi = api.core;
  if (widgetsRegistered) return;
  widgetsRegistered = true;
  widgetsApi = api;

  api.onInterfaceActionButton([BOOK_CLOSE, BOOK_PREVIOUS, BOOK_NEXT], turnBookPage);
  api.onInterfaceActionButton(INDEXED_BOOK_BUTTONS, turnIndexedBookPage);
  api.onCustomEvent("interface:closed", ({ player, interfaceId }) => {
    if (interfaceId === JOURNAL_GROUP) endJournalSelector(player);
    if (interfaceId === BOOK_GROUP || interfaceId === INDEXED_BOOK_GROUP) closeBook(player);
    if (interfaceId === LONGSCROLL_GROUP && openScrolls.delete(player)) {
      player.getPacketSender().sendVarbit?.(BUSY_VARBIT, 0);
    }
  });

  // "Read journal:" on a quest list row.
  api.onInterfaceActionButton([QUEST_LIST_ENTRY_UID], questListAction);
  // Journal close / switch-view.
  api.onInterfaceActionButton(
    [(JOURNAL_GROUP << 16) | JOURNAL_CLOSE_CHILD, (JOURNAL_GROUP << 16) | JOURNAL_SWITCH_CHILD],
    closeJournal
  );
  api.onInterfaceActionButton([JOURNAL_TEXTLAYER], selectJournal);
  api.onCustomEvent("interface:opened", endReplacedSelector);
  api.onCustomEvent("interface:opened", completionScrollOpened);
  // Overview close / "Show on Map".
  api.onInterfaceActionButton([OVERVIEW_CLOSE], (event) => event.player.getPacketSender().closeSubInterface(FLOATER_OVERLAY_UID));
  api.onInterfaceActionButton([OVERVIEW_CONTENT_INNER], showStartOnMap);
  // Completion scroll close. A quest with something to say once the scroll is gone (Lady
  // Shauna's last line) listens for quest:completed-scroll-closed.
  api.onInterfaceActionButton([(COMPLETED_GROUP << 16) | COMPLETED_CLOSE_CHILD], closeScroll);
  api.onInterfaceActionButton(RATING_BUTTONS, closeRatedScroll);
  registerRating(api);
  // SideJournalDefaults asks for the list when it mounts the quest tab.
  api.onCustomEvent("quest:list-refresh", ({ player }) => refreshQuestList(player, true));
  api.onPlayerLevelUp?.(refreshQuestRequirements);
  api.onCustomEvent("skill-level-up:hold", holdLevelUpForCompletionScroll);
  api.onCustomEvent("interface:close", keepTalkAfterScroll);
  api.onCustomEvent("interface:close", clientClosesScroll);
  api.onCustomEvent("interface:closed", completionScrollClosed);
  api.onCustomEvent("quest:is-complete", answerIsComplete);
  api.onCustomEvent("quest:is-started", answerIsStarted);
  api.onCustomEvent("quest:get-stage", answerGetStage);
  api.onCustomEvent("npc-dialogue:shop", pickQuestShopVersion);
  // Registered before the quests, so this runs before every quest's own login hook.
  api.onPlayerLogin(holdLoginQuestList);
  api.onCustomEvent("player:bootstrap-complete", sendLoginQuestList);
  api.onPlayerLogout?.(releaseLoginQuestList);
  // The character summary shows the same header stats without opening the list.
  api.onPlayerLogin(({ player }) => sendQuestHeaderStats(player));
  api.onPlayerLogin(sendQuestVarps);
  attachRecentQuests(api);
}

/**
 * The cache's two-page book (392), using the captured text lines for each spread.
 * A page maps its text components (44-58 left, 60-74 right) to their lines, and may map a
 * line's picture component (12-26 left, 28-42 right) to `{ item, zoom }`.
 * Opening it sets busy and plays the reading animation; closing it clears both.
 * `onClose` runs once when the reader closes the book (X, close button, or the
 * interface being removed), so quests can advance only after it has been read.
 */
function openBook(player, title, pages, onClose, { manageBusy = true } = {}) {
  if (!pages.length) return;
  closeOtherModal(player, BOOK_GROUP);
  // A book in a longer busy sequence may leave the bit to the caller across window changes.
  openBooks.set(player, { title, pages, page: 0, onClose, manageBusy });
  if (manageBusy) player.getPacketSender().sendVarbit?.(BUSY_VARBIT, 1);
  readingAnimation(player, BOOK_READ_ANIMATION);
  showBookPage(player);
}

/**
 * The cache's long scroll (625) with the given text lines, as live sends it for the Castle Drakan
 * poem scroll (rsprox recording 4288, tick 3136): busy set, the modal background reset, the
 * scroll, then its setup script. Closing it clears busy; no reading animation plays.
 */
function openLongScroll(player, title, lines) {
  const packet = player.getPacketSender();
  closeOtherModal(player, LONGSCROLL_GROUP);
  openScrolls.add(player);
  packet.sendVarbit?.(BUSY_VARBIT, 1);
  packet.sendInterfaceScript(2524, [-1, -1]);
  packet.sendInterface(LONGSCROLL_GROUP);
  packet.sendClientScript(LONGSCROLL_SETUP_SCRIPT, title, lines.join("<br>"));
}

/**
 * Item actions reach plugins before the inventory click closes the open modal, so a reader
 * switching from a book to a scroll (or back) would get the old modal's busy 0 after the new
 * busy 1. Close any other modal first, as live does.
 */
function closeOtherModal(player, group) {
  const current = player.getInterfaceId?.() ?? -1;
  if (current >= 0 && current !== group) player.getPacketSender().sendInterfaceRemoval?.();
}

/** The book the player has open, one object from opening to closing, or undefined. */
const openedBook = (player) => openBooks.get(player);

/** Closes an open book and runs its reader callback, if it has one. */
function closeBook(player) {
  const book = openBooks.get(player);
  if (!book) return;
  openBooks.delete(player);
  if (!book.indexed || book.reading) {
    if (book.manageBusy !== false) player.getPacketSender().sendVarbit?.(BUSY_VARBIT, 0);
    // The reset stops the reading pose, not an animation the closing action has just started.
    const current = player.getAnimation?.();
    if (!current || READING_ANIMATIONS.has(current.getId?.())) readingAnimation(player, -1);
  }
  if (typeof book.onClose === "function") book.onClose();
}

function readingAnimation(player, animation) {
  if (coreApi?.Animation) player.performAnimation?.(new coreApi.Animation(animation));
}

/**
 * Book 392 pages from `[left, right]` spreads of up to 15 lines a side: a line is its text,
 * or `{ item, zoom }` for an item picture on that line.
 */
function bookPagesFromSpreads(spreads) {
  return spreads.map((sides) => {
    const page = {};
    sides.forEach((lines, side) => lines.forEach((line, index) => {
      if (typeof line === "string") page[(side ? 60 : 44) + index] = line;
      else page[(side ? 28 : 12) + index] = { item: line.item, zoom: line.zoom };
    }));
    return page;
  });
}

function showBookPage(player) {
  const { title, pages, page } = openBooks.get(player);
  const packet = player.getPacketSender();
  packet.sendString(title, (BOOK_GROUP << 16) | 6);
  packet.sendString(String(page * 2 + 1), (BOOK_GROUP << 16) | 9);
  packet.sendString(String(page * 2 + 2), (BOOK_GROUP << 16) | 10);
  for (let line = 0; line < 15; line++) {
    for (const [text, model] of [[44 + line, 12 + line], [60 + line, 28 + line]]) {
      const picture = pages[page][model];
      packet.sendString(pages[page][text] ?? "", (BOOK_GROUP << 16) | text);
      packet.sendInterfaceDisplayState((BOOK_GROUP << 16) | model, !picture);
      if (picture) packet.sendItemOnInterface((BOOK_GROUP << 16) | model, picture.item, 0, picture.zoom);
    }
  }
  packet.sendInterfaceDisplayState(BOOK_NEXT, page === pages.length - 1);
  packet.sendInterfaceDisplayState(BOOK_PREVIOUS, page === 0);
  packet.sendInterfaceScript(2524, [-1, -1]);
  // Live (Witches' Diary capture 20261108T030409 ticks 357-368) re-opens the book after every
  // spread, its content first, and tracks the left page in varp pagepos; without it the client
  // never sends the previous-page click.
  packet.sendConfig(BOOK_PAGE_VARP, page * 2);
  packet.sendInterface(BOOK_GROUP);
}

/**
 * The cache's indexed book (680), as live sends it for Atlax's Diary: `spreads` are [left, right]
 * line lists; a `{ index }` line is a contents entry that opens `spreadOf(index)` when clicked.
 * The index-jump button (shown past the first spread) returns to the contents. `reading` sets busy and the
 * reading pose while it is open, as the Cocktail guide does (cleared on close); the diaries do neither.
 */
function openIndexedBook(player, { title, spreads, spreadOf, reading }, onClose) {
  if (!spreads.length) return;
  closeOtherModal(player, INDEXED_BOOK_GROUP);
  // Another indexed book shares interface 680, so opening over the guide closes nothing and no
  // interface:closed fires; the replacing book inherits the duty to clear busy and the pose.
  const wasReading = openBooks.get(player)?.reading === true;
  openBooks.set(player, { indexed: true, reading: reading === true || wasReading, title, spreads, spreadOf, page: 0, onClose });
  if (reading) {
    player.getPacketSender().sendVarbit?.(BUSY_VARBIT, 1);
    readingAnimation(player, BOOK_READ_ANIMATION);
  }
  showIndexedBookPage(player);
}

function showIndexedBookPage(player) {
  const { title, spreads, page } = openBooks.get(player);
  const packet = player.getPacketSender();
  packet.sendString(title, indexedUid(INDEXED_BOOK.title));
  packet.sendString(String(page * 2 + 1), indexedUid(INDEXED_BOOK.leftNumber));
  packet.sendString(String(page * 2 + 2), indexedUid(INDEXED_BOOK.rightNumber));
  for (const [side, lines] of [[INDEXED_BOOK.left, spreads[page][0]], [INDEXED_BOOK.right, spreads[page][1]]]) {
    for (let line = 0; line < INDEXED_BOOK_LINES; line++) {
      const entry = lines[line];
      const index = typeof entry === "object" && entry ? entry.index : null;
      // `{ model: objId, zoom? }`: the line's slot shows that item's model, as live draws the bird book's birds
      // (Eagles' Peak capture t247: if_setobject on page_*_model_4, zoom 200).
      const model = typeof entry === "object" && entry && Number.isInteger(entry.model) ? entry.model : null;
      packet.sendInterfaceDisplayState(indexedUid(side.model + line), model === null);
      if (model !== null) packet.sendItemOnInterfaces(indexedUid(side.model + line), model, entry.zoom ?? 200);
      packet.sendInterfaceDisplayState(indexedUid(side.index + line), !index);
      packet.sendString(index || model !== null ? "" : (entry ?? ""), indexedUid(side.text + line));
      if (index) packet.sendString(index, indexedUid(side.index + line));
    }
  }
  packet.sendInterfaceDisplayState(indexedUid(INDEXED_BOOK.next), page === spreads.length - 1);
  packet.sendInterfaceDisplayState(indexedUid(INDEXED_BOOK.previous), page === 0);
  packet.sendInterfaceDisplayState(indexedUid(INDEXED_BOOK.indexJump), page === 0);
  packet.sendInterfaceScript(2524, [-1, -1]);
  // Live (Sacraments of Ent Folk, RSProx 20261109T224258-5ab63b4 ticks 826-847) sends each
  // spread's content first and then opens the book again, the left page in varp pagepos.
  packet.sendConfig(BOOK_PAGE_VARP, page * 2);
  packet.sendInterface(INDEXED_BOOK_GROUP);
}

function turnIndexedBookPage(event) {
  const { player, buttonId } = event;
  const book = openBooks.get(player);
  if (!book?.indexed) return false;
  event.handled = true;
  const child = buttonId & 0xffff;
  let page = book.page;
  if (child === INDEXED_BOOK.next) page += 1;
  else if (child === INDEXED_BOOK.previous) page -= 1;
  else if (child === INDEXED_BOOK.indexJump) page = 0;
  else {
    const side = child >= INDEXED_BOOK.right.index ? 1 : 0;
    const entry = book.spreads[book.page][side][child - (side ? INDEXED_BOOK.right.index : INDEXED_BOOK.left.index)];
    if (!entry?.index || typeof book.spreadOf !== "function") return;
    page = book.spreadOf(entry.index);
  }
  if (page < 0 || page >= book.spreads.length || page === book.page) return;
  const forward = page > book.page;
  book.page = page;
  turnAnimation(player, forward);
  showIndexedBookPage(player);
}

/** The reader's page-turn animation and spot effect, both books. */
function turnAnimation(player, forward) {
  if (!coreApi) return;
  const turn = forward ? BOOK_TURN_RIGHT : BOOK_TURN_LEFT;
  player.performAnimation?.(new coreApi.Animation(turn.animation));
  const graphic = new coreApi.Graphic(turn.graphic);
  graphic.height = BOOK_TURN_GRAPHIC_HEIGHT;
  player.performGraphic?.(graphic);
}

function turnBookPage(event) {
  const { player, buttonId } = event;
  const book = openBooks.get(player);
  if (!book || book.indexed) return false;
  event.handled = true;
  if (buttonId === BOOK_CLOSE) {
    // Close the book first, then run its reader callback: the callback may open
    // an item box, which the removal packet must not wipe.
    player.getPacketSender().sendInterfaceRemoval();
    closeBook(player);
    return;
  }
  const forward = buttonId === BOOK_NEXT;
  const page = book.page + (forward ? 1 : -1);
  if (page < 0 || page >= book.pages.length) return;
  book.page = page;
  turnAnimation(player, forward);
  showBookPage(player);
}

/**
 * Sends each quest's saved stage in its varp on login. The client reads them for more than the
 * quest list: the cache shows locs and NPCs by quest progress (the Grand Exchange spirit tree
 * only has Travel once Tree Gnome Village's varp says complete). setStage sends a varp only
 * when it changes, so a relog needs to publish every stage, including stage 0.
 */
function sendQuestVarps({ player }) {
  const sender = player.getPacketSender();
  for (const quest of quests) {
    // Bitfield stages must write their varbit: writing the whole parent varp
    // clobbers sibling bits (X Marks/Client of Kourend share veos_quest).
    if (quest.varbitId !== undefined) {
      sender.sendVarbit(quest.varbitId, quest.varbitValue(quest.getStage(player), player));
      continue;
    }
    if (!Number.isInteger(quest.varpId) || quest.varpId < 0) continue;
    sender.sendConfig(quest.varpId, quest.varpValue(quest.getStage(player), player));
  }
}

// ============================================================================
// Quest registration
// ============================================================================

/**
 * Registers a quest and returns a handle with stage/complete helpers.
 *
 * @param api  the plugin api
 * @param def  { key, name, varpId, varbitId, varbitValue, startedValue, completionValue, questPoints,
 *               xpRewards?, rewardItemId?, rewardItemLabel?, otherRewards? (lines, or a function of player), rewardText? (the scroll's lines after
 *               "You are awarded:", in place of the generated ones),
 *               rewardOrder? (the scroll's groups after the points: "xp", "item", "other"),
 *               scrollItemId? (item id or function of player), scrollItemZoom?, scrollItemPosition? ([x, y]),
 *               buildJournal?(player, quest, { row }?), journalSelector?(player, quest, { row }), onReward?(player, quest),
 *               hideEmptyJournal? (open nothing while not started with no start text or journal lines),
 *               varpValue?(stage, player),
 *               startedEarly?(player): whether a quest still on its first stage has been started (a note that starts it
 *               before the talk that moves it on),
 *               readStage?(player), writeStage?(player, stage): both, for a quest whose progress is kept elsewhere
 *               (Barbarian Training's sections); no stage of its own is saved then }
 */
function registerQuest(api, def) {
  if (!def || !def.key || !def.name) throw new Error("registerQuest requires a key and name");
  // The scroll reads xpRewards/rewardItemLabel/otherRewards/rewardText; a quest once passed an unread `rewardLines` and showed only its points.
  if (def.rewardLines !== undefined) throw new Error(`${def.key}: registerQuest has no rewardLines; use otherRewards or rewardText`);
  if (def.list) {
    api.core?.Item?.pluginAliases?.assertOwner("quest", def.list.rowId);
    // The same quest once more is the one that is there; a second handle would count its completion twice.
    const known = quests.find(quest => quest.key === def.key);
    if (known && sameListing(known, def)) return known;
    if (known) throw new Error(`${def.key}: another quest is registered with this key already`);
  }
  const conflict = Number.isInteger(def.varpId) && def.varpId >= 0 && quests.find(q =>
    q.varpId === def.varpId && (q.list || def.list));
  if (conflict) throw new Error(`${def.key}: progress varp ${def.varpId} belongs to ${conflict.key}`);
  if (def.list) listQuest(def);
  registerQuestWidgets(api);
  if (def.combatNpcIds) api.onCustomEvent("bestiary:encounters", describeEncounters.bind(null, def));
  if (!def.readStage) api.persistAttribute(stageAttribute(def.key), 0);
  api.persistAttribute(QUEST_POINTS_ATTRIBUTE, 0);
  api.persistAttribute(EXPERIENCE_WITHHELD_ATTRIBUTE, []);

  const stageKey = stageAttribute(def.key);
  const quest = {
    ...def,
    /** The varp value the client sees for a stage; def.varpValue maps stages the cache keys on. */
    varpValue(stage, player) {
      return def.varpValue ? def.varpValue(stage, player) | 0 : stage;
    },
    varbitValue(stage, player) {
      return def.varbitValue ? def.varbitValue(stage, player) | 0 : quest.varpValue(stage, player);
    },
    getStage(player) {
      if (def.readStage) return def.readStage(player);
      const value = Number(player.getAttribute(stageKey));
      return Number.isFinite(value) ? value | 0 : 0;
    },
    setStage(player, value) {
      const previous = quest.getStage(player);
      if (def.writeStage) {
        def.writeStage(player, value | 0);
        value = quest.getStage(player);
      } else {
        player.setAttribute(stageKey, value | 0);
      }
      // Quests whose stage lives in a varbit of a shared varp (most post-2007
      // quests) set the varbit, so sibling bits in the same varp survive.
      if (def.varbitId !== undefined) {
        player.getPacketSender().sendVarbit(def.varbitId, quest.varbitValue(value | 0, player));
      } else {
        player.getPacketSender().sendConfig(def.varpId, quest.varpValue(value | 0, player));
      }
      // Quests whose progress shows in more than their varp publish their native state first.
      api.emitCustomEvent?.("quest:stage-changed", { player, key: def.key, quest, previous, stage: value | 0 });
      refreshQuestList(player);
    },
    isStarted(player) {
      return quest.getStage(player) >= (def.startedValue ?? 1) || def.startedEarly?.(player) === true;
    },
    isComplete(player) {
      return quest.getStage(player) >= (def.completionValue ?? 2);
    },
    /** Completed with `experience: false`: a post-quest XP claim (a trainer, a lamp reclaimed) pays nothing. Saved. */
    experienceWithheld(player) {
      const keys = player.getAttribute(EXPERIENCE_WITHHELD_ATTRIBUTE);
      return Array.isArray(keys) && keys.includes(def.key);
    },
    /**
     * `options` for a completion the quest wasn't played through (Shattered Relics' quest packs):
     * `experience: false` asks onReward (its third argument) to hold back experience it would hand
     * out later, such as a prompt a tick on, and is saved for the quest's post-quest claims
     * (`experienceWithheld`); `scroll: false` skips the jingle and the scroll; `announce: false`
     * skips the "Congratulations, you've completed a quest" chat line.
     */
    complete(player, options = {}) {
      if (quest.isComplete(player)) return false;
      if (options.experience === false && !quest.experienceWithheld(player)) {
        const keys = player.getAttribute(EXPERIENCE_WITHHELD_ATTRIBUTE);
        player.setAttribute(EXPERIENCE_WITHHELD_ATTRIBUTE, [...(Array.isArray(keys) ? keys : []), def.key]);
      }
      quest.setStage(player, def.completionValue ?? 2);

      const points = (Number(player.getAttribute(QUEST_POINTS_ATTRIBUTE)) || 0) + (def.questPoints || 0);
      player.setAttribute(QUEST_POINTS_ATTRIBUTE, points | 0);
      player.getPacketSender().sendConfig(QUEST_POINTS_VARP, points | 0);

      if (def.onReward) {
        // A reward's XP may level a skill: hold that level-up until the scroll below has been
        // shown and closed, as live does, rather than opening a pop-up that the scroll wipes.
        const scrollPending = options.scroll !== false;
        if (scrollPending) preparingCompletionScrolls.add(player);
        try {
          def.onReward(player, quest, options);
        } finally {
          if (scrollPending) preparingCompletionScrolls.delete(player);
        }
      }
      // A plain add would clamp at a capped stack; giveReward's forceAdd floors what does not fit.
      if (def.rewardItemId !== undefined) giveReward(player, def.rewardItemId, 1);
      quest.announceCompletion(player, options);
      // `options` as passed in: listeners can tell a played completion from a quest pack's (scroll: false).
      api.emitCustomEvent?.("quest:completed", { player, key: def.key, quest, options });
      return true;
    },
    /**
     * The completion jingle, chat line and scroll on their own: a quest whose live stage and rewards
     * land before its scroll (Fairytale II's lamp box) completes with `{ scroll: false, announce:
     * false }` and calls this once the player continues. `options` as complete() takes them.
     */
    announceCompletion(player, options = {}) {
      const points = Number(player.getAttribute(QUEST_POINTS_ATTRIBUTE)) || 0;
      if (options.scroll !== false) {
        restoreAtCompletion(api, player);
        // The second wire field is the recorded length in milliseconds (MidiJingle).
        player.getPacketSender().sendJingle(def.completionJingleId ?? QUEST_COMPLETE_JINGLE, def.completionJingleLengthMs ?? 0);
      }
      if (options.announce !== false) {
        player.sendMessage(`Congratulations, you've completed a quest: ${questLink(player, def.name)}`);
      }
      if (options.scroll !== false) showCompletedScroll(player, quest, points | 0);
    },
  };
  quests.push(quest);
  return quest;
}

// ============================================================================
// Dialogue runner
//
// Steps are plain objects, played in order:
//   { npc: ["line", ...] }        NPC chatbox lines
//   { player: ["line", ...] }     player chatbox lines
//   { options: [{ text, echo?, expression?, next: [...] }] }   option menu
//   { exec: (player, ctx) => {} } side effect
// A line step or an option's echo can name its chathead animation (`expression`).
// Option branches splice their own steps in front of whatever follows, so every
// branch converges on the remaining sequence.
// ============================================================================

function speak(api, player, npcId, speaker, lines, onDone, expression) {
  const { DialogueChainBuilder, NpcDialogue, PlayerDialogue, ActionDialogue } = api.core;
  const builder = new DialogueChainBuilder();
  lines.forEach((line, index) => {
    builder.add(
      speaker === "npc"
        ? new NpcDialogue(index, npcId, line, undefined, expression)
        : new PlayerDialogue(index, line, expression)
    );
  });
  builder.add(new ActionDialogue(lines.length, { execute: () => onDone() }));
  player.getDialogueManager().startDialogues(builder);
}

function runSteps(api, player, context, steps) {
  const [step, ...rest] = steps;
  if (!step) {
    player.getPacketSender().sendInterfaceRemoval();
    return;
  }
  if (step.exec) {
    const result = step.exec(player, context);
    if (step.stopOnFalse && result === false) {
      player.getDialogueManager().reset();
      player.getPacketSender().sendInterfaceRemoval();
      return;
    }
    // A terminal exec owns its own UI (starts the next conversation, opens a
    // reward scroll, ...), so never force-close the interface after it.
    if (rest.length > 0) runSteps(api, player, context, rest);
    return;
  }
  if (step.options) {
    const pairs = [];
    for (const option of step.options) {
      pairs.push(option.text, () => {
        const echoed = option.echo === false ? [] : [{ player: [option.text], expression: option.expression }];
        runSteps(api, player, context, [...echoed, ...(option.next || []), ...rest]);
      });
    }
    if (pairs.length < 4) pairs.push("Goodbye.", () => player.getPacketSender().sendInterfaceRemoval());
    // Drop the chatbox dialogue first, so the prompt owns the interface.
    player.getDialogueManager().reset();
    api.sendMultiChatboxPrompt(player, step.title || "Select an Option", ...pairs);
    return;
  }
  const speaker = step.npc ? "npc" : "player";
  const lines = step.npc || step.player || [];
  speak(api, player, context.npcId, speaker, lines, () => runSteps(api, player, context, rest), step.expression);
}

/** Starts a conversation. `context` needs `npcId`. */
function startDialogue(api, player, context, steps) {
  runSteps(api, player, context, steps);
}

// ============================================================================
// Transcript replay
//
// Quest NPCs that npc-dialogue-index.json does not index (Drezel, the monks,
// quest-only spawn ids) can still play their wiki variant: look it up in
// npc-dialogues.json and hand it to the NpcDialogues runtime so conditions,
// hooks and hand-in events keep working.
// ============================================================================

let transcriptCache = null;
let transcriptSpeakers = null;

function loadTranscripts(api) {
  if (transcriptCache) return transcriptCache;
  const fs = require("fs");
  const path = require("path");
  const file = path.join(api.core.GameConstants.DEFINITIONS_DIRECTORY, "npc-dialogues.json");
  transcriptCache = JSON.parse(fs.readFileSync(file, "utf8"));
  return transcriptCache;
}

/**
 * Plays one variant of a transcript page for `player`. Returns false when the
 * page/variant is missing. `npcId` drives the chathead and the emitted events.
 * `select` can narrow the variant's steps (e.g. skip a wiki continuation tail); `npc`, the
 * NPC talked to, reaches the dialogue events (for its animations).
 */
function startTranscript(api, player, npcId, page, variant, select, npc = null, { scoped = false } = {}) {
  const data = loadTranscripts(api);
  const record = data?.[page];
  const raw = record?.variants?.[variant];
  if (!Array.isArray(raw)) return false;
  const steps = typeof select === "function" ? select(raw) : raw;
  if (!Array.isArray(steps) || steps.length === 0) return false;
  const { startDialogue: playDialogue, speakerIdIndex, collectPageOptions, collectPageLines, collectMenuBefore } = require("../npcs/NpcDialogues.plugin.js");
  if (!transcriptSpeakers) {
    const fs = require("fs"), path = require("path");
    const index = JSON.parse(fs.readFileSync(path.join(api.core.GameConstants.DEFINITIONS_DIRECTORY, "npc-dialogue-index.json"), "utf8"));
    transcriptSpeakers = speakerIdIndex(index, api.core.NpcDefinition);
  }
  const definition = api.core.NpcDefinition.forId(npcId);
  // Timed scenes can retain the existing named-playback ownership token across Continues.
  const event = { player, npcId, npc, definition, explicit: scoped };
  const options = collectPageOptions(record);
  const context = { player, npc, npcId, definition, pages: [{ page, variants: [variant] }], speakerIdByName: transcriptSpeakers,
    pageOptions: options.byText, pageOptionList: options.list, pageSameAsAbove: options.sameAsAbove, pageLines: collectPageLines(record),
    pageMenuBefore: collectMenuBefore(record, variant, { page }),
    pageInitialMenu: collectMenuBefore(record, variant, { initial: true, callerName: definition.getName() }),
    // The transcript being played, as NpcDialogues' own resolution names it for hooks (npc-dialogue:choice/line).
    playing: Object.freeze({ page, variant }) };
  playDialogue(api, event, steps, record.branches, context);
  return true;
}

/**
 * A quest reward item: into the inventory, or (what does not fit) onto the floor under the player, as the runtime's
 * own completion item already is. `adds` alone drops a full inventory's reward on the spot.
 */
function giveReward(player, itemId, amount = 1) {
  // forceAdd adds what fits (stacks included, up to the cap) and puts the rest on the floor. A container without it
  // (a test stand-in) takes a plain add.
  const inventory = player.getInventory();
  if (typeof inventory.forceAdd === "function") inventory.forceAdd(player, new coreApi.Item(itemId, amount));
  else inventory.adds(itemId, amount);
}

const CHATBOX_TRANSPARENCY_VARBIT = 4608; // chatbox_transparency: 1 is the transparent background, anything else opaque

/**
 * A quest's name as the chat link live sends it in the start and completion messages: <col=081190> on an opaque
 * chatbox and <col=0ab0ff> on a transparent one (ClientProtocol CHAT_HIGHLIGHTS.blu; the transcripts print chatbox_transparency 4608 beside each colour).
 */
function questLink(player, name) {
  const sender = player.getPacketSender?.();
  const transparent = typeof sender?.getVarbit === "function" && sender.getVarbit(CHATBOX_TRANSPARENCY_VARBIT) === 1;
  // The plugin API always has resolveChatHighlights; a stand-in api for a test may not, so fall back to the built helper.
  const resolve = coreApi?.resolveChatHighlights ?? require("../../dist/net/protocol/ClientProtocol").resolveChatHighlights;
  return resolve(`@mes_hl_blu@${name}</col>`, transparent);
}

/**
 * "You've started a new <kind>: <link>" with the link coloured for the player's chatbox. `kind` is the word the site
 * already sends ("quest" by default, "miniquest" for a miniquest): the colour follows the chatbox, the wording is the site's.
 */
function questStartMessage(player, name, kind = "quest") {
  return `You've started a new ${kind}: ${questLink(player, name)}`;
}

/**
 * Note every carried copy of an item (Snowflake's basalt service, in Making
 * Friends With My Arm and Secrets of the North), reserving the notes against a
 * copy of the inventory with the input removed first — as the Tool Leprechaun's
 * noting does — so a full pack loses nothing: returns the amount converted, or
 * 0 when there is nothing to convert, the item has no noted form, or the notes
 * would not fit (the input is then preserved untouched).
 */
function convertAllToNoted(api, player, itemId) {
  const inventory = player.getInventory();
  const amount = inventory.getAmount(itemId);
  if (amount <= 0) return 0;
  const noteId = api.core.ItemDefinition.forId(itemId)?.getNoteId?.();
  if (!Number.isInteger(noteId) || noteId < 0) return 0;
  const planned = new inventory.constructor(player);
  planned.setItems(inventory.getCopiedItems());
  for (let slot = 0; slot < planned.capacity(); slot++) {
    const item = planned.forSlot(slot);
    if (item?.getId?.() === itemId) planned.deleteAtSlot(slot, item.getAmount(), false);
  }
  const noted = new api.core.Item(noteId, amount);
  if (planned.getAddableAmount(noted) < amount) return 0;
  inventory.deleteNumber(itemId, amount);
  inventory.addItem(noted);
  return amount;
}

/** `quest:defence-waived` { player, waived }: a game mode may drop quests' Defence requirements (permanent Deadman). */
function questDefenceWaived(api, player) {
  const request = { player, waived: false };
  api.emitCustomEvent("quest:defence-waived", request);
  return request.waived === true;
}

module.exports = {
  convertAllToNoted,
  questLink,
  questStartMessage,
  questDefenceWaived,
  rewardLines,
  questClosed,
  openBook,
  openedBook,
  bookOwnsBusy(player) {
    const book = openBooks.get(player);
    return openScrolls.has(player) || book?.manageBusy === true || book?.reading === true;
  },
  openLongScroll,
  bookPagesFromSpreads,
  openIndexedBook,
  journalWidgets,
  QUEST_POINTS_VARP,
  QUEST_POINTS_ATTRIBUTE,
  EXPERIENCE_WITHHELD_ATTRIBUTE,
  QUEST_COMPLETE_JINGLE,
  stageAttribute,
  registerQuestWidgets,
  registerQuest,
  giveReward,
  getRegisteredQuests: () => quests.slice(),
  questNamed,
  pickQuestShopVersion,
  sendQuestVarps,
  refreshQuestList,
  openJournal,
  openJournalById,
  hasQuestJournal,
  openQuestJournal,
  startDialogue,
  startTranscript,
  loadTranscripts,
  completionScrollKey,
  afterCompletionScroll,
  restoreAtCompletion,
};
