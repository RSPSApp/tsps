"use strict";

const { inPrisonMine } = require("./Places.TouristTrap");

/**
 * The prison mine, where a player caught in the mine is put to work: its gate lets them out for fifteen loads of rocks
 * carried at once (the transcript's words). No pickaxe is handed out: two bronze ones lie on the floor inside.
 */
const PAGE = "The Tourist Trap";
const GATE_IDS = new Set([2685, 2686]);
const GATE_GUARD_ID = 4666;
const ROCKS_ID = 2704;
const ROCKS_WANTED = 15;
const LET_OUT_LINE = "Okay, you've got all the rocks, you can go now, but keep your nose clean in future.";

function createPrisonMine(api, { startTranscript, guards }) {
  const ROCK = api.core.ItemIdentifiers.ROCK_4;
  /** Wiki (Rocks (Desert Mining Camp)): level 1, 1 XP, back after 15 ticks. No published chart: every roll lands. */
  const PRISON_ROCKS = {
    objectName: "Rocks", level: 1, xp: 1, oreId: ROCK, respawnTicks: 15, depletedRock: "punishrocks_no_ore",
  };
  /** Player -> the gate they clicked, while the guard decides. */
  const atGate = new WeakMap();

  const rocks = (player) => player.getInventory().getAmount(ROCK);

  function openGate(event) {
    if (event.handled || !GATE_IDS.has(event.objectId)) return;
    const { player } = event;
    event.handled = true;
    atGate.set(player, event.object);
    startTranscript(api, player, GATE_GUARD_ID, PAGE, inPrisonMine(player.getLocation())
      ? "the-deeper-mine-open-gate-to-leave-the-prison-mine"
      : "the-deeper-mine-open-gate-to-enter-the-prison-mine");
  }

  function answerCondition({ player, npcId, text }) {
    if (npcId !== GATE_GUARD_ID) return null;
    if (text === "If the player does not have enough rocks:") return rocks(player) < ROCKS_WANTED;
    if (text === "If the player has enough rocks:") return rocks(player) >= ROCKS_WANTED;
    return null;
  }

  /** The guard's last line read: he takes the rocks and the gate opens. */
  function letOut(event) {
    if (event.npcId !== GATE_GUARD_ID || event.text !== LET_OUT_LINE) return;
    const { player } = event;
    event.after = () => {
      const gate = atGate.get(player);
      if (!gate || rocks(player) < ROCKS_WANTED || !inPrisonMine(player.getLocation())) return;
      player.getInventory().deleteNumber(ROCK, ROCKS_WANTED);
      guards.leaveAlone(player);
      api.emitCustomEvent("door:open", { player, object: gate, handled: false });
    };
  }

  /** A click answered with a message box (no pickaxe, a full pack) is answered too: no other plugin mines these. */
  function mineRocks(event) {
    if (event.objectId !== ROCKS_ID) return false;
    api.emitCustomEvent("mining:mine-rock", { player: event.player, object: event.object, rock: PRISON_ROCKS, handled: false });
    event.handled = true;
    return true;
  }

  function searchGate(event) {
    const { player, objectId } = event;
    if (!GATE_IDS.has(objectId)) return false;
    event.handled = true;
    startTranscript(api, player, GATE_GUARD_ID, PAGE, "the-deeper-mine-search-gate-to-the-prison-mine");
    return true;
  }

  return { openGate, answerCondition, letOut, searchGate, mineRocks };
}

module.exports = { createPrisonMine };
