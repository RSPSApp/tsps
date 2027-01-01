import type { MouseEvent } from "@runelite/awt/MouseEvent";
import type { MouseListener } from "./MouseListener";

/** RuneLite's `MouseAdapter`: a `MouseListener` to extend, which does nothing by itself. */
export abstract class MouseAdapter implements MouseListener {
    mouseClicked(event: MouseEvent): MouseEvent {
        return event;
    }

    mousePressed(event: MouseEvent): MouseEvent {
        return event;
    }

    mouseReleased(event: MouseEvent): MouseEvent {
        return event;
    }

    mouseEntered(event: MouseEvent): MouseEvent {
        return event;
    }

    mouseExited(event: MouseEvent): MouseEvent {
        return event;
    }

    mouseDragged(event: MouseEvent): MouseEvent {
        return event;
    }

    mouseMoved(event: MouseEvent): MouseEvent {
        return event;
    }
}
