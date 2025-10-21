import dotenv from 'dotenv';
import { loadConfig as loadConfigRaw, Config } from './schema';

dotenv.config();

export const config: Config = loadConfigRaw();

export { Config };
export * from './schema';