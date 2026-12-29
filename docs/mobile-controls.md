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

## Hotkey bar

This is a first pass. The bar mounts with the live default slots, tap-to-drop,
NPC tagging and tile highlighting. Assigning or reordering those slots in Hotkey
Settings is follow-on work.

The mobile gameframe opens `osm_hotkeys` (892) on `toplevel_osm:hotkeys` (601:40). Enum 1745
maps no standard 161 child onto that pane, so the login mount addresses 601:40 directly; a
UID whose group is not 161 is not remapped. Desktop roots never open 892. Cache script 7408
draws the five slots from varbits 11534-11538.

Login sends the packed varps those scripts read. Live desktop captures still send them at
tick 0 (`guest-352`: VarpSmall 3053=2; VarpLarge 4504=56725590, 4505=354715094, 4506=19170776,
4507=405073990). Those values are the defaults until the player changes them. Assignments,
the three loadouts, the accordion lock, tap-to-drop (varbit 16111 on 4507) and All Settings
408/413/414/415 are written in the client; the browser transmits 3053 and 4504-4507, and
`Hotkeys.plugin.js` saves them in `hotkeys:varps`. Show hotkeys (varbit 11557) hides 892:1.
Left-side panel opening follows varbit 11558 through layout scripts 916, 7418 and 919; that is
not the portrait left-handed layout. After login script 876, and whenever varp 4507 changes,
the client re-runs cache script 2359 so tap-to-drop, inventory primary actions and the red
overlay on 601:112 follow 16111.

Customise on the hotkey button (892:16 op 2) is a no-op in cache script 7413. Scripts 7409
and 7408 draw the toggle and the five slots as graphic children with no ops of their own, so
a tap or long-press uses the parent button: its menu, its onOp, and its transmit flags
(892:16 flags 124). The server opens `hotkey_settings_new` (891) and runs
`hotkey_settings_new_init` (2095). 891 has no cache onLoad. Loadout swap and lock stay in
scripts 7415/7414.

NPC tagging (hotkey 25, script 7583, varbit 11518) only flips that varbit and redraws the
slot. Login script 876 invokes 7581, which installs Tag / Tag-All (`clientop_npc_set`,
scripts 7580/6688/6689). A later hotkey tap does not, so the client re-runs 7581 whenever
varp 3416 changes. Login restore sends the saved highlight bits before the handshake. The login
handshake, including while the client is still on the loading screen, clears
the world without wiping those varbits, so script 876's 7578/6687 pass sees
varbit 14168 and stores the cache outline style. A full world reset on that
handshake would drop the restore, 6687 would store colour -1, and a later Tag
would keep the NPC without an outline until 6684 ran. Tag still runs when the
menu treats the row as an NPC option. Mobile layout turns hover tooltips off, so
the world pass must leave an open Choose Option alone: closing it on the next
frame emptied `menuState` while the overlay stayed up, and Tag invoked a missing
row.
Tag runs cache script 6688, which stores the NPC and creates the name overlay;
the outline, tiles and name then follow 14168-14171 the way 6687 and 6698 ask.
The client waits for those cache scripts to stream in before running them. Cache script 7423 ignores the tagging hotkey's second
op; the client handles Show / Hide tagged NPCs by toggling 14168 and re-running 6684.
All Settings row 261 calls 6466, which returns immediately on mobile client type 7
because it gates on 1445. Tile highlighting (hotkey 3, script 7585, varbit 16112) invokes
7587, which installs Mark tile (`clientop_tile_set`, script 4762); the client also
re-runs 7587 when varp 4660 changes. The world menu shows those ops, Tag outlines the NPC
(`highlight_npc_*` / `highlight_group_*`), and Mark tile uses `highlight_tile_*`. Tile
highlighting also sets minimenu walk block mode 4, so a tap marks instead of walking. The
browser transmits varps 3416 and 4660 so those modes survive relog. A tagged NPC then
draws the way cache scripts 6687 and 6695/6698 ask: outline and tiles from the highlight
flags, and the name from the entity overlay those scripts create. Display name Normal
uses p12_full (495); Bold uses b12_full (496). Name colour is the cache text colour.
The name sits just above the NPC, with the same black shadow as other overhead text.
Tile flag bit 3 fills the tile; bit 1 alone is outline only. The cache default highlight
colour is struct 318 param 1230. Display all NPC names (varbit 14178) uses the same
fonts and struct 324's default colour. No rsprox capture of 892, 601 or 891 was found,
and this was not tried on a phone. Hotkey customization, including Controls >
Hotkey settings, assigning slots, and long-press expand, is out of scope for this
pass and belongs in a follow-on PR. Those Wiki paths still have no proven cache
opener.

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
