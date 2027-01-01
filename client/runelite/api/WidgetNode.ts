/** An interface mounted on a component (RuneLite's `net.runelite.api.WidgetNode`). */
export interface WidgetNode {
    /** The interface. */
    getId(): number;
    /** A WidgetModalMode. */
    getModalMode(): number;
    /** The component it is mounted on. */
    getHash(): number;
}
