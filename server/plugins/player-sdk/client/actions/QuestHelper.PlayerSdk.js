"use strict";

// The `actions` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Quest Helper and quest journals

const { fail, ok } = require("../../runtime/PlayerActions.PlayerSdk").shared;

// The quest list's right-click options: Read journal is the second.
const READ_JOURNAL = 2;
// The most lines a journal has (the quest_journal interface's own line components).
const JOURNAL_CHILDREN = 512;

// A Quest Helper reply to another session this recent means that player's own panel is open (it evaluates about once a tick).
const PANEL_RECENT_TICKS = 10;
// How long a run's first ask watches for the panel before it sends: the mirror records only from the run's first read on.
const PANEL_WATCH_TICKS = 3;

/**
 * How many times one actions.questHelper call asks again with what the evaluator asked for. The evaluator asks one varbit a round (A Ruff
 * Situation's den: three varbits, then its locs); the server's own headless path allows the same (Runtime MAX_REQUEST_ROUNDS), and
 * a round only repeats while it answers something new.
 */
const QUEST_HELPER_ROUNDS = 64;

/**
 * A varbit's value as a client reads it: its bits of the varp the client holds, from the cache type `varbitType(id)`. The client's
 * varps hold the newest value either way: a varbit packet is folded into its varp, and a later varp packet overwrites both (review
 * #9190; a varbit sent at login, or before the script's first read, is only there). The value sent on its own when the varp is not
 * known, else 0.
 */
function clientVarbit(snapshot, varbitType, id) {
  const type = typeof varbitType === "function" ? varbitType(id) : null;
  if (type && snapshot.varps?.[type.varp] !== undefined) return (Number(snapshot.varps[type.varp]) >>> type.lsb) & (2 ** (type.msb - type.lsb + 1) - 1);
  return Number(snapshot.varbits?.[id] ?? 0);
}

/**
 * A loc's definition as the client's Quest Helper hands it over (RuneLite's ObjectComposition field names), from the cache type
 * `locType(id)`; a multi-loc's `impostor` is the variant this client shows, picked by its own varbit or varp (LocType.transform),
 * the varbit read as the client reads it (clientVarbit, with the cache's `varbitType`).
 */
function questHelperLoc(locType, id, snapshot, nested = false, varbitType = null) {
  const loc = locType(id);
  if (!loc) return null;
  const transforms = Array.isArray(loc.transforms) && loc.transforms.length ? [...loc.transforms] : null;
  let impostor = null;
  if (transforms && !nested) {
    const index = loc.transformVarbit !== -1 ? clientVarbit(snapshot, varbitType, loc.transformVarbit)
      : loc.transformVarp !== -1 ? Number(snapshot.varps?.[loc.transformVarp] ?? 0) : -1;
    const target = index >= 0 && index < transforms.length - 1 && transforms[index] !== -1 ? transforms[index] : transforms[transforms.length - 1];
    impostor = target === -1 ? null : questHelperLoc(locType, target, snapshot, true, varbitType);
  }
  return {
    id, name: loc.name ?? "null", actions: Array.from({ length: 5 }, (_, i) => loc.actions?.[i] ?? null),
    sizeX: loc.sizeX ?? 1, sizeY: loc.sizeY ?? 1, mapSceneId: loc.mapSceneId ?? -1, mapIconId: loc.mapFunctionId ?? -1,
    impostorIds: transforms, impostor,
  };
}

/** The snapshot with the loc and varbit definitions this run has been asked for, from the cache, and those varbits' values from their varps. */
function withCacheDefinitions(snapshot, qh, cache) {
  if (!cache) return snapshot;
  const out = { ...snapshot };
  if (qh.locs.size && typeof cache.locType === "function") {
    const locs = { ...(snapshot.objectDefinitions ?? {}) };
    for (const id of qh.locs) { const loc = questHelperLoc(cache.locType, id, snapshot, false, cache.varbitType?.bind(cache)); if (loc) locs[id] = loc; }
    out.objectDefinitions = locs;
  }
  if (qh.varbitTypes.size && typeof cache.varbitType === "function") {
    const definitions = { ...(snapshot.varbitDefinitions ?? {}) };
    const values = { ...(snapshot.varbits ?? {}) };
    for (const id of qh.varbitTypes) {
      const type = cache.varbitType(id);
      if (!type) continue;
      definitions[id] = type;
      // A varbit is bits of its varp, which a client holds (0 until the server sends it): read as the client reads one.
      if (values[id] === undefined) values[id] = clientVarbit(snapshot, () => type, id);
    }
    out.varbitDefinitions = definitions;
    out.varbits = values;
  }
  return out;
}

/** Records the requests the cache can answer that this run has not yet; true when there was one (so asking again can help). */
function learnRequests(requests, qh, cache) {
  if (!cache || !Array.isArray(requests)) return false;
  let learned = false;
  for (const request of requests.slice(0, 1024)) {
    const kind = String(request?.kind ?? "").split(".")[0];
    const id = Number(request?.id);
    if (!Number.isSafeInteger(id) || id < 0) continue;
    if (kind === "objectDefinitions" && typeof cache.locType === "function" && !qh.locs.has(id) && cache.locType(id)) { qh.locs.add(id); learned = true; }
    else if ((kind === "varbitDefinition" || kind === "varbit") && typeof cache.varbitType === "function" && !qh.varbitTypes.has(id) && cache.varbitType(id)) { qh.varbitTypes.add(id); learned = true; }
  }
  return learned;
}

// Installed on PlayerActions by PlayerActions.PlayerSdk.js, which holds the class, its state and its shared helpers.
class ActionsActionsQuestHelper {
  /**
   * Open a quest's journal from the quest list (Read journal) by the quest's name, as a player does. `lines` are its words. Fails
   * with `not_started` when the click opens the quest's overview instead, as it does for most quests not yet started.
   */
  async openQuestJournal(name, { timeoutTicks = 5 } = {}) {
    const { read, write, actions } = this.sdk.client;
    const journal = this.sdk.data.cache.interface("questjournal"), overview = this.sdk.data.cache.interface("questjournal_overview");
    const list = this.sdk.data.cache.component("questlist:list");
    const slot = require("../mirror/ClientQuests.PlayerSdk").questListSlot(this.core, name);
    if (slot === null || journal == null || overview == null || list == null) return fail("not_found", "No quest " + name + " in the quest list");
    // By its own close button: Escape leaves a journal that opened as an overlay (Recipe for Disaster's list of parts), and closes a
    // chat box a scene holds.
    const openNow = ["questjournal", "questjournal_overview"].filter((name) => read.isInterfaceOpen(this.sdk.data.cache.interface(name)));
    for (const name of openNow) write.clickComponent(this.sdk.data.cache.component(name + ":close"));
    if (openNow.length) await actions.waitForTicks(1);
    write.clickComponentWithOption(list, READ_JOURNAL, slot);
    const words = () => Array.from({ length: JOURNAL_CHILDREN }, (_, child) => read.getWidgetText((journal << 16) | child))
      .map((text) => String(text ?? "").replace(/<[^>]*>|@qj_\w+?@/g, "").trim()).filter(Boolean);
    try {
      await actions.waitForCondition(() => read.isInterfaceOpen(overview) || (read.isInterfaceOpen(journal) && words().length > 0), timeoutTicks);
      if (read.isInterfaceOpen(overview)) return fail("not_started", name + " is not started: its overview opened, not a journal");
      return ok("Opened the journal of " + name, { lines: words() });
    } catch {
      return fail("timeout", "The journal of " + name + " did not open");
    }
  }

  /**
   * Evaluate a bundled guide with the same engine as the panel using getQuestHelperSnapshot and the client cache.
   * For a guide supplied by the world, ask over the quest-helper channel. Only that path needs to wait for a reply.
   * `questKey` is the
   * catalog's key ("cooks_assistant"). Succeeds with `step` (the active step: text, targets, dialogue choices, requirements; a puzzle's
   * button it draws a box on is among `widgetHighlights` as `{ kind: "drawn", id, child? }`, two joined by an arrow as
   * `{ kind: "drag", id, child, to }`) and the whole `result`; fails with the server's error, or on no reply within `timeoutTicks`. `variant`: a helper variant the catalog lists.
   * A world-only guide fails with `panel_open`, sending nothing, while the player's own Quest Helper panel is answered under another session (the
   * server keeps one session a player, so each would close the other's).
   */
  async questHelper(questKey, { variant, radius = 32, timeoutTicks = 40, events = [] } = {}) {
    if (typeof questKey !== "string" || !questKey) return fail("no_quest", "Name a quest by its Quest Helper key");
    const { encodeChunkedPluginMessage } = require("../../../quests/questhelper/Chunks.QuestHelper");
    const qh = (this.questHelperSession ??= { session: "sdk-" + require("node:crypto").randomUUID(), questKey: null, variant: undefined, sequence: 0 });
    const session = qh.session;
    const engine = require("../../../quests/questhelper/native/Guide");
    const { remember, lastChoice } = require("../mirror/ClientQuestHelper.PlayerSdk");
    const local = engine.guideFor(questKey, variant);
    if (local) {
      if (qh.questKey !== questKey || qh.variant !== variant || !qh.local) {
        remember(this.sdk, null);
        Object.assign(qh, { questKey, variant, local: {}, open: new Set(), lastGraphic: undefined });
      }
      const snapshot = this.sdk.client.read.getQuestHelperSnapshot({ radius });
      const cache = this.sdk.data?.cache;
      const route = engine.guides.find(g => g.helperVariant === local.variant);
      const varbits = { ...snapshot.varbits };
      const varbitType = cache?.varbitType?.bind(cache);
      for (const id of [...engine.progressVarbits, ...route.requiredVarbits]) {
        varbits[id] = clientVarbit(snapshot, varbitType, id);
      }
      const open = new Set(this.sdk.client.read.getInterfaces().map(group => group.groupId));
      const loaded = [...open].filter(id => !qh.open.has(id)).map(groupId => ({ type: "widgetLoaded", groupId }));
      qh.open = open;
      const choice = lastChoice(this.sdk);
      if (choice) loaded.push({ type: "dialogueChoice", text: choice });
      // The same tick can contain several graphics, including two on the same tile.
      const graphics = this.sdk.client.read.getGraphics({ sinceTick: qh.lastGraphic?.tick ?? snapshot.tick });
      for (const graphic of graphics.slice(graphics.indexOf(qh.lastGraphic) + 1))
        loaded.push({ type: "graphicsObjectCreated", id: graphic.id, x: graphic.x, y: graphic.y, plane: graphic.z, tick: graphic.tick });
      qh.lastGraphic = graphics.at(-1);
      const result = engine.evaluate({ session: "local-" + session, sequence: ++qh.sequence, questKey, helperVariant: variant,
        snapshot: { ...snapshot, varbits }, events: [...loaded, ...events] }, qh.local);
      remember(this.sdk, result);
      return guideResult(structuredClone(result));
    }
    if (qh.local) { remember(this.sdk, null); qh.local = null; qh.open = undefined; qh.questKey = null; }
    const send = (data) => { for (const frame of encodeChunkedPluginMessage(data)) this.sdk.client.write.questHelper(frame); };
    const read = () => this.sdk.client.read.getQuestHelper();
    // Only an error that came after this request was sent answers it: the mirror's error is a new object for each one sent, so the
    // error there before the send (an earlier call's, even this tick) is never read as this call's.
    const errorAfter = (before) => { const error = read().error; return error && error !== before && (!error.session || error.session === session) ? error : null; };
    // No reply in time is false; a stopped script's stop goes on up (#waitUntil), it is never read as "no reply".
    const wait = (done, before) => this._waitUntil(() => errorAfter(before) ?? done(), timeoutTicks);
    // The player's own panel (a browser's session; an SDK run's begin "sdk-") answered lately: asking now would close its session.
    const panelSeen = () => {
      const now = this.sdk.client.read.tick();
      const { catalog: shown, results: lately, error } = read();
      return [shown, ...lately, error].find((m) => m?.session && m.session !== session && !String(m.session).startsWith("sdk-") && now - (m.tick ?? -Infinity) <= PANEL_RECENT_TICKS) ?? null;
    };
    // The first ask of this run: the client mirror records from the run's first read on, so it has seen none of an open panel's
    // replies yet. It watches a few ticks first (the panel evaluates about once a tick), as a player glances at the panel.
    if (!qh.watched) { await this._waitUntil(panelSeen, PANEL_WATCH_TICKS); qh.watched = true; }
    const panel = panelSeen();
    if (panel) return fail("panel_open", "The player's own Quest Helper panel is open (its session would be closed); ask when it is shut");
    // The quest list is asked under this session, so the server has switched to it before a quest is selected: a catalog another
    // run asked for (an earlier SDK, a relogin's) does not count, and what this run selected before is selected again.
    if (read().catalog?.session !== session) {
      qh.questKey = null;
      const before = read().error;
      send({ type: "catalog", protocol: 1, session });
      const got = await wait(() => read().catalog?.session === session && read().catalog, before);
      if (!got || got.code) return fail("unavailable", "Quest Helper did not answer: " + (got?.message ?? got?.code ?? "no reply"), { error: got ?? null });
    }
    if (qh.questKey !== questKey || qh.variant !== variant) {
      send({ type: "select", protocol: 1, session, questKey, ...(variant === undefined ? {} : { helperVariant: variant }) });
      // The sequence goes on across quests: the last quest's reply, still among the results under this session, would otherwise
      // answer the new quest's first evaluate (same session, same sequence).
      Object.assign(qh, { questKey, variant });
    }
    // The evaluator asks for cache definitions the snapshot lacks (`requests`, with MISSING_STATE). The client's panel records them and
    // sends them with every later snapshot, from the cache a client holds; so does this, asking again at once (bounded) and keeping
    // them for this run's later asks.
    const cache = this.sdk.data?.cache;
    qh.locs ??= new Set();
    qh.varbitTypes ??= new Set();
    // The interfaces opened since the last ask that was answered, as RuneLite posts WidgetLoaded: a helper reads some only then.
    const open = new Set(this.sdk.client.read.getInterfaces().map((group) => group.groupId));
    const loaded = [...open].filter((groupId) => !qh.open?.has(groupId)).map((groupId) => ({ type: "widgetLoaded", groupId }));
    let reply = null;
    for (let round = 0; round < QUEST_HELPER_ROUNDS; round++) {
      const sequence = (qh.sequence += 1);
      const before = read().error;
      const snapshot = withCacheDefinitions(this.sdk.client.read.getQuestHelperSnapshot({ radius }), qh, cache);
      send({ type: "evaluate", protocol: 1, session, questKey, ...(variant === undefined ? {} : { helperVariant: variant }), sequence, snapshot, events: [...loaded, ...events] });
      reply = await wait(() => read().results.find((r) => r.session === session && r.sequence === sequence), before);
      if (!reply || reply.code || !learnRequests(reply.requests, qh, cache)) break;
    }
    if (!reply) return fail("timeout", "Quest Helper sent no step within " + timeoutTicks + " ticks");
    if (reply.code) { qh.questKey = null; return fail("error", "Quest Helper: " + (reply.message ?? reply.code), { error: reply }); }
    qh.open = open;
    return guideResult(reply);
  }
}

function guideResult(reply) {
    const drawn = require("../../../quests/questhelper/DrawnButtons.QuestHelper").drawnButtons(reply.activeStep?.overlays); // the boxes it draws, as highlights
    const step = drawn.length ? { ...reply.activeStep, widgetHighlights: [...(reply.activeStep.widgetHighlights ?? []), ...drawn] } : reply.activeStep ?? null;
    return ok(reply.activeStep?.text?.join?.(" ") ?? reply.status ?? "Quest Helper answered", { step, result: reply });
}


module.exports = { Actions: ActionsActionsQuestHelper };
