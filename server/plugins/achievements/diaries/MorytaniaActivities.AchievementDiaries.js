/**
 * The Morytania diary tasks whose base gameplay was implemented alongside this file: Snelm
 * crafting, Trouble Brewing, the Swamp Boaty at the Hollows, Guthix balance mixing and barehand
 * shark fishing. Each handler awards `diary:task` only after the real action has succeeded and
 * the Wiki's place (and, for barehand shark, the method) matches. Catalogue keys are in
 * data/achievement-diaries.json.
 */
const DIARY = "morytania";
const TASKS = {
  snelm: "craft-any-snelm-from-scratch-in-morytania",
  troubleBrewing: "complete-a-game-of-trouble-brewing",
  swampBoaty: "board-the-swampy-boat-at-the-hollows",
  guthixBalance: "mix-a-guthix-balance-potion-while-in-morytania",
  barehandShark: "catch-a-shark-in-burgh-de-rott-with-your-bare-ha",
};

/**
 * Morytania's mainland, Mos Le'Harmless, Harmony and Braindeath islands. The mainland's west edge is the River
 * Salve (Wiki: "marking the border between Misthalin and Morytania"), taken from the cache's collision map: each
 * band starts in the water or at the east bank, so Paterdomus, the Digsite, the Mage Training Arena, the Emir's
 * Arena and the Citharede Abbey on the west side are outside it.
 */
const MORYTANIA = [
  { minX: 3403, maxX: 3760, minY: 3520, maxY: 3620, z: 0 }, // the Slayer Tower's west wall
  { minX: 3409, maxX: 3760, minY: 3505, maxY: 3519, z: 0 },
  { minX: 3412, maxX: 3760, minY: 3500, maxY: 3504, z: 0 },
  { minX: 3420, maxX: 3760, minY: 3484, maxY: 3499, z: 0 }, // Paterdomus ends at 3418
  { minX: 3424, maxX: 3760, minY: 3469, maxY: 3483, z: 0 },
  { minX: 3415, maxX: 3760, minY: 3456, maxY: 3468, z: 0 },
  { minX: 3401, maxX: 3760, minY: 3262, maxY: 3455, z: 0 }, // Mort Myre; the Digsite's bank ends at 3399
  { minX: 3420, maxX: 3760, minY: 3205, maxY: 3261, z: 0 }, // the Abandoned Mine
  { minX: 3456, maxX: 3760, minY: 3150, maxY: 3204, z: 0 }, // Burgh de Rott
  { minX: 3650, maxX: 3839, minY: 2930, maxY: 3080, z: 0 },
  { minX: 3780, maxX: 3840, minY: 2820, maxY: 2910, z: 0 },
  { minX: 2100, maxX: 2250, minY: 5050, maxY: 5150, z: 0 },
];
/** Burgh de Rott's shores, with every tile its spots move between (fishing-spot-sites.json, 4476/4477). */
const BURGH_DE_ROTT = { minX: 3460, maxX: 3575, minY: 3150, maxY: 3225, z: 0 };
const GUTHIX_BALANCE = new Set([7660, 7662, 7664, 7666]); // finished 4/3/2/1-dose

let api = null;

const emit = (player, task) => api.emitCustomEvent("diary:task", { player, diary: DIARY, task });

function inBox(location, box) {
  if (!location) return false;
  const z = location.getZ?.() ?? location.z;
  if (box.z !== undefined && z !== box.z) return false;
  const x = location.getX?.() ?? location.x;
  const y = location.getY?.() ?? location.y;
  return x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY;
}

const inMorytania = (location) => MORYTANIA.some((box) => inBox(location, box));
/** Same boxes on any floor (Wiki: the Guthix balance task counts anywhere in Morytania). */
const inMorytaniaAnyFloor = (location) => MORYTANIA.some(({ z, ...box }) => inBox(location, box));

function snelm({ player, skill, kind }) {
  if (skill !== api.core.Skill.CRAFTING || kind !== "snelms") return;
  const location = player.getLocation();
  // Mort Myre counts too: rsprox 237/1134 (tick 15719, 2026) completed the task at 3458,3426, inside the swamp. The
  // Wiki's Morytania Diary still says "Must be done outside of Mort Myre Swamp"; the recording is newer.
  if (inMorytania(location)) emit(player, TASKS.snelm);
}

function troubleBrewing({ player }) {
  if (player) emit(player, TASKS.troubleBrewing);
}

function swampBoaty({ player, from }) {
  if (from === "hollows") emit(player, TASKS.swampBoaty);
}

function guthixBalance({ player, itemId }) {
  if (!GUTHIX_BALANCE.has(itemId)) return;
  if (inMorytaniaAnyFloor(player.getLocation())) emit(player, TASKS.guthixBalance);
}

function barehandShark({ player, skill, itemId, barehand }) {
  if (skill !== api.core.Skill.FISHING || itemId !== api.core.ItemIdentifiers.RAW_SHARK) return;
  if (barehand !== true || !inBox(player.getLocation(), BURGH_DE_ROTT)) return;
  emit(player, TASKS.barehandShark);
}

module.exports = {
  register(pluginApi) {
    api = pluginApi;
    api.onCustomEvent("skills:produced", snelm);
    api.onCustomEvent("trouble-brewing:completed", troubleBrewing);
    api.onCustomEvent("transport:swamp-boaty", swampBoaty);
    api.onCustomEvent("herblore:made", guthixBalance);
    api.onCustomEvent("fishing:success", barehandShark);
  },
  _test: { TASKS, inMorytania, inBox, MORYTANIA, BURGH_DE_ROTT, GUTHIX_BALANCE, snelm, troubleBrewing, swampBoaty, guthixBalance, barehandShark },
};
