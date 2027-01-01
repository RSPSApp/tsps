import { NullPlayerPersistence } from "./entity/impl/player/persistence/NullPlayerPersistence";
import { PlayerPersistence } from "./entity/impl/player/persistence/PlayerPersistence";
import { MAIN_PROFILE, type PlayerProfile } from "./entity/impl/player/persistence/PlayerProfile";
import { getWorldDefinition, WORLD_SPAWN } from "./definition/WorldDefinition";
import { PlayerRights } from "./model/rights/PlayerRights"


/** See GameConstants.WORLD_TYPE. */
export interface WorldType {
    label: string;
    flags: number;
    activity: string | null;
}

/** A process cannot serve two distinct character profiles. Abort deployment startup. */
export class WorldProfileConflictError extends Error {
    constructor(current: PlayerProfile, requested: PlayerProfile) {
        super(`World already selects the ${current} profile; cannot also select ${requested}`);
        this.name = "WorldProfileConflictError";
    }
}

export class GameConstants {
    public static readonly NPC_BITS: number = 18;
    // Process NPC mechanics near active players while carrying active off-region state.
    public static readonly PROCESS_NPCS_BY_ACTIVE_REGIONS: boolean = true;
    public static readonly CLIENT_UID: number = 8784521;
    public static readonly DEFINITIONS_DIRECTORY: string = "./data/definitions/";
    public static PLAYER_PERSISTENCE: PlayerPersistence = new NullPlayerPersistence();
    public static readonly CONCURRENCY: boolean = false;
    // Disable regional NPC processing optimization to avoid visibility churn during login/debug.
    public static readonly ENABLE_REGION_BASED_NPC_PROCESSING: boolean = true;
    // Tick rate for the main game loop in milliseconds.
    // Java server runs at ~600ms per cycle; mirror that here.
    public static readonly GAME_ENGINE_PROCESSING_CYCLE_RATE: number = 600;
    public static readonly QUEUED_LOOP_THRESHOLD: number = 150;
    /** How many bots enter the world in a tick: each login takes about 15 ms, with the bot's first turn. */
    public static readonly BOT_LOGINS_PER_TICK: number = 10;
    /** OSRS run energy is 0-10,000 units; the orb shows only the whole percentage. */
    public static readonly RUN_ENERGY_MAX_UNITS: number = 10_000;
    // OSRS wiki documents that pets auto-teleport when stuck/too far; use the
    // existing follow break range from Java follow behavior as the auto-teleport
    // threshold for pets in this server.
    public static readonly PET_FOLLOW_AUTO_TELEPORT_DISTANCE: number = 15;
    public static readonly DEFAULT_LOCATION = WORLD_SPAWN;
    public static readonly QUEUE_SWITCHING_REFRESH: boolean = true;
    public static readonly DROP_THRESHOLD: number = 2;
    // OSRS applies no experience multiplier and uses one curve for every skill,
    // so combat and skilling share a single rate here. Raise it for faster
    // progression; it is the only experience knob.
    public static EXPERIENCE_MULTIPLIER: number = getWorldDefinition().experienceMultiplier;
    /**
     * The character profile every login on this world gets (persistence/PlayerProfile): the main
     * one unless a game mode with characters of its own (Leagues) claims the world through
     * `setWorldProfile` from its plugin config.
     */
    public static WORLD_PROFILE: PlayerProfile = MAIN_PROFILE;
    /**
     * What kind of world this is, as the client is told: `label` is script 876's world type (live
     * "REGULAR", "HARDCORE WORLD"), `flags` the world-list type bits added to members (live 0x800 on
     * a Hardcore world) and `activity` the world list's activity text. A game mode with worlds of
     * its own claims it through `setWorldType` from its plugin config.
     */
    public static WORLD_TYPE: WorldType = { label: "REGULAR", flags: 0, activity: null };
    /**
     * This world's number, as its own clients have it: map_world in the browser client
     * (LOCAL_WORLD in client/rs/cs2/SocialSort.ts) and the official client's through the gateway
     * (GatewayTarget). Every world number sent for somebody who is here is this one: the cache's
     * scripts compare the two for the same-world colour and for the "Switch world" option.
     */
    public static readonly WORLD_NUMBER: number = 301;
    public static readonly DEBUG_ATTACK_DISTANCE: boolean = false;
    // Verbose NPC face-change debug is expensive in large fights; keep off unless diagnosing.
    public static readonly DEBUG_NPC_FACE_POSITION_CHANGES: boolean = false;
    public static readonly TELEPORT_INTERFACE_ENABLED: boolean = false;

    public static ALLOWED_SPAWNS = new Set([
        13441, 3144, 391, 397, 385, 7946, 2436, 145, 147, 149, 2440, 157, 159, 161,
        2442, 163, 165, 167, 9739, 2444, 169, 171, 173, // potions and food
        3040, 3042, 3044, 3046, 2452, 2454, 2456, 2458, 2448, 181, 183, 185, 6685, 6687, 6689, 6691, 2450, 189, 191, 193, 3024, 3026, 3028, 3030, 2434, // potions and food
        139, 141, 143, 4417, 4419, 4421, 4423, 229, // potions and food
        1149, 3140, 4087, 4585, 1187, 11840, // dragon
        1163, 1127, 1079, 1093, 1201, 4131, // rune
        1161, 1123, 1073, 1091, 1199, 4129, // addy
        1159, 1121, 1071, 1091, 1197, 4127, // mithril
        1165, 1125, 1077, 1089, 1195, 4125, // black
        1157, 1119, 1069, 1083, 1193, 4123, // steel
        1153, 1115, 1067, 1081, 1191, 4121, // iron
        1155, 1117, 1075, 1087, 1189, 4119, // bronze
        4587, 1333, 1331, 1329, 1327, 1325, 1323, 1321, // scimitars
        21009, 1289, 1287, 1285, 1283, 1281, 1279, 1277, // swords
        1305, 1303, 1301, 1299, 1297, 1295, 1293, 1291, // longswords
        7158, 1319, 1317, 1315, 1313, 1311, 1309, 1307, // 2hs
        1347, 1345, 1343, 1341, 1339, 1335, 1337, // warhammers
        5698, 1215, 1213, 1211, 1209, 1217, 1207, 1203, 1205, // daggers
        1434, 1432, 1430, 1428, 1426, 1424, 1420, 1422, // maces
        7462, 7461, 7460, 7459, 7458, 7457, 7456, 7455, 7454, // gloves
        11126, 2550, 4151, 4153, 10887, // special weapons
        6528, 6527, 6526, 6525, 6524, 6523, 6522, // obby items
        9747, 9748, 9750, 9751, 9753, 9754, 9756, 9757, 9759, 9760, 9762, 9763, 6568, 2412, 2413, 2414, // capes
        8850, 8849, 8848, 8847, 8846, 8845, 8844, 1540, 10828, 3755, 3753, 3751, 3749, 3748, 12831, 12829, 3842,
        3844, 12608, 12610, 12612, 11235, 859, 855, 851, 847, 845, 841, 861, 857, 853, 849, 843, 841, 9185, 9183,
        9181, 9179, 9177, 9174, 11212, 892, 890, 888, 886, 884, 882, 9245, 9244, 9243, 9242, 9241, 9240, 9239, 9238,
        9237, 9236, 9305, 9144, 9143, 9142, 9141, 9140, 877, 5667, 868, 867, 866, 869, 865, 863, 864, 19484, 5653,
        830, 829, 828, 827, 826, 825, 11230, 811, 810, 809, 808, 807, 806, 10368, 10370, 10372, 10374, 10376, 10378,
        10380, 10382, 10384, 10386, 10388, 10390, 12490, 12492, 12494, 12496, 12498, 12500, 12502, 12504, 12506,
        12508, 12510, 12512, 2503, 2497, 2491, 2501, 2495, 2489, 2499, 2493, 2487, 1135, 1099, 1065, 6322, 6324,
        6326, 6328, 6330, 10954, 10956, 10958, 6131, 6133, 6135, 1169, 1133, 1097, 1131, 1167, 1129, 1095, 10499,
        4675, 1381, 1383, 1385, 1387, 1379, 4089, 4091, 4093, 4095, 4097, 4099, 4101, 4103, 4105, 4107, 4109, 4111,
        4113, 4115, 4117, 7400, 7399, 7398, 6918, 6916, 6924, 6922, 6920, 6109, 6107, 6108, 6110, 6106, 3105, 6111,
        544, 542, 1035, 1033, 579, 577, 1011, 554, 555, 556, 557, 558, 559, 561, 563, 562, 560, 565, 566, 9075,
        1704, 1731, 1725, 1727, 1729]);

    public static readonly PLAYER_BOT_PASSWORD: string = "wirfunerpro4n!1";
    public static readonly PLAYER_BOT_OVERRIDE: number[] = [PlayerRights.MODERATOR.getSpriteId(), PlayerRights.ADMINISTRATOR.getSpriteId(), PlayerRights.DEVELOPER.getSpriteId(), PlayerRights.OWNER.getSpriteId()];
    // Centralized server logging controls (runtime mutable via admin commands).
    // Master switch: when false, suppress all server log writing/output.
    // Can also be overridden via env LOG_WRITES_ENABLED=0|1.
    public static SERVER_LOG_WRITES_ENABLED: boolean = true;
    public static SERVER_LOG_LEVELS: string[] = ["info", "warn", "error"];
    public static SERVER_LOG_ENABLED_TYPES: string[] = [];
    public static SERVER_LOG_DISABLED_TYPES: string[] = ["plugin", "npc.face", "Combat"];

    public static setWorldProfile(profile: PlayerProfile): void {
        // The loader propagates this configuration error to the bootstrap failure boundary,
        // before game logic or network listeners start. Ordinary plugin errors remain isolated.
        if (profile !== MAIN_PROFILE && this.WORLD_PROFILE !== MAIN_PROFILE && this.WORLD_PROFILE !== profile) {
            throw new WorldProfileConflictError(this.WORLD_PROFILE, profile);
        }
        this.WORLD_PROFILE = profile;
    }

    public static setWorldType(type: Partial<WorldType>): void {
        this.WORLD_TYPE = {
            label: typeof type.label === "string" && type.label ? type.label : this.WORLD_TYPE.label,
            flags: Number.isInteger(type.flags) ? (type.flags as number) >>> 0 : this.WORLD_TYPE.flags,
            activity: typeof type.activity === "string" ? type.activity : this.WORLD_TYPE.activity,
        };
    }

    public static setExperienceRate(rate: number): void {
        if (!Number.isFinite(rate) || rate <= 0) {
            return;
        }
        this.EXPERIENCE_MULTIPLIER = rate;
    }

    public static setPlayerPersistence(playerPersistence: PlayerPersistence): void {
        if (!playerPersistence) {
            return;
        }
        this.PLAYER_PERSISTENCE = playerPersistence;
    }
}
