/**
 * Legends' Quest: the Yommi tree and the jungle's totem poles (stages 25-40).
 *
 * Every text, animation, loc change and tick gap below is the user's capture "Legends' Quest" (rev 243)
 * unless marked Wiki or Ours; the tick numbers are that recording's.
 *
 * - Germinated seeds on fertile soil 2956 (t7717-7723, t7880-7886): baby, sapling four ticks on, the
 *   seed taken two ticks in. Unwatered, the sapling is dead 53 ticks later (t7721 -> t7774).
 * - An axe on the dead sapling (t7820): logs, damaged earth 2957, fertile again 49 ticks on (t7869);
 *   seeds on damaged earth (t7835).
 * - Wiki (Yommi tree seeds) for the chance of planting them well and a failure's first sentence; LostCity's 2004
 *   rebuild (quest_legends.rs2, the same low and high) for the second and for what it costs: the one seed, and the
 *   soil stays as it was.
 * - The bowl of pure water on the sapling (t7887-7893): the bowl used is taken and the empty one comes in the first
 *   free slot (e3c9417b t2117, slot 20 to 14; fa746e61 t7803, slot 2 to 0). Then an axe on the adult, the felled and the trimmed
 *   tree (t7897-7918), Lift (t7921-7922, stage 30), fertile soil 9 ticks on (t7931).
 * - Totem pole 2936 Look (t7976, t8208), the Yommi totem on it before (t8012-8014, stage 32) and after
 *   the fight (e3c9417b t2753-2762, fa746e61 t8247-8263: stage 40, the totem gone from its slot and Gujuo a few tiles
 *   from the player, all on the Continue, or two ticks after the box for a Continue on the first); the pole shown as 2938 or 2937
 *   for 19 ticks (t7976 -> t7995, t8157 -> t8176), in live to bystanders too (fee5a648 t17610-17676, 7b3a2350
 *   t14530-14549), here to this player alone, and refusing everything as 2938 (t7981-7994).
 *
 * The tree is each player's own: it is shown to them alone, and its form and tile are saved.
 */

/** The tree's form (a loc id, 0 for none) and its tile, packed as x << 14 | y. */
const YOMMI_FORM_ATTRIBUTE = "legends-quest:yommi-form";
const YOMMI_TILE_ATTRIBUTE = "legends-quest:yommi-tile";

const SEQ = Object.freeze({ LIFT: 827 /* human_pickupfloor */ });
const RUNE_AXE_TIER = 6; // the Woodcutting plugin's tier of the rune axe

/** Wiki: "Success chance" (low 40, high 243 of 256, from level 1 to 99). */
function plantChance(herblore) {
  const level = Math.max(1, Math.min(99, herblore));
  return (1 + Math.floor((40 * (99 - level)) / 98 + (243 * (level - 1)) / 98 + 0.5)) / 256;
}

const TICKS = Object.freeze({
  SAPLING: 4,
  ROT: 53, // t7721 -> t7774, the sapling. Ours: the same wait for every later form (none was left to rot)
  HEAL_CLEARED: 49, // t7820 -> t7869
  HEAL_LIFTED: 9, // t7922 -> t7931
  POLE: 19, // t7976 -> t7995, t8157 -> t8176
  REPLACED: 2, // t8157 -> t8159 with the Continue at t8158; a later Continue is answered at once (e3c9417b t2762, fa746e61 t8260)
});

/**
 * Where Gujuo steps out once the pole is replaced, from the player. Live varies: (-2, 4) in e3c9417b t2762 and fa746e61 t8260,
 * (3, 2) at t8159 with the player on the same tile as in e3c9417b. Ours: always the one seen twice.
 */
const GUJUO_FROM = Object.freeze([-2, 4]);

const TEXT = Object.freeze({
  PLANT: [
    "You plant the Yommi tree seed in the soil.",
    "It starts to grow at a remarkable rate.",
    "It looks as if this Yommi tree needs to be watered.",
  ],
  PLANTED_WRONG: "You planted the seed incorrectly in the fertile soil. The plant withers and dies.", // Wiki: Yommi tree seeds; LostCity
  NEED_WATER: "You'll need some pure sacred water to feed the tree when it starts growing.", // Wiki: Transcript
  DAMAGED: ["This soil doesn't contain any nutrients at the moment.", "Come back later, when mother nature will have healed it."],
  WATER: [
    "You water the Yommi tree from the Golden Bowl...",
    "It grows at a remarkable rate...",
    "Soon the tree stops growing.",
    "It looks tall enough now to make a good-sized totem pole.",
  ],
  CHOP: ["You prepare to chop the Yommi tree.", "You chop the Yommi tree down."],
  TRIM: ["You professionally wield your axe...", "and trim the branches from the Yommi Tree."],
  CARVE: ["You professionally wield your axe...", "as you carve a wonderful totem pole from the Yommi tree trunk."],
  LIFT: ["This totem pole looks very heavy....", "But you manage to lift it."],
  CLEAR_SAPLING: "You use your axe on the dead sapling Yommi tree.",
  LOGS: "You get some logs.",
  // Ours: the dead sapling's line with the Wiki's examine names of the other dead and rotten forms.
  CLEAR_ADULT: "You use your axe on the dead Yommi tree.",
  CLEAR_FELLED: "You use your axe on the rotten felled Yommi tree.",
  CLEAR_TRIMMED: "You use your axe on the rotten Yommi tree log.",
  CLEAR_TOTEM: "You use your axe on the rotten totem pole.",
  // Ours: the Wiki gives the levels (45 Herblore, 50 Woodcutting), the rune axe and no words for lacking them.
  NO_HERBLORE: "You need a Herblore level of at least 45 to plant the Yommi tree seeds.",
  NO_WOODCUTTING: "You need a Woodcutting level of at least 50 to work the Yommi tree.",
  NO_AXE: "You need a tougher, sharper axe to cut the Yommi tree.",
  NO_ROOM: "You don't have enough room in your inventory to carry the totem pole.",

  POLE_CORRUPT: "This totem pole looks corrupted. You don't like to look at it for too<br>long.",
  POLE_GOOD: "This totem pole is truly awe inspiring. It depicts powerful Karamjan<br>animals. It is very well carved and brings a sense of power and<br>spiritual fulfillment to anyone who looks at it.",
  POLE_SUMMON: "You attempt to replace the corrupted totem pole. A black cloud<br>emanates from the rotten wood, and it slowly coalesces into the dread<br>demon Nezikchened.",
  POLE_REPLACE: "You remove the corrupted totem pole and replace it with the one you<br>carved yourself. As you do so, you feel a lightness in the air, as<br>though the whole jungle were sighing in relief.",
  NOTHING: "Nothing interesting happens.",
});

function register(api, common) {
  const { Skill, Item } = api.core;
  const { STAGE, NPC, ITEM, LOC } = common;

  api.persistAttribute(YOMMI_FORM_ATTRIBUTE, 0);
  api.persistAttribute(YOMMI_TILE_ATTRIBUTE, 0);

  const { ownLocs } = common;
  /** What each form rots into when left alone. */
  const ROTS = new Map([
    [LOC.YOMMI_SAPLING, LOC.YOMMI_SAPLING_DEAD], [LOC.YOMMI_ADULT, LOC.YOMMI_ADULT_DEAD],
    [LOC.YOMMI_FELLED, LOC.YOMMI_FELLED_ROTTEN], [LOC.YOMMI_TRIMMED, LOC.YOMMI_TRIMMED_ROTTEN],
    [LOC.YOMMI_TOTEM, LOC.YOMMI_TOTEM_ROTTEN],
  ]);
  const CLEARED = new Map([
    [LOC.YOMMI_SAPLING_DEAD, TEXT.CLEAR_SAPLING], [LOC.YOMMI_ADULT_DEAD, TEXT.CLEAR_ADULT],
    [LOC.YOMMI_FELLED_ROTTEN, TEXT.CLEAR_FELLED], [LOC.YOMMI_TRIMMED_ROTTEN, TEXT.CLEAR_TRIMMED],
    [LOC.YOMMI_TOTEM_ROTTEN, TEXT.CLEAR_TOTEM],
  ]);
  /** Axe work on a living form: [first line, second line, next form, whether logs are rolled]. */
  const AXE_WORK = new Map([
    [LOC.YOMMI_ADULT, [...TEXT.CHOP, LOC.YOMMI_FELLED, true]],
    [LOC.YOMMI_FELLED, [...TEXT.TRIM, LOC.YOMMI_TRIMMED, false]],
    [LOC.YOMMI_TRIMMED, [...TEXT.CARVE, LOC.YOMMI_TOTEM, false]],
  ]);
  const FORMS = new Set([LOC.YOMMI_BABY, ...ROTS.keys(), ...ROTS.values(), LOC.DAMAGED_EARTH]);
  const POLES = new Set([LOC.TOTEM_POLE, LOC.TOTEM_POLE_GOOD, LOC.TOTEM_POLE_EVIL]);

  // ---- the tree's saved state -------------------------------------------------------------------------
  const clocks = new WeakMap();
  const xyz = (location) => [location.getX(), location.getY(), location.getZ()];
  const level = (player, skill) => player.getSkillManager().getCurrentLevel(skill);
  const form = (player) => common.attr(player, YOMMI_FORM_ATTRIBUTE);
  function site(player) {
    const packed = common.attr(player, YOMMI_TILE_ATTRIBUTE);
    return packed ? [packed >> 14, packed & 0x3fff, 0] : null;
  }
  const sameTile = (a, b) => !!a && !!b && a[0] === b[0] && a[1] === b[1];

  /**
   * Sets the tree's form on its tile for this player and starts the form's clock: a living form rots,
   * damaged earth heals after `heal` ticks. Any earlier clock of this player's tree is dropped.
   */
  function setForm(player, tile, id, { heal = 0 } = {}) {
    const old = site(player);
    if (old && !sameTile(old, tile)) ownLocs.clear(player, old);
    const clock = {};
    clocks.set(player, clock);
    if (!id) {
      common.setAttr(player, YOMMI_FORM_ATTRIBUTE, 0);
      common.setAttr(player, YOMMI_TILE_ATTRIBUTE, 0);
      ownLocs.clear(player, tile);
      return;
    }
    common.setAttr(player, YOMMI_FORM_ATTRIBUTE, id);
    common.setAttr(player, YOMMI_TILE_ATTRIBUTE, (tile[0] << 14) | tile[1]);
    // A tree cut short by a logout is saved only: the player's own locs have been taken down by then, and none may follow.
    if (player.isLoggingOut()) return;
    ownLocs.show(player, id, tile);
    const next = id === LOC.DAMAGED_EARTH ? 0 : ROTS.get(id);
    const ticks = id === LOC.DAMAGED_EARTH ? heal : TICKS.ROT;
    if (next === undefined || ticks <= 0) return;
    common.later(player, ticks, () => {
      if (clocks.get(player) === clock && form(player) === id) setForm(player, tile, next);
    });
  }

  /**
   * Ours: neither source shows a relog beside a growing tree. The tree is shown again as it was saved
   * and its clock starts over; a form saved mid-growth (the baby) comes back as the sapling it becomes.
   */
  function login({ player }) {
    const tile = site(player);
    const id = form(player);
    if (!tile || !FORMS.has(id)) return;
    if (id === LOC.YOMMI_BABY) setForm(player, tile, LOC.YOMMI_SAPLING);
    else setForm(player, tile, id, { heal: TICKS.HEAL_CLEARED });
  }

  function logout({ player }) {
    clocks.delete(player);
  }

  // ---- growing ------------------------------------------------------------------------------------------
  function plant(player, object) {
    if (common.isBusy(player)) return;
    const tile = xyz(object.getLocation());
    // Wiki (Legends' Quest): 45 Herblore, boostable, to plant the Yommi tree seeds.
    if (level(player, Skill.HERBLORE) < 45) {
      common.mesbox(player, TEXT.NO_HERBLORE);
      return;
    }
    if (!common.has(player, ITEM.BLESSED_BOWL_PURE)) {
      common.mesbox(player, TEXT.NEED_WATER);
      return;
    }
    if (Math.random() >= plantChance(level(player, Skill.HERBLORE))) {
      common.take(player, ITEM.YOMMI_SEEDS_GERMINATED, 1);
      common.mesbox(player, TEXT.PLANTED_WRONG);
      return;
    }
    // Ours: one tree at a time; soil this player's tree stands on elsewhere is left as it is.
    if (form(player) && !sameTile(site(player), tile)) setForm(player, site(player), 0);
    common.message(player, TEXT.PLANT[0]);
    setForm(player, tile, LOC.YOMMI_BABY);
    let sown = false;
    common.run(player, [
      { wait: 2 },
      { run: () => {
        // Ours: the seed put down or dropped since: nothing is sown.
        if (!common.has(player, ITEM.YOMMI_SEEDS_GERMINATED)) { setForm(player, tile, 0); return; }
        sown = true;
        common.message(player, TEXT.PLANT[1]);
        common.take(player, ITEM.YOMMI_SEEDS_GERMINATED, 1);
      } },
      { wait: 2 },
      { run: () => {
        if (!sown) return;
        common.message(player, TEXT.PLANT[2]);
        if (form(player) === LOC.YOMMI_BABY) setForm(player, tile, LOC.YOMMI_SAPLING);
      } },
      { wait: 2 },
    ], { onFinish: () => {
      // Cut short (death, a teleport, a logout): the seed sown grows on as it would have, one still in the hand does not.
      if (form(player) === LOC.YOMMI_BABY) setForm(player, tile, sown ? LOC.YOMMI_SAPLING : 0);
    } });
  }

  function water(player, tile, slot) {
    if (common.isBusy(player)) return;
    common.message(player, TEXT.WATER[0]);
    common.takeOffered(player, common.offered(player, ITEM.BLESSED_BOWL_PURE, slot));
    player.getInventory().add(new Item(ITEM.BLESSED_BOWL, 1));
    // The watered sapling no longer dies: its clock is the adult's from here.
    clocks.set(player, {});
    common.run(player, [
      { wait: 2 },
      { msg: TEXT.WATER[1] },
      { wait: 2 },
      { run: () => {
        common.message(player, TEXT.WATER[2]);
        if (form(player) === LOC.YOMMI_SAPLING) setForm(player, tile, LOC.YOMMI_ADULT);
      } },
      { wait: 2 },
      { msg: TEXT.WATER[3] },
    ], { onFinish: () => {
      // Cut short (death, a teleport, a logout, a server stop): the water is spent, so the tree has grown.
      if (form(player) === LOC.YOMMI_SAPLING && sameTile(site(player), tile)) setForm(player, tile, LOC.YOMMI_ADULT);
    } });
  }

  // ---- axe work -----------------------------------------------------------------------------------------
  /** Wiki (Legends' Quest): 50 Woodcutting and a rune axe or better "to cut the yommi tree". */
  function axeFor(player) {
    if (level(player, Skill.WOODCUTTING) < 50) {
      common.mesbox(player, TEXT.NO_WOODCUTTING);
      return null;
    }
    const request = { player, axe: null };
    api.emitCustomEvent("woodcutting:axe", request);
    if (!request.axe || request.axe.tier < RUNE_AXE_TIER) {
      common.mesbox(player, TEXT.NO_AXE);
      return null;
    }
    return request.axe;
  }

  /**
   * Wiki (Yommi tree): chopping a dead or fully grown tree rolls up to three times: 1/10 magic logs,
   * 4/10 logs, 5/10 nothing, which ends the rolls. Each log has its own "You get some logs." (t7820).
   * Ours: the same line for magic logs; logs that do not fit are dropped at the player's feet.
   */
  function rollLogs(player) {
    for (let roll = 0; roll < 3; roll++) {
      const chance = Math.random();
      if (chance >= 0.5) return;
      common.message(player, TEXT.LOGS);
      api.emitCustomEvent("woodcutting:count-log", { player }); // tracking_logs_chopped, once per log (t7820)
      common.give(player, chance < 0.1 ? ITEM.MAGIC_LOGS : ITEM.LOGS, 1);
    }
  }

  function clearDead(player, tile, id, axe) {
    common.message(player, CLEARED.get(id));
    rollLogs(player);
    common.anim(player, axe.animationId);
    setForm(player, tile, LOC.DAMAGED_EARTH, { heal: TICKS.HEAL_CLEARED });
  }

  function workTree(player, tile, id, axe) {
    if (common.isBusy(player)) return;
    const [first, second, next, logs] = AXE_WORK.get(id);
    common.run(player, [
      { run: () => {
        common.message(player, first);
        common.anim(player, axe.animationId);
      } },
      { wait: 2 },
      { run: () => {
        if (form(player) !== id) return;
        common.message(player, second);
        if (logs) rollLogs(player);
        setForm(player, tile, next);
        common.anim(player, -1);
      } },
      logs ? { wait: 2 } : null, // the fall holds the player two ticks longer than a trim (t7901, t7910)
    ]);
  }

  function lift({ player, object }) {
    if (common.isBusy(player)) return;
    const tile = xyz(object.getLocation());
    if (form(player) !== LOC.YOMMI_TOTEM || !sameTile(site(player), tile)) return;
    if (common.freeSlots(player) < 1) {
      common.mesbox(player, TEXT.NO_ROOM);
      return;
    }
    common.run(player, [
      { run: () => {
        common.message(player, TEXT.LIFT[0]);
        common.anim(player, SEQ.LIFT);
      } },
      { wait: 1 },
      { run: () => {
        if (form(player) !== LOC.YOMMI_TOTEM || common.freeSlots(player) < 1) return;
        common.message(player, TEXT.LIFT[1]);
        player.getInventory().add(new Item(ITEM.YOMMI_TOTEM, 1));
        if (common.stage(player) >= STAGE.SOURCE_WATER) common.advance(player, STAGE.TOTEM);
        setForm(player, tile, LOC.DAMAGED_EARTH, { heal: TICKS.HEAL_LIFTED });
      } },
    ], { busyVarbit: false });
  }

  function useOnTree(event) {
    const { player, itemId, objectId, object } = event;
    const tile = xyz(object.getLocation());
    if (objectId === LOC.FERTILE_SOIL) {
      if (itemId !== ITEM.YOMMI_SEEDS_GERMINATED) return false;
      plant(player, object);
      return true;
    }
    // The player's own tree only: the forms are shown to nobody else.
    if (form(player) !== objectId || !sameTile(site(player), tile)) return false;
    if (objectId === LOC.DAMAGED_EARTH) {
      if (itemId !== ITEM.YOMMI_SEEDS_GERMINATED) return false;
      for (const line of TEXT.DAMAGED) common.message(player, line);
      return true;
    }
    if (objectId === LOC.YOMMI_SAPLING && itemId === ITEM.BLESSED_BOWL_PURE) {
      water(player, tile, event.itemSlot);
      return true;
    }
    if (!CLEARED.has(objectId) && !AXE_WORK.has(objectId)) return false;
    if (!isAxe(itemId)) return false;
    const axe = axeFor(player);
    if (!axe) return true;
    if (CLEARED.has(objectId)) clearDead(player, tile, objectId, axe);
    else workTree(player, tile, objectId, axe);
    return true;
  }

  /** Whether the item is a woodcutting axe at all, usable by this player or not. */
  function isAxe(itemId) {
    const name = api.core.ItemDefinition?.forId?.(itemId)?.getName?.() ?? "";
    return /\baxe$/i.test(name) && !/pickaxe|battleaxe/i.test(name);
  }

  // ---- the totem poles ----------------------------------------------------------------------------------
  const shownPole = (player, tile) => ownLocs.idAt(player, tile);

  function lookPole({ player, object }) {
    const tile = xyz(object.getLocation());
    // While the pole shows its evil face nothing can be done with it (t7985).
    if (shownPole(player, tile) === LOC.TOTEM_POLE_EVIL) {
      common.message(player, TEXT.NOTHING);
      return;
    }
    if (common.stage(player) >= STAGE.REPLACED) {
      ownLocs.show(player, LOC.TOTEM_POLE_GOOD, tile, { ticks: TICKS.POLE });
      common.mesbox(player, TEXT.POLE_GOOD);
      return;
    }
    ownLocs.show(player, LOC.TOTEM_POLE_EVIL, tile, { ticks: TICKS.POLE });
    common.mesbox(player, TEXT.POLE_CORRUPT);
  }

  function useOnPole(event) {
    const { player, itemId, itemSlot, object } = event;
    const tile = xyz(object.getLocation());
    if (shownPole(player, tile) === LOC.TOTEM_POLE_EVIL) {
      common.message(player, TEXT.NOTHING);
      return true;
    }
    if (itemId !== ITEM.YOMMI_TOTEM) return false;
    const stage = common.stage(player);
    if (stage >= STAGE.DEMON_FINAL && stage < STAGE.REPLACED) {
      replacePole(player, tile, itemSlot);
      return true;
    }
    // Wiki (Yommi totem): a totem grown after the pole was replaced "cannot be used to replace the evil
    // totem pole again". Ours: likewise while the summoned demon or one of his heroes still fights.
    if (stage < STAGE.TOTEM || stage >= STAGE.REPLACED || common.units.demon?.active(player)) {
      common.message(player, TEXT.NOTHING);
      return true;
    }
    poleBox(player, TEXT.POLE_SUMMON, () => {
      if (!common.has(player, ITEM.YOMMI_TOTEM) || common.units.demon?.active(player)) return;
      common.advance(player, STAGE.DEMON_TOTEM);
      // His tile varies: three north of the pole (t8014), (-4, 2) from it (e3c9417b t2186), (-2, 1) (fa746e61 t7889). The Demon unit places him from the pole's tile.
      common.units.demon?.summon?.(player, "totem", tile);
    });
    return true;
  }

  /**
   * The pole's box. Live holds `busy` from the tick after it opens: after the fight until it is continued (e3c9417b t2754-2762,
   * fa746e61 t8248-8260), before it on into the demon's speech (e3c9417b t2177-2204, fa746e61 t7882-7907).
   */
  function poleBox(player, text, then, soonest) {
    const sender = player.getPacketSender();
    let open = true;
    let writes = null;
    common.mesbox(player, text, then, () => {
      open = false;
      // The demon's speech, or anything else that has taken `busy` since, clears it itself.
      if (writes !== null && sender.getBusyWrites() === writes) common.busy(player, false);
    }, soonest);
    common.later(player, 1, () => {
      if (!open) return;
      common.busy(player, true);
      writes = sender.getBusyWrites();
    });
  }

  function replacePole(player, tile, slot) {
    ownLocs.show(player, LOC.TOTEM_POLE_GOOD, tile, { ticks: TICKS.POLE });
    poleBox(player, TEXT.POLE_REPLACE, () => {
      // The totem that was used; with another item in its slot since, the first one in the pack.
      if (common.stage(player) >= STAGE.REPLACED || !common.takeOffered(player, common.offered(player, ITEM.YOMMI_TOTEM, slot))) return;
      common.advance(player, STAGE.REPLACED);
      common.units.jungle.gujuoComes(player, { from: GUJUO_FROM, speaks: true });
    }, TICKS.REPLACED);
  }

  // ---- hooks --------------------------------------------------------------------------------------------
  function itemOnObject(event) {
    if (event.handled || !event.object) return;
    const { objectId } = event;
    let handled = false;
    if (POLES.has(objectId)) handled = useOnPole(event);
    else if (objectId === LOC.FERTILE_SOIL || FORMS.has(objectId)) handled = useOnTree(event);
    if (handled) event.handled = true;
  }

  function objectClick(event) {
    if (POLES.has(event.objectId) && event.clickType === 1) {
      lookPole(event);
      event.handled = true;
    } else if (event.objectId === LOC.YOMMI_TOTEM && event.clickType === 1) {
      lift(event);
      event.handled = true;
    }
  }

  common.units.jungle = { ...common.units.jungle, yommiForm: form, yommiSite: site };

  api.onItemOnObject(itemOnObject, { noted: false });
  api.onObjectInteraction(objectClick);
  api.onPlayerLogin(login);
  api.onPlayerLogout(logout);
}

module.exports = { register, TEXT, TICKS, SEQ, YOMMI_FORM_ATTRIBUTE, YOMMI_TILE_ATTRIBUTE };
