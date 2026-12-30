import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Wallet,
  Webhook,
  XCircle,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { auth } from '../../lib/firebase';
import { formatDateTime } from '../../lib/format';

interface MoonPayEnvChecklistItem {
  name: string;
  scope: 'client_and_server' | 'server_only';
  required: boolean;
  configured: boolean;
  validFormat: boolean;
  whereToConfigure: string;
  purpose: string;
  issue?: string;
}

interface MoonPayWalletDiagnosticItem {
  network: string;
  code: string;
  label: string;
  envVarName: string;
  configured: boolean;
  validFormat: boolean;
  maskedAddress: string | null;
  source: 'env' | 'firestore' | 'none';
  sandboxSupportedAssets: string[];
  custodyNote: string;
}

interface MoonPayAdminDiagnosticsDto {
  ok: true;
  generatedAt: string;
  environment: 'SANDBOX' | 'PRODUCTION';
  productionBlockedWarning: boolean;
  operationalReady: boolean;
  statusLabelPt: string;
  realSandboxTestConfirmed: false;
  realSandboxTestNote: string;
  configValidation: {
    ok: boolean;
    code?: string;
    error?: string;
  };
  envChecklist: MoonPayEnvChecklistItem[];
  wallets: MoonPayWalletDiagnosticItem[];
  custodyCompatibility: Array<{
    asset: string;
    network: string;
    code: string;
    moonpayCode: string;
    sandboxEnabledByMoonPay: boolean;
    liveEnabledByMoonPay: boolean;
    custodyMatrixMapped: boolean;
    bitgoAddressGenerationSupported: boolean;
    bitgoMonitoringStatus: string;
    walletConfigured: boolean;
    readyForSandboxTest: boolean;
  }>;
  currencyAudit: {
    checkedLive: boolean;
    httpStatus: number;
    error: string | null;
    items: Array<{
      asset: string;
      network: string;
      code: string;
      currencyCode: string;
      listed: boolean;
      isSuspended: boolean;
      supportsTestMode: boolean;
      supportsLiveMode: boolean;
      minBuyAmount: number | null;
      maxBuyAmount: number | null;
    }>;
  };
  webhookInfo: {
    endpointPath: string;
    suggestedUrl: string | null;
    signatureHeader: string;
    antiReplayWindowSec: number;
    events: string[];
    secretConfigured: boolean;
  };
  hmacSelfTest: {
    urlSigningOk: boolean;
    webhookSignatureOk: boolean;
    webhookReplayRejectedOk: boolean;
    testedAt: string;
  };
  operationalSections?: {
    bitgoDerivation: {
      state: 'ready' | 'conflict' | 'not_configured';
      labelPt: string;
      sameWalletAsMonitoring: boolean;
      erc20AliasUsed: string | null;
      splAliasUsed: string | null;
      conflicts: string[];
      detail: string;
    };
    depositMonitoring: {
      state: 'active' | 'awaiting_webhook' | 'manual_verification' | 'not_configured';
      labelPt: string;
      webhookSecretConfigured: boolean;
      erc20IndependentOfUsdt: boolean;
      erc20Mode: 'custody_webhook' | 'manual_verification';
      splMode: 'custody_webhook' | 'manual_verification';
      detail: string;
    };
    usdcErc20Wallet: {
      state: 'ready' | 'manual_verification' | 'mismatch' | 'not_configured';
      labelPt: string;
      tokenCoin: string;
      tokenEnabled: boolean;
      walletConfigured: boolean;
      maskedAddress: string | null;
      custodyOwnershipStatus: string;
      custodyOwnershipDetail: string;
      monitorMode: 'custody_webhook' | 'manual_verification';
      canAutoActivate: boolean;
      blockers: string[];
    };
    usdcSplWallet: {
      state: 'ready' | 'awaiting_provider' | 'mismatch' | 'not_configured';
      labelPt: string;
      tokenCoin: string;
      tokenEnabled: boolean;
      walletConfigured: boolean;
      maskedAddress: string | null;
      custodyOwnershipStatus: string;
      custodyOwnershipDetail: string;
      aliasConsistent: boolean;
      blockers: string[];
    };
    moonpayWebhooks: {
      state: 'ready' | 'missing_secret';
      labelPt: string;
      endpointPath: string;
      signatureHeader: string;
      antiReplayWindowSec: number;
      hmacSelfTestPassed: boolean;
      detail: string;
    };
    reconciliation: {
      state: 'ready' | 'incomplete';
      labelPt: string;
      endpointPath: string;
      firebaseAdminConfigured: boolean;
      moonpayApiConfigured: boolean;
      duplicateTxidLockActive: boolean;
      onchainProofRequired: boolean;
      detail: string;
    };
  };
  connectivity?: Array<{
    service: string;
    url: string;
    reachable: boolean;
    httpStatus: number;
    latencyMs: number | null;
    error: string | null;
  }>;
  missingRequirements: string[];
  nextActions: string[];
}

export const AdminMoonPayPanel: React.FC = () => {
  const { isSuperAdmin } = useApp();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [report, setReport] = useState<MoonPayAdminDiagnosticsDto | null>(null);

  const loadDiagnostics = useCallback(async () => {
    if (!isSuperAdmin) return;
    setLoading(true);
    setError('');
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) {
        setError('Sessão Firebase não encontrada para consultar o diagnóstico MoonPay.');
        return;
      }
      const res = await fetch('/api/moonpay/admin/diagnostics', {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = (await res.json().catch(() => ({}))) as MoonPayAdminDiagnosticsDto & { error?: string };
      if (!res.ok || !json.ok) {
        setError(json.error || `Falha ao obter diagnóstico MoonPay (HTTP ${res.status}).`);
        return;
      }
      setReport(json);
    } catch {
      setError('Erro de rede ao consultar /api/moonpay/admin/diagnostics.');
    } finally {
      setLoading(false);
    }
  }, [isSuperAdmin]);

  useEffect(() => {
    void loadDiagnostics();
  }, [loadDiagnostics]);

  if (!isSuperAdmin) {
    return null;
  }

  const requiredConfigured = report
    ? report.envChecklist.filter((i) => i.required && i.configured && i.validFormat).length
    : 0;
  const requiredTotal = report ? report.envChecklist.filter((i) => i.required).length : 0;

  return (
    <div className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-5 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-display text-base font-bold text-[#0A192F] dark:text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              Diagnóstico MoonPay Sandbox
            </h3>
            {report && (
              <>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                    report.productionBlockedWarning
                      ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                      : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {report.environment}
                </span>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                    report.productionBlockedWarning
                      ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                      : report.operationalReady
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                  }`}
                >
                  {report.statusLabelPt}
                </span>
              </>
            )}
          </div>
          <p className="text-[11px] text-slate-500 mt-1">
            Auditoria em tempo real das variáveis do servidor, compatibilidade de custódia USDC ERC20 / USDC SPL, catálogo oficial MoonPay e assinatura HMAC. Nenhuma chave secreta é exibida ou enviada ao cliente.
          </p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void loadDiagnostics()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-semibold text-[#0A192F] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
        >
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
          Atualizar diagnóstico
        </button>
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
          <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {!report && loading && (
        <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin" />
          A verificar ambiente, carteiras e catálogo /v3/currencies da MoonPay...
        </div>
      )}

      {report && (
        <div className="space-y-5">
          {/* Mandatory notice: real sandbox transaction not yet confirmed */}
          <div
            className={`rounded-lg border px-3.5 py-2.5 text-[11px] flex items-start gap-2 ${
              report.productionBlockedWarning
                ? 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-800 dark:text-red-300'
                : 'bg-amber-50 dark:bg-amber-950/25 border-amber-200 dark:border-amber-900/70 text-amber-900 dark:text-amber-200'
            }`}
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">
                {report.productionBlockedWarning
                  ? 'Modo PRODUCTION selecionado — verifique chaves pk_live_/sk_live_, webhook LIVE e aprovação comercial'
                  : 'Transação real em Sandbox ainda não confirmada'}
              </p>
              <p className="mt-0.5 opacity-90">{report.realSandboxTestNote}</p>
            </div>
          </div>

          {/* Summary KPIs */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
            <div className="rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 px-3 py-2.5">
              <p className="text-[10px] text-slate-500 uppercase font-semibold">Variáveis obrigatórias</p>
              <p className="font-mono text-base font-bold text-[#0A192F] dark:text-white mt-0.5">
                {requiredConfigured}/{requiredTotal}
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 px-3 py-2.5">
              <p className="text-[10px] text-slate-500 uppercase font-semibold">API /v3/currencies</p>
              <p
                className={`font-mono text-base font-bold mt-0.5 ${
                  report.currencyAudit.checkedLive ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                }`}
              >
                {report.currencyAudit.httpStatus > 0 ? `HTTP ${report.currencyAudit.httpStatus}` : 'Erro rede'}
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 px-3 py-2.5">
              <p className="text-[10px] text-slate-500 uppercase font-semibold">Autoteste HMAC</p>
              <p
                className={`font-mono text-base font-bold mt-0.5 ${
                  report.hmacSelfTest.urlSigningOk &&
                  report.hmacSelfTest.webhookSignatureOk &&
                  report.hmacSelfTest.webhookReplayRejectedOk
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-red-700 dark:text-red-400'
                }`}
              >
                {report.hmacSelfTest.urlSigningOk &&
                report.hmacSelfTest.webhookSignatureOk &&
                report.hmacSelfTest.webhookReplayRejectedOk
                  ? '3/3 OK'
                  : 'Falha'}
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 px-3 py-2.5">
              <p className="text-[10px] text-slate-500 uppercase font-semibold">Última verificação</p>
              <p className="font-mono text-[11px] font-semibold text-[#0A192F] dark:text-slate-200 mt-1">
                {formatDateTime(report.generatedAt)}
              </p>
            </div>
          </div>

          {/* 6 Dedicated Status Cards (BitGo + Custody + MoonPay) */}
          {report.operationalSections && (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 text-[11px]">
              {[
                {
                  title: 'Derivação BitGo',
                  label: report.operationalSections.bitgoDerivation.labelPt,
                  tone:
                    report.operationalSections.bitgoDerivation.state === 'ready'
                      ? 'emerald'
                      : report.operationalSections.bitgoDerivation.state === 'conflict'
                      ? 'red'
                      : 'slate',
                  detail: report.operationalSections.bitgoDerivation.detail,
                  meta: `Mesma carteira derivação/monitorização: ${report.operationalSections.bitgoDerivation.sameWalletAsMonitoring ? 'Sim' : 'Conflito'} · ERC20: ${report.operationalSections.bitgoDerivation.erc20AliasUsed || 'não def.'} · SPL: ${report.operationalSections.bitgoDerivation.splAliasUsed || 'não def.'}`,
                },
                {
                  title: 'Monitorização de Depósitos',
                  label: report.operationalSections.depositMonitoring.labelPt,
                  tone:
                    report.operationalSections.depositMonitoring.state === 'active'
                      ? 'emerald'
                      : report.operationalSections.depositMonitoring.state === 'not_configured'
                      ? 'slate'
                      : 'amber',
                  detail: report.operationalSections.depositMonitoring.detail,
                  meta: `ERC20: ${report.operationalSections.depositMonitoring.erc20Mode} (indep. USDT) · SPL: ${report.operationalSections.depositMonitoring.splMode}`,
                },
                {
                  title: 'Carteira USDC ERC20',
                  label: report.operationalSections.usdcErc20Wallet.labelPt,
                  tone:
                    report.operationalSections.usdcErc20Wallet.state === 'ready'
                      ? 'emerald'
                      : report.operationalSections.usdcErc20Wallet.state === 'mismatch'
                      ? 'red'
                      : 'amber',
                  detail: report.operationalSections.usdcErc20Wallet.custodyOwnershipDetail,
                  meta: `${report.operationalSections.usdcErc20Wallet.tokenCoin} · ${report.operationalSections.usdcErc20Wallet.maskedAddress || 'sem endereço'} · auto-ativação: ${report.operationalSections.usdcErc20Wallet.canAutoActivate ? 'aprovada' : 'bloqueada'}`,
                },
                {
                  title: 'Carteira USDC SPL',
                  label: report.operationalSections.usdcSplWallet.labelPt,
                  tone:
                    report.operationalSections.usdcSplWallet.state === 'ready'
                      ? 'emerald'
                      : report.operationalSections.usdcSplWallet.state === 'mismatch'
                      ? 'red'
                      : 'amber',
                  detail: report.operationalSections.usdcSplWallet.custodyOwnershipDetail,
                  meta: `${report.operationalSections.usdcSplWallet.tokenCoin} · ${report.operationalSections.usdcSplWallet.maskedAddress || 'sem endereço'} · aliases consistentes: ${report.operationalSections.usdcSplWallet.aliasConsistent ? 'Sim' : 'Não'}`,
                },
                {
                  title: 'Webhooks MoonPay',
                  label: report.operationalSections.moonpayWebhooks.labelPt,
                  tone:
                    report.operationalSections.moonpayWebhooks.state === 'ready' &&
                    report.operationalSections.moonpayWebhooks.hmacSelfTestPassed
                      ? 'emerald'
                      : 'amber',
                  detail: report.operationalSections.moonpayWebhooks.detail,
                  meta: `${report.operationalSections.moonpayWebhooks.signatureHeader} · anti-replay ${report.operationalSections.moonpayWebhooks.antiReplayWindowSec}s`,
                },
                {
                  title: 'Reconciliação',
                  label: report.operationalSections.reconciliation.labelPt,
                  tone: report.operationalSections.reconciliation.state === 'ready' ? 'emerald' : 'amber',
                  detail: report.operationalSections.reconciliation.detail,
                  meta: `txid único: Sim · prova on-chain obrigatória: Sim`,
                },
              ].map((card) => (
                <div
                  key={card.title}
                  className="rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 p-3 space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-bold text-[#0A192F] dark:text-white">{card.title}</span>
                    <span
                      className={`px-2 py-0.5 rounded text-[9px] font-bold shrink-0 ${
                        card.tone === 'emerald'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : card.tone === 'red'
                          ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                          : card.tone === 'amber'
                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                          : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                      }`}
                    >
                      {card.label}
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-600 dark:text-slate-300 leading-snug">{card.detail}</p>
                  <p className="text-[9px] font-mono text-slate-500">{card.meta}</p>
                </div>
              ))}
            </div>
          )}

          {/* Live Public Connectivity Probes */}
          {report.connectivity && report.connectivity.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-bold text-[#0A192F] dark:text-white">
                Diagnóstico de conectividade (sem envio de segredos)
              </h4>
              <div className="grid sm:grid-cols-3 gap-2.5 text-[10px]">
                {report.connectivity.map((probe) => (
                  <div
                    key={probe.service}
                    className="rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[#0A192F] dark:text-white truncate">{probe.service}</p>
                      <p className="font-mono text-slate-500 truncate">{probe.url}</p>
                      {probe.error && <p className="text-red-600 dark:text-red-400 truncate">{probe.error}</p>}
                    </div>
                    <div className="text-right shrink-0">
                      <span
                        className={`inline-block px-1.5 py-0.5 rounded font-bold ${
                          probe.reachable
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                        }`}
                      >
                        {probe.httpStatus > 0 ? `HTTP ${probe.httpStatus}` : 'Erro'}
                      </span>
                      {probe.latencyMs != null && (
                        <p className="font-mono text-slate-400 mt-0.5">{probe.latencyMs} ms</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Environment Variables Checklist */}
          <div className="space-y-2">
            <h4 className="text-xs font-bold text-[#0A192F] dark:text-white flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 text-emerald-600" />
              Checklist de variáveis de ambiente (somente estado — sem valores secretos)
            </h4>
            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left text-[11px]">
                <thead className="bg-slate-50 dark:bg-[#07111F] text-slate-500 uppercase text-[10px]">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Variável</th>
                    <th className="px-3 py-2 font-semibold">Âmbito</th>
                    <th className="px-3 py-2 font-semibold">Estado</th>
                    <th className="px-3 py-2 font-semibold">Onde configurar</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {report.envChecklist.map((item) => {
                    const ok = item.configured && item.validFormat;
                    return (
                      <tr key={item.name} className="align-top">
                        <td className="px-3 py-2">
                          <div className="font-mono font-semibold text-[#0A192F] dark:text-white">
                            {item.name}
                            {!item.required && (
                              <span className="ml-1.5 text-[9px] font-sans font-normal text-slate-400">
                                (opcional)
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-500 mt-0.5">{item.purpose}</div>
                          {item.issue && (
                            <div className="text-[10px] text-amber-700 dark:text-amber-400 mt-0.5">{item.issue}</div>
                          )}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap text-slate-600 dark:text-slate-300">
                          {item.scope === 'server_only' ? 'Servidor' : 'Cliente + Servidor'}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          {ok ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              OK
                            </span>
                          ) : item.required ? (
                            <span className="inline-flex items-center gap-1 text-red-700 dark:text-red-400 font-semibold">
                              <XCircle className="w-3.5 h-3.5" />
                              {item.configured ? 'Inválida' : 'Em falta'}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-slate-500 font-semibold">
                              Não config.
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-slate-600 dark:text-slate-400">{item.whereToConfigure}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Wallets & Custody Compatibility */}
          <div className="grid lg:grid-cols-2 gap-4">
            <div className="space-y-2">
              <h4 className="text-xs font-bold text-[#0A192F] dark:text-white flex items-center gap-1.5">
                <Wallet className="w-3.5 h-3.5 text-emerald-600" />
                Carteiras de custódia e compatibilidade Sandbox
              </h4>
              <div className="space-y-2">
                {report.wallets.map((w) => {
                  const sandboxSupported = w.sandboxSupportedAssets.length > 0;
                  return (
                    <div
                      key={w.network}
                      className="rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 p-3 text-[11px] space-y-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[#0A192F] dark:text-white">
                          {w.label} ({w.code})
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            !sandboxSupported
                              ? 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                              : w.configured && w.validFormat
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                          }`}
                        >
                          {!sandboxSupported
                            ? 'Indisponível Sandbox'
                            : w.configured && w.validFormat
                            ? `Configurada (${w.source})`
                            : 'Em falta'}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[10px] text-slate-500 font-mono">
                        <span>{w.envVarName}</span>
                        {w.maskedAddress && <span>{w.maskedAddress}</span>}
                      </div>
                      <p className="text-[10px] text-slate-500">{w.custodyNote}</p>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="space-y-4">
              {/* HMAC & Webhook info */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-[#0A192F] dark:text-white flex items-center gap-1.5">
                  <Webhook className="w-3.5 h-3.5 text-emerald-600" />
                  Webhook e validação HMAC
                </h4>
                <div className="rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 p-3 text-[11px] space-y-2">
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { label: 'URL HMAC-SHA256', ok: report.hmacSelfTest.urlSigningOk },
                      { label: 'Webhook V2', ok: report.hmacSelfTest.webhookSignatureOk },
                      { label: `Anti-replay ${report.webhookInfo.antiReplayWindowSec}s`, ok: report.hmacSelfTest.webhookReplayRejectedOk },
                    ].map((badge) => (
                      <span
                        key={badge.label}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold ${
                          badge.ok
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                        }`}
                      >
                        {badge.ok ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
                        {badge.label}
                      </span>
                    ))}
                  </div>
                  <div className="text-[10px] text-slate-600 dark:text-slate-400 space-y-1">
                    <p>
                      <span className="font-semibold text-slate-700 dark:text-slate-300">Endpoint:</span>{' '}
                      <span className="font-mono">{report.webhookInfo.suggestedUrl || report.webhookInfo.endpointPath}</span>
                    </p>
                    <p>
                      <span className="font-semibold text-slate-700 dark:text-slate-300">Cabeçalho:</span>{' '}
                      <span className="font-mono">{report.webhookInfo.signatureHeader}</span>
                    </p>
                    <p>
                      <span className="font-semibold text-slate-700 dark:text-slate-300">Eventos:</span>{' '}
                      <span className="font-mono">{report.webhookInfo.events.join(', ')}</span>
                    </p>
                  </div>
                </div>
              </div>

              {/* Currency catalog snapshot */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-[#0A192F] dark:text-white">
                  Catálogo oficial MoonPay (/v3/currencies)
                </h4>
                {report.currencyAudit.error ? (
                  <p className="text-[11px] text-red-600 dark:text-red-400">{report.currencyAudit.error}</p>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                    <table className="w-full text-left text-[10px]">
                      <thead className="bg-slate-50 dark:bg-[#07111F] text-slate-500 uppercase">
                        <tr>
                          <th className="px-2.5 py-1.5 font-semibold">Par</th>
                          <th className="px-2.5 py-1.5 font-semibold">Código</th>
                          <th className="px-2.5 py-1.5 font-semibold">Sandbox</th>
                          <th className="px-2.5 py-1.5 font-semibold">Produção</th>
                          <th className="px-2.5 py-1.5 font-semibold">Limites</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {report.currencyAudit.items.map((item) => (
                          <tr key={`${item.asset}_${item.network}`}>
                            <td className="px-2.5 py-1.5 font-semibold text-[#0A192F] dark:text-white">
                              {item.asset} · {item.code}
                            </td>
                            <td className="px-2.5 py-1.5 font-mono text-slate-600 dark:text-slate-300">
                              {item.currencyCode}
                            </td>
                            <td className="px-2.5 py-1.5">
                              {item.supportsTestMode && !item.isSuspended ? (
                                <span className="text-emerald-700 dark:text-emerald-400 font-bold">Sim</span>
                              ) : (
                                <span className="text-slate-400">Não</span>
                              )}
                            </td>
                            <td className="px-2.5 py-1.5">
                              {item.supportsLiveMode && !item.isSuspended ? (
                                <span className="text-slate-700 dark:text-slate-300">Sim</span>
                              ) : (
                                <span className="text-slate-400">Não</span>
                              )}
                            </td>
                            <td className="px-2.5 py-1.5 font-mono text-slate-500">
                              {item.minBuyAmount != null ? `${item.minBuyAmount}–${item.maxBuyAmount ?? '∞'}` : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Missing requirements & next actions */}
          {(report.missingRequirements.length > 0 || report.nextActions.length > 0) && (
            <div className="grid md:grid-cols-2 gap-4 text-[11px]">
              {report.missingRequirements.length > 0 && (
                <div className="rounded-lg bg-red-50/70 dark:bg-red-950/20 border border-red-200 dark:border-red-900/60 p-3 space-y-1.5">
                  <p className="font-bold text-red-800 dark:text-red-300">Pendências obrigatórias</p>
                  <ul className="list-disc pl-4 space-y-1 text-red-700 dark:text-red-300">
                    {report.missingRequirements.map((req, idx) => (
                      <li key={idx}>{req}</li>
                    ))}
                  </ul>
                </div>
              )}
              {report.nextActions.length > 0 && (
                <div className="rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 p-3 space-y-1.5">
                  <p className="font-bold text-[#0A192F] dark:text-white">Próximos passos do administrador</p>
                  <ul className="list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-300">
                    {report.nextActions.map((act, idx) => (
                      <li key={idx}>{act}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
