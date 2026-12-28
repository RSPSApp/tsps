/**
 * My Arm's Big Adventure: the cast of its two cutscenes that nothing else
 * spawns, so their overhead lines have someone to be said over.
 *
 * The roof (rev 243, rsprox.com eb4e408053f84799a9a0ba42c756d1dd ticks
 * 14245-14320): as My Arm hands the dibber back, the Drunken Dwarf (4305)
 * appears at 2830,3690 and walks to 2830,3694, saying "'Ello, matey!" as he
 * arrives; he waves (105) at "You a dwarf."; My Arm's attack (4987) knocks
 * him off, and five ticks later his "Aaaargh - matey!" comes from an
 * invisible voice (716) at 2837,3693. Three ticks after that the Unnamed
 * troll child (759) appears at 2847,3694, walks to 2841,3690, pokes (5000)
 * at the patch and says "Ooh. Food for me?" ten ticks after appearing. All on
 * the real roof, as recorded.
 *
 * Tai Bwo Wannai ("Da Rumble in da Jungle", same recording ticks
 * 13200-13420): live plays it in a cutscene copy of the village (rebuilt from
 * 1952,5312) with My Arm (741) three tiles west of the player, and the
 * player's own avatar turned into Qutiedoll (2660), the Broodoo victim (6411)
 * and Jagbakoba (756) in turn. Here there is no copy: those forms are
 * owner-only NPCs beside the player, with the recorded animations (My Arm's
 * jumping 4991, attack 4987 and defence 4988; the broodoo dance 2401; the
 * fly-back 1157; Jagbakoba's spear 428/430). Ours: the tiles beside the
 * player (bar My Arm's recorded offset), and two ticks for a newcomer to be
 * in view before the line after it, and at most eight ticks for a blocked
 * walk-on before its line.
 *
 * Every cast member goes when their scene ends, when the conversation closes,
 * or when the player leaves, logs out or dies.
 */
module.exports = function createMyArmsCast(api, { PAGE, myArm, cropGrows }) {
  const { Animation, CountdownTask, Location, Task, TaskManager } = api.core;
  const Scenes = require("../QuestScenes").createQuestScenes(api);

  const ROOF_VARIANT = "the-rocs-after-my-arm-plants-the-gout-tubers";
  const RAMPAGE_VARIANT = "karamja-talking-to-murcaily-after-talking-to-my-arm";
  const SETTLE_TICKS = 2; // Ours: a spawned actor is in view before its line
  const ARRIVE_MAX_TICKS = 8; // Ours: a walk-on that is blocked still gives way to its line
  const KNOCK_TO_SHOUT_TICKS = 5; // recorded: My Arm's attack to the dwarf's "Aaaargh"
  const SHOUT_TO_CHILD_TICKS = 3; // recorded: "Aaaargh" to the child appearing
  const SHOUT_TO_CHILD_LINE_TICKS = 13; // recorded: "Aaaargh" to "Ooh. Food for me?"
  const CHILD_LINE_TO_GROWTH_TICKS = 3; // recorded: "Ooh. Food for me?" to the crop shooting up (243/974863 ticks 14306-14309)
  const LEAVE_TICKS = 2; // Ours: a knocked-away actor is gone after its fly-back
  const SCENE_RADIUS = 16; // Ours: further than this from where it began, the scene is over

  const DRUNKEN_DWARF = 4305; // swan_drunkendwarf
  const VOICE = 716; // desert_treasure_invisible_npc
  const TROLL_CHILD = 759; // myarm_troll_child
  const SCENE_MY_ARM = 741; // myarm_silent
  const QUTIEDOLL = 2660; // wom_fakeplayer2
  const BROODOO_VICTIM = 6411; // tbwcu_broodoo_disease
  const JAGBAKOBA = 756; // myarm_jagbakoba

  const ARM_ATTACK = 4987, ARM_DEFEND = 4988, ARM_JUMP = 4991;
  const DWARF_WAVE = 105, CHILD_POKE = 5000, BROODOO_DANCE = 2401, FLY_BACK = 1157, SPEAR_SPIKE = 428, SPEAR_BLOCK = 430;

  const scenes = new WeakMap(); // player -> { anchor, cast: Map<key, npc> }

  const sceneOf = (player) => scenes.get(player);
  const cast = (player, key) => sceneOf(player)?.cast.get(key);
  const animate = (npc, animation) => npc?.performAnimation(new Animation(animation));

  function clear(player) {
    const scene = scenes.get(player);
    if (!scene) return;
    scenes.delete(player);
    for (const npc of scene.cast.values()) api.removeNpc(npc);
  }

  /** Opens a scene: its cast is cleared once it ends, the talk closes or the player goes. */
  function open(player) {
    clear(player);
    const scene = { anchor: player.getLocation().clone(), cast: new Map() };
    scenes.set(player, scene);
    const manager = player.getDialogueManager();
    TaskManager.submit(new (class extends Task {
      execute() {
        if (scenes.get(player) !== scene) return this.stop();
        const at = player.getLocation();
        const gone = !player.isRegistered() || player.getHitpoints() <= 0 || !manager.getCurrent()
          || at.getZ() !== scene.anchor.getZ() || at.getDistance(scene.anchor) > SCENE_RADIUS;
        if (!gone) return;
        clear(player);
        this.stop();
      }
    })(1, player, false));
  }

  function spawn(player, key, id, x, y, z = 0) {
    const scene = sceneOf(player);
    if (!scene) return null;
    const npc = api.spawnNpc({ id, x, y, z, wanderRadius: 0, owner: player, ownerOnly: true });
    if (npc) scene.cast.set(key, npc);
    return npc;
  }

  function remove(player, key) {
    const scene = sceneOf(player);
    const npc = scene?.cast.get(key);
    if (!npc) return;
    scene.cast.delete(key);
    api.removeNpc(npc);
  }

  /** Knocked away: the fly-back, then gone. */
  function leave(player, key) {
    const scene = sceneOf(player);
    const npc = scene?.cast.get(key);
    if (!npc) return;
    animate(npc, FLY_BACK);
    TaskManager.submit(new CountdownTask(player, LEAVE_TICKS, () => {
      if (sceneOf(player) === scene) remove(player, key);
    }));
  }

  /** The newcomer is in view before the transcript goes on to their line. */
  const settle = (event, ticks = SETTLE_TICKS) => { event.wait = (resume) => Scenes.later(event.player, ticks, resume); };

  /** The walk-on reaches its tile (or is stopped) before the transcript goes on to its line. */
  function arrive(event, npc, tile) {
    const { player } = event;
    Scenes.walk(npc, tile);
    event.wait = (resume) => {
      let ticks = 0;
      TaskManager.submit(new (class extends Task {
        execute() {
          ticks++;
          if (npc?.isRegistered?.() && !npc.getLocation().equals(tile) && ticks < ARRIVE_MAX_TICKS) return;
          this.stop();
          resume();
        }
      })(1, player, false));
    };
  }

  function roofAction(event) {
    const { player } = event;
    switch (event.stepId) {
      case "wUPa93": // Cutscene begins.
        open(player);
        arrive(event, spawn(player, "dwarf", DRUNKEN_DWARF, 2830, 3690), new Location(2830, 3694, 0));
        return;
      case "otXtZm": // My Arm hits the dwarf away.
        animate(myArm(player), ARM_ATTACK);
        remove(player, "dwarf");
        spawn(player, "voice", VOICE, 2837, 3693);
        settle(event, KNOCK_TO_SHOUT_TICKS);
        return;
      case "Ame-i9": // Cutscene ends: the voice goes; the child stays while the talk lasts.
        remove(player, "voice");
        return;
      default:
    }
  }

  function rampageAction(event) {
    const { player } = event;
    const arm = cast(player, "my-arm");
    const beside = (dx, dy) => {
      const base = (arm ?? player).getLocation();
      return [base.getX() + dx, base.getY() + dy, base.getZ()];
    };
    switch (event.stepId) {
      case "tEd55o": { // Cutscene begins: My Arm three tiles west of the player and one south (recorded).
        open(player);
        const here = player.getLocation();
        spawn(player, "my-arm", SCENE_MY_ARM, here.getX() - 3, here.getY() - 1, here.getZ());
        settle(event);
        return;
      }
      case "OviJ7B": // Fade to My Arm hitting a medium jungle.
      case "GvdmaW": // My Arm hits the medium jungle again.
        animate(arm, ARM_JUMP);
        return;
      case "gpwtb9": // Qutiedoll approaches My Arm.
        spawn(player, "qutiedoll", QUTIEDOLL, ...beside(-2, -1));
        settle(event);
        return;
      case "usBBLa": // Qutiedoll runs away. Murcaily approaches My Arm.
        remove(player, "qutiedoll");
        return;
      case "FEmTAP": // A broodoo victim appears.
        animate(spawn(player, "broodoo", BROODOO_VICTIM, ...beside(1, -1)), BROODOO_DANCE);
        settle(event);
        return;
      case "GTqINW": // The broodoo victim attacks My Arm.
        animate(cast(player, "broodoo"), BROODOO_DANCE);
        animate(arm, ARM_DEFEND);
        return;
      case "7dh2Qc": // My Arm punches the broodoo victim away.
        animate(arm, ARM_ATTACK);
        leave(player, "broodoo");
        return;
      case "b4deYq": // My Arm starts hitting another medium jungle. Murcaily returns with Jagdakobo.
        animate(arm, ARM_JUMP);
        spawn(player, "jagbakoba", JAGBAKOBA, ...beside(2, 0));
        settle(event);
        return;
      case "lXZclm": // Jagdakobo attacks My Arm.
        animate(cast(player, "jagbakoba"), SPEAR_SPIKE);
        animate(arm, ARM_DEFEND);
        return;
      case "Ez6kNs": // Jagdakobo and My Arm fight.
        animate(cast(player, "jagbakoba"), SPEAR_BLOCK);
        animate(arm, ARM_ATTACK);
        return;
      case "6GltO4": // My Arm punches Jagdakobo away.
        animate(arm, ARM_ATTACK);
        leave(player, "jagbakoba");
        return;
      case "SAtd2w": // Cutscene ends.
        clear(player);
        return;
      default:
    }
  }

  function handleAction(event) {
    const { player, playing } = event;
    if (!player || playing?.page !== PAGE) return;
    if (playing.variant === ROOF_VARIANT) roofAction(event);
    else if (playing.variant === RAMPAGE_VARIANT) rampageAction(event);
  }

  /**
   * The transcript's "Drunken dwarf" and "Jagdakobo" are the cache's "Drunken Dwarf" and "Jagbakoba", which the name
   * lookup would not find: their lines are bound to the cast member who says them once that one is in view. The dwarf's
   * wave and the child's poke go with the lines they were recorded on.
   */
  function handleLine(request) {
    const { player, playing, step } = request;
    if (!player || playing?.page !== PAGE || step?.presentation !== "overhead" || !sceneOf(player)) return;
    let speaker = null;
    if (playing.variant === ROOF_VARIANT) {
      if (step.speaker === "Drunken dwarf") speaker = cast(player, "dwarf") ?? cast(player, "voice");
      if (step.speaker === "My Arm" && step.text === "You a dwarf.") {
        const dwarf = cast(player, "dwarf");
        request.before = () => animate(dwarf, DWARF_WAVE);
      } else if (step.speaker === "Drunken dwarf" && step.text === "Aaaargh - matey!") {
        const scene = sceneOf(player);
        request.before = () => Scenes.later(player, SHOUT_TO_CHILD_TICKS, () => {
          if (sceneOf(player) !== scene) return;
          Scenes.walk(spawn(player, "child", TROLL_CHILD, 2847, 3694), new Location(2841, 3690, 0));
        });
        request.overheadTicks = SHOUT_TO_CHILD_LINE_TICKS;
      } else if (step.speaker === "Unnamed troll child") {
        const child = cast(player, "child");
        request.before = () => {
          animate(child, CHILD_POKE);
          Scenes.later(player, CHILD_LINE_TO_GROWTH_TICKS, () => cropGrows(player));
        };
      }
    } else if (playing.variant === RAMPAGE_VARIANT && step.speaker === "Jagdakobo") {
      speaker = cast(player, "jagbakoba");
    }
    const local = player.getLocalNpcs?.();
    const inView = speaker && (Array.isArray(local) ? local : [...(local?.values?.() ?? [])]).includes(speaker);
    if (inView) request.actors = [speaker];
  }

  function attach() {
    api.onCustomEvent("npc-dialogue:action", handleAction);
    api.onCustomEvent("npc-dialogue:line", handleLine);
    api.onPlayerLogout(({ player }) => clear(player));
  }

  return { attach, clear };
};
