// Imports the transport tables of the Shortest Path RuneLite plugin
// (https://github.com/Skretzo/shortest-path, BSD 2-Clause) into
// plugins/agent/data/transports.json, for the agent MCP's travel_to tool: how a player gets
// from one tile to another in live OSRS (doors, stairs, shortcuts, boats ...), with the click
// that does it and what it needs. It is a description of live OSRS kept apart from tsps's own
// data, so a route that works live but not here shows up as a failed leg.
//
//   git clone https://github.com/Skretzo/shortest-path ../shortest-path
//   yarn import:shortest-path --repo ../shortest-path
//
// Use --ref <full commit SHA> to read immutable Git blobs without moving the source checkout.
// The output records the source commit, licence and validated project correction input.
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");

const SERVER = path.resolve(__dirname, "..");
const OUT_FILE = path.join(SERVER, "plugins", "agent", "data", "transports.json");
const REPO_URL = "https://github.com/Skretzo/shortest-path";
const CORRECTIONS = path.join(__dirname, "shortest-path-corrections.json");

// Fixed tile-to-tile routes only. Teleports (spells, items, minigame and house portals) start
// anywhere and are the agent's own choice to cast; seasonal ones are not on the main game.
// Destination networks (fairy rings, spirit trees, gliders, balloons, mushtrees, quetzals,
// obelisks) list no destination per row: the player picks it on an interface.
const FILES = [
  "transports.tsv",
  "agility_shortcuts.tsv",
  "boats.tsv",
  "canoes.tsv",
  "charter_ships.tsv",
  "magic_carpets.tsv",
  "minecarts.tsv",
  "ships.tsv",
  "teleportation_boxes.tsv",
  "teleportation_levers.tsv",
  "teleportation_portals.tsv",
];

// Column name in the TSV header -> field in the output row. Rows are arrays in COLUMNS order,
// grouped by table, with null for an empty cell and trailing empty cells left off.
const FIELDS = {
  Skills: "skills",
  Items: "items",
  Quests: "quests",
  Varbits: "varbits",
  VarPlayers: "varps",
  Duration: "ticks",
  "Display info": "info",
};
const COLUMNS = ["from", "to", "menu", "id", ...Object.values(FIELDS)];
/**
 * The one tile the source keeps for every player's own house, with a jewellery box, a mounted glory and a wall of teleports in it. A
 * house holds what its owner built, behind a portal, on no fixed tile: routed "through" it, a walk ended in the player's bare house.
 */
const PLAYER_HOUSE = "[1858,7051,0]";
const throughHouse = (from, to) => [from, to].some((end) => JSON.stringify(end) === PLAYER_HOUSE);
const VARBIT_NEEDS = /^\d+[=&<>]\d+(;\d+[=&<>]\d+)*$/;
const SKILL = "(Attack|Strength|Defence|Ranged|Prayer|Magic|Runecraft|Hitpoints|Crafting|Mining|Smithing|Fishing|Cooking|Firemaking|Woodcutting|Agility|Herblore|Thieving|Fletching|Slayer|Farming|Construction|Hunter|Sailing)";
const SKILL_NEEDS = new RegExp(`^[1-9]\\d? ${SKILL}(;[1-9]\\d? ${SKILL})*$`);

// Teleports that start anywhere and are cast, not clicked on the map: the standard, Ancient, Lunar and Arceuus spells and the home
// teleports. Each row is a destination with what the cast needs (runes, level, quests, the spellbook's varbit) and the highest
// Wilderness level it works from. Items, minigame and house teleports, and the destination networks, are not imported yet.
const TELEPORT_FILES = { spells: "teleportation_spells.tsv", home: "teleportation_spells_home.tsv" };
const TELEPORT_FIELDS = { ...FIELDS, "Wilderness level": "wilderness" };
const TELEPORT_COLUMNS = ["to", ...Object.values(TELEPORT_FIELDS)];

// The row's name is the spell the bot casts (`write.spellOnTarget(name)`, which resolves it by its cache name). Two kinds of row
// have no such cast, and are skipped: a spell's other option ("Varrock Teleport: Grand Exchange", "Teleport to House (Outside)"),
// chosen on the spellbook's right-click menu, which the SDK does not send; and a name cast from more than one spellbook ("Ape Atoll
// Teleport", standard and Arceuus), whose cache name resolves to one of them only, so the other book's row would click a spell
// that is not on its book. Of a shared name only the standard book's row (varbit 4070=0) is kept.
const SPELL_OPTION = /: |\(.+\)$/;
// Respawn Teleport is one spell, landing at the player's respawn point. The source has a row for each point ("Respawn Teleport: Falador")
// and leaves the choice to a setting; these are the varbits its rows asked for before that (65314c02). Prifddinas had none of its own.
const RESPAWN = /^(Respawn Teleport): (.+)$/;
const RESPAWN_VARBITS = new Map([
  ["Lumbridge", "668=0;3910=0;621=0;10528=0;12310=0;9805=0"], ["Falador", "668=1"], ["Camelot", "3910=1"], ["Edgeville", "621=1"],
  ["Ferox Enclave", "10528=1"], ["Kourend Castle", "12310=1"], ["Civitas illa Fortis", "9805=1"],
]);
const spellbook = (varbits) => Number(/(?:^|;)4070=(\d+)/.exec(varbits ?? "")?.[1] ?? 0);

function readTeleports(text, type, skipped) {
  const lines = text.split(/\r?\n/);
  const header = lines.find((line) => line.startsWith("# Destination"));
  if (!header) throw new Error(`${type} has no "# Destination" header`);
  const columns = header.slice(2).split("\t");
  const cellsOf = (line) => { const cells = line.split("\t"); return (name) => (cells[columns.indexOf(name)] ?? "").trim(); };
  const books = new Map(); // spell name -> spellbooks it is cast from
  for (const line of lines) {
    if (!line.trim() || line.startsWith("#")) continue;
    const value = cellsOf(line), name = value("Display info");
    if (name) books.set(name, (books.get(name) ?? new Set()).add(spellbook(value("Varbits"))));
  }
  const rows = [];
  for (const line of lines) {
    if (!line.trim() || line.startsWith("#")) continue;
    const value = cellsOf(line);
    const to = tile(value("Destination"));
    if (!to || !value("Display info")) {
      skipped.push(`${type}: ${line}`);
      continue;
    }
    const [, spell, point] = RESPAWN.exec(value("Display info")) ?? [];
    const name = RESPAWN_VARBITS.has(point) ? spell : value("Display info");
    if (SPELL_OPTION.test(name)) {
      skipped.push(`${type} (a spell option the SDK does not cast): ${line}`);
      continue;
    }
    if ((books.get(name)?.size ?? 1) > 1 && spellbook(value("Varbits")) !== 0) {
      skipped.push(`${type} (the name is cast from another spellbook too): ${line}`);
      continue;
    }
    const row = [to];
    for (const [column, field] of Object.entries(TELEPORT_FIELDS)) {
      const text = field === "info" ? name : field === "varbits" && name === spell ? `${value(column)};${RESPAWN_VARBITS.get(point)}` : value(column);
      row.push(!text ? null : field === "ticks" || field === "wilderness" ? Number(text) : text);
    }
    while (row.length && row.at(-1) === null) row.pop();
    rows.push(row);
  }
  return rows;
}

function argValue(flag) {
  const index = process.argv.indexOf(flag);
  if (index >= 0 && (!process.argv[index + 1] || process.argv[index + 1].startsWith("--"))) {
    throw new Error(`${flag} needs a value`);
  }
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function tile(text) {
  const parts = String(text ?? "").trim().split(/\s+/).map(Number);
  return parts.length === 3 && parts.every(Number.isInteger) ? parts : null;
}

/**
 * "Climb-up Staircase 16671" -> { menu: "Climb-up Staircase", id: 16671 }; a row without the id
 * keeps id null and is found by name. The option/target split is resolved at runtime.
 */
function click(text) {
  const trimmed = String(text ?? "").trim();
  if (!trimmed) return null;
  const match = /^(.*\S)\s+(-?\d+)$/.exec(trimmed);
  return match ? { menu: match[1], id: Number(match[2]) } : { menu: trimmed, id: null };
}

function readTable(text, type, skipped) {
  const lines = text.split(/\r?\n/);
  const header = lines.find((line) => line.startsWith("# Origin"));
  if (!header) throw new Error(`${type} has no "# Origin" header`);
  const columns = header.slice(2).split("\t");
  const rows = [];
  for (const line of lines) {
    if (!line.trim() || line.startsWith("#")) continue;
    const cells = line.split("\t");
    const value = (name) => (cells[columns.indexOf(name)] ?? "").trim();
    const from = tile(value("Origin"));
    const to = tile(value("Destination"));
    const action = click(value("menuOption menuTarget objectID"));
    if (!from || !to || !action) {
      skipped.push(`${type}: ${line}`);
      continue;
    }
    if (throughHouse(from, to)) {
      skipped.push(`${type} (a player's own house): ${line}`);
      continue;
    }
    const row = [from, to, action.menu, action.id];
    // A charter ship's port is picked by name on its map: the key the source puts before it ("1: Brimhaven") is dropped.
    const named = (text) => (type === "charter_ships" ? text.replace(/^[0-9A-Z]: /, "") : text);
    for (const [column, field] of Object.entries(FIELDS)) {
      const text = value(column);
      row.push(!text ? null : field === "ticks" ? Number(text) : field === "info" ? named(text) : text);
    }
    while (row[row.length - 1] === null) row.pop();
    rows.push(row);
  }
  return rows;
}

/** AXE -> [1351, 1349, ...]: the item groups the Items column names. */
function readItemGroups(text) {
  const groups = {};
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.startsWith("#")) continue;
    const [name, ids] = line.split("\t");
    groups[name.trim()] = ids.split(",").map(Number).filter(Number.isInteger);
  }
  return groups;
}

function format(data) {
  const { transports, teleportColumns, teleports, ...head } = data;
  const top = JSON.stringify(head, null, 2).replace(/\n}$/, "");
  const tables = (groups) => Object.entries(groups).map(([type, rows]) =>
    `    ${JSON.stringify(type)}: [\n${rows.map((row) => `      ${JSON.stringify(row)}`).join(",\n")}\n    ]`).join(",\n");
  const tail = teleports ? `,\n  "teleportColumns": ${JSON.stringify(teleportColumns)},\n  "teleports": {\n${tables(teleports)}\n  }` : "";
  return `${top},\n  "transports": {\n${tables(transports)}\n  }${tail}\n}\n`;
}

function exactKeys(value, keys) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && JSON.stringify(Object.keys(value).sort()) === JSON.stringify([...keys].sort());
}

/**
 * A row whose loc has moved on the map: newFrom/newTo replace its origin and destination. The
 * moved row must not already exist, so a source that catches up shows up as a stale correction.
 */
function moveCorrection(transports, correction, seen, targets, validTile) {
  if (!exactKeys(correction, ["table", "from", "to", "menu", "id", "newFrom", "newTo"])
      || !FILES.includes(`${correction.table}.tsv`)
      || ![correction.from, correction.to, correction.newFrom, correction.newTo].every(validTile)
      || typeof correction.menu !== "string" || !correction.menu.trim()
      || !Number.isInteger(correction.id)
      || JSON.stringify([correction.newFrom, correction.newTo]) === JSON.stringify([correction.from, correction.to])) {
    throw new Error("Malformed transport correction");
  }
  const rows = transports[correction.table] || [];
  const key = (from, to) => JSON.stringify([from, to, correction.menu, correction.id]);
  const selection = JSON.stringify([correction.table, correction.from, correction.to, correction.menu, correction.id]);
  if (seen.has(selection)) throw new Error("Duplicate transport correction");
  seen.add(selection);
  const matching = (from, to) => rows.filter((row) => JSON.stringify(row.slice(0, 4)) === key(from, to));
  const matches = matching(correction.from, correction.to);
  if (matches.length !== 1) throw new Error(`Transport correction requires exactly one match; found ${matches.length}`);
  if (matching(correction.newFrom, correction.newTo).length) {
    throw new Error("Stale transport correction: the moved row already exists");
  }
  const target = `${correction.table}:${key(correction.newFrom, correction.newTo)}`;
  if (targets.has(target)) throw new Error("Duplicate transport correction");
  targets.add(target);
  return [[matches[0], COLUMNS.indexOf("from"), [...correction.newFrom]], [matches[0], COLUMNS.indexOf("to"), [...correction.newTo]]];
}

/** The option a row clicks, where the game's object has another than the source says (Shortest Path's "Swim-to Strong Tree" is a Grapple). */
function menuCorrection(transports, correction, seen, validTile) {
  const { table, from, to, menu, id, newMenu } = correction;
  if (!exactKeys(correction, ["table", "from", "to", "menu", "id", "newMenu"])
      || !FILES.includes(`${table}.tsv`) || !validTile(from) || !validTile(to)
      || ![menu, newMenu].every((value) => typeof value === "string" && value.trim()) || !Number.isInteger(id) || newMenu === menu) {
    throw new Error("Malformed transport correction");
  }
  const selection = JSON.stringify(["menu", table, from, to, menu, id]);
  if (seen.has(selection)) throw new Error("Duplicate transport correction");
  seen.add(selection);
  const matches = (transports[table] || []).filter((row) => JSON.stringify(row.slice(0, 4)) === JSON.stringify([from, to, menu, id]));
  if (matches.length !== 1) throw new Error(`Transport correction requires exactly one match; found ${matches.length}`);
  return [matches[0], COLUMNS.indexOf("menu"), newMenu];
}

/** An items need names only the source's item groups, numeric item ids or UNLOCK_ names; WORN_ before a group or an id asks for it worn. */
function checkItems(needs, itemGroups) {
  for (const option of needs.replace(/\s+/g, "").split(/[&|]/).filter(Boolean)) {
    const [name, quantity] = option.split("=");
    const item = name.replace(/^WORN_/, "");
    if (!/^\d+$/.test(quantity ?? "") || !(name.startsWith("UNLOCK_") || /^\d+$/.test(item) || Object.hasOwn(itemGroups, item))) {
      throw new Error(`Malformed transport correction: unknown item requirement ${option}`);
    }
  }
}

/**
 * A row the source leaves out: a trip that is asked for in a talk rather than by a travel option ("Talk-to Veos", before he has any),
 * or a door whose option its name hides. `added` names its columns. The source must not have the row, so one that catches up shows up as a stale correction.
 */
function addedRow(transports, correction, seen, validTile, itemGroups) {
  const { added } = correction;
  const names = added !== null && typeof added === "object" && !Array.isArray(added) ? Object.keys(added) : [];
  if (!exactKeys(correction, ["table", "from", "to", "menu", "id", "added"])
      || !FILES.includes(`${correction.table}.tsv`)
      || !validTile(correction.from) || !validTile(correction.to)
      || typeof correction.menu !== "string" || !correction.menu.trim()
      || !Number.isInteger(correction.id)
      || !Number.isInteger(added?.ticks) || added.ticks < 1
      || !names.every((name) => name === "ticks" || (["skills", "items", "quests", "varbits", "varps", "info"].includes(name) && typeof added[name] === "string" && added[name].trim()))
      || (added.skills !== undefined && !SKILL_NEEDS.test(added.skills))
      || [added.varbits, added.varps].some((need) => need !== undefined && !VARBIT_NEEDS.test(need))) {
    throw new Error("Malformed transport correction");
  }
  if (added.items && itemGroups) checkItems(added.items, itemGroups);
  const key = JSON.stringify([correction.from, correction.to, correction.menu, correction.id]);
  if (seen.has(`${correction.table}:${key}`)) throw new Error("Duplicate transport correction");
  seen.add(`${correction.table}:${key}`);
  if ((transports[correction.table] || []).some((row) => JSON.stringify(row.slice(0, 4)) === key)) {
    throw new Error("Stale transport correction: the added row already exists");
  }
  const row = COLUMNS.map((name) => added[name] ?? null);
  row.splice(0, 4, [...correction.from], [...correction.to], correction.menu, correction.id);
  while (row[row.length - 1] === null) row.pop();
  return row;
}

/**
 * One stage of a quest asked for on every row of a menu (the plants round the Kharazi Jungle): `rows` says how many the source has, so a
 * source that adds, drops or corrects one shows up as a stale correction.
 */
function varpCorrection(transports, correction, seen) {
  const { table, menu, rows, expectedVarps, varps } = correction;
  if (!exactKeys(correction, ["table", "menu", "rows", "expectedVarps", "varps"])
      || !FILES.includes(`${table}.tsv`) || typeof menu !== "string" || !menu.trim()
      || !Number.isInteger(rows) || rows < 1
      || ![expectedVarps, varps].every((need) => typeof need === "string" && VARBIT_NEEDS.test(need)) || varps === expectedVarps) {
    throw new Error("Malformed transport correction");
  }
  const selection = JSON.stringify([table, menu]);
  if (seen.has(selection)) throw new Error("Duplicate transport correction");
  seen.add(selection);
  const matches = (transports[table] || []).filter((row) => row[COLUMNS.indexOf("menu")] === menu);
  if (matches.length !== rows) throw new Error(`Transport correction requires exactly ${rows} rows; found ${matches.length}`);
  if (matches.some((row) => row[COLUMNS.indexOf("varps")] !== expectedVarps)) throw new Error("Stale transport correction: expected varps differs");
  for (const row of matches) {
    const rowSelection = JSON.stringify(["varps", table, row[0], row[1], row[2], row[3]]);
    if (seen.has(rowSelection)) throw new Error("Duplicate transport correction");
    seen.add(rowSelection);
  }
  return matches.map((row) => [row, COLUMNS.indexOf("varps"), varps]);
}

/**
 * A way that is none to travel by (being arrested by Shantay, which ends in a locked cell): `removed` says why. A way the
 * source states more than once, with other needs each time, goes whole: `rows` says how many.
 */
function removedRows(transports, correction, seen, validTile) {
  const { table, from, to, menu, id, removed } = correction;
  const several = Object.hasOwn(correction, "rows"), rows = several ? correction.rows : 1;
  if (!exactKeys(correction, ["table", "from", "to", "menu", "id", "removed", ...(several ? ["rows"] : [])])
      || (several && !(Number.isInteger(rows) && rows > 1))
      || !FILES.includes(`${table}.tsv`) || !validTile(from) || !validTile(to)
      || typeof menu !== "string" || !menu.trim() || !Number.isInteger(id)
      || typeof removed !== "string" || !removed.trim()) {
    throw new Error("Malformed transport correction");
  }
  const selection = JSON.stringify(["removed", table, from, to, menu, id]);
  if (seen.has(selection)) throw new Error("Duplicate transport correction");
  seen.add(selection);
  const matches = (transports[table] || []).filter((row) => JSON.stringify(row.slice(0, 4)) === JSON.stringify([from, to, menu, id]));
  if (matches.length !== rows) throw new Error(`Transport correction requires exactly ${several ? rows : "one"} match${several ? "es" : ""}; found ${matches.length}`);
  return matches;
}

/** A gate that opens partway through its quest: the source asks for the whole quest, the game for a stage of it (`stage`, a varbit). */
function stageCorrection(transports, correction, seen, validTile) {
  const { table, from, to, menu, id, expectedQuest, stage } = correction;
  if (!exactKeys(correction, ["table", "from", "to", "menu", "id", "expectedQuest", "stage"])
      || !FILES.includes(`${table}.tsv`) || !validTile(from) || !validTile(to)
      || typeof menu !== "string" || !menu.trim() || !Number.isInteger(id)
      || typeof expectedQuest !== "string" || !expectedQuest.trim()
      || typeof stage !== "string" || !VARBIT_NEEDS.test(stage)) {
    throw new Error("Malformed transport correction");
  }
  for (const field of ["quests", "varbits"]) {
    const selection = JSON.stringify([field, table, from, to, menu, id]);
    if (seen.has(selection)) throw new Error("Duplicate transport correction");
    seen.add(selection);
  }
  const matches = (transports[table] || []).filter((row) => JSON.stringify(row.slice(0, 4)) === JSON.stringify([from, to, menu, id]));
  if (matches.length !== 1) throw new Error(`Transport correction requires exactly one match; found ${matches.length}`);
  const quests = COLUMNS.indexOf("quests"), varbits = COLUMNS.indexOf("varbits");
  if (matches[0][quests] !== expectedQuest || (matches[0][varbits] ?? null) !== null) throw new Error("Stale transport correction: expected quest differs");
  return [[matches[0], quests, null], [matches[0], varbits, stage]];
}

// `itemGroups` (the source's item-variations, when given): an items correction may name only those groups, numeric item ids or
// UNLOCK_ names, so a misspelt group cannot leave a row nobody can cross.
function applyCorrections(transports, input, itemGroups = null) {
  if (!exactKeys(input, ["version", "corrections"]) || input.version !== 1
      || !Array.isArray(input.corrections) || !input.corrections.length) {
    throw new Error("Malformed transport correction input");
  }
  // A row takes one move, one menu change and one correction of each other field (ticks, quest, items, varbits or varps); a removal takes no other correction, and moves may not share a target.
  const seen = new Set();
  const moved = new Set();
  const targets = new Set();
  const updates = [];
  const added = [];
  const removed = [];
  const validTile = (value) => Array.isArray(value) && value.length === 3 && value.every(Number.isInteger);
  for (const correction of input.corrections) {
    if (correction === null || typeof correction !== "object" || Array.isArray(correction)) {
      throw new Error("Malformed transport correction");
    }
    if (Object.hasOwn(correction, "newFrom")) {
      updates.push(...moveCorrection(transports, correction, moved, targets, validTile));
      continue;
    }
    if (Object.hasOwn(correction, "newMenu")) {
      updates.push(menuCorrection(transports, correction, seen, validTile));
      continue;
    }
    if (Object.hasOwn(correction, "varps") && !Object.hasOwn(correction, "from")) {
      updates.push(...varpCorrection(transports, correction, seen));
      continue;
    }
    if (Object.hasOwn(correction, "stage")) {
      updates.push(...stageCorrection(transports, correction, seen, validTile));
      continue;
    }
    if (Object.hasOwn(correction, "removed")) {
      for (const row of removedRows(transports, correction, seen, validTile)) removed.push([correction.table, row]);
      continue;
    }
    if (Object.hasOwn(correction, "added")) {
      added.push([correction.table, addedRow(transports, correction, seen, validTile, itemGroups)]);
      continue;
    }
    // A duration (ticks), a quest, or the items a crossing takes: Shortest Path's "SHANTAY_PASS=1|COINS=5" lets 5 coins stand
    // for the pass (bought from Shantay on the way), but the gate itself takes only a pass.
    // Varbits and varps: a need the source leaves out, like having joined the order whose ladder it is, or the stage of a
    // quest from which the way is open. A way the source states more than once (paid before a quest, free after it) is
    // corrected on the one row with the expected varbits: `rows` says how many there are.
    const duration = Object.hasOwn(correction, "ticks");
    const items = Object.hasOwn(correction, "items");
    const varbits = Object.hasOwn(correction, "varbits");
    const varps = Object.hasOwn(correction, "varps");
    const several = varbits && Object.hasOwn(correction, "rows"), rows = several ? correction.rows : 1;
    const field = duration ? "ticks" : items ? "items" : varbits ? "varbits" : varps ? "varps" : "quests";
    const keys = duration ? ["expectedTicks", "ticks"] : items ? ["expectedItems", "items"]
      : varbits ? ["expectedVarbits", "varbits"] : varps ? ["expectedVarps", "varps"] : ["expectedQuest", "quest"];
    const [expected, replacement] = keys.map((key) => correction[key]);
    if (!exactKeys(correction, ["table", "from", "to", "menu", "id", ...keys, ...(several ? ["rows"] : [])])
        || (several && !(Number.isInteger(rows) && rows > 1))
        || !FILES.includes(`${correction.table}.tsv`)
        || !validTile(correction.from) || !validTile(correction.to)
        || typeof correction.menu !== "string" || !correction.menu.trim()
        || !Number.isInteger(correction.id)
        || (duration
          ? !Number.isInteger(expected) || expected < 1 || !Number.isInteger(replacement) || replacement < 1
          : !(expected === null || (typeof expected === "string" && expected.trim()))
            // A quest's requirement may be cleared (null): the source asks for all of Regicide where the Arandar gate opens at its stage.
            || !(field === "quests" && replacement === null) && (typeof replacement !== "string" || !replacement.trim())
            || ((varbits || varps) && !VARBIT_NEEDS.test(replacement)))
        || replacement === expected) {
      throw new Error("Malformed transport correction");
    }
    if (items && itemGroups) checkItems(replacement, itemGroups);
    // A row takes one correction of each field: the Arandar gate's quest is cleared by one and its stage set as a varp by another.
    const selection = JSON.stringify([field, correction.table, correction.from, correction.to, correction.menu, correction.id]);
    if (seen.has(selection)) throw new Error("Duplicate transport correction");
    seen.add(selection);
    const matches = (transports[correction.table] || []).filter((row) =>
      JSON.stringify(row.slice(0, 4)) === JSON.stringify([correction.from, correction.to, correction.menu, correction.id]));
    if (matches.length !== rows) throw new Error(`Transport correction requires exactly ${several ? `${rows} matches` : "one match"}; found ${matches.length}`);
    const wanted = matches.filter((row) => (row[COLUMNS.indexOf(field)] ?? null) === expected);
    if (wanted.length !== 1) throw new Error(`Stale transport correction: expected ${field} differs`);
    updates.push([wanted[0], COLUMNS.indexOf(field), replacement]);
  }
  const removedSet = new Set(removed.map(([, row]) => row));
  if (updates.some(([row]) => removedSet.has(row))) throw new Error("Duplicate transport correction");
  for (const [row, column, value] of updates) {
    while (row.length <= column) row.push(null);
    row[column] = value;
  }
  for (const [table, row] of removed) transports[table].splice(transports[table].indexOf(row), 1);
  for (const [table, row] of added) (transports[table] ??= []).push(row);
}

function generate(repo, ref) {
  if (ref !== undefined && !/^[a-f0-9]{40}$/.test(ref)) throw new Error("--ref must be a full immutable commit SHA");
  const commit = execFileSync("git", ["-C", repo, "rev-parse", "--verify", `${ref || "HEAD"}^{commit}`], { encoding: "utf8" }).trim();
  const read = (file) => execFileSync("git", ["-C", repo, "show", `${commit}:${file}`], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  const skipped = [];
  const transports = Object.fromEntries(FILES.map((name) => {
    const type = name.replace(/\.tsv$/, "");
    return [type, readTable(read(`src/main/resources/transports/${name}`), type, skipped)];
  }));
  const correctionText = fs.readFileSync(CORRECTIONS, "utf8").replace(/\r\n?/g, "\n");
  const itemGroups = readItemGroups(read("src/main/resources/item-variations.tsv"));
  applyCorrections(transports, JSON.parse(correctionText), itemGroups);
  const data = {
    $comment: "Generated by scripts/import-shortest-path.cjs from the Shortest Path RuneLite plugin; regenerate, don't edit.",
    source: { repo: REPO_URL, commit, corrections: {
      file: path.relative(SERVER, CORRECTIONS).split(path.sep).join("/"),
      sha256: createHash("sha256").update(correctionText).digest("hex"),
    } },
    license: read("LICENSE").trim(),
    itemGroups,
    columns: COLUMNS,
    transports,
    teleportColumns: TELEPORT_COLUMNS,
    teleports: Object.fromEntries(Object.entries(TELEPORT_FILES).map(([type, name]) =>
      [type, readTeleports(read(`src/main/resources/transports/${name}`), type, skipped)])),
  };
  return { data, skipped };
}

function main() {
  const repo = argValue("--repo");
  if (!repo) throw new Error("Usage: yarn import:shortest-path --repo <shortest-path checkout> [--ref <full commit SHA>]");
  const { data, skipped } = generate(repo, argValue("--ref"));
  const count = Object.values(data.transports).reduce((sum, rows) => sum + rows.length, 0);
  fs.writeFileSync(OUT_FILE, format(data));
  console.log(`${count} transports from ${data.source.commit.slice(0, 9)} -> ${path.relative(SERVER, OUT_FILE)}`);
  if (skipped.length) console.log(`skipped ${skipped.length} rows (no destination or click, a player's own house, or a cast the SDK cannot send):\n  ${skipped.join("\n  ")}`);
}

if (require.main === module) main();
module.exports = { applyCorrections, generate, format, readTable, readTeleports };
