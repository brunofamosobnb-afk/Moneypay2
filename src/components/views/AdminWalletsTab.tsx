import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Plus,
  Power,
  Radar,
  Save,
  Search,
  Trash2,
  Wallet,
  XCircle,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { BlockchainWalletRecord, CryptoCode } from '../../types';
import { RECEIVE_CRYPTOS } from '../../lib/constants';
import { CryptoLogo } from '../AssetLogos';
import { formatDateTime, statusLabelPt } from '../../lib/format';

interface WalletDiagCheck {
  id: string;
  label: string;
  status: 'ok' | 'warning' | 'error';
  code: string;
  detail: string;
}

interface WalletDiagResponse {
  ok: boolean;
  provider?: string;
  environment?: 'sandbox' | 'production';
  configuredEnvironment?: 'sandbox' | 'production' | 'custom';
  apiBaseUrl?: string;
  asset?: string;
  networkCode?: string;
  baseCoin?: string;
  tokenCoin?: string;
  overallStatus?: string;
  summary?: string;
  error?: string;
  tokenScopes?: string[];
  walletFound?: boolean;
  discoveredWalletsCount?: number;
  walletIdSource?: string;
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
  checks?: WalletDiagCheck[];
  testedAt?: string;
  latencyMs?: number;
}

interface DiscoveredBitgoWalletUI {
  id: string;
  name: string;
  coin: string;
  asset: string;
  network: string;
  type: string;
  available: boolean;
  isSolanaCompatible: boolean;
  supportsUsdtSpl: boolean;
  receiveAddress?: string;
  tokens: string[];
}

interface DiscoveryResponseUI {
  ok: boolean;
  environment: string;
  apiBaseUrl: string;
  total: number;
  solanaWalletsCount: number;
  solanaUsdtSplReady: boolean;
  suggestedWalletId: string | null;
  suggestedEnvVar: string;
  message: string;
  wallets: DiscoveredBitgoWalletUI[];
  error?: string;
}

export const AdminWalletsTab: React.FC = () => {
  const {
    user,
    isSuperAdmin,
    hasPermission,
    blockchainWallets,
    blockchainEvents,
    integrations,
    allUsers,
    saveBlockchainWallet,
    toggleBlockchainWallet,
    deleteBlockchainWallet,
    recordBlockchainDepositEvent,
    confirmAndCreditBlockchainEvent,
  } = useApp();

  const canManage = isSuperAdmin || hasPermission('manage_wallets') || hasPermission('manage_rates');
  const canCredit = isSuperAdmin || hasPermission('manage_wallets') || hasPermission('manage_deposits');

  const [assetFilter, setAssetFilter] = useState<string>('ALL');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Partial<BlockchainWalletRecord>>>({});
  const [showNewForm, setShowNewForm] = useState(false);

  // New custom crypto/network pair
  const [newAsset, setNewAsset] = useState<CryptoCode>('USDT');
  const [newNetCode, setNewNetCode] = useState('BASE');
  const [newNetName, setNewNetName] = useState('Base');
  const [newAddress, setNewAddress] = useState('');
  const [newMemo, setNewMemo] = useState('');
  const [newMinDeposit, setNewMinDeposit] = useState('8');
  const [newConfirmations, setNewConfirmations] = useState('15');
  const [newFee, setNewFee] = useState('0.5');

  // Deposit Monitoring event registration form
  const [evtTxHash, setEvtTxHash] = useState('');
  const [evtAsset, setEvtAsset] = useState<CryptoCode>('USDT');
  const [evtNetwork, setEvtNetwork] = useState('TRC20');
  const [evtToAddress, setEvtToAddress] = useState('');
  const [evtAmount, setEvtAmount] = useState('');
  const [evtConfirmations, setEvtConfirmations] = useState('20');
  const [evtUserEmail, setEvtUserEmail] = useState('');
  const [creditUserDraft, setCreditUserDraft] = useState<Record<string, string>>({});

  // Real BitGo read-only wallet diagnostics (per wallet row)
  const bitgoIntegration = integrations.find((i) => i.id === 'bitgo');
  const defaultBitgoEnv: 'sandbox' | 'production' =
    bitgoIntegration?.environment === 'production' ? 'production' : 'sandbox';
  const [diagEnv, setDiagEnv] = useState<'sandbox' | 'production'>(defaultBitgoEnv);
  const [diagWalletIdDraft, setDiagWalletIdDraft] = useState<Record<string, string>>({});
  const [diagBusyId, setDiagBusyId] = useState<string | null>(null);
  const [diagResults, setDiagResults] = useState<Record<string, WalletDiagResponse>>({});
  const [discoveryLoading, setDiscoveryLoading] = useState(false);
  const [discoveryResult, setDiscoveryResult] = useState<DiscoveryResponseUI | null>(null);

  const runBitgoWalletDiscovery = async () => {
    if (!user || !isSuperAdmin) return;
    setDiscoveryLoading(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/custody/bitgo/wallets', {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as DiscoveryResponseUI;
      setDiscoveryResult(data);
    } catch {
      setDiscoveryResult({
        ok: false,
        environment: 'sandbox',
        apiBaseUrl: 'https://app.bitgo-test.com/api/v2',
        total: 0,
        solanaWalletsCount: 0,
        solanaUsdtSplReady: false,
        suggestedWalletId: null,
        suggestedEnvVar: 'BITGO_WALLET_ID_USDT_SPL',
        message: 'Não foi possível contactar o servidor backend (/api/custody/bitgo/wallets).',
        wallets: [],
      });
    } finally {
      setDiscoveryLoading(false);
    }
  };

  const runBitgoDiagnostic = async (w: BlockchainWalletRecord) => {
    if (!user || !isSuperAdmin) return;
    setDiagBusyId(w.id);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/custody/wallets/diagnose', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          provider: 'bitgo',
          asset: w.asset,
          networkCode: w.networkCode,
          environment: diagEnv,
          walletId: diagWalletIdDraft[w.id]?.trim() || undefined,
        }),
      });
      const data = (await res.json()) as WalletDiagResponse;
      setDiagResults((prev) => ({ ...prev, [w.id]: data }));
    } catch {
      setDiagResults((prev) => ({
        ...prev,
        [w.id]: {
          ok: false,
          overallStatus: 'provider_error',
          summary: 'Não foi possível contactar o backend (/api/custody/wallets/diagnose).',
          checks: [
            {
              id: 'backend',
              label: 'Comunicação com o servidor Express',
              status: 'error',
              code: 'network_error',
              detail: 'Verifique se o servidor Node/Express está ativo na porta 3000.',
            },
          ],
        },
      }));
    } finally {
      setDiagBusyId(null);
    }
  };

  const filteredWallets = useMemo(() => {
    return blockchainWallets
      .filter((w) => assetFilter === 'ALL' || w.asset === assetFilter)
      .sort((a, b) => a.asset.localeCompare(b.asset) || a.networkCode.localeCompare(b.networkCode));
  }, [blockchainWallets, assetFilter]);

  const getDraft = (w: BlockchainWalletRecord): BlockchainWalletRecord => ({
    ...w,
    ...(drafts[w.id] || {}),
  });

  const patchDraft = (id: string, patch: Partial<BlockchainWalletRecord>) => {
    setDrafts((prev) => ({ ...prev, [id]: { ...(prev[id] || {}), ...patch } }));
  };

  const handleSaveWallet = async (w: BlockchainWalletRecord) => {
    const merged = getDraft(w);
    const ok = await saveBlockchainWallet({
      id: merged.id,
      asset: merged.asset,
      networkCode: merged.networkCode,
      networkName: merged.networkName,
      depositAddress: merged.depositAddress,
      memoTag: merged.memoTag || '',
      minDeposit: Number(merged.minDeposit) || 0,
      confirmationsRequired: Math.max(1, Math.floor(Number(merged.confirmationsRequired) || 1)),
      networkFee: Math.max(0, Number(merged.networkFee) || 0),
      enabled: merged.enabled,
      monitorMode: merged.monitorMode,
      monitorStatus: merged.monitorStatus,
      instructions: merged.instructions,
    });
    if (ok) {
      setEditingId(null);
    }
  };

  const handleAddCustomPair = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNet = newNetCode.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '');
    if (!cleanNet) return;
    const id = `${newAsset.toLowerCase()}_${cleanNet.toLowerCase()}`;
    const ok = await saveBlockchainWallet({
      id,
      asset: newAsset,
      networkCode: cleanNet,
      networkName: newNetName.trim() || cleanNet,
      depositAddress: newAddress.trim(),
      memoTag: newMemo.trim(),
      minDeposit: Number(newMinDeposit) || 0,
      confirmationsRequired: Math.max(1, Math.floor(Number(newConfirmations) || 1)),
      networkFee: Math.max(0, Number(newFee) || 0),
      enabled: false,
      monitorMode: 'manual_verification',
      monitorStatus: newAddress.trim() ? 'active' : 'not_configured',
      instructions: `Envia exclusivamente ${newAsset} através da rede ${cleanNet}.`,
    });
    if (ok) {
      setShowNewForm(false);
      setNewAddress('');
      setNewMemo('');
    }
  };

  const handleRecordEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await recordBlockchainDepositEvent({
      txHash: evtTxHash,
      asset: evtAsset,
      networkCode: evtNetwork,
      toAddress: evtToAddress,
      amount: Number(evtAmount) || 0,
      confirmations: Number(evtConfirmations) || 0,
      matchedUserEmail: evtUserEmail,
    });
    if (res) {
      setEvtTxHash('');
      setEvtAmount('');
      setEvtToAddress('');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold flex items-center gap-2 text-[#0A192F] dark:text-white">
            <Wallet className="w-5 h-5 text-emerald-600" />
            Gestão de Carteiras Blockchain
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Configura os endereços públicos reais por criptomoeda e rede. Assim que guardares e ativares uma carteira, o QR Code aparece em «Adicionar fundos → Depósito Cripto».
          </p>
        </div>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            {isSuperAdmin && (
              <button
                type="button"
                disabled={discoveryLoading}
                onClick={() => void runBitgoWalletDiscovery()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-sky-300 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/30 text-sky-800 dark:text-sky-300 text-xs font-semibold hover:bg-sky-100 disabled:opacity-50"
              >
                {discoveryLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                Descobrir carteiras BitGo
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowNewForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white text-xs font-semibold hover:opacity-90"
            >
              <Plus className="w-4 h-4" />
              Novo par cripto / rede
            </button>
          </div>
        )}
      </div>

      {/* Automatic BitGo Sandbox Wallet Discovery Results (Master Admin Only) */}
      {isSuperAdmin && discoveryResult && (
        <div className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-5 space-y-3 text-xs">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-bold text-[#0A192F] dark:text-white">
                Carteiras descobertas na BitGo Sandbox (GET /api/v2/wallets)
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">{discoveryResult.message}</p>
            </div>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                discoveryResult.solanaUsdtSplReady
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
              }`}
            >
              {discoveryResult.solanaUsdtSplReady ? 'USDT SPL Pronto' : 'Sem carteira Solana USDT SPL'}
            </span>
          </div>

          {discoveryResult.wallets.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2 pr-3 font-semibold">Nome</th>
                    <th className="py-2 pr-3 font-semibold">Wallet ID</th>
                    <th className="py-2 pr-3 font-semibold">Ativo</th>
                    <th className="py-2 pr-3 font-semibold">Rede</th>
                    <th className="py-2 pr-3 font-semibold">Tipo</th>
                    <th className="py-2 pr-3 font-semibold">Estado</th>
                    <th className="py-2 font-semibold">Compatível USDT SPL</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {discoveryResult.wallets.map((bw) => (
                    <tr key={bw.id}>
                      <td className="py-2 pr-3 font-semibold text-[#0A192F] dark:text-white">{bw.name}</td>
                      <td className="py-2 pr-3 font-mono text-[11px] break-all">{bw.id}</td>
                      <td className="py-2 pr-3 font-mono">{bw.asset} ({bw.coin})</td>
                      <td className="py-2 pr-3">{bw.network}</td>
                      <td className="py-2 pr-3">{bw.type}</td>
                      <td className="py-2 pr-3">{bw.available ? 'Disponível' : 'Indisponível'}</td>
                      <td className="py-2">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            bw.supportsUsdtSpl
                              ? 'bg-emerald-100 text-emerald-800'
                              : bw.isSolanaCompatible
                              ? 'bg-sky-100 text-sky-800'
                              : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {bw.supportsUsdtSpl ? 'Sim' : bw.isSolanaCompatible ? 'Solana (habilitar USDT)' : 'Não'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Add Custom Pair Form */}
      {showNewForm && canManage && (
        <form
          onSubmit={(e) => void handleAddCustomPair(e)}
          className="rounded-xl bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 p-5 grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs"
        >
          <div>
            <label className="block text-slate-500 mb-1">Criptomoeda</label>
            <select
              value={newAsset}
              onChange={(e) => setNewAsset(e.target.value as CryptoCode)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0A192F]"
            >
              {RECEIVE_CRYPTOS.map((c) => (
                <option key={c.code} value={c.code}>{c.code} — {c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-slate-500 mb-1">Código da rede</label>
            <input required value={newNetCode} onChange={(e) => setNewNetCode(e.target.value)} placeholder="BASE" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0A192F] font-mono uppercase" />
          </div>
          <div>
            <label className="block text-slate-500 mb-1">Nome da rede</label>
            <input required value={newNetName} onChange={(e) => setNewNetName(e.target.value)} placeholder="Base Network" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0A192F]" />
          </div>
          <div>
            <label className="block text-slate-500 mb-1">Memo / Tag (opcional)</label>
            <input value={newMemo} onChange={(e) => setNewMemo(e.target.value)} placeholder="Opcional" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0A192F] font-mono" />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-slate-500 mb-1">Endereço público real (deixar vazio se pendente)</label>
            <input value={newAddress} onChange={(e) => setNewAddress(e.target.value)} placeholder="0x... / T... / bc1..." className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0A192F] font-mono" />
          </div>
          <div className="grid grid-cols-3 gap-2 sm:col-span-2">
            <div>
              <label className="block text-slate-500 mb-1">Mín.</label>
              <input type="number" step="any" value={newMinDeposit} onChange={(e) => setNewMinDeposit(e.target.value)} className="w-full px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0A192F] font-mono" />
            </div>
            <div>
              <label className="block text-slate-500 mb-1">Conf.</label>
              <input type="number" min="1" value={newConfirmations} onChange={(e) => setNewConfirmations(e.target.value)} className="w-full px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0A192F] font-mono" />
            </div>
            <div>
              <label className="block text-slate-500 mb-1">Taxa</label>
              <input type="number" step="any" value={newFee} onChange={(e) => setNewFee(e.target.value)} className="w-full px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0A192F] font-mono" />
            </div>
          </div>
          <div className="sm:col-span-2 lg:col-span-4 flex gap-2">
            <button type="submit" className="px-4 py-2 rounded-lg bg-emerald-600 text-white font-semibold">Guardar novo par</button>
            <button type="button" onClick={() => setShowNewForm(false)} className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700">Cancelar</button>
          </div>
        </form>
      )}

      {/* Asset Filter + BitGo Diagnostic Environment Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {['ALL', ...RECEIVE_CRYPTOS.map((c) => c.code)].map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => setAssetFilter(code)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                assetFilter === code
                  ? 'bg-[#0A192F] text-white border-[#0A192F] dark:bg-emerald-600 dark:border-emerald-600'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A192F] text-slate-600 dark:text-slate-300'
              }`}
            >
              {code === 'ALL' ? 'Todas' : code}
            </button>
          ))}
        </div>
        {isSuperAdmin && (
          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-500">Ambiente consulta BitGo:</span>
            <select
              value={diagEnv}
              onChange={(e) => setDiagEnv(e.target.value as 'sandbox' | 'production')}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0A192F] font-semibold"
            >
              <option value="sandbox">Sandbox (Testnet)</option>
              <option value="production">Produção (Mainnet)</option>
            </select>
          </div>
        )}
      </div>

      {/* Wallets List */}
      <div className="grid gap-3">
        {filteredWallets.map((w) => {
          const d = getDraft(w);
          const isEditing = editingId === w.id;
          const configured = Boolean(w.depositAddress.trim());
          return (
            <div
              key={w.id}
              className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-4 space-y-3 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <CryptoLogo code={w.asset} size={28} />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-display text-sm font-bold text-[#0A192F] dark:text-white">
                        {w.asset} · {w.networkName} ({w.networkCode})
                      </p>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          !configured
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                            : w.enabled
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                            : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {!configured ? 'Não configurado' : w.enabled ? 'Ativa' : 'Desativada'}
                      </span>
                    </div>
                    <p className="font-mono text-[11px] text-slate-500 break-all mt-0.5">
                      {w.depositAddress || 'Endereço público ainda não configurado'}
                      {w.memoTag ? ` · Tag: ${w.memoTag}` : ''}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Mín.: {w.minDeposit} {w.asset} · Confirmações: {w.confirmationsRequired} · Taxa: {w.networkFee} {w.asset}
                    </p>
                  </div>
                </div>

                {canManage && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {isSuperAdmin && (
                      <button
                        type="button"
                        disabled={diagBusyId === w.id}
                        onClick={() => void runBitgoDiagnostic(w)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-sky-300 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/30 text-sky-800 dark:text-sky-300 font-semibold hover:bg-sky-100 dark:hover:bg-sky-950/60 disabled:opacity-50"
                      >
                        {diagBusyId === w.id ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Activity className="w-3 h-3" />
                        )}
                        Consultar BitGo
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setEditingId(isEditing ? null : w.id)}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      {isEditing ? 'Fechar' : 'Editar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleBlockchainWallet(w.id, !w.enabled)}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg font-semibold ${
                        w.enabled
                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                          : 'bg-emerald-600 text-white hover:bg-emerald-500'
                      }`}
                    >
                      <Power className="w-3 h-3" />
                      {w.enabled ? 'Desativar' : 'Ativar'}
                    </button>
                    {isSuperAdmin && (
                      <button
                        type="button"
                        onClick={() => void deleteBlockchainWallet(w.id)}
                        className="p-1.5 rounded-lg border border-red-200 dark:border-red-900 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                        title="Remover carteira"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>

              {isSuperAdmin && diagResults[w.id] && (
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                  <div
                    className={`rounded-lg border p-3 flex flex-wrap items-start justify-between gap-2 ${
                      diagResults[w.id].ok
                        ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-900 dark:text-emerald-200'
                        : diagResults[w.id].overallStatus === 'missing_wallet' ||
                          diagResults[w.id].overallStatus === 'token_not_enabled'
                        ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900 text-amber-900 dark:text-amber-200'
                        : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-900 dark:text-red-200'
                    }`}
                  >
                    <div className="space-y-0.5">
                      <p className="font-semibold">
                        Diagnóstico BitGo ({diagResults[w.id].environment || diagEnv}) — {diagResults[w.id].baseCoin}
                        {diagResults[w.id].tokenCoin ? ` / ${diagResults[w.id].tokenCoin}` : ''}
                      </p>
                      <p className="text-[11px] leading-relaxed">
                        {diagResults[w.id].summary || diagResults[w.id].error}
                      </p>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-white/70 dark:bg-black/30 font-mono text-[10px] font-bold uppercase shrink-0">
                      {diagResults[w.id].overallStatus || 'error'}
                    </span>
                  </div>

                  {diagResults[w.id].checks && (
                    <div className="grid sm:grid-cols-2 gap-1.5">
                      {diagResults[w.id].checks?.map((chk) => (
                        <div
                          key={chk.id}
                          className="rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 px-3 py-2 flex items-start gap-2"
                        >
                          {chk.status === 'ok' ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                          ) : chk.status === 'warning' ? (
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                          ) : (
                            <XCircle className="w-3.5 h-3.5 text-red-600 shrink-0 mt-0.5" />
                          )}
                          <div className="min-w-0">
                            <p className="font-semibold text-[#0A192F] dark:text-white">{chk.label}</p>
                            <p className="text-[11px] text-slate-500 break-words">{chk.detail}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {diagResults[w.id].wallet && (
                    <div className="rounded-lg bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900 p-3 font-mono text-[11px] space-y-0.5">
                      <p><strong>Wallet ID BitGo:</strong> {diagResults[w.id].wallet?.id}</p>
                      <p><strong>Endereço real:</strong> {diagResults[w.id].wallet?.receiveAddress || 'Ainda sem endereço de receção'}</p>
                      {diagResults[w.id].tokenCoin && (
                        <p>
                          <strong>Saldo {diagResults[w.id].tokenCoin}:</strong>{' '}
                          {diagResults[w.id].wallet?.tokenEnabled
                            ? diagResults[w.id].wallet?.tokenConfirmedBalanceString ?? '0'
                            : 'Token ainda não habilitado na carteira Solana'}
                        </p>
                      )}
                    </div>
                  )}

                  {canManage && !diagResults[w.id].walletFound && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={diagWalletIdDraft[w.id] || ''}
                        onChange={(e) =>
                          setDiagWalletIdDraft((prev) => ({ ...prev, [w.id]: e.target.value }))
                        }
                        placeholder="Testar consulta com um Wallet ID BitGo específico (somente leitura)..."
                        className="flex-1 min-w-[220px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono text-[11px]"
                      />
                      <button
                        type="button"
                        disabled={diagBusyId === w.id || !(diagWalletIdDraft[w.id] || '').trim()}
                        onClick={() => void runBitgoDiagnostic(w)}
                        className="px-3 py-1.5 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white font-semibold disabled:opacity-50"
                      >
                        Testar ID
                      </button>
                    </div>
                  )}
                </div>
              )}

              {isEditing && canManage && (
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-slate-500 mb-1">Endereço público real ({w.networkCode})</label>
                    <input
                      type="text"
                      value={d.depositAddress}
                      onChange={(e) => patchDraft(w.id, { depositAddress: e.target.value })}
                      placeholder={`Endereço público válido ${w.networkCode}...`}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">Memo / Tag (opcional)</label>
                    <input
                      type="text"
                      value={d.memoTag || ''}
                      onChange={(e) => patchDraft(w.id, { memoTag: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">Modo de monitorização</label>
                    <select
                      value={d.monitorMode}
                      onChange={(e) =>
                        patchDraft(w.id, {
                          monitorMode: e.target.value as BlockchainWalletRecord['monitorMode'],
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F]"
                    >
                      <option value="manual_verification">Verificação manual (TXID)</option>
                      <option value="custody_webhook">Webhook de custódia</option>
                      <option value="rpc_indexer">Indexador RPC</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">Depósito mínimo ({w.asset})</label>
                    <input
                      type="number"
                      step="any"
                      value={d.minDeposit}
                      onChange={(e) => patchDraft(w.id, { minDeposit: Number(e.target.value) })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">Confirmações exigidas</label>
                    <input
                      type="number"
                      min="1"
                      value={d.confirmationsRequired}
                      onChange={(e) => patchDraft(w.id, { confirmationsRequired: Number(e.target.value) })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">Taxa de rede ({w.asset})</label>
                    <input
                      type="number"
                      step="any"
                      value={d.networkFee}
                      onChange={(e) => patchDraft(w.id, { networkFee: Number(e.target.value) })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono"
                    />
                  </div>
                  <div className="flex items-end">
                    <button
                      type="button"
                      onClick={() => void handleSaveWallet(w)}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white font-semibold"
                    >
                      <Save className="w-3.5 h-3.5" />
                      Guardar
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* DEPOSIT MONITORING LEDGER */}
      <div className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 space-y-5">
        <div>
          <h3 className="font-display text-base font-bold flex items-center gap-2 text-[#0A192F] dark:text-white">
            <Radar className="w-5 h-5 text-emerald-600" />
            Monitorização de Depósitos On-Chain
          </h3>
          <p className="text-xs text-slate-500 mt-1">
            Regista ou verifica depósitos detetados na blockchain com proteção automática contra TXID duplicado, verificação de endereço/rede e crédito atómico único.
          </p>
        </div>

        {canCredit && (
          <form onSubmit={(e) => void handleRecordEvent(e)} className="rounded-xl bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 p-4 grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="sm:col-span-2">
              <label className="block text-slate-500 mb-1">TX Hash / TXID real</label>
              <input required value={evtTxHash} onChange={(e) => setEvtTxHash(e.target.value)} placeholder="Hash da transação blockchain..." className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0A192F] font-mono" />
            </div>
            <div>
              <label className="block text-slate-500 mb-1">Criptomoeda</label>
              <select value={evtAsset} onChange={(e) => setEvtAsset(e.target.value as CryptoCode)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0A192F]">
                {RECEIVE_CRYPTOS.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-slate-500 mb-1">Rede</label>
              <input required value={evtNetwork} onChange={(e) => setEvtNetwork(e.target.value.toUpperCase())} placeholder="TRC20" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0A192F] font-mono uppercase" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-slate-500 mb-1">Endereço de destino (para validar rede correta)</label>
              <input value={evtToAddress} onChange={(e) => setEvtToAddress(e.target.value)} placeholder="Endereço onde o depósito foi recebido" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0A192F] font-mono" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-slate-500 mb-1">Montante</label>
                <input required type="number" step="any" min="0.0001" value={evtAmount} onChange={(e) => setEvtAmount(e.target.value)} className="w-full px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0A192F] font-mono" />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Conf.</label>
                <input type="number" min="0" value={evtConfirmations} onChange={(e) => setEvtConfirmations(e.target.value)} className="w-full px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0A192F] font-mono" />
              </div>
            </div>
            <div>
              <label className="block text-slate-500 mb-1">Email do cliente (opcional)</label>
              <input type="email" value={evtUserEmail} onChange={(e) => setEvtUserEmail(e.target.value)} placeholder="cliente@email.com" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0A192F]" />
            </div>
            <div className="sm:col-span-2 lg:col-span-4">
              <button type="submit" className="px-5 py-2 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white font-semibold">
                Verificar e registar evento on-chain
              </button>
            </div>
          </form>
        )}

        {blockchainEvents.length === 0 ? (
          <p className="text-xs text-slate-500">Ainda não existem eventos de depósito blockchain registados.</p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {blockchainEvents.map((ev) => {
              const blocked = ev.status === 'duplicate_blocked' || ev.status === 'wrong_network';
              const credited = ev.status === 'confirmed_credited';
              return (
                <div key={ev.id} className="py-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-[#0A192F] dark:text-white">
                        {ev.amount} {ev.asset} · {ev.networkCode}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold ${
                          credited
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : blocked
                            ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                        }`}
                      >
                        {credited ? <CheckCircle2 className="w-3 h-3" /> : blocked ? <AlertTriangle className="w-3 h-3" /> : null}
                        {statusLabelPt(ev.status)}
                      </span>
                    </div>
                    <p className="font-mono text-[11px] text-slate-500 break-all">TX: {ev.txHash}</p>
                    <p className="text-[11px] text-slate-400">
                      Conf.: {ev.confirmations}/{ev.requiredConfirmations}
                      {ev.matchedUserEmail ? ` · Cliente: ${ev.matchedUserEmail}` : ' · Cliente por associar'}
                      {' · '}{formatDateTime(ev.createdAt)}
                    </p>
                    {ev.notes && <p className="text-[11px] text-amber-700 dark:text-amber-300">{ev.notes}</p>}
                  </div>

                  {canCredit && !credited && !blocked && (
                    <div className="flex flex-wrap items-center gap-2">
                      {!ev.matchedUserId && (
                        <select
                          value={creditUserDraft[ev.id] || ''}
                          onChange={(e) => setCreditUserDraft({ ...creditUserDraft, [ev.id]: e.target.value })}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F]"
                        >
                          <option value="">Selecionar cliente...</option>
                          {allUsers.map((u) => (
                            <option key={u.uid} value={u.uid}>{u.email}</option>
                          ))}
                        </select>
                      )}
                      <button
                        type="button"
                        onClick={() => void confirmAndCreditBlockchainEvent(ev.id, creditUserDraft[ev.id] || ev.matchedUserId)}
                        className="px-3.5 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-500"
                      >
                        Confirmar e creditar
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
