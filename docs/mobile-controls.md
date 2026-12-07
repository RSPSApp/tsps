# Mobile controls

Touch gestures map taps, holds and drags onto the same input paths as mouse clicks and camera
orbit. Camera orbit is disabled until the client is logged in, so dragging the login world list
scrolls it. The input manager also registers ordinary mouse handlers independently of touch
support, which keeps desktop browsers usable without PointerEvent or Touch APIs.

A gesture that starts on a draggable item (the inventory, the LMS load-out grid) holds the left
button for the existing widget drag path instead of orbiting the camera. A stationary hold still
opens the context menu; a pinch or cancelled touch clears the pending item action. Items inside
a scrolling layer (the bank, the LMS item list) keep swipe scrolling: a finger that moves at
once scrolls the list, and one that rests on the item for 200 ms before moving drags it.

The mobile chat keyboard uses a hidden HTML input to receive soft-keyboard text. While that input
is focused the app keeps its pre-keyboard size instead of shrinking into the sliver above the
keyboard. The mobile gameframe's chat is at the top of the screen, so the full-size app already
keeps the chat line clear of the keyboard; forced-landscape keeps its rotation and visible edge.
Login fields keep their stable layout while the keyboard is open.
The keyboard button focuses the input synchronously inside the tap's `touchend` event: WebKit
[grants user activation on touchend](https://webkit.org/blog/13862/the-user-activation-api/).
Safari 27 (iOS 27) no longer opens the keyboard for that focus, though; it only opens it from the
tap's compatibility `click`. On iOS the keyboard-tap gesture therefore keeps its touch default so
the click is delivered, a synthetic `mousedown` cannot move focus back to the canvas, and the
click refocuses the input before the clientscript frame runs. A "Show keyboard" context-menu row
and the chat button's "Start chatting" row are recognised the same way, because their options run
in the later frame; the toggle row only counts while the keyboard is closed. With the keyboard
already open a button tap does not keep its default, so the toggle's own script closes it instead
of the click reopening it. A Done-dismissed keyboard resets the toggle's varc, so the next tap on
a search field or chat button shows it again. A pending tap whose click never arrives expires with
the synthetic-mouse window.
Menu cleanup preserves focus on that input so subsequent frames cannot dismiss the keyboard.
The bridge initializes an unset chat-keyboard toggle to closed before the tap's script runs and
clears it on explicit hide, so the first tap and taps after closing both open chat.
