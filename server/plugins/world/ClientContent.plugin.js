"use strict";

// What installed plugins add to the client, as data: a skill in the skills tab, a quest in the quest list, an orb
// (docs/custom-content.md, "Client content"). The client has the code for each kind (client/content/); a plugin only sends rows.
//
// "client-content:collect" { rows }: once, when every plugin has its cache ids. A listener pushes rows { kind, ... }.

const { listedQuests } = require("../quests/QuestList.QuestRuntime");

const DATASET = "pluginContent";
const { check } = require("./ClientContentRows");
let rows = [];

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
  const orbs = new Set();
  rows = request.rows.filter((row) => {
    let problem = check(row);
    // The encoder throws when a packet is too long.
    if (!problem) try { api.core.encodeContentData("server", [{ key: DATASET, rows: [row] }]); } catch (error) { problem = error.message; }
    if (!problem && row.kind === "orb") {
      if (orbs.has(row.name)) problem = `duplicate orb ${row.name}`;
      else orbs.add(row.name);
    }
    if (problem) console.error(`[client-content] row left out: ${problem}`);
    return !problem;
  });
}

function send(interfaces, { player }) {
  const hash = interfaces?.preloadHash();
  if (!rows.length && !hash) return;
  const sender = player.getPacketSender();
  if (hash) sender.sendContentData("server", [{ key: "interfacePack", rows: [hash] }]);
  if (!rows.length) return;
  sender.sendContentData("server", [{ key: DATASET, rows: [{ kind: "reset" }] }]);
  for (const row of rows) sender.sendContentData("server", [{ key: DATASET, rows: [row] }]);
}

module.exports = {
  name: "ClientContent",
  description: "Sends the client what installed plugins add to it: skills, quests, orbs and more.",
  register(api) {
    api.onServerStartup(collect.bind(null, api));
    const sendContent = send.bind(null, api.core.CustomInterfaceRegistry);
    api.onPlayerLogin(sendContent);
    api.onCustomEvent("client:content", sendContent);
  },
};
