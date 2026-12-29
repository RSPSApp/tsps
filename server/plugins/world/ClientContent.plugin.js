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
  quest: ["rowId", "name", "endState", "varp"],
  windows: ["groups"],
  orb: ["button", "name", "images", "npcs", "tab"],
  itemMark: ["pattern"],
  flyer: ["config", "mounts"],
  commandView: ["windows", "images"],
};
let rows = [];

function check(row) {
  const needed = KINDS[row?.kind];
  if (!needed) return `unknown kind ${JSON.stringify(row?.kind)}, expected one of ${Object.keys(KINDS).join(", ")}`;
  const missing = needed.filter((field) => row[field] === undefined);
  return missing.length ? `a row of the kind ${row.kind} needs ${missing.join(", ")}` : null;
}

/** The skills and quests of plugins, from where they are registered: nobody has to say them twice. */
function ownRows({ Skill }) {
  const skills = [...Skill.registered()].filter(([, { icon }]) => icon).map(([skill, { name, icon, guide, regenerates }]) =>
    ({ kind: "skill", clientId: skill.getClientId(), name, icon: icon(), guide, runsOut: regenerates === false }));
  return [...skills, ...listedQuests().map((quest) => ({ kind: "quest", ...quest }))];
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
