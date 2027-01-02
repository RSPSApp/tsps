/**
 * A script searches the items by name, as the Grand Exchange's search does. What was typed is in
 * VarClientID.MESLAYERINPUT. A plugin with its own answer gives it through the client's
 * `setGeSearchResult...` methods and calls `consume()`.
 */
export class GrandExchangeSearched {
    private consumed = false;

    /** The game doesn't search itself: the plugin has set the results. */
    consume(): void {
        this.consumed = true;
    }

    isConsumed(): boolean {
        return this.consumed;
    }
}
