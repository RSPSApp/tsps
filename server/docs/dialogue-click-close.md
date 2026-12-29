# Which clicks close an open chat dialogue

A chat dialogue (NPC/player chat, message box, item box, option menu) stays open through some
clicks and closes on others. Live closes it by sending `trigger_ondialogabort` and `if_closesub`
on the action's tick, before the action's own packets.

## The rule

| Click with a chat open | Live | Code |
|---|---|---|
| Inventory option other than Examine (Dig, Open, Read, Eat, Wield, Rub, Drop...) | closes | `closesChatBeforeAction` |
| Inventory Examine | stays | |
| Use item on item, spell on item | closes | `widget_target` onto the inventory is a world interaction (`closeInterruptibleInterfaces`) |
| Worn option other than Examine (Remove, Check, Teleport...) | closes | `closesChatBeforeAction` |
| Prayer toggle, quick-prayer orb or button | closes | `closesChatBeforeAction` |
| Run toggle | closes | `varp_transmit` 173 |
| Spell cast (teleports, self-casts) | closes, once cast | `castSpell` in `widget_action` |
| Picking a target spell | stays | |
| Emote | closes | `closesChatBeforeAction`, `emote` packet |
| Quest list row (Read journal) | closes, and the main modal with it | `questListAction` in `QuestRuntime.js` |
| Tab stones, world map, wiki, XP drops, settings panel | stays | nothing closes it |
| A click on the chatbox itself | answers it | `isChatboxInterface` |

The chat closes before the action runs, so a dialogue the action opens itself (a Rub menu, a
spell's menu) is the one left showing. Only the chatbox closes; a main modal follows its own rule
(the equipment-stats screen stays open through Wield, for example).

## A move ends a question

An option menu still waiting for its answer closes on the tick the player is moved (a teleport, stairs): 237/01149
tick 10898, 235/03897 tick 78, 234/03276 tick 6520; no recording keeps one open over a move. `Mobile.moveTo` does it through
`PacketSender.closeChatboxQuestion`. Ours (inferred): a make-X menu too, over whatever line it covers. None of 1,010 recordings that open one moves the player while
it is up, so none shows it closing or staying. A message box stays, as scenes move the
player under it, and an answer may move the player and go on with its own chain; but a message or item box that leads
straight to a menu doesn't open that menu once the player has been moved (`DialogueManager.advance`).

In two seasonal recordings, answering an option opens an NPC line with Continue (group 231). A knock-back closes that
line on the next tick (237/04117 ticks 219–220 and 238/04128 ticks 4975–4976). TSPS keeps ordinary dialogue lines
available so scenes can continue. These recordings do not establish how a message box (group 229) behaves.

## Held boxes

A scene can hold its box open: sent without a continue (`if_setevents` events=[], blank text) while the player can't
move. `PacketSender.isChatboxHeld` knows such a box; send one with `StatementDialogue.send(player, text, false)` or
`NpcDialogue.sendHeld`, not by blanking the continue's text.

| Click during it | Live | Code |
|---|---|---|
| Walk, object, NPC (Ours: also spells on a target, players and ground items, which no recording has) | the box stays its usual length | `isSceneHeldClick` in `NetworkBuilder.ts`; a walk click never closes while the player can't move |
| Inventory option other than Examine, worn option, prayer | closes the box; the scene keeps its own timing | `closesChatBeforeAction` |

The scene is never cut short: the player stays held, with the chat gone, until it ends. The clicked inventory option itself
does nothing on live (a gas mask clicked in Biohazard's pigeon scene isn't put on, 243/1002939 tick 674; clicked again
as the scene ends, it is, tick 676-677). Ours still runs it, except where a scene refuses its own items (Iban's speech).

Measured over every transcript, comparing a clicked box with unclicked ones showing the same text. Counted: boxes with at
least three unclicked samples of one steady length, first clicked two or more ticks before that length was up; usual
means within a tick of it. Of those with a walk, object or NPC click, 69 of 74 lasted their usual length, 3 longer and 2
shorter. Every box with an
inventory, worn or prayer click made that early closed within a tick of it (some recordings are in the index twice). Examples:
the pigeon scene (243/1002824 tick 18820, 243/1002939 tick 674) and the Smokey Cave's entrance (237/01161 tick 7790).

## Scenes that wait for a line

Many quest scenes go on only from the continue of their own line, so a click that closed it would leave the player held.
They register `holdSceneClicks(api, inScene)` (`plugins/quests/QuestScenes.js`). While `inScene(player)` is true, these do
nothing:

- Escape, a world click, walking by key, the run toggle and the clicks that close a chat above;
- a button that puts a question in the line's place, teleports, or opens a window over the scene that takes the chat with
  it when it is closed: All Settings, the XP drops' setup, the grid's orb on a Grid Master world, and whatever page stands
  in the journal's and the channels' tab, also one that only some worlds or players have (the character summary, the
  diaries, Adventure Paths, a league's panel, the custom character summary, a raid's party). The journal's stones still
  change the page; Disable on the one for Adventure Paths asks a question, so it is held;
- a typed command that asks something or opens a window, such as `::skull` or `::settings`. A new command of that kind goes
  into `CHAT_CLOSING_COMMANDS`.

Only the talk's own buttons, logging out and, where the scene lets the player teleport, `::home` still end it. Most scenes
don't, as the player can't move in them; Desert Treasure II's last three cutscenes and Kasonde's do, and begin again on the
way back. The last tests of `quest-scene-clicks.test.cjs` press every button of the side tabs and the orbs over such a line,
on an ordinary, a league and a Grid Master world, so a new panel that ends it is noticed there.

Buttons that close nothing keep working: the settings tab's sliders and switches, the attack styles, the music. A window
that was up before the scene can't be closed in it, so a scene that can begin under one closes it first
(`sendInterfaceRemoval`). A click on the ground is refused in a recorded cutscene (rsprox 1703, revision 226, world 367, an
ordinary members' world, tick 17316); the rest is ours, as no recording shows a player trying it there. Leave out the parts
where the player is free, such as a fight or a menu that can be walked off.

A quest that keeps its own record of who is in a scene drops it on every way out, not only at the scene's last line, or the
clicks stay held outside. `holdSceneClicks`' third argument, `died(player)`, runs when a player dies in the scene, and
`scene.left` tells `onEnd` that the player was moved out rather than let out by the quest.

## Quest list rows

A row's journal or overview replaces whatever is open. In the recordings of revisions 239-243, all 112
clicks on a row with an ordinary chat open closed it and opened the journal, and so did all 16 with a
main modal up (a quest scroll, a book, the bank). On the hand-in scroll of Another Cook's Quest the
Cook's next line then plays beside the journal (241/911429 tick 249).

While a scene holds its chat box (sent without a continue) the click does nothing: three clicks as
Thurgo eats the pie, 241/1001440 ticks 879-882, a local recording. View info (op 1) follows the same
rule here without a recording of its own.

## Evidence

A scan of every rsprox transcript (revisions 223-243) for clicks made with a chat open. A click
counts only when nothing else could explain the outcome: another click, a walk, a loc/NPC click or
a continue within 3 ticks made it ambiguous.

| Click | Closed | Kept open |
|---|---|---|
| Inventory Drop / Read / Fill / Open / Search | 559 / 309 / 306 / 151 / 108 | 0 |
| Inventory Wear / Wield / Eat / Drink / Rub / Dig | 43 / 46 / 47 / 52 / 16 / 7 | 0 |
| Use item on item | 330 | 3 |
| Worn options | 339 | 0 |
| Prayer toggles | 56 | 8, all on the world-switch confirm box |
| Quick-prayer and run orbs | 22 | 0 |
| Spell casts | 14 | 1 (Confuse, a target spell) |
| Inventory Examine | 0 | 4 |
| Tab stones | 37, each a scene script ending | 239 |
| World map, wiki, XP drops | 1 | 17 |

Single samples:
- Dig: 227/01885 tick 5724.
- Prayer: 227/1000221 tick 18316 (the Barrows tunnel message closes as Protect from Missiles toggles).
- Run orb: 240/1001337 tick 6663.
- Emote: 227/1000265 tick 1640.
- Confuse kept open: 227/1000414 tick 10639.
- Examine kept open: 235/00940 tick 8724.
- Tab stone kept open: 224/01533 tick 140.

The world-switch "Are you sure?" box survives eating and prayers too (227/1000389), so it isn't a
counter-example to the rule for ordinary dialogues.
