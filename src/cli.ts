#!/usr/bin/env node

import { Command } from 'commander';
import { ethers } from 'ethers';
import { config } from './config';
import { PRIVACY_BANNER } from './banner';
import { WalletManager } from './wallets';
import { TokenAdapter } from './token';
import { DistributionPlanner } from './planner';
import { PlanExecutor } from './executor';
import { BnbFaucet } from './faucet';
import { formatBalancesTable, formatExecutionStats } from './utils/table';
import { log } from './utils/logger';
import * as path from 'path';

console.log(PRIVACY_BANNER);

const program = new Command();

program
  .name('tok-fanout')
  .description('$TOK Fan-out Distributor - Privacy-focused token distribution CLI')
  .version('1.1.0');

program
  .command('derive')
  .description('Derive N child addresses from mnemonic')
  .option('-c, --count <number>', 'Number of addresses to derive', config.DERIVE_COUNT.toString())
  .option('-s, --start <number>', 'Starting index', config.DERIVE_START.toString())
  .option('-p, --path <string>', 'HD derivation path', config.HD_PATH)
  .option('-o, --out <string>', 'Output directory', './out')
  .action(async (options) => {
    try {
      const count = parseInt(options.count);
      const start = parseInt(options.start);

      log.info(`Deriving ${count} addresses starting from index ${start}`);

      const walletManager = new WalletManager(config.MNEMONIC, options.path);
      const wallets = walletManager.deriveRange(start, count);

      const outputFile = path.join(options.out, 'addresses.csv');
      await walletManager.saveToCsv(wallets, outputFile);

      console.log(`\n✅ Derived ${count} addresses`);
      console.log(`📁 Saved to: ${outputFile}`);
    } catch (error) {
      log.error(`Derivation failed: ${error}`);
      process.exit(1);
    }
  });

program
  .command('plan')
  .description('Generate distribution plan')
  .option('-t, --total <string|number>', 'Total amount to distribute')
  .option('-f, --final-count <number>', 'Number of final recipients', config.FINAL_COUNT.toString())
  .option('-i, --intermediates <number>', 'Number of intermediate wallets', config.INTERMEDIATES.toString())
  .option('--hopC <number>', 'Probability of extra hop', config.HOPC_PROB.toString())
  .option('--seed <string>', 'Seed for deterministic planning', Math.random().toString(36))
  .option('--min-perc <number>', 'Minimum percentage per recipient', config.MIN_PCT.toString())
  .option('--max-perc <number>', 'Maximum percentage per recipient', config.MAX_PCT.toString())
  .option('--reserve-perc <number>', 'Reserve percentage', config.RESERVE_PCT.toString())
  .option('-o, --out <string>', 'Output directory', './out')
  .action(async (options) => {
    try {
      if (!options.total) {
        console.error('❌ --total is required');
        process.exit(1);
      }

      const provider = new ethers.JsonRpcProvider(config.RPC_URL);
      const walletManager = new WalletManager(config.MNEMONIC, config.HD_PATH);
      const tokenAdapter = new TokenAdapter(config.TOKEN_ADDRESS, provider);
      const planner = new DistributionPlanner(walletManager, tokenAdapter);

      const plan = await planner.createPlan(options);
      await planner.savePlan(plan, options.out);

      console.log(`\n✅ Plan created successfully`);
      console.log(`📋 Plan ID: ${plan.planId}`);
      console.log(`💰 Total: ${plan.summary.totalAmountFormatted} tokens`);
      console.log(`📊 Steps: ${plan.summary.totalSteps} (A: ${plan.summary.hopASteps}, B: ${plan.summary.hopBSteps}, C: ${plan.summary.hopCSteps})`);
      console.log(`📁 Saved to: ${path.join(options.out, 'plan.json')}`);
    } catch (error) {
      log.error(`Planning failed: ${error}`);
      process.exit(1);
    }
  });

program
  .command('dry-run')
  .description('Write plan files only (simulate execution)')
  .option('-p, --plan <string>', 'Plan file path', './out/plan.json')
  .option('-o, --out <string>', 'Output directory', './out')
  .action(async (options) => {
    try {
      const provider = new ethers.JsonRpcProvider(config.RPC_URL);
      const walletManager = new WalletManager(config.MNEMONIC, config.HD_PATH);
      const tokenAdapter = new TokenAdapter(config.TOKEN_ADDRESS, provider);

      const planner = new DistributionPlanner(walletManager, tokenAdapter);
      const plan = await planner.loadPlan(options.plan);
      const executor = new PlanExecutor(walletManager, tokenAdapter, options.out);

      await executor.executePlan(plan, { planFile: options.plan, simulate: true });

      console.log('\n✅ Dry-run completed');
      console.log('📊 Check logs above for simulation results');
    } catch (error) {
      log.error(`Dry-run failed: ${error}`);
      process.exit(1);
    }
  });

program
  .command('execute')
  .description('Execute plan on-chain')
  .option('-p, --plan <string>', 'Plan file path', './out/plan.json')
  .option('-b, --burst', 'Disable delays and jitter for faster execution', false)
  .option('-g, --gas-multiplier <number>', 'Gas price multiplier', '1.0')
  .action(async (options) => {
    try {
      console.log('\n⚠️  WARNING: This will execute real transactions on BSC mainnet');
      console.log('⚠️  This action cannot be undone and will spend gas fees');
      console.log('⚠️  Proceed only if you have reviewed the plan carefully\n');

      const provider = new ethers.JsonRpcProvider(config.RPC_URL);
      const walletManager = new WalletManager(config.MNEMONIC, config.HD_PATH);
      const tokenAdapter = new TokenAdapter(config.TOKEN_ADDRESS, provider);

      const planner = new DistributionPlanner(walletManager, tokenAdapter);
      const executor = new PlanExecutor(walletManager, tokenAdapter, './out');

      const plan = await planner.loadPlan(options.plan);

      console.log(`📋 Plan: ${plan.planId}`);
      console.log(`💰 Amount: ${plan.summary.totalAmountFormatted} tokens`);
      console.log(`📊 Steps: ${plan.summary.totalSteps}\n`);

      const gasMultiplier = parseFloat(options.gasMultiplier);
      await executor.executePlan(plan, {
        planFile: options.plan,
        burst: options.burst,
        gasMultiplier,
      });

      const stats = await executor.getExecutionStats();
      console.log('\n' + formatExecutionStats(stats));
    } catch (error) {
      log.error(`Execution failed: ${error}`);
      process.exit(1);
    }
  });

program
  .command('fund-bnb')
  .description('Optional: top up child wallets with BNB for selling ops')
  .option('-p, --per <string|number>', 'BNB amount per wallet')
  .option('-t, --to-index-range <string>', 'Target index range (e.g., "1..40")')
  .option('-f, --from-index <number>', 'Source wallet index', '0')
  .action(async (options) => {
    try {
      if (!options.per) {
        console.error('❌ --per is required');
        process.exit(1);
      }

      console.log('\n⚠️  WARNING: This will send real BNB to derived wallets');
      console.log('⚠️  This action cannot be undone and will spend gas fees\n');

      const provider = new ethers.JsonRpcProvider(config.RPC_URL);
      const walletManager = new WalletManager(config.MNEMONIC, config.HD_PATH);
      const faucet = new BnbFaucet(walletManager, provider);

      await faucet.fundWallets(options);

      console.log('\n✅ BNB funding completed');
      console.log('📁 Check bnb_funding.csv in output directory for details');
    } catch (error) {
      log.error(`BNB funding failed: ${error}`);
      process.exit(1);
    }
  });

program
  .command('balances')
  .description('Show token balances for derived wallets')
  .option('-c, --count <number>', 'Number of wallets to check', '10')
  .option('-s, --start <number>', 'Starting index', '0')
  .action(async (options) => {
    try {
      const provider = new ethers.JsonRpcProvider(config.RPC_URL);
      const walletManager = new WalletManager(config.MNEMONIC, config.HD_PATH);
      const tokenAdapter = new TokenAdapter(config.TOKEN_ADDRESS, provider);

      const count = parseInt(options.count);
      const start = parseInt(options.start);

      const wallets = walletManager.deriveRange(start, count);
      const addresses = wallets.map(w => w.address);

      const balances = await tokenAdapter.getBalances(addresses);

      console.log('\n💰 Token Balances:\n');
      console.log(formatBalancesTable(balances));
    } catch (error) {
      log.error(`Balance check failed: ${error}`);
      process.exit(1);
    }
  });

if (process.argv.length < 3) {
  program.help();
}

program.parse();