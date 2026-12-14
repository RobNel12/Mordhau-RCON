import { CommandContext, CommandOptionType, SlashCreator } from "slash-create";

import {
    linkIdentity,
    validatePlayFabID,
} from "../../../services/AdminIdentity";
import config, { Role } from "../../../structures/Config";
import SlashCommand from "../../../structures/SlashCommand";
import Watchdog from "../../../structures/Watchdog";
import logger from "../../../utils/logger";

export default class LinkPlayFab extends SlashCommand {
    constructor(creator: SlashCreator, bot: Watchdog, commandName: string) {
        super(creator, bot, {
            name: commandName,
            description:
                "Link your Discord account to your exact PlayFab ID so your admin history is unified",
            options: [
                {
                    name: "playfabid",
                    description:
                        "Your 16-character PlayFab ID (not your player name or Steam ID)",
                    required: true,
                    type: CommandOptionType.STRING,
                },
            ],
            dmPermission: false,
            requiredPermissions: [],
        });
    }

    hasPermission(ctx: CommandContext): string | boolean {
        return ctx.member.roles.some((r) =>
            (config.get("discord.roles") as Role[])
                .filter((role) => role.commands.includes(this.commandName))
                .find((role) => role.Ids.includes(r))
        );
    }

    async run(ctx: CommandContext) {
        await ctx.defer();

        const validation = await validatePlayFabID(
            ctx.options.playfabid as string
        );

        if ("error" in validation) {
            return ctx.send(validation.error);
        }

        const result = linkIdentity({
            discordID: ctx.member.id,
            playFabID: validation.playFabID,
            steamID: validation.steamID,
            name: validation.name,
            by: ctx.member.id,
        });

        if (!result.ok) {
            return ctx.send(
                `That PlayFab ID is already linked to <@${result.existingDiscordID}>. Ask a head admin to relink it with \`/linkadmin\`.`
            );
        }

        const identity = result.identity;

        logger.info(
            "Command",
            `${ctx.member.id} linked Discord account to PlayFab ${identity.playFabID}`
        );

        return ctx.send({
            embeds: [
                {
                    description: [
                        `Linked <@${ctx.member.id}> to **${identity.name}**`,
                        `PlayFabID: \`${identity.playFabID}\``,
                        identity.steamID
                            ? `SteamID: \`${identity.steamID}\``
                            : undefined,
                        result.previous?.playFabID
                            ? `Previous PlayFabID: \`${result.previous.playFabID}\``
                            : undefined,
                        "",
                        "This only maps admin identity. It does not grant or change any Discord permissions.",
                    ]
                        .filter((line) => typeof line !== "undefined")
                        .join("\n"),
                },
            ],
        });
    }
}
