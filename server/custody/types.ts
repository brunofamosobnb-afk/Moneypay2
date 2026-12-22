export type CustodyProviderId = 'bitgo' | 'fireblocks' | 'none';

export type CustodyEnvironment = 'sandbox' | 'production';

export type CustodyConnectionState =
  | 'not_configured'
  | 'pending_integration'
  | 'connected'
  | 'error'
  | 'disabled';

export interface SupportedAssetNetworkPair {
  asset: 'USDT' | 'USDC' | 'BTC' | 'ETH' | 'SOL' | 'BNB' | 'TRX' | 'XRP';
  networkCode: string;
  networkName: string;
  bitgoCoinSandbox: string;
  bitgoCoinProd: string;
  fireblocksAssetSandbox: string;
  fireblocksAssetProd: string;
  requiresMemoTag: boolean;
  defaultConfirmations: number;
  defaultMinDeposit: number;
  defaultNetworkFee: number;
  addressRegex: string;
}

export interface ProviderConfigStatus {
  provider: CustodyProviderId;
  label: string;
  environment: CustodyEnvironment;
  configured: boolean;
  missingEnvVars: string[];
  apiBaseUrl: string;
  webhookConfigured: boolean;
  supportedNetworks: string[];
  notes: string;
}

export interface ConnectionTestResult {
  ok: boolean;
  provider: CustodyProviderId | string;
  environment: CustodyEnvironment;
  connectionState: CustodyConnectionState;
  testedAt: string;
  message: string;
  error?: string;
  latencyMs?: number;
  realApiChecked: boolean;
}

export interface AddressGenerationResult {
  ok: boolean;
  provider: CustodyProviderId;
  environment: CustodyEnvironment;
  asset: string;
  networkCode: string;
  address?: string;
  memoTag?: string;
  providerAddressId?: string;
  error?: string;
  code:
    | 'ok'
    | 'provider_not_configured'
    | 'unsupported_pair'
    | 'provider_error';
}

export interface WalletBalanceQueryResult {
  ok: boolean;
  provider: CustodyProviderId;
  asset: string;
  networkCode: string;
  availableBalance?: string;
  confirmedBalance?: string;
  spendableBalance?: string;
  error?: string;
}

export interface WithdrawalBroadcastResult {
  ok: boolean;
  provider: CustodyProviderId;
  status: 'blocked_no_provider' | 'pending_approval' | 'submitted' | 'error';
  providerTxId?: string;
  txHash?: string;
  error?: string;
}

export interface CustodyWebhookEvent {
  deliveryId: string;
  provider: CustodyProviderId;
  eventType: string;
  txHash: string;
  asset: string;
  networkCode: string;
  toAddress: string;
  amount: number;
  confirmations: number;
  rawTimestamp?: string;
}

export interface WalletDiagnosticCheck {
  id: string;
  label: string;
  status: 'ok' | 'warning' | 'error';
  code: string;
  detail: string;
}

export interface WalletDiagnosticResult {
  ok: boolean;
  provider: CustodyProviderId;
  environment: CustodyEnvironment;
  configuredEnvironment?: CustodyEnvironment | 'custom';
  apiBaseUrl: string;
  asset: string;
  networkCode: string;
  baseCoin: string;
  tokenCoin?: string;
  overallStatus:
    | 'ready'
    | 'missing_token'
    | 'missing_wallet'
    | 'environment_mismatch'
    | 'auth_failed'
    | 'permission_denied'
    | 'coin_unsupported'
    | 'token_not_enabled'
    | 'wallet_not_found'
    | 'provider_error';
  summary: string;
  tokenScopes?: string[];
  tokenExpiresAt?: string;
  enterpriseAccessible?: boolean;
  enterpriseIdPresent?: boolean;
  walletIdSource?: 'env_pair' | 'env_base_chain' | 'request_param' | 'discovered' | 'none';
  walletFound?: boolean;
  wallet?: {
    id: string;
    coin: string;
    label?: string;
    type?: string;
    receiveAddress?: string;
    baseBalanceString?: string;
    tokenEnabled?: boolean;
    tokenBalanceString?: string;
    tokenConfirmedBalanceString?: string;
    tokenSpendableBalanceString?: string;
  };
  discoveredWalletsCount?: number;
  checks: WalletDiagnosticCheck[];
  testedAt: string;
  latencyMs?: number;
}

export interface CustodyProviderAdapter {
  readonly id: CustodyProviderId;
  readonly label: string;
  getStatus(env: CustodyEnvironment): ProviderConfigStatus;
  testConnection(env: CustodyEnvironment): Promise<ConnectionTestResult>;
  requestDepositAddress(params: {
    userId: string;
    pair: SupportedAssetNetworkPair;
    env: CustodyEnvironment;
    walletId?: string;
  }): Promise<AddressGenerationResult>;
  queryWalletBalance(params: {
    pair: SupportedAssetNetworkPair;
    env: CustodyEnvironment;
    walletId?: string;
  }): Promise<WalletBalanceQueryResult>;
  diagnoseWallet?(params: {
    pair: SupportedAssetNetworkPair;
    env: CustodyEnvironment;
    walletId?: string;
  }): Promise<WalletDiagnosticResult>;
  verifyWebhookSignature(params: {
    rawBody: Buffer;
    headers: Record<string, string | string[] | undefined>;
  }): { valid: boolean; reason: string };
}
