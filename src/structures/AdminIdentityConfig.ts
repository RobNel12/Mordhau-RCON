import Conf from "conf";

export interface AdminIdentityPrevious {
    discordID?: string;
    playFabID?: string;
    steamID?: string;
    name?: string;
}

export interface AdminIdentityAuditEntry {
    at: number;
    by: string;
    action: "link" | "relink";
    discordID: string;
    playFabID: string;
    steamID?: string;
    name?: string;
    previous?: AdminIdentityPrevious;
    movedFrom?: string;
}

export interface AdminIdentity {
    discordID: string;
    playFabID: string;
    steamID?: string;
    name: string;
    linkedBy: string;
    linkedAt: number;
    updatedBy?: string;
    updatedAt?: number;
    nameUpdatedAt?: number;
    previous?: AdminIdentityPrevious;
    /**
     * PlayFab/Steam IDs previously linked to this Discord user. They keep old
     * punishment records findable after a relink without rewriting history.
     */
    aliases?: string[];
}

export interface AdminIdentityConfig {
    admins: {
        [discordID: string]: AdminIdentity;
    };
    audit: AdminIdentityAuditEntry[];
}

export default new Conf<AdminIdentityConfig>({
    configName: "adminIdentities",
    cwd: "./",
    accessPropertiesByDotNotation: true,
    schema: {
        admins: {
            type: "object",
            additionalProperties: {
                type: "object",
                properties: {
                    discordID: { type: "string" },
                    playFabID: { type: "string" },
                    steamID: { type: "string" },
                    name: { type: "string" },
                    linkedBy: { type: "string" },
                    linkedAt: { type: "number" },
                    updatedBy: { type: "string" },
                    updatedAt: { type: "number" },
                    nameUpdatedAt: { type: "number" },
                    previous: {
                        type: "object",
                        properties: {
                            discordID: { type: "string" },
                            playFabID: { type: "string" },
                            steamID: { type: "string" },
                            name: { type: "string" },
                        },
                    },
                    aliases: {
                        type: "array",
                        items: { type: "string" },
                    },
                },
            },
        },
        audit: {
            type: "array",
            items: {
                type: "object",
                properties: {
                    at: { type: "number" },
                    by: { type: "string" },
                    action: { type: "string", enum: ["link", "relink"] },
                    discordID: { type: "string" },
                    playFabID: { type: "string" },
                    steamID: { type: "string" },
                    name: { type: "string" },
                    movedFrom: { type: "string" },
                    previous: {
                        type: "object",
                        properties: {
                            discordID: { type: "string" },
                            playFabID: { type: "string" },
                            steamID: { type: "string" },
                            name: { type: "string" },
                        },
                    },
                },
            },
        },
    },
    defaults: {
        admins: {},
        audit: [],
    },
});
