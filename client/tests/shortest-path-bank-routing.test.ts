import { strict as assert } from "node:assert";
import { existsSync, readFileSync } from "node:fs";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { ShortestPathConfig } from "../game/plugins/shortestpath/ShortestPathConfig";
import { ShortestPathPlugin } from "../game/plugins/shortestpath/ShortestPathPlugin";
import {
    analyzeBankPickup,
    BankPickupProjection,
    formatPickupMap,
    type BankPickupStep,
} from "../game/plugins/shortestpath/pathfinder/BankPickupAnalysis";
import { QUESTS } from "../game/plugins/shortestpath/quests";
import {
    Requirements,
    type PlayerSnapshot,
    type RoutingSettings,
} from "../game/plugins/shortestpath/requirement/Requirements";
import {
    loadBankDestinations,
    loadTransports,
    parseBankDestinations,
    type BankDestination,
} from "../game/plugins/shortestpath/resources";
import { SKILL_LEVELS_LENGTH, type Transport } from "../game/plugins/shortestpath/transport/Transport";
import { TransportType } from "../game/plugins/shortestpath/transport/TransportType";
import { packWorldPoint as p } from "../game/plugins/shortestpath/WorldPointUtil";

const LOCAL_BANK_TSV = "game/plugins/shortestpath/assets/bank.tsv";

const questId = (name: string): number => {
    const entry = QUESTS.find(([, n]) => n === name);
    assert.ok(entry, `known quest: ${name}`);
    return entry![0];
};

function makeState() {
    const levels = new Array<number>(SKILL_LEVELS_LENGTH).fill(1);
    const finishedQuests = new Set<number>();
    const varbits = new Map<number, number>();
    const varps = new Map<number, number>();
    const player: { -readonly [K in keyof PlayerSnapshot]: PlayerSnapshot[K] } = {
        levels,
        questState: (id) => (finishedQuests.has(id) ? "FINISHED" : "NOT_STARTED"),
        varbit: (id) => varbits.get(id) ?? 0,
        varp: (id) => varps.get(id) ?? 0,
        carried: new Map(),
        bank: null,
        currentTimeMinutes: 29_000_000,
    };
    const settings: { -readonly [K in keyof RoutingSettings]: RoutingSettings[K] } = {
        enabled: () => true,
        cost: () => 0,
        teleportationItem: "INVENTORY_AND_BANK",
        currencyThreshold: 100_000,
        respawnPoint: "Lumbridge",
        declaredUnlocks: new Set(),
    };
    return { levels, finishedQuests, varbits, varps, player, settings };
}

const ITEM_NAMES: Record<number, string> = {
    554: "Fire rune",
    555: "Water rune",
    556: "Air rune",
    563: "Law rune",
    772: "Dramen staff",
    1381: "Staff of air",
    1712: "Amulet of glory(4)",
    4695: "Mist rune",
    8007: "Varrock teleport",
    9084: "Lunar staff",
    19707: "Amulet of eternal glory",
};
const itemName = (id: number) => ITEM_NAMES[id] ?? `Item ${id}`;

async function main(): Promise<void> {
    // --- 1. parseBankDestinations & loadBankDestinations -----------------------------------------
    assert.ok(existsSync(LOCAL_BANK_TSV), "game/plugins/shortestpath/assets/bank.tsv must exist");
    const bankTsvPath = LOCAL_BANK_TSV;
    const bankTsv = readFileSync(bankTsvPath, "utf8");
    const banks = parseBankDestinations(bankTsv);
    assert.ok(banks.length >= 250, `parsed ${banks.length} bank tiles`);

    const loaded = await loadBankDestinations(async (path) => {
        assert.equal(path, "shortestpath/bank.tsv");
        return bankTsv;
    });
    assert.equal(loaded.length, banks.length, "loadBankDestinations delegates to parseBankDestinations");

    const byInfo = (substr: string): BankDestination[] => banks.filter((b) => b.info.includes(substr));
    const alKharid = byInfo("Al Kharid");
    assert.ok(alKharid.some((b) => b.packed === p(3269, 3167, 0)), "Al Kharid bank present");
    assert.ok(byInfo("Lumbridge").length > 0, "Lumbridge bank present");
    assert.ok(byInfo("Varrock").length > 0, "Varrock bank present");

    const canifis = byInfo("Canifis")[0];
    assert.ok(canifis, "Canifis bank present");
    assert.deepEqual(canifis.quests, [questId("Priest in Peril")], "Canifis requires Priest in Peril");

    const farmingGuild = byInfo("Farming Guild").find((b) => b.skillLevels[19] === 85)!;
    assert.ok(farmingGuild, "Farming Guild north-tier bank (85 Farming) present");
    assert.equal(farmingGuild.skillLevels[19], 85, "Farming Guild bank requires 85 Farming");

    const cooksGuildRows = byInfo("Cooks' Guild");
    const cooksSkillRow = cooksGuildRows.find((b) => b.skillLevels[7] === 99);
    const cooksDiaryRow = cooksGuildRows.find((b) => b.varbits.some((v) => v.id === 4481 && v.value === 1));
    assert.ok(cooksSkillRow && cooksDiaryRow, "Cooks' Guild has both 99 Cooking and Varrock Hard varbit rows");

    const colosseum = byInfo("Fortis Colosseum")[0];
    assert.ok(colosseum, "Fortis Colosseum bank present");
    assert.equal(colosseum.varPlayers[0].id, 4130);
    assert.equal(colosseum.varPlayers[0].checkType, ">");
    assert.equal(colosseum.varPlayers[0].value, 1999);

    // --- 2. bankDestinationUsable ----------------------------------------------------------------
    {
        const { levels, finishedQuests, varbits, varps, player, settings } = makeState();
        let req = new Requirements(player, settings);
        assert.equal(req.bankDestinationUsable(alKharid[0]), true, "Al Kharid is unrestricted");
        assert.equal(req.bankDestinationUsable(canifis), false, "Canifis locked without Priest in Peril");
        assert.equal(req.bankDestinationUsable(farmingGuild), false, "Farming Guild locked at 1 Farming");
        assert.equal(req.bankDestinationUsable(cooksSkillRow!), false, "Cooks' Guild locked at 1 Cooking");
        assert.equal(req.bankDestinationUsable(cooksDiaryRow!), false, "Cooks' Guild diary row locked");
        assert.equal(req.bankDestinationUsable(colosseum), false, "Fortis Colosseum locked below 2000 glory");

        finishedQuests.add(questId("Priest in Peril"));
        levels[19] = 85;
        varbits.set(4481, 1);
        varps.set(4130, 2000);
        req = new Requirements(player, settings);
        assert.equal(req.bankDestinationUsable(canifis), true, "Canifis unlocked after Priest in Peril");
        assert.equal(req.bankDestinationUsable(farmingGuild), true, "Farming Guild unlocked at 85 Farming");
        assert.equal(req.bankDestinationUsable(cooksSkillRow!), false, "99 Cooking row still locked");
        assert.equal(req.bankDestinationUsable(cooksDiaryRow!), true, "Varrock Hard diary row unlocked");
        assert.equal(req.bankDestinationUsable(colosseum), true, "Fortis Colosseum unlocked at 2000 glory");
    }

    // --- 3. usableCarried vs usableBanked across teleportation item modes ------------------------
    const allTransports = await loadTransports(async (path) => readFileSync(path.replace(/^shortestpath\//, "game/plugins/shortestpath/assets/"), "utf8"));
    const findTransport = (predicate: (t: Transport) => boolean, label: string): Transport => {
        const found = allTransports.find(predicate);
        assert.ok(found, `transport found: ${label}`);
        return found!;
    };

    const varrockTab = findTransport(
        (t) => t.type === TransportType.TELEPORTATION_TABLET && t.displayInfo === "Varrock tablet",
        "Varrock tablet",
    );
    const varrockSpell = findTransport(
        (t) => t.type === TransportType.TELEPORTATION_SPELL && t.displayInfo === "Varrock Teleport",
        "Varrock Teleport spell",
    );
    const eternalGloryEdgeville = findTransport(
        (t) => t.type === TransportType.TELEPORTATION_ITEM && t.displayInfo === "Amulet of glory: Edgeville" && !t.isConsumable,
        "Amulet of eternal glory -> Edgeville",
    );
    const fairyRing1 = findTransport(
        (t) => t.type === TransportType.FAIRY_RING && t.displayInfo === "A K S",
        "Fairy ring A K S",
    );
    const fairyRing2 = findTransport(
        (t) => t.type === TransportType.FAIRY_RING && t.displayInfo === "D K R",
        "Fairy ring D K R",
    );

    // 3a. INVENTORY_AND_BANK: both consumable tabs and permanent jewellery unlock from bank
    {
        const { player, settings } = makeState();
        settings.teleportationItem = "INVENTORY_AND_BANK";
        player.bank = new Map([[8007, 5], [19707, 1]]);
        const req = new Requirements(player, settings);

        assert.equal(req.usableCarried(varrockTab), false);
        assert.equal(req.usableBanked(varrockTab), true);
        assert.equal(req.usableWithBankVisit(varrockTab), "BANKED_ONLY");

        assert.equal(req.usableCarried(eternalGloryEdgeville), false);
        assert.equal(req.usableBanked(eternalGloryEdgeville), true);
        assert.equal(req.usableWithBankVisit(eternalGloryEdgeville), "BANKED_ONLY");

        // Without bank seen, neither unlocks
        player.bank = null;
        const noBankReq = new Requirements(player, settings);
        assert.equal(noBankReq.usableBanked(varrockTab), false);
        assert.equal(noBankReq.usableWithBankVisit(eternalGloryEdgeville), "NONE");
    }

    // 3b. INVENTORY_ALL_AND_BANK_NON_CONSUMABLE: consumables stay carried-only, permanent items unlock in bank
    {
        const { player, settings } = makeState();
        settings.teleportationItem = "INVENTORY_ALL_AND_BANK_NON_CONSUMABLE";
        player.bank = new Map([[8007, 5], [19707, 1]]);
        let req = new Requirements(player, settings);

        assert.equal(req.usableCarried(varrockTab), false, "consumable tab not carried");
        assert.equal(req.usableBanked(varrockTab), false, "consumable tab NOT unlocked from bank in mixed mode");
        assert.equal(req.usableWithBankVisit(varrockTab), "NONE");
        assert.deepEqual(req.missingBankPickupItems(varrockTab), [], "no bank pickup for disallowed consumable");

        assert.equal(req.usableCarried(eternalGloryEdgeville), false, "eternal glory not carried");
        assert.equal(req.usableBanked(eternalGloryEdgeville), true, "permanent glory unlocks from bank in mixed mode");
        assert.equal(req.usableWithBankVisit(eternalGloryEdgeville), "BANKED_ONLY");

        // Carrying the consumable tab makes it CARRIED
        player.carried = new Map([[8007, 1]]);
        req = new Requirements(player, settings);
        assert.equal(req.usableCarried(varrockTab), true);
        assert.equal(req.usableBanked(varrockTab), true);
        assert.equal(req.usableWithBankVisit(varrockTab), "CARRIED");
    }

    // 3c. Partial rune shortfall + combination rune highlight
    {
        const { levels, player, settings } = makeState();
        levels[6] = 25;
        settings.teleportationItem = "INVENTORY_AND_BANK";
        player.carried = new Map([[556, 1]]); // 1 air rune carried
        player.bank = new Map([[556, 50], [563, 10], [554, 10]]); // 50 air, 10 law, 10 fire in bank
        const req = new Requirements(player, settings);

        assert.equal(req.usableCarried(varrockSpell), false);
        assert.equal(req.usableBanked(varrockSpell), true);
        const missing = req.missingBankPickupItems(varrockSpell);
        assert.equal(missing.length, 1);
        assert.equal(missing[0].get(556), 2, "only 2 more air runes needed (1 already carried)");
        assert.equal(missing[0].get(563), 1);
        assert.equal(missing[0].get(554), 1);

        // Mist rune in bank satisfies Air rune: highlights Mist rune (4695), displays canonical Air rune (556)
        player.carried = new Map();
        player.bank = new Map([[4695, 10], [563, 10], [554, 10]]);
        const comboReq = new Requirements(player, settings);
        const plan = comboReq.bankPickupPlan(varrockSpell);
        assert.ok(plan.items !== null);
        assert.equal(plan.items!.get(556), 3, "canonical display id is Air rune");
        assert.ok(plan.bankItemIds.has(4695), "highlights actual Mist rune in bank");
        assert.ok(plan.bankItemIds.has(563));
        assert.ok(plan.bankItemIds.has(554));
    }

    // --- 4. analyzeBankPickup & BankPickupProjection ---------------------------------------------
    {
        const { levels, varbits, player, settings } = makeState();
        levels[6] = 25;
        varbits.set(2326, 40); // Fairytale II cured -> fairy rings unlocked
        settings.teleportationItem = "INVENTORY_AND_BANK";
        player.carried = new Map([[554, 5]]); // Fire runes already carried
        player.bank = new Map([[8007, 4], [772, 1], [556, 100], [563, 10]]);
        const req = new Requirements(player, settings);

        const transports = [varrockTab, varrockSpell, fairyRing1, fairyRing2];
        const bankTile = p(3269, 3167, 0);

        // 4a. No banked step -> returns null
        const unbankedPath: BankPickupStep[] = [
            { packed: p(3260, 3167, 0), transport: -1, banked: false },
            { packed: p(3261, 3167, 0), transport: -1, banked: false },
        ];
        assert.equal(analyzeBankPickup(unbankedPath, transports, req, itemName), null);

        // 4b. Banked Varrock teleport tab after bank visit
        const tabPath: BankPickupStep[] = [
            { packed: p(3268, 3167, 0), transport: -1, banked: false },
            { packed: bankTile, transport: -1, banked: true },
            { packed: varrockTab.destination, transport: 0, banked: true },
        ];
        const tabResult = analyzeBankPickup(tabPath, transports, req, itemName);
        assert.ok(tabResult !== null);
        assert.equal(tabResult!.bankVisitIndex, 1);
        assert.equal(tabResult!.bankTile, bankTile);
        assert.deepEqual([...tabResult!.bankItemIds], [8007]);
        assert.deepEqual(tabResult!.pickupPhrases, ["Varrock teleport"]);
        assert.equal(tabResult!.label, "Pick up: Varrock teleport");

        // 4c. Two fairy rings after bank visit -> Dramen staff deduplicated to ONE entry
        const fairyPath: BankPickupStep[] = [
            { packed: p(3268, 3167, 0), transport: -1, banked: false },
            { packed: bankTile, transport: -1, banked: true },
            { packed: fairyRing1.origin, transport: -1, banked: true },
            { packed: fairyRing1.destination, transport: 2, banked: true },
            { packed: fairyRing2.origin, transport: -1, banked: true },
            { packed: fairyRing2.destination, transport: 3, banked: true },
        ];
        const fairyResult = analyzeBankPickup(fairyPath, transports, req, itemName);
        assert.ok(fairyResult !== null);
        assert.deepEqual([...fairyResult!.bankItemIds], [772]);
        assert.deepEqual(fairyResult!.pickupPhrases, ["Dramen staff"]);
        assert.equal(fairyResult!.label, "Pick up: Dramen staff");

        // 4d. Varrock spell with Fire rune already carried -> excludes Fire rune from pickup & highlights
        const spellPath: BankPickupStep[] = [
            { packed: bankTile, transport: -1, banked: true },
            { packed: varrockSpell.destination, transport: 1, banked: true },
        ];
        const spellResult = analyzeBankPickup(spellPath, transports, req, itemName);
        assert.ok(spellResult !== null);
        assert.equal(spellResult!.bankVisitIndex, 0);
        assert.ok(spellResult!.bankItemIds.has(556) && spellResult!.bankItemIds.has(563));
        assert.ok(!spellResult!.bankItemIds.has(554), "carried Fire rune is not highlighted");
        assert.ok(!spellResult!.label!.includes("Fire rune"), "carried Fire rune is not listed");
        assert.equal(formatPickupMap(new Map([[556, 3], [563, 1]]), itemName), "Air rune (3), Law rune");

        // 4e. Already-carried transport after bank visit emits nothing for that transport
        player.carried = new Map([[8007, 1]]);
        const carriedTabReq = new Requirements(player, settings);
        const carriedTabResult = analyzeBankPickup(tabPath, transports, carriedTabReq, itemName);
        assert.ok(carriedTabResult !== null);
        assert.equal(carriedTabResult!.bankItemIds.size, 0);
        assert.deepEqual(carriedTabResult!.pickupPhrases, []);
        assert.equal(carriedTabResult!.label, null);

        // 4f. BankPickupProjection caches by reference
        const projection = new BankPickupProjection();
        const first = projection.get(tabPath, transports, req, itemName);
        const second = projection.get(tabPath, transports, req, itemName);
        assert.equal(first, second, "same inputs return cached BankPickupResult");
        const third = projection.get(fairyPath, transports, req, itemName);
        assert.notEqual(third, first, "new path recomputes result");
        assert.equal(third!.label, "Pick up: Dramen staff");
    }

    // ------------------------------------------------------------------ 5. costBankVisit config wiring
    {
        const storage = new Map<string, string>();
        const configManager = new ConfigManager(new EventBus(), {
            getItem: (k) => storage.get(k) ?? null,
            setItem: (k, v) => { storage.set(k, v); },
            removeItem: (k) => { storage.delete(k); },
            key: (i) => [...storage.keys()][i] ?? null,
            get length() { return storage.size; },
        });
        const { player } = makeState();
        player.bank = new Map([[8007, 5]]);
        const plugin = new ShortestPathPlugin({} as any, { configManager, player: () => player });
        configManager.setConfigValue(ShortestPathConfig, "useTeleportationItems", "INVENTORY_AND_BANK");
        assert.equal(
            plugin.buildRequest(p(3185, 3436, 0), [p(3202, 3430, 0)]).bankVisitCost,
            0,
            "costBankVisit defaults to 0 (matching upstream ShortestPathConfig)",
        );
        configManager.setConfigValue(ShortestPathConfig, "costBankVisit", 15);
        assert.equal(
            plugin.buildRequest(p(3185, 3436, 0), [p(3202, 3430, 0)]).bankVisitCost,
            15,
            "buildRequest forwards non-zero costBankVisit setting",
        );
    }

    console.log("shortest-path bank routing tests passed");
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
