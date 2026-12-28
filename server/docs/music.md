# Music progress

Track titles, song archive IDs, unlock-varp banks/bits, and automatically unlocked tracks come from cache DB table 44. Track rows without an unlock slot (or a parent row with a slot) are variants and do not count toward the cape requirement. Rows that share a slot are counted once.

On a successful song packet or an authoritative region change, the Music plugin persists the track's canonical unlock slot and updates its complete native varp bitfield. A successful song packet also sets native current-track varp 3883 to the track's DB-table row ID, then runs cache script 3936 to refresh the Music tab's `Playing:` field. The same script runs when Music actions are bootstrapped after login or the welcome-screen Play button. Login restores unlock bitfields and tracks marked automatically unlocked by the cache. The Music sidebar uses native widget group 239, whose player-side jukebox reads those same unlock varps and only permits playback for unlocked entries.

Olaf the Bard sells the Music cape and hood for 99,000 coins after every non-holiday unlock slot is complete. The cape's Air Guitar emote flag is permanently granted on purchase. Using the cape requires the non-holiday tracks to remain complete; its teleport leads to Falo. Trimming additionally requires every cache-listed music unlock slot, every quest, and every Achievement Diary tier. Holiday status is determined by matching cache track titles against the current OSRS Wiki holiday-track list.

Track unlocks send a message once: "You have unlocked a new music track: <col=ff3045>Name" on a transparent chatbox, `<col=e00a19>` on an opaque one (varbit 4608), with no closing tag or full stop. No jingle is played: live sends only the unlock varp and the message. Across the 988 unlock messages in the rsprox recordings (revs 224-239, e.g. 224/01437), the few ticks that also carry a jingle owe it to something else, such as a League task notification; 234/03275 shows the colour switch when transparency is turned on. Cape requirements include every native slot, whatever unlocks it.

## Quest, minigame and event unlocks

The cache's unlock hints (DB table 44, column 2: "in Varrock.", "during the Dragon Slayer II quest.",
"after completing the While Guthix Sleeps and Dragon Slayer II quests.", "during a Christmas event.")
say where each track plays. Area tracks unlock from the music area under the player, boss and
minigame tracks from their own plugins' `music:unlock-track` events.

A list row's op 2, Unlock hint, sends the hint as "This track unlocks in the Port Phasmatys
brewery." for a locked track and "This track was unlocked in East Ardougne." for an unlocked one
(rsprox 226/01702 ticks 722-759, 236/03934 tick 3721). The now-playing text (239:4) has the same
op for the track it shows (varp 3883, the last track played; ours: nothing before one has played).

## Music areas

Music follows the Wiki's music maps tile by tile. `data/definitions/music-areas.json` is generated
by `scripts/import-music-areas.mjs` from the `music` and `map` buckets behind Template:Music track
map: every current polygon is a music area, played by each track whose map holds it, and a tile
belongs to the smallest polygon covering its centre. Polygons with the same tracks are one area.
The file lists the areas, then per plane and 64x64 region the area of every tile, as `id*count`
runs row by row from the region's south-west corner (`-` is no area). `Music.tracksAt(x, y, plane)`
decodes a region the first time it is asked and returns the area's track list, one list per area. A
floor with no area of its own plays the ground floor's; an instance plays the cache-map tile its
chunk copies (`Music.instanceSourceTile`, through the chunk's rotation); a player on a boat deck
plays the sea under it. `MAP_PAGES` in the import reads the Wiki music map pages whose tracks hold
no map of their own (the Ardent Ocean's, for All Aboard and Set Sail), resolving its
`{{Map polygon|…}}` islands as holes. `UNMAPPED_AREAS` adds the areas no Wiki map draws, under the
Wiki's own: the Wilderness bosses' lairs and the Escape Caves ("A Dangerous Game", as captured), each
Tombs of Amascut path's puzzle room (its Test of track, which the Wiki's track pages place in that
path), the Sorceress's Garden's centre, the fountain between its four seasonal gardens, the Corporeal
Beast's lair most players go to (plane 2, 128 tiles south of the copy the Wiki maps) and Fossil
Island's Wyvern Cave (the Wiki maps it a plane above its floor). Impulses
is painted over Zanaris around its crop circle, the server's only one (ours: within 3 tiles; live
plays it beside any active crop circle).
An area's `getMusicTrack` hook names its track instead. Private areas: a player-owned house, whose
rooms sit at allocated tiles outside every map area, plays Home Sweet Home ("inside a Player-owned
house."), and a Hespori fight A Thorn in My Side while it lasts. A world area: Dondakan's mine plays
In Between once Between a Rock... is done.

Content in an instance or private area gives its music through `getMusicTrack`, not `sendSong`.
On entry, the session plays the music area of the tile under the player (the copied tile in an
instance), and that replaces any song a plugin sent the same tick. Only a tile with no music area
keeps the song. The hook is asked every tick, so it can follow the content's state. When the track
it returns changes, the session plays the new one and unlocks it, and when it ends Area mode goes on
as for any area track (Area shuffle below). For a boss, return the arrival track or silence (`Music.SILENCE_TRACK`)
until the fight starts and the fight's track while it lasts, and send no song from the fight
itself. An area with a playlist of its own (`getMusicTracks`) starts its first
track on entry, unless its `keepsPlayingSong` says the song the player came with plays on to its end, as
upstairs in the Tower of Life after the quest. Examples: the Nightmare Zone dream, Chambers of Xeric's floors, Phantom Muspah's lair, the
Leviathan's island, Duke Sucellus's asylum, the Nightmare's dream and the Grotesque Guardians' roof.
Like any area track, these play only in Area mode. Shuffle and Single keep the player's own music,
and entering still unlocks the track. Ours: every capture of these areas is in Area mode, and the
Wiki doesn't say whether boss music overrides Shuffle or Single.

Regenerate with `yarn build` then `node scripts/import-music-areas.mjs`; `--check` reports whether
both files (Modern and Classic) still match. Both read the Wiki response cached outside the repo
(`<tmpdir>/tsps-wiki-music`, or `--cache <dir>`) and fetch it, in four paged requests, only when
the cache is missing or with `--refresh`, so neither runs in CI. The tests cover the import's rules
on small made-up maps and the generated file's own consistency.
`tests/fixtures/music-unmapped-tracks.json` lists the cache tracks whose hint names a place but that
no music area plays: only Rhapsody, which the clan hall piano plays and unlocks itself;
`tests/music.test.cjs` fails when that list changes.

## Area shuffle

In Area mode the session starts a random track of the area on entering it, and keeps the playing
track when the player moves on to another area that plays it too; moving within an area changes
nothing, and neither does a tile with no area (a gap between two), which keeps the last one. A track plays for its cache length (DB table 44, column 3, in ticks) plus one tick, or
plus three when it was sent with the usual fade-in (0/60/60/0). Then
the server sends track 147 (silence) with fade-out speed 20 and sets the current-track varp 3883 to
-1; two ticks later it starts another of the area's tracks, picked at random but never the one
that just ended, with zero fades. An area with one track plays it again. Entering an area unlocks
all its tracks at once, in Area, Single and Shuffle mode alike: the one that starts (in Single and
Shuffle mode, one picked the same way) first, then the rest by name. Checked on live: Lumbridge,
Draynor, Al Kharid, the land north of its mine and Varrock each unlocked their whole Wiki list on
entry, and the Lumbridge track played on right up to the Al Kharid gate. Ours: a song a plugin sends (a boss fight, a minigame) takes over until the next area
change, and the area track sent again from its start, as the volume restart does, plays its full
length from then. A plugin handing the music back after its own (`Music.areaTrackAt`) picks one of
the area's tracks the same way.

As captured (rsprox, 1,857 track ends in Area mode): the gap is two ticks in all but a few that
an area change cut short. In every mode the fades a song is sent with decide its end: with
0/60/60/0 it is length + 3 (3,171 of 3,212 songs that played out: Area 236/03934 ticks 2366 to
2702, Shuffle 236/03934 ticks 3731 to 4067, Single 240/911348 ticks 1151 to 1429),
with none it is length + 1 (19,160 of 19,719, e.g. 236/03934 ticks 2704 to 3038). The song before
does not matter: the five that faded in after silence or a jingle ended at + 3 too (226/01696 ticks 606
to 1009, 227/00552 ticks 14834 to 15275). Of the 1,088 faded songs sent only once 1,080 ended at + 3; six
others ended when the song they replaced was due to (232/00424 ticks 9727, 9731 and
10016), and two ended five and six ticks early for no reason seen (235/03414 tick 379, 241/911608 tick 729).
A song sent again with a fade-in while it is playing keeps its first end, by the fades it was first sent
with (3,830 of 3,850 songs; 223/01318 ticks 3185, 3237 and 3380, 238/01239 ticks 10701, 10736 and 11251);
sent again without fades it starts over. Ours: during a jingle it counts from then. In the 33 multi-track areas seen, none of 247 picks
repeated the track that had just ended (e.g. 237/04001, Yanille's Big Chords and Magic Dance
alternating). Across 12 Area-mode recordings (641 track starts, the player's tile at each), the
tile's Wiki area lists the track that started 462 times; most of the rest are starts on tiles the
Wiki maps no area for, a Ferox Enclave playlist and a quest's own music.

Quest tracks are the live floor: live unlocks each the first time it plays, somewhere inside the
quest, and a quest plugin that knows the moment emits `music:unlock-track` there (Below Ice Mountain,
Meat and Greet). `QuestUnlocks.Music.js` reads every quest-naming hint, and on `quest:completed` the
Music plugin unlocks the tracks whose hint names that quest, once every quest the hint needs is
complete ("and": all; "or": either; asked through `quest:is-complete` by name). At login the same
runs silently for quests completed before this existed, before the unlock varps are restored. A
hint's name may be the registered one, "<name> Quest" (Observatory, Waterfall, Legends'), the first
of a numbered pair ("Monkey Madness" is Monkey Madness I), or a cache spelling listed in
`CACHE_QUEST_NAMES` ("Digsite" is The Dig Site). `tests/music.test.cjs` lists the hinted quests the
server has not got (While Guthix Sleeps, The Blood Moon Rises, Song of the Elves, A Night at the
Theatre, Garden of Death, and the Lair of Tarn Razorlor miniquest): their tracks stay locked until
those arrive.

Holiday-event tracks ("during a Christmas event.", 20 tracks: 4 Easter, 6 Halloween and 10 Christmas)
follow the Wiki's rule: the current year's track unlocks where it plays (Christmas 2025's All the
Trimmings in the Blue Moon Inn), and completing the current event for that holiday unlocks the
previous years' tracks. `HolidayUnlocks.Music.js` backfills completed holidays at login and listens
for `events:completion-recorded`; an open event window alone unlocks nothing.
`data/music-holiday-tracks.json` keeps them out of the music cape requirement.

## Classic areas

All Settings' "Music area type" (varbit 12233, 0 Modern, 1 Classic) picks the map. Modern is
`music-areas.json`; Classic is `music-areas-classic.json`, built by the same import from the Wiki's
historic music maps, the ones a track page captions "Location before 2026 and in Classic mode"
(`map.is_historic` in the `map` bucket, `bucket=hist` on the page). A track plays in Classic mode
where its historic maps put it, and where its current maps put it when those overlap none of its
historic ones: areas added since, which Classic mode plays too (ours: the Wiki keeps only the
historic maps of reworked areas). A track with no historic map plays as in Modern mode. Classic
areas are mostly 64x64 squares with one track each, as the setting's own text says. There is no
capture of Classic mode; the Wiki is the only source. `Music.tracksAt(x, y, plane, classic)`
reads either map; plugins that hand the music back (`Music.areaTrackAt`) use Modern.

## Music settings

The settings are varbits of varp 19 (`musicloop`), which also holds bits the server owns (Music
cape flags 4670-4672 and 8371, the farming tab 4776, the Trawler camera 4814, a Zeah fairy ring
4885). The cache's All Settings structs give each one's text and default:

| Varbit | Setting | Server |
| --- | --- | --- |
| 4137 `music_enableloop` | "Play the last track if no other is available", on by default (live sends 1 at every login) | When a track ends and the area (or Shuffle) has no other track to play, it restarts only when on; off, the music stops. |
| 10078 `music_unlock_text_toggle` | "Music unlock message", shown when 0 | The unlock still happens, without the chat line. |
| 12233 `music_area_mode` | "Music area type": Modern, Classic | Above. |
| 19734 `use_previous_music_mode_on_login` | "Default to area music mode on login", on when 0 | Login resets Shuffle or Single to Area unless the player turned it off. |
| 19737 `use_shuffle_mode_on_manual_music_selection` | "Music mode to use when manually selecting music tracks": Single, Shuffle | A track picked from the list in Area mode switches to that mode; Shuffle and Single stay. |
| 19731 `music_current_playlist` | The playlist in use, 0 All music; the tab's dropdown or All Settings' "Music playlist" | Below. |
| 19736 `dont_update_music_on_playlist_change` | "Update music when changing playlists", on when 0 | Below. |
| 19732, 19733 | Text shadow, which tracks the list shows | The client's own; saved only. |

The client's scripts write the checkboxes (and the playlist, bits 14-17) into varp 19 themselves
and transmit it; `Player.setAudioSetting` saves only the setting bits (`Music.SETTINGS_MASK`), and
the Music plugin sends the varp back with the server's bits as last sent. All Settings' dropdowns
reach the server instead (`settings:option-chosen`), and the Music plugin sets the varbit.

All Settings' music player track colours (locked, unlocked, playing, unavailable: varps 5235,
5236, 5401, 5237) open the colour picker as the quest list colours do, and hold the colour + 1
(0 for the default). "Reset music player text colours" sets all four back to 0.

## Shuffle mode

The mode is varp 18 (`musicplay`): 0 Area, 1 Shuffle, 2 Single. Until the 11 February 2026 update, which
reworked the Music tab, it was 0 manual, 1 area, 2 random. That update came during revision 236, so
date a recording before reading its mode: every one up to revision 235 logs in with 1 for Area, as do the
first of revision 236, and from revision 237 on Area is 0 and not sent.

As captured (rsprox 236/03934, 236/03935): the Area, Shuffle and Single buttons send "You are now
using the area music mode." (shuffle, single) and the mode; switching to Shuffle lets the playing
track finish. Skip Track, in Shuffle mode only, starts another track at once with the default
fades, or none from silence. A Shuffle track ends as an area track does (silence with fade-out speed 20, then the next
two ticks later with zero fades, as captured on a playlist), and the next is a random unlocked,
released track other than the one that ended (`music:shuffle-track`). Shuffle ignores music areas,
though entering one still unlocks its tracks. Ours: Shuffle with nothing playing (at login) starts a track at once.

A fight or scene can be silent in Area mode (track 147). Switched to Shuffle then, a track starts at once, as with nothing
playing. Switched to Single, the last song the player heard comes back, or a random unlocked one when there was none, as
nothing else would end the silence. Ours: every recorded click on the buttons has a song playing, and sends none.

## Single mode

The song plays again as an area track would: silence with fade-out speed 20 at its end, and the song two
ticks later with zero fades (rsprox 241/900125 ticks 2144, 2535, 2537, 2928 and 2930), as the loop setting
allows (ours: every recording has it on). A song playing when Single or Shuffle is chosen keeps its end
(236/03934: started at tick 2704, Single from 2851, ended at 3038).

## Playlists

Three playlists of up to 100 unlocked tracks ("Up to 100 unlocked music tracks can be added to each
of the three playlists", Wiki: Music Player), kept in `Playlists.Music.js` and the varbits
`music_playlist_<1-3>_track_<1-100>` (varps 5239-5388, sent at login). As captured (rsprox
236/03934, 236/03935, 236/03925):

- A list row's ops 3, 4 and 5, and the now-playing text's for the track it shows, add the track to playlist 1, 2 or 3, or remove it when it is there:
  "You've added a track to playlist 1: <col=ff3045>Adventure" ("removed a track from"), in the
  unlock message's chatbox colour. A place holds the track's unlock slot as bank * 100 + bit
  (Adventure, bank 1 bit 0, is 100; 7th Realm, bank 9 bit 29, is 929). Removing leaves the place
  empty, and the next track added takes the first empty place. Ours: a locked track or a full
  playlist is refused without a message.
- The dropdown (slots 1, 3, 5, 7: All music, playlists 1-3) sets `music_current_playlist`. With
  "Update music when changing playlists" on (the default): a playlist switches Area mode to
  Shuffle, and Single mode too unless its track is in the playlist, with the mode's line, then
  starts one of the playlist's tracks (default fades, or none from silence); an empty playlist
  stops the music (track 147, fade-out speed 50, no current track). All music in Shuffle mode
  starts one of every unlocked track and changes nothing in the other modes. With the setting off,
  only the playlist changes.
- Shuffle and Skip Track play from the playlist in use; a one-track playlist plays its track again
  (as the loop setting allows), an empty one plays nothing.
- The Area button returns to All music, unless "Update music when changing playlists" is off.
- All Settings' "Wipe custom music playlist" 1-3 empty that playlist (ours: no message).

Not covered: "Play the default track when entering an area" (19735): neither the cache nor the Wiki
says which of an area's tracks is its default.

## Jingles and fades

As captured (rsprox revs 223-243), a song's fades (fade-out delay and speed, fade-in delay and speed,
in 20 ms client cycles) depend on the song before it. From one song to another they are the MidiSongV2
defaults 0/60/60/0. After silence (track 147), and for the first song of a login, all four are 0.
Silence fades the last song out with 0/50/0/0, 0/20/0/0 when a track has ended, and 0/0/0/0 right
before a jingle or when the music restarts. `PacketSender.sendSong(id, fades?)` without `fades` lets the
session pick them the same way (`PlayerSession.songFades`), with 0/50/0/0 for every silence; area songs
do so too. Fades a plugin names are kept.

Live sends silence with all four fades 0 on the same tick before a jingle (40,277 of 40,282), and the
song again later, without fades: 235/04294 has both at tick 17595 and the song back at 17602. Ours, a
known difference: `sendJingle(id)` sends the session's current track
(`PlayerSession.getCurrentMusicTrack()`) with zero fades before the jingle. The client cuts the track,
plays the jingle and resumes the track itself when the jingle ends; a song packet that arrives meanwhile
is the track to resume. That sounds as live does: in 12 recordings with sound on, live's song comes back
as the jingle ends (86 of 104 jingles; the others were cut short by another jingle or an area change, or
the song came at another moment, and none stayed silent). With the music or master volume at 0 live
mostly sends no song until the next area change, so a muted recording doesn't show when music returns.

The song starts over as the jingle ends, so its length counts from then, as live's does: in 1,060 of 1,060
recorded cases it ended its length and a tick after it came back (rsprox 240/911348 ticks 1502, 1517 and
1793). A jingle with no known length counts from its start.

After a plugin's own silence and a jingle, a song that comes while the jingle plays starts without fades.
Once the jingle has ended the area track is playing again, and the next song has the usual fades (0/60/60/0,
27 of 27; rsprox 240/911378 ticks 5534, 5547 and 5580). A later jingle, such as a level's, then plays over
that track, so the song after it fades in too. `Music.jingleTicks` has the lengths, from
`data/definitions/jingle-lengths.json` (the length field of recorded jingle packets), or else the caller's.
Without either, the next song starts without fades. The client no longer reads the packet's length field.

When the music volume (varp 168) or the master volume (3796) rises from 0 and the other is up, live sends
track 147 (silence) with zero fades on that tick and the current track with zero fades on the next, so
the track starts over. It does so in every music mode: Area (rsprox 237/01141 tick 10188), Shuffle
(236/03925 ticks 220 and 340) and Single (241/900125 tick 2143). With the other volume at 0 it sends
nothing (241/900125 tick 5288). In Area mode the song is the one the client was last sent, as a boss fight or
a scene sends its own over the area's. In a silence live sends the silence and no song: the wait before
a Colosseum wave (237/04119 ticks 7939 to 7964, 238/01221 ticks 5667 to 5676, 238/04122 ticks 20 to 55).
During a jingle the song starts over (237/01156 ticks 22851 to 22853); in the two ticks after a track that
ended nothing is sent and the next one comes on time (227/00239 ticks 2232 to 2234).
`restartMusicAfterVolumeRaised` in `Music.plugin.js` does the same from the `audio:setting-changed`
event that `Player.applyAudioSettingFromClient` announces. Dropping the volume to 0 sends nothing; the
client keeps the track it was asked for while silent and starts it when volume comes back.
