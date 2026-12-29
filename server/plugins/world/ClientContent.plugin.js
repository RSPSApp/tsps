"use strict";

// What installed plugins add to the client, as data: a skill in the skills tab, a quest in the quest list, an orb, a creature to fly on
// (docs/custom-content.md, "Client content"). The client has the code for each kind (client/content/); a plugin only sends rows.
//
// "client-content:collect" { rows }: once, when every plugin has its cache ids. A listener pushes rows { kind, ... }.

const { listedQuests } = require("../quests/QuestList.QuestRuntime");

const DATASET = "pluginContent";
/** The fields that a row of each kind must have. */
const KINDS = {
  skill: ["clientId", "name", "icon"],
  combatSkill: ["clientId"],
  quest: ["rowId", "id", "name", "endState", "varp"],
  orb: ["name", "skill", "ball", "empty", "icon", "press", "target", "options"],
  sideTab: ["groups", "icon"],
  itemMark: ["pattern"],
  flyer: ["config", "mounts", "poses"],
  commandView: ["group", "state", "buttons", "icons", "images", "hints", "list", "says", "item"],
};
let rows = [];

function check(row) {
  const needed = KINDS[row?.kind];
  if (!needed) return `unknown kind ${JSON.stringify(row?.kind)}, expected one of ${Object.keys(KINDS).join(", ")}`;
  const missing = needed.filter((field) => row[field] === undefined);
  return missing.length ? `a row of the kind ${row.kind} needs ${missing.join(", ")}` : null;
}

/** The skills and quests of plugins, from where they are registered: nobody has to say them twice. */
function ownRows({ Skill, CacheDefinitions }) {
  const skills = [...Skill.registered()].filter(([, { icon }]) => icon).flatMap(([skill, { name, icon, guide }]) => {
    // A plugin whose cache files were refused has no numbers; the others go on.
    try { return [{ kind: "skill", clientId: skill.getClientId(), name, icon: icon(), guide }]; }
    catch (error) { console.error(`[client-content] skill ${name} left out: ${error.message}`); return []; }
  });
  // With one of these the client takes its own combat level from the server, also when the skill has no icon.
  const combat = [...Skill.registered()].filter(([, definition]) => definition.combat).map(([skill]) => ({ kind: "combatSkill", clientId: skill.getClientId() }));
  return [...skills, ...combat, ...listedQuests(CacheDefinitions).map(({ key, ...quest }) => ({ kind: "quest", ...quest }))];
}

function collect(api) {
  const request = { rows: ownRows(api.core) };
  api.emitCustomEvent("client-content:collect", request);
  rows = request.rows.filter((row) => {
    let problem = check(row);
    // The encoder throws when a packet is too long.
    if (!problem) try { api.core.encodeContentData("server", [{ key: DATASET, rows: [row] }]); } catch (error) { problem = error.message; }
    if (problem) console.error(`[client-content] row left out: ${problem}`);
    return !problem;
  });
}

function send({ player }) {
  if (!rows.length) return;
  const sender = player.getPacketSender();
  sender.sendContentData("server", [{ key: DATASET, rows: [{ kind: "reset" }] }]);
  for (const row of rows) sender.sendContentData("server", [{ key: DATASET, rows: [row] }]);
}

module.exports = {
  name: "ClientContent",
  description: "Sends the client what installed plugins add to it: skills, quests, orbs and more.",
  register(api) {
    api.onServerStartup(collect.bind(null, api));
    api.onPlayerLogin(send);
  },
  _test: { check, KINDS },
};
