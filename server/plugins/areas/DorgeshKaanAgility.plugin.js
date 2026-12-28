/**
 * The Dorgesh-Kaan Agility Course's errand (the obstacles are
 * plugins/skills/agility/courses/DorgeshKaan.Agility.js): Turgall at the power station asks for two
 * parts, hands over a spanner, and pays for one of them brought back from the old generator.
 *
 * - Turgall "will always mention two components he needs" (Wiki: Dorgesh-Kaan Agility Course): a
 *   heavy one (powerbox, lever or cog), unscrewed from the old generator's Boiler, and a delicate one
 *   (capacitor, fuse or meter), from its Console, both with the spanner. His transcript's
 *   "[first item]" / "[second item]" (and the wrong-part line's two "[Item]"s) name them, the heavy
 *   one first; the heavy and delicate parts are the two varbits the client keeps
 *   (dorgesh_agility_part_heavy 3453, _delicate 3454: rsprox 911270), so each is one of three.
 * - "Okay!" gets the parts named and the spanner handed over (Wiki: "will then hand a spanner").
 * - One part per request: once the spanner has unscrewed it, it unscrews nothing more until he asks
 *   again (ours: the Wiki has the player fetch "one of those two items").
 * - A requested part brought back plays his "giving the parts" conversation, takes it and pays the
 *   delivery bonus (Wiki): each way across on the Agility route 1,216 Agility, each way on the
 *   grapple route 571 Ranged (2,432 Agility both ways by Agility, 1,142 Ranged both ways by
 *   grapple). A way counts only when its whole route was crossed in order (the course's `WAYS`): the
 *   way there is the one finished towards the generator before the part was taken, the way back the
 *   one finished towards him after. Then he names two new parts, and a mark of grace may spawn (the
 *   delivery is the course's lap: "agility:roll-mark").
 * - "heavy items can only be taken back via the Agility route", "delicate items can only be taken
 *   back via the grapple route" (Wiki). Nothing says what happens to one carried back the
 *   other way; here (ours) he takes it and pays nothing for that delivery.
 * - A part breaks where it is carried in a teleport ("Teleporting out of the agility course with the item will also
 *   cause it to break", on each part's page), and a delicate one taken "through a narrow gap" (Wiki: Capacitor, Fuse,
 *   Meter), here the tunnel, which crushes it before the jutting wall could. No line is sourced for either.
 * - Broken parts are taken off the player with his lines (and, ours, he picks two new parts if his
 *   part had been taken and none intact is carried); a part he did not ask for plays his "wrong
 *   part" line.
 * Not sourced, so not here: a message or box as the spanner or a part changes hands, and which way
 * across answers his "How did you get across?" when the two ways differ (here the way back).
 */
const Course = require("../skills/agility/courses/DorgeshKaan.Agility");

const TURGALL = 2295; // dorgesh_male_engineer
const SPANNER = 10975; // dorgesh_spanner
const OLD_BOILER = 22635; // dorgesh_old_generator_boiler
const OLD_CONSOLE = 22634; // dorgesh_old_generator_console
const TUNNEL = 22557; // dorgesh_caves_pipe_agility2
/** [intact, broken] obj ids (dorgesh_powerstation_*, *_broken), with the name his lines use. */
const HEAVY_PARTS = [
  { name: "powerbox", id: 10993, broken: 10994 },
  { name: "lever", id: 10991, broken: 10992 },
  { name: "cog", id: 10983, broken: 10984 },
];
const DELICATE_PARTS = [
  { name: "capacitor", id: 10989, broken: 10990 },
  { name: "fuse", id: 10985, broken: 10986 },
  { name: "meter", id: 10987, broken: 10988 },
];
const ALL_PARTS = [...HEAVY_PARTS, ...DELICATE_PARTS];
/** The course's own items, which an imp-in-a-box refuses (MagicBoxes.Hunter.js). */
const COURSE_ITEM_IDS = [SPANNER, ...ALL_PARTS.flatMap(({ id, broken }) => [id, broken])];

/** Persisted: { heavy, delicate }, indices into the two lists, of the parts Turgall wants. */
const REQUEST_ATTRIBUTE = "dorgesh-kaan-agility:request";
/** Persisted: "agility" or "grapple", the whole way finished towards the old generator before a part was taken. */
const WAY_THERE_ATTRIBUTE = "dorgesh-kaan-agility:way-there";
const LAST_WAY_ATTRIBUTE = Course.LAST_WAY_ATTRIBUTE;
const CROSSING_ATTRIBUTE = Course.CROSSING_ATTRIBUTE;

/** Delivery bonus for each way across (Wiki: Dorgesh-Kaan Agility Course, the XP table). */
const AGILITY_WAY_XP = 1216;
const GRAPPLE_WAY_XP = 571;

const Variant = Object.freeze({
  GIVING: "standard-dialogue-giving-the-parts",
  WRONG: "standard-dialogue-using-the-wrong-part-on-turgall",
  BROKEN: "standard-dialogue-subsequent-dialogue",
});
/** Condition step ids in his transcript (npc-dialogues.json, page "Turgall"). */
const Condition = Object.freeze({
  ONE_BROKEN: new Set(["mdH0z_", "E0c16x"]),
  MORE_BROKEN: new Set(["diints", "eC4WFk"]),
  RANGED: "7uRlF0",
  AGILITY: "-NQeLF",
});
const OKAY_LINE = "Excellent! Now, at the moment, I need a [first item] and a [second item]. If you could get either one I'd appreciate it.";
const GOT_IT_LINE = "I've got the [item]!";
const BROKEN_LINES = new Set(["Oh, look at that broken part. Let me take it off you.", "Oh, look at those broken parts. Let me take them off you."]);

let api;
let core;
/** player -> the way back of the delivery being thanked for, so his "How did you get across?" can be answered. */
const deliveredWayBack = new WeakMap();
/** player -> the requested part they used on him, handed over before any other they carry. */
const offeredPart = new WeakMap();

function randomIndex(list) {
  return Math.floor(Math.random() * list.length);
}

function newRequest(player) {
  const request = { heavy: randomIndex(HEAVY_PARTS), delicate: randomIndex(DELICATE_PARTS) };
  player.setAttribute(REQUEST_ATTRIBUTE, request);
  return request;
}

function requestOf(player) {
  const request = player.getAttribute(REQUEST_ATTRIBUTE);
  return request && HEAVY_PARTS[request.heavy] && DELICATE_PARTS[request.delicate] ? request : null;
}

function requestedParts(player) {
  const request = requestOf(player) ?? newRequest(player);
  return [HEAVY_PARTS[request.heavy], DELICATE_PARTS[request.delicate]];
}

/** The requested parts the player carries: the one used on him first, then heavy before delicate. */
function carriedRequestedParts(player) {
  const request = requestOf(player);
  if (!request) return [];
  const offered = offeredPart.get(player);
  return [HEAVY_PARTS[request.heavy], DELICATE_PARTS[request.delicate]]
    .filter((part) => player.getInventory().contains(part.id))
    .sort((a, b) => Number(b.id === offered) - Number(a.id === offered));
}

function carriedRequestedPart(player) {
  return carriedRequestedParts(player)[0] ?? null;
}

function brokenCarried(player) {
  return ALL_PARTS.reduce((sum, part) => sum + player.getInventory().getAmount(part.broken), 0);
}

function isTurgall(npcId) {
  return npcId === TURGALL;
}

function selectVariant({ player, npcId }) {
  if (!isTurgall(npcId)) return null;
  if (carriedRequestedPart(player)) return Variant.GIVING;
  if (brokenCarried(player) > 0) return Variant.BROKEN;
  return null;
}

function answerCondition({ player, npcId, stepId }) {
  if (!isTurgall(npcId)) return null;
  if (Condition.ONE_BROKEN.has(stepId)) return brokenCarried(player) === 1;
  if (Condition.MORE_BROKEN.has(stepId)) return brokenCarried(player) > 1;
  if (stepId === Condition.RANGED) return deliveredWayBack.get(player) === "grapple";
  if (stepId === Condition.AGILITY) return deliveredWayBack.get(player) !== "grapple";
  return null;
}

function giveSpanner(player) {
  if (player.getInventory().contains(SPANNER)) return;
  const spanner = new core.Item(SPANNER, 1);
  if (player.getInventory().getAddableAmount(spanner) > 0) player.getInventory().adds(SPANNER, 1);
  else api.getItemOnGroundManager().registerLocation(player, spanner, player.getLocation().clone());
}

function takeBrokenParts(player) {
  let taken = 0;
  for (const part of ALL_PARTS) {
    const amount = player.getInventory().getAmount(part.broken);
    if (amount > 0) player.getInventory().delete(part.broken, amount);
    taken += amount;
  }
  // The part he asked for came back broken (ours): he picks two new parts, unless an intact one is being handed over too.
  if (taken > 0 && requestOf(player)?.taken && !carriedRequestedPart(player)) newRequest(player);
}

/** Every carried one of `parts` becomes its broken self, in its own slot. */
function breakParts(player, parts) {
  const inventory = player.getInventory();
  let broke = false;
  inventory.getItems().forEach((item, slot) => {
    const part = parts.find(({ id }) => id === item?.getId());
    if (!part) return;
    inventory.setItem(slot, new core.Item(part.broken, 1));
    broke = true;
  });
  if (broke) inventory.refreshItems();
}

function teleported({ player }) {
  breakParts(player, ALL_PARTS);
}

function crossed({ player, objectId }) {
  if (objectId === TUNNEL) breakParts(player, DELICATE_PARTS);
}

/** The route of the way last finished in `dir` ("out" to the generator, "back" to Turgall), or null. */
function finishedWay(player, dir) {
  const way = player.getAttribute(LAST_WAY_ATTRIBUTE);
  return way?.dir === dir ? way.route : null;
}

/** The route a part may come back by (Wiki): heavy parts by the Agility route, delicate ones by grapple. */
function routeBackFor(part) {
  return HEAVY_PARTS.includes(part) ? "agility" : "grapple";
}

/** Takes the part, pays a delivery bonus for each whole way across, picks two new parts and rolls a mark. */
function deliver(player, part) {
  if (!player.getInventory().contains(part.id)) return;
  player.getInventory().delete(part.id, 1);
  offeredPart.delete(player);
  const wayThere = player.getAttribute(WAY_THERE_ATTRIBUTE);
  const wayBack = finishedWay(player, "back");
  deliveredWayBack.set(player, wayBack);
  // Brought back by the other route (ours: no source says what happens): nothing is paid.
  if (!wayBack || wayBack === routeBackFor(part)) {
    const skills = player.getSkillManager();
    for (const way of [wayThere, wayBack]) {
      if (way === "agility") skills.addExperiences(core.Skill.AGILITY, AGILITY_WAY_XP);
      else if (way === "grapple") skills.addExperiences(core.Skill.RANGED, GRAPPLE_WAY_XP);
    }
  }
  player.setAttribute(WAY_THERE_ATTRIBUTE, null);
  player.setAttribute(LAST_WAY_ATTRIBUTE, null);
  newRequest(player);
  api.emitCustomEvent("agility:roll-mark", { player, course: Course.key });
}

/** Fills his "[first item]"-style blanks and does what his lines say happens. */
function onLine(request) {
  if (!isTurgall(request.npcId) || typeof request.text !== "string") return;
  const { player } = request;
  if (request.text === GOT_IT_LINE) {
    const part = carriedRequestedPart(player);
    if (!part) return;
    request.text = request.text.replace("[item]", part.name);
    request.after = () => deliver(player, part);
    return;
  }
  if (BROKEN_LINES.has(request.text)) {
    request.after = () => takeBrokenParts(player);
    return;
  }
  if (/\[(first|second) item\]|\[Item\]/.test(request.text)) {
    const okay = request.text === OKAY_LINE;
    // Asked again with the part taken but no longer carried (dropped, lost), he names two new ones (ours).
    if (okay && requestOf(player)?.taken && !carriedRequestedPart(player)) newRequest(player);
    const [heavy, delicate] = requestedParts(player);
    request.text = request.text
      .replace("[first item]", heavy.name).replace("[second item]", delicate.name)
      .replace("[Item]", heavy.name).replace("[Item]", delicate.name);
    if (okay) request.after = () => giveSpanner(player);
  }
}

/** The spanner on the old generator's Boiler (heavy parts) or Console (delicate parts) unscrews the part asked for. */
function disassemble(event, parts, key, objectId) {
  const { player } = event;
  if (event.objectId !== objectId || event.itemId !== SPANNER) return false;
  const request = requestOf(player);
  // One part a request: nothing more until he asks again ("Nothing interesting happens.").
  if (!request || request.taken) return false;
  const part = parts[request[key]];
  const item = new core.Item(part.id, 1);
  if (player.getInventory().getAddableAmount(item) <= 0) return false;
  player.getInventory().adds(part.id, 1);
  player.setAttribute(REQUEST_ATTRIBUTE, { ...request, taken: true });
  player.setAttribute(WAY_THERE_ATTRIBUTE, finishedWay(player, "out"));
  player.setAttribute(LAST_WAY_ATTRIBUTE, null);
  return true;
}

function useSpannerOnBoiler(event) {
  return disassemble(event, HEAVY_PARTS, "heavy", OLD_BOILER);
}

function useSpannerOnConsole(event) {
  return disassemble(event, DELICATE_PARTS, "delicate", OLD_CONSOLE);
}

/** A part used on him: the one he asked for is handed over, another gets his "wrong part" line, a broken one is taken. */
function usePartOnTurgall(event) {
  const npcId = event.npcId ?? event.target?.getId?.();
  if (!isTurgall(npcId)) return;
  const part = ALL_PARTS.find((entry) => entry.id === event.itemId || entry.broken === event.itemId);
  if (!part) return;
  event.handled = true;
  const requested = carriedRequestedParts(event.player).some((entry) => entry.id === event.itemId);
  if (requested) offeredPart.set(event.player, event.itemId);
  const variant = part.broken === event.itemId ? Variant.BROKEN : requested ? Variant.GIVING : Variant.WRONG;
  api.emitCustomEvent("npc-dialogue:start", { player: event.player, npc: event.target, npcId: TURGALL, variant, exact: true, handled: false });
}

module.exports = {
  name: "DorgeshKaanAgility",
  description: "Dorgesh-Kaan Agility Course: Turgall's part requests, the spanner, the old generator's parts and the delivery bonus.",
  members: true,
  COURSE_ITEM_IDS,
  _test: { TURGALL, SPANNER, HEAVY_PARTS, DELICATE_PARTS, REQUEST_ATTRIBUTE, WAY_THERE_ATTRIBUTE, LAST_WAY_ATTRIBUTE, AGILITY_WAY_XP, GRAPPLE_WAY_XP },
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    api.persistAttribute(REQUEST_ATTRIBUTE); // no fixed start: two parts picked at random
    api.persistAttribute(WAY_THERE_ATTRIBUTE, null);
    api.persistAttribute(LAST_WAY_ATTRIBUTE, null);
    api.persistAttribute(CROSSING_ATTRIBUTE, null);
    api.onNpcDialogueVariant(selectVariant);
    api.onNpcDialogueCondition(answerCondition);
    api.onCustomEvent("npc-dialogue:line", onLine);
    api.onItemOnObject("Spanner", "Boiler", useSpannerOnBoiler, { noted: false });
    api.onItemOnObject("Spanner", "Console", useSpannerOnConsole, { noted: false });
    api.onItemOnNpc(usePartOnTurgall);
    api.onCustomEvent("teleport:landed", teleported);
    api.onCustomEvent("agility:obstacle", crossed);
  },
};
