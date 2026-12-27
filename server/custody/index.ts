import { bitgoAdapter } from './bitgoAdapter.js';
import { fireblocksAdapter } from './fireblocksAdapter.js';
import {
  CustodyEnvironment,
  CustodyProviderAdapter,
  CustodyProviderId,
  ProviderConfigStatus,
  SupportedAssetNetworkPair,
} from './types.js';

/**
 * Authoritative supported asset × network matrix for custody providers.
 * Only officially mapped pairs may be requested through BitGo / Fireblocks.
 */
export const SUPPORTED_CUSTODY_PAIRS: SupportedAssetNetworkPair[] = [
  {
    asset: 'BTC',
    networkCode: 'BTC',
    networkName: 'Bitcoin',
    bitgoCoinSandbox: 'tbtc',
    bitgoCoinProd: 'btc',
    fireblocksAssetSandbox: 'BTC_TEST',
    fireblocksAssetProd: 'BTC',
    requiresMemoTag: false,
    defaultConfirmations: 3,
    defaultMinDeposit: 0.0002,
    defaultNetworkFee: 0.00015,
    addressRegex: '^(bc1[ac-hj-np-z02-9]{25,87}|tb1[ac-hj-np-z02-9]{25,87}|[13mn2][a-km-zA-HJ-NP-Z1-9]{25,34})$',
  },
  {
    asset: 'ETH',
    networkCode: 'ERC20',
    networkName: 'Ethereum ERC20',
    bitgoCoinSandbox: 'hteth',
    bitgoCoinProd: 'eth',
    fireblocksAssetSandbox: 'ETH_TEST5',
    fireblocksAssetProd: 'ETH',
    requiresMemoTag: false,
    defaultConfirmations: 12,
    defaultMinDeposit: 0.005,
    defaultNetworkFee: 0.0012,
    addressRegex: '^0x[a-fA-F0-9]{40}$',
  },
  {
    asset: 'USDT',
    networkCode: 'ERC20',
    networkName: 'Ethereum ERC20',
    bitgoCoinSandbox: 'hteth:tusdt',
    bitgoCoinProd: 'erc20:usdt',
    fireblocksAssetSandbox: 'USDT_TEST',
    fireblocksAssetProd: 'USDT_ERC20',
    requiresMemoTag: false,
    defaultConfirmations: 12,
    defaultMinDeposit: 15,
    defaultNetworkFee: 4.5,
    addressRegex: '^0x[a-fA-F0-9]{40}$',
  },
  {
    asset: 'USDC',
    networkCode: 'ERC20',
    networkName: 'Ethereum ERC20',
    bitgoCoinSandbox: 'hteth:tusdc',
    bitgoCoinProd: 'erc20:usdc',
    fireblocksAssetSandbox: 'USDC_TEST',
    fireblocksAssetProd: 'USDC',
    requiresMemoTag: false,
    defaultConfirmations: 12,
    defaultMinDeposit: 15,
    defaultNetworkFee: 4.5,
    addressRegex: '^0x[a-fA-F0-9]{40}$',
  },
  {
    asset: 'BNB',
    networkCode: 'BEP20',
    networkName: 'BNB Smart Chain BEP20',
    bitgoCoinSandbox: 'tbsc',
    bitgoCoinProd: 'bsc',
    fireblocksAssetSandbox: 'BNB_TEST',
    fireblocksAssetProd: 'BNB_BSC',
    requiresMemoTag: false,
    defaultConfirmations: 15,
    defaultMinDeposit: 0.02,
    defaultNetworkFee: 0.0008,
    addressRegex: '^0x[a-fA-F0-9]{40}$',
  },
  {
    asset: 'USDT',
    networkCode: 'BEP20',
    networkName: 'BNB Smart Chain BEP20',
    bitgoCoinSandbox: 'tbsc:usdt',
    bitgoCoinProd: 'bsc:usdt',
    fireblocksAssetSandbox: 'USDT_BSC_TEST',
    fireblocksAssetProd: 'USDT_BSC',
    requiresMemoTag: false,
    defaultConfirmations: 15,
    defaultMinDeposit: 8,
    defaultNetworkFee: 0.5,
    addressRegex: '^0x[a-fA-F0-9]{40}$',
  },
  {
    asset: 'USDC',
    networkCode: 'BEP20',
    networkName: 'BNB Smart Chain BEP20',
    bitgoCoinSandbox: 'tbsc:usdc',
    bitgoCoinProd: 'bsc:usdc',
    fireblocksAssetSandbox: 'USDC_BSC_TEST',
    fireblocksAssetProd: 'USDC_BSC',
    requiresMemoTag: false,
    defaultConfirmations: 15,
    defaultMinDeposit: 8,
    defaultNetworkFee: 0.5,
    addressRegex: '^0x[a-fA-F0-9]{40}$',
  },
  {
    asset: 'TRX',
    networkCode: 'TRC20',
    networkName: 'Tron TRC20',
    bitgoCoinSandbox: 'ttrx',
    bitgoCoinProd: 'trx',
    fireblocksAssetSandbox: 'TRX_TEST',
    fireblocksAssetProd: 'TRX',
    requiresMemoTag: false,
    defaultConfirmations: 19,
    defaultMinDeposit: 25,
    defaultNetworkFee: 1.0,
    addressRegex: '^T[1-9A-HJ-NP-Za-km-z]{33}$',
  },
  {
    asset: 'USDT',
    networkCode: 'TRC20',
    networkName: 'Tron TRC20',
    bitgoCoinSandbox: 'ttrx:usdt',
    bitgoCoinProd: 'trx:usdt',
    fireblocksAssetSandbox: 'USDT_TRX_TEST4',
    fireblocksAssetProd: 'TRX_USDT_S2UZ',
    requiresMemoTag: false,
    defaultConfirmations: 19,
    defaultMinDeposit: 8,
    defaultNetworkFee: 1.0,
    addressRegex: '^T[1-9A-HJ-NP-Za-km-z]{33}$',
  },
  {
    asset: 'SOL',
    networkCode: 'SPL',
    networkName: 'Solana',
    bitgoCoinSandbox: 'tsol',
    bitgoCoinProd: 'sol',
    fireblocksAssetSandbox: 'SOL_TEST',
    fireblocksAssetProd: 'SOL',
    requiresMemoTag: false,
    defaultConfirmations: 1,
    defaultMinDeposit: 0.05,
    defaultNetworkFee: 0.01,
    addressRegex: '^[1-9A-HJ-NP-Za-km-z]{32,44}$',
  },
  {
    asset: 'USDT',
    networkCode: 'SPL',
    networkName: 'Solana',
    bitgoCoinSandbox: 'tsol:usdt',
    bitgoCoinProd: 'sol:usdt',
    fireblocksAssetSandbox: 'USDT_SOL_TEST',
    fireblocksAssetProd: 'USDT_SOL',
    requiresMemoTag: false,
    defaultConfirmations: 1,
    defaultMinDeposit: 8,
    defaultNetworkFee: 0.8,
    addressRegex: '^[1-9A-HJ-NP-Za-km-z]{32,44}$',
  },
  {
    asset: 'USDC',
    networkCode: 'SPL',
    networkName: 'Solana',
    bitgoCoinSandbox: 'tsol:usdc',
    bitgoCoinProd: 'sol:usdc',
    fireblocksAssetSandbox: 'USDC_SOL_TEST',
    fireblocksAssetProd: 'USDC_SOL',
    requiresMemoTag: false,
    defaultConfirmations: 1,
    defaultMinDeposit: 8,
    defaultNetworkFee: 0.8,
    addressRegex: '^[1-9A-HJ-NP-Za-km-z]{32,44}$',
  },
  {
    asset: 'XRP',
    networkCode: 'XRP',
    networkName: 'XRP Ledger',
    bitgoCoinSandbox: 'txrp',
    bitgoCoinProd: 'xrp',
    fireblocksAssetSandbox: 'XRP_TEST',
    fireblocksAssetProd: 'XRP',
    requiresMemoTag: true,
    defaultConfirmations: 1,
    defaultMinDeposit: 10,
    defaultNetworkFee: 0.25,
    addressRegex: '^r[1-9A-HJ-NP-Za-km-z]{24,34}$',
  },
];

const ADAPTERS: Record<'bitgo' | 'fireblocks', CustodyProviderAdapter> = {
  bitgo: bitgoAdapter,
  fireblocks: fireblocksAdapter,
};

export function getCustodyAdapter(provider?: CustodyProviderId): CustodyProviderAdapter | null {
  if (provider === 'bitgo' || provider === 'fireblocks') return ADAPTERS[provider];
  const preferred = (process.env.CUSTODY_ACTIVE_PROVIDER || 'bitgo').trim().toLowerCase();
  if (preferred === 'fireblocks') return fireblocksAdapter;
  if (preferred === 'bitgo') return bitgoAdapter;
  return null;
}

export function getAllProviderStatuses(env: CustodyEnvironment): ProviderConfigStatus[] {
  return [bitgoAdapter.getStatus(env), fireblocksAdapter.getStatus(env)];
}

export function getActiveConfiguredProvider(env: CustodyEnvironment): CustodyProviderAdapter | null {
  const preferred = (process.env.CUSTODY_ACTIVE_PROVIDER || 'bitgo').trim().toLowerCase();
  const order: ('bitgo' | 'fireblocks')[] =
    preferred === 'fireblocks' ? ['fireblocks', 'bitgo'] : ['bitgo', 'fireblocks'];
  for (const id of order) {
    const adapter = ADAPTERS[id];
    if (adapter.getStatus(env).configured) return adapter;
  }
  return null;
}

export function findCustodyPair(asset: string, networkCode: string): SupportedAssetNetworkPair | undefined {
  const a = asset.trim().toUpperCase();
  const n = networkCode.trim().toUpperCase();
  return SUPPORTED_CUSTODY_PAIRS.find((p) => p.asset === a && p.networkCode === n);
}
