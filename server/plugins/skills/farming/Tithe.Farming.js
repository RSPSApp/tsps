const core = require("./Core.Farming");
const Data = require("./Data.Farming");
const Model = require("./Model.Farming");
const Patches = require("./Patches.Farming");
const Guild = require("./Guild.Farming");
const Bologa = require("./Bologa.Farming");
const Rewards = require("./Rewards.Farming");

const BOLOGA_UNLOCK_COST = 75000;

// Normal-world rev 243, af6afa0d78294779aa9b7d8bdf23f8a5: Golovanova planting and
// item-on-plot watering at 322/325 and 329/332, digging fruit at 825/832.
// The 15 is a client sequence/synth delay, not a movement lock in game ticks.
const GOLOVANOVA_EFFECTS = { plantDelay: 15, plantSound: 2432, waterSound: 2446, harvestAnimation: 830, harvestSound: 1470 };
const CROPS = [
    { name: "Golovanova", level: 34, xp: 6, effects: GOLOVANOVA_EFFECTS, object: core.ObjectIdentifiers.GOLOVANOVA_SEEDLING },
    { name: "Bologano", level: 54, xp: 14, object: core.ObjectIdentifiers.BOLOGANO_SEEDLING },
    { name: "Logavano", level: 74, xp: 23, object: core.ObjectIdentifiers.LOGAVANO_SEEDLING },
];
const TANGLEROOT_BASE_DENOMINATOR = 7_494_389;
class TitheArea extends core.PrivateArea {
    constructor() { super([new core.Boundary(1805, 1840, 3485, 3518, 0)]); }
    process(mobile) { if (mobile.isPlayer?.()) titheProcess({ player: mobile.getAsPlayer() }); }
    postLeave(mobile, logout) {
        super.postLeave(mobile, logout);
        // Logging out keeps the run's items; titheLogout has already ended the game.
        const player = mobile.isPlayer?.() ? mobile.getAsPlayer() : null;
        if (player && !logout && GAMES.has(player)) leave(player);
    }
}
const GAMES = new WeakMap();
const OUTSIDE_DOOR = { x: 1804, y: 3501, z: 0 };
function scoreFor(player) { return Patches.farmFor(player).tithe ??= { points: 0, score: 0 }; }
/** The farm's floor, [minX, maxX, minY, maxY]: the field, its south alcove and the rooms at the two ends. The path round it is outside. */
const FIELD = [[1807, 1835, 3486, 3516], [1819, 1822, 3485, 3485], [1805, 1806, 3498, 3504], [1836, 1840, 3493, 3507]];
function inField(player) {
    const p = player.getLocation();
    return p.getZ() === 0 && FIELD.some(([minX, maxX, minY, maxY]) => p.getX() >= minX && p.getX() <= maxX && p.getY() >= minY && p.getY() <= maxY);
}
function sync(player) {
    const score = scoreFor(player);
    player.getPacketSender().sendVarbit(4893, score.points).sendVarbit(4900, score.score);
}
function showOverlay(player) {
    const crop = CROPS.findIndex(c => player.getInventory().contains(Data.itemId(c.name + " seed"))
        || player.getInventory().contains(Data.itemId(c.name + " fruit")));
    const sender = player.getPacketSender();
    // Cache script1195 renders the fruit icon and existing batch/points varbits.
    sender.sendVarbit(4901, crop + 1);
    sender.sendSubInterface(core.CacheDefinitions.getComponentId("toplevel_osrs_stretch:overlay_hud"),
        core.CacheDefinitions.getInterfaceId("hosidius_strip_farming"), 1);
}
function closeOverlay(player) {
    const sender = player.getPacketSender();
    if (sender.isSubInterfaceOpen(core.CacheDefinitions.getInterfaceId("hosidius_strip_farming")))
        sender.closeSubInterface(core.CacheDefinitions.getComponentId("toplevel_osrs_stretch:overlay_hud"));
}
function enter(player) {
    const area = new TitheArea();
    player.getArea()?.leave(player, false);
    area.enter(player);
    const plots = new Map();
    for (const base of Data.CACHE.scenery.filter(p => p.id === core.ObjectIdentifiers.TITHE_PATCH && p.y >= 3485)) plots.set(`${base.x}:${base.y}`, { base });
    GAMES.set(player, { area, plots });
    core.PluginManager.emitCustomEvent("tithe-farm:entered", { player });
    player.getPacketSender().sendVarbit(4909, 1);
    sync(player);
    showOverlay(player);
}
function redraw(game, plot) {
    const p = plot.plant;
    const id = !p ? core.ObjectIdentifiers.TITHE_PATCH : CROPS[p.crop].object + (p.stage === 3 ? 9 : p.stage * 3 + (p.dead ? 2 : p.watered ? 1 : 0));
    if (plot.object?.getId() === id) return;
    if (plot.object) {
        core.ObjectManager.deregister(plot.object, false);
        game.area.detach(plot.object);
    }
    const b = plot.base;
    plot.object = new core.GameObject(id, new core.Location(b.x, b.y, b.z), b.shape, b.face, game.area);
    core.ObjectManager.register(plot.object, true);
}
function titheLogin({ player }) { if (inField(player)) enter(player); }
function titheLogout({ player }) {
    const game = GAMES.get(player);
    if (!game) return;
    GAMES.delete(player);
    closeOverlay(player);
    if (player.getArea() === game.area) game.area.leave(player, true);
    else game.area.destroy();
}
/** Ours: a death in the field leaves the grave outside the farm door. */
function graveOutside(request) {
    if (GAMES.has(request.player)) request.tile = { ...OUTSIDE_DOOR };
}
function leave(player) {
    titheLogout({ player });
    const inventory = player.getInventory();
    for (const crop of CROPS) for (const suffix of [" seed", " fruit"]) inventory.deleteNumber(Data.itemId(crop.name + suffix), inventory.getAmount(Data.itemId(crop.name + suffix)));
    inventory.deleteNumber(Data.itemId("Gricoller's fertiliser"), inventory.getAmount(Data.itemId("Gricoller's fertiliser")));
    scoreFor(player).score = 0;
    sync(player);
}
/** Not Patches.hasLevel: the farm door needs the waiver without that helper's refusal line, and checks the base level too.
 * Whether content waives a Tithe Farm Farming level ("farming:level-rules" { kind: "tithe" }, a league relic). */
function levelWaived(player, required) {
    const rules = { player, kind: "tithe", required, waived: false };
    core.PluginManager.emitCustomEvent("farming:level-rules", rules);
    return rules.waived === true;
}
function titheProcess({ player }) {
    const game = GAMES.get(player);
    if (!game) return;
    if (!inField(player) || player.getArea() !== game.area) { leave(player); return; }
    for (const plot of game.plots.values()) if (plot.plant) { Model.advanceTithe(plot.plant, Date.now()); redraw(game, plot); }
}
const SEED_TABLE_RANGE = 4;
const MAX_SEEDS = 10000;
const holdsTithe = (player, crop) => player.getInventory().contains(Data.itemId(crop.name + " seed"))
    || player.getInventory().contains(Data.itemId(crop.name + " fruit"));
/** Whether the seed table refuses `crop` now (the chat line is sent); used when the type is picked and again when the amount is confirmed. */
function seedTableRefused(player, crop, table) {
    if (!player.getLocation().isWithinDistance(table.getLocation(), SEED_TABLE_RANGE)) return true;
    if (!Patches.hasLevel(player, crop.level, "tithe")) return true;
    if (CROPS.some(other => other !== crop && holdsTithe(player, other))) { player.sendMessage("You can only use one type of seed at a time."); return true; }
    return false;
}
/** The amount prompt: anything over what fits under the 10,000 cap is trimmed to it. */
function askSeedAmount(player, crop, table) {
    const action = { execute(amount) {
        if (player.getEnteredAmountAction() !== action) return;
        player.setEnteredAmountAction(null);
        if (seedTableRefused(player, crop, table)) return;
        const seed = Data.itemId(crop.name + " seed");
        const count = Math.min(Math.floor(Number(amount)) || 0, MAX_SEEDS - player.getInventory().getAmount(seed));
        if (count > 0) Patches.give(player, seed, count);
    } };
    player.setEnteredAmountAction(action);
    player.getPacketSender().sendEnterAmountPrompt("Enter amount:");
}
function titheObject(event) {
    const { player, object } = event;
    const id = object.getId();
    if (id === core.ObjectIdentifiers.FARM_DOOR) {
        event.handled = true;
        if (inField(player)) {
            Patches.choose(player, [["Leave and discard this batch", () => {
                if (!player.getLocation().isWithinDistance(object.getLocation(), 3)) return;
                leave(player); player.moveTo(new core.Location(OUTSIDE_DOOR.x, OUTSIDE_DOOR.y, OUTSIDE_DOOR.z));
            }], ["Stay", () => {}]]);
        } else if ((player.getSkillManager().getMaxLevel(core.Skill.FARMING) < 34 || player.getSkillManager().getCurrentLevel(core.Skill.FARMING) < 34) && !levelWaived(player, 34)) player.sendMessage("You need level 34 Farming to enter.");
        else if (!CROPS.some(c => player.getInventory().contains(Data.itemId(c.name + " seed")))) player.sendMessage("Take some seeds from the table first.");
        else {
            enter(player); player.moveTo(new core.Location(1806, 3501, 0));
            if (!player.getInventory().contains(Data.itemId("Gricoller's fertiliser"))) Patches.give(player, Data.itemId("Gricoller's fertiliser"));
        }
        return;
    }
    if (id === core.ObjectIdentifiers.SEED_TABLE) {
        event.handled = true;
        Patches.choose(player, CROPS.map(c => [`${c.name} seeds (level ${c.level})`, () => {
            if (seedTableRefused(player, c, object)) return;
            askSeedAmount(player, c, object);
        }]));
        return;
    }
    const game = GAMES.get(player);
    if (!game) return;
    if ([core.ObjectIdentifiers.SACK_16, core.ObjectIdentifiers.SACK_17].includes(id)) {
        event.handled = true;
        const crop = CROPS.find(c => player.getInventory().contains(Data.itemId(c.name + " fruit")));
        if (!crop) { player.sendMessage("You have no fruit to deposit."); return; }
        const score = scoreFor(player), fruit = Data.itemId(crop.name + " fruit");
        const result = Model.titheDeposit(score.score, player.getInventory().getAmount(fruit), crop.xp);
        player.getInventory().deleteNumber(fruit, result.count);
        score.score = result.score;
        const award = { player, minigame: "tithe-farm", points: result.points };
        core.PluginManager.emitCustomEvent("minigame:points", award);
        score.points = Math.min(16000, score.points + award.points);
        Patches.award(player, result.xp);
        player.getSkillManager().addExperiences(core.Skill.FARMING, result.bonus);
        sync(player);
        player.sendMessage(`You have ${score.score} fruit in the sack and ${score.points} reward points.`);
        return;
    }
    const plot = game.plots.get(`${event.location.x}:${event.location.y}`);
    if (!plot) return;
    event.handled = true;
    titheProcess({ player });
    const plant = plot.plant;
    if (!plant) return;
    if (plant.dead) { if (Patches.requireTool(player, "Spade")) { plot.plant = undefined; player.performAnimation(new core.Animation(830)); } }
    else if (plant.stage === 3) {
        // Content may change a harvest's fruit and XP ("tithe-farm:pick", a league relic's tenfold yield).
        const pick = { player, crop: CROPS[plant.crop].name, amount: 1, experience: CROPS[plant.crop].xp };
        core.PluginManager.emitCustomEvent("tithe-farm:pick", pick);
        if (Patches.give(player, Data.itemId(CROPS[plant.crop].name + " fruit"), Math.max(1, pick.amount | 0))) {
            Patches.award(player, pick.experience);
            core.PluginManager.emitCustomEvent("farming:success", { player, petBase: TANGLEROOT_BASE_DENOMINATOR });
            const effects = CROPS[plant.crop].effects;
            player.performAnimation(new core.Animation(effects?.harvestAnimation ?? 2282));
            if (effects) player.getPacketSender().sendSound(effects.harvestSound, 1, 0);
            plot.plant = undefined;
        }
    } else if (!plant.watered && Patches.water(player)) plant.watered = true;
    redraw(game, plot);
}
function titheItem(event) {
    const game = GAMES.get(event.player);
    const plot = game?.plots.get(`${event.location.x}:${event.location.y}`);
    if (!plot) return;
    event.handled = true;
    const { player, itemId: id } = event;
    if (player.getInventory().forSlot(event.itemSlot)?.getId() !== id) return;
    titheProcess({ player });
    const crop = CROPS.findIndex(c => id === Data.itemId(c.name + " seed"));
    if (crop >= 0 && !plot.plant) {
        if (!Patches.hasLevel(player, CROPS[crop].level, "tithe") || !Patches.requireTool(player, "Seed dibber")) return;
        // Content may keep the seed or keep the crop from dying ("tithe-farm:plant-rules", a league relic).
        const rules = { player, crop: CROPS[crop].name, keepSeed: false, undying: false };
        core.PluginManager.emitCustomEvent("tithe-farm:plant-rules", rules);
        if (rules.keepSeed !== true) player.getInventory().deleteNumber(id, 1);
        plot.plant = { crop, stage: 0, watered: false, dead: false, fertilized: false, undying: rules.undying === true, nextAt: Date.now() + 60000 };
        // `tithe-farm:planted` { player, crop }: "Golovanova", "Bologano" or "Logavano" (a league's "Plant 100 ... seeds").
        core.PluginManager.emitCustomEvent("tithe-farm:planted", { player, crop: CROPS[crop].name });
        player.getPacketSender().sendVarbit(4901, crop + 1);
        const effects = CROPS[crop].effects;
        player.performAnimation(new core.Animation(2291, effects?.plantDelay ?? 0));
        if (effects) player.getPacketSender().sendSound(effects.plantSound, 1, effects.plantDelay);
        if (CROPS[crop].name === "Logavano") {
            core.PluginManager.emitCustomEvent("diary:task", { player, diary: "kourend", task: "plant-some-logavano-seeds-at-the-tithe-farm" });
        }
    } else if (plot.plant && id === Data.itemId("Spade")) {
        plot.plant = undefined; player.performAnimation(new core.Animation(830));
    } else if (plot.plant && !plot.plant.dead && plot.plant.stage < 3) {
        if (id === Data.itemId("Gricoller's fertiliser") && !plot.plant.fertilized) {
            plot.plant.fertilized = true;
            plot.plant.nextAt = Date.now() + Math.max(0, plot.plant.nextAt - Date.now()) / 2;
            player.performAnimation(new core.Animation(2283));
        } else if (!plot.plant.watered) {
            const name = core.CacheDefinitions.getItem(id).name;
            if (/watering can|Gricoller's can/i.test(name) && Patches.water(player, id, event.itemSlot)) {
                plot.plant.watered = true;
                const effects = CROPS[plot.plant.crop].effects;
                if (effects && /^Watering can\([1-8]\)$/.test(name)) player.getPacketSender().sendSound(effects.waterSound, 1, 0);
            }
        }
    }
    redraw(game, plot);
}
function titheItemOnNpc(event) {
    if ((event.definition ?? event.target.getDefinition())?.getName() !== "Farmer Gricoller") return;
    const reward = Rewards.outfitRefund(event.itemId);
    if (!reward) return;
    event.handled = true;
    const { player } = event, refund = Math.floor(reward.cost * 0.8);
    const item = player.getInventory().forSlot(event.slot), farm = Patches.farmFor(player), score = scoreFor(player);
    if (!item || item.getId() !== event.itemId || item.getMeta()) return;
    Patches.choose(player, [[`Return ${reward.name} for ${refund} points`, () => {
        if (player.busy() || Patches.farmFor(player) !== farm || scoreFor(player) !== score
            || !player.getLocation().isWithinDistance(event.target.getLocation(), 5)
            || player.getInventory().forSlot(event.slot) !== item || item.getId() !== event.itemId || item.getMeta()) return;
        if (score.points + refund > 16000) { player.sendMessage("Spend some reward points first."); return; }
        player.getInventory().deleteAtSlot(event.slot);
        score.points += refund; sync(player);
        core.PluginManager.emitCustomEvent("persistence:save", { player, reason: "tithe-outfit-refund" });
    }], ["Keep the item", () => {}]]);
}
function titheNpc(event) {
    if (event.definition?.getName() === "Bologa") {
        event.handled = true;
        const { player } = event, score = scoreFor(player);
        if (score.bologa) { player.sendMessage("You may buy my blessings from Farmer Gricoller."); return; }
        Patches.choose(player, [["Unlock grape blessings (75,000 coins)", () => {
            if (score !== scoreFor(player) || score.bologa || !player.getLocation().isWithinDistance(event.npc.getLocation(), 5)) return;
            if (player.getSkillManager().getCurrentLevel(core.Skill.PRAYER) < 50) { player.sendMessage("You need level 50 Prayer."); return; }
            const outfitProblem = Bologa.outfitProblem(player);
            if (outfitProblem) { player.sendMessage(outfitProblem); return; }
            // Cache Coins 995 is currency; a different, non-stackable quest item is also named Coins.
            if (player.getInventory().getAmount(core.ItemIdentifiers.COINS) < BOLOGA_UNLOCK_COST) { player.sendMessage("You need 75,000 coins."); return; }
            player.getInventory().deleteNumber(core.ItemIdentifiers.COINS, BOLOGA_UNLOCK_COST);
            score.bologa = true; player.sendMessage("You can now purchase grape blessings from Gricoller.");
            core.PluginManager.emitCustomEvent("persistence:save", { player, reason: "bologa-unlock" });
        }]]);
        return;
    }
    // Talk-to is his transcript dialogue (NpcDialogues); only the Rewards option opens the shop here.
    if (event.definition?.getName() !== "Farmer Gricoller"
        || event.definition.getActions()?.[event.clickType - 1]?.toLowerCase() !== "rewards") return;
    event.handled = true;
    Rewards.open(event);
}
/** "Have you any rewards?" in his dialogue: the chatbox closes and the same shop as Rewards takes over. */
function titheDialogueAction(event) {
    if (event.definition?.getName() !== "Farmer Gricoller" || event.action !== "open_interface" || !event.npc) return;
    event.handled = true;
    event.wait = () => Rewards.open(event);
}

Object.assign(module.exports, { scoreFor, graveOutside, titheLogin, titheLogout, titheProcess, titheObject, titheItem, titheItemOnNpc, titheNpc, titheDialogueAction });
