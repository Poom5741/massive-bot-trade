import { ethers, Contract, Signer, parseUnits, formatUnits } from 'ethers';
import { TokenInfo, BalanceInfo } from '../types';
import { log } from '../utils/logger';

const ERC20_ABI = [
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function totalSupply() view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
  "function transfer(address to, uint256 amount) returns (bool)",
  "function estimateGas.transfer(address to, uint256 amount) view returns (uint256)",
];

export class TokenAdapter {
  private contract: Contract;

  constructor(address: string, signerOrProvider: Signer | ethers.JsonRpcProvider) {
    this.contract = new Contract(address, ERC20_ABI, signerOrProvider);
  }

  async getTokenInfo(): Promise<TokenInfo> {
    const [name, symbol, decimals, totalSupply] = await Promise.all([
      this.contract.name(),
      this.contract.symbol(),
      this.contract.decimals(),
      this.contract.totalSupply(),
    ]);

    return {
      address: await this.contract.getAddress(),
      name,
      symbol,
      decimals: Number(decimals),
      totalSupply,
    };
  }

  async getBalance(address: string): Promise<bigint> {
    return await this.contract.balanceOf(address);
  }

  async getBalances(addresses: string[]): Promise<BalanceInfo[]> {
    const balances = await Promise.all(
      addresses.map(async (addr, index) => {
        const balance = await this.getBalance(addr);
        const decimals = await this.contract.decimals();
        return {
          index,
          address: addr,
          balanceWei: balance,
          balanceFormatted: formatUnits(balance, Number(decimals)),
        };
      })
    );

    return balances;
  }

  async transfer(to: string, amountWei: bigint): Promise<ethers.TransactionResponse> {
    const tx = await this.contract.transfer(to, amountWei);
    log.tx(tx.hash, `Transfer initiated: ${formatUnits(amountWei, await this.contract.decimals())} to ${to}`);
    return tx;
  }

  async estimateTransferGas(to: string, amountWei: bigint): Promise<bigint> {
    try {
      return await this.contract.transfer.estimateGas(to, amountWei);
    } catch (error) {
      log.error(`Gas estimation failed for transfer to ${to}: ${error}`);
      throw error;
    }
  }

  async simulateTransfer(to: string, amountWei: bigint): Promise<boolean> {
    try {
      await this.contract.transfer.staticCall(to, amountWei);
      return true;
    } catch (error) {
      log.error(`Simulation failed for transfer to ${to}: ${error}`);
      return false;
    }
  }

  async getAllowance(owner: string, spender: string): Promise<bigint> {
    return await this.contract.allowance(owner, spender);
  }

  parseAmount(amount: string | number, decimals?: number): bigint {
    const decimalsToUse = decimals ?? 18;
    return parseUnits(amount.toString(), decimalsToUse);
  }

  formatAmount(amountWei: bigint, decimals?: number): string {
    const decimalsToUse = decimals ?? 18;
    return formatUnits(amountWei, decimalsToUse);
  }

  getContract(): Contract {
    return this.contract;
  }

  async decimals(): Promise<number> {
    return Number(await this.contract.decimals());
  }
}