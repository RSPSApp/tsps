import { isIP } from "net";

/**
 * Limits on wrong passwords (#782). Both rules are checked before the password is, so a refused
 * login learns nothing about it, and only passwords that were checked and wrong count.
 *
 * - Per address, as live: an address is shut out of every account once "five or more incorrect
 *   passwords are tried in succession" (OSRS Wiki, Password, oldid 15073072). The Wiki gives no
 *   length; five minutes is ours. A run also ends after five minutes without a wrong password.
 *   A good login forgives the wrong passwords its address entered for that account, so logging in
 *   to an account of one's own doesn't wipe guesses at others. Players behind one address (a
 *   home, a mobile network) share its lock, except for an account that has logged in from there
 *   since the server started: its wrong passwords there count for it alone (`ownerAddressKey`),
 *   five as ever, so a neighbour's guesses at other accounts don't shut its owner out (guesses at
 *   that account still do). An address
 *   that many players share on purpose (a TURN relay, a trusted proxy that names no player, the
 *   browser host, the agent MCP's headless clients, or none at all) counts per account for every
 *   account (`sharedAddressKey`), so one player's guesses don't lock out the rest. Such a key is
 *   never an address the owner used: the per-account limit always applies to it.
 * - Per account: twenty wrong passwords for it within fifteen minutes, from anywhere, refuse
 *   password logins from addresses that haven't logged in to it since the server started. Its
 *   owner still gets in from those, or with "Stay logged in". Both numbers are ours.
 *
 * Tokens (remembered and resumed logins) are never limited: they can't be guessed. Checks still
 * running count against both limits, so logins sent together get no extra guesses; one held back
 * only by them waits for a check to end instead of being refused. Everything is held in memory,
 * in tables that drop their least recently used entry once full (#4814).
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
/** How long a login held back only by checks still running waits for one to end. */
export const ADMIT_WAIT_MS = 10_000;
/** The address of a connection that can't name one. Such connections share it, so none is unlimited. */
export const UNIDENTIFIED_ADDRESS = "unidentified";

/**
 * The key a login from an address that many players share is limited under: that address and the
 * account together. One player's wrong passwords then lock out only the account they were for.
 * Any client can reach such an address (a client can always force a TURN relay), so this gives
 * none an advantage it lacked: the per-account limit still counts every guess.
 */
export function sharedAddressKey(address: string, account: string): string {
    return `${addressKey(address)} for ${account}`;
}

/**
 * The key a login to `account` is limited under from an address its owner has used
 * (`LoginLimiter.known`): that address and the account together, apart from the address's own run.
 */
function ownerAddressKey(address: string, account: string): string {
    return `${addressKey(address)} used by ${account}`;
}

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
    /** Records the outcome of the check `begin` or `admit` allowed. Call it exactly once. */
    finish(correct: boolean, now: number): void;
}

/**
 * The key an address is limited under: IPv4 as it is, IPv6 by its /64 (one household's or
 * server's block), a channel's own name ("headless") as it is, and no address at all as
 * UNIDENTIFIED_ADDRESS.
 */
export function addressKey(address: string): string {
    if (!address) return UNIDENTIFIED_ADDRESS;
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
    /** Wakes the logins waiting in `admit`. */
    private static readonly waiting = new Set<() => void>();

    /**
     * The key a password login to `account` from `address`, one that names its player, is limited
     * under: the address, or the two together where the account's owner has logged in before.
     */
    static limitKey(address: string, account: string): string {
        return LoginLimiter.known.get(account)?.includes(addressKey(address))
            ? ownerAddressKey(address, account)
            : address;
    }

    /** Whether `address` (or another key of the address limit) is shut out: asked before the password is checked. */
    static addressLocked(address: string, now: number): boolean {
        const state = LoginLimiter.addresses.get(addressKey(address));
        return state !== undefined && now < state.lockedUntil;
    }

    /**
     * Starts the check of a password for `account` (its login key) from `address`: undefined when a
     * limit refuses it, which must then be answered without checking the password.
     */
    static begin(address: string, account: string, now: number): LoginAttempt | undefined {
        const key = addressKey(address);
        return LoginLimiter.verdict(key, account, now) === "go" ? LoginLimiter.start(key, account) : undefined;
    }

    /**
     * `begin`, except that a login held back only by checks still running waits for one to end,
     * for up to ADMIT_WAIT_MS, rather than being refused. Logins sent together (the agent MCP's
     * load_spawn sends 25) all get in, a few at a time, while guesses sent together still get no
     * more than the limit allows. Refused once `gone` says its connection closed.
     */
    static async admit(address: string, account: string, gone: () => boolean = () => false): Promise<LoginAttempt | undefined> {
        const key = addressKey(address);
        const deadline = Date.now() + ADMIT_WAIT_MS;
        for (;;) {
            const now = Date.now();
            const verdict = LoginLimiter.verdict(key, account, now);
            if (verdict === "go") return LoginLimiter.start(key, account);
            if (verdict === "refuse" || gone() || now >= deadline) return undefined;
            await new Promise<void>((resolve) => {
                const wake = (): void => {
                    clearTimeout(timer);
                    LoginLimiter.waiting.delete(wake);
                    resolve();
                };
                const timer = setTimeout(wake, deadline - now);
                LoginLimiter.waiting.add(wake);
            });
        }
    }

    /**
     * Records a login that got in, by password, token or as a new account: its address is now one
     * the account's owner used, which the per-account limit doesn't refuse.
     */
    static loggedIn(address: string, account: string): void {
        const key = addressKey(address);
        if (key === UNIDENTIFIED_ADDRESS) return;
        const addresses = touch(LoginLimiter.known, account, MAX_KNOWN_ACCOUNTS, () => [] as string[]);
        const next = [key, ...addresses.filter((other) => other !== key)].slice(0, MAX_KNOWN_ADDRESSES);
        addresses.splice(0, addresses.length, ...next);
    }

    /** Forgets everything and wakes the waiting logins; for tests. */
    static clear(): void {
        LoginLimiter.addresses.clear();
        LoginLimiter.accounts.clear();
        LoginLimiter.known.clear();
        for (const wake of [...LoginLimiter.waiting]) wake();
    }

    /** Whether a check may start now, never will while things stand, or must wait for checks running. */
    private static verdict(key: string, account: string, now: number): "go" | "wait" | "refuse" {
        let verdict: "go" | "wait" = "go";
        const byAddress = LoginLimiter.addresses.get(key);
        if (byAddress) {
            LoginLimiter.lapse(byAddress, now);
            if (now < byAddress.lockedUntil || byAddress.wrong.length >= ADDRESS_LIMIT) return "refuse";
            if (byAddress.wrong.length + byAddress.checking >= ADDRESS_LIMIT) verdict = "wait";
        }
        const byAccount = LoginLimiter.accounts.get(account);
        // loggedIn never records UNIDENTIFIED_ADDRESS, so it's never known.
        const known = LoginLimiter.known.get(account)
            ?.some((address) => key === address || key === ownerAddressKey(address, account)) ?? false;
        if (byAccount && !known) {
            LoginLimiter.expire(byAccount, now);
            if (byAccount.wrong.length >= ACCOUNT_LIMIT) return "refuse";
            if (byAccount.wrong.length + byAccount.checking >= ACCOUNT_LIMIT) verdict = "wait";
        }
        return verdict;
    }

    private static start(key: string, account: string): LoginAttempt {
        LoginLimiter.addressState(key).checking++;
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

    private static finish(key: string, account: string, correct: boolean, now: number): void {
        const byAddress = LoginLimiter.addressState(key);
        byAddress.checking = Math.max(0, byAddress.checking - 1);
        LoginLimiter.lapse(byAddress, now);
        if (correct) {
            byAddress.wrong = byAddress.wrong.filter((entry) => entry.account !== account);
        } else if (now >= byAddress.lockedUntil) {
            byAddress.wrong.push({ account, at: now });
            if (byAddress.wrong.length >= ADDRESS_LIMIT) {
                console.warn(`[login] ${byAddress.wrong.length} wrong passwords in a row from ${key}: refusing it for ${ADDRESS_LOCK_MS / 60_000} minutes`);
                byAddress.lockedUntil = now + ADDRESS_LOCK_MS;
                byAddress.wrong = [];
            }
        }
        if (byAddress.checking === 0 && byAddress.wrong.length === 0 && now >= byAddress.lockedUntil) LoginLimiter.addresses.delete(key);

        const byAccount = LoginLimiter.accountState(account);
        byAccount.checking = Math.max(0, byAccount.checking - 1);
        LoginLimiter.expire(byAccount, now);
        if (!correct) {
            byAccount.wrong.push(now);
            if (byAccount.wrong.length > ACCOUNT_LIMIT) byAccount.wrong.shift();
            else if (byAccount.wrong.length === ACCOUNT_LIMIT) {
                console.warn(`[login] ${ACCOUNT_LIMIT} wrong passwords for ${account} within ${ACCOUNT_WINDOW_MS / 60_000} minutes: refusing it new addresses`);
            }
        }
        if (byAccount.checking === 0 && byAccount.wrong.length === 0) LoginLimiter.accounts.delete(account);

        // A check ended, so a login waiting on it may start.
        for (const wake of [...LoginLimiter.waiting]) wake();
    }

    private static addressState(key: string): AddressState {
        return touch(LoginLimiter.addresses, key, MAX_ADDRESSES, () => ({ wrong: [], lockedUntil: 0, checking: 0 }));
    }

    private static accountState(account: string): AccountState {
        return touch(LoginLimiter.accounts, account, MAX_ACCOUNTS, () => ({ wrong: [], checking: 0 }));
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
