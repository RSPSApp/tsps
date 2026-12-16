import { isIP } from "net";

/**
 * Limits on wrong passwords (#782). Both rules are checked before the password is, so a refused
 * login learns nothing about it, and only passwords that were checked and wrong count.
 *
 * - Per address, as live: an address is shut out of every account once "five or more incorrect
 *   passwords are tried in succession" (OSRS Wiki, Password, oldid 15073072). The Wiki gives no
 *   length; five minutes is ours. A run also ends after five minutes without a wrong password.
 *   A good login forgives the wrong passwords its address entered for that account, so logging in
 *   to an account of one's own doesn't wipe guesses at others. Players behind one address share
 *   its lock, as on live.
 * - Per account: twenty wrong passwords for it within fifteen minutes, from anywhere, refuse
 *   password logins from addresses that haven't logged in to it since the server started. Its
 *   owner still gets in from those, or with "Stay logged in". Both numbers are ours.
 *
 * Tokens (remembered and resumed logins) are never limited: they can't be guessed. Checks still
 * running count against both limits, so logins sent in parallel get no extra guesses. Everything
 * is held in memory, in tables that drop their least recently used entry once full (#4814).
 */

/** Wrong passwords in a row that shut an address out. */
export const ADDRESS_LIMIT = 5;
/** How long an address stays shut out, and how long a run of wrong passwords lasts without another. */
export const ADDRESS_LOCK_MS = 5 * 60 * 1000;
/** Wrong passwords for one account within ACCOUNT_WINDOW_MS that refuse addresses new to it. */
export const ACCOUNT_LIMIT = 20;
export const ACCOUNT_WINDOW_MS = 15 * 60 * 1000;
export const MAX_ADDRESSES = 10_000;
export const MAX_ACCOUNTS = 10_000;
/** Accounts whose logged-in addresses are remembered; only good logins add to it. */
export const MAX_KNOWN_ACCOUNTS = 50_000;
export const MAX_KNOWN_ADDRESSES = 8;

/** LOGIN_RESPONSE code 16 and its text: the live client's first line for it. */
export const TOO_MANY_ATTEMPTS = 16;
export const TOO_MANY_ATTEMPTS_MESSAGE = "Too many login attempts.";

interface AddressState {
    /** The current run's wrong passwords, oldest first: the account each was for. */
    wrong: { account: string; at: number }[];
    lockedUntil: number;
    checking: number;
}

interface AccountState {
    /** When its recent wrong passwords were entered, oldest first; at most ACCOUNT_LIMIT. */
    wrong: number[];
    checking: number;
}

export interface LoginAttempt {
    /** Records the outcome of the check `begin` allowed. Call it exactly once. */
    finish(correct: boolean, now: number): void;
}

/**
 * The key an address is limited under: IPv4 as it is, IPv6 by its /64 (one household's or
 * server's block), a channel's own name ("headless") as it is. Undefined when the address is
 * unknown: a WebRTC connection through a relay, which IP bans can't reach either.
 */
export function addressKey(address: string): string | undefined {
    if (!address) return undefined;
    const plain = address.split("%")[0];
    if (isIP(plain) !== 6) return address;
    const groups = ipv6Groups(plain);
    // An IPv4 address seen through IPv6 ("::ffff:1.2.3.4") is that IPv4 address.
    if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) {
        return [groups[6] >> 8, groups[6] & 255, groups[7] >> 8, groups[7] & 255].join(".");
    }
    return `${groups.slice(0, 4).map((group) => group.toString(16)).join(":")}::/64`;
}

/** The eight groups of a valid IPv6 address, "::" filled in; an IPv4 tail is two groups. */
function ipv6Groups(address: string): number[] {
    const [head, tail] = address.split("::");
    const parse = (part: string | undefined): number[] =>
        !part ? [] : part.split(":").flatMap((group) => {
            if (!group.includes(".")) return [parseInt(group, 16)];
            const [a, b, c, d] = group.split(".").map(Number);
            return [(a << 8) | b, (c << 8) | d];
        });
    const left = parse(head);
    const right = parse(tail);
    return [...left, ...new Array<number>(8 - left.length - right.length).fill(0), ...right];
}

/** The entry for `key`, made most recently used; a full table drops its least recently used. */
function touch<V>(map: Map<string, V>, key: string, max: number, create: () => V): V {
    const value = map.get(key) ?? create();
    map.delete(key);
    map.set(key, value);
    while (map.size > max) map.delete(map.keys().next().value as string);
    return value;
}

export class LoginLimiter {
    private static readonly addresses = new Map<string, AddressState>();
    private static readonly accounts = new Map<string, AccountState>();
    /** The addresses that have logged in to each account since the server started, newest first. */
    private static readonly known = new Map<string, string[]>();

    /**
     * Whether `address` is shut out of every account, or already has as many checks running as it
     * has wrong passwords left: asked before anything else about a password login.
     */
    static addressLocked(address: string, now: number): boolean {
        const key = addressKey(address);
        const state = key === undefined ? undefined : LoginLimiter.addresses.get(key);
        return state !== undefined && LoginLimiter.addressRefuses(state, now);
    }

    /**
     * Starts the check of a password for `account` (its login key) from `address`: undefined when a
     * limit refuses it, which must then be answered without checking the password.
     */
    static begin(address: string, account: string, now: number): LoginAttempt | undefined {
        const key = addressKey(address);
        const byAddress = key === undefined ? undefined : LoginLimiter.addresses.get(key);
        if (byAddress && LoginLimiter.addressRefuses(byAddress, now)) return undefined;
        const byAccount = LoginLimiter.accounts.get(account);
        const known = key !== undefined && (LoginLimiter.known.get(account)?.includes(key) ?? false);
        if (byAccount && !known && LoginLimiter.accountRefuses(byAccount, now)) return undefined;

        if (key !== undefined) LoginLimiter.addressState(key).checking++;
        LoginLimiter.accountState(account).checking++;
        let finished = false;
        return {
            finish: (correct, at) => {
                if (finished) return;
                finished = true;
                LoginLimiter.finish(key, account, correct, at);
            },
        };
    }

    /** Forgets everything; for tests. */
    static clear(): void {
        LoginLimiter.addresses.clear();
        LoginLimiter.accounts.clear();
        LoginLimiter.known.clear();
    }

    private static finish(key: string | undefined, account: string, correct: boolean, now: number): void {
        if (key !== undefined) {
            const state = LoginLimiter.addressState(key);
            state.checking = Math.max(0, state.checking - 1);
            LoginLimiter.lapse(state, now);
            if (correct) {
                state.wrong = state.wrong.filter((entry) => entry.account !== account);
            } else if (now >= state.lockedUntil) {
                state.wrong.push({ account, at: now });
                if (state.wrong.length >= ADDRESS_LIMIT) {
                    console.warn(`[login] ${state.wrong.length} wrong passwords in a row from ${key}: refusing it for ${ADDRESS_LOCK_MS / 60_000} minutes`);
                    state.lockedUntil = now + ADDRESS_LOCK_MS;
                    state.wrong = [];
                }
            }
            if (state.checking === 0 && state.wrong.length === 0 && now >= state.lockedUntil) LoginLimiter.addresses.delete(key);
        }

        const state = LoginLimiter.accountState(account);
        state.checking = Math.max(0, state.checking - 1);
        LoginLimiter.expire(state, now);
        if (!correct) {
            state.wrong.push(now);
            if (state.wrong.length > ACCOUNT_LIMIT) state.wrong.shift();
            else if (state.wrong.length === ACCOUNT_LIMIT) {
                console.warn(`[login] ${ACCOUNT_LIMIT} wrong passwords for ${account} within ${ACCOUNT_WINDOW_MS / 60_000} minutes: refusing it new addresses`);
            }
        }
        if (state.checking === 0 && state.wrong.length === 0) LoginLimiter.accounts.delete(account);

        if (correct && key !== undefined) {
            const addresses = touch(LoginLimiter.known, account, MAX_KNOWN_ACCOUNTS, () => [] as string[]);
            const next = [key, ...addresses.filter((other) => other !== key)].slice(0, MAX_KNOWN_ADDRESSES);
            addresses.splice(0, addresses.length, ...next);
        }
    }

    private static addressState(key: string): AddressState {
        return touch(LoginLimiter.addresses, key, MAX_ADDRESSES, () => ({ wrong: [], lockedUntil: 0, checking: 0 }));
    }

    private static accountState(account: string): AccountState {
        return touch(LoginLimiter.accounts, account, MAX_ACCOUNTS, () => ({ wrong: [], checking: 0 }));
    }

    private static addressRefuses(state: AddressState, now: number): boolean {
        LoginLimiter.lapse(state, now);
        return now < state.lockedUntil || state.wrong.length + state.checking >= ADDRESS_LIMIT;
    }

    private static accountRefuses(state: AccountState, now: number): boolean {
        LoginLimiter.expire(state, now);
        return state.wrong.length + state.checking >= ACCOUNT_LIMIT;
    }

    /** A run of wrong passwords ends ADDRESS_LOCK_MS after its last one. */
    private static lapse(state: AddressState, now: number): void {
        const last = state.wrong[state.wrong.length - 1];
        if (last && now - last.at >= ADDRESS_LOCK_MS) state.wrong = [];
    }

    private static expire(state: AccountState, now: number): void {
        const kept = state.wrong.findIndex((at) => now - at < ACCOUNT_WINDOW_MS);
        state.wrong.splice(0, kept === -1 ? state.wrong.length : kept);
    }
}
