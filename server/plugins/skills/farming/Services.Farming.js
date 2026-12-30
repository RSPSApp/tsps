const core = require("./Core.Farming");
const Data = require("./Data.Farming");
const Model = require("./Model.Farming");
const Patches = require("./Patches.Farming");
const Tools = require("./Tools.Farming");
const Gardeners = require("./Gardeners.Farming");

// Nearly every gardener stands within 7 tiles of its patch; Ceto (drift nets, 20 tiles from the
// underwater seaweed) and Cap'n Izzy No-Beard (agility arena, 12) also advertise Pay.
const GARDENER_RANGE = 10;
/**
 * Gardeners with patches or words of their own, by cache name. `range` and `types`: a reach beyond GARDENER_RANGE, bound
 * to the patch types they look after. `which` and `labels` (patch corners): their "which patch" question and its options,
 * in order. `empty`: their answer for a patch with nothing in it.
 * - Alan (Farming Guild) "can be paid to look after crops planted in the allotment, cactus and bush patches" (Wiki: Alan
 *   (Farming Guild)); from his spawn (1265, 3734), wandering 2, the cactus (1264, 3747) is up to 15 tiles away and the
 *   southern allotment (1267, 3723) up to 13. The words are Transcript:Alan (Farming Guild)'s.
 * - Chet (Coral Nurseries): Transcript:Chet's words.
 */
const GARDENER_REACH = {
    Alan: {
        range: 15, types: ["ALLOTMENT", "CACTUS", "BUSH"], which: "I might - which patch were you thinking of?",
        labels: [[1264, 3747, "The Cactus Patch"], [1267, 3732, "The Northern Allotment Patch"],
            [1267, 3723, "The Southern Allotment Patch"], [1260, 3733, "The Bush Patch"]],
    },
    Chet: {
        which: "I suppose. Which nursery were you thinking of?",
        labels: [[3299, 8860, "The eastern nursery."], [3294, 8860, "The western nursery."]],
        empty: "You haven't put any frags in that nursery yet. Do so and I might agree to look after it for you.",
    },
};
const reachOf = (npc, definition) => GARDENER_REACH[(definition ?? npc.getDefinition?.())?.getName?.()] ?? null;
const rangeOf = (npc, definition) => reachOf(npc, definition)?.range ?? GARDENER_RANGE;
// Cache OC_ITEM_OP1; equipment op1 removes, op2 starts the item's worn options.
const WORN_OPTION_PARAM = 451;
/** All Settings > Gameplay: "Automatically smash empty plant pots", the same switch Otto toggles. */
const AUTO_SMASH_POTS_SETTING = 381;
const AUTO_SMASH_POTS_VARBIT = 9614; // brut_smash_pots_automatically
const BARBARIAN_VARBITS = { planting: 9609, smashing: 9610 }; // brut_farming_planting, brut_farming_smashing
const AUTO_SMASH_POTS_LOCKED = "You must complete the Farming portion of Barbarian Training to access this setting.";
/** All Settings > Warnings: "Farming protection payment confirmation" (on: pay without asking). */
const PROTECTION_SETTING = 295;
const PROTECTION_NO_ASK_VARBIT = 98; // settings_warning_confirmation_farming_protection
const NOTED_TEXT = "The leprechaun exchanges your items for banknotes.";
const NOTED_ONE_TEXT = "The leprechaun exchanges your item for a banknote.";
const NOTHING_TO_DEPOSIT = "You didn't have anything to deposit.";
const ALL_DEPOSITED = "You deposit all of your items.";
const SOME_NOT_DEPOSITED = "Some of your items couldn't be deposited.";
const NONE_DEPOSITED = "None of your items could be deposited.";
const COMPOST_NAMES = ["", "Compost", "Supercompost", "Ultracompost", "Rotten tomato"];
const ROTTEN_TOMATO_TIER = 4;
// Rev 241 gamevals human_push and human_pickuptable, with the sounds captured on the bin (recording 1858).
const BIN_LID_ANIMATION = 810;
const BIN_TAKE_ANIMATION = 832;
const BIN_CLOSE_SOUND = 2428;
const BIN_OPEN_SOUND = 2429;
const BIN_TAKE_SOUND = 2436;
const SUPER = new Set(["Pineapple", "Tenti pineapple", "Watermelon", "Coconut", "Half coconut", "Coconut shell", "Papaya fruit", "Calquat fruit", "Poison ivy berries", "White berries", "Jangerberries", "Mushroom", "Dragonfruit", "Snape grass", "Celastrus bark", "White lily", "White tree fruit", "Oak roots", "Willow roots", "Maple roots", "Yew roots", "Magic roots"]);
const COMPOST = new Set(["Weeds", "Grain", "Kebab", "Varlamorian kebab", "Flax", "Cotton boll", "Redberries", "Cadava berries", "Dwellberries", "Potato", "Onion", "Cabbage", "Tomato", "Sweetcorn", "Strawberry", "Lemon", "Lime", "Cooking apple", "Banana", "Orange", "Curry leaf", "Peach", "Watermelon slice", "Barley malt", "Hammerstone hops", "Asgarnian hops", "Jute fibre", "Kelda hops", "Yanillian hops", "Krandorian hops", "Wildblood hops", "Marigolds", "Rosemary", "Nasturtiums", "Woad leaf", "Limpwurt root", "Willow branch", "Rotten apple", "Apple mush", "Seaweed", "Edible seaweed", "Giant seaweed", "Potato cactus", "Leaves", "Oak leaves", "Willow leaves", "Maple leaves", "Yew leaves", "Magic leaves"]);
const SUPER_HERBS = new Set(["TOADFLAX", "AVANTOE", "KWUARM", "SNAPDRAGON", "HUASCA", "CADANTINE", "LANTADYME", "DWARF_WEED", "TORSTOL"]);
const TOOL_CAPACITY = { "Rake": 100, "Seed dibber": 100, "Spade": 100, "Secateurs": 100, "Magic secateurs": 100,
    "Gardening trowel": 100, "Plant cure": 1000, "Bucket": 1000, "Compost": 1000, "Supercompost": 1000, "Ultracompost": 1000,
    "Gricoller's can": 1, "Bottomless compost bucket": 1 };
const CONTAINERS = [["Potato", "Potatoes", 10], ["Onion", "Onions", 10], ["Cabbage", "Cabbages", 10],
    ["Cooking apple", "Apples", 5], ["Banana", "Bananas", 5], ["Orange", "Oranges", 5], ["Strawberry", "Strawberries", 5], ["Tomato", "Tomatoes", 5]];

function cropRewards(player, crop) {
    const base = Data.petRate(crop);
    if (!base) return;
    const level = Math.min(99, player.getSkillManager().getCurrentLevel(core.Skill.FARMING));
    if (crop.type !== "HESPORI" && !Patches.farmFor(player).disableHesporiSeeds) {
        const denominator = ["BARLEY", "HAMMERSTONE"].includes(crop.key) ? 244 : Math.floor(base / 500);
        if (Math.random() < 1 / denominator) {
            const seed = new core.Item(Data.itemId("Hespori seed"));
            if (player.getInventory().getAddableAmount(seed) >= 1 && Patches.give(player, seed.getId()))
                player.sendMessage("You find a Hespori seed!");
        }
    }
    // Farming resources have priority over a pet that would need the final backpack slot.
    core.PluginManager.emitCustomEvent("farming:success", { player, skill: core.Skill.FARMING,
        petChance: (base - 25 * level) / (player.getSkillManager().getExperience(core.Skill.FARMING) >= 200000000 ? 15 : 1) });

}

function binFor(state) {
    return state.bin ??= { count: 0, super: 0, tomatoes: 0, tier: 1, closedAt: 0, open: false };
}
function binValue(patch, state) {
    const bin = binFor(state);
    if (!bin.count) return 0;
    const prefix = patch.type === "BIG_COMPOST" ? "BIG_" : "";
    const key = prefix + ["", "COMPOST", "SUPERCOMPOST", "ULTRACOMPOST", "ROTTEN_TOMATO"][bin.tier];
    const states = Data.CACHE.states[patch.type][key];
    if (bin.open) return states.HARVESTABLE[bin.count - 1];
    if (bin.closedAt) return states.GROWING[Date.now() - bin.closedAt >= (bin.tier === 2 ? 90 : 60) * Model.MINUTE ? 2 : 0];
    return states.FILLING[bin.count - 1];
}
function binAction(player, patch, action, usedId, usedSlot) {
    const bin = binFor(Patches.stateFor(player, patch));
    const capacity = patch.type === "BIG_COMPOST" ? 30 : 15;
    const inventory = player.getInventory();
    if (usedId && core.CacheDefinitions.getItem(usedId).noteTemplate >= 0) {
        player.sendMessage("You cannot use noted items on a compost bin."); return;
    }
    if (action === "dump") {
        if (bin.count) confirmDump(player, patch, bin);
        return;
    }
    // Captures (recording 1858): the push and its sound with the spam line, the bin changing a tick later.
    if (action === "close") {
        if (bin.count !== capacity) { player.sendMessage(`The bin needs ${capacity} items before you can close it.`); return; }
        pushLid(player, BIN_CLOSE_SOUND, "You close the compost bin.");
        Patches.after(player, 1, () => {
            if (!bin.closedAt) bin.closedAt = Date.now();
            bin.open = false;
            player.sendMessage("The contents have begun to rot.");
            Patches.syncPatch(player, patch);
        });
        return;
    }
    if (action === "open") {
        if (!bin.closedAt || Date.now() - bin.closedAt < (bin.tier === 2 ? 90 : 60) * Model.MINUTE) { player.sendMessage("The contents have not finished rotting."); return; }
        pushLid(player, BIN_OPEN_SOUND, "You open the compost bin.");
        Patches.after(player, 1, () => { bin.open = true; Patches.syncPatch(player, patch); });
        return;
    }
    if (usedId === Data.itemId("Volcanic ash")) {
        const amount = capacity === 30 ? 50 : 25;
        if (bin.tier !== 2 || !bin.open || inventory.getAmount(usedId) < amount) {
            player.sendMessage(`Use ${amount} volcanic ash on an open bin of supercompost.`); return;
        }
        inventory.deleteNumber(usedId, amount); bin.tier = 3;
        return;
    }
    if (usedId && /^Compost potion\([1-4]\)$/.test(core.CacheDefinitions.getItem(usedId).name)) {
        if (!bin.open || bin.tier !== 1) { player.sendMessage("Use this on an open bin of compost."); return; }
        dose(player, usedId); bin.tier = 2;
        return;
    }
    const bottomless = usedId !== undefined && core.CacheDefinitions.getItem(usedId).name === "Bottomless compost bucket";
    if (usedId === Data.itemId("Bucket") || action === "empty" || action === "take" || bottomless) {
        if (!bin.open || !bin.count) { player.sendMessage("Open a finished compost bin first."); return; }
        if (bottomless) {
            const bucket = inventory.forSlot(usedSlot);
            if (bucket?.getId() !== usedId || bin.tier === 4 || !chargeBottomless(player, bin.tier, bucket)) return;
            takenFromBin(player, patch, bin);
            return;
        }
        if (!canTakeBinProduct(player, bin)) return;
        Patches.startBinWork(player, patch, { bin }, "take-bin");
        return;
    }
    if (usedId) {
        if (bin.closedAt || bin.open || bin.count >= capacity) { player.sendMessage("You cannot add anything else to this bin."); return; }
        const name = core.CacheDefinitions.getItem(usedId).name;
        const herb = [...Data.CROPS.values()].find(c => c.type === "HERB" && (c.produce === usedId || core.CacheDefinitions.getItem(c.produce).name.replace(/^Grimy /, "").toLowerCase() === name.toLowerCase()));
        const superItem = SUPER.has(name) || (herb && SUPER_HERBS.has(herb.key));
        if (!superItem && !COMPOST.has(name) && !herb) {
            player.sendMessage("That cannot be composted."); return;
        }
        const input = { id: usedId, superItem, tomato: name === "Tomato", bin };
        if (bin.count && (superItem ? bin.super < bin.count : bin.super > 0))
            confirmBinMix(player, patch, input, usedSlot);
        else Patches.startBinWork(player, patch, input);
        return;
    }
    player.sendMessage(`The compost bin contains ${bin.count}/${capacity} items${bin.closedAt && !bin.open ? ", rotting" : ""}.`);
}
// The Wiki specifies a mixing warning; no indexed capture establishes its exact wording.
function confirmBinMix(player, patch, input, slot) {
    const inventory = player.getInventory(), item = inventory.forSlot(slot);
    if (!item || item.getId() !== input.id || item.getAmount() <= 0) return;
    const position = player.getLocation().clone(), area = player.getArea();
    const contents = JSON.stringify(input.bin), stock = JSON.stringify(item);
    Patches.choose(player, [["Yes, mix the ingredients.", () => {
        if (!player.isRegistered() || player.getHitpoints() <= 0 || player.isNeedsPlacement()
            || player.getArea() !== area || !player.getLocation().equals(position)
            || Patches.stateFor(player, patch).bin !== input.bin || JSON.stringify(input.bin) !== contents
            || inventory.forSlot(slot) !== item || JSON.stringify(item) !== stock) return;
        Patches.startBinWork(player, patch, input);
    }], ["No, keep the ingredients.", () => {}]], 0, "Mixing these ingredients will produce normal compost. Continue?");
}
// The Wiki permits discarding contents; no indexed capture establishes the Dump prompt or timing.
function confirmDump(player, patch, bin) {
    const position = player.getLocation().clone(), area = player.getArea();
    const contents = JSON.stringify(bin);
    Patches.choose(player, [["Yes, discard the contents.", () => {
        if (!player.isRegistered() || player.getHitpoints() <= 0 || player.isNeedsPlacement()
            || player.getArea() !== area || !player.getLocation().equals(position)
            || Patches.stateFor(player, patch).bin !== bin || JSON.stringify(bin) !== contents) return;
        Patches.stateFor(player, patch).bin = undefined;
        Patches.syncPatch(player, patch);
        player.sendMessage("You empty the compost bin.");
    }], ["No, keep them.", () => {}]], 0, "Discard all contents of this compost bin?");
}
function pushLid(player, sound, line) {
    player.performAnimation(new core.Animation(BIN_LID_ANIMATION));
    Patches.sound(player, sound);
    Patches.spam(player, line);
}
function takenFromBin(player, patch, bin) {
    Patches.award(player, [0, 4.5, 8.5, 10, 4.5][bin.tier]);
    if (--bin.count === 0) Patches.stateFor(player, patch).bin = undefined;
    Patches.syncPatch(player, patch);
}
function binBottomless(player, bin) {
    return player.getInventory().getItems().find(item => {
        if (item.getAmount() !== 1 || ![core.ItemIdentifiers.BOTTOMLESS_COMPOST_BUCKET,
            core.ItemIdentifiers.BOTTOMLESS_COMPOST_BUCKET_4].includes(item.getId())) return false;
        const charges = Number(item.getMetaValue("farming:charges") ?? 0);
        return Number.isInteger(charges) && charges >= 0 && charges <= 9998
            && (!charges || item.getMetaValue("farming:tier") === bin.tier);
    });
}
function canTakeBinProduct(player, bin) {
    if (bin.tier === ROTTEN_TOMATO_TIER) {
        // Wiki Rotten tomato: no tools; unlike compost, collecting one does not consume a bucket.
        if (player.getInventory().getAddableAmount(new core.Item(Data.itemId("Rotten tomato"))) > 0) return true;
        player.sendMessage("You don't have space to hold a rotten tomato, squishy though it may be.");
        return false;
    }
    if (player.getInventory().contains(Data.itemId("Bucket")) || binBottomless(player, bin)) return true;
    player.sendMessage("You need an empty bucket or a suitable bottomless compost bucket with room.");
    return false;
}
/** Captures: buckets are filled one at a time, the scoop and its sound, the bucket a tick later, every four ticks. */
function takeBinStep(player, work) {
    const { bin } = work.input;
    const inventory = player.getInventory();
    if (Patches.stateFor(player, work.patch).bin !== bin || !bin.open || !bin.count || !canTakeBinProduct(player, bin)) return false;
    if (!work.depositing) {
        player.performAnimation(new core.Animation(BIN_TAKE_ANIMATION));
        Patches.sound(player, BIN_TAKE_SOUND);
        work.depositing = true;
        return 1;
    }
    // Capacity is rechecked above on the output tick, before any output, depletion or XP.
    if (bin.tier === ROTTEN_TOMATO_TIER || inventory.contains(Data.itemId("Bucket"))) {
        if (bin.tier !== ROTTEN_TOMATO_TIER) inventory.deleteNumber(Data.itemId("Bucket"), 1);
        inventory.addItem(new core.Item(Data.itemId(COMPOST_NAMES[bin.tier])));
        // "farming:bin-taken" { player, itemId }: a bucket filled from the bin (or a rotten tomato taken).
        core.PluginManager.emitCustomEvent("farming:bin-taken", { player, itemId: Data.itemId(COMPOST_NAMES[bin.tier]) });
    } else {
        // Choose from the live inventory at output time; ordinary buckets always have priority.
        const bucket = binBottomless(player, bin);
        if (!bucket || !chargeBottomless(player, bin.tier, bucket)) return false;
    }
    takenFromBin(player, work.patch, bin);
    work.depositing = false;
    return bin.count > 0 && (bin.tier === ROTTEN_TOMATO_TIER || inventory.contains(Data.itemId("Bucket"))
        || binBottomless(player, bin)) ? 3 : false;
}
function dose(player, id) {
    const name = core.CacheDefinitions.getItem(id).name;
    const count = Number(name.match(/\((\d)\)$/)[1]);
    player.getInventory().deleteNumber(id, 1);
    player.getInventory().addItem(new core.Item(Data.itemId(count > 1 ? `Compost potion(${count - 1})` : "Vial")));
}
function chargeBottomless(player, tier, bucket, amount = 1, refresh = true) {
    if (!bucket) return false;
    const charges = Number(bucket.getMetaValue("farming:charges") ?? 0);
    if (charges > 0 && bucket.getMetaValue("farming:tier") !== tier) { player.sendMessage("Empty the bucket before changing compost type."); return false; }
    if (charges + amount * 2 > 10000) { player.sendMessage("The bucket is full."); return false; }
    bucket.setMetaValue("farming:charges", charges + amount * 2).setMetaValue("farming:tier", tier);
    bucket.setId(core.ItemIdentifiers.BOTTOMLESS_COMPOST_BUCKET_4);
    if (refresh) player.getInventory().refreshItems();
    return true;
}
// Bottomless compost bucket texts. Pouring, Check, filling from noted compost and the empty-bucket
// warning are from rsprox captures (local recordings 1001537, 1001562, 1001663, 1001664, 1001928);
// the refusals and fullness lines are the Wiki's (Transcript:Bottomless compost bucket).
const BOTTOMLESS_MAX = 10000;
const BOTTOMLESS_NAMES = ["", "compost", "supercompost", "ultracompost"];
const BOTTOMLESS_FILL_SOUND = 2584;
const BOTTOMLESS_POUR_ANIMATION = 8197; // farming_pour_water_bottomlessbucket
/** Uses left after a pour that get a line (captures: 100, 50, 20 and every count from 10 down). */
const BOTTOMLESS_WARN_AT = new Set([100, 50, 20, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
const BOTTOMLESS_NOTED_TEXT = "As you deposit noted buckets of compost into your bottomless compost bucket, you mysteriously receive noted empty buckets back.";
const BOTTOMLESS_WARNING = "Filling the bucket with compost will make the bucket untradeable. If emptied, it will become tradeable again - however <col=7f0000>ALL</col> remaining compost inside it will be <col=7f0000>LOST</col>.";
const bottomlessCharges = bucket => Number(bucket?.getMetaValue("farming:charges") ?? 0);
const bottomlessTier = bucket => bottomlessCharges(bucket) ? Number(bucket.getMetaValue("farming:tier")) : 0;
function bottomlessBox(player, itemId, text) {
    player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.ItemStatementDialogue(0, itemId, text)));
}
/** The line after a pour leaves `left` uses, or none. */
function bottomlessUsesLeftLine(left, tier) {
    if (left === 0) return "Your bottomless compost bucket has run out of compost!";
    if (left === 1) return `Your bottomless compost bucket has a single use of ${BOTTOMLESS_NAMES[tier]} remaining.`;
    return BOTTOMLESS_WARN_AT.has(left) ? `Your bottomless compost bucket has ${left} uses of ${BOTTOMLESS_NAMES[tier]} remaining.` : null;
}
/** Wiki: a bucket with no room for another bucket of compost refuses it. */
function bottomlessFullRefusal(player, charges) {
    if (charges + 2 <= BOTTOMLESS_MAX) return false;
    player.sendMessage(charges >= BOTTOMLESS_MAX
        ? "Your bottomless compost bucket is full. You won't be able to squeeze any more compost in there."
        : "Your bottomless compost bucket is just about full. You won't be able to squeeze any more compost in there.");
    return true;
}
/** The compost `bucket` can take from what is carried: its own kind, else the best carried (Ours). */
function bottomlessInput(player, bucket) {
    const inventory = player.getInventory();
    const stacks = [3, 2, 1].flatMap(tier => {
        const id = Data.itemId(COMPOST_NAMES[tier]), note = core.CacheDefinitions.getItem(id).note;
        return [[tier, note, true], [tier, id, false]].filter(([, held]) => held >= 0 && inventory.getAmount(held) > 0);
    });
    if (!stacks.length) { player.sendMessage("You don't have any compost to fill your bottomless compost bucket with."); return null; }
    const own = bottomlessTier(bucket);
    const match = own ? stacks.find(([tier]) => tier === own) : stacks[0];
    if (match) return { tier: match[0], inputId: match[1], noted: match[2] };
    player.sendMessage(`Your bottomless compost bucket contains ${BOTTOMLESS_NAMES[own]}. Sadly you don't have any more to fill it with any further.`);
    return null;
}
/**
 * Fill or compost on the bucket (captures): how many, the untradeable warning and Yes/No when the
 * bucket is empty, then the noted-buckets line and the box with the new total.
 */
/** `stack` is the noted stack picked (noted compost fills from that stack only), else null. */
function startBottomlessFill(player, bucket, inputId, tier, noted, stack = null) {
    const inventory = player.getInventory();
    if (!inventory.getItems().includes(bucket) || core.CacheDefinitions.getItem(bucket.getId()).noteTemplate >= 0) return;
    const own = bottomlessTier(bucket);
    if (own && own !== tier) {
        player.sendMessage(`Your bottomless compost bucket already contains ${BOTTOMLESS_NAMES[own]}. You cannot fill it with ${BOTTOMLESS_NAMES[tier]}.`);
        return;
    }
    const charges = bottomlessCharges(bucket);
    if (bottomlessFullRefusal(player, charges)) return;
    const held = noted && stack ? stack.getAmount() : inventory.getAmount(inputId);
    const max = Math.min(held, Math.floor((BOTTOMLESS_MAX - charges) / 2));
    if (max < 1) return;
    player.setEnteredAmountAction({ execute: count => {
        const amount = Math.min(Math.floor(Number(count) || 0), max);
        if (amount < 1) return;
        if (bottomlessCharges(bucket)) { commitBottomlessFill(player, bucket, inputId, tier, noted, amount, stack); return; }
        const chain = new core.DialogueChainBuilder();
        chain.add(new core.ItemStatementDialogue(0, core.ItemIdentifiers.BOTTOMLESS_COMPOST_BUCKET, BOTTOMLESS_WARNING));
        chain.add(new core.OptionDialogue(1, { executeOption(option) {
            player.getDialogueManager().reset();
            if (Number(option) === 1) commitBottomlessFill(player, bucket, inputId, tier, noted, amount, stack);
        } }, "Yes.", "No.").setTitle("Do you wish to proceed?"));
        player.getDialogueManager().startDialogues(chain);
    } });
    player.getPacketSender().sendEnterAmountPrompt(`How many ${COMPOST_NAMES[tier]} would you like to fill with? (1 - ${max})`);
}
/** Plan the complete conversion before committing either charges or returned buckets. */
function commitBottomlessFill(player, bucket, inputId, tier, noted, wanted, stack) {
    const inventory = player.getInventory();
    const bucketSlot = inventory.getItems().indexOf(bucket);
    if (bucketSlot < 0) return;
    const own = bottomlessTier(bucket), charges = bottomlessCharges(bucket);
    if (own && own !== tier) return;
    const stackSlot = stack ? inventory.getItems().indexOf(stack) : -1;
    if (stack && (stackSlot < 0 || stack.getId() !== inputId)) return;
    const held = stack ? stack.getAmount() : inventory.getAmount(inputId);
    const amount = Math.min(wanted, held, Math.floor((BOTTOMLESS_MAX - charges) / 2));
    if (amount < 1) return;
    const planned = new inventory.constructor(player).setItems(inventory.getCopiedItems());
    if (stack) planned.deleteAtSlot(stackSlot, amount, false);
    else planned.deleted(inputId, amount, false);
    const emptyId = Data.itemId("Bucket");
    const output = new core.Item(noted ? core.CacheDefinitions.getItem(emptyId).note : emptyId, amount);
    if (planned.getAddableAmount(output) < amount) { inventory.full(); return; }
    if (!chargeBottomless(player, tier, planned.forSlot(bucketSlot), amount, false)) return;
    planned.add(output, false);
    inventory.setItems(planned.getItems()).refreshItems();
    const filled = inventory.forSlot(bucketSlot), total = bottomlessCharges(filled);
    if (noted) player.sendMessage(BOTTOMLESS_NOTED_TEXT);
    Patches.sound(player, BOTTOMLESS_FILL_SOUND);
    const poured = amount === 1 ? "a single bucket" : `${amount.toLocaleString("en-US")} buckets`;
    bottomlessBox(player, filled.getId(), `You fill your bottomless compost bucket with ${poured} of ${BOTTOMLESS_NAMES[tier]}. Your bottomless compost bucket now contains a total of ${total.toLocaleString("en-US")} uses.`);
    if (total >= BOTTOMLESS_MAX) player.sendMessage("Your bottomless compost bucket is now full!");
}
/** Compost (noted or not) used on the bucket, in either order. */
function fillBottomless(player, event, bucketFirst, tier, noted) {
    const inventory = player.getInventory();
    const bucketSlot = bucketFirst ? event.usedItemSlot : event.usedWithItemSlot;
    const inputSlot = bucketFirst ? event.usedWithItemSlot : event.usedItemSlot;
    const bucket = inventory.forSlot(bucketSlot), input = inventory.forSlot(inputSlot);
    if (!bucket || !input || bucketSlot === inputSlot
        || bucket.getId() !== (bucketFirst ? event.usedItemId : event.usedWithItemId)
        || input.getId() !== (bucketFirst ? event.usedWithItemId : event.usedItemId)) return;
    startBottomlessFill(player, bucket, input.getId(), tier, noted, noted ? input : null);
}
function bottomlessCheck(player, item) {
    const charges = bottomlessCharges(item);
    if (!charges) { bottomlessBox(player, item.getId(), "Your compost bucket is currently empty."); return; }
    bottomlessBox(player, item.getId(), `Your bottomless compost bucket is currently holding ${charges.toLocaleString("en-US")} use${charges === 1 ? "" : "s"} of ${BOTTOMLESS_NAMES[bottomlessTier(item)]}.`);
}

function useBottomless(player, patch, id, slot) {
    const bucket = player.getInventory().forSlot(slot);
    if (bucket?.getId() !== id) return;
    const charges = Number(bucket?.getMetaValue("farming:charges") ?? 0);
    if (!charges) { player.sendMessage("The bucket is empty."); return; }
    const tier = Number(bucket.getMetaValue("farming:tier"));
    Patches.pourCompost(player, patch, tier, () => {
        const left = Number(bucket.getMetaValue("farming:charges") ?? 0);
        if (!player.getInventory().getItems().includes(bucket) || !left) return false;
        bucket.setMetaValue("farming:charges", left - 1);
        if (left === 1) bucket.setId(core.ItemIdentifiers.BOTTOMLESS_COMPOST_BUCKET);
        player.getInventory().refreshItems();
        // Captured in the same tick as, and before, the "You treat ..." line.
        const line = bottomlessUsesLeftLine(left - 1, tier);
        if (line) player.sendMessage(line);
        return true;
    }, BOTTOMLESS_POUR_ANIMATION);
}
/**
 * Tree seeds in plant pots, from rsprox captures (127, 2879 and the index's other sowings): the
 * sow line names the seed as a "<tree> tree seed" for the oak-to-magic trees (yew, maple) and
 * capitalises "Magic Tree seed" and "Spirit Tree seed"; every other seed keeps its cache name
 * (palm/papaya/orange/dragonfruit/calquat tree seed, mahogany/teak seed, crystal acorn).
 * Ours: the oak keeps "acorn" and willow follows the yew/maple rule; neither is captured.
 */
function sownSeedNoun(crop) {
    if (crop.key === "MAGIC") return "Magic Tree seed";
    if (crop.type === "SPIRIT_TREE") return "Spirit Tree seed";
    if (crop.type === "TREE" && crop.key !== "OAK") return `${crop.name.toLowerCase()} tree seed`;
    return core.CacheDefinitions.getItem(crop.seed).name.toLowerCase();
}
/**
 * The watering line keeps the seed's cache name ("yew seed", "maple seed", "palm tree seed",
 * "crystal acorn"), except "magic tree seed" and "spirit tree seed"; a hardwood seedling is
 * "the plantpot" (mahogany, teak), as its planting line is. rsprox captures 127, 2879.
 */
function wateredSeedNoun(crop) {
    if (crop.type === "HARDWOOD_TREE") return "plantpot";
    if (crop.key === "MAGIC") return "magic tree seed";
    if (crop.type === "SPIRIT_TREE") return "spirit tree seed";
    return core.CacheDefinitions.getItem(crop.seed).name.toLowerCase();
}
/** A seed above the player's level opens the captured message box (rsprox capture 127, magic seed). */
function seedlingLevelBox(crop) {
    return player => player.getDialogueManager().startDialogues(new core.DialogueChainBuilder()
        .add(new core.StatementDialogue(0, `You need level ${crop.level} Farming to plant that.`)));
}
// Any other spear (poisoned bronze ones too) is refused: Wiki, Scarecrow (trivia).
const SPEAR_NAME = /\bspear\b(?!\s*tips)/i; // not Hunter spear tips, a component
/**
 * Hay sack + Bronze spear, then + Watermelon: rsprox captures (local 1000341 t12836-12849,
 * 1846; rev 227 Leagues). Level 23 and 25 XP on the scarecrow: Wiki, Scarecrow.
 */
function scarecrowStep(event, names) {
    const { player, usedItemId: a, usedWithItemId: b } = event;
    const inventory = player.getInventory();
    const ids = [a, b];
    let finished;
    if (ids.includes(core.ItemIdentifiers.HAY_SACK) && names.includes("Bronze spear")) finished = false;
    else if (ids.includes(core.ItemIdentifiers.HAY_SACK_2) && names.includes("Watermelon")) finished = true;
    else if (ids.includes(core.ItemIdentifiers.HAY_SACK) && names.some(name => SPEAR_NAME.test(name))) {
        event.handled = true;
        player.sendMessage("Waste this spear on a scarecrow? I think not - maybe I should find a bronze spear instead.");
        return true;
    } else return false;
    event.handled = true;
    // Ours: the Wiki gives the level but no refusal text, so hasLevel's generic line is used.
    if (!Patches.hasLevel(player, Patches.SCARECROW_LEVEL, "scarecrow")) return true;
    // Live took the first of each ingredient, not the clicked one, and put the result in the
    // first free slot (1846 t11682: spear 18 on sack 17 -> 16; t11685: watermelon 13 -> 11).
    inventory.deleteNumber(a, 1); inventory.deleteNumber(b, 1);
    inventory.addItem(new core.Item(finished ? core.ItemIdentifiers.SCARECROW : core.ItemIdentifiers.HAY_SACK_2));
    if (!finished) {
        Patches.sound(player, Patches.SCARECROW_SOUND);
        Patches.spam(player, "You stick the bronze spear through the hay sack.");
        return true;
    }
    Patches.spam(player, "You stick a watermelon on top of the hay sack.");
    player.sendMessage("This would be ideal for scaring birds!");
    Patches.award(player, 25);
    return true;
}
function farmingItemPair(event) {
    const { player, usedItemId: a, usedWithItemId: b } = event;
    const inventory = player.getInventory();
    if (!inventory.contains(a) || !inventory.contains(b)) return;
    const names = [core.CacheDefinitions.getItem(a).name, core.CacheDefinitions.getItem(b).name];
    if (scarecrowStep(event, names)) return;
    const crop = [...Data.CROPS.values()].find(c => c.sapling && (c.seed === a || c.seed === b));
    if (crop && (a === Data.itemId("Filled plant pot") || b === Data.itemId("Filled plant pot"))) {
        event.handled = true;
        if (!Patches.requireTool(player, "Gardening trowel")) return;
        if (!Patches.hasLevel(player, crop.level, "seedling", seedlingLevelBox(crop))) return;
        // Content may keep the seed ("farming:sow-pot", a league fragment); a one-off sapling is always used.
        const sow = { player, seedId: crop.seed, keepSeed: false };
        core.PluginManager.emitCustomEvent("farming:sow-pot", sow);
        if (!sow.keepSeed || Data.ONE_OFF_SAPLINGS.has(crop.seed)) inventory.deleteNumber(crop.seed, 1);
        inventory.deleteNumber(Data.itemId("Filled plant pot"), 1);
        inventory.addItem(new core.Item(crop.seedling));
        Patches.spam(player, `You sow ${Patches.article(sownSeedNoun(crop))} in the plantpot.<br>It needs watering before it will grow.`);
        return;
    }
    const seedling = [...Data.CROPS.values()].find(c => c.seedling === a || c.seedling === b);
    if (seedling) {
        const can = a === seedling.seedling ? b : a;
        if (!/^Watering can(?:\([1-8]\))?$|^Magic watering can$|^Gricoller's can$/.test(core.CacheDefinitions.getItem(can).name)) return;
        event.handled = true;
        const canSlot = a === seedling.seedling ? event.usedWithItemSlot : event.usedItemSlot;
        if (!Patches.water(player, can, canSlot, false)) return;
        Patches.spam(player, `You water the ${wateredSeedNoun(seedling)}.`);
        const slot = a === seedling.seedling ? event.usedItemSlot : event.usedWithItemSlot;
        const saplingAt = Model.nextGrowth(Date.now(), 5, Patches.farmFor(player).offset);
        inventory.forSlot(slot).setId(seedling.wateredSeedling).setMetaValue("farming:sapling-at", saplingAt);
        Patches.noteSeedling(player, saplingAt);
        inventory.refreshItems();
        return;
    }
    const bucketFirst = names[0] === "Bottomless compost bucket";
    if (bucketFirst || names[1] === "Bottomless compost bucket") {
        const inputId = bucketFirst ? b : a;
        const definition = core.CacheDefinitions.getItem(inputId);
        const noted = definition.noteTemplate >= 0;
        const baseId = noted ? definition.note : inputId;
        const tier = COMPOST_NAMES.slice(1, 4).findIndex(name => Data.itemId(name) === baseId) + 1;
        if (tier) {
            event.handled = true;
            fillBottomless(player, event, bucketFirst, tier, noted);
            return;
        }
    }
    const compostTier = COMPOST_NAMES.slice(1, 4).findIndex(name => Data.itemId(name) === a || Data.itemId(name) === b) + 1;
    if (compostTier === 2 && (a === Data.itemId("Volcanic ash") || b === Data.itemId("Volcanic ash"))) {
        event.handled = true;
        if (inventory.getAmount(Data.itemId("Volcanic ash")) < 2) { player.sendMessage("You need two volcanic ash."); return; }
        inventory.deleteNumber(Data.itemId("Volcanic ash"), 2);
        inventory.deleteNumber(Data.itemId("Supercompost"), 1);
        inventory.addItem(new core.Item(Data.itemId("Ultracompost")));
        return;
    }
    const potion = [a, b].find(id => /^Compost potion\([1-4]\)$/.test(core.CacheDefinitions.getItem(id).name));
    if (compostTier === 1 && potion) {
        event.handled = true;
        dose(player, potion);
        inventory.deleteNumber(Data.itemId("Compost"), 1);
        inventory.addItem(new core.Item(Data.itemId("Supercompost")));
        return;
    }
    for (const [produce, plural, capacity] of CONTAINERS) {
        if (a !== Data.itemId(produce) && b !== Data.itemId(produce)) continue;
        const container = a === Data.itemId(produce) ? b : a;
        const name = core.CacheDefinitions.getItem(container).name;
        const current = name === (capacity === 10 ? "Empty sack" : "Basket") ? 0 : name.startsWith(`${plural}(`) ? Number(name.match(/\((\d+)\)/)?.[1]) : -1;
        if (current < 0 || current >= capacity) continue;
        event.handled = true;
        const amount = Math.min(capacity - current, inventory.getAmount(Data.itemId(produce)));
        inventory.deleteNumber(Data.itemId(produce), amount);
        inventory.deleteNumber(container, 1);
        inventory.addItem(new core.Item(Data.itemId(`${plural}(${current + amount})`)));
        return;
    }
}
/** Turns due watered seedlings into saplings; returns when the next one is due, or Infinity. */
function growSeedlings(player, now) {
    let next = Infinity;
    for (const container of [player.getInventory(), ...player.getBanks()]) {
        if (!container) continue; // Bank tabs are created lazily, including for bots.
        let changed = false;
        for (const item of container.getItems()) {
            const crop = item && item.getAmount() > 0 && Data.WATERED_SEEDLINGS.get(item.getId());
            if (!crop) continue;
            const at = item.getMetaValue("farming:sapling-at");
            if (!at) {
                const due = Model.nextGrowth(now, Data.FORMULAS.growth.tickMinutes, Patches.farmFor(player).offset);
                item.setMetaValue("farming:sapling-at", due);
                next = Math.min(next, due);
            } else if (now >= at) { item.setId(crop.sapling).setMetaValue("farming:sapling-at", undefined); changed = true; }
            else next = Math.min(next, at);
        }
        if (changed) container.refreshItems();
    }
    return next;
}
function waterContainers({ containers }) {
    for (const crop of Data.CROPS.values()) if (crop.seedling) containers.set(crop.seedling, crop.wateredSeedling);
    for (let charges = 1; charges < 8; charges++) containers.set(Data.itemId(`Watering can(${charges})`), Data.itemId("Watering can(8)"));
}
function humidified({ player }) {
    // Assign the same persistent farming-clock deadline used for hand-watered seedlings.
    Patches.noteSeedling(player, growSeedlings(player, Date.now()));
}
function toolCapacity(name) {
    return TOOL_CAPACITY[name] ?? (/^Watering can|^Gricoller's can$/.test(name) ? 1 : 0);
}
/** The name a leprechaun stores an item under: its unnoted form's. */
function toolName(itemId) {
    const definition = core.CacheDefinitions.getItem(itemId);
    return core.CacheDefinitions.getItem(definition.noteTemplate >= 0 ? definition.note : itemId).name;
}
/** `quiet`: Deposit-all says one line for the lot (depositAllTools), not one per item. */
function storeTool(player, slot, maximum = Infinity, quiet = false) {
    const inventory = player.getInventory(), item = inventory.forSlot(slot);
    if (!item || item.getId() < 0) return false;
    const definition = core.CacheDefinitions.getItem(item.getId());
    const id = definition.noteTemplate >= 0 ? definition.note : item.getId();
    const name = core.CacheDefinitions.getItem(id).name;
    const watering = /^Watering can|^Gricoller's can$/.test(name);
    const capacity = toolCapacity(name);
    if (!capacity) return false;
    const farm = Patches.farmFor(player), tools = farm.tools;
    if (/secateurs/i.test(name) && Object.entries(tools).some(([key, count]) => count > 0
        && +key !== id && /secateurs/i.test(core.CacheDefinitions.getItem(+key).name))) {
        if (!quiet) player.sendMessage("Withdraw your stored secateurs before storing a different kind.");
        return true;
    }
    const used = Object.entries(tools).reduce((sum, [key, count]) => {
        const other = core.CacheDefinitions.getItem(+key).name;
        return sum + (watering ? /^Watering can|^Gricoller's can$/.test(other) ? count : 0
            : /secateurs/i.test(name) ? /secateurs/i.test(other) ? count : 0 : other === name ? count : 0);
    }, 0);
    const amount = Math.min(inventory.getAmount(item.getId()), capacity - used, maximum);
    if (amount <= 0) { if (!quiet) player.sendMessage("I cannot store any more of those."); return true; }
    if (capacity === 1) {
        (farm.toolMeta ??= {})[id] = core.Item.cloneMeta(item.getMeta());
        inventory.deleteAtSlot(slot);
    } else inventory.deleteNumber(item.getId(), amount);
    tools[id] = (tools[id] ?? 0) + amount;
    return true;
}
/**
 * Deposit-all, from the leprechaun's option or his store's button (rsprox 4221, rev 238, normal world 367): every tool
 * that fits is stored with no line per item, then one line for the lot. Other items carried don't count.
 * - "You didn't have anything to deposit." when no tool was carried (ticks 104 and 148);
 * - "You deposit all of your items." when every tool carried was stored (ticks 1201 and 1226);
 * - "Some of your items couldn't be deposited." when tools are left over (ticks 327 and 1191, with noted buckets past
 *   the store's 1,000);
 * - "None of your items could be deposited." when none fitted (ticks 344 and 353).
 */
function depositAllTools(player) {
    const inventory = player.getInventory(), storable = (item) => item && item.getId() >= 0 && toolCapacity(toolName(item.getId())) > 0;
    let carried = false, stored = false;
    for (let slot = 0; slot < inventory.capacity(); slot++) {
        const item = inventory.forSlot(slot);
        if (!storable(item)) continue;
        carried = true;
        const id = item.getId(), before = inventory.getAmount(id);
        storeTool(player, slot, Infinity, true);
        if (inventory.getAmount(id) < before) stored = true;
    }
    if (!carried) player.sendMessage(NOTHING_TO_DEPOSIT);
    else if (!inventory.getValidItems().some(storable)) player.sendMessage(ALL_DEPOSITED);
    else player.sendMessage(stored ? SOME_NOT_DEPOSITED : NONE_DEPOSITED);
}
function farmingItemOnNpc(event) {
    const { player, target, itemId: id } = event;
    const targetName = (event.definition ?? target.getDefinition())?.getName();
    // Fayeth names what a compostable item is good for (Transcript:Fayeth): the bin's own
    // SUPER/COMPOST sets decide which of her two variants plays. Anything else falls through.
    if (targetName === "Fayeth") {
        const definition0 = core.CacheDefinitions.getItem(id);
        const held = definition0.noteTemplate >= 0 ? definition0.note : id;
        const heldName = core.CacheDefinitions.getItem(held).name;
        const variant = SUPER.has(heldName) ? "using-a-suitable-item-for-supercompost"
            : COMPOST.has(heldName) ? "using-a-suitable-item-for-compost" : null;
        if (!variant) return;
        const start = { player, npc: target, npcId: target.getId(), variant, exact: true, handled: false };
        core.PluginManager.emitCustomEvent("npc-dialogue:start", start);
        if (start.handled === true) event.handled = true;
        return;
    }
    if (!targetName?.toLowerCase().includes("leprechaun")) return;
    event.handled = true;
    if (!player.getInventory().contains(id)) return;
    const definition = core.CacheDefinitions.getItem(id);
    const unnoted = definition.noteTemplate >= 0 ? definition.note : id;
    const name = core.CacheDefinitions.getItem(unnoted).name;
    if (toolCapacity(name)) {
        if (!player.getLocation().isWithinDistance(target.getLocation(), 5)) return;
        const pin = { player, feature: "tool-leprechaun", resume: () => {
            // The player may rearrange inventory while the keypad is open.
            if (player.getInventory().forSlot(event.slot)?.getId() === id) farmingItemOnNpc(event);
        } };
        core.PluginManager.emitCustomEvent("bank-pin:guard", pin);
        if (pin.locked) return;
    }
    if (storeTool(player, event.slot)) return;
    const harvested = ["Weeds", "Willow branch"].includes(name) || [...Data.CROPS.values()].some(c => c.sapling === id || (!Data.WOOD_TREES.has(c.type) && c.produce === id)
        || (c.type === "HERB" && core.CacheDefinitions.getItem(c.produce).name.replace(/^Grimy /, "").toLowerCase() === name.toLowerCase()));
    const loc = target.getLocation();
    if (name === "Cabbage" && loc.getX() > 3040 && loc.getX() < 3070 && loc.getY() > 3280 && loc.getY() < 3320) {
        player.sendMessage("I won't note cabbages here!"); return;
    }
    if (!harvested || definition.noteTemplate >= 0 || definition.note < 0) { player.sendMessage("I can note harvested produce and store farming tools."); return; }
    const inventory = player.getInventory(), amount = inventory.getAmount(id);
    // Reserve the complete output after freeing the produce slots, including stack limits.
    const planned = new inventory.constructor(player);
    planned.setItems(inventory.getCopiedItems());
    for (let slot = 0; slot < planned.capacity(); slot++) {
        const item = planned.forSlot(slot);
        if (item.getId() === id) planned.deleteAtSlot(slot, item.getAmount(), false);
    }
    const noted = new core.Item(definition.note, amount);
    if (planned.getAddableAmount(noted) < amount) { inventory.full(); return; }
    inventory.deleteNumber(id, amount);
    inventory.addItem(noted);
    notedBox(player, id, amount);
}
/**
 * rsprox captures (rev 241: potatoes, weeds, tomatoes, grimy guam and strawberries at the
 * Catherby, Ardougne, Falador, Hosidius and Varlamore leprechauns): on the tick the notes
 * appear live sends this line as a mesbox chat line and opens the objectbox with the unnoted
 * item at zoom 400. A single item reads "your item for a banknote" (rsprox.net recording 1851,
 * rev 227: one coconut).
 */
function notedBox(player, itemId, amount) {
    const text = amount === 1 ? NOTED_ONE_TEXT : NOTED_TEXT;
    player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.ItemStatementDialogue(0, itemId, text)));
}
function isGardenerPayment(action) {
    return /^pay(?:$| \()/i.test(action ?? "");
}
/** Wiki (Overgrown): "Talk to a leprechaun to disable the auto-harvest." The choices' and lines' wording is ours. */
function offerAutoSwitch(player, npc) {
    const farm = Patches.farmFor(player), off = farm.autoHarvestOff === true;
    const near = () => player.getLocation().isWithinDistance(npc.getLocation(), 5);
    Patches.choose(player, [["Use the tool store.", () => {
        if (near()) Tools.open(player, npc);
    }], [`Turn automatic harvesting ${off ? "on" : "off"}.`, () => {
        if (!near()) return;
        farm.autoHarvestOff = !off;
        player.sendMessage(`Automatic harvesting is now ${off ? "on" : "off"}.`);
    }]]);
}
/** The transcript's "Yes please." target ("Tool Leprechaun{{!}}Amazing Farming Equipment Store"). */
const TOOL_STORE_TARGET = /Amazing Farming Equipment Store/;
/** npc-spawns: the Weiss patch's Tool Leprechaun (cache 8406 transforms to 0 after Making Friends with My Arm). */
const WEISS_TOOL_LEPRECHAUN_ID = 8406;
const WEISS_LEPRECHAUN_CONDITION = "When talking to the Weiss Leprechaun:";
/**
 * The standard transcript's "Why are you here in Weiss?" option carries the Wiki's
 * "When talking to the Weiss Leprechaun:" guard. Every leprechaun shares the name, so
 * answer it from the spawn instead of showing the Weiss question everywhere.
 */
function leprechaunDialogueCondition(event) {
    if (event.text !== WEISS_LEPRECHAUN_CONDITION) return;
    return event.npc?.getRealId?.() === WEISS_TOOL_LEPRECHAUN_ID;
}
/**
 * Talk-to's "Yes please." (npc-dialogues.json) opens the native storage. The transcript
 * closes its chatbox as the step ends, so the store opens the tick after (no recording;
 * the Wiki transcript only shows the store after the option).
 */
function leprechaunDialogueAction(event) {
    const { player, npc } = event;
    if (event.handled || event.action !== "open_interface" || !TOOL_STORE_TARGET.test(String(event.target ?? ""))) return;
    const name = event.definition?.getName?.() ?? npc?.getDefinition?.()?.getName?.() ?? "";
    if (!/^Tool Leprechaun/i.test(name) || !npc) return;
    event.handled = true;
    event.end = true;
    const open = () => {
        if (!player.isRegistered() || player.getDialogueManager().isActive()) return;
        Tools.open(player, npc);
    };
    // After the chatbox closes: a PIN-protected farmer answers the keypad first, as Exchange
    // does. Guarding while the transcript is still closing would send its interface removal
    // over the keypad.
    core.TaskManager.submit(new core.CountdownTask(player, 1, () => {
        if (!player.isRegistered() || player.getDialogueManager().isActive()
            || !player.getLocation().isWithinDistance(npc.getLocation(), 5)) return;
        const pin = { player, feature: "tool-leprechaun", resume: open };
        core.PluginManager.emitCustomEvent("bank-pin:guard", pin);
        if (!pin.locked) open();
    }));
}
function farmingNpc(event) {
    const { player, npc, definition } = event;
    const name = definition?.getName() ?? npc.getDefinition()?.getName() ?? "";
    const action = definition?.getActions()?.[event.clickType - 1]?.toLowerCase();
    if (name === "Arno" && action === "talk-to") {
        event.handled = true;
        const farm = Patches.farmFor(player);
        Patches.choose(player, [[`${farm.disableHesporiSeeds ? "Enable" : "Disable"} Hespori seed drops`, () => {
            farm.disableHesporiSeeds = !farm.disableHesporiSeeds;
            player.sendMessage(`Hespori seed drops ${farm.disableHesporiSeeds ? "disabled" : "enabled"}.`);
        }]]);
        return;
    }
    if (/^Tool Leprechaun/i.test(name)) {
        // Talk-to plays the NPC's transcript (NpcDialogues); its "Yes please." opens the
        // store through leprechaunDialogueAction. Only a league's Overgrown relic replaces
        // the transcript with its own automatic-harvest switch.
        if (action === "talk-to" && !Patches.autoOffered(player)) return;
        event.handled = true;
        if (!player.getLocation().isWithinDistance(npc.getLocation(), 5)) return;
        const pin = { player, feature: "tool-leprechaun", resume: () => farmingNpc(event) };
        core.PluginManager.emitCustomEvent("bank-pin:guard", pin);
        if (pin.locked) return;
        if (action === "deposit-all") {
            depositAllTools(player);
            return;
        }
        if (action === "talk-to") offerAutoSwitch(player, npc);
        else Tools.open(player, npc);
        return;
    }
    if (!isGardenerPayment(action) && action !== "pay-fare" && action !== "talk-to") return;
    const patches = Data.CACHE.patches.filter(p => withinRange(npc, p, definition));
    // A "Pay" option alone does not make an NPC a gardener: Bonzo (contest fee), Saniboch
    // (Brimhaven entrance) and the Blast Furnace foreman all advertise Pay. A gardener only
    // exists where a patch does, so never claim an NPC with no patch nearby.
    if (!patches.length) return;
    const gardened = gardenedPatches(player, npc, definition);
    const named = directedPatches(npc, gardened, definition, action);
    const relevant = (named.length ? named : gardened).filter(p => {
        const s = Patches.farmFor(player).patches[Data.patchKey(p)];
        const c = s?.crop && Data.CROPS.get(s.crop);
        return c && (c.payment.length || Data.WOOD_TREES.has(c.type) || c.type === "FRUIT_TREE");
    });
    // Gardener NPCs advertise Pay; never hijack unrelated NPC conversations near a patch.
    if (!definition?.getActions()?.some(isGardenerPayment)) return;
    event.handled = true;
    if (action === "talk-to") {
        // Talk-to is the gardener's menu (Gardeners.Farming); its questions come back to gardenerTalkAction.
        Gardeners.talk(player, npc, definition, gardenerQuestions(player, npc, definition));
        return;
    }
    if (!relevant.length) {
        const empty = reachOf(npc, definition)?.empty;
        // Captured from the tree gardeners; the others keep the server's own line.
        if (empty) gardenerSays(player, npc, empty);
        else if (patches.some(p => ["TREE", "FRUIT_TREE", "HARDWOOD_TREE", "SPIRIT_TREE", "CALQUAT"].includes(p.type)))
            gardenerSays(player, npc, "You don't have a sapling planted in that patch. Plant one and I might agree to look after it for you.");
        else player.sendMessage("Plant a crop before asking me to look after it.");
        return;
    }
    const entries = relevant.map(p => {
        const crop = Data.CROPS.get(Patches.stateFor(player, p).crop);
        return [`${Patches.stateFor(player, p).status === "grown" && (Data.WOOD_TREES.has(crop.type) || crop.type === "FRUIT_TREE") ? "Clear" : "Protect"} ${crop.name} (${p.x}, ${p.y})`,
            () => askGardener(player, npc, p)];
    });
    if (entries.length === 1) entries[0][1]();
    else Patches.choose(player, entries);
}
// Planted as saplings, so an empty one is "You don't have a sapling planted" (Wiki: Fayeth, Alexandra).
const TREE_PATCHES = ["TREE", "FRUIT_TREE", "HARDWOOD_TREE", "SPIRIT_TREE", "CALQUAT", "REDWOOD", "CELASTRUS"];
/** The patch types a gardener looks after: those with a protection payment, and the trees they fell. */
let gardenedTypes = null;
function isGardened(type) {
    gardenedTypes ??= new Set([...Data.CROPS.values()].filter(c => c.payment.length || Data.WOOD_TREES.has(c.type) || c.type === "FRUIT_TREE").map(c => c.type));
    return gardenedTypes.has(type);
}
/** A Pay option that names its patch (Farming Guild: "Pay (Redwood tree)", "Pay (tree patch)") binds it to that type. */
const PAY_PATCH_TYPES = { "tree patch": "TREE", "fruit tree": "FRUIT_TREE", "redwood tree": "REDWOOD", "celastrus tree": "CELASTRUS", "spirit tree": "SPIRIT_TREE" };
const actionsOf = (npc, definition) => (definition ?? npc.getDefinition?.())?.getActions?.() ?? [];
function namedPatchTypes(npc, definition) {
    return actionsOf(npc, definition)
        .map(action => PAY_PATCH_TYPES[/^pay \((.+)\)$/i.exec(action ?? "")?.[1]?.toLowerCase()]).filter(Boolean)
        .concat(reachOf(npc, definition)?.types ?? []);
}
/** Where a gardener belongs: the spawn tile, so one who has wandered off still looks after all of their own patches. */
const postOf = npc => npc.getSpawnPosition?.() ?? npc.getLocation();
const withinRange = (npc, p, definition) => {
    const pos = postOf(npc);
    const range = rangeOf(npc, definition);
    return p.z === pos.getZ() && Math.abs(p.x - pos.getX()) <= range && Math.abs(p.y - pos.getY()) <= range;
};
/** Could `npc` look after `p`: a gardener (a Pay option) near it, whose named patch types (if any) include it. */
function couldGarden(npc, p, definition) {
    if (!actionsOf(npc, definition).some(isGardenerPayment) || !withinRange(npc, p, definition)) return false;
    const named = namedPatchTypes(npc, definition);
    return !named.length || named.includes(p.type);
}
const distance = (npc, p) => Math.hypot(p.x - postOf(npc).getX(), p.y - postOf(npc).getY());
/**
 * The patches `npc` looks after. The Farming Guild and Fossil Island gardeners stand within reach of each other's
 * patches, so a patch is the gardener's only if its Pay option names that patch type or, with none named, no other
 * gardener that could look after it stands nearer (Alexandra's redwood, Taylor's celastrus, one squirrel's
 * hardwood patch).
 */
function gardenedPatches(player, npc, definition) {
    const near = Data.CACHE.patches.filter(p => isGardened(p.type) && couldGarden(npc, p, definition));
    if (namedPatchTypes(npc, definition).length) return near;
    const others = [];
    for (const other of core.World.getNpcs()) if (other && other !== npc && other.getId?.() !== npc.getId() && other.getHitpoints?.() > 0) others.push(other);
    return near.filter(p => !others.some(other => couldGarden(other, p) && distance(other, p) < distance(npc, p)));
}
function grownTree(player, p) {
    const state = Patches.stateFor(player, p);
    const crop = state.crop && Data.CROPS.get(state.crop);
    return !!crop && state.status === "grown" && (Data.WOOD_TREES.has(crop.type) || crop.type === "FRUIT_TREE");
}
/** What the gardener's menu asks (Gardeners.menu): to chop a tree of theirs that has grown, to look after any other patch. */
function gardenerQuestions(player, npc, definition) {
    const mine = gardenedPatches(player, npc, definition);
    const grown = mine.filter(p => grownTree(player, p));
    return { chop: grown.length > 0, lookAfter: grown.length < mine.length };
}
const COMPASS = { north: "northern", south: "southern", east: "eastern", west: "western",
    "north-west": "northwestern", "north-east": "northeastern", "south-west": "southwestern", "south-east": "southeastern" };
/**
 * "The northern allotment|The southern allotment" (rsprox captures: Dantaera, 1000296 tick 384215), "The
 * northeastern allotment" (Wiki, Marisi): each patch named by the direction its Pay option gives, north the higher
 * one. Ours: a patch other than an allotment is "the <type> patch", and one with no Pay direction is named by type.
 */
function patchLabels(npc, patches, definition) {
    const labelled = reachOf(npc, definition)?.labels
        ?.map(([x, y, text]) => [text, patches.find(p => p.x === x && p.y === y)]).filter(([, p]) => p);
    if (labelled?.length === patches.length) return labelled;
    const directions = actionsOf(npc, definition)
        .map(action => /^pay \((.+)\)$/i.exec(action ?? "")?.[1]?.toLowerCase()).filter(Boolean);
    const noun = p => p.type === "ALLOTMENT" ? "allotment" : `${p.type.toLowerCase().replace(/_/g, " ")} patch`;
    if (directions.length !== patches.length || directions.some(d => !COMPASS[d])) return patches.map(p => [`The ${noun(p)}`, p]);
    const left = [...patches];
    return directions.map(direction => {
        const score = p => (direction.includes("north") ? p.y : direction.includes("south") ? -p.y : 0) * 1000
            + (direction.includes("east") ? p.x : direction.includes("west") ? -p.x : 0);
        left.sort((a, b) => score(b) - score(a));
        const p = left.shift();
        return [`The ${COMPASS[direction]} ${noun(p)}`, p];
    });
}
/** The patch a "Pay (north)" is about: the one the talk's "which one" question calls northern. None for a plain Pay. */
function directedPatches(npc, patches, definition, action) {
    const direction = COMPASS[/^pay \((.+)\)$/.exec(action)?.[1]];
    if (!direction) return [];
    return patchLabels(npc, patches, definition).filter(([label]) => new RegExp(`\\b${direction}\\b`, "i").test(label)).map(([, p]) => p);
}
const LOOK_AFTER_ACTION = "farming:gardener-look-after";
const CHOP_ACTION = "farming:gardener-chop";
const DEAL_ACTION = "farming:gardener-deal";
const NOT_FOR_FREE = "Well, I'm not wasting my time for free.";
const niceLine = player => `That'll do nicely, ${player.getAppearance().isMale() ? "sir" : "madam"}. Leave it with me - I'll make sure that patch grows for you.`;
/**
 * Talk-to's "Would you look after my crops for me?" (rsprox captures: Aub 1001562, Dantaera 1000296; Wiki,
 * Transcript:Kragen and Transcript:Fayeth). A gardener with more than one patch asks "I might - which one were you
 * thinking of?" first. Then the patch's answer, or "If you like, but I want <payment> for that." and "Okay, it's a
 * deal.|No, that's too much.|Okay, it's a deal and don't ask again."; the deal pays as Pay does.
 */
function lookAfterSteps(player, npc, p, definition) {
    const state = Patches.stateFor(player, p);
    const crop = state.crop && Data.CROPS.get(state.crop);
    if (!crop) return [{ npc: reachOf(npc, definition)?.empty ?? (TREE_PATCHES.includes(p.type)
        ? "You don't have a sapling planted in that patch. Plant one and I might agree to look after it for you."
        : "You don't have any seeds planted in that patch. Plant some and I might agree to look after it for you.") }];
    if (state.protected) return [{ npc: "I don't know what you're talking about - I'm already looking after that patch for you." }, { player: "Oh sorry, I forgot." }];
    if (state.status === "grown") return [{ npc: "That patch is already fully grown! I don't know what you want me to do with it!" }];
    if (state.status === "dead") return [{ npc: "That patch is dead - it's too late for me to do anything about it now." }];
    if (state.status === "diseased") return [{ npc: "That patch is diseased - you should cure it before asking me to be responsible for it!" }];
    // Ours: a crop no gardener protects (no Wiki line covers it).
    if (!crop.payment.length) return [{ npc: "That crop does not need my protection." }];
    const ask = { npc: `If you like, but I want ${paymentText(crop.payment)} for that.` };
    if (!canPay(player, crop.payment)) {
        const some = crop.payment.some(([id]) => player.getInventory().getAmount(id) > 0);
        return [ask, { player: `I'm afraid I don't have ${some ? "enough" : "any"} of those at the moment.` }, { npc: NOT_FOR_FREE }];
    }
    const key = Data.patchKey(p);
    const deal = [{ player: "Okay, it's a deal." }, { type: "action", action: DEAL_ACTION, target: key }];
    // Ours: after "don't ask again" the deal is taken without the menu, as Pay takes it without its confirmation.
    if (skipsProtectionConfirmation(player)) return [ask, { type: "action", action: DEAL_ACTION, target: key }];
    return [ask, { type: "choice", options: [
        { text: "Okay, it's a deal.", steps: deal },
        { text: "No, that's too much.", steps: [{ player: "No, that's too much." }, { npc: NOT_FOR_FREE }] },
        { text: "Okay, it's a deal and don't ask again.", steps: [{ player: "Okay, it's a deal." }, { type: "action", action: DEAL_ACTION, target: `${key}|no-ask` }] },
    ] }];
}
/** npc-dialogue:action for the Talk-to menu's questions. */
function gardenerTalkAction(event) {
    const { player, npc } = event;
    if (!npc || ![LOOK_AFTER_ACTION, CHOP_ACTION, DEAL_ACTION].includes(event.action)) return;
    event.handled = true;
    const mine = gardenedPatches(player, npc, event.definition);
    if (event.action === CHOP_ACTION) {
        const tree = mine.find(p => grownTree(player, p));
        if (tree) askGardener(player, npc, tree);
        return;
    }
    if (event.action === DEAL_ACTION) {
        const [key, noAsk] = String(event.target ?? "").split("|");
        const p = mine.find(patch => Data.patchKey(patch) === key);
        if (p && protect(player, npc, p)) {
            // The setting sticks only once the deal is done.
            if (noAsk) setSkipProtectionConfirmation(player);
            Gardeners.play(player, npc, event.definition, [{ npc: niceLine(player) }]);
            return;
        }
        // The payment left the inventory while the menu was open: the Wiki's answer to having none.
        const crop = p && Data.CROPS.get(Patches.stateFor(player, p).crop);
        if (crop?.payment.length && !canPay(player, crop.payment) && Patches.nearPatch(player, p))
            Gardeners.play(player, npc, event.definition, [{ player: "I'm afraid I don't have any of those at the moment." }, { npc: NOT_FOR_FREE }]);
        else player.getPacketSender().sendInterfaceRemoval();
        return;
    }
    if (event.target) {
        const chosen = mine.find(patch => Data.patchKey(patch) === event.target);
        if (chosen) Gardeners.play(player, npc, event.definition, lookAfterSteps(player, npc, chosen, event.definition));
        return;
    }
    const ask = mine.filter(p => !grownTree(player, p) || mine.length === 1);
    if (!ask.length) return;
    if (ask.length === 1) { Gardeners.play(player, npc, event.definition, lookAfterSteps(player, npc, ask[0], event.definition)); return; }
    Gardeners.play(player, npc, event.definition, [{ npc: reachOf(npc, event.definition)?.which ?? "I might - which one were you thinking of?" }, { type: "choice",
        options: patchLabels(npc, ask, event.definition).map(([text, p]) => ({ text, steps: [{ type: "action", action: LOOK_AFTER_ACTION, target: Data.patchKey(p) }] })) }]);
}
function gardenerSays(player, npc, text) {
    player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.NpcDialogue(0, npc.getContentId?.(player) ?? npc.getId(), text)));
}
/**
 * "25 coconuts", "3 baskets of strawberries", "one sack of onions", as the gardeners name a payment (rsprox captures:
 * Elstan's and Lyra's "I want one sack of onions for that.", "You pay the gardener one basket of tomatoes ...").
 */
function paymentText(payment) {
    return payment.map(([id, count]) => {
        const name = core.CacheDefinitions.getItem(id).name.toLowerCase();
        const filled = name.match(/^(.+)\((\d+)\)$/);
        const number = count === 1 ? "one" : String(count);
        if (filled) return `${number} ${+filled[2] === 10 ? "sack" : "basket"}${count === 1 ? "" : "s"} of ${filled[1]}`;
        return count === 1 || name.endsWith("s") ? `${number} ${name}` : `${number} ${name}s`;
    }).join(" and ");
}
/**
 * Captures (gardeners Fayeth, Treznor, the fruit and farming guild gardeners): a grown tree is chopped
 * for coins after "Pay 200 Coins to have your tree chopped down?"; protection asks "Pay <payment>?"
 * (Yes./No./Yes, and don't ask again.), or the gardener says "I want <payment> for that." without it.
 */
function askGardener(player, npc, p) {
    if (!Patches.nearPatch(player, p)) return;
    const state = Patches.stateFor(player, p);
    const crop = Data.CROPS.get(state.crop);
    if (!crop) return;
    if (state.status === "grown" && (Data.WOOD_TREES.has(crop.type) || crop.type === "FRUIT_TREE")) {
        const price = crop.type === "REDWOOD" ? 2000 : 200;
        Patches.choose(player, [["Yes.", () => {
            if (!Patches.nearPatch(player, p) || Patches.stateFor(player, p) !== state) return;
            if (!state.checked) { player.sendMessage("Check the tree's health first."); return; }
            if (player.getInventory().getAmount(core.ItemIdentifiers.COINS) < price) { gardenerSays(player, npc, `I'll want ${price} Coins to chop down your tree.`); return; }
            player.getInventory().deleteNumber(core.ItemIdentifiers.COINS, price); Patches.clearPatch(player, p);
        }], ["No.", () => {}]], 0, `Pay ${price} Coins to have your tree chopped down?`);
        return;
    }
    if (state.status === "grown") { gardenerSays(player, npc, "That patch is already fully grown! I don't know what you want me to do with it!"); return; }
    if (state.protected || state.status === "dead" || !crop.payment.length) { gardenerSays(player, npc, "That crop does not need my protection."); return; }
    if (!canPay(player, crop.payment)) { gardenerSays(player, npc, `I want ${paymentText(crop.payment)} for that.`); return; }
    const accept = () => {
        if (Patches.stateFor(player, p) !== state || !protect(player, npc, p)) return;
        gardenerSays(player, npc, niceLine(player));
    };
    if (skipsProtectionConfirmation(player)) { accept(); return; }
    Patches.choose(player, [["Yes.", accept], ["No.", () => {}], ["Yes, and don't ask again.", () => { setSkipProtectionConfirmation(player); accept(); }]],
        0, `Pay ${paymentText(crop.payment)}?`);
}
/** Takes the payment and protects the patch, if it still can be: true when it was. */
function protect(player, npc, p) {
    const state = Patches.stateFor(player, p);
    const crop = state.crop && Data.CROPS.get(state.crop);
    if (!crop || !Patches.nearPatch(player, p) || state.status === "grown" || state.status === "dead" || state.protected
        || !crop.payment.length || !canPay(player, crop.payment)) return false;
    pay(player, crop.payment);
    state.protected = true;
    if (state.status === "diseased") { state.status = "growing"; state.nextAt = Model.nextGrowth(Date.now(), Data.stageMinutes(crop, state.stage), Patches.farmFor(player).offset); }
    core.PluginManager.emitCustomEvent("farming:protected", { player, npc, patch: p, crop: crop.key });
    Patches.spam(player, `You pay the gardener ${paymentText(crop.payment)} to protect the patch.`);
    return true;
}
function skipsProtectionConfirmation(player) {
    return player.getPacketSender().getVarbit(PROTECTION_NO_ASK_VARBIT) === 1;
}
/** The gardener's "don't ask again" turns the All Settings row on, which the Settings plugin saves. */
function setSkipProtectionConfirmation(player) {
    core.PluginManager.emitCustomEvent("settings:set", { player, settingId: PROTECTION_SETTING, value: 1 });
}
/** Otto's Farming sections (BarbarianTraining): "planting" or "smashing" at 1 tasked, 2 done, 3 told. */
function setBarbarianStage(player, section, stage) {
    const training = Patches.farmFor(player).barbarian ??= { planting: 0, smashing: 0, autoSmash: false };
    training[section] = stage;
    player.getPacketSender().sendVarbit(BARBARIAN_VARBITS[section], stage);
    // BarbarianTraining counts both sections in brut_miniquest (9613).
    core.PluginManager.emitCustomEvent("barbarian-training:farming-stage", { player });
}
/** Otto's switch and the All Settings row. */
function setAutoSmashPots(player, on) {
    Patches.farmFor(player).barbarian.autoSmash = on;
    player.getPacketSender().sendVarbit(AUTO_SMASH_POTS_VARBIT, on ? 1 : 0);
}
function settingClicked(request) {
    if (request.settingId !== AUTO_SMASH_POTS_SETTING) return;
    request.handled = true;
    const { player } = request;
    const training = Patches.farmFor(player).barbarian;
    if (training?.smashing !== 3) { player.sendMessage(AUTO_SMASH_POTS_LOCKED); return; }
    setAutoSmashPots(player, !training.autoSmash);
}
/**
 * Login: Otto's Farming sections, the pot-smashing switch, and the gardener's old per-player "don't ask again" moved onto the
 * protection confirmation setting once.
 */
function settingsLogin({ player }) {
    const farm = Patches.farmFor(player);
    if (farm.barbarian?.autoSmash) player.getPacketSender().sendVarbit(AUTO_SMASH_POTS_VARBIT, 1);
    // Otto's two Farming sections are saved state, sent again at login like the other sections BarbarianTraining restores.
    if (farm.barbarian?.planting) player.getPacketSender().sendVarbit(BARBARIAN_VARBITS.planting, farm.barbarian.planting);
    if (farm.barbarian?.smashing) player.getPacketSender().sendVarbit(BARBARIAN_VARBITS.smashing, farm.barbarian.smashing);
    if (farm.gardenerNoAsk !== undefined) {
        if (farm.gardenerNoAsk) setSkipProtectionConfirmation(player);
        delete farm.gardenerNoAsk;
    }
}
function canPay(player, payment) {
    const inventory = player.getInventory();
    return payment.every(([id, amount]) => {
        const note = core.CacheDefinitions.getItem(id).note;
        return inventory.getAmount(id) + (note >= 0 ? inventory.getAmount(note) : 0) >= amount;
    });
}
function pay(player, payment) {
    const inventory = player.getInventory();
    for (const [id, amount] of payment) {
        const unnoted = Math.min(amount, inventory.getAmount(id));
        if (unnoted) inventory.deleteNumber(id, unnoted);
        if (amount > unnoted) inventory.deleteNumber(core.CacheDefinitions.getItem(id).note, amount - unnoted);
    }
}
function farmingItemAction(event) {
    const { player, itemId: id } = event;
    const container = event.interfaceId === core.Equipment.INVENTORY_INTERFACE_ID ? player.getEquipment() : player.getInventory();
    const item = container.forSlot(event.slot);
    if (!item || item.getId() !== id) return;
    const name = core.CacheDefinitions.getItem(id).name;
    const definition = core.CacheDefinitions.getItem(id);
    const option = container === player.getEquipment()
        ? event.clickType >= 2 ? definition.params?.get?.(WORN_OPTION_PARAM + event.clickType - 2) : undefined
        : definition.inventoryActions?.[event.clickType - 1];
    const action = (event.option ?? option)?.toLowerCase();
    if (name === "Amulet of bounty" && ["check", "break"].includes(action)) {
        event.handled = true;
        if (action === "check") player.sendMessage(`Your amulet of bounty has ${Patches.farmFor(player).bountyCharges ?? 10} charges.`);
        else { player.getInventory().deleteAtSlot(event.slot); Patches.farmFor(player).bountyCharges = 10; }
        return;
    }
    if (name === "Ash covered tome" && action === "read") {
        event.handled = true;
        Patches.farmFor(player).ultraFertile = true;
        player.getPacketSender().sendVarbit(5960, 1);
        player.getInventory().deleteAtSlot(event.slot);
        player.sendMessage("You learn to use two volcanic ash with Fertile Soil to apply ultracompost.");
        return;
    }
    if (name === "Amulet of Nature" && action === "rub") {
        event.handled = true;
        const bound = Patches.farmFor(player).boundPatch;
        const patch = Data.CACHE.patches.find(p => Data.patchKey(p) === bound);
        if (!patch) player.sendMessage("Use the amulet on a farming patch to bind it.");
        else {
            // A growth boundary can pass after the scheduled refresh but before this input.
            Patches.advanceFarm(player);
            const state = Patches.stateFor(player, patch);
            player.sendMessage(`Your bound patch: ${state.crop ? `${Data.CROPS.get(state.crop).name}, ${state.status}` : "empty"}.`);
        }
        return;
    }
    if (name === "Gricoller's can" && action === "check") {
        event.handled = true;
        player.sendMessage(`The can contains ${item.getMetaValue("farming:water") ?? 0} doses of water.`);
        return;
    }
    if (name === "Bottomless compost bucket" && action === "check") {
        event.handled = true;
        bottomlessCheck(player, item);
        return;
    }
    if (name === "Bottomless compost bucket" && action === "fill" && container === player.getInventory()) {
        event.handled = true;
        const input = bottomlessInput(player, item);
        if (input) startBottomlessFill(player, item, input.inputId, input.tier, input.noted, input.noted ? player.getInventory().getItems().find(held => held?.getId() === input.inputId) : null);
        return;
    }
    if (name === "Bottomless compost bucket" && action === "empty") {
        event.handled = true;
        Patches.choose(player, [["Discard all compost", () => {
            if (!player.getInventory().getItems().includes(item)) return;
            item.setMetaValue("farming:charges", 0).setMetaValue("farming:tier", 0);
            item.setId(core.ItemIdentifiers.BOTTOMLESS_COMPOST_BUCKET);
            player.getInventory().refreshItems();
        }], ["Keep the compost", () => {}]]);
        return;
    }
    if (action === "fill" && fillProduceContainer(player, event, item, name)) return;
    if (action === "remove-one" && removeOneProduce(player, event, item, name)) return;
    for (const [produce, plural, capacity] of CONTAINERS) {
        if (!name.startsWith(`${plural}(`) || action !== "empty") continue;
        event.handled = true;
        const count = Number(name.match(/\((\d+)\)/)?.[1]);
        if (!Patches.give(player, Data.itemId(produce), count)) return;
        player.getInventory().deleteNumber(id, 1);
        player.getInventory().addItem(new core.Item(Data.itemId(capacity === 10 ? "Empty sack" : "Basket")));
        return;
    }
}

/** The sack or basket family a container belongs to: capacity, and its fill count (0 when empty), or null. */
function produceContainer(name) {
    if (name === "Empty sack") return { capacity: 10, current: 0, rows: CONTAINERS.filter(([, , capacity]) => capacity === 10) };
    if (name === "Basket") return { capacity: 5, current: 0, rows: CONTAINERS.filter(([, , capacity]) => capacity === 5) };
    const row = CONTAINERS.find(([, plural]) => name.startsWith(`${plural}(`));
    const current = row && Number(name.match(/\((\d+)\)$/)?.[1]);
    return row && current > 0 ? { capacity: row[2], current, rows: [row] } : null;
}
/** The container in its own slot becomes `${plural}(count)`, or the empty sack/basket at 0. */
function setContainerCount(player, item, plural, capacity, count) {
    item.setId(Data.itemId(count > 0 ? `${plural}(${count})` : capacity === 10 ? "Empty sack" : "Basket"));
    player.getInventory().refreshItems();
}
/** Live's line when an empty sack finds nothing to take (rsprox captures: recording 20261111T230428, tick 26). */
const EMPTY_SACK_NOTHING_MESSAGE = "You don't have any potatoes, onions or cabbages.";
/** Ours: the basket's counterpart of that line; no capture or Wiki text has one. */
const EMPTY_BASKET_NOTHING_MESSAGE = "You don't have any apples, bananas, oranges, strawberries or tomatoes.";
/**
 * Fill. An empty sack takes up to 10 of one vegetable from the inventory, cabbages first, then onions, then potatoes
 * (Wiki, Empty sack; rsprox captures: recording 20261111T230428, ticks 64-79 and 117). An empty basket takes up to five
 * of one fruit (ticks 133-153). A filled one tops up with its own produce (tick 43). It takes as many as are held, in
 * the container's own slot, and says nothing. Noted produce doesn't count (tick 26, noted onions held). Draynor Manor
 * cabbages are excluded (Wiki); Data.itemId resolves the plain Cabbage. A filled one with none of its produce held does
 * nothing (ticks 69, 77, 81).
 * Ours: the basket's fruit order (the Wiki gives none), its no-fruit line, and a full one's Fill doing nothing.
 */
function fillProduceContainer(player, event, item, name) {
    const container = produceContainer(name);
    if (!container) return false;
    event.handled = true;
    if (container.current >= container.capacity) return true;
    const inventory = player.getInventory();
    const rows = container.capacity === 10 && container.current === 0 ? [...container.rows].reverse() : container.rows;
    const row = rows.find(([produce]) => inventory.getAmount(Data.itemId(produce)) > 0);
    if (!row) {
        if (container.current === 0) player.sendMessage(container.capacity === 10 ? EMPTY_SACK_NOTHING_MESSAGE : EMPTY_BASKET_NOTHING_MESSAGE);
        return true;
    }
    const [produce, plural, capacity] = row;
    const amount = Math.min(capacity - container.current, inventory.getAmount(Data.itemId(produce)));
    inventory.deleteNumber(Data.itemId(produce), amount);
    setContainerCount(player, item, plural, capacity, container.current + amount);
    return true;
}
/**
 * Remove-one: one piece of produce comes out into a free slot and the container drops a count. The spam line names it,
 * "You take an onion out of the onion sack." / "a cabbage ... cabbage sack" / "a potato ... potato sack" /
 * "a banana out of the banana basket." (rsprox captures: recording 20261111T230428, ticks 37, 58, 59, 127).
 * Ours: the other fruit follow the same pattern, and a full inventory refuses with the usual full message.
 */
function removeOneProduce(player, event, item, name) {
    const container = produceContainer(name);
    if (!container || container.current === 0) return false;
    event.handled = true;
    const [produce, plural, capacity] = container.rows[0];
    if (!Patches.give(player, Data.itemId(produce))) return true;
    setContainerCount(player, item, plural, capacity, container.current - 1);
    const noun = produce.toLowerCase();
    Patches.spam(player, `You take ${/^[aeiou]/.test(noun) ? "an" : "a"} ${noun} out of the ${noun} ${capacity === 10 ? "sack" : "basket"}.`);
    return true;
}

Object.assign(module.exports, { gardenerTalkAction, gardenerQuestions, cropRewards, binValue, binAction, useBottomless, farmingItemPair, growSeedlings, waterContainers, humidified, farmingItemOnNpc, farmingNpc, leprechaunDialogueAction, leprechaunDialogueCondition, farmingItemAction, storeTool, depositAllTools, takeBinStep, settingClicked, settingsLogin, setBarbarianStage, setAutoSmashPots });
