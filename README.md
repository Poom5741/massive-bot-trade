# TOK Fan-out Distributor

A TypeScript CLI for privacy-focused ERC-20 token distribution on BSC or any EVM RPC. It derives wallets from a single mnemonic, plans multi-hop token fan-out with reproducible randomness, and executes on-chain with realistic timing.

> Disclaimer: Use responsibly and for legitimate token grants only. This tool reduces clustering visibility but cannot guarantee anonymity.

---

## 1. Project Overview

- Purpose: Enable secure, reproducible, and privacy-aware fan-out distributions of an ERC-20 token from one source to many recipients via intermediates and optional extra hops.
- Core Functionality:
  - HD wallet derivation from mnemonic
  - Distribution planning with Dirichlet-based weights clamped by min/max percent
  - Deterministic seeding for reproducible plans
  - Multi-hop execution (A: source→intermediates, B: intermediates→finals, optional C hop)
  - Dry-run simulation, gas jitter, burst mode, resume support via receipts
- Key Features:
  - Deterministic planning with seed
  - Fine-grained percent bounds and reserve
  - Address derivation CSV export
  - Structured logs and receipts tracking

### High-level Architecture

```mermaid
graph LR;
  CLI[CLI commander] --> CFG[Config + Zod];
  CFG --> WM[WalletManager];
  CFG --> TK[TokenAdapter ethers];
  CLI --> PL[DistributionPlanner];
  PL --> WM;
  PL --> TK;
  PL -- plan.json + preview.csv --> Files;
  CLI --> EX[PlanExecutor];
  EX --> WM;
  EX --> TK;
  TK --> RPC[EVM RPC];
  EX -- receipts.jsonl --> Files;
  CLI --> Faucet[BnbFaucet];
  Faucet --> WM;
  Faucet --> RPC;
```

### Technologies
- Runtime: `Node.js >= 20`, `TypeScript`
- Blockchain: `ethers v6`
- CLI: `commander`
- Validation: `zod`
- Logging: `pino` + `pino-pretty`
- Planning: `seedrandom`, custom Dirichlet + clamp
- CSV: `csv-writer`
- IDs: `uuid`
- Tests: `vitest`
- Optional (from requirements): Foundry/Anvil for Solidity-level tests

---

## 2. Installation Guide

### System Requirements
- Node.js `>=20`
- npm (or yarn/pnpm) and internet access to fetch dependencies
- An EVM RPC URL (e.g., BSC mainnet) for planning and execution
- Optional: Foundry (`anvil`, `forge`) for local Solidity testing

### Steps

- Clone and install:
```bash
git clone <repo-url> tok-whale-bot
cd tok-whale-bot
npm install
```

- Configure environment:
```bash
cp .env.example .env
# Edit .env with your RPC, mnemonic, token address, etc.
```

- Build (for running compiled CLI):
```bash
npm run build
```

- Run tests:
```bash
npm run test
```

- Optional Foundry (from requirements):
```bash
# Install Foundry
curl -L https://foundry.paradigm.xyz | bash
foundryup
# Start anvil (optional fork)
# anvil --fork-url https://bsc-dataseed.binance.org --fork-block-number 41000000
```

### Dependency Tree (logical)
```mermaid
graph TD;
  A[CLI] --> B[Config];
  A --> C[WalletManager];
  A --> D[TokenAdapter];
  A --> E[DistributionPlanner];
  A --> F[PlanExecutor];
  A --> G[BnbFaucet];
  E --> C;
  E --> D;
  F --> C;
  F --> D;
  D --> H[EVM RPC];
  E --> I[Dirichlet + clamp];
  F --> J[Receipts];
  E --> K[Plan + Preview CSV];
```

---

## 3. Configuration

Environment variables (see `.env.example`):
```bash
RPC_URL=https://bsc-dataseed.binance.org
MNEMONIC="replace with your 12/24 words"
TOKEN_ADDRESS=0xb20c3c3f44b2af0ee93ab5ebddb32acca0fe04a2
HD_PATH=m/44'/60'/0'/0/
DERIVE_START=0
DERIVE_COUNT=60
INTERMEDIATES=4
FINAL_COUNT=40
HOPC_PROB=0.10
MIN_PCT=0.005
MAX_PCT=0.03
RESERVE_PCT=0.005
MIN_DELAY_SEC=30
MAX_DELAY_SEC=300
GAS_PRICE_JITTER_PCT=0.15
```

- Defaults and validations are enforced in `src/config/schema.ts` via `zod`.
- Constraints:
  - `MIN_PCT * FINAL_COUNT <= 1 - RESERVE_PCT`
  - `MAX_PCT >= MIN_PCT`
  - `FINAL_COUNT > INTERMEDIATES + 1`
  - `MIN_DELAY_SEC <= MAX_DELAY_SEC`

### Example `.env`
```bash
RPC_URL=https://bsc-dataseed.binance.org
MNEMONIC="test test test test test test test test test test test junk"
TOKEN_ADDRESS=0xb20c3c3f44b2af0ee93ab5ebddb32acca0fe04a2
HD_PATH=m/44'/60'/0'/0/
```

### Configuration Flow
```mermaid
graph LR;
  Env[.env] --> Zod[ConfigSchema zod];
  Zod --> CFG[Config object];
  CFG --> CLI;
  CFG --> Planner;
  CFG --> Executor;
  CFG --> Faucet;
  CFG --> WalletManager;
  CFG --> TokenAdapter;
```

- Override defaults: set env vars in `.env` or export as shell envs before running `tok-fanout`.

---

## 4. Usage Documentation

All commands can be run via compiled binary `tok-fanout` (after `npm run build`) or `node dist/cli.js`.

### Commands

- Derive
```bash
tok-fanout derive \
  --count 40 \
  --start 0 \
  --path "m/44'/60'/0'/0/" \
  --out ./out
```

- Plan
```bash
tok-fanout plan \
  --total 10000 \
  --final-count 40 \
  --intermediates 4 \
  --hopC 0.1 \
  --seed myseed123 \
  --min-perc 0.005 \
  --max-perc 0.03 \
  --reserve-perc 0.005 \
  --out ./out
```

- Dry-run (simulate transfers)
```bash
tok-fanout dry-run --plan ./out/plan.json --out ./out
```

- Execute (real transactions)
```bash
tok-fanout execute --plan ./out/plan.json --burst --gas-multiplier 1.05
```

- Fund BNB
```bash
tok-fanout fund-bnb --per 0.005 --to-index-range 1..40 --from-index 0
```

- Balances
```bash
tok-fanout balances --count 10 --start 0
```

### Common Use Cases

- Deterministic plan for audits:
```bash
tok-fanout plan --total 5000 --seed audit-seed-001 --out ./out
```
- Minimal reserve and tight bounds:
```bash
tok-fanout plan --total 2000 --min-perc 0.01 --max-perc 0.02 --reserve-perc 0.002
```
- Quick execution (reduce delays/jitter):
```bash
tok-fanout execute --plan ./out/plan.json --burst --gas-multiplier 1.2
```

### Workflows

- Planning and Execution
```mermaid
sequenceDiagram
  participant U as User
  participant CLI as CLI
  participant PL as Planner
  participant EX as Executor
  participant RPC as EVM RPC
  U->>CLI: plan --total ...
  CLI->>PL: createPlan(options)
  PL->>PL: sampleDirichlet + clampWeights
  PL->>CLI: plan.json + preview.csv
  U->>CLI: dry-run/execute --plan plan.json
  CLI->>EX: executePlan(plan)
  EX->>RPC: transfer(...) per step
  EX->>CLI: receipts.jsonl
```

- Derive
```mermaid
graph LR;
  MN[Mnemonic] --> WM[WalletManager];
  WM --> CSV[addresses.csv];
```

- Fund BNB
```mermaid
graph LR;
  Source[Source Wallet] --> Faucet[BnbFaucet];
  Faucet --> Derived[Derived Wallets];
```

---

## 5. Troubleshooting

### Common Errors & Solutions
- "Configuration validation failed":
  - Check `.env` formatting; ensure mnemonic is 12 or 24 words, `RPC_URL` is valid.
- "Insufficient balance":
  - The source address does not have enough token to cover `total + reserve`.
  - Reduce `total` or fund the source wallet.
- Gas estimation failed:
  - Network congestion or invalid token adapter; verify `TOKEN_ADDRESS` is ERC-20 and chain is reachable.
- Execution halted due to insufficient funds/gas:
  - Increase `gas-multiplier` or add BNB to the source wallet.

### Diagnostic Commands
```bash
# Verify RPC availability
curl -s https://bsc-dataseed.binance.org | head -n 1

# Check balances
tok-fanout balances --count 1 --start 0

# Dry-run to inspect failures without broadcasting
tok-fanout dry-run --plan ./out/plan.json
```

### Decision Tree
```mermaid
graph TD;
  A[Error occurs] --> B{Config error?};
  B -- Yes --> C[Check .env, run again];
  B -- No --> D{Insufficient token?};
  D -- Yes --> E[Fund source wallet];
  D -- No --> F{Gas estimation fails?};
  F -- Yes --> G[Increase gas-multiplier or retry later];
  F -- No --> H[Network down?];
  H -- Yes --> I[Wait and retry];
  H -- No --> J[Open issue with logs];
```

---

## 6. Contributing Guidelines

### Development Workflow
```bash
# Install deps
npm install

# Lint, format, build, test
npm run lint
npm run build
npm run test

# Run CLI in dev
npm run dev
```

- Branching: feature branches per issue; keep PRs focused.
- Commits: clear messages; align with conventional descriptions.

### Coding Standards
- TypeScript, ESLint, Prettier configured.
- Avoid leaking sensitive data; never log mnemonics or private keys.
- Keep changes minimal and focused; match existing style.

### Pull Request Requirements
- Include tests for new logic (Vitest).
- Update docs for config or CLI changes.
- Ensure `npm run lint` and `npm run test` pass.

### Contribution Process
```mermaid
graph LR;
  Dev[Developer] --> Fork;
  Fork --> Feature[Feature Branch];
  Feature --> PR[Pull Request];
  PR --> Review;
  Review --> Merge;
  Merge --> Release;
```

---

## Edge Cases & Advanced Scenarios
- Large `FINAL_COUNT` with tight `MIN_PCT`/`MAX_PCT`:
  - Planner will clamp and iteratively normalize; ensure constraints are feasible.
- Rounding "dust":
  - Any residual dust is distributed across recipients within `MAX_PCT` capacity.
- Optional extra hop C:
  - Adjust `HOPC_PROB` to vary stealthiness vs. gas cost.
- Burst mode:
  - Disables delays and gas jitter; faster execution but more correlated timing.

## Visual Examples
- Plan preview CSV produced in `out/plan_preview.csv` for inspection.
- Receipts appended in `out/receipts.jsonl`; can be grepped for status.

## License
MIT License. See `LICENSE`.