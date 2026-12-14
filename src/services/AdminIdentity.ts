import AdminIdentityConfig, {
    AdminIdentity,
    AdminIdentityAuditEntry,
    AdminIdentityPrevious,
} from "../structures/AdminIdentityConfig";
import {
    AdminIdentityFields,
    ResolvedAdminIdentity,
    buildAdminIdentityFields,
    canonicalAdminKey,
    findIdentity,
    isDiscordID,
    isPlayFabID,
    isSteamID,
    normalizePlayFabID,
    parseLegacyAdmin,
    resolveAdminSearchIDs,
} from "../utils/AdminIdentity";
import { SteamID64 } from "../utils/PlayerID";
import { LookupPlayer } from "./PlayFab";

export type { ResolvedAdminIdentity } from "../utils/AdminIdentity";

const AUDIT_LIMIT = 500;

export interface AdminRef {
    ids: { playFabID: string; steamID?: string };
    id: string;
    name?: string;
    discordID?: string;
}

export interface LinkIdentityResult {
    ok: boolean;
    error?: "playFabTaken";
    existingDiscordID?: string;
    identity?: AdminIdentity;
    previous?: AdminIdentityPrevious;
    movedFrom?: string;
}

function getAdmins(): { [discordID: string]: AdminIdentity } {
    return (AdminIdentityConfig.get("admins", {}) || {}) as {
        [discordID: string]: AdminIdentity;
    };
}

function saveAdmins(admins: { [discordID: string]: AdminIdentity }) {
    AdminIdentityConfig.set("admins", admins);
}

function appendAudit(entry: AdminIdentityAuditEntry) {
    const audit = (
        (AdminIdentityConfig.get("audit", []) || []) as AdminIdentityAuditEntry[]
    ).slice(-(AUDIT_LIMIT - 1));
    audit.push(entry);
    AdminIdentityConfig.set("audit", audit);
}

export function getAllIdentities(): AdminIdentity[] {
    return Object.values(getAdmins()).filter(
        (identity) => identity && identity.discordID && identity.playFabID
    );
}

export function getIdentityByDiscordID(
    discordID: string
): AdminIdentity | undefined {
    if (!isDiscordID(discordID)) return undefined;
    return getAdmins()[discordID];
}

export function getIdentityByPlayFabID(
    playFabID: string
): AdminIdentity | undefined {
    if (!isPlayFabID(playFabID)) return undefined;
    const normalized = normalizePlayFabID(playFabID);

    return getAllIdentities().find(
        (identity) => normalizePlayFabID(identity.playFabID) === normalized
    );
}

export function getIdentityBySteamID(
    steamID: string
): AdminIdentity | undefined {
    return getAllIdentities().find((identity) => identity.steamID === steamID);
}

export function findIdentityByAnyID(
    ids: (string | undefined | null)[]
): AdminIdentity | undefined {
    return findIdentity(getAllIdentities(), ids) as AdminIdentity | undefined;
}

export function resolveAdminSearch(
    inputIDs: (string | undefined | null)[]
): ResolvedAdminIdentity {
    return resolveAdminSearchIDs(getAllIdentities(), inputIDs);
}

export function getCanonicalAdminKey(
    identity: AdminIdentity | undefined,
    fallback: string
): string {
    return canonicalAdminKey(identity, fallback);
}

export function refreshIdentityName(
    identity: AdminIdentity,
    name?: string
): AdminIdentity {
    if (!name || name === identity.name) return identity;

    const admins = getAdmins();
    const updated: AdminIdentity = {
        ...identity,
        name,
        nameUpdatedAt: Date.now(),
    };

    admins[identity.discordID] = updated;
    saveAdmins(admins);

    return updated;
}

/**
 * Normalises an acting admin to the canonical identity. Linked Discord users
 * gain their PlayFab/Steam IDs; console-only admins keep their PlayFab ID.
 * Unlinked Discord users stay Discord-only, but are still recorded as a
 * structured discordID so their history can be found.
 */
export function resolveAdminRef(admin: AdminRef): AdminRef {
    const candidateIDs = [
        admin.discordID,
        admin.id,
        admin.ids?.playFabID,
        admin.ids?.steamID,
    ].filter((id): id is string => typeof id === "string" && id.length > 0);

    const identity = findIdentityByAnyID(candidateIDs);

    if (identity) {
        const incomingPlayFabID = candidateIDs.find((id) =>
            isPlayFabID(id)
        );
        const refreshed =
            incomingPlayFabID &&
            normalizePlayFabID(incomingPlayFabID) ===
                normalizePlayFabID(identity.playFabID)
                ? refreshIdentityName(identity, admin.name)
                : identity;

        return {
            ids: {
                playFabID: refreshed.playFabID,
                steamID: refreshed.steamID,
            },
            id: refreshed.playFabID,
            name: refreshed.name || admin.name,
            discordID: refreshed.discordID,
        };
    }

    const fields = buildAdminIdentityFields(admin);

    return {
        ids: {
            playFabID: fields.playFabID || admin.ids?.playFabID || admin.id,
            steamID: fields.steamID || admin.ids?.steamID,
        },
        id: fields.playFabID || admin.id,
        name: admin.name,
        discordID: fields.discordID,
    };
}

export function buildAdminFields(admin: AdminRef): AdminIdentityFields {
    return buildAdminIdentityFields(admin);
}

export function adminRefFromDiscord(
    discordID: string,
    name: string
): AdminRef {
    return {
        ids: { playFabID: discordID },
        id: discordID,
        name,
        discordID,
    };
}

/**
 * Resolves a slash command argument that may be a Discord ID, PlayFab ID,
 * Steam ID or a legacy `Name (ID)` string. If the argument is not an ID, the
 * existing PlayFab lookup is used as a fallback.
 */
export async function resolveAdminInput(
    input: string
): Promise<ResolvedAdminIdentity> {
    const trimmed = (input || "").trim();
    const legacy = parseLegacyAdmin(trimmed);
    const candidate = legacy?.id || trimmed;
    const isExactID =
        isDiscordID(candidate) ||
        isPlayFabID(candidate) ||
        isSteamID(candidate) ||
        Boolean(SteamID64(candidate));

    let resolved: ResolvedAdminIdentity = isExactID
        ? resolveAdminSearch([candidate])
        : { ids: [] };

    if (!resolved.ids.length) {
        const player = await LookupPlayer(candidate);
        if (player?.id) {
            resolved = resolveAdminSearch([
                player.ids.playFabID,
                player.ids.steamID,
            ]);
        }
    }

    if (!resolved.name && legacy?.name) resolved.name = legacy.name;

    return resolved;
}

/**
 * Resolves a linked Discord/PlayFab/Steam ID to a player-shaped object. Used
 * by admin-management commands that previously only accepted PlayFab IDs.
 */
export function resolveLinkedPlayer(
    input: string
):
    | {
          ids: { playFabID: string; steamID: string };
          id: string;
          name?: string;
      }
    | undefined {
    const resolved = resolveAdminSearch([input]);
    if (!resolved.identity) return undefined;

    return {
        ids: {
            playFabID: resolved.identity.playFabID,
            steamID: resolved.identity.steamID || "",
        },
        id: resolved.identity.playFabID,
        name: resolved.identity.name,
    };
}

export async function validatePlayFabID(
    input: string
): Promise<
    | { ok: true; playFabID: string; steamID?: string; name: string }
    | { ok: false; error: string }
> {
    const trimmed = (input || "").trim();

    if (!isPlayFabID(trimmed)) {
        return {
            ok: false,
            error:
                "A PlayFab ID must be exactly 16 hexadecimal characters. Player names and Steam IDs are not accepted.",
        };
    }

    const player = await LookupPlayer(trimmed);

    if (!player?.id || !isPlayFabID(player.id)) {
        return {
            ok: false,
            error: "No PlayFab account was found for that ID.",
        };
    }

    const playFabID = normalizePlayFabID(player.id);

    if (playFabID !== normalizePlayFabID(trimmed)) {
        return {
            ok: false,
            error: "That ID did not resolve to the exact PlayFab account.",
        };
    }

    return {
        ok: true,
        playFabID,
        steamID: player.ids?.steamID,
        name: player.name || playFabID,
    };
}

/**
 * Links or relinks one Discord user to one PlayFab ID. A PlayFab ID already
 * owned by another Discord user is only moved when `force` is set by a head
 * admin. Every change is audited with the actor, timestamp and previous value.
 */
export function linkIdentity(params: {
    discordID: string;
    playFabID: string;
    steamID?: string;
    name: string;
    by: string;
    force?: boolean;
    now?: number;
}): LinkIdentityResult {
    const admins = getAdmins();
    const now = params.now || Date.now();
    const playFabID = normalizePlayFabID(params.playFabID);

    const target = getAllIdentities().find(
        (identity) =>
            normalizePlayFabID(identity.playFabID) === playFabID
    );

    if (target && target.discordID !== params.discordID && !params.force) {
        return {
            ok: false,
            error: "playFabTaken",
            existingDiscordID: target.discordID,
        };
    }

    const existing = admins[params.discordID];

    const previous: AdminIdentityPrevious | undefined = existing
        ? {
              discordID: existing.discordID,
              playFabID: existing.playFabID,
              steamID: existing.steamID,
              name: existing.name,
          }
        : target
        ? {
              discordID: target.discordID,
              playFabID: target.playFabID,
              steamID: target.steamID,
              name: target.name,
          }
        : undefined;

    const aliases = new Set<string>([
        ...(existing?.aliases || []),
        ...(target?.aliases || []),
    ]);

    if (existing?.playFabID) aliases.add(existing.playFabID);
    if (existing?.steamID) aliases.add(existing.steamID);
    if (target?.playFabID) aliases.add(target.playFabID);
    if (target?.steamID) aliases.add(target.steamID);

    aliases.delete(playFabID);
    if (params.steamID) aliases.delete(params.steamID);

    const movedFrom =
        target && target.discordID !== params.discordID
            ? target.discordID
            : undefined;

    if (movedFrom) delete admins[movedFrom];

    const identity: AdminIdentity = {
        discordID: params.discordID,
        playFabID,
        steamID: params.steamID,
        name: params.name,
        linkedBy: existing?.linkedBy || params.by,
        linkedAt: existing?.linkedAt || now,
        updatedBy: params.by,
        updatedAt: now,
        ...(previous && { previous }),
        aliases: [...aliases],
    };

    admins[params.discordID] = identity;
    saveAdmins(admins);

    appendAudit({
        at: now,
        by: params.by,
        action: existing ? "relink" : "link",
        discordID: params.discordID,
        playFabID,
        steamID: params.steamID,
        name: params.name,
        previous,
        movedFrom,
    });

    return {
        ok: true,
        identity,
        previous,
        movedFrom,
    };
}
