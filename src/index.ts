import config from "./structures/Config";
import Watchdog from "./structures/Watchdog";
import logger from "./utils/logger";

if (!process.env.NODE_ENV) process.env.NODE_ENV = "development";

logger.configureLogger();

const logFatal = (kind: string, error: unknown) => {
    const detail =
        error instanceof Error ? error.stack || error.message : String(error);

    logger.error("Process", `${kind}: ${detail}`);
    process.exit(1);
};

process.on("unhandledRejection", (reason) =>
    logFatal("Unhandled promise rejection", reason)
);
process.on("uncaughtException", (error) =>
    logFatal("Uncaught exception", error)
);

const token = config.get("bot.token", "");

if (!token) {
    logger.error("Bot", "No bot token found in config.json");

    process.exit(1);
}

new Watchdog(token);
