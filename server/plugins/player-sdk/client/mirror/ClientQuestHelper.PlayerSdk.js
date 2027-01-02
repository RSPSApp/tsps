"use strict";

// What the client's Quest Helper panel has been told, built from the plugin messages the server sent it on the "quest-helper"
// channel (QuestHelper.plugin.js sends each one with encodePluginMessage through the player's session). A player who runs Quest
// Helper sees exactly this: the quest list (catalog), the current step with its text, targets and dialogue choices (result), or an
// error. Large replies come in chunks (Chunks.QuestHelper.js, the client's ChunkedPluginMessages); they are put back together here as
// the client's panel does. Nothing else is read: no server object, only the bytes the client was sent.

// A local guide is the SDK run’s own notebook. Keep only its latest screen, separate from
// incoming packets so it cannot look like an acknowledgement for a different session.
const localScreens = new WeakMap();
function remember(sdk, result) {
  if (result) localScreens.set(sdk, { result });
  else localScreens.delete(sdk);
}
function recordChoice(sdk, text) {
  const screen = localScreens.get(sdk);
  if (screen && text) screen.choice = text.replace(/<[^>]*>/g, "");
}
function localScreen(sdk) {
  const result = localScreens.get(sdk)?.result;
  if (!result) return null;
  const {guides,sourceCommit} = require("../../../quests/questhelper/native/Guide");
  const progress = new Map(result.questProgress.map(row => [row.questKey, row]));
  const quests = guides.map(({requiredVarbits, ...guide}) => ({...guide, ...progress.get(guide.questKey)}));
  return structuredClone({ catalog: {protocol:1, sourceCommit, quests, diagnostics:[]}, result, results:[result], error:null });
}

const CHANNEL = "quest-helper";
const MAX_RESULTS = 8;

let Chunks = null;
const chunks = () => (Chunks ??= require("../../../quests/questhelper/Chunks.QuestHelper"));

function newQuestHelper() {
  return { assemblers: new Map(), catalog: null, results: [], error: null, received: 0 };
}

/** The payload of a PLUGIN_MESSAGE packet (`{ channel, data }` as UTF-8 JSON), or null when it is not one. */
function decode(payload) {
  try {
    const value = JSON.parse(Buffer.from(payload).toString("utf8"));
    return value && typeof value.channel === "string" && value.data && typeof value.data === "object" ? value : null;
  } catch {
    return null;
  }
}

/**
 * Applies one plugin message the client was sent. Returns true when it was the Quest Helper's (whatever it held), so the caller
 * knows the packet was read. A chunk is kept until its message is whole, per session as the client's panel keeps it.
 */
function accept(state, payload, tick = 0) {
  const message = decode(payload);
  if (!message || message.channel !== CHANNEL) return false;
  const qh = (state.questHelper ??= newQuestHelper());
  const frame = message.data;
  let data = frame;
  if (frame.type === "chunk") {
    const session = String(frame.session ?? "");
    let assembler = qh.assemblers.get(session);
    if (!assembler) { assembler = new (chunks().ChunkedPluginMessageAssembler)(session); qh.assemblers.set(session, assembler); }
    try { data = assembler.accept(frame); } catch (error) { qh.error = { code: "CHUNK", message: String(error?.message ?? error), tick }; return true; }
    if (!data) return true;
  }
  qh.received += 1;
  if (data.type === "catalog") qh.catalog = { ...data, tick };
  else if (data.type === "result") {
    // How far every quest is (a few hundred rows) is the newest reply's: the older ones keep the rest.
    const last = qh.results.at(-1);
    if (last?.questProgress) { const { questProgress, ...rest } = last; qh.results[qh.results.length - 1] = rest; }
    qh.results.push({ ...data, tick });
    while (qh.results.length > MAX_RESULTS) qh.results.shift();
    qh.error = null;
  } else if (data.type === "error" || data.type === "unavailable") qh.error = { code: data.code ?? data.type, message: data.message ?? null, session: data.session ?? null, tick };
  return true;
}

module.exports = { localScreen, remember, recordChoice, lastChoice: sdk => localScreens.get(sdk)?.choice, CHANNEL, newQuestHelper, accept, decode };
