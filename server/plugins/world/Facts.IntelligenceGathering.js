"use strict";

/** What a player knows of Intelligence Gathering (the board, its reports and where each leads, who pays), for sdk.data.server.bossFight("Intelligence Gathering"). */

const MEETINGS = require("./data/gang-meetings.json");

const bossFight = {
  npc: "Intelligence Gathering",
  board: { at: [1505, 3634, 0], object: "Information", option: "Check" },
  bank: [1484, 3644, 0],
  meetings: MEETINGS.map(({ message, x, y, z }) => ({ report: message, at: [x, y, z] })),
  gang: { boss: "Gang boss", member: "Gangster" },
  lastsMinutes: 5,
  document: "Intelligence",
  pays: { npc: "Captain Ginea", at: [1504, 3633, 0], option: "Talk-to", with: "Training manual" },
};

module.exports = { bossFight };
