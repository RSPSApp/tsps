/**
 * Tamayu, as RSProx captures local 1001562 (revision 241, ticks 7039-7349) and 75 (revision 227, ticks
 * 4461-4699) play him:
 * - "Lead the way." / "Take me on your next hunt for the Shaikahan." ("Very well, but you must not
 *   interfere."): the hunt plays in its arena (the player at 2520,4568, Tamayu at 2523,4567 facing the
 *   Shaikahan at 2524,4567, the camera on 2523,4567 from six points, one every 4 ticks) and the player is back
 *   25 ticks later, where Tamayu says how it went. With the Karambwan-poisoned spear and four doses of
 *   Agility potion it is his win instead: 14 ticks in the player is at 2537,4568 watching him at 2541,4565,
 *   "The end approaches, Shaikahan!" 2 ticks later, "Gods! Witness this triumph!" and jingle 190 6 after
 *   that, back at 30. A blow falls every 3 ticks with its two sounds; the side tabs and the minimap stay. Which outcome plays is the Wiki's, by the spear he has and his doses of potion.
 * - A potion or a spear handed over is an item box of it, taken as it shows; after "Thank you Bwana. Now I
 *   must prepare for my next hunt." he drinks the potion (human_eat) as it is continued and speaks 4 ticks
 *   later.
 * - The monkey corpse, after his win: "You hand over the monkey corpse to Tamayu." box; as it is continued he
 *   skins it (human_cooking) and the skin and bones come with "Tamayu hands you some monkey skin and bones."
 *   4 ticks later.
 */
module.exports = function attachTamayu(api, t) {
  const { STAGE, NPC, ITEM, KEY, TAMAYU } = t;
  const { Skill, Location, Animation, ItemIdentifiers: I } = api.core;
  const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");
  const { died } = require("../../world/Landing");
  const Scenes = createQuestScenes(api, { onEnd: huntEnded });
  const IDS = new Set(NPC.TAMAYU);
  const POTIONS = ITEM.AGILITY_POTIONS;

  // Spears: iron to dragon, plain, poisoned and Karambwan-poisoned; bronze, black and bone ones don't work.
  const PLAIN = new Set([I.IRON_SPEAR, 1241, 1243, 1245, 1247, 1249]);
  const POISONED = new Set([1253, 1255, 1257, 1259, 1261, 1263, 5706, 5708, 5710, 5712, 5714, 5716, 5720, 5722, 5724, 5726, 5728, 5730]);
  const KARAMBWAN_POISONED = new Set([I.IRON_SPEAR_KP_, I.STEEL_SPEAR_KP_, I.MITHRIL_SPEAR_KP_, I.ADAMANT_SPEAR_KP_, I.RUNE_SPEAR_KP_, I.DRAGON_SPEAR_KP_]);
  const isSpear = (id) => PLAIN.has(id) || POISONED.has(id) || KARAMBWAN_POISONED.has(id);
  /** SPEAR key bits: 1 an iron or better spear, 2 poisoned, 4 Karambwan-poisoned. */
  const spearFlags = (id) => (isSpear(id) ? 1 : 0) | (POISONED.has(id) || KARAMBWAN_POISONED.has(id) ? 2 : 0) | (KARAMBWAN_POISONED.has(id) ? 4 : 0);

  const MONKEY_TOO_EARLY = "k3nu17";
  const POTION_BEFORE_SPEAR = "eCCdOQ";
  const NOT_FOUR_DOSES = "00nHbC";
  const NEXT_BATTLE = "llAaP1";
  const SPEAR_USED = "cD80SB";
  const SPEAR_HUNT = "ETiuMR"; // its lines hang under its scene, zgrp9r
  const SPEAR_HUNT_LINES = "zgrp9r";
  const POTION_AFTER_SPEAR = "LFPz54";
  const DOSE_CONDITIONS = new Map([["WxLz4a", 1], ["zXZ1_x", 2], ["HDRqLH", 3], ["2SJ62x", 4]]);
  const POTION_BOXES = new Set(["DHN2LM", "GVkJzh", "QceuSt", "-pLuPZ"]);
  const AGILE_HUNT = "Pl2N8n";
  const POISON_HUNT = "rNs2hM";
  const WINNING_HUNT = "XMmbfP";
  const SPEAR_BOX = "uM0CUJ";
  const HUNT_ACTIONS = new Set(["cMkbX1", SPEAR_HUNT_LINES, "xSocoz", "KekPyC", "Ve2N_Y", "qnTEqZ"]);
  const WATCH_HUNT = "cMkbX1";
  const MONKEY_USED = "4tWPCu";
  const CORPSE_AFTER_HELPING = "Nlbvib";
  const STUFFED_AFTER_HELPING = "wse2Me";
  const SKIN_USED = "HwAiQh";
  /** The skinning's steps after his win, then before it with the corpse and with the stuffed monkey. */
  const CORPSE_BOXES = new Set(["ytBoha", "IovZxH", "CU4-_l"]);
  const SKIN_BOXES = new Set(["cFhcr_", "6urGU4", "ByvKXL"]);
  const SKIN_STEPS = new Set(["c_cWgA", "VR4cnH", "Asufke", "6FTqNu", "Zdvxr0"]);
  /** "I could slay the Shaikahan for you.", or "I have already slain the Shaikahan!" once the player has. */
  const [OFFER_TO_SLAY, OFFER_TO_SLAY_AGAIN] = ["2ljjJX", "6UrR9L"];
  const [ALREADY_SLAIN, ALREADY_SLAIN_AGAIN] = ["-Ltq_O", "iQ3lO7"];
  const TRAINS = "kg_Pvp";
  const FIGHTING_XP = "EuOV9w";
  const SPEAR_REWARD_BOX = "7o6_Kf";
  const SPEAR_REWARD = "DdMC-c";
  const READY = "Thank you Bwana. Now I must prepare for my next hunt.";
  const JOIN = "Very well, but you must not interfere.";
  const MORE_POTION = "Tamayu, I have brought you more agility potion.";
  const TOO_AGILE = "Shaikhan is at present far too agile for me!";
  const CANNOT_MATCH = "I simply cannot match the Shaikahan's agility!";
  const DRINK = 829; // human_eat
  const SKINNING = 896; // human_cooking
  const SKINNING_TICKS = 4;

  const VARIANT = {
    FIRST: "talking-to-tamayu",
    AGAIN: "talking-to-tamayu-talking-to-tamayu-again",
    LATER: "talking-to-tamayu-subsequent-dialogue-with-tamayu",
    USED: "talking-to-tamayu-using-several-items-on-tamayu",
    TRIUMPH: "talking-to-tamayu-talking-to-tamayu-after-his-triumph-against-the-shaikahan",
    REWARD: "post-quest-dialogue-with-the-brothers-talking-to-tamayu",
    STALL: "post-quest-dialogue-with-the-brothers-subsequent-dialogue-with-tamayu",
  };

  // The captured hunts (local 1001562 ticks 7097-7122 and 7223-7253; 75 ticks 4523-4548).
  const PLAYER_TILE = new Location(2520, 4568, 0);
  const ARENA = [[2500, 2560, 4540, 4600, 0]];
  /** Beside Tamayu at the mine, for a save taken in the arena with no logout. */
  const AT_TAMAYU = new Location(2845, 3041, 0);
  const CAMERA = [[2518, 4571, 350], [2524, 4575, 350], [2525, 4563, 350], [2529, 4567, 350], [2530, 4571, 350], [2528, 4564, 350]];
  const LOOK = [2523, 4567, 160];
  const RATES = { rate: 232, rate2: 232 };
  const WATCH_TICKS = 25;
  const WIN = { at: 14, player: new Location(2537, 4568, 0), tamayu: [2541, 4565, 0], beast: [2540, 4566, 0], camera: [2552, 4566, 700], look: [2541, 4565, 320], firstSay: 16, secondSay: 22, lastBlow: 25, ticks: 30 };
  const WIN_JINGLE = 190;
  /** Every recorded win puts the player here, and the watched hunts on one of these, wherever they set off from. */
  const BESIDE_THE_WIN = new Location(2848, 3040, 0);
  const WATCHED_FROM = [[2845, 3040], [2842, 3042], [2846, 3041], [2841, 3040], [2843, 3048]].map(([x, y]) => new Location(x, y, 0));
  /** A blow falls every 3 ticks: his on the beast, or the beast's on him, as often. */
  const BLOW_TICKS = 3;
  const HIS_BLOWS = 0.5;
  const SPEAR_SPIKE = 428; // human_spear_spike
  const SPEAR_BLOCK = 430; // human_spear_block
  const BEAST_ATTACK = 1199;
  const BEAST_BLOCK = 1200;
  const SPEAR_SOUND = 2556;
  const BEAST_ATTACK_SOUND = 1262;
  const BEAST_DEATH_SOUND = 1263;
  const BEAST_HIT_SOUND = 1264;
  const TAMAYU_HIT_SOUNDS = [513, 514, 515, 516]; // human_hit, one of four
  /** What else is about the arena: its birds, on their own spawns, and the seaweed on its shore. */
  const PELICAN = 283;
  const CORMORANT = 282;
  const BIRDS = [[PELICAN, 2530, 4578], [CORMORANT, 2547, 4580], [PELICAN, 2550, 4577]];
  const BIRD_RADIUS = 5;
  const SEAWEED_TILES = [[2529, 4583], [2542, 4582], [2512, 4591], [2555, 4545], [2556, 4574]];
  /** Monkeys handed over whose skin and bones have not come yet: player -> the exchange. */
  const skinDue = new WeakMap();
  const returnTiles = new WeakMap();
  /** The held entry of the talk a watched hunt plays in the middle of. */
  const heldTalks = new WeakMap();

  const progress = (player) => t.state(player, KEY.TAMAYU);
  const agility = (player) => t.state(player, KEY.AGILITY);
  const flags = (player) => t.state(player, KEY.SPEAR);
  const used = (player) => t.lastUsedItem.get(player);
  /** "After helping him (e.g. having given him a spear and an agility potion)" (Wiki transcript). */
  const helped = (player) => Boolean(flags(player) & 1) && agility(player) > 0;
  const watched = (player) => progress(player) >= TAMAYU.WATCHED;
  const hasSlain = (player) => t.state(player, KEY.SHAIKAHAN_SLAIN) > 0;
  const huntOver = (player) => progress(player) >= TAMAYU.DONE;

  function variant({ player, npcId }) {
    if (!IDS.has(npcId)) return null;
    t.lastUsedItem.delete(player);
    const value = progress(player);
    if (t.stage(player) >= STAGE.COMPLETE && value >= TAMAYU.DONE) return value >= TAMAYU.CLAIMED ? VARIANT.STALL : VARIANT.REWARD;
    if (t.stage(player) < STAGE.STARTED) return null;
    if (value >= TAMAYU.DONE) return VARIANT.TRIUMPH;
    if (value >= TAMAYU.WATCHED) return VARIANT.LATER;
    if (value >= TAMAYU.MET) return VARIANT.AGAIN;
    t.setState(player, KEY.TAMAYU, TAMAYU.MET);
    return VARIANT.FIRST;
  }

  function condition({ player, stepId }) {
    const item = used(player);
    const doses = POTIONS.get(item) ?? 0;
    if (DOSE_CONDITIONS.has(stepId)) return doses === DOSE_CONDITIONS.get(stepId);
    switch (stepId) {
      case MONKEY_TOO_EARLY: return (item === ITEM.MONKEY_CORPSE || item === ITEM.STUFFED_MONKEY) && !helped(player) && !huntOver(player);
      case CORPSE_AFTER_HELPING: return item === ITEM.MONKEY_CORPSE && helped(player);
      case STUFFED_AFTER_HELPING: return item === ITEM.STUFFED_MONKEY && helped(player);
      case SKIN_USED: return item === ITEM.MONKEY_SKIN;
      case OFFER_TO_SLAY: case OFFER_TO_SLAY_AGAIN: return !hasSlain(player);
      case ALREADY_SLAIN: case ALREADY_SLAIN_AGAIN: return hasSlain(player);
      // A partial potion before the spear has the Wiki's "beginning to match" lines; a full one (and any after
      // the spear) the dose branches, as both captures hand a four-dose one first.
      case POTION_BEFORE_SPEAR: return doses > 0 && doses < 4 && !(flags(player) & 1) && watched(player);
      case POTION_AFTER_SPEAR: return doses > 0 && watched(player);
      case NOT_FOUR_DOSES: return doses > 0 && doses < 4;
      case NEXT_BATTLE: return false;
      case SPEAR_USED: return isSpear(item) && watched(player) && !huntOver(player);
      // The outcome branches are the hunt's, played once it ends (see hunt()).
      case SPEAR_HUNT: case AGILE_HUNT: case POISON_HUNT: case WINNING_HUNT: return false;
      case MONKEY_USED: return (item === ITEM.MONKEY_CORPSE || item === ITEM.STUFFED_MONKEY) && huntOver(player);
      default: return null;
    }
  }

  function drinkPotion(player) {
    const item = used(player);
    const doses = POTIONS.get(item) ?? 0;
    if (!doses || !t.held(player, item)) return 0;
    t.take(player, item);
    t.setState(player, KEY.AGILITY, Math.min(4, agility(player) + doses));
    return item;
  }

  /** The partial potion before the spear is taken as its branch is chosen; it has no box. */
  function chosen({ player, stepId }) {
    if (stepId === POTION_BEFORE_SPEAR) drinkPotion(player);
  }

  function line(event) {
    const { player, npcId, text } = event;
    if (!IDS.has(npcId) || !t.isPage(event)) return;
    // His first potion, before the spear (fbeb42e0 t7155) or after it (8c29c761 t17906): the player says only "I've
    // noticed you commenting on the Shaikahan's agility. Try drinking this potion."
    if (text === MORE_POTION && !agility(player)) event.skip = true;
    // His word on the first hunt is one of two (8c29c761 t17868); how often each comes is ours. With a spear it is the Wiki's.
    if (text === TOO_AGILE && !(flags(player) & 1) && Math.random() < 0.5) event.text = CANNOT_MATCH;
    if (text === JOIN) {
      event.after = () => {
        player.getPacketSender().sendInterfaceRemoval();
        hunt(player, event.npc, null);
      };
    }
  }

  function action(event) {
    const { player, stepId, npc } = event;
    if (!player || !stepId) return;
    if (POTION_BOXES.has(stepId)) {
      if (!t.handsIn(event, used(player))) return;
      event.box = { items: [drinkPotion(player)] };
      return;
    }
    if (stepId === SPEAR_BOX) {
      const item = used(player);
      if (!t.handsIn(event, item)) return;
      t.take(player, item);
      t.setState(player, KEY.SPEAR, spearFlags(item));
      event.box = { items: [item] };
      return;
    }
    if (stepId === WATCH_HUNT) {
      // "Lead the way.": the hunt, then his lines once the player is back (local 1001562 tick 7122).
      event.wait = (resume) => {
        heldTalks.set(player, player.getDialogueManager().getCurrent());
        playHunt(player, false, () => {
          t.raise(player, KEY.TAMAYU, TAMAYU.WATCHED);
          t.talks.carried(event);
          resume();
        });
      };
      return;
    }
    if (HUNT_ACTIONS.has(stepId)) {
      event.handled = true;
      return;
    }
    if (CORPSE_BOXES.has(stepId)) {
      const item = used(player);
      if (!t.handsIn(event, item)) return;
      t.take(player, item);
      const stuffed = item === ITEM.STUFFED_MONKEY;
      if (stuffed) t.give(player, ITEM.SEAWEED);
      skinDue.set(player, t.exchange(event, () => {
        t.give(player, ITEM.MONKEY_SKIN);
        t.give(player, ITEM.MONKEY_BONES);
      }, () => t.give(player, ITEM.MONKEY_CORPSE))); // its seaweed is back already
      event.box = { items: [ITEM.MONKEY_CORPSE], pauseTicks: SKINNING_TICKS, onPause: t.inPause(event, 1, () => t.npcAnimation(npc, SKINNING)) };
      return;
    }
    if (SKIN_BOXES.has(stepId)) {
      const given = skinDue.get(player)?.settle();
      skinDue.delete(player);
      t.lastUsedItem.delete(player);
      if (given) event.box = { items: [ITEM.MONKEY_SKIN] };
      else event.handled = event.end = true;
      return;
    }
    if (SKIN_STEPS.has(stepId)) {
      event.handled = true; // came with the box
      return;
    }
    if (stepId === TRAINS) {
      event.box = { statement: true };
      return;
    }
    if (stepId === FIGHTING_XP) {
      // The spear first: a level-up's pop-up would end the talk before its own step.
      if (claimSpear(player)) {
        t.addXp(player, Skill.ATTACK, 2500);
        t.addXp(player, Skill.STRENGTH, 2500);
      }
      event.handled = true;
      return;
    }
    if (stepId === SPEAR_REWARD_BOX) {
      claimSpear(player);
      event.box = { items: [ITEM.RUNE_SPEAR_KP] };
      return;
    }
    if (stepId === SPEAR_REWARD) event.handled = true;
  }

  /** Tamayu's spear, once (BarbarianTraining.plugin.js reads the claimed stage). */
  function claimSpear(player) {
    if (progress(player) >= TAMAYU.CLAIMED) return false;
    t.give(player, ITEM.RUNE_SPEAR_KP);
    t.setState(player, KEY.TAMAYU, TAMAYU.CLAIMED);
    return true;
  }

  /** "Take me on your next hunt": the outcome his spear and doses give, then what he says of it. */
  function hunt(player, npc) {
    const bits = flags(player);
    const agile = agility(player) >= 4;
    if ((bits & 4) && agile) {
      playHunt(player, true, () => {
        t.raise(player, KEY.TAMAYU, TAMAYU.DONE);
        t.updateBrothers(player);
      });
      return;
    }
    const outcome = (bits & 2) && agile ? POISON_HUNT
      : (bits & 1) && agile ? AGILE_HUNT
        : bits & 1 ? SPEAR_HUNT_LINES
          : agility(player) > 0 ? NEXT_BATTLE
            : null;
    playHunt(player, false, () => {
      const lines = outcome
        ? t.findStep((step) => step?.id === outcome)?.steps
        : t.findStep((step) => step?.text === "Yes" && step.steps?.some((inner) => inner?.id === WATCH_HUNT))?.steps;
      const spoken = (lines ?? []).filter((step) => step?.type === "line");
      if (spoken.length) t.play(player, NPC.TAMAYU[0], VARIANT.USED, () => spoken, npc);
    });
  }

  /** One blow between a Tamayu and a beast: their animations and, for the pair the player watches, its two sounds. */
  function blow(player, tamayu, beast, { his, heard, last = false }) {
    tamayu?.performAnimation?.(new Animation(his ? SPEAR_SPIKE : SPEAR_BLOCK));
    beast?.performAnimation?.(new Animation(his ? BEAST_BLOCK : BEAST_ATTACK));
    if (!heard) return;
    const sender = player.getPacketSender();
    const cry = last ? BEAST_DEATH_SOUND : BEAST_HIT_SOUND;
    const hurt = TAMAYU_HIT_SOUNDS[Math.floor(Math.random() * TAMAYU_HIT_SOUNDS.length)];
    sender.sendSound(his ? SPEAR_SOUND : BEAST_ATTACK_SOUND, 1, 0);
    sender.sendSound(his ? cry : hurt, 1, 0);
  }

  /** The arena's birds and seaweed, which live's share with the hunt. */
  function furnish(scene) {
    const { Item, ItemOnGroundManager } = api.core;
    for (const [id, x, y] of BIRDS) Scenes.actor(scene, id, [x, y, 0], null, { wanderRadius: BIRD_RADIUS });
    for (const [x, y] of SEAWEED_TILES) {
      Scenes.prop(ItemOnGroundManager.registerLocation(scene.owner, new Item(ITEM.SEAWEED, 1), new Location(x, y, 0), scene.area, { goesGlobal: false }));
    }
  }

  function playHunt(player, victory, onEnd) {
    if (Scenes.get(player)) return;
    returnTiles.set(player, player.getLocation().clone());
    const scene = Scenes.open(player, "tbwt-hunt", ARENA);
    // Live leaves the side tabs and the minimap as they are; the clicks are held instead (holdSceneClicks below).
    player.getMovementQueue().reset().setBlockMovement(true);
    player.setUntargetable(true);
    player.moveTo(PLAYER_TILE);
    player.setPositionToFace(new Location(LOOK[0], LOOK[1], 0));
    const tamayu = Scenes.actor(scene, NPC.HUNT_TAMAYU, [2523, 4567, 0], [2524, 4567]);
    const beast = Scenes.actor(scene, NPC.HUNT_SHAIKAHAN, [2524, 4567, 0], [2523, 4567]);
    furnish(scene);
    const cameraTicks = victory ? [2, 5, 8, 11] : [1, 5, 9, 13, 17, 21];
    cameraTicks.forEach((tick, index) => during(scene, tick, () => Scenes.camera(player, CAMERA[index], LOOK, RATES)));
    const ticks = victory ? WIN.ticks : WATCH_TICKS;
    for (let tick = 1; tick <= ticks; tick++) during(scene, tick); // looked at on every tick, for another dialogue
    for (let tick = 1; tick <= ticks; tick += BLOW_TICKS) {
      during(scene, tick, () => blow(player, tamayu, beast, { his: Math.random() < HIS_BLOWS, heard: !victory || tick < WIN.at }));
    }
    if (victory) playWin(player, scene);
    // Leaving the arena ends the scene, and the hunt is still to be watched.
    during(scene, ticks, () => {
      heldTalks.delete(player);
      Scenes.end(player);
      player.moveTo(victory ? BESIDE_THE_WIN : WATCHED_FROM[Math.floor(Math.random() * WATCHED_FROM.length)]);
      returnTiles.delete(player);
      onEnd?.();
    });
  }

  /** Whether something else has the chat: the hunt has none open but the held talk a watched one is in, and that still held. */
  function interrupted(player) {
    return player.getDialogueManager().getCurrent() !== heldTalks.get(player) || player.getPacketSender().getChatboxGroupId() >= 0;
  }

  /** The hunt is off, and the player stays where something else has put them. */
  function letGo(player) {
    returnTiles.delete(player);
    Scenes.end(player);
  }

  /** The hunt is off, still to be watched, and the player back where they set off; what has the chat keeps it. */
  function breakOff(player) {
    const back = returnTiles.get(player);
    letGo(player); // of the held talk too (huntEnded)
    player.moveTo(back);
  }

  /** The win, a little east of the first pair: every blow is his, and the fourth is the beast's last. */
  function playWin(player, scene) {
    const [tx, ty] = WIN.tamayu;
    const [bx, by] = WIN.beast;
    let victor = null;
    let beaten = null;
    during(scene, WIN.at, () => {
      player.moveTo(WIN.player);
      victor = Scenes.actor(scene, NPC.HUNT_TAMAYU_VICTOR, WIN.tamayu, [bx, by]);
      beaten = Scenes.actor(scene, NPC.HUNT_SHAIKAHAN, WIN.beast, [tx, ty]);
      Scenes.camera(player, WIN.camera, WIN.look, RATES);
    });
    for (let tick = WIN.firstSay; tick <= WIN.lastBlow; tick += BLOW_TICKS) {
      during(scene, tick, () => blow(player, victor, beaten, { his: true, heard: true, last: tick === WIN.lastBlow }));
    }
    during(scene, WIN.firstSay, () => victor?.forceChat?.("The end approaches, Shaikahan!"));
    during(scene, WIN.secondSay, () => {
      victor?.forceChat?.("Gods! Witness this triumph!");
      player.getPacketSender().sendJingle(WIN_JINGLE, 0);
    });
  }

  function useOn(event) {
    const { player, itemId } = event;
    const npcId = event.npcId ?? event.target?.getId?.();
    if (!IDS.has(npcId) || t.stage(player) < STAGE.STARTED) return;
    const npc = event.npc ?? event.target ?? null;
    if (itemId === ITEM.MONKEY_CORPSE || itemId === ITEM.STUFFED_MONKEY) {
      t.lastUsedItem.set(player, itemId);
      if (huntOver(player)) {
        // The skinning sits behind the Wiki's "end" in the triumph talk: play its condition alone.
        t.play(player, npcId, VARIANT.TRIUMPH, (steps) => steps.filter((step) => step?.type === "condition"), npc);
      } else {
        t.play(player, npcId, VARIANT.USED, undefined, npc);
      }
      event.handled = true;
      return;
    }
    if (itemId === ITEM.MONKEY_SKIN) {
      t.lastUsedItem.set(player, itemId);
      t.play(player, npcId, VARIANT.USED, undefined, npc);
      event.handled = true;
      return;
    }
    if (huntOver(player) || !watched(player) || (!POTIONS.has(itemId) && !isSpear(itemId))) return;
    t.lastUsedItem.set(player, itemId);
    t.play(player, npcId, VARIANT.USED, undefined, npc);
    event.handled = true;
  }

  function shaikahanDied({ killer, npcId }) {
    if (npcId === NPC.SHAIKAHAN && killer?.isPlayer?.()) t.setState(killer, KEY.SHAIKAHAN_SLAIN, 1);
  }

  /** On one of the two tiles a hunt puts the player on; nobody walks on the arena. Anyone elsewhere in it was put there by something else. */
  function stranded(player) {
    const at = player.getLocation();
    return at.equals(PLAYER_TILE) || at.equals(WIN.player);
  }

  /**
   * A logout ends the hunt before the logout hooks run; it is saved where the player set off from. A death or a move out of
   * the arena ends the talk the hunt was in, unless another has begun.
   */
  function huntEnded(player, _scene, logout) {
    const talk = heldTalks.get(player);
    heldTalks.delete(player);
    if (!logout) {
      const dialogues = player.getDialogueManager();
      if (talk && dialogues.getCurrent() === talk) dialogues.reset();
      return;
    }
    const back = returnTiles.get(player);
    returnTiles.delete(player);
    if (back && stranded(player)) player.setLocation(back);
  }

  const watching = (player) => Boolean(Scenes.get(player));

  /**
   * A step of the hunt, `tick` ticks in; none is played to a player who has died, or over another dialogue. One moved off the hunt's
   * own tile, about the arena or out of it, is let go there and then: not moved again, and the hunt still to be watched.
   */
  function during(scene, tick, step) {
    const { owner } = scene;
    Scenes.later(scene, tick, () => {
      if (died(owner)) return;
      if (!stranded(owner)) letGo(owner);
      else if (interrupted(owner)) breakOff(owner);
      else step?.();
    });
  }

  /** A death in the arena (poison) leaves its grave where the player set off from: nobody walks to the arena. */
  function graveOutside(request) {
    const back = request.player && watching(request.player) ? returnTiles.get(request.player) : null;
    if (back) request.tile = { x: back.getX(), y: back.getY(), z: back.getZ() };
  }

  /** Nothing leads out of the arena on foot: a player saved where a hunt had them starts beside Tamayu. */
  function login({ player }) {
    if (player && !Scenes.get(player) && stranded(player)) player.moveTo(AT_TAMAYU);
  }

  t.pauseAfter("Tamayu", READY, 4, ({ player, npc }) => t.npcAnimation(npc, DRINK), ({ player }) => POTIONS.has(used(player)));

  api.onNpcInteraction("Tamayu", { "Talk-to": t.talkTo(variant) });
  api.onNpcDialogueVariant(variant);
  api.onNpcDialogueCondition(condition);
  t.onTalk("npc-dialogue:condition", chosen);
  t.onTalk("npc-dialogue:line", line);
  t.onTalk("npc-dialogue:action", action);
  api.onItemOnNpc(useOn);
  api.onNpcDeath(shaikahanDied);
  api.onPlayerLogin(login);
  api.onCustomEvent("gravestones:grave-location", graveOutside);
  holdSceneClicks(api, watching);
  return { VARIANT, playHunt };
};
