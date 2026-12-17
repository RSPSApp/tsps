import {
    addTransportsFromContents,
    LOCATION_PERMUTATION,
    parseItemVariations,
    parseQuests,
    parseSkills,
    parseTsv,
    parseVarRequirements,
    parseWorldPoint,
    type Transport,
    type VarRequirement,
} from "./transport/Transport";
import { TRANSPORT_TYPES } from "./transport/TransportType";

/** The plugin's files under client/public (upstream's ResourceLoader paths, relative to this). */
export const RESOURCE_DIR = "shortestpath";

/** One bank tile from destinations/game_features/bank.tsv with its access requirements. */
export type BankDestination = {
    readonly packed: number;
    readonly info: string;
    readonly skillLevels: readonly number[];
    readonly quests: readonly number[];
    readonly varbits: readonly VarRequirement[];
    readonly varPlayers: readonly VarRequirement[];
};

/**
 * ResourceLoader.transports: every bundled transport TSV, in TransportType order, as one list; a
 * transport's position in it is the index the search reports back.
 */
export async function loadTransports(readText: (path: string) => Promise<string>): Promise<Transport[]> {
    const variations = parseItemVariations(await readText(`${RESOURCE_DIR}/item-variations.tsv`));
    const byOrigin = new Map<number, Transport[]>();
    const contents = await Promise.all(TRANSPORT_TYPES.map((type) => type.resourcePath ? readText(`${RESOURCE_DIR}/${type.resourcePath}`) : null));
    TRANSPORT_TYPES.forEach((type, i) => {
        const text = contents[i];
        if (text !== null) addTransportsFromContents(byOrigin, text, type, variations);
    });
    return [...byOrigin.values()].flat();
}

/** Parses upstream destinations/game_features/bank.tsv into gated bank tiles. */
export function parseBankDestinations(tsv: string): BankDestination[] {
    const destinations: BankDestination[] = [];
    for (const record of parseTsv(tsv)) {
        const packed = parseWorldPoint(record.get("Destination"));
        if (packed === LOCATION_PERMUTATION) continue;
        destinations.push({
            packed,
            info: record.get("Info") ?? "",
            skillLevels: parseSkills(record.get("Skills")),
            quests: parseQuests(record.get("Quests")),
            varbits: parseVarRequirements(record.get("Varbits"), "VARBIT"),
            varPlayers: parseVarRequirements(record.get("VarPlayers"), "VARPLAYER"),
        });
    }
    return destinations;
}

/** Loads the bundled bank.tsv destinations. */
export async function loadBankDestinations(readText: (path: string) => Promise<string>): Promise<BankDestination[]> {
    return parseBankDestinations(await readText(`${RESOURCE_DIR}/bank.tsv`));
}
