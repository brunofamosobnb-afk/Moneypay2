import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Loader2,
  Power,
  RefreshCw,
  Save,
  ShieldCheck,
  TestTube2,
  XCircle,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { IntegrationRecord } from '../../types';
import { formatDateTime } from '../../lib/format';

interface BitgoEnvCheckItem {
  name: string;
  required: boolean;
  configured: boolean;
  purpose: string;
}

interface BitgoNetworkCheckItem {
  networkCode: 'BEP20' | 'TRC20' | 'BTC' | 'ERC20' | 'SPL' | 'XRP';
  networkName: string;
  priority: number | null;
  nativeCoin: string;
  nativeSupported: boolean;
  nativeHttpStatus: number;
  priorityAssetLabel: string;
  priorityTokenCoin: string | null;
  priorityTokenSupported: boolean | null;
  priorityTokenHttpStatus: number | null;
  walletsCount: number;
  walletIds: string[];
  status: 'ready' | 'supported_no_wallet' | 'pending_wallet_init' | 'token_unsupported' | 'error';
  statusLabel: string;
  detail: string;
}

interface BitgoPrimaryReportDto {
  ok: boolean;
  provider: 'BitGo';
  environment: 'sandbox' | 'production';
  environmentLabel: 'Testnet (Sandbox)' | 'Production';
  apiBaseUrl: string;
  envMismatch: boolean;
  overallState: 'connected' | 'pending_integration' | 'not_configured' | 'error';
  overallLabel: string;
  canActivateService: boolean;
  activationBlockers: string[];
  requiresClientId: false;
  secretEnvVarName: 'BITGO_WEBHOOK_SECRET';
  webhookPath: string;
  policyWebhookPath: string;
  auth: {
    authenticated: boolean;
    httpStatus: number;
    scopes: string[];
    hasSpendPermission: boolean;
    expiresAt: string | null;
    error?: string;
  };
  enterprise: {
    configured: boolean;
    accessible: boolean;
    idMatches: boolean;
    idMasked: string | null;
    name: string | null;
    kycState: string | null;
    accountType: string | null;
    httpStatus: number;
    error?: string;
  };
  apiReachable: boolean;
  wallets: {
    queried: boolean;
    total: number;
    operationalCount: number;
    items: Array<{
      id: string;
      label: string;
      coin: string;
      type: string;
      isMainOfcAccount: boolean;
      pendingChainInitialization: boolean;
      deleted: boolean;
    }>;
  };
  priorityAssets?: {
    trc20: {
      walletCreated: boolean;
      walletSource: 'env_pair' | 'auto_discovered' | 'none';
      walletId: string | null;
      walletLabel: string | null;
      receiveAddress: string | null;
      receiveAddressValid: boolean;
      tokenEnabled: boolean;
      balanceString: string | null;
      confirmedBalanceString: string | null;
      spendableBalanceString: string | null;
      pendingChainInitialization: boolean;
      newAddressStatus: string;
      depositsStatus: 'ready' | 'awaiting_webhook_secret' | 'pending_wallet';
      depositsLabel: string;
      withdrawalsStatus: 'blocked_no_spend_scope' | 'ready_pending_policy';
      withdrawalsLabel: string;
      envVarName: string;
      envVarConfigured: boolean;
    };
    bep20: {
      bitgoNativeCoin: string;
      bitgoTokenCoin: string;
      supportedInCurrentEnv: boolean;
      httpStatus: number | null;
      statusLabel: string;
      testnetAlternativeTokens: string[];
      mainnetCoinRecognized: boolean;
      officialMainnetContract: string;
      alternativeCustodyProvider: string;
      depositsLabel: string;
      withdrawalsLabel: string;
      detail: string;
    };
  };
  withdrawalAuth?: {
    currentScopes: string[];
    hasSpendPermission: boolean;
    minimalRequiredPermissions: string[];
    safeAuthorizationSteps: string[];
    statusLabel: string;
  };
  webhooks: {
    normal: {
      secretEnvVar: 'BITGO_WEBHOOK_SECRET';
      secretConfigured: boolean;
      status: 'configured' | 'missing_secret';
      endpointPath: string;
      validationFeatures: string[];
      message: string;
    };
    policySigning: {
      privateKeyEnvVar: 'BITGO_WEBHOOK_SIGNING_PRIVATE_KEY_PEM';
      privateKeyConfigured: boolean;
      keysCount: number;
      signingEnabled: boolean;
      status: 'active' | 'disabled' | 'not_configured' | 'error';
      endpointPath: string;
      note: string;
    };
  };
  networks: BitgoNetworkCheckItem[];
  envVars: BitgoEnvCheckItem[];
  testedAt: string;
  latencyMs: number;
  message: string;
  error?: string;
}

interface AdminBitgoPanelProps {
  integration: IntegrationRecord;
  canManage: boolean;
  busy: boolean;
  onSaveMetadata: (patch: Partial<IntegrationRecord>) => Promise<void>;
  onRunTest: () => Promise<void>;
  onToggleEnabled: () => Promise<void>;
}

export const AdminBitgoPanel: React.FC<AdminBitgoPanelProps> = ({
  integration,
  canManage,
  busy,
  onSaveMetadata,
  onRunTest,
  onToggleEnabled,
}) => {
  const { user, isSuperAdmin, pushToast } = useApp();
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState<BitgoPrimaryReportDto | null>(null);
  const [fetchError, setFetchError] = useState('');

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const realWebhookUrl = `${origin}/api/custody/webhooks/bitgo`;
  const realPolicyWebhookUrl = `${origin}/api/custody/webhooks/bitgo-policy`;

  const loadStatus = useCallback(async () => {
    if (!user || !isSuperAdmin) return;
    setLoading(true);
    setFetchError('');
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/custody/bitgo/status?env=${encodeURIComponent(integration.environment)}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        setFetchError(`Falha ao consultar diagnóstico BitGo no servidor (HTTP ${res.status}).`);
        return;
      }
      const data = (await res.json()) as BitgoPrimaryReportDto;
      setReport(data);
    } catch {
      setFetchError('Não foi possível contactar o backend Node/Express (/api/custody/bitgo/status).');
    } finally {
      setLoading(false);
    }
  }, [user, isSuperAdmin, integration.environment]);

  useEffect(() => {
    if (!isSuperAdmin) return;
    void loadStatus();
  }, [isSuperAdmin, loadStatus]);

  if (!isSuperAdmin) {
    return (
      <div className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-8 text-center">
        <p className="text-sm font-semibold text-[#0A192F] dark:text-white">
          Acesso restrito exclusivamente ao Master Admin autorizado.
        </p>
      </div>
    );
  }

  const handleTest = async () => {
    await onRunTest();
    await loadStatus();
  };

  const handleSave = async () => {
    // Persists ONLY non-sensitive metadata — NEVER tokens, secrets, or wallet IDs
    await onSaveMetadata({
      providerName: 'BitGo',
      environment: report?.environment || integration.environment,
      apiBaseUrl: report?.apiBaseUrl || integration.apiBaseUrl || 'https://app.bitgo-test.com/api/v2',
      publicKeyOrClientId: '',
      webhookUrl: /^https:\/\//i.test(realWebhookUrl) ? realWebhookUrl : integration.webhookUrl,
      secretEnvVarName: 'BITGO_WEBHOOK_SECRET',
      secretConfigured: Boolean(report?.webhooks.normal.secretConfigured),
    });
  };

  const copyText = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      pushToast({ type: 'info', title: `${label} copiado.` });
    } catch {
      pushToast({ type: 'warning', title: 'Não foi possível copiar automaticamente.' });
    }
  };

  const badgeTone = (state?: BitgoPrimaryReportDto['overallState']) => {
    if (state === 'connected') return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300';
    if (state === 'error') return 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300';
    if (state === 'pending_integration') return 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300';
    return 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300';
  };

  const netStatusTone = (status: BitgoNetworkCheckItem['status']) => {
    switch (status) {
      case 'ready':
        return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300';
      case 'pending_wallet_init':
      case 'supported_no_wallet':
        return 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300';
      default:
        return 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300';
    }
  };

  const canActivate = Boolean(report?.canActivateService && integration.connectionState === 'connected');

  return (
    <div className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-bold text-[#0A192F] dark:text-white">
            BitGo (Custódia Prioritária)
          </h3>
          <p className="text-xs text-slate-500 mt-1 max-w-2xl leading-relaxed">
            Fornecedor principal de custódia institucional via backend Node.js/Express. Os campos são preenchidos automaticamente a partir do servidor — sem necessidade de reintroduzir credenciais nem de Client ID.
          </p>
        </div>
        <span className={`px-3 py-1 rounded-lg text-xs font-bold ${badgeTone(report?.overallState)}`}>
          {loading ? 'A verificar...' : report?.overallLabel || 'Pendente'}
        </span>
      </div>

      {/* Security Banner */}
      <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 px-3 py-2 text-[11px] text-emerald-900 dark:text-emerald-300 flex items-center gap-2">
        <ShieldCheck className="w-4 h-4 shrink-0" />
        Tokens e segredos (<span className="font-mono">BITGO_ACCESS_TOKEN</span>, <span className="font-mono">BITGO_ENTERPRISE_ID</span>, <span className="font-mono">BITGO_WEBHOOK_SECRET</span>) permanecem exclusivamente no servidor — nunca gravados no Firestore.
      </div>

      {fetchError && (
        <div className="rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 p-3 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
          <XCircle className="w-4 h-4 shrink-0" />
          {fetchError}
        </div>
      )}

      {/* Auto-filled Read-Only Configuration Summary (NO Client ID field) */}
      <div className="grid sm:grid-cols-2 gap-3 text-xs">
        <div className="rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 p-3">
          <p className="text-[11px] text-slate-500">Prestador</p>
          <p className="font-semibold text-[#0A192F] dark:text-white mt-0.5">BitGo</p>
        </div>
        <div className="rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 p-3">
          <p className="text-[11px] text-slate-500">Ambiente (detetado no servidor)</p>
          <p className="font-semibold text-[#0A192F] dark:text-white mt-0.5">
            {report?.environmentLabel || (integration.environment === 'production' ? 'Production' : 'Testnet (Sandbox)')}
          </p>
        </div>
        <div className="rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 p-3 sm:col-span-2">
          <p className="text-[11px] text-slate-500">Endpoint da API (HTTPS)</p>
          <p className="font-mono font-semibold text-[#0A192F] dark:text-white mt-0.5 break-all">
            {report?.apiBaseUrl || integration.apiBaseUrl || 'https://app.bitgo-test.com/api/v2'}
          </p>
        </div>
        <div className="rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 p-3 sm:col-span-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] text-slate-500">URL do Webhook de notificações (rota real do backend)</p>
            <button
              type="button"
              onClick={() => void copyText(realWebhookUrl, 'URL do Webhook')}
              className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
            >
              <Copy className="w-3 h-3" />
              Copiar
            </button>
          </div>
          <p className="font-mono text-[11px] font-semibold text-[#0A192F] dark:text-white mt-0.5 break-all">
            {realWebhookUrl}
          </p>
        </div>
        <div className="rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 p-3">
          <p className="text-[11px] text-slate-500">Variável da chave secreta (webhook normal)</p>
          <p className="font-mono font-semibold text-[#0A192F] dark:text-white mt-0.5">BITGO_WEBHOOK_SECRET</p>
        </div>
        <div className="rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 p-3">
          <p className="text-[11px] text-slate-500">Client ID</p>
          <p className="text-slate-600 dark:text-slate-400 mt-0.5">Não aplicável (API usa Bearer Token + Enterprise ID)</p>
        </div>
      </div>

      {/* Essential Health Indicators */}
      {report && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
          {[
            { label: 'Credenciais', ok: report.auth.authenticated, sub: report.auth.authenticated ? `HTTP ${report.auth.httpStatus}` : 'Inválidas' },
            { label: 'Enterprise', ok: report.enterprise.idMatches, sub: report.enterprise.idMatches ? report.enterprise.idMasked || 'OK' : 'Pendente' },
            { label: 'API BitGo', ok: report.apiReachable, sub: report.apiReachable ? `${report.latencyMs} ms` : 'Sem resposta' },
            { label: 'Carteiras', ok: report.wallets.operationalCount > 0, sub: `${report.wallets.operationalCount} op. / ${report.wallets.total} total` },
            { label: 'Webhook normal', ok: report.webhooks.normal.secretConfigured, sub: report.webhooks.normal.secretConfigured ? 'Configurado' : 'Segredo ausente' },
          ].map((kpi) => (
            <div
              key={kpi.label}
              className={`rounded-lg border p-2.5 ${
                kpi.ok
                  ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/20'
                  : 'border-amber-200 dark:border-amber-900 bg-amber-50/40 dark:bg-amber-950/20'
              }`}
            >
              <p className="text-[10px] font-semibold uppercase text-slate-500">{kpi.label}</p>
              <p className="font-semibold text-[11px] flex items-center gap-1 mt-0.5 text-[#0A192F] dark:text-white">
                {kpi.ok ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                )}
                <span className="truncate">{kpi.sub}</span>
              </p>
            </div>
          ))}
        </div>
      )}

      {/* Priority Assets: USDT TRC20 & USDT BEP20 (Presented Separately) */}
      {report?.priorityAssets && (
        <div className="grid md:grid-cols-2 gap-3 text-xs">
          {/* USDT TRC20 */}
          <div className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/30 dark:bg-emerald-950/15 p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-display font-bold text-sm text-[#0A192F] dark:text-white">USDT TRC20 (Prioridade 1)</span>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                  report.priorityAssets.trc20.walletCreated
                    ? report.priorityAssets.trc20.pendingChainInitialization
                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                      : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {report.priorityAssets.trc20.walletCreated ? 'Carteira criada' : 'Pendente'}
              </span>
            </div>
            {report.priorityAssets.trc20.walletCreated ? (
              <div className="space-y-1 text-[11px]">
                <p>
                  <span className="text-slate-500">Wallet ID:</span>{' '}
                  <span className="font-mono font-semibold text-[#0A192F] dark:text-white break-all">
                    {report.priorityAssets.trc20.walletId}
                  </span>
                </p>
                <p>
                  <span className="text-slate-500">Endereço real:</span>{' '}
                  <span className="font-mono font-semibold text-[#0A192F] dark:text-white break-all">
                    {report.priorityAssets.trc20.receiveAddress || 'Indisponível'}
                  </span>
                </p>
                <p>
                  <span className="text-slate-500">Saldo ttrx:usdt:</span>{' '}
                  <span className="font-mono">{report.priorityAssets.trc20.confirmedBalanceString ?? '0'}</span>
                </p>
                <p>
                  <span className="text-slate-500">Novos endereços:</span> {report.priorityAssets.trc20.newAddressStatus}
                </p>
              </div>
            ) : (
              <p className="text-[11px] text-slate-500">Carteira TRON Testnet ainda não localizada.</p>
            )}
            <div className="pt-2 border-t border-emerald-200/70 dark:border-emerald-900/70 space-y-1 text-[11px]">
              <p><strong>Depósitos:</strong> {report.priorityAssets.trc20.depositsLabel}</p>
              <p><strong>Levantamentos:</strong> {report.priorityAssets.trc20.withdrawalsLabel}</p>
              <p><strong>Webhook:</strong> {report.webhooks.normal.secretConfigured ? 'Configurado (confirmar na BitGo)' : 'Pendente (BITGO_WEBHOOK_SECRET ausente)'}</p>
            </div>
          </div>

          {/* USDT BEP20 */}
          <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50/30 dark:bg-red-950/15 p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-display font-bold text-sm text-[#0A192F] dark:text-white">USDT BEP20 (Prioridade 2)</span>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                  report.priorityAssets.bep20.supportedInCurrentEnv
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                }`}
              >
                {report.priorityAssets.bep20.supportedInCurrentEnv ? 'Suportado' : 'Não suportado'}
              </span>
            </div>
            <p className="text-[11px] text-slate-700 dark:text-slate-300 leading-snug">
              {report.priorityAssets.bep20.detail}
            </p>
            <div className="space-y-1 text-[11px]">
              <p>
                <span className="text-slate-500">Contrato Mainnet:</span>{' '}
                <span className="font-mono break-all">{report.priorityAssets.bep20.officialMainnetContract}</span>
              </p>
              <p>
                <span className="text-slate-500">Testnet BitGo (distintos):</span>{' '}
                <span className="font-mono">{report.priorityAssets.bep20.testnetAlternativeTokens.join(', ')}</span>
              </p>
              <p>
                <span className="text-slate-500">Custódia alternativa:</span> {report.priorityAssets.bep20.alternativeCustodyProvider}
              </p>
            </div>
            <div className="pt-2 border-t border-red-200/70 dark:border-red-900/70 space-y-1 text-[11px]">
              <p><strong>Depósitos:</strong> {report.priorityAssets.bep20.depositsLabel}</p>
              <p><strong>Levantamentos:</strong> {report.priorityAssets.bep20.withdrawalsLabel}</p>
            </div>
          </div>
        </div>
      )}

      {/* Environment Variables Checklist (Booleans ONLY — never values) */}
      {report && (
        <div className="rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 p-3.5 space-y-2 text-xs">
          <p className="font-semibold text-[#0A192F] dark:text-white">Variáveis de ambiente no servidor (sem revelar valores)</p>
          <div className="grid sm:grid-cols-2 gap-1.5">
            {report.envVars.map((ev) => (
              <div key={ev.name} className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800">
                <span className="font-mono text-[11px] truncate">{ev.name}</span>
                <span
                  className={`text-[10px] font-bold shrink-0 ${
                    ev.configured ? 'text-emerald-600' : ev.required ? 'text-red-600' : 'text-slate-400'
                  }`}
                >
                  {ev.configured ? 'Configurada' : ev.required ? 'Em falta' : 'Opcional'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Separate Webhooks Explanation */}
      {report && (
        <div className="grid md:grid-cols-2 gap-3 text-xs">
          <div
            className={`rounded-lg border p-3.5 space-y-1.5 ${
              report.webhooks.normal.secretConfigured
                ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/30 dark:bg-emerald-950/15'
                : 'border-amber-200 dark:border-amber-900 bg-amber-50/40 dark:bg-amber-950/20'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#0A192F] dark:text-white">Webhook normal (HMAC-SHA256)</span>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                  report.webhooks.normal.secretConfigured
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                }`}
              >
                {report.webhooks.normal.secretConfigured ? 'Configurado' : 'Pendente'}
              </span>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">{report.webhooks.normal.message}</p>
            <p className="text-[10px] text-slate-500">
              Valida assinatura HMAC, corpo bruto, idempotência e bloqueio de duplicados.
            </p>
          </div>

          <div className="rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 p-3.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#0A192F] dark:text-white">Policy Webhooks (JWT / Ed25519)</span>
              <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                {report.webhooks.policySigning.status === 'active'
                  ? 'Ativo'
                  : report.webhooks.policySigning.status === 'disabled'
                  ? 'Desativado'
                  : 'Não configurado'}
              </span>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
              signingEnabled: <strong>{report.webhooks.policySigning.signingEnabled ? 'true' : 'false'}</strong> · {report.webhooks.policySigning.keysCount} chave(s) registada(s).
            </p>
            <p className="text-[10px] text-slate-500 leading-snug">
              Rota separada: <span className="font-mono">{realPolicyWebhookUrl}</span>. Não substitui o <span className="font-mono">BITGO_WEBHOOK_SECRET</span>.
            </p>
          </div>
        </div>
      )}

      {/* Existing Wallets (Read-only, Preserving Main Account OFC) */}
      {report && (
        <div className="rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 p-3.5 space-y-2 text-xs">
          <p className="font-semibold text-[#0A192F] dark:text-white">Carteiras existentes na BitGo (leitura segura)</p>
          {report.wallets.items.length === 0 ? (
            <p className="text-[11px] text-slate-500">Nenhuma carteira encontrada neste ambiente.</p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {report.wallets.items.map((w) => (
                <div key={w.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-[#0A192F] dark:text-white">
                      {w.label}
                      {w.isMainOfcAccount && (
                        <span className="ml-2 px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-[10px] font-bold">
                          Main Account OFC (preservada)
                        </span>
                      )}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500 break-all">{w.id}</p>
                  </div>
                  <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-700">
                    {w.coin} · {w.type}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Individual Network & Asset Verification Matrix (BEP20 & TRC20 prioritized) */}
      {report && report.networks.length > 0 && (
        <div className="space-y-2">
          <h4 className="font-display text-xs font-bold uppercase tracking-wider text-slate-500">
            Verificação individual por rede e ativo (prioridade: USDT BEP20, USDT TRC20)
          </h4>
          <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-[#07111F] text-[11px] text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-3 py-2 font-semibold">Rede</th>
                  <th className="px-3 py-2 font-semibold">Ativo prioritário</th>
                  <th className="px-3 py-2 font-semibold">Carteiras</th>
                  <th className="px-3 py-2 font-semibold">Estado real</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {report.networks.map((n) => (
                  <tr key={n.networkCode} className="align-top">
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span className="font-bold text-[#0A192F] dark:text-white">{n.networkCode}</span>
                      {n.priority ? (
                        <span className="ml-1.5 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 text-[9px] font-bold">
                          P{n.priority}
                        </span>
                      ) : null}
                      <p className="text-[10px] text-slate-400">{n.networkName} · {n.nativeCoin}</p>
                    </td>
                    <td className="px-3 py-2.5">
                      <p className="font-semibold text-[#0A192F] dark:text-white">{n.priorityAssetLabel}</p>
                      <p className="text-[10px] text-slate-500 leading-snug max-w-xs">{n.detail}</p>
                    </td>
                    <td className="px-3 py-2.5 font-mono whitespace-nowrap">
                      {n.walletsCount}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${netStatusTone(n.status)}`}>
                        {n.statusLabel}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Withdrawal permission warning */}
      {report && !report.auth.hasSpendPermission && report.auth.authenticated && (
        <div className="rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 p-3.5 text-xs text-amber-900 dark:text-amber-200 space-y-1.5">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              <strong>Levantamentos reais bloqueados por segurança:</strong> scopes ativos{' '}
              <span className="font-mono">{report.auth.scopes.join(', ')}</span> (sem{' '}
              <span className="font-mono">wallet_spend_all</span>). Apenas leitura e criação estão autorizadas.
            </span>
          </div>
          {report.withdrawalAuth && (
            <ul className="list-disc list-inside text-[11px] pl-6 space-y-0.5">
              {report.withdrawalAuth.minimalRequiredPermissions.map((req, idx) => (
                <li key={idx}>{req}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Last Test & Blockers */}
      <div className="rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 p-3 text-xs space-y-1.5">
        <p className="font-medium text-[#0A192F] dark:text-white">
          {report?.message || integration.lastTestMessage}
        </p>
        <p className="text-[11px] text-slate-400">
          Última verificação:{' '}
          {report?.testedAt
            ? formatDateTime(report.testedAt)
            : integration.lastTestedAt
            ? formatDateTime(integration.lastTestedAt)
            : 'Ainda não executada'}
          {report?.latencyMs ? ` · ${report.latencyMs} ms` : ''}
        </p>
        {report && report.activationBlockers.length > 0 && (
          <ul className="list-disc list-inside text-[11px] text-amber-800 dark:text-amber-300 space-y-0.5 pt-1">
            {report.activationBlockers.map((b, i) => (
              <li key={i}>{b}</li>
            ))}
          </ul>
        )}
      </div>

      {/* Actions */}
      {canManage ? (
        <div className="flex flex-wrap gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            disabled={busy || loading}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            Guardar
          </button>
          <button
            type="button"
            disabled={busy || loading}
            onClick={() => void handleTest()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            {busy || loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <TestTube2 className="w-3.5 h-3.5" />}
            Testar conexão
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadStatus()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Atualizar
          </button>
          <button
            type="button"
            disabled={busy || (!integration.enabled && !canActivate)}
            onClick={() => void onToggleEnabled()}
            title={
              !integration.enabled && !canActivate
                ? 'A ativação da custódia permanece bloqueada até cumprir todos os requisitos essenciais (credenciais, Enterprise, API, carteiras e BITGO_WEBHOOK_SECRET).'
                : undefined
            }
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold transition disabled:opacity-50 disabled:cursor-not-allowed ${
              integration.enabled
                ? 'bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300'
                : 'border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/30'
            }`}
          >
            <Power className="w-3.5 h-3.5" />
            {integration.enabled ? 'Desativar serviço' : 'Ativar serviço'}
          </button>
        </div>
      ) : (
        <p className="text-xs text-amber-600">Modo leitura — requer permissão «Gerir integrações e APIs».</p>
      )}
    </div>
  );
};
