import { ethers } from 'ethers';
import * as fs from 'fs/promises';
import * as path from 'path';
import { DistributionPlan, PlanStep, ExecutionOptions } from '../types';
import { WalletManager } from '../wallets';
import { TokenAdapter } from '../token';
import { log } from '../utils/logger';
import { sleep } from '../utils/sleep';

interface ExecutionReceipt {
  stepId: string;
  txHash: string;
  fromIndex: number;
  toIndex: number;
  toAddress: string;
  amountWei: bigint;
  gasUsed: bigint;
  gasPrice: bigint;
  blockNumber: number;
  timestamp: Date;
  status: 'success' | 'failed';
  error?: string;
}

export class PlanExecutor {
  private walletManager: WalletManager;
  private tokenAdapter: TokenAdapter;
  private receiptsFile: string;

  constructor(walletManager: WalletManager, tokenAdapter: TokenAdapter, outputDir: string) {
    this.walletManager = walletManager;
    this.tokenAdapter = tokenAdapter;
    this.receiptsFile = path.join(outputDir, 'receipts.jsonl');
  }

  async executePlan(plan: DistributionPlan, options: ExecutionOptions): Promise<void> {
    const { burst = false, gasMultiplier = 1.0, simulate = false } = options;

    log.info(`Executing plan ${plan.planId} with ${plan.steps.length} steps`);
    log.info(`Simulation mode: ${simulate}`);
    log.info(`Burst mode: ${burst}`);

    const completedSteps = await this.loadCompletedSteps();
    const pendingSteps = plan.steps.filter(step => !completedSteps.has(step.stepId));

    log.info(`Pending steps: ${pendingSteps.length}, Already completed: ${completedSteps.size}`);

    if (simulate) {
      log.info('Simulating all pending steps...');
      await this.simulateSteps(pendingSteps);
      return;
    }

    let successCount = 0;
    let failureCount = 0;

    for (const step of pendingSteps) {
      try {
        log.step(step.stepId, `Executing hop ${step.hop}: ${step.fromIndex} -> ${step.toIndex}`);

        if (!burst && step.delayMs > 0) {
          log.step(step.stepId, `Delaying ${Math.floor(step.delayMs / 1000)} seconds...`);
          await sleep(step.delayMs);
        }

        const signer = this.walletManager.getSigner(step.fromIndex);
        const tokenWithSigner = new ethers.Contract(
      await this.tokenAdapter.getContract().getAddress(),
      this.tokenAdapter.getContract().interface.format(),
      signer
    );

        const gasEstimate = await tokenWithSigner.transfer.estimateGas(step.toAddress, step.amountWei);
        const provider = signer.provider;
        const feeData = await provider!.getFeeData();

        let gasPrice = feeData.gasPrice || ethers.parseUnits('5', 'gwei');
        gasPrice = gasPrice * BigInt(Math.floor(gasMultiplier * 10000)) / BigInt(10000);

        const gasJitterPct = 0.15;
        if (gasJitterPct > 0 && !burst) {
          const jitter = this.calculateGasJitter(gasPrice, gasJitterPct);
          gasPrice = gasPrice + jitter;
        }

        const tx = await tokenWithSigner.transfer(step.toAddress, step.amountWei, {
          gasLimit: gasEstimate + BigInt(Math.floor(Number(gasEstimate) * 0.2)),
          gasPrice,
        });

        log.tx(tx.hash, `Transaction sent for step ${step.stepId}`);

        const receipt = await tx.wait();

        if (receipt && receipt.status === 1) {
          successCount++;
          const execReceipt: ExecutionReceipt = {
            stepId: step.stepId,
            txHash: receipt.hash,
            fromIndex: step.fromIndex,
            toIndex: step.toIndex,
            toAddress: step.toAddress,
            amountWei: step.amountWei,
            gasUsed: receipt.gasUsed,
            gasPrice,
            blockNumber: receipt.blockNumber,
            timestamp: new Date(),
            status: 'success',
          };

          await this.saveReceipt(execReceipt);
          log.step(step.stepId, `Success! Gas used: ${receipt.gasUsed.toString()}`);
        } else {
          failureCount++;
          log.step(step.stepId, 'Transaction failed', { status: receipt?.status });
        }
      } catch (error) {
        failureCount++;
        const errorMsg = error instanceof Error ? error.message : String(error);
        log.step(step.stepId, `Failed: ${errorMsg}`);

        const execReceipt: ExecutionReceipt = {
          stepId: step.stepId,
          txHash: '',
          fromIndex: step.fromIndex,
          toIndex: step.toIndex,
          toAddress: step.toAddress,
          amountWei: step.amountWei,
          gasUsed: BigInt(0),
          gasPrice: BigInt(0),
          blockNumber: 0,
          timestamp: new Date(),
          status: 'failed',
          error: errorMsg,
        };

        await this.saveReceipt(execReceipt);

        if (errorMsg.includes('insufficient funds') || errorMsg.includes('gas')) {
          log.error('Halting execution due to insufficient funds or gas issues');
          break;
        }
      }
    }

    log.info(`Execution complete. Success: ${successCount}, Failures: ${failureCount}`);
  }

  private async simulateSteps(steps: PlanStep[]): Promise<void> {
    let successCount = 0;
    let failureCount = 0;

    for (const step of steps) {
      try {
        const success = await this.tokenAdapter.simulateTransfer(step.toAddress, step.amountWei);

        if (success) {
          successCount++;
          log.step(step.stepId, `Simulation success: ${step.fromIndex} -> ${step.toIndex}`);
        } else {
          failureCount++;
          log.step(step.stepId, `Simulation failed`);
        }
      } catch (error) {
        failureCount++;
        const errorMsg = error instanceof Error ? error.message : String(error);
        log.step(step.stepId, `Simulation error: ${errorMsg}`);
      }
    }

    log.info(`Simulation complete. Success: ${successCount}, Failures: ${failureCount}`);
  }

  private async loadCompletedSteps(): Promise<Set<string>> {
    try {
      const content = await fs.readFile(this.receiptsFile, 'utf-8');
      const lines = content.trim().split('\n').filter(line => line);
      const completed = new Set<string>();

      for (const line of lines) {
        try {
          const receipt = JSON.parse(line) as ExecutionReceipt;
          if (receipt.status === 'success') {
            completed.add(receipt.stepId);
          }
        } catch {
          continue;
        }
      }

      return completed;
    } catch {
      return new Set();
    }
  }

  private async saveReceipt(receipt: ExecutionReceipt): Promise<void> {
    const line = JSON.stringify(receipt) + '\n';
    await fs.appendFile(this.receiptsFile, line);
  }

  private calculateGasJitter(gasPrice: bigint, jitterPct: number): bigint {
    const jitterRange = Number(gasPrice) * jitterPct;
    const jitter = (Math.random() * 2 - 1) * jitterRange;
    return BigInt(Math.floor(jitter));
  }

  async getExecutionStats(): Promise<{ total: number; success: number; failed: number }> {
    try {
      const content = await fs.readFile(this.receiptsFile, 'utf-8');
      const lines = content.trim().split('\n').filter(line => line);

      let success = 0;
      let failed = 0;

      for (const line of lines) {
        try {
          const receipt = JSON.parse(line) as ExecutionReceipt;
          if (receipt.status === 'success') success++;
          else failed++;
        } catch {
          continue;
        }
      }

      return { total: lines.length, success, failed };
    } catch {
      return { total: 0, success: 0, failed: 0 };
    }
  }
}