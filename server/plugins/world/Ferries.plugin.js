/**
 * NPC ferries (Wiki: Transportation#Boats) with no other home: the Monks of Entrana, the Void
 * Knight squires, Veos's ship to Great Kourend (Veos, Cabin Boy Herbert, Captain Magoro), the
 * Rellekka boats (Jarvald, the Sailor, Lokar Searunner, Mord and Maria Gunnars, Torfinn), Captain
 * Bentley's galleon, the Fossil Island barge's Quick-Travel, Jeb's rowing boat and Achilka's River
 * Varla riverboat (Kastori, Tal Teklan, Gloomthorn Trail; rsprox 1098, 1104, 1149, Leagues), the Aranei
 * scouts who guide the player across Vampyrium (docs/aranei-scouts.md), and the
 * rowboats a loc starts: the Sailing islands' built amenity rowboats, the Custodia lake rowboat and the
 * Great Conch's three (not captured; see ferries.json). Each route's
 * travel style, timings, landing and lines are in plugins/world/data/ferries.json, as rsprox
 * recordings play them; ./ferries/ holds the units:
 *
 * - Voyages.Ferries.js: the five travel styles and landing on logout or shutdown;
 * - Routes.Ferries.js: what starts each route, the Entrana search and `ferries:travel`;
 * - Andras.Ferries.js: Andras's Port Phasmatys - Slepe boat, its fare and permanent access;
 * - Kathy.Ferries.js: Kathy Corkat's boat between the Tree Gnome Stronghold and the Piscatoris
 *   Fishing Colony, its fare until Swan Song's start and her Ring of Charos(a) option;
 * - Sandicrahb.Ferries.js: Sandicrahb's boat to Crabclaw Isle and its fare by Kourend & Kebos Diary tier;
 * - Morytania.Ferries.js: the boats between Burgh de Rott, Meiyerditch, the Icyene Graveyard and
 *   Slepe after Sins of the Father;
 * - Limbo.Ferries.js: Junior Jim on Limbo, who takes the player to The Pandemonium.
 *
 * Quest plugins keep their own crossings and hand ordinary ones over with `ferries:travel`.
 * At Port Sarim, Veos (1063) is in npc-spawns.json; Cabin Boy Herbert (11126, shown from
 * A Kingdom Divided's stage 12) has no spawn on this branch, added by fix/herbert-sarim-spawn.
 */
const Common = require("./ferries/Common.Ferries");
const Voyages = require("./ferries/Voyages.Ferries");
const Talks = require("./ferries/Talks.Ferries");
const Routes = require("./ferries/Routes.Ferries");
const Andras = require("./ferries/Andras.Ferries");
const Kathy = require("./ferries/Kathy.Ferries");
const Sandicrahb = require("./ferries/Sandicrahb.Ferries");
const Morytania = require("./ferries/Morytania.Ferries");
const Limbo = require("./ferries/Limbo.Ferries");

module.exports = {
  name: "Ferries",
  description: "NPC ferries without another home: Entrana monks, Void Knight squires, Veos, Rellekka boats, Captain Bentley, Jeb, Achilka's riverboat, Andras's Slepe boat, Kathy Corkat's Piscatoris boat, Sandicrahb's Crabclaw Isle boat, the Morytania boats after Sins of the Father and others.",
  members: true,
  _test: { Common, Voyages, Routes, Andras, Kathy, Sandicrahb, Morytania, Limbo },
  register(api) {
    Common.init(api);
    api.onPlayerLogout(Voyages.landNow);
    api.onServerShutdown(Voyages.landEveryone);
    api.onCustomEvent("player:death-began", Voyages.abandonNow);
    Routes.attach(api);
    Talks.attach(api);
    Andras.attach(api);
    Kathy.attach(api);
    Sandicrahb.attach(api);
    Morytania.attach(api);
    Limbo.attach(api);
  },
};
