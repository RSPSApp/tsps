Play LucidPS on your own computer
==============================

Works on Windows 10 (22H2) or 11 (64-bit Intel or AMD), Linux and Mac. You need about 5 GB of free
space and an internet connection. Setup gets its own copies of Node and Java, and doesn't touch any you
have. On Linux and Mac you also need Git, and some Linux systems lack a small library that Node uses. If
anything is missing, Setup tells you how to get it.

1. Put the tsps folder somewhere simple, such as C:\Games\tsps or your home folder. Not in OneDrive,
   iCloud Drive or Program Files.
2. Open the folder for your system inside "play", and start Setup:
     Windows   play\windows   Double-click Setup.cmd.
     Linux     play/linux     Right-click Setup.sh and choose "Run as a program", or in a terminal:
                              sh play/linux/Setup.sh
     Mac       play/mac       Double-click Setup.command. If macOS blocks it, open Terminal, type "sh "
                              with a space, drag Setup.command into the window and press Return.
                              The other files may need the same the first time.
   It asks a question or two, then takes about 5 minutes on a fast computer and longer on a slow one or a
   slow connection.
3. The game opens in your browser. Choose Existing User and type any name and password: a new name makes
   a new character. Never use your real RuneScape login.

Setup also makes a "Play LucidPS" shortcut: on the Desktop on Windows and Mac, in the apps menu on Linux.
On Linux, right-click it for Stop, Update and World settings.

If you used Download ZIP, unpack it first, and don't run Setup from inside the ZIP. Your computer may
warn that the file came from the internet. You can read every script here before you run it.


The files
---------
Setup            First install. Run it again to repair the game, or to add RuneLite.
Play             Starts the game and opens your browser. The game keeps running if you close the window.
Play-RuneLite    Starts the game for the RuneLite client (if you added it). Not on Mac, where RSProx, the
                 program it needs, doesn't run. On Linux it needs an Intel or AMD processor.
Stop             Saves every character, stops the game and makes a backup. Use it before you switch off.
Update           Gets the newest working version. Your characters and settings stay.
World-Settings   Changes your world: XP rates, name, message of the day, plugins and more.
Backup           Makes a backup now.


Your characters
---------------
They are in server/data/saves. Stop and Update back them up to .tsps/backups, with your settings. The
newest 20 are kept there, so copy any you want to keep for good to another folder.

To go back to a backup:
1. Use Stop.
2. In the tsps folder, open server/data/saves. Delete players.sqlite-wal and players.sqlite-shm if they
   are there.
3. In the backup, open its own server/data/saves. Copy everything in it into the folder from step 2, and
   replace the files that are there. Copy what is inside, never the whole "server" folder: a Mac would
   delete the rest of the game's.
   The backup's other folders hold your settings and add-ons, and go back the same way. The exception is
   "placed npcs and custom items": over a newer version of the game, those files undo what it added.
4. Use Play.


Friends
-------
Only this computer can join your world. To let others in, see "Publish your world" in the main README.md.


Something went wrong?
---------------------
Run Setup again: it repairs most things. If that doesn't help, share the help report that the window
names with the LucidPS maintainer. It leaves out your passwords and your computer's user name.


Removing it
-----------
Use Stop, copy .tsps/backups somewhere if you want your characters, then delete the tsps folder and the
"Play LucidPS" shortcut (on Linux: ~/.local/share/applications/tsps.desktop). If you added RuneLite on
Windows, also uninstall RSProx in Windows Settings.
