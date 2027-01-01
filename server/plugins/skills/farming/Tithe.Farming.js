const core = require("./Core.Farming");
const Data = require("./Data.Farming");
const Model = require("./Model.Farming");
const Patches = require("./Patches.Farming");
const Guild = require("./Guild.Farming");
const Bologa = require("./Bologa.Farming");
const Rewards = require("./Rewards.Farming");
const { afterArrival } = require("../../objects/ArriveDelay");
const { staying, taken } = require("../../world/Landing");
const { isThere, placeOf } = require("../../world/LastClick");

const BOLOGA_UNLOCK_COST = 75000;

// Normal-world rev 243, af6afa0d78294779aa9b7d8bdf23f8a5: Golovanova planting and
// item-on-plot watering at 322/325 and 329/332, digging fruit at 825/832.
// The 15 is a client sequence/synth delay, not a movement lock in game ticks. Each watering also draws the
// can's water at height 92 (same recording, 325, 332, 1004).
const GOLOVANOVA_EFFECTS = { plantDelay: 15, plantSound: 2432, waterSound: 2446, waterGraphic: 410, waterHeight: 92, harvestAnimation: 830, harvestSound: 1470 };
/** A deposit at the sack, same recording at 4691. */
const DEPOSIT = { animation: 832, sound: 1859, delay: 10 };
/** How long the sack looks full after a deposit: 4692 to 4711, the recording's one complete sample. The player left with it full after 5360. */
const FULL_SACK_TICKS = 19;
/** Live's "busy": on for the swing of an action that waited after a walk (all 434 in the recording), never for a planting or a standing watering. */
const BUSY_VARBIT = 12393;
/** Every harvest's loot tracker entry (all 120, 1426 among them): the farm's source and Farming's category (Loot Tracker Hub plugin). */
const LOOT_SOURCE = 15, LOOT_CATEGORY = 11;
const CROPS = [
    { name: "Golovanova", level: 34, xp: 6, effects: GOLOVANOVA_EFFECTS, object: core.ObjectIdentifiers.GOLOVANOVA_SEEDLING },
    { name: "Bologano", level: 54, xp: 14, object: core.ObjectIdentifiers.BOLOGANO_SEEDLING },
    { name: "Logavano", level: 74, xp: 23, object: core.ObjectIdentifiers.LOGAVANO_SEEDLING },
];
/**
 * The farm door (rsprox 243/971002 t225-249 and t5367-5379, 243/976016 t1417-1442 and t5878-5889): the screen goes dark
 * with the opening sound, the player is through a tick later, and it lights up with the closing sound a tick after that.
 * `clear`: the ticks until the fade is gone and the player may act.
 */
const DOOR = { openSound: 62, closeSound: 60, entering: { soundDelay: 15, clear: 3, busyOn: 0, busyOff: 3 }, leaving: { soundDelay: 0, clear: 4, busyOn: 1, busyOff: 2 } };
const FADE = { target: (161 << 16) | 1, overlay: 174, script: 948, dark: [0, 255, 0, 0, 15], light: [0, 0, 0, 255, 50] };
/** Farmer Gricoller's question at the door, by the ids of its transcript's steps. */
const DOOR_TALK = { page: "Farmer Gricoller", variant: "when-entering-the-tithe-farm" };
const DOOR_STEPS = { noSeeds: "v6gyIF", enter: "olhsCK", expert: "WkemAG", decline: "RHuK67" };
/** His and the player's faces there (t227, t237, t241). */
const DOOR_FACES = [[/^Hey, young /, 555], [/^I'm an expert/, 567], [/^Alright, young /, 611]];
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
/** How the seed table offers a crop. */
const seedChoice = ({ name, level }) => `${name} seed (level ${level})`;
const OUTSIDE_DOOR = { x: 1804, y: 3501, z: 0 };
/**
 * The plot in the south alcove, from the cache map (planted in the same recording at 1143). generate-farming-data.ts keeps
 * only plots from y 3485 up, so farming-data.json lacks it; regenerating that file today would change crop timings too.
 */
const ALCOVE_PLOT = { x: 1820, y: 3482, z: 0, shape: 10, face: 0 };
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
function showCrop(player) {
    const crop = CROPS.findIndex(c => player.getInventory().contains(Data.itemId(c.name + " seed"))
        || player.getInventory().contains(Data.itemId(c.name + " fruit")));
    // Cache script1195 renders the fruit icon and existing batch/points varbits.
    player.getPacketSender().sendVarbit(4901, crop + 1);
}
function showOverlay(player) {
    showCrop(player);
    player.getPacketSender().sendSubInterface(core.CacheDefinitions.getComponentId("toplevel_osrs_stretch:overlay_hud"),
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
    for (const base of [...Data.CACHE.scenery.filter(p => p.id === core.ObjectIdentifiers.TITHE_PATCH && p.y >= 3485), ALCOVE_PLOT]) plots.set(`${base.x}:${base.y}`, { base });
    GAMES.set(player, { area, plots, sacks: new Map() });
    sync(player);
}
/** The farm counts as visited: the minigame teleport opens (MinigameTeleports.plugin.js). */
function markEntered(player) {
    player.getPacketSender().sendVarbit(4909, 1);
    core.PluginManager.emitCustomEvent("tithe-farm:entered", { player });
}
/** Puts loc `id` on a tile of the run's own area, in place of the area's `old` one there. */
function place(game, old, id, location, shape, face) {
    if (old) {
        core.ObjectManager.deregister(old, false);
        game.area.detach(old);
    }
    const object = new core.GameObject(id, location, shape, face, game.area);
    core.ObjectManager.register(object, true);
    return object;
}
function redraw(game, plot) {
    const p = plot.plant;
    const id = !p ? core.ObjectIdentifiers.TITHE_PATCH : CROPS[p.crop].object + (p.stage === 3 ? 9 : p.stage * 3 + (p.dead ? 2 : p.watered ? 1 : 0));
    if (plot.object?.getId() === id) return;
    const b = plot.base;
    plot.object = place(game, plot.object, id, new core.Location(b.x, b.y, b.z), b.shape, b.face);
}
/** The farm has three sacks, each full on its own: `game.sacks` holds the used ones by tile. */
function sackKey(object) { return `${object.getLocation().getX()}:${object.getLocation().getY()}`; }
/** Shows a sack full or empty again, for everyone in the run's own area as live's zone packet does. */
function showSack(game, sack, id) {
    const { object } = sack;
    if (object.getId() === id) return;
    sack.object = place(game, object.getPrivateArea() === game.area ? object : null, id, object.getLocation().clone(), object.getType(), object.getFace());
}
/** The sack turns full as a deposit lands; another deposit meanwhile starts the time again (ours: not recorded). */
function fillSack(game, object) {
    const key = sackKey(object), sack = game.sacks.get(key) ?? { object };
    game.sacks.set(key, sack);
    sack.filledAt = core.World.getProcessCycle();
    showSack(game, sack, core.ObjectIdentifiers.SACK_17);
}
/** Busy goes off unless an open screen (PacketSender.setBusyModal) holds it too; closing that one sends it. */
function clearBusy(player, game) {
    if (!game.busyShown) return;
    game.busyShown = false;
    game.box = undefined;
    const sender = player.getPacketSender();
    if (!sender.isBusyModal()) sender.sendVarbit(BUSY_VARBIT, 0);
}
function titheLogin({ player }) {
    if (!inField(player)) return;
    markEntered(player);
    enter(player);
    showOverlay(player);
}
function titheLogout({ player }) {
    const game = GAMES.get(player);
    if (!game) return;
    GAMES.delete(player);
    clearBusy(player, game);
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
    player.getPacketSender().sendVarbit(4901, 0);
}
/** Players on their way through the door. */
const crossing = new WeakSet();
function fade(player, args) {
    player.getPacketSender().sendSubInterface(FADE.target, FADE.overlay, 1, { postScripts: [{ scriptId: FADE.script, args }] });
}
/** Through the door in the dark: `through` moves the player, unless a death or a teleport took them first, and `done` runs as they may act again. */
function cross(player, { soundDelay, clear, busyOn, busyOff }, through, done) {
    const there = staying(player), sender = player.getPacketSender(), movement = player.getMovementQueue();
    // Ticks into the crossing; off only if no open screen holds it, as clearBusy does.
    const busy = (value) => { if (value || !sender.isBusyModal()) sender.sendVarbit(BUSY_VARBIT, value); };
    crossing.add(player);
    movement.setBlockMovement(true).reset();
    if (busyOn === 0) busy(1);
    fade(player, FADE.dark);
    sender.sendSound(DOOR.openSound, 1, soundDelay);
    Patches.after(player, 1, () => {
        if (there()) through();
        if (busyOn === 1) busy(1); // after the move, which ends the run and clears it
    });
    Patches.after(player, 2, () => {
        sender.sendSound(DOOR.closeSound, 1, 0);
        if (busyOff === 2) busy(0);
        fade(player, FADE.light);
    });
    Patches.after(player, clear, () => {
        crossing.delete(player);
        if (busyOff === clear) busy(0);
        if (!taken(player)) movement.setBlockMovement(false); // a death or a teleport lets go itself
        if (sender.isSubInterfaceOpen(FADE.overlay)) sender.closeSubInterface(FADE.target);
        done?.();
    });
}
function enterByDoor(player) {
    markEntered(player);
    showCrop(player);
    cross(player, DOOR.entering, () => {
        enter(player);
        player.moveTo(new core.Location(1806, 3501, 0));
        const fertiliser = Data.itemId("Gricoller's fertiliser");
        if (!player.getInventory().contains(fertiliser)) Patches.give(player, fertiliser);
    }, () => { if (GAMES.has(player)) showOverlay(player); });
}
/** Live asks nothing, and the run's seeds, fruit and fertiliser are gone outside. Ours: they go with the move, a tick or two early. */
function leaveByDoor(player) {
    closeOverlay(player);
    cross(player, DOOR.leaving, () => {
        leave(player);
        player.moveTo(new core.Location(OUTSIDE_DOOR.x, OUTSIDE_DOOR.y, OUTSIDE_DOOR.z));
    });
}
const holdsSeeds = (player) => CROPS.some(c => player.getInventory().contains(Data.itemId(c.name + " seed")));
const atDoorTalk = (event) => event.playing?.page === DOOR_TALK.page && event.playing.variant === DOOR_TALK.variant;
/** Whether Gricoller stops a player at the door for want of seeds; null for any other condition. */
function doorCondition(event) {
    return atDoorTalk(event) && event.stepId === DOOR_STEPS.noSeeds ? !holdsSeeds(event.player) : null;
}
function doorLine(event) {
    if (!atDoorTalk(event)) return;
    const face = DOOR_FACES.find(([line]) => line.test(event.text));
    if (face) event.expression = face[1];
}
/** The answers that end his question. Ours: "I don't want to do this anymore." just closes it, as no reply is known. */
function doorAnswer(event) {
    const { player, stepId } = event;
    if (!atDoorTalk(event)) return;
    if (stepId !== DOOR_STEPS.enter && stepId !== DOOR_STEPS.expert && stepId !== DOOR_STEPS.decline) return;
    event.handled = true;
    event.end = true;
    if (stepId === DOOR_STEPS.decline) return;
    if (stepId === DOOR_STEPS.expert) scoreFor(player).expert = true;
    if (staying(player)() && isThere(player, placeOf(event)) && holdsSeeds(player) && !crossing.has(player)) enterByDoor(player);
}
function titheProcess({ player }) {
    const game = GAMES.get(player);
    if (!game) return;
    if (!inField(player) || player.getArea() !== game.area) { leave(player); return; }
    for (const plot of game.plots.values()) if (plot.plant) {
        if (Model.advanceTithe(plot.plant, Date.now())) plot.plant = undefined;
        redraw(game, plot);
    }
    for (const sack of game.sacks.values()) if (core.World.getProcessCycle() - sack.filledAt >= FULL_SACK_TICKS) showSack(game, sack, core.ObjectIdentifiers.SACK_16);
    if (game.box && player.getDialogueManager().getCurrent() !== game.box) clearBusy(player, game);
}
/**
 * Watering, harvesting and depositing wait live's arrive delay (ArriveDelay.js): after a walk they swing two ticks after
 * the last step, and at once for a player already standing there (recorded for watering only). Planting never waits: one tick after the last step
 * (same recording: a harvest steps at 1423 and swings at 1425, a planting steps at 328 and swings at 329).
 * `action` learns whether it waited.
 */
function onArrival(player, game, action) {
    let waited = false;
    afterArrival(core, player, () => {
        titheProcess({ player });
        if (GAMES.get(player) === game && !game.busy) action(waited);
    });
    waited = true;
}
/**
 * The tick after a plant, water, harvest or deposit swing, when live changes the plot or sack and hands over what it gave
 * (recording above: 322/323, 325/326, 1425/1426, 4691/4692). The farm takes no other click until then; nothing lands
 * once the run is over or the player is dying. After a walk (`waited`) the busy varbit is on from the swing to the
 * landing (520/521, 1425/1426, 5359/5360), or until the box the action opened and returns has closed (4691/4693).
 */
function land(player, game, waited, action) {
    game.busy = true;
    if (waited) {
        game.busyShown = true;
        player.getPacketSender().sendVarbit(BUSY_VARBIT, 1);
    }
    Patches.after(player, 1, () => {
        game.busy = false;
        if (GAMES.get(player) !== game) return;
        if (player.isDyingReturn() || player.getHitpoints() <= 0) { clearBusy(player, game); return; }
        const box = action();
        if (box && game.busyShown) game.box = box;
        else clearBusy(player, game);
    });
}
function water(player, game, plot, waited, id, slot) {
    const plant = plot.plant;
    if (!plant || plant.dead || plant.watered || plant.stage === 3) return;
    const used = id === undefined ? undefined : core.CacheDefinitions.getItem(id).name;
    if (!Patches.water(player, id, slot)) return;
    const effects = CROPS[plant.crop].effects;
    if (effects && /^Watering can\([1-8]\)$/.test(used ?? "")) {
        player.getPacketSender().sendSound(effects.waterSound, 1, 0);
        player.performGraphic(core.Graphic.atHeight(effects.waterGraphic, effects.waterHeight));
    }
    land(player, game, waited, () => {
        if (!plant.dead) plant.watered = true;
        redraw(game, plot);
    });
}
function harvest(player, game, plot, waited) {
    const plant = plot.plant;
    if (plant?.stage !== 3) return;
    const crop = CROPS[plant.crop], fruit = Data.itemId(crop.name + " fruit"), inventory = player.getInventory();
    if (inventory.isFull() && !inventory.contains(fruit)) { inventory.full(); return; }
    const effects = crop.effects;
    player.performAnimation(new core.Animation(effects?.harvestAnimation ?? 2282));
    if (effects) player.getPacketSender().sendSound(effects.harvestSound, 1, 0);
    land(player, game, waited, () => {
        // Content may change a harvest's fruit and XP ("tithe-farm:pick", a league relic's tenfold yield).
        const pick = { player, crop: crop.name, amount: 1, experience: crop.xp };
        core.PluginManager.emitCustomEvent("tithe-farm:pick", pick);
        const amount = Math.max(1, pick.amount | 0);
        if (!Patches.give(player, fruit, amount)) return;
        plot.plant = undefined;
        redraw(game, plot);
        core.PluginManager.emitCustomEvent("loot-tracker:add", { player, source: LOOT_SOURCE, category: LOOT_CATEGORY, items: [[fruit, amount]] });
        Patches.award(player, pick.experience);
        core.PluginManager.emitCustomEvent("farming:success", { player, petBase: TANGLEROOT_BASE_DENOMINATOR });
    });
}
function deposit(player, game, sack, waited) {
    if (!CROPS.some(c => player.getInventory().contains(Data.itemId(c.name + " fruit")))) { player.sendMessage("You have no fruit to deposit."); return; }
    player.performAnimation(new core.Animation(DEPOSIT.animation, DEPOSIT.delay));
    player.getPacketSender().sendSound(DEPOSIT.sound, 1, DEPOSIT.delay);
    land(player, game, waited, () => {
        const crop = CROPS.find(c => player.getInventory().contains(Data.itemId(c.name + " fruit")));
        if (!crop) return;
        const score = scoreFor(player), fruit = Data.itemId(crop.name + " fruit");
        const result = Model.titheDeposit(score.score, player.getInventory().getAmount(fruit), crop.xp);
        player.getInventory().deleteNumber(fruit, result.count);
        score.score = result.score;
        fillSack(game, sack);
        const award = { player, minigame: "tithe-farm", points: result.points };
        core.PluginManager.emitCustomEvent("minigame:points", award);
        score.points = Math.min(16000, score.points + award.points);
        sync(player);
        if (result.bonus) player.sendMessage("You receive a bonus for harvesting fruit from at least 75 seeds.");
        if (result.score === 0) player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.ItemStatementDialogue(0, fruit,
            "The farmer empties the fruit sack as it's filled with 100 fruit, and provides you with a bonus 2 points.")));
        Patches.award(player, result.xp);
        player.getSkillManager().addExperiences(core.Skill.FARMING, result.bonus);
        return result.score === 0 ? player.getDialogueManager().getCurrent() : undefined;
    });
}
function plant(player, game, plot, crop, seed) {
    const { name, level, effects } = CROPS[crop], inventory = player.getInventory();
    if (!Patches.hasLevel(player, level, "tithe") || !Patches.requireTool(player, "Seed dibber")) return;
    player.performAnimation(new core.Animation(2291, effects?.plantDelay ?? 0));
    if (effects) player.getPacketSender().sendSound(effects.plantSound, 1, effects.plantDelay);
    land(player, game, false, () => {
        if (!inventory.contains(seed)) return;
        // Content may keep the seed or keep the crop from dying ("tithe-farm:plant-rules", a league relic).
        const rules = { player, crop: name, keepSeed: false, undying: false };
        core.PluginManager.emitCustomEvent("tithe-farm:plant-rules", rules);
        if (rules.keepSeed !== true) inventory.deleteNumber(seed, 1);
        plot.plant = { crop, stage: 0, watered: false, dead: false, fertilized: false, undying: rules.undying === true, nextAt: Date.now() + Model.MINUTE };
        redraw(game, plot);
        // `tithe-farm:planted` { player, crop }: "Golovanova", "Bologano" or "Logavano" (a league's "Plant 100 ... seeds").
        core.PluginManager.emitCustomEvent("tithe-farm:planted", { player, crop: name });
        player.getPacketSender().sendVarbit(4901, crop + 1);
        if (name === "Logavano") {
            core.PluginManager.emitCustomEvent("diary:task", { player, diary: "kourend", task: "plant-some-logavano-seeds-at-the-tithe-farm" });
        }
    });
}
/**
 * Normal worlds, rsprox 243/971002 t204-t219 and 243/976016 t1391-t1406: the table's question, the amount prompt, then on
 * the answer the arm out and a box without its "Click here to continue", and a tick later the seeds with the box's button.
 */
const SEED_TABLE = { question: "What kind of crop will you grow?", amount: "How many seeds would you like to take? (1-10000)", taken: "You grab some seeds.", animation: 832, delay: 10 };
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
        if (count <= 0) return;
        if (player.getInventory().isFull() && !player.getInventory().contains(seed)) { player.getInventory().full(); return; }
        player.performAnimation(new core.Animation(SEED_TABLE.animation, SEED_TABLE.delay));
        core.ItemStatementDialogue.send(player, seed, SEED_TABLE.taken, false);
        Patches.after(player, 1, () => {
            if (Patches.give(player, seed, count)) player.getDialogueManager().startDialogues(
                new core.DialogueChainBuilder().add(new core.ItemStatementDialogue(0, seed, SEED_TABLE.taken)));
        });
    } };
    player.setEnteredAmountAction(action);
    player.getPacketSender().sendEnterAmountPrompt(SEED_TABLE.amount);
}
function titheObject(event) {
    const { player, object } = event;
    const id = object.getId();
    if (id === core.ObjectIdentifiers.FARM_DOOR) {
        event.handled = true;
        if (crossing.has(player)) return;
        if (inField(player)) leaveByDoor(player);
        // Wiki (Tithe Farm; Farming): boosts can be used, but must last until the seeds are planted.
        else if (!Patches.hasLevel(player, 34, "tithe", "You need level 34 Farming to enter.")) return;
        else if (scoreFor(player).expert && holdsSeeds(player)) enterByDoor(player);
        else core.PluginManager.emitCustomEvent("npc-dialogue:start", { player, npcId: core.CacheDefinitions.getNpcId("hosidius_tithe_farmer"), variant: DOOR_TALK, exact: true });
        return;
    }
    if (id === core.ObjectIdentifiers.SEED_TABLE) {
        event.handled = true;
        Patches.choose(player, [...CROPS.map(c => [seedChoice(c), () => {
            if (seedTableRefused(player, c, object)) return;
            askSeedAmount(player, c, object);
        }]), ["Nothing", () => {}]], 0, SEED_TABLE.question);
        return;
    }
    const game = GAMES.get(player);
    if (!game) return;
    if ([core.ObjectIdentifiers.SACK_16, core.ObjectIdentifiers.SACK_17].includes(id)) {
        event.handled = true;
        // A click sent for the sack as it looked before is ignored: 4692's second click left the last 5 fruit in the pack.
        if (id !== (game.sacks.get(sackKey(object))?.object.getId() ?? core.ObjectIdentifiers.SACK_16)) return;
        if (!game.busy) onArrival(player, game, waited => deposit(player, game, object, waited));
        return;
    }
    const plot = game.plots.get(`${event.location.x}:${event.location.y}`);
    if (!plot) return;
    event.handled = true;
    titheProcess({ player });
    const state = plot.plant;
    if (!state || game.busy) return;
    if (state.dead) { if (Patches.requireTool(player, "Spade")) { plot.plant = undefined; player.performAnimation(new core.Animation(830)); } }
    else if (state.stage === 3) onArrival(player, game, waited => harvest(player, game, plot, waited));
    else if (!state.watered) onArrival(player, game, waited => water(player, game, plot, waited));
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
    if (game.busy) return;
    if (crop >= 0 && !plot.plant) {
        plant(player, game, plot, crop, id);
    } else if (plot.plant && id === Data.itemId("Spade")) {
        plot.plant = undefined; player.performAnimation(new core.Animation(830));
    } else if (plot.plant && !plot.plant.dead && plot.plant.stage < 3) {
        if (id === Data.itemId("Gricoller's fertiliser") && !plot.plant.fertilized) {
            plot.plant.fertilized = true;
            plot.plant.nextAt = Date.now() + Math.max(0, plot.plant.nextAt - Date.now()) / 2;
            player.performAnimation(new core.Animation(2283));
        } else if (!plot.plant.watered && /watering can|Gricoller's can/i.test(core.CacheDefinitions.getItem(id).name)) {
            onArrival(player, game, waited => water(player, game, plot, waited, id, event.itemSlot));
        }
    }
    redraw(game, plot);
}
function titheItemOnNpc(event) {
    if ((event.definition ?? event.target.getDefinition())?.getName() !== "Farmer Gricoller") return;
    const reward = Rewards.outfitRefund(event.itemId);
    if (!reward) return;
    const { player } = event, refund = Math.floor(reward.cost * 0.8);
    const item = player.getInventory().forSlot(event.slot), farm = Patches.farmFor(player), score = scoreFor(player);
    if (!item || item.getId() !== event.itemId || item.getMeta()) return;
    event.handled = true;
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

Object.assign(module.exports, { CROPS, FIELD, ALCOVE_PLOT, OUTSIDE_DOOR, seedChoice, scoreFor, graveOutside, titheLogin, titheLogout, titheProcess, titheObject, titheItem, titheItemOnNpc, titheNpc, titheDialogueAction,
    doorCondition, doorLine, doorAnswer });
