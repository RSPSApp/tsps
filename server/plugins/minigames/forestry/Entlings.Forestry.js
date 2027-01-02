/**
 * Entlings, as recorded (rsprox 237/01104, 227/01723, 237/01098; forestry.json `entlings`):
 * - five entlings appear by the tree with sound 7533 at each, and wander, each calling for a cut
 *   every 4-7 ticks on its own, the first 2-5 ticks after it appears ("Short on top!", "Breezy at the back!", "Short back and sides!",
 *   "A leafy mullet!");
 * - Prune asks "Which area of the entling would you like to prune?" (Top / Back / Sides /
 *   Cancel); Prune-top, Prune-back and Prune-sides cut at once: the pruning seq, synth 2440 and
 *   "You prune the entling.", the bark the tick after;
 * - the tick after its last cut an entling turns into the pruned one with spotanim 2571 and sound
 *   7553, and thanks the player ("That feels better! Thanks!");
 * - pruning it again ("Hey, my cut is perfect, leave it alone!") or the wrong cut ("Woah, that's
 *   not the cut I asked for!") stuns the tick after the click: seq 848, spotanim 254 at height 124,
 *   synths 2565, 2727 and 7547, the entling's chathead scared (chatscared1);
 * - "Almost time to go!" at 155 ticks, and the next call 3-6 ticks after it, whenever the last one was; at 199 a last call from any that is due one, the despawn seq, map_anim 2369 and sound 7540 at each,
 *   gone the tick after; three ticks after the despawn "Well done, you've given N entlings
 *   haircuts! The entlings have left you a gift..." with synth 7531, and the bark and leaves the
 *   tick after that.
 * Wiki: a leafy mullet is top and sides; 4-5 bark a prune, 0.5 x Woodcutting and 0.2 x Fletching
 * level in XP; 25 bark, 4 leaves and 3 x level Woodcutting XP for each fully pruned entling; a
 * 3 s stun. Calibrated: 10-20 prunes an entling, split over the areas it wants; how far they
 * wander. The leaves go in a carried or worn Forestry kit, as live, else the pack.
 * Egg nest (Wiki: Forestry, 20% for each fully pruned entling, 100% for all five, on the ground): recorded with
 * the haircuts line, owner-only, near the player, despawning after 200 ticks (227/01723.txt:124757, 237/01104.txt:100079).
 * Loot tracker (script 7192 with the entling, gathering_event_entlings_npc_01): each prune's bark under its own key
 * (237/01098.txt), and the gift's nest, bark and leaves under one key over its two ticks (237/01104.txt ticks 6386-6387).
 */
const Common = require("./Common.Forestry");
const Spawns = require("./Spawns.Forestry");

const E = () => Common.data.entlings;
/** Entling events now on the map. */
const events = new Set();

function start(site) {
  const entlings = E();
  const tiles = Common.freeTiles(site, site.location, entlings.range, site.size);
  if (tiles.length < entlings.count) return null;
  const event = { site, entlings: [], elapsed: 0, haircuts: new Map(), over: false };
  for (let i = 0; i < entlings.count; i++) {
    const [say, areas] = Common.pick(entlings.requests);
    const total = Common.randomInt(...entlings.prunes);
    const needs = Object.fromEntries(areas.map((area, n) => [area, n === 0 ? Math.ceil(total / areas.length) : Math.floor(total / areas.length)]));
    const npc = Common.spawnNpc(entlings.npcs.entling, tiles[i], entlings.graphics.spawn, entlings.wander);
    Common.animate(npc, entlings.seqs.spawn);
    Common.areaSound(tiles[i], entlings.sounds.spawn, entlings.sounds.radius);
    event.entlings.push({ npc, say, needs, helpers: new Set(), pruned: false, nextSay: Common.randomInt(...entlings.firstSayTicks) });
  }
  events.add(event);
  Common.every(() => tick(event));
  return event;
}

function tick(event) {
  if (event.over) return false;
  event.elapsed++;
  const { lifeTicks, warnAt, sayTicks, sayAfterWarnTicks } = E();
  for (const entling of event.entlings) {
    if (event.elapsed === warnAt) {
      entling.npc.forceChat?.(Common.message("almostGo"));
      entling.nextSay = event.elapsed + Common.randomInt(...sayAfterWarnTicks);
    } else if (!entling.pruned && event.elapsed >= entling.nextSay) {
      entling.npc.forceChat?.(entling.say);
      entling.nextSay = event.elapsed + Common.randomInt(...sayTicks);
    }
  }
  if (event.elapsed >= lifeTicks) {
    end(event);
    return false;
  }
  return true;
}

function end(event) {
  event.over = true;
  events.delete(event);
  const entlings = E();
  for (const entling of event.entlings) {
    const at = entling.npc.getLocation();
    Common.animate(entling.npc, entlings.seqs.despawn);
    Common.areaSound(at, entlings.sounds.leave, entlings.sounds.radius);
    Common.tileGraphic(at, entlings.graphics.leave);
  }
  Common.later(1, () => event.entlings.forEach((e) => Common.removeNpc(e.npc)));
  Common.later(entlings.rewardTicks, () => haircuts(event));
  Spawns.ended(event);
}

/** The haircuts line, and the gift the tick after. */
function haircuts(event) {
  const entlings = E();
  for (const [player, count] of event.haircuts) {
    if (count <= 0 || !player.isRegistered?.() || !Spawns.eligible(event, player)) continue;
    player.sendMessage(Common.message("haircuts", { count }));
    Common.sound(player, entlings.sounds.haircuts);
    const key = Common.lootKey(player);
    // No egg nest on a free-to-play world (Wiki: Forestry, "as long as eligible members prune"; Bird nest, "members only").
    const nest = Math.random() < count * entlings.nestChancePerEntling ? Common.pick(entlings.eggNests) : null;
    if (nest !== null && !Common.membersOnly(nest)) {
      Common.drop(player, nest, 1, entlings.nestDespawnTicks);
      Common.track(player, entlings.npcs.entling, [[nest, 1]], key);
    }
    Common.later(1, () => gift(event, player, count, key));
  }
}

function gift(event, player, count, key) {
  if (!player.isRegistered?.()) return;
  const entlings = E();
  const bark = Common.bark(player, entlings.barkPerEntling * count, true);
  // Wiki (Friendly Ent): the six leaf tiers at 1/6 each; recorded: entlings at an oak gave maple leaves (227/01723.txt:124792).
  const tiers = Object.keys(Common.data.leaves);
  const leaves = tiers[Common.randomInt(0, tiers.length - 1)];
  const amount = entlings.leavesPerEntling * count;
  const loot = [[Common.data.items.bark, bark]];
  // Wiki (Forestry): "Members will additionally receive a random assortment of tree leaves".
  if (!Common.membersOnly(Common.data.leaves[leaves])) {
    Common.award(player, Common.data.leaves[leaves], amount);
    player.sendMessage(Common.message("leaves", { amount, leaves }));
    loot.push([Common.data.leaves[leaves], amount]);
  }
  Common.track(player, entlings.npcs.entling, loot, key);
  Common.xp(player, "WOODCUTTING", entlings.xp.bonusPerLevel * Common.level(player, "WOODCUTTING") * count);
}

function entlingOf(npc) {
  for (const event of events) {
    const entling = event.entlings.find((e) => e.npc === npc);
    if (entling) return { event, entling };
  }
  return null;
}

/** The tick after the click: the entling's scared line, the shove and the stun. */
function stun(player, entling, line, say = null) {
  const { seqs, graphics, sounds, chatheads, stunTicks, npcs } = E();
  player.getMovementQueue?.().reset?.();
  Common.later(1, () => {
    Common.chat(player, entling.pruned ? npcs.pruned : npcs.entling, [["npc", line, chatheads.chatscared1]]);
    if (say) entling.npc.forceChat?.(say);
    Common.animate(player, seqs.stunned);
    player.performGraphic?.(new Common.core.Graphic(graphics.stun, 0, graphics.stunHeight));
    for (const id of sounds.stun) Common.sound(player, id);
    player.getMovementQueue?.().reset?.();
    player.getTimers?.().registers?.(Common.core.TimerKey.STUN, stunTicks);
  });
}

function prune(player, event, entling, area) {
  if (event.over || player.getTimers?.().has?.(Common.core.TimerKey.STUN)) return;
  const entlings = E();
  if (Common.distance(player.getLocation(), entling.npc.getLocation()) > 1) return;
  if (Common.busy(player, entlings.actionTicks)) return;
  if (entling.pruned) {
    stun(player, entling, Common.message("leaveAlone"), Common.message("leaveAloneSay"));
    return;
  }
  if (!(entling.needs[area] > 0)) {
    stun(player, entling, Common.message("wrongCut"));
    return;
  }
  player.setPositionToFace?.(entling.npc.getLocation());
  Common.animate(player, entlings.seqs.prune);
  Common.sound(player, entlings.sounds.prune);
  Common.spam(player, Common.message("prune"));
  entling.needs[area]--;
  entling.helpers.add(player);
  if (Spawns.eligible(event, player)) {
    const amount = Common.randomInt(...entlings.bark);
    Common.later(1, () => Common.track(player, entlings.npcs.entling, [[Common.data.items.bark, Common.bark(player, amount)]]));
    Common.xp(player, "WOODCUTTING", entlings.xp.woodcutting * Common.level(player, "WOODCUTTING"));
    Common.xp(player, "FLETCHING", entlings.xp.fletching * Common.level(player, "FLETCHING"));
    // `forestry:entling-pruned` { player }: a cut the entling wanted (a league's "Give an entling a haircut").
    Common.api.emitCustomEvent("forestry:entling-pruned", { player });
  } else {
    Common.xp(player, "WOODCUTTING", 1);
  }
  if (Object.values(entling.needs).every((left) => left <= 0)) {
    entling.pruned = true;
    for (const helper of entling.helpers) event.haircuts.set(helper, (event.haircuts.get(helper) ?? 0) + 1);
    Common.later(1, () => transform(event, entling));
  }
}

/** Fully pruned: the tick after the last cut it turns, with a puff and its thanks. */
function transform(event, entling) {
  if (event.over) return;
  const { npcs, graphics, sounds, thanks } = E();
  entling.npc.setNpcTransformationId?.(npcs.pruned);
  entling.npc.performGraphic?.(new Common.core.Graphic(graphics.spawn));
  Common.areaSound(entling.npc.getLocation(), sounds.pruned, sounds.radius);
  entling.npc.forceChat?.(Common.pick(thanks));
}

function direct(area) {
  return ({ player, npc }) => {
    const found = entlingOf(npc);
    if (!found) return false;
    prune(player, found.event, found.entling, area);
    return true;
  };
}

/** Prune: the recorded menu, then the cut chosen. */
function choose({ player, npc }) {
  const found = entlingOf(npc);
  if (!found) return false;
  const pick = (area) => () => prune(player, found.event, found.entling, area);
  Common.api.sendMultiChatboxPrompt(player, Common.message("pruneMenu"),
    "Top", pick("top"), "Back", pick("back"), "Sides", pick("sides"), "Cancel", () => {});
  return true;
}

function attachEntlings(api) {
  Spawns.registerEvent("entlings", { start });
  const ops = { Prune: choose, "Prune-top": direct("top"), "Prune-back": direct("back"), "Prune-sides": direct("sides") };
  api.onNpcInteraction("Entling", ops);
  api.onNpcInteraction("Pruned Entling", ops);
}

module.exports = { attachEntlings, start, prune, events };
