
// https://oldschool.runescape.wiki/w/Farming_contracts — [minimum level, reward tier, eligible crops].
const core = require("./Core.Farming");
const Data = require("./Data.Farming");
const Patches = require("./Patches.Farming");
const SeedBox = require("./SeedBox.Farming");
const Vault = require("./Vault.Farming");
// Native bank-side item op labelled by cache param 595, shared with StorageItems.
const BANK_STORAGE_OP = 9;
const CONTRACTS = [
    [[45, 1, "POTATO MARIGOLD ONION CABBAGE ROSEMARY TOMATO SWEETCORN NASTURTIUM WOAD LIMPWURT STRAWBERRY"],
        [45, 2, "REDBERRIES CADAVABERRIES DWELLBERRIES"], [48, 2, "JANGERBERRIES"], [55, 3, "CACTUS"],
        [65, 2, "GUAM MARRENTILL TARROMIN HARRALANDER RANARR TOADFLAX IRIT AVANTOE"], [65, 3, "OAK WILLOW MAPLE"], [85, 3, "APPLE BANANA ORANGE CURRY"]],
    [[65, 2, "STRAWBERRY WHITE_LILY SNAPE_GRASS POTATO_CACTUS"], [65, 3, "IRIT WATERMELON JANGERBERRIES AVANTOE KWUARM WHITEBERRIES SNAPDRAGON"],
        [65, 4, "MAPLE CACTUS YEW"], [67, 3, "CADANTINE"], [70, 3, "POISON_IVY"], [73, 3, "LANTADYME"], [75, 4, "MAGIC"], [85, 4, "CURRY PINEAPPLE PAPAYA PALM"]],
    [[85, 3, "WHITE_LILY SNAPE_GRASS POTATO_CACTUS"], [85, 4, "WATERMELON WHITEBERRIES SNAPDRAGON CADANTINE POISON_IVY LANTADYME DWARF_WEED TORSTOL"],
        [85, 5, "MAPLE YEW PALM MAGIC DRAGONFRUIT CELASTRUS"], [90, 5, "REDWOOD"]],
];
const DIFFICULTIES = ["easy", "medium", "hard"], LEVELS = [45, 65, 85];
/**
 * Each contract crop as Jane names it. Dwarf weed, cadantine, rosemary and "a curry tree" are recorded
 * (rsprox 238/4222, 243/975961, 243/976033). The rest are the names RuneLite 1.7.0 matched against her live
 * lines (Produce.java, contractName), "white lillies" included.
 */
const PLANTS = {
    POTATO: "potatoes", ONION: "onions", CABBAGE: "cabbages", TOMATO: "tomatoes", SWEETCORN: "sweetcorn", STRAWBERRY: "strawberries",
    WATERMELON: "watermelons", SNAPE_GRASS: "snape grass", MARIGOLD: "marigolds", ROSEMARY: "rosemary", NASTURTIUM: "nasturtiums",
    WOAD: "woad", LIMPWURT: "limpwurt roots", WHITE_LILY: "white lillies", REDBERRIES: "redberries", CADAVABERRIES: "cadava berries",
    DWELLBERRIES: "dwellberries", JANGERBERRIES: "jangerberries", WHITEBERRIES: "white berries", POISON_IVY: "poison ivy berries",
    GUAM: "guam", MARRENTILL: "marrentill", TARROMIN: "tarromin", HARRALANDER: "harralander", RANARR: "ranarr", TOADFLAX: "toadflax",
    IRIT: "irit", AVANTOE: "avantoe", KWUARM: "kwuarm", SNAPDRAGON: "snapdragon", CADANTINE: "cadantine", LANTADYME: "lantadyme",
    DWARF_WEED: "dwarf weed", TORSTOL: "torstol", OAK: "oak tree", WILLOW: "willow tree", MAPLE: "maple tree", YEW: "yew tree",
    MAGIC: "magic tree", APPLE: "apple tree", BANANA: "banana tree", ORANGE: "orange tree", CURRY: "curry tree",
    PINEAPPLE: "pineapple plant", PAPAYA: "papaya tree", PALM: "palm tree", DRAGONFRUIT: "dragonfruit tree", CACTUS: "cactus",
    POTATO_CACTUS: "potato cacti", CELASTRUS: "celastrus tree", REDWOOD: "redwood tree",
};
/**
 * The crop with "a", "an" or "some", and when it is done: its health checked if it has a health check, else fully
 * harvested. Recorded per crop: rosemary "it has" (243/975961, 243/976033), dwarf weed and cadantine "they have"
 * (238/4222), as the Wiki's template. A crop of the other revision has no recording, so one crop is not a rule for the rest.
 */
function contractWords(key) {
    const name = PLANTS[key], one = /( tree| plant|^cactus)$/.test(name), many = !one && /([^s]s|cacti)$/.test(name);
    return {
        plant: one ? Patches.article(name) : `some ${name}`,
        done: Data.CROPS.get(key).check ? `you have checked ${many ? "their" : "its"} health` : `${key === "ROSEMARY" ? "it has" : "they have"} been fully harvested`,
    };
}
/** Plays `lines` ("P: " the player's, the others Jane's), then runs `after`. */
function converse(player, lines, after) {
    const chain = new core.DialogueChainBuilder();
    lines.forEach((line, i) => chain.add(line.startsWith("P: ") ? new core.PlayerDialogue(i, line.slice(3))
        : new core.NpcDialogue(i, core.NpcIdentifiers.GUILDMASTER_JANE, line)));
    if (after) chain.add(new core.ActionDialogue(lines.length, { execute: after }));
    player.getDialogueManager().startDialogues(chain);
}
const beside = (player, npc) => player.getLocation().isWithinDistance(npc.getLocation(), 5);
function assign(player, npc, difficulty, before = []) {
    const farm = Patches.farmFor(player), level = player.getSkillManager().getCurrentLevel(core.Skill.FARMING);
    if (level < LEVELS[difficulty]) { player.sendMessage(`You need level ${LEVELS[difficulty]} Farming.`); return; }
    const current = farm.contract;
    const offer = { player, choose: false };
    core.PluginManager.emitCustomEvent("farming:contract-offer", offer);
    const previous = current?.crop ?? farm.lastContract;
    const options = CONTRACTS[difficulty].filter(([required]) => level >= required)
        .flatMap(([, tier, keys]) => keys.split(" ").filter(crop => offer.choose || crop !== previous).map(crop => ({ crop, tier })));
    if (offer.choose) {
        Patches.choose(player, options.map(option => [contractWords(option.crop).plant, () => {
            if (farm.contract !== current || !beside(player, npc) || player.getSkillManager().getCurrentLevel(core.Skill.FARMING) < level) return;
            setContract(player, npc, farm, difficulty, option, before);
        }]), 0, "Choose a contract");
        return;
    }
    setContract(player, npc, farm, difficulty, options[Math.floor(Math.random() * options.length)], before);
}
function setContract(player, npc, farm, difficulty, selected, before) {
    farm.contract = { ...selected, difficulty, complete: false };
    const { plant, done } = contractWords(selected.crop);
    converse(player, [...before, `Please could you grow ${plant} for us? I'll reward you once ${done}.`], offerEasier(player, npc, farm.contract));
}
/** What follows her request or reminder: a medium or hard contract can be swapped for an easier one (238/4222). */
function offerEasier(player, npc, contract) {
    if (!contract.difficulty) return undefined;
    const farm = Patches.farmFor(player);
    return () => Patches.choose(player, [["Do you have anything easier?", () => converse(player,
        ["P: Do you have anything easier?", "I suppose I could give you a different contract, if you're sure."],
        () => Patches.choose(player, [["Yes please.", () => {
            if (farm.contract === contract && !contract.complete && beside(player, npc)) assign(player, npc, contract.difficulty - 1, ["Very well then."]);
        }], ["No thanks.", () => {}]]))], ["Thank you.", () => {}]]);
}
function chooseContract(player, npc) {
    const farm = Patches.farmFor(player), level = player.getSkillManager().getCurrentLevel(core.Skill.FARMING);
    Patches.choose(player, DIFFICULTIES.map((name, difficulty) => [
        `${level < LEVELS[difficulty] ? "<str>" : ""}${name[0].toUpperCase()}${name.slice(1)} Contract (Requires ${LEVELS[difficulty]} Farming)`, () => {
            if (!farm.contract && beside(player, npc)) assign(player, npc, difficulty, [`P: Could I have ${Patches.article(name)} contract please?`]);
        }]));
}
function guildNpc(event) {
    if (event.definition?.getName() !== "Guildmaster Jane") return;
    event.handled = true;
    const { player, npc } = event, farm = Patches.farmFor(player), contract = farm.contract;
    if (contract) {
        if (contract.complete) {
            const asked = "P: I've completed my farming contract.";
            if (player.getInventory().isFull()) {
                // Wiki, Transcript:Guildmaster Jane.
                converse(player, [asked, "You'll be wanting a reward then. Come back when you have some room to take it."]);
                return;
            }
            const reward = { player, multiplier: 1 };
            core.PluginManager.emitCustomEvent("farming:contract-reward", reward);
            giveSeedPack(player, contract.tier, false, reward.multiplier);
            farm.contractsCompleted = (farm.contractsCompleted ?? 0) + 1;
            farm.lastContract = contract.crop;
            delete farm.contract;
            player.sendMessage(`Contract complete! You have completed ${farm.contractsCompleted} contracts.`);
            core.PluginManager.emitCustomEvent("farming:contract-completed", { player, completed: farm.contractsCompleted });
            converse(player, [asked, "You'll be wanting a reward then. Here's a seed pack."], () => Patches.choose(player, [
                ["Yes.", () => chooseContract(player, npc)],
                ["No.", () => converse(player, ["Come back when you want another one."])],
                [`Take another ${DIFFICULTIES[contract.difficulty]} contract.`, () => {
                    if (!farm.contract && beside(player, npc)) assign(player, npc, contract.difficulty);
                }],
            ], 0, "Take another contract?"));
        } else {
            const { plant, done } = contractWords(contract.crop);
            converse(player, ["P: What's my current farming contract?", `We need you to grow ${plant}. I'll reward you once ${done}.`],
                offerEasier(player, npc, contract));
        }
        return;
    }
    chooseContract(player, npc);
}
function completeContract(event) {
    const contract = Patches.farmFor(event.player).contract;
    if (!contract || contract.complete || contract.crop !== event.crop) return;
    if (event.patch.x < 1216 || event.patch.x > 1279 || event.patch.y < 3712 || event.patch.y > 3775 || event.patch.z !== 0) return;
    contract.complete = true;
    event.player.sendMessage("You've completed a Farming Guild Contract. You should return to Guildmaster Jane.");
}
function harvestContract(event) { if (!Data.CROPS.get(event.crop)?.check) completeContract(event); }
// Seed pack drop tables: https://oldschool.runescape.wiki/w/Seed_pack
const LOW = [
    ...["Potato", "Onion", "Cabbage", "Tomato", "Sweetcorn", "Strawberry", "Jute", "Marigold", "Rosemary", "Nasturtium", "Woad"].map(n => [n + " seed", 8, 12, 2]),
    ["Barley seed", 8, 14, 2], ...["Hammerstone", "Asgarnian", "Yanillian", "Krandorian", "Redberry", "Cadavaberry", "Dwellberry", "Jangerberry"].map(n => [n + " seed", 6, 8, 2]),
    ...["Acorn", "Apple tree seed", "Banana tree seed", "Orange tree seed", "Curry tree seed", "Guam seed", "Marrentill seed", "Tarromin seed", "Harralander seed"].map(n => [n, 3, 5, 2]),
    ["Mushroom spore", 4, 6, 1], ["Belladonna seed", 4, 6, 1],
];
const MEDIUM = [["Irit seed", 2, 6, 3], ["Limpwurt seed", 4, 8, 3], ["Watermelon seed", 8, 12, 2], ["Snape grass seed", 6, 8, 2], ["Wildblood seed", 8, 12, 2],
    ["Whiteberry seed", 6, 8, 2], ["Poison ivy seed", 6, 8, 2], ["Cactus seed", 2, 6, 2], ["Potato cactus seed", 2, 6, 2], ["Willow seed", 2, 4, 1],
    ["Pineapple seed", 3, 5, 1], ...["Toadflax", "Avantoe", "Kwuarm", "Cadantine", "Lantadyme", "Dwarf weed", "Teak"].map(n => [n + " seed", 1, 3, 1]), ["Calquat tree seed", 3, 6, 1]];
const HIGH = [["Papaya tree seed", 1, 3, 5], ["Palm tree seed", 1, 2, 5], ["Hespori seed", 1, 1, 5], ["Ranarr seed", 1, 2, 4],
    ["Snapdragon seed", 1, 1, 4], ["Maple seed", 1, 2, 4], ["Mahogany seed", 1, 2, 4], ["Yew seed", 1, 1, 3], ["Dragonfruit tree seed", 1, 1, 3],
    ["Celastrus seed", 1, 1, 2], ["Torstol seed", 1, 1, 2], ["Magic seed", 1, 1, 1], ["Spirit seed", 1, 1, 1], ["Redwood tree seed", 1, 1, 1]];
const HERBS = [["Grimy guam leaf", 1, 1, 32], ["Grimy marrentill", 1, 1, 24], ["Grimy tarromin", 1, 1, 18], ["Grimy harralander", 1, 1, 14],
    ["Grimy ranarr weed", 1, 1, 11], ["Grimy irit leaf", 1, 1, 8], ["Grimy avantoe", 1, 1, 6], ["Grimy kwuarm", 1, 1, 5],
    ["Grimy cadantine", 1, 1, 4], ["Grimy lantadyme", 1, 1, 3], ["Grimy dwarf weed", 1, 1, 3]];
function roll(table) {
    let chance = Math.random() * table.reduce((sum, r) => sum + r[3], 0);
    const row = table.find(r => (chance -= r[3]) < 0);
    return { id: Data.itemId(row[0]), count: row[1] + Math.floor(Math.random() * (row[2] - row[1] + 1)) };
}
/** The seed pack's row on a league's Boosted drops page (the Hespori seed). */
const DROP_SOURCE = "Seed pack";
/**
 * What content makes each seed likelier: "drops:chance" { player, source, rules } (a league's
 * boosted drops) answers rules on the seeds' names; a table without a boosted row is null.
 */
function boosts(player, table) {
    const rules = [];
    if (player) core.PluginManager.emitCustomEvent("drops:chance", { player, source: DROP_SOURCE, rules });
    if (!rules.length) return null;
    const multipliers = table.map(r => rules.reduce((value, rule) => (rule.pattern.test(r[0]) ? value * rule.multiplier : value), 1));
    return multipliers.some(m => m !== 1) ? multipliers : null;
}
/**
 * One roll on `table`, each boosted row's chance that many times its own (at most certain) and
 * the other rows sharing what is left in their proportions.
 */
function boostedRoll(table, multipliers) {
    if (!multipliers) return roll(table);
    const total = table.reduce((sum, r) => sum + r[3], 0);
    const boosted = table.map((r, i) => multipliers[i] !== 1 ? r[3] / total * multipliers[i] : 0);
    const boostedSum = boosted.reduce((a, b) => a + b, 0);
    const restSum = table.reduce((sum, r, i) => multipliers[i] !== 1 ? sum : sum + r[3] / total, 0);
    const rest = boostedSum >= 1 || restSum === 0 ? 0 : (1 - boostedSum) / restSum;
    const chances = table.map((r, i) => multipliers[i] !== 1 ? boosted[i] : r[3] / total * rest);
    let chance = Math.random() * chances.reduce((a, b) => a + b, 0);
    const row = table.find((r, i) => (chance -= chances[i]) < 0) ?? table[table.length - 1];
    return { id: Data.itemId(row[0]), count: row[1] + Math.floor(Math.random() * (row[2] - row[1] + 1)) };
}
function contents(tier, tithe, player = null) {
    const high = boosts(player, HIGH);
    const medium = tier === 1 ? 1 + Math.floor(Math.random() * 3) : tier === 2 ? 2 + Math.floor(Math.random() * 2) : tier - 1 + Math.floor(Math.random() * 3);
    const highRolls = tier === 1 ? 0 : tier === 2 ? (Math.random() < 1 / 11 ? 1 : 0) : tier === 3 ? Math.floor(Math.random() * 2) : 1 + Math.floor(Math.random() * (tier - 2));
    return Array.from({ length: tier + 5 }, (_, i) => i < highRolls ? boostedRoll(HIGH, high) : i < highRolls + medium
        ? tithe && Math.random() < 1 / 90 ? { id: Data.itemId("White lily seed"), count: 1 } : roll(MEDIUM) : roll(LOW));
}
function giveSeedPack(player, tier = 3, tithe = false, multiplier = 1) {
    if (player.getInventory().isFull()) { player.getInventory().full(); return false; }
    const pack = new core.Item(Data.itemId("Seed pack"));
    const rewards = contents(tier, tithe, player);
    for (const item of rewards) item.count *= multiplier;
    pack.setMetaValue("farming:rewards", rewards);
    player.getInventory().addItem(pack);
    return true;
}
function guildItemOnNpc(event) {
    if ((event.definition ?? event.target.getDefinition()).getName() !== "Guildmaster Jane" || !/^Spirit (seed|seedling(?: \(w\))?|sapling)$/.test(core.CacheDefinitions.getItem(event.itemId).name)) return;
    event.handled = true;
    if (!event.player.getInventory().contains(event.itemId)) return;
    if (event.player.getInventory().isFull() && core.CacheDefinitions.getItem(event.itemId).stackability && event.player.getInventory().getAmount(event.itemId) > 1) { event.player.getInventory().full(); return; }
    event.player.getInventory().deleteNumber(event.itemId, 1);
    giveSeedPack(event.player, 5);
}
function rewardItem(event) {
    const item = event.player.getInventory().forSlot(event.slot);
    if (!item || item.getId() !== event.itemId) return;
    const name = core.CacheDefinitions.getItem(event.itemId).name;
    if (!["Seed pack", "Herb box", "Open herb box"].includes(name)) return;
    const action = (event.option ?? core.CacheDefinitions.getItem(event.itemId).inventoryActions[event.clickType - 1])?.toLowerCase();
    if (!["take", "take-all", "take-one", "bank-all", "check"].includes(action)) return;
    event.handled = true;
    let rewards = item.getMetaValue("farming:rewards");
    if (!rewards) { rewards = name === "Seed pack" ? contents(3, false, event.player) : Array.from({ length: 7 }, () => roll(HERBS)); item.setMetaValue("farming:rewards", rewards); }
    if (action === "check") { event.player.sendMessage(`There are ${rewards.length} rewards remaining.`); return; }
    if (action === "bank-all" && !core.Bank.takesDeliveries(event.player)) return;
    const initialCount = rewards.length;
    do {
        const reward = rewards[0];
        if (!reward) break;
        if (action === "bank-all") {
            const bank = event.player.getBank(0);
            const received = new core.Item(reward.id, reward.count);
            if (bank.getAddableAmount(received) < reward.count) { event.player.sendMessage("Your bank is full."); break; }
            bank.addItem(received);
        } else if (!Patches.give(event.player, reward.id, reward.count)) break;
        // No capture or Wiki quote of the live wording yet: one line per reward taken.
        const received = `${reward.count} x ${core.CacheDefinitions.getItem(reward.id).name.toLowerCase()}`;
        event.player.sendMessage(action === "bank-all" ? `You put ${received} into your bank.` : `You receive ${received}.`);
        rewards.shift();
    } while (rewards.length && ["take-all", "bank-all"].includes(action));
    if (!rewards.length) event.player.getInventory().deleteAtSlot(event.slot);
    else if (name === "Herb box" && rewards.length < initialCount) item.setId(Data.itemId("Open herb box"));
    event.player.getInventory().refreshItems();
}

const HERB_SACKS = ["herb sack", "open herb sack", "silklined herb sack", "open silklined herb sack"];
/** Wiki (Silklined herb sack): "up to 100 of each of the grimy normal herbs instead of 30". */
const HERB_SACK_CAPACITY = 30;
const SILKLINED_CAPACITY = 100;
const nameOf = (item) => core.CacheDefinitions.getItem(item.getId()).name.toLowerCase();
const isSeed = id => [...Data.CROPS.values()].some(crop => crop.seed === id);
const isSilklined = (item) => nameOf(item).includes("silklined");
function containerKind(item) {
    const name = nameOf(item);
    return name === "seed box" || name === "open seed box" ? "seed" : HERB_SACKS.includes(name) ? "herb" : undefined;
}
function bankStorageOp(event) {
    const { player } = event;
    if (event.handled || event.op !== BANK_STORAGE_OP || !(event.depositBox || core.Bank.isOpen(player))) return;
    const inventory = player.getInventory(), container = inventory.forSlot(event.slot);
    if (container !== event.item || !containerKind(container)) return;
    event.handled = true;
    event.deposited = bankStored(player, container, false);
}
function bankEmptyContainers({ player }) {
    if (!core.Bank.isOpen(player)) return;
    for (const item of player.getInventory().getValidItems()) {
        const definition = core.CacheDefinitions.getItem(item.getId());
        if (containerKind(item) !== "herb" || definition.noteTemplate >= 0 || definition.placeholderTemplate >= 0) continue;
        if (core.PluginManager.emitCanUseItem(player, item.getId(), "action", "Empty") === false) continue;
        bankStored(player, item, true);
    }
}
function bankStored(player, container, bulk) {
    const stored = container.getMetaValue("farming:stored") ?? {}, seeds = containerKind(container) === "seed";
    const initial = Object.keys(stored).length;
    if (bulk && !initial) return false;
    let moved = false;
    if (!initial) player.sendMessage(seeds ? "Your seed box is already empty." : herbSackEmpty(container));
    for (const [key, count] of seeds ? SeedBox.entriesOf(container) : Object.entries(stored)) {
        const id = Number(key);
        if (!Number.isInteger(id) || id <= 0 || id >= core.CacheDefinitions.getCounts().items || !Number.isSafeInteger(count) || count <= 0) continue;
        const item = new core.Item(id, count);
        if (core.PluginManager.emitCanBankItem(player, item, { quiet: bulk }) === false) continue;
        const bank = player.getBank(core.Bank.getTabForItem(player, id)), amount = bank.getAddableAmount(item);
        if (amount <= 0) continue;
        bank.add(item.setAmount(amount), false);
        moved = true;
        stored[key] -= amount;
        if (!stored[key]) delete stored[key];
    }
    container.setMetaValue("farming:stored", stored);
    if (seeds) SeedBox.arrange(container);
    if (seeds && Object.keys(stored).length === 0 && initial) Patches.spam(player, "Your seed box is now empty."); // spam, as recorded
    if (core.Bank.isOpen(player)) player.getBank(player.getCurrentBankTab()).refreshItems();
    player.getInventory().refreshItems();
    return moved;
}
/**
 * A death that empties the herb sack or seed box (the storage items' death hook decides when)
 * takes what it stores out of it. A PvP death moves a seed box's seeds to the bank where there is
 * room (Wiki: Seed box, 7 March 2019).
 */
function emptyStored(player, container) {
    const stored = container.getMetaValue("farming:stored") ?? {}, contents = [];
    for (const [key, count] of Object.entries(stored)) {
        const id = Number(key);
        if (!Number.isInteger(id) || id <= 0 || id >= core.CacheDefinitions.getCounts().items || !Number.isSafeInteger(count) || count <= 0) continue;
        contents.push({ id, amount: count });
    }
    if (Object.keys(stored).length) container.setMetaValue("farming:stored", {});
    if (containerKind(container) === "seed") SeedBox.arrange(container);
    return contents;
}
const DEATH_CONTAINERS = [
    { holds: item => containerKind(item) === "herb", empty: emptyStored, varbit: "emptyondeath_herbsack" },
    { holds: item => containerKind(item) === "seed", empty: emptyStored, varbit: "emptyondeath_seedbox", toBankInPvp: true },
];
function deathContainers(query) {
    query.containers.push(...DEATH_CONTAINERS);
}
/** An unnoted grimy normal herb: the only items a herb sack takes. */
const isSackHerb = id => [...Data.CROPS.values()].some(c => c.type === "HERB" && c.produce === id)
    && !!core.CacheDefinitions.getItem(id).name?.startsWith("Grimy ");
/** How many of `id` the container would take now: 0 if it refuses the item, the player, or is full of it. */
function storeRoom(player, container, id) {
    const kind = containerKind(container);
    if (!kind) return 0;
    if (kind === "herb" && player.getSkillManager().getCurrentLevel(core.Skill.HERBLORE) < 58) return 0;
    if (kind === "herb" && !isSackHerb(id)) return 0;
    const crop = kind === "seed" && [...Data.CROPS.values()].find(c => c.seed === id);
    if (kind === "seed" && (!crop || !core.CacheDefinitions.getItem(id).stackability)) return 0;
    const stored = (container.getMetaValue("farming:stored") ?? {});
    if (kind === "seed" && !stored[id] && Object.keys(stored).length >= 6) return 0;
    return Math.max(0, (kind === "herb" ? (isSilklined(container) ? SILKLINED_CAPACITY : HERB_SACK_CAPACITY) : 2147483647) - (stored[id] ?? 0));
}
function storeCrop(player, container, id, maximum) {
    const amount = Math.min(maximum, storeRoom(player, container, id));
    if (amount <= 0) return 0;
    const stored = container.getMetaValue("farming:stored") ?? {};
    stored[id] = (stored[id] ?? 0) + amount;
    container.setMetaValue("farming:stored", stored);
    if (containerKind(container) === "seed") SeedBox.arrange(container);
    return amount;
}
/** The first open herb sack the player carries, plain or silklined. */
const openHerbSack = player => player.getInventory().getItems().find(i => i && ["open herb sack", "open silklined herb sack"].includes(nameOf(i)));
/**
 * Wiki (Herb sack): an open sack stores grimy herbs picked up or harvested from patches and herbiboars, "provided there is
 * space for it". Splits [id, amount] pairs into what the open sack would take and the rest, without storing anything.
 */
function splitForOpenSack(player, items) {
    const sack = openHerbSack(player), stored = [], rest = [], taken = new Map();
    for (const [id, amount] of items) {
        const room = sack ? Math.max(0, storeRoom(player, sack, id) - (taken.get(id) ?? 0)) : 0, take = Math.min(room, amount);
        if (take) { stored.push([id, take]); taken.set(id, (taken.get(id) ?? 0) + take); }
        if (amount > take) rest.push([id, amount - take]);
    }
    return { sack, stored, rest };
}
const herbPickupItems = new WeakSet();
const herbPickupPlayers = new WeakSet();
/** A plain, single grimy herb picked up from the ground goes into an open sack that has room for it. */
function pickup(event) {
    if (event.handled || event.source === "telegrab") return;
    const { player, groundItem } = event, item = groundItem.getItem();
    if (herbPickupItems.has(groundItem) || herbPickupPlayers.has(player)) { event.handled = true; return; }
    // Stored by id: preserve metadata and use ordinary pickup for non-unit stacks.
    if (!item.isTradeable() || item.getMeta() != null || item.getAmount() !== 1) return;
    const { sack, stored } = splitForOpenSack(player, [[item.getId(), item.getAmount()]]);
    if (!sack || stored.length !== 1 || stored[0][1] !== 1) return;
    const manager = core.ItemOnGroundManager, itemId = item.getId();
    const position = groundItem.getPosition().clone(), owner = groundItem.getOwner();
    const area = groundItem.getPrivateArea(), state = groundItem.getState();
    const sackId = sack.getId(), sackContents = JSON.stringify(sack.getMetaValue("farming:stored") ?? {});
    herbPickupItems.add(groundItem);
    herbPickupPlayers.add(player);
    event.handled = true;
    try {
        const request = { player, groundItem, source: "pickup", itemId, amount: 1, discard: 0, allow: true, error: null };
        core.PluginManager.emitCustomEvent("ground-items:take", request);
        if (request.allow !== true || request.error != null || request.amount !== 1 || request.discard !== 0) return;
        if (!core.World.getItems().includes(groundItem) || !manager.canSee(player, groundItem)
            || groundItem.getItem() !== item || item.getId() !== itemId || item.getAmount() !== 1
            || !item.isTradeable() || item.getMeta() != null || !groundItem.getPosition().equals(position)
            || groundItem.getOwner() !== owner || groundItem.getPrivateArea() !== area || groundItem.getState() !== state
            || openHerbSack(player) !== sack || sack.getId() !== sackId
            || JSON.stringify(sack.getMetaValue("farming:stored") ?? {}) !== sackContents
            || storeRoom(player, sack, itemId) < 1) return;
        if (storeCrop(player, sack, itemId, 1) !== 1) return;
        manager.deregister(groundItem);
        core.PluginManager.emitCustomEvent("ground-items:taken", { player, groundItem, source: "pickup", itemId, amount: 1, discarded: 0 });
        // rsprox 227/00560.txt:228486, 237/01102.txt:366961: the pickup tick's spam line, with the
        // ordinary pickup sound (synth 2582).
        Patches.spam(player, `You put the ${core.CacheDefinitions.getItem(itemId).name} herb into your herb sack.`);
        core.Sounds.sendSound(player, core.Sound.PICK_UP_ITEM);
        player.getLastItemPickup().reset();
        player.getInventory().refreshItems();
    } finally {
        herbPickupItems.delete(groundItem);
        herbPickupPlayers.delete(player);
    }
}
/**
 * Wiki (Silklined herb sack): "made by using a pristine spider silk" on a herb sack, in 1 tick, for no cost and with no level
 * requirement. The same sack becomes the silklined one (open stays open, its herbs stay: the Wiki says nothing of either), and
 * the silk is taken from the slot it was used from.
 */
function upgradeSack(event, silk, sack) {
    const name = nameOf(sack);
    if (name !== "herb sack" && name !== "open herb sack") return false;
    const inventory = event.player.getInventory();
    const slot = silk === inventory.forSlot(event.usedItemSlot) ? event.usedItemSlot : event.usedWithItemSlot;
    sack.setId(Data.itemId(name === "open herb sack" ? "Open silklined herb sack" : "Silklined herb sack"));
    inventory.deleteAtSlot(slot, 1, false);
    inventory.refreshItems();
    return true;
}
function storagePair(event) {
    const inventory = event.player.getInventory();
    const a = inventory.forSlot(event.usedItemSlot), b = inventory.forSlot(event.usedWithItemSlot);
    if (!a || !b || a.getId() !== event.usedItemId || b.getId() !== event.usedWithItemId) return;
    const silk = core.ItemIdentifiers.PRISTINE_SPIDER_SILK;
    if ((a.getId() === silk || b.getId() === silk) && upgradeSack(event, a.getId() === silk ? a : b, a.getId() === silk ? b : a)) {
        event.handled = true;
        return;
    }
    const container = containerKind(a) ? a : containerKind(b) ? b : undefined;
    if (!container) return;
    event.handled = true;
    const id = (container === a ? b : a).getId(), herbs = containerKind(container) === "herb";
    if (herbs && !isSackHerb(id)) {
        event.player.sendMessage(SPOILS_SACK);
        return;
    }
    const stored = storeCrop(event.player, container, id, inventory.getAmount(id));
    if (stored) inventory.deleteNumber(id, stored);
    if (stored && !herbs) Patches.spam(event.player, storedLine(id, stored));
    // Ours: a herb used on a sack with no room for it answers as Fill does.
    else if (!stored) event.player.sendMessage(herbs ? NO_HERB_ROOM : isSeed(id) ? NO_SEED_ROOM : "There is no room for that in this container.");
}
// Captures 960, 982, 3883, 3906: Fill and a seed used on the box answer in these lines. The
// Stored, Emptied and "now empty" lines are spam (every recorded one); the refusals are game messages.
const NO_SEED_ROOM = "You don't have space in your seed box for that.";
const NO_SEEDS = "You have no seeds that will fit in the seed box.";
const NO_SEED_INVENTORY_ROOM = "You don't have space in your inventory for that.";
const displayName = id => core.CacheDefinitions.getItem(id).name;
const storedLine = (id, amount) => `Stored ${amount} x ${displayName(id)} in your seed box.`;
/**
 * The herb sack's lines. Fill searches (spam), then adds (spam) or finds no room (game message);
 * with no grimy herb carried it only refuses. Check and the refusals are game messages, Empty's
 * rummage line is spam. The silklined sack names itself in Check and the empty line (Wiki); ours:
 * in the rummage line too.
 */
const sackName = sack => (isSilklined(sack) ? "silklined herb sack" : "herb sack");
const SEARCH_HERBS = "You search your inventory for herbs appropriate to put in the sack...";
const HERBS_ADDED = "You add the herbs to your sack.";
const NO_GRIMY_HERBS = "You have no grimy herbs in your inventory that can be stored in the sack.";
const NO_HERB_ROOM = "You don't have enough space for the herbs.";
const NO_HERB_INVENTORY_ROOM = "You have no space to put any herbs!";
const SPOILS_SACK = "You can't possibly put that in there, it would spoil your sack.";
const herbSackEmpty = sack => `The ${sackName(sack)} is empty.`;
function fillHerbSack(player, sack) {
    const inventory = player.getInventory(), herbs = inventory.getValidItems().filter(item => isSackHerb(item.getId()));
    if (!herbs.length) return player.sendMessage(NO_GRIMY_HERBS);
    Patches.spam(player, SEARCH_HERBS);
    let any = false;
    for (const item of herbs) {
        const id = item.getId(), amount = storeCrop(player, sack, id, inventory.getAmount(id));
        if (amount) inventory.deleteNumber(id, amount);
        any ||= amount > 0;
    }
    if (any) Patches.spam(player, HERBS_ADDED);
    else player.sendMessage(NO_HERB_ROOM);
}
function checkHerbSack(player, sack) {
    const entries = withdrawalEntries(sack.getMetaValue("farming:stored") ?? {}, "herb").filter(([, n]) => n > 0);
    player.sendMessage(`You look in your ${sackName(sack)} and see:`);
    if (!entries.length) player.sendMessage(herbSackEmpty(sack));
    for (const [id, amount] of entries) player.sendMessage(`${amount} x ${displayName(+id)}`);
}
function storageAction(event) {
    const inventory = event.player.getInventory(), container = inventory.forSlot(event.slot);
    if (!container || container.getId() !== event.itemId || !containerKind(container)) return;
    const action = (event.option ?? core.CacheDefinitions.getItem(event.itemId).inventoryActions[event.clickType - 1])?.toLowerCase();
    if (!["open", "close", "fill", "empty", "check"].includes(action)) return;
    event.handled = true;
    const kind = containerKind(container);
    if (action === "open" || action === "close") {
        container.setId(Data.itemId((action === "open" ? "Open " : "") + (kind === "seed" ? "seed box" : isSilklined(container) ? "silklined herb sack" : "herb sack")));
    } else if (kind === "herb" && action === "fill") {
        fillHerbSack(event.player, container);
    } else if (kind === "herb" && action === "check") {
        checkHerbSack(event.player, container);
    } else if (action === "fill") {
        let refused = false, any = false;
        for (const item of [...inventory.getValidItems()]) {
            const id = item.getId(), amount = storeCrop(event.player, container, id, item.getAmount());
            refused ||= !amount && kind === "seed" && isSeed(id);
            if (!amount) continue;
            inventory.deleteNumber(id, amount);
            any = true;
            if (kind === "seed") Patches.spam(event.player, storedLine(id, amount));
        }
        if (kind === "seed" && !any) event.player.sendMessage(refused ? NO_SEED_ROOM : NO_SEEDS);
    } else if (kind === "seed" && action === "check") {
        SeedBox.open(event.player, container);
    } else {
        const stored = (container.getMetaValue("farming:stored") ?? {});
        const entries = kind === "seed" ? SeedBox.entriesOf(container) : withdrawalEntries(stored, kind);
        let left = false;
        if (kind === "herb" && !entries.length) event.player.sendMessage(herbSackEmpty(container));
        else if (kind === "herb" && inventory.getFreeSlots() === 0) event.player.sendMessage(NO_HERB_INVENTORY_ROOM);
        else {
            if (kind === "herb") Patches.spam(event.player, `You rummage around to see if you can extract any herbs from your ${sackName(container)}.`);
            for (const [id, count] of entries) {
                const amount = Math.min(count, kind === "seed" ? inventory.contains(+id) || !inventory.isFull() ? count : 0 : inventory.getFreeSlots());
                if (amount && Patches.give(event.player, +id, amount)) {
                    stored[id] -= amount;
                    if (!stored[id]) delete stored[id];
                    if (kind === "seed") Patches.spam(event.player, `Emptied ${amount} x ${displayName(+id)} to your inventory.`);
                }
                left ||= stored[id] > 0;
            }
        }
        if (kind === "seed") SeedBox.arrange(container);
        if (kind === "seed" && left) event.player.sendMessage(NO_SEED_INVENTORY_ROOM);
    }
    inventory.refreshItems();
}
/**
 * https://oldschool.runescape.wiki/w/Seed_box: open, it takes "seeds that the player picks up", seeds pickpocketed from
 * Master Farmers, and "looting Sailing creatures". Only these: it names salvage as not, and is silent on stalls. So
 * those two sources emit "seed-box:gather" { player, itemId, amount, stored }, and not "storage:gather", which every
 * open container answers. Silent, as no capture read shows a line: ours.
 */
function openSeedBox(player) {
    const open = Data.itemId("Open seed box");
    return player.getInventory().getItems().find(item => item?.getId() === open) ?? null;
}
function seedBoxGather(event) {
    const box = openSeedBox(event.player), left = event.amount - event.stored;
    if (box && left > 0) event.stored += storeCrop(event.player, box, event.itemId, left);
}
/**
 * "herb-sack:gather" { player, itemId, amount, stored }: Sailing creature loot goes into an open herb sack that has room
 * (Wiki: Herb sack, 6 May 2026). Silent, as for the seed box: ours.
 */
function herbSackGather(event) {
    const sack = openHerbSack(event.player), left = event.amount - event.stored;
    if (sack && left > 0) event.stored += storeCrop(event.player, sack, event.itemId, left);
}
const seedPickupItems = new WeakSet();
const seedPickupPlayers = new WeakSet();
function seedBoxPickup(event) {
    if (event.handled || event.source === "telegrab") return;
    const { player, groundItem } = event, item = groundItem.getItem();
    const box = openSeedBox(player), manager = core.ItemOnGroundManager;
    const amount = item.getAmount(), itemId = item.getId();
    if (seedPickupItems.has(groundItem) || seedPickupPlayers.has(player)) {
        event.handled = true;
        return;
    }
    if (!box || item.getMeta() != null || !Number.isSafeInteger(amount) || amount <= 0) return;
    const room = storeRoom(player, box, itemId);
    const proposed = Math.min(amount, room);
    if (proposed <= 0) return;
    const position = groundItem.getPosition().clone(), owner = groundItem.getOwner();
    const area = groundItem.getPrivateArea(), state = groundItem.getState();
    const boxContents = JSON.stringify(box.getMetaValue("farming:stored") ?? {});
    const request = { player, groundItem, source: "pickup", itemId, amount: proposed, discard: 0, allow: true, error: null };
    seedPickupItems.add(groundItem);
    seedPickupPlayers.add(player);
    event.handled = true;
    try {
        core.PluginManager.emitCustomEvent("ground-items:take", request);
        if (request.allow !== true || request.error != null || !Number.isSafeInteger(request.amount)
            || request.amount <= 0 || request.amount > proposed || !Number.isSafeInteger(request.discard)
            || request.discard < 0 || request.amount + request.discard > amount) return;
        if (!core.World.getItems().includes(groundItem) || !manager.canSee(player, groundItem)
            || groundItem.getItem() !== item || item.getId() !== itemId || item.getAmount() !== amount
            || item.getMeta() != null || !groundItem.getPosition().equals(position) || groundItem.getOwner() !== owner
            || groundItem.getPrivateArea() !== area || groundItem.getState() !== state || openSeedBox(player) !== box
            || JSON.stringify(box.getMetaValue("farming:stored") ?? {}) !== boxContents
            || storeRoom(player, box, itemId) < request.amount) return;
        const stored = storeCrop(player, box, itemId, request.amount);
        const removed = stored + request.discard;
        if (removed === amount) manager.deregister(groundItem);
        else {
            groundItem.setOldAmount(amount);
            item.decrementAmountBy(removed);
            manager.perform(groundItem, core.GroundItemOperationType.ALTER);
        }
        core.PluginManager.emitCustomEvent("ground-items:taken", { player, groundItem, source: "pickup", itemId, amount: stored, discarded: request.discard });
        if (removed === amount) {
            // The ordinary pickup sound (synth 2582), as the herb sack's recorded pickup plays it; a
            // remainder gets it from the ordinary pickup route instead.
            core.Sounds.sendSound(player, core.Sound.PICK_UP_ITEM);
            player.getLastItemPickup().reset();
        } else event.handled = false; // The remainder follows the ordinary pickup route.
    } finally {
        seedPickupItems.delete(groundItem);
        seedPickupPlayers.delete(player);
    }
}
// https://oldschool.runescape.wiki/w/Herb_sack: Empty starts with the lowest-level herb.
function withdrawalEntries(stored, kind) {
    const entries = Object.entries(stored);
    if (kind !== "herb") return entries;
    const levels = new Map(entries.map(([id]) => {
        const request = { grimyId: +id };
        core.PluginManager.emitCustomEvent("herblore:clean", request);
        return [id, request.level ?? Infinity];
    }));
    return entries.sort(([a], [b]) => levels.get(a) - levels.get(b) || +a - +b);
}
/**
 * Wiki (Farming Guild): "To enter the guild, a minimum Farming level of 45 is required", and "boosts may be used
 * for all tiers". The entrance (kebos_farming_guild_door_left/right_closed) is a pass-through door in Doors.plugin;
 * this refuses it to anyone below 45 coming in from the south. Leaving is never stopped. No capture shows the
 * refusal, so the line is TSPS wording.
 */
const GUILD_ENTRY_LEVEL = 45;
const GUILD_DOORWAY_Y = 3723;
function guardGuildDoor(event) {
    const O = core.ObjectIdentifiers;
    if (event.handled || (event.objectId !== O.DOOR_578 && event.objectId !== O.DOOR_579)) return;
    const { player } = event;
    if (player.getLocation().getY() >= GUILD_DOORWAY_Y) return;
    if (player.getSkillManager().getCurrentLevel(core.Skill.FARMING) >= GUILD_ENTRY_LEVEL) return;
    event.handled = true;
    player.sendMessage(`You need a Farming level of ${GUILD_ENTRY_LEVEL} to enter the Farming Guild.`);
}
/**
 * Wiki (Farming Guild): the west wing needs 65 Farming and the north wing 85 ("boosts may be used for all tiers";
 * dropping below once inside never expels). Since 17 January 2019 their gates stay open (kebos_farming_guild_gate_t2/t3,
 * the cache map places the open leaves) and the guild gates them by position, not a click. rsprox 242/911689.txt: a
 * player under level who runs onto the west gate tiles (x 1243-1244, y 3729-3730) or the north ones (y 3744-3745,
 * x 1248-1249) finishes that tick's run, then is walked two tiles back from where the run ended (1246,3730 run to 1244,
 * walked to 1246; 1245,3729 to 1243, back to 1245; 1248,3743 to 3745, back to 3743) while Guildmaster Jane says the
 * line below, angry (chatang2, 615). Going out is never stopped.
 */
const GUILD_TIERS = [
    { level: 65, x: [1243, 1244], y: [3729, 3730], dx: 1, dy: 0 },
    { level: 85, x: [1248, 1249], y: [3744, 3745], dx: 0, dy: -1 },
];
const JANE_ANGRY = 615; // DialogueExpression.ANGRY_2
const turningBack = new Set();
const inRange = (value, [low, high]) => value >= low && value <= high;
const tierAt = (location) => GUILD_TIERS.find(({ x, y }) => inRange(location.getX(), x) && inRange(location.getY(), y));
function guardGuildTier(event) {
    const { player, previous, location } = event;
    if (!previous || previous.getZ() !== 0 || location.getZ() !== 0 || turningBack.has(player)) return;
    const tier = tierAt(location);
    // One tile inward along the lane's own axis, straight or diagonal: a teleport or a spirit tree arrival is not a step.
    if (!tier || (tier.dx ? previous.getX() !== location.getX() + tier.dx : previous.getY() !== location.getY() + tier.dy)) return;
    if (player.getSkillManager().getCurrentLevel(core.Skill.FARMING) >= tier.level) {
        // "farming-guild:tier-entered" { player, level }: stepped in through a tier's gate.
        core.PluginManager.emitCustomEvent("farming-guild:tier-entered", { player, level: tier.level });
        return;
    }
    // The rest of this tick's run goes on; the turn back is from wherever it ended.
    turningBack.add(player);
    core.TaskManager.submit(new (class extends core.Task {
        constructor() { super(1, player, false); }
        execute() {
            this.stop();
            turningBack.delete(player);
            const end = player.getLocation(), at = tierAt(end);
            if (!at || at.level !== tier.level) return;
            const queue = player.getMovementQueue();
            queue.reset();
            queue.addSteps(end.transform(2 * at.dx, 2 * at.dy));
            // Jane speaks a tick after the walk-back (rsprox 242/911689.txt ticks 18431 then 18432: the chat line and the
            // dialogue interface arrive together).
            core.TaskManager.submit(new (class extends core.Task {
                constructor() { super(1, player, false); }
                execute() {
                    this.stop();
                    player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.NpcDialogue(0, core.NpcIdentifiers.GUILDMASTER_JANE,
                        `Hey! You need a Farming level of at least ${at.level} to enter that area of the Farming Guild.`, undefined, JANE_ANGRY)));
                }
            })());
        }
    })());
}
function guildObject(event) {
    if (event.definition?.getName()?.toLowerCase() !== "seed vault") return;
    event.handled = true;
    Vault.open(event);
}
/** "farming:open-seed-vault": the seed vault from anywhere (content that carries it, a league relic's vault). */
function openSeedVault(event) {
    if (!event?.player || event.opened) return;
    event.opened = true;
    Vault.open({ player: event.player, object: null, anywhere: true });
}

Object.assign(module.exports, { seedPackContents: contents, deathContainers, seedBoxGather, herbSackGather, seedBoxPickup, openHerbSack, CONTRACTS, contractWords, guildNpc, completeContract, harvestContract, giveSeedPack, guildItemOnNpc, rewardItem, storeRoom, storeCrop, splitForOpenSack, pickup, storagePair, storageAction, bankStorageOp, bankEmptyContainers, guildObject, guardGuildDoor, guardGuildTier, openSeedVault });
