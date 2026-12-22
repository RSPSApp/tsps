"use strict";

// The `actions` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Quest Helper

const { fail, ok } = require("../../runtime/PlayerActions.PlayerSdk").shared;

// A Quest Helper reply to another session this recent means that player's own panel is open (it evaluates about once a tick).
const PANEL_RECENT_TICKS = 10;
// How long a run's first ask watches for the panel before it sends: the mirror records only from the run's first read on.
const PANEL_WATCH_TICKS = 3;

// Installed on PlayerActions by PlayerActions.PlayerSdk.js, which holds the class, its state and its shared helpers.
class ActionsActionsQuestHelper {
  /**
   * Ask the client's Quest Helper for a quest's current step, as its panel does: the quest list once, the quest selected when it
   * changes, then one evaluate request with the snapshot of what this client holds (read.getQuestHelperSnapshot), chunked as the
   * client chunks a large one, and the reply read from the messages the client is sent (read.getQuestHelper). `questKey` is the
   * catalog's key ("cooks_assistant"). Succeeds with `step` (the active step: text, targets, dialogue choices, requirements) and the
   * whole `result`; fails with the server's error, or on no reply within `timeoutTicks`. `variant`: a helper variant the catalog lists.
   * Fails with `panel_open`, sending nothing, while the player's own Quest Helper panel is answered under another session (the
   * server keeps one session a player, so each would close the other's).
   */
  async questHelper(questKey, { variant, radius = 32, timeoutTicks = 40, events = [] } = {}) {
    if (typeof questKey !== "string" || !questKey) return fail("no_quest", "Name a quest by its Quest Helper key");
    const { encodeChunkedPluginMessage } = require("../../../quests/questhelper/Chunks.QuestHelper");
    const qh = (this.questHelperSession ??= { session: "sdk-" + require("node:crypto").randomUUID(), questKey: null, variant: undefined, sequence: 0 });
    const session = qh.session;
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
    const sequence = (qh.sequence += 1);
    const before = read().error;
    send({ type: "evaluate", protocol: 1, session, questKey, ...(variant === undefined ? {} : { helperVariant: variant }), sequence,
      snapshot: this.sdk.client.read.getQuestHelperSnapshot({ radius }), events });
    const reply = await wait(() => read().results.find((r) => r.session === session && r.sequence === sequence), before);
    if (!reply) return fail("timeout", "Quest Helper sent no step within " + timeoutTicks + " ticks");
    if (reply.code) { qh.questKey = null; return fail("error", "Quest Helper: " + (reply.message ?? reply.code), { error: reply }); }
    return ok(reply.activeStep?.text?.join?.(" ") ?? reply.status ?? "Quest Helper answered", { step: reply.activeStep ?? null, result: reply });
  }
}

module.exports = { Actions: ActionsActionsQuestHelper };
