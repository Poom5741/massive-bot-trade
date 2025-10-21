export interface PlanStep {
  planId: string;
  stepId: string;
  fromIndex: number;
  toIndex: number;
  toAddress: string;
  amountWei: bigint;
  hop: 'A' | 'B' | 'C';
  delayMs: number;
  completed?: boolean;
  txHash?: string;
  gasUsed?: bigint;
  gasPrice?: bigint;
  error?: string;
}

export interface DistributionPlan {
  planId: string;
  sourceIndex: number;
  sourceAddress: string;
  tokenAddress: string;
  decimals: number;
  totalAmountWei: bigint;
  reserveAmountWei: bigint;
  allocatableWei: bigint;
  finalCount: number;
  intermediateCount: number;
  hopCProb: number;
  minPct: number;
  maxPct: number;
  seed: string;
  createdAt: Date;
  steps: PlanStep[];
  summary: {
    totalSteps: number;
    hopASteps: number;
    hopBSteps: number;
    hopCSteps: number;
    totalAmountWei: bigint;
    totalAmountFormatted: string;
  };
}

export interface DerivedWallet {
  index: number;
  address: string;
  privateKey?: string;
}

export interface TokenInfo {
  address: string;
  name: string;
  symbol: string;
  decimals: number;
  totalSupply: bigint;
}

export interface BalanceInfo {
  index: number;
  address: string;
  balanceWei: bigint;
  balanceFormatted: string;
}

export interface ExecutionOptions {
  planFile: string;
  burst?: boolean;
  gasMultiplier?: number;
  simulate?: boolean;
}

export interface DeriveOptions {
  count: number;
  start?: number;
  path?: string;
  out?: string;
}

export interface PlanOptions {
  total: string | number;
  finalCount?: number;
  intermediates?: number;
  hopC?: number;
  seed?: string;
  minPerc?: number;
  maxPerc?: number;
  reservePerc?: number;
  out?: string;
}

export interface FundBnbOptions {
  per: string | number;
  toIndexRange?: string;
  fromIndex?: number;
}