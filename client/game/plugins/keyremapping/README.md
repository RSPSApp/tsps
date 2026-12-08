# Key Remapping

RuneLite's Key Remapping (`keyremapping`), off by default, in the plugin list. Config group, keys,
names and defaults are RuneLite's; key codes are the browser's.

- **Camera remapping** (on): W, S, A and D are the arrow keys. The arrow keys keep working.
- **F-key remapping** (off): 1-9, 0, - and = are F1-F12, plus a key for Esc. Paused while a dialogue
  or the bank PIN is open, so numbers still answer it.
- **Space**: another key for Space while a dialogue is open, except an options dialogue.
- **Control**: another key for Control, such as for Ctrl-click run.

The chat line is locked and reads `Name: Press Enter to Chat...`. Enter, `/` or `:` opens it. Enter
sends and locks it; Escape clears and locks it; Backspace on an empty line locks it.

## How it works

- `KeyRemapping.ts` is RuneLite's `KeyRemappingListener` with the plugin's `chatboxFocused` and
  `isDialogOpen`. It is `InputManager.keyRemapping`, used in place of `keyRemapper` (WASD Camera).
- While it is on, `OsrsClient`'s document listener leaves the F-key and Esc hotkeys of keys pressed
  on the game to `InputManager.onRemappedHotkey`, after the remap. Keys typed elsewhere on the page
  (a sidebar field) are never remapped.
- A chatbox prompt takes the chatbox's key listener away (scripts 677 and 927), which turns
  remapping off until it closes. So do the searches script 1701 gives the keys to.
- While it is on, `WasdCameraPlugin` is overridden and does nothing, "Remap camera" on or off. Its
  All Settings choice is kept.
- The server's `WasdCamera` plugin only offers or removes the All Settings row. Key Remapping is a
  client plugin, available on every world.

## Differences from RuneLite

- `/` and `:` open chat by the character typed, so they work on every keyboard layout.
- Remapping is also off in First Person, the editor's free camera, the construction build menu and
  the client's own prompts.
- RuneLite also checks for a focused input-field widget, which this client doesn't have.
- Keys pressed with Cmd aren't remapped; macOS never sends their release.
- The browser closes the tab on Ctrl+W, which a page can't stop. Bind Control to another key to run
  with Ctrl-click while turning the camera.
