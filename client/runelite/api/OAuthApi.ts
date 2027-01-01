/** The account part of `Client`, as in the game's own API. */
export interface OAuthApi {
    /**
     * A number that stays the same for one account on one server, or -1 before the first login.
     * A logout keeps it. It is made from the server and the login name, so it is no secret.
     */
    getAccountHash(): number;
    /**
     * The name of the account that is logged in or last was, as it was first written. The server can
     * write it with other capitals. "" before the first login. Older plugins keep settings by it; use `getAccountHash()`.
     */
    getUsername(): string;
}
