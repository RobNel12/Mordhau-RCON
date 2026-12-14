import BigNumber from "bignumber.js";
import mongoose, { FilterQuery, ObjectId } from "mongoose";
import infractionsSchema from "../models/infractionsSchema";
import logSchema, { IAdminIdentity, ILog, platforms } from "../models/logSchema";
import warnsSchema from "../models/warnsSchema";
import logger from "../utils/logger";
import { isPlayFabID, normalizePlayFabID } from "../utils/AdminIdentity";
import { parsePlayerID } from "../utils/PlayerID";

interface Options {
    host: string;
    database: string;
    username: string;
    password: string;
}

function escapeRegex(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Matches both structured admin identity fields and legacy `admin` strings
 * shaped `Name (ID)`. The legacy regex is case-insensitive because PlayFab
 * IDs are stored upper-case by the API but operators may paste lower-case.
 */
function adminSearchQuery(ids: string[]) {
    const searchIDs = [
        ...new Set(
            ids
                .filter((id) => typeof id === "string")
                .map((id) => id.trim())
                .filter(Boolean)
                .map((id) => (isPlayFabID(id) ? normalizePlayFabID(id) : id))
        ),
    ];

    if (!searchIDs.length) return { _id: { $in: [] } };

    return {
        $or: [
            { "adminIdentity.discordID": { $in: searchIDs } },
            { "adminIdentity.playFabID": { $in: searchIDs } },
            { "adminIdentity.steamID": { $in: searchIDs } },
            {
                admin: {
                    // Legacy records are shaped `Name (ID)`; anchor to the
                    // trailing parenthesised ID so an ID embedded elsewhere
                    // cannot pull in another admin's records.
                    $regex: `\\((${searchIDs
                        .map(escapeRegex)
                        .join("|")})\\)\\s*$`,
                    $options: "i",
                },
            },
        ],
    };
}

export default class Database {
    private options: Options;
    constructor(options: Options) {
        this.options = options;
    }

    public async connect() {
        const uri = `mongodb+srv://${this.options.username}:${this.options.password}@${this.options.host}/${this.options.database}`;
        await mongoose.connect(uri, {
            useNewUrlParser: true,
            socketTimeoutMS: 0,
            keepAlive: true,
            keepAliveInitialDelay: 300000,
            // reconnectTries: 30,
            useCreateIndex: true,
            useUnifiedTopology: true,
            useFindAndModify: false,
        });

        return this;
    }

    public get Logs() {
        return logSchema;
    }

    public get Infractions() {
        return infractionsSchema;
    }

    public get Warns() {
        return warnsSchema;
    }

    async getPlayerHistory(
        platformIDs: string[],
        searchForAdmin?: boolean,
        filter: FilterQuery<ILog> = {},
        adminIDs?: string[]
    ): Promise<{
        ids: {
            playFabID?: string;
            steamID?: string;
        };
        previousNames: string;
        history: ILog[];
    }> {
        platformIDs = platformIDs.filter((p) => typeof p === "string");
        const platforms = platformIDs.map((id) => parsePlayerID(id));
        const searchIDs: string[] = platformIDs;
        const adminSearchIDs =
            searchForAdmin && adminIDs?.length ? adminIDs : searchIDs;

        const playerhistoryData = await this.Logs.find({
            ...(searchForAdmin
                ? adminSearchQuery(adminSearchIDs)
                : {
                      $or: [
                          {
                              // "ids.platform": { $in: searchPlatforms },
                              "ids.id": { $in: searchIDs },
                          },
                          { id: { $in: [...new Set(searchIDs)] } },
                      ],
                  }),
            ...filter,
        });

        if (playerhistoryData.length)
            logger.debug(
                "Bot",
                searchForAdmin
                    ? `Punishment history (IDs: ${adminSearchIDs.join(",")})`
                    : `History found (IDs: ${platforms
                          .map((p) => `${p.platform}:${p.id}`)
                          .join(",")})`
            );
        else
            logger.debug(
                "Bot",
                searchForAdmin
                    ? `No punishment history data was found (IDs: ${adminSearchIDs.join(
                          ","
                      )})`
                    : `No history data was found (IDs: ${platforms
                          .map((p) => `${p.platform}:${p.id}`)
                          .join(",")})`
            );

        let previousNames: string[] | string = playerhistoryData
            .map((h) => h.player)
            .filter((h) => typeof h === "string");
        if (previousNames.length)
            previousNames = [...new Set(previousNames)].join(", ");
        else previousNames = "";

        return {
            ids: {
                playFabID: platforms.find(
                    (platform) => platform.platform === "PlayFab"
                )?.id,
                steamID: platforms.find(
                    (platform) => platform.platform === "Steam"
                )?.id,
            },
            previousNames,
            history: playerhistoryData,
        };
    }

    async deletePlayerHistory(
        platformIDs: string[],
        searchForAdmin?: boolean,
        adminIDs?: string[]
    ) {
        platformIDs = platformIDs.filter((p) => typeof p === "string");
        const searchIDs: string[] = [...platformIDs];
        const adminSearchIDs =
            searchForAdmin && adminIDs?.length ? adminIDs : searchIDs;

        return await this.Logs.deleteMany(
            searchForAdmin
                ? adminSearchQuery(adminSearchIDs)
                : {
                      $or: [
                          {
                              // "ids.platform": { $in: searchPlatforms },
                              "ids.id": { $in: searchIDs },
                          },
                          { id: { $in: [...new Set(searchIDs)] } },
                      ],
                  }
        );
    }

    async getPlayerPunishment(
        platformIDs: string[],
        punishmentIDs: ObjectId[],
        searchForAdmin?: boolean,
        adminIDs?: string[]
    ): Promise<ILog[]> {
        platformIDs = platformIDs.filter((p) => typeof p === "string");
        const searchIDs: string[] = [...platformIDs];
        const adminSearchIDs =
            searchForAdmin && adminIDs?.length ? adminIDs : searchIDs;

        const playerPunishmentData = await this.Logs.find({
            $and: [
                searchForAdmin
                    ? adminSearchQuery(adminSearchIDs)
                    : {
                          $or: [
                              {
                                  // "ids.platform": { $in: searchPlatforms },
                                  "ids.id": { $in: searchIDs },
                              },
                              { id: { $in: [...new Set(searchIDs)] } },
                          ],
                      },
                { _id: { $in: punishmentIDs } },
            ],
        });

        if (playerPunishmentData)
            logger.debug(
                "Bot",
                searchForAdmin
                    ? `Punishment history (IDs: ${adminSearchIDs.join(",")})`
                    : `History found (IDs: ${searchIDs.join(",")})`
            );
        else
            logger.debug(
                "Bot",
                searchForAdmin
                    ? `No punishment history data was found (IDs: ${adminSearchIDs.join(
                          ","
                      )})`
                    : `No history data was found (IDs: ${searchIDs.join(",")})`
            );
        return playerPunishmentData;
    }

    async deletePlayerPunishment(
        platformIDs: string[],

        punishmentIDs: ObjectId[],
        searchForAdmin?: boolean,
        adminIDs?: string[]
    ) {
        platformIDs = platformIDs.filter((p) => typeof p === "string");
        const searchIDs: string[] = [...platformIDs];
        const adminSearchIDs =
            searchForAdmin && adminIDs?.length ? adminIDs : searchIDs;

        return await this.Logs.deleteMany({
            $and: [
                searchForAdmin
                    ? adminSearchQuery(adminSearchIDs)
                    : {
                          $or: [
                              {
                                  // "ids.platform": { $in: searchPlatforms },
                                  "ids.id": { $in: searchIDs },
                              },
                              { id: { $in: [...new Set(searchIDs)] } },
                          ],
                      },
                { _id: { $in: punishmentIDs } },
            ],
        });
    }

    async updatePlayerHistory(data: {
        ids: { platform: platforms; id: string }[];
        id: string;
        player: string;
        server: string;
        type: string;
        date: number;
        admin: string;
        adminIdentity?: IAdminIdentity;
        reason?: string;
        duration: BigNumber;
    }) {
        logger.debug(
            "Bot",
            `Going to save punishment (Player: ${data.player}, Type: ${data.type}, Admin: ${data.admin}, Duration: ${data.duration}, Server: ${data.server})`
        );
        if (process.env.NODE_ENV.trim() === "production")
            await this.Logs.create(data);
    }

    public close() {
        return mongoose.connection.close();
    }
}
