"use strict";

// The Nightmare Zone, played as a player plays it: it pays Dominic's coffer, has him make the dream it wants, drinks the vial and beats what
// comes at it for points, taking the power-ups that appear. With its supplies gone it wakes itself by the dream's own vial, or by falling,
// which costs nothing. The place, the prices and the screens are `sdk.data`'s (bossFight("Nightmare Zone")).

const Supplies = require("../boss-fighter/Supplies.BotScripts");
const { SCENE, apart, ask, nearest, talk } = require("./Rounds.BotScripts");

const ACTIVITY = "Nightmare Zone";
const DREAMS = { rumble: "Rumble", endurance: "Endurance" };
const LEVELS = { normal: "Normal", hard: "Hard" };
const TRAVEL_TICKS = 3000;
const TALK_TICKS = 30;
const VIAL_TICKS = 15;
/** The dream is over so many ticks after its screen went. */
const WAKE_TICKS = 3;
const PROTECTION = { melee: "Protect from Melee", ranged: "Protect from Missiles", magic: "Protect from Magic" };
const MIGHT = ["Piety", "Chivalry", "Ultimate Strength"];
const EAT_AT = 0.7;
/** With no food left it wakes itself below this. */
const WAKE_AT = 0.3;
/** Absorption is topped up under this. */
const ABSORB_UNDER = 200;
const CLICK_AGAIN = 6;
/** A power-up this near is worth the walk. */
const POWER_REACH = 14;
/** Between two bosses it waits this near the middle, from where it sees the next wherever that appears. */
const MIDDLE_REACH = 3;
/** Kills everything about, but for no points. */
const WASTEFUL = "nuke";

const varbit = ({ sdk }, name) => sdk.client.read.getVarbit(sdk.data.cache.varbit(name));
const dreaming = ({ sdk, state }) => sdk.client.read.isInterfaceOpen(state.dreamScreen);
const points = ({ sdk, state }) => sdk.client.read.getVarp(sdk.data.cache.varp(state.facts.pointsVarp));
const health = ({ sdk }) => { const { hitpoints, maxHitpoints } = sdk.client.read.getPlayer(); return hitpoints / maxHitpoints; };

/** A click that is new, or has come to nothing for a while. */
function due({ sdk, state }, key) {
  const tick = sdk.client.read.tick();
  if (state.click === key && tick - state.clickedAt < CLICK_AGAIN) return false;
  Object.assign(state, { click: key, clickedAt: tick });
  return true;
}

const foesOf = ({ sdk }) => sdk.client.read.getNearbyNpcs({ radius: SCENE }).filter((npc) => npc.hitpoints > 0 && npc.options.includes("Attack"));

/** What a boss is known for, by its wiki page: the harm it can do a tick, how long it lasts and what it attacks with. */
function known({ sdk, state }, { id }) {
  return (state.known[id] ??= (() => {
    const page = sdk.data.db.monsters({ npc: id })[0] ?? {};
    const styles = new Set((page.attackTypes ?? []).map((type) => (type === "magic" || type === "ranged" ? type : "melee")));
    return { harm: (page.maxHit ?? 1) / (page.attackSpeed || 4), hitpoints: page.hitpoints || 1, styles: styles.size ? [...styles] : ["melee"] };
  })());
}

/** The style most of the harm about comes in. */
function worstStyle(ctx, foes) {
  const harm = { melee: 0, ranged: 0, magic: 0 };
  for (const foe of foes) {
    const { harm: whole, styles } = known(ctx, foe);
    for (const style of styles) harm[style] += whole / styles.length;
  }
  return Object.keys(harm).sort((a, b) => harm[b] - harm[a])[0];
}

/** Its prayers on while there is something to fight: against the worst of what is about, and for its own blows. Between two bosses they would only drain. */
function pray(ctx) {
  const { sdk } = ctx;
  const { read, write, queries } = sdk.client;
  const foes = foesOf(ctx);
  if (!foes.length) return read.getActivePrayers().forEach((prayer) => write.togglePrayer(prayer));
  if (read.getPlayer().prayerPoints <= 0) return;
  const might = MIGHT.find((name) => queries.canPray(read.self(), sdk.data.server.prayers[name.toUpperCase().replace(/ /g, "_")]));
  for (const prayer of [PROTECTION[worstStyle(ctx, foes)], might]) if (prayer && !read.isPrayerActive(prayer)) write.togglePrayer(prayer);
}

/** One of what it carries that it needs now; true when it clicked. */
function keepUp(ctx) {
  const { sdk, state } = ctx;
  if (health(ctx) < EAT_AT && Supplies.eat(sdk)) return true;
  if (varbit(ctx, state.facts.absorption.varbit) < ABSORB_UNDER) {
    const dose = sdk.client.read.getInventory({ notes: false }).find(({ name }) => name.startsWith("Absorption"));
    if (dose) return sdk.client.write.useItem(dose.slot, "Drink"), true;
  }
  return Supplies.curePoison(sdk) || Supplies.antifire(sdk, state.potions, sdk.client.read.tick()) || Supplies.restorePrayer(sdk) || Supplies.boost(sdk, "melee") || Supplies.dropVial(sdk);
}

/** Awake again by the dream's vial, with what it has gathered. */
function wakeUp(ctx) {
  const { sdk, state } = ctx;
  const vial = sdk.client.read.findNearbyLoc(state.facts.vial.object, { radius: SCENE, option: state.facts.vial.option });
  if (vial && due(ctx, "wake")) sdk.client.write.interactLoc(vial.x, vial.y, vial.id, state.facts.vial.option);
}

function fight(ctx) {
  const { sdk, state } = ctx;
  const { read, write } = sdk.client;
  const me = read.getPlayer();
  const powers = Object.entries(state.facts.powerUps).filter(([kind]) => kind !== WASTEFUL).map(([, name]) => name);
  const power = nearest(me, read.getNearbyLocs({ radius: POWER_REACH }).filter(({ options }) => options.includes("Activate")).filter(({ name }) => powers.some((one) => name.includes(one))));
  if (power) {
    if (due(ctx, `power ${power.x} ${power.y}`)) write.interactLoc(power.x, power.y, power.id, "Activate");
    return;
  }
  const foes = foesOf(ctx);
  // The one it is on till it falls, then whoever does the most harm for the time it takes to beat: each kill brings the next boss.
  const worth = (npc) => { const { harm, hitpoints } = known(ctx, npc); return harm / hitpoints; };
  const foe = foes.find(({ index }) => index === state.foe) ?? foes.sort((a, b) => worth(b) - worth(a))[0];
  if (!foe) {
    const [x, y, z] = state.facts.dream.middle;
    const middle = read.getInstanceTile(x, y, z);
    if (middle && apart(me, middle) > MIDDLE_REACH && due(ctx, "middle")) write.walk(middle.x, middle.y);
    return;
  }
  state.foe = foe.index;
  if (me.targetIndex !== foe.index || apart(me, foe) > foe.size + 1) if (due(ctx, `attack ${foe.index}`)) write.interactNpc(foe.index, "Attack");
}

/** The dream's fee in Dominic's coffer, from the coins it carries. */
async function pay({ sdk, state, params }, fee) {
  const { read, write, actions } = sdk.client;
  const { coffer } = state.facts;
  const inside = () => varbit({ sdk }, coffer.varbit) * coffer.unit;
  if (inside() >= fee) return;
  const loc = read.findNearbyLoc(coffer.object, { radius: SCENE });
  if (!loc) throw new Error("Dominic's coffer is not in sight");
  write.interactLoc(loc.x, loc.y, loc.id, coffer.option);
  await actions.waitForCondition(() => read.getDialog(), TALK_TICKS).catch(() => null);
  await talk(sdk, [coffer.deposit], () => read.getPrompt()?.kind === "amount", TALK_TICKS);
  write.countDialog(fee * (params.again ? 5 : 1));
  await actions.waitForTicks(2);
  await actions.dismissBlockingUI();
  if (inside() < fee) throw new Error(`Dominic's dream costs ${fee} coins`);
}

const nightmareZone = {
  id: "nightmare_zone",
  name: "Nightmare Zone",
  description:
    "Dreams at the Nightmare Zone: pays Dominic's coffer, orders a Rumble or an Endurance, fights the bosses with melee for points and takes the " +
    "power-ups. It wakes when its supplies are gone; with `again` it stocks up at the bank and dreams again.",
  activity: "nightmare-zone",
  params: {
    dream: { type: "choice", label: "Dream", choices: Object.keys(DREAMS), default: "rumble" },
    level: { type: "choice", label: "Difficulty", choices: Object.keys(LEVELS), default: "normal" },
    again: { type: "boolean", label: "Dream again after waking", default: false },
  },
  onStart({ sdk, state }) {
    const facts = sdk.data.server.bossFight(ACTIVITY);
    Object.assign(state, { facts, dreamScreen: sdk.data.cache.interface(facts.dream.screen), pack: Supplies.packed(sdk).filter(({ name }) => name !== "Coins"), known: {}, potions: {}, dreams: 0, inside: false, before: 0, click: null, clickedAt: 0, foe: null });
  },
  tasks: [
    {
      name: "dream",
      when: dreaming,
      async run(ctx) {
        const { sdk, state } = ctx;
        if (!state.inside) Object.assign(state, { inside: true, potions: {}, foe: null, click: null });
        pray(ctx);
        if (!keepUp(ctx)) {
          if (health(ctx) < WAKE_AT && Supplies.foodCount(sdk) === 0) wakeUp(ctx);
          else fight(ctx);
        }
        await sdk.client.actions.waitForTicks(1);
      },
    },
    {
      name: "wake",
      when: ({ state }) => state.inside,
      async run(ctx) {
        const { sdk, state, params, log } = ctx;
        await sdk.client.actions.waitForTicks(WAKE_TICKS);
        await sdk.client.actions.deactivateAllPrayers();
        Object.assign(state, { inside: false, dreams: state.dreams + 1 });
        log(`Dream ${state.dreams}: ${points(ctx) - state.before} points; ${points(ctx)} in all`);
        if (!params.again) return "stop";
        const { bank } = state.facts;
        const walked = await sdk.client.actions.walkTo(bank.x, bank.y, 3, { z: bank.z, timeoutTicks: TRAVEL_TICKS });
        if (!walked.success) throw new Error(`Could not reach the bank: ${walked.message}`);
        const short = await Supplies.restock(sdk, state.pack);
        if (short.length) throw new Error(`The bank has no more ${short.join(", ")}`);
        return undefined;
      },
    },
    {
      name: "order a dream",
      async run(ctx) {
        const { sdk, state, params, log } = ctx;
        const { read, write, actions } = sdk.client;
        const { lobby, prices, prepared, vial } = state.facts;
        // Back from a death, which begins the script again: there is no fighting on without food.
        if (Supplies.foodCount(sdk) === 0) {
          log("Nothing to eat for a dream");
          return "stop";
        }
        const [x, y, z] = lobby.stand;
        const walked = await actions.walkTo(x, y, 2, { z, teleports: true, charters: true, timeoutTicks: TRAVEL_TICKS });
        if (!walked.success) throw new Error(`Could not reach the Nightmare Zone: ${walked.message}`);
        await pay(ctx, prices[params.dream][params.level]);
        if (!varbit(ctx, prepared)) {
          await ask(sdk, { npc: lobby.host, option: lobby.order });
          await talk(sdk, [DREAMS[params.dream], LEVELS[params.level], "Yes"], () => varbit(ctx, prepared) > 0, TALK_TICKS);
          await actions.dismissBlockingUI();
        }
        state.before = points(ctx);
        const loc = read.findNearbyLoc(vial.object, { radius: SCENE, option: vial.option });
        if (!loc) throw new Error("The vial is not in sight");
        write.interactLoc(loc.x, loc.y, loc.id, vial.option);
        await talk(sdk, [vial.begin], () => dreaming(ctx), VIAL_TICKS);
        await actions.waitForCondition(() => dreaming(ctx), VIAL_TICKS).catch(() => null);
        return undefined;
      },
    },
  ],
};

module.exports = { nightmareZone };
