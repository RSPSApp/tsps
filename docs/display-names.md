# Display names

`::displayname <new name>` changes the name other players see. The login name doesn't change:
players still log in with it, and it stays the account's key for its save, friends lists, clans
and punishments. In OSRS the name is changed on the website; there is no website here, so it is a
command. Any player can use it.

`::displayname` on its own shows the current name and when it can next be changed.

## Rules

From the OSRS Wiki's [Account Management](https://oldschool.runescape.wiki/w/Account_Management#Display_name)
page, adapted where this server differs:

- **At most 12 characters:** letters, numbers and spaces. Underscores are read as spaces and extra
  spaces are dropped, as the login screen does. OSRS also allows hyphens, but names here travel
  as the same base-37 longs as login names (friends lists), which can't hold a hyphen.
- **No "mod"** anywhere in the name, spaces ignored, unless the player is staff.
- **Unique.** Case, underscores and spaces don't make a name different. A name is taken if it is
  another account's login name (saved, online, or logging in right now), another account's
  display name, or a name another account has given up and still holds.
- **Once every 28 days.** The player is asked to confirm first; the name is checked again at the
  confirmation, in case someone else took it meanwhile.
- **The old name is held for 35 days**, the login name too after a first change. Nobody else can
  take it, and its owner can take it back (once the 28 days are up). A player can always go back
  to their login name.

Both periods are world settings ([World configuration](world-configuration.md#display-names)).

A new account can't be created with a name another account shows or holds: the login screen
says "That name is not available."

## A new account's name screen (captured)

Before the character design, a new account sets its name on the cache's Set display name screen
(`tutorial_displayname` 558), as in OSRS (rsprox captures local 1002400 ticks 0-56, local 1002546
ticks 0-185). `DisplayName:newAccountScreen` (on by default) switches it off; the account then
shows its login name. The recordings are of rev 241 and 242. Rev 243 moved the screen's components,
so the server finds them by their cache names (`tutorial_displayname:look_up_name`, ...); in a cache
without one of them the screen stays away and the design opens at once.

- It opens as the main modal with the input on (script 4139) and `displayname_status` (varbit
  5605) 1; on Tutorial Island the chatbox reads "Setting your name".
- **Enter name** turns the input back on (after `trigger_ondialogabort` when it was still on).
  The client keeps the typed name.
- **Look up name** sends the name as a string answer and the click, and Enter only the answer (local
  1002546 ticks 158-227), so the answer starts the look-up: status 2 and script 4144, then
  2 ticks later status 4 and "Great! The display name *name* is available! You may set this name
  now, or enter another to look up.", or status 1, "Sorry, the display name *name* is not
  available. Try clicking one of our suggestions, instead:" with three suggestions. The screen
  keeps those three for later not-available answers, which send only the texts. On rev 241/242 the
  first answer also moved the status text to y 118 (back to y 131 when an available answer hid the
  suggestions); rev 243 lays the text out itself, so the server sends no position. Its suggestions
  are layers, shown by client script 5064 (the layer, the three buttons, the three names), and a
  click on one arrives on that button's component.
- **Set name** takes Look up name's place while the looked-up name is available, and gives it back
  once the typed name changes (client script 2575). It (or a suggestion) shows "Requesting..." (status 5). 2 ticks later the name changes
  (sound 2655, script 4145), and on the next tick the screen closes (`has_displayname_transmitter`
  1) and the character design opens. The screen's load script (2573 via 2157) takes the chat input,
  so wherever the screen ends (the name set, a name given elsewhere, onboarding skipped) the server
  sends client script 2158 to give it back; a player who never had the screen isn't sent it.
  This follows rev 242 (local 1002546 ticks 231-234). Rev 241
  (local 1002400 ticks 51-56) waits 4 ticks and also sets `displayname_changedthissession` 1.
- The rules above decide what is available. The first name isn't a change: it starts no wait and the
  login name isn't held for it. A first name is only for an account without one: named with
  `::displayname` or the Name Changer while the screen is up, it goes on to the design.
- The screen has no close button: closed any other way, it opens again with "Please look up a name to
  see whether it is available." (rsprox_transcripts/241/911494.txt tick 16, on the first Logout
  click). There it opens again on the same tick, here on the next. Closed after Set name, the request
  goes on without it: the design follows, or the screen again when the name was refused.
- An account that logs out before its name is set sees the screen again at its next login, without
  the welcome screen first. The saved attribute `display-names:first-name-pending` remembers it: only
  opening the screen sets it, and setting the name clears it. If the account has a name, a character
  on another world or another character by then, it gets only the design.
- An account that logs out in the design after that goes back to it at its next login, also without the
  welcome screen (saved attribute `makeover-mage:first-design-pending`, cleared once it is confirmed or closed).
  On a Hardcore world Death holds his greeting until then, as at the first login.
- What else a new account goes through (the past-experience screen, the account type on a world
  without Tutorial Island, a league's tutorial, Death's greeting on a Hardcore world) waits for the name
  (`account:creation-pending`).

Only an account's first character sees it: one with a save on any world (main, league, Hardcore,
Deadman or Grid Master) has had its name, so an existing account's first login on another of them, a
second character, or a Hardcore character starting over, goes straight to the design. A Grid Master world shows no name screen:
it opens its own welcome and design. A test account (the agent MCP's login) skips it, and a script's
`skipTutorial` keeps the login name on it. With the setting off, an account that was still on the screen
keeps its login name, designs its character, and isn't asked again when the setting goes back on.

**Ours:** the suggestions (OSRS's are different every time, such as "43 Plus 2249" or
"26melzar2893"; ours are a number, a word and a number that are free), the suggestion buttons
(cache op "Set name", never clicked in a recording) setting that name, every name the rules
refuse counting as not available, and Look up name with nothing typed starting the input again.

## Where it shows

The name above the player's head and in right-click menus, public chat, private messages,
friends and ignore lists (renamed friends also show their previous name while it is held),
chat-channels, clans and their chat, Group Ironman chat, trade, and the game messages that name
another player.

A friend, ignore, private message, chat-channel join or kick, or clan ban can be typed with a player's
display name or a name they still hold. A login name only finds its account while that account
shows it or still holds it: 35 days after a player picks a display name, others can't look them
up by their login name any more.

Staff commands (`::kick`, `::ban`, ...) and the server's logs still use login names.

## Storage

`server/data/saves/display-names.json` (or `TSPS_DISPLAY_NAMES_FILE`), written whole on every
change: each account's current name, when it last changed, and the names it holds and until when.
It isn't part of the save, so rolling a save back doesn't change the name. Delete an account's
entry to reset it to its login name.
