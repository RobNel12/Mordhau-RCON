import Chart from "chart.js";
import { ChartJSNodeCanvas } from "chartjs-node-canvas";
import { subDays } from "date-fns";
import { ObjectId } from "mongodb";
import pluralize from "pluralize";
import { CommandContext, CommandOptionType, SlashCreator } from "slash-create";
import {
    AdminUsageRow,
    StatsAdminEntry,
    getAdminUsageRow,
    getAdminUsageRows,
} from "../../../services/AdminCommandStats";
import { LookupPlayer } from "../../../services/PlayFab";
import config from "../../../structures/Config";
import SlashCommand from "../../../structures/SlashCommand";
import StatsConfig from "../../../structures/StatsConfig";
import Watchdog from "../../../structures/Watchdog";

const chartJSNodeCanvas = new ChartJSNodeCanvas({
    width: 1920,
    height: 1080,
    backgroundColour: "#36393e",
    plugins: {
        requireLegacy: ["chartjs-plugin-datalabels"],
    },
});

Chart.defaults.color = "#fff";
// Chart.defaults.font = {
// family: "sans-serif",
// size: 16,
// };

export default class AdminActions extends SlashCommand {
    constructor(creator: SlashCreator, bot: Watchdog, commandName: string) {
        super(creator, bot, {
            name: commandName,
            description: "Show admin actions by command in a chart",
            options: [
                {
                    name: "server",
                    description:
                        "Receive the list of activities from a specific server",
                    required: true,
                    type: CommandOptionType.STRING,
                    choices: [{ name: "all" }, ...config.get("servers")].map(
                        (server) => ({
                            name: server.name,
                            value: server.name,
                        })
                    ),
                },
                {
                    name: "command",
                    description: "Admin command to show",
                    required: true,
                    type: CommandOptionType.STRING,
                },
                {
                    name: "pastdays",
                    description: "The amount of playtime days to count",
                    required: false,
                    type: CommandOptionType.INTEGER,
                },
            ],
        });
    }

    async run(ctx: CommandContext) {
        await ctx.defer();

        const options = {
            server: ctx.options.server as string,
            command: (ctx.options.command as string).toLowerCase(),
            pastdays: (ctx.options.pastdays as number) || 14,
        };

        if (options.pastdays < 1) {
            return ctx.send("The amount of days to count must be at least 1");
        }

        try {
            // Send a message with defer
            ctx.send("Fetching data...");

            let adminList: string[] = [];

            if (options.server !== "all") {
                var server = this.bot.servers.get(options.server);
                if (!server) {
                    return ctx.editOriginal(
                        `Server not found, existing servers are: ${[
                            ...this.bot.servers.keys(),
                        ].join(", ")}`
                    );
                }
                if (!server.rcon.connected || !server.rcon.authenticated) {
                    return ctx.editOriginal(
                        `Not ${
                            !server.rcon.connected
                                ? "connected"
                                : "authenticated"
                        } to server`
                    );
                }

                adminList = await server.rcon.getAdmins();
            } else adminList = await this.bot.rcon.getAdmins();

            const currentDate = new Date().toISOString().slice(0, 10);
            // StatsConfig is keyed by arbitrary admin IDs, so its generated
            // type cannot express the per-server usage shape directly.
            const statsAdmins = StatsConfig.get("admins", {}) as unknown as {
                [key: string]: StatsAdminEntry;
            };
            const usage = getAdminUsageRows({
                server: options.server,
                command: options.command,
                pastdays: options.pastdays,
                statsAdmins,
            });
            const rows = new Map<string, AdminUsageRow>();

            for (const row of usage.rows) rows.set(row.key, row);

            for (const adminID of adminList) {
                const row = getAdminUsageRow(adminID);

                if (!rows.has(row.key)) {
                    if (!row.name || row.name === adminID) {
                        const admin =
                            this.bot.cachedPlayers.get(adminID) ||
                            (await LookupPlayer(adminID));
                        if (admin?.name) row.name = admin.name;
                    }

                    rows.set(row.key, row);
                } else {
                    const existing = rows.get(row.key);
                    existing.searchIDs = [
                        ...new Set([...existing.searchIDs, ...row.searchIDs]),
                    ];
                    existing.discordID =
                        existing.discordID || row.discordID;
                    existing.playFabID =
                        existing.playFabID || row.playFabID;
                    existing.steamID = existing.steamID || row.steamID;
                }
            }

            const punishments: string[] = (
                await this.bot.database.Logs.distinct("type", {
                    _id: {
                        $gte: new ObjectId(
                            Math.floor(
                                subDays(
                                    new Date(),
                                    options.pastdays
                                ).getTime() / 1000
                            )
                        ),
                    },
                    ...(options.server !== "all" && { server: options.server }),
                })
            ).map((type) => pluralize(type.toLowerCase()));

            if (punishments.length) punishments.push("punishments");

            const validCommands = new Set<string>(
                usage.commands.map((entry) => entry.command)
            );
            for (const punishment of punishments)
                validCommands.add(punishment);

            if (!validCommands.size) {
                return ctx.editOriginal("No commands has been saved");
            }

            if (!validCommands.has(options.command)) {
                return ctx.editOriginal(
                    `No admins found with ${
                        options.command
                    } command usage for ${
                        options.server === "all"
                            ? "`all` servers"
                            : `\`${options.server}\` server`
                    } in the last ${
                        options.pastdays
                    } days\n${`The saved commands are ${[...validCommands]
                        .sort((a, b) => (a > b ? 1 : -1))
                        .join(", ")}`}`
                );
            }

            let adminActions: AdminUsageRow[] = [...rows.values()];
            const isPunishment = ["punishments", ...punishments].includes(
                options.command
            );

            if (isPunishment) {
                for (const admin of adminActions) {
                    const platformIDs = [
                        admin.playFabID,
                        admin.steamID,
                    ].filter((id) => typeof id === "string");

                    admin.usages = (
                        await this.bot.database.getPlayerHistory(
                            platformIDs,
                            true,
                            {
                                _id: {
                                    $gte: new ObjectId(
                                        Math.floor(
                                            subDays(
                                                new Date(),
                                                options.pastdays
                                            ).getTime() / 1000
                                        )
                                    ),
                                },
                                ...(options.server !== "all" && {
                                    server: options.server,
                                }),
                                ...("punishments" !== options.command && {
                                    type: new RegExp(
                                        pluralize(options.command, 1),
                                        "i"
                                    ),
                                }),
                            },
                            admin.searchIDs
                        )
                    ).history.length;
                }
            }

            await ctx.editOriginal("Generating chart...");

            adminActions = adminActions
                .sort((a, b) => (a.usages > b.usages ? -1 : 1))
                .sort((a, b) => a.name.localeCompare(b.name, "en"));

            const backgroundColor: string[] = [];

            for (let i = 0; i < adminActions.length; i++) {
                const backgroundColors = [
                    "#ed4c67",
                    "#f79f1f",
                    "#a3cb38",
                    "#1289a7",
                    "#d980fa",
                    "#b53471",
                    "#ee5a24",
                    "#009432",
                    "#0652dd",
                    "#9980fa",
                    "#833471",
                    "#ea2027",
                    "#006266",
                    "#1b1464",
                    "#5758bb",
                    "#6f1e51",
                ];

                backgroundColor.push(
                    backgroundColors[
                        Math.floor(Math.random() * backgroundColors.length)
                    ]
                );
            }

            const title = `Chart of ${
                ["punishments", ...punishments].includes(
                    options.command.toLowerCase()
                )
                    ? pluralize(options.command.toLowerCase(), 1)
                    : options.command.toLowerCase()
            } usage on ${options.server} server${
                options.server === "all" ? "s" : ""
            } (past ${pluralize("day", options.pastdays, true)}${
                options.command === "punishments"
                    ? `, types: ${punishments
                          .filter((p) => p !== "punishments")
                          .sort()
                          .join(", ")}`
                    : ""
            })`;

            const image = await chartJSNodeCanvas.renderToBuffer(
                {
                    type: "bar",
                    data: {
                        labels: adminActions.map((admin) => admin.name),
                        datasets: [
                            {
                                label: `Command usage (${options.command.toLowerCase()})`,
                                data: adminActions.map(
                                    (admin) => admin.usages || 0
                                ),
                                backgroundColor: backgroundColor,
                            },
                        ],
                    },
                    options: {
                        indexAxis: "y",
                        // maintainAspectRatio: false,
                        scales: {
                            xAxes: {
                                ticks: {
                                    precision: 0,
                                },
                            },
                        },
                        plugins: {
                            legend: { display: false },
                            title: {
                                display: true,
                                text: title,
                            },
                            datalabels: {
                                anchor: "start",
                                align: "end",
                                // clip: true,
                                // clamp: true,
                            },
                        } as any,
                        // Performance improvements
                        animation: {
                            duration: 0, // general animation time
                        },
                        // hover: {
                        //     animationDuration: 0, // duration of animations when hovering an item
                        // },
                        // responsiveAnimationDuration: 0, // animation duration after a resize
                        elements: {
                            line: {
                                tension: 0, // disables bezier curves
                            },
                        },
                        animations: {
                            enabled: false, // turns off all animations
                        },
                    },
                },
                "image/png"
            );

            const imageURI = `adminActions_${
                options.server
            }_${options.command.toLowerCase()}_${currentDate}_(${pluralize(
                "day",
                options.pastdays,
                true
            )}).png`.replace(/ |\(|\)/g, "_");

            return ctx.editOriginal({
                content: "",
                embeds: [
                    {
                        title: title,
                        image: {
                            url: `attachment://${imageURI}`,
                        },
                    },
                ],
                file: {
                    file: image,
                    name: imageURI,
                },
            });
        } catch (error) {
            await ctx.editOriginal({
                content: `An error occured while performing the command (${
                    error.message || error
                })`,
            });
        }
    }
}
