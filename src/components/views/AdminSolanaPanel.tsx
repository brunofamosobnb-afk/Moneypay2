import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Power,
  RefreshCw,
  ShieldCheck,
  TestTube2,
  Wallet,
  XCircle,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { IntegrationRecord } from '../../types';
import { formatDateTime } from '../../lib/format';

interface SolanaAssetStatusDto {
  asset: 'SOL' | 'USDT' | 'USDC';
  bitgoCoin: string;
  supportedOnWallet: boolean;
  state: 'ready' | 'pending_initialization' | 'unsupported' | 'wallet_not_found' | 'auth_failed' | 'not_configured';
  stateLabel: string;
  balanceString: string | null;
  confirmedBalanceString: string | null;
  spendableBalanceString: string | null;
  transferCount: number | null;
  detail: string;
}

interface SolanaIntegrationReportDto {
  ok: boolean;
  provider: 'BitGo';
  environment: 'sandbox' | 'production';
  network: 'Solana';
  networkCoin: string;
  apiBaseUrl: string;
  overallState: 'connected' | 'pending' | 'not_configured' | 'auth_failed' | 'wallet_not_found' | 'asset_unsupported';
  overallLabel: string;
  connectionStateForUi: 'connected' | 'pending_integration' | 'not_configured' | 'error';
  canActivateService: boolean;
  activationBlockers: string[];
  wallet: {
    found: boolean;
    autoDiscovered: boolean;
    source: 'env_pair' | 'env_base_chain' | 'auto_discovered' | 'none';
    id: string | null;
    label: string | null;
    type: string | null;
    coin: string | null;
    pendingChainInitialization: boolean | null;
    receiveAddress: string | null;
    receiveAddressValidBase58: boolean;
    tokensCount: number;
  };
  capabilities: {
    readBalance: boolean;
    readAddress: boolean;
    readTransfers: boolean;
    recentTransfersCount: number;
    withdrawalPermissionGranted: boolean;
    confirmationRule: string;
    tokenScopes: string[];
    tokenExpiresAt: string | null;
  };
  assets: {
    USDT: SolanaAssetStatusDto;
    SOL: SolanaAssetStatusDto;
    USDC: SolanaAssetStatusDto;
  };
  webhooks: {
    walletWebhooksSupported: boolean;
    walletWebhooksCount: number;
    walletWebhookSecretConfigured: boolean;
    walletWebhookState: 'configured' | 'not_configured' | 'error';
    walletWebhookDetail: string;
    policySigningKeyConfigured: boolean;
    policyKeysCount: number;
    policySigningEnabled: boolean;
    policyWebhookState: 'active' | 'disabled' | 'not_configured' | 'error';
    policyWebhookDetail: string;
  };
  envVars: Array<{
    name: string;
    required: boolean;
    configured: boolean;
    purpose: string;
  }>;
  testedAt: string;
  latencyMs: number;
  message: string;
  error?: string;
}

interface AdminSolanaPanelProps {
  integration: IntegrationRecord;
  canManage: boolean;
  onRunTest: () => Promise<void>;
  onToggleEnabled: () => Promise<void>;
  busy: boolean;
}

export const AdminSolanaPanel: React.FC<AdminSolanaPanelProps> = ({
  integration,
  canManage,
  onRunTest,
  onToggleEnabled,
  busy,
}) => {
  const { user, isSuperAdmin } = useApp();
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState<SolanaIntegrationReportDto | null>(null);
  const [fetchError, setFetchError] = useState('');

  const loadLiveStatus = useCallback(async () => {
    if (!user || !isSuperAdmin) return;
    setLoading(true);
    setFetchError('');
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/custody/solana/status?env=${encodeURIComponent(integration.environment)}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        setFetchError(`Falha ao consultar estado Solana no servidor (HTTP ${res.status}).`);
        return;
      }
      const data = (await res.json()) as SolanaIntegrationReportDto;
      setReport(data);
    } catch {
      setFetchError('Não foi possível contactar o backend para obter o estado real da carteira Solana.');
    } finally {
      setLoading(false);
    }
  }, [user, isSuperAdmin, integration.environment]);

  useEffect(() => {
    if (!isSuperAdmin) return;
    void loadLiveStatus();
  }, [isSuperAdmin, loadLiveStatus]);

  if (!isSuperAdmin) {
    return (
      <div className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-8 text-center">
        <p className="text-sm font-semibold text-[#0A192F] dark:text-white">
          Acesso restrito exclusivamente ao Master Admin autorizado.
        </p>
      </div>
    );
  }

  const handleTestConnection = async () => {
    await onRunTest();
    await loadLiveStatus();
  };

  const overallBadgeClass = (state?: SolanaIntegrationReportDto['overallState']) => {
    if (state === 'connected') return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300';
    if (state === 'pending') return 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300';
    if (state === 'auth_failed' || state === 'wallet_not_found' || state === 'asset_unsupported') {
      return 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300';
    }
    return 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300';
  };

  const assetCardTone = (a: SolanaAssetStatusDto) => {
    if (a.state === 'ready') return 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/20';
    if (a.state === 'pending_initialization') return 'border-amber-200 dark:border-amber-900 bg-amber-50/40 dark:bg-amber-950/20';
    return 'border-red-200 dark:border-red-900 bg-red-50/40 dark:bg-red-950/20';
  };

  const canActivate = Boolean(report?.canActivateService && integration.connectionState === 'connected');

  return (
    <div className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-bold text-[#0A192F] dark:text-white flex items-center gap-2">
            <Wallet className="w-5 h-5 text-emerald-600" />
            Solana (SPL) — Custódia BitGo Automática
          </h3>
          <p className="text-xs text-slate-500 mt-1 max-w-2xl leading-relaxed">
            Reconhecimento automático da carteira Solana Testnet existente na <strong>BitGo</strong>. Não é necessário configurar um segundo gateway, Client ID, chave pública ou <span className="font-mono">SOLANA_RPC_URL</span>.
          </p>
        </div>
        <span className={`px-3 py-1 rounded-lg text-xs font-bold ${overallBadgeClass(report?.overallState)}`}>
          {loading ? 'A verificar...' : report?.overallLabel || 'Pendente'}
        </span>
      </div>

      {/* Zero secrets in Firestore notice */}
      <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 px-3 py-2 text-[11px] text-emerald-900 dark:text-emerald-300 flex items-center gap-2">
        <ShieldCheck className="w-4 h-4 shrink-0" />
        Credenciais, Wallet ID (<span className="font-mono">BITGO_WALLET_ID_USDT_SPL</span>) e segredos de webhook são lidos apenas do servidor — nunca gravados no Firestore.
      </div>

      {fetchError && (
        <div className="rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 p-3 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
          <XCircle className="w-4 h-4 shrink-0" />
          {fetchError}
        </div>
      )}

      {/* Summary Identity Grid */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 p-3">
          <p className="text-[11px] text-slate-500">Prestador</p>
          <p className="font-semibold text-[#0A192F] dark:text-white mt-0.5">{report?.provider || 'BitGo'}</p>
        </div>
        <div className="rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 p-3">
          <p className="text-[11px] text-slate-500">Ambiente</p>
          <p className="font-semibold text-[#0A192F] dark:text-white mt-0.5">
            {(report?.environment || integration.environment) === 'sandbox' ? 'Testnet (Sandbox)' : 'Produção'}
          </p>
        </div>
        <div className="rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 p-3">
          <p className="text-[11px] text-slate-500">Rede</p>
          <p className="font-semibold text-[#0A192F] dark:text-white mt-0.5 font-mono">
            Solana ({report?.networkCoin || 'tsol'})
          </p>
        </div>
        <div className="rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 p-3">
          <p className="text-[11px] text-slate-500">Carteira</p>
          <p className="font-semibold text-[#0A192F] dark:text-white mt-0.5">
            {report?.wallet.found
              ? report.wallet.autoDiscovered
                ? 'Identificada automaticamente'
                : 'Configurada no servidor'
              : 'Não encontrada'}
          </p>
        </div>
      </div>

      {/* Wallet Details */}
      {report?.wallet.found && (
        <div className="rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 p-4 space-y-2 text-xs">
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <p className="text-[11px] text-slate-500">Wallet ID (BitGo)</p>
              <p className="font-mono font-semibold text-[#0A192F] dark:text-white break-all">{report.wallet.id}</p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Etiqueta / Tipo</p>
              <p className="text-[#0A192F] dark:text-white">
                {report.wallet.label || 'Sem nome'} · <span className="font-mono">{report.wallet.type}</span>
              </p>
            </div>
            <div className="sm:col-span-2">
              <p className="text-[11px] text-slate-500">Endereço Solana Testnet confirmado</p>
              <p className="font-mono font-semibold text-[#0A192F] dark:text-white break-all">
                {report.wallet.receiveAddress || 'Indisponível'}
                {report.wallet.receiveAddressValidBase58 ? ' (Base58 válido)' : ''}
              </p>
            </div>
          </div>
          <p className="text-[11px] text-slate-500 pt-1 border-t border-slate-200 dark:border-slate-800">
            Regra de confirmação: <strong>{report.capabilities.confirmationRule}</strong>
          </p>
        </div>
      )}

      {/* Individual Asset Validation: USDT SPL, SOL, USDC SPL */}
      {report && (
        <div className="space-y-2">
          <h4 className="font-display text-xs font-bold uppercase tracking-wider text-slate-500">
            Validação individual de ativos na carteira BitGo
          </h4>
          <div className="grid md:grid-cols-3 gap-3">
            {([report.assets.USDT, report.assets.SOL, report.assets.USDC] as SolanaAssetStatusDto[]).map((a) => (
              <div key={a.asset} className={`rounded-lg border p-3 text-xs space-y-1.5 ${assetCardTone(a)}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display font-bold text-[#0A192F] dark:text-white">
                    {a.asset} {a.asset === 'SOL' ? '(nativo)' : '(SPL)'}
                  </span>
                  <span className="font-mono text-[10px] text-slate-500">{a.bitgoCoin}</span>
                </div>
                <p className="font-semibold text-[11px] flex items-center gap-1.5">
                  {a.state === 'ready' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  ) : a.state === 'pending_initialization' ? (
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                  )}
                  {a.stateLabel}
                </p>
                {a.supportedOnWallet && (
                  <p className="font-mono text-[11px] text-slate-700 dark:text-slate-300">
                    Saldo conf.: {a.confirmedBalanceString ?? '0'} · Disp.: {a.spendableBalanceString ?? '0'}
                  </p>
                )}
                <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">{a.detail}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Separated Webhooks: Wallet Notifications vs Policy Signing Keys */}
      {report && (
        <div className="grid md:grid-cols-2 gap-3 text-xs">
          <div className="rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 p-3.5 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#0A192F] dark:text-white">Webhook de depósitos (HMAC-SHA256)</span>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                  report.webhooks.walletWebhookState === 'configured'
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                }`}
              >
                {report.webhooks.walletWebhookState === 'configured' ? 'Configurado' : 'Não configurado'}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 leading-snug">{report.webhooks.walletWebhookDetail}</p>
          </div>

          <div className="rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 p-3.5 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#0A192F] dark:text-white">Policy Webhooks (Ed25519 / JWKS)</span>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                  report.webhooks.policyWebhookState === 'active'
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                }`}
              >
                {report.webhooks.policyWebhookState === 'active'
                  ? 'Ativo'
                  : report.webhooks.policyWebhookState === 'disabled'
                  ? 'Desativado'
                  : 'Não configurado'}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 leading-snug">{report.webhooks.policyWebhookDetail}</p>
          </div>
        </div>
      )}

      {/* Withdrawal Scope Guardrail */}
      {report && !report.capabilities.withdrawalPermissionGranted && (
        <div className="rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 p-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            <strong>Levantamentos bloqueados por segurança:</strong> o token atual na BitGo não inclui permissão de gasto (<span className="font-mono">wallet_spend_all</span>). Apenas leitura de saldos, endereços e transferências está habilitada.
          </span>
        </div>
      )}

      {/* Environment Variables Checklist (Names & Booleans ONLY) */}
      {report && (
        <div className="rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 p-3.5 space-y-2 text-xs">
          <p className="font-semibold text-[#0A192F] dark:text-white">
            Variáveis de ambiente no servidor (sem expor valores)
          </p>
          <div className="grid sm:grid-cols-2 gap-1.5">
            {report.envVars.map((ev) => (
              <div key={ev.name} className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800">
                <span className="font-mono text-[11px] truncate">{ev.name}</span>
                <span
                  className={`text-[10px] font-bold shrink-0 ${
                    ev.configured ? 'text-emerald-600' : ev.required ? 'text-amber-600' : 'text-slate-400'
                  }`}
                >
                  {ev.configured ? 'Configurada' : ev.required ? 'Em falta' : 'Opcional'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Last Test & Pending Blockers */}
      <div className="rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 p-3 text-xs space-y-1.5">
        <p className="font-medium text-[#0A192F] dark:text-white">
          {report?.message || integration.lastTestMessage}
        </p>
        <p className="text-[11px] text-slate-400">
          Último teste de ligação:{' '}
          {report?.testedAt
            ? formatDateTime(report.testedAt)
            : integration.lastTestedAt
            ? formatDateTime(integration.lastTestedAt)
            : 'Ainda não executado'}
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
            onClick={() => void handleTestConnection()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50"
          >
            {busy || loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <TestTube2 className="w-3.5 h-3.5" />}
            Testar conexão
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadLiveStatus()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Atualizar estado
          </button>
          <button
            type="button"
            disabled={busy || (!integration.enabled && !canActivate)}
            onClick={() => void onToggleEnabled()}
            title={
              !integration.enabled && !canActivate
                ? 'A ativação só é desbloqueada quando todos os requisitos obrigatórios estiverem validados.'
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
