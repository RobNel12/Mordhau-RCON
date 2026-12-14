export interface AdminIdentityRecord {
    discordID: string;
    playFabID: string;
    steamID?: string;
    name?: string;
    aliases?: string[];
}

export interface AdminIdentityFields {
    discordID?: string;
    playFabID?: string;
    steamID?: string;
    name?: string;
}

export interface ResolvedAdminIdentity {
    identity?: AdminIdentityRecord;
    ids: string[];
    discordID?: string;
    playFabID?: string;
    steamID?: string;
    name?: string;
}

const DISCORD_ID = /^\d{17,20}$/;
const PLAYFAB_ID = /^[0-9A-Fa-f]{16}$/;
const STEAM_ID = /^7656119\d{10}$/;

export function isDiscordID(id: string): boolean {
    return typeof id === "string" && DISCORD_ID.test(id.trim());
}

export function isPlayFabID(id: string): boolean {
    return typeof id === "string" && PLAYFAB_ID.test(id.trim());
}

export function isSteamID(id: string): boolean {
    return typeof id === "string" && STEAM_ID.test(id.trim());
}

export function normalizePlayFabID(id: string): string {
    return id.trim().toUpperCase();
}

/**
 * Parses the legacy punishment admin display string, which is
 * `Name (ID)`. The ID can be a PlayFab hex ID or a Discord snowflake.
 */
export function parseLegacyAdmin(
    admin: string
): { name: string; id: string } | null {
    if (typeof admin !== "string") return null;

    const match = /^(.*?)\s*\(([^()]+)\)\s*$/.exec(admin.trim());
    if (!match) return null;

    const name = match[1].trim();
    const id = match[2].trim();

    if (!name || !id) return null;

    return { name, id };
}

export function identityIDs(identity: AdminIdentityRecord): string[] {
    return [
        ...new Set(
            [
                identity.discordID,
                identity.playFabID,
                identity.steamID,
                ...(identity.aliases || []),
            ].filter((id) => typeof id === "string" && id.length > 0)
        ),
    ];
}

export function findIdentity(
    identities: AdminIdentityRecord[],
    ids: (string | undefined | null)[]
): AdminIdentityRecord | undefined {
    const wanted = new Set(
        ids
            .filter((id): id is string => typeof id === "string")
            .map((id) => id.trim())
            .filter(Boolean)
    );

    if (!wanted.size) return undefined;

    const wantedPlayFab = new Set(
        [...wanted].filter(isPlayFabID).map(normalizePlayFabID)
    );

    return identities.find((identity) =>
        identityIDs(identity).some(
            (id) =>
                wanted.has(id) ||
                (isPlayFabID(id) &&
                    wantedPlayFab.has(normalizePlayFabID(id)))
        )
    );
}

/**
 * Resolves any mix of Discord, PlayFab and Steam IDs to one identity and the
 * complete set of IDs that identity has used. Aliases keep records created
 * before a relink findable without rewriting history.
 */
export function resolveAdminSearchIDs(
    identities: AdminIdentityRecord[],
    inputIDs: (string | undefined | null)[]
): ResolvedAdminIdentity {
    const cleaned = [
        ...new Set(
            inputIDs
                .filter((id): id is string => typeof id === "string")
                .map((id) => id.trim())
                .filter(Boolean)
                .map((id) => (isPlayFabID(id) ? normalizePlayFabID(id) : id))
        ),
    ];

    const identity = findIdentity(identities, cleaned);
    const ids = new Set(cleaned);

    if (identity) identityIDs(identity).forEach((id) => ids.add(id));

    const all = [...ids];

    return {
        identity,
        ids: all,
        discordID: identity?.discordID || all.find(isDiscordID),
        playFabID: identity?.playFabID || all.find(isPlayFabID),
        steamID: identity?.steamID || all.find(isSteamID),
        name: identity?.name,
    };
}

export function canonicalAdminKey(
    identity: AdminIdentityRecord | undefined,
    fallback: string
): string {
    return identity?.discordID || identity?.playFabID || fallback;
}

/**
 * Builds the structured admin fields persisted next to the legacy display
 * string. IDs that are not the expected shape are deliberately omitted.
 */
export function buildAdminIdentityFields(input: {
    id?: string;
    ids?: { playFabID?: string; steamID?: string };
    discordID?: string;
    name?: string;
}): AdminIdentityFields {
    const playFabID = [input.ids?.playFabID, input.id].find(
        (id): id is string => typeof id === "string" && isPlayFabID(id)
    );
    const steamID =
        input.ids?.steamID ||
        [input.id].find(
            (id): id is string => typeof id === "string" && isSteamID(id)
        );
    const discordID =
        input.discordID ||
        [input.id, input.ids?.playFabID].find(
            (id): id is string => typeof id === "string" && isDiscordID(id)
        );

    return {
        ...(discordID && { discordID }),
        ...(playFabID && { playFabID: normalizePlayFabID(playFabID) }),
        ...(steamID && { steamID }),
        ...(input.name && { name: input.name }),
    };
}
