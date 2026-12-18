import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
    Requirements,
    teleportationItemIncludesBank,
    teleportationItemVerdict,
    type PlayerSnapshot,
    type RoutingSettings,
} from "../game/plugins/shortestpath/requirement/Requirements";
import { ShortestPathConfig, TELEPORTATION_ITEM, TILE_STYLE } from "../game/plugins/shortestpath/ShortestPathConfig";
import { loadTransports } from "../game/plugins/shortestpath/resources";
import {
    addTransportsFromContents,
    parseItems,
    parseItemVariations,
    parseSkills,
    parseTsv,
    parseVarRequirements,
    QUEST_POINTS_INDEX,
    SKILL_LEVELS_LENGTH,
    TOTAL_LEVEL_INDEX,
    type Transport,
} from "../game/plugins/shortestpath/transport/Transport";
import { TransportType } from "../game/plugins/shortestpath/transport/TransportType";
import { packWorldPoint as p, UNDEFINED } from "../game/plugins/shortestpath/WorldPointUtil";

const variations = parseItemVariations(readFileSync("game/plugins/shortestpath/assets/item-variations.tsv", "utf8"));

// --- Data parity: every bundled TSV is byte-identical to Skretzo/shortest-path v1.23.1 (0effba9d) -
// Git blob ids from `git ls-tree 0effba9d src/main/resources`; re-sync the files and this list together.
{
    const upstream: Record<string, string> = {
        "respawn-signals.tsv": "258576d984b8dd26fc64e3222bb9b2759648eaaf",
        "item-variations.tsv": "a686288b9f7601938c52c733adc87ecc0e109c6a",
        "transports/agility_shortcuts.tsv": "2c81b866b9da70018817e5f8afdae6d8c7013788",
        "transports/boats.tsv": "33fa652b1bdb654c7fc629472b83b796cfbd2302",
        "transports/canoes.tsv": "8b00d93049abf133e7d38d496ad860dae00ebb27",
        "transports/charter_ships.tsv": "a06da223728f40d213a18f9b554406c7e3bd9dad",
        "transports/fairy_rings.tsv": "abc302b2d5d98c6c3a2e85d72ebac81c9390bb13",
        "transports/gnome_gliders.tsv": "7900bee20cae7b2bb21be7c47c8f4b9fad193ad9",
        "transports/hot_air_balloons.tsv": "e21afb006898aef1b169887a72f10b5a2f4c500f",
        "transports/magic_carpets.tsv": "993491c304621ad6992699d9e153e597bac5432b",
        "transports/magic_mushtrees.tsv": "a80cca23d4b687c7f71006d80e0dda0beb9150eb",
        "transports/minecarts.tsv": "848c4018fbf955cc3201f2e55ded7be3845eaaa9",
        "transports/quetzal_whistle.tsv": "d303198c3671b8a1e430a8f7996ae876d0e5478b",
        "transports/quetzals.tsv": "073606bb11afdfd4ecbf24825137fbcfeaa59039",
        "transports/ships.tsv": "6af92110b3a7c591f89683bd7c9c07f961864906",
        "transports/spirit_trees.tsv": "85d14109bd42058d388071769ba17a89194d8a8a",
        "transports/teleportation_items.tsv": "0459a0f7e03d5444bcd863373bcc7045f5ccf7aa",
        "transports/teleportation_levers.tsv": "add546c3ae62251908ddba9728826c7526404b81",
        "transports/teleportation_minigames.tsv": "54a3abe7fe6bc5b075cd085cd3f8b3677e121b50",
        "transports/teleportation_portals.tsv": "6d1372b29af49bd45be1159e6d82f2fda3c15985",
        "transports/teleportation_spells.tsv": "2ec2fa107bb0408ab16576d89d3e65799c6d2ec7",
        "transports/teleportation_spells_home.tsv": "d20f9e362870667f169fd06248ec3e9d01ec8960",
        "transports/teleportation_tablets.tsv": "4ba5f191ccf4952bee3c350d7992a455c93931c9",
        "transports/transports.tsv": "e532cdc1e3e3ec6629bf5a192eb10b71c4f3c09a",
        "transports/wilderness_obelisks.tsv": "66413c5c97a9bca0631dad143df072790ad78a3b",
    };
    for (const [file, blob] of Object.entries(upstream)) {
        const bytes = readFileSync(`game/plugins/shortestpath/assets/${file}`);
        const id = createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
        assert.equal(id, blob, `${file} matches upstream v1.23.1`);
    }
}

// --- TsvParser: commented or bare header, CRLF, comment rows, empty cells ------------------------
{
    const records = parseTsv("# Origin\tDestination\tDuration\r\n# a comment\r\n3200 3200 0\t3201 3201 1\t4\r\n\r\n\t3300 3300 0\t\r\n");
    assert.equal(records.length, 2);
    assert.equal(records[0].get("Origin"), "3200 3200 0");
    assert.equal(records[0].get("Duration"), "4");
    assert.equal(records[1].get("Origin"), "", "an empty cell is kept");
    assert.equal(parseTsv("Destination\tItems\n3221 3218 0\t\n")[0].get("Destination"), "3221 3218 0", "a bare header");
}

// --- Field parsers --------------------------------------------------------------------------------
{
    const skills = parseSkills("70 Agility;50 Strength;Max Total;32 Quest");
    assert.equal(skills.length, SKILL_LEVELS_LENGTH);
    assert.equal(skills[16], 70);
    assert.equal(skills[2], 50);
    assert.equal(skills[TOTAL_LEVEL_INDEX], 2147483647, "Max is the most the index allows");
    assert.equal(skills[QUEST_POINTS_INDEX], 32);
    assert.deepEqual(parseVarRequirements("4070=0;10032>0;4560&2;892@30", "VARBIT").map((r) => [r.id, r.checkType, r.value]),
        [[4070, "=", 0], [10032, ">", 0], [4560, "&", 2], [892, "@", 30]]);

    const runes = parseItems("AIR_RUNE=3&&FIRE_RUNE=1&&LAW_RUNE=1", variations)!;
    assert.equal(runes.requirements.length, 3, "three AND groups");
    assert.ok(runes.requirements[0].branches[0].itemIds!.includes(556), "AIR_RUNE names the air rune");
    assert.ok(runes.requirements[0].branches[0].staffIds!.includes(1381), "and the staffs that stand in for it");
    const glory = parseItems("1712=1||1710=1", variations)!;
    assert.deepEqual(glory.requirements[0].branches.map((b) => b.itemIds), [[1712], [1710]], "an OR group of raw ids");
    assert.equal(parseItems("AXE=1|UNLOCK_CANOE_AXE=1", variations)!.requirements[0].branches[1].unlock, "CANOE_AXE");
    assert.throws(() => parseItems("UNLOCK_NOT_A_THING=1", variations), /Unknown unlock/);
}

// --- ResourceLoader: two-way rows, teleports and permutations -------------------------------------
{
    const transports = new Map<number, Transport[]>();
    addTransportsFromContents(transports, [
        "# Origin\tDestination\tmenuOption menuTarget objectID\tSkills\tQuests\tDuration\tDisplay info",
        "2412 4434 0\t\tConfigure Fairy ring 29560\t\t\t5\t",
        "2996 3114 0\t\tConfigure Fairy ring 29495\t\t\t5\t",
        "\t2571 2956 0\t\t\t\t5\tA K S",
        "\t2996 3118 0\t\t\t\t5\tA I Q",
    ].join("\n"), TransportType.FAIRY_RING, variations);
    const fromZanaris = transports.get(p(2412, 4434, 0))!;
    assert.deepEqual(fromZanaris.map((t) => t.displayInfo), ["A K S", "A I Q"], "each origin pairs with each destination");
    const fromAiq = transports.get(p(2996, 3114, 0))!;
    assert.deepEqual(fromAiq.map((t) => t.displayInfo), ["A K S"], "but not with its own ring, within the radius threshold");
    assert.equal(fromAiq[0].objectInfo, "Configure Fairy ring 29495");

    const teleports = new Map<number, Transport[]>();
    addTransportsFromContents(teleports, "# Destination\tItems\tSkills\tDuration\tDisplay info\n3213 3424 0\tLAW_RUNE=1&AIR_RUNE=3&FIRE_RUNE=1\t25 Magic\t\tVarrock Teleport\n",
        TransportType.TELEPORTATION_SPELL, variations);
    const varrock = teleports.get(UNDEFINED)![0];
    assert.equal(varrock.destination, p(3213, 3424, 0), "a teleport has no origin");
    assert.equal(varrock.duration, 1, "a teleport always costs at least a tick");
    assert.equal(varrock.skillLevels[6], 25);

    const shortcuts = new Map<number, Transport[]>();
    addTransportsFromContents(shortcuts, "# Origin\tDestination\tSkills\n3000 3000 0\t3001 3001 0\t11 Agility;37 Ranged;19 Strength\n", TransportType.AGILITY_SHORTCUT, variations);
    assert.equal(shortcuts.get(p(3000, 3000, 0))![0].type, TransportType.GRAPPLE_SHORTCUT, "a crossbow shortcut is a grapple");
}

// --- Requirements: the gate chain over the bundled transports -------------------------------------
async function main(): Promise<void> {
    const all = await loadTransports(async (path) => readFileSync(path.replace(/^shortestpath\//, "game/plugins/shortestpath/assets/"), "utf8"));
    assert.ok(all.length > 10000, "every bundled TSV loads");
    const find = (display: string, type = TransportType.TELEPORTATION_SPELL) => {
        const found = all.find((t) => t.type === type && t.displayInfo === display);
        assert.ok(found, display);
        return found!;
    };
    const levels = new Array<number>(SKILL_LEVELS_LENGTH).fill(1);
    const player: { -readonly [K in keyof PlayerSnapshot]: PlayerSnapshot[K] } = {
        levels, questState: () => "NOT_STARTED", varbit: () => 0, varp: () => 0, carried: new Map(), bank: null, currentTimeMinutes: 29_000_000,
    };
    const settings: { -readonly [K in keyof RoutingSettings]: RoutingSettings[K] } = {
        enabled: () => true, cost: (key) => (key === "costTeleportationSpells" ? 7 : 0), teleportationItem: "INVENTORY_NON_CONSUMABLE",
        currencyThreshold: 100000, respawnPoint: "Lumbridge", declaredUnlocks: new Set(),
    };
    const check = (t: Transport) => new Requirements(player, settings).check(t);

    const varrock = find("Varrock Teleport");
    assert.equal(check(varrock), "SKILL_LEVEL");
    levels[6] = 25;
    assert.equal(check(varrock), "ITEM_REQUIREMENT", "no runes");
    player.carried = new Map([[563, 1], [556, 3], [554, 1]]);
    assert.equal(check(varrock), null, "runes in the inventory");
    player.carried = new Map([[563, 1], [554, 1], [1381, 1]]);
    assert.equal(check(varrock), null, "a staff of air stands in for the air runes");
    player.varbit = (id) => (id === 4070 ? 1 : 0);
    assert.equal(check(varrock), "VARBIT", "not on the standard spellbook");
    player.varbit = () => 0;
    assert.equal(new Requirements(player, settings).additionalCost(varrock), 7, "the type's threshold prices it");
    settings.enabled = (key) => key !== "useTeleportationSpells";
    assert.equal(check(varrock), "TYPE_DISABLED");
    settings.enabled = () => true;

    // A quest gate: a non-consumable teleport item that needs a quest.
    const ectophial = all.find((t) => t.type === TransportType.TELEPORTATION_ITEM && t.quests.length > 0 && !t.isConsumable
        && t.varRequirements.length === 0 && t.skillLevels.every((l) => l === 0) && t.itemRequirements?.requirements.length === 1
        && t.itemRequirements.requirements[0].branches[0].itemIds?.length === 1);
    assert.ok(ectophial, "a quest-gated teleport item");
    const itemId = ectophial!.itemRequirements!.requirements[0].branches[0].itemIds![0];
    player.carried = new Map([[itemId, 1]]);
    assert.equal(check(ectophial!), "QUEST");
    player.questState = () => "FINISHED";
    assert.equal(check(ectophial!), null);

    // Teleportation item modes: "None" drops them; "(perm)" drops consumables.
    const consumable = all.find((t) => t.type === TransportType.TELEPORTATION_ITEM && t.isConsumable && t.quests.length === 0
        && t.varRequirements.length === 0 && t.skillLevels.every((l) => l === 0))!;
    assert.equal(check(consumable), "TELEPORT_MODE");
    settings.teleportationItem = "ALL";
    assert.equal(check(consumable), null, "All doesn't check items");
    settings.teleportationItem = "NONE";
    assert.equal(check(ectophial!), "TYPE_DISABLED");
    settings.teleportationItem = "INVENTORY_AND_BANK";
    player.carried = new Map();
    player.bank = new Map([[itemId, 1]]);
    assert.equal(check(ectophial!), null, "the bank counts with Inventory and Bank");
    settings.teleportationItem = "INVENTORY";
    assert.equal(check(ectophial!), "ITEM_REQUIREMENT", "but not with Inventory");

    // Teleport tablets: their own file upstream since v1.23.1; gated by useTeleportationTablets AND item mode.
    const tablet = find("Varrock tablet", TransportType.TELEPORTATION_TABLET);
    assert.ok(tablet.isConsumable, "a tablet is used up");
    assert.ok(!all.some((t) => t.type === TransportType.TELEPORTATION_ITEM && t.displayInfo === "Varrock tablet"), "and is no longer an item row");
    player.carried = new Map([[8007, 1]]);
    assert.equal(check(tablet), null, "a tablet in the inventory");
    settings.cost = (key) => (key === "costConsumableTeleportationItems" ? 9 : 0);
    assert.equal(new Requirements(player, settings).additionalCost(tablet), 9, "priced as a consumable item");
    settings.cost = (key) => (key === "costTeleportationSpells" ? 7 : 0);
    settings.enabled = (key) => key !== "useTeleportationTablets";
    assert.equal(check(tablet), "TYPE_DISABLED", "useTeleportationTablets=false gates tablets");
    player.carried = new Map([[itemId, 1], [8007, 1]]);
    assert.equal(check(ectophial!), null, "useTeleportationTablets=false leaves teleportation items enabled");
    settings.enabled = (key) => key !== "teleportationItemsEnabled";
    assert.equal(check(ectophial!), "TYPE_DISABLED", "teleportationItemsEnabled=false gates teleportation items");
    assert.equal(check(tablet), null, "teleportationItemsEnabled=false leaves tablets enabled");
    settings.enabled = (key) => key !== "teleportationItemsEnabled" && key !== "useTeleportationTablets";
    assert.equal(check(ectophial!), "TYPE_DISABLED", "both switches off disable items");
    assert.equal(check(tablet), "TYPE_DISABLED", "both switches off disable tablets");
    settings.enabled = () => true;
    settings.teleportationItem = "INVENTORY_NON_CONSUMABLE";
    assert.equal(check(tablet), "TELEPORT_MODE", "(perm) drops tablets");
    settings.teleportationItem = "NONE";
    assert.equal(check(tablet), "TYPE_DISABLED", "None drops tablets");

    // Inventory (all) and Bank (perm): carried consumables allowed, banked consumables rejected, banked permanent allowed.
    {
        assert.equal(teleportationItemIncludesBank("INVENTORY_ALL_AND_BANK_NON_CONSUMABLE"), true);
        assert.equal(teleportationItemVerdict("INVENTORY_ALL_AND_BANK_NON_CONSUMABLE", true), "EVALUATE_CARRIED_ITEMS");
        assert.equal(teleportationItemVerdict("INVENTORY_ALL_AND_BANK_NON_CONSUMABLE", false), "EVALUATE_ITEMS");
        settings.teleportationItem = "INVENTORY_ALL_AND_BANK_NON_CONSUMABLE";
        const consumableId = consumable.itemRequirements!.requirements[0].branches[0].itemIds![0];
        player.carried = new Map([[consumableId, 1], [8007, 1]]);
        player.bank = new Map([[itemId, 1]]);
        assert.equal(check(consumable), null, "consumable item in inventory is allowed");
        assert.equal(check(tablet), null, "consumable tablet in inventory is allowed");
        assert.equal(check(ectophial!), null, "non-consumable item in bank is allowed");
        player.carried = new Map();
        player.bank = new Map([[consumableId, 1], [8007, 1], [itemId, 1]]);
        assert.equal(check(consumable), "ITEM_REQUIREMENT", "consumable item in bank-only is rejected");
        assert.equal(check(tablet), "ITEM_REQUIREMENT", "consumable tablet in bank-only is rejected");
        assert.equal(check(ectophial!), null, "non-consumable item in bank-only is still allowed");
        player.bank = null;
    }

    // Config parity checks for v1.23.1 enums and keys.
    {
        assert.equal(TELEPORTATION_ITEM["Inventory (all) and Bank (perm)"], "INVENTORY_ALL_AND_BANK_NON_CONSUMABLE");
        assert.deepEqual(Object.values(TILE_STYLE), ["TILES", "LINES", "ARROW_LINE", "TURN_MARKERS", "TRACER", "SPRITE_MARKERS"]);
        assert.equal(ShortestPathConfig.items.teleportationItemsEnabled.default, true);
        assert.equal(ShortestPathConfig.items.useTeleportationTablets.default, true);
        assert.equal(ShortestPathConfig.items.showTeleportPulse.default, false);
        assert.equal(ShortestPathConfig.items.highlightSpellbookSpells.default, true);
        assert.equal(ShortestPathConfig.items.highlightInventoryItems.default, true);
        assert.equal(ShortestPathConfig.items.highlightBankPickupItems.default, true);
        assert.equal(ShortestPathConfig.items.colourTeleportPulse.default, 0xffffaa00);
        assert.equal(ShortestPathConfig.items.colourBankPickupHighlight.default, 0xff00ffff);
    }

    settings.teleportationItem = "INVENTORY";
    player.carried = new Map();

    // Whole networks wait for their quest; fairy rings also for a Dramen staff.
    const glider = all.find((t) => t.type === TransportType.GNOME_GLIDER)!;
    player.questState = () => "NOT_STARTED";
    assert.equal(check(glider), "TYPE_DISABLED", "gnome gliders before The Grand Tree");
    const ring = all.find((t) => t.type === TransportType.FAIRY_RING && t.quests.length === 0 && t.varRequirements.length === 0 && t.skillLevels.every((l) => l === 0))!;
    player.varbit = (id) => (id === 2326 ? 40 : 0);
    assert.equal(check(ring), "ITEM_REQUIREMENT", "a fairy ring needs a Dramen staff");
    player.carried = new Map([[772, 1]]);
    assert.equal(check(ring), null);

    // A spirit tree grown in a farming patch counts as not planted (no SpiritTreeService).
    player.questState = () => "FINISHED";
    const toPortSarim = all.find((t) => t.type === TransportType.SPIRIT_TREE && t.displayInfo === "7: Port Sarim")!;
    assert.equal(check(toPortSarim), "PLANTED_SPIRIT_TREE");
    const toVillage = all.find((t) => t.type === TransportType.SPIRIT_TREE && t.displayInfo?.endsWith("Tree Gnome Village")
        && t.skillLevels.every((l) => l === 0) && t.varRequirements.length === 0)!;
    assert.equal(check(toVillage), null, "the gnome trees still work");

    // Respawn rows land at the respawn point in config: Lumbridge, Prifddinas and Ferox Enclave all
    // read 0 on the respawn varbits, so only the row ending with the chosen point is usable.
    {
        const respawnRows = all.filter((t) => t.displayInfo?.startsWith("Respawn Teleport: ") || t.displayInfo?.startsWith("Ring of returning: "));
        assert.equal(respawnRows.length, 16, "8 Respawn Teleport and 8 Ring of returning rows");
        player.varbit = (id) => (id === 4070 ? 3 : 0); // Lunar
        player.carried = new Map([[563, 1], [566, 1], [21129, 1]]); // law and soul runes, Ring of returning
        player.questState = () => "FINISHED";
        levels[6] = 99;
        const usable = (point: string) => {
            settings.respawnPoint = point;
            return respawnRows.filter((t) => check(t) === null).map((t) => t.displayInfo).sort();
        };
        assert.deepEqual(usable("Lumbridge"), ["Respawn Teleport: Lumbridge", "Ring of returning: Lumbridge"]);
        assert.deepEqual(usable("Ferox Enclave"), ["Respawn Teleport: Ferox Enclave", "Ring of returning: Ferox Enclave"]);
        settings.respawnPoint = "Lumbridge";
        assert.equal(check(find("Respawn Teleport: Falador")), "RESPAWN_DECLARED");
    }

    console.log("shortest-path-transports: ok");
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
