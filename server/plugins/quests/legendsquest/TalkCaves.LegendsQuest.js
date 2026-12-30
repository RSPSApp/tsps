/**
 * Legends' Quest: the conversations of Ungadulu, Viyeldi and Echned Zekin, and the machinery Gujuo's
 * (TalkGujuo.LegendsQuest.js) share with them. The words are the dump's ("Legends' Quest"); this unit picks
 * the variant for each stage, answers the prose conditions, turns message steps into the boxes live shows and
 * runs what a line does on the tick the user's capture (rev 243, one whole run) does it:
 *
 * - Ungadulu across the flames (Investigate on the fire wall, t1557-1596, t1601-1620, t1914-1928): three
 *   messageboxes, the player's "Wow, that looks hot!" overhead with the second; stage 7 as his first line is
 *   continued (t1571); each possessed line turns him into ungadulu_bad (3958) with that head, the next line
 *   turns him back.
 * - Ungadulu inside the octagram before the demon is out (t3362-3378): two messageboxes, the change to 3958
 *   with the second, then with the chatbox closed his two overheads two ticks apart (the chant with seq 811),
 *   Attack/Defence/Strength down a level for two ticks, a hit and the change back, seq 860 two ticks later
 *   and his last line a tick after that.
 * - The Book of Binding on him (t3386-3393): stage 11 with the first messagebox, his line two ticks on, the
 *   second messagebox; as it is continued the Demon unit summons Nezikchened beside him.
 * - After the fight (t3621-3704): the seeds box (item 735), three seeds as the line after it is continued
 *   (t3664), "I already gave you some Yommi tree seeds." while they are held (t3682).
 * - At stage 20 (t6297-6386): his menu, and the dark dagger used on him (t6358-6363): objectbox 746, two
 *   lines, objectbox 748, the dagger swapped for Holy force as that box is continued.
 * - Viyeldi (t4819-4830): his first line, the messagebox, three more lines; the Lower unit takes him away.
 * - Echned Zekin, once the Lower unit has brought him to the player (t5446-5546, t6845-6861): the
 *   messageboxes, the dagger with its game message and stage 20 as "To complete your task..." is continued
 *   (t5541); at stage 20 "You seem filled with determination..." (t6845). Holy force used on him (t6872) is
 *   the Lower unit's cast. The glowing dagger goes on the final Continue when worn (e3c9417b t1356)
 *   or one tick later from the pack (fa746e61 t7198-7199). Both resolve on Continue here.
 *
 * Wiki (Transcript:Legends' Quest; no capture): which unrecorded messages are boxes (its tbox/mes marks), the
 * holy water thrown on Ungadulu, Confuse/Weaken/Curse cast on him, his later stages, Viyeldi attacked and
 * stabbed with the dark dagger, the dark dagger used on Echned, Echned's
 * anger without the dagger.
 */
const Gujuo = require("./TalkGujuo.LegendsQuest");

const P = {
  FREE: "freeing-ungadulu-", SUN: "metal-of-the-sun-", BOOK: "book-of-binding-", YOMMI: "growing-a-yommi-tree",
  CAVES: "into-the-viyeldi-caves-", SOURCE: "the-source-of-the-spring", GROW: "growing-the-yommi-tree-", END: "finishing-up",
};
/** Wiki: Transcript, "Investigating the fire wall from the inside". */
const INSIDE = Object.freeze({
  BOX: "The flames form a solid wall, rising straight up out of the ground. There's something odd about it...",
  TITLE: "What would you like to do?",
  LEAP: "Leap out of the flaming octagram.",
  ATTRACT: "Attract the shaman's attention.",
});
const V = Object.freeze({
  FIRE_WALL: `${P.FREE}investigating-the-fire-wall`,
  POSSESSED: `${P.SUN}talking-to-ungadulu`,
  SPELL: `${P.SUN}casting-confuse-weaken-or-curse-on-ungadulu`,
  HOLY_WATER: `${P.BOOK}hitting-ungadulu-while-he-is-possessed-with-holy-water`,
  BOOK: `${P.BOOK}using-the-binding-book-on-ungadulu`,
  FREED: P.YOMMI,
  DRIED: `${P.YOMMI}-talking-to-ungadulu`,
  SPIRIT: `${P.SOURCE}-talking-to-ungadulu-after-reaching-the-source`,
  DAGGER: `${P.SOURCE}-using-the-dark-dagger-on-ungadulu-light-path`,
  WATER: `${P.GROW}talking-to-ungadulu`,
  TOTEM: `${P.GROW}talking-to-ungadulu-after-making-a-new-totem-pole`,
  LEGEND: `${P.END}-talking-to-ungadulu`,
  VIYELDI: `${P.CAVES}picking-up-the-blue-hat`,
  VIYELDI_ATTACK: `${P.CAVES}picking-up-the-blue-hat-trying-to-attack-viyeldi`,
  VIYELDI_STAB: `${P.SOURCE}-killing-viyeldi-dark-path`,
  ECHNED: P.SOURCE,
  ECHNED_AGAIN: `${P.SOURCE}-talking-to-echned-again-after-agreeing-to-kill-viyeldi`,
  ECHNED_DAGGER: `${P.SOURCE}-using-the-dark-dagger-on-echned`,
  ECHNED_HOLY: `${P.SOURCE}-talking-to-echned-with-the-holy-force-spell-light-path`,
  ECHNED_FORCE: `${P.SOURCE}-using-the-holy-force-spell-on-echned-light-path`,
  ECHNED_GLOWING: `${P.SOURCE}-talking-to-echned-with-the-glowing-dagger-dark-path`,
  ECHNED_REVEALED: `${P.SOURCE}-talking-to-echned-after-giving-him-the-glowing-dagger-dark-path`,
});

/** Step ids of the dump (stable across regeneration: they hash the step). */
const STEP = Object.freeze({
  // The fire wall.
  WALL_SOLID: "84BSbB", WALL_FIGURE: "SWPxjs", WALL_WAVES: "qMTgRF", WALL_CONVULSES: "SI6qWZ",
  // Inside the octagram.
  INNER_BATTLE: "FxAxHS", EXPRESSION: "VXFHYz", CHANT: "FZr1q_", STRONGER: "hmyN5E", WRESTS: "3UboD5",
  SPELL_INSIDE_OK: "Gw_ryf", SPELL_INSIDE_FAIL: "8jhkOU", SPELL_OUTSIDE: "wm3f0J", SPELL_EYES: "2dw5-V", SPELL_FIZZLES: "vBnoS0",
  SOAKED: "Dzx24Y",
  BOOK_OPENS: "Q9AWPl", BOOK_DEMON: "AOXrun",
  // After the demon.
  SEEDS_BOX: "R0kro5", HAS_SEEDS: "S75CDg", LOST_SEEDS: "ICEC-L", STUDIES: "GrJkLQ", STUDIES_AGAIN: "Bb_5Op", MORE_SEEDS: "XTb2Y7",
  KILLED_VIYELDI: "_S4FaG", HEAD_IN_HANDS: "mHpPR2", DAGGER_PALE: "vgXQLs", DAGGER_PAPER: "OQ7R62", APPROACH: "gq3eB1",
  // Viyeldi.
  HAT: "nrv7eJ", WAVERS: "hpes0e", SLUMPS: "mEz955", CRUMPLES: "rBEvG3", STAB_GLOWS: "y1bxmS",
  // Echned Zekin.
  MIST: "cuyJpG", RASPING: "Rqv155", FAMILIAR: "MCD4yW", HEADLESS: "6xtwf8", CRACKLES: "Bk5d1X", DAGGER_APPEARS: "ZqAjeH",
  SHIMMERS: "j3Sc5e", NO_DAGGER: "YIpaUN", HAS_DAGGER: "rq2UHV", FADES: "Rpbp6_", ANGER: "aOU4jq", FINGER: "tR_kep",
  FINGER_DAMAGE: "JOTR09", HAND_BACK: "ubBFeK", CHILL: "eoVOzV", TAKES_GLOWING: "O5P-3-",
  REVEAL_FEAR: "EXBHlJ",
});

/** The words the capture has where the dump has none or others (each is listed for the dump's source). */
const TEXT = Object.freeze({
  ALREADY_SEEDS: "I already gave you some Yommi tree seeds. Try using those first.", // t3682
  PAWN: "Foolish Vacu... now thou shalt be my pawn...", // t3369; the dump ends "my pawn."
  TAKE_DAGGER: "You take the dagger and place it in your backpack.", // t5541
  NOTHING: "Nothing interesting happens.",
});

const POSSESSED = "Ungadulu (possessed)";
const SEQ = Object.freeze({ CASTING: 811, CRY: 860 });
const WAIT_STEP = "lq-ungadulu-wrests";
/** An overhead line, as this unit plays it: said over the speaker, the next step two ticks later (t3369-3373). */
const SAY_STEP = "lq-overhead";
const SAY_TICKS = 2;
const SEEDS = 3;

const { ownsAnywhere } = require("../OwnedItems.Quests");

function register(api, common) {
  const { loadTranscripts } = require("../QuestRuntime");
  const { PAGE, STAGE, NPC, ITEM, ATTR } = common;
  const { Skill, Animation, CombatSpells } = api.core;

  // ---- reading the dump ------------------------------------------------------------------------
  function steps(variant) {
    const found = loadTranscripts(api)?.[PAGE]?.variants?.[variant];
    if (!Array.isArray(found)) throw new Error(`${PAGE}: no "${variant}" transcript`);
    return found;
  }
  function flat(list, out = []) {
    for (const step of list ?? []) {
      out.push(step);
      flat(step.steps, out);
      for (const option of step.options ?? []) flat(option.steps, out);
    }
    return out;
  }
  const byId = (variant, id) => flat(steps(variant)).find((step) => step.id === id);
  const textOf = (variant, id) => String(byId(variant, id)?.text ?? "");
  const isLine = (step) => step?.type === "line" || typeof step?.player === "string" || typeof step?.npc === "string";
  const spoken = (step) => step?.player ?? step?.text ?? step?.npc;
  /** The variant from its first line that starts with `start`, or without its first `count` steps. */
  const from = (start) => (list) => list.slice(Math.max(0, list.findIndex((step) => isLine(step) && String(spoken(step)).startsWith(start))));
  const without = (count) => (list) => list.slice(count);
  /** Every option node of a list of steps, nested ones included. */
  function optionsOf(list, out = []) {
    for (const step of list ?? []) {
      optionsOf(step.steps, out);
      for (const option of step.options ?? []) {
        out.push(option);
        optionsOf(option.steps, out);
      }
    }
    return out;
  }
  /** An option the dump only points elsewhere from ("above", "below", a branch call, "Same as ...", missing). */
  const pointsElsewhere = (option) => (option.steps ?? []).length > 0 && option.steps.every((step) =>
    step.type === "jump" || step.type === "missing"
    || (step.type === "action" && /^(Same as|Continues from)/.test(String(step.text ?? ""))));
  const label = (text) => String(text ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");

  // ---- the conversation in play ------------------------------------------------------------------
  /**
   * A group is one NPC's conversations: `{ head, variants, shown, after, boxes, actions, answers, menus, alias,
   * line?, choice?, hidden? }`. `shown`/`after` map a line's words to what it does as it shows or is continued;
   * `boxes` a message step's id to `{ statement | items, run?, after?, plain?, silent?, ...box options }`;
   * `menus` the line before a menu to the options live shows after it, where the dump's differ.
   */
  const groups = {};
  /** player -> { group, head, variant, npc, last }: the conversation of ours they are in. */
  const talking = new WeakMap();
  const stateOf = (event) => {
    const state = event?.player && talking.get(event.player);
    if (!state || event.playing?.page !== PAGE || event.playing.variant !== state.variant) return null;
    return state;
  };

  function play(player, group, variant, { npc = null, select, data = {}, page = PAGE } = {}) {
    const head = groups[group].head;
    const state = { group, head, variant, npc, last: null, ...data };
    talking.set(player, state);
    if (common.play(player, head, variant, (raw) => staged(select ? select(raw) : raw), npc, page) === false) return false;
    return true;
  }

  /**
   * The steps with each overhead line as a step of this unit's: the speaker is the NPC of the conversation
   * (a private spawn, or one that has changed form, is not found by name), on the capture's clock.
   */
  function staged(list) {
    return (list ?? []).map((step) => {
      if (isLine(step) && step.presentation === "overhead") {
        return { type: "action", id: SAY_STEP, text: spoken(step), by: typeof step.player === "string" ? "player" : "npc", speaker: step.speaker };
      }
      const copy = { ...step };
      if (Array.isArray(step.steps)) copy.steps = staged(step.steps);
      if (Array.isArray(step.options)) copy.options = step.options.map((option) => ({ ...option, steps: staged(option.steps) }));
      return copy;
    });
  }
  function say(event, state) {
    const { player, step } = event;
    event.handled = true;
    const text = groups[state.group].say ? groups[state.group].say(step, state, player) : step.text;
    if (!text) return;
    if (step.by === "player") player.forceChat(text);
    else if (state.npc?.isRegistered?.() !== false) state.npc?.forceChat?.(text);
    event.wait = (resume) => {
      const current = common.talks.during(player);
      common.later(player, SAY_TICKS, () => { if (current()) resume(); });
    };
  }

  const canonical = new Map();
  /** The option with `text` that has its own lines: the variant's own first, then the NPC's others. */
  function optionWith(group, text, variant = null) {
    const wanted = label(groups[group].alias?.[text] ?? text);
    const key = `${group}|${variant}|${wanted}`;
    if (!canonical.has(key)) {
      let found = null;
      for (const name of [variant, ...groups[group].variants]) {
        if (!name) continue;
        found = optionsOf(steps(name)).find((option) => label(option.text) === wanted && !pointsElsewhere(option) && option.steps?.length);
        if (found) break;
      }
      canonical.set(key, found ?? null);
    }
    return canonical.get(key);
  }
  /** An option as live plays it: one that only points elsewhere gets the lines of the option it names. */
  function resolved(state, option) {
    if (!pointsElsewhere(option)) return option;
    const target = optionWith(state.group, option.text, state.content ?? state.variant);
    return target ? { ...option, steps: staged(target.steps) } : option;
  }
  function labelled(state, text, offered) {
    const own = offered.find((option) => option.text === text);
    if (own && !pointsElsewhere(own)) return own;
    const target = optionWith(state.group, text, state.content ?? state.variant);
    if (target) return { text, steps: staged(target.steps) };
    return own ?? null;
  }

  function handleMenu(notice) {
    const state = notice?.player && talking.get(notice.player);
    if (!state || notice.npcId !== state.head || !Array.isArray(notice.options)) return;
    const group = groups[state.group];
    const labels = group.menus?.get(state.last);
    let options = labels
      ? labels.map((text) => labelled(state, text, notice.options)).filter(Boolean)
      : notice.options.map((option) => resolved(state, option));
    if (group.hidden) options = options.filter((option) => !group.hidden(notice.player, option.text, state));
    notice.options = options;
  }

  function handleChoice(choice) {
    const state = stateOf(choice);
    if (state) groups[state.group].choice?.(choice, state);
  }

  function handleLine(request) {
    const state = stateOf(request);
    if (!state) return;
    const { player } = request;
    const group = groups[state.group];
    const text = String(request.text ?? "");
    group.line?.(request, state, text);
    if (request.skip) return;
    const shown = group.shown?.get(text);
    const after = group.after?.get(text);
    const before = request.before;
    request.before = () => {
      before?.();
      state.last = text;
      shown?.(player, state);
    };
    if (after) {
      const later = request.after;
      request.after = () => { later?.(); after(player, state); };
    }
  }

  function handleAction(event) {
    const state = stateOf(event);
    if (!state) return;
    const { player } = event;
    const group = groups[state.group];
    if (event.kind !== "message") {
      if (event.stepId === SAY_STEP) say(event, state);
      else group.actions?.get(event.stepId)?.(event, state);
      return;
    }
    const box = group.boxes?.get(event.stepId) ?? group.message?.(event, state);
    if (!box) return;
    if (box.text) event.text = box.text;
    box.run?.(player, state, event);
    if (box.silent) { event.handled = true; return; }
    if (box.plain) return;
    event.box = box.items ? { items: typeof box.items === "function" ? box.items(player, state) : box.items } : { statement: true };
    for (const key of ["delayTicks", "pauseTicks", "holdTicks"]) if (box[key]) event.box[key] = box[key];
    if (box.after) event.after = () => box.after(player, state);
  }

  function answerCondition({ player, stepId, pages }) {
    if (!player || !stepId || (pages && !pages.some((entry) => entry.page === PAGE))) return null;
    for (const group of Object.values(groups)) {
      const answer = group.answers?.get(stepId);
      if (answer) return answer(player) === true;
    }
    return null;
  }

  // ---- shared helpers ----------------------------------------------------------------------------
  const stage = (player) => common.stage(player);
  const at = (stages, run) => (player, state) => { if ([].concat(stages).includes(stage(player))) run(player, state); };
  const realId = (npc) => npc?.getRealId?.() ?? npc?.getId?.();
  const statement = Object.freeze({ statement: true });
  const silent = Object.freeze({ silent: true });
  const level = (player, skill) => player.getSkillManager().getMaxLevel(skill);
  function nearestNpc(id, location, range) {
    let best = null;
    let bestDistance = Infinity;
    for (const npc of api.core.World?.getNpcs?.() ?? []) {
      if (!npc || realId(npc) !== id) continue;
      const loc = npc.getLocation();
      if (loc.getZ() !== location.getZ()) continue;
      const distance = Math.max(Math.abs(loc.getX() - location.getX()), Math.abs(loc.getY() - location.getY()));
      if (distance <= range && distance < bestDistance) { best = npc; bestDistance = distance; }
    }
    return best;
  }
  const hasSeeds = (player) => common.has(player, ITEM.YOMMI_SEEDS) || common.has(player, ITEM.YOMMI_SEEDS_GERMINATED);

  // ---- Ungadulu ------------------------------------------------------------------------------------
  /**
   * Inside the fire wall: the octagram's floor, from the capture's tiles (walls at x 2788 and y 9324/9333, the
   * player inside on (2790,9332) and (2795,9326)). The Caves unit's own test is used when it offers one.
   */
  function insideOctagram(player) {
    const own = common.units.caves?.insideOctagram?.(player);
    if (typeof own === "boolean") return own;
    const location = player.getLocation();
    const x = location.getX(), y = location.getY();
    if (location.getZ() !== 0 || x < 2789 || x > 2796 || y < 9325 || y > 9332) return false;
    return Math.abs(x - 2792.5) + Math.abs(y - 9328.5) <= 6;
  }
  const ungaduluNear = (player) => nearestNpc(NPC.UNGADULU, player.getLocation(), 20);

  /** Live changes the one Ungadulu for everyone; he is himself again once the conversation is gone. */
  const possessed = new WeakMap();
  const SCENE_CHECKS = 5; // of two ticks each
  const HELD_CHECKS = 25; // Ours: he is everyone's, so one box left open does not keep him changed
  const heldChecks = new WeakMap();
  function transform(player, npc, bad) {
    if (!npc || typeof npc.setNpcTransformationId !== "function") return;
    if (!bad) {
      if (possessed.has(npc)) npc.setNpcTransformationId(-1);
      possessed.delete(npc);
      return;
    }
    npc.setNpcTransformationId(NPC.UNGADULU_POSSESSED);
    heldChecks.set(npc, 0);
    if (possessed.has(npc)) { possessed.set(npc, player); return; }
    possessed.set(npc, player);
    // A scene between two boxes is a few ticks; one that another dialogue has cut off does not hold him for good.
    let idle = 0;
    const watch = () => {
      const owner = possessed.get(npc);
      if (!owner) return;
      const state = talking.get(owner);
      const here = owner.isRegistered?.() !== false && state?.npc === npc;
      const chat = here && (owner.getDialogueManager().getCurrent?.() || api.core.MultiChatboxPrompt?.getPending?.(owner));
      idle = chat ? 0 : idle + 1;
      const held = (heldChecks.get(npc) ?? 0) + 1;
      heldChecks.set(npc, held);
      const open = held <= HELD_CHECKS && (chat || (here && state.scene && idle <= SCENE_CHECKS));
      if (!open) return transform(owner, npc, false);
      common.worldLater(2, watch);
    };
    common.worldLater(2, watch);
  }

  function ungaduluLine(request, state) {
    const { step } = request;
    if (typeof step?.player === "string") return;
    const bad = step?.speaker === POSSESSED;
    request.speakerName = "Ungadulu";
    // t3389: the book's line is said with his own head; elsewhere a possessed line shows ungadulu_bad.
    const changes = state.variant !== V.BOOK;
    request.speakerId = bad && changes ? NPC.UNGADULU_POSSESSED : NPC.UNGADULU;
    if (changes) request.before = () => transform(request.player, state.npc, bad);
  }
  function ungaduluSays(step, state) {
    // t1563: the player's cry is said with the second box.
    if (step.by === "player") return null;
    if (state.variant === V.POSSESSED) state.scene = true;
    return step.text.startsWith("Foolish Vacu") ? TEXT.PAWN : step.text;
  }

  /** t3373-3378: the drain, then the hit and the change back, his cry and the last line. */
  function drain(player, state) {
    const skills = player.getSkillManager();
    const drained = [Skill.ATTACK, Skill.DEFENCE, Skill.STRENGTH].map((skill) => {
      const current = skills.getCurrentLevel(skill);
      // Ours: one level each, as the capture's sample (60/58/58 to 59/57/57); no source gives a rule.
      skills.setCurrentLevel(skill, Math.max(0, current - 1), true);
      return [skill, current];
    });
    state.drained = drained;
    state.restore = () => {
      state.drained = null;
      for (const [skill, value] of drained) if (skills.getCurrentLevel(skill) < value) skills.setCurrentLevel(skill, value, true);
      state.restore = null;
    };
  }
  // A save can precede logout cleanup during the two ticks of temporary stat loss.
  function snapshot({ player, save }) {
    const drained = talking.get(player)?.drained;
    if (!drained) return;
    const levels = save.getSkills().level;
    for (const [skill, value] of drained) levels[skill.getIndex()] = Math.max(levels[skill.getIndex()], value);
  }
  function wrests(event, state) {
    const { player } = event;
    const npc = state.npc;
    event.handled = true;
    event.wait = (resume) => {
      const restore = () => {
        if (possessed.get(npc) === player) transform(player, npc, false);
        state.restore?.();
      };
      const current = common.talks.during(player, restore);
      common.later(player, 2, () => {
        // Ours: 1 to 7, Ungadulu's listed max hit (Wiki: Ungadulu); the capture's sample is 5.
        if (current() && insideOctagram(player)) common.hit(player, 1 + Math.floor(Math.random() * 7));
        restore();
      });
      common.later(player, 4, () => current() && npc?.performAnimation?.(new Animation(SEQ.CRY)));
      common.later(player, 5, () => { if (current()) { state.scene = false; resume(); } });
    };
  }

  /** t3393: the Demon unit has him fall, brings Nezikchened up beside him and opens the fight. */
  function summonFromUngadulu(player, state) {
    common.units.demon?.summon?.(player, "octagram", null, { npc: state.npc });
  }
  /** For the Demon unit, once Nezikchened is beaten in the octagram: Ungadulu is himself again. */
  function ungaduluFreed(player) {
    const npc = player && ungaduluNear(player);
    if (npc) transform(player, npc, false);
  }

  function giveSeeds(player) {
    if (!hasSeeds(player)) common.give(player, ITEM.YOMMI_SEEDS, SEEDS);
  }
  /** The dagger of Echned's the player handed over (the dark one, or the glowing one: Wiki, Holy force). */
  const daggerOf = (player, state) => state.used ?? (common.has(player, ITEM.DARK_DAGGER) ? ITEM.DARK_DAGGER : ITEM.GLOWING_DAGGER);
  function swapDagger(player, state) {
    if (!common.takeOffered(player, state.offer, ITEM.HOLY_FORCE)) common.closeChat(player);
  }

  function ungaduluChoice(choice, state) {
    // t3681-3683: asked again with the seeds in hand; the dump replays the hand-over.
    if (state.variant === V.FREED && choice.option === "I need to collect some Yommi tree seeds for Gujuo." && hasSeeds(choice.player)) {
      const grow = optionWith("ungadulu", "How do I grow the Yommi tree?");
      const water = optionWith("ungadulu", "What do you know about the sacred water?");
      choice.steps = [
        { player: choice.option },
        { type: "line", speaker: "Ungadulu", text: TEXT.ALREADY_SEEDS, speaker_ids: [NPC.UNGADULU] },
        { type: "choice", options: [grow, water].filter(Boolean) },
      ];
    }
  }

  groups.ungadulu = {
    head: NPC.UNGADULU,
    variants: [V.FIRE_WALL, V.FREED, V.DRIED, V.SPIRIT, V.WATER, V.TOTEM],
    line: ungaduluLine,
    say: ungaduluSays,
    choice: ungaduluChoice,
    shown: new Map(),
    after: new Map([
      // t1571
      ["Please, come no closer! The flames will incinerate you.", at(STAGE.FOUND_CAVE, (player) => common.advance(player, STAGE.MET_UNGADULU))],
      // t3664
      ["Here you are, take these with my gratitude. You'll need to soak them in sacred water to germinate them before planting them.", giveSeeds],
    ]),
    boxes: new Map([
      [STEP.WALL_SOLID, statement],
      [STEP.WALL_FIGURE, { statement: true, run: (player) => player.forceChat("Wow, that looks hot!") }],
      [STEP.WALL_WAVES, statement],
      [STEP.WALL_CONVULSES, { statement: true, run: (player, state) => transform(player, state.npc, false) }],
      [STEP.INNER_BATTLE, statement],
      [STEP.EXPRESSION, { statement: true, run: (player, state) => transform(player, state.npc, true) }],
      [STEP.CHANT, { plain: true, run: (player, state) => state.npc?.performAnimation?.(new Animation(SEQ.CASTING)) }],
      [STEP.SPELL_EYES, statement],
      [STEP.SPELL_FIZZLES, statement],
      [STEP.SOAKED, { plain: true, run: (player, state) => { common.setAttr(player, ATTR.SOAKED, 1); transform(player, state.npc, false); } }],
      // t3387: stage 11 with the box; t3388-3389: a tick passes before his line.
      [STEP.BOOK_OPENS, { statement: true, pauseTicks: 1, run: (player) => common.advance(player, STAGE.BOOK_USED) }],
      [STEP.BOOK_DEMON, { statement: true, after: summonFromUngadulu }],
      [STEP.SEEDS_BOX, { items: [ITEM.YOMMI_SEEDS] }],
      [STEP.STUDIES, statement],
      [STEP.STUDIES_AGAIN, silent], // the dump has the box twice
      [STEP.MORE_SEEDS, { items: [ITEM.YOMMI_SEEDS], run: giveSeeds }],
      [STEP.HEAD_IN_HANDS, statement],
      [STEP.APPROACH, statement],
      [STEP.DAGGER_PALE, { items: (player, state) => [daggerOf(player, state)], run: (player, state) => { state.offer ??= common.offered(player, daggerOf(player, state)); } }],
      // t6361-6363: the swap as the box is continued.
      [STEP.DAGGER_PAPER, { items: [ITEM.HOLY_FORCE], after: swapDagger }],
    ]),
    message(event, state) {
      // t3373: the third message of the drain; the scene then runs with the chatbox closed until his last line.
      if (event.stepId !== STEP.STRONGER) return null;
      common.message(event.player, String(event.text));
      drain(event.player, state);
      event.steps = [{ type: "action", id: WAIT_STEP, text: "" }];
      return null;
    },
    actions: new Map([[WAIT_STEP, wrests]]),
    answers: new Map([
      [STEP.HAS_SEEDS, hasSeeds],
      [STEP.LOST_SEEDS, (player) => !hasSeeds(player)],
      [STEP.KILLED_VIYELDI, (player) => common.attr(player, ATTR.VIYELDI) === 1],
      [STEP.SPELL_OUTSIDE, (player) => !insideOctagram(player)],
      // Ours: an even chance; the Wiki names both outcomes and no rate.
      [STEP.SPELL_INSIDE_OK, (player) => insideOctagram(player) && talking.get(player)?.spell === true],
      [STEP.SPELL_INSIDE_FAIL, (player) => insideOctagram(player) && talking.get(player)?.spell !== true],
    ]),
  };

  const ownsYommiTotem = (player) => common.has(player, ITEM.YOMMI_TOTEM)
    || (player.getBanks?.() ?? []).some((bank) => (bank?.getAmount?.(ITEM.YOMMI_TOTEM) ?? 0) > 0);

  function ungaduluVariant(player) {
    const s = stage(player);
    if (s >= STAGE.REPLACED) return V.LEGEND;
    // Wiki (Yommi tree seeds): he always has more. A totem lost before it stood takes another tree.
    if (s >= STAGE.TOTEM) return ownsYommiTotem(player) ? V.TOTEM : V.WATER;
    if (s >= STAGE.DEMON_SPRING) return V.WATER;
    if (s >= STAGE.LOWER_CAVES) return V.SPIRIT;
    if (s >= STAGE.POOL_DRIED) return V.DRIED;
    if (s >= STAGE.DEMON_FIRE) return V.FREED;
    return null;
  }

  /** Talk-to: the possession inside the flames until the demon is out of him, then his stage's conversation. */
  function ungadulu(player, npc = ungaduluNear(player)) {
    const s = stage(player);
    // Once the quest is complete he talks from his own page (the totem-pole blessing), not the finishing-up lines.
    if (s >= STAGE.COMPLETE) {
      return play(player, "ungadulu", "standard-dialogue-after-finishing-legends-quest", { npc, page: "Ungadulu" });
    }
    if (s < STAGE.DEMON_FIRE) {
      // Across the flames nothing is said (t1539); Investigate on the wall is how he is spoken to.
      if (s < STAGE.FOUND_CAVE || !insideOctagram(player)) return false;
      return play(player, "ungadulu", V.POSSESSED, { npc });
    }
    return play(player, "ungadulu", ungaduluVariant(player), { npc });
  }

  /**
   * Wiki (Transcript, "Investigating the fire wall from the inside"): the way out without water. "Attract the
   * shaman's attention." is the conversation from outside ("above"), from his first line on.
   */
  function investigateFromInside(player) {
    common.mesbox(player, INSIDE.BOX, () => common.menu(player, INSIDE.TITLE, [
      [INSIDE.LEAP, () => common.units.caves?.leapOut?.(player)],
      [INSIDE.ATTRACT, () => play(player, "ungadulu", V.FIRE_WALL, {
        npc: ungaduluNear(player),
        select: (list) => list.slice(list.findIndex((step) => step.type === "line" && step.speaker === "Ungadulu")),
      })],
    ]));
    return true;
  }

  /** Investigate on the fire wall, from outside at stages 6 to 11 (t1557, t1601, t1914). */
  function investigateFireWall(player) {
    const s = stage(player);
    if (s >= STAGE.DEMON_FIRE) return false;
    if (insideOctagram(player)) return investigateFromInside(player);
    if (s < STAGE.FOUND_CAVE) return false;
    return play(player, "ungadulu", V.FIRE_WALL, { npc: ungaduluNear(player) });
  }

  function bookOnUngadulu(player, npc) {
    const s = stage(player);
    if ((s !== STAGE.SACRED_WATER && s !== STAGE.BOOK_USED) || !insideOctagram(player)) return false;
    if (common.findSpawn(player, NPC.NEZIKCHENED)) return true; // he is already out
    // The demon's own words after the second box are the Demon unit's.
    const select = (list) => list.slice(0, list.findIndex((step) => step.id === STEP.BOOK_DEMON) + 1);
    return play(player, "ungadulu", V.BOOK, { npc, select });
  }

  // Wiki: Transcript, "Hitting Ungadulu while he is possessed with holy water"; the vial is thrown, so one goes.
  function holyWaterOnUngadulu(player, npc) {
    const s = stage(player);
    if (s < STAGE.FOUND_CAVE || s >= STAGE.DEMON_FIRE || !insideOctagram(player)) return false;
    if (common.has(player, ITEM.HOLY_WATER)) common.take(player, ITEM.HOLY_WATER, 1);
    else player.getEquipment?.()?.delete?.(ITEM.HOLY_WATER, 1);
    return play(player, "ungadulu", V.HOLY_WATER, { npc });
  }

  function daggerOnUngadulu(player, npc, itemId, slot) {
    const s = stage(player);
    // Wiki (Holy force): "This no longer works after quest completion."
    if (s < STAGE.DAGGER || s >= STAGE.COMPLETE) return false;
    return play(player, "ungadulu", V.DAGGER, { npc, data: { used: itemId, offer: common.offered(player, itemId, slot) } });
  }

  const CAST_TICKS = 5;
  // Wiki: Transcript, "Casting Confuse, Weaken, or Curse on Ungadulu" (before the demon is out of him).
  function isUngaduluSpell({ player, npc, spellId }) {
    if (!player || realId(npc) !== NPC.UNGADULU) return false;
    const spells = [CombatSpells?.CONFUSE, CombatSpells?.WEAKEN, CombatSpells?.CURSE].map((spell) => spell?.spellId?.());
    const s = stage(player);
    return spells.includes(spellId) && s >= STAGE.FOUND_CAVE && s < STAGE.DEMON_FIRE;
  }

  /** He can be attacked, so without this the cast would start a fight instead of the scene. */
  function claimUngaduluSpell(request) {
    if (isUngaduluSpell(request)) request.scripted = true;
  }

  function spellOnUngadulu(event) {
    const { player, npc } = event;
    if (!isUngaduluSpell(event)) return;
    const combat = player.getCombat();
    // Nothing is cast once the demon is out. Ours: the scene is paced like the same cast in a fight.
    if (common.findSpawn(player, NPC.NEZIKCHENED) || combat.getAttackDelay() > 0) {
      event.handled = true;
      return;
    }
    if (!event.consumeRunes()) return;
    event.handled = true;
    combat.setAttackDelay(CAST_TICKS);
    play(player, "ungadulu", V.SPELL, { npc, data: { spell: Math.random() < 0.5 } });
  }

  // ---- Viyeldi ---------------------------------------------------------------------------------------
  function viyeldiLeaves(player, how = {}) {
    if (common.units.lower?.viyeldiLeaves) return common.units.lower.viyeldiLeaves(player, how);
    if (!how.attacked && !how.stabbed) common.message(player, textOf(V.VIYELDI, STEP.SLUMPS));
    common.despawn(player, NPC.VIYELDI);
  }
  const VIYELDI_LAST = "Through Dragon's eye will you gain new heart. Heed these words, else swiftly depart.";
  groups.viyeldi = {
    head: NPC.VIYELDI,
    variants: [V.VIYELDI],
    after: new Map([[VIYELDI_LAST, (player) => viyeldiLeaves(player)]]), // t4830
    boxes: new Map([
      [STEP.WAVERS, statement],
      [STEP.CRUMPLES, { plain: true, run: (player) => viyeldiLeaves(player, { attacked: true }) }],
      [STEP.STAB_GLOWS, { plain: true, run: (player, state) => {
        if (!common.takeOffered(player, state.offer, ITEM.GLOWING_DAGGER)) return common.closeChat(player);
        common.setAttr(player, ATTR.VIYELDI, 1);
        viyeldiLeaves(player, { stabbed: true });
      } }],
    ]),
  };
  /** After the hat's first box (the Lower unit's): his four lines and the box between them (t4819-4829). */
  function viyeldi(player, npc = common.findSpawn(player, NPC.VIYELDI)) {
    if (common.attr(player, ATTR.VIYELDI)) return false;
    const select = (list) => list.slice(list.findIndex((step) => step.id === STEP.HAT) + 1,
      list.findIndex((step) => spoken(step) === VIYELDI_LAST) + 1);
    return play(player, "viyeldi", V.VIYELDI, { npc, select });
  }
  // e3c9417b t1174-1188 and fa746e61 t6852-6866. The weapon changes on Attack, before the hit message.
  const thrust = new Map([
    [0, "You thrust the dark dagger at Viyeldi..."],
    [2, "You hit Viyeldi squarely with the dagger."],
    [11, "You see an ominous light flow from Viyeldi's body into the dagger."],
    [14, "The dagger glows brightly as Viyeldi crumples to the floor."],
  ]);
  const weaponOf = (player) => player.getEquipment().getItems()[api.core.Equipment.WEAPON_SLOT];
  const canStrike = (player) => stage(player) === STAGE.DAGGER && !common.attr(player, ATTR.VIYELDI)
    && weaponOf(player)?.getId() === ITEM.DARK_DAGGER;
  /** Attack comes before any walk to him (Talk-to comes after it): the strike walks there first, and is checked again on arrival. */
  function attackViyeldi(player, npc) {
    // Wiki: Transcript, "Trying to attack Viyeldi".
    if (!canStrike(player)) return play(player, "viyeldi", V.VIYELDI_ATTACK, { npc });
    const serial = player.getTeleportSerial();
    player.getMovementQueue().walkToEntity(npc, () => {
      if (player.busy() || common.talks.gone(player) || player.getTeleportSerial() !== serial || !canStrike(player)) return;
      strikeViyeldi(player, npc);
    });
  }
  function strikeViyeldi(player, npc) {
    common.takeOffered(player, { container: player.getEquipment(), slot: api.core.Equipment.WEAPON_SLOT, item: weaponOf(player) }, ITEM.GLOWING_DAGGER);
    common.setAttr(player, ATTR.VIYELDI, 1);
    // His removal still runs if the player interrupts the messages. Never remove a later spawn.
    common.worldLater(14, () => {
      if (common.findSpawn(player, NPC.VIYELDI) === npc) common.despawn(player, NPC.VIYELDI);
    });
    const glowing = weaponOf(player);
    function describe(tick) {
      if (weaponOf(player) !== glowing || stage(player) !== STAGE.DAGGER) return;
      if (thrust.has(tick)) common.message(player, thrust.get(tick));
      if (tick < 14) common.after(player, 1, () => describe(tick + 1));
    }
    describe(0);
  }
  // Wiki: Transcript, "Killing Viyeldi (Dark Path)": the dagger glows and the heroes will answer Nezikchened's call.
  function stabViyeldi(player, npc, slot) {
    if (stage(player) !== STAGE.DAGGER || common.attr(player, ATTR.VIYELDI) === 1) return false;
    return play(player, "viyeldi", V.VIYELDI_STAB, { npc, data: { offer: common.offered(player, ITEM.DARK_DAGGER, slot) } });
  }

  // ---- Echned Zekin ----------------------------------------------------------------------------------
  function echnedGoes(player, fades = false) {
    if (common.units.lower?.echnedLeaves) return common.units.lower.echnedLeaves(player, { fades });
    if (fades) common.message(player, textOf(V.ECHNED_AGAIN, STEP.FADES));
    common.despawn(player, NPC.ECHNED_ZEKIN);
  }
  /** He shows himself: Echned goes and the Demon unit brings Nezikchened up by the nearest Boulder, with his opening. */
  function reveal(player, options) {
    echnedGoes(player, false);
    common.units.demon?.summon?.(player, "spring", common.units.lower?.boulderTile?.(player), options);
  }
  function takeDagger(player, state) {
    common.advance(player, STAGE.DAGGER);
    if (ownsAnywhere(api, player, ITEM.DARK_DAGGER)) return;
    if (state) state.daggerGiven = true;
    common.message(player, TEXT.TAKE_DAGGER);
    common.give(player, ITEM.DARK_DAGGER);
  }
  /** e3c9 t1356, fa74 t7199: the dagger goes as Nezikchened comes, with his opening after "A terrible fear...". */
  function takesGlowing(player, state) {
    const take = () => {
      if (!common.takeOffered(player, state.offer)) return echnedGoes(player);
      common.message(player, textOf(V.ECHNED_REVEALED, STEP.REVEAL_FEAR));
      reveal(player, { darkPath: true });
    };
    if (state.offer.container === player.getInventory()) common.after(player, 1, take);
    else take();
  }
  groups.echned = {
    head: NPC.ECHNED_ZEKIN,
    variants: [V.ECHNED, V.ECHNED_AGAIN, V.ECHNED_HOLY, V.ECHNED_DAGGER],
    // Nezikchened's own shout is the Demon unit's, as he appears.
    say: (step) => (step.speaker === "Echned Zekin" ? step.text : null),
    after: new Map([
      // t5541
      ["To complete your task you must use this weapon on Viyeldi.", takeDagger],
      ["Use this dagger to slay the fiendish Viyeldi, and bring it back to me once he is dead... for good, this time.", takeDagger],
      // t5546, t5506
      ["You've made the right decision. Soon, the sacred water will be yours. Bring the dagger back to me when you have completed your task.", (player) => echnedGoes(player)],
      ["If that is your decision then so be it, but I cannot allow access to the stream until Viyeldi is dead.", (player) => echnedGoes(player)],
      // Ours: he goes after each refusal too, so that the boulder brings him back; no source has him stay or go.
      ["Very well, I respect your decision - but I cannot allow you to access the sacred water while my tormentor lives.", (player) => echnedGoes(player)],
      ["Very well, return to me when it is done.", (player) => echnedGoes(player)],
      ["Ahhhhh, yes... I feel my power returning. Now, to deal with thee...", takesGlowing],
    ]),
    boxes: new Map([
      [STEP.RASPING, statement], [STEP.FAMILIAR, statement], [STEP.HEADLESS, statement], [STEP.CRACKLES, statement],
      [STEP.DAGGER_APPEARS, { items: [ITEM.DARK_DAGGER] }],
      [STEP.SHIMMERS, statement],
      // t6861
      [STEP.FADES, { silent: true, run: (player) => echnedGoes(player, true) }],
      [STEP.ANGER, statement], [STEP.FINGER, statement],
      [STEP.HAND_BACK, statement],
      [STEP.CHILL, { statement: true, run: (player, state) => { if (!common.takeOffered(player, state.offer)) common.closeChat(player); } }],
      [STEP.TAKES_GLOWING, statement],
      [STEP.REVEAL_FEAR, { plain: true, run: (player) => reveal(player, { darkPath: true }) }],
    ]),
    actions: new Map([
      // Ours: a tenth of the hitpoints left; the Wiki says only that he damages the player.
      [STEP.FINGER_DAMAGE, (event) => {
        event.handled = true;
        common.hit(event.player, Math.max(1, Math.ceil(event.player.getHitpoints() / 10)));
        echnedGoes(event.player);
      }],
    ]),
    answers: new Map([
      [STEP.NO_DAGGER, (player) => !common.carries(player, ITEM.DARK_DAGGER)],
      // t5541: not for the dagger he has just handed over.
      [STEP.HAS_DAGGER, (player) => common.carries(player, ITEM.DARK_DAGGER) && !talking.get(player)?.daggerGiven],
    ]),
  };

  /**
   * As Echned reaches the player (the push, its box, his arrival, the game message and stage 19 are the Lower
   * unit's): the conversation the stage and the pack call for.
   */
  function echned(player, npc = common.findSpawn(player, NPC.ECHNED_ZEKIN), slot = -1) {
    const s = stage(player);
    if (s < STAGE.ECHNED || s >= STAGE.DEMON_SPRING) return false;
    if (s < STAGE.DAGGER) return play(player, "echned", V.ECHNED, { npc, select: without(1) });
    // The glowing dagger is handed over as he speaks, from the pack (fa74 t7199) or as worn (e3c9 t1356); once he has it he only shows himself.
    const offer = common.offered(player, ITEM.GLOWING_DAGGER, slot);
    if (offer) {
      const select = (list) => list.slice(1, list.findIndex((step) => String(spoken(step)).startsWith("Ahhhhh, yes")) + 1);
      return play(player, "echned", V.ECHNED_GLOWING, { npc, select, data: { offer } });
    }
    if (common.carries(player, ITEM.DARK_DAGGER)) return play(player, "echned", V.ECHNED_AGAIN, { npc, select: from("Why do you return") });
    if (common.attr(player, ATTR.VIYELDI) === 1) {
      // The Demon unit's opening has the lines from "You feel a terrible sense of loss..." on.
      const select = (list) => list.slice(1, list.findIndex((step) => step.id === STEP.REVEAL_FEAR) + 1);
      return play(player, "echned", V.ECHNED_REVEALED, { npc, select });
    }
    if (common.has(player, ITEM.HOLY_FORCE)) return play(player, "echned", V.ECHNED_HOLY, { npc, select: without(1) }); // t6845
    // Ours: with neither dagger nor spell he offers the task, and with it a dagger, again.
    return play(player, "echned", V.ECHNED, { npc, select: without(1) });
  }

  /** t6872: the Lower unit's cast (its lines, Echned gone, Nezikchened summoned); the scroll stays. */
  const holyForceOnEchned = (player) => common.units.lower?.holyForce?.(player) === true;
  function daggerOnEchned(player, npc, slot) {
    if (stage(player) !== STAGE.DAGGER) return false;
    return play(player, "echned", V.ECHNED_DAGGER, { npc, data: { offer: common.offered(player, ITEM.DARK_DAGGER, slot) } });
  }

  // ---- Gujuo -------------------------------------------------------------------------------------------
  const engine = { V, STEP, groups, play, staged, steps, flat, byId, textOf, isLine, spoken, from, without, optionWith, at, statement, silent,
    talking, level, stage };
  const gujuo = Gujuo.define(api, common, engine);

  // ---- clicks --------------------------------------------------------------------------------------------
  const TALK = new Map([
    [NPC.GUJUO, (player, npc) => gujuo.talk(player, npc)],
    [NPC.UNGADULU, ungadulu],
    [NPC.VIYELDI, viyeldi],
    [NPC.ECHNED_ZEKIN, echned],
  ]);
  function npcInteraction(event) {
    const { player, npc, clickType } = event;
    if (!player || !npc) return;
    const talk = TALK.get(realId(npc));
    if (!talk) return;
    const action = event.definition?.getActions?.()?.[clickType - 1];
    if (action !== "Talk-to") return;
    // These four speak only through this quest: a click that says nothing is still theirs.
    event.handled = true;
    talk(player, npc);
  }

  const DAGGERS = [ITEM.DARK_DAGGER, ITEM.GLOWING_DAGGER];
  function itemOnNpc(event) {
    const { player, target, itemId, slot } = event;
    if (!player || !target || event.handled) return;
    let used = null;
    switch (realId(target)) {
      case NPC.BOULDER: // t7139
        common.message(player, TEXT.NOTHING);
        event.handled = true;
        return;
      case NPC.GUJUO: used = gujuo.useItem(player, target, itemId); break;
      case NPC.UNGADULU:
        if (itemId === ITEM.BINDING_BOOK) used = bookOnUngadulu(player, target);
        else if (itemId === ITEM.HOLY_WATER) used = holyWaterOnUngadulu(player, target);
        else if (DAGGERS.includes(itemId)) used = daggerOnUngadulu(player, target, itemId, slot);
        break;
      case NPC.VIYELDI:
        if (itemId === ITEM.DARK_DAGGER) used = stabViyeldi(player, target, slot);
        break;
      case NPC.ECHNED_ZEKIN:
        if (itemId === ITEM.HOLY_FORCE) used = holyForceOnEchned(player);
        else if (itemId === ITEM.GLOWING_DAGGER) used = echned(player, target, slot);
        else if (itemId === ITEM.DARK_DAGGER) used = daggerOnEchned(player, target, slot);
        break;
      default: return;
    }
    if (used === null) return;
    event.handled = true;
    if (used === false) common.message(player, TEXT.NOTHING);
  }

  function attackOption(event) {
    const { player, npc } = event;
    if (!player || !npc || event.handled) return;
    const id = realId(npc);
    if (id === NPC.VIYELDI) {
      event.handled = true;
      if (!common.attr(player, ATTR.VIYELDI)) attackViyeldi(player, npc);
    } else if (id === NPC.UNGADULU && common.wearing(player, ITEM.HOLY_WATER) && holyWaterOnUngadulu(player, npc)) {
      event.handled = true;
    }
  }

  api.onNpcDialogueCondition(answerCondition);
  api.onNpcInteraction(npcInteraction);
  api.onItemOnNpc(itemOnNpc);
  api.onNpcAttackOption(attackOption);
  api.onCustomEvent("persistence:snapshot", snapshot);
  api.onCustomEvent("magic:npc-spell-route", claimUngaduluSpell);
  api.onSpellOnNpc(spellOnUngadulu);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:menu", handleMenu);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);

  const offered = {
    gujuo: gujuo.gujuo, gujuoTotem: gujuo.gujuoTotem,
    ungadulu, investigateFireWall, ungaduluFreed,
    viyeldi, echned,
  };
  common.units.talk = { ...common.units.talk, ...offered };
  register.last = { common, ...offered, insideOctagram, talking, gujuoUnit: gujuo };
  return register.last;
}

module.exports = { register, V, STEP, TEXT, SEQ, SEEDS };
