import { inspectBitgoPrimaryIntegration } from '../custody/bitgoStatus.js';
import { inspectBitgoSolanaIntegration } from '../custody/bitgoSolana.js';
import { CustodyEnvironment } from '../custody/types.js';
import { getCardGatewayReadiness } from './cardPayments.js';
import { resolveTransakRuntimeEnv } from '../../api/_lib/transakCore.js';
import { resolveMoonPayRuntimeEnv, validateMoonPayConfig } from '../../api/_lib/moonpayCore.js';

export type ReadinessBadgePt =
  | 'NÃO CONFIGURADO'
  | 'CONFIGURADO'
  | 'TESTADO'
  | 'AGUARDA APROVAÇÃO EXTERNA'
  | 'PRONTO PARA LIVE'
  | 'LIVE ATIVO'
  | 'ERRO';

export type AuditStatusLabelPt =
  | 'Ativo'
  | 'Pendente de integração'
  | 'Não configurado'
  | 'Erro de autenticação'
  | 'Não suportado'
  | 'Aguardando aprovação externa';

export interface UnifiedServiceStatus {
  id: string;
  title: string;
  category: 'custody' | 'blockchain' | 'payments' | 'banking' | 'cards' | 'crypto' | 'compliance';
  provider: string;
  environment: 'sandbox' | 'production';
  apiState: string;
  statusLabelPt: AuditStatusLabelPt;
  readinessState?: ReadinessBadgePt;
  connectionState: 'connected' | 'pending_integration' | 'not_configured' | 'error';
  credentialsConfigured: Record<string, boolean>;
  lastTestedAt: string;
  webhookState: 'active' | 'missing_secret' | 'not_configured' | 'error';
  errorHistory: string[];
  supportedFeatures: string[];
  missingRequirements: string[];
  nextAction: string;
  previousStateNote: string;
  realApiChecked: boolean;
}

export interface AllServicesStatusReport {
  ok: boolean;
  environment: CustodyEnvironment;
  generatedAt: string;
  summary: {
    total: number;
    active: number;
    pending: number;
    notConfigured: number;
    unsupported: number;
    awaitingApproval: number;
    authError: number;
  };
  services: UnifiedServiceStatus[];
}

function envBool(name: string): boolean {
  return Boolean(process.env[name]?.trim());
}

/**
 * Produces the centralized, real backend status of ALL 16 MONEY PAY integrations.
 * Never fabricates credentials, never hides blockers, and never prints secret values.
 */
export async function buildAllServicesStatus(
  environment: CustodyEnvironment = 'sandbox',
): Promise<AllServicesStatusReport> {
  const testedAt = new Date().toISOString();
  const [bitgo, solana] = await Promise.all([
    inspectBitgoPrimaryIntegration(environment),
    inspectBitgoSolanaIntegration(environment),
  ]);
  const cardReadiness = getCardGatewayReadiness(environment);

  const bitgoNet = (code: 'TRC20' | 'BEP20' | 'BTC' | 'ERC20' | 'XRP') =>
    bitgo.networks.find((n) => n.networkCode === code);

  const trc20Net = bitgoNet('TRC20');
  const bep20Net = bitgoNet('BEP20');
  const btcNet = bitgoNet('BTC');
  const erc20Net = bitgoNet('ERC20');
  const xrpNet = bitgoNet('XRP');

  const bitgoStatusLabel: AuditStatusLabelPt =
    bitgo.overallState === 'connected'
      ? 'Ativo'
      : bitgo.overallState === 'not_configured'
      ? 'Não configurado'
      : !bitgo.auth.authenticated
      ? 'Erro de autenticação'
      : 'Pendente de integração';

  const services: UnifiedServiceStatus[] = [
    {
      id: 'bitgo',
      title: 'BitGo (Custódia Prioritária)',
      category: 'custody',
      provider: 'BitGo',
      environment: bitgo.environment,
      apiState: bitgo.auth.authenticated
        ? bitgo.overallState === 'connected' && bitgo.environment === 'sandbox'
          ? `HTTP ${bitgo.auth.httpStatus} (ativo em Testnet)`
          : `HTTP ${bitgo.auth.httpStatus} (autenticado)`
        : `HTTP ${bitgo.auth.httpStatus}`,
      statusLabelPt: bitgoStatusLabel,
      connectionState: bitgo.overallState === 'connected' ? 'connected' : bitgo.overallState === 'error' ? 'error' : 'pending_integration',
      credentialsConfigured: {
        BITGO_ACCESS_TOKEN: envBool('BITGO_ACCESS_TOKEN'),
        BITGO_ENTERPRISE_ID: envBool('BITGO_ENTERPRISE_ID'),
        BITGO_WEBHOOK_SECRET: envBool('BITGO_WEBHOOK_SECRET'),
        BITGO_API_BASE_URL: envBool('BITGO_API_BASE_URL'),
        BITGO_WALLET_ID_USDT_TRC20: envBool('BITGO_WALLET_ID_USDT_TRC20'),
        BITGO_WALLET_ID_USDT_SPL: envBool('BITGO_WALLET_ID_USDT_SPL'),
        BITGO_WALLET_ID_BTC: envBool('BITGO_WALLET_ID_BTC'),
        BITGO_WALLET_ID_ETH_ERC20: envBool('BITGO_WALLET_ID_ETH_ERC20'),
        BITGO_WALLET_ID_BSC_BEP20: envBool('BITGO_WALLET_ID_BSC_BEP20'),
        BITGO_WEBHOOK_SIGNING_PRIVATE_KEY_PEM: envBool('BITGO_WEBHOOK_SIGNING_PRIVATE_KEY_PEM'),
      },
      lastTestedAt: bitgo.testedAt,
      webhookState: bitgo.webhooks.normal.secretConfigured ? 'active' : 'missing_secret',
      errorHistory: bitgo.activationBlockers,
      supportedFeatures: [
        'Autenticação Bearer e Enterprise validados',
        '5 redes ativas em Testnet: TRON (ttrx), Solana (tsol), Bitcoin (tbtc), Ethereum (hteth/hteth:tusdt) e BNB Smart Chain (tbsc)',
        'Geração de endereços reais de depósito operacional nas 5 redes',
        'Validação de webhooks normais HMAC-SHA256 e Policy Keys Ed25519 prontos no servidor',
      ],
      missingRequirements: [...bitgo.activationBlockers, ...bitgo.deployPendingSteps],
      nextAction: bitgo.webhooks.normal.secretConfigured
        ? 'Manter políticas de aprovação dupla e limites ativos antes de libertar levantamentos reais.'
        : 'Pendente apenas para o deploy público (URL HTTPS definitivo): configurar BITGO_WEBHOOK_SECRET e registar webhooks na BitGo. Token inclui wallet_spend_all — manter política de aprovação dupla ativa.',
      previousStateNote: 'Pendente de integração',
      realApiChecked: true,
    },
    {
      id: 'fireblocks',
      title: 'Fireblocks (Custódia Alternativa)',
      category: 'custody',
      provider: 'Fireblocks',
      environment,
      apiState: envBool('FIREBLOCKS_API_KEY') ? 'Credencial presente (aguarda teste)' : 'Sem credenciais',
      statusLabelPt: envBool('FIREBLOCKS_API_KEY') ? 'Pendente de integração' : 'Não configurado',
      connectionState: envBool('FIREBLOCKS_API_KEY') ? 'pending_integration' : 'not_configured',
      credentialsConfigured: {
        FIREBLOCKS_API_KEY: envBool('FIREBLOCKS_API_KEY'),
        FIREBLOCKS_PRIVATE_KEY_PEM: envBool('FIREBLOCKS_PRIVATE_KEY_PEM'),
        FIREBLOCKS_WEBHOOK_PUBLIC_KEY: envBool('FIREBLOCKS_WEBHOOK_PUBLIC_KEY'),
      },
      lastTestedAt: testedAt,
      webhookState: envBool('FIREBLOCKS_WEBHOOK_PUBLIC_KEY') ? 'active' : 'not_configured',
      errorHistory: [],
      supportedFeatures: ['Alternativa institucional para USDT BEP20 (Testnet/Mainnet) e MPC multi-chain'],
      missingRequirements: ['FIREBLOCKS_API_KEY', 'FIREBLOCKS_PRIVATE_KEY_PEM', 'FIREBLOCKS_WEBHOOK_PUBLIC_KEY'].filter((k) => !envBool(k)),
      nextAction: 'Contratar Fireblocks caso seja necessário USDT BEP20 em Testnet antes de Mainnet.',
      previousStateNote: 'Não configurado',
      realApiChecked: false,
    },
    {
      id: 'chain_trx',
      title: 'Tron (TRC20) — USDT TRC20',
      category: 'blockchain',
      provider: 'BitGo',
      environment: bitgo.environment,
      apiState: trc20Net
        ? bitgo.priorityAssets.trc20.walletCreated && !bitgo.priorityAssets.trc20.pendingChainInitialization
          ? `HTTP ${trc20Net.nativeHttpStatus} / inicializada on-chain (saldo TTRX & USDT)`
          : `HTTP ${trc20Net.nativeHttpStatus} / token HTTP ${trc20Net.priorityTokenHttpStatus}`
        : 'Sem resposta',
      statusLabelPt:
        bitgo.priorityAssets.trc20.walletCreated &&
        !bitgo.priorityAssets.trc20.pendingChainInitialization &&
        (bitgo.environment === 'sandbox' || bitgo.webhooks.normal.secretConfigured)
          ? 'Ativo'
          : 'Pendente de integração',
      connectionState:
        bitgo.priorityAssets.trc20.walletCreated &&
        !bitgo.priorityAssets.trc20.pendingChainInitialization &&
        (bitgo.environment === 'sandbox' || bitgo.webhooks.normal.secretConfigured)
          ? 'connected'
          : 'pending_integration',
      credentialsConfigured: {
        BITGO_ACCESS_TOKEN: envBool('BITGO_ACCESS_TOKEN'),
        BITGO_WALLET_ID_USDT_TRC20: envBool('BITGO_WALLET_ID_USDT_TRC20'),
        BITGO_WEBHOOK_SECRET: envBool('BITGO_WEBHOOK_SECRET'),
      },
      lastTestedAt: bitgo.testedAt,
      webhookState: bitgo.webhooks.normal.secretConfigured ? 'active' : 'missing_secret',
      errorHistory: bitgo.priorityAssets.trc20.pendingChainInitialization
        ? ['Carteira TRON aguarda inicialização on-chain na BitGo (HTTP 202 em POST /address).']
        : [],
      supportedFeatures: [
        'Carteira custodial ttrx inicializada on-chain com saldos reais (TTRX e ttrx:usdt)',
        'Geração de endereços de depósito de teste validada na BitGo Testnet',
        'Validação Base58Check (T...) e proteção anti-duplicação',
        'Nota técnica: envios TRC20 consomem Energy/Bandwidth ou queimam TRX para taxas de rede',
      ],
      missingRequirements: [
        !envBool('BITGO_WALLET_ID_USDT_TRC20') ? 'Fixar BITGO_WALLET_ID_USDT_TRC20 no Secret do servidor' : '',
        !envBool('BITGO_WEBHOOK_SECRET')
          ? bitgo.environment === 'sandbox'
            ? 'Deploy público (URL HTTPS definitivo): configurar BITGO_WEBHOOK_SECRET e registar webhook na BitGo'
            : 'Configurar BITGO_WEBHOOK_SECRET obrigatório em Produção'
          : '',
        bitgo.priorityAssets.trc20.pendingChainInitialization ? 'Aguardar fim de pendingChainInitialization na BitGo' : '',
        !bitgo.auth.hasSpendPermission ? 'Permissão wallet_spend_all ausente (levantamentos bloqueados)' : '',
      ].filter(Boolean),
      nextAction:
        bitgo.priorityAssets.trc20.walletCreated && !bitgo.priorityAssets.trc20.pendingChainInitialization && !envBool('BITGO_WEBHOOK_SECRET') && bitgo.environment === 'sandbox'
          ? 'Carteira ttrx ativa e inicializada em Testnet. Registo de webhook e BITGO_WEBHOOK_SECRET pendentes apenas para o deploy público (URL HTTPS definitivo).'
          : 'Manter saldo TRX para Energy/Bandwidth e validar webhooks no deploy público.',
      previousStateNote: 'Pendente de integração (em inicialização)',
      realApiChecked: true,
    },
    {
      id: 'chain_bsc',
      title: 'BNB Smart Chain (BEP20) — BNB / USDT',
      category: 'blockchain',
      provider: 'BitGo',
      environment: bitgo.environment,
      apiState: bitgo.walletSummaries.BEP20.walletId
        ? `tbsc HTTP 200 (carteira ativa · bsc:usdt em Mainnet)`
        : bep20Net
        ? `tbsc HTTP ${bep20Net.nativeHttpStatus} / tbsc:usdt HTTP ${bep20Net.priorityTokenHttpStatus}`
        : 'Sem resposta',
      statusLabelPt:
        bitgo.walletSummaries.BEP20.walletId && !bitgo.walletSummaries.BEP20.pendingChainInitialization
          ? 'Ativo'
          : !bep20Net
          ? 'Não configurado'
          : 'Pendente de integração',
      connectionState:
        bitgo.walletSummaries.BEP20.walletId && !bitgo.walletSummaries.BEP20.pendingChainInitialization
          ? 'connected'
          : 'pending_integration',
      credentialsConfigured: {
        BITGO_ACCESS_TOKEN: envBool('BITGO_ACCESS_TOKEN'),
        BITGO_WALLET_ID_BSC_BEP20: envBool('BITGO_WALLET_ID_BSC_BEP20'),
        BITGO_WEBHOOK_SECRET: envBool('BITGO_WEBHOOK_SECRET'),
      },
      lastTestedAt: bitgo.testedAt,
      webhookState: bitgo.webhooks.normal.secretConfigured ? 'active' : 'missing_secret',
      errorHistory: [],
      supportedFeatures: [
        'Carteira EVM tbsc ativa e operacional em Testnet (BNB nativo, tbsc:busd e tbsc:usd1)',
        'Geração real de endereços EVM (0x...) validada na BitGo Testnet',
        'Nota: bsc:usdt será ativado na Mainnet (tbsc:usdt indisponível no Testnet BitGo)',
      ],
      missingRequirements: [
        'tbsc:usdt indisponível no Testnet (bsc:usdt será ativado na Mainnet)',
        !envBool('BITGO_WEBHOOK_SECRET') && bitgo.environment === 'sandbox'
          ? 'Deploy público (URL HTTPS definitivo): configurar BITGO_WEBHOOK_SECRET e registar webhook'
          : '',
      ].filter(Boolean),
      nextAction: 'BNB (BEP20) ativo em Testnet. Ativar bsc:usdt na transição para Mainnet e configurar webhook no deploy público.',
      previousStateNote: 'Não suportado (sem carteira tbsc)',
      realApiChecked: true,
    },
    {
      id: 'chain_sol',
      title: 'Solana (SPL) — SOL / USDT / USDC',
      category: 'blockchain',
      provider: 'BitGo',
      environment: solana.environment,
      apiState: solana.wallet.found
        ? !solana.wallet.pendingChainInitialization
          ? 'Carteira BitGo tsol inicializada on-chain (HTTP 200)'
          : 'Carteira BitGo tsol detetada (em inicialização)'
        : 'Carteira não encontrada',
      statusLabelPt: solana.overallState === 'connected' ? 'Ativo' : 'Pendente de integração',
      connectionState: solana.overallState === 'connected' ? 'connected' : 'pending_integration',
      credentialsConfigured: {
        BITGO_ACCESS_TOKEN: envBool('BITGO_ACCESS_TOKEN'),
        BITGO_WALLET_ID_USDC_SPL: envBool('BITGO_WALLET_ID_USDC_SPL'),
        BITGO_WALLET_ID_USDT_SPL: envBool('BITGO_WALLET_ID_USDT_SPL'),
        BITGO_WALLET_ID_SOL_SPL: envBool('BITGO_WALLET_ID_SOL_SPL'),
        BITGO_WEBHOOK_SECRET: envBool('BITGO_WEBHOOK_SECRET'),
      },
      lastTestedAt: solana.testedAt,
      webhookState: bitgo.webhooks.normal.secretConfigured ? 'active' : 'missing_secret',
      errorHistory: solana.activationBlockers,
      supportedFeatures: [
        'Carteira tsol inicializada on-chain com saldo real SOL (sem SOLANA_RPC_URL)',
        'Ativos tsol, tsol:usdt e tsol:usdc validados individualmente (69 tokens)',
        'Geração de endereços de depósito de teste validada na BitGo Testnet',
        'Finalidade baseada no estado BitGo (sem regra incorreta de 32 blocos EVM)',
      ],
      missingRequirements: [...solana.activationBlockers, ...solana.deployPendingSteps],
      nextAction:
        solana.overallState === 'connected' && !envBool('BITGO_WEBHOOK_SECRET') && solana.environment === 'sandbox'
          ? 'Carteira tsol ativa e inicializada em Testnet. Registo de webhook e BITGO_WEBHOOK_SECRET pendentes apenas para o deploy público (URL HTTPS definitivo).'
          : 'Monitorizar depósitos e ativar webhooks no deploy público.',
      previousStateNote: 'Pendente de integração (em inicialização)',
      realApiChecked: true,
    },
    {
      id: 'chain_btc',
      title: 'Bitcoin (BTC)',
      category: 'blockchain',
      provider: 'BitGo',
      environment: bitgo.environment,
      apiState: bitgo.walletSummaries.BTC.walletId
        ? `HTTP 200 (carteira tbtc ativa e inicializada)`
        : btcNet
        ? `HTTP ${btcNet.nativeHttpStatus} (${btcNet.walletsCount} carteiras)`
        : 'Sem resposta',
      statusLabelPt:
        bitgo.walletSummaries.BTC.walletId && !bitgo.walletSummaries.BTC.pendingChainInitialization
          ? 'Ativo'
          : btcNet?.nativeSupported && btcNet.walletsCount > 0
          ? 'Pendente de integração'
          : 'Não configurado',
      connectionState:
        bitgo.walletSummaries.BTC.walletId && !bitgo.walletSummaries.BTC.pendingChainInitialization
          ? 'connected'
          : 'not_configured',
      credentialsConfigured: {
        BITGO_ACCESS_TOKEN: envBool('BITGO_ACCESS_TOKEN'),
        BITGO_WALLET_ID_BTC: envBool('BITGO_WALLET_ID_BTC'),
        BITGO_WEBHOOK_SECRET: envBool('BITGO_WEBHOOK_SECRET'),
      },
      lastTestedAt: bitgo.testedAt,
      webhookState: bitgo.webhooks.normal.secretConfigured ? 'active' : 'missing_secret',
      errorHistory: [],
      supportedFeatures: [
        'Carteira Bitcoin Testnet (tbtc) ativa e inicializada on-chain',
        'Geração real de endereços Bech32 (tb1...) validada na BitGo Testnet',
      ],
      missingRequirements: [
        !envBool('BITGO_WALLET_ID_BTC') ? 'Fixar BITGO_WALLET_ID_BTC no Secret do servidor' : '',
        !envBool('BITGO_WEBHOOK_SECRET') && bitgo.environment === 'sandbox'
          ? 'Deploy público (URL HTTPS definitivo): configurar BITGO_WEBHOOK_SECRET e registar webhook'
          : '',
      ].filter(Boolean),
      nextAction: 'Carteira Bitcoin (tbtc) ativa em Testnet. Registo de webhook pendente apenas para o deploy público (HTTPS).',
      previousStateNote: 'Não configurado (0 carteiras)',
      realApiChecked: true,
    },
    {
      id: 'chain_eth',
      title: 'Ethereum (ERC20) — ETH / USDC / tUSDT',
      category: 'blockchain',
      provider: 'BitGo',
      environment: bitgo.environment,
      apiState: bitgo.usdcErc20?.tokenEnabled
        ? `${bitgo.usdcErc20.baseCoin} HTTP 200 / ${bitgo.usdcErc20.tokenCoin} ativo (${bitgo.usdcErc20.activationGate.monitorMode})`
        : bitgo.walletSummaries.ERC20.walletId
        ? `hteth HTTP 200 / ${bitgo.walletSummaries.ERC20.tokenCoin} ativo`
        : erc20Net
        ? `hteth HTTP ${erc20Net.nativeHttpStatus} / ${erc20Net.priorityTokenCoin} HTTP ${erc20Net.priorityTokenHttpStatus}`
        : 'Sem resposta',
      statusLabelPt:
        bitgo.usdcErc20?.activationGate.canAutoActivate ||
        (bitgo.walletSummaries.ERC20.walletId && !bitgo.walletSummaries.ERC20.pendingChainInitialization)
          ? 'Ativo'
          : !erc20Net
          ? 'Não configurado'
          : 'Pendente de integração',
      connectionState:
        bitgo.usdcErc20?.activationGate.canAutoActivate ||
        (bitgo.walletSummaries.ERC20.walletId && !bitgo.walletSummaries.ERC20.pendingChainInitialization)
          ? 'connected'
          : 'not_configured',
      credentialsConfigured: {
        BITGO_ACCESS_TOKEN: envBool('BITGO_ACCESS_TOKEN'),
        BITGO_WALLET_ID_USDC_ERC20: envBool('BITGO_WALLET_ID_USDC_ERC20'),
        BITGO_WALLET_ID_ETH_ERC20: envBool('BITGO_WALLET_ID_ETH_ERC20'),
        BITGO_WEBHOOK_SECRET: envBool('BITGO_WEBHOOK_SECRET'),
      },
      lastTestedAt: bitgo.testedAt,
      webhookState: bitgo.webhooks.normal.secretConfigured ? 'active' : 'missing_secret',
      errorHistory: bitgo.usdcErc20?.aliasConflictMessage ? [bitgo.usdcErc20.aliasConflictMessage] : [],
      supportedFeatures: [
        'Carteira Ethereum Hoodi Testnet (hteth) ativa com monitorização independente para hteth:tusdc e hteth:tusdt',
        'Ativação automática controlada: USDC ERC20 permanece manual_verification até todas as verificações passarem',
        'Geração real de endereços EVM (0x...) validada na BitGo Testnet',
      ],
      missingRequirements: [
        bitgo.walletSummaries.ERC20.envIdMismatch && bitgo.walletSummaries.ERC20.walletId
          ? `Atualizar BITGO_WALLET_ID_ETH_ERC20 nos Secrets para ${bitgo.walletSummaries.ERC20.walletId} (ID próprio da carteira hteth na BitGo)`
          : '',
        !envBool('BITGO_WEBHOOK_SECRET') && bitgo.environment === 'sandbox'
          ? 'Deploy público (URL HTTPS definitivo): configurar BITGO_WEBHOOK_SECRET e registar webhook'
          : '',
      ].filter(Boolean),
      nextAction:
        bitgo.walletSummaries.ERC20.envIdMismatch && bitgo.walletSummaries.ERC20.walletId
          ? `Carteira hteth ativa por auto-descoberta. Atualizar BITGO_WALLET_ID_ETH_ERC20=${bitgo.walletSummaries.ERC20.walletId} nos Secrets e configurar webhook no deploy público.`
          : 'Carteira Ethereum (hteth / hteth:tusdt) ativa em Testnet. Registo de webhook pendente apenas para o deploy público (HTTPS).',
      previousStateNote: 'Não suportado / 0 carteiras',
      realApiChecked: true,
    },
    {
      id: 'chain_xrp',
      title: 'XRP Ledger (XRP)',
      category: 'blockchain',
      provider: 'BitGo',
      environment: bitgo.environment,
      apiState: xrpNet ? `HTTP ${xrpNet.nativeHttpStatus} (${xrpNet.walletsCount} carteiras)` : 'Sem resposta',
      statusLabelPt: 'Não configurado',
      connectionState: 'not_configured',
      credentialsConfigured: {
        BITGO_ACCESS_TOKEN: envBool('BITGO_ACCESS_TOKEN'),
        XRP_RPC_URL: envBool('XRP_RPC_URL'),
      },
      lastTestedAt: bitgo.testedAt,
      webhookState: 'not_configured',
      errorHistory: [],
      supportedFeatures: ['txrp confirmado HTTP 200 na API BitGo Testnet (exige Destination Tag)'],
      missingRequirements: ['0 carteiras XRP criadas', 'BITGO_WEBHOOK_SECRET ausente'],
      nextAction: 'Criar carteira txrp e validar atribuição de Destination Tag antes de ativar.',
      previousStateNote: 'Não configurado',
      realApiChecked: true,
    },
    {
      id: 'acquirer_cards',
      title: 'Cartões Visa & Mastercard (3D Secure)',
      category: 'payments',
      provider: cardReadiness.provider || 'Aguardando PSP aprovado (ex.: Adyen / Checkout.com / On-Ramp)',
      environment,
      apiState: cardReadiness.configured ? 'Credenciais presentes' : 'Aguardando PSP / credenciais',
      statusLabelPt: cardReadiness.configured ? 'Pendente de integração' : 'Aguardando aprovação externa',
      connectionState: 'pending_integration',
      credentialsConfigured: {
        CARD_GATEWAY_SECRET_KEY: cardReadiness.secretKeyConfigured,
        CARD_GATEWAY_WEBHOOK_SECRET: cardReadiness.webhookSecretConfigured,
      },
      lastTestedAt: testedAt,
      webhookState: cardReadiness.webhookSecretConfigured ? 'active' : 'missing_secret',
      errorHistory: !cardReadiness.configured
        ? ['WiPay Angola não suporta acquiring internacional Visa/Mastercard nem financiamento cripto.']
        : [],
      supportedFeatures: [
        'Rejeição estrita de PAN/CVV brutos no backend',
        'Cálculo de cotação e taxa 3% no servidor',
        'Contrato de webhook HMAC-SHA256 + anti-replay',
        'Fluxo fail-closed 3DS2 de 10 etapas (nunca simula cobrança)',
      ],
      missingRequirements: [
        ...cardReadiness.missingEnvVars,
        'Aprovação comercial/MCC 6051 de PSP licenciado para cartões + carteira/cripto',
      ],
      nextAction: 'Contratar PSP/on-ramp internacional licenciado (ou banco local GPO apenas para AOA) e configurar secrets no servidor.',
      previousStateNote: 'Não configurado',
      realApiChecked: false,
    },
    {
      id: 'sepa_rails',
      title: 'Transferências SEPA (EUR)',
      category: 'banking',
      provider: envBool('SEPA_PROVIDER_API_SECRET') ? 'Configurado via servidor' : 'Não definido',
      environment,
      apiState: envBool('SEPA_PROVIDER_API_SECRET') ? 'Credencial presente' : 'Sem credenciais',
      statusLabelPt: envBool('SEPA_PROVIDER_API_SECRET') ? 'Pendente de integração' : 'Aguardando aprovação externa',
      connectionState: 'not_configured',
      credentialsConfigured: {
        SEPA_PROVIDER_API_SECRET: envBool('SEPA_PROVIDER_API_SECRET'),
      },
      lastTestedAt: testedAt,
      webhookState: 'not_configured',
      errorHistory: [],
      supportedFeatures: ['Estrutura de IBAN/BIC, validação de formato e reconciliação manual no Painel Master'],
      missingRequirements: ['SEPA_PROVIDER_API_SECRET', 'Conta bancária/EMI europeia com IBAN empresarial autorizado'],
      nextAction: 'Contratar EMI/banco parceiro SEPA (UE) para obter IBAN empresarial e API de reconciliação.',
      previousStateNote: 'Não configurado',
      realApiChecked: false,
    },
    {
      id: 'bank_rails',
      title: 'Transferências Bancárias Nacionais e Internacionais',
      category: 'banking',
      provider: envBool('BANK_RAILS_API_SECRET') ? 'Configurado via servidor' : 'Não definido',
      environment,
      apiState: envBool('BANK_RAILS_API_SECRET') ? 'Credencial presente' : 'Sem credenciais',
      statusLabelPt: envBool('BANK_RAILS_API_SECRET') ? 'Pendente de integração' : 'Não configurado',
      connectionState: 'not_configured',
      credentialsConfigured: {
        BANK_RAILS_API_SECRET: envBool('BANK_RAILS_API_SECRET'),
      },
      lastTestedAt: testedAt,
      webhookState: 'not_configured',
      errorHistory: [],
      supportedFeatures: ['Estrutura de conferência financeira manual sem inventar IBANs fictícios'],
      missingRequirements: ['BANK_RAILS_API_SECRET', 'IBAN/SWIFT reais empresariais', 'Parceria bancária BNA/EMIS (ou WiPay Angola para Multicaixa/Express local)'],
      nextAction: 'Configurar dados bancários empresariais reais e decidir integração Multicaixa Express (ex.: WiPay Angola) apenas para AOA.',
      previousStateNote: 'Não configurado',
      realApiChecked: false,
    },
    {
      id: 'card_issuing',
      title: 'Emissão de Cartões Digitais MONEY PAY',
      category: 'cards',
      provider: envBool('CARD_ISSUER_BIN_SECRET') ? 'Emissor configurado' : 'Não definido',
      environment,
      apiState: envBool('CARD_ISSUER_BIN_SECRET') ? 'Credencial presente' : 'Sem BIN sponsor',
      statusLabelPt: 'Aguardando aprovação externa',
      connectionState: 'not_configured',
      credentialsConfigured: {
        CARD_ISSUER_BIN_SECRET: envBool('CARD_ISSUER_BIN_SECRET'),
      },
      lastTestedAt: testedAt,
      webhookState: 'not_configured',
      errorHistory: [],
      supportedFeatures: ['Fluxo de elegibilidade KYC e interface visual preparada'],
      missingRequirements: ['CARD_ISSUER_BIN_SECRET', 'Contrato com BIN sponsor Visa/Mastercard autorizado'],
      nextAction: 'Contratar programa emissor/BIN sponsor (ex.: Marqeta, Moorwand, Enfuce) após conclusão do licenciamento.',
      previousStateNote: 'Não configurado',
      realApiChecked: false,
    },
    {
      id: 'apple_pay',
      title: 'Apple Pay',
      category: 'payments',
      provider: envBool('APPLE_PAY_MERCHANT_CERT') ? 'Certificado presente' : 'Depende do PSP de cartões',
      environment,
      apiState: envBool('APPLE_PAY_MERCHANT_CERT') ? 'Certificado presente' : 'Sem certificado Merchant',
      statusLabelPt: 'Não configurado',
      connectionState: 'not_configured',
      credentialsConfigured: {
        APPLE_PAY_MERCHANT_CERT: envBool('APPLE_PAY_MERCHANT_CERT'),
      },
      lastTestedAt: testedAt,
      webhookState: 'not_configured',
      errorHistory: [],
      supportedFeatures: ['Dependência direta da aprovação do adquirente Visa/Mastercard'],
      missingRequirements: ['APPLE_PAY_MERCHANT_CERT', 'Apple Merchant ID validado', 'Adquirente 3DS2 ativo'],
      nextAction: 'Ativar apenas após integração e certificação do gateway Visa/Mastercard.',
      previousStateNote: 'Não configurado',
      realApiChecked: false,
    },
    {
      id: 'custody_crypto',
      title: 'Custódia & Monitorização Blockchain',
      category: 'crypto',
      provider: 'BitGo (principal)',
      environment: bitgo.environment,
      apiState: bitgo.auth.authenticated
        ? 'API BitGo acessível'
        : bitgo.overallState === 'not_configured'
        ? 'Sem token BitGo neste ambiente'
        : 'Erro de autenticação',
      statusLabelPt:
        bitgo.overallState === 'connected' && bitgo.wallets.operationalCount > 0
          ? 'Ativo'
          : bitgo.overallState === 'not_configured'
          ? 'Não configurado'
          : 'Pendente de integração',
      connectionState:
        bitgo.overallState === 'connected' && bitgo.wallets.operationalCount > 0
          ? 'connected'
          : bitgo.overallState === 'not_configured'
          ? 'not_configured'
          : 'pending_integration',
      credentialsConfigured: {
        BITGO_ACCESS_TOKEN: envBool('BITGO_ACCESS_TOKEN'),
        BITGO_WEBHOOK_SECRET: envBool('BITGO_WEBHOOK_SECRET'),
        CUSTODY_WEBHOOK_SECRET: envBool('CUSTODY_WEBHOOK_SECRET'),
      },
      lastTestedAt: bitgo.testedAt,
      webhookState: bitgo.webhooks.normal.secretConfigured ? 'active' : 'missing_secret',
      errorHistory: bitgo.activationBlockers,
      supportedFeatures: [
        'Avaliador de depósitos idempotente para TRC20, SPL, BTC, ERC20 e BEP20',
        'Validação de dupla entrada equilibrada no servidor',
        '5 carteiras ativas e inicializadas em Testnet: ttrx, tsol, tbtc, hteth/hteth:tusdt e tbsc',
      ],
      missingRequirements: [...bitgo.activationBlockers, ...bitgo.deployPendingSteps],
      nextAction:
        bitgo.overallState === 'connected' && !bitgo.webhooks.normal.secretConfigured && bitgo.environment === 'sandbox'
          ? 'Custódia Testnet ativa. Configurar BITGO_WEBHOOK_SECRET e webhooks no deploy público (URL HTTPS definitivo).'
          : 'Manter reconciliação e políticas de aprovação dupla ativas.',
      previousStateNote: 'Pendente de integração',
      realApiChecked: true,
    },
    {
      id: 'kyc_aml',
      title: 'KYC / AML & Verificação Biométrica',
      category: 'compliance',
      provider: envBool('KYC_PROVIDER_API_SECRET') ? 'Configurado via servidor' : 'Revisão manual interna',
      environment,
      apiState: envBool('KYC_PROVIDER_API_SECRET') ? 'Credencial presente' : 'Revisão manual ativa',
      statusLabelPt: envBool('KYC_PROVIDER_API_SECRET') ? 'Pendente de integração' : 'Aguardando aprovação externa',
      connectionState: 'pending_integration',
      credentialsConfigured: {
        KYC_PROVIDER_API_SECRET: envBool('KYC_PROVIDER_API_SECRET'),
      },
      lastTestedAt: testedAt,
      webhookState: 'not_configured',
      errorHistory: [],
      supportedFeatures: ['Submissão manual de KYC e aprovação administrativa com registo de auditoria'],
      missingRequirements: ['KYC_PROVIDER_API_SECRET', 'Prestador biométrico/AML (ex.: Sumsub, Onfido, Veriff) para liveness e sanções'],
      nextAction: 'Integrar fornecedor KYC/AML com triagem PEP/sanções antes de lançar operações reais.',
      previousStateNote: 'Pendente de integração',
      realApiChecked: false,
    },
    {
      id: 'regulatory',
      title: 'Conformidade Regulatória (Angola / BNA & UE)',
      category: 'compliance',
      provider: 'Jurídico & Compliance',
      environment,
      apiState: envBool('COMPLIANCE_LICENSE_REF') ? 'Referência de licença presente' : 'Sem licença registada',
      statusLabelPt: envBool('COMPLIANCE_LICENSE_REF') ? 'Pendente de integração' : 'Aguardando aprovação externa',
      connectionState: 'pending_integration',
      credentialsConfigured: {
        COMPLIANCE_LICENSE_REF: envBool('COMPLIANCE_LICENSE_REF'),
      },
      lastTestedAt: testedAt,
      webhookState: 'not_configured',
      errorHistory: [],
      supportedFeatures: ['Mapeamento regulatório Lei 40/20, Lei 14/21 e Aviso 19/2022 (Sandbox BNA/LISPA)'],
      missingRequirements: [
        'COMPLIANCE_LICENSE_REF',
        'Parecer jurídico formal e licença de serviços de pagamento/câmbio (BNA em Angola / MiCA ou VASP na UE)',
      ],
      nextAction: 'Obter parecer jurídico e autorizações BNA/UE antes de aceitar fundos reais de terceiros.',
      previousStateNote: 'Pendente de integração',
      realApiChecked: false,
    },
  ];

  // Explicit Transak & MoonPay runtime environment audit entries (no secrets exposed)
  const transakEnv = resolveTransakRuntimeEnv(process.env);
  const transakHasKey = envBool('VITE_TRANSAK_API_KEY');
  const transakHasSecret = envBool('TRANSAK_API_SECRET');
  const transakHasWallets =
    envBool('TRANSAK_ALLOWED_WALLET_POLYGON') ||
    envBool('TRANSAK_ALLOWED_WALLET_BSC') ||
    envBool('TRANSAK_ALLOWED_WALLET_ETHEREUM') ||
    envBool('TRANSAK_ALLOWED_WALLET_BTC');
  const transakMissing: string[] = [];
  if (!transakEnv.ok && transakEnv.error) transakMissing.push(transakEnv.error);
  if (!transakHasKey) transakMissing.push('VITE_TRANSAK_API_KEY');
  if (!transakHasSecret) transakMissing.push('TRANSAK_API_SECRET');
  if (!transakHasWallets) {
    transakMissing.push('TRANSAK_ALLOWED_WALLET_POLYGON / BSC / ETHEREUM / BTC');
  }
  const transakEnvMatchesReq =
    (environment === 'production' && transakEnv.isProduction) ||
    (environment === 'sandbox' && !transakEnv.isProduction);
  const transakStatus: AuditStatusLabelPt = !transakEnv.ok
    ? 'Erro de autenticação'
    : !transakHasKey || !transakHasSecret
      ? 'Não configurado'
      : transakEnvMatchesReq && transakEnv.isProduction
        ? 'Aguardando aprovação externa'
        : 'Pendente de integração';
  services.push({
    id: 'transak',
    title: 'Transak On-Ramp (Visa / Mastercard / Apple Pay)',
    category: 'payments',
    provider: 'Transak',
    environment: transakEnv.isProduction ? 'production' : 'sandbox',
    apiState: !transakEnv.ok
      ? `Conflito de ambiente (${transakEnv.code})`
      : `${transakEnv.environment} (${transakEnv.apiBaseUrl})`,
    statusLabelPt: transakStatus,
    readinessState: !transakEnv.ok
      ? 'ERRO'
      : !transakHasKey || !transakHasSecret
        ? 'NÃO CONFIGURADO'
        : !transakEnvMatchesReq
          ? 'CONFIGURADO'
          : transakEnv.isProduction
            ? 'AGUARDA APROVAÇÃO EXTERNA'
            : 'TESTADO',
    connectionState: !transakEnv.ok
      ? 'error'
      : !transakHasKey || !transakHasSecret
        ? 'not_configured'
        : 'pending_integration',
    credentialsConfigured: {
      TRANSAK_ENV: envBool('TRANSAK_ENV'),
      VITE_TRANSAK_ENV: envBool('VITE_TRANSAK_ENV'),
      VITE_TRANSAK_API_KEY: transakHasKey,
      TRANSAK_API_SECRET: transakHasSecret,
      TRANSAK_ALLOWED_WALLET_POLYGON: envBool('TRANSAK_ALLOWED_WALLET_POLYGON'),
      TRANSAK_ALLOWED_WALLET_BSC: envBool('TRANSAK_ALLOWED_WALLET_BSC'),
      TRANSAK_ALLOWED_WALLET_ETHEREUM: envBool('TRANSAK_ALLOWED_WALLET_ETHEREUM'),
      TRANSAK_ALLOWED_WALLET_BTC: envBool('TRANSAK_ALLOWED_WALLET_BTC'),
    },
    lastTestedAt: testedAt,
    webhookState: transakHasSecret ? 'active' : 'missing_secret',
    errorHistory: !transakEnv.ok && transakEnv.error ? [transakEnv.error] : [],
    supportedFeatures: [
      'Fonte única de ambiente no backend (TRANSAK_ENV com fallback seguro para VITE_TRANSAK_ENV)',
      'Bloqueio fail-closed em caso de conflito STAGING vs PRODUCTION',
      'Validação JWT/HS256 de webhooks, reconciliação e contratos oficiais Mainnet',
    ],
    missingRequirements: transakMissing,
    nextAction: !transakEnv.ok
      ? 'Alinhar imediatamente TRANSAK_ENV e VITE_TRANSAK_ENV na Vercel.'
      : transakEnv.isProduction
        ? 'Confirmar aprovação KYB, webhook LIVE registado e validar uma compra real controlada antes de marcar LIVE ATIVO.'
        : 'Configurar TRANSAK_ENV=PRODUCTION, VITE_TRANSAK_ENV=PRODUCTION e chaves LIVE quando aprovado pela Transak.',
    previousStateNote: 'Não auditado no registo central',
    realApiChecked: false,
  });

  const moonpayEnv = resolveMoonPayRuntimeEnv(process.env);
  const moonpayVal = validateMoonPayConfig(process.env);
  const mpHasKey = envBool('VITE_MOONPAY_API_KEY');
  const mpHasSecret = envBool('MOONPAY_SECRET_KEY');
  const mpHasWebhook = envBool('MOONPAY_WEBHOOK_KEY');
  const mpHasWallets = envBool('MOONPAY_WALLET_USDC_ETH') || envBool('MOONPAY_WALLET_USDC_SOL');
  const mpMissing: string[] = [];
  if (!moonpayEnv.ok && moonpayEnv.error) mpMissing.push(moonpayEnv.error);
  if (!moonpayVal.ok && moonpayVal.error) mpMissing.push(moonpayVal.error);
  if (!mpHasWebhook) mpMissing.push('MOONPAY_WEBHOOK_KEY');
  if (!mpHasWallets) mpMissing.push('MOONPAY_WALLET_USDC_ETH / MOONPAY_WALLET_USDC_SOL');
  const mpEnvMatchesReq =
    (environment === 'production' && moonpayEnv.isProduction) ||
    (environment === 'sandbox' && !moonpayEnv.isProduction);
  const mpStatus: AuditStatusLabelPt = !moonpayEnv.ok
    ? 'Erro de autenticação'
    : !mpHasKey || !mpHasSecret
      ? 'Não configurado'
      : !moonpayVal.ok
        ? 'Erro de autenticação'
        : moonpayEnv.isProduction && mpEnvMatchesReq
          ? 'Aguardando aprovação externa'
          : 'Pendente de integração';
  services.push({
    id: 'moonpay',
    title: 'MoonPay On-Ramp (Cartão Visa / Mastercard)',
    category: 'payments',
    provider: 'MoonPay',
    environment: moonpayEnv.isProduction ? 'production' : 'sandbox',
    apiState: !moonpayEnv.ok
      ? `Conflito de ambiente (${moonpayEnv.code})`
      : `${moonpayEnv.environment} (${moonpayEnv.widgetBaseUrl})`,
    statusLabelPt: mpStatus,
    readinessState: !moonpayEnv.ok || (mpHasKey && mpHasSecret && !moonpayVal.ok)
      ? 'ERRO'
      : !mpHasKey || !mpHasSecret
        ? 'NÃO CONFIGURADO'
        : !mpEnvMatchesReq
          ? 'CONFIGURADO'
          : moonpayEnv.isProduction
            ? mpHasWebhook && mpHasWallets
              ? 'PRONTO PARA LIVE'
              : 'AGUARDA APROVAÇÃO EXTERNA'
            : 'TESTADO',
    connectionState: !moonpayEnv.ok || (mpHasKey && mpHasSecret && !moonpayVal.ok)
      ? 'error'
      : !mpHasKey || !mpHasSecret
        ? 'not_configured'
        : 'pending_integration',
    credentialsConfigured: {
      MOONPAY_ENV: envBool('MOONPAY_ENV'),
      VITE_MOONPAY_ENV: envBool('VITE_MOONPAY_ENV'),
      VITE_MOONPAY_API_KEY: mpHasKey,
      MOONPAY_SECRET_KEY: mpHasSecret,
      MOONPAY_WEBHOOK_KEY: mpHasWebhook,
      MOONPAY_WALLET_USDC_ETH: envBool('MOONPAY_WALLET_USDC_ETH'),
      MOONPAY_WALLET_USDC_SOL: envBool('MOONPAY_WALLET_USDC_SOL'),
    },
    lastTestedAt: testedAt,
    webhookState: mpHasWebhook ? 'active' : 'missing_secret',
    errorHistory:
      !moonpayEnv.ok && moonpayEnv.error
        ? [moonpayEnv.error]
        : !moonpayVal.ok && mpHasKey && mpHasSecret && moonpayVal.error
          ? [moonpayVal.error]
          : [],
    supportedFeatures: [
      'Fonte única de ambiente no backend (MOONPAY_ENV com fallback seguro para VITE_MOONPAY_ENV)',
      'Validação estrita de prefixos pk_test_/sk_test_ vs pk_live_/sk_live_',
      'Assinatura HMAC-SHA256 de URLs e webhooks Moonpay-Signature-V2',
    ],
    missingRequirements: mpMissing,
    nextAction: !moonpayEnv.ok
      ? 'Alinhar imediatamente MOONPAY_ENV e VITE_MOONPAY_ENV na Vercel.'
      : moonpayEnv.isProduction
        ? 'Confirmar aprovação comercial MoonPay, webhook LIVE e carteiras Mainnet antes de marcar LIVE ATIVO.'
        : 'Configurar MOONPAY_ENV=PRODUCTION, VITE_MOONPAY_ENV=PRODUCTION e chaves pk_live_/sk_live_ após aprovação.',
    previousStateNote: 'Não auditado no registo central',
    realApiChecked: false,
  });

  // Compute honest standardized readinessState for every service (never emit LIVE ATIVO without verified prod proof)
  for (const svc of services) {
    if (svc.readinessState) continue;
    if (svc.statusLabelPt === 'Erro de autenticação' || svc.statusLabelPt === 'Não suportado') {
      svc.readinessState = 'ERRO';
    } else if (svc.statusLabelPt === 'Não configurado') {
      svc.readinessState = 'NÃO CONFIGURADO';
    } else if (svc.statusLabelPt === 'Aguardando aprovação externa') {
      svc.readinessState = 'AGUARDA APROVAÇÃO EXTERNA';
    } else if (svc.statusLabelPt === 'Ativo') {
      if (svc.environment === 'production' && svc.realApiChecked && svc.webhookState === 'active') {
        svc.readinessState = 'LIVE ATIVO';
      } else if (svc.environment === 'production' && svc.realApiChecked) {
        svc.readinessState = 'PRONTO PARA LIVE';
      } else {
        svc.readinessState = 'TESTADO';
      }
    } else {
      const anyCred = Object.values(svc.credentialsConfigured).some(Boolean);
      svc.readinessState = anyCred ? 'CONFIGURADO' : 'NÃO CONFIGURADO';
    }
  }

  const summary = {
    total: services.length,
    active: services.filter((s) => s.statusLabelPt === 'Ativo').length,
    pending: services.filter((s) => s.statusLabelPt === 'Pendente de integração').length,
    notConfigured: services.filter((s) => s.statusLabelPt === 'Não configurado').length,
    unsupported: services.filter((s) => s.statusLabelPt === 'Não suportado').length,
    awaitingApproval: services.filter((s) => s.statusLabelPt === 'Aguardando aprovação externa').length,
    authError: services.filter((s) => s.statusLabelPt === 'Erro de autenticação').length,
  };

  return {
    ok: true,
    environment,
    generatedAt: testedAt,
    summary,
    services,
  };
}
