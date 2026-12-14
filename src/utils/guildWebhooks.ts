export interface GuildIdentity {
    id: string;
    name: string;
}

export interface GuildWebhookFailure<G extends GuildIdentity> {
    guild: G;
    error: unknown;
}

export interface GuildWebhookCollection<G extends GuildIdentity, W> {
    webhooks: W[];
    failures: GuildWebhookFailure<G>[];
}

/**
 * Fetches webhooks for each guild independently and reports failures per
 * guild instead of rejecting as a whole. A guild where the bot lacks the
 * Manage Webhooks permission (Discord 50013) therefore never prevents the
 * webhooks of other guilds from being collected.
 *
 * Pure: no logging, no retries, no Discord calls besides the provided fetch.
 */
export async function collectGuildWebhooks<G extends GuildIdentity, W>(
    guilds: G[],
    fetchWebhooks: (guild: G) => Promise<W[]>
): Promise<GuildWebhookCollection<G, W>> {
    const results = await Promise.all(
        guilds.map(async (guild) => {
            try {
                return {
                    ok: true as const,
                    guild,
                    webhooks: await fetchWebhooks(guild),
                };
            } catch (error) {
                return { ok: false as const, guild, error };
            }
        })
    );

    const webhooks: W[] = [];
    const failures: GuildWebhookFailure<G>[] = [];

    for (const result of results) {
        if (result.ok) {
            webhooks.push(...result.webhooks);
        } else {
            failures.push({ guild: result.guild, error: result.error });
        }
    }

    return { webhooks, failures };
}
