import { ethers, parseUnits } from 'ethers';
import { createObjectCsvWriter } from 'csv-writer';
import * as fs from 'fs/promises';
import * as path from 'path';
import { WalletManager } from '../wallets';
import { FundBnbOptions, BalanceInfo } from '../types';
import { log } from '../utils/logger';
import { sleep } from '../utils/sleep';

interface FundingRecord {
  index: number;
  address: string;
  amount: string;
  txHash?: string;
  status: 'pending' | 'success' | 'failed';
  error?: string;
}

export class BnbFaucet {
  private walletManager: WalletManager;
  private provider: ethers.JsonRpcProvider;

  constructor(walletManager: WalletManager, provider: ethers.JsonRpcProvider) {
    this.walletManager = walletManager;
    this.provider = provider;
  }

  async fundWallets(options: FundBnbOptions): Promise<void> {
    const { per, toIndexRange, fromIndex = 0 } = options;
    const outputDir = './out';

    const amountWei = parseUnits(per.toString(), 18);
    const range = this.parseIndexRange(toIndexRange);
    const wallets = this.walletManager.deriveRange(range.start, range.count);
    const fromWallet = this.walletManager.getSigner(fromIndex);

    const fromBalance = await this.provider.getBalance(fromWallet.address);
    const totalRequired = amountWei * BigInt(wallets.length);
    const bufferRequired = totalRequired * BigInt(11000) / BigInt(10000);

    if (fromBalance < bufferRequired) {
      throw new Error(
        `Insufficient BNB. Have: ${ethers.formatEther(fromBalance)}, Need: ${ethers.formatEther(bufferRequired)}`
      );
    }

    log.info(`Funding ${wallets.length} wallets with ${ethers.formatEther(amountWei)} BNB each`);
    log.info(`Total required: ${ethers.formatEther(totalRequired)} BNB`);

    const records: FundingRecord[] = wallets.map(w => ({
      index: w.index,
      address: w.address,
      amount: ethers.formatEther(amountWei),
      status: 'pending' as const,
    }));

    const csvFile = path.join(outputDir, 'bnb_funding.csv');
    const csvWriter = createObjectCsvWriter({
      path: csvFile,
      header: [
        { id: 'index', title: 'Index' },
        { id: 'address', title: 'Address' },
        { id: 'amount', title: 'Amount (BNB)' },
        { id: 'txHash', title: 'Tx Hash' },
        { id: 'status', title: 'Status' },
        { id: 'error', title: 'Error' },
      ],
    });

    await csvWriter.writeRecords([]);

    let successCount = 0;
    let failureCount = 0;

    for (let i = 0; i < wallets.length; i++) {
      const wallet = wallets[i];
      const record = records[i];

      try {
        log.info(`Funding wallet ${wallet.index} (${wallet.address})`);

        const gasPrice = await this.provider.getFeeData().then(d => d.gasPrice || parseUnits('5', 'gwei'));
        const gasLimit = BigInt(21000);
        const gasCost = gasPrice * gasLimit;

        const tx = await fromWallet.sendTransaction({
          to: wallet.address,
          value: amountWei,
          gasLimit,
          gasPrice,
        });

        log.tx(tx.hash, `Sent ${ethers.formatEther(amountWei)} BNB to wallet ${wallet.index}`);

        const receipt = await tx.wait();

        if (receipt && receipt.status === 1) {
          record.txHash = receipt.hash;
          record.status = 'success';
          successCount++;
          log.info(`Successfully funded wallet ${wallet.index}`);
        } else {
          record.status = 'failed';
          record.error = 'Transaction failed';
          failureCount++;
        }
      } catch (error) {
        record.status = 'failed';
        record.error = error instanceof Error ? error.message : String(error);
        failureCount++;
        log.error(`Failed to fund wallet ${wallet.index}: ${record.error}`);
      }

      await csvWriter.writeRecords([record]);

      if (i < wallets.length - 1) {
        await sleep(2000 + Math.random() * 3000);
      }
    }

    log.info(`Funding complete. Success: ${successCount}, Failures: ${failureCount}`);
    log.info(`CSV saved to ${csvFile}`);
  }

  async getBalances(indices: number[]): Promise<BalanceInfo[]> {
    const wallets = this.walletManager.deriveRange(indices[0], indices.length);
    const balances: BalanceInfo[] = [];

    for (const wallet of wallets) {
      const balance = await this.provider.getBalance(wallet.address);
      balances.push({
        index: wallet.index,
        address: wallet.address,
        balanceWei: balance,
        balanceFormatted: ethers.formatEther(balance),
      });
    }

    return balances;
  }

  private parseIndexRange(range?: string): { start: number; count: number } {
    if (!range) {
      return { start: 1, count: 40 };
    }

    if (range.includes('..')) {
      const [start, end] = range.split('..').map(n => parseInt(n, 10));
      return { start, count: end - start + 1 };
    }

    const count = parseInt(range, 10);
    return { start: 1, count };
  }
}