import { CommandContext, CommandOptionType, SlashCreator } from "slash-create";

import {
    linkIdentity,
    validatePlayFabID,
} from "../../../services/AdminIdentity";
import config, { Role } from "../../../structures/Config";
import SlashCommand from "../../../structures/SlashCommand";
import Watchdog from "../../../structures/Watchdog";
import { isDiscordID } from "../../../utils/AdminIdentity";
import logger from "../../../utils/logger";

export default class LinkAdmin extends SlashCommand {
    constructor(creator: SlashCreator, bot: Watchdog, commandName: string) {
        super(creator, bot, {
            name: commandName,
            description:
                "Head-admin only: link or relink a Discord member to an exact PlayFab ID",
            options: [
                {
                    name: "member",
                    description: "Discord member to link",
                    required: true,
                    type: CommandOptionType.USER,
                },
                {
                    name: "playfabid",
                    description:
                        "Exact 16-character PlayFab ID (not a player name or Steam ID)",
                    required: true,
                    type: CommandOptionType.STRING,
                },
                {
                    name: "force",
                    description:
                        "Move this PlayFab ID from another Discord user (head admin relink)",
                    required: false,
                    type: CommandOptionType.BOOLEAN,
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

        const memberID = ctx.options.member as string;
        const force = Boolean(ctx.options.force);

        if (!isDiscordID(memberID)) {
            return ctx.send("Invalid Discord member provided.");
        }

        const validation = await validatePlayFabID(
            ctx.options.playfabid as string
        );

        if ("error" in validation) {
            return ctx.send(validation.error);
        }

        const result = linkIdentity({
            discordID: memberID,
            playFabID: validation.playFabID,
            steamID: validation.steamID,
            name: validation.name,
            by: ctx.member.id,
            force,
        });

        if (!result.ok) {
            return ctx.send(
                `That PlayFab ID is already linked to <@${result.existingDiscordID}>. Re-run with \`force:true\` to move it.`
            );
        }

        const identity = result.identity;

        logger.info(
            "Command",
            `${ctx.member.id} linked Discord member ${memberID} to PlayFab ${identity.playFabID}${force ? " (forced)" : ""}`
        );

        return ctx.send({
            embeds: [
                {
                    description: [
                        `Linked <@${memberID}> to **${identity.name}**`,
                        `PlayFabID: \`${identity.playFabID}\``,
                        identity.steamID
                            ? `SteamID: \`${identity.steamID}\``
                            : undefined,
                        result.previous?.playFabID
                            ? `Previous PlayFabID: \`${result.previous.playFabID}\``
                            : undefined,
                        result.previous?.discordID &&
                        result.previous.discordID !== memberID
                            ? `Previous Discord: <@${result.previous.discordID}>`
                            : undefined,
                        result.movedFrom
                            ? `Moved from <@${result.movedFrom}>`
                            : undefined,
                        `Linked by <@${ctx.member.id}>`,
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
