/**
 * Ali the Mayor's house: the stake-out behind the cactus, the front door, the two notes, and the safe behind the
 * picture. Ticks are recording 243/930113's (revision 243); the bed was never searched there, so its note is the Wiki's.
 */
const { giveReward } = require("../QuestRuntime");
const { ownsAnywhere } = require("../OwnedItems.Quests");
const { STAGE, VARBIT } = require("./State.TheFeud");
const S = require("./Script.TheFeud");

const { statement, run } = S;

const CACTUS_TILE = Object.freeze({ x: 3363, y: 2967 });
const DOOR = Object.freeze({ x: 3370, ys: [2970, 2971] });
const HIDE_TICKS = 3; // t2665 to t2668
const COMBINATION = Object.freeze([1, 1, 2, 3, 5, 8]);
/** A digit pressed sooner after the last accepted one than this is ignored (t2747 and 2749 were, 2748 and 2751 not). */
const TURN_TICKS = 3;
const OPENS_TICKS = 5; // t3187 to t3192
const EMPTIED_TICKS = 9; // t3187 to t3196
/** 331's lines, by component (t2972). */
const NUMBERS_NOTE = Object.freeze([
  [2, "Five numbers arranged within, "], [4, "An age-old sequence thus begins, "], [5, "Upon the safe, a dial awaits,"],
  [6, "Now where do they fit in?"], [3, "1,1,2,3,5."],
]);
const SAFE_MODEL = 1, SAFE_DIAL = 2, FIRST_DIGIT = 3, RESET = 12;

module.exports = function createHouse(api, ids, state, script, scenes, stay) {
  const { core } = api;
  const { ITEM, LOC, NPC, SEQ, SOUND, INTERFACE } = ids;
  const { Equipment } = core;
  const uid = (component) => (INTERFACE.SAFE << 16) | component;
  /** player -> the dial while its interface is open: { digits, turnedAt, busy, boxed }. */
  const dials = new Map();

  const boxes = (player, ...steps) => script.alone(player, NPC.OPERATOR, steps);
  const worn = (player, slot) => player.getEquipment().getItems()[slot]?.getId?.() ?? -1;
  const carries = (player, id) => player.getInventory().getAmount(id) > 0;
  const free = (player) => player.getInventory().getFreeSlots();
  const sound = (player, id) => player.getPacketSender().sendSound(id, 1, 0);

  // ------------------------------------------------------------------------------------------- The stake-out

  /** The Wiki: a Regen bracelet does; Barrows gloves, ice gloves, vambraces and Slayer gloves don't count. */
  const NOT_GLOVES = /vambraces|ice gloves|barrows gloves|slayer gloves|(?<!regen )bracelet/i;
  function wearsGloves(player) {
    const id = worn(player, Equipment.HANDS_SLOT);
    return id > 0 && !NOT_GLOVES.test(core.ItemDefinition.forId(id)?.getName?.() ?? "");
  }
  const wearsDisguise = (player) => [ITEM.DESERT_DISGUISE, ITEM.KARIDIAN_DISGUISE].includes(worn(player, Equipment.HEAD_SLOT));

  function hideBehind(event) {
    const { player, objectId } = event;
    if (objectId !== LOC.CACTUS) return false;
    event.handled = true;
    const stage = state.getStage(player);
    if (stage < STAGE.BURGLARY || stage >= STAGE.JEWELS) {
      return void boxes(player, statement("I'd feel a little silly crouching down behind these prickly shrubs for no apparent reason."));
    }
    if (!wearsGloves(player)) {
      return void boxes(player, statement("I need something to cover my hands before I stake out the house. I might leave fingerprints."));
    }
    if (!wearsDisguise(player)) {
      return void boxes(player, statement("I need something to disguise my head before I stake out the house. Somebody might spot me."));
    }
    player.setPositionToFace(new core.Location(CACTUS_TILE.x, CACTUS_TILE.y, 0));
    const hiding = stay.act(player);
    scenes.later(player, HIDE_TICKS, () => {
      if (!hiding()) return;
      player.forceChat("I better be careful, this cactus is prickly!");
      player.performAnimation(new core.Animation(SEQ.CACTUS));
    });
    scenes.later(player, HIDE_TICKS + 1, () => {
      if (!hiding()) return;
      state.advance(player, STAGE.BURGLARY, STAGE.STAKED_OUT);
      boxes(player, statement("The coast is clear, nobody's home."));
    });
  }

  // ----------------------------------------------------------------------------------------- The front door

  const isDoor = (objectId, location) => (objectId === LOC.DOOR_LEFT || objectId === LOC.DOOR_RIGHT)
    && xOf(location) === DOOR.x && DOOR.ys.includes(yOf(location));
  const xOf = (location) => location.x ?? location.getX();
  const yOf = (location) => location.y ?? location.getY();

  /** "door:toggle": locked until the keys have been used; from inside it always opens. */
  function door(request) {
    const { player } = request;
    if (!isDoor(request.objectId, request.location) || player.getLocation().getX() > DOOR.x || state.get(player, "mayorsDoor")) return;
    request.handled = true;
    boxes(player, statement("The door is locked."));
  }

  function keysOnDoor(event) {
    const { player, objectId } = event;
    const object = event.object;
    const location = event.location ?? object?.getLocation?.();
    if (!location || !isDoor(objectId, location)) return false;
    event.handled = true;
    if (state.get(player, "mayorsDoor")) return void api.emitCustomEvent("door:open", { player, object, handled: false });
    if (state.getStage(player) < STAGE.STAKED_OUT) {
      return void boxes(player, statement("I had better stake the place out first, the mayor or his family might be in."));
    }
    player.sendMessage("You hear a satisfying click as the door unlocks.");
    state.set(player, "mayorsDoor", 1);
    const there = stay.act(player);
    scenes.later(player, 1, () => { if (there()) api.emitCustomEvent("door:open", { player, object, handled: false }); }); // t2690
  }

  // ---------------------------------------------------------------------------------------------- The notes

  function search(player, note, found, nothing) {
    if (carries(player, note)) return boxes(player, statement(nothing));
    return boxes(player, statement(found), S.pick((who) => {
      if (free(who) < 1) return [statement("You don't have enough room in your inventory to take it.")];
      if (!carries(who, note)) who.getInventory().adds(note, 1);
      return [];
    }));
  }

  function searchDesk(event) {
    if (event.objectId !== LOC.DESK) return false;
    event.handled = true;
    search(event.player, ITEM.NOTE_NUMBERS, "You find an interesting note on the desk.", "You find nothing on the desk.");
  }
  function searchBed(event) {
    if (event.objectId !== LOC.BED) return false;
    event.handled = true;
    // Ours: the words for a bed already searched, after the desk's.
    search(event.player, ITEM.NOTE_FIBONACCI, "You find a flattened note under the mattress.", "You find nothing under the mattress.");
  }

  function readNote(event) {
    const { player, itemId } = event;
    if (itemId === ITEM.NOTE_FIBONACCI) {
      event.handled = true;
      return void boxes(player, statement("The piece of paper has the word 'Fibonacci' scrawled on it."));
    }
    if (itemId !== ITEM.NOTE_NUMBERS) return false;
    event.handled = true;
    const packets = player.getPacketSender();
    for (const [component, text] of NUMBERS_NOTE) packets.sendString(text, (INTERFACE.PAPER << 16) | component);
    packets.sendInterface(INTERFACE.PAPER);
  }

  // ------------------------------------------------------------------------------------------------ The safe

  const nothingLeft = (player) => state.get(player, "givenJewels") || state.getStage(player) > STAGE.JEWELS
    || ownsAnywhere(api, player, ITEM.JEWELS);

  function searchPicture(event) {
    if (event.objectId !== LOC.LANDSCAPE) return false;
    event.handled = true;
    boxes(event.player,
      statement("On the wall hangs a rather nondescript picture. On closer inspection you notice that it's covering something: a safe."),
      run((player) => { // the box closes the main interface with itself
        const there = stay.act(player, { boxes: false });
        scenes.later(player, 1, () => { if (there() && !player.getPacketSender().hasModalInterface()) openSafe(player); });
      }));
  }

  function sendDial(player, dial) {
    state.varbit(player, VARBIT.SAFE_DIGIT, dial?.digits.length ?? 0);
    state.varbit(player, VARBIT.SAFE_CORRECT, dial && dial.digits.some((digit, index) => digit !== COMBINATION[index]) ? 1 : 0);
  }

  function openSafe(player) {
    const dial = { there: stay.act(player, { boxes: false }) };
    dials.set(player, dial);
    showDial(player, dial);
    player.getPacketSender().sendInterface(INTERFACE.SAFE);
  }

  /** The safe shut, with no digit turned. */
  function showDial(player, dial) {
    Object.assign(dial, { digits: [], turnedAt: -Infinity, busy: false });
    sendDial(player, null);
    const packets = player.getPacketSender();
    packets.sendInterfaceAnimation(uid(SAFE_MODEL), -1);
    packets.sendInterfaceDisplayState(uid(SAFE_DIAL), false);
  }

  const now = () => core.World.getProcessCycle();
  function press(event) {
    const { player } = event;
    const dial = dials.get(player);
    const component = (event.buttonId ?? event.uid) & 0xffff;
    if (!dial || dial.busy) return true;
    if (!dial.there()) return player.getPacketSender().closeInterface(INTERFACE.SAFE), true; // moved away with it open
    if (component === RESET) {
      dial.digits = [];
      dial.turnedAt = -Infinity;
      player.sendMessage("Clank!! That must be the safe resetting itself.");
      sound(player, SOUND.SAFE_CLANK);
      sendDial(player, dial);
      return true;
    }
    if (now() - dial.turnedAt < TURN_TICKS) return true;
    if (dial.digits.length >= COMBINATION.length) return jam(player, dial), true;
    const digit = component - FIRST_DIGIT + 1;
    dial.turnedAt = now();
    dial.digits.push(digit);
    const packets = player.getPacketSender();
    packets.sendInterfaceAnimation(uid(SAFE_MODEL), -1);
    packets.sendInterfaceAnimation(uid(SAFE_MODEL), SEQ.safeTurn(digit));
    sound(player, SOUND.SAFE_TURN);
    sendDial(player, dial);
    if (dial.digits.length === COMBINATION.length && dial.digits.every((value, index) => value === COMBINATION[index])) solved(player, dial);
    return true;
  }

  /** Another box or window than the safe up, or a prompt for an amount or a name. */
  const covered = (packets) => packets.hasModalInterface(INTERFACE.SAFE) || packets.hasInputPrompt();

  /** A seventh turn after six wrong ones. Another box or window up by then stays, and the dial starts again. */
  function jam(player, dial) {
    const packets = player.getPacketSender();
    sound(player, SOUND.SAFE_CLANK);
    if (covered(packets)) return showDial(player, dial);
    dial.boxed = true;
    packets.closeInterface(INTERFACE.SAFE);
    boxes(player, statement("A rather loud clank reverberates from the safe. It sounds as if you've gotten the combination wrong. You wonder how many more attempts you have before the safe permanently locks itself."),
      run((who) => sendDial(who, null)));
  }

  function solved(player, dial) {
    dial.busy = true;
    // Closing the dial leaves the safe shut, and so does being moved away with it open. Another box or window stays, and the dial
    // starts again.
    const open = () => {
      const packets = player.getPacketSender();
      if (dials.get(player) !== dial || !dial.busy) return false;
      if (covered(packets)) showDial(player, dial);
      else if (dial.there()) return true;
      else packets.closeInterface(INTERFACE.SAFE);
      return false;
    };
    scenes.later(player, OPENS_TICKS, () => {
      if (!open()) return;
      const packets = player.getPacketSender();
      packets.sendInterfaceAnimation(uid(SAFE_MODEL), SEQ.SAFE_OPENS);
      packets.sendInterfaceDisplayState(uid(SAFE_DIAL), true);
      sound(player, SOUND.SAFE_OPEN);
    });
    scenes.later(player, EMPTIED_TICKS, () => {
      if (!open()) return;
      dial.boxed = true;
      player.getPacketSender().closeInterface(INTERFACE.SAFE);
      const reset = run((who) => sendDial(who, null));
      if (nothingLeft(player)) {
        return void boxes(player, statement("There's nothing left in the safe, I'd better get out of here before I get caught."), reset);
      }
      if (free(player) < 1) {
        return void boxes(player, statement("The mayor's jewels are contained within the safe, however you have no room in your inventory to take them."), reset);
      }
      giveReward(player, ITEM.JEWELS, 1);
      state.advance(player, STAGE.STAKED_OUT, STAGE.JEWELS);
      boxes(player, statement("You remove the jewels from the safe."), reset);
    });
  }

  /** The dial goes with its interface; its varbits when the box after it does, or at once with no box. */
  function closed({ player, interfaceId }) {
    if (interfaceId !== INTERFACE.SAFE || !dials.has(player)) return;
    if (!dials.get(player).boxed) sendDial(player, null);
    dials.delete(player);
  }

  function register() {
    api.onObjectInteraction("Cactus", { "Hide-behind": hideBehind });
    api.onObjectInteraction("Study desk", { Search: searchDesk });
    api.onObjectInteraction("Bed", { Search: searchBed });
    api.onObjectInteraction("Landscape", { Search: searchPicture });
    api.onCustomEvent("door:toggle", door);
    api.onItemOnObject("Keys", "Door", keysOnDoor, { noted: false });
    api.onItemAction("Note", { Read: readNote });
    const buttons = [];
    for (let component = FIRST_DIGIT; component <= RESET; component++) buttons.push(uid(component));
    api.onInterfaceActionButton(buttons, press);
    api.onCustomEvent("interface:closed", closed);
    api.onPlayerLogout(({ player }) => dials.delete(player));
  }

  return { register, hideBehind, door, keysOnDoor, searchDesk, searchBed, searchPicture, readNote, press, closed, dials, wearsGloves };
};
module.exports.COMBINATION = COMBINATION;
