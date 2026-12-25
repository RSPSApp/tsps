// Run after `yarn build`: node --test tests/one-small-favour-rsprox-parity.test.cjs
// One Small Favour as five public recordings play it (e7f12737, fc1f7ab9, a21ec6db, 7f3bb30e, c5626bac; their ticks are in
// docs/quests/one-small-favour/README.md): which continue hands an item over, the Apothecary's and Sanfew's menus, the
// lights, the vane and the scroll. Talks and clicks are packets on the quest capture harness.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const { h, HERE, I, N, TALKS, partners, setup, begin, answer, playTo, shove, OVER, items } = require("./one-small-favour-harness.cjs");

const MULTI = "one-small-favour:multi";
const VANE = 5811, VANE_AT = [2702, 3476], ON_ROOF = [2702, 3475, 3];
const ANVIL = 2097, ANVIL_AT = [2712, 3495], AT_ANVIL = [2712, 3494, 0];
const LIGHT = [2545, 2969], AT_LIGHT = [2545, 2968, 0], SAPPHIRE_LIGHT = 5823;
const HAMMER = 2347, [IRON_BAR, BRONZE_BAR] = [2351, 2349];
const [BROKEN_DIRECTIONALS, DIRECTIONALS, BROKEN_ORNAMENT, ORNAMENT, BROKEN_PILLAR, PILLAR] = [4429, 4430, 4431, 4432, 4433, 4434];
const SAPPHIRE = 1607;
const BOX_LOG = 115; // a box's own line in the chat log (mesbox)

before(async () => {
  await setup();
  for (const [x, y] of [[2702, 3476], LIGHT]) h.core.RegionManager.loadMapFiles(x, y);
});
after(() => h.teardown());

const count = (f, id) => f.player.getInventory().getAmount(id);
const multi = (f) => Number(f.player.getAttribute(MULTI)) || 0;
const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
const player = (t, options) => {
  const f = h.actor(t, { ...options, attributes: { "one-small-favour:save-version": 3, ...options.attributes } });
  for (const skill of ["SMITHING", "AGILITY", "CRAFTING"]) f.player.getSkillManager().setMaxLevels(h.core.Skill[skill], 60).setCurrentLevel(h.core.Skill[skill], 60, false);
  h.tick(f);
  return f;
};
const escape = async (f) => { await f.connection.dispatch([{ type: "interface_close" }]); h.ticks(f, 4); };

/** Every line `talk` can send, as it is sent, by every way through its menus. */
async function everyLine(talk) {
  const sent = new Set(), api = h.PM.createApi("FavourLinesSent"), paths = [[]], seen = new Set();
  let who = null;
  api.onCustomEvent("npc-dialogue:line", ({ player: of, text }) => { if (of === who?.player) sent.add(String(text)); });
  while (paths.length) {
    const picks = paths.shift(), queue = [...picks], f = await begin({ ...talk, watch: (g) => { who = g; } });
    for (let i = 0, idle = 0; i < 90 && idle < 8; i++) {
      const line = h.shown(f);
      if (!line) { idle++; h.tick(f); continue; }
      idle = 0;
      if (line.who === "menu" && !queue.length) {
        if (!seen.has(line.text) && picks.length < 6) for (const option of line.text.split("|")) paths.push([...picks, option]);
        seen.add(line.text);
        break;
      }
      await answer(f, line.who === "menu" ? queue.shift() : undefined);
    }
    f.leave();
  }
  return sent;
}

/** The first menu of `f`'s talk. */
async function menuOf(f) {
  for (let i = 0; i < 8 && h.shown(f)?.who !== "menu"; i++) await answer(f);
  return h.shown(f)?.text.split("|") ?? [];
}

// ------------------------------------------------------------------ hand-outs come with the continue

/** The box, what goes with its continue (item, how many before, how many after), and the stage before and after. */
const HANDED = [
  ["the forester, first", ["I need to talk to you about red mahogany.", "Okay, I'll take your axe to get it sharpened."], "The Jungle Forester hands you the blunt axe.", [5, 10], [[I.BLUNT_AXE, 0, 1]]],
  ["the Apothecary, first", ["Talk about One Small Favour."], "The Apothecary shows you the herbal tincture.", [60, 62], [[I.TINCTURE, 0, 1]]],
  ["Phantuwti, the vane fixed", ["I've fixed the weather vane!"], "Phantuwti starts compiling a weather report for you.", [185, 190], [[I.REPORT, 0, 1]]],
  ["Arhein, the report", ["What did you want me to do again?"], "You show the weather report to Arhein.", [190, 195], [[I.REPORT, 1, 0]]],
  ["Seth, five cages", [], "You show Seth the chicken cages.", [250, 255], [[I.CHICKEN_CAGE, 5, 0]]],
  ["Brian, the good news", ["I've returned with good news."], "Brian hands you the sharpened axe.", [265, 270], [[I.SHARP_AXE, 0, 1]]],
  ["the forester, the axe sharp", ["Good news, I have your sharpened axe!"], "The jungle forester shows you the red mahogany log.", [270, 275], [[I.SHARP_AXE, 1, 0], [I.LOG, 0, 1]]],
];
for (const [talk, picks, box, [from, to], changes] of HANDED) test(`"${box}" hands over with its continue, not before`, async () => {
  const f = await playTo(TALKS[talk], picks, box);
  assert.deepEqual([h.stage(f), changes.map(([id]) => count(f, id))], [from, changes.map(([, was]) => was)], "as the box shows");
  await answer(f);
  assert.deepEqual([h.stage(f), changes.map(([id]) => count(f, id))], [to, changes.map(([, , is]) => is)], "with the continue");
  f.leave();
  // Closed there instead, it leaves the quest and the pack as they were, and the talk can be had again.
  const g = await playTo(TALKS[talk], picks, box);
  await escape(g);
  assert.deepEqual([h.stage(g), changes.map(([id]) => count(g, id))], [from, changes.map(([, was]) => was)], "after Escape");
  await h.talk(g, partners.get(TALKS[talk].npc));
  assert.ok(h.shown(g));
  g.leave();
});

/** What a talk takes was there when it began: taken away at the box or line that uses it, nothing is given or moved. */
const TAKES = [
  ["Horvik, first", ["Hi, I need to talk to you about chicken cages!"], "Oh, no, not another favour!", "Ok, I guess one good turn deserves another.", I.STEEL_BAR],
  ["Brian, first", ["Do you sharpen axes?", "Look, can you sharpen this cursed axe or what?", "Ok, ok, I'll do it! I'll go and see Aggie."], "Ok, ok, I'll do it!", null, I.BLUNT_AXE],
  ["Bleemadge, the tea", ["I have a special tea here for you from Sanfew!"], "You hand over the cup", null, I.TEA],
  ["Rantz, the lights on", ["Ok, I've helped that Gnome, he shouldn't bother you anymore."], "Yous creature dun a gud fing", null, I.STODGY],
  ["Tindel, the mattress filled", ["I have the mattress."], "Great! Let's have a look then.", null, I.COMFY],
  ["Cromperty, the oxide", ["I have that iron oxide you asked for!"], "After some time, he comes back", null, I.OXIDE],
  ["Arhein, the report", ["What did you want me to do again?"], "You show the weather report", null, I.REPORT],
  ["the Apothecary, the airtight pot", ["Talk about One Small Favour."], "That's great! Many thanks friend", null, I.AIRTIGHT_POT],
  ["Horvik, the medicine", ["I have the tincture and the breathing salts."], "Great! Let's have a look at them then!", null, I.SALTS],
  ["Horvik, five pigeon cages", ["I have the five pigeon cages you asked for!"], "Horvik works for sometime", null, I.PIGEON_CAGE],
  ["Seth, five cages", [], "You show Seth the chicken cages", null, I.CHICKEN_CAGE],
  ["the forester, the axe sharp", ["Good news, I have your sharpened axe!"], "The jungle forester shows you", null, I.SHARP_AXE],
  ["Yanni, the finish", ["Here's the red mahogany you asked for."], "Yanni offers you two unusual", null, I.LOG],
];
for (const [talk, picks, text, option, id] of TAKES) test(`with item ${id} gone by "${text}", ${talk.split(",")[0]} gives nothing for it`, async () => {
  const f = await playTo(TALKS[talk], picks, text);
  f.player.getInventory().deleteNumber(id, count(f, id));
  const was = [h.stage(f), items(f)];
  const said = f.said.length;
  await answer(f, option);
  const box = /^(You hand|After some|You show|The jungle forester shows|Horvik works|Yanni offers)/.test(text);
  if (!box) for (let i = 0; i < 6 && h.shown(f); i++) await answer(f); // an NPC's or the player's words up to the box that would take it
  assert.deepEqual([h.shown(f), f.player.getPacketSender().getChatboxGroupId()], [null, -1], "the talk is over");
  h.ticks(f, 4);
  if (box) assert.deepEqual(f.said.slice(said).map(({ text: line }) => line), [], "and nothing more is said");
  assert.deepEqual([h.stage(f), items(f)], was);
  f.leave();
});

// ------------------------------------------------------------------ a lost item is one the player has nowhere

const LOST = [
  ["the forester, the axe lost", I.BLUNT_AXE, "I've lost your unsharpened axe, I need a new one."],
  ["the forester, the log lost", I.LOG, "I've lost that red mahogany you gave me!"],
  ["Brian, the axe lost", I.SHARP_AXE, "I've lost that sharpened axe you gave me?"],
  ["Phantuwti, the report lost", I.REPORT, "I've lost the weather report."],
  ["Cromperty, the scroll lost", I.SCROLL, "I need another animate rock spell."],
  ["Tindel, the mattress lost", I.STODGY, "Erm, I've lost the mattress..."],
  ["Tindel, the oxide lost", I.OXIDE, "I've lost the iron oxide, can I have some more?"],
  ["Rantz, the filled mattress lost", I.COMFY, "I've lost that filled mattress you gave me!"],
  ["Phantuwti, the parts lost", [BROKEN_DIRECTIONALS, BROKEN_ORNAMENT, BROKEN_PILLAR], "I need to find spare parts for the weather vane."],
];
for (const [talk, id, option] of LOST) test(`"${option}" is offered only for an item the player has nowhere: ${talk}`, async () => {
  const f = await begin(TALKS[talk]);
  assert.ok((await menuOf(f)).includes(option), "lost");
  f.leave();
  for (const [place, keep] of [
    ["the bank", (g, one) => g.player.getBank(0).adds(one, 1)],
    ["the floor", (g, one) => h.core.ItemOnGroundManager.registerLocation(g.player, new h.core.Item(one, 1), g.player.getLocation().clone())],
  ]) {
    const g = await begin(TALKS[talk]);
    await escape(g);
    for (const one of [id].flat()) keep(g, one);
    await h.talk(g, partners.get(TALKS[talk].npc));
    assert.equal((await menuOf(g)).includes(option), false, place);
    for (const ground of [...h.core.ItemOnGroundManager.ownedBy(g.player.getUsername())]) h.core.ItemOnGroundManager.deregister(ground);
    g.leave();
  }
});

test("a herbal tincture on the floor or in the bank is not rustled up again", async () => {
  for (const keep of [null, (f) => f.player.getBank(0).adds(I.TINCTURE, 1), (f) => h.core.ItemOnGroundManager.registerLocation(f.player, new h.core.Item(I.TINCTURE, 1), f.player.getLocation().clone())]) {
    const f = await begin(TALKS["the Apothecary, the tincture lost"]);
    keep?.(f);
    await answer(f);
    await answer(f, "Talk about One Small Favour.");
    for (let i = 0; i < 8 && h.shown(f); i++) await answer(f);
    assert.equal(count(f, I.TINCTURE), keep ? 0 : 1);
    assert.equal(f.said.some(({ text }) => text.startsWith("I've lost that herbal tincture")), !keep);
    for (const ground of [...h.core.ItemOnGroundManager.ownedBy(f.player.getUsername())]) h.core.ItemOnGroundManager.deregister(ground);
    f.leave();
  }
});

/** Kills the player for real, with four things dearer than anything of the quest: the rest is in their grave. */
function kill(f) {
  const { Item, HitDamage, HitMask, World } = h.core;
  f.player.getInventory().add(new Item(4151, 1), false);
  for (const id of [4587, 1305, 1377]) f.player.getInventory().add(new Item(id, 1), false);
  const queue = f.player.getCombat().getHitQueue();
  queue.addPendingDamage([new HitDamage(f.player.getHitpoints(), HitMask.RED)]);
  queue.process(World.getProcessCycle());
  h.ticks(f, 12);
}
const kept = (f) => {
  const state = { player: f.player, grave: null, office: [] };
  h.PM.emitCustomEvent("gravestones:state", state);
  const of = (list) => (list ?? []).filter(Boolean).map((entry) => entry.id);
  return { grave: of(state.grave?.items), office: of(state.office) };
};
/** The grave runs out, as its timer has it: its items go to Death's Office. */
function expire(f) {
  h.PM.emitCustomEvent("gravestones:expire", { player: f.player });
  h.ticks(f, 2);
}
async function talkAgain(f, npc) {
  f.player.moveTo(new h.core.Location(...HERE));
  h.ticks(f, 2);
  await h.talk(f, partners.get(npc));
}

for (const [talk, id, option] of [["the forester, the axe lost", I.BLUNT_AXE, "I've lost your unsharpened axe, I need a new one."],
  ["Brian, the axe lost", I.SHARP_AXE, "I've lost that sharpened axe you gave me?"]]) {
  test(`item ${id} in a real grave, and then at Death's Office, is not a lost one`, async () => {
    const f = await begin(TALKS[talk]);
    await escape(f);
    f.player.getInventory().add(new h.core.Item(id, 1), false);
    kill(f);
    assert.ok(kept(f).grave.includes(id), JSON.stringify(kept(f)));
    await talkAgain(f, TALKS[talk].npc);
    assert.equal((await menuOf(f)).includes(option), false, "in the grave");
    await escape(f);
    expire(f);
    assert.ok(kept(f).office.includes(id), JSON.stringify(kept(f)));
    await talkAgain(f, TALKS[talk].npc);
    assert.equal((await menuOf(f)).includes(option), false, "at Death's Office");
    f.leave();
  });
}

test("Yanni gives back only a lamp the player has nowhere: not one in a real grave, at Death's Office, on the floor or banked", async () => {
  const lamps = (f) => f.player.getInventory().getAmount(I.LAMP);
  const lampless = async (put) => {
    const f = await begin({ npc: N.YANNI, stage: 280, items: [I.LAMP, I.LAMP] });
    await escape(f);
    await put(f);
    return f;
  };
  const drop = (f) => { f.player.getInventory().deleteNumber(I.LAMP, 1); h.core.ItemOnGroundManager.registerLocation(f.player, new h.core.Item(I.LAMP, 1), f.player.getLocation().clone()); };
  for (const [where, put, left] of [["a grave", kill, 0], ["Death's Office", (f) => { kill(f); expire(f); }, 0], ["the floor", drop, 1],
    ["the bank", (f) => { f.player.getInventory().deleteNumber(I.LAMP, 1); f.player.getBank(0).adds(I.LAMP, 1); }, 1]]) {
    const f = await lampless(put);
    assert.equal(lamps(f), left, where);
    await talkAgain(f, N.YANNI);
    assert.equal(lamps(f), left, where);
    for (const ground of [...h.core.ItemOnGroundManager.ownedBy(f.player.getUsername())]) h.core.ItemOnGroundManager.deregister(ground);
    f.leave();
  }
  const f = await lampless((g) => g.player.getInventory().deleteNumber(I.LAMP, 1));
  await talkAgain(f, N.YANNI);
  assert.equal(lamps(f), 2, "really gone");
  f.leave();
});

test("Tassie's lesson is not had again with a lid or pot banked, and Horvik sells no cage in place of a banked one", async () => {
  const banked = async (talk, id, count = 1) => {
    const f = await begin(talk);
    await escape(f);
    f.player.getBank(0).adds(id, count);
    await h.talk(f, partners.get(talk.npc));
    return f;
  };
  const LESSON = /^Hey there, Hammerspike won't be bothering you anymore/;
  const again = await begin({ npc: N.TASSIE, stage: 235 });
  assert.ok(again.said.some(({ text }) => LESSON.test(text)), "with none anywhere");
  again.leave();
  for (const id of [4438, 4440, I.AIRTIGHT_POT]) {
    const f = await banked({ npc: N.TASSIE, stage: 235, items: [I.SOFT_CLAY] }, id);
    f.player.getInventory().deleteNumber(I.SOFT_CLAY, 1);
    await escape(f);
    const said = f.said.length;
    await h.talk(f, partners.get(N.TASSIE));
    assert.equal(f.said.slice(said).some(({ text }) => LESSON.test(text)), false, `item ${id} banked`);
    f.leave();
  }
  const sells = async (f) => { for (let i = 0; i < 12 && h.shown(f); i++) {
    const line = h.shown(f), lost = line.who === "menu" ? line.text.split("|").find((option) => option.startsWith("I've lost")) : undefined;
    if (line.who === "menu" && !lost) return line.text;
    await answer(f, lost);
  } return ""; };
  const three = await banked({ npc: N.HORVIK, stage: 250, items: [I.PIGEON_CAGE, I.PIGEON_CAGE, I.COINS], coins: 500 }, I.CHICKEN_CAGE, 3);
  assert.match(await sells(three), /200 gold/, "two are missing");
  three.leave();
  const all = await banked({ npc: N.HORVIK, stage: 250, items: [...Array(5).fill(I.PIGEON_CAGE), I.COINS], coins: 500 }, I.CHICKEN_CAGE, 5);
  assert.match(await sells(all), /What should I do now\?/, "none is");
  all.leave();
});

/** A replacement got back in the middle of the talk: nothing is paid, traded or given for it. */
const PAID = [
  ["the forester, the log lost", ["I've lost that red mahogany you gave me!"], [I.LOG]],
  ["Cromperty, the scroll lost", ["I need another animate rock spell."], [I.SCROLL]],
  ["Tindel, the mattress lost", ["Erm, I've lost the mattress..."], [I.STODGY]],
  ["Tindel, the oxide lost", ["I've lost the iron oxide, can I have some more?"], [I.OXIDE]],
  ["Rantz, the filled mattress lost", ["I've lost that filled mattress you gave me!"], [I.COMFY]],
  ["the Apothecary, the salts lost", ["Talk about One Small Favour."], [I.SALTS]],
  ["Phantuwti, the parts lost", ["I need to find spare parts for the weather vane."], [BROKEN_DIRECTIONALS, BROKEN_ORNAMENT, BROKEN_PILLAR]],
];
/** Pays: takes the first option that offers to, on through the talk. */
async function pay(f, give) {
  const coins = () => count(f, I.COINS), had = coins();
  for (let i = 0; i < 40 && h.shown(f); i++) {
    const line = h.shown(f);
    if (line.who === "menu") {
      const options = line.text.split("|"), option = options.find((entry) => /pay|coins|gold|Okay|Ok,|Yes/.test(entry)) ?? options[0];
      give?.();
      give = null;
      await answer(f, option);
    } else await answer(f);
  }
  return had - coins();
}
for (const [talk, picks, ids] of PAID) test(`${talk}: found again before paying, nothing is taken or given`, async () => {
  const start = async () => {
    const f = await begin(TALKS[talk]);
    for (const pick of picks) { while (h.shown(f) && h.shown(f).who !== "menu") await answer(f); await answer(f, pick); }
    return f;
  };
  const control = await start();
  assert.ok(await pay(control) > 0, `paid: ${JSON.stringify(control.said.slice(-3))}`);
  assert.deepEqual(ids.map((id) => count(control, id)), ids.map(() => 1), "for a lost one");
  control.leave();
  const f = await start();
  let was = null;
  const found = () => { for (const id of ids) f.player.getInventory().add(new h.core.Item(id, 1), false); was = items(f); };
  const paid = await pay(f, found);
  if (was === null) assert.fail("no menu to pay at");
  assert.equal(paid, 0);
  assert.deepEqual(items(f), was);
  f.leave();
});

const GEM = "Gnormadium, a gem broken", CHISEL = "Gnormadium, no chisel", CAGES = "Horvik, chicken cages lost";
const OPAL_LIGHTS = (1 << 3) | (1 << 7);
const SALES = [
  [GEM, "I need a new opal to fix the lights."],
  [CHISEL, "I need a chisel to fix these crystals."],
  [CAGES, "I've lost"],
  ...PAID.filter(([name]) => !/Cromperty|Phantuwti/.test(name)).map(([name, [pick]]) => [name, pick]),
];

/** Stop on the player's payment line, immediately before the handover message. */
async function buying(name, request, talk = TALKS[name]) {
  const f = await begin(talk);
  for (const prefix of [request, /^(Okay|Ok,)/]) {
    for (let i = 0; i < 20 && h.shown(f)?.who !== "menu"; i++) await answer(f);
    const menu = h.shown(f)?.text ?? "";
    const pick = menu.split("|").find((option) => typeof prefix === "string" ? option.startsWith(prefix) : prefix.test(option));
    assert.ok(pick, menu);
    await answer(f, pick);
  }
  assert.equal(h.shown(f)?.who, "PLAYER");
  return f;
}

async function refused(f, coins) {
  const was = [items(f), multi(f), h.stage(f)], messages = f.messages.length, said = f.said.length;
  await answer(f);
  h.ticks(f, 2);
  assert.deepEqual([items(f), multi(f), h.stage(f)], was);
  assert.deepEqual([h.shown(f), f.said.slice(said)], [null, []]);
  assert.deepEqual(f.messages.slice(messages).map(({ text }) => text), coins ? ["You don't have enough coins."] : []);
  f.leave();
}

test("Gnormadium: the opal offered still costs 500 when it is needed", async () => {
  const f = await buying(...SALES[0]);
  await answer(f);
  assert.deepEqual([count(f, I.COINS), count(f, 1625), count(f, 1627)], [0, 1, 0]);
  assert.match(h.shown(f).text, /500 coins for the opal/);
  f.leave();
});

for (const [name, request] of SALES) test(`${name}: coins gone before the handover end the talk`, async () => {
  const f = await buying(name, request);
  f.player.getInventory().deleteNumber(I.COINS, count(f, I.COINS));
  await refused(f, true);
});

test("Tindel: coins gone during his thanks stop the mattress handover", async () => {
  const f = await buying("Tindel, the mattress lost", "Erm, I've lost the mattress...");
  await answer(f);
  assert.match(h.shown(f).text, /^Okay, thanks a lot/);
  f.player.getInventory().deleteNumber(I.COINS, 100);
  await refused(f, true);
});

test("Horvik: a missing pigeon cage ends the trade without a payment or a handover", async () => {
  const f = await buying(CAGES, "I've lost");
  f.player.getInventory().deleteNumber(I.PIGEON_CAGE, 1);
  await refused(f, false);
});

for (const [name, id, amount] of [[CAGES, I.CHICKEN_CAGE, 5], [CHISEL, I.CHISEL, 1]]) {
  test(`${name}: found again before handing over the coins`, async () => {
    const f = await buying(name, SALES.find(([sale]) => sale === name)[1]);
    for (let i = 0; i < amount; i++) f.player.getInventory().add(new h.core.Item(id, 1), false);
    await refused(f, false);
  });
}

for (const [what, bits, found] of [
  ["uncut opal", 0xff << 1, 1625], ["cut opal", 0xff << 1, 1609], ["lights repaired", 0xff << 1, null], ["only opal needed", OPAL_LIGHTS, 1625],
]) test(`Gnormadium: ${what} before choosing to pay cancels the opal sale`, async () => {
  const f = await playTo({ ...TALKS[GEM], attributes: { [MULTI]: bits } }, [SALES[0][1]], "Okay, here's 500 coins");
  if (found) f.player.getInventory().add(new h.core.Item(found, 1), false);
  else f.player.setAttribute(MULTI, bits | (OPAL_LIGHTS << 8));
  await answer(f, "Okay, here's 500 coins, I'll buy one.");
  await refused(f, false);
});

test("Tassie gives soft clay to a player who carries some (7f3bb30e t5320)", async () => {
  const f = await playTo({ npc: N.TASSIE, stage: 230, items: [I.SOFT_CLAY] }, [], "Tassie gives you some clay!");
  assert.deepEqual([h.stage(f), count(f, I.SOFT_CLAY)], [235, 2]);
  f.leave();
});

// ------------------------------------------------------------------ the Apothecary, Sanfew, Cromperty

/** Plays on from here: each line with the ticks the empty box before it stood, and what the partner's body did. */
async function hear(f, npc, lines) {
  const said = [], moves = [], perform = npc.performAnimation;
  npc.performAnimation = function (animation) { moves.push([animation.getId(), animation.getDelay?.()]); return perform.call(this, animation); };
  try {
    for (let i = 0; i < lines; i++) {
      await answer(f);
      let empty = 0;
      while (!h.shown(f) && empty < 5) {
        assert.equal(f.player.getPacketSender().getChatboxGroupId(), 229, "an empty box");
        empty++;
        h.tick(f);
      }
      said.push([h.shown(f)?.text.slice(0, 30), empty]);
    }
  } finally { npc.performAnimation = perform; }
  return { said, moves };
}

test("the Apothecary at 60: an empty box for a tick where he turns, picks up the salts and stumbles (e7f12737 t1382-t1405)", async () => {
  const f = await playTo(TALKS["the Apothecary, first"], ["Talk about One Small Favour."], "Wow that was surprisingly easy!");
  const { said, moves } = await hear(f, partners.get(N.APOTHECARY), 7);
  assert.deepEqual(said, [["No problem, pleased to help.", 0], ["Oh...but...what about the brea", 1], ["Oh, yes, breathing salts...erm", 0], ["Ok...", 0],
    ["Yep, here they are....", 0], ["The Apothecary gets out a jar ", 1], ["Oh blimey...I've dropped the p", 1]]);
  assert.deepEqual(moves, [[827, 30], [846, 30]]);
  assert.equal(h.stage(f), 62);
  f.leave();
});

test("the Apothecary at 62, a talk left before the pot is smashed: he is asked for Horvik's salts and gets them out again (e7f12737 t1406-t1433)", async () => {
  const f = await begin(TALKS["the Apothecary, the salts not shown yet"]);
  await answer(f);
  await answer(f, "Talk about One Small Favour.");
  const lines = [];
  for (let i = 0; i < 12 && lines.length < 6; i++) {
    if (h.shown(f)) { lines.push(h.shown(f).text); await answer(f); } else h.tick(f);
  }
  assert.deepEqual(lines.map((text) => text.slice(0, 30)), ["What about the breathing salts", "Oh, yes, breathing salts...erm", "Ok...", "Yep, here they are....",
    "The Apothecary gets out a jar ", "Oh blimey...I've dropped the p"]);
  assert.equal(lines[0], "What about the breathing salts for Horvik?");
  assert.equal(h.stage(f), 63, "smashed as that line is continued");
  assert.equal(count(f, I.TINCTURE), 1, "one tincture");
  f.leave();
});

test("an empty box that is left stays left: a step away at it ends the Apothecary's talk", async () => {
  const f = await playTo(TALKS["the Apothecary, the salts not shown yet"], ["Talk about One Small Favour."], "Yep, here they are....");
  await answer(f);
  assert.equal(h.shown(f), null);
  await f.connection.dispatch([{ type: "move", worldX: HERE[0] - 1, worldY: HERE[1], modifierFlags: 0, run: false }]);
  h.ticks(f, 6);
  assert.deepEqual([h.shown(f), f.player.getPacketSender().getChatboxGroupId(), h.stage(f)], [null, -1, 62]);
  f.leave();
});

test("Sanfew's menu names the dwarf only once he has been asked about dwarves (e7f12737 t1911-t1923, fc1f7ab9 t1892-t1904)", async () => {
  const f = await playTo(TALKS["Sanfew, first"], ["Are you taking any new initiates?"], "How does someone become");
  assert.equal(h.shown(f).text, "How does someone become an initiate?|Do you accept dwarves?|Ok, thanks.");
  await answer(f, "How does someone become an initiate?");
  await menuOf(f);
  assert.equal(h.shown(f).text, "How does someone become an initiate?|Do you accept dwarves?|Ok, thanks.");
  await answer(f, "Do you accept dwarves?");
  await menuOf(f);
  const all = "How does someone become an initiate?|Do you accept dwarves?|A dwarf I know wants to become an initiate.|Ok, thanks.";
  assert.equal(h.shown(f).text, all);
  await answer(f, "How does someone become an initiate?");
  await menuOf(f);
  assert.equal(h.shown(f).text, all, "and it stays");
  f.leave();
  const g = await playTo(TALKS["Sanfew, first"], ["Are you taking any new initiates?"], "How does someone become");
  assert.equal(h.shown(g).text.includes("A dwarf I know"), false, "another talk starts over");
  g.leave();
});

test("Cromperty goes straight to his questions without the essence claim (7f3bb30e t3442-t3451)", async () => {
  const f = await begin(TALKS["Cromperty, the oxide"]);
  await answer(f);
  assert.match(h.shown(f).text, /^You must be /);
  f.leave();
  const g = await begin({ ...TALKS["Cromperty, the oxide"], stage: 0, items: [] });
  await answer(g);
  assert.match(h.shown(g).text, /^Chat\./, "his own page keeps its menu");
  g.leave();
});

test("Arhein introduces himself to a player he hasn't met, once (a21ec6db t7439-t7455)", async () => {
  const f = await begin(TALKS["Arhein, never met"]);
  for (const [who, words] of [["Arhein", "Hello there!"], ["PLAYER", "Hello! Who are you?"], ["Arhein", "The name's Arhein. I'm a local merchant."]]) {
    assert.deepEqual([h.shown(f).who, h.shown(f).text.startsWith(words)], [who, true], words);
    await answer(f);
  }
  assert.ok(h.shown(f).text.split("|").includes("I need to talk T.R.A.S.H. to you."));
  assert.equal(f.player.getAttribute("current-affairs:arhein-met"), true);
  await escape(f);
  await h.talk(f, partners.get(N.ARHEIN));
  assert.equal(h.shown(f).text, "Hello again!");
  f.leave();
});

test("Phantuwti writes as the report's box shows and again as he hands it over (c5626bac t905, t909)", async () => {
  const f = await playTo(TALKS["Phantuwti, the vane fixed"], ["I've fixed the weather vane!"], "Oh, thanks so much");
  const { moves } = await hear(f, partners.get(N.FARSIGHT), 2);
  assert.deepEqual(moves.map(([id]) => id), [909, 909]);
  f.leave();
});

// ------------------------------------------------------------------ the airtight pot, the note and the scroll

test("live's own line breaks (7f3bb30e t4765, t5407, a21ec6db t6267, t6397, t7073, t7504, t7919, t8171)", async () => {
  const BREAKS = [
    ["Bleemadge, the T.R.A.S.H. fitted", ["Hey there, did you get your T.R.A.S.H?"], "Hey there, did you get your T.R.A.S.H? <br>Arhein said that he'd send one of this associates up with it."],
    ["the Apothecary, the airtight pot", [], "I am the Apothecary. I brew potions.<br>Do you need anything specific?"],
    ["Horvik, first", ["Hi, I need to talk to you about chicken cages!"], "Ok then! Great... tell me a little more about these chicken cages...<br>Cough Cough Cough!"],
    ["the Apothecary, first", ["Talk about One Small Favour."], "Wow that was surprisingly easy! <br>Fantastic, thanks very much."],
    ["Sanfew, first", [], "Well, that's the life of an adventurer.<br>Is it a deal, or not?"],
    ["Arhein, first", ["I need to talk T.R.A.S.H. to you."], "Yeah, I've heard that before!<br>Go on...tell me anyway."],
    ["Cromperty, first", [], " Just one small favour? Pop along to Port Khazard and get some iron oxide, it's a component of the spell."],
    ["Tindel, first", ["Wizard Cromperty sent me to get some iron oxide."], "Rust? What do you mean? <br>How much does it cost?"],
  ];
  for (const [talk, , text] of BREAKS) {
    // Any path through the talk: the line is sent with the recorded break wherever it comes.
    const sent = await everyLine(TALKS[talk]);
    assert.ok(sent.has(text), `${talk}: ${text}\n${[...sent].filter((line) => line.slice(0, 12).trim() === text.slice(0, 12).trim()).join("\n")}`);
  }
});

test("the scroll: the mahogany log at zoom 400, 78 across and 128 down, with jingle 154 (c5626bac t2837)", async () => {
  const f = await playTo(TALKS["Yanni, the finish"], ["Here's the red mahogany you asked for."], "Yanni offers you two unusual");
  const sender = f.player.getPacketSender(), sent = [];
  for (const name of ["sendItemOnInterfaces", "sendInterfacePosition", "sendJingle"]) {
    const original = sender[name];
    sender[name] = function (...args) { sent.push([name, ...args]); return original.apply(this, args); };
  }
  await answer(f);
  const MODEL = (153 << 16) | 5;
  assert.deepEqual(sent.filter(([name, uid]) => name === "sendItemOnInterfaces" && uid === MODEL), [["sendItemOnInterfaces", MODEL, I.LOG, 400]]);
  assert.deepEqual(sent.filter(([name]) => name === "sendInterfacePosition"), [["sendInterfacePosition", MODEL, 78, 128]]);
  assert.deepEqual(sent.filter(([name]) => name === "sendJingle").map(([, id]) => id), [154]);
  assert.deepEqual([h.stage(f), count(f, I.LOG), count(f, I.KEY_RING), count(f, I.LAMP)], [280, 0, 1, 2]);
  f.leave();
});
