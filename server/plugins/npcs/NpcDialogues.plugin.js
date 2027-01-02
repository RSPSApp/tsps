/**
 * Talk-to dialogues from data/definitions/npc-dialogues.json (+ the osrsreboxed
 * id index, npc-dialogue-index.json).
 *
 * The cache NPC id selects the transcript page(s) and variant; quest plugins can
 * override the choice (onNpcDialogueVariant) and answer the wiki prose conditions
 * (onNpcDialogueCondition). Choice/condition steps emit custom events
 * ("npc-dialogue:choice" / "npc-dialogue:condition") so quests can run their own
 * game logic (set stage, hand in items) without re-authoring the words (a choice handler may set `steps` to play for
 * an option the transcript leaves empty), and each
 * speech line emits "npc-dialogue:line" with a mutable `skip` so a quest can drop
 * lines that no longer apply (e.g. handing over an item the player does not have), a
 * mutable `text` to fill in blanks, `boxes` for chatboxes laid out as live sends them, an `expression` (the
 * head's animation, or a list with one a page), optional bound scene `actors` for overhead lines, and
 * an `after` callback run once the player continues
 * past it; `steps` play right after the line (a box the Wiki leaves out). A message step's "npc-dialogue:action" (`kind: "message"`) can set
 * `box: { items }` (one or two item ids) to show it as an item box, as OSRS shows
 * hand-outs, instead of a chat message, `steps` to replace the box with transcript
 * lines (a refusal the Wiki writes as speech), and `after` to run once the player continues past
 * that box. Any other action step's handler can likewise set `steps` to play in its place (a box
 * the Wiki marks as missing). A statement box or one-item box can also hold its continue for `box.holdTicks` while a
 * scene plays, then continue normally or, with `box.advance`, move on by itself; `box.delayTicks` closes
 * the chatbox and opens the box that many ticks later instead, and `box.pauseTicks` closes it once the
 * box is continued and waits that many ticks before carrying on. A line's `pauseTicks`
 * closes the chatbox after it and waits that many ticks before the conversation carries on (a
 * scene between two lines); an overhead line's `overheadTicks` replaces the generic 2-tick wait
 * before the next step. A line's `holdTicks` shows it without its continue for that many ticks;
 * with `advance` it then moves on by itself and no continue page is added (a one-page line).
 * Line, menu, choice, condition, action and hook events carry `startedOn`, the tile the player stood on
 * as the talk began (world/LastClick.js); a condition event's `end` closes the talk there. "npc-dialogue:start" plays a named variant on demand
 * and returns an optional request.cancel handle scoped to that playback's chain/chatbox.
 * Speech, choices, random alternatives and named shops run through existing systems; a shop
 * with versions emits "npc-dialogue:shop" ({ player, npcId, target, shops, shop }) to pick one.
 * A counted random ({type: "random", count, non_repeating: true}) emits "npc-dialogue:draw" ({ player, npc, npcId,
 * definition, draw, count, text, question }) before each draw: `question` is the first spoken line of the drawn
 * alternative before the ordinal placeholder is filled. A plain random emits "npc-dialogue:random" ({ player, npc,
 * npcId, definition, options, index }) before it plays: a plugin can set `index` to the alternative this player
 * always gets (an ogre's chosen seasoning).
 */
const fs = require("fs");
const path = require("path");
const { isDeepStrictEqual } = require("node:util");
/** A paged menu's back option ("~ previous ~"), as the wiki labels it. */
const PREVIOUS_PAGE_OPTION = /^~\s*previous\s*~$/i;
/** successor id -> the retired id whose transcript it plays until it has its own (data/retired-npcs.json). */
const PREDECESSOR = new Map(Object.entries(require("./data/retired-npcs.json").successors)
  .map(([retired, successor]) => [successor.id, Number(retired)]));
const { GameConstants } = require("../../src/main/typescript/elvarg/game/GameConstants");
const { Misc } = require("../../src/main/typescript/elvarg/util/Misc");
const { Skill } = require("../../src/main/typescript/elvarg/game/model/Skill");
const { PluginManager } = require("../../src/main/typescript/elvarg/plugins/PluginManager");
const { DialogueChainBuilder } = require("../../src/main/typescript/elvarg/game/model/dialogues/builders/DialogueChainBuilder");
const { NpcDialogue } = require("../../src/main/typescript/elvarg/game/model/dialogues/entries/impl/NpcDialogue");
const { commonCondition } = require("./npcdialogues/CommonConditions.NpcDialogues");
const { tileOf } = require("../world/LastClick");
const { stillTalking } = require("./StillTalking");
const { PlayerDialogue } = require("../../src/main/typescript/elvarg/game/model/dialogues/entries/impl/PlayerDialogue");
const { ActionDialogue } = require("../../src/main/typescript/elvarg/game/model/dialogues/entries/impl/ActionDialogue");
const { ItemStatementDialogue } = require("../../src/main/typescript/elvarg/game/model/dialogues/entries/impl/ItemStatementDialogue");
const { DoubleItemStatementDialogue } = require("../../src/main/typescript/elvarg/game/model/dialogues/entries/impl/DoubleItemStatementDialogue");
const { ShopDefinition } = require("../../src/main/typescript/elvarg/game/definition/ShopDefinition");
const { NpcDefinition } = require("../../src/main/typescript/elvarg/game/definition/NpcDefinition");
const { ShopManager } = require("../../src/main/typescript/elvarg/game/model/container/shop/ShopManager");

/** Jumps followed in one conversation before it is cut off (a transcript that loops on itself). */
const MAX_JUMPS = 100;
/** Explicit overhead lines wait this many game ticks before the next source step. */
const OVERHEAD_CONTINUATION_TICKS = 2;
const PLAYER_SPEAKER = /^(?:player|\[(?:player name|playername|player)\]|<player name>)$/i;

function npcName(npc, player) {
  if (!npc) return "";
  if (typeof npc.getCurrentDefinition === "function") {
    return npc.getCurrentDefinition(player)?.getName?.() ?? "";
  }
  return npc.getDefinition?.()?.getName?.() ?? "";
}

function isRegistered(actor) {
  return typeof actor?.isRegistered === "function" && actor.isRegistered() === true;
}

/** Overhead actors only speak inside the player's own plane, area and owner-only context. */
function sameActorContext(player, npc) {
  const location = player?.getLocation?.();
  const npcLocation = npc?.getLocation?.();
  if (!location || !npcLocation || location.getZ() !== npcLocation.getZ()) return false;
  if ((player.getPrivateArea?.() ?? null) !== (npc.getPrivateArea?.() ?? null)) return false;
  return npc.isOwnerOnly?.() !== true || npc.getOwner?.() === player;
}

function actorAvailable(player, actor) {
  if (!actor || typeof actor.forceChat !== "function" || !isRegistered(actor) || !isRegistered(player)) return false;
  return actor === player || sameActorContext(player, actor);
}

function explicitlyBoundActorAvailable(player, actor) {
  return actorAvailable(player, actor) && actor?.isVisible?.() === true
    && (actor === player || localNpcs(player).includes(actor));
}

function explicitlyBoundActorsAvailable(player, actors) {
  return Array.isArray(actors) && actors.length > 0
    && actors.every(actor => explicitlyBoundActorAvailable(player, actor));
}

function localNpcs(player) {
  const list = player?.getLocalNpcs?.();
  return Array.isArray(list) ? list : list ? [...list.values()] : [];
}

/** The current NPC is usable only if it is really this local, visible, registered actor. */
function currentNpcAvailable(player, npc, name) {
  return !!name && actorAvailable(player, npc) && npc.isVisible?.() === true
    && npcName(npc, player) === name && localNpcs(player).includes(npc);
}

/** Nearest registered, visible exact-name local NPC; lowest index then local order breaks ties. */
function nearestNamedNpc(player, name) {
  if (!name) return undefined;
  const location = player?.getLocation?.();
  if (!location?.getDistance) return undefined;
  const matches = [];
  localNpcs(player).forEach((npc, order) => {
    if (!isRegistered(npc) || npc.isVisible?.() !== true || npcName(npc, player) !== name || !sameActorContext(player, npc)) return;
    matches.push({ npc, distance: location.getDistance(npc.getLocation()), index: npc.getIndex?.() ?? Number.MAX_SAFE_INTEGER, order });
  });
  matches.sort((a, b) => a.distance - b.distance || a.index - b.index || a.order - b.order);
  return matches[0]?.npc;
}

function overheadActors(step, event, typedLine, player, boundActors) {
  if (boundActors !== undefined) {
    return explicitlyBoundActorsAvailable(player, boundActors) ? boundActors : undefined;
  }
  if (typeof step.player === "string") return [player];
  if (typedLine && PLAYER_SPEAKER.test(step.speaker ?? "")) return [player];
  if (typeof step.npc === "string") {
    const name = event.definition?.getName?.() ?? "";
    const actor = currentNpcAvailable(player, event.npc, name) ? event.npc : nearestNamedNpc(player, name);
    return actor ? [actor] : undefined;
  }
  if (!typedLine) return undefined;
  const speaker = String(step.speaker ?? "");
  if (!speaker) return undefined;
  const actor = currentNpcAvailable(player, event.npc, speaker) ? event.npc : nearestNamedNpc(player, speaker);
  return actor ? [actor] : undefined;
}

// These NPCs have executable plugin conversations, not an imported prose transcript.
const SPECIAL_NPC_DIALOGUES = new Set(["Skully", "Estate agent", "Estate Agent", "Alwyn"]);

/** Said by an NPC whose Talk-to found nothing to play. */
const PLACEHOLDER_LINE = "Sorry, i've nothing interesting to talk about yet";

/** NPC names whose missing conversation has been reported, so each is logged once, not per click. */
const reportedDialogueGaps = new Set();

/**
 * Wiki transcripts leave parts of a line to the reader's character: their name
 * ("[player name]", "<player name>") and gendered alternatives ("[sir/madam]",
 * "[Greetings, sir/Greetings, madam/Greetings]"). Resolve them from the player
 * seeing the dialogue; alternatives without a gendered form (numbers, item
 * picks, NPC choices) stay for quest plugins to fill.
 */
const PLAYER_NAME_PLACEHOLDER = /\[(?:player name|playername|player|player vampyre name)(\.?)\]|<player name>/gi;
const PLAYER_NAME_ALTERNATIVE = /^(?:player name|playername|player vampyre name)$/i;
const GENDERED_ALTERNATIVE = /\[([^\[\]]*\/[^\[\]]*)\]/g;
/**
 * The Wiki's desktop/mobile wording, "[click/tap]" or "[Click]/[Tap]": live shows the desktop
 * words on desktop ("By clicking on them", RSProx 105388) and the tap words on the mobile client.
 */
const PLATFORM_ALTERNATIVE = /\[([^\[\]\/]+)\]\/\[([^\[\]\/]+)\]|\[([^\[\]\/]+)\/([^\[\]\/]+)\]/g;
const DESKTOP_WORDS = /\bclick/i;
const MOBILE_WORDS = /\btap/i;

/** One "[desktop/mobile]" group's words for this player's client, or null when it is no such group. */
function platformForm(first, second, mobile) {
  const desktop = DESKTOP_WORDS.test(first) && MOBILE_WORDS.test(second) ? first
    : DESKTOP_WORDS.test(second) && MOBILE_WORDS.test(first) ? second : null;
  if (desktop === null) return null;
  return mobile ? (desktop === first ? second : first) : desktop;
}

/** The address words the wiki templates use for each gender. */
const MALE_ADDRESS_WORDS = new Set([
  "he", "him", "his", "himself", "sir", "sirrah", "mister", "master", "milord", "lord", "lad", "laddie", "man", "men", "boy", "boys",
  "brother", "fellow", "fella", "chap", "guy", "prince", "strongman", "craftsman", "salesman", "fisherman", "monsieur",
]);
const FEMALE_ADDRESS_WORDS = new Set([
  "she", "her", "hers", "herself", "madam", "madame", "ma'am", "m'am", "miss", "lady", "milady", "m'lady", "mistress", "lass", "lassie",
  "woman", "women", "girl", "girls", "gal", "sister", "princess", "strongwoman", "craftswoman", "saleswoman", "fisherwoman",
]);

/**
 * Gendered only as a whole alternative ("[king/queen/ruler]"): in a longer one they are someone's title ("Queen Zyanyi Arkan").
 * Kevin and Lisa: "Aren't ye Toothless [Kevin/Lisa/Riley]?", a Mos Le'Harmless pirate, in the order of his page's "[lad/lass/kid]".
 */
const WHOLE_WORDS = new Map([["king", "male"], ["queen", "female"], ["kevin", "male"], ["lisa", "female"]]);
/** What a man is called where the other word has no gender of its own: "[love/pal]" ("Hey, whatever pal.", RSProx 3024), "[mate/darling]". */
const PAL = /^(?:pal|mate)$/i;

/** The gender an alternative addresses, or null when it addresses neither or both. */
function genderedForm(text) {
  const whole = WHOLE_WORDS.get(String(text).toLowerCase());
  if (whole) return whole;
  // "He's", "Sir's", "he'll": the word without its ending.
  const words = (String(text).toLowerCase().match(/[a-z']+/g) ?? []).map((word) => word.replace(/'(?:s|ll)$/, ""));
  const male = words.some((word) => MALE_ADDRESS_WORDS.has(word));
  const female = words.some((word) => FEMALE_ADDRESS_WORDS.has(word));
  return male === female ? null : male ? "male" : "female";
}

/** The alternative to show a player of this gender, or null to leave the group alone. */
function pickAlternative(parts, name, pronouns) {
  if (parts.some((part) => PLAYER_NAME_ALTERNATIVE.test(part))) return name ?? null;
  const forms = parts.map((part) => ({ text: part, gender: genderedForm(part) }));
  if (!forms.some((form) => form.gender)) {
    if (parts.length !== 2 || !parts.some((part) => PAL.test(part))) return null;
    return parts.find((part) => PAL.test(part) !== (pronouns === 1));
  }
  const wanted = pronouns === 0 ? "male" : pronouns === 1 ? "female" : null;
  const match = forms.find((form) => form.gender === wanted) ?? forms.find((form) => !form.gender);
  return (match ?? forms[0]).text;
}

function formatPlayerText(text, player) {
  let out = String(text ?? "");
  const name = player?.getDisplayName?.();
  // "[player.]" keeps the sentence's closing period.
  if (name) out = out.replace(PLAYER_NAME_PLACEHOLDER, (_, period) => `${name}${period ?? ""}`);
  if (!out.includes("/")) return out;
  const mobile = player?.getAttribute?.(PluginManager.getCoreApi().MOBILE_CLIENT_ATTRIBUTE) === true;
  out = out.replace(PLATFORM_ALTERNATIVE, (whole, a, b, c, d) =>
    platformForm((a ?? c).trim(), (b ?? d).trim(), mobile) ?? whole);
  const appearance = player?.getAppearance?.();
  const pronouns = appearance?.getPronouns?.() ?? (appearance?.isMale?.() === false ? 1 : 0);
  return out.replace(GENDERED_ALTERNATIVE, (whole, body) => {
    const parts = body.split("/").map((part) => part.trim());
    return parts.length < 2 ? whole : pickAlternative(parts, name, pronouns) ?? whole;
  });
}

/** The first of `pages` that `accept`s and has `wanted`: by the index's variant list, then by the dump's own variants. */
function findVariantPage(data, pages, wanted, accept) {
  return pages.find((entry) => accept(entry) && entry.variants.includes(wanted))
    ?? pages.find((entry) => accept(entry) && Object.hasOwn(data[entry.page]?.variants ?? {}, wanted));
}

/**
 * Most records list several variants and name no default, which used to leave the
 * NPC silent. Prefer the standard talk transcript over overhead shouts.
 */
function pickVariant(npc) {
  if (npc?.activation === "explicit") return undefined;
  if (Array.isArray(npc?.steps)) return npc.steps;
  const variants = npc?.variants;
  if (!variants) return undefined;
  const keys = Object.keys(variants);
  const key = (npc.default != null && keys.includes(npc.default) ? npc.default : undefined)
    ?? keys.find((name) => name.startsWith("standard"))
    ?? keys.find((name) => !name.startsWith("overhead"));
  return Array.isArray(variants[key]) ? variants[key] : undefined;
}

/**
 * Warn once per NPC name that Talk-to fell back to the placeholder line: either no transcript
 * reaches the NPC, or its transcript has no variant pickVariant can play (only overhead shouts).
 */
function reportDialogueGap(event, resolved) {
  const name = event.definition.getName();
  if (reportedDialogueGaps.has(name)) return;
  reportedDialogueGaps.add(name);
  const reason = resolved?.steps ? "its transcript variant is empty"
    : resolved?.page ? `transcript "${resolved.page}" has no playable variant`
    : "no transcript reaches it";
  console.warn(`[npc-dialogues] ${name} (npc ${event.npcId}) says the placeholder line: ${reason}`);
}

/**
 * The head for a line whose label the export resolved to the page's own participant
 * (`speaker_ids`: "Hrafn" is HRH Hrafn, "Guard" is the Jatizso guard). That beats the
 * cache-name lookup, which finds nothing for "Hrafn" and an arbitrary NPC for "Guard".
 * One NPC with several ids keeps the clicked one when it is among them; otherwise the
 * quest's own speaker map or the cache-name lookup wins when it names one of the listed
 * ids (Zorgoth's 8136, which has a head, over 8135, which has none), and only then the first.
 */
function listedSpeakerId(step, definition, speakerIdByName) {
  const ids = step.speaker_ids;
  if (!Array.isArray(ids) || !ids.length) return undefined;
  const clicked = definition?.getId?.();
  if (ids.includes(clicked)) return clicked;
  const named = speakerIdByName?.get(step.speaker);
  return ids.includes(named) ? named : ids[0];
}

/** "Mord" on Maria Gunnars' page is the Mord Gunnars it names in full on another line. */
function fullNameSpeakerId(speaker, pageLines) {
  const ids = new Map();
  for (const [line] of pageLines?.values() ?? []) {
    if (line.speaker_ids?.length && line.speaker.startsWith(`${speaker} `)) ids.set(line.speaker, line.speaker_ids[0]);
  }
  return ids.size === 1 ? [...ids.values()][0] : undefined;
}

/** A speaker with no transcript page of their own (Pipistrelle Draynar talks on Caninelle's): the one the player sees there. */
function seenSpeakerId(api, player, speaker) {
  const seen = player.getLocalNpcs?.().find((npc) => npc.getCurrentDefinition(player)?.getName() === speaker);
  if (!seen) return undefined;
  const id = seen.getContentId(player);
  return api.core.CacheDefinitions.getNpc(id)?.chatheadModelIds?.length ? id : undefined;
}

/**
 * The dialogue index entry for a talked-to actor: its own id, the spawned
 * definition's id, a retired predecessor, the spawned parent, or an indexed
 * child of that parent (a multi-NPC form the dump never lists as a separate NPC).
 */
function indexEntryFor(index, { npcId, definitionId, predecessorId, parentId, transformIds = [] } = {}) {
  return [npcId, definitionId, predecessorId, parentId, ...transformIds]
    .map((id) => (id === undefined ? undefined : index[String(id)]))
    .find(Array.isArray) ?? [];
}

/** Transcript page name -> an NPC id that speaks it, so cutscene/paired speakers
 * get their own chathead instead of borrowing the NPC being talked to. */
function speakerIdIndex(index, NpcDefinition) {
  const byName = new Map();
  for (const id of Object.keys(index ?? {})) {
    const npcName = NpcDefinition?.forId(Number(id))?.getName();
    if (npcName && npcName !== "null" && !byName.has(npcName)) byName.set(npcName, Number(id));
  }
  for (const [id, pages] of Object.entries(index ?? {})) {
    for (const entry of pages ?? []) {
      const name = String(entry.page ?? "").replace(/^Transcript:/, "");
      if (name && !byName.has(name)) byName.set(name, Number(id));
    }
  }
  return byName;
}

/**
 * Transcripts are keyed by wiki page title while NPC names come from the cache,
 * so "Hops" has to reach "Hops (Biohazard)". First usable disambiguated key wins.
 * The id index is preferred; this name fallback covers NPCs the index misses.
 */
function aliasKeys(data) {
  const aliases = new Map();
  for (const key of Object.keys(data)) {
    const base = key.replace(/ \(.+\)$/, "");
    if (base !== key && !aliases.has(base) && pickVariant(data[key])) aliases.set(base, key);
  }
  return aliases;
}

/** True when a branch ends in a wiki "continues" marker. */
function continues(steps) {
  for (const step of steps ?? []) {
    if (step.type === "jump") {
      if (/^continue/i.test(step.reference ?? "")) return true;
      continue;
    }
    if (continues(step.steps)) return true;
    for (const option of step.options ?? []) {
      if (continues(option.steps)) return true;
    }
  }
  return false;
}

/** True for a linear condition body whose continuation is not controlled by menus or jumps. */
function isLinearConditionBranch(steps) {
  for (const step of steps ?? []) {
    if (["choice", "condition", "jump"].includes(step.type)) return false;
    if (!isLinearConditionBranch(step.steps)) return false;
  }
  return true;
}

/** True when a branch is only a navigation jump (no dialogue of its own). */
function jumpOnly(steps) {
  return !Array.isArray(steps) || steps.length === 0 || steps.every((step) => step.type === "jump");
}

/**
 * A player line followed only by same-as-above/below jumps (Necrovarus's "What happened to everyone here?"): the
 * option's own line and a pointer elsewhere, no answer of its own. A lone line ("Okay, thanks.") is an answer.
 */
function lineThenSameAs(steps) {
  return Array.isArray(steps) && steps.length > 1 && typeof steps[0]?.player === "string"
    && steps.slice(1).every((step) => step?.type === "jump" && /^(above|below)/i.test(String(step.reference ?? "")));
}

/** A step body that actually says something (usable as a jump target). */
function realBody(steps) {
  return Array.isArray(steps) && steps.length > 0 && !jumpOnly(steps) ? steps : undefined;
}

/** Normalize option text so punctuation/prefix drift still matches ("Well," == "Well"). */
function normText(value) {
  return String(value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/**
 * The player's reply to something the NPC asked: yes or no, a price taken or turned down, thanks, "I see", "One more
 * thing...". Nothing with a question in it is one: Aris's "Okay, where is he? I'll kill him for you!" is a topic of
 * Aris's list (Transcript:Demon Slayer). "That's a bit expensive!" is left out: Oziach asks the same question again
 * after it (Transcript:Oziach). "I see" counts on its own or before punctuation: "I see you're the new Slayer Master
 * here." raises a topic.
 */
const REPLY_OPTION = new RegExp(`^(?:${[
  "(?:yes|yeah|yep|no|nope|sure|ok|okay|alright|all right)", "hmm,? no", "not (?:right )?now", "i'?ll take",
  "that'?s (?:a good deal|too much)", "sorry,? that'?s too", "here you go", "no way", "thanks?", "thank you",
  "one more thing", "i see(?=[.!,]|$)", "cancel", "none", "i'?ve another question",
].map((words) => `${words}\\b`).join("|")})`, "i");
function isReplyOption(text) {
  const value = String(text ?? "").trim();
  return !value.includes("?") && REPLY_OPTION.test(value);
}

/** An option that raises a topic or asks something ("Tell me about...", "What...", "...?"). */
const TOPIC_OPTION = /^(?:tell me|can you tell|could you tell|explain|what|why|how|where|who|when|which)\b/i;

/**
 * A menu that is the NPC's own question: some option replies to it and none raises a topic. Charles's how-much menu
 * (a glass, a keg, none) and a quest's Yes/No start prompt are; a menu with a question or topic in it is not.
 */
function isOfferMenu(step) {
  const texts = (step?.options ?? []).map((option) => String(option?.text ?? "").trim());
  return texts.some(isReplyOption) && !texts.some((text) => text.endsWith("?") || TOPIC_OPTION.test(text));
}

/** Significant words of an option, for similarity matching. */
function words(value) {
  return new Set(
    String(value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").split(" ").filter((w) => w.length > 2)
  );
}

/** Jaccard word overlap, 0..1. */
function similarity(a, b) {
  let inter = 0;
  for (const word of a) if (b.has(word)) inter++;
  const union = a.size + b.size - inter;
  return union ? inter / union : 0;
}

/**
 * Jump id -> the steps it stands for, for options that are only "same as above": the nearest option above with the
 * same text and an answer, in the same variant. The page's first one can be another question's (Kamen's brew and his
 * food are both "Okay then."; each wounded soldier has his own "What happened to you?"). Options the jump is under are
 * passed over. Left to resolveJump's other rules when the nearest is under an option with a condition the jump is not
 * under: Rick's free-to-play crystal answer is no answer for a member.
 */
function collectSameAsAbove(record) {
  const above = new Map();
  for (const variant of [record?.steps, ...Object.values(record?.variants ?? {})]) {
    const seen = new Map();
    const walk = (steps, under) => (steps || []).forEach((step) => {
      for (const option of step.type === "random" ? [] : step.options ?? []) {
        const key = normText(option.text);
        const body = Array.isArray(option.steps) ? option.steps : [];
        const jump = typeof body[0]?.player === "string" ? body[1] : body[0];
        const list = seen.get(key) ?? [];
        if (jump?.type === "jump" && !Array.isArray(jump.steps) && /^above/i.test(String(jump.reference ?? ""))) {
          const nearest = list.filter((entry) => !under.includes(entry.option)).at(-1);
          if (nearest && nearest.under.every((entry) => !entry.condition || under.includes(entry))) above.set(jump.id, nearest.option.steps);
        } else if (realBody(typeof body[0]?.player === "string" ? body.slice(1) : body)) {
          seen.set(key, [...list, { option, under }]);
        }
        walk(body, [...under, option]);
      }
      if (step.type === "random") for (const alternative of step.options ?? []) walk(alternative.steps, under);
      walk(step.steps, under);
    });
    walk(variant, []);
  }
  return above;
}

/** Option text -> steps across every variant of a transcript page; real bodies win. */
function collectPageOptions(record) {
  const byText = new Map();
  const list = [];
  const walk = (steps) => (steps || []).forEach((step) => {
    for (const option of step.options ?? []) {
      const key = normText(option.text);
      const body = Array.isArray(option.steps) ? option.steps : [];
      if (key) {
        list.push({ key, words: words(option.text), steps: body });
        if (!byText.has(key) || (jumpOnly(byText.get(key)) && !jumpOnly(body))) byText.set(key, body);
      }
      walk(option.steps);
    }
    walk(step.steps);
  });
  if (record) {
    if (record.steps) walk(record.steps);
    for (const variant of Object.values(record.variants ?? {})) walk(variant);
  }
  return { byText, list, sameAsAbove: collectSameAsAbove(record) };
}

/** Normalized line text -> the steps that follow it, across a page's variants. */
function collectPageLines(record) {
  const lines = new Map();
  const walk = (steps) => {
    if (!Array.isArray(steps)) return;
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      const text = typeof step.player === "string" ? step.player
        : typeof step.npc === "string" ? step.npc
        : step.type === "line" && typeof step.text === "string" ? step.text
        : undefined;
      if (text) {
        const key = normText(text);
        if (key && !lines.has(key)) lines.set(key, steps.slice(i));
      }
      walk(step.steps);
      for (const option of step.options ?? []) walk(option.steps);
    }
  };
  if (record) {
    if (record.steps) walk(record.steps);
    for (const variant of Object.values(record.variants ?? {})) walk(variant);
  }
  return lines;
}

/** The first menu, including condition containers but never another menu's options. */
function topLevelMenu(steps, nested = false) {
  const direct = (steps ?? []).find(step => step.type === "choice" && step.options?.length);
  if (direct) return direct;
  if (!nested) return undefined;
  const menus = [];
  const visit = (nodes) => {
    for (const step of nodes ?? []) {
      if (step.type === "choice" && step.options?.length) menus.push(step);
      else if (step.type === "condition") visit(step.steps);
    }
  };
  visit(steps);
  // A recovered historical menu has no guard context: never choose among alternatives.
  return menus.length === 1 ? menus[0] : menus.length > 1 ? null : undefined;
}

/** Named source actors establish menu ownership on pages shared by several NPCs. */
function sourceSpeakers(steps) {
  const speakers = new Set();
  const visit = (nodes) => {
    for (const step of nodes ?? []) {
      const speaker = normText(step.speaker);
      if (speaker && speaker !== "player" && speaker !== "playername") speakers.add(speaker);
      visit(step.steps);
      for (const option of step.options ?? []) visit(option.steps);
    }
  };
  visit(steps);
  return speakers;
}

/**
 * The menu "above" the given variant on its page: the nearest earlier variant with
 * a menu. The wiki writes "same as above" tails ({{tact|above}}) that
 * continue into the previous variant's menu, which is not linked in the dump.
 */
/** The in-person standard menu a line-plus-jump-tail variant continues into, per page (the Slayer cape bypass). */
const STANDARD_MENU_SLUGS = {
  "Konar quo Maten": "standard-dialogue-if-the-player-has-at-least-75-combat-level",
  Nieve: "standard-dialogue-slayer-master",
};

function collectMenuBefore(record, variantName, { initial = false, callerName, page } = {}) {
  const variants = record?.variants ?? {};
  const keys = Object.keys(variants);
  const currentSpeakers = initial ? sourceSpeakers(variants[variantName]) : null;
  const actor = normText(callerName) || (currentSpeakers?.size === 1 ? [...currentSpeakers][0] : "");
  if (initial && (!actor || currentSpeakers.size > 1 || (currentSpeakers.size === 1 && !currentSpeakers.has(actor)))) return undefined;
  const family = variantName ? String(variantName).split("-")[0] : "";
  const index = variantName ? keys.indexOf(variantName) : -1;
  const upto = index === -1 ? keys.length : index;
  let menu;
  for (let i = 0; i < upto; i++) {
    // Stay within the same variant family ("sir-prysin-*"), or a page shared by
    // several NPCs would continue into an unrelated NPC's menu.
    if (family && keys[i].split("-")[0] !== family) continue;
    if (initial) {
      const speakers = sourceSpeakers(variants[keys[i]]);
      if (speakers.size !== 1 || !speakers.has(actor)) continue;
    }
    const found = topLevelMenu(variants[keys[i]], initial);
    if (found === null) menu = undefined; // An ambiguous nearer variant rules out older menus.
    else if (found) menu = { step: found, rest: [], record: undefined };
  }
  // A variant that is only its line(s) plus a "same as above" tail (the Slayer cape
  // bypass: the cape line, then the standard menu) continues into that master's
  // in-person standard menu, named explicitly per page: the nearest earlier menu
  // on the page is usually a contact-spell or historical one, not the talk menu.
  if (!menu && !initial && variantName) {
    const steps = variants[variantName];
    const tailJump = Array.isArray(steps) && steps.length > 1
      && steps.slice(1).every((s) => s?.type === "jump" && /^above/i.test(String(s.reference ?? "")));
    if (tailJump) {
      const target = page ? STANDARD_MENU_SLUGS[page] : undefined;
      const slug = target && variants[target] ? target : "standard-dialogue";
      const found = topLevelMenu(variants[slug], initial);
      if (found) menu = { step: found, rest: [], record: undefined };
    }
  }
  return menu;
}

/**
 * The base variant of a "talking to X again" section. Such a section repeats the
 * conversation above it, so its bare `{{tact|previous}}` means that conversation's
 * menu. Only the exact `<variant>-again` pair counts, so a `previous` on a page
 * that is not simply a repeat (Song of the Elves' "once he is in Lletya") is left
 * alone.
 */
function collectPreviousVariant(record, variantName) {
  const name = String(variantName ?? "");
  if (!name.endsWith("-again")) return undefined;
  const base = record?.variants?.[name.slice(0, -"-again".length)];
  return Array.isArray(base) ? base : undefined;
}

/**
 * The wiki marks a conditional with `{{tcond|If X:}}` and puts the guarded text
 * after it. The parser sometimes emits that guard as an empty condition followed
 * by the text as a sibling, so attach the following run of non-condition steps to
 * the empty condition. Without this the text plays unconditionally.
 */
function nestOrphanConditions(steps) {
  if (!Array.isArray(steps)) return [];
  const flat = [];
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    if (step.type === "condition" && !(step.steps && step.steps.length)) {
      const branch = [];
      let j = i + 1;
      while (j < steps.length && steps[j].type !== "condition") {
        const sibling = steps[j++];
        branch.push(sibling);
        // A return to the menu ends a guarded answer. Following siblings
        // are the ordinary answer when the guard is false (e.g. Pierre).
        if (sibling.type === "jump" && sibling.reference === "previous") break;
      }
      if (branch.length) {
        flat.push({ ...step, steps: branch });
        i = j - 1;
        continue;
      }
    }
    flat.push(step);
  }
  return flat.map((step) => {
    if (step.options?.length) {
      return { ...step, options: step.options.map((option) => ({ ...option, steps: nestOrphanConditions(option.steps || []) })) };
    }
    if (step.steps?.length) return { ...step, steps: nestOrphanConditions(step.steps) };
    return step;
  });
}

/**
 * The quest start warning ("Before starting this quest, be aware that your combat level is
 * lower than the recommended level of N") sits under this exact wiki condition. Plugins that
 * need other wording answer their own conditions first; this only settles the bare form.
 */
function combatLevelCondition(player, text) {
  const match = /^If the player's combat level is lower than (\d+):$/.exec(String(text ?? ""));
  return match ? player.getSkillManager().getCombatLevel() < Number(match[1]) : null;
}

/**
 * The transcripts' bare skill-level wording, "If the player has at least 46 Hunter:" and its
 * siblings "under 46 Hunter" / "less than 60 Smithing", answered from the player's base level in
 * that skill: the Wiki marks these not boostable (Hunter Guild, Blast Furnace), as Rumours.Hunter.js
 * and AtFirstLight.Quest.js read them. A plugin answers a boostable one first (Adventurer Ada's Sailing).
 * Unanswered, a sibling run took its first branch whatever the level, so
 * Pellem and Imia refused every player (issue #4434). Plugins answer their own conditions first.
 */
function skillLevelCondition(player, text) {
  const match = /^If the player has (at least|under|less than) (\d+) ([A-Z][a-z]+):$/.exec(String(text ?? ""));
  if (!match) return null;
  const skill = Skill.values().find((entry) => entry.getName().toLowerCase() === match[3].toLowerCase());
  if (!skill) return null;
  const level = player.getSkillManager().getMaxLevel(skill);
  return match[1] === "at least" ? level >= Number(match[2]) : level < Number(match[2]);
}

/** First-true (else first-unknown, else none) pick for a run of sibling conditions. */
function chooseCondition(run, resolveCondition) {
  const answers = run.map((condition) => resolveCondition(condition));
  let index = answers.findIndex((answer) => answer === true);
  if (index === -1) {
    // A sibling kept after a chosen true branch (afterTrue) is never the unknown fallback: an
    // unanswered sibling must not play once the group's branch has already been taken.
    const unknown = answers.findIndex((answer, i) => answer === null && !run[i].afterTrue);
    // Every condition answered false: the guarded content does not apply.
    if (unknown === -1) return null;
    index = unknown;
  }
  return { index, condition: run[index], answer: answers[index] };
}

/**
 * Flatten a transcript into a linear play queue.
 *
 * Conditions are resolved through `opts.resolveCondition` (true/false/null). For a
 * run of sibling conditions the first true one wins; if none is true the first the
 * resolver could not answer wins, so behaviour is unchanged when no plugin resolves
 * them. If every condition is explicitly false the guarded content is skipped.
 * `opts.lazyConditions` leaves each run as a `condition_run` step for the live
 * runner to resolve when it is reached, so earlier choices/actions are observed.
 * Jumps resolve through `opts.resolveJump`; unresolved jumps fall through.
 * `opts.wrapBranch` can splice bookkeeping steps in front of a chosen branch.
 */
function flatten(steps, opts = {}) {
  steps = nestOrphanConditions(steps);
  const resolveCondition = typeof opts.resolveCondition === "function" ? opts.resolveCondition : () => null;
  const resolveJump = typeof opts.resolveJump === "function" ? opts.resolveJump : () => null;
  const wrapBranch = typeof opts.wrapBranch === "function" ? opts.wrapBranch : (_chosen, branch) => branch;

  const out = [];
  for (let position = 0; position < steps.length; position++) {
    if (opts.stopped) break;
    const step = steps[position];
    if (step.type === "jump") {
      // Some wiki exports inline the target body on a "continue" jump instead
      // of storing it in the page-level jump table. Prefer that body so nested
      // quest branches do not stop at the jump marker.
      const target = Array.isArray(step.steps) ? step.steps : resolveJump(step, steps[position - 1] ?? step.previousLine, steps[position + 1]);
      // "end": a jump we cannot replay. Stop rather than leak into the next step.
      if (target === "end") {
        out.push({ type: "end" });
        opts.stopped = true;
        break;
      }
      // { menu }: "shows other/previous/initial options" - replay a menu already seen.
      if (target && typeof target === "object" && target.menu) {
        out.push({ type: "gomenu", menu: target.menu, ...(target.via ? { via: target.via } : {}),
          ...(typeof target.chosen === "string" ? { chosen: target.chosen } : {}) });
        continue;
      }
      // Expanded when the conversation reaches it (startDialogue's run), so its conditions see
      // what happened before it: Percy's unlock menu after a purchase. Expanding it here also
      // recursed forever when a jump led back into its own branch.
      if (Array.isArray(target)) out.push({ type: "jump_to", steps: target });
      continue;
    }
    if (step.type !== "condition") {
      out.push(step);
      continue;
    }
    const runStart = position;
    while (steps[position + 1]?.type === "condition") position++;
    const run = steps.slice(runStart, position + 1);
    if (opts.lazyConditions) {
      // The step before the run, for a branch that opens with a same-as jump (resolveJump's `previous`).
      out.push({ type: "condition_run", run, ...(runStart > 0 ? { before: steps[runStart - 1] } : {}) });
      continue;
    }
    const chosen = chooseCondition(run, resolveCondition);
    if (!chosen) continue;
    const step_ = chosen.condition;
    out.push(...wrapBranch(step_, flatten(step_.steps || [], opts)));
    if (opts.stopped) break;
    if (continues(step_.steps)) {
      out.push(...flatten(run.slice(chosen.index + 1), opts));
      if (opts.stopped) break;
    }
  }
  return out;
}

/**
 * The shop an open_shop step opens. A shop page split into versions lists them in
 * `step.shops` ("Ned's Handmade Rope (100% Wool) (Default)", "... (Fremennik Isles)");
 * "npc-dialogue:shop" lets a plugin pick one by game state, else the Default version opens.
 */
/** Four 53-character lines a page: the layout before ChatTextLayout, for a core without it. */
function characterPages(text) {
  const lines = Misc.wrapText(text, 53);
  const pages = [];
  for (let start = 0; start < lines.length; start += 4) pages.push(lines.slice(start, start + 4).join(" "));
  return pages;
}

/**
 * The shops an open_shop target names: by exact name, else by name without a leading "The", the fold
 * osrsreboxed-db's shop matching uses. A step targets the shops dump's page key ("Auburn Pub") while
 * shops.json shows the recorded title ("The Auburn Pub", see import-osrs-shops.mjs display_name).
 */
function shopsNamed(target) {
  const shops = ShopDefinition.all();
  const exact = shops.filter((shop) => shop.getName() === target);
  if (exact.length > 0 || typeof target !== "string") return exact;
  const bare = (name) => name.replace(/^the\s+/i, "");
  return shops.filter((shop) => bare(shop.getName()) === bare(target));
}

function shopName(api, player, npcId, step) {
  if (!Array.isArray(step.shops)) return step.target;
  const request = { player, npcId, target: step.target, shops: step.shops, shop: null };
  api.emitCustomEvent("npc-dialogue:shop", request);
  return request.shop ?? step.shops.find((name) => name.endsWith(" (Default)"));
}

/**
 * A "counted" random: {type: "random", count: N, non_repeating: true} plays N alternatives drawn without
 * replacement, one after the other (osrsreboxed-db PR 108, prospective contract: nothing in the current data has a
 * count). Wiki "Transcript:In Search of the Myreque", Convincing Curpile Fyod (page lines 269 and 378-400): "A random
 * dialogue is selected, three times, non-repeating, from the following:" then, as siblings after it, "After the first
 * question is answered:" and "After the second ...", each ending "(Continues above)" (the marker to go back and draw the
 * next one), and "After the third question is answered:" whose own conditions give the result.
 * void (pinned 2b8e267836a8) game/src/main/kotlin/content/area/morytania/mort_myre_swamp/CurpileFyod.kt agrees: runQuiz
 * draws three of the questions without repeats (:91 `shuffled(random).take(3)`), says the ordinal before each (:94-100),
 * an acknowledgement after each (:103-108: "...First question answered." / "Second..." / "Third..."), and the result after
 * the third (:111-120: three correct passes, else "you got N correct" and a knock-out).
 * Only an immediately following run of conditions headed "After the <ordinal> question is answered" is loop machinery,
 * and "(Continues above)" is the loop signal only inside those blocks, not an action elsewhere.
 */
const DRAW_ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth"];
const AFTER_DRAW = /^After the (first|second|third|fourth|fifth|sixth) question is answered:?$/i;
const CONTINUES_ABOVE = /^\(?\s*Continues above\s*\)?$/i;
const DRAW_PLACEHOLDER = /\[first\/second\/third and final\]/g;

/** `steps` with the wiki's "[first/second/third and final]" replaced in every spoken string; other text is untouched. */
function fillDrawOrdinal(value, phrase) {
  if (Array.isArray(value)) return value.map((entry) => fillDrawOrdinal(entry, phrase));
  if (!value || typeof value !== "object") return value;
  const out = {};
  for (const [key, entry] of Object.entries(value)) {
    out[key] = (key === "text" || key === "npc" || key === "player") && typeof entry === "string"
      ? entry.replace(DRAW_PLACEHOLDER, phrase)
      : fillDrawOrdinal(entry, phrase);
  }
  return out;
}

/** The text of the first spoken line of `steps` (the question a draw asks), before any substitution. */
function firstSpokenText(steps) {
  for (const step of Array.isArray(steps) ? steps : []) {
    if (typeof step?.text === "string" && step.type === "line") return step.text;
    if (typeof step?.npc === "string") return step.npc;
  }
  return "";
}

/**
 * The dump leaves "unavailable" where a transcript opens with an editor's note ("All 3 share the same dialogue") or a
 * broken heading. The conversation starts at the first step after it; with nothing after it the marker stands.
 */
function withoutOpeningNotes(steps) {
  const first = steps.findIndex((step) => step?.type !== "unavailable");
  return first > 0 ? steps.slice(first) : steps;
}

function startDialogue(api, event, steps, branches = {}, context = {}) {
  context.jumps = 0;
  const { player } = event;
  const manager = player.getDialogueManager();
  // Scoped cancellation is an opt-in contract of trusted named playback.
  // Ordinary/quest callers retain the existing unowned presentation path.
  const sender = event.explicit === true ? player.getPacketSender() : undefined;
  const owner = sender ? Object.freeze({}) : undefined;
  let cancelled = false;
  // Opt-in notices follow the actual draw, including lines sent later by the chain.
  function presented(notice) {
    notice.onPresented?.(player.getPacketSender().getSubInterfaceAt((162 << 16) | 568));
  }
  function observeDraw(notice, dialogue) {
    if (!notice.onPresented) return;
    const send = dialogue.send.bind(dialogue);
    dialogue.send = (recipient) => {
      send(recipient);
      presented(notice);
    };
  }
  function presentOwned(present) {
    const result = owner ? sender.withChatboxOwner(owner, present) : present();
    event.afterPresent?.(owner);
    return result;
  }
  function startChain(builder) {
    if (cancelled) return;
    // Native Continue and redisplay send entries directly, after startDialogues returns.
    if (event.afterPresent) {
      for (const entry of builder.getDialogues().values()) {
        if (entry instanceof ActionDialogue) continue;
        const send = entry.send.bind(entry);
        entry.send = player => {
          send(player);
          event.afterPresent(owner);
        };
      }
    }
    manager.startDialogues(builder, owner);
  }
  function cancel() {
    if (cancelled || !owner) return false;
    cancelled = true;
    const ownsChain = manager.getOwner() === owner;
    const closed = sender.closeChatboxFor(owner);
    // Closing emits synchronous interface hooks which may install a new chain.
    if (manager.getOwner() === owner) manager.reset();
    return ownsChain || closed;
  }
  const npcId = event.npcId;
  const definition = event.definition;
  const startedOn = player.getLocation?.()?.clone ? tileOf(player) : null;
  const close = () => player.getPacketSender().sendInterfaceRemoval();
  /** Ends a `whileTalking` talk whose player has died or left; true when it did. */
  function cutShort() {
    if (event.whileTalking !== true || stillTalking(player, event.npc)) return false;
    close();
    return true;
  }
  // Only warn when a conversation had nothing to show; a terminal wiki
  // "unavailable" marker after real dialogue is just the end of the branch.
  let playedAny = false;
  const unavailable = () => {
    close();
    if (!playedAny) player.sendMessage("That conversation isn't available right now.");
  };

  // Menus seen so far, for the wiki "shows other/previous/initial options" jumps.
  context.currentMenu = undefined;
  context.menuHistory = [];
  // The option picked last and the menu it was in ({ menu, option }): a menu drawn while its branch plays is asked
  // from there, and that is where its replies' "shows other options" go back to.
  context.branch = undefined;

  // Ordered option records power the wiki "jump above" shortcut (repeated menus).
  const records = [];
  const recordsByText = new Map();
  const optionRecords = new WeakMap();
  const recordOption = (option) => {
    let record = optionRecords.get(option);
    if (record) return record;
    record = { id: records.length, text: String(option.text ?? ""), steps: Array.isArray(option.steps) ? option.steps : [] };
    optionRecords.set(option, record);
    records.push(record);
    const key = normText(record.text);
    const list = recordsByText.get(key);
    if (list) list.push(record); else recordsByText.set(key, [record]);
    return record;
  };

  const resolveCondition = (step) =>
    PluginManager.emitNpcDialogueCondition({
      player, npc: event.npc, npcId, definition, pages: context.pages, playing: context.playing,
      text: step.text, stepId: step.id,
    }) ?? combatLevelCondition(player, step.text) ?? skillLevelCondition(player, step.text)
      ?? commonCondition(api, player, context.playing?.page, step.id, step.text);

  // "shows other/previous/initial options" ({{tact|other}} etc.) replays a menu
  // that has already been shown. "previous2/3" walk further back, "initial" is
  // the first menu of the conversation. "other" is the menu again, whole: the Wiki's "Shows other options" doesn't say
  // whether the option just picked is in it, and live does both (whole: Dusty Aliv, RSProx 3009 t1777; Irene, 711
  // t9951; without it: Jex, 331 t2806). "same" and "without" are no Wiki values: osrsreboxed-db's capture sources and
  // corrections write them where a capture shows which. "same" is the menu again with the option just picked (Client of
  // Kourend's store owners, Enlightened Journey's item menu after a refusal, One Small Favour, Garden of Tranquillity's
  // Charm refusals); "without" is the menu without it (otherOptionsOf).
  const resolveMenuJump = (reference) => {
    const current = context.currentMenu;
    const history = context.menuHistory;
    if (/^same$/i.test(reference)) return current ? { menu: current, via: "same" } : "end";
    if (/^without$/i.test(reference)) return current ? otherOptionsOf(current) : "end";
    if (/^other/i.test(reference)) return current ? replyGoesUp(current) ?? { menu: current, via: "other" } : "end";
    if (/^initial/i.test(reference)) return history[0] || context.pageInitialMenu
      ? { menu: history[0] ?? context.pageInitialMenu } : "end";
    const match = /^previous(\d*)/i.exec(reference);
    const back = match && match[1] ? Number(match[1]) : 1;
    // A submenu's way back is the menu whose option opened it (Daero's "Return to previous menu" goes back to his
    // topics, whichever topic was opened before), not merely the menu shown before it.
    let opened = current;
    for (let step = 0; opened && step < back; step++) opened = menuThatOpened(opened);
    if (opened) return { menu: opened };
    const index = current ? history.indexOf(current) : history.length - 1;
    // "previous" on the first menu means the menu the option came from; only walk
    // further back when the conversation actually has earlier menus.
    const target = index - back >= 0 ? history[index - back] : current ?? history[history.length - 1];
    if (target) return { menu: target };
    // A "talking to X again" section ends with {{tact|previous}} before this
    // conversation has shown a menu. The wiki's "shows previous options" is the
    // menu of the conversation the section repeats, not the end of the chat; the
    // pouch branch behind that menu is what advances the quest (Cyreg, #5596).
    if (/^previous$/i.test(reference) && !current && history.length === 0
      && context.pagePreviousVariant && context.pageMenuBefore) {
      return { menu: context.pageMenuBefore };
    }
    return "end";
  };

  // The menu shown in this chat with an option that opens `menu` (its first step is that menu). Steps are rebuilt per
  // run, so menus are matched on their option texts; the latest copy shown wins.
  const menuTexts = (menuStep) => (menuStep?.options || []).map((entry) => String(entry?.text ?? "")).join("|");
  const menuThatOpened = (menu) => {
    const texts = menuTexts(menu?.step);
    if (!texts) return undefined;
    return [...context.menuHistory].reverse().find((shown) => shown !== menu && (shown.step?.options || []).some((entry) =>
      entry?.steps?.[0]?.type === "choice" && menuTexts(entry.steps[0]) === texts));
  };

  // True when an option's own branch draws a menu with these options: through condition branches, inline jump
  // bodies, random alternatives and called branches, not through other menus' options. Matched on option texts too.
  const branchDraws = (steps, texts, seen = new Set()) => (steps ?? []).some((entry) => {
    if (!entry || typeof entry !== "object") return false;
    if (entry.type === "choice") return menuTexts(entry) === texts;
    if (entry.type === "call" && typeof entry.branch === "string" && !seen.has(entry.branch)) {
      seen.add(entry.branch);
      return branchDraws(branches?.[entry.branch], texts, seen);
    }
    if (entry.type === "random" && (entry.options ?? []).some((alternative) => branchDraws(alternative.steps, texts, seen))) {
      return true;
    }
    return Array.isArray(entry.steps) && branchDraws(entry.steps, texts, seen);
  });
  // Where a menu about to be drawn is asked from ({ menu, option }): the option picked last, or one it was picked
  // under, whose branch draws it. A menu after the end of every such branch has none.
  const askedFrom = (menuStep) => {
    const texts = menuTexts(menuStep);
    if (!texts) return undefined;
    for (let at = context.branch; at; at = at.menu.parent) if (branchDraws(at.option.steps, texts)) return at;
    return undefined;
  };
  // "Shows other options" after the player replies to a question the NPC asked under another menu's option is that menu
  // again, not the question, and without the option that led down: live draws it so after the Makeover Mage's amulet,
  // the High Priest's circlet and the Sophanem guard's tinderbox and torch (RSProx 1608 and 331), and the video of
  // Lucrezia's ale yeast shows the tutor menu back (#7940). The way up passes over menus that were questions themselves
  // (Charles's how-much menu after the buy-it-now Yes/No goes back to the drinks list); with nothing left above
  // (Cyreg Paddlehorn's "Okay, thanks." under Cyreg's first menu, In Search of the Myreque) the reply's own menu comes
  // back whole. An option that is no reply comes back as its jump says ("other" whole, "without" otherOptionsOf's).
  // A "without" jump never goes up, whatever the option's words: "Yes, it wasn't so easy getting in here." is a topic of
  // the spirits of the Elid's list.
  // `chosen` is the option that led down, as an "other options" notice has it.
  const replyGoesUp = (menu) => {
    const picked = context.branch?.menu === menu ? context.branch.option : undefined;
    if (!picked || !isReplyOption(picked.text)) return undefined;
    let above = menu.parent;
    while (above && isOfferMenu(above.menu.step)) above = above.menu.parent;
    return above ? { menu: above.menu, via: "other", chosen: above.option.text } : { menu, via: "other" };
  };
  // A "without" jump back on the menu the option was picked from is that menu without the option: where a capture shows
  // it, live leaves out the topic just heard and offers the rest, a topic heard before included (RSProx 331: Jex
  // t2806-t3520, the Sphinx t4511-t5069; 3173: the Cooking tutor t799-t1386; 3265: Undor, Esther; 727: Ish the
  // Navigator, Captain Kalt, Ignisia). A menu the option was not picked from (a jump outside a branch) comes back whole,
  // and so does one that would be left with fewer than two options (presentMenu).
  const otherOptionsOf = (menu) => {
    const picked = context.branch?.menu === menu ? context.branch.option?.text : undefined;
    return { menu, via: "other", ...(typeof picked === "string" && picked.trim() ? { chosen: picked } : {}) };
  };

  // "jump above" targets the same option's earlier occurrence, else the option
  // defined just before this one. Wiki jump ids lost their targets in the dump.
  const resolveJump = (step, previous, nextStep) => {
    const reference = String(step.reference ?? "");
    // A jump that opens a condition branch follows the line before the condition run: the Old Crone's "Do you have
    // such a thing as a ghostspeak amulet?" then "If the player doesn't have the ghostspeak amulet: (same as above)".
    const opensCondition = previous?.type === "condition_chosen";
    const viaCondition = opensCondition && previous.before;
    if (viaCondition) previous = previous.before;
    if (/^(other|same$|without$|previous\d*|initial)/i.test(reference)) return resolveMenuJump(reference);
    const sameAsAbove = context.pageSameAsAbove?.get(step.id);
    if (sameAsAbove) {
      return typeof previous?.player === "string" && typeof sameAsAbove[0]?.player === "string" ? sameAsAbove.slice(1) : sameAsAbove;
    }
    // The player asks one of the page's questions again (Percy's "Is there anything else I can
    // unlock here?" after a purchase): carry on as that question does, without saying it twice.
    if (/^(above|below)/i.test(reference) && typeof previous?.player === "string") {
      const question = normText(previous.player);
      const asked = realBody(context.pageOptions?.get(question))
        ?? realBody((recordsByText.get(question) ?? [])[0]?.steps);
      const repeatsLine = typeof asked?.[0]?.player === "string" && normText(asked[0].player) === normText(previous.player);
      // The question's own option (its line, then this jump) is no answer: replaying it says the line again and
      // reaches this jump again, until the jump limit (Matthias's "Could I have a go with your bird?").
      const ownOption = asked && (asked.includes(step) || (repeatsLine && lineThenSameAs(asked)));
      if (asked && !ownOption) return realBody(repeatsLine ? asked.slice(1) : asked) ?? asked;
    }
    // After an NPC line, "same as above" carries on as that line does where the page first has
    // it (Bryn's first-time "What is this place?" continues as his full explanation). So does a
    // player line that is no question of the page's (Barlak's "It's a giant snail shell!" after the
    // tortoise shells goes on as his snail shell variant does).
    // A speaker "line" counts here only before a condition run (the Old Crone's line is one).
    const npcLine = typeof previous?.npc === "string" ? previous.npc
      : typeof previous?.player === "string" && !context.pageOptions?.has(normText(previous.player)) ? previous.player
      : viaCondition && previous?.type === "line" && typeof previous.text === "string" ? previous.text : undefined;
    if (/^(above|below)/i.test(reference) && npcLine !== undefined) {
      const after = context.pageLines?.get(normText(npcLine))?.slice(1);
      if (after?.length && after[0] !== step && !jumpOnly(after)) return after;
    }
    // Prefer the queued continuation to guessing another historical option.
    // Jorral's contact explanations end at "below" before their follow-up menu.
    // Explicit inline targets and the matching question/line continuations above
    // retain priority; null lets flatten continue into the queued menu.
    if (/^below/i.test(reference) && nextStep?.type === "choice") return null;
    const current = context.currentRecord;
    /**
     * True when a candidate would replay the branch the jump is in. A wiki jump
     * whose target was lost falls back to "the most similar option", which can be
     * the very option containing the jump (Garden of Tranquillity's retake menu,
     * X Marks' "I'm looking for a quest."); resolving to "end" beats looping.
     */
    const sameBranch = (candidate) => {
      if (!candidate || !current?.steps) return true;
      if (candidate === current.steps) return true;
      const signature = (steps) => (steps ?? [])
        .map((entry) => typeof entry?.player === "string" ? `p:${entry.player}`
          : typeof entry?.npc === "string" ? `n:${entry.npc}`
          : entry?.type === "line" && typeof entry?.text === "string" ? `l:${entry.text}` : null)
        .filter(Boolean).join("|");
      const mine = signature(current.steps);
      return mine.length > 0 && signature(candidate) === mine;
    };
    // A random alternative ending "same as above" repeats the previous alternative's
    // continuation, not an unrelated menu elsewhere on the page. When that one is itself only a
    // line and "same as above", the chain goes on up to the first with more: the Ghost
    // villagers' four support answers each end "same as above" back to the first one's
    // signature box (rsprox captures, 20261112T092603-5ab63b4: one answer line, then the box).
    if (/^above/i.test(reference) && current?.randomOptions) {
      for (let index = current.randomIndex - 1; index >= 0; index--) {
        let continuation = realBody(current.randomOptions[index]?.steps);
        while (
          continuation?.length &&
          (typeof continuation[0]?.player === "string" ||
            typeof continuation[0]?.npc === "string" ||
            continuation[0]?.type === "line")
        ) {
          continuation = continuation.slice(1);
        }
        continuation = realBody(continuation);
        if (continuation?.length) return continuation;
      }
    }
    const key = current ? normText(current.text) : "";
    // A jump never leads back into the branch it is in: that replays the branch forever.
    const elsewhere = (steps) => (steps && steps !== current?.steps ? steps : undefined);
    // The same option text (normalized) shown earlier, anywhere on the page.
    const sameText = current ? (recordsByText.get(key) ?? []).find((record) => record.steps !== current.steps) : undefined;
    const fromPage = key ? elsewhere(context.pageOptions?.get(key)) : undefined;
    // Near text: a page option whose normalized text contains (or is contained by)
    // this one, e.g. "Aris said..." vs "Fortune-teller Aris said...".
    const near = key.length >= 8
      ? (context.pageOptionList ?? [])
          .filter((option) => option.key.length >= 8 && option.key !== key && (option.key.includes(key) || key.includes(option.key)))
          .sort((a, b) => Math.abs(a.key.length - key.length) - Math.abs(b.key.length - key.length))
          .map((option) => realBody(option.steps))
          .find(Boolean)
      : undefined;
    // Same question reworded ("...Count Draynor?" vs "...this vampyre?"): best
    // word overlap on the page, above a confidence floor.
    let similar;
    if (key.length >= 8) {
      const target = words(current ? current.text : "");
      const best = (context.pageOptionList ?? [])
        .map((option) => ({ steps: realBody(option.steps), score: option.words ? similarity(target, option.words) : 0 }))
        .filter((candidate) => candidate.steps)
        .sort((a, b) => b.score - a.score)[0];
      if (best && best.score >= 0.5) similar = best.steps;
    }
    // "Same as above" can point at an inline line rather than an option (e.g. a
    // repeat option for dialogue the player already spoke in this branch).
    const fromLine = key.length >= 8 ? realBody(context.pageLines?.get(key)) : undefined;
    // An option that is only its own line and same-as jumps (Necrovarus's "What happened to everyone here?",
    // lineThenSameAs) is no answer either: its jump is skipped in turn and resolves here again, forever.
    // A body that plays this same jump again resolves here again (the Wise Old Man's "Okay, 99,000 coins is
    // fine.": the page's copy of the option differs from the menu's, so sameBranch does not see it).
    // It also looks through condition branches, inline jump bodies and called branches (not other menus' options):
    // Timfraku's "I've been doing some work around the village." lands on the page's copy, whose called branch is only
    // the jump being resolved, so the option replayed itself until the jump limit.
    const replaysJump = (steps, seen = new Set()) => (steps ?? []).some((entry) => {
      if (!entry || typeof entry !== "object") return false;
      if (entry === step || (step.id && entry.type === "jump" && entry.id === step.id)) return true;
      if (entry.type === "call" && typeof entry.branch === "string" && !seen.has(entry.branch)) {
        seen.add(entry.branch);
        return replaysJump(branches?.[entry.branch], seen);
      }
      return entry.type !== "choice" && Array.isArray(entry.steps) && replaysJump(entry.steps, seen);
    });
    const answers = (candidate) => candidate && !sameBranch(candidate) && !lineThenSameAs(candidate) && !replaysJump(candidate);
    // The player has just said their line: the pick carries on with the answer, not its own question (the same
    // line twice for the Entrance Guardian's "Can you explain the different portals?", or another option's
    // question after it for Necrovarus's "How do I get into the town?").
    const unrepeated = (pick) => typeof previous?.player === "string" && typeof pick?.[0]?.player === "string"
      ? realBody(pick.slice(1)) ?? pick : pick;
    if (/^below/i.test(reference)) {
      const next = current ? records[current.id + 1] : records[0];
      const pick = [realBody(sameText?.steps), realBody(fromPage), near, similar, fromLine, realBody(next?.steps)]
        .find(answers);
      if (pick) return unrepeated(pick);
      if (!current && context.pageMenuBefore) return { menu: context.pageMenuBefore };
      // The menu's last option has nothing below it: the last record is then this one, and replaying it loops.
      const last = realBody(records[records.length - 1]?.steps);
      // No body there at all (a jump-only or empty record): the chat ends, as before. Only a last record that
      // is this option itself goes back to the menu above.
      if (!last) return "end";
      if (answers(last)) return unrepeated(last);
      return context.pageMenuBefore ? { menu: context.pageMenuBefore } : "end";
    }
    if (!/^above/i.test(reference)) return null;
    if (!current) {
      // "same as above" outside a menu continues into the menu above on the page.
      if (context.pageMenuBefore) return { menu: context.pageMenuBefore };
      const last = records[records.length - 1];
      return realBody(last?.steps) ?? "end";
    }
    // The option above; past options that are only their line and a same-as jump, to the first that has more.
    let above = current.id - 1;
    while (above > 0 && lineThenSameAs(records[above]?.steps)) above--;
    const prev = above >= 0 ? realBody(records[above]?.steps) : undefined;
    const candidates = [realBody(sameText?.steps), realBody(fromPage), near, similar, fromLine, prev];
    const pick = candidates.find(answers);
    if (pick) return unrepeated(pick);
    // Every candidate only replays this jump, and the option was picked from the last menu shown: that menu comes
    // back (Timfraku's "I've been doing some work around the village." returns to his four options after his reply,
    // rsprox_transcripts/237/01102.txt), rather than the chat closing. An option-less menu (a wiki-export gap, as in
    // the page's copy he lands on) is never drawn, so it is passed over. A jump that opens a condition branch still
    // ends: the Observatory professor's "If the player did not see this sign:" after a page-2 sign stands for the
    // page-1 copy, which ends the chat, and drawing the zodiac menu again would let the player keep guessing.
    const found = opensCondition ? [] : candidates.filter(Boolean);
    const shown = [context.currentMenu, ...[...context.menuHistory].reverse()].find((menu) => menu?.step?.options?.length);
    if (found.length && found.every((candidate) => replaysJump(candidate))
      && (shown?.step.options ?? []).some((option) => optionRecords.get(option) === current)) {
      return { menu: shown };
    }
    return "end";
  };

  const flattenOptions = () => ({ resolveCondition, resolveJump, lazyConditions: true,
    wrapBranch: (chosen, branch) => [{ type: "condition_chosen", id: chosen.id, text: chosen.text }, ...branch] });

  /**
   * `via` is how a menu jump reached it ("other" for "shows other options", whole, and for a "without" jump or a reply's
   * way up, which come back here with the option that led down from this menu as `chosen`: the topic just heard, or the
   * option a reply's way up came from). That option is the notice's `leaveOut`: `options` still has it, so a handler
   * can tell its menu by it, and the engine leaves it out after the handlers, unless that would leave fewer than two
   * options to pick. A handler whose NPC offers it again sets `leaveOut` to null. "same" brings the menu back whole,
   * with no `leaveOut`. A
   * plugin's npc-dialogue:menu handler can ask the question itself (`handled`), warn first (`warning`),
   * replace `options` with option nodes from this or an earlier menu (`history`), given the option
   * just chosen (`chosen`): an NPC whose "other options" are not simply this menu again, or name one
   * of the options as `select` to play it without drawing the menu. With `direct`, a menu that has one
   * option left after its conditions takes it without asking. `pageSize` and `moreLabel` shape a menu of more
   * than five options: the options on its first page and the words of its "More..." entry.
   */
  /**
   * `draw(pairs)` (optional): draws the offered options (label, pick, label, pick, ...) in place of the chatbox menu,
   * as an item box does with its own buttons.
   */
  function presentMenu(menu, offset = 0, tail = [], via = null, leaveOut = null, draw = null) {
    // A menu breaks the line-then-call link the called-branch jump rule relies on.
    context.lastSpoken = undefined;
    if (cancelled) return;
    const { step, rest, record } = menu;
    context.currentMenu = menu;
    const notice = {
      player, npc: event.npc, startedOn, npcId, definition, playing: context.playing,
      prompt: step.prompt || "Select an option", warning: null, options: step.options || [],
      leaveOut, history: context.menuHistory, via, chosen: context.lastChoice ?? null,
    };
    api.emitCustomEvent("npc-dialogue:menu", notice);
    // A plugin asked the question itself.
    if (notice.handled) return;
    const warned = context.warnedMenus ??= new WeakSet();
    if (notice.warning && !warned.has(step)) {
      warned.add(step);
      startChain(new DialogueChainBuilder()
        .add(new api.core.StatementDialogue(0, String(notice.warning)))
        .add(new ActionDialogue(1, { execute: () => presentMenu(menu, offset, tail, via, leaveOut) })));
      return;
    }
    if (!context.menuHistory.includes(menu)) context.menuHistory.push(menu);
    // An option the wiki guards ("If the player is wearing the Ring of Charos(a):") is hidden
    // only once a plugin answers its condition false; unanswered ones still show.
    const listed = Array.isArray(notice.options) ? notice.options : (step.options || []);
    const applying = listed.filter((option) =>
      !option.condition || resolveCondition({ text: option.condition, id: option.condition_id ?? option.id }) !== false);
    // The option that led down is left out once the handlers have seen the menu whole (`leaveOut`, kept or cleared),
    // where two options or more are left to pick. A menu that would be left with one or none (the others hidden by
    // their conditions, or taken out by a handler) comes back whole, as a topic's did before. No recording shows a menu
    // of one. The one recorded two-question list plays the other question at once (the Fairy Godfather's, 455-457,
    // which his plugin does); as a rule here that would alternate between two topics whose answers both end in "other
    // options" (Prospector Percy's), with no way out.
    const leftOut = typeof notice.leaveOut === "string" ? notice.leaveOut : null;
    const others = leftOut === null ? applying : applying.filter((option) => option?.text !== leftOut);
    const options = others.length >= 2 ? others : applying;
    // An option borrowed from an earlier menu continues as it did there, with that menu's own steps.
    const ownMenu = (option) => (step.options || []).includes(option) ? menu
      : context.menuHistory.find((shown) => (shown.step?.options || []).includes(option)) ?? menu;
    const more = options.length - offset > 5;
    // `pageSize`/`moreLabel` (set by an npc-dialogue:menu handler): how many options a paged menu shows before its
    // "More..." entry, and that entry's words (Lord Iorwerth's three and "More options..." in Regicide).
    const pageSize = more && Number.isInteger(notice.pageSize) && notice.pageSize > 0 && notice.pageSize < 5 ? notice.pageSize : 4;
    const visible = options.slice(offset, offset + (more ? pageSize : 5));
    // Record every option when the prompt is shown (not on selection) so that a
    // nested option's "jump above" can find its unselected sibling by text.
    visible.forEach(recordOption);
    const pairs = visible.flatMap((option) => {
      // A dump-gap option can carry blank text (the wording lives in its condition
      // or its first player line); fall back so the branch stays reachable.
      const formatted = formatPlayerText(option.text, player);
      const label = String(formatted ?? "").trim()
        || String(option.condition ?? "").replace(/^if\s+.*?:\s*/i, "").trim()
        || (option.steps ?? []).find((entry) => typeof entry?.player === "string")?.player
        || "Continue.";
      return [label, () => {
        if (cancelled || cutShort()) return;
        // The guard was answered when the menu was drawn; worn gear can come off while it stays open (a ring of
        // charos(a) for a [Charm] option), so ask again and draw the menu afresh if it no longer holds.
        if (option.condition && resolveCondition({ text: option.condition, id: option.condition_id ?? option.id }) === false) {
          presentMenu(menu, offset, tail, via, leaveOut);
          return;
        }
        // Quest-gated choices carry a slug like "quest:cook-s-assistant:start";
        // let the owning quest run its action, then play the branch.
        if (option.hook) {
          const hook = { player, npc: event.npc, startedOn, npcId, definition, hook: option.hook, quest: option.quest, option: option.text };
          api.emitCustomEvent("npc-dialogue:hook", hook);
          // The native option prompt is already closed; preserve any replacement UI.
          if (hook.end) return;
        }
        const choice = { player, npc: event.npc, startedOn, npcId, definition, option: option.text, prompt: step.prompt, stepId: option.id, pages: context.pages, playing: context.playing };
        api.emitCustomEvent("npc-dialogue:choice", choice);
        if (choice.end) return;
        const own = ownMenu(option);
        // A paged menu's "~ previous ~" goes back a page. The wiki writes it as a bare option with no action
        // (Transcript:Observatory Quest's sign menu), so the dump leaves it without steps.
        if (!option.steps?.length && PREVIOUS_PAGE_OPTION.test(String(option.text ?? "").trim())) {
          // The page shown before is the menu with an option that opens this one.
          const page = menuThatOpened(own);
          if (page) return presentMenu(page);
        }
        context.currentMenu = own;
        context.lastChoice = option.text;
        context.branch = { menu: own, option };
        // `choice.steps`: a handler fills an option the Wiki leaves without lines because another of the page's
        // variants already has them (the Monkey minder's quest-time menu repeats his two usual questions).
        const optionSteps = Array.isArray(choice.steps) ? choice.steps : option.steps || [];
        run([...optionSteps, ...(own === menu ? rest : own.rest || []), ...tail], recordOption(option));
        event.afterSelect?.();
      }];
    });
    // `notice.select`: one of the offered options plays at once, as if chosen, and no menu is drawn (live skips a menu
    // whose other options do not apply to this player: Zavistic's Zogre option before Zogre Flesh Eaters).
    const selected = notice.select ? visible.indexOf(notice.select) : -1;
    if (selected >= 0) return pairs[selected * 2 + 1]();
    // `direct` (set by an npc-dialogue:menu handler): a menu left with one option goes straight into it, as live
    // does where the Wiki notes so (Murder Mystery's evidence menu with one piece of evidence).
    if (notice.direct === true && visible.length === 1 && !more) return pairs[1]();
    if (more) pairs.push(typeof notice.moreLabel === "string" && notice.moreLabel ? notice.moreLabel : "More...", () => presentMenu(menu, offset + pageSize, tail, via, leaveOut));
    // `onGoodbye` (set by an npc-dialogue:menu handler): runs when the one-option menu's added "Goodbye."
    // is picked, so the handler can let go of whatever the menu was holding.
    if (visible.length === 1) pairs.push("Goodbye.", () => {
      if (typeof notice.onGoodbye === "function" && !cancelled && !cutShort()) notice.onGoodbye();
      close();
    });
    // A parsed menu with no options is a wiki-export gap; continue the branch
    // instead of silently closing the chat.
    if (!pairs.length) return run(rest, record);
    playedAny = true;
    manager.reset();
    if (draw) return draw(pairs);
    // Named playback can reject a stale answer before it closes a replacement window.
    const title = formatPlayerText(notice.prompt, player);
    if (!presentOwned(() => event.beforeSelect
      ? api.core.MultiChatboxPrompt.showPrompt(module.exports.name, player, title, pairs, event.beforeSelect)
      : api.sendMultiChatboxPrompt(player, title, ...pairs))) {
      unavailable();
    } else presented(notice);
  }

  const countedRandom = {
    start(step, options, rest, currentRecord) {
      const blocks = new Map();
      let remainder = rest;
      if (rest[0]?.type === "condition_run") {
        const keep = [];
        for (const condition of rest[0].run) {
          const found = AFTER_DRAW.exec(String(condition.text ?? "").trim());
          const index = found ? DRAW_ORDINALS.indexOf(found[1].toLowerCase()) : -1;
          if (index >= 0 && !blocks.has(index)) blocks.set(index, condition.steps ?? []);
          else keep.push(condition);
        }
        remainder = [...(keep.length ? [{ type: "condition_run", run: keep }] : []), ...rest.slice(1)];
      }
      const state = { options, remaining: [...options], count: Math.min(step.count, options.length), blocks, remainder };
      return countedRandom.play(state, 0, currentRecord);
    },
    draw(step, currentRecord) {
      return countedRandom.play(step.state, step.index, currentRecord);
    },
    play(state, index, currentRecord) {
      if (index >= state.count || !state.remaining.length) return run(state.remainder, currentRecord);
      const pick = Math.floor(Math.random() * state.remaining.length);
      const option = state.remaining[pick];
      state.remaining = state.remaining.filter((_, at) => at !== pick);
      if (option.hook) return unavailable();
      const last = index === state.count - 1;
      const phrase = last ? `${DRAW_ORDINALS[index]} and final` : DRAW_ORDINALS[index];
      const body = fillDrawOrdinal(option.steps || [], phrase);
      // On the last draw play the highest-numbered block (the one holding the result conditions) even when fewer
      // alternatives than the count were drawn, so the result is never skipped.
      const blockAt = last && state.blocks.size ? Math.max(index, ...state.blocks.keys()) : index;
      const after = (state.blocks.get(blockAt) ?? []).filter((entry) => !(entry?.type === "action" && CONTINUES_ABOVE.test(String(entry.text ?? "").trim())));
      const next = last ? state.remainder : [{ type: "counted_draw", state, index: index + 1 }];
      const draw = { draw: index + 1, count: state.count, text: String(option.text ?? ""), question: firstSpokenText(option.steps) };
      context.currentDraw = draw;
      api.emitCustomEvent("npc-dialogue:draw", { player, npc: event.npc, npcId, definition, ...draw });
      const record = { id: -1, text: String(option.text ?? ""), steps: Array.isArray(option.steps) ? option.steps : [], randomOptions: state.options, randomIndex: state.options.indexOf(option) };
      return run([...body, ...after, ...next], record);
    },
  };

  function run(steps, currentRecord) {
    if (cancelled || cutShort()) return;
    const previous = context.currentRecord;
    context.currentRecord = currentRecord;
    const queue = flatten(steps, flattenOptions());
    context.currentRecord = previous;
    const chain = new DialogueChainBuilder();
    let index = 0;
    for (let position = 0; position < queue.length; position++) {
      const step = queue[position];
      const rest = [...(step.steps || []), ...queue.slice(position + 1)];
      // A "Note" line annotates the Wiki transcript ("Talking to Movario or Darve yields the following
      // conversation:"); nobody in the game says it.
      if (step.type === "line" && step.speaker === "Note") continue;
      if (step.type === "jump_to") {
        const after = queue.slice(position + 1);
        chain.add(new ActionDialogue(index++, { execute: () => {
          // Jumps that only ever lead to more jumps would never show anything.
          if (++context.jumps > MAX_JUMPS) return close();
          run([...step.steps, ...after], currentRecord);
        } }));
        startChain(chain);
        return;
      }
      if (step.type === "condition_run") {
        const after = queue.slice(position + 1);
        chain.add(new ActionDialogue(index++, { execute: () => {
          if (cutShort()) return;
          // Judged now, not when the queue was built: the choices/actions before
          // this point have run and may have changed what the guards observe.
          const chosen = chooseCondition(step.run, resolveCondition);
          if (!chosen) return run(after, currentRecord);
          // A branch selected by an explicit true answer keeps the sibling conditions
          // after it until the run actually ends: wiki tconds continue in order.
          // An unknown fallback does not, so unrelated unknown branches stay unselected.
          // After a true linear branch the siblings are kept, flagged, so a later true one still plays
          // (wiki tconds continue in order) but an unanswered one cannot be chosen as the fallback.
          const tail = continues(chosen.condition.steps)
            ? step.run.slice(chosen.index + 1)
            : chosen.answer === true && isLinearConditionBranch(chosen.condition.steps)
              ? step.run.slice(chosen.index + 1).map((condition) => ({ ...condition, afterTrue: true }))
              : [];
          run([
            { type: "condition_chosen", id: chosen.condition.id, text: chosen.condition.text, ...(step.before ? { before: step.before } : {}) },
            ...(chosen.condition.steps || []),
            ...tail,
            ...after,
          ], currentRecord);
        } }));
        startChain(chain);
        return;
      }
      if (step.type === "condition_chosen") {
        chain.add(new ActionDialogue(index++, { execute: () => {
          const taken = { player, npc: event.npc, startedOn, npcId, definition, playing: context.playing, text: step.text, stepId: step.id };
          api.emitCustomEvent("npc-dialogue:condition", taken);
          if (taken.end) return close();
          run(rest, currentRecord);
        } }));
        startChain(chain);
        return;
      }
      // A menu jump abandons this option; the menu already owns its continuation.
      if (step.type === "gomenu" && step.menu) {
        // A parser-split "shows other options" jump immediately before a choice
        // really means "show that choice" (Wanted!'s squireship offer); replaying
        // the current menu forever would never reach it.
        const next = queue[position + 1];
        if (next && next.type === "choice") {
          continue;
        }
        chain.add(new ActionDialogue(index++, { execute: () => {
          // A "without" jump or a reply's way up names the option that led down (otherOptionsOf, replyGoesUp) and leaves
          // it out.
          const ledDown = typeof step.chosen === "string" ? step.chosen : null;
          if (ledDown !== null) context.lastChoice = ledDown;
          presentMenu(step.menu, 0, [], step.via ?? null, ledDown);
        } }));
        startChain(chain);
        return;
      }
      // Typed lines carry a speaker; render any of them (cutscene actors included)
      // rather than aborting when the speaker is not the NPC being talked to.
      const typedLine = step.type === "line" && typeof step.text === "string";
      if (!step.hook && (typeof step.npc === "string" || typeof step.player === "string" || typedLine)) {
        const isPlayer = typeof step.player === "string"
          || (typedLine && /^\[(?:player name|playername|player)\]$|^<player name>$/i.test(step.speaker ?? ""));
        const speech = typeof step.player === "string" ? step.player : typedLine ? step.text : step.npc;
        // Let a plugin skip a line through the mutable payload (as slayer:assignment),
        // e.g. a hand-over line for an item the player is no longer carrying.
        const request = { player, npc: event.npc, startedOn, npcId, definition, step, text: speech, pages: context.pages, playing: context.playing, skip: false };
        api.emitCustomEvent("npc-dialogue:line", request);
        if (request.skip) {
          if (step.steps?.length) {
            run(rest, currentRecord);
            return;
          }
          continue;
        }
        // The line last shown, for a called branch that opens with a same-as jump (below).
        context.lastSpoken = step;
        // `text` is mutable too, so a plugin can fill in the wiki's "[number]"-style blanks.
        const formatted = formatPlayerText(request.text, player);
        if (step.presentation === "overhead") {
          // Before runs only once its own chain entry is reached, and a replacement
          // dialogue stops this overhead from speaking or continuing.
          if (typeof request.before === "function") {
            chain.add(new ActionDialogue(index++, { execute: () => {
              const current = manager.getCurrent?.();
              request.before();
              if (current && manager.getCurrent() !== current) return;
              manager.advance();
            } }));
          }
          const overheadAction = new ActionDialogue(index++, { execute: () => {
            if (manager.getCurrent?.() !== overheadAction) return;
            // Resolve here, after before and its identity check: ordinary speech
            // earlier in the chain must already be showing before a miss stops it.
            const isExplicitCast = request.actors !== undefined;
            const actors = overheadActors(step, event, typedLine, player, request.actors);
            const actorsAvailable = () => !!actors && actors.every(actor => isExplicitCast
              ? explicitlyBoundActorAvailable(player, actor)
              : actorAvailable(player, actor));
            // A speaker out of view has nobody to say it over, and the steps after the
            // line may be ones the quest can't go on without. Unless a quest bound its own
            // cast, the line goes to chat marked as theirs (our wording, no capture shows
            // it) and the chain goes on.
            const outOfView = !actors && !isExplicitCast && isRegistered(player);
            if (!outOfView && !actorsAvailable()) {
              unavailable();
              manager.reset?.();
              return;
            }
            playedAny = true;
            if (outOfView) {
              const name = typedLine ? step.speaker : event.definition?.getName?.();
              player.sendMessage(name ? `${name}: ${formatted}` : formatted);
            } else {
              actors.forEach(actor => actor.forceChat(formatted));
            }
            // shortcut: generic 2-tick cadence, not a captured OSRS overhead timing, unless a line
            // handler sets `overheadTicks` from a capture.
            const overheadTicks = Number.isInteger(request.overheadTicks) && request.overheadTicks > 0
              ? request.overheadTicks : OVERHEAD_CONTINUATION_TICKS;
            api.core.TaskManager.submit(new api.core.CountdownTask(player, overheadTicks, () => {
              const current = manager.getCurrent?.();
              // A replacement dialogue owns the chat now; never close or continue it.
              if (current !== overheadAction) return;
              // The out-of-view line has no actor to recheck, so the player is rechecked alone.
              if (outOfView ? !isRegistered(player) : !actorsAvailable()) {
                unavailable();
                manager.reset?.();
                return;
              }
              request.after?.();
              if (manager.getCurrent?.() !== current) return;
              run(rest, currentRecord);
              // run([]) plays the normal close action; clear it so the final
              // overhead leaves no active ActionDialogue behind.
              if (!rest.length) manager.reset?.();
            }));
          } }, true);
          chain.add(overheadAction);
          startChain(chain);
          return;
        }
        playedAny = true;
        // The Wiki's colour, as live draws the line (`styled`: Client of Kourend's possessed Veos in
        // <col=000080>), unless a handler rewrote the words.
        const shown = request.text === speech && typeof step.styled === "string" ? formatPlayerText(step.styled, player) : formatted;
        // Pages as the chatbox holds them: four lines of font 497 in 380 pixels (ChatTextLayout).
        // `boxes` (set by a line handler) are the chatboxes as live sends them, blank rows and all.
        const pages = request.boxes?.length ? request.boxes.map((box) => formatPlayerText(box, player))
          : api.core?.ChatTextLayout?.pages(shown) ?? characterPages(shown);
        // A typed line spoken by someone other than the NPC being talked to (a
        // paired NPC talking to them, a cutscene actor) gets that speaker's head.
        // An item's own transcript has no NPC; a named speaker still gets their head.
        const speakerId = request.speakerId ?? (!isPlayer && typedLine && step.speaker && step.speaker !== definition?.getName()
          ? (listedSpeakerId(step, definition, context.speakerIdByName) ?? context.speakerIdByName?.get(step.speaker)
            ?? fullNameSpeakerId(step.speaker, context.pageLines) ?? seenSpeakerId(api, player, step.speaker) ?? definition?.getId())
          : definition?.getId());
        if (typeof request.before === "function") {
          chain.add(new ActionDialogue(index++, { execute: () => {
            const current = manager.getCurrent?.();
            request.before();
            if (current && manager.getCurrent() !== current) return;
            manager.advance();
          } }));
        }
        // -1 is live's still head (a line in brackets, only thought), not the default expression.
        const valid = (animation) => (Number.isInteger(animation) && animation >= -1 ? animation : undefined);
        // A handler can set one animation for the line, or a list with one for each page it takes.
        const animation = request.expression ?? step.expression;
        const expression = valid(Array.isArray(animation) ? animation[0] : animation);
        const speakerName = request.speakerName ?? (typedLine ? step.speaker : undefined);
        // `holdTicks` (set by a line handler): the line shows first without "Click here to
        // continue", which comes that many ticks later (a cutscene's camera moving, as live).
        // With `advance` the conversation moves on by itself instead and no continue page is
        // added (a one-page line; a longer one keeps its continues, page by page).
        const hold = Number.isInteger(request.holdTicks) && request.holdTicks > 0
          ? new ActionDialogue(index++, { execute: () => {
            presentOwned(() => held?.sendHeld?.(player));
            api.core.TaskManager.submit(new api.core.CountdownTask(player, request.holdTicks, () => {
              if (manager.getCurrent?.() === hold) manager.advance();
            }));
          } }, true)
          : undefined;
        if (hold) chain.add(hold);
        const autoAdvance = request.advance === true && !!hold && pages.length === 1;
        // A line the NPC also says overhead (the transcript writes it twice): live shows both on one
        // tick, the chatbox without "Click here to continue", and moves on with the overhead's own
        // timing (RSProx 20261121T071043 ticks 88-92, Legends' guards).
        const next = rest[0];
        if (!isPlayer && !hold && !step.steps?.length && pages.length === 1 && typeof request.after !== "function"
          && !(Number.isInteger(request.pauseTicks) && request.pauseTicks > 0) && !request.steps?.length
          && next?.presentation === "overhead" && (next.npc ?? next.text) === speech) {
          // Not in the chain (the action below sends it), so it takes no chain index.
          const line = new NpcDialogue(-1, speakerId, pages[0], speakerName, expression, (request.side ?? step.side) === "right" ? 217 : 231);
          chain.add(new ActionDialogue(index++, { execute: () => {
            presentOwned(() => line.sendHeld(player));
            manager.advance();
          } }, true));
          continue;
        }
        let held;
        for (const [page, text] of pages.entries()) {
          const head = Array.isArray(animation) ? valid(animation[page]) ?? expression : expression;
          // An auto-advancing line's page is only sent held, never added: it takes no chain index,
          // or the hold's advance would land on the gap and close the chain.
          const dialogue = isPlayer
            ? new PlayerDialogue(autoAdvance ? -1 : index++, text, head, request.playerName) // `playerName` (a line handler's): the player's title
            : new NpcDialogue(autoAdvance ? -1 : index++, speakerId, text, speakerName, head, (request.side ?? step.side) === "right" ? 217 : 231);
          observeDraw(request, dialogue);
          held ??= dialogue;
          if (!autoAdvance) {
            // Let a line handler observe each native page, including wrapped continuations.
            request.onPage?.(dialogue);
            chain.add(dialogue);
          }
        }
        // `pauseTicks` (set by a line handler): after the line the chatbox closes and the
        // conversation waits that many ticks while a scene plays, then carries on.
        const pause = Number.isInteger(request.pauseTicks) && request.pauseTicks > 0 ? request.pauseTicks : 0;
        // `after` (set by a line handler) runs once the player continues past the line,
        // before the conversation carries on: a teleport the wiki only narrates, say.
        const added = Array.isArray(request.steps) ? request.steps : [];
        if (step.steps?.length || typeof request.after === "function" || pause || added.length || autoAdvance) {
          chain.add(new ActionDialogue(index++, { execute: () => {
            if (cutShort()) return;
            const current = manager.getCurrent?.();
            request.after?.();
            if (current && manager.getCurrent() !== current) return;
            if (!pause) return run([...added, ...rest], currentRecord);
            const waiting = new ActionDialogue(0, { execute: () => {} }, true);
            const idle = new DialogueChainBuilder();
            idle.add(waiting);
            // The chatbox alone closes (a main interface stays), then an idle entry holds the chain.
            const packets = player.getPacketSender();
            const open = packets.getChatboxGroupId?.() ?? -1;
            if (open >= 0) packets.closeInterface(open);
            startChain(idle);
            api.core.TaskManager.submit(new api.core.CountdownTask(player, pause, () => {
              // Another conversation or interface took over during the pause: it owns the chat now.
              if (cancelled || manager.getCurrent?.() !== waiting) return;
              run([...added, ...rest], currentRecord);
            }));
          } }));
          startChain(chain);
          return;
        }
        continue;
      }
      chain.add(new ActionDialogue(index++, { execute: () => {
        if (cutShort()) return;
        // Action steps can carry a quest slug; emit it, then continue the branch.
        if (step.hook) {
          const hook = { player, npc: event.npc, startedOn, npcId, definition, hook: step.hook, quest: step.quest, action: step.action };
          const current = manager.getCurrent?.();
          api.emitCustomEvent("npc-dialogue:hook", hook);
          if (current && manager.getCurrent() !== current) return;
          return hook.end ? close() : run(rest, currentRecord);
        }
        // A plugin's own talk (`steps` on npc-dialogue:start) works out what comes next here.
        if (step.type === "play") return run([...(step.play(player) ?? []), ...rest], currentRecord);
        // Quest actions ("Quest complete!", "receive", ...) let a plugin drive
        // state through the mutable payload, then the branch continues.
        // Message steps are their own event (`kind: "message"`); emitting the
        // generic event first made handlers keyed on step ids act twice.
        if (step.type === "message") {
          // Item hand-outs are also `message` steps; let quests hook their id.
          const message = {
            player, npc: event.npc, startedOn, npcId, definition, step, pages: context.pages, playing: context.playing,
            text: step.text, target: step.target, stepId: step.id, kind: "message", handled: false,
          };
          const previous = manager.getCurrent?.();
          api.emitCustomEvent("npc-dialogue:action", message);
          const replacement = manager.getCurrent?.();
          if (replacement && replacement !== previous) {
            if (!message.handled) player.sendMessage(formatPlayerText(String(message.text ?? ""), player));
            return;
          }
          // A main interface the handler opened (a bank PIN keypad) has already ended the talk: leave it open.
          if (message.end) return previous && !replacement && player.getInterfaceId() > 0 ? undefined : close();
          // A handler can replace a message-only step with transcript speech (the
          // Wiki's refusal lines), then continue the step's own tail.
          if (Array.isArray(message.steps) && message.steps.length) {
            return run([...message.steps, ...rest], currentRecord);
          }
          playedAny = true;
          const [first, second] = Array.isArray(message.box?.items) ? message.box.items : [];
          if (first !== undefined || message.box?.statement === true) {
            // A box keeps the Wiki's colour (`styled`) unless a handler rewrote its words.
            const words = message.text === step.text && typeof step.styled === "string" ? step.styled : message.text;
            const text = formatPlayerText(String(words ?? ""), player);
            // `box.buttons`: a one-item box whose next step is a menu with no prompt of its own answers it with the box's
            // own buttons, as live's crates ask "Do you wish to take one?" with "No|Yes" in the box (objbox_setbuttons).
            const answers = rest[0];
            if (message.box?.buttons === true && first !== undefined && second === undefined && message.box.statement !== true
              && answers?.type === "choice" && !answers.prompt && answers.options?.length) {
              return presentMenu({ step: answers, rest: rest.slice(1), record: currentRecord, parent: askedFrom(answers) }, 0, [], null, null,
                (pairs) => {
                  const labels = pairs.filter((_, i) => i % 2 === 0);
                  const picks = pairs.filter((_, i) => i % 2 === 1);
                  startChain(new DialogueChainBuilder().add(new ItemStatementDialogue(0, first, text, labels, (slot) => picks[slot]())));
                });
            }
            const box = new DialogueChainBuilder();
            // `box.holdTicks` (statement and one-item boxes): the box first shows that many ticks
            // without "Click here to continue" while a scene plays out, as live sends it; then it
            // gains its continue, or with `box.advance` the conversation moves on by itself.
            const holdTicks = second === undefined && Number.isInteger(message.box?.holdTicks)
              && message.box.holdTicks > 0 ? message.box.holdTicks : 0;
            let boxIndex = 0;
            if (holdTicks) {
              const held = new ActionDialogue(boxIndex++, { execute: () => {
                presentOwned(() => message.box.statement === true
                  ? api.core.StatementDialogue.send(player, text, false)
                  : ItemStatementDialogue.send(player, first, text, false));
                presented(message);
                api.core.TaskManager.submit(new api.core.CountdownTask(player, holdTicks, () => {
                  if (manager.getCurrent?.() === held) manager.advance();
                }));
              } }, true);
              box.add(held);
            }
            if (!holdTicks || message.box.advance !== true) {
              const dialogue = message.box?.statement === true
                ? new api.core.StatementDialogue(boxIndex++, text)
                : second === undefined
                  ? new ItemStatementDialogue(boxIndex++, first, text)
                  : new DoubleItemStatementDialogue(boxIndex++, first, second, text);
              observeDraw(message, dialogue);
              box.add(dialogue);
            }
            box.add(new ActionDialogue(boxIndex, { execute: () => {
              const pause = Number.isInteger(message.box?.pauseTicks) && message.box.pauseTicks > 0 ? message.box.pauseTicks : 0;
              const current = pause ? manager.getCurrent?.() : null;
              message.after?.();
              if (!pause) return run(rest, currentRecord);
              // `box.pauseTicks`: once the box is continued the chatbox closes and the conversation
              // waits that many ticks (an NPC eating what it was handed), as a line's `pauseTicks` does;
              // like it, an `after` that started another conversation keeps the chat.
              if (current && manager.getCurrent() !== current) return;
              const waiting = new ActionDialogue(0, { execute: () => {} }, true);
              const idle = new DialogueChainBuilder();
              idle.add(waiting);
              const packets = player.getPacketSender();
              const open = packets.getChatboxGroupId?.() ?? -1;
              if (open >= 0) packets.closeInterface(open);
              startChain(idle);
              // Let the caller recognise this exact pause until the conversation moves on.
              message.box.onPause?.(waiting);
              api.core.TaskManager.submit(new api.core.CountdownTask(player, pause, () => {
                if (cancelled || manager.getCurrent?.() !== waiting) return;
                run(rest, currentRecord);
              }));
            } }));
            // `box.delayTicks`: the chatbox closes and the box opens that many ticks later, while a scene
            // the handler started plays out (an idle entry holds the conversation, as `pauseTicks` does).
            const delayTicks = Number.isInteger(message.box?.delayTicks) && message.box.delayTicks > 0 ? message.box.delayTicks : 0;
            if (delayTicks) {
              const waiting = new ActionDialogue(0, { execute: () => {} }, true);
              const idle = new DialogueChainBuilder();
              idle.add(waiting);
              const packets = player.getPacketSender();
              const open = packets.getChatboxGroupId?.() ?? -1;
              if (open >= 0) packets.closeInterface(open);
              startChain(idle);
              api.core.TaskManager.submit(new api.core.CountdownTask(player, delayTicks, () => {
                if (cancelled || manager.getCurrent?.() !== waiting) return;
                startChain(box);
              }));
              return;
            }
            startChain(box);
            return;
          }
          if (!message.handled) player.sendMessage(formatPlayerText(String(step.text ?? ""), player));
          return run(rest, currentRecord);
        }
        const action = {
          player, npc: event.npc, startedOn, npcId, definition, step, pages: context.pages, playing: context.playing,
          text: step.text, action: step.action, target: step.target, stepId: step.id, handled: false,
        };
        const current = manager.getCurrent?.();
        api.emitCustomEvent("npc-dialogue:action", action);
        // Quest actions may start a different conversation (for example, after
        // a cutscene action). Do not let this transcript's remaining tail replace it.
        if (current && manager.getCurrent() !== current) return;
        // A handler can fill an action-only step with steps of its own (a box the Wiki marks
        // as missing), then the branch carries on.
        if (Array.isArray(action.steps) && action.steps.length) return run([...action.steps, ...rest], currentRecord);
        // A handler can hold the conversation with `wait(resume)`: the chatbox closes, an idle
        // entry holds the chain, and the transcript carries on when the handler calls resume()
        // (a document it opened is closed, say). Another conversation meanwhile owns the chat.
        if (typeof action.wait === "function") {
          const waiting = new ActionDialogue(0, { execute: () => {} }, true);
          const idle = new DialogueChainBuilder();
          idle.add(waiting);
          const packets = player.getPacketSender();
          const open = packets.getChatboxGroupId?.() ?? -1;
          if (open >= 0) packets.closeInterface(open);
          startChain(idle);
          action.wait(() => {
            // A main interface the handler opened clears the idle entry; only a new chat stops it.
            const now = manager.getCurrent?.();
            if (cancelled || (now && now !== waiting)) return;
            run(rest, currentRecord);
          });
          return;
        }
        // A handler can also hand back `steps` to play first (a story picked from another page).
        if (action.handled) return action.end ? close() : run([...(action.steps ?? []), ...rest], currentRecord);
        if (step.type === "end") return close();
        // Wiki markers for content this server does not implement.
        if (step.type === "unavailable" || step.type === "reference") return unavailable();
        if (step.type === "call" && Object.hasOwn(branches, step.branch) && Array.isArray(branches[step.branch])) {
          // A branch that is only a lost-target "same as above" (Barlak's perfect-tortoise-shell "Okay." calls one after
          // "It's a giant snail shell!") resolves against the line shown before the call, as it would inline.
          const body = branches[step.branch];
          // Only after a player line: after an NPC line the branch's own fallback already holds (Timfraku's menu).
          const lead = body[0]?.type === "jump" && !Array.isArray(body[0].steps) && typeof context.lastSpoken?.player === "string"
            ? [{ ...body[0], previousLine: context.lastSpoken }, ...body.slice(1)] : body;
          return run([...lead, ...rest], currentRecord);
        }
        if (step.type === "choice") return presentMenu({ step, rest, record: currentRecord, parent: askedFrom(step) });
        if (step.type === "counted_draw") {
          // The next draw of a counted random (see countedRandom): chosen when the previous answer's steps have run.
          return countedRandom.draw(step, currentRecord);
        }
        if (step.type === "random") {
          // A parsed-but-empty random (the export dropped its alternatives) is not
          // a dead end; continue with whatever follows. Alternatives the wiki guards
          // ("If Animal Magnetism is completed:") are left out once a plugin answers
          // their condition false, as menu options are.
          const options = (step.options ?? []).filter((option) =>
            !option.condition || resolveCondition({ text: option.condition, id: option.condition_id ?? option.id }) !== false);
          if (!options.length) return run(rest, currentRecord);
          if (Number.isInteger(step.count) && step.count > 1 && step.non_repeating === true) {
            return countedRandom.start(step, options, rest, currentRecord);
          }
          // "npc-dialogue:random" lets a plugin pick the alternative (`index`) a player is always given:
          // the wiki's "Dialogue 1 / Dialogue 2" for what differs from player to player, not per talk.
          const draw = { player, npc: event.npc, npcId, definition, options, index: Math.floor(Math.random() * options.length) };
          api.emitCustomEvent("npc-dialogue:random", draw);
          const index = Number.isInteger(draw.index) && draw.index >= 0 && draw.index < options.length
            ? draw.index : Math.floor(Math.random() * options.length);
          const option = options[index];
          if (option.hook) return unavailable();
          // The record lets an "above" jump see the other random alternatives
          // ({{tact|above}} = "same as the alternative above").
          const record = {
            id: -1,
            text: String(option.text ?? ""),
            steps: Array.isArray(option.steps) ? option.steps : [],
            randomOptions: options,
            randomIndex: index,
          };
          return run([...(option.steps || []), ...rest], record);
        }
        if (step.type === "action" && step.action === "open_shop") {
          const target = shopName(api, player, npcId, step);
          const named = shopsNamed(target);
          // A skill master's shop also has its skillcape copies under its name (Sellers.SkillCapes): open the
          // shops.json shop, which that plugin turns into the copy for a player with 99.
          const shops = named.length > 1 ? named.filter((shop) => shop.getSource() === "core") : named;
          if (shops.length === 1) {
            close();
            if (ShopManager.open(player, shops[0].getId(), true)) return;
          }
        }
        if (step.type === "action" && step.action === "slayer_assignment") {
          const request = { player, master: step.target, npc: event.npc, npcId, definitionId: definition?.getId?.(), npcName: definition?.getName?.(), line: null };
          api.emitCustomEvent("slayer:assignment", request);
          if (request.line) return run([{ npc: request.line }, ...rest], currentRecord);
        }
        if (step.type === "action" && step.action === "slayer_task_tip") {
          const request = { player, master: step.target, line: null };
          api.emitCustomEvent("slayer:task-tip", request);
          if (request.line) return run([{ npc: request.line }, ...rest], currentRecord);
        }
        if (step.type === "action") {
          // The step was already emitted with its id above. An unhandled prose
          // direction ("The player lights a tinderbox.") has no further contract.
          return run(rest, currentRecord);
        }
        // shortcut: unknown step type with no executable contract. Stop safely.
        unavailable();
      } }));
      startChain(chain);
      return;
    }
    chain.add(new ActionDialogue(index, { execute: close }));
    startChain(chain);
  }
  run(withoutOpeningNotes(steps), undefined);
  return cancel;
}

/** The cache uses both spellings, including Talk-To on the Tunnel of Chaos's three mages. */
function talkToNpc(api, resolveTranscript, event) {
  const name = event.definition.getName();
  if (SPECIAL_NPC_DIALOGUES.has(name)) return false;
  const resolved = resolveTranscript(event);
  if (!resolved?.steps?.length) reportDialogueGap(event, resolved);
  startDialogue(api, event, resolved?.steps?.length ? resolved.steps : [
    { npc: PLACEHOLDER_LINE },
  ], resolved?.branches, resolved?.context);
  return true;
}

module.exports = {
  name: "NpcDialogues",
  description: "Plays Talk-to dialogue transcripts for NPCs from the generated dialogue data, with hooks so quests can alter lines, choices and conditions.",
  // Shared by quest transcript playback and dialogue regressions.
  pickVariant,
  aliasKeys,
  flatten,
  chooseCondition,
  combatLevelCondition,
  skillLevelCondition,
  formatPlayerText,
  startDialogue,
  collectPageLines,
  collectPageOptions,
  collectMenuBefore,
  isReplyOption,
  isOfferMenu,
  indexEntryFor,
  speakerIdIndex,
  listedSpeakerId,
  register(api) {
    const dialogueFile = path.join(GameConstants.DEFINITIONS_DIRECTORY, "npc-dialogues.json");
    const indexFile = path.join(GameConstants.DEFINITIONS_DIRECTORY, "npc-dialogue-index.json");
    const eventFile = path.join(GameConstants.DEFINITIONS_DIRECTORY, "event-dialogues.json");
    // Parsed on the first Talk-to rather than at boot: the 17 MiB transcript dump expands
    // to ~35 MiB of objects, and a world where nobody talks never needs it.
    let loaded;
    const load = () => {
      if (loaded) return loaded;
      let data = JSON.parse(fs.readFileSync(dialogueFile, "utf8"));
      if (!data || typeof data !== "object" || Array.isArray(data)) {
        throw new Error(`${dialogueFile}: expected dialogues keyed by transcript name`);
      }
      let events = {};
      try {
        events = JSON.parse(fs.readFileSync(eventFile, "utf8"));
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
      if (!events || typeof events !== "object" || Array.isArray(events)) {
        throw new Error(`${eventFile}: expected activity dialogues keyed by transcript name`);
      }
      for (const [name, record] of Object.entries(events)) {
        if (record?.activation !== "explicit") throw new Error(`${eventFile}: ${name} must have an explicit activation`);
        if (Object.hasOwn(data, name) && !isDeepStrictEqual(data[name], record)) {
          throw new Error(`${eventFile}: ${name} conflicts with the ordinary dialogue catalogue`);
        }
      }
      data = { ...data, ...events };
      for (const [name, npc] of Object.entries(data)) {
        if (npc.activation !== undefined && npc.activation !== "explicit") {
          throw new Error(`${dialogueFile}: ${name} has an unsupported activation`);
        }
        if (npc.steps !== undefined && !Array.isArray(npc.steps)) {
          throw new Error(`${dialogueFile}: ${name} has non-array steps`);
        }
        if (npc.default != null && !Object.hasOwn(npc.variants ?? {}, npc.default)) {
          throw new Error(`${dialogueFile}: ${name} names a missing default variant`);
        }
      }
      let index = {};
      try {
        index = JSON.parse(fs.readFileSync(indexFile, "utf8"));
      } catch {
        index = {};
      }
      loaded = { data, aliases: aliasKeys(data), index, speakerIdByName: speakerIdIndex(index, api.core.NpcDefinition) };
      return loaded;
    };

    /**
     * Resolve the transcript for an NPC: id index first (with the plugin variant
     * selector), cache name second.
     */
    const resolveTranscript = (event) => {
      const { data, aliases, index, speakerIdByName } = load();
      const npcId = event.npcId;
      // A transform the index doesn't know (Dr Harlow 16277) falls back to the spawned parent (3480),
      // and a successor of a retired NPC (Captain Harlan 16821) to the NPC it replaced (3216).
      // An unindexed child of a multi-NPC (Gnormadium's glider destinations 10445-10451 under
      // parent 1359) falls back to an indexed child of that same clicked parent, never to an
      // unrelated NPC that merely shares its cache name.
      const parentId = event.npc?.getRealId?.() ?? npcId;
      // A dialogue-only test may register this plugin before the cache is loaded; play always has it.
      const transforms = api.core.CachePipeline?.isInitialized?.() === false
        ? undefined
        : api.core.CacheDefinitions.getNpc(parentId)?.transforms;
      // Multi-NPC children often swap between different characters or states (Ice block 706 and
      // Troll father 708). Only a sibling with the clicked child's own cache name is a form of
      // the same NPC; anything else keeps its own page.
      const clickedName = event.definition?.getName?.();
      const cacheReady = api.core.CachePipeline?.isInitialized?.() !== false;
      const sameName = (id) => cacheReady && api.core.NpcDefinition?.forId?.(Number(id))?.getName?.() === clickedName;
      const entries = indexEntryFor(index, {
        npcId,
        definitionId: event.npc?.getId?.(),
        predecessorId: PREDECESSOR.get(npcId),
        parentId: sameName(parentId) ? parentId : undefined,
        transformIds: (Array.isArray(transforms) ? transforms : []).filter((id) => id >= 0 && sameName(id)),
      });
      const pages = entries
        .map((entry) => ({ page: String(entry.page ?? "").replace(/^Transcript:/, ""), variants: Array.isArray(entry.variants) ? entry.variants : [] }))
        .filter((entry) => Object.hasOwn(data, entry.page));
      // Only the trusted custom-event activation may bind an unindexed actor to
      // a named source page (retired seasonal NPC ids need not exist this year).
      const requestedPage = event.explicit && typeof event.variant === "object" ? event.variant?.page : undefined;
      if (requestedPage && Object.hasOwn(data, requestedPage) && !pages.some((entry) => entry.page === requestedPage)) {
        pages.push({ page: requestedPage, variants: Object.keys(data[requestedPage]?.variants ?? {}) });
      }
      // A named transform missing from the id index still needs variant selectors.
      // Use the same resolution path as an indexed page rather than silently taking its default.
      if (!pages.length) {
        const name = event.definition.getName();
        let page = Object.hasOwn(data, name) ? name : undefined;
        if (!pickVariant(data[page]) && aliases.has(name)) page = aliases.get(name);
        if (page && pickVariant(data[page])) {
          pages.push({ page, variants: Object.keys(data[page]?.variants ?? {}) });
        }
      }
      const context = { player: event.player, npc: event.npc, npcId, definition: event.definition, pages, speakerIdByName };

      // "Same as above" option bodies ({{tact|above}}) reference an option defined
      // earlier on the page, which may live in another variant. Index this page's
      // option texts so resolveJump can reach a real answer without replaying it.
      const withOptions = (page, result) => {
        if (page && data[page]) {
          result.page = page;
          // The transcript being played, for hooks: `pages` lists every page that reaches the NPC
          // (Vanstrom's five quests), not the one this conversation came from.
          result.context.playing = Object.freeze({ page, variant: result.variant });
          const pageOptions = collectPageOptions(data[page]);
          result.context.pageOptions = pageOptions.byText;
          result.context.pageOptionList = pageOptions.list;
          result.context.pageSameAsAbove = pageOptions.sameAsAbove;
          result.context.pageLines = collectPageLines(data[page]);
          // Only a known variant has a well-defined "menu above"; otherwise a
          // page shared by several NPCs could replay an unrelated menu.
          result.context.pageMenuBefore = result.variant ? collectMenuBefore(data[page], result.variant, { page }) : undefined;
          result.context.pagePreviousVariant = result.variant ? collectPreviousVariant(data[page], result.variant) : undefined;
          result.context.pageInitialMenu = result.variant ? collectMenuBefore(data[page], result.variant,
            { initial: true, callerName: event.definition.getName() }) : undefined;
        }
        return result;
      };

      if (pages.length) {
        const choice = event.variant ?? PluginManager.emitNpcDialogueVariant(context);
        const wanted = typeof choice === "string" ? choice : choice?.variant;
        const wantedPage = typeof choice === "object" ? choice?.page : undefined;
        if (wanted || wantedPage) {
          const page = wantedPage
            ? pages.find((entry) => entry.page === wantedPage)
            // The id index sometimes slugifies a variant differently from the dump
            // (drops words), so fall back to whichever page actually has it. A bare variant name
            // looks at the NPC's ordinary pages before its seasonal-event ones: the index lists the
            // Cook's 2019 Birthday event "starting-off" ahead of Cook's Assistant's.
            : findVariantPage(data, pages, wanted, (entry) => data[entry.page]?.activation !== "explicit")
              ?? findVariantPage(data, pages, wanted, () => true);
          if (page) {
            const record = data[page.page];
            // Flat pages hold `steps` directly (no variants); use their default.
            const steps = wanted ? (record?.variants ? record.variants[wanted]
              : wanted === "standard-dialogue" ? record?.steps : undefined) : pickVariant(record);
            if (Array.isArray(steps)) return withOptions(page.page, { steps, branches: record?.branches, context, variant: wanted });
            if (record?.activation === "explicit") return null;
          }
        }
        const first = pages.find((entry) => pickVariant(data[entry.page]));
        if (first) return withOptions(first.page, { steps: pickVariant(data[first.page]), branches: data[first.page]?.branches, context });
      }

      const name = event.definition.getName();
      let record = Object.hasOwn(data, name) ? data[name] : undefined;
      if (!pickVariant(record) && aliases.has(name)) record = data[aliases.get(name)];
      const forced = event.variant ? record?.variants?.[event.variant] : undefined;
      const steps = Array.isArray(forced) ? forced : pickVariant(record);
      // A requested variant found by name is still that variant (npc-dialogue:start's `exact`).
      const variant = Array.isArray(forced) ? event.variant : undefined;
      if (steps) return withOptions(record === data[name] ? name : undefined, { steps, branches: record?.branches, context, variant });
      // A transcript reaches the NPC but pickVariant found nothing in it to play: name it for the warning.
      const page = record ? (record === data[name] ? name : aliases.get(name)) : pages[0]?.page;
      return page ? { page } : null;
    };

    /**
     * Plays one named variant of an NPC's transcript outside Talk-to (a door that has the
     * guard speak, an item used on an NPC): { player, npc?, npcId, variant, select?, exact?, handled }.
     * `select(steps)` can narrow the variant to the steps that apply (a right-click shortcut).
     * `beforeSelect` can reject a choice before menu removal. `afterSelect` sees the first box after the branch runs.
     * A missing variant plays the NPC's default transcript unless `exact` is set.
     * `steps` instead of a variant: talk the NPC has no page for (NPC Contact's), in the transcripts' own step types plus
     * { type: "play", play(player) }, whose steps are worked out when the talk gets there. No page's conditions apply.
     * `whileTalking` ends the talk at its next menu or step once the player can't go on with it (StillTalking.js): nothing more
     * is done, though Continue still reads the lines up to there.
     */
    /**
     * An item's own transcript (Haunted wine bottle, Magic egg ball): no NPC speaks it, so it
     * is named by `variant: { page, variant }` alone. Only explicit-activation records play,
     * which the dump gives every item transcript; an NPC conversation always needs its npcId.
     */
    const startPage = (request) => {
      const { data, speakerIdByName } = load();
      const { page, variant } = request.variant ?? {};
      const record = typeof page === "string" && Object.hasOwn(data, page) ? data[page] : undefined;
      if (!request.player || record?.activation !== "explicit") return;
      const steps = record.variants ? record.variants[variant]
        : variant === "standard-dialogue" ? record.steps : undefined;
      const selected = typeof request.select === "function" && Array.isArray(steps) ? request.select(steps) : steps;
      if (!selected?.length) return;
      const pageOptions = collectPageOptions(record);
      const context = {
        player: request.player, pages: [{ page, variants: Object.keys(record.variants ?? { "standard-dialogue": steps }) }],
        speakerIdByName, pageOptions: pageOptions.byText, pageOptionList: pageOptions.list,
        pageSameAsAbove: pageOptions.sameAsAbove,
        playing: Object.freeze({ page, variant }),
        pageLines: collectPageLines(record), pageMenuBefore: collectMenuBefore(record, variant, { page }),
        pagePreviousVariant: collectPreviousVariant(record, variant),
        pageInitialMenu: collectMenuBefore(record, variant, { initial: true }),
      };
      const event = { player: request.player, npc: null, npcId: null, definition: null, variant: request.variant, explicit: true };
      request.cancel = startDialogue(api, event, selected, record.branches, context);
      request.handled = true;
    };

    api.onCustomEvent("npc-dialogue:start", (request) => {
      if (request.npcId == null && typeof request.variant?.page === "string") return startPage(request);
      const definition = NpcDefinition.forId(request.npcId);
      if (!request.player || !definition) return;
      const event = { player: request.player, npc: request.npc, npcId: request.npcId, definition, variant: request.variant, explicit: true, whileTalking: request.whileTalking,
        beforeSelect: request.beforeSelect, afterSelect: request.afterSelect, afterPresent: request.afterPresent };
      if (Array.isArray(request.steps)) {
        if (!request.steps.length) return;
        request.cancel = startDialogue(api, event, request.steps, undefined, { pages: [], speakerIdByName: load().speakerIdByName });
        request.handled = true;
        return;
      }
      const resolved = resolveTranscript(event);
      const wanted = typeof request.variant === "string" ? request.variant : request.variant?.variant;
      const wantedPage = typeof request.variant === "object" ? request.variant?.page : undefined;
      if (request.exact && (resolved?.variant !== wanted || (wantedPage && resolved?.page !== wantedPage))) return;
      const steps = typeof request.select === "function" && resolved?.steps ? request.select(resolved.steps) : resolved?.steps;
      if (!steps?.length) return;
      request.cancel = startDialogue(api, event, steps, resolved.branches, resolved.context);
      request.handled = true;
    });

    api.onAnyNpcInteraction({
      "Talk-to": talkToNpc.bind(null, api, resolveTranscript),
      "Talk-To": talkToNpc.bind(null, api, resolveTranscript),
    });
  },
};
