import Conf from "conf";
import { subDays } from "date-fns";

import { AdminIdentity } from "../structures/AdminIdentityConfig";
import StatsConfig from "../structures/StatsConfig";
import {
    canonicalAdminKey,
    isPlayFabID,
    resolveAdminSearchIDs,
} from "../utils/AdminIdentity";
import {
    AdminRef,
    findIdentityByAnyID,
    getAllIdentities,
    refreshIdentityName,
    resolveAdminRef,
    resolveAdminSearch,
} from "./AdminIdentity";

const LEDGER_TTL = 10 * 60 * 1000;
const LEDGER_LIMIT = 200;

interface LedgerEntry {
    key: string;
    server: string;
    command: string;
    at: number;
}

interface LedgerConfig {
    pendingBot: LedgerEntry[];
    observedConsole: LedgerEntry[];
}

/**
 * The server-side admin-action webhook can report the same action the bot
 * already recorded when it issued the RCON command. These short-lived tokens
 * let both paths agree on one increment without dropping either surface.
 */
const Ledger = new Conf<LedgerConfig>({
    configName: "adminCommandLedger",
    cwd: "./",
    accessPropertiesByDotNotation: true,
    defaults: {
        pendingBot: [],
        observedConsole: [],
    },
});

export interface AdminUsageRow {
    key: string;
    name: string;
    discordID?: string;
    playFabID?: string;
    steamID?: string;
    searchIDs: string[];
    usages: number;
}

export interface StatsAdminEntry {
    name?: string;
    discordID?: string;
    playFabID?: string;
    steamID?: string;
    servers?: {
        [server: string]: {
            adminActions?: {
                [date: string]: {
                    [command: string]: number;
                };
            };
        };
    };
}

function prune(entries: LedgerEntry[], now: number): LedgerEntry[] {
    return entries
        .filter((entry) => now - entry.at <= LEDGER_TTL)
        .slice(-LEDGER_LIMIT);
}

function consume(
    entries: LedgerEntry[],
    key: string,
    server: string,
    command: string
): boolean {
    const index = entries.findIndex(
        (entry) =>
            entry.key === key &&
            entry.server === server &&
            entry.command === command
    );

    if (index === -1) return false;

    entries.splice(index, 1);
    return true;
}

function saveLedger(pendingBot: LedgerEntry[], observedConsole: LedgerEntry[]) {
    Ledger.set("pendingBot", pendingBot);
    Ledger.set("observedConsole", observedConsole);
}

function increment(
    key: string,
    name: string,
    identity:
        | {
              discordID?: string;
              playFabID?: string;
              steamID?: string;
          }
        | undefined,
    server: string,
    command: string,
    now: number
) {
    const date = new Date(now).toISOString().slice(0, 10);
    const base = `admins.${key}`;

    StatsConfig.set(`${base}.name`, name);

    const discordID = identity?.discordID;
    const playFabID = identity?.playFabID;
    const steamID = identity?.steamID;

    if (discordID) StatsConfig.set(`${base}.discordID`, discordID);
    if (playFabID) StatsConfig.set(`${base}.playFabID`, playFabID);
    if (steamID) StatsConfig.set(`${base}.steamID`, steamID);

    StatsConfig.set(
        `${base}.servers.${server}.adminActions.${date}.${command}`,
        Number(
            StatsConfig.get(
                `${base}.servers.${server}.adminActions.${date}.${command}`,
                0
            )
        ) + 1
    );
}

/**
 * Records an action the bot issued (slash command or in-game RCON command).
 * If the server webhook already reported it, the console observation is
 * consumed instead of counting the action twice.
 */
export function recordAdminCommandUsage(
    admin: AdminRef,
    server: string,
    command: string
) {
    const resolved = resolveAdminRef(admin);
    const identity = findIdentityByAnyID([
        resolved.discordID,
        resolved.ids?.playFabID,
        resolved.ids?.steamID,
        resolved.id,
    ]);
    const key = canonicalAdminKey(
        identity,
        resolved.discordID || resolved.ids?.playFabID || resolved.id
    );
    const name = identity?.name || resolved.name || key;
    const now = Date.now();

    const pendingBot = prune(Ledger.get("pendingBot", []), now);
    const observedConsole = prune(
        Ledger.get("observedConsole", []),
        now
    );

    if (consume(observedConsole, key, server, command)) {
        saveLedger(pendingBot, observedConsole);
        return;
    }

    pendingBot.push({ key, server, command, at: now });
    saveLedger(pendingBot, observedConsole);

    increment(
        key,
        name,
        identity || {
            discordID: resolved.discordID,
            playFabID: isPlayFabID(resolved.ids?.playFabID)
                ? resolved.ids.playFabID
                : undefined,
            steamID: resolved.ids?.steamID,
        },
        server,
        command,
        now
    );
}

/**
 * Records an action reported by the server admin-action webhook. If the bot
 * already recorded the same action, skip it so the counter stays exact.
 */
export function recordConsoleAdminCommandUsage(
    adminID: string,
    adminName: string | undefined,
    server: string,
    command: string
) {
    const resolved = resolveAdminSearch([adminID]);
    const identity =
        resolved.identity && adminName
            ? refreshIdentityName(
                  // resolveAdminSearch only returns registry entries created
                  // by AdminIdentityConfig, which carry the audit fields.
                  resolved.identity as AdminIdentity,
                  adminName
              )
            : resolved.identity;
    const key = canonicalAdminKey(
        identity,
        resolved.discordID || resolved.playFabID || adminID
    );
    const name = identity?.name || adminName || resolved.name || key;
    const now = Date.now();

    const pendingBot = prune(Ledger.get("pendingBot", []), now);
    const observedConsole = prune(
        Ledger.get("observedConsole", []),
        now
    );

    if (consume(pendingBot, key, server, command)) {
        saveLedger(pendingBot, observedConsole);
        return;
    }

    observedConsole.push({ key, server, command, at: now });
    saveLedger(pendingBot, observedConsole);

    increment(
        key,
        name,
        identity || {
            discordID: resolved.discordID,
            playFabID: resolved.playFabID,
            steamID: resolved.steamID,
        },
        server,
        command,
        now
    );
}

export function getAdminUsageRows(options: {
    server: string;
    command: string;
    pastdays: number;
    statsAdmins: { [key: string]: StatsAdminEntry };
}): { rows: AdminUsageRow[]; commands: { server: string; command: string }[] } {
    const identities = getAllIdentities();
    const cutoff = subDays(new Date(), options.pastdays)
        .toISOString()
        .slice(0, 10);
    const rows = new Map<string, AdminUsageRow>();
    const commands = new Set<string>();

    for (const statsKey in options.statsAdmins) {
        const entry = options.statsAdmins[statsKey];
        if (!entry) continue;

        const resolved = resolveAdminSearchIDs(identities, [statsKey]);
        const identity = resolved.identity;
        const key = canonicalAdminKey(
            identity,
            resolved.discordID || resolved.playFabID || statsKey
        );
        const name = identity?.name || entry.name || statsKey;

        let row = rows.get(key);

        if (!row) {
            row = {
                key,
                name,
                discordID: resolved.discordID,
                playFabID: resolved.playFabID,
                steamID: resolved.steamID,
                searchIDs: resolved.ids,
                usages: 0,
            };
            rows.set(key, row);
        } else {
            row.searchIDs = [
                ...new Set([...row.searchIDs, ...resolved.ids]),
            ];
            row.discordID = row.discordID || resolved.discordID;
            row.playFabID = row.playFabID || resolved.playFabID;
            row.steamID = row.steamID || resolved.steamID;
            row.name = row.name || name;
        }

        for (const server in entry.servers || {}) {
            if (options.server !== "all" && server !== options.server)
                continue;

            const actions = entry.servers[server]?.adminActions || {};

            for (const date in actions) {
                if (new Date(date).toISOString().slice(0, 10) < cutoff)
                    continue;

                for (const command in actions[date]) {
                    commands.add(`${server}\u0000${command}`);

                    if (command !== options.command) continue;

                    row.usages += Number(actions[date][command]) || 0;
                }
            }
        }
    }

    return {
        rows: [...rows.values()],
        commands: [...commands].map((entry) => {
            const [server, command] = entry.split("\u0000");
            return { server, command };
        }),
    };
}

export function getAdminUsageRow(
    adminID: string,
    name?: string
): AdminUsageRow {
    const resolved = resolveAdminSearch([adminID]);
    const identity = resolved.identity;
    const key = canonicalAdminKey(
        identity,
        resolved.discordID || resolved.playFabID || adminID
    );

    return {
        key,
        name: identity?.name || name || resolved.playFabID || adminID,
        discordID: resolved.discordID,
        playFabID: resolved.playFabID,
        steamID: resolved.steamID,
        searchIDs: resolved.ids,
        usages: 0,
    };
}
