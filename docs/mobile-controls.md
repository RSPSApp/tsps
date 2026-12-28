# Mobile controls

Touch gestures map taps, holds and drags onto the same input paths as mouse clicks and camera
orbit. Camera orbit is disabled until the client is logged in, so dragging the login world list
scrolls it. The input manager also registers ordinary mouse handlers independently of touch
support, which keeps desktop browsers usable without PointerEvent or Touch APIs.

A gesture that starts on a draggable item (the inventory, the LMS load-out grid) holds the left
button for the existing widget drag path instead of orbiting the camera. Anything else that drags
(a puzzle's pieces, a volume slider, a scrollbar's thumb) is pressed only once the finger has moved
12 px, by the point it landed on, so a tap that slips is still a tap. A stationary hold still opens
the context menu. A pinch or a cancelled touch puts a dragged item back; a scrollbar or a slider
stays where it was dragged (`cancelTouchDrag`). Whatever is draggable inside a scrolling layer (the
bank, the LMS item list) keeps swipe scrolling: a finger that moves at once scrolls the list, and
one that rests on it for 200 ms before moving drags it. A window's invisible resize handles are
left out, so a swipe from the world map's edge does not shrink it. `touchDragAt`
(`client/game/widgets/input/widgetTouchDrag.ts`) decides.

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

## Phone layout

These are ours: no capture of the official mobile client covers them. Each one changes only what
the client computes after the cache's own layout, so the cache's interfaces and scripts are
untouched. `client/tests/mobile-touch-ui.test.ts` covers them.

- **World map:** the server opens it on the standard floater, which is `toplevel_osm:floater`
  (601:29) on the mobile gameframe, a pane between the chat buttons and the tab stones that the
  chat and the side panel draw over. While the map is open its host (601:26) takes the whole
  safe zone and the chat, minimap, tab stones and side panel step off screen
  (`MobileWorldMapLayout.ts`). Closing the map lays everything out again. While a chatbox dialogue
  is open (162:568) the map goes back to its pane so the dialogue can be seen and answered.
- **Main modal on narrow phones:** the bank and other 512-wide modals start 58px in and need a
  layout 859 wide to clear the side panel. A phone narrower than that (an iPhone SE is 846) moves
  the modal's host left into the column under the chat buttons while a modal is open
  (`MobileMainModalFit.ts`).
- **Hover after a tap:** a tap leaves the pointer where the finger was, so a tooltip stayed up
  until the next tap. The pointer leaves four frames after the tap, as the mobile client
  clears its touch position on the input pass after a release, unless a menu is open or
  something is being held or dragged (`InputManager.keepsTouchHover`).
- **Choose Option menu:** on the mobile gameframe the entries are at least 13px apart, less when a
  long menu would not fit the screen, since a finger cannot scroll it (the
  Minimenu spacing setting can still raise it), which makes a row 28px instead of 15.
- **Interface scaling:** the setting's 175% minimum is meant for tablets. On a phone (shortest
  edge up to 500 CSS px) an interface pixel is never drawn smaller than 0.6 CSS px, so the
  setting cannot shrink the interface past the point where it can be tapped back
  (`getMobileGameplayUiScale`). The dropdown still lists the smaller values; they all give that
  size.
- **Login screen:** touch reaches the Username and Password lines from the message above them
  down to the Remember username row. The server list has 36px rows on the mobile client and
  splits into pages when it has more worlds than fit, so its Refresh and Close buttons stay on
  screen (`serverListLayout.ts`). A world name longer than the server button is cut with an
  ellipsis, and a logo that would lose its top on a short phone is drawn smaller above the box.
- **Login text:** the mobile client draws the title scene 1:1 whenever the login box fits at that
  size (every landscape phone from 332 CSS px high). It used to draw it at about 0.85 and enlarge
  the result to the screen's pixels, which left the bitmap fonts soft.
- **Long-press:** a still finger opens the minimenu after 600 ms (was 450), unless the All Settings
  long-press row holds another time. Ours: the 600 comes from reading the mobile client, not from
  a capture.
- **Haptics** (`game/input/Haptics.ts`): the cache's settings script 4618 writes game options 2-5
  from varbits 13831-13834 (on op, on drag, on minimenu open: on unless disabled; on minimenu
  entry hover: off unless enabled). A finger that interacts with the world (an op, a targeted
  use or Examine on a loc, NPC, player or ground item, deprioritized entries included), starts a widget drag or long-presses gets one
  pulse. Interface ops and Walk here do not pulse (Wiki, Settings: "any non-interface
  interaction (except Walk-here)"). Ours: the pulse is `navigator.vibrate(10)` on Android and, on iOS
  Safari (no Vibration API), the tick WebKit plays for a switch checkbox toggled through its
  label; there is one strength. A finger arriving on another minimenu entry pulses when that
  setting is on. Tab stones (click listeners, not ops) do not pulse.
- **Tap tolerance:** a touch stays a tap while it moves at most 12 interface pixels on each axis
  (`dragThresholdPx` × `pointerScale`, the canvas pixels per interface pixel). It was 12 canvas
  pixels of straight-line distance, which is 4 points on a 3x canvas.
- **Canvas resolution:** a phone or tablet draws at its own pixel ratio, up to 3 and within the 6
  megapixel budget. It used to stop at 2, so a 3x phone's browser stretched every frame by 1.5 and
  softened the interface text. The Performance plugin's Low preset keeps the 2x cap. On WebGL,
  every preset keeps the 3D scene at the pixel count it had on a 2x canvas; WebGPU has no scene scaling, so
  there the scene is drawn at the canvas resolution.
- **Notch and home indicator:** the login screen keeps the server and music buttons, the logo and
  the server list inside the safe-area insets (`loginSafeInsets`). This matters most when the
  page is opened from the home screen, where there is no browser bar and the canvas reaches every
  edge. In game the cache's own safe zone already does this. A portrait iPhone draws the app
  turned a quarter, so the insets are turned with it (`orientSafeAreaInsets`).
- **iOS install hint:** a small toast at the foot of the login screen for 15 seconds, not shown
  in game or when opened from the home screen. Its close button keeps it away for good.
