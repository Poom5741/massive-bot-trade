import { describe, test, expect } from 'vitest';
import { formatUnits, parseUnits } from 'ethers';
import { DistributionPlanner } from '../src/planner';
import { WalletManager } from '../src/wallets';

class MockTokenAdapter {
  private _decimals: number;
  private _balanceWei: bigint;
  private _address: string;

  constructor({ decimals = 18, balanceWei, address }: { decimals?: number; balanceWei: bigint; address: string }) {
    this._decimals = decimals;
    this._balanceWei = balanceWei;
    this._address = address;
  }

  async decimals(): Promise<number> {
    return this._decimals;
  }

  async getBalance(_address: string): Promise<bigint> {
    return this._balanceWei;
  }

  parseAmount(amount: string | number, decimals?: number): bigint {
    const d = decimals ?? this._decimals;
    return parseUnits(amount.toString(), d);
  }

  formatAmount(amountWei: bigint, decimals?: number): string {
    const d = decimals ?? this._decimals;
    return formatUnits(amountWei, d);
  }

  async getContract(): Promise<{ getAddress: () => string } & any> {
    return {
      getAddress: () => this._address,
      interface: { format: () => [] },
    } as any;
  }

  async simulateTransfer(_to: string, _amountWei: bigint): Promise<boolean> {
    return true;
  }
}

const MNEMONIC = 'test test test test test test test test test test test junk';
const BASE_PATH = "m/44'/60'/0'/0/";
const TOKEN_ADDRESS = '0xb20c3c3f44b2af0ee93ab5ebddb32acca0fe04a2';

describe('DistributionPlanner', () => {
  test('creates plan meeting min/max pct and reserve constraints (T2_integration)', async () => {
    const walletManager = new WalletManager(MNEMONIC, BASE_PATH);
    const total = '100';
    const decimals = 18;
    const balanceWei = parseUnits('100000', decimals);
    const token = new MockTokenAdapter({ decimals, balanceWei, address: TOKEN_ADDRESS });

    const planner = new DistributionPlanner(walletManager, token as any);

    const seed = 'vitest-seed-123';
    const plan = await planner.createPlan({
      total,
      finalCount: 15,
      intermediates: 3,
      hopC: 0.1,
      seed,
      minPerc: 0.005,
      maxPerc: 0.03,
      reservePerc: 0.005,
    });

    // Basic structure checks
    expect(plan.finalCount).toBe(15);
    expect(plan.intermediateCount).toBe(3);
    expect(plan.summary.hopASteps).toBe(3);
    expect(plan.summary.hopBSteps).toBe(15);
    expect(plan.summary.hopCSteps).toBeGreaterThanOrEqual(0);

    // Reserve and allocatable correctness
    const totalWei = parseUnits(total, decimals);
    const expectedReserve = (totalWei * BigInt(Math.floor(0.005 * 10000))) / BigInt(10000);
    expect(plan.reserveAmountWei).toEqual(expectedReserve);
    const allocWei = plan.allocatableWei;
    expect(allocWei + plan.reserveAmountWei).toEqual(plan.totalAmountWei);

    // Sum of final amounts equals allocatable (planner summary stores actualTotal)
    const finalAmountsWei = plan.steps.filter(s => s.hop === 'B').map(s => s.amountWei);
    const sumFinal = finalAmountsWei.reduce((acc, v) => acc + v, BigInt(0));
    expect(sumFinal).toEqual(plan.summary.totalAmountWei);

    // Percent bounds respected
    for (const amt of finalAmountsWei) {
      const pct = Number(amt) / Number(allocWei);
      expect(pct).toBeGreaterThanOrEqual(0.005 - 1e-9);
      expect(pct).toBeLessThanOrEqual(0.03 + 1e-9);
    }

    // Group A amounts equal sums of their subgroup finals
    const aSteps = plan.steps.filter(s => s.hop === 'A');
    expect(aSteps.length).toBe(3);
    for (let i = 0; i < aSteps.length; i++) {
      const a = aSteps[i];
      const perGroup = Math.floor(plan.finalCount / plan.intermediateCount);
      const extra = plan.finalCount % plan.intermediateCount;
      const start = i * perGroup;
      const end = i === aSteps.length - 1 ? start + perGroup + extra : start + perGroup;
      const groupFinals = finalAmountsWei.slice(start, end);
      const groupSum = groupFinals.reduce((acc, v) => acc + v, BigInt(0));
      expect(a.amountWei).toEqual(groupSum);
    }
  });

  test('throws on insufficient balance (adapt T1 revert scenario)', async () => {
    const walletManager = new WalletManager(MNEMONIC, BASE_PATH);
    const total = '1000';
    const decimals = 18;
    const balanceWei = parseUnits('10', decimals); // insufficient
    const token = new MockTokenAdapter({ decimals, balanceWei, address: TOKEN_ADDRESS });
    const planner = new DistributionPlanner(walletManager, token as any);

    await expect(
      planner.createPlan({ total, finalCount: 15, intermediates: 3 })
    ).rejects.toThrow(/Insufficient balance/);
  });
});