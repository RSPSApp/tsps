/**
 * Yama's sigils in the Chasm of Fire (Wiki: Chasm of Fire#Sigils, and the five contracts' pages). Once the player has
 * signed his first contract:
 * - every attack on one of the Chasm's demons shows them alone the sigil he wants over its head (icon_yama_34x34;
 *   captured, rsprox 243/960002: sent again on every attack, and never taken off);
 * - the killing blow's method picks the contracts the demon can drop: each only drops from a kill of its own method,
 *   at twice its chance (five times for a special attack) while its sigil is up;
 * - a kill by any of the five methods leaves two sets of ashes, whichever sigil is up;
 * - after 32 kills of the player's own a new sigil is picked, which may be the same one. Poison, a burn or a thrall
 *   taking the last hitpoint counts for nothing.
 * Without his contract the demons drop none of the five. The Disciple of Yama by the entrance names the sigil.
 */
const fs = require("fs");
const path = require("path");
const Common = require("./Common.Yama");
const FinishingHit = require("../../achievements/combatachievements/FinishingHit.CombatAchievements");
const { isLingering } = require("../../combat/effects/AttackWeapon");

const SIGIL_ATTRIBUTE = "yama:sigil";
const KILLS_ATTRIBUTE = "yama:sigil-kills";
const KILLS_PER_SIGIL = 32;
const PLACE = "Chasm of Fire";
const DISCIPLES = new Set([7669, 14186, 14187]);
/** In the icons' order (icon_yama_34x34,0 to 4). `asked` is the Disciple's condition for it. */
const SIGILS = [
  { key: "red", contract: "Contract of Bloodied Blows", multiplier: 2, asked: "with a two-handed melee weapon" },
  { key: "yellow", contract: "Contract of Glyphic Attenuation", multiplier: 5, asked: "with a special attack" },
  { key: "green", contract: "Contract of Divine Severance", multiplier: 2, asked: "with a heavy ranged weapon" },
  { key: "purple", contract: "Contract of Forfeit Breath", multiplier: 2, asked: "while it is bound" },
  { key: "blue", contract: "Contract of Sensory Clouding", multiplier: 2, asked: "with a magic spell" },
];
const HEAVY_RANGED = /crossbow|ballista|chinchompa/i;
/** The spells that bind: they are the purple sigil's method, not the blue one's. */
const BINDING = ["BIND", "SNARE", "ENTANGLE", "GHOSTLY_GRASP", "SKELETAL_GRASP", "UNDEAD_GRASP", "ICE_RUSH", "ICE_BURST", "ICE_BLITZ", "ICE_BARRAGE"];

let boxes = [];
let finisher = null;
let spells = null;

const signed = (player) => player.getAttribute(Common.CONTRACT_SIGNED_ATTRIBUTE) === true;

/** Whether this is one of the Chasm's demons, where it stands now. */
function isChasmDemon(npc) {
  if (!/demon$/i.test(npc?.getCurrentDefinition?.()?.getName?.() ?? "")) return false;
  const at = npc.getLocation();
  return boxes.some(([x1, y1, x2, y2]) => at.getX() >= x1 && at.getX() <= x2 && at.getY() >= y1 && at.getY() <= y2);
}

function pickSigil(player) {
  player.setAttribute(SIGIL_ATTRIBUTE, SIGILS[Math.floor(Math.random() * SIGILS.length)].key);
  player.setAttribute(KILLS_ATTRIBUTE, 0);
}

/** The sigil Yama wants of a player who has signed. */
function sigilOf(player) {
  const find = () => SIGILS.find(({ key }) => key === player.getAttribute(SIGIL_ATTRIBUTE));
  if (!find()) pickSigil(player);
  return find();
}

/** The combat spells by whether they bind; a powered staff's own attack is none of them. */
function spellKind(spell) {
  spells ??= new Map(Object.entries(Common.core.CombatSpells).map(([name, entry]) => [entry, BINDING.includes(name) ? "bind" : "spell"]));
  return spells.get(spell) ?? null;
}

/** The sigils a killing blow satisfies. `finish`: FinishingHit's record. */
function methodsOf(finish, npc) {
  const { CombatType, TimerKey } = Common.core;
  const { hit, special, boltEffect } = finish;
  const weapon = hit.getAttackWeapon() ?? null;
  const type = hit.getCombatType();
  const kind = spellKind(hit.getSpell());
  const methods = new Set();
  // A cannonball is no weapon's attack, but its damage is heavy ranged (Wiki).
  if (type === CombatType.RANGED && (!weapon || HEAVY_RANGED.test(weapon.getDefinition().getName()))) methods.add("green");
  if (type === CombatType.MELEE && weapon?.getDefinition().isDoubleHanded()) methods.add("red");
  if (weapon && (special || boltEffect)) methods.add("yellow");
  if (kind === "spell") methods.add("blue");
  if (kind === "bind" || npc.getTimers().has(TimerKey.FREEZE)) methods.add("purple");
  return methods;
}

/** FinishingHit's record, with its `methods`, of the player's own killing blow on a Chasm demon; null when something else took its last hitpoint. */
function ownKill(player, npc) {
  const finish = finisher.of(npc);
  if (!finish?.hit || finish.player !== player || isLingering(finish.hit)) return null;
  return finish;
}

/** The method is what it was as the last hitpoint went: a freeze can run out before the drops are rolled. */
function noteMethods({ target }) {
  if (!target?.isNpc?.() || target.getHitpoints() > 0 || !isChasmDemon(target)) return;
  const finish = finisher.of(target);
  if (finish?.hit) finish.methods ??= methodsOf(finish, target);
}

function showSigil({ player, target }) {
  if (!target?.isNpc?.() || !isChasmDemon(target) || !signed(player)) return;
  const frame = SIGILS.indexOf(sigilOf(player));
  player.getPacketSender().sendNpcHeadIconSpecific(target, 0, Common.core.CacheDefinitions.getSpriteId(`icon_yama_34x34,${frame}`), 0);
}

/** "npc-drops:context": the second set of ashes. */
function doubleAshes({ player, npc, context }) {
  if (!npc || !isChasmDemon(npc) || !signed(player)) return;
  if (ownKill(player, npc)?.methods.size) context.preferredMethodLocation = PLACE;
}

/** "npc-drops:tertiary-chance": each contract from its own method alone, and likelier under its sigil. */
function contractChances({ player, npc, rules }) {
  if (!npc || !isChasmDemon(npc)) return;
  const methods = signed(player) ? ownKill(player, npc)?.methods : null;
  for (const sigil of SIGILS) {
    const multiplier = !methods?.has(sigil.key) ? 0 : sigilOf(player) === sigil ? sigil.multiplier : 1;
    rules.push({ pattern: new RegExp(`^${sigil.contract}$`, "i"), multiplier });
  }
}

/** The kill counts once its own drops are rolled. */
function countKill({ player, npc }) {
  if (!npc || !isChasmDemon(npc) || !signed(player) || !ownKill(player, npc)) return;
  sigilOf(player);
  const kills = Common.count(player, KILLS_ATTRIBUTE) + 1;
  if (kills >= KILLS_PER_SIGIL) pickSigil(player);
  else player.setAttribute(KILLS_ATTRIBUTE, kills);
}

/** The Disciple's conditions: the quest, the contract, then the sigil. */
function discipleCondition({ player, npcId, text }) {
  if (!DISCIPLES.has(npcId)) return null;
  const prose = String(text);
  if (prose.startsWith("If the player is currently required to kill a demon")) return signed(player) && prose.includes(sigilOf(player).asked);
  if (!prose.includes("A Kingdom Divided")) return null;
  const request = { player, key: "a_kingdom_divided", complete: false };
  Common.api.emitCustomEvent("quest:is-complete", request);
  if (prose.includes("has not completed")) return !request.complete;
  return request.complete === true && signed(player) === !prose.includes("has not signed");
}

function attachSigils(api) {
  boxes = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "npcs", "data", "drop-locations.json"), "utf8"))[PLACE].boxes;
  spells = null;
  finisher = FinishingHit.watch(api, isChasmDemon);
  api.persistAttribute(SIGIL_ATTRIBUTE);
  api.persistAttribute(KILLS_ATTRIBUTE);
  api.onCustomEvent("combat:damage-applied", noteMethods);
  api.onPlayerDealtDamage(showSigil);
  api.onCustomEvent("npc-drops:context", doubleAshes);
  api.onCustomEvent("npc-drops:tertiary-chance", contractChances);
  api.onCustomEvent("npc-drops:roll", countKill);
  api.onNpcDialogueCondition(discipleCondition);
}

module.exports = { attachSigils, SIGILS };
