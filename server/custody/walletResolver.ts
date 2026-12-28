/**
 * Unified BitGo Wallet ID Resolution, USDC Activation Gate & Custody Ownership Verification
 *
 * Single source of truth used by:
 * - server/custody/bitgoAdapter.ts  (address derivation)
 * - server/custody/bitgoSolana.ts   (Solana / USDC SPL monitoring)
 * - server/custody/bitgoStatus.ts   (ERC20 / USDC ERC20 & SPL monitoring)
 * - server/finance/serviceRegistry.ts
 * - server.ts & api/_lib/moonpayCore.ts (Master Admin diagnostics & deposit attribution)
 *
 * Rules:
 * - Never invents wallet IDs or addresses.
 * - Preserves full backwards compatibility with existing environment variable names via ordered aliases.
 * - Explicitly flags conflicts when two alias env vars point to DIFFERENT wallet IDs.
 * - Guarantees address derivation and deposit monitoring resolve the exact same parent wallet ID.
 */

export type UnifiedWalletSource =
  | 'request_param'
  | 'env_pair'
  | 'env_base_chain'
  | 'env_alias'
  | 'none';

export interface UnifiedBitgoWalletResolution {
  asset: string;
  networkCode: string;
  walletId: string;
  source: UnifiedWalletSource;
  primaryEnvKey: string;
  envKeyUsed: string | null;
  checkedAliases: string[];
  conflict: boolean;
  conflictMessage: string | null;
  configuredAliases: Array<{ key: string; maskedId: string }>;
}

const EVM_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;
const SOLANA_BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

function maskId(id: string): string {
  const s = id.trim();
  if (s.length <= 8) return `${s.slice(0, 2)}***`;
  return `${s.slice(0, 4)}…${s.slice(-4)}`;
}

/**
 * Returns the canonical ordered list of env var aliases for a given (asset, networkCode).
 * For Solana (SPL), USDC, USDT, and SOL share the same BitGo parent wallet container (tsol / sol).
 * For Ethereum (ERC20), USDC and USDT share the same BitGo parent wallet container (hteth / eth).
 */
export function getBitgoWalletAliasKeys(asset: string, networkCode: string): string[] {
  const a = asset.trim().toUpperCase();
  const n = networkCode.trim().toUpperCase();

  if (n === 'SPL') {
    const primary = a === 'SOL' ? 'BITGO_WALLET_ID_SOL_SPL' : `BITGO_WALLET_ID_${a}_SPL`;
    return Array.from(
      new Set([
        primary,
        'BITGO_WALLET_ID_USDC_SPL',
        'BITGO_WALLET_ID_USDT_SPL',
        'BITGO_WALLET_ID_SOL_SPL',
      ]),
    );
  }

  if (n === 'ERC20') {
    const primary = a === 'ETH' ? 'BITGO_WALLET_ID_ETH_ERC20' : `BITGO_WALLET_ID_${a}_ERC20`;
    return Array.from(
      new Set([
        primary,
        'BITGO_WALLET_ID_USDC_ERC20',
        'BITGO_WALLET_ID_ETH_ERC20',
        'BITGO_WALLET_ID_USDT_ERC20',
      ]),
    );
  }

  const pairKey = `BITGO_WALLET_ID_${a}_${n}`;
  const baseMap: Record<string, string> = {
    BTC: 'BITGO_WALLET_ID_BTC',
    BEP20: 'BITGO_WALLET_ID_BSC_BEP20',
    TRC20: 'BITGO_WALLET_ID_TRX_TRC20',
  };
  const baseKey = baseMap[n];
  return baseKey && baseKey !== pairKey ? [pairKey, baseKey] : [pairKey];
}

/**
 * Resolves the BitGo wallet ID deterministically across derivation and monitoring.
 * Flags a conflict whenever two populated alias variables contain different wallet IDs.
 */
export function resolveUnifiedBitgoWalletId(params: {
  asset: string;
  networkCode: string;
  explicitWalletId?: string;
  env?: Record<string, string | undefined>;
}): UnifiedBitgoWalletResolution {
  const asset = params.asset.trim().toUpperCase();
  const networkCode = params.networkCode.trim().toUpperCase();
  const env = params.env || process.env;
  const checkedAliases = getBitgoWalletAliasKeys(asset, networkCode);
  const primaryEnvKey = checkedAliases[0];

  const populated: Array<{ key: string; value: string }> = [];
  for (const key of checkedAliases) {
    const val = String(env[key] || '').trim();
    if (val) populated.push({ key, value: val });
  }

  const uniqueValues = new Set(populated.map((p) => p.value));
  const conflict = uniqueValues.size > 1;
  const conflictMessage = conflict
    ? `Conflito de aliases BitGo para ${asset} (${networkCode}): as variáveis ${populated.map((p) => p.key).join(', ')} apontam para IDs de carteira diferentes. Uniformize para a mesma carteira antes de derivar ou monitorizar depósitos.`
    : null;

  const configuredAliases = populated.map((p) => ({
    key: p.key,
    maskedId: maskId(p.value),
  }));

  const explicit = String(params.explicitWalletId || '').trim();
  if (explicit) {
    const explicitConflicts = uniqueValues.size > 0 && !uniqueValues.has(explicit);
    return {
      asset,
      networkCode,
      walletId: explicit,
      source: 'request_param',
      primaryEnvKey,
      envKeyUsed: 'request_param',
      checkedAliases,
      conflict: conflict || explicitConflicts,
      conflictMessage: explicitConflicts
        ? `O walletId explícito diverge do configurado em ${populated.map((p) => p.key).join(', ')} para ${asset} (${networkCode}).`
        : conflictMessage,
      configuredAliases,
    };
  }

  if (populated.length > 0) {
    const chosen = populated[0];
    const source: UnifiedWalletSource =
      chosen.key === primaryEnvKey
        ? 'env_pair'
        : chosen.key === 'BITGO_WALLET_ID_ETH_ERC20' ||
            chosen.key === 'BITGO_WALLET_ID_SOL_SPL' ||
            chosen.key === 'BITGO_WALLET_ID_BTC' ||
            chosen.key === 'BITGO_WALLET_ID_BSC_BEP20' ||
            chosen.key === 'BITGO_WALLET_ID_TRX_TRC20'
          ? 'env_base_chain'
          : 'env_alias';

    return {
      asset,
      networkCode,
      walletId: chosen.value,
      source,
      primaryEnvKey,
      envKeyUsed: chosen.key,
      checkedAliases,
      conflict,
      conflictMessage,
      configuredAliases,
    };
  }

  return {
    asset,
    networkCode,
    walletId: '',
    source: 'none',
    primaryEnvKey,
    envKeyUsed: null,
    checkedAliases,
    conflict: false,
    conflictMessage: null,
    configuredAliases: [],
  };
}

export interface UsdcErc20ActivationGateResult {
  canAutoActivate: boolean;
  enabled: boolean;
  monitorMode: 'custody_webhook' | 'manual_verification';
  monitorStatus: 'active' | 'awaiting_provider' | 'not_configured';
  checks: {
    bitgoAuthenticated: boolean;
    walletFound: boolean;
    walletMatchesDerivationAndMonitoring: boolean;
    tokenEnabled: boolean;
    addressValid: boolean;
    chainInitialized: boolean;
    webhookMonitoringReady: boolean;
  };
  blockers: string[];
}

/**
 * Controlled activation gate for USDC ERC20.
 * Defaults strictly to manual_verification (enabled: false) and allows automatic
 * custody_webhook activation ONLY when ALL custody, network, and monitoring checks pass.
 */
export function evaluateUsdcErc20ActivationGate(params: {
  bitgoAuthenticated: boolean;
  walletFound: boolean;
  walletMatchesDerivationAndMonitoring: boolean;
  tokenEnabled: boolean;
  receiveAddress: string | null;
  pendingChainInitialization: boolean;
  webhookSecretConfigured: boolean;
  tokenCoin: string;
}): UsdcErc20ActivationGateResult {
  const addressValid = Boolean(params.receiveAddress && EVM_ADDRESS_RE.test(params.receiveAddress.trim()));
  const chainInitialized = params.walletFound && !params.pendingChainInitialization;
  const checks = {
    bitgoAuthenticated: params.bitgoAuthenticated,
    walletFound: params.walletFound,
    walletMatchesDerivationAndMonitoring: params.walletMatchesDerivationAndMonitoring,
    tokenEnabled: params.tokenEnabled,
    addressValid,
    chainInitialized,
    webhookMonitoringReady: params.webhookSecretConfigured,
  };

  const blockers: string[] = [];
  if (!checks.bitgoAuthenticated) {
    blockers.push('Autenticação BitGo ausente ou inválida (BITGO_ACCESS_TOKEN).');
  }
  if (!checks.walletFound) {
    blockers.push('Carteira Ethereum (hteth / eth) não localizada na BitGo.');
  }
  if (!checks.walletMatchesDerivationAndMonitoring) {
    blockers.push('Conflito ou divergência entre a carteira de derivação e a carteira de monitorização USDC ERC20.');
  }
  if (checks.walletFound && !checks.tokenEnabled) {
    blockers.push(`Token ${params.tokenCoin} ainda não está habilitado na carteira BitGo Ethereum.`);
  }
  if (checks.walletFound && !checks.addressValid) {
    blockers.push('Endereço base da carteira Ethereum inválido ou ausente.');
  }
  if (checks.walletFound && !checks.chainInitialized) {
    blockers.push('Carteira Ethereum aguarda inicialização on-chain na BitGo (pendingChainInitialization).');
  }
  if (!checks.webhookMonitoringReady) {
    blockers.push('BITGO_WEBHOOK_SECRET ausente no servidor para monitorização automática de depósitos USDC ERC20.');
  }

  const canAutoActivate = blockers.length === 0;
  return {
    canAutoActivate,
    enabled: canAutoActivate,
    monitorMode: canAutoActivate ? 'custody_webhook' : 'manual_verification',
    monitorStatus: canAutoActivate
      ? 'active'
      : checks.bitgoAuthenticated && checks.walletFound
        ? 'awaiting_provider'
        : 'not_configured',
    checks,
    blockers,
  };
}

export type CustodyOwnershipStatus =
  | 'verified_custody'
  | 'mismatch'
  | 'external_unverified'
  | 'not_configured';

export interface CustodyOwnershipCheckResult {
  network: 'ethereum' | 'solana';
  networkCode: 'ERC20' | 'SPL';
  status: CustodyOwnershipStatus;
  matchesInternalCustody: boolean;
  configuredAddressValid: boolean;
  custodyAddressAvailable: boolean;
  detail: string;
}

/**
 * Verifies whether a destination address configured for MoonPay belongs to the
 * internal BitGo custody wallet (case-insensitive EVM, case-sensitive Solana Base58).
 * Never alters wallets or invents addresses.
 */
export function verifyMoonPayAddressCustodyOwnership(params: {
  network: 'ethereum' | 'solana';
  moonpayAddress?: string | null;
  bitgoReceiveAddress?: string | null;
  knownDerivedAddresses?: string[];
}): CustodyOwnershipCheckResult {
  const networkCode = params.network === 'solana' ? 'SPL' : 'ERC20';
  const configured = String(params.moonpayAddress || '').trim();
  const bitgoAddr = String(params.bitgoReceiveAddress || '').trim();
  const isSolana = params.network === 'solana';
  const regex = isSolana ? SOLANA_BASE58_RE : EVM_ADDRESS_RE;

  if (!configured) {
    return {
      network: params.network,
      networkCode,
      status: 'not_configured',
      matchesInternalCustody: false,
      configuredAddressValid: false,
      custodyAddressAvailable: Boolean(bitgoAddr && regex.test(bitgoAddr)),
      detail: `Nenhum endereço de destino configurado para MoonPay USDC ${networkCode}.`,
    };
  }

  const configuredAddressValid = regex.test(configured);
  if (!configuredAddressValid) {
    return {
      network: params.network,
      networkCode,
      status: 'mismatch',
      matchesInternalCustody: false,
      configuredAddressValid: false,
      custodyAddressAvailable: Boolean(bitgoAddr && regex.test(bitgoAddr)),
      detail: `Endereço MoonPay configurado para USDC ${networkCode} tem formato inválido (${isSolana ? 'Base58 case-sensitive' : '0x + 40 hex'}).`,
    };
  }

  const pool = [
    ...(bitgoAddr ? [bitgoAddr] : []),
    ...(Array.isArray(params.knownDerivedAddresses) ? params.knownDerivedAddresses : []),
  ]
    .map((a) => String(a || '').trim())
    .filter((a) => regex.test(a));

  if (pool.length === 0) {
    return {
      network: params.network,
      networkCode,
      status: 'external_unverified',
      matchesInternalCustody: false,
      configuredAddressValid: true,
      custodyAddressAvailable: false,
      detail: `Endereço MoonPay USDC ${networkCode} tem formato válido, mas a carteira BitGo ainda não está acessível no servidor para confirmar propriedade na custódia interna.`,
    };
  }

  const normalize = (a: string) => (isSolana ? a : a.toLowerCase());
  const matched = pool.some((a) => normalize(a) === normalize(configured));

  if (matched) {
    return {
      network: params.network,
      networkCode,
      status: 'verified_custody',
      matchesInternalCustody: true,
      configuredAddressValid: true,
      custodyAddressAvailable: true,
      detail: `Endereço entregue à MoonPay confirmado na carteira de custódia interna BitGo (${networkCode}).`,
    };
  }

  return {
    network: params.network,
    networkCode,
    status: 'mismatch',
    matchesInternalCustody: false,
    configuredAddressValid: true,
    custodyAddressAvailable: true,
    detail: `Endereço MoonPay USDC ${networkCode} NÃO corresponde à carteira de custódia interna BitGo consultada. Confirme o mapeamento antes de ativar depósitos.`,
  };
}

export interface IdentifiedCustodyDeposit {
  ok: boolean;
  asset?: 'USDC';
  network?: 'ethereum' | 'solana';
  networkCode?: 'ERC20' | 'SPL';
  ownerUid?: string;
  normalizedAddress?: string;
  errorCode?: 'UNSUPPORTED_ASSET_OR_NETWORK' | 'INVALID_ADDRESS' | 'ADDRESS_MISMATCH' | 'MISSING_OWNER';
  error?: string;
}

/**
 * Validates that a MoonPay USDC ERC20 or USDC SPL deposit is strictly identified
 * by its exact network and bound to the authenticated owner UID.
 */
export function identifyMoonPayUsdcDeposit(params: {
  currencyCode: string;
  walletAddress: string;
  externalCustomerId: string;
  authorizedWallets: { ethereum?: string; solana?: string };
}): IdentifiedCustodyDeposit {
  const code = params.currencyCode.trim().toLowerCase();
  const address = params.walletAddress.trim();
  const ownerUid = params.externalCustomerId.trim();

  if (!ownerUid) {
    return {
      ok: false,
      errorCode: 'MISSING_OWNER',
      error: 'Depósito sem externalCustomerId associado ao utilizador.',
    };
  }

  if (code === 'usdc') {
    if (!EVM_ADDRESS_RE.test(address)) {
      return { ok: false, errorCode: 'INVALID_ADDRESS', error: 'Endereço EVM inválido para USDC ERC20.' };
    }
    const expected = String(params.authorizedWallets.ethereum || '').trim();
    if (!expected || expected.toLowerCase() !== address.toLowerCase()) {
      return { ok: false, errorCode: 'ADDRESS_MISMATCH', error: 'Endereço USDC ERC20 não corresponde à carteira autorizada.' };
    }
    return { ok: true, asset: 'USDC', network: 'ethereum', networkCode: 'ERC20', ownerUid, normalizedAddress: address.toLowerCase() };
  }

  if (code === 'usdc_sol') {
    if (!SOLANA_BASE58_RE.test(address)) {
      return { ok: false, errorCode: 'INVALID_ADDRESS', error: 'Endereço Solana Base58 inválido para USDC SPL.' };
    }
    const expected = String(params.authorizedWallets.solana || '').trim();
    if (!expected || expected !== address) {
      return { ok: false, errorCode: 'ADDRESS_MISMATCH', error: 'Endereço USDC SPL não corresponde à carteira autorizada (comparação Base58 case-sensitive).' };
    }
    return { ok: true, asset: 'USDC', network: 'solana', networkCode: 'SPL', ownerUid, normalizedAddress: address };
  }

  return {
    ok: false,
    errorCode: 'UNSUPPORTED_ASSET_OR_NETWORK',
    error: `Código MoonPay ${code || '(vazio)'} não é um depósito USDC ERC20/SPL suportado.`,
  };
}
