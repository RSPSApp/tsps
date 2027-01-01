/**
 * Offering bones on an altar (docs/bone-altars.md), from plugins/skills/data/bone-altars.json:
 * the Chaos Temple's altar in level 38 Wilderness gives 3.5 times the bones' burying experience,
 * and half its offerings keep the bone (Wiki). Bones are taken from the top-left of the
 * inventory, not the slot used (Wiki, 22 February 2023), and the offering repeats every 4 ticks
 * while that kind of bone lasts, as captured on a house altar. A use clicked from out of reach
 * first offers one tick after the execution tick (the tick after the step into reach), then on
 * that tick's 4-tick cadence; an adjacent click offers at once (docs/bone-altars.md). The bones
 * and their experience come from the Prayer plugin ("prayer:bone").
 *
 *   api.emitCustomEvent("bone-altars:offer", { player, object, itemId, altar, handled: false })
 *     -> offers `itemId` on another plugin's altar (Construction's house altars) with the same
 *        offering loop, and sets `handled` when `itemId` is a bone. Passing the use's pending
 *        `action` and `delayWalkedOffering: true` opts into the walked-up first-offering tick
 *        above (the house altars); without the opt-in the first offering is on the execution
 *        tick. `altar.blessing(bone, itemId)` gives
 *        `{ experience, message }` for each offering, or null once the altar is gone; it is asked
 *        again for every bone, so a house's incense burners going out show at once.
 *        `altar.zealot: false` disables the robes saving remains at an altar.
 *        `altar.spareChance` (default 0) and `spareMessage` keep a bone as the Chaos altar does.
 *
 *   api.onCustomEvent("bone-altars:offering", (request) => ...)
 *     { player, itemId, boneItemId: null, cost: 1, anyAltar: false }: content may let an item that is
 *     not a bone be offered as one (`boneItemId`), `cost` of it an offering, and on any altar one can
 *     pray at as well as these (`anyAltar`, at the bone's burying experience). A league relic's coins.
 */
const DATA = require("./data/bone-altars.json");
const { pauseForLevelUp, actionInterval, actionExperience } = require("./SkillActions");

let api = null;
let core = null;
let ids = null;

/** The gamevals in the data file, resolved on first use. */
function resolved() {
  if (ids) return ids;
  const { CacheDefinitions } = core;
  const id = (kind, name, lookup) => {
    const value = lookup(name);
    if (!Number.isInteger(value)) throw new Error(`[BoneAltars] unknown ${kind} gameval ${name}`);
    return value;
  };
  ids = {
    seq: id("seq", DATA.seq, (name) => CacheDefinitions.getSeqId(name)),
    spotanim: id("spotanim", DATA.spotanim, (name) => CacheDefinitions.getSpotanimId(name)),
    zealot: new Set(DATA.zealot.pieces.map((name) => id("obj", name, (n) => CacheDefinitions.getObjId(n)))),
    altars: DATA.altars.map((altar) => ({
      ...altar,
      id: id("loc", altar.loc, (name) => CacheDefinitions.getLocId(name)),
      blessing: dataBlessing(altar),
    })),
  };
  return ids;
}

function altarAt(objectId, location) {
  return resolved().altars.find((altar) => altar.id === objectId &&
    altar.x === location.x && altar.y === location.y && altar.z === location.z) ?? null;
}

function boneFor(itemId) {
  const request = { itemId, bone: null };
  api.emitCustomEvent("prayer:bone", request);
  return request.bone;
}

/** What a non-bone counts as ("bone-altars:offering"), or null. */
function offeringFor(player, itemId) {
  const request = { player, itemId, boneItemId: null, cost: 1, anyAltar: false };
  api.emitCustomEvent("bone-altars:offering", request);
  const bone = Number.isInteger(request.boneItemId) ? boneFor(request.boneItemId) : null;
  if (!bone) return null;
  return { bone, cost: Number.isSafeInteger(request.cost) && request.cost > 0 ? request.cost : 1, anyAltar: request.anyAltar === true };
}

/** A standard altar one prays at, offered on at the bone's burying experience. */
const STANDARD_ALTAR = { blessing: (bone) => ({ experience: bone.xp, message: DATA.message }) };

function prayAltar(object) {
  const definition = object?.getDefinition?.();
  return (definition?.actions ?? definition?.getActions?.() ?? []).some((action) => /^pray/i.test(action ?? ""));
}

/** The full Zealot's robes in the equipment effects panel (enum 3047). */
const ZEALOT_SET_TEXT = 27;

function addZealotSetText(request) {
  const player = request?.player;
  if (player?.getEquipment && zealotPieces(player) === DATA.zealot.pieces.length) request.setTexts?.push(ZEALOT_SET_TEXT);
}

function zealotPieces(player) {
  const worn = new Set(player.getEquipment().getItems().map((item) => item?.getId?.() ?? -1));
  return [...resolved().zealot].filter((id) => worn.has(id)).length;
}

/** The altar keeps the bone, or failing that the Zealot's robes do (Wiki: two rolls). */
function spared(player, altar) {
  if (Math.random() < (altar.spareChance ?? 0)) return "altar";
  if (altar.zealot === false) return null;
  return Math.random() < zealotPieces(player) * DATA.zealot.chancePerPiece ? "robes" : null;
}

/** The altar's tile nearest the player, where the captured offering graphic plays. */
function graphicTile(player, object) {
  const location = object.getLocation();
  const definition = object.getDefinition?.();
  const turned = (object.getFace?.() ?? 0) % 2 === 1;
  const sizeX = (turned ? definition?.sizeY : definition?.sizeX) ?? 1;
  const sizeY = (turned ? definition?.sizeX : definition?.sizeY) ?? 1;
  const at = player.getLocation();
  const clamp = (value, low, size) => Math.max(low, Math.min(low + size - 1, value));
  return new core.Location(clamp(at.getX(), location.getX(), sizeX), clamp(at.getY(), location.getY(), sizeY), location.getZ());
}

/**
 * A data-file altar's offering: its scale of the burying experience. Experience keeps tenths (SkillManager floors the
 * rest), so 350% of bones' 4.5 is the Wiki's 15.7, not 16 (Wiki: Bones, Bat bones, Monkey bones at the Chaos altar).
 */
function dataBlessing(altar) {
  const message = Object.hasOwn(altar, "message") ? altar.message : DATA.message;
  return (bone) => ({ experience: bone.xp * altar.xpScale, message });
}

/** One offering of the first `boneId` carried; false when there is none left or the altar is gone. */
function offer(player, object, altar, { boneId, bone, cost, isBone }) {
  const inventory = player.getInventory();
  const slot = inventory.getSlotForItemId(boneId);
  if (slot < 0 || (cost > 1 && inventory.getAmount(boneId) < cost)) return false;
  const blessing = altar.blessing(bone, boneId);
  if (!blessing) return false;
  lastOffering.set(player, core.World.getProcessCycle());
  const kept = spared(player, altar);
  if (!kept) {
    if (cost > 1) inventory.deleteNumber(boneId, cost);
    else inventory.deleteAtSlot(slot, 1);
  }
  const message = kept === "altar" ? altar.spareMessage : blessing.message;
  if (message) player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, message);
  // Experience first: a level-up pop-up resets the player's animation, and this offering's
  // animation still plays over it.
  const xp = isBone ? actionExperience(api, player, "PRAYER", boneId, blessing.experience) : blessing.experience;
  player.getSkillManager().addExperiences(core.Skill.PRAYER, xp);
  // `bone-altars:offered` { player, itemId, site, burners }: one bone offered. site is the data altar's loc
  // ("chaosaltar") or a house altar's buildable ("GILDED_ALTAR"), burners the house's lit burners (a league's
  // Chaos Temple and gilded altar tasks).
  api.emitCustomEvent("bone-altars:offered", { player, itemId: boneId, site: blessing.site ?? altar.loc ?? null, burners: blessing.burners ?? 0 });
  const tile = graphicTile(player, object);
  const { seq, spotanim } = resolved();
  player.setPositionToFace(tile);
  player.performAnimation(new core.Animation(seq));
  player.getPacketSender().sendSound(DATA.sound, 1, 0).sendGlobalGraphic(new core.Graphic(spotanim), tile);
  return true;
}

/** The game cycle of each player's last offering: one a tick, as the Libation bowl's (LibationBowl.RalosRise). */
const lastOffering = new WeakMap();

/** Each player's repeating offering, retained while the level-up dialogue is open. */
const offerings = new WeakMap();

/**
 * Offers every `intervalTicks` from the next one, keyed to the player so a walk or click stops
 * it; a level-up pop-up pauses it, as it does other skilling (docs/settings.md). Content may
 * offer faster ("skills:action-interval", a league relic's 2-tick pace). A walked-up use
 * (`walked`) offers first on the loop's first tick instead of at once, keeping the cadence on
 * the execution tick (+5, +9, ... from the step into reach, as captured).
 */
function keepOffering(player, object, altar, payment, walked = false) {
  let tick = 0;
  const interval = actionInterval(api, player, core.Skill.PRAYER, "offer", DATA.intervalTicks);
  const task = new (class extends core.Task {
    constructor() { super(1, player.getIndex(), false); }
    execute() {
      if (!player.isRegistered() || player.getHitpoints() <= 0) return this.stop();
      if (this.levelUpPaused) return;
      const current = ++tick;
      if (current === 1 && walked) {
        if (!offer(player, object, altar, payment)) this.stop();
        return;
      }
      if (current % interval !== 0) return;
      if (!offer(player, object, altar, payment)) this.stop();
    }
  })();
  offerings.set(player, task);
  core.TaskManager.submit(task);
}

/** Each player's last use-item click on an object, from its route: the cycle it was clicked on. */
const walkedClicks = new WeakMap();

/** "object-route": a use-item click's route, noted so its handler can tell a walk-up from adjacent. */
function noteObjectRoute(event) {
  const location = event?.object?.getLocation?.();
  if (!event?.player || event.itemId == null || !location) return;
  walkedClicks.set(event.player, {
    cycle: core.World.getProcessCycle(), objectId: event.objectId, itemId: event.itemId,
    x: location.getX(), y: location.getY(), z: location.getZ(),
    // The click's pending action: only that action's own execution may claim this record, so
    // a walk cancelled before its action ran cannot delay a later direct use.
    action: event.action ?? null,
  });
}

/**
 * Whether this use executed after walking to the object: its click was on an earlier cycle
 * than this execution (an adjacent click executes on its own cycle). Live's first offering
 * after a walk-up is one tick after that execution tick (docs/bone-altars.md). Consumes the
 * noted click either way when it names this object and item.
 *
 * The record is bound to its click's pending action (`action` on the route): a use arriving
 * through any other action, or through none (a direct dispatch), is never that click's
 * walk-up, however many cycles ago the click was noted. A route noted without an action
 * (a fixture's hand-built event) falls back to the cycle comparison alone.
 */
function walkedUp(player, object, itemId, action = undefined) {
  const click = walkedClicks.get(player);
  const location = object?.getLocation?.();
  if (!click || !location || click.itemId !== itemId
      || click.x !== location.getX() || click.y !== location.getY() || click.z !== location.getZ()
      || (object.getId?.() != null && click.objectId !== object.getId())) return false;
  walkedClicks.delete(player);
  if (click.action != null) return action === click.action && click.cycle < core.World.getProcessCycle();
  return click.cycle < core.World.getProcessCycle();
}

function stopOffering({ player }) {
  offerings.get(player)?.stop();
  offerings.delete(player);
}

function pauseOffering(event) {
  pauseForLevelUp(event, offerings, (player) => stopOffering({ player }));
}

/**
 * Offers at once and then every few ticks. Using a bone again restarts the loop with an immediate
 * offering, so offering by hand is faster than letting it repeat (Wiki: Pay-to-play Prayer training).
 */
function startOffering(player, object, altar, itemId, offering = undefined, walked = false) {
  const inventoryBone = boneFor(itemId);
  const counted = inventoryBone ? null : offering === undefined ? offeringFor(player, itemId) : offering;
  const bone = counted?.bone ?? inventoryBone;
  if (!bone) return false;
  const cost = counted?.cost ?? 1;
  if (cost > 1 && player.getInventory().getAmount(itemId) < cost) {
    player.sendMessage("You don't have enough to offer.");
    return true;
  }
  if (bone.level && player.getSkillManager().getMaxLevel(core.Skill.PRAYER) < bone.level) {
    player.sendMessage(`You need a Prayer level of ${bone.level} to offer these bones.`);
    return true;
  }
  stopOffering({ player });
  // Register the loop before the immediate offering so its first XP drop can pause it too.
  const payment = { boneId: itemId, bone, cost, isBone: inventoryBone != null };
  keepOffering(player, object, altar, payment, walked);
  // A walked-up use's first offering lands on the loop's first tick (keepOffering).
  if (walked) return true;
  // Several uses in one tick each offered at once (N bones, N chaos altar saves, a tick): one offering a tick.
  if (lastOffering.get(player) === core.World.getProcessCycle()) return true;
  if (!offer(player, object, altar, payment)) stopOffering({ player });
  return true;
}

function useBoneOnAltar(event) {
  const { player, object, objectId, itemId, location } = event;
  const altar = altarAt(objectId, location);
  if (altar) {
    if (startOffering(player, object, altar, itemId, undefined, walkedUp(player, object, itemId, event.action))) event.handled = true;
    return;
  }
  // Any altar one prays at, for an offering content allows there ("bone-altars:offering"); a
  // private area's altars (a house's) are its owner's, which offer through "bone-altars:offer".
  if (boneFor(itemId) || !prayAltar(object) || player.getPrivateArea?.()) return;
  const offering = offeringFor(player, itemId);
  if (offering?.anyAltar && startOffering(player, object, STANDARD_ALTAR, itemId, offering)) event.handled = true;
}

/**
 * "bone-altars:offer": another plugin's altar, offered on with this loop. The walked-up
 * one-tick delay is opt-in (`delayWalkedOffering`): it is recorded for the data and house
 * altars; a caller with no such capture (the Forthos burner) offers on the execution tick,
 * as before. The noted click is consumed either way, bound as in walkedUp.
 */
function offerOnAltar(request) {
  const { player, object, itemId, altar } = request;
  const walked = walkedUp(player, object, itemId, request.action);
  if (startOffering(player, object, altar, itemId, undefined, request.delayWalkedOffering === true && walked)) request.handled = true;
}

module.exports = {
  name: "BoneAltars",
  description: "Offering bones on altars, including the Chaos Temple altar's boosted Prayer XP and house altars, repeating while bones last.",
  members: true,
  _test: { addZealotSetText, altarAt, spared, zealotPieces, graphicTile, dataBlessing },
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    api.onItemOnObject(useBoneOnAltar, { noted: false });
    if (typeof api.onObjectRoute === "function") api.onObjectRoute(noteObjectRoute);
    api.onCustomEvent("level-up:popup-opened", pauseOffering);
    api.onCustomEvent("bone-altars:offer", offerOnAltar);
    api.onCustomEvent("player:interaction-cleared", stopOffering);
    api.onCustomEvent("equipment:effects", addZealotSetText);
  },
};
