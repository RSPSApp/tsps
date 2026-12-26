/**
 * The chat animation live sends with each line of the quest's page, by whom the player talks to, who speaks and the
 * words, as the public recordings show them: they agree on every line ("..." is said to Tiadeche with another face
 * than to Tinsay). A line no recording has keeps the default.
 */
const CHATHEADS = require("../data/tai-bwo-wannai-trio-chatheads.json");

module.exports = function attachHeads(api, t) {
  const { NPC } = t;
  const PARTNERS = new Map([
    [NPC.TIMFRAKU, "Timfraku"], [NPC.LUBUFU, "Lubufu"],
    ...NPC.TIADECHE.map((id) => [id, "Tiadeche"]),
    ...NPC.TINSAY.map((id) => [id, "Tinsay"]),
    ...NPC.TAMAYU.map((id) => [id, "Tamayu"]),
  ]);

  function line(event) {
    if (event.playing?.page !== t.PAGE) return; // each of them has a page of their own too
    const speaker = typeof event.step?.player === "string" ? "player" : "npc";
    const words = String(event.text).replace(/\s+/g, " ").trim();
    event.expression = CHATHEADS[PARTNERS.get(event.npcId)]?.[speaker]?.[words] ?? event.expression;
  }

  api.onCustomEvent("npc-dialogue:line", line);
};
