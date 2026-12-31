"use strict";

const C = require("./Context.Hunter");
const { H, ANIM, level, requireLevel, requireCatchLevel, hasTool, nearby, active, available, roll, exchange, catchExchange, xp, begin, hide, chance } = C;
const tables = require("../data/impling-loot.json");
const Matthias = require("./Matthias.Hunter");
const { boostSkill } = require("../../items/ConsumableEffects");
const SkillActions = require("../SkillActions");
const falcons = new Map();
// Who is currently after a butterfly: while their catch attempt is live, another player's Catch
// is refused ("Someone else is trying to catch that.", rsprox dragon-slayer t760 and 517 t12).
// An attempt is one throw/grab plus its retries; the claim ends when that attempt ends — the
// retry stops, the holder stops targeting the creature, logs out, dies or it is gone — and only
// the attempt that owns the claim can release it, so a stale retry cannot free a newer attempt.
const butterflyClaims = new Map();
function claimHolder(npc) {
  const claim = butterflyClaims.get(npc);
  if (!claim) return null;
  const { player } = claim;
  if (!player.isRegistered() || !active(player) || player.getInteractingMobile() !== npc) {
    butterflyClaims.delete(npc);
    return null;
  }
  return player;
}
function releaseButterflyClaim(npc, player, attempt) {
  const claim = butterflyClaims.get(npc);
  if (claim && claim.player === player && claim.attempt === attempt) butterflyClaims.delete(npc);
}
function releaseButterflyClaims(player) {
  for (const [npc, claim] of butterflyClaims) if (claim.player === player) butterflyClaims.delete(npc);
}
const flights = new Map();
const returning = new Map();
const caught = new Map();
// Players wearing a falconer's glove, so leaving the falconry grounds is checked for them only.
const gloved = new Set();
const pendingLoot = new WeakMap();
// Cache enum 4976, rsprox.com 2130b79ce0ba4d4b896e94f7ae2bd078 t2251.
const IMPLINGS_SOURCE = 51;
const HUNTER_CATEGORY = 3;
const IMPLING_CATCH_SOUND = 2623;
// Every net throw at a butterfly or moth plays 2623, hit or miss.
const NET_THROW_SOUND = 2623;
// The caught impling plays ii_impling_caught and is removed two ticks after the catch.
const CAUGHT_TICKS = 2;
// Outside Puro-Puro implings have no fixed spawns; the previous one-minute return is kept.
const OUTSIDE_RESPAWN_TICKS = 100;
const JAR_MESSAGE = "You manage to catch the impling and squeeze it into a jar.";
const LOOT_MESSAGE = "You manage to catch the impling and acquire some loot.";
const NO_JAR_MESSAGE = "You don't have an empty impling jar in which to keep an impling.";
// Wiki (Falconry): "Your falcon has left its prey. You see it heading back toward the falconer."
// Matthias's transcript (npc-dialogues.json): the line that shows the falcon landing on the lent glove.
const GLOVE_HAND_OUT = "The falconer gives you a large leather glove";
const HAND_OUT_BOX = `${GLOVE_HAND_OUT} and brings one of the<br>smaller birds over to land on it.`;
// The same transcript's lines for a falcon fetched or handed back (Catching's dialogueReturn). Live gives the
// bird on the tick its box opens (rsprox 1003091 t7912, 1002796 t12680).
const FETCHED = "The falconer brings a bird over to land on your glove.";
const HANDED_BACK = ["You give the falcon and glove back to Matthias.", "You give the falcon glove back to Matthias."];
const MATTHIAS_VARIANTS = {
  glove: "if-the-falconer-s-glove-is-equipped",
  lost: "if-the-player-lost-the-falcon",
};
const LOST_PREY_MESSAGE = "Your falcon has left its prey. You see it heading back toward the falconer.";
// On the tick a teleport out of the grounds lands, with the glove gone (rev 242 ee08cc19 t25259 and 46 more).
const LEFT_GROUNDS_MESSAGE = "As you leave, Matthias' falcon flies back to him.";
// The yellow arrow over the falcon with its catch (Wiki, Falconry; rsprox rev 242 ee08cc19 t17495,
// rev 243 00650d2d t4967 / 920669 t5812): current_hint_arrow 5, a reset, the NPC arrow, overlay timer
// script 5471, sound 528, and the spam catch line on the catch tick; 0, reset, sound 2581, and the spam
// retrieve line when retrieved.
const CATCH_MESSAGE = "The falcon successfully swoops down and captures the kebbit.";
const MISS_MESSAGE = "The falcon swoops down on the kebbit, but just misses catching it.";
// rsprox rev 242 ee08cc19 t17501, rev 243 00650d2d t4975 / 920669 t5818 & t6067.
const RETRIEVE_MESSAGE = "You retrieve the falcon as well as the fur of the dead kebbit.";
const RETRIEVE_EMPTY_MESSAGE = "You retrieve the falcon.";
const HINT_ARROW_VARBIT = "current_hint_arrow";
const HINT_ARROW_NPC = 5;
const FALCON_OVERLAY_SCRIPT = 5471; // add_overlaytimer_npc: npc_uid, type, ticks, colour, 1
const FALCON_OVERLAY_TYPE = 4;
const FALCON_OVERLAY_TICKS = 109;
const FALCON_OVERLAY_COLOUR = 2031427;
// 10/10 natural unretrieved expiries in rev 243 normal-world captures (6358fd9e t12426->t12527, etc.).
const FALCON_EXPIRY_TICKS = 101;
// Live first-person falconry sounds (rev 242 ee08cc19 & rev 243 00650d2d): hunting_falcon_fly (2633)
// and hunting_falcon_swoop (2634) on launch, kebbit_hit (528) on catch, pick (2581) on retrieve.
const FALCON_LAUNCH_FLY_SOUND = 2633;
const FALCON_LAUNCH_SWOOP_SOUND = 2634;
const FALCON_CATCH_SOUND = 528;
const FALCON_RETRIEVE_SOUND = 2581;
const NO_SPACE_MESSAGE = "You'll need to clear some space in your pack to catch this impling without a jar.";
// A barehanded butterfly or moth (rsprox captures 95, 1634, 3279, 4051) or one netted without a jar
// (capture 1001961, rev 242): the grab or throw, the creature's out-of-hands graphic and sound 7870
// (45 cycles late) and the spam line on the tick the player reaches it; it is gone a tick later.
const RELEASE_SOUND = 7870;
const RELEASE_DELAY = 45;
const RELEASE_HEIGHT = 190;
const RELEASED_TICKS = 1;
// A caught butterfly is back 7 ticks after it is gone (rsprox captures, rev 240-243: ruby, sapphire and snowy, 7,391
// of 7,397). No recording shows a moth come back: the previous 10 is kept.
const BUTTERFLY_RESPAWN_TICKS = 7;
const MOTH_RESPAWN_TICKS = 10;
// A missed net throw at a butterfly or moth plays flapping_1 on the throw tick, says nothing and is
// followed by another try 4 ticks later (rsprox captures 1001961, 1001959, rev 242, as reported in
// review). No capture has a barehanded miss: ours does the same.
const MISS_SOUND = 1999;
const RETRY_TICKS = 4;
// Live words the sapphire glacialis without "catch and", netted or barehanded (rsprox 95, local
// 101557, 105662, 106000). A jarred butterfly has its own game message (local 101140); none jars a moth.
const RELEASE_ONLY = "sapphire glacialis butterfly";
const JARRED_BUTTERFLY_MESSAGE = "You manage to catch the butterfly and place it in a jar.";
const JARRED_MOTH_MESSAGE = "You catch the creature in a jar.";
// Ours: clicking again throws the net no sooner than this after the last throw.
const NET_THROW_TICKS = 2;
const lastNetThrow = new WeakMap();
// The falcon's own graphics (cache gamevals falcon_launch_anim 918, falcon_travel_anim 922,
// falcon_hit_anim 923) verified in first-person rev 242 ee08cc19 & rev 243 00650d2d: spotanim 918 at
// height 150 on the player with seq human_falconer_attack (5162), falcon_travel_anim 922 starting at
// cycle 24 and flying 8 cycles per tile (start height 150, end height 5, angle 10, progress 64) locked
// on to the kebbit, and falcon_hit_anim 923 sent on the launch tick delayed to the projectile's end.
const FALCON_LAUNCH_GRAPHIC = 918;
const FALCON_TRAVEL_PROJECTILE = 922;
const FALCON_HIT_GRAPHIC = 923;
const FALCON_LAUNCH_CYCLES = 24;
const FALCON_CYCLES_PER_TILE = 8;
const FALCON_START_HEIGHT = 150;
const FALCON_END_HEIGHT = 5;
const FALCON_ANGLE = 10;
const FALCON_PROGRESS = 64;
// A miss flies at the kebbit's tile and straight back to the glove (rsprox 1001530 and the
// other falconry captures, rev 242/243): leg 1 150 -> 50 over 8 cycles a tile, leg 2 50 -> 100
// back over 16 cycles a tile, both on the launch tick, angle 0.
const FALCON_MISS_HEIGHT = 50;
const FALCON_MISS_RETURN_HEIGHT = 100;

function gloves(player, id) {
  if (id > 0) gloved.add(player);
  else gloved.delete(player);
  player.getEquipment().set(H.core.Equipment.WEAPON_SLOT, new H.core.Item(id, id > 0 ? 1 : 0));
  player.getEquipment().refreshItems();
  player.getUpdateFlag().flag(H.core.Flag.APPEARANCE);
}

function hasFalcon(player) {
  const I = H.core.ItemIdentifiers;
  return [I.FALCONERS_GLOVE, I.FALCONERS_GLOVE_2].includes(player.getEquipment().get(H.core.Equipment.WEAPON_SLOT).getId());
}

function hire({ player }) {
  if (hasFalcon(player)) { cleanup({ player }); player.sendMessage("You return the falcon to Matthias."); return true; }
  // Recorded for Quick-falcon as a message box (rsprox 242/920303 tick 17477, 242/920470 tick 2877).
  if (lend(player)) player.getDialogueManager().startDialogues(new H.core.DialogueChainBuilder().add(new H.core.StatementDialogue(0, HAND_OUT_BOX)));
  return true;
}

/** Puts the glove and falcon on, taking the 500-coin fee unless invested; false (with the reason) when refused. */
function lend(player) {
  const I = H.core.ItemIdentifiers;
  if (!requireLevel(player, Matthias.FALCONRY_LEVEL)) return false;
  if (Matthias.handsFull(player)) {
    player.sendMessage("Remove your weapon, shield and gloves before borrowing a falcon."); return false;
  }
  // Wiki (Falconry): an investor borrows falcons without the 500-coin fee.
  const fee = Matthias.invested(player) ? [] : [[I.COINS, Matthias.FEE]];
  if (!exchange(player, fee, [], false)) { player.sendMessage("It costs 500 coins to borrow a falcon."); return false; }
  if (!Matthias.freeHands(player)) return false;
  exchange(player, fee, []);
  gloves(player, I.FALCONERS_GLOVE_2);
  H.players.add(player);
  return true;
}

/**
 * Talk-to "could I have a go?": the payer's transcript lends on its receive-glove step, an investor's
 * (no receive step) on the glove hand-out line. A refusal ends the conversation before that line.
 */
function dialogueLend(event) {
  if (event.definition?.getName?.() !== "Matthias") return;
  const boxed = event.kind === "message" && String(event.text ?? "").startsWith(GLOVE_HAND_OUT);
  if (boxed) event.box = { statement: true }; // a message box in every recording
  const receive = event.action === "receive" && (event.target ?? event.text) === "Falconer's glove";
  const handOut = boxed && !hasFalcon(event.player);
  if (!receive && !handOut) return;
  if (receive) event.handled = true;
  if (hasFalcon(event.player) || lend(event.player)) return;
  event.handled = true;
  event.end = true;
}

/**
 * The glove is on without its falcon: it left its catch, or still sits on one. Live offers to fetch a bird in
 * both (rsprox 1003091 t7883, 1003097 t12685: catches 43 and 18 ticks old); the Wiki's "holding a kebbit"
 * transcript is in no recording.
 */
function lostFalcon(player) {
  return player.getEquipment().get(H.core.Equipment.WEAPON_SLOT).getId() === H.core.ItemIdentifiers.FALCONERS_GLOVE
    && !flights.has(player) && !returning.has(player);
}

/** Which of Matthias's transcripts a Talk-to plays. Ours: a falcon still in the air counts as one on the glove. */
function matthiasVariant({ player, definition }) {
  if (definition?.getName?.() !== "Matthias" || !hasFalcon(player)) return null;
  return lostFalcon(player) ? MATTHIAS_VARIANTS.lost : MATTHIAS_VARIANTS.glove;
}

/**
 * Matthias's message boxes that fetch a falcon (free) or take the glove back. A falcon still on its catch stays
 * there after the fetch and leaves on its own timer (rsprox 1003091: caught t7840, fetched t7912, gone t7941).
 */
function dialogueReturn(event) {
  if (event.kind !== "message" || event.definition?.getName?.() !== "Matthias") return;
  const { player } = event, text = String(event.text ?? "");
  const fetched = text === FETCHED;
  if (!fetched && !HANDED_BACK.includes(text)) return;
  if (fetched ? !lostFalcon(player) : !hasFalcon(player)) { event.handled = true; event.end = true; return; }
  event.box = { statement: true };
  if (fetched) { falcons.delete(player); gloves(player, H.core.ItemIdentifiers.FALCONERS_GLOVE_2); }
  else cleanup({ player });
}

function spam(player, text) {
  player.getPacketSender().sendTypedMessage(H.core.ChatType.SPAM, text);
}

function sendFalconOverlayTimer(player, falcon) {
  const index = falcon.getIndex?.() ?? 0;
  const npcUid = ((falcon.getId() << 16) | (index & 0xFFFF)) >>> 0;
  player.getPacketSender().sendClientScript(
    FALCON_OVERLAY_SCRIPT,
    npcUid,
    FALCON_OVERLAY_TYPE,
    FALCON_OVERLAY_TICKS,
    FALCON_OVERLAY_COLOUR,
    1,
  );
}

function cancelFlight(player) {
  const flight = flights.get(player);
  if (!flight) return;
  flights.delete(player);
  if (H.reserved.get(flight.npc) === flight.reservation) H.reserved.delete(flight.npc);
}

function catchFalcon(player, npc, def) {
  const I = H.core.ItemIdentifiers;
  if (!active(player) || player.busy() || H.actions.has(player)) return;
  if (!hasFalcon(player)) { player.sendMessage("Borrow a falcon from Matthias first."); return; }
  if (falcons.has(player) || flights.has(player) || returning.has(player)
    || player.getEquipment().get(H.core.Equipment.WEAPON_SLOT).getId() !== I.FALCONERS_GLOVE_2) {
    player.sendMessage("Retrieve your falcon before sending it out again."); return;
  }
  if (!requireCatchLevel(player, def.level, "this creature") || !nearby(player, npc, 8) || !available(npc)) return;
  player.getSkillManager().stopSkillable();
  H.players.add(player);
  // Flight runs independently of player movement (OSRS Wiki 19 Aug 2026 Summer Sweep Up). Live rolls the
  // catch on the launch tick and resolves at floor(cycles / 30) + 1 ticks for both catches (arrival) and
  // misses (returnCycles), including distance-4 misses where returnCycles === 120 -> 5 ticks (c998521c, 9471df2d).
  const from = player.getLocation().clone(), to = npc.getLocation().clone();
  const arrival = H.core.Projectile.arrivalCycles(from, npc, FALCON_LAUNCH_CYCLES, FALCON_CYCLES_PER_TILE);
  const hit = chance(player, def);
  const sender = player.getPacketSender();
  player.performAnimation(new H.core.Animation(ANIM.FALCON));
  gloves(player, I.FALCONERS_GLOVE);
  player.performGraphic(H.core.Graphic.delayed(FALCON_LAUNCH_GRAPHIC, 0, FALCON_START_HEIGHT));
  sender.sendSound(FALCON_LAUNCH_FLY_SOUND, 1, 0);
  sender.sendSound(FALCON_LAUNCH_SWOOP_SOUND, 1, 0);
  if (hit) {
    const reservation = { player };
    H.reserved.set(npc, reservation);
    new H.core.Projectile(from, to, npc, FALCON_TRAVEL_PROJECTILE, FALCON_LAUNCH_CYCLES, arrival,
      FALCON_START_HEIGHT, FALCON_END_HEIGHT, player.getPrivateArea()).withAngle(FALCON_ANGLE).withProgress(FALCON_PROGRESS).sendProjectile();
    npc.performGraphic(H.core.Graphic.delayed(FALCON_HIT_GRAPHIC, arrival));
    flights.set(player, { npc, def, area: player.getPrivateArea(), due: H.tick + Math.floor(arrival / 30) + 1, reservation });
  } else {
    const returnCycles = missFlight(from, to, player, arrival);
    returning.set(player, H.tick + Math.floor(returnCycles / 30) + 1);
  }
}

/**
 * The falcon's miss: leg 1 to the kebbit's tile and leg 2 back to the glove, both sent on the
 * launch tick (rsprox 1001530, rev 242). The second leg locks on the player and is twice as slow.
 */
function missFlight(from, to, player, arrival) {
  const area = player.getPrivateArea();
  const returnCycles = arrival + (arrival - FALCON_LAUNCH_CYCLES) * 2;
  new H.core.Projectile(from, to, null, FALCON_TRAVEL_PROJECTILE, FALCON_LAUNCH_CYCLES, arrival,
    FALCON_START_HEIGHT, FALCON_MISS_HEIGHT, area).withAngle(0).withProgress(FALCON_PROGRESS).sendProjectile();
  new H.core.Projectile(to, player.getLocation().clone(), player, FALCON_TRAVEL_PROJECTILE, arrival, returnCycles,
    FALCON_MISS_HEIGHT, FALCON_MISS_RETURN_HEIGHT, area).withAngle(0).withProgress(0).sendProjectile();
  return returnCycles;
}

/**
 * Wiki (Falconry): fur and bones always, plus a raw dashing kebbit from the dashing kebbit. In that order, so the last
 * free slot takes the fur (rsprox.com 00650d2d t5164, t5191).
 */
function prey(def) {
  return [def.fur, H.core.ItemIdentifiers.BONES, ...(def.meat === null ? [] : [def.meat])].map(itemId => ({ itemId, amount: 1, noted: false }));
}

/**
 * Wiki (Falconry, "Full inventory"): what doesn't fit is discarded, not dropped, and the falcon is
 * retrieved all the same. A bonecrusher takes the bones through `npc-drops:generated`, as for a kill.
 * "Furs are only discarded if both the player's fur pouch and inventory are full" (19 August 2026), and an
 * open meat pouch collects the raw dashing kebbit the same way.
 */
function collect(player, npc, def) {
  const generated = { player, npc, npcId: def.npc, drops: prey(def), handled: false };
  H.api.emitCustomEvent("npc-drops:generated", generated);
  if (generated.handled) return true;
  let fur = false;
  for (const drop of generated.drops) {
    const given = catchExchange(player, [], [[drop.itemId, drop.amount]]);
    const pouched = !given && (drop.itemId === def.fur || drop.itemId === def.meat) && pouchTakes(player, drop);
    if (drop.itemId === def.fur && (given || pouched)) fur = true;
  }
  return fur;
}

/** An open fur or meat pouch takes a fur or meat the inventory has no room for. */
function pouchTakes(player, { itemId, amount }) {
  const request = { player, itemId, amount, stored: 0, skill: H.core.Skill.HUNTER };
  H.api.emitCustomEvent("storage:gather", request);
  return request.stored > 0;
}

function retrieve({ player, npc }) {
  const state = caught.get(npc);
  if (!state) return false;
  if (state.player !== player) { player.sendMessage("This isn't your falcon."); return true; }
  if (!npc.isVisible() || !nearby(player, npc)) return true;
  begin(player, 1, ANIM.PICKUP, () => {
    if (caught.get(npc) !== state) return;
    spam(player, collect(player, npc, state.def) ? RETRIEVE_MESSAGE : RETRIEVE_EMPTY_MESSAGE);
    player.getPacketSender().sendSound(FALCON_RETRIEVE_SOUND, 1, 0);
    xp(player, state.def.xp, "falconry", state.def.npc);
    removeFalcon(state);
  });
  return true;
}

function pointAtFalcon(state) {
  const sender = state.player.getPacketSender();
  const varbit = H.core.CacheDefinitions.getVarbitId(HINT_ARROW_VARBIT);
  // A new catch takes the arrow from an abandoned one: 5 -> 0 -> 5 (rsprox 1003097 t12731).
  for (const other of caught.values()) {
    if (other === state || other.player !== state.player || !other.hinted) continue;
    other.hinted = false;
    if (varbit != null) sender.sendVarbit(varbit, 0);
  }
  if (varbit != null) sender.sendVarbit(varbit, HINT_ARROW_NPC);
  sender.clearHintArrow();
  sender.sendEntityHint(state.falcon);
  state.hinted = true;
}

function clearFalconHint(state) {
  if (!state.hinted) return;
  state.hinted = false;
  const sender = state.player.getPacketSender();
  const varbit = H.core.CacheDefinitions.getVarbitId(HINT_ARROW_VARBIT);
  if (varbit != null) sender.sendVarbit(varbit, 0);
  sender.clearHintArrow();
}

/**
 * Takes the falcon off its catch, back to the glove unless it flew off to Matthias (`lost`) or he already fetched
 * another. Ours: retrieving an abandoned falcon still gives its catch, but no second bird.
 */
function removeFalcon(state, lost = false) {
  const current = falcons.get(state.player) === state;
  caught.delete(state.falcon);
  if (current) falcons.delete(state.player);
  clearFalconHint(state);
  H.api.removeNpc(state.falcon);
  state.falcon.getPrivateArea()?.detach(state.falcon);
  if (current && !lost && hasFalcon(state.player)) gloves(state.player, H.core.ItemIdentifiers.FALCONERS_GLOVE_2);
}

function catchNpc({ player, npc, npcId }) {
  const butterfly = H.data.butterflies.find(c => c.npc === npcId);
  const impling = H.data.implings.find(c => c.npcs.includes(npcId));
  const falcon = H.data.falconry.find(c => c.npc === npcId);
  if (falcon) { catchFalcon(player, npc, falcon); return true; }
  if (impling) { catchImpling(player, npc, npcId, impling); return true; }
  if (!butterfly) return false;
  const holder = claimHolder(npc);
  if (holder && holder !== player) { player.sendMessage("Someone else is trying to catch that."); return true; }
  if (!available(npc) || !nearby(player, npc)) return true;
  const I = H.core.ItemIdentifiers;
  const weapon = player.getEquipment().get(H.core.Equipment.WEAPON_SLOT).getId();
  const net = [I.INSECT_NET, I.MAGIC_INSECT_NET].includes(weapon);
  const def = butterfly;
  const name = creatureName(def);
  const required = net ? def.level : def.hands;
  if (level(player) < required) {
    player.sendMessage(`You need a Hunter level of at least ${required} to catch this ${name.endsWith(" moth") ? "moth" : "butterfly"}${net ? "" : " barehanded"}.`);
    return true;
  }
  const attempt = {};
  butterflyClaims.set(npc, { player, attempt });
  if (!net) catchBarehanded(player, npc, npcId, def, name, attempt);
  else catchNetted(player, npc, npcId, def, weapon, attempt);
  return true;
}

/**
 * A net throw resolves on the tick the player reaches the creature, as implings do: animation, outcome
 * and XP together.
 */
function catchNetted(player, npc, npcId, def, weapon, attempt) {
  if (!active(player) || player.busy()) { releaseButterflyClaim(npc, player, attempt); return; }
  const wait = (lastNetThrow.get(player) ?? -Infinity) + NET_THROW_TICKS - H.tick;
  if (wait > 0) { tryAgain(player, npc, npcId, wait, attempt); return; }
  const I = H.core.ItemIdentifiers;
  const jarred = player.getInventory().contains(I.BUTTERFLY_JAR);
  const inputs = jarred ? [[I.BUTTERFLY_JAR, 1]] : [];
  const outputs = jarred ? [[def.jar, 1]] : [];
  if (!exchange(player, inputs, outputs, false)) { releaseButterflyClaim(npc, player, attempt); player.getInventory().full(); return; }
  C.cancel(player);
  player.getSkillManager().stopSkillable();
  const improved = weapon === I.MAGIC_INSECT_NET;
  player.performAnimation(new H.core.Animation(improved ? ANIM.NET : ANIM.OLD_NET));
  player.getPacketSender().sendSound(NET_THROW_SOUND, 1, 0);
  lastNetThrow.set(player, H.tick);
  const curve = improved && def.handsLow !== undefined ? { ...def, low: def.handsLow, high: def.handsHigh } : def;
  const catchBonus = improved && (def.handsLow === undefined || def.boost === "restore") ? 20 / 256 : 0;
  if (!chance(player, curve, catchBonus, def.level)) {
    miss(player, npc, npcId, attempt);
    return;
  }
  if (!exchange(player, inputs, outputs)) { releaseButterflyClaim(npc, player, attempt); return; }
  xp(player, def.xp, "butterfly", npcId);
  if (!jarred) {
    freed(player, def);
    releaseCatch(player, npc, def);
    player.getPacketSender().sendTypedMessage(H.core.ChatType.SPAM, releaseMessage(creatureName(def)));
  } else {
    hideCaught(npc, def);
    player.sendMessage(creatureName(def).endsWith(" moth") ? JARRED_MOTH_MESSAGE : JARRED_BUTTERFLY_MESSAGE);
  }
  releaseButterflyClaim(npc, player, attempt);
}

function miss(player, npc, npcId, attempt) {
  player.getPacketSender().sendSound(MISS_SOUND, 1, 0);
  tryAgain(player, npc, npcId, RETRY_TICKS, attempt);
}

/**
 * The next try at a butterfly or moth that got away: up to it, wherever it has flown, and Catch again.
 * A walk or another interaction cancels the wait and a teleport drops the interaction, as for a repeating
 * pickpocket; it also ends once the creature is gone, the weapon changes or the player is busy or fighting.
 */
function tryAgain(player, npc, npcId, ticks, attempt) {
  const slot = H.core.Equipment.WEAPON_SLOT;
  const weapon = player.getEquipment().get(slot).getId();
  H.core.TaskManager.submit(new H.core.CountdownTask(player.getIndex(), ticks, () => {
    if (player.getInteractingMobile() !== npc || !active(player) || player.busy() || !available(npc)
      || player.getCombat().getTarget() || player.getCombat().getAttacker()
      || player.getEquipment().get(slot).getId() !== weapon) {
      // The attempt has stopped (the face target can outlive it): free the creature for others.
      releaseButterflyClaim(npc, player, attempt);
      return;
    }
    player.getMovementQueue().walkToEntity(npc, () => catchNpc({ player, npc, npcId }));
  }));
}

/** "snowy knight butterfly", "moonlight moth": the creature as catch lines name it. */
function creatureName(def) {
  const name = String(H.core.CacheDefinitions.getNpc(def.npc)?.name ?? "").toLowerCase();
  return name.endsWith(" moth") ? name : `${name} butterfly`;
}

function releaseMessage(name) {
  return name === RELEASE_ONLY ? `You release the ${name}.` : `You catch and release the ${name}.`;
}

/** The creature let go (or netted and released): its out-of-hands graphic and sound, gone a tick later. */
function releaseCatch(player, npc, def) {
  const graphic = H.core.CacheDefinitions.getSpotanimId(def.release);
  if (graphic != null) player.performGraphic(new H.core.Graphic(graphic, RELEASE_DELAY, RELEASE_HEIGHT));
  player.getPacketSender().sendSound(RELEASE_SOUND, 1, RELEASE_DELAY);
  hideCaught(npc, def);
}

function hideCaught(npc, def) {
  const respawn = creatureName(def).endsWith(" moth") ? MOTH_RESPAWN_TICKS : BUTTERFLY_RESPAWN_TICKS;
  hide(npc, RELEASED_TICKS + respawn, RELEASED_TICKS);
}

function catchBarehanded(player, npc, npcId, def, name, attempt) {
  if (!active(player) || player.busy()) { releaseButterflyClaim(npc, player, attempt); return; }
  C.cancel(player);
  player.getSkillManager().stopSkillable();
  player.performAnimation(new H.core.Animation(ANIM.IMPLING_HANDS));
  const curve = def.handsLow !== undefined ? { ...def, low: def.handsLow, high: def.handsHigh } : def;
  if (!chance(player, curve, def.handsLow === undefined ? 20 / 256 : 0, def.hands)) {
    miss(player, npc, npcId, attempt);
    return;
  }
  releaseCatch(player, npc, def);
  player.getPacketSender().sendTypedMessage(H.core.ChatType.SPAM, releaseMessage(name));
  // `hunter:barehand-caught` { player, name }: "moonlight moth" (a league's "Catch a moonlight moth bare-handed").
  H.api.emitCustomEvent("hunter:barehand-caught", { player, name });
  xp(player, def.handsXp, "butterfly", npcId);
  freed(player, def);
  releaseButterflyClaim(npc, player, attempt);
}

/** A butterfly let go straight from the hands or net gives its boost (sunlight moths also restore run energy). */
function freed(player, def) {
  bonus(player, def);
  if (def.boost === "restore") player.setRunEnergy(Math.min(100, player.getRunEnergy() + 5));
}

/**
 * rsprox captures resolve a catch on the tick the player reaches the impling: the throw or
 * barehanded grab (hunting_impling_catch), sound 2623, the message, the jar or loot, the XP and
 * the impling's ii_impling_caught all land together (1342, 1389, 1510, 2520; Leagues 92, 95,
 * 1757, 1858), and the impling is removed two ticks later. The refusal messages are from
 * Leagues 95, 164, 1823 and 1858. The Wiki (Implings) sets the Puro-Puro jar rule and respawns.
 */
function catchImpling(player, npc, npcId, def) {
  if (player.isLeavingWorld?.()) return;
  if (!available(npc) || !nearby(player, npc) || !active(player) || player.busy()) return;
  // Content may refuse the catch (Puro-Puro: an impling an imp defender freed from someone else).
  const attempt = { player, npc, allow: true };
  H.api.emitCustomEvent("hunter:impling-catch", attempt);
  if (!attempt.allow) return;
  const I = H.core.ItemIdentifiers;
  const weapon = player.getEquipment().get(H.core.Equipment.WEAPON_SLOT).getId();
  const net = [I.INSECT_NET, I.MAGIC_INSECT_NET].includes(weapon);
  const inventory = player.getInventory();
  const slot = inventory.getItems().findIndex(item => usableJar(item, I.IMPLING_JAR));
  const empty = inventory.getItems()[slot];
  const jarred = slot >= 0;
  if (!jarred && inventory.contains(I.IMPLING_JAR)) {
    player.sendMessage("Preset items cannot be used for this.");
    return;
  }
  const puro = inPuroPuro(player);
  if (!jarred && puro) { player.sendMessage(NO_JAR_MESSAGE); return; }
  const required = net ? def.level : def.hands;
  if (level(player) < required) {
    player.sendMessage(`You need a Hunter level of at least ${required} to catch this impling${net ? "" : " barehanded"}.`);
    return;
  }
  const inputs = jarred ? [[I.IMPLING_JAR, 1]] : [];
  // Unjarred implings are looted immediately, rather than silently discarding the catch.
  const outputs = jarred ? [[def.jar, 1]] : rewards(player, def);
  if (!outputs) return;
  if (!exchange(player, inputs, outputs, false)) {
    if (jarred) player.getInventory().full();
    else player.sendMessage(NO_SPACE_MESSAGE);
    return;
  }
  C.cancel(player);
  player.getSkillManager().stopSkillable();
  player.performAnimation(new H.core.Animation(net ? weapon === I.MAGIC_INSECT_NET ? ANIM.NET : ANIM.OLD_NET : ANIM.IMPLING_HANDS));
  const improved = !net || weapon === I.MAGIC_INSECT_NET;
  if (!chance(player, def, improved ? 20 / 256 : 0, required)) {
    player.sendMessage("The creature slips away."); return;
  }
  if (player.isLeavingWorld?.() || !active(player) || !available(npc) || !nearby(player, npc)) return;
  if (jarred) {
    if (inventory.getItems()[slot] !== empty || !usableJar(empty, I.IMPLING_JAR)) return;
    empty.setId(def.jar);
    inventory.refreshItems();
  } else {
    if (!exchange(player, inputs, outputs)) return;
    receivedRewards(player, def, outputs);
  }
  player.getPacketSender().sendSound(IMPLING_CATCH_SOUND, 1, 0);
  // Spam in every recording: the jar line 395 times, the loot line 7.
  player.getPacketSender().sendTypedMessage(H.core.ChatType.SPAM, jarred ? JAR_MESSAGE : LOOT_MESSAGE);
  if (jarred) H.api.emitCustomEvent("loot-tracker:add", { player, source: IMPLINGS_SOURCE, category: HUNTER_CATEGORY, items: outputs });
  // Both unjarred captures (01d2a3be t3653 and 4a2b19b9 t813) send 7192 against the NPC.
  else H.api.emitCustomEvent("loot-tracker:add-npc", { player, npcId, items: outputs });
  xp(player, puro ? def.puroXp : def.xp, "impling", npcId);
  npc.performAnimation(new H.core.Animation(ANIM.IMPLING_CAUGHT));
  // Roaming spawns (Puro-Puro's and the overworld's) manage their own removal and respawn.
  const event = { player, npc, npcId, puro, key: def.key, barehanded: !net, handled: false };
  H.api.emitCustomEvent("hunter:impling-caught", event);
  if (!event.handled) hide(npc, CAUGHT_TICKS + (puro ? def.puroRespawn : OUTSIDE_RESPAWN_TICKS), CAUGHT_TICKS);
}

function inPuroPuro(player) {
  const x = player.getLocation().getX(), y = player.getLocation().getY();
  return x >= 2560 && x <= 2623 && y >= 4288 && y <= 4351;
}

function release({ player, itemId }) {
  const def = H.data.butterflies.find(c => c.jar === itemId);
  if (!def) return false;
  if (exchange(player, [[itemId, 1]], [[H.core.ItemIdentifiers.BUTTERFLY_JAR, 1]])) {
    bonus(player, def); player.sendMessage("You release the butterfly.");
  }
  return true;
}

function bonus(player, def) {
  if (def.boost === "restore") {
    for (const skill of H.core.Skill.values()) {
      if ([H.core.Skill.HITPOINTS, H.core.Skill.PRAYER].includes(skill)) continue;
      const skills = player.getSkillManager(), max = skills.getMaxLevel(skill), current = skills.getCurrentLevel(skill);
      if (current < max) skills.setCurrentLevels(skill, Math.min(max, current + 6 + Math.floor((max - current) * 0.2)));
    }
    const skills = player.getSkillManager(), hp = H.core.Skill.HITPOINTS;
    skills.setCurrentLevels(hp, Math.min(skills.getMaxLevel(hp), skills.getCurrentLevel(hp) + 8));
    return;
  }
  const skills = player.getSkillManager(), max = skills.getMaxLevel(def.boost), current = skills.getCurrentLevel(def.boost);
  if (def.boost === H.core.Skill.PRAYER) skills.setCurrentLevels(def.boost, Math.min(max, current + 22));
  else if (def.boost === H.core.Skill.HITPOINTS) skills.setCurrentLevels(def.boost, Math.min(max, current + 8));
  else boostSkill(player, def.boost, 4, 0.15);
}

function boost(event) {
  const def = H.data.butterflies.find(c => c.jar === event.itemId);
  if (!def) return;
  event.handled = true;
  const { player, target } = event;
  if (!nearby(player, target) || target.getAttribute("accept-aid") === false || target.getHitpoints() <= 0
    || !exchange(player, [[def.jar, 1]], [[H.core.ItemIdentifiers.BUTTERFLY_JAR, 1]])) return;
  bonus(target, def);
  share(target, def, player);
  target.sendMessage("A butterfly restores your vigour.");
}

/** In a multicombat area up to three other players within two tiles of `centre` who accept aid get the same bonus. */
function share(centre, def, user = null) {
  if (!H.api.getAreaManager().inMulti(centre)) return;
  const others = H.core.World.getNearbyPlayersForUpdate(centre).filter(p => p !== centre && p !== user
    && nearby(centre, p, 2) && p.getAttribute("accept-aid") !== false && p.getHitpoints() > 0);
  for (let i = 0; i < 3 && others.length; i++) bonus(others.splice(roll(0, others.length - 1), 1)[0], def);
}

// Wiki (Hunter's mix and each mix's page): a jarred butterfly or moth mixed with raw hunter meat, two
// doses, each giving the jar's own bonus (Attack, Defence or Strength 4 + 15%; 8 Hitpoints; the
// sunlight moth's restore and 8 Hitpoints; 22 Prayer) to the drinker and, in a multicombat area, to
// up to three players within two tiles of them who have Accept Aid on. They share the potions' 3-tick
// delay but add no eating or attack delay (`eatingDelay: false`); the chugging barrel can't store
// them (Wiki: Chugging barrel, `chuggable: false`). Ours: what the last dose leaves
// (the Wiki doesn't say); the butterfly jar the mix was made in.
const MIXES = [
  ["Ruby harvest mix", "RUBY_HARVEST_MIX", "RUBY_HARVEST"],
  ["Sapphire glacialis mix", "SAPPHIRE_GLACIALIS_MIX", "SAPPHIRE_GLACIALIS"],
  ["Snowy knight mix", "SNOWY_KNIGHT_MIX", "SNOWY_KNIGHT"],
  ["Black warlock mix", "BLACK_WARLOCK_MIX", "BLACK_WARLOCK"],
  ["Sunlight moth mix", "SUNLIGHT_MOTH_MIX", "SUNLIGHT_MOTH_2"],
  ["Moonlight moth mix", "MOONLIGHT_MOTH_MIX", "MOONLIGHT_MOTH_2"],
];

// Wiki (Hunter's mix): the raw hunter meats; cooked meats and bird meat do not work.
const MIX_MEATS = ["RAW_WILD_KEBBIT", "RAW_LARUPIA", "RAW_BARB_TAILED_KEBBIT", "RAW_GRAAHK", "RAW_KYATT", "RAW_PYRE_FOX",
  "RAW_SUNLIGHT_ANTELOPE", "RAW_DASHING_KEBBIT", "RAW_MOONLIGHT_ANTELOPE"];
const MIX_MESSAGE = "You mix the meat into the butterfly jar... Don't think too hard about it.";

/**
 * A jarred butterfly or moth used on raw hunter meat, with a pestle and mortar carried, makes its mix, two doses, no
 * skill needed (Wiki: Hunter's mix). It is also a 3-tick skilling-timer delay (Wiki Tick_manipulation: "hunter meat on
 * a jarred butterfly", no level requirement). The missing-pestle line is ours.
 */
function makeMix(event) {
  const I = H.core.ItemIdentifiers;
  const { player, usedItemId, usedWithItemId } = event;
  const meat = MIX_MEATS.map(name => I[name]).find(id => id === usedItemId || id === usedWithItemId);
  if (meat === undefined) return;
  const jarId = meat === usedItemId ? usedWithItemId : usedItemId;
  const mix = MIXES.find(([, , jar]) => I[jar] === jarId);
  if (!mix) return;
  event.handled = true;
  const inventory = player.getInventory();
  if (!inventory.contains(I.PESTLE_AND_MORTAR)) {
    player.sendMessage("You need a pestle and mortar to mix that.");
    return;
  }
  SkillActions.delaySkilling(H.api, player, 3);
  inventory.deleteNumber(jarId, 1);
  inventory.deleteNumber(meat, 1);
  inventory.addItem(new H.core.Item(I[`${mix[1]}_2_`], 1));
  inventory.refreshItems();
  player.sendMessage(MIX_MESSAGE);
}

/** Drink on the hunter's mixes, through the potions plugin's doses and delay ("potions:register"). */
function registerMixes() {
  const I = H.core.ItemIdentifiers;
  for (const [name, key, jar] of MIXES) {
    const def = H.data.butterflies.find(c => c.jar === I[jar]);
    if (!def) continue;
    H.api.emitCustomEvent("potions:register", {
      name, chains: [[I[`${key}_2_`], I[`${key}_1_`]]], emptyItemId: I.BUTTERFLY_JAR, eatingDelay: false, chuggable: false,
      effect: (player) => { bonus(player, def); share(player, def); },
    });
  }
}

/** The crystal impling's elven signet: its row on a league's Boosted drops page, and its 1-in-n. */
const SIGNET_SOURCE = "Crystal impling";
const SIGNET_CHANCE = 128;

function rewards(player, def) {
  const I = H.core.ItemIdentifiers;
  let result;
  if (def.key === "LUCKY") {
    const request = { player, rewards: null };
    H.api.emitCustomEvent("hunter:lucky-loot", request);
    result = request.rewards ?? require("./LuckyLoot.Hunter").roll(player);
    if (!Array.isArray(result) || !result.length) return null;
  } else {
    const rows = tables[def.key].filter(row => row[0] !== "DRAGON_JAVELIN_TIPS" || C.questComplete(player, "monkey_madness_ii"));
    let draw = roll(1, rows.reduce((sum, r) => sum + r[1], 0)), row;
    for (const candidate of rows) { draw -= candidate[1]; if (draw <= 0) { row = candidate; break; } }
    const base = I[row[0]], id = row[4] ? H.core.ItemDefinition.forId(base).getNoteId() : base;
    result = row[0] === null ? [] : [[id, roll(row[2], row[3])]];
    if (def.key === "GOURMET" && roll(1, 500) === 1) result.push([I.GRUBBY_KEY, 1]);
    // The elven signet is 1 in 128 (a league's boosted drops: "drops:chance", source "Crystal impling").
    if (def.key === "CRYSTAL" && roll(1, SIGNET_CHANCE) <= C.dropMultiplier(player, SIGNET_SOURCE, I.ELVEN_SIGNET)) result.push([I.ELVEN_SIGNET, 1]);
  }
  // Content may change the jar's loot before its clue rolls ("hunter:impling-loot", a league relic's doubled notes).
  const request = { player, impling: def.key, rewards: result };
  H.api.emitCustomEvent("hunter:impling-loot", request);
  result = request.rewards;
  const clues = { BABY: [["BEGINNER", 50], ["EASY", 100]], YOUNG: [["BEGINNER", 25], ["EASY", 50]], GOURMET: [["EASY", 25]],
    EARTH: [["MEDIUM", 100]], ESSENCE: [["MEDIUM", 50]], ECLECTIC: [["MEDIUM", 25]], NATURE: [["HARD", 100]],
    MAGPIE: [["HARD", 50]], NINJA: [["HARD", 25]], DRAGON: [["ELITE", 50]], CRYSTAL: [["ELITE", 50]] };
  for (const [tier, denominator] of clues[def.key] ?? []) {
    const id = C.clueItem(player, I[`CLUE_SCROLL_${tier}_`]);
    // Content may make the jar's clue likelier ("hunter:impling-clue-chance", a league relic): 1 in `oneIn`.
    const chance = { player, impling: def.key, tier: tier.toLowerCase(), oneIn: denominator };
    H.api.emitCustomEvent("hunter:impling-clue-chance", chance);
    const oneIn = Number.isInteger(chance.oneIn) && chance.oneIn > 0 ? chance.oneIn : denominator;
    if (roll(1, oneIn) !== 1) continue;
    // A hit the player cannot take is lost; the tier's clue scroll warning mentions it.
    if (C.ownsClue(player, tier)) H.api.emitCustomEvent("treasure-trails:missed-clue", { player, tier: tier.toLowerCase() });
    else result.push([id, 1]);
  }
  return result;
}

/** Receipt events follow the successful exchange, including unjarred catches. */
function receivedRewards(player, def, result) {
  for (const [itemId, amount] of result) {
    H.api.emitCustomEvent("hunter:impling-reward", { player, impling: def.key, itemId });
    // The crystal impling's elven signet, and a lucky impling's clue items (Wiki: they fill their slots).
    H.api.emitCustomEvent("collection-log:obtain", { player, itemId: H.core.ItemDefinition.forId(itemId)?.unNote?.() ?? itemId, amount });
  }
}

function usableJar(item, id) {
  const { Item } = H.core;
  return item?.getId() === id && item.getAmount() === 1 && !item.isPresetItem?.()
    && !item.getMetaValue?.(Item.UNTRADEABLE_META) && !item.getMetaValue?.(Item.UNBANKABLE_META);
}

function loot(event) {
  const def = H.data.implings.find(c => c.jar === event.itemId);
  if (!def) return false;
  const { player, itemId, slot, item } = event;
  const inventory = player.getInventory();
  const held = () => !player.isLeavingWorld?.() && (slot == null ? inventory.contains(itemId)
    : inventory.getItems()[slot] === item && usableJar(item, itemId));
  if (!held()) return true;
  let pending = pendingLoot.get(event.player);
  if (!pending) pendingLoot.set(event.player, pending = new Map());
  if (!pending.has(event.itemId)) {
    const result = rewards(event.player, def);
    if (!result) return true;
    // Content may keep the jar whole ("hunter:jar-kept", a league relic); one in ten breaks otherwise.
    const jar = { player: event.player, kept: roll(1, 10) !== 1 };
    H.api.emitCustomEvent("hunter:jar-kept", jar);
    if (jar.kept) result.push([H.core.ItemIdentifiers.IMPLING_JAR, 1]);
    pending.set(event.itemId, result);
  }
  const result = pending.get(event.itemId);
  if (!held()) return true;
  if (exchange(player, [[itemId, 1]], result, slot == null)) {
    if (slot != null) {
      inventory.deleteAtSlot(slot, 1, false);
      for (const [id, amount] of result) inventory.adds(id, amount);
      inventory.refreshItems();
    }
    pending.delete(event.itemId);
    receivedRewards(event.player, def, result);
  } else event.player.getInventory().full();
  return true;
}

function equipment(event) {
  if (hasFalcon(event.player) && [H.core.Equipment.WEAPON_SLOT, H.core.Equipment.SHIELD_SLOT, H.core.Equipment.HANDS_SLOT].includes(event.slot)) {
    event.allow = false; event.player.sendMessage("Return your falcon to Matthias first.");
  }
}

/**
 * A falconer who logged out on the grounds still has the glove on (rsprox 243/920733 and 13 more). It is only ever
 * worn: one in the inventory or the bank goes back to Matthias.
 */
function login({ player }) {
  if (hasFalcon(player)) gloved.add(player);
  const I = H.core.ItemIdentifiers;
  const isGlove = (item) => item && [I.FALCONERS_GLOVE, I.FALCONERS_GLOVE_2].includes(item.getId());
  const inventory = player.getInventory();
  if (inventory.getItems().some(isGlove)) {
    for (const id of [I.FALCONERS_GLOVE, I.FALCONERS_GLOVE_2]) inventory.deleteNumber(id, inventory.getAmount(id));
    inventory.refreshItems();
  }
  for (const [tab, bank] of player.getBanks().entries()) {
    if (!bank || tab === H.core.Bank.BANK_SEARCH_TAB_INDEX) continue;
    for (let slot = bank.getItems().length - 1; slot >= 0; slot--) {
      if (isGlove(bank.getItems()[slot])) bank.removeSlot(slot);
    }
  }
}

function onGrounds(player) {
  const p = player.getLocation();
  return p.getZ() === 0 && p.getX() >= 2360 && p.getX() <= 2399 && p.getY() >= 3570 && p.getY() <= 3620;
}

/** Off the grounds the falcon goes back. Runs as a teleport lands, for the line on that tick, and every tick for the rest. */
function leaveGrounds({ player }) {
  if (!gloved.has(player)) return;
  if (!hasFalcon(player)) gloved.delete(player);
  else if (!onGrounds(player)) flyBack(player);
}

function flyBack(player) {
  cleanup({ player });
  player.sendMessage(LEFT_GROUNDS_MESSAGE);
}

/** Before a death sorts the player's items: the glove and falcon are Matthias'. The line is ours, as for walking out. */
function died({ player }) {
  if (hasFalcon(player)) flyBack(player);
}

/**
 * A logout on the grounds keeps the glove on. A falcon on its catch leaves it with its line (rsprox 7d7d54a6 t456) and
 * the glove stays empty, as in 243/923435. Ours: one in the air is back on the glove.
 */
function logout({ player }) {
  releaseButterflyClaims(player);
  if (!hasFalcon(player) || !onGrounds(player) || player.getHitpoints() <= 0) { cleanup({ player }); return; }
  const inAir = flights.has(player) || returning.has(player);
  cancelFlight(player);
  returning.delete(player);
  for (const state of [...caught.values()]) {
    if (state.player !== player) continue;
    player.sendMessage(LOST_PREY_MESSAGE);
    removeFalcon(state, true);
  }
  if (inAir) gloves(player, H.core.ItemIdentifiers.FALCONERS_GLOVE_2);
  gloved.delete(player);
}

function process() {
  for (const npc of [...butterflyClaims.keys()]) {
    if (!npc.isRegistered() || H.hidden.has(npc)) butterflyClaims.delete(npc);
    else claimHolder(npc);
  }
  for (const player of gloved) leaveGrounds({ player });
  const I = H.core.ItemIdentifiers;
  for (const [player, flight] of flights) {
    if (H.tick < flight.due) continue;
    flights.delete(player);
    const { npc, def, area, reservation } = flight;
    if (H.reserved.get(npc) === reservation) H.reserved.delete(npc);
    const restoreGlove = () => { if (hasFalcon(player)) gloves(player, I.FALCONERS_GLOVE_2); };
    if (!active(player) || !hasFalcon(player) || player.getPrivateArea() !== area
      || !npc.isRegistered() || !npc.isVisible() || npc.getHitpoints() <= 0 || npc.isDyingFunction() || H.hidden.has(npc)) {
      restoreGlove();
      continue;
    }
    const falcon = H.api.spawnNpc({ id: def.falcon, x: npc.getLocation().getX(), y: npc.getLocation().getY(),
      z: npc.getLocation().getZ(), wanderRadius: 0, owner: player, ownerOnly: true });
    if (!falcon) { restoreGlove(); continue; }
    if (area) falcon.setArea(area);
    falcon.getMovementQueue().setBlockMovement(true);
    falcon.untargetable = true;
    const state = { falcon, player, def, due: H.tick + FALCON_EXPIRY_TICKS };
    falcons.set(player, state); caught.set(falcon, state);
    hide(npc, 10, 0);
    pointAtFalcon(state);
    sendFalconOverlayTimer(player, falcon);
    player.getPacketSender().sendSound(FALCON_CATCH_SOUND, 1, 0);
    spam(player, CATCH_MESSAGE);
  }
  for (const [player, due] of returning) {
    if (H.tick < due) continue;
    returning.delete(player);
    if (active(player) && hasFalcon(player)) {
      gloves(player, I.FALCONERS_GLOVE_2);
      spam(player, MISS_MESSAGE);
    }
  }
  for (const state of caught.values()) {
    if (H.tick < state.due && state.falcon.isRegistered()) continue;
    const lost = H.tick >= state.due;
    if (lost) state.player.sendMessage(LOST_PREY_MESSAGE);
    removeFalcon(state, lost);
  }
}

function cleanup({ player }) {
  releaseButterflyClaims(player);
  cancelFlight(player);
  returning.delete(player);
  for (const state of [...caught.values()]) if (state.player === player) removeFalcon(state);
  if (hasFalcon(player)) gloves(player, -1);
}

module.exports = { catchNpc, hire, dialogueLend, dialogueReturn, matthiasVariant, retrieve, release, boost, registerMixes, makeMix, loot, rewards, equipment, login, logout, leaveGrounds, died, process, cleanup };
