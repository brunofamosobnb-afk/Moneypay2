import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Ban,
  BookOpenCheck,
  Check,
  FlaskConical,
  Save,
  ShieldCheck,
  Trash2,
  Vault,
  X,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import {
  CustodyProviderId,
  CustodyTier,
  CustodyWalletVault,
} from '../../types';
import { formatDateTime, ledgerEntryLabelPt, statusLabelPt } from '../../lib/format';
import { AdminWebhookKeysPanel } from './AdminWebhookKeysPanel';

type CustodyDraft = Partial<Omit<CustodyWalletVault, 'id' | 'updatedBy' | 'updatedAt'>>;

const TIER_META: Record<CustodyTier, { label: string; desc: string; badge: string }> = {
  hot: {
    label: 'HOT WALLET',
    desc: 'Liquidez operacional imediata com limites baixos e reposição controlada.',
    badge: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  },
  warm: {
    label: 'WARM WALLET',
    desc: 'Reserva intermédia para abastecer a Hot Wallet com aprovações múltiplas.',
    badge: 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300',
  },
  cold: {
    label: 'COLD STORAGE',
    desc: 'Armazenamento frio de alta segurança com política multi-assinatura.',
    badge: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
  },
};

export const AdminCustodyTab: React.FC = () => {
  const {
    isSuperAdmin,
    hasPermission,
    custodyWallets,
    custodyTransfers,
    ledgerEntries,
    blockedAddresses,
    saveCustodyWalletVault,
    requestCustodyTransfer,
    decideCustodyTransfer,
    addBlockedAddress,
    removeBlockedAddress,
  } = useApp();

  const canManageCustody = isSuperAdmin || hasPermission('manage_custody');
  const canViewLedger = isSuperAdmin || hasPermission('view_ledger') || canManageCustody;

  const [drafts, setDrafts] = useState<Record<string, CustodyDraft>>({});
  const [savingVaultId, setSavingVaultId] = useState<string | null>(null);

  // Vault transfer form
  const [fromVaultId, setFromVaultId] = useState(custodyWallets[0]?.id || '');
  const [toVaultId, setToVaultId] = useState(custodyWallets[1]?.id || '');
  const [transferAmount, setTransferAmount] = useState('');
  const [transferReason, setTransferReason] = useState('');
  const [transferBusy, setTransferBusy] = useState(false);

  // Ledger filter
  const [ledgerEnvFilter, setLedgerEnvFilter] = useState<'all' | 'production' | 'demo'>('all');

  // Blocked address form
  const [blockAddress, setBlockAddress] = useState('');
  const [blockNetwork, setBlockNetwork] = useState('TRC20');
  const [blockReason, setBlockReason] = useState('');
  const [blockBusy, setBlockBusy] = useState(false);

  const getVaultField = <K extends keyof Omit<CustodyWalletVault, 'id' | 'updatedBy' | 'updatedAt'>>(
    vault: CustodyWalletVault,
    key: K,
  ): CustodyWalletVault[K] => {
    const d = drafts[vault.id];
    return d && key in d ? (d[key] as CustodyWalletVault[K]) : vault[key];
  };

  const setVaultDraft = (id: string, patch: CustodyDraft) => {
    setDrafts((prev) => ({ ...prev, [id]: { ...(prev[id] || {}), ...patch } }));
  };

  const handleSaveVault = async (vault: CustodyWalletVault) => {
    if (!canManageCustody) return;
    setSavingVaultId(vault.id);
    try {
      const merged: Omit<CustodyWalletVault, 'updatedBy' | 'updatedAt'> = {
        id: vault.id,
        name: getVaultField(vault, 'name'),
        tier: getVaultField(vault, 'tier'),
        provider: getVaultField(vault, 'provider'),
        asset: getVaultField(vault, 'asset'),
        networkCode: getVaultField(vault, 'networkCode'),
        environment: getVaultField(vault, 'environment'),
        externalWalletId: getVaultField(vault, 'externalWalletId').trim(),
        publicAddress: getVaultField(vault, 'publicAddress').trim(),
        operationalLimit: Number(getVaultField(vault, 'operationalLimit')) || 0,
        alertThresholdMin: Number(getVaultField(vault, 'alertThresholdMin')) || 0,
        alertThresholdMax: Number(getVaultField(vault, 'alertThresholdMax')) || 0,
        requiredApprovals: Math.max(1, Math.round(Number(getVaultField(vault, 'requiredApprovals')) || 1)),
        transferPolicy: getVaultField(vault, 'transferPolicy').trim(),
        autoReplenishEnabled: Boolean(getVaultField(vault, 'autoReplenishEnabled')),
        active: Boolean(getVaultField(vault, 'active')),
      };
      // Prevent marking a vault active without real external ID and public address
      if (!merged.externalWalletId || !merged.publicAddress || merged.provider === 'none') {
        merged.active = false;
      }
      await saveCustodyWalletVault(merged);
    } finally {
      setSavingVaultId(null);
    }
  };

  const handleTransferSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageCustody) return;
    const src = fromVaultId || custodyWallets[0]?.id;
    const dst = toVaultId || custodyWallets[1]?.id;
    const amt = Number(transferAmount.replace(/,/g, '.'));
    if (!src || !dst || src === dst || !Number.isFinite(amt) || amt <= 0) return;
    setTransferBusy(true);
    try {
      const ok = await requestCustodyTransfer({
        fromVaultId: src,
        toVaultId: dst,
        amount: amt,
        reason: transferReason.trim() || 'Reequilíbrio de liquidez entre cofres',
      });
      if (ok) {
        setTransferAmount('');
        setTransferReason('');
      }
    } finally {
      setTransferBusy(false);
    }
  };

  const handleAddBlocked = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageCustody || !blockAddress.trim() || !blockReason.trim()) return;
    setBlockBusy(true);
    try {
      const ok = await addBlockedAddress({
        address: blockAddress.trim(),
        networkCode: blockNetwork,
        reason: blockReason.trim(),
      });
      if (ok) {
        setBlockAddress('');
        setBlockReason('');
      }
    } finally {
      setBlockBusy(false);
    }
  };

  const filteredLedger = useMemo(() => {
    return ledgerEntries.filter((entry) => {
      if (ledgerEnvFilter === 'all') return true;
      return entry.environment === ledgerEnvFilter;
    });
  }, [ledgerEntries, ledgerEnvFilter]);

  const ledgerStats = useMemo(() => {
    const prodCount = ledgerEntries.filter((e) => e.environment === 'production').length;
    const demoCount = ledgerEntries.filter((e) => e.environment === 'demo').length;
    const balanced = ledgerEntries.every(
      (e) => Boolean(e.debitAccount?.trim()) && Boolean(e.creditAccount?.trim()) && e.amount > 0,
    );
    return { total: ledgerEntries.length, prodCount, demoCount, balanced };
  }, [ledgerEntries]);

  return (
    <div className="space-y-8">
      {/* Header Banner */}
      <div className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-bold flex items-center gap-2 text-[#0A192F] dark:text-white">
            <Vault className="w-5 h-5 text-emerald-600" />
            Gestão de Custódia, Cofres e Ledger Imutável
          </h2>
          <p className="text-xs text-slate-500 mt-1 max-w-2xl leading-relaxed">
            Arquitetura independente de fornecedor (BitGo / Fireblocks) com segregação Hot, Warm e Cold, aprovações múltiplas, lista antifraude e Ledger contabilístico append-only (sem edição nem eliminação).
          </p>
        </div>
        <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 px-3 py-2 text-[11px] text-emerald-900 dark:text-emerald-300 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          Chaves privadas permanecem exclusivamente no fornecedor MPC/HSM externo.
        </div>
      </div>

      {/* 1. Hot / Warm / Cold Vaults */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold text-[#0A192F] dark:text-white">
            Cofres Hot, Warm e Cold
          </h3>
          <span className="text-[11px] text-slate-500">
            Um cofre só pode ficar <strong>Ativo</strong> com fornecedor, Wallet ID e endereço público reais configurados.
          </span>
        </div>

        <div className="grid xl:grid-cols-3 gap-4">
          {custodyWallets.map((vault) => {
            const tierInfo = TIER_META[vault.tier];
            const provider = getVaultField(vault, 'provider');
            const extId = getVaultField(vault, 'externalWalletId');
            const pubAddr = getVaultField(vault, 'publicAddress');
            const canActivate = provider !== 'none' && extId.trim().length > 0 && pubAddr.trim().length > 0;
            const isActive = getVaultField(vault, 'active');

            return (
              <div
                key={vault.id}
                className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-5 space-y-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${tierInfo.badge}`}>
                      {tierInfo.label}
                    </span>
                    <h4 className="font-display text-sm font-bold text-[#0A192F] dark:text-white mt-1.5">
                      {vault.name}
                    </h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">{tierInfo.desc}</p>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                      vault.active
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                    }`}
                  >
                    {vault.active ? 'Ativo' : 'Aguarda custódia'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block text-slate-500 mb-1">Fornecedor</label>
                    <select
                      disabled={!canManageCustody}
                      value={provider}
                      onChange={(e) => setVaultDraft(vault.id, { provider: e.target.value as CustodyProviderId })}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] disabled:opacity-60"
                    >
                      <option value="bitgo">BitGo</option>
                      <option value="fireblocks">Fireblocks</option>
                      <option value="none">Não definido</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">Ambiente</label>
                    <select
                      disabled={!canManageCustody}
                      value={getVaultField(vault, 'environment')}
                      onChange={(e) =>
                        setVaultDraft(vault.id, { environment: e.target.value as 'sandbox' | 'production' })
                      }
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] disabled:opacity-60"
                    >
                      <option value="sandbox">Sandbox</option>
                      <option value="production">Produção</option>
                    </select>
                  </div>
                  <div className="col-span-2">
                    <label className="block text-slate-500 mb-1">ID do cofre no fornecedor (Wallet / Vault ID)</label>
                    <input
                      type="text"
                      disabled={!canManageCustody}
                      value={extId}
                      onChange={(e) => setVaultDraft(vault.id, { externalWalletId: e.target.value })}
                      placeholder="Ex.: wallet_id real BitGo ou vaultAccountId Fireblocks"
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-[11px] disabled:opacity-60"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-slate-500 mb-1">
                      Endereço público ({vault.asset} · {vault.networkCode})
                    </label>
                    <input
                      type="text"
                      disabled={!canManageCustody}
                      value={pubAddr}
                      onChange={(e) => setVaultDraft(vault.id, { publicAddress: e.target.value })}
                      placeholder="Sem endereço gerado até ligação real"
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-[11px] disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">Limite operacional ({vault.asset})</label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      disabled={!canManageCustody}
                      value={getVaultField(vault, 'operationalLimit')}
                      onChange={(e) =>
                        setVaultDraft(vault.id, { operationalLimit: Number(e.target.value) || 0 })
                      }
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">Aprovações exigidas</label>
                    <input
                      type="number"
                      min="1"
                      max="10"
                      disabled={!canManageCustody}
                      value={getVaultField(vault, 'requiredApprovals')}
                      onChange={(e) =>
                        setVaultDraft(vault.id, { requiredApprovals: Math.max(1, Number(e.target.value) || 1) })
                      }
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">Alerta mínimo</label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      disabled={!canManageCustody}
                      value={getVaultField(vault, 'alertThresholdMin')}
                      onChange={(e) =>
                        setVaultDraft(vault.id, { alertThresholdMin: Number(e.target.value) || 0 })
                      }
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">Alerta máximo</label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      disabled={!canManageCustody}
                      value={getVaultField(vault, 'alertThresholdMax')}
                      onChange={(e) =>
                        setVaultDraft(vault.id, { alertThresholdMax: Number(e.target.value) || 0 })
                      }
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono disabled:opacity-60"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-slate-500 mb-1">Política de movimentação</label>
                    <textarea
                      rows={2}
                      disabled={!canManageCustody}
                      value={getVaultField(vault, 'transferPolicy')}
                      onChange={(e) => setVaultDraft(vault.id, { transferPolicy: e.target.value })}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-[11px] disabled:opacity-60"
                    />
                  </div>
                </div>

                <div className="space-y-2 text-xs border-t border-slate-100 dark:border-slate-800 pt-3">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canManageCustody}
                      checked={Boolean(getVaultField(vault, 'autoReplenishEnabled'))}
                      onChange={(e) => setVaultDraft(vault.id, { autoReplenishEnabled: e.target.checked })}
                      className="accent-emerald-600"
                    />
                    <span>Reposição automática de liquidez (sujeita a política)</span>
                  </label>
                  <label className={`flex items-center gap-2 ${canActivate ? 'cursor-pointer' : 'opacity-60'}`}>
                    <input
                      type="checkbox"
                      disabled={!canManageCustody || !canActivate}
                      checked={canActivate ? Boolean(isActive) : false}
                      onChange={(e) => setVaultDraft(vault.id, { active: e.target.checked })}
                      className="accent-emerald-600"
                    />
                    <span>Marcar cofre como ativo (requer Wallet ID e endereço real)</span>
                  </label>
                </div>

                {canManageCustody && (
                  <button
                    type="button"
                    disabled={savingVaultId === vault.id}
                    onClick={() => void handleSaveVault(vault)}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {savingVaultId === vault.id ? 'A guardar...' : 'Guardar configuração'}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 2. Vault-to-Vault Transfers */}
      <section className="grid lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleTransferSubmit}
          className="lg:col-span-5 rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-5 space-y-4"
        >
          <h3 className="font-display text-sm font-bold flex items-center gap-2 text-[#0A192F] dark:text-white">
            <ArrowLeftRight className="w-4 h-4 text-emerald-600" />
            Solicitar movimentação entre cofres
          </h3>
          <p className="text-[11px] text-slate-500">
            Pedidos entre cofres sem fornecedor ativo ficam registados como <strong>Bloqueada (sem custódia)</strong> até integração real.
          </p>
          <div className="space-y-3 text-xs">
            <div>
              <label className="block text-slate-500 mb-1">Cofre de origem</label>
              <select
                disabled={!canManageCustody}
                value={fromVaultId || custodyWallets[0]?.id || ''}
                onChange={(e) => setFromVaultId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F]"
              >
                {custodyWallets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} ({w.asset} · {w.tier.toUpperCase()})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-500 mb-1">Cofre de destino</label>
              <select
                disabled={!canManageCustody}
                value={toVaultId || custodyWallets[1]?.id || ''}
                onChange={(e) => setToVaultId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F]"
              >
                {custodyWallets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} ({w.asset} · {w.tier.toUpperCase()})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-500 mb-1">Montante</label>
              <input
                type="number"
                min="0"
                step="any"
                required
                disabled={!canManageCustody}
                value={transferAmount}
                onChange={(e) => setTransferAmount(e.target.value)}
                placeholder="1000"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-500 mb-1">Motivo operacional</label>
              <input
                type="text"
                required
                disabled={!canManageCustody}
                value={transferReason}
                onChange={(e) => setTransferReason(e.target.value)}
                placeholder="Reposição de liquidez diária"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F]"
              />
            </div>
          </div>
          {canManageCustody ? (
            <button
              type="submit"
              disabled={transferBusy}
              className="w-full py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold"
            >
              {transferBusy ? 'A registar...' : 'Registar pedido de transferência'}
            </button>
          ) : (
            <p className="text-xs text-amber-600">Requer permissão «Gerir custódia».</p>
          )}
        </form>

        <div className="lg:col-span-7 rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <h3 className="font-display text-sm font-bold text-[#0A192F] dark:text-white">
            Pedidos de movimentação e aprovações ({custodyTransfers.length})
          </h3>
          {custodyTransfers.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">Sem movimentações registadas entre cofres.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto text-xs">
              {custodyTransfers.map((tr) => (
                <div key={tr.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-semibold text-[#0A192F] dark:text-white">
                      {tr.fromTier.toUpperCase()} → {tr.toTier.toUpperCase()} · {tr.amount} {tr.asset} ({tr.networkCode})
                    </p>
                    <p className="text-slate-500">
                      {tr.reason} · {tr.requestedByEmail} · Aprovações: {tr.approvalsCount}/{tr.requiredApprovals}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {tr.environment === 'production' ? 'Produção' : 'Sandbox'} · {formatDateTime(tr.createdAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        tr.status === 'approved' || tr.status === 'executed'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : tr.status === 'rejected'
                          ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                      }`}
                    >
                      {statusLabelPt(tr.status)}
                    </span>
                    {canManageCustody && tr.status === 'pending_approval' && (
                      <>
                        <button
                          type="button"
                          onClick={() => void decideCustodyTransfer(tr.id, 'approve')}
                          className="p-1.5 rounded-lg bg-emerald-600 text-white hover:bg-emerald-500"
                          title="Aprovar"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void decideCustodyTransfer(tr.id, 'reject')}
                          className="p-1.5 rounded-lg bg-red-600 text-white hover:bg-red-500"
                          title="Recusar"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 3. Immutable Central Double-Entry Ledger */}
      {canViewLedger && (
        <section className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h3 className="font-display text-base font-bold flex items-center gap-2 text-[#0A192F] dark:text-white">
                <BookOpenCheck className="w-5 h-5 text-emerald-600" />
                Ledger Financeiro Central (Imutável — Partida Dobrada)
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Registos exclusivamente de adição (append-only nas regras Firestore). Nenhuma entrada pode ser editada ou eliminada.
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs">
              {(['all', 'production', 'demo'] as const).map((env) => (
                <button
                  key={env}
                  type="button"
                  onClick={() => setLedgerEnvFilter(env)}
                  className={`px-3 py-1.5 rounded-lg font-semibold border transition ${
                    ledgerEnvFilter === env
                      ? 'bg-[#0A192F] text-white border-[#0A192F] dark:bg-emerald-500 dark:text-[#07111F] dark:border-emerald-500'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {env === 'all' ? 'Todos' : env === 'production' ? 'Produção' : 'Sandbox / Demo'}
                </button>
              ))}
            </div>
          </div>

          <div className="grid sm:grid-cols-4 gap-3 text-xs">
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
              <p className="text-slate-500">Total de lançamentos</p>
              <p className="font-mono text-lg font-bold text-[#0A192F] dark:text-white mt-0.5">{ledgerStats.total}</p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
              <p className="text-slate-500">Produção</p>
              <p className="font-mono text-lg font-bold text-emerald-600 mt-0.5">{ledgerStats.prodCount}</p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
              <p className="text-slate-500">Sandbox / Demo</p>
              <p className="font-mono text-lg font-bold text-amber-600 mt-0.5">{ledgerStats.demoCount}</p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
              <p className="text-slate-500">Reconciliação D/C</p>
              <p className={`text-sm font-bold mt-1 ${ledgerStats.balanced ? 'text-emerald-600' : 'text-red-600'}`}>
                {ledgerStats.balanced ? 'Íntegro (Débito = Crédito)' : 'Verificar inconsistência'}
              </p>
            </div>
          </div>

          {filteredLedger.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">Sem lançamentos no filtro selecionado.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2 pr-3 font-semibold">Tipo</th>
                    <th className="py-2 pr-3 font-semibold">Débito</th>
                    <th className="py-2 pr-3 font-semibold">Crédito</th>
                    <th className="py-2 pr-3 font-semibold text-right">Montante</th>
                    <th className="py-2 pr-3 font-semibold">Ambiente</th>
                    <th className="py-2 pr-3 font-semibold">Referência</th>
                    <th className="py-2 pr-3 font-semibold">Operador</th>
                    <th className="py-2 font-semibold">Data</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredLedger.slice(0, 60).map((entry) => (
                    <tr key={entry.id}>
                      <td className="py-2.5 pr-3 font-semibold text-[#0A192F] dark:text-white whitespace-nowrap">
                        {ledgerEntryLabelPt(entry.entryType)}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                        {entry.debitAccount}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                        {entry.creditAccount}
                      </td>
                      <td className="py-2.5 pr-3 font-mono font-bold text-right whitespace-nowrap tabular-nums">
                        {entry.amount} {entry.asset}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                            entry.environment === 'production'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                          }`}
                        >
                          {entry.environment}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                        {entry.reference}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-500">{entry.actorEmail}</td>
                      <td className="py-2.5 text-slate-400 whitespace-nowrap">{formatDateTime(entry.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* 4. Antifraud Blocked Addresses + Sandbox Isolation Checklist */}
      <section className="grid lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <h3 className="font-display text-sm font-bold flex items-center gap-2 text-[#0A192F] dark:text-white">
            <Ban className="w-4 h-4 text-red-600" />
            Endereços bloqueados (Antifraude)
          </h3>

          {canManageCustody && (
            <form onSubmit={handleAddBlocked} className="grid sm:grid-cols-12 gap-2 text-xs">
              <input
                type="text"
                required
                value={blockAddress}
                onChange={(e) => setBlockAddress(e.target.value)}
                placeholder="Endereço blockchain suspeito..."
                className="sm:col-span-5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono"
              />
              <select
                value={blockNetwork}
                onChange={(e) => setBlockNetwork(e.target.value)}
                className="sm:col-span-2 px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F]"
              >
                <option value="TRC20">TRC20</option>
                <option value="ERC20">ERC20</option>
                <option value="BEP20">BEP20</option>
                <option value="BTC">BTC</option>
                <option value="SPL">SPL</option>
                <option value="XRP">XRP</option>
              </select>
              <input
                type="text"
                required
                value={blockReason}
                onChange={(e) => setBlockReason(e.target.value)}
                placeholder="Motivo (AML / fraude / sanções)"
                className="sm:col-span-3 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F]"
              />
              <button
                type="submit"
                disabled={blockBusy}
                className="sm:col-span-2 px-3 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white font-semibold disabled:opacity-50"
              >
                Bloquear
              </button>
            </form>
          )}

          {blockedAddresses.length === 0 ? (
            <p className="text-xs text-slate-500 py-2">Nenhum endereço bloqueado atualmente.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto text-xs">
              {blockedAddresses.map((b) => (
                <div key={b.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-mono text-[11px] font-semibold text-red-700 dark:text-red-300 break-all">
                      {b.address}
                    </p>
                    <p className="text-slate-500">
                      {b.networkCode} · {b.reason} · por {b.addedByEmail}
                    </p>
                  </div>
                  {canManageCustody && (
                    <button
                      type="button"
                      onClick={() => void removeBlockedAddress(b.id)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 shrink-0"
                      title="Remover bloqueio"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900 p-5 space-y-3 text-xs">
          <h3 className="font-display text-sm font-bold flex items-center gap-2 text-amber-900 dark:text-amber-200">
            <FlaskConical className="w-4 h-4 text-amber-600" />
            Isolamento Sandbox vs Produção
          </h3>
          <p className="text-amber-900/90 dark:text-amber-200/90 leading-relaxed">
            Saldos, cofres e lançamentos do modo <strong>Demo / Sandbox</strong> estão estritamente separados de <strong>Produção</strong>. Nenhum teste pode creditar saldos reais.
          </p>
          <ul className="space-y-1.5 text-amber-900/80 dark:text-amber-300/80 list-disc pl-4">
            <li>Criação de cofre e validação de credenciais via servidor</li>
            <li>Solicitação de endereço único associado ao UID do cliente</li>
            <li>Webhook assinado (HMAC-SHA256 / RSA-SHA512) com anti-replay</li>
            <li>Bloqueio de TXID duplicado e deteção de rede incorreta</li>
            <li>Levantamento ≥ 5.000 USD eq. retido em revisão adicional</li>
            <li>Reconciliação automática débito/crédito no Ledger imutável</li>
          </ul>
          <div className="pt-2 flex items-start gap-2 text-[11px] text-amber-800 dark:text-amber-300 border-t border-amber-200/70 dark:border-amber-800/70">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>
              As operações em tempo real permanecem bloqueadas até serem configuradas credenciais reais de BitGo ou Fireblocks nos Secrets do servidor.
            </span>
          </div>
        </div>
      </section>

      {/* 5. BitGo Test Webhook Signing Keys (Master Admin only) */}
      {isSuperAdmin && <AdminWebhookKeysPanel />}
    </div>
  );
};
