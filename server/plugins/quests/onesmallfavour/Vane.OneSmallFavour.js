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
const { hammerIds, holdsHammer, holdsImcandoHammer } = require("../../items/Hammers");

module.exports = function attachVane(api, osf) {
  const { STAGE, BIT, ITEM, LOC, state, has, owns, add, take } = osf;
  const { Location, Animation, Item, ObjectDefinition, Skill } = api.core;
  const ROOF_AGILITY = 36;
  const REPAIR_SMITHING = 30;
  /**
   * The pillar and the directionals pay Smithing XP the first time they are mended, the ornament none: the recordings show 333
   * and 333 (c5626bac t673, t696), 334 and 333 (7f3bb30e t4425, t4443). Inferred: a third of 1,000 each. Which are paid is
   * kept apart from varp 417, where the pillar's bit may be there already from a second topaz bought.
   */
  const REPAIR_XP = 333.3;
  const REPAIRS_PAID_ATTRIBUTE = "one-small-favour:repairs-paid";
  api.persistAttribute(REPAIRS_PAID_ATTRIBUTE, 0);

  const B = "heading-back-to-complete-the-favours-farsight-weather-vane-";
  const SMITHING_ANIMATION = 898; // human_smithing (t6086)
  const HAMMER_ANIMATION = 1755; // human_hammer_hit, with brassclash2 (1976) delayed 15; the box a tick later (t5915, t6157)
  const IMCANDO_HAMMER_ANIMATION = 8915; // the cache's human_hammer_hit_imcando_hammer
  const HAMMER_SOUND = 1976;
  const REACH_ANIMATION = 828; // human_reachforladder
  const VANE_ANIMATION = 1733; // the vane's loc animation as it is fixed, with fix_weathervane (1725) (t6168)
  const VANE_SOUND = 1725;
  const VANE_LOC = { id: 5811, x: 2702, y: 3476, z: 3, type: 10, face: 0 };
  /** Player -> what they are doing here that is not done yet; a second click meanwhile does nothing. */
  const work = new WeakMap();
  const working = (player) => work.has(player) && !work.get(player).over;
  /** What comes a tick after the action, for a player still where they did it, with nothing else opened meanwhile. */
  function afterwards(player, then) {
    const at = player.getLocation().clone();
    const hold = osf.holds.begin(player, { keeps: () => at.equals(player.getLocation()) });
    work.set(player, hold);
    osf.later(player, 1, () => {
      if (osf.holds.lost(hold)) return osf.holds.end(hold);
      osf.holds.finish(hold);
      return then();
    });
  }
  function hammer(player, then) {
    player.performAnimation(new Animation(holdsImcandoHammer(api.core, player) ? IMCANDO_HAMMER_ANIMATION : HAMMER_ANIMATION));
    player.getPacketSender().sendSound(HAMMER_SOUND, 255, 15);
    afterwards(player, then);
  }
  const PARTS = [
    { name: "pillar", broken: ITEM.BROKEN_PILLAR, fixed: ITEM.PILLAR, bar: ITEM.STEEL_BAR, barName: "a steel bar", bit: BIT.VANE_PILLAR, repaired: BIT.PILLAR_REPAIRED },
    { name: "directionals", broken: ITEM.BROKEN_DIRECTIONALS, fixed: ITEM.DIRECTIONALS, bar: ITEM.IRON_BAR, barName: "an iron bar", bit: BIT.VANE_DIRECTIONALS, repaired: BIT.DIRECTIONALS_REPAIRED },
    { name: "ornament", broken: ITEM.BROKEN_ORNAMENT, fixed: ITEM.ORNAMENT, bar: ITEM.BRONZE_BAR, barName: "a bronze bar", bit: BIT.VANE_ORNAMENT },
  ];
  const LADDER_TILE = new Location(2715, 3472, 1);
  const TRAPDOOR_TILE = new Location(2715, 3472, 3);
  const ROOF_TILE = new Location(2714, 3472, 3);
  const BELOW_TILE = new Location(2714, 3472, 1); // t6183

  /** "You fix the <part> into the weather vane." */
  const FITTED_BOXES = new Set(["d7iIGS", "5Oxk_Y", "YmddNA"]);

  const canRepair = (player) => player.getSkillManager().getCurrentLevel(Skill.SMITHING) >= REPAIR_SMITHING;
  const fitted = (player, part) => state.bit(player, part.bit) === 1;
  const vaneComplete = (player) => PARTS.every((part) => fitted(player, part));
  /** A part neither fitted nor carried, broken or fixed: Phantuwti's 1,000-coin spares (the Wiki's recovery). */
  const vanePartsLost = (player) => PARTS.some((part) => !fitted(player, part) && !owns(player, part.broken) && !owns(player, part.fixed));

  /**
   * 185 comes as the third part's own box is continued (c5626bac t777). Ours: a box left any other way, a logout and a login
   * at 180 with every part fitted settle it too, for nothing is left to use on the vane then.
   */
  function settleVane(player) {
    if (state.getStage(player) !== STAGE.VANE_PARTS || !vaneComplete(player)) return;
    state.advance(player, STAGE.VANE_PARTS, STAGE.VANE_FIXED);
    state.setBit(player, BIT.VANE_FIXED);
  }

  function regrantVaneParts(player) {
    for (const part of PARTS) {
      if (!fitted(player, part) && !owns(player, part.broken) && !owns(player, part.fixed)) add(player, part.broken);
    }
  }

  const play = (player, variant) => osf.talks.play(player, osf.NPC.FARSIGHT, variant);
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
    else if (stepId === "YS3u_-") {
      // All three come with 180 as the third box is continued (c5626bac t576): a search left before it gives none of them.
      after(() => {
        if (state.getStage(player) !== STAGE.VANE_LOOSENED || player.getInventory().getFreeSlots() < 3) return;
        for (const part of [ITEM.BROKEN_ORNAMENT, ITEM.BROKEN_DIRECTIONALS, ITEM.BROKEN_PILLAR]) add(player, part);
        state.advance(player, STAGE.VANE_LOOSENED, STAGE.VANE_PARTS);
      });
    } else if (FITTED_BOXES.has(stepId)) after(() => settleVane(player));
    else if (stepId === "ZAlvcR") {
      event.handled = true; // live says nothing after the last box (c5626bac t777-t783)
    } else if (stepId === "pCW_ta") {
      // Shown after the third part's box (t6168): the vane's own animation.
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
    if (hammerIds(api.core).includes(itemId) && isVane(event)) {
      if (stage !== STAGE.VANE_SEARCHED) return false;
      event.handled = true;
      if (working(player)) return true;
      hammer(player, () => play(player, `${B}using-a-hammer-to-loosen-its-parts`));
      return true;
    }
    const broken = PARTS.find((part) => part.broken === itemId);
    const name = ObjectDefinition.forId(resolvedId(event))?.getName?.();
    if (broken && typeof name === "string" && /anvil/i.test(name)) {
      if (stage < STAGE.VANE_PARTS) return false;
      event.handled = true;
      if (working(player)) return true;
      if (!holdsHammer(api.core, player)) {
        player.sendMessage("You need a hammer to work the metal with."); // the game's anvil refusal
        return true;
      }
      // Wiki (One Small Favour, Seers' Village): Smithing 30, boostable, to repair the weathervane. The refusal is ours.
      const tooLow = () => {
        if (canRepair(player)) return false;
        player.sendMessage(`You need a Smithing level of ${REPAIR_SMITHING} to repair the ${broken.name}.`);
        return true;
      };
      if (tooLow()) return true;
      if (!has(player, broken.bar)) {
        player.sendMessage(`You need ${broken.barName} to repair the ${broken.name}.`); // Ours: no capture lacks the bar
        return true;
      }
      // c5626bac t672-t674, t683-t685, t695-t697: the hammering, the part and the bar a tick on, the box a tick after that.
      // The level is asked for again as the part is mended: a boost can run out meanwhile.
      player.performAnimation(new Animation(SMITHING_ANIMATION));
      // The mended part is in the broken one's own slot, the one clicked, in all six repairs.
      const inventory = player.getInventory(), slot = event.itemSlot;
      afterwards(player, () => {
        if (tooLow() || !holdsHammer(api.core, player) || !has(player, broken.bar) || inventory.getItems()[slot]?.getId() !== broken.broken) return;
        take(player, broken.bar, 1);
        inventory.setItem(slot, new Item(broken.fixed, 1)).refreshItems();
        if (broken.repaired !== undefined) {
          const paid = Number(player.getAttribute(REPAIRS_PAID_ATTRIBUTE)) || 0;
          if ((paid & (1 << broken.repaired)) === 0) {
            player.setAttribute(REPAIRS_PAID_ATTRIBUTE, paid | (1 << broken.repaired));
            player.getSkillManager().addExperience(Skill.SMITHING, REPAIR_XP);
          }
          state.setBit(player, broken.repaired);
        }
        afterwards(player, () => {
          osf.pendingPart.set(player, broken.name);
          play(player, `${B}fixing-the-parts`);
        });
      });
      return true;
    }
    const part = PARTS.find((entry) => entry.fixed === itemId);
    if (part && isVane(event)) {
      if (stage !== STAGE.VANE_PARTS || fitted(player, part)) return false;
      event.handled = true;
      if (working(player)) return true;
      take(player, part.fixed, 1);
      state.setBit(player, part.bit);
      osf.pendingPart.set(player, part.name);
      hammer(player, () => play(player, `${B}repairing-the-weather-vane`));
      if (vaneComplete(player)) osf.whenChatCloses(player, () => settleVane(player));
      return true;
    }
    return false;
  }

  const atTile = (location, tile) => location && location.x === tile.getX() && location.y === tile.getY() && location.z === tile.getZ();

  /** Up or down: the reach, and the other floor a tick later (c5626bac t510-t511, t736-t737, 7f3bb30e t4332-t4333, t4389-t4390). */
  function climb(player, to, may = () => true) {
    if (working(player) || !may()) return;
    player.performAnimation(new Animation(REACH_ANIMATION, 10));
    afterwards(player, () => { if (may()) player.moveTo(to); });
  }

  function climbRoofLadder(event) {
    if (resolvedId(event) !== LOC.ROOF_LADDER || !atTile(event.location ?? event.object?.getLocation?.(), LADDER_TILE)) return false;
    event.handled = true;
    // Wiki (One Small Favour, Seers' Village): Agility 36, boostable, to climb the ladder. The refusal is ours.
    // It is asked for again as the player goes up: a boost can run out meanwhile.
    const { player } = event;
    climb(player, ROOF_TILE, () => {
      if (player.getSkillManager().getCurrentLevel(Skill.AGILITY) >= ROOF_AGILITY) return true;
      player.sendMessage(`You need an Agility level of ${ROOF_AGILITY} to climb this ladder.`);
      return false;
    });
    return true;
  }

  function descendRoofTrapdoor(event) {
    if (resolvedId(event) !== LOC.ROOF_TRAPDOOR || !atTile(event.location ?? event.object?.getLocation?.(), TRAPDOOR_TILE)) return false;
    event.handled = true;
    climb(event.player, BELOW_TILE);
    return true;
  }

  api.onObjectInteraction("Weathervane", { Look: lookVane, Search: searchVane });
  api.onObjectInteraction("Ladder", { "Climb-up": climbRoofLadder });
  api.onObjectInteraction("Trapdoor", { "Climb-down": descendRoofTrapdoor });

  Object.assign(osf, { vaneComplete, vanePartsLost, regrantVaneParts, lookVane, searchVane, PARTS });
  osf.chain("onMessage", onMessage);
  osf.chain("onItemOnObject", onItemOnObject);
  osf.chain("onLogout", settleVane);
  osf.chain("onLogin", settleVane);
};
