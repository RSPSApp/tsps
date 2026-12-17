import { getDefaultWsUrl } from "../../config/clientEnv";

export const WS_GLOBAL_KEY = "__OSRS_CLIENT_WS_SINGLETON__";
export const WS_SUPPRESS_RECONNECT_KEY = "__OSRS_CLIENT_WS_SUPPRESS_RECONNECT__";
export const INVENTORY_SLOT_COUNT = 28;
export const BANK_SLOT_COUNT_FALLBACK = 1410;
export const CLIENT_TICK_MS = 20;
export const RUN_ENERGY_MAX_UNITS = 10000;
export const DEFAULT_SERVER_TICK_MS = 600;

export const getEnv = (key: string): string | undefined =>
    typeof process !== "undefined" && process.env ? process.env[key] : undefined;

export const DEFAULT_URL = getDefaultWsUrl();
export const LOGIN_CONNECT_RETRY_DELAY_MS = 1000;
/**
 * How often the client says it is still there. The server drops a connection that goes quiet
 * (a phone that sleeps or changes network never closes its socket, least of all through a
 * tunnel), and the player could not log back in while that session lived on.
 */
export const KEEPALIVE_INTERVAL_MS = 5000;
/** LOGIN packet flags: ask for a "Stay logged in" token. */
export const LOGIN_FLAG_REMEMBER = 1;
/** LOGIN packet flags: the password field holds that token. */
export const LOGIN_FLAG_TOKEN = 2;
/** LOGIN packet flags: send the character list after login instead of entering the game. */
export const LOGIN_FLAG_CHARACTER_SELECT = 4;
/** LOGIN packet flags: ask for a token that only resumes this session; with LOGIN_FLAG_TOKEN, the password field holds it. */
export const LOGIN_FLAG_SESSION = 8;
/** LOGIN packet flags: logging back in by itself after the connection dropped. */
export const LOGIN_FLAG_RECONNECT = 16;
/**
 * A dropped connection is retried this many times, waiting RECONNECT_DELAY_INITIAL_MS, then
 * double that, up to RECONNECT_DELAY_MAX_MS, before the player is sent to the login screen.
 * A retry that never opens counts too (the attempts only reset once a socket opens), so a
 * single failed retry used to be enough to boot a player who was still logged in.
 */
export const RECONNECT_DELAY_INITIAL_MS = 500;
export const RECONNECT_DELAY_MAX_MS = 2000;
export const RECONNECT_MAX_ATTEMPTS = 3;
