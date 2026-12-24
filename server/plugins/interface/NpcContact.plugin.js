/**
 * NPC Contact's contact list (lunar_contact_npc, interface 75) and what a contact does (docs/npc-contact.md).
 *
 * The spell (LunarSpells.ts) pays 7 ticks after the click and emits magic:npc-contact { player, option }; this opens the list
 * in the main modal as live does (rsprox 4045, rev 237: toplevel_mainmodal_open [-1, -1], then the modal). The client builds
 * the list itself from the cache's npc_contact table (cs2 1190/2094, its heads and greyed-out contacts from quest state,
 * 9733), and a contact's "Contact" op runs cs2 9732, which sends if_triggeroplocal on 75:4 with [contact_id, alt]
 * (alt is 1 only for Amy's contract op). Picking one sets lunar_contact_lastid to the contact_id, closes the list and
 * opens the contact's conversation at once (rsprox 4045 tick 716, 4056 tick 808). The spell's own right-click has the last
 * contact's name, and "Last-tier contract" after Amy (cs2 2615): those skip the list.
 *
 * A contact the cache shows locked (cs2 9733's conditions, LOCKED below) is refused here too: the greyed-out row still
 * has its Contact op, so the trigger alone proves nothing.
 *
 * magic:npc-contact-selected { player, name, contactId, npcId, alt, near, handled } lets content answer a contact first
 * (While Guthix Sleeps' recruitment, Honest Jimmy's games): name is the table's, npcId the head that speaks, near whether
 * the contact is in the player's view. Otherwise the contact's NPC talks through npc-dialogue:start, from
 * data/npc-contact.json.
 */
const fs = require("fs");
const path = require("path");
const { triggerInts } = require("./widgetGroup");
const Random = require("./npccontact/Random.NpcContact");
const Cyrisus = require("./npccontact/Cyrisus.NpcContact");
const { CONTACTS } = require("./npccontact/Contacts.NpcContact");

const INTERFACE = 75;
/** lunar_contact_npc:scrolllayer, the component cs2 9732 triggers. */
const CONTACT_LIST = (INTERFACE << 16) | 4;
const SCRIPT_MAINMODAL_OPEN = 2524;
const LAST_CONTACT_VARBIT = 5006; // lunar_contact_lastid
/** The contact last picked, kept over a logout (ours: no capture of the varbit at a login after a cast). */
const LAST_CONTACT_ATTRIBUTE = "npc-contact:last";
const TABLE = "npc_contact";
/** The spell's ops that skip the list (cs2 2615): the last contact again, and Amy's last tier. */
const AGAIN_OPTION = 2;
const LAST_TIER_OPTION = 3;
const LAST_TIER_ALT = 1;
const WGS_CYRISUS_LOST = 660;
const CYRISUS_LOST = "You take a moment of silence in honour of your fallen friend, Cyrisus.";

/**
 * cs2 9733, contact_id -> when the contact is locked (its greyed-out head, npc_contact column 7, with no alternate name).
 * Its other conditions pick an alternate NPC, not a lock (REPLACED). Lanthus, Vannaka and Chaeldar are never locked.
 */
const LOCKED = {
  1: (p) => base(p, "COOKING") < 40, // Honest Jimmy
  2: (p) => varbit(p, "handsand_quest") < 160, // Bert the Sandman
  4: (p) => varp(p, 359) < 100, // Advisor Ghrim
  5: (p) => varp(p, 492) < 4, // Dark Mage
  22: (p) => varbit(p, "porcine") < 40, // Spria
  18: (p) => varbit(p, "wilderness_master_warning") === 0, // Krystilia
  20: (p) => varbit(p, "konar_spoken") === 0, // Konar
  23: (p) => varbit(p, "mortimer_introduction") === 0, // Mortimer
  12: (p) => base(p, "FISHING") < 15, // Murphy
  13: (p) => varbit(p, "dream_prog") < 16 || varbit(p, "wgs") > WGS_CYRISUS_LOST, // Cyrisus
  14: (p) => varbit(p, "zeah_playerhasvisited") === 0, // Smoggy
  15: (p) => varbit(p, "zeah_shayzien_metcrimefighter") === 0, // Ginea
  16: (p) => varbit(p, "trail_watson_spoken") === 0, // Watson
  19: (p) => varp(p, 77) !== 2 && varp(p, 76) < 6, // Barbarian Guard
  21: (p) => varbit(p, "con_contract_discussed") === 0, // Amy
  17: (p) => varbit(p, "dream_prog") < 28, // Random
};

/** cs2 9733 and the spell's op 2 (cs2 2615), contact_id -> when someone else has the contact's job: data's `alternate`. */
const REPLACED = {
  6: (p) => varbit(p, "wgs_hero_part_1_vis") !== 0, // Turael: Aya
  7: (p) => varbit(p, "wgs_hero_part_1_vis") === 1, // Mazchna: Achtryn
  10: (p) => varbit(p, "mm2_slayer_master") === 1, // Nieve: Steve
  11: (p) => varbit(p, "wgs_hero_part_1_vis") !== 0, // Duradel: Kuradal
};

let core = null;
let api = null;
/** contact_id -> { contactId, name, npcId, alternateId, near, others }. */
let contacts = null;

function npcIdOf(gameval) {
  const npcId = core.CacheDefinitions.getNpcId(gameval);
  if (npcId === null || npcId === undefined) throw new Error(`NPC Contact: no NPC ${gameval}`);
  return npcId;
}

function loadContacts() {
  const { CacheDefinitions } = core;
  const config = JSON.parse(fs.readFileSync(path.join(__dirname, "data", "npc-contact.json"), "utf8")).contacts;
  const table = CacheDefinitions.getDbTableId(TABLE);
  if (table === null) throw new Error(`NPC Contact: the cache has no ${TABLE} table`);
  const contactColumn = CacheDefinitions.getDbColumn(table, "contact_id");
  const nameColumn = CacheDefinitions.getDbColumn(table, "name");
  const loaded = new Map();
  for (const row of CacheDefinitions.getDbTableRows(table)) {
    const contactId = row.int(contactColumn, -1);
    const entry = config[String(contactId)] ?? {};
    loaded.set(contactId, {
      contactId, name: row.string(nameColumn), near: entry.near,
      npcId: entry.npc ? npcIdOf(entry.npc) : null,
      alternateId: entry.alternate ? npcIdOf(entry.alternate) : null,
      others: new Set((entry.others ?? []).map(npcIdOf)),
    });
  }
  return loaded;
}

function getContacts() {
  contacts ??= loadContacts();
  return contacts;
}

function base(player, skill) {
  return player.getSkillManager().getMaxLevel(core.Skill[skill]);
}

function varbit(player, name) {
  const id = core.CacheDefinitions.getVarbitId(name);
  if (id === null || id === undefined) throw new Error(`NPC Contact: no varbit ${name}`);
  return player.getPacketSender().getVarbit(id);
}

function varp(player, id) {
  return player.getPacketSender().getVarp(id);
}

/** Whether the cache shows this contact locked (greyed out) for the player. */
function locked(player, contactId) {
  return LOCKED[contactId]?.(player) === true;
}

/** Who answers for the contact now. */
function answering(player, contact) {
  return contact.alternateId !== null && REPLACED[contact.contactId](player) ? contact.alternateId : contact.npcId;
}

/** Whether the contact is in the player's view, as the player sees them (the Wiki's "within their vicinity"; how far is ours). */
function isNear(player, contact, npcId) {
  if (npcId === null) return false;
  const name = core.CacheDefinitions.getNpc(npcId).name;
  return player.getLocalNpcs().some((npc) => {
    const seen = npc.getContentId(player);
    return !contact.others.has(seen) && core.CacheDefinitions.getNpc(seen)?.name === name;
  });
}

function lastContact(player) {
  return getContacts().get(player.getPacketSender().getVarbit(LAST_CONTACT_VARBIT));
}

/** The spell has been cast: the list, or the contact its right-click names. */
function cast({ player, option }) {
  const last = lastContact(player);
  const lastTier = option === LAST_TIER_OPTION && last?.contactId === CONTACTS.AMY;
  // Ours: a last contact who has since become locked (Cyrisus after While Guthix Sleeps) opens the list.
  if (!last || !(option === AGAIN_OPTION || lastTier) || locked(player, last.contactId)) return open({ player });
  player.getPacketSender().sendInterfaceRemoval(); // whatever was opened since the click, as the list takes its place
  contactThem(player, last, lastTier ? LAST_TIER_ALT : 0);
}

function open({ player }) {
  const sender = player.getPacketSender();
  // `magic:npc-contact-opening` { player }: content sends what the list reads (Amy's last tier).
  api.emitCustomEvent("magic:npc-contact-opening", { player });
  sender.sendInterfaceScript(SCRIPT_MAINMODAL_OPEN, [-1, -1]);
  sender.sendInterface(INTERFACE);
}

/** The Slayer masters' rewards and shop row. Captured (823, 1142, 1150, 1698, 4056): a contacted master's menu lacks it. */
const REWARDS_ROW = "Have you any rewards for me, or anything to trade?";

/** A master's Talk-to steps as the spell plays them: every menu without the rewards and shop row. */
function withoutRewards(value) {
  if (Array.isArray(value)) return value.filter((entry) => entry?.text !== REWARDS_ROW).map(withoutRewards);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, withoutRewards(entry)]));
}

/** A Slayer master (the contacts with a `near` line) says that line from close by, or else talks as in person. */
function talk(player, contact, npcId, near) {
  if (contact.contactId === CONTACTS.CYRISUS) return Cyrisus.talk(api, player, npcId);
  if (!contact.near) return false;
  const request = { player, npc: null, npcId, whileTalking: true, handled: false };
  if (near) request.steps = [{ npc: contact.near }];
  else request.select = withoutRewards;
  api.emitCustomEvent("npc-dialogue:start", request);
  return request.handled === true;
}

function contactThem(player, contact, alt) {
  const { contactId, name } = contact;
  if (contactId === CONTACTS.RANDOM && Random.contactRandom(player)) return;
  const npcId = answering(player, contact);
  const near = isNear(player, contact, npcId);
  const selected = { player, name, contactId, npcId, alt, near, handled: false };
  api.emitCustomEvent("magic:npc-contact-selected", selected);
  if (selected.handled || talk(player, contact, npcId, near)) return;
  // Ours: a contact whose content isn't running (a plugin turned off), and Cyrisus while Dream Mentor has nothing for him.
  player.sendMessage(`You contact ${name}.`);
}

function choose(event) {
  if (!event.scriptTrigger || event.buttonId !== CONTACT_LIST) return;
  const { player } = event;
  if (player.getInterfaceId?.() !== INTERFACE) return;
  const [contactId, alt] = triggerInts(event.argsData);
  const contact = getContacts().get(contactId);
  if (!contact) return;
  event.handled = true;
  if (locked(player, contactId)) {
    // The Wiki's box for Cyrisus after While Guthix Sleeps. Ours: it is a chat message and the list stays open, and the
    // other locked contacts say nothing.
    if (contactId === CONTACTS.CYRISUS && varbit(player, "wgs") > WGS_CYRISUS_LOST) player.sendMessage(CYRISUS_LOST);
    return;
  }
  player.setAttribute(LAST_CONTACT_ATTRIBUTE, contactId);
  player.getPacketSender().sendVarbit(LAST_CONTACT_VARBIT, contactId);
  player.getPacketSender().sendInterfaceRemoval();
  contactThem(player, contact, alt);
}

function sendLastContact({ player }) {
  player.getPacketSender().sendVarbit(LAST_CONTACT_VARBIT, player.getAttribute(LAST_CONTACT_ATTRIBUTE) ?? 0);
}

module.exports = {
  name: "NpcContact",
  description: "NPC Contact's contact list (interface 75) and the conversation each contact opens.",
  members: true,
  _test: { open, cast, choose, locked, getContacts, LOCKED, REPLACED, INTERFACE, CONTACT_LIST, LAST_CONTACT_VARBIT,
    init(pluginApi) { api = pluginApi; core = pluginApi.core; contacts = null; } },
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    api.persistAttribute(LAST_CONTACT_ATTRIBUTE, 0);
    api.onPlayerLogin(sendLastContact);
    api.onCustomEvent("magic:npc-contact", cast);
    api.onInterfaceActionClick(choose);
    Random.attach(api);
    Cyrisus.attach(api);
  },
};
