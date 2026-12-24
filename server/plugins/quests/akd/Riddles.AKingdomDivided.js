"use strict";

/**
 * Rose's two puzzles in A Kingdom Divided, as rsprox 243/970867 has them.
 *
 * Forthos Ruins (ticks 5268-5410): Martin's talk (akd 44), four stone piles with a letter and a digit each, the vines
 * chopped with an axe (46) and squeezed through, and the panel's four digit lock (48, 50), whose code is ROSE's digits.
 *
 * The Legless Faun (ticks 6484-6656): up the pillar, the panel's line that names the five cities in an order (72), the
 * five statues pressed in that order (varbits 12306-12309 and 12312 hold which one was pressed when; 74), and the panel again.
 */
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");

const LOC = { VINES: 42444, FORTHOS_PANEL: 42445, STONE_PILE: 42446, FAUN_PANEL: 42448, PILLAR: 42449, BATTLEMENT: 42450 };
const STAGE = { FORTHOS: 42, SEARCH: 44, VINES_CUT: 46, PANEL_CHECKED: 48, PANEL_OPEN: 50, SETTLEMENT: 54, STATUES: 70, ORDER_READ: 72, STATUES_DONE: 74, MARTIN_ARRESTED: 76, SHACK: 78 };

const STONE_LETTERS = new Map([["1678,3567", "R"], ["1670,3575", "O"], ["1672,3571", "S"], ["1680,3576", "E"]]);
const CODE_WORD = "ROSE";
const CODE = "quest.a_kingdom_divided.forthos-code";
const VINES = { inside: [1671, 3577, 0], outside: [1672, 3577, 0] };
const SQUEEZE = { seq: 1237, sound: 2489, cycles: 76 };
const CHOP_TICKS = 4;

/** Each city: its number in the statue varbits, its statue, and its name on the panel. */
const CITIES = [
  { value: 1, statue: 42452, name: "Hosidius" },
  { value: 2, statue: 42451, name: "Arceuus" },
  { value: 3, statue: 42455, name: "Shayzien" },
  { value: 4, statue: 42453, name: "Lovakengj" },
  { value: 5, statue: 42454, name: "Port Piscarilius" },
];
const STATUE_VARBITS = [12306, 12307, 12308, 12309, 12312];
/** The five cities' numbers as digits: the order the panel names, and the statues pressed so far. */
const ORDER = "quest.a_kingdom_divided.faun-statue-order";
const PRESSED = "quest.a_kingdom_divided.faun-statues-pressed";
const UPSTAIRS = [1772, 3681, 1];
const DOWNSTAIRS = [1772, 3679, 0];

const SEQ = { CLIMB_UP: 828, REACH_DOWN: 827 };
const SOUND = { SNAP: 2414, UNLOCK: 2419, LOCKED: 2402, LEVER: 2400, TAKE_NOTE: 2582 };

module.exports = function createRiddles(api, { stageOf, setStage, giveNote, noteIds, arrest }) {
  const { ActionDialogue, Animation, DialogueChainBuilder, ItemStatementDialogue, Misc, StatementDialogue } = api.core;
  const say = (player, ...dialogues) => player.getDialogueManager().startDialogues(dialogues.reduce((chain, dialogue) => chain.add(dialogue), new DialogueChainBuilder()));
  const box = (player, text) => say(player, new StatementDialogue(0, text));
  const sound = (player, id, delay = 0) => player.getPacketSender().sendSoundEffect(id, 1, delay);
  const digits = (player, key) => String(player.getAttribute(key) ?? "").split("").map(Number);

  // ---- the Forthos Ruins ----------------------------------------------------------------------------
  /** The player's own code, one digit per letter of ROSE. */
  function code(player) {
    let value = String(player.getAttribute(CODE) ?? "");
    if (value.length !== CODE_WORD.length) {
      value = Array.from(CODE_WORD, () => Misc.randomInclusive(1, 9)).join("");
      player.setAttribute(CODE, value);
    }
    return value;
  }

  function searchPile(player, tile) {
    const letter = STONE_LETTERS.get(`${tile.x},${tile.y}`);
    if (!letter || stageOf(player) < STAGE.FORTHOS || stageOf(player) >= STAGE.PANEL_OPEN) {
      player.sendMessage("You search the stone pile but find nothing.");
      return;
    }
    const digit = code(player)[CODE_WORD.indexOf(letter)];
    box(player, `There's a tile under the stones. It has something inscribed on it:<br>'${letter} - ${digit}'`);
  }

  function useVines(player, object) {
    const inside = player.getLocation().getX() <= VINES.inside[0];
    if (stageOf(player) < STAGE.VINES_CUT && !inside) return chopVines(player, object);
    const [from, to] = inside ? [VINES.inside, VINES.outside] : [VINES.outside, VINES.inside];
    ObstacleRunner.run({ player, object }, [
      { msg: "You squeeze through the vines." },
      { sound: SQUEEZE.sound },
      { move: to, from, anim: SQUEEZE.seq, speed: [0, SQUEEZE.cycles], dir: inside ? "east" : "west", ticks: 3 },
    ], { busyVarbit: true });
  }

  function chopVines(player, object) {
    if (stageOf(player) < STAGE.SEARCH) {
      player.sendMessage("You should talk to Martin before you cut these.");
      return;
    }
    const request = { player, axe: null };
    api.emitCustomEvent("woodcutting:axe", request);
    if (!request.axe) {
      player.sendMessage("You need an axe to chop through these vines.");
      return;
    }
    ObstacleRunner.run({ player, object }, [
      { msg: "You swing your axe at the vines..." },
      { anim: request.axe.animationId },
      { wait: CHOP_TICKS },
      { anim: -1 },
      { sound: SOUND.SNAP },
      { msg: "...and successfully chop a gap through them." },
      { run: () => setStage(player, STAGE.VINES_CUT) },
    ], { busyVarbit: true });
  }

  function checkForthosPanel(player) {
    const stage = stageOf(player);
    if (stage >= STAGE.PANEL_OPEN && stage < STAGE.SETTLEMENT && !noteIds.some((id) => player.getInventory().contains(id))) {
      takeForthosNote(player);
      return;
    }
    if (stage < STAGE.VINES_CUT || stage >= STAGE.PANEL_OPEN) {
      player.sendMessage("The panel is closed and silent.");
      return;
    }
    if (stage < STAGE.PANEL_CHECKED) setStage(player, STAGE.PANEL_CHECKED);
    player.setEnteredAmountAction({ execute: (entered) => enterCode(player, entered) });
    player.getPacketSender().sendEnterAmountPrompt("The panel has a four digit combination lock. What would you like to enter?");
  }

  function enterCode(player, entered) {
    if (stageOf(player) !== STAGE.PANEL_CHECKED) return;
    if (Number(entered) !== Number(code(player))) {
      sound(player, SOUND.LOCKED);
      player.sendMessage("The panel doesn't open.");
      return;
    }
    takeForthosNote(player);
  }

  function takeForthosNote(player) {
    if (!giveNote(player, 1)) return;
    if (stageOf(player) < STAGE.PANEL_OPEN) setStage(player, STAGE.PANEL_OPEN);
    sound(player, SOUND.UNLOCK);
    say(player, new ItemStatementDialogue(0, noteIds[1], "You unlock the panel and find a note behind it."));
  }

  // ---- The Legless Faun -----------------------------------------------------------------------------
  function climb(player, object, seq, to) {
    ObstacleRunner.run({ player, object }, [{ anim: seq }, { wait: 1 }, { tele: to }], { busyVarbit: true });
  }

  /** The player's own order of the cities, as their numbers. */
  function order(player) {
    let value = digits(player, ORDER);
    if (value.length !== CITIES.length) {
      value = CITIES.map((city) => city.value);
      for (let i = value.length - 1; i > 0; i--) {
        const j = Misc.randomInclusive(0, i);
        [value[i], value[j]] = [value[j], value[i]];
      }
      player.setAttribute(ORDER, value.join(""));
    }
    return value;
  }

  const pressed = (player) => (player.getAttribute(PRESSED) ? digits(player, PRESSED) : []);

  function syncStatues(player) {
    const values = pressed(player);
    STATUE_VARBITS.forEach((varbit, index) => player.getPacketSender().sendVarbit(varbit, values[index] ?? 0));
  }

  function checkFaunPanel(player) {
    const stage = stageOf(player);
    if (stage < STAGE.STATUES || stage >= STAGE.SHACK) {
      player.sendMessage("The panel is closed.");
      return;
    }
    if (stage >= STAGE.MARTIN_ARRESTED) {
      if (!player.getInventory().contains(noteIds[3])) giveNote(player, 3, "You recover Rose's final note from behind the panel.");
      else player.sendMessage("You already have Rose's final note.");
      return;
    }
    if (stage >= STAGE.STATUES_DONE) {
      if (!giveNote(player, 3)) return;
      sound(player, SOUND.TAKE_NOTE);
      say(player, new ItemStatementDialogue(0, noteIds[3], "You check the panel and find a note behind it."),
        new ActionDialogue(1, { execute: () => arrest(player) }));
      return;
    }
    if (stage < STAGE.ORDER_READ) setStage(player, STAGE.ORDER_READ);
    sound(player, SOUND.LOCKED);
    const names = order(player).map((value) => CITIES.find((city) => city.value === value).name);
    box(player, "The panel doesn't move. You can't see any obvious way to open it.<br>The following is written beneath it:<br>" +
      `'One day, no matter how long it takes, the citizens of ${names[0]},<br>${names.slice(1, 4).join(", ")} and ${names[4]} will know the truth.'`);
  }

  const isStatue = (objectId) => CITIES.some((city) => city.statue === objectId);

  function inspectStatue(player, objectId) {
    const { value } = CITIES.find((city) => city.statue === objectId);
    if (stageOf(player) !== STAGE.ORDER_READ || pressed(player).includes(value)) {
      player.sendMessage("The statue is fixed in place.");
      return;
    }
    api.sendMultiChatboxPrompt(player, "The plaque on the statue looks like it could be pressed in.",
      "Press it in.", () => pressStatue(player, value),
      "Don't press it in.", () => {});
  }

  function pressStatue(player, value) {
    const values = pressed(player);
    if (stageOf(player) !== STAGE.ORDER_READ || values.includes(value)) return;
    values.push(value);
    player.setAttribute(PRESSED, values.join(""));
    player.getPacketSender().sendVarbit(STATUE_VARBITS[values.length - 1], value);
    player.performAnimation(new Animation(SEQ.REACH_DOWN));
    sound(player, SOUND.LEVER, 12);
    if (values.length < CITIES.length) return box(player, "You press in the plaque on the statue.");
    if (values.join("") === order(player).join("")) {
      sound(player, SOUND.UNLOCK, 24);
      setStage(player, STAGE.STATUES_DONE);
      return box(player, "You press in the plaque on the statue. As you do, you hear a click<br>somewhere above you.");
    }
    player.setAttribute(PRESSED, "");
    syncStatues(player);
    box(player, "You press in the plaque on the statue. As you do, all five plaques<br>spring back out.");
  }

  /** Whether the click was on one of the puzzles' locs. */
  function handleObject({ player, objectId, object }, tile) {
    if (isStatue(objectId)) inspectStatue(player, objectId);
    else if (objectId === LOC.VINES) useVines(player, object);
    else if (objectId === LOC.FORTHOS_PANEL) checkForthosPanel(player);
    else if (objectId === LOC.STONE_PILE && tile) searchPile(player, tile);
    else if (objectId === LOC.FAUN_PANEL) checkFaunPanel(player);
    else if (objectId === LOC.PILLAR) climb(player, object, SEQ.CLIMB_UP, UPSTAIRS);
    else if (objectId === LOC.BATTLEMENT) climb(player, object, SEQ.REACH_DOWN, DOWNSTAIRS);
    else return false;
    return true;
  }

  for (const key of [CODE, ORDER, PRESSED]) api.persistAttribute(key);

  return { handleObject, syncStatues };
};
