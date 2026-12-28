/**
 * The Feldip Hills landing lights (stage 120): searching a light gives its uncut gem, a cut gem fixes it, and the
 * switch scene once all eight are fixed. Gnormadium sells a replacement opal, jade or red topaz for 500 coins, up to
 * the supply varp 417 counts (two of each; Crafting's chisel smashes those three now and then).
 *
 * Recorded: searches t4494-4599 (objectbox with the uncut gem), fixes t4554-4961 (objectbox with the cut gem, then a
 * messagebox counting the lights fixed), a searched light searched again t4663-4677 (objectbox), a fixed one
 * "You have already fixed this landing light." (game message), purchases t4629-4762. The switch: on continuing
 * Gnormadium's "...let's flick the switch here..." the chat closes and the camera sweeps the strip for ten ticks before
 * his next line; it resets when the player's "I know one Ogre..." line is continued (t4973-4990).
 */
module.exports = function attachLights(api, osf) {
  const { STAGE, BIT, LIGHTS, ITEM, state, has, add, take, scenes } = osf;

  const SEMI_PRECIOUS = ["opal", "jade", "red topaz"];
  const COUNT_MESSAGES = [
    "You've fixed one landing light so far...", "You've fixed 2 landing lights so far...",
    "You've fixed 3 landing lights so far...", "You've fixed 4 landing lights so far...",
    "You've fixed 5 landing lights so far...", "You've fixed 6 landing lights so far...",
    "You've fixed 7 landing lights so far...", "You've fixed all the landing lights!",
  ];
  /** The switch scene's camera, by ticks after the line is continued (t4974, t4977, t4980, t4983). */
  const SWITCH_CAMERA = [
    [1, { look: [2556, 2972, 25, 7, 7], move: [2536, 2979, 1100, 2, 2] }],
    [4, { move: [2534, 2976, 1100, 2, 2] }],
    [7, { move: [2534, 2973, 1100, 2, 2] }],
    [10, { move: [2537, 2970, 700, 2, 2] }],
  ];
  const SWITCH_PAUSE_TICKS = 10;
  const PLACE_ANIMATION = 832; // human_pickuptable, with the placing box (t4554)
  const OGRE_LINE = "I know one Ogre who'll be very pleased about that!";

  const lightAt = (location) => location && LIGHTS.find((light) => light.x === location.x && light.y === location.y);
  const taken = (player, light) => state.bit(player, BIT.TAKEN + light.index) === 1;
  const fixed = (player, light) => state.bit(player, BIT.FIXED + light.index) === 1;
  const fixedCount = (player) => LIGHTS.filter((light) => fixed(player, light)).length;

  /** Replacements Gnormadium has left of `gem`: two of each (varbits 6243, 6244, and 6224 + 6242 for red topaz). */
  function supplyLeft(player, gem) {
    if (gem === "opal") return 2 - state.field(player, BIT.BOUGHT_OPALS, 2);
    if (gem === "jade") return 2 - state.field(player, BIT.BOUGHT_JADES, 2);
    return 2 - state.bit(player, BIT.BOUGHT_TOPAZ_1) - state.bit(player, BIT.BOUGHT_TOPAZ_2);
  }

  function countGemBought(player, gem) {
    if (gem === "opal") state.setField(player, BIT.BOUGHT_OPALS, 2, state.field(player, BIT.BOUGHT_OPALS, 2) + 1);
    else if (gem === "jade") state.setField(player, BIT.BOUGHT_JADES, 2, state.field(player, BIT.BOUGHT_JADES, 2) + 1);
    else state.setBit(player, state.bit(player, BIT.BOUGHT_TOPAZ_1) ? BIT.BOUGHT_TOPAZ_2 : BIT.BOUGHT_TOPAZ_1);
  }

  /**
   * The gem the player has to buy: one whose light is searched but not fixed, with neither its uncut nor cut gem in
   * the inventory, while Gnormadium still has one (t4615, t4700, t4727; at t4736, holding the bought red topaz, his
   * menu went back to "What was it you wanted me to do again?").
   */
  function needsGem(player, gem) {
    return state.getStage(player) === STAGE.LIGHTS && supplyLeft(player, gem) > 0
      && !has(player, ITEM.UNCUT[gem]) && !has(player, ITEM.CUT[gem])
      && LIGHTS.some((light) => light.gem === gem && taken(player, light) && !fixed(player, light));
  }

  function gemWanted(player) {
    return SEMI_PRECIOUS.find((gem) => needsGem(player, gem)) ?? null;
  }

  function searchLight(event) {
    const { player } = event;
    const light = lightAt(event.location ?? event.object?.getLocation?.());
    if (!light || state.getStage(player) < STAGE.LIGHTS || state.getStage(player) >= STAGE.LIGHTS_ON) return false;
    event.handled = true;
    if (fixed(player, light)) {
      player.sendMessage("You have already fixed this landing light.");
      return true;
    }
    if (taken(player, light)) {
      osf.boxes(player, [{ text: `You've already searched this landing light and found an uncut ${light.gem}. There is nothing else left to find.`,
        items: [ITEM.UNCUT[light.gem]] }]);
      return true;
    }
    state.setBit(player, BIT.TAKEN + light.index);
    add(player, ITEM.UNCUT[light.gem]);
    osf.boxes(player, [{ text: `You find an uncut ${light.gem} in the landing light.`, items: [ITEM.UNCUT[light.gem]] }]);
    return true;
  }

  function placeGem(event) {
    const { player, itemId } = event;
    const light = lightAt(event.location ?? event.object?.getLocation?.());
    if (!light || ITEM.CUT[light.gem] !== itemId) return false;
    const stage = state.getStage(player);
    if (stage < STAGE.LIGHTS || stage >= STAGE.LIGHTS_ON) return false;
    event.handled = true;
    if (fixed(player, light)) {
      player.sendMessage("You have already fixed this landing light.");
      return true;
    }
    if (!taken(player, light) || !take(player, itemId, 1)) {
      player.sendMessage("Nothing interesting happens."); // Ours: no capture places a gem in a light not searched
      return true;
    }
    state.setBit(player, BIT.FIXED + light.index);
    player.performAnimation(new api.core.Animation(PLACE_ANIMATION));
    const count = fixedCount(player);
    osf.boxes(player, [
      { text: `You place the ${light.gem} in the landing light. It seems to look right.`, items: [itemId], then: () => settleLights(player) },
      { text: COUNT_MESSAGES[count - 1] },
    ]);
    if (count === LIGHTS.length) osf.whenChatCloses(player, () => settleLights(player));
    return true;
  }

  /**
   * 125 comes as the eighth light's box is continued (t4963; 7f3bb30e t2941). Ours: a box left any other way, a logout and a login at 120 with
   * every light fixed settle it too, for no light is left to fix then.
   */
  function settleLights(player) {
    if (fixedCount(player) === LIGHTS.length) state.advance(player, STAGE.LIGHTS, STAGE.LIGHTS_FIXED);
  }

  function camera(player, { look, move }) {
    const sender = player.getPacketSender();
    if (look) sender.sendCameraLookAt(look[0], look[1], look[2], { rate: look[3], rate2: look[4], heightRelative: false });
    if (move) sender.sendCameraMoveTo(move[0], move[1], move[2], { rate: move[3], rate2: move[4], heightRelative: false });
  }

  /** The switch (t4973): 130, all_lights_fixed, the chat closed while the camera sweeps the strip. */
  function onStageLine(event, to) {
    if (to !== STAGE.LIGHTS_ON) return;
    const { player } = event;
    event.pauseTicks = SWITCH_PAUSE_TICKS;
    const after = event.after;
    event.after = () => {
      after?.();
      state.setBit(player, BIT.ALL_LIGHTS);
      // Busy while the camera sweeps (live's busy=1), until his talk is over.
      const scene = scenes.start(player, () => player.getPacketSender().sendCameraReset());
      scenes.speak(player, scene);
      for (const [ticks, shot] of SWITCH_CAMERA) scenes.later(player, scene, ticks, () => camera(player, shot));
    };
  }

  /** The camera comes back when the player's last line is continued (t4990). */
  function onLine(event, npcId, stage) {
    if (!osf.NPC.GNORMADIUM.has(npcId) || stage !== STAGE.LIGHTS_ON || event.text !== OGRE_LINE) return;
    const after = event.after;
    event.after = () => {
      after?.();
      scenes.stop(event.player, false);
    };
  }

  function onAction(event) {
    if (event.stepId === "Fvq97C") event.handled = true; // the switch scene, played by onStageLine
  }

  api.onObjectInteraction("Gnome landing light", { Search: searchLight });

  Object.assign(osf, { gemWanted, needsGem, countGemBought, supplyLeft, searchLight, placeGem, SWITCH_CAMERA, lightAt });
  osf.chain("onStageLine", onStageLine);
  osf.chain("onLine", onLine);
  osf.chain("onAction", onAction);
  osf.chain("onItemOnObject", placeGem);
  osf.chain("onLogout", settleLights);
  osf.chain("onLogin", settleLights);
};
