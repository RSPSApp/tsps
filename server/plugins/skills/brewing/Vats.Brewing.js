/**
 * The fermenting vats, their valves and barrels at the four breweries (Wiki: Brewing, Fermenting Vat, Valve
 * (brewing), Barrel (brewing)). The words are the current brewery's boxes from video (docs/brewing.md lists
 * each line's video and timestamp); the empty-vat valve line is RSProx 378's.
 *
 * - One use adds the whole ingredient: both buckets of water, both barley malts, all of the main
 *   ingredient (four, or one oak root) or four apple mush, each with its item box. The Cooking level is
 *   checked (boosts count, Wiki) when the main ingredient goes in (Ours: no source says when).
 * - Ale yeast starts the brew. It ferments on the player's 640-minute farming grid ("farming:growth-clock"),
 *   at the world's growth rate (a brew started at another rescales, as Farming's patches do), brewing_2
 *   from the first growth tick and done on the third (Wiki: three stages, the second on the next growth
 *   tick, three cycles). The stuff adds 0-13 more ticks, uniform (Ours: the Wiki's 3-16 cycles, with no
 *   distribution). The outcome is rolled when it is done (Ours: when is unsourced): bad 16/128, mature
 *   6/128 or 82/128 with the stuff.
 * - The valve moves a finished brew into an empty barrel, with the Cooking XP (video: the XP drop comes with
 *   the valve; normal and mature the same). Turned early it empties an unfinished brew into the barrel as
 *   unfermented liquid (Wiki); bad brews go in as bad ale or bad cider, to be drained.
 * - The barrel: Check, eight beer glasses (one a use) or calquat kegs of up to four pints each.
 *
 * Kelda stout is Forgettable Tale's brew in the Keldagrim vat, on its own timer. Its events:
 * - "brewing:quest-brew" { player, brewery, brew, allow, refusal, durationMs, secondStageMs }: asked when its
 *   ingredient goes in, where the quest sets `allow` or a `refusal` line, and again when the yeast does, for the
 *   brew time and when brewing_2 shows (halfway when it does not say).
 * - "brewing:brewed" { player, brewery, brew } when it has fermented, "brewing:valve" { player, brewery, brew }
 *   when the valve moves it to the barrel, "brewing:poured" { player, brewery, brew, itemId } when a glass
 *   takes it.
 * - "brewing:vat-state" { player, brewery, vat, barrel }: answered with the brewery's values.
 * - "brewing:migrate" { player, brewery, vat, barrel, startedAt, durationMs }: a quest's older save of the
 *   same vat, taken once while the vat and barrel are empty; sets `handled`.
 */
const Common = require("./Common.Brewing");

const { VAT, BARREL, PINTS, NUMBER_WORDS, brewName } = Common;
const GROWTH_MINUTES = 640;
const FERMENT_TICKS = 3;
const STUFF_MAX_EXTRA_TICKS = 13;
const ROLL = 128;
const BAD_CHANCE = 16;
const MATURE_CHANCE = 6;
const MATURE_CHANCE_WITH_STUFF = 82;
/**
 * What a use or a valve turn does comes a tick after the click: RSProx 378 for the empty-vat valve, Bandit-HaxUnit's
 * local recording 20261104T143745-d73fc6a (rev 242) for the water, malt, Kelda hops, yeast, valve and glass; Ours for
 * the other uses.
 */
const COMMIT_TICKS = 1;
const MINUTE = 60_000;
const TICK_MS = 600;
/**
 * Each action's seq, spotanim and synth (Bandit-HaxUnit's local recording 20261104T143745-d73fc6a, rev 242). Ours,
 * by analogy: the apple mush poured as the water, the stuff and the ales' ingredients sprinkled as the malt and
 * the Kelda hops, the keg filled with its own seq and the glass's synth.
 */
const POUR = "brewing_pour_water";
const SPRINKLE = "brewing_add_ingredient";
const SPRINKLE_SPOTANIM = "farming_ingredients_sprinkle_spot";
const SPRINKLE_HEIGHT = 92;
const VALVE = "brewing_turn_valve";
const FILL_GLASS = "brewing_fill_glass";
const FILL_KEG = "brewing_fill_keg";
/** The synths by their cache names (CacheDefinitions has no lookup for synths). */
const SOUND = Object.freeze({ fillVat: 2447, sprinkle: 2444, valveTurn: 9753, fill: 2434 });
const VALVE_SOUND_DELAY = 28;

const TEXT = Object.freeze({
  water: "You add some water to the vat.",
  malt: "You add some barley malt to the vat.",
  stuff: "You add The Stuff to the mixture in the vat.",
  ingredient: (name) => `You add some ${name.toLowerCase()} to the vat.`,
  yeast: "You add a pot of ale yeast into the vat and the contents begin to ferment.",
  emptyVat: "There's no point in doing that as the vat is empty.",
  notFermented: "The contents of the vat haven't finished fermenting yet.",
  filled: (name) => `You turn the valve, filling the barrel with ${name}.`,
  releasedOne: (name) => `You turn the valve, releasing one pint of ${name} into the barrel.`,
  pints: (count, name) => count === 1 ? `There is one pint of ${name} in the barrel.` : `There are ${NUMBER_WORDS[count]} pints of ${name} in the barrel.`,
  glass: (name, left) => `You fill the glass with ${name}. ${leftLine(left)}`,
  emptyBarrel: "The barrel is empty.",
  // Ours, no source: the refusals below, and the bad, unfinished, keg and drain lines.
  wrongTime: (noun) => `This isn't the right time to be adding ${noun}.`,
  needs: (count, noun) => `You need ${NUMBER_WORDS[count]} ${noun} for the vat.`,
  level: (level, name) => `You need a Cooking level of ${level} to brew ${name}.`,
  barrelFull: "The barrel needs to be empty before you turn the valve.",
  unfinished: "You turn the valve, filling the barrel with unfermented liquid.",
  drainOnly: "The contents of this barrel can only be drained.",
  drained: "You drain the barrel.",
  keg: (name, left) => `You fill the keg with ${name}. ${leftLine(left)}`,
  glassOnly: (name) => `${name} can only be poured into a beer glass.`,
});

function leftLine(left) {
  if (left === 0) return "The barrel is now empty.";
  if (left === 1) return "There is now one pint left in the barrel.";
  return `There are now ${NUMBER_WORDS[left]} pints left in the barrel.`;
}

const tasks = new WeakMap();
/**
 * player -> the key of a use or valve turn waiting for its tick (its own key: other systems cancel the player's
 * tasks); a valve turn's keeps whether the click pushed the valve.
 */
const pending = new WeakMap();

function core() {
  return Common.core;
}

function inventory(player) {
  return player.getInventory();
}

/** The next of the player's 640-minute growth ticks after `at`, and the time between them. */
function growthClock(player, at) {
  const request = { player, at, minutes: GROWTH_MINUTES, nextAt: null, period: null };
  Common.api.emitCustomEvent("farming:growth-clock", request);
  if (Number.isFinite(request.nextAt) && request.period > 0) return request;
  const period = GROWTH_MINUTES * MINUTE;
  return { nextAt: (Math.floor(at / period) + 1) * period, period };
}

/** The finished brew's vat value: bad, mature or normal (Wiki: Brewing outcomes). */
function outcome(brew, stuff) {
  const roll = Math.floor(Math.random() * ROLL);
  if (roll < BAD_CHANCE) return brew.cider ? VAT.BAD_CIDER : VAT.BAD_ALE;
  if (roll < BAD_CHANCE + (stuff ? MATURE_CHANCE_WITH_STUFF : MATURE_CHANCE)) return brew.vat + 4;
  return brew.vat + 3;
}

/**
 * Brings each of the player's brews up to `now`: an ale's growth ticks (brewing_2 after the first, the
 * outcome after the last) and a quest brew's timer (brewing_2 at `halfAt`, done at `doneAt`, both set with
 * the yeast). An ale
 * started at another growth rate first takes this one: the rest of its current tick and the ticks after
 * it run at the new speed (Farming's applyGrowthRate does the same for its patches).
 */
function settle(player, now = Date.now()) {
  for (const brewery of Common.allBreweries()) {
    const entry = Common.breweryState(player, brewery);
    const contents = Common.vatContents(entry.vat);
    if (!contents?.brew || (contents.phase !== "brewing1" && contents.phase !== "brewing2")) continue;
    const { brew } = contents;
    if (brew === Common.keldaBrew()) {
      settleQuestBrew(player, brewery, entry, brew, now);
      continue;
    }
    let left = entry.left | 0;
    let nextAt = Number(entry.nextAt);
    if (!Number.isFinite(nextAt) || left <= 0) continue;
    const { period } = growthClock(player, now);
    if (Number(entry.period) > 0 && entry.period !== period) {
      nextAt = now + (nextAt - now) * period / entry.period;
      entry.nextAt = nextAt;
      entry.period = period;
      Common.save(player, brewery, entry);
    }
    let ticked = false;
    while (left > 0 && nextAt <= now) {
      left--;
      nextAt += period;
      ticked = true;
    }
    if (!ticked) continue;
    entry.left = left;
    entry.nextAt = nextAt;
    if (left > 0) {
      Common.setVat(player, brewery, entry, brew.vat + 2);
      continue;
    }
    const done = outcome(brew, entry.stuff === true);
    delete entry.left;
    delete entry.nextAt;
    delete entry.period;
    delete entry.stuff;
    Common.setVat(player, brewery, entry, done);
  }
}

function settleQuestBrew(player, brewery, entry, brew, now) {
  if (Number.isFinite(entry.doneAt) && now >= entry.doneAt) {
    delete entry.doneAt;
    delete entry.halfAt;
    delete entry.brewMs;
    Common.setVat(player, brewery, entry, brew.vat + 3);
    Common.api.emitCustomEvent("brewing:brewed", { player, brewery: brewery.key, brew: brew.key });
    return;
  }
  if (entry.vat === brew.vat + 1 && Number.isFinite(entry.halfAt) && now >= entry.halfAt) {
    Common.setVat(player, brewery, entry, brew.vat + 2);
  }
}

/** The soonest moment one of the player's brews changes, or null. */
function nextDue(player) {
  let due = null;
  for (const brewery of Common.allBreweries()) {
    const entry = Common.breweryState(player, brewery);
    const contents = Common.vatContents(entry.vat);
    if (!contents?.brew || (contents.phase !== "brewing1" && contents.phase !== "brewing2")) continue;
    const at = contents.brew === Common.keldaBrew()
      ? (entry.vat === contents.brew.vat + 1 ? entry.halfAt : entry.doneAt)
      : entry.left > 0 ? entry.nextAt : null;
    if (Number.isFinite(at) && (due === null || at < due)) due = at;
  }
  return due;
}

function taskKey(player) {
  if (!tasks.has(player)) tasks.set(player, {});
  return tasks.get(player);
}

/** Wakes on the next change so the vat turns while the player is about (and a quest brew's line arrives). */
function schedule(player) {
  const { TaskManager, CountdownTask } = core();
  const key = taskKey(player);
  TaskManager.cancelTasks(key);
  const due = nextDue(player);
  if (due === null) return;
  const ticks = Math.max(1, Math.ceil((due - Date.now()) / TICK_MS));
  TaskManager.submit(new CountdownTask(key, ticks, () => {
    if (player.isRegistered?.() === false) return;
    settle(player);
    schedule(player);
  }));
}

function unschedule(player) {
  if (!tasks.has(player)) return;
  core().TaskManager.cancelTasks(tasks.get(player));
  tasks.delete(player);
}

/** Takes `count` of `itemId`, leaving `leftId` (an empty bucket or pot) in their place when given. */
function take(player, itemId, count, leftId = null) {
  inventory(player).deleteNumber(itemId, count);
  if (leftId !== null) inventory(player).adds(leftId, count);
}

function refuse(player, text) {
  Common.messageBox(player, text);
}

function sound(player, id, delay = 0) {
  player.getPacketSender().sendSound(id, 1, delay);
}

/** The water and the apple mush, from buckets. */
function pour(player) {
  Common.animate(player, POUR);
  sound(player, SOUND.fillVat);
}

/** The barley malt, the stuff, an ale's main ingredient, the Kelda hops and the yeast. */
function sprinkle(player) {
  Common.animate(player, SPRINKLE);
  player.performGraphic(core().Graphic.atHeight(Common.gameval("spotanim", SPRINKLE_SPOTANIM), SPRINKLE_HEIGHT));
  sound(player, SOUND.sprinkle);
}

function push(player) {
  Common.animate(player, VALVE);
  sound(player, SOUND.valveTurn, VALVE_SOUND_DELAY);
}

function fill(player, seq) {
  Common.animate(player, seq);
  sound(player, SOUND.fill);
}

/**
 * Runs `run` a tick from now unless the player logs out first; until then their uses and turns at a brewery do
 * nothing.
 */
function later(player, key, run) {
  const { TaskManager, CountdownTask } = core();
  pending.set(player, key);
  TaskManager.submit(new CountdownTask(key, COMMIT_TICKS, () => {
    pending.delete(player);
    if (player.isRegistered?.() === false) return;
    run();
  }));
}

/**
 * A use of `itemId` at the vat or barrel. `refusal(entry)` is checked on the click, where a refusal takes and plays
 * nothing; otherwise `play()` runs on the click and `commit(entry)` a tick later. Ours: a use whose vat, barrel or
 * item no longer passes then does nothing more, as the click took nothing.
 */
function act(player, brewery, itemId, { refusal, play, commit }) {
  const text = refusal(Common.breweryState(player, brewery));
  if (text) return refuse(player, text);
  play();
  later(player, {}, () => {
    settle(player);
    const entry = Common.breweryState(player, brewery);
    if (refusal(entry) || !inventory(player).contains(itemId)) return;
    commit(entry);
  });
}

function addWater(player, brewery) {
  const { ItemIdentifiers: I } = core();
  act(player, brewery, I.BUCKET_OF_WATER, {
    refusal: (entry) => {
      if (entry.vat !== VAT.EMPTY) return TEXT.wrongTime("water");
      if (inventory(player).getAmount(I.BUCKET_OF_WATER) < 2) return TEXT.needs(2, "buckets of water");
      return null;
    },
    play: () => pour(player),
    commit: (entry) => {
      take(player, I.BUCKET_OF_WATER, 2, I.BUCKET);
      Common.setVat(player, brewery, entry, VAT.WATER);
      Common.itemBox(player, I.BUCKET_OF_WATER, TEXT.water);
    },
  });
}

function addMalt(player, brewery) {
  const { ItemIdentifiers: I } = core();
  act(player, brewery, I.BARLEY_MALT, {
    refusal: (entry) => {
      if (entry.vat !== VAT.WATER) return TEXT.wrongTime("barley malt");
      if (inventory(player).getAmount(I.BARLEY_MALT) < 2) return TEXT.needs(2, "barley malts");
      return null;
    },
    play: () => sprinkle(player),
    commit: (entry) => {
      take(player, I.BARLEY_MALT, 2);
      Common.setVat(player, brewery, entry, VAT.MALT);
      Common.itemBox(player, I.BARLEY_MALT, TEXT.malt);
    },
  });
}

/** Wiki (Brewing, The stuff): only once, right after the malt, never in cider. The vat keeps its look. */
function addStuff(player, brewery) {
  const { ItemIdentifiers: I } = core();
  act(player, brewery, I.THE_STUFF, {
    refusal: (entry) => (entry.vat !== VAT.MALT || entry.stuff === true ? TEXT.wrongTime("The Stuff") : null),
    play: () => sprinkle(player),
    commit: (entry) => {
      take(player, I.THE_STUFF, 1);
      entry.stuff = true;
      Common.save(player, brewery, entry);
      Common.itemBox(player, I.THE_STUFF, TEXT.stuff);
    },
  });
}

/** The main ingredient of an ale (after the malt) or the apple mush of a cider (into the empty vat). */
function addIngredient(player, brewery, brew) {
  const { ItemDefinition, ItemIdentifiers: I } = core();
  const itemName = ItemDefinition.forId(brew.ingredientId)?.getName?.() ?? "";
  act(player, brewery, brew.ingredientId, {
    refusal: (entry) => {
      if (entry.vat !== (brew.cider ? VAT.EMPTY : VAT.MALT)) return TEXT.wrongTime(itemName);
      if (Common.cookingLevel(player) < brew.level) return TEXT.level(brew.level, brew.name);
      if (inventory(player).getAmount(brew.ingredientId) < brew.amount) {
        return TEXT.needs(brew.amount, brew.amount === 1 ? itemName.toLowerCase() : pluralName(brew, itemName));
      }
      return null;
    },
    play: () => (brew.cider ? pour(player) : sprinkle(player)),
    commit: (entry) => {
      take(player, brew.ingredientId, brew.amount, brew.cider ? I.BUCKET : null);
      Common.setVat(player, brewery, entry, brew.vat);
      Common.itemBox(player, brew.ingredientId, TEXT.ingredient(itemName));
    },
  });
}

/** "hammerstone hops", "harralanders", "buckets of apple mush" for the refusal; Ours, as the refusal is. */
function pluralName(brew, itemName) {
  const name = itemName.toLowerCase();
  if (brew.cider) return "buckets of apple mush";
  return /s$/.test(name) || /dust$/.test(name) ? name : `${name}s`;
}

function askQuest(player, brewery, brew) {
  const request = { player, brewery: brewery.key, brew: brew.key, allow: false, refusal: null, durationMs: null, secondStageMs: null };
  Common.api.emitCustomEvent("brewing:quest-brew", request);
  return request;
}

/** A quest's brew (Kelda stout): the quest allows it, and its vat values are the Keldagrim vat's own. */
function addQuestIngredient(player, brewery, brew, event) {
  const { ItemDefinition } = core();
  const request = askQuest(player, brewery, brew);
  if (request.refusal) return refuse(player, request.refusal);
  if (!request.allow || brewery.key !== brew.brewery) {
    event.handled = false;
    return;
  }
  const itemName = ItemDefinition.forId(brew.ingredientId)?.getName?.() ?? "";
  act(player, brewery, brew.ingredientId, {
    refusal: (entry) => {
      if (entry.vat !== VAT.MALT) return TEXT.wrongTime(itemName);
      if (Common.cookingLevel(player) < brew.level) return TEXT.level(brew.level, brew.name);
      return null;
    },
    play: () => sprinkle(player),
    commit: (entry) => {
      take(player, brew.ingredientId, brew.amount);
      // Only for a yeast the quest no longer answers.
      entry.brewMs = Number(request.durationMs) > 0 ? request.durationMs : null;
      Common.setVat(player, brewery, entry, brew.vat);
      Common.itemBox(player, brew.ingredientId, TEXT.ingredient(itemName));
    },
  });
}

function addYeast(player, brewery) {
  const { ItemIdentifiers: I } = core();
  act(player, brewery, I.ALE_YEAST, {
    refusal: (entry) => (Common.vatContents(entry.vat)?.phase !== "ingredient" ? TEXT.wrongTime("ale yeast") : null),
    play: () => sprinkle(player),
    commit: (entry) => {
      const contents = Common.vatContents(entry.vat);
      take(player, I.ALE_YEAST, 1, I.POT);
      const now = Date.now();
      if (contents.brew === Common.keldaBrew()) {
        const { durationMs, secondStageMs } = askQuest(player, brewery, contents.brew);
        const duration = [durationMs, entry.brewMs].find((ms) => Number(ms) > 0) ?? 0;
        entry.halfAt = now + (secondStageMs > 0 && secondStageMs < duration ? secondStageMs : Math.floor(duration / 2));
        entry.doneAt = now + duration;
      } else {
        const clock = growthClock(player, now);
        const extra = entry.stuff === true ? Math.floor(Math.random() * (STUFF_MAX_EXTRA_TICKS + 1)) : 0;
        entry.left = FERMENT_TICKS + extra;
        entry.nextAt = clock.nextAt;
        entry.period = clock.period;
      }
      Common.setVat(player, brewery, entry, contents.brew.vat + 1);
      Common.itemBox(player, I.ALE_YEAST, TEXT.yeast);
      schedule(player);
    },
  });
}

function itemOnVat(event) {
  const brewery = Common.breweryByVat(event.objectId);
  if (!brewery || event.handled) return;
  const { player, itemId } = event;
  const { ItemIdentifiers: I } = core();
  const brew = Common.brewByIngredient(itemId);
  const kelda = Common.keldaBrew();
  const known = brew || itemId === kelda.ingredientId
    || [I.BUCKET_OF_WATER, I.BARLEY_MALT, I.THE_STUFF, I.ALE_YEAST].includes(itemId);
  if (!known) return;
  event.handled = true;
  if (Common.locked(player, brewery) || pending.has(player)) return;
  settle(player);
  if (itemId === I.BUCKET_OF_WATER) return addWater(player, brewery);
  if (itemId === I.BARLEY_MALT) return addMalt(player, brewery);
  if (itemId === I.THE_STUFF) return addStuff(player, brewery);
  if (itemId === I.ALE_YEAST) return addYeast(player, brewery);
  if (itemId === kelda.ingredientId) return addQuestIngredient(player, brewery, kelda, event);
  return addIngredient(player, brewery, brew);
}

function clearBrew(entry) {
  for (const key of ["stuff", "left", "nextAt", "period", "brewMs", "halfAt", "doneAt"]) delete entry[key];
}

/** The valve's refusal for the vat and barrel as they are, or null when it turns. */
function valveRefusal(entry) {
  if (entry.vat === VAT.EMPTY) return TEXT.emptyVat;
  const contents = Common.vatContents(entry.vat);
  // Video (Forgettable Tale, 2025): Kelda stout turned early is refused and keeps fermenting.
  if (contents?.brew === Common.keldaBrew() && contents.phase !== "normal") return TEXT.notFermented;
  // The tutors: "Mind it's an empty barrel, though." The refusal's words are ours.
  if (entry.barrel !== BARREL.EMPTY) return TEXT.barrelFull;
  return null;
}

/**
 * The valve's outcome, a tick after the click (RSProx 378 for the empty vat, Bandit-HaxUnit's local recording
 * 20261104T143745-d73fc6a for a Kelda stout; Ours for the rest).
 */
function valveResult(player, brewery, pushed) {
  settle(player);
  const entry = Common.breweryState(player, brewery);
  const refusal = valveRefusal(entry);
  if (refusal) return refuse(player, refusal);
  // Refused at the click and turned now (a Kelda stout done in between): the push plays with the turn.
  if (!pushed) push(player);
  const contents = Common.vatContents(entry.vat);
  const kelda = Common.keldaBrew();
  clearBrew(entry);
  Common.setVat(player, brewery, entry, VAT.EMPTY);
  if (contents?.bad) {
    Common.setBarrel(player, brewery, entry, contents.cider ? BARREL.BAD_CIDER : BARREL.BAD_ALE);
    return refuse(player, TEXT.filled(contents.cider ? "bad cider" : "bad ale"));
  }
  if (contents?.brew === kelda) {
    Common.setBarrel(player, brewery, entry, kelda.barrel);
    player.getSkillManager().addExperiences(core().Skill.COOKING, kelda.xp);
    Common.messageBox(player, TEXT.releasedOne(kelda.name));
    Common.api.emitCustomEvent("brewing:valve", { player, brewery: brewery.key, brew: kelda.key });
    return;
  }
  if (contents?.brew && (contents.phase === "normal" || contents.phase === "mature")) {
    const mature = contents.phase === "mature";
    Common.setBarrel(player, brewery, entry, Common.barrelValue(contents.brew, mature, PINTS));
    player.getSkillManager().addExperiences(core().Skill.COOKING, contents.brew.xp);
    Common.messageBox(player, TEXT.filled(brewName(contents.brew, mature)));
    Common.api.emitCustomEvent("brewing:valve", { player, brewery: brewery.key, brew: contents.brew.key });
    return;
  }
  // Wiki: turned before it is done, the vat is emptied and the brew lost, into the barrel as unfermented liquid.
  Common.setBarrel(player, brewery, entry, BARREL.UNFINISHED);
  refuse(player, TEXT.unfinished);
}

/** The Turn option of a brewery's valve; false leaves another plugin's Valve to it. */
function turnValve(event) {
  const brewery = Common.breweryByValve(event.objectId);
  if (!brewery) return false;
  const { player } = event;
  if (Common.locked(player, brewery) || pending.has(player)) return;
  // The push starts on the click, the vat empties a tick later (SQ_Zqm3NQLo 19:21.2-19:22.6); a refusal plays none.
  settle(player);
  const pushed = !valveRefusal(Common.breweryState(player, brewery));
  if (pushed) push(player);
  const key = { pushed };
  later(player, key, () => {
    valveResult(player, brewery, key.pushed);
    schedule(player);
  });
}

function optionOf(event) {
  const actions = event.definition?.getActions?.() ?? [];
  return actions[(event.clickType ?? 1) - 1] ?? null;
}

/** Check (Level on the Kelda stout barrel) and Drain. */
function barrelOption(event) {
  const brewery = Common.breweryByBarrel(event.objectId);
  if (!brewery) return;
  const { player } = event;
  const option = optionOf(event);
  if (option !== "Check" && option !== "Level" && option !== "Drain") return;
  event.handled = true;
  if (Common.locked(player, brewery)) return;
  const entry = Common.breweryState(player, brewery);
  const contents = Common.barrelContents(entry.barrel);
  if (!contents) return;
  if (contents.drain) {
    if (option !== "Drain") return;
    Common.setBarrel(player, brewery, entry, BARREL.EMPTY);
    refuse(player, TEXT.drained);
    return;
  }
  if (option === "Drain") return;
  Common.messageBox(player, TEXT.pints(contents.pints, brewName(contents.brew, contents.mature)));
}

/** A glass's or keg's refusal for the barrel as it is, or null when it fills. */
function barrelRefusal(entry, keg) {
  const contents = Common.barrelContents(entry.barrel);
  if (!contents) return TEXT.emptyBarrel;
  if (contents.drain) return TEXT.drainOnly;
  if (keg && contents.brew === Common.keldaBrew()) return TEXT.glassOnly(contents.brew.name);
  return null;
}

function fillGlass(player, brewery) {
  const { ItemIdentifiers: I } = core();
  act(player, brewery, I.BEER_GLASS, {
    refusal: (entry) => barrelRefusal(entry, false),
    play: () => fill(player, FILL_GLASS),
    commit: (entry) => {
      const { brew, mature, pints } = Common.barrelContents(entry.barrel);
      const product = brew === Common.keldaBrew() ? brew.glassId : mature ? brew.matureGlassId : brew.glassId;
      const left = pints - 1;
      take(player, I.BEER_GLASS, 1, product);
      Common.setBarrel(player, brewery, entry, left > 0 ? Common.barrelValue(brew, mature, left) : BARREL.EMPTY);
      Common.itemBox(player, product, TEXT.glass(brewName(brew, mature), left));
      Common.api.emitCustomEvent("brewing:poured", { player, brewery: brewery.key, brew: brew.key, itemId: product });
    },
  });
}

/** Wiki (Calquat keg): a keg holds four pints. Ours: it takes up to four of what is left. */
function fillKeg(player, brewery) {
  const { ItemIdentifiers: I } = core();
  act(player, brewery, I.CALQUAT_KEG, {
    refusal: (entry) => barrelRefusal(entry, true),
    play: () => fill(player, FILL_KEG),
    commit: (entry) => {
      const { brew, mature, pints: held } = Common.barrelContents(entry.barrel);
      const pints = Math.min(4, held);
      const keg = (mature ? brew.matureKegIds : brew.kegIds)[pints - 1];
      const left = held - pints;
      take(player, I.CALQUAT_KEG, 1, keg);
      Common.setBarrel(player, brewery, entry, left > 0 ? Common.barrelValue(brew, mature, left) : BARREL.EMPTY);
      Common.itemBox(player, keg, TEXT.keg(brewName(brew, mature), left));
    },
  });
}

function itemOnBarrel(event) {
  const brewery = Common.breweryByBarrel(event.objectId);
  if (!brewery || event.handled) return;
  const { player, itemId } = event;
  const { ItemIdentifiers: I } = core();
  if (itemId !== I.BEER_GLASS && itemId !== I.CALQUAT_KEG) return;
  event.handled = true;
  if (Common.locked(player, brewery) || pending.has(player)) return;
  if (itemId === I.BEER_GLASS) return fillGlass(player, brewery);
  return fillKeg(player, brewery);
}

function itemOnObject(event) {
  itemOnVat(event);
  itemOnBarrel(event);
}

function login({ player }) {
  settle(player);
  Common.sync(player);
  schedule(player);
}

function bootstrap({ player }) {
  Common.sync(player);
}

function logout({ player }) {
  unschedule(player);
  if (pending.has(player)) core().TaskManager.cancelTasks(pending.get(player));
  pending.delete(player);
}

/** agent:advance-time: each brew's next growth tick and a quest brew's timer come `ms` sooner. */
function advanceTime(event) {
  const { player, ms } = event;
  if (!player || !Number.isFinite(ms) || ms <= 0) return;
  let moved = false;
  for (const brewery of Common.allBreweries()) {
    const entry = Common.breweryState(player, brewery);
    const timers = ["nextAt", "halfAt", "doneAt"].filter((key) => Number.isFinite(entry[key]));
    for (const key of timers) entry[key] -= ms;
    if (!timers.length) continue;
    Common.save(player, brewery, entry);
    moved = true;
  }
  if (!moved) return;
  settle(player);
  schedule(player);
  event.handledBy?.push?.("Brewing");
}

function vatState(request) {
  const brewery = Common.breweryByKey(request?.brewery);
  if (!request?.player || !brewery) return;
  settle(request.player);
  const entry = Common.breweryState(request.player, brewery);
  request.vat = entry.vat | 0;
  request.barrel = entry.barrel | 0;
}

function migrate(request) {
  const brewery = Common.breweryByKey(request?.brewery);
  const { player } = request ?? {};
  if (!player || !brewery || request.handled) return;
  const entry = Common.breweryState(player, brewery);
  if (entry.vat || entry.barrel) return;
  const vat = request.vat | 0;
  const contents = Common.vatContents(vat);
  if (contents?.brew === Common.keldaBrew() && contents.phase !== "ingredient" && contents.phase !== "normal") {
    const startedAt = Number.isFinite(request.startedAt) && request.startedAt > 0 ? request.startedAt : Date.now();
    const duration = Number(request.durationMs) > 0 ? request.durationMs : 0;
    entry.halfAt = startedAt + Math.floor(duration / 2);
    entry.doneAt = startedAt + duration;
  } else if (contents?.brew === Common.keldaBrew() && contents.phase === "ingredient") {
    entry.brewMs = Number(request.durationMs) > 0 ? request.durationMs : null;
  }
  entry.vat = vat;
  entry.barrel = request.barrel | 0;
  Common.save(player, brewery, entry);
  settle(player);
  Common.sync(player);
  schedule(player);
  request.handled = true;
}

module.exports = function attachVats(api) {
  Common.bind(api);
  api.persistAttribute(Common.STATE_ATTRIBUTE, null);
  api.onItemOnObject(itemOnObject, { noted: false });
  api.onObjectInteraction(barrelOption);
  api.onObjectInteraction("Valve", { Turn: turnValve });
  api.onPlayerLogin(login);
  api.onPlayerLogout(logout);
  api.onCustomEvent("player:bootstrap-complete", bootstrap);
  api.onCustomEvent("agent:advance-time", advanceTime);
  api.onCustomEvent("brewing:vat-state", vatState);
  api.onCustomEvent("brewing:migrate", migrate);
};

module.exports._test = { TEXT, settle, schedule, nextDue, outcome, GROWTH_MINUTES };
