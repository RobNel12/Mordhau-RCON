import config from "../structures/Config";
import Database from "../structures/Database";
import { getAllIdentities } from "../services/AdminIdentity";
import {
    isDiscordID,
    isPlayFabID,
    isSteamID,
    normalizePlayFabID,
    parseLegacyAdmin,
    resolveAdminSearchIDs,
} from "../utils/AdminIdentity";

/**
 * Adds structured `adminIdentity` fields to existing punishment records.
 * The legacy `admin` string is never changed, and read-time matching already
 * works without this backfill. Safe to run more than once.
 */
(async function main() {
    const database = new Database({
        host: config.get("database.host"),
        database: config.get("database.database"),
        username: config.get("database.username"),
        password: config.get("database.password"),
    });

    await database.connect();

    const identities = getAllIdentities();
    const cursor = database.Logs.find({
        $or: [{ adminIdentity: { $exists: false } }, { adminIdentity: null }],
    }).cursor();

    let scanned = 0;
    let updated = 0;

    for await (const log of cursor) {
        scanned++;

        const parsed = parseLegacyAdmin(log.admin || "");
        const resolved = resolveAdminSearchIDs(
            identities,
            parsed ? [parsed.id] : []
        );

        const playFabID =
            resolved.playFabID ||
            (parsed && isPlayFabID(parsed.id)
                ? normalizePlayFabID(parsed.id)
                : undefined);
        const steamID =
            resolved.steamID ||
            (parsed && isSteamID(parsed.id) ? parsed.id : undefined);
        const discordID =
            resolved.discordID ||
            (parsed && isDiscordID(parsed.id) ? parsed.id : undefined);
        const name = resolved.name || parsed?.name;

        const adminIdentity = {
            ...(discordID && { discordID }),
            ...(playFabID && { playFabID }),
            ...(steamID && { steamID }),
            ...(name && { name }),
        };

        if (!Object.keys(adminIdentity).length) continue;

        const result = await database.Logs.updateOne(
            {
                _id: log._id,
                $or: [
                    { adminIdentity: { $exists: false } },
                    { adminIdentity: null },
                ],
            },
            { $set: { adminIdentity } }
        );

        if (result.nModified) updated++;

        if (scanned % 1000 === 0)
            console.log(
                `Scanned ${scanned} records, updated ${updated} admin identities`
            );
    }

    console.log(
        `Done: scanned ${scanned} records, updated ${updated} admin identities`
    );

    await database.close();
    process.exit(0);
})();
