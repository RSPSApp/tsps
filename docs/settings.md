# Settings and level-up notifications

`server/plugins/interface/Settings.plugin.js` applies clicks in the All Settings interface (`settings`, 134). `server/plugins/interface/SkillLevelUp.plugin.js` sends the level-up feedback and follows the "Level-up pop-up notifications" setting.

The behaviour comes from rsprox captures of live OSRS: a capture of All Settings (every row below clicked through), and level-ups from the shared capture index (`levelup_display` in 70 recordings, revisions 223–235, for example recordings 907, 908, 944 and 379; pop-ups disabled in 23 rev 237 recordings, for example 1098, 1102, 1104, 4055). Ids are checked against the rev 241 cache.

Each group of rows has its own section below, ending with a **Not done** line for what is still missing in it. A new group of rows gets its own section, above "Containers on death".

## All Settings

The client only reports the click. The server sets the variable and sends it back.

- **The setting list.** Enum 422 lists the categories, each category's param 745 its setting structs in row order. A setting struct carries its id (param 1077), its type (param 1078: 0 toggle, 2 dropdown, 3 key, 9 colour) and its dropdown's option enum (param 1091). A row's slot is its index in the category shown, or, in search results, its index across every category in turn (search result 301 is setting 315).
- **Selected setting** (`settings_selected_setting`, varbit 9657). A row click sets it to the setting's id, toggles included. Choosing a dropdown option, closing the dropdown (`settings:dropdown_close`, 134:26) or clicking a category sets it to 0.
- **A search result clicked** also sets `settings_category` (9656) to the setting's category. The search stays open.
- **A category clicked while searching** ends the search: `floater_is_searching` and `floater_search_listen_for_keyboard` go to 0, the category and selection are sent, then script 2158 (`chatdefault_restoreinput`) runs, as when All Settings closes.
- **The first open of a session** (the side button or the quest list's settings button) sends `settings_category` (9656) 4 and `settings_first_load` (9648) 1 before the interface opens, whatever category was shown last session (normal-world rsprox 242/900232 tick 272, 242/900308 tick 39).
- **Reopening** All Settings later in the session shows the category shown last; live sends nothing for it.
- **Opening it over itself during a search** (the side panel's button again) ends the search first, with the varbits and script of closing it: no close is sent then, and the client would go on showing search results while the server read the rows in the category. I found no recording of this during a search. Live closes the window first when it is opened over itself (rsprox 3133 tick 37, a beta world, no search on).
- **A toggle** flips its variable between 0 and 1, on the same tick as the selection.
- **A dropdown option** (`settings:dropdown_buttons`, 134:29, three components per option, so option = slot / 3) sets its variables, then clears the selection.

`server/plugins/interface/data/settings.json` maps setting ids to their variables. A toggle or a dropdown with one varbit names it (a dropdown sets it to the option's index). A dropdown that sets several lists them per option. Every value chosen, and the category shown (`settings_category`), is saved in the `settings:values` attribute and sent again on login (live sends no category at login, and the session's first open sets it to 4 anyway). Another plugin can still claim a row first through `settings:setting-clicked` (RunAutoEnable does).

| Setting | Id | Variable |
| --- | --- | --- |
| Hide roofs | 7 | varbit 12378 `option_hide_rooftops` |
| Hitsplat tinting | 5 | varbit 10236 `hitsplat_tint_disabled` |
| Max hit hitsplats | 279 | varbit 14196 `hitsplat_maxhit_disabled`; the client swaps hitsplat types 43-47 for the ordinary ones by it |
| Show boss health overlay | 10 | varbit 12389 `hpbar_hud_boss_disabled` |
| Show enemy name on health overlay | 299 | varbit 14706 `hpbar_hud_boss_name_disabled` |
| Max hit hitsplats threshold (number) | 280 | varbit 14195 `settings_hitsplat_threshold` (9 bits), set by `MaxHitThreshold.plugin.js` from an enter-amount prompt; PlayerSession sends type 43 (red) or 46 (yellow) for a rolled max hit the player dealt that is at least the threshold |
| Health overlay display type (dropdown) | 301 | varbit 14708 `hpbar_hud_boss_percentage_enabled` = option |
| Compact boss health overlay | 300 | varbit 14707 `hpbar_hud_boss_compact_enabled` |
| Last Man Standing fog colour (dropdown) | 81 | varbit 11865 `br_custom_fog_colour` = option |
| Clue scroll warnings, Beginner to Elite | 374–378 | varbits 10693, 10694, 10695, 10723, 10724 |
| STASH units take equipped items | 451 | varbit 17938 `option_hidey_holes_equipped` |
| 'Did you know?' tips | 433 | varbit 16235 `settings_didyouknow_disabled` |
| Update clan 'last seen' records | 431 | varbit 16118 `clan_disable_lastseen` |
| Show chat effects | 34 | varp 171 `option_chat` |
| Split friends private chat | 35 | varp 287 `option_pm`, then script 83 `splitpm_changed` |
| Chat timestamps (dropdown: Off, On (Server time), On (Local time)) | 119 | varbit 12384 `settings_chat_timestamps` = option, then script 4586 `settings_chat_timestamps`; off for an older account; [a new account](#a-new-accounts-settings) starts with 1, server time, which live sends at login in 532 of 540 rsprox recordings |
| Enable precise timing | 82 | varbit 11866 `option_precise_timing` |
| Combat Achievement Tasks - Repeat completion | 160 | varbit 12456 |
| Collection log - New addition notification | 85 | varbit 11959 bit 0 (owned by the collection log plugin) |
| Collection log - New addition popup | 171 | varbit 11959 bit 1 (owned by the collection log plugin) |
| Player Trade options | 312 | varbit 6580 `tradeoption_disabled` |
| Player Report options | 372 | varbit 1334 `rightclick_report_abuse_disabled` |
| PK Skull Prevention | 206 | varbit 13131 `skull_prevent_enabled` |
| Side panel can be closed by the hotkeys | 54 | varbit 4611 `hotkey_cannot_close_sidepanel` |
| Player Attack options (dropdown) | 55 | varp 1107 `option_attackpriority` = option |
| NPC Attack options (dropdown) | 56 | varp 1306 `option_attackpriority_npc` = option |
| Scroll wheel can change zoom distance | 13 | varbit 6357 `camera_zoom_mouse_disabled`; also the Disable / Enable of the zoom icon on the settings tab's Display page (116:43 op 1), whose script changes it in the client only. Op 2, Restore Default Zoom, is the client's alone |
| Enable profanity filter | 37 | varp 1074 `option_chatfilter_disabled` |
| Shift click to drop items | 51 | varbit 11556 `desktop_shiftclickdrop_enabled`; a fresh account starts with it on (live sent 1 at login in all 8 transcribed rsprox recordings). The login script (876, via 7431) passes it to `setshiftclickdrop` on desktop; with Shift held the inventory item's shift-click op is its top entry |
| Ammo-picking behaviour | 305 | varbit 5697 `take_ammo_toggle`; see [Pickups into containers](#pickups-into-containers) |
| Sailing side panel (dropdown: Always show, Only show on boat) | 454 | varbit 18131 `settings_sailing_side_panel_onlyonboat` = option; off a boat, Sailing sets 19153 `sailing_sidepanel_visible_from_combat_tab` from it (see below) |
| Level-up pop-up notifications (dropdown) | 315 | see below |
| Level-up chatbox list | 493 | varbit 20158 `option_level_up_chatbox_list` |
| Level-up guide list | 494 | varbit 20159 `option_level_up_guide_list_disabled` |

"Level-up pop-up notifications" (options from enum 2513):

| Option | `option_level_up_message_disabled` (20157) | `option_level_up_popup_list` (4371) |
| --- | --- | --- |
| Disabled | 1 | 0 |
| Show level only | 0 | 0 |
| Show level & unlocks | 0 | 1 |

The keybind dropdowns (ids 16–29) set their key varbits as before, then clear the selection. The client opens each key's side-panel tab from `client/game/keybindingTabs.ts` (tab = toplevel stone, 76 + tab: 8 Account, 9 Friends, 12 Emotes). Restore default keybinds (row 58) does what the keybindings panel's button (121:104) does: every key back to its default, Esc closes back on, saved, with the same message.

The Controls tab's `settings_side:skull_prevention` toggle (116:5) flips the same varbit as its All Settings row 206, and is saved and restored with the other settings.

The attack options are also dropdowns on the side panel's Controls tab (`settings_side:attack_priority_player_buttons` 116:38 and `attack_priority_npc_buttons` 116:39). Live sends op1 on their option rows 1–5 and 1–4 at login, and a click sets the varp straight to the option (slot − 1) on the same tick, as the All Settings rows do. Options from enums 3993 and 3991: 0 depends on combat levels, 1 always right-click, 2 left-click where available, 3 hidden, and for players 4 right-click for clanmates.

**Sailing side panel.** The combat tab's "View" button for the sailing sidepanel (593:48) shows while 19153 is 1 (script 7593, run as the tab is built); script 8583 also shows it while the option is Always show and The Pandemonium (`sailing_intro`, 18314) is at stage 6 or later. Off a boat, Sailing sets 19153 to 1 for Always show from that stage and to 0 otherwise, at login, on leaving a boat, when the option changes and when The Pandemonium changes stage; boarding sets it to 1. Live sends 1 at login in 352 of the 356 default-state logins off a boat past that stage in the rsprox captures (rev 235+), and 0 before it. Clicking "View" off a boat opens the same sidepanel on the combat tab, with no boat described (script 8757 titles it "Not on boat"), and sets `sailing_sidepanel_visible` (19151) to 1; its "Combat Options" puts the combat tab back and sets it to 0, as both buttons do aboard.

- **Not done**:
  - Player Trade options: the official client gets no "Trade with" from the server (live sends `set_player_op` 4), so the row only hides the browser client's own entry. See [Player menu options and Ctrl-run](#player-menu-options-and-ctrl-run).

## A new account's settings

On 22 October 2025 live changed what a new account starts with (the update's news post on the Wiki, "Grid Master Rewards, Poll & New Player Improvements", "Default settings for ALL players"). An account made here starts with the same, saved as its own choices at its first login: the `newAccount…` lists in `data/settings.json`, and rows 280 and 389 in their own plugins (`MaxHitThreshold.plugin.js`, `RunAutoEnable.plugin.js`). An account made before keeps what it has, so the other sections' defaults are what an older account that has chosen nothing gets.

The values are the ones in the first login of four new accounts (rsprox.com, rev 241, October 2026, tick 0, while varp 281 `tutorial` is 1): 0f128412a4894985b15d03f0064ab75b and c5130c44d28641f984b964c9394b8e44 (normal world 326), f31903ebe79747f59829d457af41bf24 (normal world 335) and 676c911480d64863b635bd8d753b93d6 (Deadman world 345). All four send the same. Four first logins of August 2025 or older (e.g. rsprox 3132, a Sailing test world) have none of it yet.

| Setting | Id | New account | Older account |
| --- | --- | --- | --- |
| Hide roofs | 7 | on | off |
| Show Wiki entity lookup | 9 | varbit 10113 = 1, hidden | shown |
| Split friends private chat | 35 | on | off |
| Loot notification value | 39 | 20,000 | 10,000 |
| Drop item warning value | 43 | 30,000 | 150,000 |
| Alchemy spells warning value | 66 | 30,000 | 20,000 |
| Friend Login/Logout messages | 44 | the first option (12274 = 0) | the third (12274 = 2, `Hotkeys.plugin.js`) |
| Max hit hitsplats threshold | 280 | 2 (varbit 14195) | none |
| Energy threshold to re-enable running | 389 | 20 (varbit 11031) | none |
| XP drops, and their setup | the minimap's orb | on (4702), varp 1227 = -4194252 | off, 0 |
| Move follower options lower down | 50 | on | off |
| Player Attack options | 55 | the second, "Always right-click" | the first |
| NPC Attack options | 56 | the third, "Left-click where available" | the first |
| Show warning when casting Teleport to Target | 60 | varbit 236 = 0 | 1 |
| Enable precise timing | 82 | on | off |
| Chat timestamps | 119 | server time | off |
| Combat Achievement Tasks - Failure | 161 | off | on |
| Highlight Agility obstacles, and shortcuts | 164, 165 | on, and by requirements (2) | off |
| Ore and Woodcutting respawn timers | 187, 188 | the second option | the first |
| Chatbox Mode - Set Automatically | 195 | on | off |
| Accept trade delay | 205 | on (13130 = 0) | off |
| PK Skull Prevention | 206 | on | off |
| Anti Drag delay, and key | 236, 237 | 25, and the second option (81) | 0, and the first |
| Cannon low on ammo, its amount, out of ammo | 248-250 | on, 10, on | off |
| Show Activity Adviser | 257 | shown (5368 = 0) | hidden |
| Buy offer price too high in the Grand Exchange | 297 | asks (14700 = 0) | doesn't |
| Ammo-picking and Rune-picking behaviour | 305, 306 | on | off |
| Filter quest start highlights based on requirements | 368 | on | off |
| Auto-equip & sort items from gravestone | 371 | on | off |
| Hiscores - In-world lookup | 417 | on | off |
| Plank Make basic and mahogany confirmation | 420, 423 | asks (624, 3939 = 0) | doesn't |
| Music, sound effect and area sound volume | 30-32 | 20, 45, 25 (varps 168, 169, 872) | 100 |

- **The news post** names 10%, 20% and 15% for the three volumes; the recordings, a year younger, have 20, 45 and 25.
- **The past-experience answer** on Tutorial Island comes after this and sets some rows of its own ([tutorial-island.md](tutorial-island.md)).
- **Another kind of world** (a league, Hardcore, Deadman or Grid Master world) keeps its own save, so a player's first login there starts with these too, whatever they have chosen on the main world; that save isn't touched. Ours: on live their own settings came along into a league (rsprox 237/1098, Leagues VI).
- **Left out:** the client layout (12) and the Store buttons (47, 181), which open nothing here, and rows our client doesn't apply: the popout panel's Ground Items rows (321-340; our client has a Ground Items plugin of its own, off by default, which row 321 doesn't switch) and the modern menu (472, 473). Rows 165, 187, 188 and 417 are set, though nothing here acts on them yet.
- **Private chat:** live's new accounts start on Friends (varbit 13674 = 1). It stays On here, because a group invitation asks the invited player's private chat (`server/docs/grouping.md`, "Privacy"): two new Group Ironmen could not form a group.
- **Popout panel (mobile)** (252): live sends 1. It stays off here, as in portrait play our client moves the orbs to where the panel's tab is, and the tab would cover them.
- **Not given yet:** three that live turns on as a new account leaves Tutorial Island, on the tick `tutorial` goes from 680 to 1000: the level-up chatbox list (493, varbit 20158), the minimenu icon while on mobile (447, 3212) and the bank's incinerator (5102). Recorded in f31903ebe79747f59829d457af41bf24 (normal world 335), tick 1093, and 676c911480d64863b635bd8d753b93d6 (Deadman world 345), tick 39.
- Tests: `tests/new-account-settings.test.cjs`.

## Rows the client scripts already apply

These rows only needed wiring: the cache's own scripts (or our client and server code) already act on their variable. Each variable is the one the cache's setting reader returns for the row: script 6716 for toggles and 3962 for dropdowns, each a switch on the setting id. `tests/settings-wired-rows.test.cjs` reads both scripts from the cache and checks every row against them, then that a click flips or sets it and a login brings it back.

| Setting | Id | Variable | What acts on it |
| --- | --- | --- | --- |
| Chat box scrollbar position (dropdown: Right, Left) | 1 | varbit 6374 `chatbox_scrollbarside` = option | chatbox scripts |
| Transparent side panel | 2 | varbit 4609 `side_transparency`; a fresh account starts with 1 (all 9 Tutorial Island logins in the rsprox captures send it) | side panel scripts |
| Show the remaining XP for a level in the stats panel | 3 | varbit 4181 `option_hidexptolevel` | stats tooltip |
| Show prayer tooltips | 4 | varbit 5711 `option_prayertooltips` | prayer book |
| Show special attack tooltip | 6 | varbit 5712 `option_satooltips` | special attack bar |
| Show Wiki entity lookup | 9 | varbit 10113 `wiki_icon_disabled` | orbs' Wiki button, our client's wiki plugin |
| Hide private chat when the chatbox is hidden | 36 | varbit 4089 `hide_pm_alongside_chatbox` | chat scripts |
| Friend Login/Logout messages (dropdown: Timeout, On, Off) | 44 | varbits 12274 `loginlogout_setting` and 1627 `loginlogout_permanent`, see below | chat scripts |
| Enable separating hours | 83 | varbit 11890 `option_separate_hours`, on varp 2856 with precise timing (82) and the collection log rows (85, 171): the click is matched with the client's varp transmission as for those | timer scripts |
| Modern Layout - Side panel visual appearance (dropdown: Stone Border, Steel Border) | 86 | varbit 12135 `side_container_steel` = option | side panel border (script 4127) |
| Show mouseover tooltips | 114 | varbit 12344 `mouseover_tooltips_disabled` | mouseover tooltips (scripts 4581, 4728) |
| Show attack style | 123 | varbit 12352 `attack_style_enabled` | HUD layout (4731) |
| Leagues: Display Relics | 127 | varbit 12383 `buff_league_relics_hidden` (1 hides them) | buff bar |
| Show mouseover text | 147 | varbit 10035 `mouseover_text_disabled`, see below | our client's top-left text, HUD layout (4731) |
| Agility helper | 163 | varbit 12379 `agility_helper_disabled` | Agility helper (script 5184), from the course data `Agility.plugin.js` sends |
| Highlight Agility obstacles | 164 | varbit 12380 `agility_helper_highlight_obstacles_enabled` | our client's obstacle highlight |
| Enable Minimap zoom | 166 | varbit 12983 `minimap_zoom_lock_disabled`, ticked at 0 (the row is drawn inverted); our client makes the row's toggle (5190) set the zoom from the ticked state, as 876, 7025 and 7028 read it | minimap scroll zoom (scripts 876, 5190, 7025, 7028) |
| Show the Store button on desktop | 181 | varbit 13037 `tli_storebutton_toggle_desktop` | the minimap's Store button (scripts 389, 920, 2414) |
| Chatbox Mode - Set Automatically | 195 | varbit 13120 `option_chatbox_mode_autoset` | chat input (script 73) |
| Show number of options in mouseover tooltips | 209 | varbit 13133 `mouseover_tooltips_hide_opcount` | mouseover tooltips (script 4728) |
| Show Activity Adviser | 257 | varbit 5368 `option_content_recommender_hide`; 1 for an older account, the button hidden (sent as 1 by 4,265 logins in the rsprox captures); 0 for [a new account](#a-new-accounts-settings) | the minimap's Activity Adviser button (scripts 636, 2481), which opens the Adviser (`ActivityAdviser.plugin.js`) |
| Hide minimap icons when zoomed out | 265 | varbit 14179 `option_minimap_icons_max_zoom_disabled` | `minimap_seticonzoomlimit` (6463, 6465) |
| Precise combat level | 311 | varbit 14806 `combat_level_decimal_enabled` | combat tab |
| Ignore List - Remove permanently banned / muted accounts daily | 313, 314 | varbits 8059 `purgeignored_permbanned_disabled`, 8060 `purgeignored_permmuted_enabled` | nothing: there are no permanent bans or mutes |
| Options on the compass for orienting the camera also set its vertical angle | 362 | varbit 15323 `compass_reorientation_setheight` | compass (script 1050) |
| Block spontaneous pop-up promotional messages | 365 | varbit 9597 `crm_surprisepopup_blocked` | nothing: there are no promotional pop-ups |
| Leagues: Display Combat Masteries | 418 | varbit 11562 `buff_league_masteries_hidden` (1 hides them) | buff bar |
| Always show chat filters | 430 | varbit 16116 `settings_mobile_show_filter_stones_enabled` | chat filter buttons (scripts 113, 178, 3179) |
| Enable interface resizing and repositioning | 442 | varbit 17772 `settings_interface_resizing` | resizable interfaces |
| Disable colourful fade effects | 460 | varbit 18132 `settings_colourful_fade_disabled` | Barracuda Trials; Guardians of the Rift's portals |
| Show charting hints | 464 | varbit 18138 `sailing_show_charting_hints` | the captain's log (scripts 8702, 8706) |
| Show boat customisation material messages | 466 | varbit 18140 `sailing_show_customisation_material_messages`; a fresh account starts with 1 (sent in all 501 default-state logins since rev 235 that carry it) | the boat customisation materials list (script 8828) |
| Modern menu interface, and its transparent background | 472, 473 | varbits 19615 `settings_new_menu_interface`, 19646 `settings_new_menu_transparent_interface_disabled` | nothing yet: in the cache only the settings scripts and 9144 read them |
| Rune pouch loadout name tags | 474 | varbit 19647 `settings_runepouch_loadout_names_disabled` | rune pouch |
| Quetzal whistle - Default to hunter guild | 476 | varbit 19681 `settings_quetzalwhistle_default_tp` | the whistle's Signal (`Whistle.Quetzals.js`) |
| Show quest rating prompts | 505 | varbit 16774 (1 is off) | the [rating box](quest-completion.md#the-rating-box) beside a quest's scroll |

- **Friend Login/Logout messages.** Script 4487 shows `loginlogout_permanent` when it is set, else `loginlogout_setting`; the chat script (84) reads only `loginlogout_permanent`, for the message timeout. Timeout sets both to 0, Off sets the setting to 2. Ours: On sets both to 1, so the chat script sees it too (no capture has On; live logins send `loginlogout_setting` 2, Off, in 3225 of 4281 recordings).
- **Show mouseover text.** Login sends the saved value, 0 for a fresh account (it used to force 0). The top-left text and HUD overlays laid out by script 4731 (Wintertodt, ToA...) follow it when they are laid out: with the text on they sit 23px lower, with it off at the top.
- **Disable colourful fade effects.** Barracuda Trials' "Yes" to its effects question sets this row through `settings:set`. A per-trial "effects off" flag saved before the row existed moves into the setting at the next login. Guardians of the Rift's portals (the Portal Guardians and the huge-remains portals) fade to black instead of in their colours while it is on, as the Wiki describes the setting and as Barracuda Trials' portals on the same `gotr_overlay` do; the barrier's own Visual-effects off still shows no fade at all.
- **Not done**:
  - Disable colourful fade effects does not yet change the other `gotr_overlay` portal effects: Moons of Peril, Fallen from Grace and Temple of the Eye.

## Buff Bar

The buff bar (interface 651) is mounted at login and drawn by the cache scripts. Every row of Interfaces > Buff Bar is in `settings.json` on the varbit script 6716 (3962 for the dropdown) reads for it, so the scripts hide the whole bar (124, varbit 9528 `buff_bar_hidden`), its tooltips (128, 9529 `buff_bar_tooltips_hidden`) or one buff. Every buff row starts shown, as live. `tests/buff-bar-settings.test.cjs` checks that every row of the section is wired, against both scripts, and that a click hides only its own buff and comes back at login.

| Rows | Varbits |
| --- | --- |
| Home and minigame teleport, Tele Block, charge, God Wars altar, dragonfire shield, imbued heart, Vengeance cooldown and active, stamina, prayer enhance, overload, magic imbue, Sire stun, freeze, Staff of the dead, divine, antifire, antipoison (125, 126, 129-145) | 12353-12371 `buff_*_disabled` |
| Corruption, Mark of Darkness, Shadow Veil, Death Charge, Ward of Arceuus, Resurrection (152-157) | 12405-12410 |
| Remaining ammo (170), poison damage (186), desert heat (208), cannon ammo (213), desert water (244), cannon decay (246) | 12985, 13084, 13134, 13667, 14166, 14173 |
| Menaphite remedy and the Tombs of Amascut effects (284-293) | 14287-14296 |
| Wilderness cave decay (307), Group Woodcutting Bonus (363), Scurrius food pile (369), Deadman blighted overload (385), prayer regeneration (388), goading potion (390), surge potion (437), bowstring spool (443), Vale totem trail (444) | 14691, 15349, 4139, 10946, 11032, 10068, 16239, 17773, 17774 |
| Woodcutting Leprechaun's Luck (364, dropdown) | 15350 = option |

**Timers.** The bar shows a buff only while the server sends its timer var. `BuffTimers.plugin.js` sends these from the effect's own state each tick, next to the custom varps 7990-7993 the client's infobox timers read:

| Effect | Varbit | Value |
| --- | --- | --- |
| Antifire, extended antifire | 3981 `antifire_potion` | time left in steps of 30 ticks |
| Super antifire, extended super antifire | 6101 `super_antifire_potion` | time left in steps of 20 ticks |
| Tele Block | 4163 `teleblock_cycles` | ticks left |
| Stamina potion | 24 `stamina_duration`, 25 `stamina_active` | time left in steps of 10 ticks; 1 while it lasts |

Poison and venom already go out on varp 102 `poison` (the hitpoints orb's), which the bar reads too.

- **Not done**:
  - The other effects' vars are in [Buff timers read from a var](#buff-timers-read-from-a-var). The freeze, the Staff of the dead special, poison damage and the Sire stun are in [Buff timers started by buff_bar_start](#buff-timers-started-by-buff_bar_start). Still not drawn: Mark of Darkness, the active Shadow Veil, Ward of Arceuus and Resurrection and the Tombs of Amascut effects (no var: see that section), and the surge potion (no surge potion).
  - Modified stats overlay (148-151): now wired, see "Health and modified stats overlays" below.

## Rows owned by other plugins

These features keep their own state and had their own switch before All Settings could change
them. Each owning plugin listens for `settings:setting-clicked`, flips that same state through its
own code path, sends the row's varbit and sets `handled`, so a click flips it once. The feature's
own switch and the row stay in step both ways, and the state comes back at login.

| Setting | Id | State and variable | The feature's own switch |
| --- | --- | --- | --- |
| Accept aid | 59 | `accept-aid` attribute, varbit 4180 `option_acceptaid` | The Controls side panel button (116:29). An Ironman is refused ("Ironmen do not accept aid.") from both. |
| Load-x value for the Dwarf multicannon (number) | 450 | `dwarf-cannon:load-x`, varbit 17870 `option_cannonballs_load_x` | The row asks the cannon's own "Set load-x cannonballs (1 - N):" |
| Looting bag - Store all | 352 | `looting-bag:store-everything`, varbit 6068 `lootingbag_useallitems` | The bag's Settings menu |
| Looting bag - Ignore supplies | 353 | `looting-bag:skip-supplies`, varbit 15310 `lootingbag_ignore_food` | The bag's Settings menu |
| Automatically smash empty vials | 380 | `alfred-grimhands-barcrawl:auto-smash`, varbit 5668 `auto_smash_vials` | The barbarian guard after the Barcrawl. Until it is done the row says the cache's locked text: "You must have completed the Alfred Grimhand's Barcrawl miniquest to access this setting." |
| Automatically smash empty plant pots | 381 | farm state `barbarian.autoSmash`, varbit 9614 `brut_smash_pots_automatically` (now also sent at login) | Otto's "I'd like to be calmer and not smash my pots." and "I'd like to smash my pots when planting trees again.". Until his Farming training is done the row says "You must complete the Farming portion of Barbarian Training to access this setting." |
| Show warning on Wilderness teleport levers | 253 | `levers:skip-wilderness-warning`, varbit 13985 `wilderness_lever_blockwarning_standard` | The warning's "don't ask again" |
| Show warning on exiting Ferox Enclave | 255 | `ferox:barrier-dont-ask`, varbit 10532 `wildy_hub_warning` | The barrier's "Yes, and don't ask again." |
| Charter Ships confirmation | 294 | `charter-ships:skip-confirmation`, varbit 75 `settings_warning_confirmation_charter_ships` | The fare question's "don't ask again" |
| Forgotten drink crate warning | 455 | `charting:drink-no-warning`, varbit 19609 `sailing_charting_drink_crate_warning` | The warning's "Yes, and don't ask again." |
| Farming protection payment confirmation | 295 | varbit 98 `settings_warning_confirmation_farming_protection`, an ordinary `settings.json` row | The gardener's "Yes and don't ask again." turns the row on through `settings:set`. A save's old per-player `gardenerNoAsk` farm flag moves onto the row once at login and is removed. |

Ours: a row click that changes the setting sends no chat message (only the locked rows and the Ironman refusal say something); the feature's own switch keeps its messages.

- **Not done**: nothing known.

## Camera shake rows

Every camera shake the server sends goes through `CameraShake.send(sender, effect, ...)`
(`plugins/interface/CameraShake.plugin.js`), which names the effect and sends it only when the
player's settings allow it. Each var is an `option_camera_effect_*_disabled` flag (1 = off), saved
and resent at login like any `settings.json` toggle; all start at 0 (on). A shake with no amplitude
(one that stops a shake) is always sent.

| Setting | Id | Varbit | Effect | Shakes today |
| --- | --- | --- | --- | --- |
| Toggle all combat camera shake effects | 425 | 16106 `option_camera_effect_combat_disabled` | `combat`, and every combat sub-row | Hueycoatl, Phantom Muspah, Zebak, Nylocas, Obor, the Fractured Archive batteries, Meat and Greet's minotaur, Yama's cavern, Sol Heredit's landing, Metzli's enrage, Desert Treasure II's guardian rocks and Kasonde's slam |
| Doom of Mokhaiotl | 445 | 17776 `option_camera_effect_dom_disabled` | `doom` | the burrow |
| Lizardman Shamans | 427 | 16107 `option_camera_effect_shamans_disabled` | `shamans` | the Chambers of Xeric shamans' jump |
| Great Olm | 428 | 16108 `option_camera_effect_olm_disabled` | `olm` | the falling crystals |
| Ape Atoll tunnel rock fall | 429 | 16109 `option_camera_effect_monkey_madness_disabled` | `apeAtollRockfall` | none yet |
| Toggle all atmospheric camera shake effects | 426 | 16110 `option_camera_effect_atmospherics_disabled` | `atmospheric`, and every atmospheric sub-row | Guardians of the Rift's surge, quest scenes |
| Baba Yaga's house | 281 | 14197 `option_camera_effect_baba_yaga_disabled` | `babaYaga` | none yet |
| Fishing Trawler | 282 | 4814 `trawler_camera_static` | `trawler` | none yet |
| Barrows chest | 283 | 14198 `option_camera_effect_barrows_disabled` | `barrows` | the looted tunnels |

- **Groups.** A sub-row's struct param 1080 names its group (3335 combat, 5198 atmospheric).
  Script 7825 counts a sub-row as off while its master is off, and the settings scripts lock it;
  the sub-row keeps its own value for when the master comes back on. Ours: a click on a locked
  sub-row changes nothing on the server either.
- **Fishing Trawler.** Script 1134 (the trawler's own camera button) also sets 4814, in the client
  alone, and says "You have disabled all atmospheric camera effects in your settings. Turn them on
  to enable this button." while the atmospheric master is off.
- **Not done**: the Ape Atoll rock falls, Baba Yaga's house and the Fishing Trawler send no camera
  shake yet; their rows only save (see "Camera shake and visual effect content" below).

## Level-ups

All on the tick the level is gained:

1. **Message:** `Congratulations, you've just advanced your <Skill> level. You are now level <n>.` At 99 it is `Congratulations, you've reached the highest possible <Skill> level of 99.` instead.
2. **Graphic:** `levelup_anim` (199), or `levelup_99_anim` (1388) at 99, at height 124.
3. **Sounds:** area sounds 2396, then 2384 with a 25-cycle delay, at the player, range 1.
4. **Total level:** on passing a multiple of 25, `Congratulations, you've reached a total level of <n>.`
5. **Pop-up**, unless set to Disabled: script 2379 (`toplevel_chatbox_resetbackground`), then `levelup_display` (233) in the chatbox modal with `<col=000080>Congratulations, you just advanced a <Skill> level.`, `Your <Skill> level is now <n>.`, `Click here to continue`, and only that skill's icon shown.

With pop-ups disabled, players kept skilling and fighting straight through their level-ups (one recording has 539 in a row). With pop-ups enabled, SkillLevelUp emits `level-up:popup-opened` with `{ player, skill, pause }`. Skilling plugins that handle the event can pause their current session. Continuing the last queued skill/combat notification resumes a paused session with its remaining resources and work. Moving, starting another action, closing/replacing the pop-up, dying or logging out cancels it. Resume-on-Continue follows issue #1071's requested behavior.

Blocking level-up pop-ups end active batches for Crafting, log splitting, orb charging and the shipwrights' workbench. After pressing Continue, restart the action to use the remaining materials.

Experience paid in the middle of a conversation lands at once, but its level-up (message, jingle, graphic and pop-up) waits until the conversation has closed and comes the tick after (the user's Mahogany Homes captures, rev 241/242: 20261111T012755 t897 experience, t902 last line, t903 level-up; 20261029T203602 t7336-7346), so it no longer cuts a reward conversation short. That wait, and the tick before a combat level is announced, have task keys of their own: something that cancels the player's tasks meanwhile (Misthalin Mystery's rowboat) does not lose the level-up.

World owners can set `"SkillLevelUp:interruptActions": false` in world.json's `pluginConfig` (or world.local.json) to keep actions running on level-up. This skips the blocking skill/combat pop-ups while retaining chat messages, total-level announcements, graphics and sounds. The default is `true`, which follows the player's existing pop-up preference. Restart the server after changing the world configuration.

**Combat level.** A tick after the skill's level-up: `Congratulations, you've just advanced your Combat level. You are now level <n>.` with the same graphic and sounds. With pop-ups on, its pop-up comes when the skill's is continued: `<col=000080>Congratulations, you just advanced a combat level.` (or `<n> combat levels.`), `Your combat level is now <n>.`, with the combat icon (233:55 in rev 241).

- **"Show level & unlocks"**: continuing opens a box per level with what it unlocked, straight after that skill's pop-up and before a queued skill's or a combat level's (rsprox 223/00014: Attack's box, then the combat pop-up). As live sends it: a `mesbox` chat line with the box text, the pop-up's skill icon hidden, `toplevel_chatbox_resetbackground` (2379), then `objectbox` (193, one picture: `ItemStatementDialogue`) or `objectbox_double` (11, two: `DoubleItemStatementDialogue`) at zoom 400. The text is server-side and comes from the Wiki's level-up transcripts (`plugins/interface/data/level-up-messages.json`), generated by `server/scripts/dump-level-up-messages.cjs` (`--check` fails if the committed file is stale). The pictures are obj gamevals in `plugins/interface/data/level-up-pictures.json`; Sailing has all 80 levels there (71 from rsprox captures, the rest the skill guide icon of each picture the transcript shows). Other skills' levels use the generated `items` ids instead: a level with a single unlock whose transcript picture names a cache item (resolved by exact cache item name); pictures that are not items, or whose wiki name the cache renamed, keep the plain message box (229).
- **Level-up chatbox list**: with "Show level & unlocks" on (and pop-ups shown), the unlock text goes to the chat only as the box's `mesbox` line, as live (no capture has a plain "You can now..." game message on a level-up). A level-up given up before its box opens (walking, using an item, logging out, dying) sends the lines as chat messages instead, for the open pop-up's skill and any queued ones (ours), so they are never lost. Otherwise the same lines go to the chatbox on the level-up tick, but only with "Level-up chatbox list" on (varbit 20158); see "Skilling and level-up notices".
- **Jingles.** Each skill plays its `advance <skill>` jingle (cache gamevals index 24 kind 18); the `...2` one plays on levels that unlock something unless the guide list is disabled (varbit 20159). Hitpoints/Strength switch at 50, Construction every 10th, Hunter on odd levels (the Wiki's Even/Odd order is the only evidence), Sailing at 99, combat 299 with the combat message.
- **Not done**:
  - Level-up guide list (494): no chat invitation to open the skill guide after a level-up, and nothing lists unlocks in the guide. No capture has the invitation's text.
  - "Show level & unlocks": the box text's `<col=000080>` highlights (the dumper strips the Wiki's `{{Colour}}` spans), and the box's `mesbox` lines for a lamp's several levels go out together when the first box opens.

## Chat colours

The chat colour rows (type 9) open the colour picker as the quest-list rows do (overlay 288 in the settings popup layer 134:9, script 4185). Each saves the chosen colour + 1 in the varp the cache's colour reader (script 4181) reads for its row; 0 selects the struct default (param 1230). The chatbox scripts draw each chat type in its varp's colour. Those varps are sent again once the game frame is open: a reconnect clears varps that arrived before the handshake, and the chatbox would otherwise rebuild in the defaults.

| Chat type | Opaque | Transparent |
| --- | --- | --- |
| Public | 87 → varp 2992 | 88 → 3000 |
| Private | 89 → 2993 | 90 → 3001 |
| Auto chat | 92 → 2994 | 93 → 3002 |
| Broadcast | 94 → 2995 | 95 → 3003 |
| Friends chat | 97 → 2996 | 98 → 3004 |
| Clan chat | 99 → 2997 | 100 → 3005 |
| Incoming trade request | 101 → 2998 | 102 → 3006 |
| Incoming challenge request | 103 → 2999 | 104 → 3007 |
| Guest clan chat | 105 → 3060 | 106 → 3061 |
| Ironman Group chat | 193 → 3191 | 194 → 3194 |
| Clan broadcasts | 196 → 3192 | 197 → 3195 |
| Ironman Group broadcasts | 198 → 3193 | 199 → 3196 |
| 'Did you know?' | 434 → 4697 | 435 → 4698 |

Split private chat: Private 91 → varp 3008, Broadcast 96 → 3009. The reset rows clear their group's varps: 107 opaque, 108 transparent, 109 split. `server/tests/settings-chat-colours.test.cjs` checks every row against script 4181 and its struct.

- **Not done**: the Ground Items Overlay's six colours (322-327). Our client doesn't draw that overlay (rows 321 and 333-339 below).

## Highlight colours and clear buttons

The colour rows of Activities work as the chat colours do: the picker on the struct's default, colour + 1 in the varp script 4181 reads, saved and sent again at login. The hovered, current and destination tile and the NPC colours need their highlight switched on to show, as those rows' texts say.

| Row | Id | Varp | Default | What draws it |
| --- | --- | --- | --- | --- |
| Tile highlight colour | 113 | 3108 | `00ff00` | tiles marked with "Mark tile" (script 4763) |
| Highlight hovered tile - Colour | 174 | 3155 | `beba6e` | script 5202 gives it its colour |
| Highlight current tile - Colour | 177 | 3156 | `9a9733` | script 5208 gives it its colour |
| Highlight destination tile - Colour | 180 | 3157 | `a9a753` | script 5214 gives it its colour |
| NPC highlight - Highlighting colour | 262 | 3540 | `05f8f8` | the outline and tile of tagged NPCs (script 6687) |
| NPC highlight - Text colour | 263 | 3541 | `05f8f8` | the name above a tagged NPC (`npcHighlightDraw.ts`) |
| NPC names text colour | 266 | 3542 | `05f8f8` | every NPC's name (`npcHighlightDraw.ts`) |
| Farming compost overlay text colour | 504 | 5745 | `ffffff` | script 9899; not drawn yet |

- The cache's row listener applies the tile colours when the varp arrives. For 262 it only redraws the row, so the server also runs script 6684, which gives the highlight its style again.
- **Clear your highlighted tiles** (117) runs script 4764 and **Clear your highlighted NPCs** (267) script 6686. They empty the highlight slot of the player's own marks, tags by kind included. The client keeps the marks, and no script of the cache runs these two.
- Which tile is the hovered, current or destination one: [Hovered, current and destination tile](#hovered-current-and-destination-tile).
- **Not done**, in the client: the compost overlay needs `entityoverlay_create_loc`, which the client doesn't have. Its colour is saved for when it is drawn.
- Ours: when 6684, 4764 and 6686 are sent. No recording on rsprox.net or rsprox.com has these rows clicked.
- Tests: `server/tests/settings-highlight-colours.test.cjs` (the rows, clicked) and `client/tests/highlight-colour-settings.test.ts` (the cache's scripts).

## Quest list preferences (cache 241)

Settings at `399:11` opens native All Settings (`134`) on Interfaces (category6,
struct3621 / enum4025). Quest List occupies rows38–55. Button scripts5996 →3944
→3945 only play a sound; the server owns opening the modal. Authored mappings in
Settings.plugin.js are independent of generated JSON. Cache structs3107/3108/3110/
3599/3744/3751–3755/4286/2735 and reader6716 establish setting ids214–223,239,240
and varbits13772–13781,13889–13890. Enums4244/4245/4246 define twelve sorting
modes, three requirement choices and Small/Large.

Quest DB table0 supplies metadata through named gameval columns. Regression tests
verify every registered quest has a cache record. Requirements use registered quest
completion, cache stat pairs, quest points and combat level. Recommended stats and
combat are a separate filter. Quest stages and level-ups refresh active filters.
Classic separates Free Quests, Members' Quests and Miniquests. All twelve sorting
modes rebuild the same server slot mapping; tied names use quest keys. Hidden
headers reserve no slots. Old flags are cleared and clicks use the last sent snapshot.

The renderer reads text/shadow settings and colour varps, recomputes row heights,
scroll extents and dragger bounds, and preserves the native scrollbar. CS2 2633 uses
fonts494/495 for small/large. Reader4181 maps settings224/225/226/227 to varps
3410/3409/3411/3412, stored as RGB+1; zero selects the struct default. The server
mounts colour picker 288 as an overlay in the settings popup layer (134:9), sets
varbit 12284 while it is open, enables op1 on its palette (288:11) and custom buttons
(288:8), and calls 4185 with that layer. Scripts4208 →4209 →614
return RGB via resume_countdialog;2147483647 cancels and -1 selects default.
Amount replies allow zero/negative only when the prompt opts in; plugin validation
accepts -1..0xffffff. Setting228 resets all four colours. Preferences persist through
the existing settings:values framework and restore on login/remount.

Verification: settings/quest suites412passed, existing quest-list/runtime smokes,
client rendering/scrollbar tests, server build, client typecheck/production build.
Native acceptance: at the isolated worktree URL open Quests →Settings, scroll
Interfaces to Quest List, change sorting/filter, close and open row journals. Choose
Large, disable shadows, choose a colour (including black), reset and relog. Use the
worktree ports; leave the main play world running.

- **Not done**: nothing known.

## Notification and warning rows

These rows show, save and resend the player's choice (`data/settings.json`; cache check in `tests/builtin-warning-settings.test.cjs`). **Most do not change anything in game yet.** In the osrs-dumps client scripts, the drop warning (5411/5412), loot notification (5399/5400/5402), Grand Exchange price warning (14700/14701) and Alchemy value (6091) varbits are read only by the settings scripts themselves; on live the server shows those warnings, and tsps does not read the varbits yet. The other rows below were not traced to a reader either.

- **Toggles** (flip 0/1): loot drop notifications (38, 40), spam-filter boss kill counts (41), drop item warning (42), Combat Achievement popup and failure notifications (159, 161, 162), logout notifier (185), bird nest (189), cannon low/out of ammo (248, 250), High Risk lever / Ferox / canoe warnings (254, 308, 309) and the canoe warning (256), Grand Exchange buy/sell price warnings (297, 298), Poison Karambwan (370), Plank Make confirmations (420-423, see "Confirmations and messages"), farming patch digging (446), birdhouse seeds (448), Sailing charting popups, cargo and boat teleport warnings (456, 463, 467, 469, 471; 471 is under "Confirmations and messages") and the Leagues stepping-stones teleport (500).
- **Defaults** are what the 703 default-state logins in the rsprox captures (rev 235+, drop-warning value 150000) have: 1 for 38, 40, 42, 161, 297, 420, 423; 0 for the rest. The Plank Make rows (420-423) are ticked while 0 (struct param 1084), so 420 and 423 start unticked. Thresholds: drop warning 150000 (43), loot notification 10000 (39), Alchemy warning 20000 (66).
- **Alchemy threshold** (66) asks "Set value threshold for alchemy warnings:" (rsprox 338, 3275); `AlchemyWarningThreshold.plugin.js` saves the answer through `settings:set`.
- **Value warnings** (`ValueWarnings.plugin.js`, shared pieces in `ValueWarning.js`). An item's worth is the Grand Exchange guide price of the unnoted item times the quantity; an untradeable item is worth nothing. A warning shows when the worth is at least the threshold.
  - Drop item warning (42, 43): before the item lands on the floor, the captured item box "The item you are trying to put down is considered valuable. Are you absolutely sure you want to do that?", then "<name>: Really put it down?" with "Put it down." / "No, don't put it down." (rsprox 1514). Core emits `item:drop-warning` with the warnings already `answered`, so it and the boat warning (465) ask in turn.
  - Drop item warnings on boats (465, `skills/sailing/DropWarning.Sailing.js`): any item dropped on a boat's deck asks first, the captured message box "Are you sure you want to put that down? If you leave the boat, you may not be able to retrieve it." (also a mesbox chat line), then "Select an option": "Put it down.", "Put it down, and don't ask again." (sets varbit 18143 `settings_sailing_dropitem_warning` to 1, saved as the row), "Put it down, and don't ask again this session." (varbit 19114 `sailing_dropitem_warning_temp`, until logout) and "Don't drop it." (rsprox 901, 3792). The row is ticked while 18143 is 0 (struct param 1084), the default; captured logins that send 1 are players who turned it off.
  - Port task cargo deposit warning (463, `skills/sailing/porttasks/Ledger.PortTasks.js`): Deposit-cargo with a crate at the port it was picked up from asks first, the captured message box (also a mesbox chat line) "Are you sure you wish to deposit the crate of kegs here? If you obtained this cargo from a different port, you will have to return to that port to re-acquire it.", then "Deposit the cargo?": "Yes.", "Yes, and don't ask again." (sets varbit 18137 `port_task_loading_bay_warning_dismissed` to 1, saved as the row) and "No.". Yes sets the crate down (pick-up animation and sound, item box "You deposit the crate of kegs."); it can be taken again (rsprox 2656, 3461, 3467, 672). With the row off it deposits straight away.
  - Port task cargo in hold warning (467, `skills/sailing/porttasks/HoldWarning.PortTasks.js`): Disembark at a port while your boat's cargo hold has a crate for one of your courier tasks still owed there asks "Some cargo for this port is still in the cargo hold.": "Disembark anyway.", "Disembark anyway, and don't ask again." (sets varbit 18144 `settings_cargo_in_hold_warning`), "Disembark anyway, and don't ask again this session." (varbit 19120 `settings_cargo_in_hold_warning_temp`, until logout) and "Remain on the boat." (rsprox 3467, three times at Musa Point and Hosidius). Ours: which answers set which varbit, by their names; no capture picks one.
  - Alchemy (65, 66): "That item is considered valuable. Really cast High Level Alchemy on it?" (rsprox 338), with the untradeable confirm's options. Untradeable items warn while 65 is on (varbit 6092 `alchemy_warning_untradeables`, 1 in 2,664 of 3,978 captured logins). Core emits `magic:alchemy-warning`.
  - Loot drop notifications (38-40): each stack an NPC drops for the player, from `npc-drops:roll`: `<col=ef1020>Valuable drop: 3 x Spider cave teleport (108,567 coins)</col>` and `<col=ef1020>Untradeable drop: Brimstone key</col>` (rsprox 788, 806 and others). Clicking 40 while 38 is off gives the row's own cache line instead.
  - Grand Exchange (297, 298): a buy offer more than 10 times the guide price, or a sell offer under 10% of it (the rows' cache text), asks before it is placed. The varbits are `option_ge_price_buy/sell_warning_disabled` (14700/14701): 1 turns the warning off (the rows' structs have param 1084, ticked while the varbit is 0), so the captured default leaves the buy warning off and the sell warning on.
  - Birdhouse seeds (448, 449): seeds worth at least the value (varp 4850 `settings_birdhouse_seed_warning_value`, 1000 in 1,263 captured logins) ask before they go in.
  - Cannon (248-250): a popup when the cannon is down to the amount (varbit 14176) or empty; the red "Your cannon is out of ammo." chat line is always sent.
  - Ours, with no capture: the number prompts for 39, 43, 249 and 449 (worded after the Alchemy one), the Grand Exchange, birdhouse and cannon wording, and that a threshold of 0 never warns.
- **Not done**:
  - The respawn timer dropdowns (187, 188).
  - Rows already handled elsewhere: levers 253, Ferox 255 and drink crate 455 are under "Rows owned by other plugins".
  - The Leagues stepping-stones teleport warning (500, varbit 20362 `league_teleport_dragons_stepping_stones_warning`) is saved, and the settings reader (script 6716) reads it, but nothing asks before a teleport: the Map of Alacrity teleports to its destination, "Catacombs: Dragons stepping stones", without it: there is no capture or Wiki line for the warning's wording. The Leagues category's own rows, Display Relics (127) and Display Combat Masteries (418), are done (see "Rows the client scripts already apply").

## Wilderness teleport warnings

`server/plugins/combat/SpellTeleports.plugin.js` warns before a Wilderness teleport spell is cast or a Wilderness tablet is broken, while the spell's or tablet's row is on (cache check and every case in `tests/wilderness-teleport-warnings.test.cjs`).

| Setting | Id | Variable | Warns while |
| --- | --- | --- | --- |
| Show warning when casting: Teleport to Target, Dareeyak, Carrallanger, Annakarl, Ghorrock Teleport | 60-64 | varbits 236 `bounty_teleport_warning`, 6284-6287 `*_teleport_warning` | 1 (default, sent at login) |
| Show warning when using tablet: Ice Plateau, Cemetery, Wilderness Crabs, Dareeyak, Carrallanger, Annakarl, Ghorrock | 67-73 | varbits 2323, 2322, 3932, 3930, 2325, 2324, 3931 `teletab_*_warning` | 0 (default; the row's struct reads it inverted, param 1084) |
| Enable / Disable Wilderness teleport warnings (buttons) | 77 / 76 | sets 60-64 | |
| Enable / Disable tablet warnings (buttons) | 75 / 74 | sets 67-73 | |

- **Defaults.** Live sends 1 for the four Ancient spells' varbits at login in 3,238 rsprox recordings (and `bounty_teleport_warning` in 2,966), and never sets the tablets' varbits there, while the tablets do ask: both are on by default. 158 recordings on rsprox.com log in with Ghorrock's tablet at 1, turned off.
- **One value.** The rows are in `data/settings.json`, so they are saved in `settings:values`. The spellbook's op10 ("Disable warning" / "Enable warning") sets the same row through `settings:set`. The `spell-teleports:wilderness-warnings` attribute that op10 used to save (off by default, and read by nothing) is cleared at login.
- **Spells** (rsprox 3330, an event world, Annakarl Teleport): "Are you sure you wish to teleport to the Wilderness?", "Yes, teleport me now." / "No, I want to stay here."; Yes casts on that tick. The spell's level, rune and Wilderness checks run before the warning, and again on Yes, when the runes are taken. Ours: the same line for the other spells, Teleport to Target included (it asks after its own Bounty Hunter checks).
- **Tablets** (rsprox 3931 Annakarl and Ghorrock, 1463 Dareeyak): "Teleport into the DEEP wilderness?" or "Teleport into the wilderness?", "Yes" / "No"; Yes breaks the tablet then, which is used up as it is absorbed. Ours: the deep line for Ice Plateau, Cemetery and Wilderness crabs (past level 30), the other for Carrallanger.
- **Buttons.** No capture; each sets every row of its group on or off, with no message.
- **Configure**, on the tablet itself, turns its row off or on (Wiki, Annakarl teleport (tablet): it "can remove and reactivate the warning at will"). Not captured: that it changes at once, and the line that says so, are ours.

## Confirmations and messages

Each row is a toggle in `data/settings.json`, read when its dialogue or message would show. Tests: `tests/settings-confirmations.test.cjs` (which also checks each row's varbit against the cache's toggle reader, script 6716) and `tests/settings-trade-delay.test.cjs`.

| Setting | Id | Varbit (live default) | While on |
| --- | --- | --- | --- |
| Clue scroll warnings, Beginner to Master | 374–379 | 10693, 10694, 10695, 10723, 10724, 10725 `option_trail_reminder_*`, ticked while 0 (struct param 1084), so on by default | A clue an NPC drops for a player already holding that tier says "You have a sneaking suspicion that you would have received a medium clue scroll." ("scroll box" once boxes are unlocked; "an" before easy and elite; rsprox 224/1445, 231/391 and 236/3932, normal worlds; 235/944, a normal world). Unticked, it is left out in silence. The Wiki (Treasure Trails) says a clue past the cap then still drops and can't be picked up; no recording of an unticked row was found, so that isn't built |
| STASH units take equipped items | 451 | 17938 `option_hidey_holes_equipped` (off) | Filling a STASH takes each outfit item from the inventory first, then from what the player wears |
| Plank Make confirmation: basic, oak, teak, mahogany | 420–423 | 624, 2319, 2320, 3939 `dream_plankspell_*` (1, 0, 0, 1), ticked while 0 (struct param 1084), so oak and teak ask by default | Plank Make on that log asks "Spend 175 coins to make oak planks?" (one plank's price), "Yes." / "Yes, and don't show this again." (unticks the row) / "Cancel.", before it takes coins, runes or the log (rsprox 3461 tick 4302, rev 235, world 367, a normal world, on camphor logs; the other logs' titles follow its form). Camphor, ironwood and rosewood logs ask too and have no row: the second answer sets 18307, 18308 or 18309, saved with the rows. A cast the player lacks the level, Defence, runes or coins for is refused without asking (ours) |
| Show confirmation when paying for items from gravestone | 192 | 13113 `gravestone_disable_warning`, ticked while 0 (struct param 1084), so on by default | The [item retrieval services](gravestones.md#item-retrieval-services) ask before taking coins, and their "don't ask me again" unticks the row (rsprox 234/03279 t7919, 227/910463 t4123). A grave doesn't ask: Loot and its pay button pay at once, as recorded with the row on (rsprox 241/911393 t1037) |
| Accept trade delay | 205 | 13130 `trade_delay_disabled`, ticked while 0 (struct param 1084), 1 and so off for an older account, on for [a new account](#a-new-accounts-settings) | Accept on the first trade screen shows the native grey Check offer countdown for six game ticks (3.6 seconds at normal speed) after either player changes an offer. Each player's own setting decides their wait. None of the 22 recorded trades with the varbit at 1 has the countdown (e.g. rsprox 231/3055, 227/548). The recordings that do have it (e.g. 240/911370 t6589-6595) don't hold the varbit, so that 0 turns it on comes from the cache's ticked row |
| Show warning when teleporting from your boat at sea | 471 | 16620 `sailing_warning_teleportoffboat`, ticked while 0 (struct param 1084), so on by default | Any teleport the player chooses aboard their own boat (which would leave it lost at sea) shows live's message box "Leaving your boat while out at sea will result in it being lost. If this happens, retrieving it will incur a gold fee and any fish, salvage, crates or bounty parts on board will be lost." (also a mesbox chat line, cut short as live sends it), then asks "Accept that your boat will be lost at sea?", "Yes, teleport away from it." / "Yes, teleport away and don't ask this again." (unticks the row) / "No, stay on the boat." (34 prompts in 26 recordings, rev 235-238, e.g. rsprox 235/982 and 238/1227; 14 older ones have only the first and last option), after any warning of its own (the Wilderness ones): spells, tablets and scrolls, jewellery, charged and quest items, capes, league relic items and the escape crystal's Teleport. Nothing is used up on a no; a yes checks the teleport rules and the spent item again. Spells ask through `spell:teleport-confirm`, the rest through `TeleportHandler.confirm` (`skills/sailing/TeleportWarning.Sailing.js`, `tests/boat-teleport-warning-items.test.cjs`). A guest on another player's boat isn't asked |

- **Row 192's default** is 0. None of the 383 main-game logins with a total level under 400 in the rsprox captures sends 13113; League logins send it as 1. It was read the wrong way round here before (asking while 1, sent as 1 by default), so a value saved then is dropped once at login (`settings:gravestone-confirm-asks-at-0`) and the player is asked until they untick the row again.
- **Clue and Plank Make rows** were read the wrong way round here before: they acted while unticked. On live the clue line comes with all six varbits at 0 (rsprox 3932 tick 2438, 944 tick 703, 1542 tick 538, normal worlds), and no recording sends any of them as 1. The recorded Plank Make question came with its varbit at 0, and the seven casts after the varbit went to 1 asked nothing (rsprox 3461, rev 235, world 367, a normal world). A choice saved then stays: the row shows it as before, and now does what it shows.
- **Default** for 205: all 918 default-state logins (rev 235+) in the rsprox captures send its varbit as 1. A player who ticked the row has 0 saved, so saved choices keep their meaning.
- **A reduced offer** (`Trading.ts`; any setting). When something is taken out of an offer, "Trade modified" stands over that offer until the trade ends, on the second screen too, and a red mark flashes on the slot for 15 seconds, for both players: varbits 4374 `trade_this_player_removed` and 4375 `trade_other_player_removed`, and `trade_slot_changed` (765) with 1 for the other's offer or 0 for the player's own, and the slot (rsprox 231/3055 t682-707; Wiki, Trading). Putting the item back clears nothing. A lowered stack is marked the same way (ours: none is recorded). Tests: `tests/settings-trade-delay.test.cjs`.
- Row 278 ("Display a warning on login if there are items stored in an item retrieval service") is shown by the toggle reader as 1 − varbit 14194 `option_item_retrieval_warning_disabled`, so it flips 14194, not 192's 13113. The gravestone login warning reads 14194 too, so it shows by default.
- **Ours** (no capture or Wiki text): the Plank Make question and options, that the boat teleport warning's "don't ask this again" unticks row 471 (no recording picks it), and that a click on Accept during the trade delay does nothing and says nothing.
- **Not done**:
  - The boat teleport warning for the server's own teleports (`::teleports`, `::home` and its teleport buttons). The row's description names teleport spells; the warning covers every teleport the player chooses, as each leaves the boat the same way.
  - Ironman cargo hold warning (469, varbit 10385 `settings_ironman_cargo_warning`, session varbit 19612): no capture or Wiki text. 10385 is read by no cache script, and is not the cargo hold panel's own dismissable warning (19123, scripts 8888-8890).

## Rows that switch existing behaviour

Each of these rows is a plain toggle (`data/settings.json`). The plugin that owns the behaviour reads the varbit when it acts, so a change applies from the next time. A row whose cache struct has param 1084 is ticked while its varbit is 0. An account starts with every one at 0, as live sends none of them at login (161 aside, which is on), but for the rows of [a new account](#a-new-accounts-settings). Tests: `tests/settings-gates.test.cjs`, plus the area suites named below.

| Setting | Id | Varbit | With the varbit at 1 |
| --- | --- | --- | --- |
| Warning on digging up a farming patch | 446 | 17797 `settings_farming_dig_disable_warning` | Dig-up clears the patch without "Are you sure you want to dig up this patch?" |
| Show warning on taking a canoe to the Wilderness | 256 | 13988 `wildy_canoe_warning` | The waka goes into the Wilderness without the one-way-trip question |
| Bank Deposit Box item quantity check | 424 | 15958 `bank_depositbox_oplocu_askquantity` | An item used on a deposit box deposits all of it, without "How many would you like to deposit?" (a full bank keeps them, as Bank.deposit does) |
| Disable Phantom Muspah messages | 302 | 14711 `settings_muspah_messages` | No darkness, prayer shield or corruption lines in the fight (`Common.PhantomMuspah.fightMessage`) |
| Iron loot restriction messages | 183 | 13040 `iron_noloot_message_disabled` | No "you might not receive kill-credit" or shared-kill loot line for an Ironman |
| Filter out boss kill-count with spam-filter | 41 | 4930 `boss_killcount_filtered` | Boss kill-count lines go to the spam channel, which the chatbox's Game filter hides (ours: no capture shows the setting on). Every boss sends them through `interface/BossKillCount.plugin.js`; a test fails on one sent any other way |
| Combat Achievement Tasks - Failure | 161 | 12454 `ca_failure_notifications_enabled` | (on by default) "You have failed <task>: <reason>" for tasks not yet done; at 0, no failure lines. Content reports failures with `combat-achievements:failed` { player, task, reason } |
| Combat Achievement Tasks - Repeat failure | 162 | 12457 `ca_refailure_notifications_enabled` | Failure lines for tasks already done too, while 161 is on |
| Charting popups | 456 | 18142 `settings_sailing_charting_popup` | Charting is told in chat only, with no "Charting Complete!" popup |
| Make-X barbarian potions | 373 | 5983 `settings_barbarian_potion_makex` | A barbarian mix offers the Make-X menu; at 0 (default) it is made one at a time |
| Deep Wilderness lever default option | 296 | 14674 `wilderness_lever_first_op` | Landing in the Deserted Keep with the easy Wilderness Diary sets `wildoutlever_vis` to 2: Edgeville first (rsprox 4155) |
| Current duck hint arrow | 458 | 18133 `sailing_current_duck_hintarrow_disabled` | No hint arrow (or `current_hint_arrow`) over a released current duck |
| Barracuda trials hint arrow | 459 | 18134 `sailing_barracuda_trials_hintarrow_disabled` | No hint arrow over the trial's rum or toad boat. The intro tour's arrows stay |
| Combat task interface remembers last interface opened | 452 | 17939 `settings_ca_open_last_interface_disabled` | The account summary's row opens the overview instead of the screen used last |
| Enable new-style skill guide interface | 360 | 15321 `option_skill_guide` | (on by default, as live sends it at login) View guide opens the new guide (860); at 0, the old one (214). See [skill-guide.md](skill-guide.md) |

**Reset volume sliders to default** (468, a button row): the master, music, sound effect and area sound volumes (varps 3796, 168, 169, 872) go back to 100, as if each slider had been dragged there, and are sent.

**Mute buttons** (116:96/110/124/138): muting saves the level into its bits of `options_save_sounds` (3109; master: 3797) and sends the whole varp. 3109 also holds an All Settings row, "Make-X for darts and bolts" (316, varbit 10971, bit 31), which the server sets as a varbit. So a mute takes that row's bits from the varp as sent, and the level bits from the player's audio settings (saved with the account; no client transmits 3109). At login the audio copy of 3109 goes out first (`Player.onLogin`) and `restoreSettings` then sets the row again, so a stale bit 31 in that copy never reaches the client. Before this, a mute rewrote bit 31 from the audio copy, turning Make-X off (issue 6797). Tests: `settings-keybinds.test.cjs`.

- **Not done**:
  - **Combat Achievement Tasks - Repeat completion** (160): needs task checks to run for done tasks, and no capture or Wiki text gives the line.

## Row locks and hit sounds

**Locked rows.** A setting struct with param 1115 can be locked, and param 1116 is its locked text; the cache's settings scripts grey the row out while script 2520 says so. `Settings.refuseLockedSetting(player, settingId)` is the server's check: a click on a locked row, or a dropdown option chosen for one, sends the row's text, sends back the var the row keeps (the client may have flipped it itself) and changes nothing. Its `ROW_UNLOCKS` table says when each row unlocks; any other path that changes a row from the client should ask it first. Rows 380 and 381 keep their own checks in their plugins (see "Rows owned by other plugins").

| Setting | Id | Unlocked by | Asked through |
| --- | --- | --- | --- |
| Deep Wilderness lever default option | 296 | Any tier of the Wilderness Diary | `diary:is-complete`. The diaries also send varbit 4470 `wilderness_diary_any_complete` (a bit per tier done, easy first; live logins send 1, 3, 7 and 15), which script 2520 reads for this row |
| PK Skull Prevention | 206 | Any world but permanent Deadman | `skull-prevention:waived` (script 2520: a Deadman world). The side panel's button asks too |
| Disable Phantom Muspah messages | 302 | Secrets of the North | `quest:is-complete`. Ours: script 2520 has no case for this row, so the client never greys it out; the row's locked text names the quest |
| Make-X barbarian potions | 373 | Barbarian Training's Herblore section | `herblore:unlocked` "barbarian_herblore" (script 2520: varbit 3761 `brut_herb_potion` at 3) |

**Hit sounds** (382, a dropdown: Type A / Type B, varbit 10731 `settings_hit_sounds`). `combat/PlayerHitSounds.plugin.js` owns the row through `settings:option-chosen` and saves the choice (`hit-sounds:type`). Type A is the body0 hurt voices (518-521), Type B the body1 ones (509, 510); most captures are body type A characters on Type A. Ours: until the player chooses, the voice follows the body type as before, and a body type B player's login sends Type B so the row shows it. Tests: `tests/player-hit-sounds.test.cjs`, `tests/settings-row-locks.test.cjs`.

**Pronouns.** The Ironman trade refusal and the Surprise Exam's praise follow the player's pronouns (he, she, they), not the body type: "<name> is an Ironman. They stand alone." (the Wiki gives the They form).

- **Not done**: nothing known.

## Chat and social rows

Chat and social rows whose choice the game now follows.

- **Friend Login/Logout messages** (44). The client writes "<name> has logged in." and "... logged out." itself from the friends list, as the official client does (`FriendLoginUpdates.ts`). With Off (`loginlogout_setting` 2, read as script 4487 does, `loginlogout_permanent` first) it writes none.
- **Show chat effects** (34, varp 171 `option_chat`). While it is 1, every player's overhead chat is drawn plain yellow and static: no colours, patterns or wave, scroll and slide effects (`overlays3.ts`, used by both renderers).
- **Update clan 'last seen' records** (431, varbit 16118 `clan_disable_lastseen`). While it is 1, logging in leaves the member's last seen day as it was and sends no `member_extra_info` delta for it. The owner's own absence timer (for the ownership hand-over) still runs.
- **'Did you know?' tips** (433, varbit 16235 `settings_didyouknow_disabled`). `LoginTips.plugin.js` sends one tip at random, as chat type 117, straight after the login greeting (`welcome-screen:greeted`), unless the saved setting is 1; rows 434 and 435 colour it. The 40 tips in `data/login-tips.json` are live's own lines from rev 238 and 239. In the rsprox captures, live sends a tip right after "Welcome to Old School RuneScape." in 1,380 of 1,381 logins since rev 235 (for example 239/4251), none of them with the setting sent as 1. Live's navigator tip is cut short at "</col", and is kept as sent. The client parses it as the OSRS client does: a tag starts at the last "<" before its ">", and a "<" that opens no tag hides what follows it (to the next "<", or to the end), so with the chatbox colour around it the line ends at "them." (`client/widgets/components/TextRenderer.ts`, `client/tests/text-markup-escapes.test.ts`; issue 6808).
- **Not done**: nothing known.

## Skilling and level-up notices

Tests: `tests/settings-skilling-notices.test.cjs` and `tests/skill-max-level.test.cjs`.

| Setting | Id | Varbit (live default) | While on |
| --- | --- | --- | --- |
| Clue scroll warnings, Beginner to Master | 374–379 | 10693–10695, 10723–10725, ticked while 0, so on by default | A clue rolled by skilling for a player who can't take another of that tier says the "sneaking suspicion" line, as NPC drops do (see "Confirmations and messages") |
| Level-up chatbox list | 493 | 20158 `option_level_up_chatbox_list` (off) | A level-up with no unlock box writes what the level unlocked in the chat |

- **Skilling clues.** Clue nests (Woodcutting), clue geodes (Mining), clue bottles (Fishing), the Wilderness Agility dispenser's medium clue, salvage clues (Sailing) and Hunter's bird house clue nests, aerial fishing clue bottles, impling jar clues and drift net clue bottles now roll each tier first and only then check the player's clue capacity; a roll that hits at capacity emits `treasure-trails:missed-clue` `{player, tier}`, which `Capacity.ClueCapacity.js` answers with the tier's warning ("scroll box" once boxes are unlocked). A bird house warns once a tier however many of its nests roll (ours), and a drift net clue that becomes pufferfish warns too. Free worlds never warn about a members tier. Ours: the captured warnings all follow NPC drops (rsprox 224/1445, 231/391, 236/3932); no capture shows a skilling clue missed at capacity.
- **Rewarded clues.** The Mystery Box, a high gamble at Barbarian Assault, a reward casket's master clue, the kingdom of Miscellania's easy clues, the Vale Totems ent seed's clue nest and the Hot On The Trail fragment also give the tier's warning for a clue past the cap. The Mystery Box says it just before "Inside the box you find absolutely nothing! What a shame." (rsprox 235/941, tick 795). No capture shows the others. Ours: one line for a kingdom's collection, however many of its clues are past the cap; the ent seed still becomes another nest.
- **Level-up chatbox list.** In 775 level-ups at levels that unlock something, from rev 237 recordings with pop-ups disabled and the chatbox list off (for example rsprox 237/1100: Woodcutting 61, Fletching 46 and 47), live sends no unlock line, and no "master of" line at 99. So the lines that go to the chat when no box shows them now need 20158 on. The four recordings with 20158 on have no level-up that unlocks anything, so the wording with it on is ours: the Wiki transcripts' lines, as the box uses. The Wiki's Settings page: "a short list may be written in your chatbox when you level-up a skill".
- **Not done**:
  - Bird nest notification (189): on live this is a desktop (operating system) notification that the official client raises by itself; a nest drop sends only the red chat line and the ground item (rsprox 237/1108), and the web client has no desktop notifications.
  - Level-up guide list (494): see "Level-ups".

## Camera shake and visual effect content

What each content plugin sends for the camera shake rows above, and the visual effect rows still
open. Every shake goes through `CameraShake.send`, so its row and its group's master turn it off.

| Row | Content | What it sends |
| --- | --- | --- |
| Barrows chest (283) | `Barrows.plugin.js` | Slot 0, random 5 when the chest is looted, and again on each arrival in the tunnels while the run stays looted; the camera resets when the player leaves the tunnels. |
| Great Olm (428) | `cox/Olm.ChambersOfXeric.js` | Slots 0-2, random 2-5 each, with every volley of falling crystals (between sides and in the final stand); the camera resets with the last volley before the Olm rises, and as it dies. |
| Lizardman Shamans (427) | `cox/Shamans.ChambersOfXeric.js` | Slot 0, random 10, sine amplitude 5, a tick after a jump lands on the raider (the 3x3 it crushes); the camera resets 2 ticks later. |

- **Sources.** rsprox 237/04055 and 227/01885 (Barrows: the looting tick, a teleport back into a
  looted run's chest room, the reset on leaving); 234/00820 and 234/03282 (the Olm's transitions and
  final stand); 234/03276 (the Molch shamans: the jump landing on the player at tick 6309 shakes at
  6310, landings beside them do not).
- **Not done**:
  - Lizardman Shamans: in 234/03276 two of the spawns' appearances also shake (slot 0, random 4,
    sine 2) but most do not; which ones do is not settled, so spawns send none.
  - Baba Yaga's house (281): live shakes slot 1 with sine amplitude 10, frequency 25 (and sound
    1692) a tick after arriving inside the house (227/00086, 227/01754), but there is no way into
    the house here yet (her chicken house is not enterable).
  - Fishing Trawler (282): no capture has a trawler game.
  - Show snow overlays (436, varbit 16236 `option_camera_effect_snow_disabled`): script 6716 draws
    the tick as `1 - varbit`, so a fresh account (0) still shows the snow and a click stores 1.
    The row is a `settings.json` toggle and comes back at login. Live opens `snow_flakes` (167),
    `snow_verylight` (176), `snow_medium` (177) and `snow_heavy` (204) in `overlay_atmosphere` in
    snowy areas (Trollweiss, heavy to very light going down the slope, 227/00075, 227/00091,
    234/00787). Those captures do not pin each area's edges, so the server still opens none.
  - Full screen (241) is device option 17. Script 6716 reads it and script 6073 flips it on the
    click (script 1445 allows that on this desktop client, type 10). The browser enters or leaves
    fullscreen from that click, and the choice is kept on the device. Leaving fullscreen, including
    Esc, turns the option off. A reload cannot enter fullscreen until the next click.
  - Disable colourful fade effects (460): no capture shows a Guardians of the Rift fade with
    varbit 18132 set (the minigame's captures predate it), so its black fade follows Barracuda
    Trials' portals on the same overlay.

## Health and modified stats overlays

**Modified stats overlay** (`stat_boosts_hud`, 708). The login gameframe opens it at `toplevel_osrs_stretch:stat_boosts_hud` (161:5), next to the buff bar, as live does on every layout. Its own scripts draw the boosted and drained stats from the stat updates. Hold Alt and drag the visible stat icons to move the row or snap it to a corner. The client remembers the position. Alt-right-click the row to restore its gameframe position. Its four rows are `data/settings.json` rows, saved and sent back at login:

| Setting | Id | Variable |
| --- | --- | --- |
| Display modified stats overlay | 148 | varbit 12373 `stat_boosts_hud_hidden` |
| Show tooltips for modified stat overlays | 149 | varbit 12374 `stat_boosts_hud_tooltips_hidden` |
| Number of modified stats to show (dropdown) | 150 | varbit 12375 `stat_boosts_hud_num_displays` = option; a fresh account gets 5, which live sends at login in every rsprox recording |
| Display relative stat value | 151 | varbit 12376 `stat_boosts_hud_display_relative` |

Its tooltip's "Stats restoring" and "Boosts draining" countdowns run on the client from two scripts, sent at login and every 25 ticks of the stat restore cycle, as live does:

- `stat_boosts_hud_update_restore_up_timer` (4517): `(0, 100, ticks to the next restore)` from the core's restore timer (`Player.processStatRestoration`). Rapid Restore's own timer goes out as `(1, 100, 100)` when the prayer starts and at each of its restores, and `(1, 0, 0)` when it stops.
- `stat_boosts_hud_update_restore_down_timer` (4518): `(period, ticks)` for the Potions plugin's boost cycle. Like live's, its countdown runs on its own phase, not the combat skills' drain's (rsprox 239/04288); the other skills drain as it wraps to a full period ([Stat restoration](stat-restoration.md)): the first send after a stat becomes boosted reads 25 short of the period (54 of 54 recorded boost starts read `[100,75]`), each later send 25 less, wrapping to a full period. A login does not start it again: the countdown is saved and the login's first send repeats the last one (live's boosted logins send 25, 50 or 75 at login, rsprox 233/00461, 232/03154, 230/00340; over a relog 75 stayed 75, rsprox.com 196 to 197, 50 stayed 50, 197 to 203, and 25 stayed 25 twice, 703 to 704 to 705). A player with nothing boosted, or whose last boosted point drains that tick (`[100,100]` at 7725), gets a full period. Once Preserve has been on for 25 ticks, the period is 150 and 50 ticks are added to what is left (100, 75, 50 and 25 are followed by 125, 100, 75 and 50: rsprox.net 3353, 3374, 3285, 3359); as it goes off, both go back (`[150,125]` is followed by `[100,50]`, `[150,75]` by the wrap: 3359 at 5375, 3285 at 3425). A logout under Preserve comes back without the 50: `[150,100]` as `[100,50]` (3353 to 3354), `[150,50]` as `[100,0]` (3380 to 3381), and after `[150,25]` the login sends nothing until the wrap (3390 to 3391).

Both run on game ticks. Combat skills' boosts drain on the restore timer's 25-tick grid. How long before the restore differs by account: on the same tick in 72 of 94 recordings with three or more combat drains (227/01750, 234/03267), 25 ticks before it in 13 (239/04288), which is where a cycle starts here. The restore timer is saved at logout in its 25-tick segment and resumes from it, so its first send after a login can have 50 or 25 left (rsprox 239/04276, 04288, 231/02990). The boost cycle is saved in 15-second (25-tick) segments of its own, and the one a logout, a server stop or a crash interrupts starts again at login (Wiki, Temporary skill boost: 10 seconds in, then 60 seconds after logging in). Live does the same: in 38 of 39 recorded boosted logins the first drain comes 25, 50, 75 or 100 ticks after the login send (none in the last one for 1,954 ticks), and over a relog 65 ticks left became 75 (rsprox 234/03267 to 03276), 77 became 100 (234/03270 to 03267) and 31 became 50 (227/01856 to 01863). The two timers can come apart by whole segments, by Preserve here; recorded in 235/03330, where the first drain comes 25 ticks after a login send of 75.

**Normal health overlay** (row 111, varbit 12390 `hpbar_hud_standard_disabled`, on by default: no capture sets it). It is the boss health HUD (303) in standard mode (`hpbar_hud_boss` 0), driven by `BossHud.plugin.js` for any NPC no boss plugin drives. A player's attack roll on an NPC shows it: `hpbar_hud_npc`, its hitpoints and maximum, the usual colours, open script 2376 and fade-in 2887. Each hit on it updates the hitpoints. 8 ticks after the player's last attack the HUD fades out (2889) and clears 4 ticks later. This matches rsprox recordings 1382, 2148 and 3979 (a Falador guard, a Canifis man, a calf). The Wiki gives the option to the mobile and Steam clients only, which is why desktop recordings never show it. A boss HUD always wins: an NPC id any boss event has named never gets the standard HUD, and a boss show replaces it.

- **Not done**:
  - The normal health overlay fades in once when it opens. Live runs the fade-in again on the ticks after each hit.

## Buff timers read from a var

The buff bar's script (5923) draws most buffs from a var, in steps set by the buff's struct (param 1541, ticks per step). `BuffTimers.plugin.js` reads each effect's own state every tick and sends the var when it changes; the client starts them at 0 at login, so only running ones go out then. `tests/buff-timers-effects.test.cjs` checks each one.

| Row | Effect | Var | Value |
| --- | --- | --- | --- |
| 130 | Charge | varp 272 `magearena_charge` | time left in steps of 2 ticks (350 for a cast, as recorded) |
| 131 | God Wars altar | varbit 4099 `godwars_altar_delay` | cooldown left in steps of 100 ticks |
| 132 | Dragonfire shield, Dragonfire ward and Ancient wyvern shield special cooldowns | varbit 6539 `dragonfire_shield_recharge` (struct 3082), varbit 6540 `dragonfire_ward_recharge` (struct 839); the wyvern shield (struct 840) has no var | the recharge in steps of 8 ticks (24 after a blast). The wyvern shield's goes out as `buff_bar_start` (script 5931) with struct 840 and the `map_clock` tick it ends on, and 0 when it ends (ours: no capture of its special). The two varbit cooldowns draw only while varcs 480 and 1190 are set: the login script (876) stores its first argument in them (script 4687), and live passes the tick the gameframe opens on (55120 in rsprox 3467), so the server does too |
| 137 | Prayer enhance (Chambers of Xeric) | varbits 12397 tier, 5419 rate, 5417 timer | tier 1-3 for (-), plain and (+); rate 6; timer in steps of 6 ticks, as recorded |
| 138 | Overload (Chambers of Xeric) | varbits 5420 tier, 5418 timer | tier 1-3; timer in steps of 25 ticks, as recorded. The Nightmare Zone overload keeps 3955 |
| 139 | Magic Imbue | varbit 5438 `magic_imbue_active` | time left in steps of 10 ticks |
| 143 | Divine potions | varbits 8429-8433 (attack, strength, defence, ranged, magic), 13663-13665 (combat, bastion, battlemage) | ticks left (500 for a dose); a combined potion's while all its skills are locked, as recorded |
| 152 | Lesser and greater corruption | varbit 12136 `arceuus_corruption`, 12288 cooldown | 1 or 2 while the corruption waits for its hit; the cooldown 1 while it lasts |
| 154, 156, 157 | Shadow Veil, Ward of Arceuus and Resurrection cooldowns; a thrall | varbits 12291, 12293, 12290; 12413 `arceuus_resurrection_active` | 1 while each cooldown lasts (17 ticks for a thrall, as recorded); 1 while a thrall is up |
| 170 | Remaining ammo | varps 3158 `buff_bar_ammo_type`, 3159 amount, 3160 weapon | the ammo slot's item (-1 when empty) and count; the weapon -1, as recorded |
| 213 | Cannon ammo | varp 3 `rockthrower`, with varp 2 at 4 and varbit 1968 `mcannon_world` | the bar shows it only while 1968 is the client's world modulo 128, so it is now 45 (world 301) |
| 284 | Menaphite remedy | varbit 14448 `statrenewal_potion_timer` | time left in steps of 25 ticks |
| 363 | Group Woodcutting Bonus | varp 4007, varbits 15347, 15348 | 96 while chopping a tree with the bonus (-1 when not), the players at it, and one less as the value shown (as recorded) |

- **Not done**:
  - Mark of Darkness (153), the active Shadow Veil, Ward of Arceuus and Resurrection buffs (154, 156, 157), Apmeken's sight (285) and the Tombs of Amascut effects (286-291) have no var. The bar keeps their timer in a client varc that only script 5927 writes, and only `buff_bar_start` (script 5931, a struct and a value) calls it; no cache script calls 5931, so only the server can start them. Most hold the `map_clock` tick the buff ends on (the freeze, "Bound.", struct 3092: varc 476, drawn as varc 476 − `map_clock`); the Sire stun stores the client clock it started at. They stay unsent, because live has not been recorded sending them: across the rsprox captures `buff_bar_start` appears with 0 at login or on entering a house, clearing burn damage (struct 989) and bleeding (struct 4499), and in one rev 223 recording (223/00014), which also starts poison and venom (see [Buff timers started by buff_bar_start](#buff-timers-started-by-buff_bar_start)), the ammo buff (struct 3659) and three Tombs of Amascut buffs: Apmeken's sight (4368), Akkha's freeze (4371) and the stat boost (4376). It is absent from all 46 freeze recordings and the 31 with a stun, where a freeze sends only its message, and a thrall sends only its varbits. The Wiki's Settings page lists these rows as buff bar settings, but none of them is driven on live in the recordings.
  - Desert water (244): the client works it out. Its buff (struct 340, script 6662) is unlimited while an elite desert amulet is worn, else the water in the inventory's waterskins (enums 4618 and 4619) plus `buff_water_circlet_charges` (14191). It draws only while varc 947 is set, and only `buff_bar_start` for the Desert Heat timer (struct 3763) sets it. Live sends no `buff_bar_start` in the desert: across the rsprox captures `buff_bar_desert_heat_timer_iteration` changes in about 120 recordings (rev 223-238) and `buff_water_circlet_charges` in 34, with no `buff_bar_start` in any of them. So it stays unsent, like the effects above.

## Buff timers started by buff_bar_start

The freeze (141), Staff of the dead special (142), poison damage (186) and Abyssal Sire stun (140) buffs keep their timer in a client varc that only `buff_bar_start` (script 5931: a struct and a value) writes, through script 5927. `BuffBarStart.plugin.js` runs it from each effect's own state when the value changes, and on the first tick after a login for those running, and 0 for a freeze or special that isn't, since the varcs outlive a logout and the bar ignores a start for a buff it hasn't built yet. Script 5923 draws each against varp 3079 `map_clock`, the tick count the server sends every tick. `tests/buff-bar-start.test.cjs` checks each one.

| Row | Effect | Struct, varc | Value |
| --- | --- | --- | --- |
| 140 | Abyssal Sire stun | 3091, varc 475 | any: the client stores its own clock and draws 30 seconds from it; a restun starts it again. It can't be cleared, so it runs out by itself, a few seconds after the Sire's 46-tick stun ends |
| 141 | Freeze, bind, snare, entangle ("Bound.") | 3092, varc 476 | the tick the freeze ends on (script 4678: varc − map_clock); 0 when it ends, or at death, which cancels it |
| 142 | Staff of the dead special | 3093, varc 477 | the tick it started (script 5940 draws param 1541, 100 ticks, from it); 0 once the minute is up or the effect ends early. A death doesn't end the effect, so the buff runs on through it |
| 246 | Cannon decay | 341 "Cannon decay.", 342 "Cannon broken.", varc 1013 | the tick the last part went on, the cannon broke or it was repaired; drawn for 2,490 and 1,000 ticks. The cannon starts it ([dwarf-cannon.md](dwarf-cannon.md)): recorded from rev 241 (rsprox 241/911556), not in the older setups (1510, 1511, 3217) |
| 186 | Poison and venom damage | 3740 poison, 3741 venom, varc 983 | the tick of each hit (that tick's `map_clock`), sent at the hit, so it shows the time to the next one; shown only while varp 102 `poison` is a poison or venom value, so a cure sends nothing. As recorded: 12 starts of 3740 and one of 3741 in rsprox 223/00014, each with the hit's tick, 30 ticks apart, and none at the antipoison cure |

- Antifire and super antifire (Antifire, struct 3102, varc 484; Superior antifire, 3103, varc 485): `BuffTimers.plugin.js` starts them with that tick's `map_clock` for each new protection, after `antifire_potion` / `super_antifire_potion`. Script 5923 gives their time from those varbits only while the varc is above 0 (0 otherwise), and the bar's rebuild (script 5930) adds a buff only when 5923 gives it a value. As recorded: every extended antifire drink in rsprox 1002134 (rev 242, ticks 5849 and 7054) and super antifire drink in 1001569 (rev 241). Ours: the start again after a relog and a Duel Arena or LMS stash restore. `tests/buff-timers.test.cjs` checks it. Not sent: `buff_bar_emerge_counter` (script 5926), which live also sends with the struct and `map_clock` at each varbit step (every 30 ticks for 3102 in rsprox 1002134, every 20 for 3103 in 1001569).

- Poison and venom are recorded as above (rev 223). Ours: the freeze, Staff of the dead and Sire stun starts, which no recording shows (46 with a freeze, 43 at the Sire, none with the special); their structs, varcs and durations are the cache's.

## Sailing helm and orb

These rows are in `data/settings.json` and are read by the Sailing helm plugins when the player acts. Each struct has param 1084 apart from 462, so the toggles are ticked while their varbit is 0, which is also a new account's value. Tests: `tests/sailing.test.cjs` ("All Settings 461/462/501") and `tests/settings-wired-rows.test.cjs`.

| Setting | Id | Varbit | Effect |
| --- | --- | --- | --- |
| Stop the boat when leaving the helm | 461 | 18135 | At 1, letting go of the helm (Stop-navigating, clicking another loc, a charting spot) frees the helm and walks again, but the sails, move mode and heading stay, so a boat under sail sails on with nobody steering (`Helm.Sailing.js` `leaveHelm`). A boat at rest, or a content scene's ship (the Pandemonium's supplied helm), stops as before |
| Start the boat when setting a heading (dropdown: First time only, Always, Never) | 462 | 18136 `sailing_start_boat_when_setting_heading` = option | First time only: a heading raises full sail only while moored (just after taking the helm). Always: from stopped too. Never: a heading only turns the boat (`raiseSailForHeading`) |
| Special Attack orb releases wind motes | 501 | 11624 `settings_sailing_wind_on_orb_disabled` | The client's orb script (9482) shows "Release" on "Wind Mote" in place of the special attack while the player is on their own boat with a catcher (11629 set), locked in at the helm, and 11624 is 0. Op1 then releases a mote as the catcher's Release-mote does (rsprox 4151 and 4152, rev 238: "You release the wind mote for a burst of speed!" on the click's tick). 11629 `sailing_sidepanel_boat_max_wind_charges` is the catcher's capacity (2, or 3 for a gale catcher), sent on boarding your own boat and set back to 0 on leaving it, as live does (`WindCatcher.Helm.js`) |

- **Not done**:
  - **Cargo hold access privacy** (470, varbit 19614: Navigators, All players, No players): a guest can't open another player's cargo hold at all yet, and no capture or Wiki text gives the refusal line.
  - Ours: with the catcher switched off, the orb's Release does nothing, as Release-mote does.

## Pickups into containers

Rows 305 and 306 are `data/settings.json` toggles, on for [a new account](#a-new-accounts-settings) and off for an older one. While one is on, a ground stack goes somewhere other than the inventory when the cache's row text says so; otherwise the ordinary pickup runs. These pickups pass the same Ironman guard and take checks, report `ground-items:taken` and play the pickup sound, as an ordinary pickup does (`plugins/items/TakeInto.js`). All or nothing: a stack that doesn't fit whole goes to the inventory. Tests: `tests/pickup-containers.test.cjs`, `tests/tutors-ammo-pickup.test.cjs`.

| Setting | Id | Variable | Where the stack goes |
| --- | --- | --- | --- |
| Ammo-picking behaviour | 305 | varbit 5697 `take_ammo_toggle` | Ammo matching the worn ammo slot stacks there (`npcs/Tutors.plugin.js`); otherwise ammo matching a worn Dizana's quiver goes into it (`items/DizanasQuiver.plugin.js`) |
| Rune-picking behaviour | 306 | varbit 5698 `take_runes_toggle` | Runes picked up, or made at an altar, go into the carried rune pouch when a slot already holds that rune with room for all of them (`items/runepouch/Pickup.RunePouch.js`, [rune-pouch.md](rune-pouch.md)) |

RuneLite/native clients use the settings rows in their unchanged cache. The browser has one additional Chat row (Dialogue display, setting 303), advertised through its enum override. The server keeps a separate cache-derived catalogue for each client type, including search indices and clickable ranges. Without this distinction, the extra Chat row shifted native search indices: selecting Rune-picking (306) reached Ammo-picking (305), whose next update cleared the native client's locally selected Rune checkbox.

`tests/pickup-containers.test.cjs` exercises native IF_BUTTON1 bytes through the real decoder, turn queue, settings handler, PlayerSave/fresh login and ground Take path. `tests/settings-plugin-rows.test.cjs` checks browser 303 and native Rune searches in the same process; `runelite-gateway/src/test/kotlin/gateway/down/InterfacesEventsTest.kt` checks the separate Rune/Ammo updates preserve both bits and unrelated bits in the native whole varp. These are in-process protocol tests, without a rendered client or live RuneLite session.

The tutors write the same rows: the Ranged combat tutor's "Can you toggle my ammo to equip when I pick it up please?" sets 305, and the Magic combat tutor's "Let's discuss how my runes act when I pick them up." sets 306. A pre-Settings Ranged tutor choice saved on the old `ranged:equip-ammo-on-pickup` attribute is migrated into row 305 at login unless a setting is already saved.

- **Not done**: the bolt pouch, the row's other target for ammo, is not in tsps yet (see row 356).

## Settings the client changes itself

The cache's toggle script (3965) flips some rows' varbits in the browser before the row click is sent, and the client transmits the whole varp (`TRANSMIT_VARPS` in `client/common/vars.ts`). `Settings.plugin.js` keeps the bits of its own `settings.json` rows from varps 1224, 1734 and 2856 (other bits, like the collection log's on 2856, stay with their plugins), asking `refuseLockedSetting` first. The row click that follows takes the transmitted value (`SettingVarpTransmit`) instead of flipping it back; with no transmit (the official client) the click toggles it on the server as before.

| Setting | Id | Var | Notes |
| --- | --- | --- | --- |
| Anti Drag | 115 | varbit 12345 (varp 2856) | toggle; the cache's inventory scripts apply it |
| Anti Drag - Delay (number) | 236 | varbit 13830, 8 bits | `AntiDragDelay.plugin.js` asks for milliseconds and keeps them in 20 ms steps, up to 5000 ms (the row's description) |
| Anti Drag - Enable Key / Disable Key | 237, 238 | varbits 13828, 13829 | the option's key code, which script 3962 reads back through enum 4302: 0 none, 81 Shift, 82 Ctrl |
| Esc closes the current interface | 57 | varbit 4681 (varp 1224, bit 31) | saved in its keybind (`keybind_4681`), as the keybindings panel's toggle; both share one toggle |
| Display Relics | 127 | varbit 12383 (varp 1734) | the buff bar's relic op (script 3231) flips it with no click; varp 1734 is transmitted for it |

Scripts 518, 2518, 4607 and 4611 are only called by the toggle script for their All Settings rows, which are saved from the click. Live logins send varp 3416 as 1 (no delay, no keys). Tests: `tests/settings-client-saves.test.cjs`, `client/tests/buff-bar-settings-varps.test.ts`.

- **Not done**: the official client transmits no varps, so a relic change made on its buff bar is still not saved. Ours: the delay prompt's wording (no capture of it).

## Examine price info

Rows 234 (Grand Exchange, varbit 13826 `examine_price_ge_enabled`) and 235 (Alchemy, varbit 13827 `examine_price_alch_enabled`) are `data/settings.json` toggles, on by default. Examining an item adds a line after its examine text:

- `Price of Steel scimitar: GE 67  HA 240  LA 160` for one item, `Price of 100 x Feather: GE 300 (3ea)  HA 100 (1ea)` for a stack, with the numbers in red. Grand Exchange adds the GE part, Alchemy the HA and LA parts.
- A part whose value is 0 is left out, and so is the whole line when nothing is left. Untradeable items have no line. A note is priced and named as the item it notes.
- The GE part is the world's guide price (the one `/api/item-prices` serves); HA and LA are what the alchemy spells pay (none for an item they refuse, such as a bond).

The server's item examines all go through `examineItem` (`game/content/ExaminePrice.ts`): the inventory and ground items (`net/NetworkBuilder.ts`), the worn equipment tab, the bank and its worn-items view (`Bank.ts`), the shop's stock and side inventory (`ShopManager.ts`), the equipment stats screen (`EquipmentStats.plugin.js`), and the plugins' own item interfaces: the looting bag's Check and Deposit views and its bank view, the gravestone, Death's office and coffer, the Zulrah, Vorkath, Mimic, Theatre of Blood and Tombs of Amascut retrieval chests, the seed vault, the chugging barrel, the Explorer's ring alchemy screen, Tai Bwo Wannai's parcels, Probita's pet list, the menagerie, and the Duel Arena and Last Man Standing loadouts. Live answers a looting bag examine with the price values too (rsprox 224/1545). The trade window's items are examined in the client (`OsrsClient.examineWidgetItem`, `client/game/examinePrice.ts`), with the guide prices from `/api/item-prices` and the alchemy values from `/api/item-alchemy` (`ItemDefinitionLoader.plugin.js`), so both sides show the same values. A shop prices its whole stock, as the bank prices the banked stack (ours). The format is from screenshots of the official client. Defaults: the Alchemy varbit is 1 in all 3,239 rsprox logins that send it. The Grand Exchange one is 1 in all 2,244 non-Ironman logins and in all 218 Ironman ones but for a single fallen Hardcore Ironman account (777 logins, the same death date in each), which has it off: that player's own setting, not an Ironman default, so every account starts with both on. No capture has an Ultimate, Hardcore or group Ironman (the `ironman` varbit is 1 in each); ours: they start with it on as well. Tests: `tests/examine-price.test.cjs`, `tests/examine-price-routes.test.cjs` (each server route), `client/tests/examine-price.test.ts`.

- **Ours**: the exact red (`<col=ff0000>`) and the two spaces between parts, read off the screenshots.

## Player menu options and Ctrl-run

| Setting | Id | Variable | What it does |
| --- | --- | --- | --- |
| Player Trade options | 312 | varbit 6580 `tradeoption_disabled` | while 1, the browser client leaves "Trade with" off the player menu (`client/render/render/interact/playerMenu.ts`) |
| Player Report options | 372 | varbit 1334 `rightclick_report_abuse_disabled` | while 1, `ReportAbuse.plugin.js` sends player option 8 empty instead of "Report", at login and on the row's click; a slot 8 click is then not a report |
| Ctrl+click to invert run mode (dropdown) | 207 | varbit 13132 `runinvert_mode` = option | options from enum 4074: 0 Never, 1 Walk -> Run Only, 2 Run -> Walk Only, 3 Always. A Ctrl-click walk, or a Ctrl-click on an NPC, object, ground item or player (their op, use-on and spell-on packets), inverts the run mode only in the directions the option allows (`clickRunOverride` in `net/NetworkBuilder.ts`) |

Live sends the player ops at login after the varbits: with 1334 at 1, `set_player_op` 8 is null, otherwise "Report" (rsprox 238/4238, 229/2375); 1334 is 1 at login in 1,813 recordings. `runinvert_mode` is 3 (Always) at login in all 4,281 recordings that send it, so a fresh account starts at Always (`default` in settings.json). No capture changes `tradeoption_disabled`, and none shows the option toggled in game, so sending the option on the click is ours. Tests: `tests/report-abuse.test.cjs`, `tests/run-invert-mode.test.cjs`, `tests/settings-wired-rows.test.cjs`, `client/tests/player-follow-menu.test.ts`, `tests/ctrl-click-interaction-run.test.cjs`.

The row's text (struct param 1096) covers both: holding Ctrl "when clicking to walk or interact" temporarily inverts the run mode. A walk click's inversion is `MovementQueue`'s run override for that path only. An interaction click's is its click run override: it takes effect when the click starts its walk, lasts through the interaction's re-paths (a walking NPC, a followed player, a fight's chase), and ends at the end of the first turn the player is idle (no route, follow, fight or walk-to left), or at the next click. A retaliation chase isn't a click, so it always follows the run setting. The captures carry the Ctrl byte (`ctrl=true` on `opnpc2` and `oploc1`, rsprox 227/1851 and 227/572) only on clicks that walk nowhere, so how long the inversion lasts while chasing is ours.

- **Not done**: the browser client's own loc, ground item and use-on packets (`LOC_INTERACT`, `GROUND_ITEM_ACTION`, `INVENTORY_USE_ON`) and boat clicks carry no Ctrl byte, so they always follow the run setting. Menu clicks in both clients send the op packets above.

## Mouse, hotkeys and the World Switcher

These rows are `data/settings.json` toggles, off at first (50 is on for [a new account](#a-new-accounts-settings)); the browser client applies them as soon as the var changes, and again at login.

| Setting | Id | Variable | What it does |
| --- | --- | --- | --- |
| Single mouse button mode | 48 | varp 170 | while 1, a left click where there is more than one option opens the menu, as a right click does (`settings.leftClickOpensMenu`; the cache's scripts never set it, the engine follows the varp) |
| Middle mouse button controls the camera | 49 | varbit 4134 `mousecam_disabled` | while 1, the middle button no longer turns the camera (`InputManager.mouseCamEnabled`); script 907 also sets it when the layout is built |
| Move follower options lower down | 50 | varbit 5599 `followerops_deprioritised` | while 1, a follower's options go below Walk here (`ClientState.followerOpsLowPriority`) |
| Modern Layout - Side panel can be closed by the hotkeys | 54 | varbit 4611 `hotkey_cannot_close_sidepanel` | while 1, a hotkey (an F-key, or Esc when there is nothing for it to close) for the side panel already open leaves it open. The client handles the F-keys itself and calls the side-panel switch (script 71) with closing off, as the cache's own key handler (script 905, bound by 907) does |
| World Switcher confirmation | 347 | varbit 4100 `worldswitcher_disable_confirmation` | while 0, choosing another server in the in-game World Switcher asks "Are you sure you wish to switch to <server>?" with Cancel and Switch world first |
| World Map Hotkey | 441 | varbit 16621 `settings_world_map_hotkey_disabled` | while 0, Ctrl+M opens the World Map: the minimap's key-down listener (script 1492 binds 5141) triggers the orb's op |

Opcodes 1430/2430 and 1431/2431 set a component's key-down and key-up listeners (`if_setonkeydown`, `if_setonkeyup`; the client had them as item-on-item and clan settings). They run for every key pressed or released, with the key's code as `event_keycode`. Live's confirmation is the server's objectbox (193) with "Cancel|Switch world" and the world's number (rsprox 235/3313); here the World Switcher lists servers, not worlds, so the client asks in the list itself and names the server (ours). Tests: `tests/settings-wired-rows.test.cjs`, `client/tests/control-settings.test.ts`.

- **Not done**: with the middle-mouse camera off, a middle click does nothing; whether live then treats it as a left click isn't documented.

## Game client layout and data orbs

Two Interfaces rows that change the gameframe itself, handled in `Settings.plugin.js`.

| Setting | Id | Variable | What it does |
| --- | --- | --- | --- |
| Game client layout (dropdown: Fixed - Classic, Resizable - Classic, Resizable - Modern, Resizable - 317, Fixed - 317) | 12 | the saved layout (`client-layout-root`), as the side panel's dropdown | the same switch as the side panel's dropdown (116:40): the root interface becomes 548, 161 (Classic, `toplevel_osrs_stretch`) or 164 (Modern, `toplevel_pre_eoc`), the open interfaces move onto it and the orbs are reopened for it |
| Show data orbs | 8 | varbit 4084 `orbs_disabled` (1 hides them) | the orbs interface (160, or 897 on the mobile layout) closes while it is set and opens again when it is cleared |

- **Game client layout.** Both dropdowns are on enum 3509. The cache has its first three options; our client adds the two 317 layouts to it, so both list all five, and the server takes all five (the official client shows only the three). On the mobile client the layout stays mobile and the choice isn't saved, as with the side panel.
- **Show data orbs.** A login, the welcome screen's Play and a layout change open the orbs only while the row is on, as live logs in with `orbs_disabled` set (the speedrunning and Leagues tutorial logins in the rsprox captures leave 160 closed and open it at `toplevel:orbs` when the var goes back to 0). The Leagues tutorial hides them while it runs, and its end puts the player's own choice back (`settings:restore-data-orbs`). Tests: `tests/settings-gameframe-orbs.test.cjs`, `tests/settings-wired-rows.test.cjs`.
- **Not done**: no capture shows the row itself being clicked; ours: a click closes or opens 160 at once, as the tutorial captures do when the var changes.

## Minimenu options and filters

The rows sit on varp 4503. The cache's own scripts apply them in the client: a click runs the row's script there (7458 start position toggle, 7459 start entry, 7460 spacing, 7461 a filter, 728 scrollbar), and the login script (876) runs 7468, which applies them all from the varbits. So the server only keeps them: varp 4503 is one the browser client transmits whole when a script changes it, and the settings.json rows on it are saved from that (the spacing slider sends nothing else), as from a row click.

| Setting | Id | Variable | In the client |
| --- | --- | --- | --- |
| Modify minimenu start position | 391 | varbit 11520 `settings_minimenu_start_index_toggle` | game option 13: 0, or the start entry + 1 |
| Minimenu start position (dropdown: Entry 1-8) | 392 | varbit 11522 `settings_minimenu_start_index` = option | that entry opens under the mouse (the last one, for a shorter menu) |
| Minimenu spacing (slider) | 393 | varbit 11523 `settings_minimenu_spacing` | game option 14, 0-100; each row is that many pixels taller |
| Minimenu spacing value (number) | 394 | varbit 11523 | asks for the spacing, then runs 7460 with it |
| Reset minimenu spacing (button) | 395 | varbit 11523 = 0 | runs 7460 with 0 |
| Minimenu scrollbar | 419 | varbit 71 `settings_minimenu_scrollbar_toggle`, ticked while 0 (param 1084), so on for a new account | the client's scroll flag (`1 - varbit`); a menu taller than the screen then shows a scrollbar |
| Disable entity options | 398 | varbit 11526 `settings_minimenu_filter_entity` | block slot 2: NPC, object and ground item options leave the world menu |
| Disable player options | 402 | varbit 11530 `settings_minimenu_filter_player` | block slot 6: player options leave it |
| Disable examine | 405 | varbit 11533 `settings_minimenu_filter_examine` | block slot 9: Examine on NPCs, objects and ground items leaves it |

`minimenu_setblockmode(slot, 1 - varbit)` sets the filters, so mode 0 leaves an entry out (`client/ui/menu/minimenuFilters.ts`). Item use ("Use <item> -> <target>", while an item is selected) and spell entries have filters of their own (slots 7 and 1, rows not in the desktop list, enum 422), so the entity and player filters leave them in; a loc or NPC op that is itself named Use is an entity option. The menu's layout is drawn in `client/widgets/gl/choose-option.ts`. No capture shows these rows changed: the minimenu varbits appear only in rev 223-226 recordings, which predate this varp layout, so the start entry and spacing units, the scrollbar's look and the number row's prompt are ours. Tests: `tests/settings-minimenu.test.cjs`, `tests/settings-wired-rows.test.cjs`, `client/tests/minimenu-settings.test.ts`.

- **Not done: Minimenu reordering (406, 407).** Neither row does anything: 406 isn't in settings.json, so it isn't saved, and nothing in the client reorders a menu. What is known:
  - **The cache.** Row 406 runs script 7462, which flips varbit 11521 `settings_minimenu_reordering_toggle` (on varp 4503) and calls `minimenu_setorderedit` with it. The login script's 7468 does the same from the saved varbit. Row 407, a button, runs script 7467, which calls `minimenu_resetorder`. In our client `minimenu_setorderedit` only stores the flag (`minimenuOrderEdit`) and `minimenu_resetorder` does nothing (`client/rs/cs2/handlers/ClientOps.ts`).
  - **Which clients show the rows.** Both rows carry param 1157 and not 740. Script 3955 hides a param 1157 row only on clients that aren't current (script 100), and hides a param 740 row off mobile. So the cache shows these rows on the mobile client and on the current desktop client, and on our desktop layout too.
  - **Live.** The [Wiki](https://oldschool.runescape.wiki/w/Settings#Minimenu_options) lists the Minimenu options as mobile only, and says only that the reordering button shows at the top right of the minimenu. The mobile client draws its minimenu with a UI of its own, not the desktop menu this client draws.
  - **What's missing.** How entries are moved, which entries can move and what an order applies to (per target type or per target), whether it changes the left-click, where the order is saved (on the device or on the account), and what Restore shows are all unknown. No capture in the index covers them. Doing this faithfully needs an rsprox capture of the mobile flow: turning the row on, reordering a few menus, relogging, and Restore.

  Walk (block slot 4, varbit 11528) is obeyed: tile highlighting's script 7587 sets it, so Walk here leaves the menu and a tap can mark the tile. The other filter rows on the same varp (396, 397, 399-401, 403, 404: visual feedback, target, interface, global click, use, cancel), which the desktop list doesn't show, are not saved or obeyed. The touch controls' tap panel (`client/game/plugins/touchcontrols`) offers its own option list and ignores the filters.

## Hovered, current and destination tile

"Highlight hovered tile" (172), "Highlight current tile" (175) and "Highlight destination tile" (178) are drawn by three cache scripts that no interface or other script calls. The client starts them by their trigger, the type in the name of the script's archive in cache index 12: `(-2 << 8) + type`. `client/game/highlights/TileTriggers.ts` does that once a client tick, for each tile that has changed:

| Trigger | Script | Starts when | What it highlights |
| --- | --- | --- | --- |
| 47 | 5209 | the walk's destination changes | the destination, unless the player is on it (slot 4) |
| 48 | 5197 | the tile under the mouse changes | that tile (slot 5), not on mobile |
| 49 | 5203 | the server puts the player on another tile | that tile, ahead of the drawn player (slot 3) |

- The scripts check the settings themselves. They read the tile with `tile_coord` (6950), and where the server has the player with `p_routelength` and `p_route` (6902, 6903). The row of 175 calls it the "player current true tile" (struct param 1088).
- The rows listen for varp 3075. Ticking 175 or 178 shows at once: script 5210 puts the destination where `destinationcoord` (3330) says. Ticking 172 shows as the mouse reaches another tile. The login script gives the highlights their style.
- The client marks the clicked tile as the destination by itself, also when the player needn't walk, as to an NPC beside them. So the server answers every click on the world by the end of the player's turn, with the destination the player has or none (`MovementQueue.answerWorldClick`; a click held until an animation ends, once it is acted on), as live sends the empty map flag again after such clicks (rsprox.com 9f1cef51dd15471090135bb3b4e6d9cf, normal world 509, ticks 3652, 3737, 3789, 3830 and 3920). The minimap's flag goes by the same destination.
- Aboard a boat they aren't drawn on the deck: the player, the mouse and the destination have the deck's own coordinates there, and the highlight layers don't move them to where the boat is drawn.
- Ours: with no tile, as when the walk has ended or the mouse is over an interface, 5209 and 5197 are started without one, which only takes the last highlight away.
- The other scripts with a trigger that our client doesn't start yet: 35 (NPCs: fishing spot indicators), 37 (scenery: Agility shortcuts and others), 45 (ground items) and 82 (the minimenu, for the tap highlights below).
- Tests: `client/tests/tile-highlight-settings.test.ts`, `server/tests/walk-destination-after-click.test.cjs`.

## Highlight entities on tap (212)

On the mobile client, an option chosen on something in the scene outlines it for 340 ms. The client starts the cache script for it (`client/render/render/interact/tapHighlight.ts`); the script checks the setting and the client type.

| Trigger | Script | On | The script's colour |
| --- | --- | --- | --- |
| 78 | 5957 | scenery | `0x00C0C0` |
| 79 | 5958 | a ground item | `0xC06030` |
| 80 | 5956 | an NPC | `0xC0C000` |
| 81 | 5959 | a player | `0xC0C0C0` |

- Each marks its target in highlight slot 4 and hangs a timer (5962, 5963) on an overlay it makes with op 7203. The timer takes the outline's width from 2 to 4 and back in 17 cycles. Script 5949 sets the style, with flag 512. How that is drawn is measured in a recording of the live mobile client (two taps on an NPC, 2 January 2027, a phone with 3 pixels to a point): solid throughout, whatever opacity the script gives; a hard edge about 4, 5.5 and 7 pixels wide for 2, 3 and 4; and brighter than the script's colour, 220 for 192. A tapped tree is as bright (about 217 to 220 in green and blue, screenshot of the same day). Ours: the same size on screens with other pixel ratios, and the same brightening for ground items and players.
- What shows through the model is filled with the same colour: live, the see-through parts of a tree's leaves are solid cyan (a screenshot of a tapped tree, 2 January 2027). The outline's mask keeps the model's shape and what its textures cover, cut off as the scene cuts them (`client/render/render/interact/modelCutouts.ts`, WebGL and WebGPU). Ours: that NPCs, ground items and players are filled the same way. Outlines that plugins ask for stay empty inside.
- Script 5965 picks what a tap shows (`setfeedbacksprite`): sprite 4351 with the setting on, 1625 with it off. Both are a yellow circle that grows from the tap for 20 frames of 20 ms while it fades. Only 1625 has the red one for an action, so with the setting on an action shows the outline alone. On desktop it stays the cross (299).
- A tap's action is named beside it ("Talk-to Arthur", `setfeedbackshowpopuptext`): whole for 400 ms, then fading to half by 800 ms, and gone (`client/ui/TapLabel.ts`, from the same recording). Ours: where it is next to the finger, and that an option chosen in the minimenu has none.
- Seen live: NPCs and scenery, tapped. Not recorded: ground items and players, which follow the scripts, and an option chosen in the minimenu, which outlines its target here too.
- Not done: trigger 82 (script 5960), which highlights the hovered minimenu row's target.
- Tests: `client/tests/tap-highlight.test.ts`, `client/tests/model-cutouts.test.ts`.

## Rows saved for the client

These All Settings rows were in no list: the browser client's toggle script (3965) flips the row's var, or the dropdown sets it, but nothing saved it, so the next login sent nothing and the setting was back to 0, as the transparent chatbox (11) was before #3330. Each is now a `settings.json` row with the var the cache's own reader names for it (script 6716 for toggles, 3962 for dropdowns), so it is saved in `settings:values` and sent at login. Many of them drive overlays or helpers this server does not draw yet (the clue, Slayer, Blast Furnace and Herbiboar helpers, the ground items overlay, respawn timers); for those only the choice is kept. NPC tagging and tile highlighting are drawn by the client once the hotkey or All Settings row turns them on. Saved highlight bits are restored before the login handshake, and that handshake keeps them, including while the client is still loading, so script 876 rebuilds the outline style from varbit 14168. Tag runs cache script 6688 even when the menu treats the row as an NPC option. Mobile layout turns hover tooltips off; an open Choose Option stays open on the next frame so Tag still has a live menu row. A tagged NPC then shows the cache outline, tiles and name from scripts 6687 and 6698 while NPC highlight mode (varbit 14168) and the name/outline/tile bits are on: p12_full or b12_full, the cache text colour, and a filled or outline-only tile from varbit 14171. Tests: `tests/settings-wired-rows.test.cjs` (`SAVED_TOGGLES`, `SAVED_DROPDOWNS`) checks each against the cache's reader, then that a click sets it and a login brings it back.

| Setting | Id | Variable |
| --- | --- | --- |
| Show the Store button on mobile | 47 | varbit 13036 `tli_storebutton_toggle_mobile` |
| Tile highlighting | 112 | varbit 12342 `tile_highlighting_disabled` |
| Data orbs - Regeneration indicators | 116 | varbit 12346 `regen_indicator_disabled` |
| Chambers of Xeric helper | 118 | varbit 12347 `cox_helper_disabled` |
| Fishing spot indicators | 120 | varbit 12349 `fishing_spot_indicator_disabled` |
| Fishing spot indicators - Tools only | 121 | varbit 12350 `fishing_spot_indicator_all_fish_disabled` |
| Fishing spot indicators - Mouse over tooltip | 122 | varbit 12351 `fishing_spot_indicator_more_info_disabled` |
| Always on top | 146 | varbit 12372 `always_on_top` |
| Highlight Agility shortcuts | 165 | varbit 13135 `agility_helper_highlight_shortcuts` = option |
| Highlight hovered tile | 172 | varbit 12977 `highlighting_tile_mouseover_enabled` |
| Highlight hovered tile - Always on top | 173 | varbit 12980 `highlighting_tile_mouseover_alwaysontop` |
| Highlight current tile | 175 | varbit 12978 `highlighting_tile_current_enabled` |
| Highlight current tile - Always on top | 176 | varbit 12981 `highlighting_tile_current_alwaysontop` |
| Highlight destination tile | 178 | varbit 12979 `highlighting_tile_destination_enabled` |
| Highlight destination tile - Always on top | 179 | varbit 12982 `highlighting_tile_destination_alwaysontop` |
| Iron loot restriction indicator | 182 | varbit 13039 `iron_noloot_icon_disabled` |
| Slayer helper | 184 | varbit 13082 `slayer_helper_disabled` |
| Ore respawn timer | 187 | varbit 13085 `ore_respawn_timer` = option |
| Woodcutting respawn timer | 188 | varbit 13086 `woodcutting_respawn_timer` = option |
| Highlight entities on mouse-over | 190 | varbit 13088 `mouseover_entity_highlights_enabled` |
| Highlight Agility shortcuts - Shortcut Requirements | 210 | varbit 13136 `agility_helper_highlight_shortcuts_overlay_disabled` |
| Highlight entities on tap | 212 | varbit 13666 `interact_entity_highlights_disabled` |
| Vibrate on interaction | 229 | varbit 13831 `option_haptic_on_op_disabled` |
| Vibrate on drag | 230 | varbit 13832 `option_haptic_on_drag_disabled` |
| Vibrate when minimenu opens | 231 | varbit 13833 `option_haptic_on_minimenu_open_disabled` |
| Vibrate when hovering over minimenu entries | 232 | varbit 13834 `option_haptic_on_minimenu_entry_hover_enabled` |
| Tears of Guthix timers | 242 | varbit 14167 `tog_helper_disabled` |
| Hunter trap timers | 243 | varbit 14165 `hunter_trap_timers_disabled` |
| Herbiboar helper | 245 | varbit 14172 `herbiboar_helper_disabled` |
| Cannon hud | 247 | varbit 14174 `cannon_hud_disabled` |
| Popout panel (desktop) | 251 | varbit 13982 `popout_panel_desktop_disabled` |
| Popout panel (mobile) | 252 | varbit 13981 `popout_panel_mobile_enabled` |
| NPC highlight - Display name | 258 | varbit 14169 `option_npc_indicators_name` = option |
| NPC highlight - Highlight tile | 259 | varbit 14171 `option_npc_indicators_tile` = option |
| NPC highlight - Highlight outline | 260 | varbit 14170 `option_npc_indicators_outline_enabled` |
| NPC highlight | 261 | varbit 14168 `option_npc_indicators_enabled` |
| Display all NPC names above their body | 264 | varbit 14178 `option_npc_name_all` = option |
| Blast Furnace helper | 268 | varbit 14180 `blast_furnace_helper_disabled` |
| Blast Furnace highlights | 269 | varbit 14181 `blast_furnace_highlights_disabled` |
| Clue scroll helper - Overlay | 270 | varbit 14189 `option_cluehelper_overlay_enabled` |
| Clue scroll helper | 271 | varbit 14182 `option_cluehelper_enabled` |
| Clue scroll helper - Worldmap marker | 272 | varbit 14183 `option_cluehelper_worldmap_marker_enabled` |
| Clue scroll helper - World arrows | 273 | varbit 14185 `option_cluehelper_target_world_arrow_enabled` |
| Clue scroll helper - Menu highlights | 274 | varbit 14186 `option_cluehelper_menu_highlight_enabled` |
| Clue scroll helper - Infobox | 275 | varbit 14187 `option_cluehelper_infobox_enabled` |
| Clue scroll helper - Clue text | 276 | varbit 14188 `option_cluehelper_infobox_show_clue_text` |
| Clue scroll helper - Entity highlights | 277 | varbit 14184 `option_cluehelper_target_highlight_enabled` |
| Expand minimap | 317 | varbit 6254 `osm_minimap_toggle` |
| Ground Items Overlay | 321 | varbit 14869 `ground_items_enabled` |
| Ground Items Overlay - Alchemy value | 333 | varbit 14870 `ground_items_price_type` |
| Ground Items Overlay - Time until items despawn | 334 | varbit 14873 `ground_items_despawn_time_enabled_desktop` = option |
| Ground Items Overlay - Time until items despawn | 335 | varbit 14874 `ground_items_despawn_time_enabled_mobile` |
| Ground Items Overlay - Time until items are visible to others | 336 | varbit 14875 `ground_items_visibility_time_enabled_desktop` = option |
| Ground Items Overlay - Time until items are visible to others | 337 | varbit 14876 `ground_items_visibility_time_enabled_mobile` |
| Ground Items Overlay - Edit mode | 338 | varbit 14871 `ground_items_edit_mode_enabled_desktop` = option |
| Ground Items Overlay - Edit mode | 339 | varbit 14872 `ground_items_edit_mode_enabled_mobile` |
| Loot Tracker - Track loot | 343 | varbit 14879 `option_loottracker_disabled` |
| Loot Tracker - Track consumed Loot | 344 | varbit 14878 `option_loottracker_ignore_consumed_drops` |
| Ground Items - Show price | 346 | varbit 14885 `ground_items_display_price_disabled` |
| Ground Items - Show non-exchangeable items | 366 | varbit 9606 `ground_items_untradeable_items_disabled` |
| Highlight quest start points | 367 | varbit 9619 `quest_start_highlight` = option |
| Filter quest start highlights based on requirements | 368 | varbit 9622 `quest_start_highlight_filter_requirements` |
| Show hotkeys | 408 | varbit 11557 `osm_hide_hotkeys` (varp 3053; the client flips it, script 7451) |
| Show tile highlights | 409 | varbit 16115 `settings_mobile_tile_highlights_hidden` |
| Tile highlighting | 410 | varbit 16112 `settings_mobile_tile_highlight_enabled` |
| Tap to drop items | 413 | varbit 16111 `settings_mobile_taptodrop_enabled` (varp 4507; the client flips it, script 7450) |
| Hotkeys open side panels on the left | 414 | varbit 11558 `settings_osm_hotkeys_open_sidepanels_on_left` (varp 3053; the client flips it, script 7452) |
| Show empty hotkey slots | 415 | varbit 11559 `settings_osm_hotkeys_show_empty_hotkeys` (varp 3053; the client flips it, script 7453) |
| NPC highlight - Tagging | 416 | varbit 11518 `option_npc_indicators_tagging_enabled` |
| Hiscores - In-world lookup | 417 | varbit 11519 `popout_hiscores_globalclick_enabled` |
| Minimenu icon while on mobile | 447 | varbit 3212 `settings_mobile_minimenu_icon_enabled` |
| Highlight poll booths | 453 | varbit 9538 `poll_booth_highlight_disabled` |
| Cargo hold access privacy | 470 | varbit 19614 `settings_cargo_hold_privacy` = option |
| Fairy rings - Show keyboard automatically | 475 | varbit 19648 `settings_fairyring_mobile_keyboard_autoopen_disabled` |
| Farming compost overlay | 503 | varbit 15913 `farming_patch_overlay_enabled` |

- **Not done:**
  - Colour rows with no `COLOUR_SETTINGS` entry (322-327) and number rows with no prompt (200, 233, 328-332, 350) still do nothing.
  - The Group Ironman broadcast rows (200-204) have no All Settings struct.
  - Rows the desktop list doesn't show (191, 303, 304, 320, 396, 397, 399-401, 403, 404) are left out, as is Minimenu reordering (406, see above).
  - The music rows on varp 19 (33, 348, 479-481, 484) are kept by `Music.plugin.js` from the varp the client transmits.
  - No defaults: a row whose live default isn't 0 still starts at 0 until the player picks, but for the rows [a new account](#a-new-accounts-settings) is given.

## Mobile hotkeys

Rows 408, 414 and 415 sit on varp 3053. Cache scripts 7451-7453 flip those varbits in the
client, so the browser transmits the whole varp and the settings rows are saved from it, as
with the Minimenu rows on 4503. Row 413 is varbit 16111 on 4507, which the All Settings toggle
and the tap-to-drop hotkey both write, so 4507 is transmitted and saved the same way. Login
sends 3053=2 when the account has no saved hotkey varps (live guest-352 tick 0: Friend
Login/Logout Off, the three hotkey rows at 0). Saved assignments live on 4504-4507; see
[mobile-controls.md](mobile-controls.md#hotkey-bar). This first pass keeps the live
default slots as the starting bar. Customise opens Hotkey Settings; finishing
assignment, Clear slot and loadout controls is follow-on work. The cache
research for those three buttons is in
[mobile-controls.md](mobile-controls.md#hotkey-settings-follow-on).

## Containers on death

Rows 354-359 are `data/settings.json` toggles, saved and sent back at login. Each is off by default: no rsprox capture ever sets its varbit. With a row on, a PvM death empties that container into the grave even when it is kept, as the row's cache text says ("its contents will be emptied into your grave, even if the pouch itself is not lost"). The storage items' death hook applies them; what each death does is in [storage-items.md](storage-items.md#death) (cases in `tests/container-death.test.cjs`).

| Setting | Id | Variable | Container |
| --- | --- | --- | --- |
| Always empty rune pouches on death | 354 | varbit 15311 `emptyondeath_runepouch` | rune pouch and divine rune pouch (`items/runepouch/Death.RunePouch.js`) |
| Always empty tackle boxes on death | 355 | varbit 15312 `emptyondeath_tacklebox` | tackle box |
| Always empty bolt pouches on death | 356 | varbit 15313 `emptyondeath_boltpouch` | none: there is no bolt pouch yet, so the row only saves |
| Always empty seed boxes on death | 357 | varbit 15314 `emptyondeath_seedbox` | seed box (`skills/farming/Guild.Farming.js`) |
| Always empty essence pouches on death | 358 | varbit 15315 `emptyondeath_essencepouch` | small to colossal pouches (`skills/runecrafting/Pouches.Runecrafting.js`) |
| Always empty herb sacks on death | 359 | varbit 15316 `emptyondeath_herbsack` | herb sack and silklined herb sack |

- **Not done:** a seed box lost above level 20 Wilderness is destroyed on live with its seeds kept for the next box (Wiki: Seed box, 14 April 2021); here its seeds go to the bank and the killer like any other PvP death.

### Death protection from cosmetics (row 386)

Row 386 is a `data/settings.json` toggle on varbit 10987 `death_waivecosmeticsprotection`, saved and sent back at login. The varbit is 1 when the player turns protection off, so a fresh account (0) has it on; no rsprox capture ever sets it to 1. Its cache text: "When enabled, cosmetic upgrades such as ornament kits may cause certain items to be protected during a non-PvP death, rather than falling to a grave."

- **What it protects** (Wiki: Items Kept on Death, the Mechanics table; Ornament kit; Bounty hunter ornament kit; Volcanic abyssal whip): an item in `items/data/ornament-kits.json` made with a tradeable ornament kit, mix or paint, or with the untradeable Bounty Hunter ornament kit (`OrnamentKits.plugin.js` answers `player-death:cosmetic`). The granite clamp counts on a granite maul with the ornate handle too, in either order of attaching (Wiki: Ornament kit, Granite maul (ornate handle, clamp)). Not protected: untradeable modifications (the Wiki's example is the twisted ancestral colour kit) and recolours made at an NPC (Deadman imbued capes), which go to the grave. Ours: the other untradeable kits (dark dye, the Theatre of Blood holy and sanguine kits, the cursed phalanx, Vorkath's head) are treated the same way; their Wiki pages give no PvM rule. The death ranks a protected item like any other. If it is among the kept ones it takes that slot; if not, it is kept on top of them, skulled or not (`PlayerDeathTask.getKeptItems`).
- **When:** not on a death to another player, and not in the Wilderness (`PlayerDeathTask.protectsCosmetics`). A failed Tombs of Amascut raid is a PvM death: its retrieval chest takes what the death doesn't keep, so a protected item stays with the player (`toa/Retrieval.TombsOfAmascut.js`). With the row off the item ranks normally and, unkept, goes to the grave.
- **Items Kept on Death** keeps its three (or four) kept slots for the ranked items and lists a protected item with the others, marked kept. Its PvP and Wilderness toggles show the death without the protection.
- Tests: `tests/cosmetic-death-protection.test.cjs`.
- **Evidence:** the cache has no per-item flag for this; only the settings scripts (3965, 6716) read the varbit. In the 24 Items Kept on Death opens with full item lists in the rsprox captures (recordings 430 to 4291, revisions 230-239), no ornamented item sits outside the kept slots, so none confirms the protection directly; none of the items live marks lost there is one this protects (tests/cosmetic-death-protection.test.cjs checks a sample). The four Tombs of Amascut failures captured (recordings 1753, 1762 twice, 3431) hold no ornamented item either, so the chest rule follows the Wiki's: the raid's death is "the same as dying under normal circumstances" (Tombs of Amascut, Death mechanics). The cache item 24226 the clamp entry used to give is the handled maul's placeholder (value 1, its note id 24225).
- **Bounty Hunter risk skulls** rank without it on purpose: a skull shows what a death to another player would lose, and such a death never protects cosmetics (Wiki: Items Kept on Death, the PvP column drops ornamented items to the killer).
- **Deadman recolours** made at an NPC (Nigel's Deadman weapon and imbued god cape ornaments, and the Annihilation scroll's crystal armour and bow) follow the base item's rule on live (Wiki: Items Kept on Death, "Items recoloured via NPC interaction": the PvM column goes to the grave, the PvP column takes the base item's rule), not the cosmetic protection. Here they are not treated as cosmetics at all: an unprotected PvP death turns a Deadman weapon into its normal form for the killer (the Volatile Nightmare staff splits into the Nightmare staff and Volatile orb, as the plain staff does), returns a crystal armour piece or crystal bow to its normal form and follows the plain piece's path to the victim's grave, and breaks the Deadman imbued capes through `broken-items.json`, staying broken with the victim and paying the killer 96,000 coins. Protected or preset/meta-untradeable copies are left untouched. The Deadman god capes count as god capes for Charge and the battle mages; the charged Toxic staff (Deadman) casts Magic Dart and counts as a Zamorak item in the God Wars Dungeon. Tests: `tests/deadman-cosmetics.test.cjs`.
