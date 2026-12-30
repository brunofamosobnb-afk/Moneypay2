import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  PlugZap,
  Power,
  RefreshCw,
  Save,
  ShieldCheck,
  TestTube2,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { auth } from '../../lib/firebase';
import { IntegrationId, IntegrationRecord } from '../../types';
import { formatDateTime, formatFiat, statusLabelPt, txTypeLabelPt } from '../../lib/format';
import { AdminSolanaPanel } from './AdminSolanaPanel';
import { AdminBitgoPanel } from './AdminBitgoPanel';
import { AdminMoonPayPanel } from './AdminMoonPayPanel';

type ReadinessBadgePt =
  | 'NÃO CONFIGURADO'
  | 'CONFIGURADO'
  | 'TESTADO'
  | 'AGUARDA APROVAÇÃO EXTERNA'
  | 'PRONTO PARA LIVE'
  | 'LIVE ATIVO'
  | 'ERRO';

interface ServerServiceStatus {
  id: string;
  title: string;
  provider: string;
  environment: 'sandbox' | 'production';
  apiState: string;
  statusLabelPt: string;
  readinessState?: ReadinessBadgePt;
  connectionState: string;
  credentialsConfigured: Record<string, boolean>;
  lastTestedAt: string;
  webhookState: string;
  errorHistory: string[];
  supportedFeatures: string[];
  missingRequirements: string[];
  nextAction: string;
  realApiChecked: boolean;
}

interface ServerServicesReport {
  ok: boolean;
  environment?: 'sandbox' | 'production';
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
  services: ServerServiceStatus[];
}

export const AdminIntegrationsTab: React.FC = () => {
  const {
    isSuperAdmin,
    hasPermission,
    integrations,
    integrationLogs,
    allTransactions,
    saveIntegrationConfig,
    testIntegrationConnection,
    toggleIntegrationEnabled,
  } = useApp();

  const canManage = isSuperAdmin;
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'custody' | 'blockchain' | 'payments' | 'compliance'>('all');
  const [selectedId, setSelectedId] = useState<IntegrationId>('bitgo');
  const [drafts, setDrafts] = useState<
    Record<
      string,
      Partial<
        Pick<
          IntegrationRecord,
          | 'providerName'
          | 'apiBaseUrl'
          | 'publicKeyOrClientId'
          | 'webhookUrl'
          | 'secretEnvVarName'
          | 'secretConfigured'
          | 'environment'
        >
      >
    >
  >({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [selectedEnv, setSelectedEnv] = useState<'sandbox' | 'production'>('sandbox');
  const [serverReport, setServerReport] = useState<ServerServicesReport | null>(null);
  const [serverLoading, setServerLoading] = useState(false);

  const loadServerServicesStatus = useCallback(async (envOverride?: 'sandbox' | 'production') => {
    if (!isSuperAdmin) return;
    const targetEnv = envOverride ?? selectedEnv;
    setServerLoading(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) return;
      const res = await fetch(`/api/finance/services/status?env=${targetEnv}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const data = (await res.json()) as ServerServicesReport;
      if (data?.ok && Array.isArray(data.services)) {
        setServerReport(data);
      }
    } catch {
      // keep existing UI state honestly without faking connectivity
    } finally {
      setServerLoading(false);
    }
  }, [isSuperAdmin, selectedEnv]);

  useEffect(() => {
    if (!isSuperAdmin) return;
    void loadServerServicesStatus(selectedEnv);
  }, [isSuperAdmin, selectedEnv, loadServerServicesStatus]);

  const serverStatusMap = useMemo(() => {
    const map = new Map<string, ServerServiceStatus>();
    (serverReport?.services || []).forEach((s) => map.set(s.id, s));
    return map;
  }, [serverReport]);

  const filteredIntegrations = useMemo(() => {
    if (categoryFilter === 'all') return integrations;
    if (categoryFilter === 'payments') {
      return integrations.filter((i) => i.category === 'payments' || i.category === 'banking' || i.category === 'cards' || i.category === 'crypto');
    }
    return integrations.filter((i) => i.category === categoryFilter);
  }, [integrations, categoryFilter]);

  const activeIntegration =
    filteredIntegrations.find((i) => i.id === selectedId) ||
    integrations.find((i) => i.id === selectedId) ||
    filteredIntegrations[0] ||
    integrations[0];

  const getField = <K extends keyof IntegrationRecord>(
    rec: IntegrationRecord,
    key: K,
  ): IntegrationRecord[K] => {
    const d = drafts[rec.id] as Partial<IntegrationRecord> | undefined;
    return d && key in d ? (d[key] as IntegrationRecord[K]) : rec[key];
  };

  const setDraft = (
    id: string,
    patch: Partial<
      Pick<
        IntegrationRecord,
        | 'providerName'
        | 'apiBaseUrl'
        | 'publicKeyOrClientId'
        | 'webhookUrl'
        | 'secretEnvVarName'
        | 'secretConfigured'
        | 'environment'
      >
    >,
  ) => {
    setDrafts((prev) => ({ ...prev, [id]: { ...(prev[id] || {}), ...patch } }));
  };

  const relatedTransactions = useMemo(() => {
    return allTransactions
      .filter((tx) => {
        const m = (tx.method || '').toLowerCase();
        if (selectedId === 'acquirer_cards') return m === 'visa' || m === 'mastercard';
        if (selectedId === 'sepa_rails') return m === 'sepa' || tx.type === 'withdrawal_eur';
        if (selectedId === 'bank_rails') return m === 'bank_transfer';
        if (selectedId === 'apple_pay') return m === 'apple_pay';
        if (selectedId === 'chain_sol') {
          return (tx.networkCode || '').toUpperCase() === 'SPL' || tx.type === 'withdrawal_sol';
        }
        if (selectedId === 'bitgo') {
          return Boolean(tx.networkCode) || m.startsWith('crypto_');
        }
        if (selectedId === 'custody_crypto') return m.startsWith('crypto_') || (tx.type.startsWith('withdrawal_') && tx.type !== 'withdrawal_eur');
        return false;
      })
      .slice(0, 12);
  }, [allTransactions, selectedId]);

  const filteredLogs = useMemo(
    () => integrationLogs.filter((l) => l.integrationId === selectedId).slice(0, 25),
    [integrationLogs, selectedId],
  );

  const stateBadgeClass = (state: IntegrationRecord['connectionState']) => {
    switch (state) {
      case 'connected':
        return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300';
      case 'error':
        return 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300';
      case 'disabled':
        return 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300';
      default:
        return 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300';
    }
  };

  const readinessBadgeClass = (state?: ReadinessBadgePt) => {
    switch (state) {
      case 'LIVE ATIVO':
        return 'bg-emerald-600 text-white';
      case 'PRONTO PARA LIVE':
        return 'bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300';
      case 'TESTADO':
        return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300';
      case 'CONFIGURADO':
        return 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300';
      case 'AGUARDA APROVAÇÃO EXTERNA':
        return 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300';
      case 'ERRO':
        return 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300';
      case 'NÃO CONFIGURADO':
      default:
        return 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300';
    }
  };

  const handleSave = async (rec: IntegrationRecord) => {
    setBusyId(rec.id);
    try {
      await saveIntegrationConfig(rec.id, drafts[rec.id] || {});
    } finally {
      setBusyId(null);
    }
  };

  const handleTest = async (rec: IntegrationRecord) => {
    setBusyId(rec.id);
    try {
      await testIntegrationConnection(rec.id);
    } finally {
      setBusyId(null);
    }
  };

  const handleToggle = async (rec: IntegrationRecord) => {
    setBusyId(rec.id);
    try {
      await toggleIntegrationEnabled(rec.id, !rec.enabled);
    } finally {
      setBusyId(null);
    }
  };

  if (!isSuperAdmin) {
    return (
      <div className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-8 text-center">
        <p className="font-display text-base font-bold text-[#0A192F] dark:text-white">
          Acesso restrito ao Master Admin
        </p>
        <p className="text-xs text-slate-500 mt-1">
          Diagnósticos de integrações, variáveis de ambiente e configurações de custódia estão reservados exclusivamente ao Master Admin autorizado.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold flex items-center gap-2 text-[#0A192F] dark:text-white">
            <PlugZap className="w-5 h-5 text-emerald-600" />
            Gestão de Integrações e APIs
          </h2>
          <p className="text-xs text-slate-500 mt-1 max-w-2xl leading-relaxed">
            Configura prestadores externos, valida a estrutura da ligação e acompanha erros e histórico. Nenhum serviço aparece como <strong>Ativo</strong> sem integração real confirmada.
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 px-3 py-2 text-[11px] text-emerald-900 dark:text-emerald-300 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            Chaves secretas ficam apenas nas variáveis de ambiente do servidor — nunca no Firestore.
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 overflow-hidden text-[11px] font-semibold"
              role="group"
              aria-label="Ambiente de auditoria"
            >
              <button
                type="button"
                disabled={serverLoading}
                onClick={() => setSelectedEnv('sandbox')}
                className={`px-3 py-1.5 transition ${
                  selectedEnv === 'sandbox'
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-white dark:bg-[#07111F] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                Sandbox / Staging
              </button>
              <button
                type="button"
                disabled={serverLoading}
                onClick={() => setSelectedEnv('production')}
                className={`px-3 py-1.5 transition ${
                  selectedEnv === 'production'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-white dark:bg-[#07111F] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                Production / LIVE
              </button>
            </div>
            <button
              type="button"
              disabled={serverLoading}
              onClick={() => void loadServerServicesStatus(selectedEnv)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${serverLoading ? 'animate-spin' : ''}`} />
              Atualizar estado real ({serverReport?.summary.total ?? 18} serviços)
            </button>
          </div>
        </div>
      </div>

      {serverReport && (
        <div className="space-y-2.5">
          <div
            className={`rounded-lg px-3.5 py-2 text-[11px] font-semibold flex flex-wrap items-center justify-between gap-2 border ${
              (serverReport.environment || selectedEnv) === 'production'
                ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-900 dark:text-emerald-200'
                : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900 text-amber-900 dark:text-amber-200'
            }`}
          >
            <span>
              Ambiente auditado no servidor:{' '}
              <strong>{(serverReport.environment || selectedEnv) === 'production' ? 'PRODUCTION (Mainnet / LIVE)' : 'SANDBOX (Testnet / Staging)'}</strong>
            </span>
            <span className="font-mono text-[10px] opacity-80">
              {serverReport.summary.total} serviços · {formatDateTime(serverReport.generatedAt)}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
            {[
              { label: 'Ativos', value: serverReport.summary.active, cls: 'text-emerald-700 dark:text-emerald-400' },
              { label: 'Pendentes', value: serverReport.summary.pending, cls: 'text-amber-700 dark:text-amber-400' },
              { label: 'Aguard. aprovação', value: serverReport.summary.awaitingApproval, cls: 'text-amber-700 dark:text-amber-400' },
              { label: 'Não configurados', value: serverReport.summary.notConfigured, cls: 'text-slate-700 dark:text-slate-300' },
              { label: 'Não suportados', value: serverReport.summary.unsupported, cls: 'text-red-700 dark:text-red-400' },
              { label: 'Erro auth', value: serverReport.summary.authError, cls: 'text-red-700 dark:text-red-400' },
            ].map((stat) => (
              <div
                key={stat.label}
                className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 px-3.5 py-2.5"
              >
                <p className="text-[10px] text-slate-500 uppercase font-semibold">{stat.label}</p>
                <p className={`font-mono text-lg font-bold ${stat.cls}`}>{stat.value}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {isSuperAdmin && <AdminMoonPayPanel />}

      {/* Category Filter */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'all', label: 'Todas' },
            { id: 'custody', label: 'Custódia' },
            { id: 'blockchain', label: 'Blockchains' },
            { id: 'payments', label: 'Pagamentos & Bancos' },
            { id: 'compliance', label: 'Compliance' },
          ] as const
        ).map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => setCategoryFilter(cat.id)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition ${
              categoryFilter === cat.id
                ? 'bg-[#0A192F] text-white border-[#0A192F] dark:bg-emerald-500 dark:text-[#07111F] dark:border-emerald-500'
                : 'bg-white dark:bg-[#0A192F] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-emerald-500'
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Service Selector List */}
        <div className="lg:col-span-4 space-y-2 max-h-[680px] overflow-y-auto pr-1">
          {filteredIntegrations.map((item) => {
            const active = item.id === activeIntegration?.id;
            const live = serverStatusMap.get(item.id);
            const badgeText = live
              ? live.readinessState || live.statusLabelPt
              : statusLabelPt(item.connectionState);
            const badgeClass = live?.readinessState
              ? readinessBadgeClass(live.readinessState)
              : live
                ? live.statusLabelPt === 'Ativo'
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : live.statusLabelPt === 'Não suportado' || live.statusLabelPt === 'Erro de autenticação'
                    ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                    : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                : stateBadgeClass(item.connectionState);
            const effectiveEnv = live ? live.environment : item.environment;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedId(item.id)}
                className={`w-full text-left p-4 rounded-xl border transition ${
                  active
                    ? 'border-emerald-600 bg-emerald-50/60 dark:bg-emerald-950/30 dark:border-emerald-500'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A192F] hover:border-slate-300'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="font-display text-sm font-semibold text-[#0A192F] dark:text-white leading-snug">
                    {item.title}
                  </p>
                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${badgeClass}`}>
                    {badgeText}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  {live?.provider || (item.id === 'chain_sol' ? 'BitGo' : item.providerName || 'Prestador ainda não definido')} · {effectiveEnv === 'production' ? 'Production / Mainnet' : 'Sandbox / Staging'}
                </p>
              </button>
            );
          })}
        </div>

        {/* Selected Integration Config & Telemetry */}
        {activeIntegration && (
          <div className="lg:col-span-8 space-y-5">
            {activeIntegration.id === 'bitgo' ? (
              <AdminBitgoPanel
                integration={activeIntegration}
                canManage={canManage}
                busy={busyId === activeIntegration.id}
                onSaveMetadata={async (patch) => {
                  setBusyId(activeIntegration.id);
                  try {
                    await saveIntegrationConfig(activeIntegration.id, patch);
                  } finally {
                    setBusyId(null);
                  }
                }}
                onRunTest={() => handleTest(activeIntegration)}
                onToggleEnabled={() => handleToggle(activeIntegration)}
              />
            ) : activeIntegration.id === 'chain_sol' ? (
              <AdminSolanaPanel
                integration={activeIntegration}
                canManage={canManage}
                busy={busyId === activeIntegration.id}
                onRunTest={() => handleTest(activeIntegration)}
                onToggleEnabled={() => handleToggle(activeIntegration)}
              />
            ) : (
            <div className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="font-display text-lg font-bold text-[#0A192F] dark:text-white">
                    {activeIntegration.title}
                  </h3>
                  <p className="text-xs text-slate-500 mt-1">{activeIntegration.description}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {serverStatusMap.get(activeIntegration.id)?.readinessState && (
                    <span className={`px-2.5 py-1 rounded-lg text-[10px] font-bold ${readinessBadgeClass(serverStatusMap.get(activeIntegration.id)?.readinessState)}`}>
                      {serverStatusMap.get(activeIntegration.id)?.readinessState}
                    </span>
                  )}
                  <span className={`px-3 py-1 rounded-lg text-xs font-semibold ${stateBadgeClass(activeIntegration.connectionState)}`}>
                    {statusLabelPt(activeIntegration.connectionState)}
                  </span>
                </div>
              </div>

              {/* Server-Verified Audit Status */}
              {serverStatusMap.get(activeIntegration.id) && (() => {
                const live = serverStatusMap.get(activeIntegration.id)!;
                return (
                  <div className="rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5 text-[11px]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[#0A192F] dark:text-white">
                        Auditoria real no servidor ({live.environment === 'production' ? 'PRODUCTION' : 'SANDBOX'}): {live.statusLabelPt}
                      </span>
                      <span className="font-mono text-slate-500">{live.apiState}</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {Object.entries(live.credentialsConfigured).map(([envName, ok]) => (
                        <span
                          key={envName}
                          className={`px-2 py-0.5 rounded font-mono text-[10px] font-semibold ${
                            ok
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                          }`}
                        >
                          {envName}: {ok ? 'OK' : 'AUSENTE'}
                        </span>
                      ))}
                    </div>
                    {live.missingRequirements.length > 0 && (
                      <div className="text-amber-800 dark:text-amber-300 space-y-0.5">
                        <p className="font-semibold">Requisitos / aprovações em falta:</p>
                        <ul className="list-disc pl-4 space-y-0.5">
                          {live.missingRequirements.map((req, idx) => (
                            <li key={idx}>{req}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <p className="text-slate-600 dark:text-slate-300">
                      <strong>Próxima ação:</strong> {live.nextAction}
                    </p>
                  </div>
                );
              })()}

              {/* Last Status & Error Box */}
              <div className="space-y-2 text-xs">
                <div className="rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 p-3 flex items-start gap-2">
                  {activeIntegration.connectionState === 'connected' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <p className="font-medium text-[#0A192F] dark:text-white">{activeIntegration.lastTestMessage}</p>
                    <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-slate-400 mt-0.5">
                      {activeIntegration.lastTestedAt ? (
                        <span>Última verificação: {formatDateTime(activeIntegration.lastTestedAt)}</span>
                      ) : null}
                      {activeIntegration.lastSyncAt ? (
                        <span>Última sincronização: {formatDateTime(activeIntegration.lastSyncAt)}</span>
                      ) : null}
                    </div>
                  </div>
                </div>
                {(activeIntegration.category === 'custody' || activeIntegration.category === 'blockchain') && (
                  <div className="rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 p-3 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-500">Webhook:</span>
                      <span
                        className={`px-2 py-0.5 rounded font-bold uppercase text-[10px] ${
                          activeIntegration.webhookStatus === 'active'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : activeIntegration.webhookStatus === 'error'
                            ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                        }`}
                      >
                        {activeIntegration.webhookStatus === 'active'
                          ? 'Ativo'
                          : activeIntegration.webhookStatus === 'awaiting_secret'
                          ? 'Aguarda segredo'
                          : activeIntegration.webhookStatus === 'error'
                          ? 'Erro'
                          : 'Não configurado'}
                      </span>
                      {activeIntegration.supportedNetworks && activeIntegration.supportedNetworks.length > 0 && (
                        <>
                          <span className="font-semibold text-slate-500 ml-2">Redes:</span>
                          <span className="font-mono text-[#0A192F] dark:text-slate-200">
                            {activeIntegration.supportedNetworks.join(', ')}
                          </span>
                        </>
                      )}
                    </div>
                    <span className="text-slate-500">
                      Teste real executado no servidor (`/api/custody/integrations/test`).
                    </span>
                  </div>
                )}
                {activeIntegration.lastError && (
                  <div className="rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 p-3 text-red-800 dark:text-red-300">
                    <strong>Último erro / pendência:</strong> {activeIntegration.lastError}
                  </div>
                )}
              </div>

              {/* Configuration Form (NO raw secret keys stored) */}
              <div className="grid sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <label className="block text-slate-500 mb-1">Nome do prestador / gateway</label>
                  <input
                    type="text"
                    disabled={!canManage}
                    value={getField(activeIntegration, 'providerName')}
                    onChange={(e) => setDraft(activeIntegration.id, { providerName: e.target.value })}
                    placeholder="Ex.: Stripe, Adyen, Fireblocks, Sumsub..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Ambiente</label>
                  <select
                    disabled={!canManage}
                    value={getField(activeIntegration, 'environment')}
                    onChange={(e) =>
                      setDraft(activeIntegration.id, {
                        environment: e.target.value as 'sandbox' | 'production',
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] disabled:opacity-60"
                  >
                    <option value="sandbox">Sandbox (Testes)</option>
                    <option value="production">Produção</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Endpoint da API (HTTPS)</label>
                  <input
                    type="url"
                    disabled={!canManage}
                    value={getField(activeIntegration, 'apiBaseUrl')}
                    onChange={(e) => setDraft(activeIntegration.id, { apiBaseUrl: e.target.value })}
                    placeholder="https://api.prestador.com/v1"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Chave pública / Client ID</label>
                  <input
                    type="text"
                    disabled={!canManage}
                    value={getField(activeIntegration, 'publicKeyOrClientId')}
                    onChange={(e) => setDraft(activeIntegration.id, { publicKeyOrClientId: e.target.value })}
                    placeholder="pk_live_... ou client_id"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">URL do Webhook (HTTPS)</label>
                  <input
                    type="url"
                    disabled={!canManage}
                    value={getField(activeIntegration, 'webhookUrl')}
                    onChange={(e) => setDraft(activeIntegration.id, { webhookUrl: e.target.value })}
                    placeholder="https://api.moneypay.ao/webhooks/..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Variável de ambiente da chave secreta</label>
                  <input
                    type="text"
                    disabled={!canManage}
                    value={getField(activeIntegration, 'secretEnvVarName')}
                    onChange={(e) => setDraft(activeIntegration.id, { secretEnvVarName: e.target.value })}
                    placeholder="CARD_GATEWAY_SECRET_KEY"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono disabled:opacity-60"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={Boolean(getField(activeIntegration, 'secretConfigured'))}
                  onChange={(e) => setDraft(activeIntegration.id, { secretConfigured: e.target.checked })}
                  className="accent-emerald-600"
                />
                <span>
                  Confirmo que a chave secreta <strong className="font-mono">{getField(activeIntegration, 'secretEnvVarName')}</strong> está configurada no servidor (não guardada no Firestore).
                </span>
              </label>

              {/* Actions */}
              {canManage ? (
                <>
                  <div className="flex flex-wrap gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      disabled={busyId === activeIntegration.id}
                      onClick={() => void handleSave(activeIntegration)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                    >
                      <Save className="w-3.5 h-3.5" />
                      Guardar
                    </button>
                    <button
                      type="button"
                      disabled={busyId === activeIntegration.id}
                      onClick={() => void handleTest(activeIntegration)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                    >
                      <TestTube2 className="w-3.5 h-3.5" />
                      Testar conexão
                    </button>
                    <button
                      type="button"
                      disabled={
                        busyId === activeIntegration.id ||
                        (!activeIntegration.enabled && activeIntegration.connectionState !== 'connected')
                      }
                      onClick={() => void handleToggle(activeIntegration)}
                      title={
                        !activeIntegration.enabled && activeIntegration.connectionState !== 'connected'
                          ? 'A ligação precisa de ser testada e confirmada como Ligado antes de ativar.'
                          : undefined
                      }
                      className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold transition disabled:opacity-50 disabled:cursor-not-allowed ${
                        activeIntegration.enabled
                          ? 'bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300'
                          : 'border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/30'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                      {activeIntegration.enabled ? 'Desativar serviço' : 'Ativar serviço'}
                    </button>
                  </div>
                  {!activeIntegration.enabled && activeIntegration.connectionState !== 'connected' && (
                    <p className="text-[11px] text-amber-700 dark:text-amber-400">
                      Ativação bloqueada até que o teste de ligação real confirme o estado <strong>Ligado</strong>.
                    </p>
                  )}
                </>
              ) : (
                <p className="text-xs text-amber-600">Modo leitura — requer permissão «Gerir integrações e APIs».</p>
              )}
            </div>
            )}

            {/* Related Transactions */}
            <div className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-5 space-y-3">
              <h4 className="font-display text-sm font-semibold text-[#0A192F] dark:text-white">
                Transações associadas a este serviço
              </h4>
              {relatedTransactions.length === 0 ? (
                <p className="text-xs text-slate-500">Nenhuma transação registada para este canal.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs max-h-56 overflow-y-auto">
                  {relatedTransactions.map((tx) => (
                    <div key={tx.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-[#0A192F] dark:text-white truncate">
                          {tx.ownerName} · {txTypeLabelPt(tx.type)}
                        </p>
                        <p className="font-mono text-slate-500">{tx.reference || tx.id || '—'}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono font-semibold">
                          {formatFiat(tx.amountFrom ?? tx.amountAoa, tx.fromCurrency || 'AOA')}
                        </p>
                        <p className="text-slate-500">{statusLabelPt(tx.status)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Integration History */}
            <div className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-5 space-y-3">
              <h4 className="font-display text-sm font-semibold text-[#0A192F] dark:text-white">
                Histórico de integração
              </h4>
              {filteredLogs.length === 0 ? (
                <p className="text-xs text-slate-500">Sem eventos registados para este serviço.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs max-h-56 overflow-y-auto">
                  {filteredLogs.map((log) => (
                    <div key={log.id} className="py-2.5 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold uppercase text-[#0A192F] dark:text-white">
                          {log.action}
                        </span>
                        <span
                          className={`text-[10px] font-bold uppercase ${
                            log.status === 'ok'
                              ? 'text-emerald-600'
                              : log.status === 'error'
                              ? 'text-red-600'
                              : 'text-amber-600'
                          }`}
                        >
                          {log.status}
                        </span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-300">{log.message}</p>
                      <p className="text-[11px] text-slate-400">
                        {log.actorEmail} · {formatDateTime(log.createdAt)}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
