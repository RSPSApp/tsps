"use strict";

// The host's question to a real player: the chatbox options the game uses everywhere ("Yes / No"),
// for a waiting run of a plan that asks first (Triggers.PlayerSdk; sdk.plan.ask). Plans only: a bot script never asks
// another player anything (one script = one player's brain), and no content plugin asks for bots.
// A player with a dialogue or a blocking interface open is not interrupted: it is asked later.

function hostApi() {
  return require("./Plan.PlayerSdk").hostApi();
}

/**
 * Asks `username` `question` with `answers` ([{ label, then }], 2-5). True when it is on their
 * screen; false when they are not online, are busy, or a prompt is already open.
 */
function ask(username, question, answers) {
  const api = hostApi();
  const player = api?.core?.World?.getPlayerByName?.(username);
  if (!player) return false;
  if (player.hasBlockingInterface?.() || player.busy?.() || api.core.MultiChatboxPrompt?.getPending?.(player)) return false;
  const pairs = answers.flatMap(({ label, then }) => [label, () => then()]);
  return api.sendMultiChatboxPrompt(player, question, ...pairs) === true;
}

module.exports = { ask };
