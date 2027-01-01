/** The account part of `Client`, as in the game's own API. */
export interface OAuthApi {
    /**
     * A number that stays the same for one account on one server, or -1 before the first login.
     * A logout keeps it. It is made from the server and the login name, so it is no secret.
     */
    getAccountHash(): number;
}
