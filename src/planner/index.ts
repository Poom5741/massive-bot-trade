import { ethers, formatUnits } from 'ethers';
import * as fs from 'fs/promises';
import * as path from 'path';
import { createObjectCsvWriter } from 'csv-writer';
import { v4 as uuidv4 } from 'uuid';
import { DistributionPlan, PlanStep, PlanOptions } from '../types';
import { WalletManager } from '../wallets';
import { TokenAdapter } from '../token';
import { log } from '../utils/logger';
import { sampleDirichletUniform, clampWeights } from '../utils/dirichlet';

export class DistributionPlanner {
  private walletManager: WalletManager;
  private tokenAdapter: TokenAdapter;

  constructor(walletManager: WalletManager, tokenAdapter: TokenAdapter) {
    this.walletManager = walletManager;
    this.tokenAdapter = tokenAdapter;
  }

  async createPlan(options: PlanOptions): Promise<DistributionPlan> {
    const {
      total,
      finalCount = 40,
      intermediates = 4,
      hopC = 0.1,
      seed = Math.random().toString(36),
      minPerc = 0.005,
      maxPerc = 0.03,
      reservePerc = 0.005,
    } = options;

    const planId = uuidv4();
    const sourceIndex = 0;
    const sourceWallet = this.walletManager.deriveWallet(sourceIndex);
    const sourceAddress = sourceWallet.address;

    const decimals = await this.tokenAdapter.decimals();
    const totalAmountWei = this.tokenAdapter.parseAmount(total, decimals);
    const reserveAmountWei = totalAmountWei * BigInt(Math.floor(reservePerc * 10000)) / BigInt(10000);
    const allocatableWei = totalAmountWei - reserveAmountWei;

    const sourceBalance = await this.tokenAdapter.getBalance(sourceAddress);
    if (sourceBalance < totalAmountWei) {
      throw new Error(
        `Insufficient balance. Have: ${formatUnits(sourceBalance, decimals)}, Need: ${formatUnits(totalAmountWei, decimals)}`
      );
    }

    log.info(`Planning distribution of ${formatUnits(allocatableWei, decimals)} tokens`);

    const weights = sampleDirichletUniform(finalCount, `${seed}-weights`);
    const clampedWeights = clampWeights(weights, minPerc, maxPerc);

    const finalAmounts = clampedWeights.map(w => allocatableWei * BigInt(Math.floor(w * 100000)) / BigInt(100000));

    let actualTotal = finalAmounts.reduce((acc, val) => acc + val, BigInt(0));
    let dust = allocatableWei - actualTotal;
    if (dust > BigInt(0)) {
      const maxWeiPerFinal = finalAmounts.map(() => allocatableWei * BigInt(Math.floor(maxPerc * 100000)) / BigInt(100000));
      // First pass: fill available headroom up to maxPct
      for (let i = 0; i < finalAmounts.length && dust > BigInt(0); i++) {
        const capacity = maxWeiPerFinal[i] - finalAmounts[i];
        if (capacity > BigInt(0)) {
          const add = capacity < dust ? capacity : dust;
          finalAmounts[i] += add;
          dust -= add;
        }
      }
      // Second pass: if any residual dust remains, distribute 1 wei round-robin within capacity
      if (dust > BigInt(0)) {
        for (let i = 0; i < finalAmounts.length && dust > BigInt(0); i++) {
          const capacity = maxWeiPerFinal[i] - finalAmounts[i];
          if (capacity > BigInt(0)) {
            finalAmounts[i] += BigInt(1);
            dust -= BigInt(1);
          }
        }
      }
      actualTotal = finalAmounts.reduce((acc, val) => acc + val, BigInt(0));
    }

    const steps: PlanStep[] = [];
    const intermediatesPerFinal = Math.floor(finalCount / intermediates);
    const extraFinals = finalCount % intermediates;

    const intermediateWallets = this.walletManager.deriveRange(1, intermediates);
    const finalWallets = this.walletManager.deriveRange(1 + intermediates, finalCount);

    for (let i = 0; i < intermediates; i++) {
      const intermediateIndex = 1 + i;
      const intermediateWallet = intermediateWallets[i];
      const startIdx = i * intermediatesPerFinal;
      const endIdx = (i === intermediates - 1) ? startIdx + intermediatesPerFinal + extraFinals : startIdx + intermediatesPerFinal;

      const groupAmount = finalAmounts.slice(startIdx, endIdx).reduce((acc, val) => acc + val, BigInt(0));

      steps.push({
        planId,
        stepId: `A-${i}`,
        fromIndex: sourceIndex,
        toIndex: intermediateIndex,
        toAddress: intermediateWallet.address,
        amountWei: groupAmount,
        hop: 'A',
        delayMs: this.randomDelay(seed, `A-${i}`),
      });

      for (let j = startIdx; j < endIdx; j++) {
        const finalIndex = 1 + intermediates + j;
        const finalWallet = finalWallets[j];
        const amount = finalAmounts[j];

        if (Math.random() < hopC && j < endIdx - 1) {
          const hopCIndex = 1 + intermediates + finalCount + j;
          const hopCWallet = this.walletManager.deriveWallet(hopCIndex);

          steps.push({
            planId,
            stepId: `C-${j}`,
            fromIndex: intermediateIndex,
            toIndex: hopCIndex,
            toAddress: hopCWallet.address,
            amountWei: amount,
            hop: 'C',
            delayMs: this.randomDelay(seed, `C-${j}`),
          });

          steps.push({
            planId,
            stepId: `B-${j}`,
            fromIndex: hopCIndex,
            toIndex: finalIndex,
            toAddress: finalWallet.address,
            amountWei: amount,
            hop: 'B',
            delayMs: this.randomDelay(seed, `B-${j}`),
          });
        } else {
          steps.push({
            planId,
            stepId: `B-${j}`,
            fromIndex: intermediateIndex,
            toIndex: finalIndex,
            toAddress: finalWallet.address,
            amountWei: amount,
            hop: 'B',
            delayMs: this.randomDelay(seed, `B-${j}`),
          });
        }
      }
    }

    const summary = {
      totalSteps: steps.length,
      hopASteps: steps.filter(s => s.hop === 'A').length,
      hopBSteps: steps.filter(s => s.hop === 'B').length,
      hopCSteps: steps.filter(s => s.hop === 'C').length,
      totalAmountWei: actualTotal,
      totalAmountFormatted: formatUnits(actualTotal, decimals),
    };

    const plan: DistributionPlan = {
      planId,
      sourceIndex,
      sourceAddress,
      tokenAddress: await this.tokenAdapter.getContract().then((c: any) => c.getAddress()),
      decimals,
      totalAmountWei,
      reserveAmountWei,
      allocatableWei,
      finalCount,
      intermediateCount: intermediates,
      hopCProb: hopC,
      minPct: minPerc,
      maxPct: maxPerc,
      seed,
      createdAt: new Date(),
      steps,
      summary,
    };

    log.info(`Plan created with ${summary.totalSteps} steps`);
    return plan;
  }

  async savePlan(plan: DistributionPlan, outputDir: string): Promise<void> {
    await fs.mkdir(outputDir, { recursive: true });

    const planFile = path.join(outputDir, 'plan.json');
    await fs.writeFile(planFile, JSON.stringify(plan, null, 2));

    const previewFile = path.join(outputDir, 'plan_preview.csv');
    const csvWriter = createObjectCsvWriter({
      path: previewFile,
      header: [
        { id: 'stepId', title: 'Step ID' },
        { id: 'hop', title: 'Hop' },
        { id: 'fromIndex', title: 'From Index' },
        { id: 'toIndex', title: 'To Index' },
        { id: 'toAddress', title: 'To Address' },
        { id: 'amount', title: 'Amount' },
        { id: 'delaySec', title: 'Delay (sec)' },
      ],
    });

    const decimals = plan.decimals;
    const records = plan.steps.map(step => ({
      stepId: step.stepId,
      hop: step.hop,
      fromIndex: step.fromIndex,
      toIndex: step.toIndex,
      toAddress: step.toAddress,
      amount: formatUnits(step.amountWei, decimals),
      delaySec: Math.floor(step.delayMs / 1000),
    }));

    await csvWriter.writeRecords(records);

    log.info(`Plan saved to ${planFile}`);
    log.info(`Preview saved to ${previewFile}`);
  }

  async loadPlan(planFile: string): Promise<DistributionPlan> {
    const content = await fs.readFile(planFile, 'utf-8');
    const plan = JSON.parse(content) as DistributionPlan;
    plan.createdAt = new Date(plan.createdAt);
    return plan;
  }

  private randomDelay(seed: string, stepId: string): number {
    const minMs = 30 * 1000;
    const maxMs = 300 * 1000;
    const hash = this.hashCode(seed + stepId);
    const normalized = Math.abs(hash) / 2147483647;
    return minMs + normalized * (maxMs - minMs);
  }

  private hashCode(str: string): number {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = (hash << 5) - hash + char;
      hash = hash & hash;
    }
    return hash;
  }
}