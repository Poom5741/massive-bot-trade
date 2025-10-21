import { ethers, HDNodeWallet } from 'ethers';
import { createObjectCsvWriter } from 'csv-writer';
import * as fs from 'fs/promises';
import * as path from 'path';
import { DerivedWallet } from '../types';
import { log } from '../utils/logger';

export class WalletManager {
  private mnemonic: string;
  private basePath: string;

  constructor(mnemonic: string, basePath: string) {
    this.mnemonic = mnemonic;
    this.basePath = basePath;
  }

  deriveWallet(index: number, includePrivateKey = false): DerivedWallet {
    const fullPath = `${this.basePath}${index}`;
    const wallet = HDNodeWallet.fromPhrase(this.mnemonic, undefined, fullPath);

    return {
      index,
      address: wallet.address,
      privateKey: includePrivateKey ? wallet.privateKey : undefined,
    };
  }

  deriveRange(startIndex: number, count: number, includePrivateKey = false): DerivedWallet[] {
    const wallets: DerivedWallet[] = [];

    for (let i = 0; i < count; i++) {
      wallets.push(this.deriveWallet(startIndex + i, includePrivateKey));
    }

    return wallets;
  }

  async saveToCsv(wallets: DerivedWallet[], outputPath: string): Promise<void> {
    const dir = path.dirname(outputPath);
    await fs.mkdir(dir, { recursive: true });

    const csvWriter = createObjectCsvWriter({
      path: outputPath,
      header: [
        { id: 'index', title: 'Index' },
        { id: 'address', title: 'Address' },
        { id: 'privateKey', title: 'PrivateKey' },
      ],
    });

    const records = wallets.map(w => ({
      index: w.index,
      address: w.address,
      privateKey: w.privateKey || '',
    }));

    await csvWriter.writeRecords(records);
    log.info(`Saved ${wallets.length} addresses to ${outputPath}`);
  }

  async loadFromCsv(filePath: string): Promise<DerivedWallet[]> {
    const content = await fs.readFile(filePath, 'utf-8');
    const lines = content.split('\n').filter(line => line.trim());

    if (lines.length <= 1) {
      throw new Error('CSV file is empty or invalid');
    }

    const wallets: DerivedWallet[] = [];

    for (let i = 1; i < lines.length; i++) {
      const parts = lines[i].split(',');
      if (parts.length >= 2) {
        wallets.push({
          index: parseInt(parts[0], 10),
          address: parts[1].trim(),
          privateKey: parts[2]?.trim() || undefined,
        });
      }
    }

    return wallets;
  }

  getSigner(index: number): HDNodeWallet {
    return HDNodeWallet.fromPhrase(this.mnemonic, undefined, `${this.basePath}${index}`);
  }
}