// Run after `yarn build`: node --test tests/gnome-choc-saturday.test.cjs
// Choc saturday end to end through the registered gnome menu, item actions and
// the range heating used for the drunk dragon (Wiki: level 33, 170 XP in all).
// Modelled on gnome-restaurant-dishes.test.cjs / the dragon leg of
// gnome-restaurant.test.cjs.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const helperDir = require("./helpers/isolated-plugin-runtime.cjs")("gnome-choc-saturday");
process.env.TSPS_CLANS_FILE = path.join(helperDir, "clans.json");
const src = (p) => path.join(__dirname, "..", "dist", p);
const MIXED = 9571, POURED = 9572, HEATED = 9573;
const INGREDIENTS = ["whisky", "chocolate_bar", "equa_leaves", "bucket_milk"];

test("choc saturday mixes, pours, heats and finishes for 170 Cooking XP", async () => {
  require(src("Server")).Server.installProductionPathResolver();
  await require(src("game/cache/CachePipeline")).CachePipeline.initialize(path.resolve(__dirname, ".."));
  const { PluginManager } = require(src("plugins/PluginManager"));
  const { Player } = require(src("game/entity/impl/player/Player"));
  const { PlayerSession } = require(src("net/PlayerSession"));
  const { Skill } = require(src("game/model/Skill"));
  const api = PluginManager.createApi("GnomeChocSaturdayProbe");
  const actions = new Map(), clicks = [], onItemOnObjects = [];
  const capture = Object.create(api);
  capture.onItemAction = (name, map) => { actions.set(name, map); return api.onItemAction(name, map); };
  capture.onInterfaceActionClick = (fn) => { clicks.push(fn); return api.onInterfaceActionClick(fn); };
  capture.onItemOnObject = (fn, o) => { onItemOnObjects.push(fn); return api.onItemOnObject(fn, o); };
  // Production credit for the heat stage, whichever roll comes up.
  const obtained = [], successes = [], produced = [];
  api.onCustomEvent("items:obtained", (e) => { if (e?.player) obtained.push(e); });
  api.onCustomEvent("cooking:success", (e) => { if (e?.player) successes.push(e); });
  api.onCustomEvent("skills:produced", (e) => { if (e?.player) produced.push(e); });
  const Cookers = require(path.join(__dirname, "..", "plugins/skills/cooking/Cookers.Cooking"));
  Cookers(capture);
  require(path.join(__dirname, "..", "plugins/skills/cooking/Gnome.Cooking"))(capture);
  const core = PluginManager.getCoreApi(), C = core.CacheDefinitions, obj = (n) => C.getObjId(n);
  const group = C.getInterfaceId("aluft_cooking");
  const click = C.getComponentId("aluft_cooking:cuisine_clickzone"), create = C.getComponentId("aluft_cooking:confirmation");

  let seq = 0;
  function actor(level) {
    const session = new PlayerSession({ isOpen: () => true, send: () => {} });
    const player = new Player(session); session.setPlayer(player); player.setUsername("choc" + seq++);
    player.setRegistered(true);
    player.getSkillManager().setLevel(Skill.COOKING, level);
    return player;
  }
  const slotOf = (p, id) => p.getInventory().getItems().findIndex((i) => i?.getId() === id);
  const xp = (p) => p.getSkillManager().getExperience(Skill.COOKING);

  // The range the dragon test heats on, reached through Cookers' real handler.
  core.ObjectDefinition.init();
  const rangeId = C.getLocId("fai_varrock_range");
  const rangeDef = core.ObjectDefinition.forId(rangeId);
  assert.equal(rangeDef.getName(), "Range");
  function heat(p, roll) {
    const slot = slotOf(p, POURED);
    const location = p.getLocation();
    const object = {
      getDefinition: () => rangeDef, getId: () => rangeId, getType: () => 10, getFace: () => 0,
      getLocation: () => location, getPrivateArea: () => null,
    };
    const event = { player: p, item: p.getInventory().getItems()[slot], itemId: POURED, itemSlot: slot, object, definition: rangeDef, handled: false };
    const seen = { obtained: obtained.length, successes: successes.length, produced: produced.length };
    const messages = [];
    const packet = new Proxy(
      { sendTypedMessage: (type, text) => { messages.push(text); return packet; } },
      { get: (t, k) => t[k] ?? (() => packet) });
    const originalSender = p.getPacketSender;
    p.getPacketSender = () => packet;
    const random = Math.random;
    Math.random = () => roll;
    try {
      Cookers._test.handleCook(event);
      const session = Cookers._test.activeSessions.get(p);
      assert.ok(session?.cookable?.raw === POURED, "the poured saturday entered a real cooking session");
      Cookers._test.cookOne(p, session);
    } finally {
      Math.random = random;
      p.getPacketSender = originalSender;
    }
    Cookers._test.activeSessions.delete(p);
    return {
      messages,
      obtained: obtained.slice(seen.obtained), successes: successes.slice(seen.successes), produced: produced.slice(seen.produced),
    };
  }
  function assertHeatCredit(p, outcome, label) {
    assert.deepEqual(outcome.messages, ["You successfully cook a mixed saturday."], `${label}: the success line is sent`);
    assert.equal(outcome.obtained.filter((e) => e.itemId === HEATED && e.amount === 1).length, 1, `${label}: items:obtained credits the heated drink`);
    assert.equal(outcome.successes.filter((e) => e.itemId === HEATED).length, 1, `${label}: cooking:success fires`);
    assert.deepEqual(outcome.produced.filter((e) => e.itemId === HEATED).map((e) => [e.amount, e.xp, e.kind]), [[1, 0, "cook"]], `${label}: skills:produced credits the heated drink`);
    assert.equal(p.getAttribute("cooking:success-count"), outcome.count, `${label}: the success counter moves`);
  }

  const p = actor(33), inv = p.getInventory();
  for (const name of ["cocktail_shaker", ...INGREDIENTS, "cocktail_glass_empty", "chocolate_dust", "pot_of_cream"])
    inv.adds(obj(name), 1);
  const xp0 = xp(p);

  // Selector 5 is Choc saturday in the cocktail menu, between the drunk dragon (4)
  // and the blurberry special (6).
  const shakerSlot = slotOf(p, obj("cocktail_shaker"));
  actions.get("Cocktail shaker")["Mix-cocktail"]({ player: p, item: inv.getItems()[shakerSlot], slot: shakerSlot, itemId: obj("cocktail_shaker") });
  assert.equal(p.getInterfaceId(), group, "the cocktail menu opened");
  for (const fn of clicks) fn({ player: p, buttonId: click, slot: 5, action: 1 });
  for (const fn of clicks) fn({ player: p, buttonId: create, action: 1 });
  assert.equal(inv.getAmount(MIXED), 1, "selector 5 mixes the shaker form");
  assert.equal(inv.getAmount(obj("cocktail_shaker")), 0);
  for (const name of INGREDIENTS) assert.equal(inv.getAmount(obj(name)), 0, `${name} consumed`);
  assert.equal(xp(p) - xp0, 30, "the mix pays 30 XP");

  // Pouring needs the glass and returns the shaker, like every sibling cocktail;
  // the dust and cream stay in the pack until after heating.
  let slot = slotOf(p, MIXED);
  actions.get("Mixed saturday").Pour({ player: p, item: inv.getItems()[slot], slot, itemId: MIXED });
  assert.equal(inv.getAmount(MIXED), 0);
  assert.equal(inv.getAmount(POURED), 1, "pouring gives the cold poured form");
  assert.equal(inv.getAmount(obj("cocktail_shaker")), 1, "the shaker comes back");
  assert.equal(inv.getAmount(obj("cocktail_glass_empty")), 0, "the glass is used");
  assert.equal(inv.getAmount(obj("chocolate_dust")), 1);
  assert.equal(inv.getAmount(obj("pot_of_cream")), 1);
  assert.equal(xp(p) - xp0, 30, "pouring pays no XP");

  // Heating has no burnt outcome and pays 0 XP either way (Wiki "Mixed
  // saturday (heated)" Creation), so both rolls are the same conversion:
  // each sends the success line and credits production, unlike the drunk
  // dragon's documented no-XP failure. The row's stopBurn equals its level,
  // so no roll can take the silent branch.
  const beforeLow = xp(p);
  const lowOutcome = heat(p, 0.01);
  lowOutcome.count = 1;
  assert.equal(inv.getAmount(POURED), 0);
  assert.equal(inv.getAmount(HEATED), 1, "a low roll still gives the heated form");
  assert.equal(xp(p), beforeLow, "heating pays no XP");
  assertHeatCredit(p, lowOutcome, "low-roll heat");

  // A second poured drink on a high roll converts and credits identically.
  inv.adds(POURED, 1); inv.deleteNumber(HEATED, 1);
  const highOutcome = heat(p, 0.999);
  highOutcome.count = 2;
  assert.equal(inv.getAmount(HEATED), 1, "a high roll gives the heated form");
  assertHeatCredit(p, highOutcome, "high-roll heat");
  assert.deepEqual(highOutcome.messages, lowOutcome.messages, "both rolls send the same feedback");
  assert.equal(xp(p) - xp0, 30);
  assert.equal(Cookers._test.successChance(p, Cookers._test.cookableFor(POURED), rangeId, "range", p.getLocation()), 1, "the heat cannot fail at or above its level");

  // Add-ingreds without the cream leaves the heated drink intact.
  const cream = obj("pot_of_cream");
  inv.deleteNumber(cream, 1);
  slot = slotOf(p, HEATED);
  actions.get("Mixed saturday")["Add-ingreds"]({ player: p, item: inv.getItems()[slot], slot, itemId: HEATED });
  assert.equal(inv.getAmount(HEATED), 1, "missing cream leaves the heated drink intact");
  assert.equal(inv.getAmount(obj("chocolate_dust")), 1);
  inv.adds(cream, 1);
  slot = slotOf(p, HEATED);
  actions.get("Mixed saturday")["Add-ingreds"]({ player: p, item: inv.getItems()[slot], slot, itemId: HEATED });
  assert.equal(inv.getAmount(HEATED), 0);
  assert.equal(inv.getAmount(obj("chocolate_dust")), 0);
  assert.equal(inv.getAmount(cream), 0);
  assert.equal(inv.getAmount(obj("chocolate_saturday")), 1, "the finished drink");
  assert.equal(xp(p) - xp0, 170, "170 XP in all: 30 mix + 140 finish");

  // Below 33 Cooking the menu will not mix it.
  const low = actor(32), lowInv = low.getInventory();
  for (const name of ["cocktail_shaker", ...INGREDIENTS]) lowInv.adds(obj(name), 1);
  const lowShaker = slotOf(low, obj("cocktail_shaker"));
  actions.get("Cocktail shaker")["Mix-cocktail"]({ player: low, item: lowInv.getItems()[lowShaker], slot: lowShaker, itemId: obj("cocktail_shaker") });
  for (const fn of clicks) fn({ player: low, buttonId: click, slot: 5, action: 1 });
  const lowXp = xp(low);
  for (const fn of clicks) fn({ player: low, buttonId: create, action: 1 });
  assert.equal(lowInv.getAmount(MIXED), 0, "level 32 cannot mix a choc saturday");
  assert.equal(xp(low), lowXp);

  // Restaurant orders can now roll it (hard tier, its orders-data id).
  const Orders = require(path.join(__dirname, "..", "plugins/minigames/gnomerestaurant/Orders.GnomeRestaurant"));
  assert.equal(Orders.UNBUILT_DISHES.has("Choc saturday"), false);
  const hard = Orders.orderable("hard");
  const index = hard.findIndex((item) => item.name === "Choc saturday");
  assert.ok(index >= 0, "choc saturday is orderable");
  assert.equal(hard[index].id, obj("chocolate_saturday"));
  const order = Orders._test.rollOrder("hard", () => (index + 0.5) / hard.length);
  assert.equal(order.itemName, "Choc saturday");
  assert.equal(order.itemId, obj("chocolate_saturday"));
});
