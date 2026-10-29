// =============================================================================
// logger.js — Winston logger
// =============================================================================
const { createLogger, format, transports } = require("winston");
const path = require("path");
const fs = require("fs");

const dataDir = path.resolve("./data");
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

const logger = createLogger({
  level: "info",
  format: format.combine(
    format.timestamp({ format: "YYYY-MM-DD HH:mm:ss" }),
    format.errors({ stack: true }),
    format.printf(({ timestamp, level, message, ...meta }) => {
      const metaStr = Object.keys(meta).length
        ? ` ${JSON.stringify(meta)}`
        : "";
      return `[${timestamp}] ${level.toUpperCase().padEnd(5)} ${message}${metaStr}`;
    }),
  ),
  transports: [
    new transports.Console({
      format: format.combine(format.colorize(), format.simple()),
    }),
    new transports.File({
      filename: path.join(dataDir, "monitor.log"),
      maxsize: 5 * 1024 * 1024, // 5 MB
      maxFiles: 3,
    }),
    new transports.File({
      filename: path.join(dataDir, "error.log"),
      level: "error",
      maxsize: 2 * 1024 * 1024,
      maxFiles: 2,
    }),
  ],
});

module.exports = logger;
