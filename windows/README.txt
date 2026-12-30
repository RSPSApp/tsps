Play TSPS on your own Windows PC
================================

You need Windows 10 (22H2) or 11, 64-bit, about 5 GB of free space and an internet connection.
Nothing else: Setup gets its own copies of Node, Git and Java, and doesn't touch any you have.

1. Put the tsps folder somewhere simple, such as C:\Games\tsps. Not in OneDrive or Program Files.
2. Double-click Setup.cmd. It asks two questions, then takes about 5 minutes on a fast PC and longer
   on a slow one or a slow connection.
3. The game opens in your browser. Choose Existing User and type any name and password: a new name makes
   a new character. Never use your real RuneScape login.

If you used Download ZIP, unpack it first, and don't run Setup from inside the ZIP. Windows may warn
that the file came from the internet. You can read every script here before you choose Run.


The files
---------
Setup            First install. Run it again to repair the game, or to add Quest Helper or RuneLite.
Play             Starts the game and opens your browser. The game keeps running if you close the window.
Play-RuneLite    Starts the game for the RuneLite client (if you added it).
Stop             Saves every character, stops the game and makes a backup. Use it before you switch off.
Update           Gets the newest working version. Your characters and settings stay.
World-Settings   Changes your world: XP rates, name, message of the day, plugins and more.
Backup           Makes a backup now.


Your characters
---------------
They are in server\data\saves. Stop and Update back them up to .windows\backups, with your settings. The
newest 20 are kept there, so copy any you want to keep for good to another folder.

To go back to a backup:
1. Use Stop.
2. In server\data\saves, delete players.sqlite-wal and players.sqlite-shm if they are there.
3. Open the backup's folder, copy the "server" folder in it over the tsps folder's "server" folder, and
   let Windows replace the files.
4. Use Play.


Friends
-------
Only this PC can join your world. To let others in, see "Publish your world" in the main README.md.


Something went wrong?
---------------------
Run Setup again: it repairs most things. If that doesn't help, post the help report that the window
names in the TSPS Discord. It leaves out your passwords and your Windows user name.


Removing it
-----------
Use Stop, copy .windows\backups somewhere if you want your characters, then delete the tsps folder and the
"Play TSPS" shortcut on your Desktop. If you added RuneLite, also uninstall RSProx in Windows Settings.
