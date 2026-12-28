const core = require("./Core.Farming");
const Data = require("./Data.Farming");
const Model = require("./Model.Farming");
const Services = require("./Services.Farming");
const Spells = require("./Spells.Farming");
const Geomancy = require("./Geomancy.Farming");
const Tithe = require("./Tithe.Farming");
const Rewards = require("./Rewards.Farming");
const Guild = require("./Guild.Farming");
const Vault = require("./Vault.Farming");
const SeedBox = require("./SeedBox.Farming");
const Hespori = require("./Hespori.Farming");
const { UNSAFE_DEATH_EVENT } = require("../../world/gravestones/Extras.Gravestones");
const { heldNotice } = require("../../bosses/itemretrieval/Service.ItemRetrieval");
const Commands = require("./Commands.Farming");
const Redwood = require("./Redwood.Farming");
const Charcoal = require("./Charcoal.Farming");
const Tools = require("./Tools.Farming");
const Gardeners = require("./Gardeners.Farming");
const { pauseForLevelUp, actionInterval, actionExperience, recipeItemFacts, recipeOutput, recipeGranted, giveRecipeBonus } = require("../SkillActions");
const { ignoreInputWhenDue } = require("../../objects/ArriveDelay");

const FARM_ATTRIBUTE = "farming:state";
const GROWTH_MULTIPLIER_CONFIG = "Farming:growthMultiplier";
/** Making and placing a scarecrow (Wiki, Scarecrow). */
const SCARECROW_LEVEL = 23;
const PICKUP_TABLE_ANIMATION = 832; // human_pickuptable
const SCARECROW_SOUND = 2584; // hay sack fill and spear step (rsprox captures)
const HAY_SACK_SOUND_DELAY = 10;
const TROLL_HERB_PATCH = Data.CACHE.patches.find(p => p.type === "HERB" && p.x === 2826 && p.y === 3694 && p.z === 0);
const FALADOR_FARM_PATCHES = new Set(Data.CACHE.patches.filter(p => p.z === 0
    && ["ALLOTMENT", "FLOWER", "HERB"].includes(p.type)
    && p.x >= 3050 && p.x <= 3058 && p.y >= 3303 && p.y <= 3311).map(Data.patchKey));
// Rev 241 seq gamevals: farming_raking, farming_seed_dibbing(_nodib), human_dig, farming_trowel_shortdig,
// farming_watering, picking_low/high, farming_pick_mushroom, farming_pour_water, farming_plant_cure,
// pruning_mid_high. Which one each action plays, and its sound, follow rsprox captures (docs/farming.md).
/** Gricoller's can's doses of water (item meta, as Rewards.Farming saves it). */
const GRICOLLER_WATER_META = "farming:water";
const ANIM = { RAKE: 2273, PLANT: 2291, PLANT_BARE_HANDED: 10721, SAPLING: 830, FILL_POT: 11121, WATER: 2293, DIG: 830,
    PICK_LOW: 2282, PICK_HIGH: 2280, PICK_MUSHROOM: 2292, COMPOST: 2283, CURE: 2288, PRUNE: 2275, PRUNE_BRANCH: 2277,
    TROWEL_DIG: 2272 };
const SOUND = { PRUNE_BRANCH: 2440, RAKE: 2442, PLANT: 2432, DIG: 1470, PICK: 2437, PICK_HERB: 2581, COMPOST: 2427, CRYSTAL_SHATTER: 2541,
    SALTPETRE: 2433 };
// Rev 241 gameval human_pickuptable; rsprox recording 1858 pairs it with sound 2441.
const FILL_BIN_ANIMATION = 832;
const FILL_BIN_SOUND = 2441;
// Player -> queued rake/harvest/clear/bin work, stepped every tick by the farming task.
const WORK = new Map();
// Player -> actions due on a later farming tick (a seed, compost or pot already used on the click).
// They finish even if the player walks off, and run at once on logout so nothing is lost.
const PENDING = new Map();
let workTick = 0;
let pluginApi;
// How each patch is named in its lines ("You treat the tree patch with compost.").
const PATCH_NOUNS = { ALLOTMENT: "allotment", HERB: "herb patch", FLOWER: "flower patch", HOPS: "hops patch",
    BUSH: "bush patch", TREE: "tree patch", FRUIT_TREE: "fruit tree patch", HARDWOOD_TREE: "hardwood tree patch",
    SPIRIT_TREE: "spirit tree patch", CALQUAT: "calquat tree patch", CACTUS: "cactus patch", MUSHROOM: "bittercap mushroom patch",
    BELLADONNA: "belladonna patch", ANIMA: "anima patch", HESPORI: "hespori patch", REDWOOD: "redwood patch",
    CRYSTAL_TREE: "crystal tree patch", SEAWEED: "seaweed patch", CELASTRUS: "celastrus patch", GRAPES: "grapevine patch", CORAL: "coral patch" };
const TREE_TYPES = new Set(["TREE", "FRUIT_TREE", "HARDWOOD_TREE", "CALQUAT", "SPIRIT_TREE", "CELASTRUS", "REDWOOD", "CRYSTAL_TREE"]);
// How a grown crop is picked: the animation (with its sound) every three ticks, the produce `delay`
// ticks later, and the lines said. Types not listed pick with the low pick and no line.
const PICKS = {
    ALLOTMENT: { anim: ANIM.DIG, sound: SOUND.DIG, delay: 1, begin: true },
    HOPS: { anim: ANIM.DIG, sound: SOUND.DIG, delay: 1, begin: true },
    HERB: { anim: ANIM.PICK_LOW, resultSound: SOUND.PICK_HERB, delay: 1, begin: true },
    FRUIT_TREE: { anim: ANIM.PICK_HIGH, pickSound: SOUND.PICK, delay: 2, each: true },
    MUSHROOM: { anim: ANIM.PICK_MUSHROOM, sound: SOUND.PICK, delay: 2, each: "a Bittercap mushroom" },
    BELLADONNA: { anim: ANIM.PICK_LOW, sound: SOUND.PICK, delay: 3, each: "some Deadly Nightshade" },
    FLOWER: { anim: ANIM.PICK_MUSHROOM, sound: SOUND.PICK, delay: 3 },
};
const PICK_PERIOD = 3;
const RAKE_PERIOD = 4;
const CLEAR_TICKS = 5;
/** A stump that regrew while being dug (rsprox.net local 1000118, gamemessage). */
const STUMP_REGROWN = "You are too late - the tree has already regrown.";
/** settings_farming_dig_disable_warning: All Settings "Warning on digging up a farming patch" off. */
const DIG_WARNING_DISABLED_VARBIT = 17797;
const COMPOST_NAMES = ["", "compost", "supercompost", "ultracompost"];
/** Farming XP for each bucket of sulphurous fertiliser on a vine (rsprox 4223 rev 238, world 367, ticks 2227, 2455, 2480). */
const SULPHUROUS_XP = 22;
/** The vine's lines ask for saltpetre and a trowel together (rsprox 4223 rev 238, world 367, tick 2113). */
const VINE_NEEDS_SALTPETRE = "You can treat the patch by digging saltpetre into it with<br>a trowel.";
const RENDERED = new WeakMap();
const LLETYA_FRUIT_PATCH = Data.CACHE.patches.find(p => p.type === "FRUIT_TREE" && p.x === 2346 && p.y === 3161 && p.z === 0);
// A patch can be visible from its own 64-tile region or one of its neighbours.
// The charcoal furnaces draw on two of the patches' varbits, so they are looked up with them.
const PATCHES_BY_REGION = new Map();
const HARMONY_HERB_PATCH = Data.CACHE.patches.find(p => p.type === "HERB" && p.x === 3789 && p.y === 2837 && p.z === 0);
for (const patch of [...Data.CACHE.patches, ...Charcoal.FURNACES]) {
    const rx = Math.floor((Data.patchMinX(patch) + patch.maxX) / 128), ry = Math.floor((Data.patchMinY(patch) + patch.maxY) / 128);
    for (let x = rx - 1; x <= rx + 1; x++) {
        for (let y = ry - 1; y <= ry + 1; y++) {
            for (const z of patch.type === "REDWOOD" ? [patch.z, patch.z + 1, patch.z + 2] : [patch.z]) {
                const key = `${x}:${y}:${z}`;
                if (!PATCHES_BY_REGION.has(key)) PATCHES_BY_REGION.set(key, []);
                PATCHES_BY_REGION.get(key).push(patch);
            }
        }
    }
}

function farmFor(player) {
    let farm = player.getAttribute(FARM_ATTRIBUTE);
    if (!farm) {
        farm = { offset: Math.floor(Math.random() * 31) * Model.MINUTE, patches: {}, tools: {}, autoWeed: false };
        player.setAttribute(FARM_ATTRIBUTE, farm);
    }
    // "farming:player-growth-rate": a league's farming ticks come every minute, not five, for its characters only.
    const own = { player, rate: 1 };
    core.PluginManager.emitCustomEvent("farming:player-growth-rate", own);
    Model.setPlayerGrowthRate(own.rate);
    Model.applyGrowthRate(farm, Date.now());
    return farm;
}

/** Synchronous crop snapshots for other content; never exposes mutable farm state. */
function queryPatches(event) {
    const farm = farmFor(event.player);
    // Use the normal maturity path so queries cannot bypass Overgrown harvest/replant.
    advanceFarm(event.player);
    event.patches = Data.CACHE.patches.flatMap(patch => {
        const state = farm.patches[Data.patchKey(patch)];
        return state?.crop ? [{ x: patch.x, y: patch.y, z: patch.z, type: patch.type,
            crop: state.crop, status: state.status, plantedAt: state.plantedAt }] : [];
    });
}


function retrievalItems(request) {
    for (const {id: itemId, amount} of request.player.getAttribute(FARM_ATTRIBUTE)?.deathbank ?? [])
        request.items.push({itemId, amount});
}
/** The Items Kept on Death screen while Arno holds something from the Hespori's cave. */
function deathNotice({ player, held }) {
    if (player.getAttribute(FARM_ATTRIBUTE)?.deathbank?.length > 0) held.push(heldNotice());
}
function stateFor(player, patch) {
    const farm = farmFor(player);
    return farm.patches[Data.patchKey(patch)] ??= Model.emptyPatch(Date.now(), farm, ["GRAPES", "CORAL", "SEAWEED"].includes(patch.type) ? 0 : 3);
}
function hasTool(player, name) {
    const id = Data.itemId(name);
    return player.getInventory().contains(id) || player.getEquipment().contains(id);
}
function requireTool(player, name, refusal = `You need a ${name.toLowerCase()} to do that.`) {
    if (name === "Seed dibber" && farmFor(player).barbarian?.planting === 3) return true;
    if (hasTool(player, name)) return true;
    player.sendMessage(refusal);
    return false;
}
function spam(player, text) { player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, text); }
function sound(player, id) { if (id) player.getPacketSender().sendSound(id, 1, 0); }
const article = (noun) => `${/^[aeiou]/i.test(noun) ? "an" : "a"} ${noun}`;
const patchNoun = (patch) => PATCH_NOUNS[patch.type] ?? `${patch.type.toLowerCase().replace(/_/g, " ")} patch`;
/** Runs `action` `ticks` farming ticks from now (see PENDING). */
function after(player, ticks, action) {
    if (!PENDING.has(player)) PENDING.set(player, []);
    PENDING.get(player).push({ at: workTick + ticks, action });
}
function runPending(player, all = false) {
    const queue = PENDING.get(player);
    if (!queue) return;
    for (const entry of queue.filter(entry => all || entry.at <= workTick)) {
        queue.splice(queue.indexOf(entry), 1);
        // The growth rate is module state set as a farm is read: read this player's before their delayed action runs.
        farmFor(player);
        entry.action();
    }
    if (!queue.length) PENDING.delete(player);
}
/** The full Farmer's outfit in the equipment effects panel (enum 3047). */
const FARMER_SET_TEXT = 19;

/** Each Farmer's outfit piece, whether it is worn, with its share of the XP bonus. */
function farmerPieces(player) {
    const worn = new Set(player.getEquipment().getItems().map(i => core.CacheDefinitions.getItem(i.getId()).name));
    return [[worn.has("Farmer's strawhat"), 0.004],
        [worn.has("Farmer's jacket") || worn.has("Farmer's shirt"), 0.008],
        [worn.has("Farmer's boro trousers"), 0.006], [worn.has("Farmer's boots"), 0.002]];
}

function addFarmerSetText(request) {
    const player = request?.player;
    if (core && player?.getEquipment && farmerPieces(player).every(([equipped]) => equipped)) request.setTexts?.push(FARMER_SET_TEXT);
}

function award(player, xp, patch) {
    // Keep the server's configured XP rate; the table contains unmultiplied OSRS XP.
    const pieces = farmerPieces(player);
    const bonus = pieces.reduce((total, [equipped, boost]) => total + (equipped ? boost : 0), 0) + (pieces.every(([equipped]) => equipped) ? 0.005 : 0);
    // https://oldschool.runescape.wiki/w/South_Falador_Farm: Medium Diary, all four patches.
    const diary = { player, diary: "falador", tier: "medium", complete: false };
    if (patch && FALADOR_FARM_PATCHES.has(Data.patchKey(patch))) core.PluginManager.emitCustomEvent("diary:is-complete", diary);
    const adjusted = patch?.type === "HERB" ? actionExperience(core.PluginManager, player, "FARMING", null, xp) : xp;
    player.getSkillManager().addExperiences(core.Skill.FARMING, adjusted * (diary.complete === true ? 1.1 : 1) * (1 + bonus));
}
function give(player, id, count = 1) {
    const inventory = player.getInventory();
    const stackable = core.CacheDefinitions.getItem(id).stackability !== 0;
    if ((!stackable && inventory.getFreeSlots() < count) || (stackable && (inventory.getAmount(id) + count > 2147483647 || inventory.isFull() && !inventory.contains(id)))) {
        inventory.full();
        return false;
    }
    inventory.addItem(new core.Item(id, count));
    return true;
}
const farmingMenus = new WeakMap();
function choose(player, entries, page = 0, title = undefined) {
    const shown = entries.slice(page * 4, page * 4 + 4);
    if (!shown.length) return;
    if (entries.length > 4) shown.push(["More options", () => choose(player, entries, (page + 1) * 4 >= entries.length ? 0 : page + 1, title)]);
    if (shown.length === 1) shown.push(["Cancel", () => {}]);
    // Generic legacy dialogue callbacks do not identify the widget that sent them.
    // Keep the action private to the exact-widget adapter below instead.
    const menu = new core.OptionDialogue(0, null, ...shown.map(([text]) => text));
    if (title) menu.setTitle(title);
    farmingMenus.set(menu, option => {
        // Native option resumes are one-based, including the fifth pagination choice.
        const number = Number(option);
        if (!Number.isInteger(number) || !shown[number - 1]
            || player.getDialogueManager().getCurrent() !== menu
            || !player.getPacketSender().isChatboxInterface(core.OptionDialogue.OPTIONS_WIDGET_ID >>> 16)
            || player.busy()) return;
        farmingMenus.delete(menu);
        player.getPacketSender().sendInterfaceRemoval();
        shown[number - 1][1]();
    });
    player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(menu));
}
function farmingOptionClick(event) {
    const menu = event.player.getDialogueManager().getCurrent();
    const select = farmingMenus.get(menu);
    if (event.buttonId !== core.OptionDialogue.OPTIONS_WIDGET_ID || !select) return;
    // Handle both resume and widget inputs before the legacy button fallback changes their index.
    event.handled = true;
    select(event.slot === undefined || event.slot === -1 ? event.action : event.slot);
}
function clearPatch(player, patch) {
    const state = stateFor(player, patch);
    if (state.status === "dead") awardPendingPlantExperience(player, patch, state);
    if (patch.type === "REDWOOD") redwoodRegrowth.delete(player);
    const farm = farmFor(player);
    farm.patches[Data.patchKey(patch)] = Model.emptyPatch(Date.now(), farm);
    syncPatch(player, patch);
}
function awardPendingPlantExperience(player, patch, state = stateFor(player, patch)) {
    const crop = Data.CROPS.get(state.crop);
    if (!crop || state.plantExperiencePending === false) return false;
    const pending = state.plantExperiencePending === true
        || (state.plantExperiencePending === undefined && crop.type === "HERB");
    if (!pending) return false;
    award(player, crop.plant, patch);
    state.plantExperiencePending = false;
    return true;
}
function syncPatch(player, patch) {
    const state = stateFor(player, patch);
    const value = patch.type.includes("COMPOST") ? Services.binValue(patch, state) : Model.patchValue(patch, state);
    if (value === undefined) return;
    const sender = player.getPacketSender();
    let rendered = RENDERED.get(player);
    if (!rendered) RENDERED.set(player, rendered = new Map());
    if (rendered.get(Data.patchKey(patch)) === value && sender.getVarbit(patch.varbit) === value) return;
    // Every patch action ends here, so a changed patch reschedules its owner's next growth.
    if (tracked.has(player)) dirty.add(player);
    sender.sendVarbit(patch.varbit, value);
    if (patch.type === "REDWOOD") Redwood.refresh(player, patch);
    // The client rebuilds loc geometry on object updates, not varbit updates.
    // Use the actual map locs so multi-tile patches retain every shape/rotation.
    for (let x = Data.patchMinX(patch); x <= patch.maxX; x++) {
        for (let y = Data.patchMinY(patch); y <= patch.maxY; y++) {
            const object = core.MapObjects.get(patch.id, new core.Location(x, y, patch.z), player.getPrivateArea());
            if (!object) continue;
            sender.sendObjectRemoval(object);
            sender.sendObject(object);
        }
    }
    rendered.set(Data.patchKey(patch), value);
}
function findPatch(id, location) {
    return Data.CACHE.patches.find(p => p.id === id && p.z === location.z && location.x >= Data.patchMinX(p) && location.x <= p.maxX && location.y >= Data.patchMinY(p) && location.y <= p.maxY)
        ?? Data.CACHE.patches.find(p => p.type === "REDWOOD" && core.CacheDefinitions.getObject(id).transformVarbit === p.varbit
            && Math.abs(p.x - location.x) < 12 && Math.abs(p.y - location.y) < 12);
}
/** The axe Woodcutting would use (one the player has the level for), or null after the captured refusal. */
function requireAxe(player, patch) {
    const request = { player, itemId: null, axe: null };
    core.PluginManager.emitCustomEvent("woodcutting:axe", request);
    if (request.axe) return request.axe;
    // Captures word it two ways: tree patches "which ... woodcutting", fruit and crystal trees "that ... Woodcutting".
    player.sendMessage(Data.WOOD_TREES.has(patch.type)
        ? "You need an axe to chop down this tree.<br>You do not have an axe which you have the woodcutting level to use."
        : "You need an axe to chop down this tree.<br>You do not have an axe that you have the Woodcutting level to use.");
    return null;
}
function animate(player, animation) { player.performAnimation(new core.Animation(animation)); }
function gate(player) {
    if (PENDING.has(player)) return false;
    if (!player.getClickDelay().elapsedTime(600)) return false;
    player.getClickDelay().reset();
    return true;
}
function nearPatch(player, patch) {
    const loc = player.getLocation();
    return loc.getZ() === patch.z && loc.getX() >= Data.patchMinX(patch) - 16 && loc.getX() <= patch.maxX + 16 && loc.getY() >= Data.patchMinY(patch) - 16 && loc.getY() <= patch.maxY + 16;
}
// Captures: the rake swings two ticks after the click and every four after, each swing after the
// first pulling a weed. A harvest swings at once and every three ticks, the produce a few ticks later.
function startWork(player, patch, action) {
    const work = { patch, action, position: player.getLocation().clone(), swung: false, nextTick: workTick };
    if (action === "rake") {
        const state = stateFor(player, patch);
        if (state.crop || state.scarecrow || !state.weeds) return;
        if (!requireTool(player, "Rake", "You need a rake to weed a farming patch.")) return;
        work.nextTick = workTick + 2;
    } else {
        work.pick = canPick(player, patch);
        if (!work.pick) return;
        if (work.pick.begin) spam(player, `You begin to harvest the ${patchNoun(patch)}.`);
    }
    WORK.set(player, work);
    if (work.nextTick <= workTick) workStep(player, work);
}
/** Digs a patch clear: the dig twice, three ticks apart, then `finish` five ticks after the click. */
function startClear(player, patch, start, finish) {
    spam(player, start);
    WORK.set(player, { patch, action: "clear", position: player.getLocation().clone(), nextTick: workTick, digs: 0, finish });
    workStep(player, WORK.get(player));
}
function clearStep(player, work) {
    if (work.digs < 2) {
        animate(player, ANIM.DIG);
        sound(player, SOUND.DIG);
        work.nextTick = workTick + (++work.digs === 1 ? 3 : CLEAR_TICKS - 3);
        return true;
    }
    work.finish();
    return false;
}
/** The cycle each player last clicked (or used an item on) a compost bin, from its route event. */
const BIN_CLICK_CYCLE = new WeakMap();
/** The last bin loop each player started, kept so a click on the same loop can pick it back up. */
const LAST_BIN_WORK = new WeakMap();
let binIds = null;
function noteBinClick({ player, objectId }) {
    binIds ??= new Set(Data.CACHE.patches.filter(p => p.type.includes("COMPOST")).map(p => p.id));
    if (binIds.has(objectId)) BIN_CLICK_CYCLE.set(player, core.World.getProcessCycle());
}
/**
 * Captures (local 1000103, 1000105, 1000324, 1000343, 1000444, 1000448, 1000451; recording 1858):
 * a player who walks to the bin starts two ticks after arriving. One already standing at it
 * starts at once: an ingredient goes in with the animation on the click's tick and lands a tick
 * later (weeds two), compost is scooped a tick after the click. Every click cancels the loop
 * running before it; one on that same loop (same bin, action and item) whose next step is still
 * to come picks it back up where it was (a take's next scoop moved up to a tick after the click,
 * per the video on issue 6815), and one with another item starts at that step (Ours: no capture
 * clicks a bin mid-loop).
 */
function startBinWork(player, patch, input, action = "fill-bin") {
    const position = player.getLocation().clone();
    const last = LAST_BIN_WORK.get(player);
    // A loop paused by a level-up pop-up is never picked up: its pause would never clear.
    const running = last && last.patch === patch && last.input.bin === input.bin && last.nextTick > workTick
        && last.position.equals(position) && !last.levelUpPaused;
    const stood = BIN_CLICK_CYCLE.get(player) === core.World.getProcessCycle();
    BIN_CLICK_CYCLE.delete(player);
    if (running && last.action === action && last.input.id === input.id) {
        // Live (the reporter's video on issue 6815): a bucket used again while standing at the
        // bin scoops a tick later, as a first click does, so re-clicking every two ticks fills a
        // bucket every two ticks. A scoop already made still lands on its own tick (Ours: a click
        // between the scoop and its bucket keeps that bucket).
        if (stood && action === "take-bin" && !last.depositing) last.nextTick = Math.min(last.nextTick, workTick + 1);
        WORK.set(player, last);
        return;
    }
    const work = { patch, action, input, nextTick: workTick + 2, position, depositing: false };
    LAST_BIN_WORK.set(player, work);
    WORK.set(player, work);
    if (!stood) return;
    // Another item on a bin whose loop was still running starts at that loop's next step, so
    // switching items never beats the captured pace (Ours).
    if (running) { work.nextTick = last.nextTick; return; }
    if (action === "take-bin") work.nextTick = workTick + 1;
    else if (!fillBinStep(player, work)) WORK.delete(player);
}
function fillBinStep(player, work) {
    const { patch, input } = work;
    const inventory = player.getInventory();
    const bin = stateFor(player, patch).bin;
    const capacity = patch.type === "BIG_COMPOST" ? 30 : 15;
    if (bin !== input.bin || bin.closedAt || bin.open || bin.count >= capacity || !inventory.contains(input.id)) return false;
    // Captures: animate, deposit a tick later, then repeat both phases every two ticks. Weeds
    // all go in at once, two ticks after the animation (local 1000103 t712-716, 1000324 t2035-2042,
    // t6786-6788; Wiki, Weeds: "it will put all 15 weeds at once").
    const weeds = input.id === Data.itemId("Weeds");
    if (!work.depositing) {
        animate(player, FILL_BIN_ANIMATION);
        player.getPacketSender().sendSound(FILL_BIN_SOUND, 1, 0);
        work.depositing = true;
        work.nextTick = workTick + (weeds ? 2 : 1);
        return true;
    }
    const amount = weeds ? Math.min(inventory.getAmount(input.id), capacity - bin.count) : 1;
    inventory.deleteNumber(input.id, amount);
    bin.count += amount;
    if (input.superItem) bin.super += amount;
    if (input.tomato) bin.tomatoes += amount;
    bin.tier = bin.super === bin.count ? 2 : bin.tomatoes === bin.count ? 4 : 1;
    syncPatch(player, patch);
    if (weeds || bin.count >= capacity || !inventory.contains(input.id)) return false;
    work.depositing = false;
    work.nextTick = workTick + 1;
    return true;
}
function workStep(player, work) {
    if (player.getHitpoints() <= 0 || player.busy() || !player.getLocation().equals(work.position) || player.getMovementQueue().isMovings()) {
        WORK.delete(player);
        return;
    }
    if (work.levelUpPaused || workTick < work.nextTick) return;
    if (work.action === "fill-cans") {
        if (!fillNextCan(player, work)) WORK.delete(player);
        return;
    }
    let again;
    if (work.action === "fill-bin") again = fillBinStep(player, work);
    else if (work.action === "take-bin") {
        // Returns the ticks to its next step, or false when done.
        again = Services.takeBinStep(player, work);
        if (again) work.nextTick = workTick + again;
    }
    else if (work.action === "clear") again = clearStep(player, work);
    else if (work.action === "rake") again = rakeStep(player, work);
    else again = harvestStep(player, work);
    if (!again) WORK.delete(player);
    if (!work.action.endsWith("-bin")) syncPatch(player, work.patch);
}
/** Ticks between rake swings or harvest picks; content may make them faster ("skills:action-interval", a league relic's 2-tick pace). */
function pace(player, kind, ticks) {
    return actionInterval(core.PluginManager, player, core.Skill.FARMING, kind, ticks);
}
function rakeStep(player, work) {
    const state = stateFor(player, work.patch);
    if (work.swung && !rake(player, work.patch)) return false;
    if (state.crop || state.scarecrow || !state.weeds || !hasTool(player, "Rake")) return false;
    animate(player, ANIM.RAKE);
    sound(player, SOUND.RAKE);
    work.swung = true;
    work.nextTick = workTick + pace(player, "rake", RAKE_PERIOD);
    return true;
}
function rake(player, patch) {
    const state = stateFor(player, patch);
    if (state.crop || state.scarecrow || !state.weeds) return false;
    // A full inventory does not stop the rake: the weed is lost without a message, the XP is still given
    // (rsprox capture 2026-12-17, two Civitas illa Fortis allotments, ticks 162-194; GardenOfTraquility ticks 196, 200).
    if (!player.getInventory().isFull()) give(player, Data.itemId("Weeds"));
    state.weeds--;
    state.nextAt = Model.nextGrowth(Date.now(), Data.FORMULAS.growth.tickMinutes, farmFor(player).offset, 1);
    award(player, 4, patch);
    // "farming:raked" { player, patch, patchType }: a weed raked from the patch.
    core.PluginManager.emitCustomEvent("farming:raked", { player, patch, patchType: patch.type });
    return state.weeds > 0;
}
function harvestStep(player, work) {
    const { pick } = work;
    if (work.swung) {
        work.swung = false;
        sound(player, pick.pickSound);
        let again = harvest(player, work.patch, pick.resultSound);
        // Content may pick several times an action ("farming:harvests-per-action", a league relic's faster harvests).
        if (again) {
            const request = { player, patch: work.patch, crop: stateFor(player, work.patch).crop, harvests: 1 };
            core.PluginManager.emitCustomEvent("farming:harvests-per-action", request);
            const harvests = Number.isInteger(request.harvests) ? Math.min(100, request.harvests) : 1;
            for (let more = 1; more < harvests && again && !work.levelUpPaused; more++) again = harvest(player, work.patch);
        }
        if (again && !hasSpaceFor(player, stateFor(player, work.patch))) {
            spam(player, "You have run out of inventory space.");
            again = false;
        }
        if (!again) return false;
        work.nextTick = work.swungAt + pace(player, "harvest", PICK_PERIOD);
        if (workTick < work.nextTick) return true;
    }
    if (!canPick(player, work.patch)) return false;
    if (pick.swing) spam(player, pick.swing);
    animate(player, pick.anim);
    sound(player, pick.sound);
    work.swung = true;
    work.swungAt = workTick;
    work.nextTick = workTick + pick.delay;
    return true;
}
/**
 * Whether the player has the Farming level `required` to plant, place or make a crop's item
 * (`kind`: "plant", "scarecrow", "seedling"); else says the refusal. Content may waive it
 * ("farming:level-rules" { player, kind, required, waived }, a league relic). `refusal` is the
 * line to send, or a function given the player that says it another way (a message box).
 */
function hasLevel(player, required, kind, refusal = `You need level ${required} Farming.`) {
    if (player.getSkillManager().getCurrentLevel(core.Skill.FARMING) >= required) return true;
    const rules = { player, kind, required, waived: false };
    core.PluginManager.emitCustomEvent("farming:level-rules", rules);
    if (rules.waived === true) return true;
    if (typeof refusal === "function") refusal(player);
    else player.sendMessage(refusal);
    return false;
}
/** Said as either of Otto's Farming tasks is done. */
const BARBARIAN_LEARNED = "You feel you have learned more of barbarian ways. Otto might wish to talk to you more.";
/** Where the seeds come from: the inventory, or a seed box used on the patch. */
const inventorySeeds = (player, id) => ({
    amount: () => player.getInventory().getAmount(id),
    take: count => player.getInventory().deleteNumber(id, count),
});
function plant(player, patch, id, seeds = inventorySeeds(player, id)) {
    const crop = Data.SEEDS.get(id);
    const state = stateFor(player, patch);
    if (state.crop || state.scarecrow) { player.sendMessage("There is already something growing here."); return; }
    // rsprox.net local 1000104 and 20+ others (herb, allotment and flower seeds on weeds).
    if (state.weeds) { player.sendMessage("This patch needs weeding first."); return; }
    if (!crop) { player.sendMessage("That cannot be planted in this patch."); return; }
    if (crop.type !== patch.type) {
        // Wiki (Grape seed, Changes, 31 October 2019) quotes live's grape seed line with "a vine patch", not the grapevine noun.
        const noun = crop.type === "GRAPES" ? "vine patch" : PATCH_NOUNS[crop.type] ?? "patch";
        player.sendMessage(`You can only plant ${crop.sapling ? saplingNoun(crop) : seedNoun(crop)}s in ${article(noun)}.`); return;
    }
    if (patch === TROLL_HERB_PATCH && crop.key === "GOUTWEED") { player.sendMessage("Regular goutweed cannot grow in this patch."); return; }
    if (!hasLevel(player, crop.level, "plant", `You need level ${crop.level} Farming to plant that.`)) return;
    const barbarian = farmFor(player).barbarian;
    const bareHanded = !crop.sapling && crop.type !== "GRAPES" && barbarian?.planting > 0 && !hasTool(player, "Seed dibber");
    if (!bareHanded && !requireTool(player, crop.sapling ? "Spade" : "Seed dibber")) return;
    if (patch.type === "GRAPES" && !state.compost) { player.sendMessage("Treat the vine patch with saltpetre first."); return; }
    if (crop.type === "SPIRIT_TREE") {
        const level = player.getSkillManager().getCurrentLevel(core.Skill.FARMING);
        const limit = level >= 99 ? Infinity : level >= 96 ? 4 : level >= 93 ? 3 : level >= 88 ? 2 : 1;
        if (Object.values(farmFor(player).patches).filter(s => s.crop === crop.key).length >= limit) {
            player.sendMessage("You cannot grow any more spirit trees at your Farming level."); return;
        }
    }
    if (seeds.amount() < crop.seedCount) { player.sendMessage(`You need ${crop.seedCount} seeds to plant this crop.`); return; }
    if (bareHanded && barbarian.planting === 1 && Math.random() < Data.FORMULAS.barbarianPlantFailureChance) {
        seeds.take(crop.seedCount);
        player.sendMessage("You crush the seeds while trying to plant them bare-handed."); return;
    }
    // Content may keep the seed, grow the crop at once or keep it from disease and death ("farming:plant-rules", a league relic);
    // `line` (a string; empty for none) words the planting's own spam line in place of plantLine's, `message` is said
    // after it.
    const rules = { player, crop: crop.key, seedId: id, patch, keepSeed: false, grown: false, diseaseFree: false, undying: false, line: null, message: null };
    core.PluginManager.emitCustomEvent("farming:plant-rules", rules);
    // A quest's one-off sapling (Data.ONE_OFF_SAPLINGS) is always used up, whatever a relic says.
    const keepSeed = rules.keepSeed === true && !Data.ONE_OFF_SAPLINGS.has(id);
    let seedCount = crop.seedCount;
    if (!keepSeed && patch.type === "ALLOTMENT" && player.getEquipment().contains(Data.itemId("Amulet of bounty")) && Math.random() < Data.FORMULAS.amuletOfBountySaveChance) {
        seedCount = 1;
        const farm = farmFor(player);
        farm.bountyCharges = (farm.bountyCharges ?? 10) - 1;
        if (!farm.bountyCharges) {
            player.getEquipment().deleteNumber(Data.itemId("Amulet of bounty"), 1).refreshItems();
            player.getUpdateFlag().flag(core.Flag.APPEARANCE);
            farm.bountyCharges = 10;
            player.sendMessage("Your amulet of bounty crumbles to dust.");
        } else player.sendMessage("Your amulet of bounty saves two seeds.");
    }
    // Captures: a seed leaves the inventory with the dibbing (bare-handed: _nodib) and its sound, and
    // takes root three ticks later; a sapling is dug in with the spade and planted the next tick.
    animate(player, crop.sapling ? ANIM.SAPLING : bareHanded ? ANIM.PLANT_BARE_HANDED : ANIM.PLANT);
    sound(player, crop.sapling ? SOUND.DIG : SOUND.PLANT);
    if (!keepSeed && !crop.sapling) seeds.take(seedCount);
    after(player, crop.sapling ? 1 : 3, () => {
        if (!keepSeed && crop.sapling) {
            if (!player.getInventory().contains(id)) return;
            player.getInventory().deleteNumber(id, seedCount);
            if (barbarian?.smashing === 1 && crop.type !== "SPIRIT_TREE") {
                // Otto's task, as it is planted (rsprox 243/970002 tick 3286): from now on pots are smashed (9614).
                barbarian.smashing = 2;
                barbarian.autoSmash = true;
                player.getPacketSender().sendVarbit(9610, 2).sendVarbit(9614, 1);
                player.sendMessage(BARBARIAN_LEARNED);
            } else if (barbarian?.smashing && barbarian.autoSmash) {
                player.sendMessage("You smash the empty plant pot to dust.");
            } else player.getInventory().addItem(new core.Item(Data.itemId("Empty plant pot"))); // rsprox local 1001562 (rev 241): plantpot_empty
        }
        if (bareHanded && barbarian.planting === 1) {
            barbarian.planting = 2;
            player.getPacketSender().sendVarbit(9609, 2); // as it takes root: rsprox 243/970002 tick 2458
            player.sendMessage(BARBARIAN_LEARNED);
        }
        const plantedAt = Date.now(), offset = farmFor(player).offset;
        Object.assign(state, { crop: crop.key, stage: 0, status: "growing", checked: false, protected: false, watered: false,
            lives: 0, plantExperiencePending: true, plantedAt, plantedTick: Model.tickIndex(plantedAt, offset),
            nextAt: Model.nextGrowth(plantedAt, Data.stageMinutes(crop, 0), offset),
            diseaseFree: rules.diseaseFree === true, undying: rules.undying === true });
        // Fully grown at once, as the growth model leaves a crop on its last stage (an anima plant's last stage is its end).
        if (rules.grown === true && crop.type !== "ANIMA") {
            Object.assign(state, { stage: crop.stages, status: "grown", lives: Model.startingLives(crop, state.compost) });
            if (crop.regrow) state.nextAt = Model.nextGrowth(Date.now(), crop.regrow, farmFor(player).offset);
        }
        const line = typeof rules.line === "string" ? rules.line : plantLine(crop, patch, crop.seedCount);
        if (line) spam(player, line);
        if (typeof rules.message === "string") player.sendMessage(rules.message);
        syncPatch(player, patch);
        core.PluginManager.emitCustomEvent("farming:planted", { player, crop: crop.key, seedId: id, patch });
    });
}
const SEED_BOXES = ["Seed box", "Open seed box"];
const NO_BOX_SEED = "Your seed box does not contain any seeds that can be planted in this patch.";
/**
 * Wiki (Seed box, 3 June 2026): the box used on a patch plants the first seed in it, in slot order, that suits the patch.
 * With none it says so in a message box; on a tree patch, which takes saplings, nothing happens.
 * Ours: a seed the player has the level for comes first; with none, the first of the patch's type is tried, and planting
 * then answers as for that seed from the inventory (the level, tool and seed-count refusals).
 */
function plantFromBox(player, patch, box, id) {
    if (box?.getId() !== id) return;
    if ([...Data.CROPS.values()].some(crop => crop.type === patch.type && crop.sapling)) {
        player.sendMessage("Nothing interesting happens."); return;
    }
    const fits = SeedBox.entriesOf(box).filter(([seed]) => {
        const crop = Data.SEEDS.get(seed);
        return crop?.type === patch.type && !(patch === TROLL_HERB_PATCH && crop.key === "GOUTWEED");
    });
    const level = player.getSkillManager().getCurrentLevel(core.Skill.FARMING);
    const entry = fits.find(([seed]) => Data.SEEDS.get(seed).level <= level) ?? fits[0];
    if (!entry) {
        player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, NO_BOX_SEED)));
        return;
    }
    const seed = entry[0];
    plant(player, patch, seed, {
        amount: () => SeedBox.amountOf(box, seed),
        take: count => SeedBox.take(box, seed, count),
    });
}
/** The captured planting line: "You plant a tarromin seed in the herb patch.", "You plant 3 potato seeds in the allotment." */
function plantLine(crop, patch, count) {
    if (crop.type === "SPIRIT_TREE") return "You plant the Spirit Tree sapling.";
    // Every captured hardwood sapling (mahogany, teak) is named "the plantpot" in live.
    if (crop.type === "HARDWOOD_TREE") return `You plant the plantpot in the ${patchNoun(patch)}.`;
    if (crop.sapling) return `You plant the ${saplingNoun(crop)} in the ${patchNoun(patch)}.`;
    const seed = seedNoun(crop);
    return count > 1 ? `You plant ${count} ${seed}s in the ${patchNoun(patch)}.` : `You plant ${article(seed)} in the ${patchNoun(patch)}.`;
}
/** Live calls the oak to yew saplings "<tree> sapling" and every other one "<tree> tree sapling". */
function saplingNoun(crop) {
    const name = crop.name.toLowerCase().replace(/ tree$/, "");
    return `${name}${crop.type === "TREE" && crop.key !== "MAGIC" ? "" : " tree"} sapling`;
}
/** The tree crop whose unpotted seed (an acorn, a calquat tree seed ...) `id` is, used on its own patch type. */
function treeSeedFor(id, patch) {
    return [...Data.CROPS.values()].find(crop => crop.sapling && crop.seed === id && crop.type === patch.type) ?? null;
}
// rsprox.net: "calquat tree seeds" (local 1000278), "willow tree seeds" (local 1000296 tick 14363),
// "Magic Tree seeds" (local 1000296 tick 14341, 1000253 tick 12580) and "a crystal acorns" (819): the
// crop's name, not the seed item's. The other trees follow the willow's pattern (ours).
function treeSeedNoun(crop) {
    if (crop.key === "MAGIC") return "Magic Tree seeds";
    if (crop.type === "CRYSTAL_TREE") return "a crystal acorns";
    return `${crop.name.toLowerCase().replace(/ tree$/, "")} tree seeds`;
}
// Captured: "snape grass seed", "Yanillian hop seeds", "Bittercap mushroom spore".
const HOP_SEEDS = new Set(["HAMMERSTONE", "ASGARNIAN", "YANILLIAN", "KRANDORIAN", "WILDBLOOD"]);
function seedNoun(crop) {
    if (crop.key === "MUSHROOM") return "Bittercap mushroom spore";
    if (HOP_SEEDS.has(crop.key)) return `${crop.name} hop seed`;
    return core.CacheDefinitions.getItem(crop.seed).name.toLowerCase();
}
/**
 * A watering can with water or Gricoller's can (matching `id` when given). By name: the cache has
 * no "Magic watering can", and looking one up threw for Gricoller's can.
 */
function isWateringCan(item, id) {
    if (!item || (id && item.getId() !== id)) return false;
    return /^Watering can\([1-8]\)$|^Gricoller's can$/.test(core.CacheDefinitions.getItem(item.getId())?.name ?? "");
}
/** Live's line for an empty can used on a potted seedling (rsprox captures 127 tick 15008, 912044 tick 164). */
const EMPTY_CAN_ON_POT = "You need to fill the watering can first.";
function hasWater(can) {
    return isWateringCan(can) && (core.CacheDefinitions.getItem(can.getId()).name !== "Gricoller's can"
        || Number(can.getMetaValue(GRICOLLER_WATER_META) ?? 0) > 0);
}
/** Pours one charge from `can`; false when it is Gricoller's can with none left. */
function pour(player, can) {
    const name = core.CacheDefinitions.getItem(can.getId()).name;
    if (name === "Gricoller's can") {
        const charges = Number(can.getMetaValue(GRICOLLER_WATER_META) ?? 0);
        if (!charges) return false;
        can.setMetaValue(GRICOLLER_WATER_META, charges - 1);
    }
    const charges = name.match(/^Watering can\(([1-8])\)$/);
    if (charges) can.setId(Data.itemId(+charges[1] === 1 ? "Watering can" : `Watering can(${+charges[1] - 1})`));
    player.getInventory().refreshItems();
    return true;
}
/** Pours one charge; a patch is watered with the animation, a seedling in the pack without it (rsprox captures 127, 2879). */
function water(player, id, slot, animated = true) {
    const inventory = player.getInventory();
    const can = slot === undefined ? inventory.getItems().find(item => isWateringCan(item, id)) : inventory.forSlot(slot);
    if (!animated && !hasWater(can)) { player.sendMessage(EMPTY_CAN_ON_POT); return false; }
    if (!isWateringCan(can, id)) { player.sendMessage("You need a watering can containing water."); return false; }
    if (!pour(player, can)) { player.sendMessage("Your can is empty."); return false; }
    if (animated) animate(player, ANIM.WATER);
    return true;
}
/**
 * "farming:use-water" `{ player, slot?, check?, used }`: watering for content outside Farming (a POH
 * garden plant). Pours one charge from the can in inventory `slot`, the one the player used, or without
 * a slot from the first carried can that has water, and sets `used`; with `check` it only says whether
 * one would pour. Silent, no animation: the caller owns both.
 */
function useWater(event) {
    if (event.used) return;
    const inventory = event.player.getInventory();
    const wet = event.slot === undefined ? inventory.getItems().find(hasWater) : inventory.forSlot(event.slot);
    if (!hasWater(wet)) return;
    event.used = event.check ? true : pour(event.player, wet);
}
function waterPatch(player, patch, id, slot) {
    const state = stateFor(player, patch);
    if (!state.crop || state.status !== "growing" || !Data.WATERABLE.has(patch.type)) { player.sendMessage("This patch does not need watering."); return; }
    if (state.watered) { player.sendMessage("This crop is already watered."); return; }
    if (water(player, id, slot)) state.watered = true;
}
function canCompost(player, patch) {
    const state = stateFor(player, patch);
    // rsprox.net local 1000454: ultracompost on the hespori patch (Fertile Soil refuses before its cast: Spells.Farming.js).
    if (patch.type === "HESPORI") { player.sendMessage("This patch won't benefit from that kind of treatment."); return false; }
    if (state.weeds || state.compost || state.status === "dead" || ["ANIMA", "GRAPES", "CORAL"].includes(patch.type)) {
        player.sendMessage(state.compost ? "This patch has already been treated." : "You cannot compost this patch now."); return false;
    }
    return true;
}
function treat(player, patch, tier, xp = [0, 18, 26, 36][tier]) {
    const state = stateFor(player, patch);
    state.compost = tier;
    if (state.status === "grown" && Data.COMPOSTABLE_YIELD.has(patch.type)) state.lives += tier;
    award(player, xp, patch);
    syncPatch(player, patch);
}
/** Treats the patch at once (the Fertile Soil spell). */
function fertilize(player, patch, tier, consume = true, xp = [0, 18, 26, 36][tier]) {
    if (!canCompost(player, patch)) return false;
    if (consume) {
        const id = Data.itemId(["", "Compost", "Supercompost", "Ultracompost"][tier]);
        if (!useTreatmentItem(player, patch, id, "Bucket", "compost")) return false;
    }
    treat(player, patch, tier, xp);
    // Only a bucket is poured. The spell has already played its own cast animation, and playing
    // the pour over it is what made Fertile Soil look like a bucket of supercompost (#4024).
    if (consume) animate(player, ANIM.COMPOST);
    return true;
}
function useTreatmentItem(player, patch, itemId, empty, kind) {
    const inventory = player.getInventory();
    if (!inventory.contains(itemId)) return false;
    const treatment = { player, patch, itemId, kind, tree: TREE_TYPES.has(patch.type), saved: false };
    core.PluginManager.emitCustomEvent("farming:treatment-item", treatment);
    if (treatment.saved !== true) {
        inventory.deleteNumber(itemId, 1);
        inventory.addItem(new core.Item(Data.itemId(empty)));
    }
    return true;
}
/**
 * Pours compost from a bucket: the pour and its sound now, the patch treated and named two ticks
 * later (captures). `use` takes the compost then and says whether there was any; the bottomless
 * bucket pours with its own animation.
 */
function pourCompost(player, patch, tier, use, animation = ANIM.COMPOST) {
    if (!canCompost(player, patch)) return false;
    animate(player, animation);
    sound(player, SOUND.COMPOST);
    after(player, 2, () => {
        if (stateFor(player, patch).compost || !use()) return;
        treat(player, patch, tier);
        player.sendMessage(`You treat the ${patchNoun(patch)} with ${COMPOST_NAMES[tier]}.`);
    });
    return true;
}
function cure(player, patch, useItem = true, usedId) {
    const state = stateFor(player, patch);
    if (useItem && usedId !== Data.itemId("Plant cure") && state.crop === "WILLOW" && state.status === "grown" && state.checked && !state.stump) {
        if (!hasTool(player, "Secateurs") && !requireTool(player, "Magic secateurs")) return false;
        // Ours: no recording uses secateurs on a willow with none grown.
        if (!Model.willowBranches(state, Date.now())) { player.sendMessage("There are no branches ready to cut yet."); return false; }
        // A full inventory refuses before the secateurs move (ours: no recording cuts with one).
        if (player.getInventory().getFreeSlots() < 1) { player.getInventory().full(); return false; }
        // rsprox local 1000402 ticks 31153 and 31162: pruning_high and sound 2440 as the secateurs are used; three
        // ticks later the branch, the spam line, the patch value and the sequence reset (-1).
        animate(player, ANIM.PRUNE_BRANCH);
        sound(player, SOUND.PRUNE_BRANCH);
        after(player, 3, () => {
            if (stateFor(player, patch) !== state || !Model.willowBranches(state, Date.now()) || !give(player, Data.itemId("Willow branch"))) return;
            animate(player, -1);
            state.branches--;
            spam(player, "You cut a branch from the willow tree.");
            syncPatch(player, patch);
            schedule(player);
        });
        return true;
    }
    if (state.status !== "diseased") {
        // rsprox.net local 1000104 ticks 3456/3468: plant cure on a weeded empty allotment, then
        // on its growing potatoes. A weedy patch and a grown crop take the same lines (ours);
        // a dead crop keeps ours.
        player.sendMessage(!state.crop ? "This farming patch is empty."
            : state.status === "dead" ? "This plant is not diseased." : "This patch doesn't need curing.");
        return false;
    }
    if (useItem) {
        const variant = core.CacheDefinitions.getObject(patch.id).transforms[Model.patchValue(patch, state)];
        const pruning = core.CacheDefinitions.getObject(variant).actions?.includes("Prune") ?? false;
        if (pruning && (usedId === Data.itemId("Plant cure") || !hasTool(player, "Secateurs") && !hasTool(player, "Magic secateurs"))) {
            player.sendMessage("Use secateurs to prune the diseased leaves."); return false;
        }
        if (!pruning && (usedId === Data.itemId("Secateurs") || usedId === Data.itemId("Magic secateurs"))) {
            player.sendMessage("This plant needs plant cure, not pruning."); return false;
        }
        if (!pruning) {
            if (!useTreatmentItem(player, patch, Data.itemId("Plant cure"), "Vial", "plant-cure")) {
                player.sendMessage("You need plant cure to cure this plant.");
                return false;
            }
        }
        const working = new core.Animation(pruning ? ANIM.PRUNE : ANIM.CURE);
        player.performAnimation(working);
        // Ours: three ticks, as live ends the same animation at the Garden of Death's vines (rsprox 1692 t349-352).
        if (pruning) after(player, 3, () => player.cancelOwnedAnimation(working));
        if (pruning && Math.random() < Data.FORMULAS.pruneFailureChance) { player.sendMessage("There are still some diseased leaves left."); return false; }
    }
    state.status = "growing";
    state.nextAt = Model.nextGrowth(Date.now(), Data.stageMinutes(Data.CROPS.get(state.crop), state.stage), farmFor(player).offset);
    syncPatch(player, patch);
    return true;
}
function healthCheck(player, patch) {
    const state = stateFor(player, patch);
    const crop = Data.CROPS.get(state.crop);
    if (!crop || state.status !== "grown" || state.checked) return;
    state.checked = true;
    if (crop.key === "WILLOW") Model.resetWillowBranches(state, Date.now());
    award(player, crop.check, patch);
    awardPendingPlantExperience(player, patch, state);
    // Captured nouns: "the tree" (tree, fruit, hardwood and crystal patches), "the Spirit Tree",
    // "the Calquat Tree", "the potato cactus"; the Wiki gives "the bush".
    const noun = crop.type === "SPIRIT_TREE" ? "Spirit Tree" : crop.type === "CALQUAT" ? "Calquat Tree"
        : crop.type === "CACTUS" ? crop.name.toLowerCase() : crop.type === "BUSH" ? "bush" : "tree";
    spam(player, `You examine the ${noun} for signs of disease and find that it is in perfect health.`);
    Services.cropRewards(player, crop);
    core.PluginManager.emitCustomEvent("farming:check-health", { player, crop: crop.key, type: crop.type, patch, experience: crop.check });
}
function gatheringKey(crop) {
    return `farming:harvest:${crop.key}:${crop.produce}`;
}

function collectGatheringRecipes({ recipes }) {
    for (const crop of Data.CROPS.values()) {
        const facts = recipeItemFacts(pluginApi, crop.produce);
        if (!facts) continue;
        recipes.push({
            ...facts, key: gatheringKey(crop), itemId: crop.produce, level: crop.level, skill: "farming",
            source: "harvest", label: crop.type, crop: crop.key, members: true, amount: 1, category: "gathering",
        });
    }
}

function harvestOutput(player, crop, itemId, amount) {
    return itemId > 0 && itemId === crop?.produce
        ? recipeOutput(pluginApi, player, gatheringKey(crop), itemId, amount) : itemId;
}


function canHold(player, id) {
    const inventory = player.getInventory();
    return !inventory.isFull() || (core.CacheDefinitions.getItem(id).stackability !== 0 && inventory.contains(id));
}
function hasSpaceFor(player, state) {
    const crop = Data.CROPS.get(state.crop);
    const inventory = player.getInventory();
    if (!inventory.isFull()) return true;
    // Content may still have somewhere to put it ("storage:room": a noted stack).
    // `containers` false: an open sack or pouch takes nothing from a harvest (no `storage:gather`).
    const room = { player, itemId: crop?.produce, skill: core.Skill.FARMING, room: false, containers: false };
    core.PluginManager.emitCustomEvent("storage:room", room);
    if (room.room) return true;
    // An open herb sack takes the herbs itself (Guild.storeCrop).
    const outputId = harvestOutput(player, crop, crop?.produce, 1);
    if (crop?.type === "HERB" && (outputId === crop.produce || core.CacheDefinitions.getItem(outputId)?.name?.startsWith("Grimy "))
        && Guild.openHerbSack(player)) return true;
    return outputId > 0 && core.CacheDefinitions.getItem(outputId).stackability !== 0 && inventory.contains(outputId);
}
/** Whether a grown patch can be picked now, and how (PICKS); says why not. */
function canPick(player, patch) {
    const state = stateFor(player, patch);
    const crop = Data.CROPS.get(state.crop);
    if (!crop || state.status !== "grown") return null;
    if (crop.check && !state.checked) { healthCheck(player, patch); return null; }
    if (crop.type === "HESPORI") { Hespori.harvestHespori(player, patch); return null; }
    if (crop.produce < 0 || Data.WOOD_TREES.has(crop.type) || state.lives <= 0) return null;
    if (["ALLOTMENT", "HERB", "HOPS", "BELLADONNA"].includes(crop.type) && !requireTool(player, "Spade")) return null;
    if (crop.type === "BELLADONNA" && !Data.BELLADONNA_HANDWEAR.has(player.getEquipment().get(core.Equipment.HANDS_SLOT)?.getId())) {
        player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(2, core.HitMask.GREEN)]);
        player.sendMessage("Your hands are not protected from the poisonous nightshade."); return null;
    }
    if (!hasSpaceFor(player, state)) { spam(player, "You have run out of inventory space."); return null; }
    if (["CRYSTAL_TREE", "CELASTRUS"].includes(crop.type)) {
        const axe = requireAxe(player, patch);
        if (!axe) return null;
        // Crystal tree capture (recording 819): the swing line at once, the shatter four ticks later.
        if (crop.type === "CRYSTAL_TREE") return { anim: axe.animationId, pickSound: SOUND.CRYSTAL_SHATTER, delay: 4,
            swing: "You swing your axe at the tree.", each: "You shatter the crystal tree into crystal shards." };
    }
    return PICKS[crop.type] ?? { anim: ANIM.PICK_LOW, delay: 1 };
}
/** What one pick of a flower gives: woad 3, limpwurt roots by level and tools, any other flower 1. */
function flowerYield(player, crop, level, attas) {
    if (crop.key === "WOAD") return 3;
    if (crop.key !== "LIMPWURT") return 1;
    return 3 + Math.floor(Math.floor(Math.random() * level) * (hasTool(player, "Magic secateurs") ? 1.1 : 1) * (attas ? 1.05 : 1) / 10);
}

function harvest(player, patch, resultSound) {
    const state = stateFor(player, patch);
    const crop = Data.CROPS.get(state.crop);
    if (!crop || state.status !== "grown" || crop.produce < 0 || state.lives <= 0) return false;
    const pickLine = (PICKS[crop.type] ?? (crop.type === "CRYSTAL_TREE" ? { each: "You shatter the crystal tree into crystal shards." } : {})).each;
    const level = player.getSkillManager().getCurrentLevel(core.Skill.FARMING);
    const attas = Model.activeAnima(farmFor(player), Date.now()) === "ATTAS";
    const belladonna = Data.FORMULAS.belladonna;
    let amount = crop.type === "FLOWER" ? flowerYield(player, crop, level, attas)
        : crop.type === "BELLADONNA" ? belladonna.base + Math.floor(Math.random() * (Math.floor(level / belladonna.levelStep) + 1))
        : crop.type === "CRYSTAL_TREE" ? 16 + state.compost * 4 + Math.floor(Math.random() * 5) : 1;
    let produce = crop.produce;
    const blessing = crop.type === "GRAPES" && player.getInventory().contains(Data.itemId("Bologa's blessing"));
    if (blessing) produce = Data.itemId("Zamorak's grapes");
    // Content may change what one pick yields and its XP ("farming:pick", a league relic's triple, noted harvests),
    // or take some of it itself (`stored`, a league fragment's banked harvests). `sackRoom`: how many of the herb the open herb
    // sack takes, before the inventory.
    const experience = crop.harvest * (["FLOWER", "BELLADONNA"].includes(crop.type) ? 1 : amount);
    const herbSack = crop.type === "HERB" ? Guild.openHerbSack(player) : undefined;
    const sackRoom = herbSack ? Guild.storeRoom(player, herbSack, produce) : 0;
    const pick = { player, crop: crop.key, patch, itemId: produce, amount, experience, stored: 0, sackRoom };
    core.PluginManager.emitCustomEvent("farming:pick", pick);
    const picked = Number.isInteger(pick.itemId) && pick.itemId > 0 ? pick.itemId : produce;
    const pickedAmount = Number.isSafeInteger(pick.amount) && pick.amount > 0 ? pick.amount : amount;
    const left = pickedAmount - (Number.isSafeInteger(pick.stored) ? Math.min(pickedAmount, Math.max(0, pick.stored)) : 0);
    const outputId = left > 0 ? harvestOutput(player, crop, picked, left) : picked;
    // A noted herb that fits nowhere (Stockpiling, full inventory) still goes into the sack as a herb.
    const sack = outputId === picked && crop.type === "HERB" && (picked === produce || !canHold(player, picked)) && Guild.openHerbSack(player);
    const sacked = left > 0 && sack ? Guild.storeCrop(player, sack, produce, left) : 0;
    let rest = left - sacked;
    // The sack took part of the pick: what the inventory has no room for lies on the floor.
    if (sacked > 0 && rest > 0) {
        const fit = !canHold(player, picked) ? 0 : core.CacheDefinitions.getItem(picked).stackability !== 0 ? rest
            : Math.min(rest, player.getInventory().getFreeSlots());
        for (let spare = fit; spare < rest; spare++) core.ItemOnGroundManager.registerNonGlobals(player, new core.Item(picked, 1), player.getLocation().clone());
        rest = fit;
    }
    if (rest > 0 && !give(player, outputId, rest)) return false;
    sound(player, resultSound);
    if (picked === crop.produce) recipeGranted(pluginApi, player, gatheringKey(crop), picked, outputId, left);
    // `region`: the patch's map square id (a league's "Harvest a Snapdragon in Weiss"); `experience`: the pick's Farming XP;
    // `baseExperience`: its XP before the `farming:pick` modifiers (Soul Harvest's shards, Wiki: "prior to XP multipliers").
    const harvestXp = Number.isFinite(pick.experience) && pick.experience >= 0 ? pick.experience : experience;
    core.PluginManager.emitCustomEvent("farming:harvested", { player, crop: crop.key, patch, itemId: picked, ...(outputId !== picked ? { outputItemId: outputId } : {}), amount: pickedAmount, experience: harvestXp, baseExperience: experience, region: ((patch.x >> 6) << 8) | (patch.y >> 6) });
    if (blessing) player.getInventory().deleteNumber(Data.itemId("Bologa's blessing"), 1);
    if (outputId === picked && pickLine) spam(player, pickLine === true ? `You pick ${article(core.CacheDefinitions.getItem(picked).name.toLowerCase())}.`
        : pickLine.startsWith("You ") ? pickLine : `You pick ${pickLine}.`);
    award(player, harvestXp, patch);
    // Wiki: a worn Farming cape (or max cape) saves herb lives more often.
    const chance = saveLifeChance(player, patch, crop, level, attas);
    if (!variableYield(crop) || Math.random() >= chance) {
        const life = { player, patch, saved: false };
        if (crop.type === "HERB") core.PluginManager.emitCustomEvent("farming:herb-harvest-life", life);
        if (life.saved !== true) state.lives--;
    }
    if (["FLOWER", "BELLADONNA", "CRYSTAL_TREE"].includes(crop.type)) state.lives = 0;
    if (state.lives === 0) {
        if (PICKS[crop.type]?.begin) player.sendMessage(`The ${patchNoun(patch)} is now empty.`);
        awardPendingPlantExperience(player, patch, state);
        if (!crop.check) Services.cropRewards(player, crop);
        core.PluginManager.emitCustomEvent("farming:harvest", { player, crop: crop.key, patch });
        if (crop.type === "GRAPES") state.status = "dead";
        else if (!crop.regrow && crop.type !== "CELASTRUS") clearPatch(player, patch);
    }
    if (outputId === picked && picked === crop.produce && picked > 0) {
        giveRecipeBonus(pluginApi, player, gatheringKey(crop), picked, pickedAmount);
    }
    return state.lives > 0;
}

/** Whether a pick may keep its life (herbs, allotments, bushes...); a mushroom's or fruit's never does. */
function variableYield(crop) {
    return Data.COMPOSTABLE_YIELD.has(crop.type) || ["BUSH", "CACTUS", "GRAPES", "CORAL"].includes(crop.type);
}

function saveLifeChance(player, patch, crop, level, attas) {
    const capePerk = { player, skill: "FARMING", result: false };
    core.PluginManager.emitCustomEvent("skillcape:has-perk", capePerk);
    const cape = capePerk.result === true;
    const vars = player.getPacketSender();
    const diary = crop.type !== "HERB" ? 0 : patch.x === 2813 && patch.y === 3463
        ? vars.getVarbit(4478) ? 25 : vars.getVarbit(4477) ? 17 : vars.getVarbit(4476) ? 10 : 0
        : [1738, 1238].includes(patch.x) && vars.getVarbit(7927) ? 10 : 0;
    const sulphurous = crop.type === "GRAPES" && stateFor(player, patch).sulphurous === true;
    return Model.saveLifeChance(crop, level, hasTool(player, "Magic secateurs"), cape, diary, attas, sulphurous);
}
function dig(player, patch) {
    const state = stateFor(player, patch);
    if (state.scarecrow) {
        if (requireTool(player, "Spade") && give(player, Data.itemId("Scarecrow"))) { state.scarecrow = false; syncPatch(player, patch); }
        return;
    }
    if (!state.crop) return;
    const crop = Data.CROPS.get(state.crop);
    if (crop.type === "REDWOOD" && state.status === "grown") { player.sendMessage("Ask Alexandra to remove the redwood tree."); return; }
    if (state.status === "dead" || state.stump) { clearCrop(player, patch, state, crop); return; }
    if (state.status === "growing" && onlyOneCropFits(patch)) {
        player.sendMessage("You cannot dig up a healthy crop while it is growing in this patch."); return;
    }
    if ((Data.WOOD_TREES.has(crop.type) || crop.type === "FRUIT_TREE") && state.status === "grown") {
        player.sendMessage("Chop the tree down before digging out the stump, or pay a gardener to remove it."); return;
    }
    if (!requireTool(player, "Spade", "You need a spade to clear a farming patch.")) return;
    if (player.getPacketSender().getVarbit(DIG_WARNING_DISABLED_VARBIT) === 1) { clearCrop(player, patch, state, crop); return; }
    choose(player, [["Yes, I want to clear it for new crops.", () => {
        if (nearPatch(player, patch) && stateFor(player, patch) === state) clearCrop(player, patch, state, crop);
    }], ["No, I want to leave it as it is.", () => {}]], 0, "Are you sure you want to dig up this patch?");
}
/** Digs out a crop or stump with the captured start and finish lines. */
function clearCrop(player, patch, state, crop) {
    if (!requireTool(player, "Spade", "You need a spade to clear a farming patch.")) return;
    const stump = state.stump ? `${crop.type === "FRUIT_TREE" ? "fruit tree" : "tree"} stump` : null;
    startClear(player, patch, stump ? `You start digging up the ${stump}.` : "You start digging the farming patch...", () => {
        if (stateFor(player, patch) !== state) return;
        // rsprox.net local 1000118 tick 358: a willow stump regrew two ticks into the dig; the
        // dig ended at its usual tick with the animation reset and this line, and the tree stood.
        // Fruit tree stumps take the same line (ours: only a tree stump was captured).
        if (stump && !state.stump) {
            animate(player, -1);
            player.sendMessage(STUMP_REGROWN);
            return;
        }
        if (state.stump && crop.type === "TREE") {
            // Wiki Tree_roots_(Farming): one more root every eight levels above planting,
            // capped at four; temporary boosts apply when the stump is dug.
            const roots = 1 + Math.min(3, Math.floor((player.getSkillManager().getCurrentLevel(core.Skill.FARMING) - crop.level) / 8));
            const amount = Math.max(1, roots);
            const itemId = Data.itemId(`${crop.name} roots`);
            if (!give(player, itemId, amount)) return;
            core.PluginManager.emitCustomEvent("farming:roots", { player, crop: crop.key, patch, itemId, amount });
        }
        clearPatch(player, patch);
        spam(player, stump ? `You dig up the ${stump}.` : "You have successfully cleared this patch for new crops.");
    });
}
/** The June 2026 early-clear rule excludes patches which can grow only one crop species. */
function onlyOneCropFits(patch) {
    const crops = new Set([...Data.CROPS.values()].filter(crop => crop.type === patch.type).map(crop => crop.key));
    return crops.size === 1;
}
/** The captured one-paragraph inspect line, and the gardener's when one protects the patch. */
function inspect(player, patch) {
    const state = stateFor(player, patch);
    if (patch.type === "GRAPES") { player.sendMessage(vineInspectLine(state)); return; }
    const crop = Data.CROPS.get(state.crop);
    const soil = state.compost ? `The soil has been treated with ${COMPOST_NAMES[state.compost]}.` : "The soil has not been treated.";
    const name = crop && (TREE_TYPES.has(crop.type) ? (/ tree$/i.test(crop.name) ? crop.name : `${crop.name} tree`) : crop.name.toLowerCase());
    const growth = crop ? (state.status === "grown" ? `The patch (${name}) is fully grown.`
            : `The patch has ${name} growing in it and is at state ${state.stage}/${crop.stages}.`)
        : state.scarecrow ? "A scarecrow protects nearby sweetcorn." : state.weeds ? "The patch needs weeding." : "The patch is empty and weeded.";
    player.sendMessage(`This is ${article(patchNoun(patch))}. ${soil} ${growth}`);
    if (state.protected) player.sendMessage("A nearby gardener is looking after this patch for you.");
}
/**
 * A vine patch's inspect line (rsprox 4223 rev 238, world 367, ticks 2186, 2217, 2230, 2487): the patch, then the
 * fertiliser, then the protection every vine has. Ours: a grown or dead vine is said to have something growing, and a
 * patch with both saltpetre and fertiliser names both.
 */
function vineInspectLine(state) {
    const growth = state.crop ? "The patch has something growing in it." : state.compost ? "The patch has been treated with saltpetre." : "The patch is empty.";
    const fertiliser = state.sulphurous ? " The soil has been treated with sulphurous fertiliser." : "";
    return `This is a grapevine patch. ${growth}${fertiliser}<br>These patches are automatically protected.`;
}
/**
 * Saltpetre dug into an empty vine patch by its Dig option (rsprox 4223 rev 238, world 367: ticks 2176-2183 walking up,
 * 2462-2469 already standing there), or by analogy the saltpetre used on it: the trowel digs with its sound two ticks after
 * the click (after arriving when walking), and seven ticks after it the saltpetre is gone and the patch treated, with no
 * line or XP. Both are queued at the click, so a logout still completes them. Without a trowel the patch shows how in a
 * box with both on the click (tick 2113; ours: the same box without saltpetre).
 */
function digSaltpetre(player, patch) {
    const state = stateFor(player, patch);
    const saltpetre = Data.itemId("Saltpetre");
    if (!hasTool(player, "Gardening trowel") || !player.getInventory().contains(saltpetre)) {
        player.getDialogueManager().startDialogues(new core.DialogueChainBuilder()
            .add(new core.DoubleItemStatementDialogue(0, Data.itemId("Gardening trowel"), saltpetre, VINE_NEEDS_SALTPETRE)));
        return;
    }
    const untreated = () => stateFor(player, patch) === state && !state.crop && !state.compost;
    after(player, 2, () => {
        if (!untreated()) return;
        animate(player, ANIM.TROWEL_DIG);
        sound(player, SOUND.SALTPETRE);
    });
    after(player, 7, () => {
        if (!untreated() || !player.getInventory().contains(saltpetre)) return;
        player.getInventory().deleteNumber(saltpetre, 1);
        state.compost = 1;
        syncPatch(player, patch);
    });
}
/**
 * Sulphurous fertiliser on a vine patch, empty, treated or growing (rsprox 4223 rev 238, world 367, ticks 2225-2227,
 * 2451-2455, 2478-2480): poured with compost's animation and sound, and two ticks later the bucket is empty, the patch
 * named and 22 Farming XP given. A second bucket is refused on the click (tick 2355).
 */
function pourFertiliser(player, patch, id) {
    const state = stateFor(player, patch);
    if (state.sulphurous) { player.sendMessage(`This ${patchNoun(patch)} has already been treated with sulphurous fertiliser.`); return; }
    animate(player, ANIM.COMPOST);
    sound(player, SOUND.COMPOST);
    after(player, 2, () => {
        if (stateFor(player, patch) !== state || state.sulphurous || !useTreatmentItem(player, patch, id, "Bucket", "sulphurous-fertiliser")) return;
        state.sulphurous = true;
        player.sendMessage(`You treat the ${patchNoun(patch)} with sulphurous fertiliser.`);
        award(player, SULPHUROUS_XP, patch);
    });
}
function fillPlantPot(player, patch, state, id) {
    if (state.crop || state.scarecrow) { player.sendMessage("You can only fill a plantpot from an empty farming patch."); return; }
    if (state.weeds) { player.sendMessage("This patch needs weeding first."); return; }
    if (!requireTool(player, "Gardening trowel")) return;
    // Captures: the short trowel dig, then the pot is filled two ticks later.
    animate(player, ANIM.FILL_POT);
    after(player, 2, () => {
        if (!player.getInventory().contains(id)) return;
        player.getInventory().deleteNumber(id, 1);
        player.getInventory().addItem(new core.Item(Data.itemId("Filled plant pot")));
    });
}
function canUsePatch(player, patch) {
    if (patch === TROLL_HERB_PATCH) {
        const quest = { player, key: "my_arms_big_adventure", complete: null };
        core.PluginManager.emitCustomEvent("quest:is-complete", quest);
        if (quest.complete !== true) { player.sendMessage("You must complete My Arm's Big Adventure to use this herb patch."); return false; }
    }
    const request = { player, patch, allowed: true };
    if (patch === LLETYA_FRUIT_PATCH) {
        const quest = { player, key: "mournings_end_part_i", started: false };
        core.PluginManager.emitCustomEvent("quest:is-started", quest);
        if (quest.started !== true) {
            player.sendMessage("You must start Mourning's End Part I to use this fruit tree patch.");
            return false;
        }
    }
    core.PluginManager.emitCustomEvent("farming:can-use-patch", request);
    if (request.allowed !== false && patch === HARMONY_HERB_PATCH) {
        const diary = { player, diary: "morytania", tier: "elite", complete: false };
        core.PluginManager.emitCustomEvent("diary:is-complete", diary);
        if (diary.complete !== true) {
            player.sendMessage("You must complete the elite Morytania Diary to use this herb patch.");
            return false;
        }
    }
    return request.allowed !== false;
}
function objectInteraction(event) {
    const { player, object, location } = event;
    WORK.delete(player);
    Hespori.hesporiCave(event);
    if (!event.handled) Tithe.titheObject(event);
    if (!event.handled) Guild.guildObject(event);
    if (event.handled) return;
    if (location.x === 1224 && location.y === 3755 && event.definition?.getName() === "Rope ladder") {
        event.handled = true;
        const redwood = Data.CACHE.patches.find(p => p.type === "REDWOOD");
        if (location.z === 0 && !stateFor(player, redwood).checked) { player.sendMessage("The redwood tree must be fully grown and health-checked first."); return; }
        player.moveTo(new core.Location(1225, 3755, location.z === 0 ? 1 : 0)); return;
    }
    const patch = findPatch(object.getId(), location);
    if (!patch) return;
    event.handled = true;
    if (AUTO_RUNNING.has(player) || !canUsePatch(player, patch)) return;
    cancelAuto(player, patch);
    advanceFarm(player);
    if (!gate(player)) return;
    const action = core.ObjectDefinition.forPlayer(object.getId(), player)?.getInteractions()?.[event.clickType - 1]?.toLowerCase() ?? "";
    if (patch.type.includes("COMPOST")) { Services.binAction(player, patch, action); syncPatch(player, patch); return; }
    const state = stateFor(player, patch);
    if (action === "rake") startWork(player, patch, "rake");
    else if (action === "inspect") inspect(player, patch);
    else if (action === "guide") player.sendMessage(`This patch grows: ${[...Data.CROPS.values()].filter(c => c.type === patch.type).map(c => `${c.name} (${c.level})`).join(", ")}.`);
    else if (action === "check-health") healthCheck(player, patch);
    else if (action === "water") waterPatch(player, patch);
    else if (action === "cure" || action === "prune") cure(player, patch);
    else if (action === "clear" && state.hesporiLoot) Hespori.harvestHespori(player, patch);
    else if (action === "dig" && patch.type === "GRAPES" && !state.crop && !state.compost) digSaltpetre(player, patch);
    else if (["clear", "dig-up", "dig", "remove"].includes(action)) dig(player, patch);
    else if (action === "travel" && state.checked) spiritTravel(player, patch);
    else if (action === "chop-down" && patch.type === "CRYSTAL_TREE") startWork(player, patch, "harvest");
    else if (action === "chop" && patch.type === "CELASTRUS" && state.status === "grown" && !state.lives && requireAxe(player, patch)) {
        state.stump = true; state.nextAt = Number.MAX_SAFE_INTEGER; animate(player, 879);
    }
    else if ((["chop-down", "chop down", "chop"].includes(action) || action === "cut" && patch.type === "REDWOOD") && state.status === "grown" && state.checked) {
        if (!requireAxe(player, patch)) return;
        const crop = Data.CROPS.get(state.crop);
        core.PluginManager.emitCustomEvent("woodcutting:chop", { player, object, logId: Data.WOOD_TREES.has(patch.type) ? crop.produce : Data.itemId("Logs"), removeOnly: patch.type === "FRUIT_TREE", handled: false });
    }
    else if (["harvest", "pick", "pick-from", "collect", "pick-fruit", "pick-apple", "pick-banana", "pick-orange", "pick-leaf", "pick-pineapple", "pick-papaya", "pick-coconut", "pick-dragonfruit", "pick-spine", "pick-cactus", "take", "cut"].includes(action)) startWork(player, patch, "harvest");
    else inspect(player, patch);
    syncPatch(player, patch);
}
// Hay bales, Hay Bales and Haystacks: "most hay bales or any haystack" (Wiki, Hay sack). Exact
// names, so Shayzien locs are not taken for hay.
const HAY_LOC_NAME = /^(?:hay ?bales?|haystack)$/;
/** Empty sack on hay: rsprox captures (local 1000341 t12816-12826; rev 227 Leagues). */
function fillHaySack(player, slot) {
    const sack = player.getInventory().forSlot(slot);
    if (sack?.getId() !== Data.itemId("Empty sack")) return;
    sack.setId(core.ItemIdentifiers.HAY_SACK);
    player.getInventory().refreshItems();
    animate(player, PICKUP_TABLE_ANIMATION);
    player.getPacketSender().sendSound(SCARECROW_SOUND, 1, HAY_SACK_SOUND_DELAY);
    spam(player, "You fill the sack with straw.");
}
const WATER_SOURCES = new Set(["fountain", "sink", "gold sink", "waterpump", "water pump", "pump and drain", "pump and tub", "water barrel", "well"]);
const WATERING_CAN_NAME = /^(?:Watering can(?:\([1-8]\))?|Gricoller's can)$/;
/** human_pickuptable and its sound (rsprox 1108, 1855, 3267, 3275: the same on the click's tick at every source). */
const FILL_CAN_SOUND = 2609;
/** Sources whose line names them: "You fill the watering can from the fountain." (127, 1855) and "... from the water barrel." (3267); the Water pump's is plain (1108, 3275). */
const FILL_CAN_FROM = new Set(["fountain", "water barrel"]);
/** A watering can on a well (3275 types it as a message box). */
const WELL_REFUSES_CAN = "If I drop my watering can down there I don't think I'm likely to get it back.";
/** Ticks between one can filling and the next (rsprox 3267 ticks 1076 and 1080; 3275 ticks 28252 to 28288). */
const FILL_CAN_PERIOD = 4;
/**
 * A can used on a source fills on the click's own tick (after the walk), then every empty can in the
 * inventory follows, lowest slot first, one per FILL_CAN_PERIOD ticks with the same swing, sound and line:
 * one click filled slots 9 to 18 in 3275 (28243 click, fills 28252 to 28288) and slots 7 and 8 in 3267. Only
 * plain empty cans are taken: the 10-stack in 3275 is never filled. Any other input clears WORK and ends it.
 */
function fillWateringCan(player, event, object, source) {
    if (source === "well") {
        player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, WELL_REFUSES_CAN)));
        return;
    }
    if ([core.ObjectIdentifiers.WATER_PUMP_2, core.ObjectIdentifiers.WATER_PUMP_3].includes(object.getId())) {
        player.sendMessage("This water pump is damaged."); return;
    }
    const can = player.getInventory().forSlot(event.itemSlot);
    if (can?.getId() !== event.itemId) return;
    if (!fillCan(player, can, source)) return;
    if (nextEmptyCan(player)) {
        WORK.set(player, { action: "fill-cans", source, position: player.getLocation().clone(), nextTick: workTick + FILL_CAN_PERIOD });
    }
}
/** The lowest-slot empty "Watering can" (not Gricoller's, not a part-filled one). */
function nextEmptyCan(player) {
    const emptyCan = Data.itemId("Watering can");
    const slot = player.getInventory().getSlotForItemId(emptyCan);
    return slot >= 0 ? player.getInventory().forSlot(slot) : null;
}
/** Fills one can with the swing, sound and line; false for a can that is already full. */
function fillCan(player, can, source) {
    if (core.CacheDefinitions.getItem(can.getId()).name === "Gricoller's can") can.setMetaValue(GRICOLLER_WATER_META, 1000);
    else if (can.getId() === Data.itemId("Watering can(8)")) return false;
    else can.setId(Data.itemId("Watering can(8)"));
    player.getInventory().refreshItems();
    animate(player, PICKUP_TABLE_ANIMATION);
    sound(player, FILL_CAN_SOUND);
    spam(player, `You fill the watering can${FILL_CAN_FROM.has(source) ? ` from the ${source}` : ""}.`);
    return true;
}
/** One chained fill; true while more empty cans remain. */
function fillNextCan(player, work) {
    const can = nextEmptyCan(player);
    if (!can) return false;
    fillCan(player, can, work.source);
    work.nextTick = workTick + FILL_CAN_PERIOD;
    return nextEmptyCan(player) !== null;
}
function itemOnObject(event) {
    const { player, itemId: id, object, location } = event;
    WORK.delete(player);
    Tithe.titheItem(event);
    if (event.handled) return;
    const patch = findPatch(object.getId(), location);
    if (!patch) {
        const name = core.ObjectDefinition.forPlayer(object.getId(), player)?.getName()?.toLowerCase() ?? "";
        if (HAY_LOC_NAME.test(name) && id === Data.itemId("Empty sack")) {
            event.handled = true;
            fillHaySack(player, event.itemSlot); return;
        }
        if (WATER_SOURCES.has(name) && WATERING_CAN_NAME.test(core.CacheDefinitions.getItem(id).name)) {
            event.handled = true;
            fillWateringCan(player, event, object, name); return;
        }
        return;
    }
    event.handled = true;
    if (AUTO_RUNNING.has(player) || !canUsePatch(player, patch)) return;
    if (!gate(player) || !player.getInventory().contains(id)) return;
    cancelAuto(player, patch);
    advanceFarm(player);
    const state = stateFor(player, patch);
    if (patch.type.includes("COMPOST")) { Services.binAction(player, patch, "", id, event.itemSlot); syncPatch(player, patch); return; }
    const compostTier = ["Compost", "Supercompost", "Ultracompost"].findIndex(name => id === Data.itemId(name)) + 1;
    if (SEED_BOXES.includes(core.CacheDefinitions.getItem(id).name)) plantFromBox(player, patch, player.getInventory().forSlot(event.itemSlot), id);
    else if (Data.SEEDS.has(id)) plant(player, patch, id);
    else if (treeSeedFor(id, patch)) player.sendMessage(`You can only plant ${treeSeedNoun(treeSeedFor(id, patch))} in a plantpot.`);
    else if (id === Data.itemId("Rake") && (state.crop || state.scarecrow || !state.weeds)) {
        // rsprox.net local 1000340 tick 11205: a rake on a planted bush patch.
        player.sendMessage(`This ${PATCH_NOUNS[patch.type] ?? "patch"} doesn't need weeding right now.`);
    }
    else if (id === Data.itemId("Rake")) startWork(player, patch, "rake");
    else if (id === Data.itemId("Spade") && patch.type === "HESPORI" && state.status === "grown") Hespori.harvestHespori(player, patch);
    else if (id === Data.itemId("Spade")) dig(player, patch);
    else if (id === Data.itemId("Plant cure") || id === Data.itemId("Secateurs") || id === Data.itemId("Magic secateurs")) cure(player, patch, true, id);
    else if (/^Watering can(?:\([1-8]\))?$|^Magic watering can$|^Gricoller's can$/.test(core.CacheDefinitions.getItem(id).name)) waterPatch(player, patch, id, event.itemSlot);
    else if (core.CacheDefinitions.getItem(id).name === "Bottomless compost bucket") Services.useBottomless(player, patch, id, event.itemSlot);
    else if (id === Data.itemId("Amulet of Nature")) {
        farmFor(player).boundPatch = Data.patchKey(patch);
        farmFor(player).boundStatus = state.crop ? state.status : "empty";
        player.sendMessage("You bind the amulet to this patch.");
    }
    else if (compostTier) pourCompost(player, patch, compostTier, () => useTreatmentItem(player, patch, id, "Bucket", "compost"));
    else if (id === Data.itemId("Saltpetre") && patch.type === "GRAPES" && !state.crop && !state.compost) digSaltpetre(player, patch);
    // bucket_sulphurous_fertiliser (33437), as live uses it; the older 13419 became supercompost in January 2024 (Wiki).
    else if (id === core.ItemIdentifiers.SULPHUROUS_FERTILISER_3 && patch.type === "GRAPES" && state.status !== "dead") pourFertiliser(player, patch, id);
    else if (id === Data.itemId("Scarecrow") && patch.type === "FLOWER" && !state.crop && !state.weeds && !state.scarecrow) {
        if (!hasLevel(player, SCARECROW_LEVEL, "scarecrow")) return;
        player.getInventory().deleteNumber(id, 1); state.scarecrow = true;
        core.PluginManager.emitCustomEvent("farming:scarecrow", { player, patch });
    } else if (id === Data.itemId("Empty plant pot") || id === Data.itemId("Plant pot")) {
        // "Plant pot" (5356) is an unused cache item that planting a sapling used to return here: saves may still hold some.
        fillPlantPot(player, patch, state, id);
    } else player.sendMessage("Nothing interesting happens.");
    syncPatch(player, patch);
}
function itemOnItem(event) {
    WORK.delete(event.player);
    const definitions = [event.usedItemId, event.usedWithItemId].map(id => core.CacheDefinitions.getItem(id));
    if (definitions.some(definition => definition.noteTemplate >= 0)) {
        // Notes are accepted only for bottomless filling, never other Farming recipes/storage.
        if (definitions.some(definition => definition.noteTemplate < 0 && definition.name === "Bottomless compost bucket"))
            Services.farmingItemPair(event);
        return;
    }
    Guild.storagePair(event);
    if (!event.handled) Services.farmingItemPair(event);
}
function npcInteraction(event) {
    WORK.delete(event.player);
    Hespori.hesporiNpc(event);
    if (!event.handled) Tithe.titheNpc(event);
    if (!event.handled) Guild.guildNpc(event);
    if (!event.handled) Services.farmingNpc(event);
}
function itemOnNpc(event) {
    WORK.delete(event.player);
    Tithe.titheItemOnNpc(event);
    if (!event.handled) Guild.guildItemOnNpc(event);
    if (!event.handled) Services.farmingItemOnNpc(event);
}
function spellOnObject(event) {
    WORK.delete(event.player);
    const patch = findPatch(event.object.getId(), event.location);
    if (patch && !canUsePatch(event.player, patch)) { event.handled = true; return; }
    Spells.farmingSpell(event, patch);
}
/** A grown tree's Travel opens the spirit tree network's menu (SpiritTrees). */
function spiritTravel(player, patch) {
    core.PluginManager.emitCustomEvent("spirit-trees:open", { player, x: patch.x, y: patch.y, z: patch.z });
}
/** SpiritTrees asks which spirit tree patches the player has grown and checked. */
function grownSpiritTrees(request) {
    const farm = farmFor(request.player);
    for (const p of Data.CACHE.patches.filter(p => p.type === "SPIRIT_TREE" && farm.patches[Data.patchKey(p)]?.checked)) {
        request.patches.push({ x: p.x, y: p.y, z: p.z });
    }
}
function validateTree(event) {
    const pos = event.object.getLocation();
    const patch = findPatch(event.object.getId(), { x: pos.getX(), y: pos.getY(), z: pos.getZ() });
    if (!patch) return;
    const state = stateFor(event.player, patch);
    event.allow = state.status === "grown" && state.checked && !state.stump;
    if (patch.type === "REDWOOD") {
        Redwood.advance(state, Date.now());
        const branch = Redwood.branchIndex(patch, event.object);
        event.allow = state.status === "grown" && state.checked && branch >= 0 && !state.redwoodBranches?.[branch];
    }
}
const FRUIT_TREE_FELLED = "You chop down the fruit tree.";
/** Woodcutting depleted a patch tree ("woodcutting:deplete-tree"): the patch shows its stump, or a redwood spot regrows. */
function depleteTree(event) {
    const pos = event.object.getLocation();
    const patch = findPatch(event.object.getId(), { x: pos.getX(), y: pos.getY(), z: pos.getZ() });
    if (!patch) return;
    event.handled = true;
    const state = stateFor(event.player, patch);
    if (patch.type === "REDWOOD") {
        const branch = Redwood.branchIndex(patch, event.object);
        if (branch < 0 || state.status !== "grown" || !state.checked) return;
        Redwood.advance(state, Date.now());
        state.redwoodBranches ??= [0, 0, 0, 0];
        if (state.redwoodBranches[branch]) return;
        state.redwoodBranches[branch] = Date.now() + Redwood.REGROW_TICKS * 600;
        redwoodRegrowth.set(event.player, Redwood.nextDue(state));
        // A redwood spot is left as before (not `felled`): no capture shows a farmed or wild redwood spot running out.
        syncPatch(event.player, patch);
        return;
    }
    state.stump = true;
    // Wiki (Willow tree (Farming)): chopped to a stump, a willow loses its branches.
    if (state.crop === "WILLOW") state.branches = 0;
    // The main game's wait on league worlds too: a magic patch's stump stood 96 ticks and more in Leagues V (rsprox 910435
    // ticks 4324-4420) and a yew's 43 before it was dug up (910375 ticks 831-874), where wild ones return in 19.
    state.nextAt = Date.now() + event.patchTicks * 600;
    // The chop ends as a wild tree's does: the tree-down sound, then idle (Woodcutting's depleteTree).
    // A fruit tree also says so (rsprox 1853 tick 616, Leagues V); a willow patch says nothing more (local 1000118 tick 600).
    event.felled = true;
    if (patch.type === "FRUIT_TREE") spam(event.player, FRUIT_TREE_FELLED);
    syncPatch(event.player, patch);
}
// Each player is grown when their next patch stage or watered seedling is due - the OSRS
// farming tick, with their account offset - and at least every SWEEP_MS in case something
// changed that nothing reported (a seedling received in a trade, say).
const SWEEP_MS = 5 * Model.MINUTE;
const dueByMinute = new Map(); // minute -> players due within it
const dueMinuteOf = new WeakMap();
const immediate = new Set();
const dirty = new Set(); // players whose patches changed; rescheduled on the next tick
const tracked = new WeakSet();
// The crops harvested and replanted automatically: those picked from the patch, vines included.
const AUTO_TYPES = new Set(["HERB", "ALLOTMENT", "HOPS", "FLOWER", "BELLADONNA", "GRAPES", "BUSH", "CACTUS", "MUSHROOM", "SEAWEED", "SPIRIT_TREE",
    "FRUIT_TREE", "CALQUAT", "CELASTRUS", "TREE", "HARDWOOD_TREE", "REDWOOD"]);
// Nothing is picked from these: harvesting one yourself is its health check, so the cycle pays that XP. A chopped
// tree gives no logs or roots (Wiki: Overgrown, "Trees will not yield tree roots").
const AUTO_CHECK_ONLY = new Set(["SPIRIT_TREE", "TREE", "HARDWOOD_TREE", "REDWOOD"]);
// What a patch must have been treated with for the cycle: ultracompost (3), or saltpetre (1) on a vine patch.
// Wiki (Overgrown): saltpetre "will be automatically re-applied to grapes", from no banked stock.
const autoTreatment = (crop) => (crop?.type === "GRAPES" ? 1 : 3);
// Partially banked automatic harvests belong to this online session only.
const AUTO_PENDING = new WeakMap();
const AUTO_RUNNING = new WeakSet();
const AUTO_DISCONNECTED = new WeakSet();
const seedlingDue = new WeakMap();
// Only owners of depleted redwood spots need sub-minute checks.
const redwoodRegrowth = new Map();
// Players standing in a map square with patches nearby -> their last tile, so nearby patches
// follow them tile by tile without checking anyone who is nowhere near a patch.
const nearPatches = new Map();

function autoBusy(player) { return AUTO_RUNNING.has(player); }

function cancelAuto(player, patch) {
    const pending = AUTO_PENDING.get(player);
    if (!pending) return;
    if (patch) pending.delete(Data.patchKey(patch));
    else pending.clear();
    if (!pending.size) AUTO_PENDING.delete(player);
}

/** Whether content harvests this player's crops at all (a league relic), switched off or not. */
function autoOffered(player) {
    const request = { player, enabled: false };
    core.PluginManager.emitCustomEvent("farming:auto-harvest-rules", request);
    return request.enabled === true;
}

function autoEnabled(player) {
    return autoOffered(player) && farmFor(player).autoHarvestOff !== true;
}

function syncAutomaticPatch(player, patch) {
    dirty.add(player);
    if (nearPatch(player, patch)) syncPatch(player, patch);
}

// What the vault replants the crop with: its seed, else its sapling (Wiki: Overgrown, "Trees will be planted
// from seeds first; saplings will only be used if there are no seeds available").
function vaultStock(farm, crop) {
    const holds = (id, count) => Vault.eligible(id) && Vault.held(farm, id) >= count;
    if (holds(crop.seed, crop.seedCount)) return { id: crop.seed, count: crop.seedCount };
    return crop.sapling && holds(crop.sapling, 1) ? { id: crop.sapling, count: 1 } : null;
}

function automaticHarvest(player, patch, state, expectedLives = state.lives) {
    const farm = farmFor(player), key = Data.patchKey(patch), crop = Data.CROPS.get(state.crop);
    if (!AUTO_TYPES.has(crop?.type) || WORK.get(player)?.patch === patch
        || !tracked.has(player) || AUTO_DISCONNECTED.has(player) || !autoEnabled(player)
        || farmFor(player) !== farm || farm.patches[key] !== state || state.status !== "grown" || state.lives !== expectedLives
        || state.compost !== autoTreatment(crop) || (crop.produce <= 0 && !AUTO_CHECK_ONLY.has(crop.type))
        || !vaultStock(farm, crop)) {
        cancelAuto(player, patch);
        return;
    }
    let credited = false;
    while (state.lives > 0) {
        if (!tracked.has(player) || AUTO_DISCONNECTED.has(player) || !autoEnabled(player)
            || farmFor(player) !== farm || farm.patches[key] !== state || state.status !== "grown"
            || state.crop !== crop.key || state.compost !== autoTreatment(crop) || !vaultStock(farm, crop)) {
            cancelAuto(player, patch);
            return;
        }
        const level = player.getSkillManager().getCurrentLevel(core.Skill.FARMING);
        const attas = Model.activeAnima(farm, Date.now()) === "ATTAS";
        if (AUTO_CHECK_ONLY.has(crop.type)) {
            credited = true;
            if (crop.check && !state.checked) { state.checked = true; award(player, crop.check, patch); }
            state.lives = 0;
            break;
        }
        const tab = player.getBank(core.Bank.getTabForItem(player, crop.produce));
        // Wiki (Overgrown): "The Belladonna patch will be replanted, but not yield Nightshade."
        if (crop.type === "BELLADONNA") {
            credited = true;
            award(player, crop.harvest, patch);
            state.lives = 0;
            break;
        }
        // A flower is one pick of several; the others come one at a time until the patch's lives run out.
        const amount = crop.type === "FLOWER" ? flowerYield(player, crop, level, attas) : 1;
        const item = new core.Item(crop.produce, amount);
        if (tab.getAddableAmount(item) < amount) {
            if (credited) {
                const pending = AUTO_PENDING.get(player) ?? new Map();
                pending.set(key, { patch, state, lives: state.lives });
                AUTO_PENDING.set(player, pending);
                syncAutomaticPatch(player, patch);
            }
            return;
        }
        const before = tab.getAmount(crop.produce);
        tab.add(item, true);
        if (tab.getAmount(crop.produce) !== before + amount) {
            cancelAuto(player, patch);
            return;
        }
        credited = true;
        // A vine's health-check XP is part of harvesting it "yourself" (Wiki: Overgrown); no check task or pet roll.
        if (crop.check && !state.checked) {
            state.checked = true;
            award(player, crop.check, patch);
        }
        award(player, crop.harvest, patch);
        if (crop.type === "FLOWER") state.lives = 0;
        else if (!variableYield(crop) || Math.random() >= saveLifeChance(player, patch, crop, level, attas)) state.lives--;
    }
    cancelAuto(player, patch);
    const exhausted = () => farmFor(player) === farm && farm.patches[key] === state && state.crop === crop.key
        && state.status === "grown" && state.lives === 0 && state.compost === autoTreatment(crop);
    const readyToReplant = () => {
        if (!exhausted() || !tracked.has(player) || AUTO_DISCONNECTED.has(player)
            || !vaultStock(farm, crop)) return false;
        const enabled = autoEnabled(player);
        return enabled && exhausted() && tracked.has(player) && !AUTO_DISCONNECTED.has(player)
            && vaultStock(farm, crop) !== null;
    };
    const discardExhausted = () => {
        if (!exhausted()) return;
        farm.patches[key] = Model.emptyPatch(Date.now(), farm);
        syncAutomaticPatch(player, patch);
    };
    awardPendingPlantExperience(player, patch, state);
    if (!readyToReplant()) { discardExhausted(); return; }
    // The cycle takes the whole patch, a health check included, so the contract is done whatever the crop.
    Guild.completeContract({ player, crop: crop.key, patch });
    if (!readyToReplant()) { discardExhausted(); return; }
    const rules = { player, crop: crop.key, seedId: crop.seed, patch, keepSeed: false,
        grown: false, diseaseFree: false, undying: false, message: null };
    core.PluginManager.emitCustomEvent("farming:plant-rules", rules);
    if (!readyToReplant()) { discardExhausted(); return; }
    const usedSeed = rules.keepSeed !== true, stock = vaultStock(farm, crop);
    if (usedSeed) farm.vault[stock.id] -= stock.count;
    const plantedAt = Date.now();
    farm.patches[key] = { ...Model.emptyPatch(plantedAt, farm), crop: crop.key, compost: autoTreatment(crop),
        plantedAt, plantedTick: Model.tickIndex(plantedAt, farm.offset),
        nextAt: Model.nextGrowth(plantedAt, Data.stageMinutes(crop, 0), farm.offset),
        diseaseFree: rules.diseaseFree === true, undying: rules.undying === true,
        plantExperiencePending: true };
    syncAutomaticPatch(player, patch);
    if (usedSeed) Vault.refreshOpen(player);
    // Live (rsprox 227/910264): the relic's line, when the seed was kept, then the Leprechaun's, both spam, on the replant's tick.
    if (typeof rules.message === "string") spam(player, rules.message);
    const planted = core.ItemDefinition.forId(stock.id)?.getName?.();
    if (planted) spam(player, `The Leprechaun planted your ${planted}.`);
}

function advanceFarm(player, now = Date.now()) {
    if (AUTO_RUNNING.has(player)) return;
    const farm = farmFor(player), matured = [];
    Model.advanceFarm(farm, now, Math.random, tracked.has(player) && !AUTO_DISCONNECTED.has(player)
        ? (patch, state) => matured.push({ patch, state }) : null);
    if (!tracked.has(player) || AUTO_DISCONNECTED.has(player)) return;
    AUTO_RUNNING.add(player);
    try {
        // Publish successful growth before an automatic harvest replaces the patch.
        // This is not a manual harvest and must not credit manual-pick tasks.
        for (const { patch, state } of matured) core.PluginManager.emitCustomEvent("farming:crop-grown", {
            player, crop: state.crop, patch: { x: patch.x, y: patch.y, z: patch.z }, plantedAt: state.plantedAt,
        });
        for (const entry of [...(AUTO_PENDING.get(player)?.values() ?? [])])
            automaticHarvest(player, entry.patch, entry.state, entry.lives);
        for (const { patch, state } of matured) automaticHarvest(player, patch, state);
    } finally {
        AUTO_RUNNING.delete(player);
    }
}

function grow(player, allowAuto = true) {
    const farm = farmFor(player);
    const now = Date.now();
    if (player.getPacketSender().getVarbit(7925)) farm.hosidiusProtected = true;
    if (player.getPacketSender().getVarbit(4465)) farm.faladorProtected = true;
    if (player.getPacketSender().getVarp(4130) >= 16000) farm.fortisProtected = true;
    if (allowAuto) advanceFarm(player, now);
    else Model.advanceFarm(farm, now);
    seedlingDue.set(player, Services.growSeedlings(player, now));
    const bound = farm.patches[farm.boundPatch];
    const status = bound?.crop ? bound.status : "empty";
    if (farm.boundStatus !== status && ["diseased", "dead", "grown"].includes(status) && hasTool(player, "Amulet of Nature")) {
        player.sendMessage(`Your amulet of nature hums: the crop in your bound patch is ${status}.`);
    }
    farm.boundStatus = status;
}
const squareKey = (pos) => `${Math.floor(pos.getX() / 64)}:${Math.floor(pos.getY() / 64)}:${pos.getZ()}`;
/** Shows the nearest patch or charcoal furnace within 64 tiles for each varbit indexed around the player. */
function syncNearby(player) {
    const pos = player.getLocation();
    const nearest = new Map();
    for (const patch of PATCHES_BY_REGION.get(squareKey(pos)) ?? []) {
        const distance = Math.max(Math.abs((Data.patchMinX(patch) + patch.maxX) / 2 - pos.getX()), Math.abs((Data.patchMinY(patch) + patch.maxY) / 2 - pos.getY()));
        if (distance <= 64 && (!nearest.has(patch.varbit) || nearest.get(patch.varbit).distance > distance)) nearest.set(patch.varbit, { patch, distance });
    }
    for (const { patch } of nearest.values()) {
        if (patch.furnace) Charcoal.show(player, patch);
        else syncPatch(player, patch);
    }
}
function unschedule(player) {
    const minute = dueMinuteOf.get(player);
    if (minute !== undefined) dueByMinute.get(minute)?.delete(player);
    dueMinuteOf.delete(player);
    immediate.delete(player);
}
function schedule(player) {
    unschedule(player);
    const now = Date.now();
    const due = Math.min(Model.nextDue(farmFor(player)), seedlingDue.get(player) ?? Infinity, now + SWEEP_MS);
    if (due <= now) { immediate.add(player); return; }
    const minute = Math.ceil(due / Model.worldGrowthDuration(1));
    let players = dueByMinute.get(minute);
    if (!players) dueByMinute.set(minute, players = new Set());
    players.add(player);
    dueMinuteOf.set(player, minute);
}
function refresh(player, allowAuto = true) {
    grow(player, allowAuto);
    syncNearby(player);
    schedule(player);
    dirty.delete(player);
    const redwood = Data.CACHE.patches.find(p => p.type === "REDWOOD");
    const due = Redwood.nextDue(farmFor(player).patches[Data.patchKey(redwood)] ?? {});
    if (due < Infinity) redwoodRegrowth.set(player, due);
    else redwoodRegrowth.delete(player);
}
function farmingTick() {
    workTick++;
    Geomancy.tick();
    for (const [player, due] of redwoodRegrowth) if (due <= Date.now()) refresh(player);
    for (const player of Charcoal.tick()) syncNearby(player);
    for (const player of [...PENDING.keys()]) runPending(player);
    for (const [player, work] of WORK) workStep(player, work);
    for (const player of dirty) schedule(player);
    dirty.clear();
    for (const [player, tile] of nearPatches) {
        const pos = player.getLocation();
        const here = (pos.getZ() << 28) | (pos.getX() << 14) | pos.getY();
        if (here !== tile) { nearPatches.set(player, here); syncNearby(player); }
    }
    // Due players are bucketed by a minute of growth: a real minute at OSRS's speed.
    const minute = Math.floor(Date.now() / Model.worldGrowthDuration(1));
    // Visit occupied buckets instead of replaying every minute after a long pause.
    for (const [dueMinute, due] of dueByMinute) {
        if (dueMinute > minute) continue;
        dueByMinute.delete(dueMinute);
        for (const player of due) { dueMinuteOf.delete(player); immediate.add(player); }
    }
    if (immediate.size === 0) return;
    const batch = [...immediate];
    immediate.clear();
    for (const player of batch) refresh(player);
}
function startTicking() {
    class FarmingTask extends core.Task { execute() { farmingTick(); } }
    core.TaskManager.submit(new FarmingTask(1));
}
function followPatches(player) {
    if (PATCHES_BY_REGION.has(squareKey(player.getLocation()))) nearPatches.set(player, -1);
    else nearPatches.delete(player);
}
function mapSquareChanged({ player }) {
    if (tracked.has(player)) followPatches(player);
}
/** A seedling was just watered: grow it on time even if no patch is due sooner. */
/** Test hook: moves this player's farming clock `ms` forward, then grows as normal. */
function advanceTime(event) {
    const { player, ms } = event;
    if (!tracked.has(player)) return;
    for (const state of Object.values(farmFor(player).patches)) {
        if (Number.isFinite(state.nextAt)) state.nextAt -= ms;
        if (Number.isFinite(state.plantedAt)) state.plantedAt -= ms;
        if (Number.isFinite(state.branchAt)) state.branchAt -= ms;
        if (state.redwoodBranches) state.redwoodBranches = state.redwoodBranches.map(at => at > 0 ? at - ms : 0);
    }
    for (const container of [player.getInventory(), ...player.getBanks()]) {
        for (const item of container?.getItems() ?? []) {
            const at = item?.getMetaValue?.("farming:sapling-at");
            if (at) item.setMetaValue("farming:sapling-at", at - ms);
        }
    }
    seedlingDue.delete(player);
    Charcoal.advanceTime(player, ms);
    refresh(player);
    event.handledBy.push("Farming");
}
/**
 * "farming:growth-clock" { player, at, weeds, minutes, nextAt, period }: answered with the first of the player's
 * growth ticks after `at` and the time between them. Crops another plugin grows grow on this same clock: the Varrock
 * palace garden of Garden of Tranquillity advanced on the ticks the player's allotments did (RSProx
 * GardenOfTraquility ticks 4684, 5678, 6186). `weeds` keeps OSRS's speed, as the patches' own weeds do.
 * `minutes` asks for a longer cycle on the same grid and player offset (Brewing's 640 minutes, the hardwood
 * trees' cycle); left out, it is the five-minute tick.
 * Store `nextAt` and step it by `period`, as patches do with theirs, so "agent:advance-time" can shift it.
 */
function growthClock(request) {
    const { player, at } = request;
    if (!player || !Number.isFinite(at)) return;
    const minutes = Number.isFinite(request.minutes) && request.minutes > 0 ? request.minutes : Data.FORMULAS.growth.tickMinutes;
    const { offset } = farmFor(player);
    request.period = request.weeds ? minutes * Model.MINUTE : Model.growthDuration(minutes);
    request.nextAt = Model.nextGrowth(at, minutes, offset, request.weeds ? 1 : undefined);
}
function noteSeedling(player, at) {
    if (!tracked.has(player) || !Number.isFinite(at)) return;
    seedlingDue.set(player, Math.min(seedlingDue.get(player) ?? Infinity, at));
    dirty.add(player);
}
function login(event) {
    const { player } = event;
    for (const state of Object.values(farmFor(player).patches)) state.hesporiFight = false;
    RENDERED.delete(player);
    // Advance offline growth first: automatic cycles belong to the new online epoch.
    tracked.delete(player);
    cancelAuto(player);
    AUTO_DISCONNECTED.delete(player);
    tracked.add(player);
    followPatches(player);
    refresh(player, false);
}
function logout({ player }) {
    tracked.delete(player);
    cancelAuto(player);
    AUTO_DISCONNECTED.add(player);
    Hespori.hesporiLogout({ player, logout: true });
    runPending(player, true);
    redwoodRegrowth.delete(player);
    WORK.delete(player); RENDERED.delete(player);
    unschedule(player); dirty.delete(player); nearPatches.delete(player); seedlingDue.delete(player);
}
function disconnect({ player }) { cancelAuto(player); AUTO_DISCONNECTED.add(player); }
function cancelWork({ player }) { WORK.delete(player); }

function pauseWork(event) {
    pauseForLevelUp(event, WORK, (player) => WORK.delete(player));
}

/** Every hook the Farming plugin attaches. */
/** world.json's crop growth speed, read before the Farming task starts. */
function readGrowthMultiplier() {
    const configured = core.PluginManager.getPluginConfig(GROWTH_MULTIPLIER_CONFIG);
    // A world mode with its own growth rate answers "farming:growth-rate" (Grid Master: 5x); the
    // world's own setting wins.
    const mode = { rate: 1 };
    core.PluginManager.emitCustomEvent("farming:growth-rate", mode);
    Model.setGrowthMultiplier(Number(configured ?? mode.rate));
}

function attach(api) {
    pluginApi = api;
    api.persistAttribute(FARM_ATTRIBUTE);
    api.onCustomEvent("farming:query-patches", queryPatches);
    api.onServerStartup(readGrowthMultiplier);
    api.onServerStartup(Data.initializeFarmingData);
    api.onCustomEvent("skilling:recipe-catalog", collectGatheringRecipes);
    api.onServerStartup(startTicking);
    api.onPlayerLogin(login);
    api.onPlayerLogin(Tithe.titheLogin);
    api.onCustomEvent("gravestones:grave-location", Tithe.graveOutside);
    api.onPlayerLogin(Rewards.login);
    api.onPlayerLogin(Services.settingsLogin);
    api.onCustomEvent("group-ironman:wipe-tradeables", Vault.wipeForGroupIronman);
    api.onCustomEvent("settings:setting-clicked", Services.settingClicked);
    api.onCustomEvent("equipment:effects", addFarmerSetText);
    api.onCanShop(Rewards.canShop);
    api.onPlayerMapSquareChange(mapSquareChanged);
    api.onPlayerLogout(logout);
    api.onPlayerDisconnect(disconnect);
    api.onPlayerLogout(Vault.logout);
    api.onPlayerLogout(SeedBox.logout);
    api.onInterfaceActionClick(SeedBox.click);
    api.onCustomEvent("interface:closed", SeedBox.closed);
    api.onCustomEvent("player:widget-action", SeedBox.drag);
    api.onCustomEvent("storage:death-containers", Guild.deathContainers);
    api.onInterfaceActionClick(Vault.click);
    api.onCustomEvent("player:widget-action", Vault.drag);
    api.onPlayerLogout(Geomancy.logout);
    api.onPlayerLogout(Tithe.titheLogout);
    api.onPlayerLogout(Rewards.logout);
    api.onPlayerLogout(Tools.logout);
    api.onCustomEvent("omnishop:currency", Rewards.currency);
    api.onCustomEvent("omnishop:describe", Rewards.describe);
    api.onCustomEvent("omnishop:can-buy", Rewards.canBuy);
    api.onCustomEvent("omnishop:purchase", Rewards.purchase);
    api.onCustomEvent("level-up:popup-opened", pauseWork);
    api.onObjectRoute(noteBinClick);
    api.onObjectInteraction(objectInteraction);
    api.onInterfaceActionClick(farmingOptionClick);
    api.onItemOnObject(itemOnObject, { noted: false });
    api.onItemOnItem(itemOnItem);
    api.onNpcInteraction(npcInteraction);
    api.onCustomEvent("npc-dialogue:action", Tithe.titheDialogueAction);
    api.onCustomEvent("npc-dialogue:action", Services.leprechaunDialogueAction);
    api.onNpcDialogueCondition(Services.leprechaunDialogueCondition);
    api.onItemOnNpc(itemOnNpc);
    api.onItemAction(Services.farmingItemAction);
    api.onItemAction(Guild.rewardItem);
    api.onItemAction(Guild.storageAction);
    api.onCustomEvent("seed-box:gather", Guild.seedBoxGather);
    api.onCustomEvent("herb-sack:gather", Guild.herbSackGather);
    api.onGroundItemPickup(Guild.seedBoxPickup);
    api.onGroundItemPickup(Guild.pickup);
    api.onCustomEvent(core.Bank.INVENTORY_OP_EVENT, Guild.bankStorageOp);
    api.onCustomEvent("bank:empty-containers", Guild.bankEmptyContainers);
    api.onSpellOnObject(spellOnObject);
    api.onButtonClick(Spells.farmingButton);
    api.onInterfaceActionClick(Tools.click);
    api.onInterfaceActionClick(Spells.farmingButton);
    api.onInterfaceActionClick(Geomancy.tab);
    api.onCustomEvent("woodcutting:validate-tree", validateTree);
    api.onCustomEvent("spirit-trees:grown", grownSpiritTrees);
    api.onCustomEvent("farming:check-health", Guild.completeContract);
    api.onCustomEvent("farming:harvest", Guild.harvestContract);
    api.onCustomEvent("farming:open-seed-vault", Guild.openSeedVault);
    api.onCustomEvent("door:toggle", Guild.guardGuildDoor);
    api.onPlayerLocationChange(Guild.guardGuildTier);
    api.onCustomEvent("woodcutting:deplete-tree", depleteTree);
    api.onCustomEvent("magic:water-containers", Services.waterContainers);
    api.onCustomEvent("farming:use-water", useWater);
    api.onCustomEvent("magic:humidified", Services.humidified);
    api.onCustomEvent("agent:advance-time", advanceTime);
    api.onCustomEvent("farming:growth-clock", growthClock);
    ignoreInputWhenDue(api);
    api.onCustomEvent("player:world-input", Hespori.hesporiInput);
    api.onCustomEvent("npc-dialogue:action", Hespori.reentryAction);
    api.onCustomEvent("npc-dialogue:action", Services.gardenerTalkAction);
    api.onCustomEvent("interface:changed", Hespori.warningInterfaceChanged);
    api.onCustomEvent("player:world-input", cancelWork);
    api.onCustomEvent("player:interaction-cleared", cancelWork);
    api.onCustomEvent("npc-drops:generated", Hespori.hesporiLoot);
    api.onCustomEvent("npc-drops:claim", Hespori.questHesporiClaim);
    Hespori.attachEcho(api);
    Hespori.attachAchievements(api);
    Commands.attach(api);
    Gardeners.attach(api);
    api.onCustomEvent("bestiary:encounters", Hespori.describeEncounters);
    api.onCustomEvent("hespori:quest-challenge", Hespori.challengeHespori);
    api.onCustomEvent("item-retrieval:items", retrievalItems);
    api.onCustomEvent("items-kept-on-death:notice", deathNotice);
    api.onCustomEvent("group-ironman:wipe-tradeables", Hespori.wipeForGroupIronman);
    api.onCustomEvent("hespori:quest-music", Hespori.answerQuestMusic);
    api.onCustomEvent("hespori:quest-process", Hespori.hesporiProcess);
    api.onCustomEvent("hespori:quest-can-attack", Hespori.hesporiCanAttack);
    api.onCustomEvent("hespori:quest-leave", Hespori.hesporiLogout);
    api.onNpcDeath(Hespori.questHesporiDeath);
    api.onCombatHitRoll(Hespori.hesporiHitRoll);
    api.onCustomEvent("combat:npc-poison", Hespori.hesporiNpcPoison);
    api.onNpcImmune([core.NpcIdentifiers.HESPORI, core.NpcIdentifiers.HESPORI_2], Hespori.hesporiImmune);
    api.onCustomEvent("magic:thrall-attack", Hespori.hesporiThrallAttack);
    api.onCombatHitResolved(Hespori.hesporiHit);
    api.onPlayerDealtDamage(Hespori.hesporiDamage);
    api.onCustomEvent("combat:damage-apply", Hespori.echoDamageApply);
    api.onPlayerDeathItemDrop(Hespori.hesporiDeathDrop);
    api.onPlayerDeathDrops(Hespori.hesporiDeathDrops);
    api.onCustomEvent(UNSAFE_DEATH_EVENT, ({ player }) => Hespori.loseArnosItems(player));
    api.onPlayerDeath(Hespori.hesporiPlayerDeath);
    api.registerNpcCombatMethodProvider(core.NpcIdentifiers.HESPORI, Hespori.HesporiCombat, { singleton: false });
    api.registerNpcCombatMethodProvider(core.NpcIdentifiers.HESPORI_2, Hespori.HesporiCombat, { singleton: false });
}

Object.assign(module.exports, { queryPatches, findPatch, article, addFarmerSetText, FARM_ATTRIBUTE, SCARECROW_LEVEL, SCARECROW_SOUND, farmFor, readGrowthMultiplier, hasLevel, stateFor, hasTool, requireTool, award, give, choose, clearPatch, syncPatch, nearPatch, water, fertilize, pourCompost, cure, harvest, noteSeedling, advanceTime, advanceFarm, cancelAuto, autoBusy, autoOffered, attach, tick: farmingTick, retrievalItems, startBinWork,
    startClear, after, spam, sound, awardPendingPlantExperience });
