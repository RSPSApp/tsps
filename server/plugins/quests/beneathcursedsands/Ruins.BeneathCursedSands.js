/**
 * Beneath Cursed Sands above ground: Maisa's message, the necropolis's way in and its blocked pyramid, and the Ruins
 * of Ullek (user capture "BeneathCursedSands", rev 243; the words are the dump's):
 *
 * - The message's Read opens note (291) with its two lines (t153) and sets stage 6.
 * - The necropolis entry (bcs_necropolis_entry 44595, 3348,2759): an exact move over two tiles, 60 cycles, seq 839,
 *   sound 2454 three times (delay 4), facing west going in and east coming out (t1495-t1506).
 * - The blocked pyramid (toa_entrance 44596, 3357,2711): its box per stage; after the scene's citizens are met,
 *   bcs_investigated_entry with the box and "Interesting. I'd better report back to Maisa." starts the guard scene
 *   (t541-t549). After the quest the Tombs of Amascut lobby has it.
 * - The camping equipment (43889, 3379,2791): the tinderbox and pick sound 2582 (t1554).
 * - The furnace (2883, 3404,2823): inspect (28, t1703), refuel with coal (30, seq 832, sound 2739 delay 10, t1712),
 *   light with a tinderbox (seq 733, then 32 four ticks later with sound 2596, t1720-t1724), and Smelt with the
 *   scarab mould and an iron bar (seq 899, sound 2725, then 34 and the emblem five ticks later, t1826-t1831).
 * - The well (6630, 3400,2828): the stone tablet, bcs_found_mould 1 (t1730). The tablet's Read opens stoneplaque
 *   (748) with Sethos's letter and sets 2 (t1735). The spade on 3411,2786 digs up the chest, 3 (seq 830, sound 1470,
 *   t1767). The chest's Open asks for the seven digits; 1118513 opens it: 4, the chest becomes the mould in its slot,
 *   sound 2419 (t1790).
 * - The pillar (6579, 3417,2847): bcs_found_pillar (t1851); with the emblem, "Place the scarab emblem in the gap?"
 *   Yes: stage 36, bcs_emblem_rotation 3, seq 832, sound 2575 (delay 10), the objectbox, then bcs_pillar (750)
 *   (t1861-t1863). Its buttons turn the emblem one step (7 clockwise, 8 anticlockwise) and 9 confirms; at 15 the
 *   entry clicks: stage 38, the modal closes, sound 2419 (t1885-t1886).
 * - The tomb's entry (bcs_tomb_entrance 6643, 3408,2847): sealed until 38; then Tomb's.
 *
 * Wiki only: the full-pack boxes, the wrong code's box, a lost tablet, chest or mould found again (the well and the
 * dig play again while the mould is not owned), the mould on an ordinary furnace. Ours: the dig's tile is the
 * capture's own with a tile's leeway; the rotation wraps at the varbit's 6 bits.
 */
const TEXTS = require("./data/texts.json");

const ENTRY_TILES = { west: [3347, 2759], east: [3349, 2759] };
const DIG_TILE = [3411, 2786];
const PILLAR = { INTERFACE: 750, CLOCKWISE: 7, ANTICLOCKWISE: 8, CONFIRM: 9 };
const DISC_GAP_MESSAGE = "There's a disc shaped gap on one side of the pillar."; // rsprox 101 t9456
const STONEPLAQUE = { INTERFACE: 748, BACKGROUND: 1, FIRST: 3 };
const ROTATION_START = 3;

function register(api, common, talk) {
  const { STAGE, ITEM, LOC, SEQ, SOUND } = common;
  const { V, CHEST_CODE } = { ...talk, CHEST_CODE: require("./Talk.BeneathCursedSands").CHEST_CODE };
  const { Location } = api.core;
  const stage = (player) => common.stage(player);
  const uid = (group, child) => (group << 16) | child;

  // ---- the message and the tablet ------------------------------------------------------------------
  function readMessage(player) {
    const sender = player.getPacketSender();
    TEXTS.message.lines.forEach((text, index) => sender.sendString(text, uid(291, TEXTS.message.firstLine + index)));
    sender.sendInterface(291);
    common.advance(player, STAGE.READ);
  }
  function readTablet(player) {
    const sender = player.getPacketSender();
    sender.sendInterfaceModel?.(uid(STONEPLAQUE.INTERFACE, STONEPLAQUE.BACKGROUND), TEXTS.tablet.model, 0);
    TEXTS.tablet.lines.forEach((text, index) => sender.sendString(text, uid(STONEPLAQUE.INTERFACE, STONEPLAQUE.FIRST + index)));
    sender.sendInterface(STONEPLAQUE.INTERFACE);
    if (common.field(player, "FOUND_MOULD") < 2) common.setField(player, "FOUND_MOULD", 2);
  }
  function openChest(player) {
    // The variant's first step is the count prompt itself; the code plays the rest.
    player.setEnteredAmountAction({ execute: (code) => talk.play(player, V.CHEST, {
      code: Number(code), fill: { number: String(code) }, select: () => talk.steps(V.CHEST).slice(1),
    }) });
    player.getPacketSender().sendEnterAmountPrompt(talk.steps(V.CHEST)[0]?.text ?? "");
  }
  function itemAction(event) {
    const { player, itemId, option } = event;
    if (!player) return;
    if (itemId === ITEM.MESSAGE && option === "Read") { event.handled = true; return readMessage(player); }
    if (itemId === ITEM.TABLET && option === "Read") { event.handled = true; return readTablet(player); }
    if (itemId === ITEM.CHEST && option === "Open") { event.handled = true; return openChest(player); }
  }

  /** The spade before the southernmost ritual pillar (t1767), while the mould is still to find. */
  function beforeDig(request) {
    const { player } = request;
    const here = player.getLocation();
    if (here.getZ() !== 0 || here.getX() !== DIG_TILE[0] || here.getY() !== DIG_TILE[1]) return;
    const found = common.field(player, "FOUND_MOULD");
    if (found < 2 || common.owns(player, ITEM.CHEST) || common.owns(player, ITEM.MOULD) || stage(player) >= STAGE.EMBLEM) return;
    request.refused = true;
    common.anim(player, SEQ.DIG);
    common.sound(player, SOUND.DIG);
    common.later(player, 1, () => talk.play(player, V.DIG));
  }

  // ---- the necropolis --------------------------------------------------------------------------------
  /** Over the rocks into the necropolis and back (t1495-t1506); busy 12393 set for the move (t1139-t1141, t1592-t1594). */
  function crossEntry(player) {
    const here = player.getLocation();
    const goingIn = here.getX() >= ENTRY_TILES.east[0];
    const [x, y] = goingIn ? ENTRY_TILES.west : ENTRY_TILES.east;
    common.sound(player, SOUND.CLIMBING, 4, 3);
    common.run(player, [
      { faceDir: goingIn ? "west" : "east" },
      { move: [x, y, 0], anim: SEQ.WALK_STYLE, speed: [0, 60], ticks: 2, dir: goingIn ? "west" : "east" },
    ], { busyVarbit: true });
  }
  function blockedEntry(player) {
    const s = stage(player);
    if (s < STAGE.NECROPOLIS) return talk.play(player, V.ENTRY_BEFORE);
    if (s <= STAGE.GUARD_SCENE) {
      common.setFlag(player, "INVESTIGATED_ENTRY");
      return talk.play(player, V.ENTRY);
    }
    if (s < STAGE.CAMP_SCENE) return talk.play(player, V.ENTRY_AFTER);
    return talk.play(player, V.ENTRY_MINING);
  }

  // ---- the furnace ---------------------------------------------------------------------------------
  function furnace(player, clickType) {
    const s = stage(player);
    if (s < STAGE.RUINS) return false;
    if (s === STAGE.RUINS) {
      common.advance(player, STAGE.FURNACE_INSPECTED);
      return talk.play(player, V.FURNACE_INSPECT);
    }
    if (s === STAGE.FURNACE_INSPECTED) return talk.play(player, V.FURNACE_REFUEL);
    if (s === STAGE.FURNACE_FUELLED) return talk.play(player, V.FURNACE_LIGHT);
    // Lit: Smelt (op2) works the mould while it is held; otherwise the furnace smelts as any other.
    if (clickType === 2 || clickType === 1) {
      if (!common.has(player, ITEM.MOULD)) return false;
      return talk.play(player, V.FURNACE_SMELT);
    }
    return false;
  }
  function refuelled(player) {
    common.take(player, ITEM.COAL);
    common.advance(player, STAGE.FURNACE_FUELLED);
    common.anim(player, SEQ.PICKUP_TABLE);
    common.sound(player, SOUND.PUT_DOWN, 10);
  }
  function lit(player) {
    common.anim(player, SEQ.CREATE_FIRE);
    common.advance(player, STAGE.FURNACE_LIT);
    common.later(player, 4, () => common.sound(player, SOUND.FIRE_LIT));
  }
  function emblemCrafted(player) {
    if (!common.has(player, ITEM.IRON_BAR) || !common.has(player, ITEM.MOULD)) return;
    common.take(player, ITEM.IRON_BAR);
    common.give(player, ITEM.EMBLEM);
    common.advance(player, STAGE.EMBLEM);
    common.anim(player, SEQ.FURNACE);
    common.sound(player, SOUND.FURNACE);
  }

  // ---- the pillar --------------------------------------------------------------------------------
  function pillar(player) {
    const s = stage(player);
    if (s < STAGE.RUINS) return false;
    common.setFlag(player, "FOUND_PILLAR");
    if (s === STAGE.EMBLEM_PLACED) return openPillar(player);
    if (s === STAGE.EMBLEM && common.has(player, ITEM.EMBLEM)) return talk.play(player, V.PILLAR);
    return talk.play(player, V.PILLAR, { select: () => talk.steps(V.PILLAR).slice(0, 1) });
  }
  function emblemPlaced(player) {
    common.take(player, ITEM.EMBLEM);
    common.advance(player, STAGE.EMBLEM_PLACED);
    common.setField(player, "EMBLEM_ROTATION", ROTATION_START);
    common.anim(player, SEQ.PICKUP_TABLE);
    common.sound(player, SOUND.HOPPER_LEVER, 10);
    // t1863: the modal opens as the box is continued.
    const watch = () => common.later(player, 1, () => {
      if (player.getDialogueManager?.()?.getCurrent?.()) return watch();
      if (stage(player) === STAGE.EMBLEM_PLACED) openPillar(player);
    });
    watch();
  }
  function openPillar(player) {
    common.closeChat(player);
    player.getPacketSender().sendInterface(PILLAR.INTERFACE);
    return true;
  }
  function pillarButton({ player, buttonId }) {
    if (!player || stage(player) !== STAGE.EMBLEM_PLACED) return false;
    const child = buttonId & 0xffff;
    const rotation = common.field(player, "EMBLEM_ROTATION");
    if (child === PILLAR.CLOCKWISE) common.setField(player, "EMBLEM_ROTATION", (rotation + 1) & 63);
    else if (child === PILLAR.ANTICLOCKWISE) common.setField(player, "EMBLEM_ROTATION", (rotation + 63) & 63);
    else if (child === PILLAR.CONFIRM) {
      if (common.field(player, "EMBLEM_ROTATION") === require("./Talk.BeneathCursedSands").ROTATION_SOLVED) {
        player.getPacketSender().sendInterfaceRemoval();
        common.advance(player, STAGE.ENTRY_OPEN);
        common.sound(player, SOUND.UNLOCK);
      }
      talk.play(player, V.PILLAR_CONFIRM);
    }
    return true;
  }

  // ---- the camp, the well, the entries -------------------------------------------------------------
  function objectInteraction(event) {
    const { player, objectId, clickType } = event;
    if (!player || event.handled) return;
    let handled;
    switch (objectId) {
      case LOC.NECROPOLIS_ENTRY: crossEntry(player); handled = true; break;
      case LOC.TOA_ENTRANCE:
        if (stage(player) >= STAGE.COMPLETE) return;
        blockedEntry(player); handled = true; break;
      case LOC.CAMP_EQUIPMENT:
        // The Wiki's tent search: a spear owed from a full inventory at the ending waits here.
        if (stage(player) >= STAGE.COMPLETE && common.flag(player, "OWED_PARTISAN")) { handled = talk.play(player, V.TENT); break; }
        if (stage(player) < STAGE.RUINS) return;
        handled = talk.play(player, V.CAMPING); break;
      case LOC.FURNACE: handled = furnace(player, clickType); break;
      case LOC.WELL:
        if (stage(player) < STAGE.RUINS || stage(player) >= STAGE.EMBLEM) return;
        handled = talk.play(player, V.WELL); break;
      case LOC.PILLAR:
        if (!atRuins(event)) return;
        handled = pillar(player); break;
      case LOC.TOMB_ENTRANCE:
        if (stage(player) < STAGE.ENTRY_OPEN) handled = talk.play(player, V.RUINS_ENTRY);
        break;
      default: return;
    }
    if (handled !== false && handled !== undefined) event.handled = true;
  }
  /** The ToA's own pillar 6579 is elsewhere; this one stands at 3417,2847. */
  const atRuins = (event) => event.location?.x === 3417 && event.location?.y === 2847;

  function itemOnObject(event) {
    const { player, objectId, itemId } = event;
    if (!player || event.handled) return;
    const s = stage(player);
    if (objectId === LOC.FURNACE) {
      if (itemId === ITEM.COAL && s === STAGE.FURNACE_INSPECTED) { event.handled = true; return talk.play(player, V.FURNACE_REFUEL); }
      if (itemId === ITEM.TINDERBOX && s === STAGE.FURNACE_INSPECTED) { event.handled = true; return talk.play(player, V.FURNACE_TINDERBOX_EARLY); }
      if (itemId === ITEM.TINDERBOX && s === STAGE.FURNACE_FUELLED) { event.handled = true; return talk.play(player, V.FURNACE_LIGHT); }
      if ((itemId === ITEM.MOULD || itemId === ITEM.IRON_BAR) && s >= STAGE.FURNACE_LIT && common.has(player, ITEM.MOULD)) {
        event.handled = true;
        return talk.play(player, V.FURNACE_SMELT);
      }
      return;
    }
    if (itemId === ITEM.MOULD && /furnace/i.test(event.definition?.getName?.() ?? "")) {
      event.handled = true;
      return talk.play(player, V.MOULD_REGULAR_FURNACE);
    }
    if (itemId === ITEM.EMBLEM && objectId === LOC.PILLAR && atRuins(event) && s === STAGE.EMBLEM) {
      event.handled = true;
      // rsprox 101 t9452-t9465: the first use opens with the short disc-gap mesbox (varbit
      // 13846 set as it opens, t9456) instead of the inspect variant's long first line; a
      // repeat use goes straight to the placement choice (t9463).
      if (common.field(player, "FOUND_PILLAR") < 1) {
        common.setFlag(player, "FOUND_PILLAR");
        return talk.play(player, V.PILLAR, { select: (steps) => steps.map((step, i) => i === 0 ? { ...step, text: DISC_GAP_MESSAGE } : step) });
      }
      return talk.play(player, V.PILLAR, { select: (steps) => steps.slice(1) });
    }
  }

  api.onItemAction(itemAction);
  api.onCustomEvent("spade:before-dig", beforeDig);
  api.onBeforeObjectInteraction(objectInteraction);
  api.onItemOnObject(itemOnObject, { noted: false });
  api.onInterfaceActionButton([uid(PILLAR.INTERFACE, PILLAR.CLOCKWISE), uid(PILLAR.INTERFACE, PILLAR.ANTICLOCKWISE), uid(PILLAR.INTERFACE, PILLAR.CONFIRM)], pillarButton);
  api.onCustomEvent("bcs:furnace-refuelled", ({ player }) => refuelled(player));
  api.onCustomEvent("bcs:furnace-lit", ({ player }) => lit(player));
  api.onCustomEvent("bcs:emblem-crafted", ({ player }) => emblemCrafted(player));
  api.onCustomEvent("bcs:emblem-placed", ({ player }) => emblemPlaced(player));
  api.onCustomEvent("bcs:action", ({ player, stepId }) => {
    // C4FAas / sY4_lV: the furnace's next step runs on; A5DbB7: the ordinary smelting menu.
    if (stepId === talk.STEP.FURNACE_REFUEL_NEXT) talk.play(player, V.FURNACE_REFUEL);
    else if (stepId === talk.STEP.FURNACE_LIGHT_NEXT) talk.play(player, V.FURNACE_LIGHT);
    else if (stepId === talk.STEP.SMELTING) require("../../skills/smithing/Smelting.Smithing").useOnFurnace?.({ player, objectId: LOC.FURNACE });
  });

  return { readMessage, readTablet, openChest, crossEntry, openPillar, DIG_TILE, PILLAR };
}

module.exports = { register, ENTRY_TILES, DIG_TILE, PILLAR, STONEPLAQUE };
