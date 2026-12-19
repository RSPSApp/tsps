import { randomBytes } from "crypto";
import { hashLoginToken } from "./LoginTokens";

/** How long after its connection drops a session can still be resumed (a phone that slept, say). */
export const SESSION_TOKEN_LIFETIME_MS = 24 * 60 * 60 * 1000;

export interface SessionToken {
    hash: string;
    /** The password it was issued under: a changed password ends the session. */
    passwordHash: string;
    /** Infinity while the connection is open. */
    expiresAt: number;
}

/**
 * Reconnect tokens for logins without "Stay logged in" (LOGIN_FLAG_SESSION), so the client can
 * resume a dropped connection without keeping the password. Held in memory only: nothing is
 * remembered on the account, and a server restart asks for the password again. One per account,
 * as one login per account can be online; any later login of the account that is not the
 * session resuming ends it. The token lasts the whole session rather than being
 * swapped on each use, so a reply lost on a bad connection can't lock the player out.
 */
export class SessionTokens {
    private static readonly tokens = new Map<string, SessionToken>();

    static issue(account: string, passwordHash: string, now: number): { token: string; entry: SessionToken } {
        for (const [key, entry] of SessionTokens.tokens) {
            if (entry.expiresAt <= now) SessionTokens.tokens.delete(key);
        }
        const token = randomBytes(32).toString("base64url");
        const entry = { hash: hashLoginToken(token), passwordHash, expiresAt: Infinity };
        SessionTokens.tokens.set(account, entry);
        return { token, entry };
    }

    /** The account's session when `token` is its own, marked connected again. */
    static resume(account: string, token: string, passwordHash: string, now: number): SessionToken | undefined {
        const entry = SessionTokens.tokens.get(account);
        if (!entry || entry.hash !== hashLoginToken(token)) return undefined;
        if (entry.expiresAt <= now || !passwordHash || entry.passwordHash !== passwordHash) {
            SessionTokens.tokens.delete(account);
            return undefined;
        }
        entry.expiresAt = Infinity;
        return entry;
    }

    static end(account: string): void {
        SessionTokens.tokens.delete(account);
    }

    /** Its connection closed: a logout ends the session, a drop starts the lifetime. */
    static disconnected(account: string, entry: SessionToken, loggedOut: boolean, now: number): void {
        if (SessionTokens.tokens.get(account) !== entry) return;
        if (loggedOut) SessionTokens.tokens.delete(account);
        else entry.expiresAt = now + SESSION_TOKEN_LIFETIME_MS;
    }
}
