/**
 * Transcript conditions about what the player has done or wears that the server already knows: bosses defeated, Hunters'
 * Rumours finished, Varlamore visited, quests in an order of their own, and a disguise. Without an answer the first such
 * branch plays for everyone, so a player in full vyre noble clothing is still called a food sack.
 *
 * The Shayzien soldiers also name how many lizardmen the player has killed "since they began tracking your kills"
 * (Transcript:Soldier (Lizardman Canyon), Transcript:Soldier (Lizardman Caves)). Nothing counted those, so they are
 * counted here, and the page's blanks are filled in.
 */
const { questNamed } = require("../quests/QuestRuntime");
const { disguised: inVyreDisguise } = require("./VyrewatchSentinels.plugin");

const LIZARDMEN_ATTRIBUTE = "player-records:lizardmen-killed";
const SHAMANS_ATTRIBUTE = "player-records:lizardman-shamans-killed";
const LIZARDMAN = /^lizardman(?: (?:brute|shaman))?$/i;
const SOLDIERS = new Set(["Soldier (Lizardman Canyon)", "Soldier (Lizardman Caves)"]);
const HAM_CLOTHING = ["SHIRT", "ROBE", "HOOD", "CLOAK", "LOGO", "GLOVES", "BOOTS"];

let api = null;

const done = (player, quest) => questNamed(quest)?.isComplete(player) === true;
const lizardmen = (player) => Number(player.getAttribute(LIZARDMEN_ATTRIBUTE)) || 0;
const shamans = (player) => Number(player.getAttribute(SHAMANS_ATTRIBUTE)) || 0;

function wears(player, ...keys) {
  return keys.some((key) => player.getEquipment().contains(api.core.ItemIdentifiers[key]));
}

const wearsHam = (player) => HAM_CLOTHING.every((piece) => wears(player, `HAM_${piece}`, `HAM_${piece}_2`));
const inGuardUniform = (player) => wears(player, "BRONZE_MED_HELM") && wears(player, "IRON_CHAINBODY");

function killed(player, monster) {
  const request = { player, monster, total: 0 };
  api.emitCustomEvent("combat-achievements:count", request);
  return request.total > 0;
}

function finishedRumour(player) {
  const request = { player, completed: 0 };
  api.emitCustomEvent("hunter:rumours-completed", request);
  return request.completed > 0;
}

function visitedVarlamore(player) {
  const id = api.core.CacheDefinitions.getVarbitId("varlamore_visited");
  return id != null && player.getPacketSender().getVarbit(id) > 0;
}

const not = (test) => (player) => !test(player);
const nightmare = (player) => killed(player, "Nightmare, The");
const hueycoatl = (player) => killed(player, "Hueycoatl, The");
const fallenEmpire = (player) => done(player, "Desert Treasure II - The Fallen Empire");

/** Page -> step id -> whether that branch is this player's. */
const ANSWERS = {
  "Sister Aseret": { "6ZcCYZ": not(nightmare), "42wI2h": nightmare },
  "Worker (The Windbreaker)": { d55xX5: not(hueycoatl), Mwo8zh: hueycoatl },
  "Diana (Auburn Valley)": { zf0DlA: finishedRumour, jd6DMu: not(finishedRumour) },
  "Border Guard (Varlamore)": {
    "245jPs": not(visitedVarlamore), xMRdGU: visitedVarlamore,
    fTkdGJ: (player) => done(player, "Children of the Sun") && !visitedVarlamore(player),
  },
  "Vampyre Juvenile": {
    QGqg7S: not(inVyreDisguise), qXvaxt: inVyreDisguise, _Tzanf: not(inVyreDisguise), huXtuX: inVyreDisguise,
  },
  "Vampyre Juvinate": {
    HsElrW: (player) => !inVyreDisguise(player) && !done(player, "The Blood Moon Rises"),
    "123hRs": (player) => inVyreDisguise(player) || done(player, "The Blood Moon Rises"),
  },
  "Black Knight Captain": { i6xqoG: not(inGuardUniform), teiUWj: inGuardUniform },
  "H.A.M. Guard": { opzNXi: wearsHam },
  "Jatziri, Teoki of Ralos": {
    OSmmoY: (player) => done(player, "Twilight's Promise") && !done(player, "The Heart of Darkness"),
  },
  "Sir Tiffy Cashien": { eaq96Y: not(fallenEmpire), smFJY0: fallenEmpire },
  // His news after The Giant Dwarf comes before the two later ones on the page, so it has to give way to them.
  "Supreme Commander": {
    K0A5C1: (player) => done(player, "The Giant Dwarf") && !done(player, "Forgettable Tale..."),
    DUlAR3: (player) => done(player, "Forgettable Tale...") && !done(player, "Between a Rock..."),
    GX_LNR: (player) => done(player, "Forgettable Tale...") && done(player, "Between a Rock..."),
  },
  // The Canyon's page has no line for a player with no kills: they are told the count, which is 0.
  "Soldier (Lizardman Canyon)": { o3nP7L: (player) => shamans(player) === 0, FVR4CN: (player) => shamans(player) > 0 },
  "Soldier (Lizardman Caves)": { "6qm7TL": (player) => lizardmen(player) === 0, gj4Iai: (player) => lizardmen(player) > 0 },
};

function answer({ player, playing, stepId }) {
  const steps = player && Object.hasOwn(ANSWERS, playing?.page ?? "") ? ANSWERS[playing.page] : null;
  return steps && Object.hasOwn(steps, stepId ?? "") ? steps[stepId](player) : null;
}

/** The soldiers' blanks: every lizardman killed, then how many of them were shamans. */
function fillKills(event) {
  if (!event.player || !SOLDIERS.has(event.playing?.page) || typeof event.text !== "string") return;
  const counts = [lizardmen(event.player), shamans(event.player)];
  event.text = event.text.replace(/\[(?:X|number)\]/g, (blank) => counts.shift()?.toLocaleString("en-US") ?? blank);
}

function countLizardman({ npc, killer }) {
  const name = npc?.getDefinition?.()?.getName?.() ?? "";
  if (!LIZARDMAN.test(name) || !killer?.isPlayer?.()) return;
  killer.setAttribute(LIZARDMEN_ATTRIBUTE, lizardmen(killer) + 1);
  if (/shaman/i.test(name)) killer.setAttribute(SHAMANS_ATTRIBUTE, shamans(killer) + 1);
}

module.exports = {
  name: "PlayerRecordConditions",
  description: "NPCs speak to what the player has done and wears: bosses defeated, lizardmen killed, rumours finished, Varlamore visited, vyre and H.A.M. disguises.",
  register(pluginApi) {
    api = pluginApi;
    api.persistAttribute(LIZARDMEN_ATTRIBUTE, 0);
    api.persistAttribute(SHAMANS_ATTRIBUTE, 0);
    api.onNpcDialogueCondition(answer);
    api.onCustomEvent("npc-dialogue:line", fillKills);
    api.onNpcDeath(countLizardman);
  },
};
