import pino from 'pino';
import pretty from 'pino-pretty';

const isDevelopment = process.env.NODE_ENV !== 'production';

export const logger = pino({
  level: isDevelopment ? 'debug' : 'info',
  formatters: {
    level: (label) => ({ level: label.toUpperCase() }),
  },
  timestamp: pino.stdTimeFunctions.isoTime,
  base: {
    pid: process.pid,
    hostname: undefined,
  },
}, isDevelopment ? pretty({
  colorize: true,
  translateTime: 'HH:MM:ss Z',
  ignore: 'pid,hostname',
}) : undefined);

export const log = {
  debug: (msg: string, obj?: any) => obj ? logger.debug(obj, msg) : logger.debug(msg),
  info: (msg: string, obj?: any) => obj ? logger.info(obj, msg) : logger.info(msg),
  warn: (msg: string, obj?: any) => obj ? logger.warn(obj, msg) : logger.warn(msg),
  error: (msg: string, obj?: any) => obj ? logger.error(obj, msg) : logger.error(msg),
  step: (stepId: string, msg: string, obj?: any) => {
    const data = { stepId, ...obj };
    logger.info(data, msg);
  },
  tx: (txHash: string, msg: string, obj?: any) => {
    const data = { txHash, ...obj };
    logger.info(data, msg);
  },
};