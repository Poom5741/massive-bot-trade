import { BalanceInfo } from '../types';

export function formatBalancesTable(balances: BalanceInfo[]): string {
  if (balances.length === 0) {
    return 'No balances to display';
  }

  const maxIndexLength = Math.max(...balances.map(b => b.index.toString().length));
  const maxAddressLength = Math.max(10, ...balances.map(b => b.address.length));
  const maxBalanceLength = Math.max(...balances.map(b => b.balanceFormatted.length));

  const indexCol = 'Index'.padEnd(maxIndexLength);
  const addressCol = 'Address'.padEnd(maxAddressLength);
  const balanceCol = 'Balance'.padEnd(maxBalanceLength);

  const header = `${indexCol} | ${addressCol} | ${balanceCol}`;
  const separator = '-'.repeat(header.length);

  const rows = balances
    .sort((a, b) => a.index - b.index)
    .map(b => {
      const index = b.index.toString().padEnd(maxIndexLength);
      const address = b.address.padEnd(maxAddressLength);
      const balance = b.balanceFormatted.padEnd(maxBalanceLength);
      return `${index} | ${address} | ${balance}`;
    });

  return [header, separator, ...rows].join('\n');
}

export function formatExecutionStats(stats: { total: number; success: number; failed: number }): string {
  const successRate = stats.total > 0 ? ((stats.success / stats.total) * 100).toFixed(1) : '0.0';

  return [
    'Execution Statistics:',
    `  Total:     ${stats.total}`,
    `  Success:   ${stats.success} (${successRate}%)`,
    `  Failed:    ${stats.failed}`,
    '',
  ].join('\n');
}