import type { MouseEvent, MouseWheelEvent } from "@runelite/awt/MouseEvent";

/**
 * RuneLite's `MouseListener`, for `mouseManager.registerMouseListener()`. Each method returns the event;
 * `event.consume()` keeps it from the game. Every method may be left out.
 */
export interface MouseListener {
    /** A press and release on the same spot. */
    mouseClicked?(event: MouseEvent): MouseEvent;
    mousePressed?(event: MouseEvent): MouseEvent;
    mouseReleased?(event: MouseEvent): MouseEvent;
    mouseEntered?(event: MouseEvent): MouseEvent;
    mouseExited?(event: MouseEvent): MouseEvent;
    /** A move with a button held, also outside the game. */
    mouseDragged?(event: MouseEvent): MouseEvent;
    mouseMoved?(event: MouseEvent): MouseEvent;
}

/** RuneLite's `MouseWheelListener`. */
export interface MouseWheelListener {
    mouseWheelMoved(event: MouseWheelEvent): MouseWheelEvent;
}
