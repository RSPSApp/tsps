// Run after `yarn build`: node --test tests/dialogue-conditions-answered.test.cjs
// Every condition ("If the player has 20 coins:") on a dialogue page an NPC plays is put to the real condition hooks
// for a handful of players. One that nothing answers must be on tests/data/dialogue-conditions-unanswered.json, with
// its reason; one on that list that is answered, or is not on a page that plays, must come off it. With
// UPDATE_DIALOGUE_CONDITIONS=1 the test writes that file instead (see updatedList).
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test, before, after } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const dialogues = require("../plugins/npcs/NpcDialogues.plugin");
const { commonCondition } = require("../plugins/npcs/npcdialogues/CommonConditions.NpcDialogues");
const { getRegisteredQuests } = require("../plugins/quests/QuestRuntime");

const LIST = path.join(__dirname, "data", "dialogue-conditions-unanswered.json");
const definitions = (file) => JSON.parse(fs.readFileSync(path.join(__dirname, "../data/definitions", file), "utf8"));
/** The runtime's own: the questions of a counted random, never put to a hook. */
const AFTER_DRAW = /^After the (?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth) question is answered/i;

let core, random;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
  // A hook that draws lots answers alike on every run.
  random = Math.random;
  let seed = 1;
  Math.random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
});
after(() => {
  Math.random = random;
  PM.emitServerShutdown({});
});

let index = 9860;
function player(name, level) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const made = new Player(new PlayerSession(channel));
  made.setIndex(index++); made.setUsername(name); made.setRegistered(true);
  made.setAttribute("bot-skip-persistence", true);
  made.setLocation(new core.Location(3222, 3218, 0)); made.needsPlacement = false;
  if (level) for (const skill of core.Skill.values()) made.getSkillManager().setMaxLevels(skill, level, false).setCurrentLevels(skill, level, false);
  return made;
}

const setStage = (who, quest, stage) => who.setAttribute(`quest.${quest.key}.stage`, stage);
const completion = (quest) => quest.completionValue ?? 2;
const started = (quest) => quest.startedValue ?? 1;

/** Every hyphenated name in quotes in the plugins' code, which is how one names a variant. */
function quotedNames(directory) {
  const names = new Set();
  for (const file of fs.readdirSync(directory, { recursive: true }).sort()) {
    if (!/\.(?:js|cjs|json)$/.test(file)) continue;
    for (const [, name] of fs.readFileSync(path.join(directory, file), "utf8").matchAll(/["'`]([a-z0-9]+(?:-[a-z0-9]+)+)["'`]/g)) names.add(name);
  }
  return names;
}

/** A new player, one with every quest done, and one at the start, middle and last stage of each. */
function players() {
  const all = { new: player("condnew"), done: player("conddone", 99), started: player("condstart"), halfway: player("condhalf", 99), last: player("condlast", 99) };
  PM.emitCustomEvent("quests:admin", { player: all.done, action: "complete-all" });
  for (const quest of getRegisteredQuests()) {
    setStage(all.started, quest, started(quest));
    setStage(all.halfway, quest, Math.max(started(quest), Math.floor(completion(quest) / 2)));
    setStage(all.last, quest, Math.max(started(quest), completion(quest) - 1));
  }
  return Object.values(all);
}

/** page -> variant ("" for a flat page or its default) -> the NPCs that play it. */
function playedPages(data, all) {
  const npcIndex = definitions("npc-dialogue-index.json");
  const aliases = dialogues.aliasKeys(data);
  const at = new core.Location(3221, 3218, 0);
  const contexts = new Map(), played = new Map();
  const context = (npcId) => {
    if (contexts.has(npcId)) return contexts.get(npcId);
    const definition = core.NpcDefinition.forId(npcId);
    let pages = (npcIndex[npcId] ?? [])
      .map((entry) => ({ page: String(entry.page).replace(/^Transcript:/, ""), variants: entry.variants ?? [] }))
      .filter((entry) => Object.hasOwn(data, entry.page));
    if (!pages.length && definition) {
      // As Talk-to does for an NPC the index does not have: the page of its name.
      const name = definition.getName();
      const page = dialogues.pickVariant(Object.hasOwn(data, name) ? data[name] : undefined) ? name : aliases.get(name);
      if (page && dialogues.pickVariant(data[page])) pages = [{ page, variants: Object.keys(data[page].variants ?? {}) }];
    }
    const made = definition && pages.length ? { npc: core.NPC.create(npcId, at), npcId, definition, pages } : null;
    contexts.set(npcId, made);
    return made;
  };
  const ordinary = (entry) => data[entry.page].activation !== "explicit";
  /** The page and variant a talk plays, as NpcDialogues' resolveTranscript picks them. */
  const pick = (who, talk) => {
    const choice = PM.emitNpcDialogueVariant({ player: who, ...talk });
    const wanted = typeof choice === "string" ? choice : choice?.variant, wantedPage = choice?.page;
    if (wanted || wantedPage) {
      const has = (entry) => Object.hasOwn(data[entry.page].variants ?? {}, wanted);
      const entry = wantedPage ? talk.pages.find(({ page }) => page === wantedPage)
        : talk.pages.find((e) => ordinary(e) && e.variants.includes(wanted)) ?? talk.pages.find((e) => ordinary(e) && has(e))
          ?? talk.pages.find((e) => e.variants.includes(wanted)) ?? talk.pages.find(has);
      if (entry && wanted && (has(entry) || (wanted === "standard-dialogue" && data[entry.page].steps))) return [entry.page, wanted];
      if (entry && !wanted && dialogues.pickVariant(data[entry.page])) return [entry.page, ""];
      if (entry && !ordinary(entry)) return null;
    }
    const first = talk.pages.find((entry) => dialogues.pickVariant(data[entry.page]));
    return first ? [first.page, ""] : null;
  };
  const add = (page, variant, event) => {
    if (!ordinary({ page })) return; // an event's or activity's page, which only its plugin starts
    if (!played.has(page)) played.set(page, new Map());
    const variants = played.get(page);
    const cast = variants.get(variant) ?? new Set();
    cast.add(event);
    variants.set(variant, cast);
  };
  const ids = [...new Set([...Object.keys(npcIndex).map(Number), ...definitions("npc-spawns.json").map(({ id }) => id)])].sort((a, b) => a - b);
  for (const npcId of ids) {
    const event = context(npcId);
    for (const who of event ? all : []) {
      const found = pick(who, event);
      if (found) add(...found, event);
    }
  }
  // The variants a plugin names itself, for its own Talk-to or scene. A variant slug
  // shared by several pages (e.g. two NPCs' "standard-dialogue-after-finishing-...")
  // is credited, when exactly one plugin file names it and that file pairs it with
  // specific pages in { page, variant } literals, only to those pages: the slug's
  // transcript page is the one its only plugin names. Slugs named in several files
  // keep the old global discovery. The emission loop above reaches pages through
  // selectors anyway, so reachable conditions stay checked either way.
  const named = quotedNames(path.join(__dirname, "../plugins"));
  const pairedPages = new Map();
  const slugFiles = new Map();
  const pluginsDir = path.join(__dirname, "../plugins");
  const files = [];
  const collect = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) collect(full);
      else if (/\.(?:js|cjs)$/.test(entry.name)) files.push(full);
    }
  };
  collect(pluginsDir);
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    for (const [, slug] of text.matchAll(/["'`]([a-z0-9]+(?:-[a-z0-9]+)+)["'`]/g)) {
      if (!slugFiles.has(slug)) slugFiles.set(slug, new Set());
      slugFiles.get(slug).add(file);
    }
    const pair = (rawPage, variant) => {
      const page = rawPage.startsWith("Transcript:") ? rawPage.slice(11) : rawPage;
      if (!Object.hasOwn(data, page) || data[page].activation === "explicit") return;
      if (!Object.hasOwn(data[page].variants ?? {}, variant)) return;
      if (!pairedPages.has(variant)) pairedPages.set(variant, new Set());
      pairedPages.get(variant).add(page);
    };
    for (const match of text.matchAll(/\{\s*page\s*:\s*["'`]([^"'`\r\n]+)["'`]\s*,\s*variant\s*:\s*["'`]([^"'`\r\n]+)["'`]/g)) pair(match[1], match[2]);
    for (const match of text.matchAll(/\{\s*variant\s*:\s*["'`]([^"'`\r\n]+)["'`]\s*,\s*page\s*:\s*["'`]([^"'`\r\n]+)["'`]/g)) pair(match[2], match[1]);
  }
  for (const npcId of ids) {
    const event = context(npcId);
    for (const { page } of event?.pages ?? []) {
      for (const variant of Object.keys(data[page].variants ?? {})) {
        if (!variant.includes("-") || !named.has(variant)) continue;
        const paired = pairedPages.get(variant);
        const scoped = paired && slugFiles.get(variant)?.size === 1;
        // A page whose fallback talk is this very variant (its only/standard variant)
        // plays it without any plugin naming it, so it stays credited either way.
        if (!scoped || paired.has(page) || dialogues.pickVariant(data[page]) === data[page].variants[variant]) add(page, variant, event);
      }
    }
  }
  return played;
}

/** The conditions a variant's steps can put to the hooks, in the branches it calls too. */
function conditionsOf(record, variant) {
  const found = [], called = new Set();
  const walk = (value) => {
    if (Array.isArray(value)) return value.forEach(walk);
    if (!value || typeof value !== "object") return;
    if (value.type === "condition" && !AFTER_DRAW.test(value.text)) found.push({ text: value.text, stepId: value.id });
    else if (value.condition) found.push({ text: value.condition, stepId: value.condition_id ?? value.id, option: value.text });
    if (value.type === "call" && !called.has(value.branch)) {
      called.add(value.branch);
      walk(record.branches?.[value.branch]);
    }
    for (const child of Object.values(value)) if (child && typeof child === "object") walk(child);
  };
  walk(variant && record.variants ? record.variants[variant] : dialogues.pickVariant(record));
  return found;
}

/** Every condition that plays: whether something answered it, and an NPC it was asked of. */
function askEveryCondition() {
  const api = { core, emitCustomEvent: (name, payload) => PM.emitCustomEvent(name, payload) };
  const data = definitions("npc-dialogues.json");
  const all = players();
  const asked = new Map();
  for (const [page, variants] of playedPages(data, all)) {
    for (const [variant, npcs] of variants) {
      for (const { text, stepId, option } of conditionsOf(data[page], variant)) {
        const key = [page, stepId, text].join("\0");
        const entry = asked.get(key) ?? { page, variant, text, stepId, option, npc: null, answered: false };
        asked.set(key, entry);
        const names = new Map();
        for (const event of npcs) {
          if (entry.answered) break;
          const name = event.definition.getName();
          entry.npc ??= `${name} (${event.npcId})`;
          names.set(name, (names.get(name) ?? 0) + 1);
          // One of many of a name (every banker) is asked for one player.
          for (const who of names.get(name) > 4 ? all.slice(2, 3) : all) {
            // A pet's page is its owner's talk: the NPC asked of follows the player (Pets' current follower).
            who.setAttribute("pets:current", event.npc);
            const answer = PM.emitNpcDialogueCondition({ player: who, ...event, playing: { page, variant: variant || undefined }, text, stepId })
              ?? dialogues.combatLevelCondition(who, text) ?? dialogues.skillLevelCondition(who, text)
              ?? commonCondition(api, who, page, stepId, text);
            if (typeof answer === "boolean") { entry.answered = true; break; }
          }
        }
      }
    }
  }
  for (const who of all) { who.setAttribute("pets:current", null); who.setRegistered(false); core.TaskManager.cancelTasks(who); }
  return [...asked.values()];
}

/** page -> condition text -> how many of the page's steps ask it, for these entries. */
function tally(entries) {
  const pages = new Map();
  for (const { page, text } of entries) {
    if (!pages.has(page)) pages.set(page, new Map());
    pages.get(page).set(text, (pages.get(page).get(text) ?? 0) + 1);
  }
  return pages;
}

const byKey = ([a], [b]) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The list for what is unanswered now, in a fixed order. A listed condition keeps its reason. Every condition that was not
 * listed is `unsorted`, whatever its page or wording: one that used to be answered and is not now is what a broken handler
 * looks like, so it is never filed for you. The ordinary run fails until `unsorted` is empty.
 */
function updatedList({ reasons, pages }, found) {
  const made = [...found].map(([page, conditions]) => {
    const old = pages[page] ?? {}, now = Object.fromEntries(Object.keys(reasons).map((reason) => [reason, []]));
    for (const [text, steps] of conditions) {
      let left = steps;
      for (const reason of Object.keys(old).filter((name) => old[name][text]).reverse()) {
        const kept = Math.min(old[reason][text], left);
        if (kept > 0) now[reason].push([text, kept]);
        left -= kept;
      }
      if (left > 0) now.unsorted.push([text, left]);
    }
    return [page, Object.fromEntries(Object.entries(now).filter(([, entries]) => entries.length)
      .map(([reason, entries]) => [reason, Object.fromEntries(entries.sort(byKey))]))];
  });
  return { reasons, pages: Object.fromEntries(made.sort(byKey)) };
}

/** What the update changed, per page, as lines: the count and the first conditions named. */
function changesOf(before, after) {
  const flat = (pages) => {
    const all = new Map();
    for (const [page, byReason] of Object.entries(pages)) {
      for (const [reason, conditions] of Object.entries(byReason)) {
        for (const [text, steps] of Object.entries(conditions)) all.set([page, reason, text].join("\0"), steps);
      }
    }
    return all;
  };
  const was = flat(before), now = flat(after), lines = [];
  const per = (from, to, label) => {
    const pages = new Map();
    for (const [key, steps] of from) {
      const left = steps - (to.get(key) ?? 0);
      if (left <= 0) continue;
      const [page, reason, text] = key.split("\0");
      const entry = pages.get(page) ?? { steps: 0, named: [] };
      entry.steps += left;
      entry.named.push(`${text} (${reason})`);
      pages.set(page, entry);
    }
    for (const [page, { steps, named }] of [...pages].sort(byKey)) {
      lines.push(`${label} ${page}: ${steps}, first: ${named.slice(0, 3).join("; ")}`);
    }
    return [...pages.values()].reduce((sum, entry) => sum + entry.steps, 0);
  };
  const added = per(now, was, "added  "), removed = per(was, now, "removed");
  return `${added} added, ${removed} removed\n${lines.join("\n")}`;
}

test("the update keeps reasons, drops what is answered and files every other condition as unsorted", () => {
  const list = {
    reasons: { own: "", items: "", quest: "", unsorted: "" },
    pages: { B: { items: { coins: 2, gone: 1 }, quest: { coins: 1 } }, A: { own: { talk: 1 } }, C: { quest: { done: 1 } } },
  };
  const found = new Map([
    ["D", new Map([["new", 1], ["done", 2], ["coins", 1]])],
    ["B", new Map([["coins", 4]])],
    ["A", new Map([["talk", 1], ["done", 1]])],
  ]);
  const updated = updatedList(list, found);
  // Neither the page being an `own` one nor the same wording on page B files an added condition for you.
  assert.equal(JSON.stringify(updated.pages), JSON.stringify({
    A: { own: { talk: 1 }, unsorted: { done: 1 } },
    B: { items: { coins: 2 }, quest: { coins: 1 }, unsorted: { coins: 1 } },
    D: { unsorted: { coins: 1, done: 2, new: 1 } },
  }));
  assert.equal(JSON.stringify(updatedList(updated, found)), JSON.stringify(updated));
  assert.equal(changesOf(list.pages, updated.pages).split("\n")[0], "6 added, 2 removed");
  assert.match(changesOf(list.pages, updated.pages), /added   D: 4, first: coins \(unsorted\); done \(unsorted\); new \(unsorted\)/);
});

test("a dialogue condition that plays is answered, or is on the list with its reason", { timeout: 180000 }, () => {
  const list = JSON.parse(fs.readFileSync(LIST, "utf8"));
  const unanswered = askEveryCondition().filter((entry) => !entry.answered);
  if (process.env.UPDATE_DIALOGUE_CONDITIONS === "1") {
    const updated = updatedList(list, tally(unanswered));
    fs.writeFileSync(LIST, `${JSON.stringify(updated, null, 1)}\n`);
    console.log(`dialogue-conditions-unanswered.json: ${changesOf(list.pages, updated.pages)}`);
    return;
  }
  const { reasons, pages } = list;
  const found = tally(unanswered), listed = new Map(), problems = [];
  for (const [page, byReason] of Object.entries(pages)) {
    listed.set(page, new Map());
    for (const [reason, conditions] of Object.entries(byReason)) {
      if (!reasons[reason]) problems.push(`${page}: no reason named "${reason}" on the list`);
      for (const [text, steps] of Object.entries(conditions)) {
        listed.get(page).set(text, (listed.get(page).get(text) ?? 0) + steps);
      }
    }
    for (const [text, steps] of listed.get(page)) {
      const now = found.get(page)?.get(text) ?? 0;
      if (now < steps) problems.push(`${page}: "${text}" is listed for ${steps} but unanswered for ${now}: ${now ? `make it ${now}` : "take it off the list"}`);
    }
  }
  for (const { page, variant, text, stepId, option, npc } of unanswered) {
    const allowed = listed.get(page)?.get(text) ?? 0;
    if (found.get(page).get(text) <= allowed) continue;
    problems.push(`${page}${variant ? ` (${variant})` : ""}, ${npc}: nothing answers "${text}" (${stepId})${option ? `, on the option "${option}"` : ""}${allowed ? `; ${allowed} listed` : ""}`);
  }
  const unsorted = Object.entries(pages).flatMap(([page, byReason]) => Object.entries(byReason.unsorted ?? {}).map(([text, steps]) => `${page}: "${text}" (${steps})`));
  if (unsorted.length) {
    problems.push(`${unsorted.length} unsorted: check whether a handler broke (a plugin that used to answer these), or file each under its reason:\n  ${unsorted.join("\n  ")}`);
  }
  assert.ok(problems.length === 0, `${problems.length} to fix, or to put on ${path.basename(LIST)} with a reason:\n${problems.join("\n")}`);
});
