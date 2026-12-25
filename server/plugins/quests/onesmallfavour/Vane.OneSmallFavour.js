/**
 * The Seers' Village weather vane (osf_weathervane, multiloc 5811 at 2702,3476,3), as the capture plays it:
 *   Look: "It looks pretty broken!" in the chat (t5897).
 *   Search at 175: the messagebox naming the broken parts, 176 on the click (t5903).
 *   A hammer on it at 176: "You give the structure a good solid whack..."; 177 once it is continued (t5916-5918).
 *   Search at 177: the three parts in three objectboxes, 180 once the third is continued (t5925-5929); with fewer
 *     than three free slots the Wiki's refusal box. Searched again: "You can find nothing interesting here..." (t5944).
 *   A broken part on an anvil: the smithing animation, the bar the part needs, the fixed part's objectbox (t6086-6105).
 *   A fixed part on the vane: its varbit (253 pillar, 254 directionals, 255 ornament) and its objectbox; after the
 *     third, 185 and weathervanefixed (258) as that box is continued, then "You fix the last part..." (t6157-6168).
 * The bars (bronze for the ornament, iron for the directionals, steel for the pillar) are the Wiki's; the capture
 * shows one inventory slot emptied with each fix.
 * The roof: this cache has no upper end for the ladder at 2715,3472,1 or lower end for the trapdoor above it, so the
 * climb between them is linked here.
 */
module.exports = function attachVane(api, osf) {
  const { STAGE, BIT, ITEM, LOC, PAGE, state, has, owns, add, take } = osf;
  const { Location, Animation, ObjectDefinition, Skill } = api.core;
  const ROOF_AGILITY = 36;
  const REPAIR_SMITHING = 30;
  const { startTranscript } = require("../QuestRuntime");

  const B = "heading-back-to-complete-the-favours-farsight-weather-vane-";
  const SMITHING_ANIMATION = 898; // human_smithing (t6086)
  const HAMMER_ANIMATION = 1755; // human_hammer_hit, with brassclash2 (1976) delayed 15; the box a tick later (t5915, t6157)
  const HAMMER_SOUND = 1976;
  const VANE_ANIMATION = 1733; // the vane's loc animation as it is fixed, with fix_weathervane (1725) (t6168)
  const VANE_SOUND = 1725;
  const VANE_LOC = { id: 5811, x: 2702, y: 3476, z: 3, type: 10, face: 0 };
  function hammer(player, then) {
    player.performAnimation(new Animation(HAMMER_ANIMATION));
    player.getPacketSender().sendSound(HAMMER_SOUND, 255, 15);
    osf.later(player, 1, then);
  }
  const PARTS = [
    { name: "pillar", broken: ITEM.BROKEN_PILLAR, fixed: ITEM.PILLAR, bar: ITEM.STEEL_BAR, barName: "a steel bar", bit: BIT.VANE_PILLAR },
    { name: "directionals", broken: ITEM.BROKEN_DIRECTIONALS, fixed: ITEM.DIRECTIONALS, bar: ITEM.IRON_BAR, barName: "an iron bar", bit: BIT.VANE_DIRECTIONALS },
    { name: "ornament", broken: ITEM.BROKEN_ORNAMENT, fixed: ITEM.ORNAMENT, bar: ITEM.BRONZE_BAR, barName: "a bronze bar", bit: BIT.VANE_ORNAMENT },
  ];
  const LADDER_TILE = new Location(2715, 3472, 1);
  const TRAPDOOR_TILE = new Location(2715, 3472, 3);
  const ROOF_TILE = new Location(2714, 3472, 3);
  const BELOW_TILE = new Location(2714, 3472, 1); // t6183

  const fitted = (player, part) => state.bit(player, part.bit) === 1;
  const vaneComplete = (player) => PARTS.every((part) => fitted(player, part));
  /** A part neither fitted nor carried, broken or fixed: Phantuwti's 1,000-coin spares (the Wiki's recovery). */
  const vanePartsLost = (player) => PARTS.some((part) => !fitted(player, part) && !owns(player, part.broken) && !owns(player, part.fixed));

  function regrantVaneParts(player) {
    for (const part of PARTS) {
      if (!fitted(player, part) && !owns(player, part.broken) && !owns(player, part.fixed)) add(player, part.broken);
    }
  }

  const play = (player, variant) => startTranscript(api, player, osf.NPC.FARSIGHT, PAGE, variant);
  const resolvedId = (event) => event.definition?.getId?.() ?? ObjectDefinition.forPlayer?.(event.objectId, event.player)?.getId?.() ?? event.objectId;
  const isVane = (event) => LOC.WEATHERVANES.has(event.objectId) || LOC.WEATHERVANES.has(resolvedId(event));

  function lookVane(event) {
    if (!isVane(event) || state.getStage(event.player) < STAGE.SHOW_VANE || state.getStage(event.player) >= STAGE.VANE_FIXED) return false;
    event.handled = true;
    play(event.player, `${B}looking`);
    return true;
  }

  function searchVane(event) {
    const { player } = event;
    const stage = state.getStage(player);
    if (!isVane(event) || stage < STAGE.SHOW_VANE || stage >= STAGE.VANE_FIXED) return false;
    event.handled = true;
    if (stage <= STAGE.VANE_SEARCHED) {
      state.advance(player, STAGE.SHOW_VANE, STAGE.VANE_SEARCHED);
      play(player, `${B}searching`);
    } else if (stage === STAGE.VANE_LOOSENED) {
      play(player, `${B}searching-after-loosening-its-parts`);
    } else {
      play(player, `${B}searching-after-retrieving-its-parts`);
    }
    return true;
  }

  /** Message steps of the vane's sections: the parts handed over, and the stage the last box moves to. */
  function onMessage(event) {
    const { player, stepId } = event;
    const after = (action) => {
      const previous = event.after;
      event.after = () => { previous?.(); action(); };
    };
    if (stepId === "p9lJYE") after(() => state.advance(player, STAGE.VANE_SEARCHED, STAGE.VANE_LOOSENED));
    else if (stepId === "LFXwI8") add(player, ITEM.BROKEN_ORNAMENT);
    else if (stepId === "tGR6yI") add(player, ITEM.BROKEN_DIRECTIONALS);
    else if (stepId === "YS3u_-") {
      add(player, ITEM.BROKEN_PILLAR);
      after(() => state.advance(player, STAGE.VANE_LOOSENED, STAGE.VANE_PARTS));
    } else if (stepId === "pCW_ta") {
      // Shown after the third part's box (t6168): the vane's own animation. 185 came with the third fitting.
      const location = new Location(VANE_LOC.x, VANE_LOC.y, VANE_LOC.z);
      player.getPacketSender().sendObjectAnimation({
        getId: () => VANE_LOC.id, getLocation: () => location, getType: () => VANE_LOC.type, getFace: () => VANE_LOC.face,
      }, new Animation(VANE_ANIMATION));
      player.getPacketSender().sendSound(VANE_SOUND, 255, 0);
    }
  }

  function onItemOnObject(event) {
    const { player, itemId } = event;
    const stage = state.getStage(player);
    if (itemId === ITEM.HAMMER && isVane(event)) {
      if (stage !== STAGE.VANE_SEARCHED) return false;
      event.handled = true;
      hammer(player, () => play(player, `${B}using-a-hammer-to-loosen-its-parts`));
      return true;
    }
    const broken = PARTS.find((part) => part.broken === itemId);
    const name = ObjectDefinition.forId(resolvedId(event))?.getName?.();
    if (broken && typeof name === "string" && /anvil/i.test(name)) {
      if (stage < STAGE.VANE_PARTS) return false;
      event.handled = true;
      if (!has(player, ITEM.HAMMER)) {
        player.sendMessage("You need a hammer to work the metal with."); // the game's anvil refusal
        return true;
      }
      // Wiki (One Small Favour, Seers' Village): Smithing 30, boostable, to repair the weathervane. The refusal is ours.
      if (player.getSkillManager().getCurrentLevel(Skill.SMITHING) < REPAIR_SMITHING) {
        player.sendMessage(`You need a Smithing level of ${REPAIR_SMITHING} to repair the ${broken.name}.`);
        return true;
      }
      if (!take(player, broken.bar, 1)) {
        player.sendMessage(`You need ${broken.barName} to repair the ${broken.name}.`); // Ours: no capture lacks the bar
        return true;
      }
      take(player, broken.broken, 1);
      add(player, broken.fixed);
      player.performAnimation(new Animation(SMITHING_ANIMATION));
      osf.pendingPart.set(player, broken.name);
      play(player, `${B}fixing-the-parts`);
      return true;
    }
    const part = PARTS.find((entry) => entry.fixed === itemId);
    if (part && isVane(event)) {
      if (stage !== STAGE.VANE_PARTS || fitted(player, part)) return false;
      event.handled = true;
      take(player, part.fixed, 1);
      state.setBit(player, part.bit);
      // t6168 sets 185 as the "last part" box is continued; here it is set with the third fitting, so an Escape or a
      // logout before that box cannot leave every part fitted at 180 with nothing left to use (as the lights do).
      if (vaneComplete(player)) {
        state.advance(player, STAGE.VANE_PARTS, STAGE.VANE_FIXED);
        state.setBit(player, BIT.VANE_FIXED);
      }
      osf.pendingPart.set(player, part.name);
      hammer(player, () => play(player, `${B}repairing-the-weather-vane`));
      return true;
    }
    return false;
  }

  const atTile = (location, tile) => location && location.x === tile.getX() && location.y === tile.getY() && location.z === tile.getZ();

  function climbRoofLadder(event) {
    if (resolvedId(event) !== LOC.ROOF_LADDER || !atTile(event.location ?? event.object?.getLocation?.(), LADDER_TILE)) return false;
    event.handled = true;
    // Wiki (One Small Favour, Seers' Village): Agility 36, boostable, to climb the ladder. The refusal is ours.
    if (event.player.getSkillManager().getCurrentLevel(Skill.AGILITY) < ROOF_AGILITY) {
      event.player.sendMessage(`You need an Agility level of ${ROOF_AGILITY} to climb this ladder.`);
      return true;
    }
    event.player.moveTo(ROOF_TILE);
    return true;
  }

  function descendRoofTrapdoor(event) {
    if (resolvedId(event) !== LOC.ROOF_TRAPDOOR || !atTile(event.location ?? event.object?.getLocation?.(), TRAPDOOR_TILE)) return false;
    event.handled = true;
    event.player.moveTo(BELOW_TILE);
    return true;
  }

  api.onObjectInteraction("Weathervane", { Look: lookVane, Search: searchVane });
  api.onObjectInteraction("Ladder", { "Climb-up": climbRoofLadder });
  api.onObjectInteraction("Trapdoor", { "Climb-down": descendRoofTrapdoor });

  Object.assign(osf, { vaneComplete, vanePartsLost, regrantVaneParts, lookVane, searchVane, PARTS });
  osf.chain("onMessage", onMessage);
  osf.chain("onItemOnObject", onItemOnObject);
};
