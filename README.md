<h1 align="center">
    Mordhau RCON
    <br />
</h1>

<h4 align="center">RCON, Moderation, Logging and Modular.</h4>

<p align="center">
  <a href="#overview">Overview</a>
  •
  <a href="#prerequisites">Prerequisites</a>
  •
  <a href="#installation">Installation</a>
  •
  <a href="#migration">Migration</a>
  •
  <a href="#ingame-commands">Ingame Commands</a>
  •
  <a href="#to-do">To Do</a>
  •
  <a href="#author">Author</a>
  •
  <a href="#contributing">Contributing</a> 
  •
  <a href="#license">License</a>
</p>

## Overview

A Discord bot that utilizes RCON for the Mordhau server and logs punishments with extra features. It makes use of [Slash Commands](https://discord.com/developers/docs/interactions/slash-commands) and has in-game commands. As this is version 2 of AssaultLine's [Mordhau Ban Logger](https://github.com/academy-gaming/mordhaubanlogger) a migration feature has been added. The bot is semi-configurable, some features can be toggled on, off, or customized (like killstreaks). The bot is self-hosted so you need to host the bot on your server.

### Features

-   Per-server punishments saving (You can customize each server to save specific punishment types or just disable it altogether)
-   Sync server punishments (Default: false)
-   Per-server in-game commands specification (You can choose which commands are available in-game)
-   Per discord role slash commands access (You can choose which commands are available for each role, multiple roles can have the same permissions)
-   Global punishments (Servers can be set to ignore global punishments)
-   Killstreaks (You can toggle this feature, as well as a toggle to count bot kills for each server and customize it, for each kill threshold with its message. The available variables are `{name}` and `{kills}`)
-   Automod (Fully customizable, you can also change the profane words list by configuring `bannedWords.json`. The available variables are `{name}` and `{words}`)
-   Admin list saving/rollback (Toggleable feature with notifying only mode)
-   Auto Update (The bot will automatically download and overwrite files as well as auto restart the bot, it's a good idea to check out the patch notes and change `config.json` to match the structure of `example.config.json` (not a requirement as the bot has own config system that has values to fall back to))
-   Warn system (Acts like automod infraction threshold system with a reset after duration (in minutes, default is 1 month). The available variables are `{name}`, `{currentWarns}` and `{maxWarns}` )
-   Teleport system (Dynamically add/remove/edit teleport locations, default: no locations provided)
-   Server status (You do not have to enable `bAdvertiseServerViaSteam` to show server stats, if you use DiscordGSM you have to enable it)
-   Map vote (Works like RTV, Rock The Vote. Enabling the feature will enable the `votemap [map number]` (map number is ignored until the map list message pops up) and `cancelmapvote` (for admins) commands)
-   Admin list command (the ability to see all the admins with when they last played and total playtime past any amount of days, default: 14 days)

### Notices

You can only have a maximum of 25 servers (not that you will have that many) as this is a limitation of Discord\'s Slash Commands.

Invite your bot using the link (replace "\<bot ID\>" with your bot ID): https://discord.com/api/oauth2/authorize?client_id=<bot ID\>&permissions=536947728&scope=bot%20applications.commands

The auto-updater will download, install all dependencies, build and migrate configs automatically when there's an update available, the only thing you should do is make sure the settings in the `config` files fit your preferences.

To see your coordinates then use `ShowDebug PHYSICS` and look at the left side where it says location and to disable the view use `ShowDebug`

#### Commands

##### Discord

For setting discord role commands access

```
admins
teleportadd
teleportremove
teleportedit
ban
banned
chatlog
deletehistory
deletepunishment
globalban
globalmute
globalunban
globalunmute
history
kick
mute
rename
kill
say
unban
unmute
warn
unwarn
addadmin
removeadmin
globaladdadmin
globalremoveadmin
linkadmin
linkplayfab
rcon
update
```

#### Admin identity linking

Admin history and admin-command usage are keyed by one canonical admin
identity. A Discord user can be linked to exactly one PlayFab ID (plus its
Steam ID and in-game name). Registration only maps identity: it never grants,
changes, or implies Discord moderation permissions. Access still comes from
the `discord.roles` command lists.

| Command | Who can run it | What it does |
| ------- | -------------- | ------------ |
| `/linkplayfab playfabid:<id>` | Roles with `linkplayfab` in their `commands` list | Links the caller's Discord user to the exact 16-character PlayFab ID. Refuses a PlayFab ID already linked to another Discord user. |
| `/linkadmin member:<@user> playfabid:<id> [force]` | Roles with `linkadmin` in their `commands` list (head admins) | Links or relinks any member. `force:true` moves a PlayFab ID from another Discord user and records the previous owner. |

The supplied value must be an exact PlayFab ID, validated through PlayFab.
Player names and Steam IDs are rejected because names are not unique. The
registry is stored in `adminIdentities.json` (ignored by git) with the in-game
name, Steam ID when resolvable, who linked or relinked it, when, and the
previous value. Names are refreshed from normal PlayFab lookups. Relinks keep
the old PlayFab/Steam IDs as aliases so older records stay findable.

`/history type:Admin` accepts a Discord ID, PlayFab ID, Steam ID, or a legacy
`Name (ID)` string and returns one history across Discord and game-server
actions. `/adminactions` and `/admins` aggregate the same canonical identity,
so one admin appears once even when both a PlayFab-keyed and a Discord-keyed
entry exist. Legacy records are matched by parsing the trailing ID out of the
`admin` string; no migration is required.

If you want structured `adminIdentity` fields on existing Mongo punishment
documents, run the optional idempotent backfill after building:

```
npm run migrate:admin-identity
# or: node dist/migration/backfillAdminIdentity.js
```

The backfill only adds fields; it never rewrites the legacy `admin` string.

##### Ingame

Which commands are available in-game

```
timeleft
killstreak
requestadmin
topkillstreak
ban
kick
mute
unban
unmute
warn
unwarn
kill
```

## Prerequisites

-   [Node.js](https://nodejs.org/) (preferably the latest LTS version).
-   You need to create a MongoDB cluster, you can get one free on MongoDB Atlas, follow the [official guide](https://docs.atlas.mongodb.com/getting-started/) from part 1 to part 4.
-   [Steam API Key](https://steamcommunity.com/dev/apikey).
-   Setup RCON on the Mordhau server.

## Installation

1. Clone the repository
2. Copy `example.config.json` file as `config.json` and edit the settings
3. Install the required dependencies: `npm install` or `yarn install`
4. Build the bot: `npm run build` or `yarn build`
5. Start the bot: `npm run start` or `yarn start`
   5.1 (Recommended step) Start the bot with PM2 instead: `pm2 start pm2.json` (PM2 is the only supported process manager for Auto Update restart, others have not been tested, but if it fails it will just send a console log message every 5 minutes notifying the bot has been updated but needs a manual restart)

### Required Discord permission

The bot needs the **Manage Webhooks** permission in every Discord server (guild) whose log channels it should use. The invite link above already requests it, but it can be removed from the bot's role afterwards.

Without this permission Discord rejects the webhook lookup with `DiscordRESTError [50013]: Missing Permissions` on startup. The bot then skips only that server: its log channels stay inactive until the permission is granted, while servers on other guilds and the RCON connection keep working. Grant it by re-inviting the bot with the link above or by enabling **Manage Webhooks** for the bot's role in Server Settings → Roles.

## Migration

To migrate from the [Mordhau Ban Logger](https://github.com/academy-gaming/mordhaubanlogger) copy-paste the save folder to `dist/migration` (maybe change the files' name to the new desired server name, note: all underscores ("\_") becomes spaces (" ")) and run `npm run migrate` or `yarn migrate`

## Ingame Commands

`<>` - Required
`[]` - Optional

### General

| Command           | Description                          | Usage                    | Example              |
| ----------------- | ------------------------------------ | ------------------------ | -------------------- |
| Killstreak        | Get a player's killstreak            | killstreak [player name] | killstreak Schweppes |
| HighestKillstreak | Get the current match top killstreak | highestkillstreak        | highestkillstreak    |
| RequestAdmin      | Request for a admin                  | requestadmin [message]   | requestadmin FFA!    |

### Admin

| Command | Description     | Usage                                                            | Example                                   |
| ------- | --------------- | ---------------------------------------------------------------- | ----------------------------------------- |
| Ban     | Ban a player    | ban <player name/id> [--duration/-d number] [--reason/-r string] | ban Schweppes --duration 100 --reason FFA |
| Kick    | Kick a player   | kick <player name/id> [--reason/-r string]                       | kick Schweppes --reason FFA               |
| Mute    | Mute a player   | mute <player name/id> [--duration/-d number]                     | mute Schweppes --duration 100             |
| Unban   | Unban a player  | unban <player id>                                                | unban Schweppes                           |
| Unmute  | Unmute a player | unmute <player name/id>                                          | unmute Schweppes                          |
| Warn    | Warn a player   | warn <player name/id>                                            | warn Schweppes                            |

## To Do

-   [x] Fix global punishment commands to use one embed and one database documents
-   [x] Global addadmin/removeadmin commands
-   [x] Clear system for players and admins
-   [x] Add confirmation system, like reactions for global and clear system
-   [x] Make admin list saving/rollback toggleable as well as only notify mode
-   [x] Make automod customizable
-   [x] Make punishments_id allow multiple ids for punishments deletion
-   [x] Each server has its log channels with id instead of webhook URL

## Author

**Tom Beijner**

-   GitHub: [@Tom-Beijner](https://github.com/Tom-Beijner)
-   LinkedIn: [@Tom-Beijner](https://www.linkedin.com/in/tom-beijner/)

## Contributing

Contributions, issues, and feature requests are welcome!
Feel free to check [issues page](https://github.com/Tom-Beijner/Mordhau-RCON/issues).

## Show your support

Please ⭐️ this repository if this project helped you!

## License

Copyright © 2021 [Tom Beijner AKA Schweppes](https://tombeijner.com).
This project is [MIT](https://github.com/Tom-Beijner/Mordhau-RCON/blob/master/LICENSE) licensed.
