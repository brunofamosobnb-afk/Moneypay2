import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Bot,
  CheckCircle2,
  Loader2,
  Send,
  ShieldCheck,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { askAdminCopilotAI } from '../lib/aiClient';
import { DEFAULT_EXCHANGE_CONFIG } from '../lib/constants';
import { auth, BOOTSTRAPPED_ADMIN_EMAIL, db } from '../lib/firebase';
import {
  ExchangeConfig,
  PlatformEarnConfig,
  PlatformFeesConfig,
  PlatformRatesConfig,
} from '../types';

export interface AdminCopilotProposal {
  summary: string;
  exchangeUpdates?: {
    sellRateAoa?: number;
    buyRateAoa?: number;
    conversionFeePct?: number;
    feeSepaPct?: number;
    feeVisaPct?: number;
    feeMastercardPct?: number;
  };
  ratesUpdates?: {
    spreadPercent?: number;
  };
  earnUpdates?: {
    usdtFlexibleApy?: number;
    usdtLocked30dApy?: number;
    usdcFlexibleApy?: number;
    usdcLocked30dApy?: number;
    loanInterestAprPct?: number;
  };
  feesUpdates?: {
    withdrawFeeTrc20?: number;
    withdrawFeeBep20?: number;
    withdrawFeeErc20?: number;
    withdrawFeeSolana?: number;
    withdrawFeeFiatPercent?: number;
  };
}

interface CopilotMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  time: string;
  proposal?: AdminCopilotProposal | null;
  proposalStatus?: 'pending' | 'applied' | 'discarded';
}

interface AdminCopilotPanelProps {
  isSuperAdmin: boolean;
  userEmail: string;
  metrics: {
    totalUsers: number;
    pendingKyc: number;
    pendingDeposits: number;
    pendingWithdrawals: number;
    disputedP2P: number;
    openTickets: number;
    pendingLifestyle: number;
  };
  exchangeConfig: ExchangeConfig;
  platformRates: PlatformRatesConfig;
  platformEarn: PlatformEarnConfig;
  platformFees: PlatformFeesConfig;
  onApplied?: (applied: {
    exchange?: Partial<ExchangeConfig>;
    spreadPercent?: number;
    earn?: PlatformEarnConfig;
    fees?: PlatformFeesConfig;
  }) => Promise<void> | void;
}

const QUICK_PROMPTS = [
  'Resumo de pendências de hoje',
  'Mudar AOA/USDT para 1220',
  'Alterar spread do cartão para 2.5%',
  'Alterar APY do Simple Earn para 8%',
];

function nowTime(): string {
  return new Date().toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
}

function toFiniteNumber(value: unknown, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function buildExchangeConfigPayload(
  current: ExchangeConfig,
  updates: Partial<ExchangeConfig>,
  updatedBy: string,
  reason: string,
): Record<string, unknown> {
  const base = { ...DEFAULT_EXCHANGE_CONFIG, ...current, ...updates };
  const minDepositAoa = toFiniteNumber(base.minDepositAoa, DEFAULT_EXCHANGE_CONFIG.minDepositAoa, 0);
  const maxDepositAoa = Math.max(
    minDepositAoa,
    toFiniteNumber(base.maxDepositAoa, DEFAULT_EXCHANGE_CONFIG.maxDepositAoa, 0),
  );
  const minConversionAoa = toFiniteNumber(
    base.minConversionAoa,
    DEFAULT_EXCHANGE_CONFIG.minConversionAoa,
    0,
  );
  const maxConversionAoa = Math.max(
    minConversionAoa,
    toFiniteNumber(base.maxConversionAoa, DEFAULT_EXCHANGE_CONFIG.maxConversionAoa, 0),
  );

  const payload: Record<string, unknown> = {
    buyRateAoa: toFiniteNumber(base.buyRateAoa, DEFAULT_EXCHANGE_CONFIG.buyRateAoa, 0.01, 1000000),
    sellRateAoa: toFiniteNumber(base.sellRateAoa, DEFAULT_EXCHANGE_CONFIG.sellRateAoa, 0.01, 1000000),
    marginType: base.marginType === 'percent' ? 'percent' : 'fixed',
    fixedMarginAoa: toFiniteNumber(base.fixedMarginAoa, DEFAULT_EXCHANGE_CONFIG.fixedMarginAoa, 0, 500000),
    percentMargin: toFiniteNumber(base.percentMargin, DEFAULT_EXCHANGE_CONFIG.percentMargin, 0, 100),
    conversionFeePct: toFiniteNumber(base.conversionFeePct, DEFAULT_EXCHANGE_CONFIG.conversionFeePct, 0, 50),
    operationalCostAoa: toFiniteNumber(
      base.operationalCostAoa,
      DEFAULT_EXCHANGE_CONFIG.operationalCostAoa,
      0,
      1000000,
    ),
    feeVisaPct: toFiniteNumber(base.feeVisaPct, DEFAULT_EXCHANGE_CONFIG.feeVisaPct, 0, 30),
    feeMastercardPct: toFiniteNumber(base.feeMastercardPct, DEFAULT_EXCHANGE_CONFIG.feeMastercardPct, 0, 30),
    feeBankTransferPct: toFiniteNumber(
      base.feeBankTransferPct,
      DEFAULT_EXCHANGE_CONFIG.feeBankTransferPct,
      0,
      30,
    ),
    minDepositAoa,
    maxDepositAoa,
    minConversionAoa,
    maxConversionAoa,
    quoteLockSeconds: toFiniteNumber(
      base.quoteLockSeconds,
      DEFAULT_EXCHANGE_CONFIG.quoteLockSeconds,
      10,
      600,
    ),
    isActive: typeof base.isActive === 'boolean' ? base.isActive : true,
    updatedBy: updatedBy.trim().slice(0, 128) || BOOTSTRAPPED_ADMIN_EMAIL,
    lastReason: reason.trim().slice(0, 300) || 'Atualização via Copiloto IA Admin',
    updatedAt: serverTimestamp(),
  };

  const optionalNumericKeys: (keyof ExchangeConfig)[] = [
    'feePurchasePct',
    'feeSepaPct',
    'feeApplePayPct',
    'usdcPriceUsd',
    'btcPriceUsd',
    'ethPriceUsd',
    'solPriceUsd',
    'bnbPriceUsd',
    'trxPriceUsd',
    'xrpPriceUsd',
    'eurPerUsd',
    'gbpPerUsd',
    'minPurchaseEur',
    'maxPurchaseEur',
    'minPurchaseUsd',
    'maxPurchaseUsd',
    'minWithdrawUsdt',
    'maxWithdrawUsdt',
    'minWithdrawUsdc',
    'maxWithdrawUsdc',
    'minWithdrawEur',
    'maxWithdrawEur',
    'scheduledRate',
  ];

  optionalNumericKeys.forEach((key) => {
    const val = base[key];
    if (val !== undefined && val !== null && Number.isFinite(Number(val)) && Number(val) >= 0) {
      payload[key] = Number(val);
    }
  });

  if (typeof base.scheduledAt === 'string' && base.scheduledAt.trim().length > 0) {
    payload.scheduledAt = base.scheduledAt.trim().slice(0, 64);
  }

  return payload;
}

function formatFirebaseError(err: unknown): string {
  const maybeErr = err as { code?: unknown; message?: unknown } | null;
  const code = typeof maybeErr?.code === 'string' && maybeErr.code.trim() ? maybeErr.code.trim() : '';
  const rawMessage = err instanceof Error ? err.message : String(err ?? 'Erro desconhecido');

  if (code) {
    return `Erro Firestore (${code}): ${rawMessage}`;
  }

  try {
    const parsed = JSON.parse(rawMessage) as {
      error?: string;
      code?: string;
      path?: string;
    };
    if (parsed && (parsed.error || parsed.code)) {
      const pCode = parsed.code ? ` (${parsed.code})` : '';
      const pPath = parsed.path ? ` em ${parsed.path}` : '';
      return `Erro Firestore${pCode}${pPath}: ${parsed.error || rawMessage}`;
    }
  } catch {
    // not JSON
  }

  return `Erro Firestore: ${rawMessage}`;
}

export const AdminCopilotPanel: React.FC<AdminCopilotPanelProps> = ({
  isSuperAdmin,
  userEmail,
  metrics,
  exchangeConfig,
  platformRates,
  platformEarn,
  platformFees,
  onApplied,
}) => {
  const [messages, setMessages] = useState<CopilotMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Olá, Super Admin. Estou conectado às métricas em tempo real e às configurações (rates, earn e fees). Pode pedir um resumo operacional ou solicitar alterações de taxas para confirmar com 1 clique.',
      time: nowTime(),
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [applyingId, setApplyingId] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const sendPrompt = async (promptText: string) => {
    const clean = promptText.trim();
    if (!clean || loading) return;

    setError(null);
    const userMsg: CopilotMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: clean,
      time: nowTime(),
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);

    try {
      const data = await askAdminCopilotAI({
        message: clean,
        history: nextHistory
          .filter((m) => m.id !== 'welcome')
          .slice(-6)
          .map((m) => ({ role: m.role, text: m.text })),
        context: {
          metrics,
          currentSettings: {
            exchange: {
              sellRateAoa: exchangeConfig.sellRateAoa,
              buyRateAoa: exchangeConfig.buyRateAoa,
              conversionFeePct: exchangeConfig.conversionFeePct,
              feeSepaPct: exchangeConfig.feeSepaPct ?? 0.5,
              feeVisaPct: exchangeConfig.feeVisaPct,
              feeMastercardPct: exchangeConfig.feeMastercardPct,
            },
            rates: {
              spreadPercent: platformRates.spreadPercent ?? 1.2,
            },
            earn: {
              usdtFlexibleApy: platformEarn.usdtFlexibleApy,
              usdtLocked30dApy: platformEarn.usdtLocked30dApy,
              usdcFlexibleApy: platformEarn.usdcFlexibleApy,
              usdcLocked30dApy: platformEarn.usdcLocked30dApy,
              loanInterestAprPct: platformEarn.loanInterestAprPct,
            },
            fees: {
              withdrawFeeTrc20: platformFees.withdrawFeeTrc20,
              withdrawFeeBep20: platformFees.withdrawFeeBep20,
              withdrawFeeErc20: platformFees.withdrawFeeErc20,
              withdrawFeeSolana: platformFees.withdrawFeeSolana,
              withdrawFeeFiatPercent: platformFees.withdrawFeeFiatPercent,
            },
          },
        },
      });

      if (!data.ok || !data.reply) {
        setError(data.error || 'Não foi possível obter resposta do Copiloto IA.');
        return;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: data.reply!,
          time: nowTime(),
          proposal: data.proposal || null,
          proposalStatus: data.proposal ? 'pending' : undefined,
        },
      ]);
    } catch {
      setError('Falha de rede ao contactar o serviço de IA.');
    } finally {
      setLoading(false);
    }
  };

  const buildDiffRows = (proposal: AdminCopilotProposal) => {
    const rows: { doc: string; label: string; from: string; to: string }[] = [];
    if (proposal.exchangeUpdates) {
      const ex = proposal.exchangeUpdates;
      if (ex.sellRateAoa !== undefined) {
        rows.push({
          doc: 'config/exchange',
          label: 'Taxa AOA/USDT (Venda / Ref.)',
          from: String(exchangeConfig.sellRateAoa),
          to: String(ex.sellRateAoa),
        });
      }
      if (ex.buyRateAoa !== undefined) {
        rows.push({
          doc: 'config/exchange',
          label: 'Taxa AOA/USDT (Compra)',
          from: String(exchangeConfig.buyRateAoa),
          to: String(ex.buyRateAoa),
        });
      }
      if (ex.conversionFeePct !== undefined) {
        rows.push({
          doc: 'config/exchange',
          label: 'Comissão Conversão',
          from: `${exchangeConfig.conversionFeePct}%`,
          to: `${ex.conversionFeePct}%`,
        });
      }
      if (ex.feeSepaPct !== undefined) {
        rows.push({
          doc: 'config/exchange',
          label: 'Taxa SEPA',
          from: `${exchangeConfig.feeSepaPct ?? 0.5}%`,
          to: `${ex.feeSepaPct}%`,
        });
      }
      if (ex.feeVisaPct !== undefined) {
        rows.push({
          doc: 'config/exchange',
          label: 'Taxa Visa',
          from: `${exchangeConfig.feeVisaPct}%`,
          to: `${ex.feeVisaPct}%`,
        });
      }
      if (ex.feeMastercardPct !== undefined) {
        rows.push({
          doc: 'config/exchange',
          label: 'Taxa Mastercard',
          from: `${exchangeConfig.feeMastercardPct}%`,
          to: `${ex.feeMastercardPct}%`,
        });
      }
    }
    if (proposal.ratesUpdates?.spreadPercent !== undefined) {
      rows.push({
        doc: 'platformSettings/rates',
        label: 'Spread Cartão Cripto',
        from: `${platformRates.spreadPercent ?? 1.2}%`,
        to: `${proposal.ratesUpdates.spreadPercent}%`,
      });
    }
    if (proposal.earnUpdates) {
      const er = proposal.earnUpdates;
      if (er.usdtFlexibleApy !== undefined) {
        rows.push({
          doc: 'platformSettings/earn',
          label: 'APY Simple Earn USDT Flexível',
          from: `${platformEarn.usdtFlexibleApy}%`,
          to: `${er.usdtFlexibleApy}%`,
        });
      }
      if (er.usdtLocked30dApy !== undefined) {
        rows.push({
          doc: 'platformSettings/earn',
          label: 'APY Simple Earn USDT 30d',
          from: `${platformEarn.usdtLocked30dApy}%`,
          to: `${er.usdtLocked30dApy}%`,
        });
      }
      if (er.usdcFlexibleApy !== undefined) {
        rows.push({
          doc: 'platformSettings/earn',
          label: 'APY Simple Earn USDC Flexível',
          from: `${platformEarn.usdcFlexibleApy}%`,
          to: `${er.usdcFlexibleApy}%`,
        });
      }
      if (er.usdcLocked30dApy !== undefined) {
        rows.push({
          doc: 'platformSettings/earn',
          label: 'APY Simple Earn USDC 30d',
          from: `${platformEarn.usdcLocked30dApy}%`,
          to: `${er.usdcLocked30dApy}%`,
        });
      }
      if (er.loanInterestAprPct !== undefined) {
        rows.push({
          doc: 'platformSettings/earn',
          label: 'Juro Crédito Cripto APR',
          from: `${platformEarn.loanInterestAprPct}%`,
          to: `${er.loanInterestAprPct}%`,
        });
      }
    }
    if (proposal.feesUpdates) {
      const fe = proposal.feesUpdates;
      if (fe.withdrawFeeTrc20 !== undefined) {
        rows.push({
          doc: 'platformSettings/fees',
          label: 'Taxa Saque TRC20',
          from: `${platformFees.withdrawFeeTrc20} USDT`,
          to: `${fe.withdrawFeeTrc20} USDT`,
        });
      }
      if (fe.withdrawFeeBep20 !== undefined) {
        rows.push({
          doc: 'platformSettings/fees',
          label: 'Taxa Saque BEP20',
          from: `${platformFees.withdrawFeeBep20} USDT`,
          to: `${fe.withdrawFeeBep20} USDT`,
        });
      }
      if (fe.withdrawFeeErc20 !== undefined) {
        rows.push({
          doc: 'platformSettings/fees',
          label: 'Taxa Saque ERC20',
          from: `${platformFees.withdrawFeeErc20} USDT`,
          to: `${fe.withdrawFeeErc20} USDT`,
        });
      }
      if (fe.withdrawFeeSolana !== undefined) {
        rows.push({
          doc: 'platformSettings/fees',
          label: 'Taxa Saque Solana',
          from: `${platformFees.withdrawFeeSolana} USDT`,
          to: `${fe.withdrawFeeSolana} USDT`,
        });
      }
      if (fe.withdrawFeeFiatPercent !== undefined) {
        rows.push({
          doc: 'platformSettings/fees',
          label: 'Taxa Saque Fiat SEPA',
          from: `${platformFees.withdrawFeeFiatPercent}%`,
          to: `${fe.withdrawFeeFiatPercent}%`,
        });
      }
    }
    return rows;
  };

  const handleConfirmProposal = async (msgId: string, proposal: AdminCopilotProposal) => {
    const activeUser = auth.currentUser;
    const activeEmail = (activeUser?.email || userEmail || '').trim().toLowerCase();

    if (!activeUser || !isSuperAdmin || activeEmail !== BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) {
      setError(
        `Acesso negado (permission-denied): apenas o super_admin (${BOOTSTRAPPED_ADMIN_EMAIL}) pode gravar em config/exchange e platformSettings/rates.`,
      );
      return;
    }

    setApplyingId(msgId);
    setError(null);
    const reason = `Copiloto IA Admin: ${proposal.summary}`.slice(0, 300);
    const applied: {
      exchange?: Partial<ExchangeConfig>;
      spreadPercent?: number;
      earn?: PlatformEarnConfig;
      fees?: PlatformFeesConfig;
    } = {};

    try {
      if (proposal.exchangeUpdates && Object.keys(proposal.exchangeUpdates).length > 0) {
        const exchangePayload = buildExchangeConfigPayload(
          exchangeConfig,
          proposal.exchangeUpdates,
          activeEmail,
          reason,
        );
        await setDoc(doc(db, 'config', 'exchange'), exchangePayload, { merge: true });
        applied.exchange = proposal.exchangeUpdates;
      }

      if (proposal.ratesUpdates?.spreadPercent !== undefined) {
        const safeSpread = toFiniteNumber(proposal.ratesUpdates.spreadPercent, 1.2, 0, 20);
        await setDoc(
          doc(db, 'platformSettings', 'rates'),
          {
            spreadPercent: safeSpread,
            active: true,
            updatedBy: activeEmail.slice(0, 128),
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );
        applied.spreadPercent = safeSpread;
      }

      if (proposal.earnUpdates && Object.keys(proposal.earnUpdates).length > 0) {
        const nextEarn: PlatformEarnConfig = {
          ...platformEarn,
          ...proposal.earnUpdates,
        };
        await setDoc(
          doc(db, 'platformSettings', 'earn'),
          {
            usdtFlexibleApy: toFiniteNumber(nextEarn.usdtFlexibleApy, platformEarn.usdtFlexibleApy, 0, 100),
            usdtLocked30dApy: toFiniteNumber(nextEarn.usdtLocked30dApy, platformEarn.usdtLocked30dApy, 0, 100),
            usdcFlexibleApy: toFiniteNumber(nextEarn.usdcFlexibleApy, platformEarn.usdcFlexibleApy, 0, 100),
            usdcLocked30dApy: toFiniteNumber(nextEarn.usdcLocked30dApy, platformEarn.usdcLocked30dApy, 0, 100),
            minSubscribeAmount: toFiniteNumber(nextEarn.minSubscribeAmount, platformEarn.minSubscribeAmount, 0),
            loanMinLtvPct: toFiniteNumber(nextEarn.loanMinLtvPct, platformEarn.loanMinLtvPct, 0, 95),
            loanMaxLtvPct: toFiniteNumber(nextEarn.loanMaxLtvPct, platformEarn.loanMaxLtvPct, 0, 95),
            loanInterestAprPct: toFiniteNumber(nextEarn.loanInterestAprPct, platformEarn.loanInterestAprPct, 0, 100),
            id: 'earn',
            updatedBy: activeEmail.slice(0, 160),
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );
        applied.earn = nextEarn;
      }

      if (proposal.feesUpdates && Object.keys(proposal.feesUpdates).length > 0) {
        const nextFees: PlatformFeesConfig = {
          ...platformFees,
          ...proposal.feesUpdates,
        };
        await setDoc(
          doc(db, 'platformSettings', 'fees'),
          {
            id: 'fees',
            withdrawFeeTrc20: toFiniteNumber(nextFees.withdrawFeeTrc20, platformFees.withdrawFeeTrc20, 0),
            withdrawFeeBep20: toFiniteNumber(nextFees.withdrawFeeBep20, platformFees.withdrawFeeBep20, 0),
            withdrawFeeErc20: toFiniteNumber(nextFees.withdrawFeeErc20, platformFees.withdrawFeeErc20, 0),
            withdrawFeeSolana: toFiniteNumber(nextFees.withdrawFeeSolana, platformFees.withdrawFeeSolana, 0),
            withdrawFeeFiatPercent: toFiniteNumber(
              nextFees.withdrawFeeFiatPercent,
              platformFees.withdrawFeeFiatPercent,
              0,
              25,
            ),
            updatedBy: activeEmail.slice(0, 160),
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );
        applied.fees = nextFees;
      }

      setMessages((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, proposalStatus: 'applied' } : m)),
      );

      if (onApplied) {
        await onApplied(applied);
      }
    } catch (err: unknown) {
      setError(formatFirebaseError(err));
    } finally {
      setApplyingId(null);
    }
  };

  const handleDiscardProposal = (msgId: string) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === msgId ? { ...m, proposalStatus: 'discarded' } : m)),
    );
  };

  return (
    <div className="grid lg:grid-cols-12 gap-6">
      {/* Context Snapshot Sidebar */}
      <div className="lg:col-span-4 space-y-4">
        <section className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-display text-sm font-bold text-[#0A192F] dark:text-white">
                Contexto em Tempo Real
              </h2>
              <p className="text-[11px] text-slate-500">Exclusivo Super Admin</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800">
              <p className="text-[10px] text-slate-500">Utilizadores</p>
              <p className="font-mono font-bold text-base text-[#0A192F] dark:text-white tabular-nums">
                {metrics.totalUsers}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800">
              <p className="text-[10px] text-slate-500">KYCs Pendentes</p>
              <p className="font-mono font-bold text-base text-amber-600 dark:text-amber-400 tabular-nums">
                {metrics.pendingKyc}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800">
              <p className="text-[10px] text-slate-500">Depósitos Pend.</p>
              <p className="font-mono font-bold text-base text-[#0A192F] dark:text-white tabular-nums">
                {metrics.pendingDeposits}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800">
              <p className="text-[10px] text-slate-500">Saques Pend.</p>
              <p className="font-mono font-bold text-base text-[#0A192F] dark:text-white tabular-nums">
                {metrics.pendingWithdrawals}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800">
              <p className="text-[10px] text-slate-500">Disputas P2P</p>
              <p className="font-mono font-bold text-base text-red-600 dark:text-red-400 tabular-nums">
                {metrics.disputedP2P}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800">
              <p className="text-[10px] text-slate-500">Tickets Abertos</p>
              <p className="font-mono font-bold text-base text-emerald-600 dark:text-emerald-400 tabular-nums">
                {metrics.openTickets}
              </p>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1.5 text-[11px]">
            <div className="flex justify-between">
              <span className="text-slate-500">AOA/USDT (Venda)</span>
              <span className="font-mono font-semibold text-[#0A192F] dark:text-white">
                {exchangeConfig.sellRateAoa}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Spread Cartão (rates)</span>
              <span className="font-mono font-semibold text-[#0A192F] dark:text-white">
                {platformRates.spreadPercent ?? 1.2}%
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Earn USDT Flex / 30d</span>
              <span className="font-mono font-semibold text-[#0A192F] dark:text-white">
                {platformEarn.usdtFlexibleApy}% / {platformEarn.usdtLocked30dApy}%
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Saque TRC20 / BEP20</span>
              <span className="font-mono font-semibold text-[#0A192F] dark:text-white">
                {platformFees.withdrawFeeTrc20} / {platformFees.withdrawFeeBep20} USDT
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Saque Fiat SEPA</span>
              <span className="font-mono font-semibold text-[#0A192F] dark:text-white">
                {platformFees.withdrawFeeFiatPercent}%
              </span>
            </div>
          </div>
        </section>

        <section className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
          <p className="text-[11px] font-semibold text-slate-500">Comandos rápidos</p>
          <div className="flex flex-col gap-2">
            {QUICK_PROMPTS.map((qp) => (
              <button
                key={qp}
                type="button"
                disabled={loading}
                onClick={() => void sendPrompt(qp)}
                className="w-full text-left px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07111F] text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-emerald-500 hover:text-emerald-600 dark:hover:text-emerald-400 transition disabled:opacity-50"
              >
                {qp}
              </button>
            ))}
          </div>
        </section>
      </div>

      {/* Chat & Confirmation Card Area */}
      <div className="lg:col-span-8">
        <section className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 flex flex-col h-[620px] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07111F]/60 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-[#0A192F] dark:bg-emerald-600 text-emerald-400 dark:text-white flex items-center justify-center shrink-0">
                <Bot className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="font-display text-sm font-bold text-[#0A192F] dark:text-white truncate">
                  Copiloto IA Admin
                </h2>
                <p className="text-[11px] text-slate-500 truncate">
                  Consultas operacionais e alterações seguras em 1 clique
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
              <ShieldCheck className="w-3.5 h-3.5" />
              Super Admin
            </span>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-slate-50/40 dark:bg-[#07111F]/30">
            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              const diffRows = msg.proposal ? buildDiffRows(msg.proposal) : [];
              return (
                <div
                  key={msg.id}
                  className={`flex gap-2.5 max-w-[92%] ${isUser ? 'ml-auto flex-row-reverse' : 'mr-auto'}`}
                >
                  <div
                    className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                      isUser
                        ? 'bg-emerald-600 text-white'
                        : 'bg-[#0A192F] text-emerald-400 border border-emerald-500/30'
                    }`}
                  >
                    {isUser ? <User className="w-3.5 h-3.5" /> : <Sparkles className="w-3.5 h-3.5" />}
                  </div>

                  <div className="space-y-2 min-w-0">
                    <div
                      className={`px-4 py-3 rounded-2xl text-xs leading-relaxed whitespace-pre-wrap ${
                        isUser
                          ? 'bg-emerald-600 text-white rounded-tr-none'
                          : 'bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 rounded-tl-none shadow-xs'
                      }`}
                    >
                      {msg.text}
                    </div>

                    {/* Structured Confirmation Card */}
                    {msg.proposal && diffRows.length > 0 && (
                      <div className="rounded-xl border border-emerald-500/40 bg-white dark:bg-[#0A192F] p-4 shadow-sm space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-xs font-bold text-[#0A192F] dark:text-white flex items-center gap-1.5">
                              <Sparkles className="w-3.5 h-3.5 text-emerald-500" />
                              Cartão de Confirmação
                            </p>
                            <p className="text-[11px] text-slate-500 mt-0.5">{msg.proposal.summary}</p>
                          </div>
                          {msg.proposalStatus === 'applied' && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Gravado
                            </span>
                          )}
                          {msg.proposalStatus === 'discarded' && (
                            <span className="text-[10px] font-semibold text-slate-400 shrink-0">
                              Descartado
                            </span>
                          )}
                        </div>

                        <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden">
                          {diffRows.map((row) => (
                            <div
                              key={`${row.doc}-${row.label}`}
                              className="px-3 py-2 bg-slate-50/70 dark:bg-[#07111F] flex flex-wrap items-center justify-between gap-2 text-[11px]"
                            >
                              <div className="min-w-0">
                                <p className="font-semibold text-[#0A192F] dark:text-white">
                                  {row.label}
                                </p>
                                <p className="font-mono text-[10px] text-slate-400">{row.doc}</p>
                              </div>
                              <div className="flex items-center gap-2 font-mono font-bold shrink-0">
                                <span className="text-slate-400 line-through">{row.from}</span>
                                <ArrowRight className="w-3 h-3 text-emerald-500" />
                                <span className="text-emerald-600 dark:text-emerald-400">{row.to}</span>
                              </div>
                            </div>
                          ))}
                        </div>

                        {msg.proposalStatus === 'pending' && (
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <button
                              type="button"
                              disabled={applyingId === msg.id}
                              onClick={() => void handleConfirmProposal(msg.id, msg.proposal!)}
                              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition disabled:opacity-50"
                            >
                              {applyingId === msg.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              )}
                              <span>Confirmar e Gravar no Firestore</span>
                            </button>
                            <button
                              type="button"
                              disabled={applyingId === msg.id}
                              onClick={() => handleDiscardProposal(msg.id)}
                              className="inline-flex items-center justify-center gap-1 px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>Descartar</span>
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    <p className={`text-[9px] text-slate-400 px-1 ${isUser ? 'text-right' : 'text-left'}`}>
                      {msg.time}
                    </p>
                  </div>
                </div>
              );
            })}

            {loading && (
              <div className="flex items-center gap-2 text-xs text-slate-500 px-2">
                <Loader2 className="w-4 h-4 animate-spin text-emerald-500" />
                <span>A analisar métricas e preparar resposta...</span>
              </div>
            )}

            {error && (
              <div className="p-3 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <div ref={endRef} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendPrompt(input);
            }}
            className="p-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A192F] shrink-0"
          >
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder='Ex.: "Resumo de pendências" ou "Mudar AOA/USDT para 1220"...'
                className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] text-xs focus:outline-none focus:ring-1 focus:ring-emerald-500"
              />
              <button
                type="submit"
                disabled={loading || !input.trim()}
                className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition disabled:opacity-50 inline-flex items-center gap-1.5 shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Enviar</span>
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
};
