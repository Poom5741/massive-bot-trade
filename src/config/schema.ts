import { z } from 'zod';
import { ethers } from 'ethers';

const addressSchema = z.string().refine((val) => ethers.isAddress(val), {
  message: 'Invalid Ethereum address format',
});

const mnemonicSchema = z.string().refine((val) => {
  const words = val.trim().split(/\s+/);
  return words.length === 12 || words.length === 24;
}, {
  message: 'Mnemonic must be 12 or 24 words',
});

const urlSchema = z.string().url('Invalid URL format');

const hdPathSchema = z.string().regex(/^m\/44'\/60'\/\d+'\/\d+\/\d+$/, {
  message: 'Invalid HD path format. Expected: m/44\'/60\'/account\'/change/address_index',
});

const numberString = z.string().transform((val, ctx) => {
  const num = Number(val);
  if (isNaN(num) || !Number.isFinite(num)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Must be a valid number',
    });
    return z.NEVER;
  }
  return num;
});

const percentageSchema = z.number().min(0).max(1, {
  message: 'Percentage must be between 0 and 1',
});

export const ConfigSchema = z.object({
  RPC_URL: urlSchema,
  MNEMONIC: mnemonicSchema,
  TOKEN_ADDRESS: addressSchema.optional(),
  HD_PATH: hdPathSchema.optional(),
  DERIVE_START: numberString.optional(),
  DERIVE_COUNT: numberString.optional(),
  INTERMEDIATES: numberString.optional(),
  FINAL_COUNT: numberString.optional(),
  HOPC_PROB: numberString.optional(),
  MIN_PCT: numberString.optional(),
  MAX_PCT: numberString.optional(),
  RESERVE_PCT: numberString.optional(),
  MIN_DELAY_SEC: numberString.optional(),
  MAX_DELAY_SEC: numberString.optional(),
  GAS_PRICE_JITTER_PCT: numberString.optional(),
}).transform((data) => {
  const deriveStart = data.DERIVE_START ?? 0;
  const deriveCount = data.DERIVE_COUNT ?? 60;
  const intermediates = data.INTERMEDIATES ?? 4;
  const finalCount = data.FINAL_COUNT ?? 40;
  const hopCProb = data.HOPC_PROB ?? 0.10;
  const minPct = data.MIN_PCT ?? 0.005;
  const maxPct = data.MAX_PCT ?? 0.03;
  const reservePct = data.RESERVE_PCT ?? 0.005;

  // Derived constraints validation
  if (minPct * finalCount > 1 - reservePct) {
    throw new Error(
      `MIN_PCT * FINAL_COUNT (${(minPct * finalCount).toFixed(3)}) exceeds (1 - RESERVE_PCT) (${(1 - reservePct).toFixed(3)}). ` +
      'Reduce MIN_PCT, FINAL_COUNT, or increase RESERVE_PCT.'
    );
  }

  if (maxPct < minPct) {
    throw new Error(`MAX_PCT (${maxPct}) must be >= MIN_PCT (${minPct})`);
  }

  if (finalCount <= intermediates + 1) {
    throw new Error(`FINAL_COUNT (${finalCount}) must be > INTERMEDIATES + 1 (${intermediates + 1})`);
  }

  const minDelaySec = data.MIN_DELAY_SEC ?? 30;
  const maxDelaySec = data.MAX_DELAY_SEC ?? 300;

  if (minDelaySec > maxDelaySec) {
    throw new Error(`MIN_DELAY_SEC (${minDelaySec}) must be <= MAX_DELAY_SEC (${maxDelaySec})`);
  }

  return {
    ...data,
    DERIVE_START: deriveStart,
    DERIVE_COUNT: deriveCount,
    INTERMEDIATES: intermediates,
    FINAL_COUNT: finalCount,
    HOPC_PROB: hopCProb,
    MIN_PCT: minPct,
    MAX_PCT: maxPct,
    RESERVE_PCT: reservePct,
    MIN_DELAY_SEC: minDelaySec,
    MAX_DELAY_SEC: maxDelaySec,
    GAS_PRICE_JITTER_PCT: data.GAS_PRICE_JITTER_PCT ?? 0.15,
    TOKEN_ADDRESS: data.TOKEN_ADDRESS ?? '0xb20c3c3f44b2af0ee93ab5ebddb32acca0fe04a2',
    HD_PATH: data.HD_PATH ?? "m/44'/60'/0'/0/",
  };
});

export type Config = z.infer<typeof ConfigSchema>;

export function loadConfig(): Config {
  const result = ConfigSchema.safeParse(process.env);

  if (!result.success) {
    console.error('❌ Configuration validation failed:');
    console.error('');
    for (const error of result.error.issues) {
      console.error(`  ${error.path.join('.')}: ${error.message}`);
    }
    console.error('');
    console.error('Please check your .env file against .env.example');
    process.exit(1);
  }

  return result.data;
}