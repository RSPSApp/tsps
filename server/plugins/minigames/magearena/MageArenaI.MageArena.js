"use strict";

const Scenes = require("./Scenes.MageArena");

const QuestRuntime = require("../../quests/QuestRuntime");
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
const Spells = require("./Spells.MageArena");

const CAPE_RECEIVED_ATTRIBUTE = "mage-arena:cape-received";
const PROGRESS_VARP = 267;
const STARTED = 1;
const DUEL_WON = 6;
const CAPE_CHOSEN = 7;
const COMPLETE = 8;
const REQUIRED_MAGIC = 60;
const LEGACY_STAFF_RECEIVED_ATTRIBUTE = "mage-arena-i:staff-received";
const ARENA = { minX: 3089, maxX: 3117, minY: 3921, maxY: 3946, levels: [0] };
const ARENA_ARRIVAL = [3105, 3934, 0];
const KOLODION_SPAWN = [3106, 3934, 0];
const BANK_RETURN = [2541, 4717, 0];
const BANK_INTERFACE = 12;

// RSProx 3344 rev 235 t3814-3877. The arena remains public Wilderness.
// Each form leaves with its own teleport sequence (cache HUMAN_CASTTELEPORT, GIANT_TELEPORT, ...)
// and the next arrives with the reverse of it; `attackAnim` is its casting sequence.
const FORMS = [
  { id: "KOLODION_3", overhead: "You must prove yourself... now!",
    attackAnim: 811, deathAnim: 714, deathSound: 513 },
  { id: "KOLODION_4", overhead: "This is only the beginning; you can't beat me!",
    anim: 134, graphic: { id: 188, delay: 34, height: 124 }, attackAnim: 132, deathAnim: 133, deathSound: 451 },
  { id: "KOLODION_5", overhead: "Foolish mortal; I am unstoppable.",
    anim: 5324, graphic: { id: 190, delay: 35, height: 16 }, attackAnim: 5322, deathAnim: 5323, deathSound: 543 },
  { id: "KOLODION_6", overhead: "Now you feel it... The dark energy.",
    anim: 715, tileGraphic: { id: 188, delay: 10, height: 124 }, attackAnim: 812, deathAnim: 714, deathSound: 665 },
  { id: "KOLODION_7", overhead: "Aaaaaaaarrgghhhh! The power!",
    anim: 4681, graphic: { id: 191, delay: 0, height: 16 }, attackAnim: 69, deathAnim: 69, deathSound: 399 },
];

/** His attacks are the three god spells (Wiki: Kolodion), each heard as its own cast sound (3344). */
const GOD_ATTACKS = [
  { spell: "SARADOMIN_STRIKE", sound: 1656 },
  { spell: "CLAWS_OF_GUTHIX", sound: 1652 },
  { spell: "FLAMES_OF_ZAMORAK", sound: 1654 },
];

// Ticks after the player lands: smoke where he will stand, Kolodion, his turn to the player,
// then his shout and first attack (3344 t3822, t3825, t3827-3829).
const SPAWN_SMOKE_TICK = 3;
const SPAWN_TICK = 5;
const SPAWN_FACE_TICK = 6;
const SPAWN_SHOUT_TICK = 7;
// Ticks after a form's defeat: its teleport out, the next form, its turn, its shout and attack
// (t3833-3840, t3841-3848, t3852-3859, t3860-3867).
const LEAVE_TICK = 1;
const NEXT_FORM_TICK = 4;
const NEXT_FACE_TICK = 6;
const NEXT_SHOUT_TICK = 7;
// After the last form: the player's teleport cast, then Kolodion himself again (t3870-3877).
const EXIT_CAST_TICK = 3;
const EXIT_KOLODION_TICK = 5;

const SPAWN_SOUND = 1930;
const SMOKE_GRAPHIC = 188;
const TELEPORT = { anim: 714, graphic: 111, height: 92, sound: 200, delay: 60, ticks: 4 };
/** Kolodion's wave as he sends the player to the arena (t3818). */
const SEND_ANIMATION = { id: 811, delay: 30 };

let api;
let core;
let quest;
const duels = new WeakMap();
const returning = new Set();
const owners = new WeakMap();
const lastMagicReminder = new WeakMap();

function stageOf(player) {
  return quest?.getStage(player) ?? 0;
}

/** Also true while the last form's defeat is still playing out, before the player is sent back. */
function hasUnfinishedDuel(player) {
  const stage = stageOf(player);
  return (stage >= STARTED && stage < DUEL_WON) || duels.has(player);
}

function canUseArena(player) {
  return stageOf(player) >= STARTED;
}

function canUseRewardChamber(player) {
  return stageOf(player) >= DUEL_WON;
}

function recordCapeChoice(player) {
  if (stageOf(player) < CAPE_CHOSEN) quest.setStage(player, CAPE_CHOSEN);
}

function restoreStaffCompletion({ player }) {
  if (player.getAttribute(LEGACY_STAFF_RECEIVED_ATTRIBUTE) !== true) return;
  if (!quest.isComplete(player)) quest.setStage(player, COMPLETE);
  player.setAttribute(LEGACY_STAFF_RECEIVED_ATTRIBUTE, false);
}

// The journal as live sends it, one line widget per line (RSProx 3344 rev 235 t163172-163189, the
// completed miniquest): each line is short enough for the journal's width. Lines for steps done are
// struck; the next step's line is written the same way.
const JOURNAL_SPOKE = [
  "I spoke to Kolodion in the Mage Arena basement. He said I",
  "could train in the Mage Arena if I dueled him.",
];
/** One entry per form, in FORMS order: the lines that form's defeat adds. */
const JOURNAL_FORMS_KILLED = [
  ["I have killed Kolodion's human form."],
  ["I have killed Kolodion's ogre form."],
  ["I have killed Kolodion's spider form."],
  ["I have killed Kolodion's ethereal form."],
  ["I have killed Kolodion's demonic form and finally defeated", "Kolodion."],
];
const JOURNAL_CAPE = [
  "I travelled through the magical pool to find a chamber",
  "containing statues of the gods. I chanted at the statue of my",
  "chosen god and received a cape.",
];
const JOURNAL_STAFF = [
  "The Chamber Guardian presented me with a staff of my",
  "chosen god.",
];
const struck = (lines) => lines.map((line) => `<str>${line}`);

// The god-spell charge lines under MINIQUEST COMPLETE! (RSProx 3344 rev 235 t163190-163195 and
// t169106-169110), Claws of Guthix first. Live wraps them at the journal's pixel width: a line ends
// before the word that would take it past JOURNAL_WIDTH in p12_full, and the next line reopens the
// colour in force. Widths are p12_full's advances (cache fontmetrics 495) for ASCII 32-126.
const P12_ADVANCES = [
  3, 3, 5, 13, 8, 11, 11, 4, 4, 4, 9, 7, 4, 6, 3, 6, 8, 6, 8, 7, 7, 7, 8, 7, 8, 8, 3, 4, 6, 8, 6, 8,
  13, 8, 7, 7, 7, 6, 6, 8, 7, 3, 7, 7, 6, 9, 8, 8, 7, 8, 7, 7, 5, 8, 7, 9, 7, 7, 7, 5, 6, 5, 8, 9,
  4, 7, 7, 6, 7, 7, 6, 7, 7, 3, 6, 6, 3, 9, 7, 7, 7, 7, 5, 7, 5, 7, 7, 7, 7, 7, 7, 5, 3, 5, 11,
];
/** Live keeps 349px lines and breaks before 351px; 350 fits every recorded break. */
const JOURNAL_WIDTH = 350;
const JOURNAL_SPELL_ORDER = ["Claws of Guthix", "Saradomin Strike", "Flames of Zamorak"];

function textWidth(text) {
  let width = 0;
  for (const char of text.replace(/<[^>]*>/g, "")) width += P12_ADVANCES[char.charCodeAt(0) - 32] ?? 7;
  return width;
}

/** Word-wraps `text` (with <col> tags) to the journal width; each new line reopens the current colour. */
function wrapJournalLine(text) {
  const lines = [];
  let line = "";
  let colour = "";
  for (const word of text.split(" ")) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && textWidth(candidate) > JOURNAL_WIDTH) {
      lines.push(line);
      line = `${colour}${word}`;
    } else {
      line = candidate;
    }
    const tags = word.match(/<col=[0-9a-f]{6}>/g);
    if (tags) colour = tags[tags.length - 1];
  }
  if (line) lines.push(line);
  return lines;
}

function spellChargeLines(player) {
  const lines = [];
  for (const name of JOURNAL_SPELL_ORDER) {
    const god = Spells.GODS.find((entry) => entry.name === name);
    const left = Spells.CASTS_REQUIRED - Spells.chargeOf(player, god);
    if (left <= 0) {
      lines.push(`<str>I can cast ${name} outside the Arena.`);
      continue;
    }
    lines.push(...wrapJournalLine(`<col=000080>If I cast <col=800000>${name}<col=000080> in the Mage Arena `
      + `<col=800000>${left} more times<col=000080>, I will be able to use it elsewhere.`));
  }
  return lines;
}

function buildJournal(player) {
  const stage = stageOf(player);
  if (stage === 0) return ["I can start by talking to Kolodion in the Mage Arena bank.", "I need level 60 Magic."];
  const duel = [...JOURNAL_SPOKE, ...JOURNAL_FORMS_KILLED.slice(0, Math.min(stage, DUEL_WON) - STARTED).flat()];
  if (stage < DUEL_WON) return duel;
  if (stage < CAPE_CHOSEN) return [...struck(duel), "I should enter the sparkling pool and choose a god to", "represent."];
  if (stage < COMPLETE) return [...struck([...duel, ...JOURNAL_CAPE]), "I should speak to the Chamber guardian for my staff."];
  return [
    ...struck([...duel, ...JOURNAL_CAPE, ...JOURNAL_STAFF]), "", "<col=ff0000>MINIQUEST COMPLETE!", "",
    ...spellChargeLines(player),
  ];
}

/** RSProx 3344 t3801–3818 and t3877–3882; alternate responses are in Transcript:Mage Arena I. */
function show(player, lines, next, npcId = core.NpcIdentifiers.KOLODION) {
  let scene;
  const chain = new core.DialogueChainBuilder();
  for (const [index, line] of lines.entries()) {
    chain.add(typeof line === "string"
      ? new core.NpcDialogue(index, npcId, line)
      : new core.PlayerDialogue(index, line.player));
  }
  if (typeof next === "function") {
    chain.add(new core.ActionDialogue(lines.length, { execute: () => Scenes.answer(scene, next) }));
  } else if (next) {
    chain.add(new core.OptionDialogue(lines.length, {
      executeOption(option) {
        const selected = next[Number(option) - 1];
        if (!selected) return;
        Scenes.answer(scene, () => {
          player.getPacketSender().sendInterfaceRemoval();
          selected[1]();
        });
      },
    }, ...next.map(([text]) => text)));
  }
  scene = Scenes.play(player, chain);
}

function introduction(player, kolodion, repeat = false) {
  show(player, repeat ? [] : [
    { player: "Hello there. What is this place?" },
    "I am the great Kolodion, master of battle magic, and this is my battle arena. Top wizards travel from all over Gielinor to fight here.",
  ], [
    ["Can I fight here?", () => show(player, [
      { player: "Can I fight here?" },
      "My arena is open to any high level wizard, but this is no game. Many wizards fall in this arena, never to rise again. The strongest mages have been destroyed.",
      "If you're sure you want in?",
    ], joinOptions(player, kolodion))],
    ["What's the point of that?", () => show(player, [
      { player: "What's the point of that?" },
      "We learn how to use our magic to its fullest and how to channel the forces of the cosmos into our world...",
      "But mainly, I just like blasting people into dust.",
    ], () => introduction(player, kolodion, true))],
    ["That's barbaric!", () => show(player, [
      { player: "That's barbaric!" },
      "Nope, it's magic. But I know what you mean. So do you want to join us?",
    ], joinOptions(player, kolodion))],
  ]);
}

function joinOptions(player, kolodion) {
  return [
    ["Yes indeedy.", () => show(player, [
      { player: "Yes indeedy." },
      "Good, good. You have a healthy sense of competition.",
      "Remember, traveller - in my arena, hand-to-hand combat is useless. Your strength will diminish as you enter the arena, but the spells you can learn are amongst the most powerful in all of Gielinor.",
      "Before I can accept you in, we must duel.",
    ], [
      ["Okay, let's fight.", () => {
        // The miniquest starts on the choice, before his answer (3344 t3814).
        if (stageOf(player) === 0) quest.setStage(player, STARTED);
        show(player, [
          { player: "Okay, let's fight." },
          "I must first check that you are up to scratch.",
          { player: "You don't need to worry about that." },
          "Not just any magician can enter - only the most powerful and most feared. Before you can use the power of this arena, you must prove yourself against me.",
        ], () => enterDuel(player, kolodion));
      }],
      ["No thanks.", () => show(player, [{ player: "No thanks." }])],
    ])],
    ["No I don't.", () => show(player, [{ player: "No I don't." }, "Your loss."])],
  ];
}

function afterDuel(player, returning) {
  show(player, [
    ...(returning ? ["Well done, young adventurer; you truly are a worthy battle mage."]
      : [{ player: "Hello, Kolodion." }, "Hello, young mage. You're a tough one."]),
    { player: "What now?" },
    "Step into the magic pool. It will take you to a chamber. There, you must decide which god you will represent in the arena.",
    { player: "Thanks, Kolodion." },
    "That's what I'm here for.",
  ]);
}

function talkToKolodion({ player, npc, npcId }) {
  if (npcId !== core.NpcIdentifiers.KOLODION) return false;
  const stage = stageOf(player);
  if (stage >= COMPLETE || (stage === CAPE_CHOSEN && player.getAttribute(CAPE_RECEIVED_ATTRIBUTE))) return false;
  if (stage >= DUEL_WON) {
    afterDuel(player, false);
    return true;
  }
  if (player.getSkillManager().getMaxLevel(core.Skill.MAGIC) < REQUIRED_MAGIC) return false;
  introduction(player, npc);
  return true;
}

function refuseArena(player) {
  show(player, ["You're not allowed in there. Come downstairs if you want to enter my arena."]);
}

function chosenStaff(player) {
  const items = core.ItemIdentifiers;
  for (const god of ["SARADOMIN", "GUTHIX", "ZAMORAK"]) {
    const cape = items[`${god}_CAPE`];
    if (player.getInventory().contains(cape) || player.getEquipment().contains(cape)) {
      return items[`${god}_STAFF`];
    }
  }
  return null;
}

function grantStaff(player, staff) {
  if (stageOf(player) !== CAPE_CHOSEN || chosenStaff(player) !== staff) return;
  if (player.getInventory().getFreeSlots() < 1) {
    player.sendMessage("You don't have enough inventory space for the staff.");
    return;
  }
  if (!player.getInventory().adds(staff, 1)) return;
  quest.complete(player, { scroll: false, announce: false });
  Scenes.play(player, new core.DialogueChainBuilder().add(
    new core.ItemStatementDialogue(0, staff, "The guardian hands you an ornate magic staff.")
  ));
}

/** First staff from the guardian, RSProx 3344 t3904–3908 and t3961–3965. */
function talkToGuardian({ player, npcId }) {
  if (!canUseRewardChamber(player) || quest.isComplete(player)) return false;
  if (stageOf(player) === DUEL_WON || !player.getAttribute(CAPE_RECEIVED_ATTRIBUTE)) {
    show(player, [
      { player: "Hello my friend, Kolodion sent me down." },
      "Sssshhh... the gods are talking. I can hear their whispers.",
      "Can you hear them adventurer, they're calling you.",
      { player: "Erm... ok!" },
      "Go chant at the statue of the god you most wish to represent in this world, you will be rewarded.",
      "Once you are done, come back to me. I shall supply you with a mage staff ready for battle.",
    ], null, npcId);
    return true;
  }
  const opening = [
    { player: "Hi." },
    "Hello adventurer, have you made your choice?",
    { player: "I have." },
  ];
  const staff = chosenStaff(player);
  if (staff) {
    show(player, [...opening,
      "Good, good, I hope you have chosen well. I will now present you with a magic staff. This, along with the cape awarded to you by your chosen god, are all the weapons and armour you will need here.",
    ], () => grantStaff(player, staff), npcId);
  } else {
    show(player, [...opening,
      "Good, good, I hope you have chosen well. Have you been rewarded with a cape from your chosen god?",
      { player: "I'm afraid I don't have it with me." },
      "Once you have your cape come back to me, and I shall supply you with a mage staff ready for battle.",
    ], null, npcId);
  }
  return true;
}

/** The guardian's talk once the staff is had: another from his shop, or the Charge spell. */
function guardianVariant({ player, definition }) {
  if (definition?.getName?.() !== "Chamber guardian" || !quest.isComplete(player)) return null;
  return "post-miniquest";
}

function teleportSteps(tile) {
  return [
    { anim: TELEPORT.anim, delay: TELEPORT.delay },
    { gfx: TELEPORT.graphic, delay: TELEPORT.delay, height: TELEPORT.height },
    { sound: TELEPORT.sound },
    { wait: TELEPORT.ticks },
    { tele: tile },
  ];
}

function enterDuel(player, kolodion) {
  if (canUseRewardChamber(player) || ObstacleRunner.isBusy(player)) return;
  kolodion?.performAnimation(new core.Animation(SEND_ANIMATION.id, SEND_ANIMATION.delay));
  player.getPacketSender().sendInterfaceRemoval();
  Scenes.travel({ player }, teleportSteps(ARENA_ARRIVAL));
}

function clearDuel({ player }) {
  const duel = duels.get(player);
  if (!duel) return;
  duels.delete(player);
  returning.delete(player);
  for (const task of duel.tasks) task.stop();
  const { npc } = duel;
  if (!npc) return;
  owners.delete(npc);
  npc.getCombat().reset();
  npc.getCombat().getHitQueue().clear();
  api.removeNpc(npc);
}

/**
 * The last defeat is saved at once but the trip back is a few ticks later: a logout in between
 * must not leave a won duel saved in the arena.
 */
function endDuelOnLogout({ player }) {
  if (duels.has(player) && stageOf(player) === DUEL_WON) player.setLocation(new core.Location(...BANK_RETURN));
  clearDuel({ player });
}

// Shutdown saves without logout. Settle only won fights, also if saving is cancelled.
function settleReturns() {
  for (const player of returning) {
    if (inArena(player) && !Scenes.gone(player)) player.moveTo(new core.Location(...BANK_RETURN));
    clearDuel({ player });
  }
}

// Settle an interrupted win while the player is still here and free. A lost connection ends the return
// cast before the logout hook, so one on the way out is settled too.
function interruptDuel(player, duel) {
  if (duels.get(player) !== duel) return;
  if (returning.has(player) && inArena(player) && !Scenes.gone(player) && !ObstacleRunner.isBusy(player)) {
    player.moveTo(new core.Location(...BANK_RETURN));
  }
  clearDuel({ player });
}

/** Runs `action` in `ticks` game ticks, unless the player has left that duel by then. */
function later(player, duel, ticks, action) {
  const { Task } = core;
  const task = new (class extends Task {
    constructor() {
      super(ticks);
    }
    execute() {
      this.stop();
      duel.tasks.delete(this);
      if (duels.get(player) !== duel) return;
      // Only the trip back gives way to a bank. An unfinished fight goes on: nothing
      // but a new visit would bring him back.
      if (Scenes.absent(player) || !inArena(player)
        || (returning.has(player) && (!Scenes.uninterrupted(duel.transition) || player.getInterfaceId() === BANK_INTERFACE))) {
        if (duel.transition.trip) return Scenes.end(duel.transition);
        return interruptDuel(player, duel);
      }
      action();
    }
  })();
  duel.tasks.add(task);
  api.getTaskManager().submit(task);
}

function inArena(player) {
  const tile = player.getLocation();
  return tile.getX() >= ARENA.minX && tile.getX() <= ARENA.maxX
    && tile.getY() >= ARENA.minY && tile.getY() <= ARENA.maxY && ARENA.levels.includes(tile.getZ());
}

function sound(player, soundId) {
  player.getPacketSender().sendSoundEffect(soundId, 1, 0);
}

function tileGraphic(player, graphic, location) {
  player.getPacketSender().sendGraphic(new core.Graphic(graphic.id, graphic.delay, graphic.height), location);
}

/** The form's line opens its fight: only then may either side attack (3344 t3866-3868). */
function engage(player, duel, form) {
  duel.changing = false;
  duel.npc.forceChat(form.overhead);
  duel.npc.getCombat().attack(player);
}

/** Each visit gets the form still to be beaten (Wiki: leaving keeps the form you were up to). */
function startFight({ player }) {
  const form = FORMS[stageOf(player) - STARTED];
  if (!form || duels.has(player)) return;
  // `changing` holds both sides off until the form to be fought has said its line.
  const duel = { npc: null, changing: true, tasks: new Set(), transition: Scenes.capture(player) };
  duels.set(player, duel);
  const [x, y, z] = KOLODION_SPAWN;
  later(player, duel, SPAWN_SMOKE_TICK, () => {
    tileGraphic(player, { id: SMOKE_GRAPHIC, delay: 40, height: 124 }, new core.Location(x, y, z));
    sound(player, SPAWN_SOUND);
  });
  later(player, duel, SPAWN_TICK, () => {
    const npc = api.spawnNpc({ id: core.NpcIdentifiers[form.id], x, y, z, owner: player, ownerOnly: true, wanderRadius: 0 });
    if (!npc) {
      clearDuel({ player });
      return;
    }
    // He attacks once he has said his piece, not on sight.
    npc.isAggressiveTo = () => false;
    duel.npc = npc;
    owners.set(npc, player);
  });
  later(player, duel, SPAWN_FACE_TICK, () => duel.npc?.setMobileInteraction(player));
  later(player, duel, SPAWN_SHOUT_TICK, () => duel.npc && engage(player, duel, form));
}

/** The duel is the player's magic against his, and neither side acts before a form's line. */
function restrictAttacks(event) {
  if (duels.get(owners.get(event.attacker))?.changing) {
    event.allow = false;
    return;
  }
  const player = owners.get(event.target);
  if (!player) return;
  const changing = duels.get(player)?.changing === true;
  if (!changing && event.attacker === player && event.method?.type() === core.CombatType.MAGIC) return;
  event.allow = false;
  if (!changing && event.attacker === player) {
    const tick = core.World.getProcessCycle();
    if (tick - (lastMagicReminder.get(player) ?? -10) >= 10) {
      lastMagicReminder.set(player, tick);
      player.sendMessage("You can only use Magic against Kolodion.");
    }
  }
}

function protectDuel({ npc, hit }) {
  const player = owners.get(npc);
  if (!player) return;
  const changing = duels.get(player)?.changing === true;
  if (!changing && hit.getAttacker() === player && hit.getCombatType() === core.CombatType.MAGIC) return;
  hit.setTotalDamage(0);
}

/** Back downstairs, facing him, as he starts talking (t3873-3877). */
function sendBack(player, duel) {
  // An item's own steps (a bullroarer, a corpse buried) finish first.
  if (ObstacleRunner.isBusy(player)) return later(player, duel, 1, () => sendBack(player, duel));
  duel.transition = Scenes.travel({ player }, [
    ...teleportSteps(BANK_RETURN),
    { faceDir: "south" },
  ], null, () => {
    clearDuel({ player });
    afterDuel(player, true);
  }, () => interruptDuel(player, duel));
}

function changeForm(player, duel, form) {
  const { npc } = duel;
  npc.setNpcTransformationId(core.NpcIdentifiers[form.id]);
  npc.setHitpoints(npc.getMaxHitpoints());
  if (form.anim) npc.performAnimation(new core.Animation(form.anim));
  if (form.graphic) npc.performGraphic(new core.Graphic(form.graphic.id, form.graphic.delay, form.graphic.height));
  if (form.tileGraphic) tileGraphic(player, form.tileGraphic, npc.getLocation().clone());
}

function advanceForm(event) {
  const { npc } = event;
  const player = owners.get(npc);
  if (!player) return;
  event.preventDeath = true;
  const duel = duels.get(player);
  if (!duel || duel.changing) return;
  const index = stageOf(player) - STARTED;
  const form = FORMS[index];
  if (!form) return;
  const next = FORMS[index + 1];
  duel.changing = true;
  quest.setStage(player, STARTED + index + 1);
  sound(player, form.deathSound);
  npc.getCombat().reset();
  npc.getCombat().getHitQueue().clear();
  npc.setMobileInteraction(null);
  player.getCombat().reset(false);
  duel.transition = Scenes.capture(player);
  later(player, duel, LEAVE_TICK, () => {
    npc.performAnimation(new core.Animation(form.deathAnim, 30));
    if (!next) tileGraphic(player, { id: SMOKE_GRAPHIC, delay: 90, height: 124 }, npc.getLocation().clone());
  });
  if (!next) {
    returning.add(player);
    later(player, duel, EXIT_CAST_TICK, () => sendBack(player, duel));
    later(player, duel, EXIT_KOLODION_TICK, () => {
      npc.setNpcTransformationId(core.NpcIdentifiers.KOLODION_2);
      npc.performAnimation(new core.Animation(core.Animation.DEFAULT_RESET_ANIMATION.getId()));
      npc.setMobileInteraction(player);
    });
    return;
  }
  later(player, duel, NEXT_FORM_TICK, () => changeForm(player, duel, next));
  later(player, duel, NEXT_FACE_TICK, () => npc.setMobileInteraction(player));
  later(player, duel, NEXT_SHOUT_TICK, () => engage(player, duel, next));
}

function formOf(npc) {
  const transformed = npc.getNpcTransformationId();
  const id = transformed > 0 ? transformed : npc.getId();
  return FORMS.find((form) => core.NpcIdentifiers[form.id] === id) ?? FORMS[0];
}

/** One of the three god spells each attack, cast with the form's own sequence and no projectile. */
function kolodionCombatMethod() {
  return class KolodionCombat extends core.MagicCombatMethod {
    start(npc, target) {
      const attack = GOD_ATTACKS[Math.floor(Math.random() * GOD_ATTACKS.length)];
      npc.getCombat().setCastSpell(core.CombatSpells[attack.spell]);
      npc.performAnimation(new core.Animation(formOf(npc).attackAnim));
      if (target.isPlayer()) sound(target, attack.sound);
    }

    attackSpeed(npc) {
      return npc.getCurrentDefinition().getAttackSpeed();
    }

    finished(npc) {
      npc.getCombat().setPreviousCast(npc.getCombat().getCastSpell());
      npc.getCombat().setCastSpell(null);
    }
  };
}

module.exports = function registerMageArenaI(pluginApi) {
  api = pluginApi;
  core = api.core;
  quest = QuestRuntime.registerQuest(api, {
    key: "mage_arena_i",
    combatNpcIds: FORMS.map(form => core.NpcIdentifiers[form.id]),
    name: "Mage Arena I",
    varpId: PROGRESS_VARP,
    startedValue: STARTED,
    completionValue: COMPLETE,
    questPoints: 0,
    buildJournal,
    otherRewards: ["God capes, a matching god staff, and access to the Mage Arena"],
  });
  ObstacleRunner.init(api);
  Scenes.register(api);
  // Keep reading saves from the first version, which recorded the staff separately at stage 7.
  api.persistAttribute(LEGACY_STAFF_RECEIVED_ATTRIBUTE, false);
  api.onPlayerLogin(restoreStaffCompletion);
  api.onNpcInteraction("Kolodion", { "Talk-to": talkToKolodion });
  api.onNpcInteraction("Chamber guardian", { "Talk-to": talkToGuardian });
  api.onNpcDialogueVariant(guardianVariant);
  api.registerNpcCombatMethodProvider(FORMS.map(form => core.NpcIdentifiers[form.id]), kolodionCombatMethod());
  api.onZoneEnter(ARENA, startFight);
  api.onZoneExit(ARENA, clearDuel);
  api.onPlayerLogout(endDuelOnLogout);
  api.onPlayerDeath(clearDuel);
  api.onServerShutdown(settleReturns);
  api.onCanAttack(restrictAttacks);
  api.onNpcHitModify(protectDuel);
  api.onNpcBeforeDeath(advanceForm);
};

Object.assign(module.exports, {
  CAPE_RECEIVED_ATTRIBUTE, PROGRESS_VARP, STAGES: { won: DUEL_WON, chosen: CAPE_CHOSEN, complete: COMPLETE }, REQUIRED_MAGIC, ARENA, BANK_RETURN, FORMS,
  hasUnfinishedDuel, canUseArena, canUseRewardChamber, recordCapeChoice, refuseArena,
  _test: { textWidth, JOURNAL_WIDTH, FORMS, GOD_ATTACKS },
});
