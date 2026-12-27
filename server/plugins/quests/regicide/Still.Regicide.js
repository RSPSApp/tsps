/**
 * Regicide: the Chemist's fractionalising still (loc 4026, interface 286 `regicide_still`), as the user's
 * capture "Regicide" (rev 243.1) runs it twice (t2611-t2804, t2837-t2895).
 *
 * - Varp 331 (`regicide_still_settings`) is four one-hot fields the interface's CS1 reads: pressure needle
 *   (bits 0-12), heat needle (13-25), pressure valve closed/controlled/released (26-28) and tar regulator
 *   closed/intake/afterburner (29-31). Reset value 0x24002001. Varp 330 (`regicide_still_total`) is the
 *   progress bar, in steps of 2 up to 26.
 * - The barrel of coal tar on the still: regicide_had_tar, "You add the coal tar to the still.", varp 331
 *   reset, the tar barrel out and an empty barrel in the first free slot, and 286 opens (t2613, t2838).
 *   Operate without the tar: "You need to fill the still before using it." (t2831).
 * - Every two ticks while it is open: low_pressure (valve closed) or mid_pressure (controlled); pressure
 *   +1 with the tar on intake and +2 on afterburner while the valve is closed, held while controlled
 *   (t2645-t2677); pressure past the gauge resets the still with low_pressure then pressure_toohigh, the tar
 *   kept (t2657). Heat at 6 or more adds 2 to the progress (t2737-t2785, t2866-t2890).
 * - Each valve click moves its handle a step and plays valveturn, at the end stops too (t2644, t2654).
 * - Add Coal takes a coal, plays coalfill and heats the still by one at once (t2686, t2858).
 * - At 26 the next update resets the dials with pressure_off and the still falls quiet (t2787, t2892).
 *   Closing it then: varp 330 to 0, regicide_had_tar to 0, the naphtha in and the empty barrel out,
 *   pressure_off and the objectbox (t2804, t2895).
 *
 * Wiki (Fractionalising still; Regicide): the released valve drops the pressure to 0; too much coal at
 * once overheats it and the still starts over, the tar kept.
 *
 * Ours (no capture, no Wiki): the heat's drift after coal (fitted to the capture's rises and falls: each
 * coal leaves two units of fuel that raise the heat a step with a 1 in 2 chance per update, and with no
 * fuel left the heat falls a step 1 in 5 updates), the overheat above 12 (as the pressure's failure, with
 * pressure_toohigh), progress needing the pressure in the gauge's green (7 or more), Add Coal with no
 * coal ("You don't have any coal."), closing early keeping the tar in the still (Operate reopens it) and
 * losing the progress, and progress kept nowhere across a logout.
 */
const { staying } = require("../../world/Landing");

const GROUP = 286;
const MAIN_TARGET = (161 << 16) | 16;
const VARP_SETTINGS = 331;
const VARP_TOTAL = 330;
const RESET = 0x24002001;
const BUTTON = Object.freeze({ COAL: 119, PRESSURE_DOWN: 128, PRESSURE_UP: 129, TAR_DOWN: 130, TAR_UP: 131, CLOSE: 167 });
const MAX = 12;
const DONE = 26;
const STEP = 2;
const HEAT_WORKS = 6;
const GREEN_PRESSURE = 7;
const UPDATE_TICKS = 2;
const FUEL_PER_COAL = 2;
const FUEL_RISE_CHANCE = 1 / 2;
const COOL_CHANCE = 1 / 5;
const VALVE = Object.freeze({ CLOSED: 0, CONTROLLED: 1, RELEASED: 2 });
const TAR = Object.freeze({ CLOSED: 0, INTAKE: 1, AFTERBURNER: 2 });

/** Varp 331 for a still state. */
function settings({ pressure, heat, valve, tar }) {
  return ((1 << pressure) | (1 << (13 + heat)) | (1 << (26 + valve)) | (1 << (29 + tar))) | 0;
}

function register(api, common, { random = Math.random } = {}) {
  const { ITEM, LOC, SOUND } = common;
  const uid = (child) => (GROUP << 16) | child;

  /** player -> the still's state while its window is open (or left part-done). */
  const stills = new WeakMap();
  const fresh = () => ({ pressure: 0, heat: 0, valve: VALVE.CLOSED, tar: TAR.CLOSED, total: 0, fuel: 0, done: false, open: false, token: 0, sent: null });

  function send(player, still) {
    const value = still.done ? RESET : settings(still);
    if (still.sent === value) return;
    still.sent = value;
    player.getPacketSender().sendConfig(VARP_SETTINGS, value);
  }
  function sendTotal(player, still) {
    player.getPacketSender().sendConfig(VARP_TOTAL, still.total);
  }
  function reset(still) {
    Object.assign(still, { pressure: 0, heat: 0, valve: VALVE.CLOSED, tar: TAR.CLOSED, fuel: 0 });
  }

  function open(player) {
    let still = stills.get(player);
    if (!still || still.done) {
      still = fresh();
      stills.set(player, still);
      still.sent = null;
    }
    still.open = true;
    send(player, still);
    player.getPacketSender().sendInterface(GROUP);
    still.mount = player.getPacketSender().getSubInterfaceAt(MAIN_TARGET);
    const token = ++still.token;
    const tick = () => {
      if (!still.open || still.token !== token || still.done) return;
      update(player, still);
      if (!still.done || still.total < DONE) common.later(player, UPDATE_TICKS, tick);
    };
    common.later(player, UPDATE_TICKS, tick);
    // Ours: a player moved away from it with the window up has it closed, and a window put in its place without a word to it
    // closes it as well.
    const here = staying(player);
    const watch = () => common.later(player, 1, () => {
      if (!still.open || still.token !== token) return;
      if (!mounted(player, still)) return leave(player, still, false);
      if (here()) return watch();
      closeStill(player, still);
    });
    watch();
  }

  function fail(player, still) {
    reset(still);
    still.total = 0;
    send(player, still);
    sendTotal(player, still);
    common.sound(player, SOUND.low_pressure);
    common.sound(player, SOUND.pressure_toohigh);
  }

  function update(player, still) {
    if (still.total >= DONE) {
      // t2787: the reset after the last step, and quiet from then on.
      still.done = true;
      reset(still);
      send(player, still);
      common.sound(player, SOUND.pressure_off);
      return;
    }
    if (still.valve === VALVE.CLOSED) {
      const delta = still.tar === TAR.INTAKE ? 1 : still.tar === TAR.AFTERBURNER ? 2 : 0;
      if (still.pressure + delta > MAX) return fail(player, still);
      still.pressure += delta;
    } else if (still.valve === VALVE.RELEASED) {
      still.pressure = 0;
    }
    if (still.heat >= HEAT_WORKS && still.pressure >= GREEN_PRESSURE) {
      still.total = Math.min(DONE, still.total + STEP);
      sendTotal(player, still);
    }
    if (still.fuel > 0) {
      if (random() < FUEL_RISE_CHANCE) { still.heat += 1; still.fuel -= 1; }
    } else if (still.heat > 0 && random() < COOL_CHANCE) {
      still.heat -= 1;
    }
    if (still.heat > MAX) return fail(player, still);
    send(player, still);
    common.sound(player, still.valve === VALVE.CONTROLLED ? SOUND.mid_pressure : SOUND.low_pressure);
  }

  function mounted(player, still) {
    return still.mount?.groupId === GROUP && player.getPacketSender().getSubInterfaceAt(MAIN_TARGET) === still.mount;
  }

  function closeStill(player, still) {
    const sender = player.getPacketSender();
    if (!mounted(player, still) || !sender.closeSubInterfaceMount(still.mount)) return;
    if (player.getInterfaceId() === GROUP && !sender.getSubInterfaceAt(MAIN_TARGET)) player.setInterfaceId(-1);
    if (still.open) leave(player, still);
  }

  function button(event) {
    const { player } = event;
    const still = player && stills.get(player);
    if (!still?.open) return;
    const child = (event.buttonId ?? event.componentId ?? 0) & 0xffff;
    event.handled = true;
    if (!mounted(player, still)) return;
    if (child === BUTTON.CLOSE) return closeStill(player, still);
    if (still.done) return;
    switch (child) {
      case BUTTON.PRESSURE_DOWN: case BUTTON.PRESSURE_UP: case BUTTON.TAR_DOWN: case BUTTON.TAR_UP: {
        const field = child <= BUTTON.PRESSURE_UP ? "valve" : "tar";
        const up = child === BUTTON.PRESSURE_UP || child === BUTTON.TAR_UP;
        still[field] = Math.max(0, Math.min(2, still[field] + (up ? 1 : -1)));
        common.sound(player, SOUND.valveturn);
        send(player, still);
        return;
      }
      case BUTTON.COAL:
        if (!common.has(player, ITEM.COAL)) return common.message(player, "You don't have any coal.");
        common.take(player, ITEM.COAL);
        common.sound(player, SOUND.coalfill);
        still.heat += 1;
        still.fuel += FUEL_PER_COAL;
        if (still.heat > MAX) fail(player, still);
        return;
      default:
    }
  }

  function closed({ player, interfaceId }) {
    if (!player || interfaceId !== GROUP) return;
    const still = stills.get(player);
    if (still?.open) leave(player, still);
  }
  /** `box`: whether the naphtha's may come, with nothing in the window's place. */
  function leave(player, still, box = true) {
    still.open = false;
    // A full bar counts even in the tick or two before the run marks itself done (t2785: full; closed at t2804).
    if (!still.done && still.total < DONE) {
      // Ours: the tar stays in (Operate reopens) and the run starts over.
      stills.delete(player);
      return;
    }
    stills.delete(player);
    still.total = 0;
    sendTotal(player, still);
    common.setFlag(player, "HAD_TAR", false);
    // t2804, t2895: the naphtha goes to the first free slot, then the empty barrel goes. Ours: with a full pack it
    // takes the barrel's slot instead.
    if (common.freeSlots(player) > 0 || !common.replaceInSlot(player, ITEM.BARREL, ITEM.BARREL_NAPHTHA)) {
      common.give(player, ITEM.BARREL_NAPHTHA);
      common.take(player, ITEM.BARREL);
    }
    common.sound(player, SOUND.pressure_off);
    if (box && common.guard.clear(player)) common.itemBox(player, ITEM.BARREL_NAPHTHA, "You get a barrel of naphtha from the still.");
  }

  function fill(player, slot) {
    if (!common.takeFrom(player, slot, ITEM.BARREL_TAR)) return;
    common.setFlag(player, "HAD_TAR");
    common.message(player, "You add the coal tar to the still.");
    common.give(player, ITEM.BARREL);
    open(player);
  }

  function objectInteraction(event) {
    const { player, objectId } = event;
    if (!player || objectId !== LOC.STILL) return;
    event.handled = true;
    if (!common.flag(player, "HAD_TAR")) return common.message(player, "You need to fill the still before using it.");
    open(player);
  }
  function itemOnObject(event) {
    const { player, itemId, objectId } = event;
    if (!player || objectId !== LOC.STILL || itemId !== ITEM.BARREL_TAR) return;
    event.handled = true;
    if (common.flag(player, "HAD_TAR")) return open(player);
    if (common.clicked(event)) fill(player, event.itemSlot);
  }

  api.onObjectInteraction(objectInteraction);
  api.onItemOnObject(itemOnObject, { noted: false });
  api.onInterfaceActionButton(Object.values(BUTTON).map(uid), button);
  api.onCustomEvent("interface:closed", closed);
  api.onPlayerLogout(({ player }) => stills.delete(player));

  return { stills, settings, open, update, BUTTON };
}

module.exports = { register, settings, RESET, GROUP, BUTTON, VARP_SETTINGS, VARP_TOTAL };
