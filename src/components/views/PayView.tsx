import React, { useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  QrCode,
  Search,
  Send,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { getWalletBalance, useApp } from '../../contexts/AppContext';
import { PayDirectoryEntry } from '../../types';
import { CryptoLogo } from '../AssetLogos';
import { PinConfirmModal } from '../PinConfirmModal';
import { FrozenAccountBanner } from '../FrozenAccountBanner';
import { formatCrypto, formatDateTime, formatFiat, makeSafeId } from '../../lib/format';

type PayCurrency = 'USDT' | 'USDC' | 'EUR' | 'USD' | 'AOA';
type PayMode = 'send' | 'receive';

const PAY_CURRENCIES: { code: PayCurrency; label: string; isCrypto: boolean; flag?: string }[] = [
  { code: 'USDT', label: 'Tether (USDT)', isCrypto: true },
  { code: 'USDC', label: 'USD Coin (USDC)', isCrypto: true },
  { code: 'EUR', label: 'Euro (EUR)', isCrypto: false, flag: '🇪🇺' },
  { code: 'USD', label: 'Dólar Americano (USD)', isCrypto: false, flag: '🇺🇸' },
  { code: 'AOA', label: 'Kwanza Angolano (AOA)', isCrypto: false, flag: '🇦🇴' },
];

export const PayView: React.FC = () => {
  const {
    profile,
    user,
    userLedgerEntries,
    lookupPayRecipient,
    sendPayTransfer,
    pushToast,
  } = useApp();

  const [mode, setMode] = useState<PayMode>('send');

  // Receive copy states
  const [copiedPayId, setCopiedPayId] = useState(false);
  const [copiedEmail, setCopiedEmail] = useState(false);

  // Send states
  const [lookupInput, setLookupInput] = useState('');
  const [searching, setSearching] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [recipient, setRecipient] = useState<PayDirectoryEntry | null>(null);

  const [currency, setCurrency] = useState<PayCurrency>('USDT');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => makeSafeId('payidem'));
  const [sending, setSending] = useState(false);
  const [pinOpen, setPinOpen] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [lastReceipt, setLastReceipt] = useState<{
    reference: string;
    amount: number;
    currency: PayCurrency;
    recipientMaskedName: string;
    recipientPayId: string;
  } | null>(null);

  const myPayId = profile?.payId || '--------';
  const myEmail = profile?.email || user?.email || '';
  const availBalance = getWalletBalance(profile, currency);

  const payLedgerHistory = useMemo(() => {
    return userLedgerEntries
      .filter((e) => e.channel === 'PAY' || e.entryType === 'pay_transfer')
      .slice(0, 15);
  }, [userLedgerEntries]);

  const handleCopy = async (text: string, which: 'payId' | 'email') => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      if (which === 'payId') {
        setCopiedPayId(true);
        setTimeout(() => setCopiedPayId(false), 2000);
      } else {
        setCopiedEmail(true);
        setTimeout(() => setCopiedEmail(false), 2000);
      }
      pushToast({ type: 'success', title: which === 'payId' ? 'Pay ID copiado.' : 'E-mail copiado.' });
    } catch {
      pushToast({ type: 'error', title: 'Não foi possível copiar automaticamente.' });
    }
  };

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLookupError(null);
    setSendError(null);
    setLastReceipt(null);
    setRecipient(null);
    setSearching(true);
    try {
      const res = await lookupPayRecipient(lookupInput);
      if (!res.ok || !res.recipient) {
        setLookupError(res.error || 'Destinatário não encontrado.');
      } else {
        setRecipient(res.recipient);
      }
    } finally {
      setSearching(false);
    }
  };

  const handlePercentPreset = (pct: number) => {
    if (availBalance <= 0) return;
    const val = (availBalance * pct) / 100;
    setAmount(val.toFixed(2));
    setSendError(null);
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (profile?.accountFrozen) {
      setSendError('A sua conta está congelada por segurança. Contacte o Suporte IA ou Humano.');
      return;
    }
    if (!recipient) return;
    setSendError(null);
    const num = Number(amount);
    if (!Number.isFinite(num) || num <= 0) {
      setSendError('Introduz um montante válido superior a zero.');
      return;
    }
    if (num > availBalance) {
      setSendError(`Saldo disponível insuficiente em ${currency} (${availBalance.toFixed(2)} ${currency}).`);
      return;
    }
    setPinOpen(true);
  };

  const executePayTransfer = async () => {
    if (!recipient) return;
    const num = Number(amount);
    setPinOpen(false);
    setSending(true);
    try {
      const res = await sendPayTransfer({
        recipientUid: recipient.uid,
        recipientPayId: recipient.payId,
        recipientMaskedName: recipient.maskedName,
        currency,
        amount: num,
        note,
        idempotencyKey,
      });
      if (!res.ok) {
        setSendError(res.error || 'Não foi possível concluir o envio.');
      } else {
        setLastReceipt({
          reference: res.reference || 'PAY',
          amount: num,
          currency,
          recipientMaskedName: recipient.maskedName,
          recipientPayId: recipient.payId,
        });
        setAmount('');
        setNote('');
        setRecipient(null);
        setLookupInput('');
        setIdempotencyKey(makeSafeId('payidem'));
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6">
      {profile?.accountFrozen && <FrozenAccountBanner reason={profile.freezeReason} />}
      {/* Header Banner */}
      <section className="rounded-2xl bg-[#0A192F] text-white p-6 lg:p-7 border border-slate-800 flex flex-wrap items-center justify-between gap-5">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-emerald-400 text-xs font-semibold">
            <QrCode className="w-4 h-4" />
            <span>MONEY PAY Pay · Transferência Instantânea Interna</span>
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight">
            Envia e recebe sem taxas na hora
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 max-w-2xl">
            Transfere USDT, USDC, EUR, USD ou AOA para qualquer utilizador MONEY PAY usando o Pay ID de 8 dígitos ou e-mail com liquidação atómica e taxa zero.
          </p>
        </div>

        <div className="flex items-center gap-3 p-3.5 rounded-xl bg-white/5 border border-white/10">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-slate-400">O teu Pay ID</p>
            <p className="font-mono text-lg font-bold tracking-widest text-emerald-300 tabular-nums">
              {myPayId}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleCopy(myPayId, 'payId')}
            disabled={!profile?.payId}
            className="px-3 py-2 rounded-lg bg-emerald-500 text-[#050C17] text-xs font-semibold hover:bg-emerald-400 transition inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            {copiedPayId ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedPayId ? 'Copiado' : 'Copiar'}</span>
          </button>
        </div>
      </section>

      {/* Mode Switch Tabs */}
      <div className="inline-flex items-center p-1 rounded-xl bg-slate-200/70 dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setMode('send')}
          className={`px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition inline-flex items-center gap-2 ${
            mode === 'send'
              ? 'bg-white dark:bg-emerald-600 text-[#0A192F] dark:text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-[#0A192F] dark:hover:text-white'
          }`}
        >
          <Send className="w-4 h-4" />
          <span>Enviar via MONEY PAY Pay</span>
        </button>
        <button
          type="button"
          onClick={() => setMode('receive')}
          className={`px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition inline-flex items-center gap-2 ${
            mode === 'receive'
              ? 'bg-white dark:bg-emerald-600 text-[#0A192F] dark:text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-[#0A192F] dark:hover:text-white'
          }`}
        >
          <QrCode className="w-4 h-4" />
          <span>Receber via MONEY PAY Pay</span>
        </button>
      </div>

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Left/Main Action Area */}
        <div className="lg:col-span-7">
          {mode === 'receive' ? (
            /* RECEIVE VIA MONEY PAY PAY */
            <section className="rounded-2xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 sm:p-8 text-center space-y-6">
              <div>
                <h2 className="font-display text-lg font-bold text-[#0A192F] dark:text-white">
                  Receber via MONEY PAY Pay
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Partilha o teu QR Code, Pay ID ou e-mail para receber transferências instantâneas sem taxas.
                </p>
              </div>

              <div className="mx-auto w-fit p-5 rounded-2xl bg-white border border-slate-200 shadow-xs">
                {profile?.payId ? (
                  <QRCodeSVG
                    value={profile.payId}
                    size={196}
                    level="M"
                    bgColor="#FFFFFF"
                    fgColor="#0A192F"
                  />
                ) : (
                  <div className="w-48 h-48 flex items-center justify-center text-xs text-slate-400">
                    A gerar Pay ID...
                  </div>
                )}
              </div>

              <div className="max-w-md mx-auto space-y-3 text-left">
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[11px] text-slate-500">Pay ID (8 dígitos)</p>
                    <p className="font-mono text-base font-bold tracking-widest text-[#0A192F] dark:text-white tabular-nums">
                      {myPayId}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopy(myPayId, 'payId')}
                    disabled={!profile?.payId}
                    className="px-3.5 py-2 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white text-xs font-semibold hover:opacity-90 transition inline-flex items-center gap-1.5"
                  >
                    {copiedPayId ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedPayId ? 'Copiado' : 'Copiar Pay ID'}</span>
                  </button>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] text-slate-500">E-mail registado</p>
                    <p className="text-xs sm:text-sm font-medium text-[#0A192F] dark:text-white truncate">
                      {myEmail}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopy(myEmail, 'email')}
                    disabled={!myEmail}
                    className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition inline-flex items-center gap-1.5 shrink-0"
                  >
                    {copiedEmail ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedEmail ? 'Copiado' : 'Copiar E-mail'}</span>
                  </button>
                </div>
              </div>

              <div className="inline-flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                <ShieldCheck className="w-4 h-4" />
                <span>Liquidação imediata · Custo zero para remetente e destinatário</span>
              </div>
            </section>
          ) : (
            /* SEND VIA MONEY PAY PAY */
            <section className="rounded-2xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 space-y-5">
              <div>
                <h2 className="font-display text-lg font-bold text-[#0A192F] dark:text-white">
                  Enviar via MONEY PAY Pay
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Pesquisa o destinatário pelo Pay ID de 8 dígitos ou e-mail antes de confirmar o envio.
                </p>
              </div>

              {lastReceipt && (
                <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-start gap-3">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <div className="text-xs space-y-1">
                    <p className="font-bold text-[#0A192F] dark:text-white">
                      Transferência concluída com sucesso ({lastReceipt.reference})
                    </p>
                    <p className="text-slate-600 dark:text-slate-300">
                      Enviaste <strong className="font-mono">{lastReceipt.amount} {lastReceipt.currency}</strong> para{' '}
                      <strong>{lastReceipt.recipientMaskedName}</strong> (Pay ID: {lastReceipt.recipientPayId}) com taxa 0%.
                    </p>
                  </div>
                </div>
              )}

              {/* Step 1: Lookup Recipient */}
              <form onSubmit={(e) => void handleLookup(e)} className="space-y-2.5">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  1. Pesquisar destinatário (E-mail ou Pay ID de 8 dígitos)
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      value={lookupInput}
                      onChange={(e) => setLookupInput(e.target.value)}
                      placeholder="Ex.: 48291034 ou cliente@email.com"
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={searching || !lookupInput.trim()}
                    className="px-4 py-2.5 rounded-xl bg-[#0A192F] dark:bg-emerald-600 text-white text-xs font-semibold hover:opacity-90 transition disabled:opacity-50 whitespace-nowrap"
                  >
                    {searching ? 'A pesquisar...' : 'Verificar Destinatário'}
                  </button>
                </div>

                {lookupError && (
                  <p className="text-xs text-red-600 dark:text-red-400 flex items-center gap-1.5 pt-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{lookupError}</span>
                  </p>
                )}
              </form>

              {/* Step 2: Masked Recipient Confirmation + Transfer Form */}
              {recipient && (
                <form onSubmit={handleSend} className="space-y-4 pt-3 border-t border-slate-200 dark:border-slate-800">
                  <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
                        <UserCheck className="w-4 h-4" />
                      </div>
                      <div>
                        <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold">
                          Destinatário confirmado
                        </p>
                        <p className="text-sm font-bold text-[#0A192F] dark:text-white">
                          {recipient.maskedName}
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] text-slate-500">Pay ID</p>
                      <p className="font-mono text-xs font-bold text-[#0A192F] dark:text-white tabular-nums">
                        {recipient.payId}
                      </p>
                    </div>
                  </div>

                  {/* Currency Picker */}
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-2">
                      2. Escolher moeda (Taxa 0%)
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                      {PAY_CURRENCIES.map((c) => {
                        const bal = getWalletBalance(profile, c.code);
                        const active = currency === c.code;
                        return (
                          <button
                            key={c.code}
                            type="button"
                            onClick={() => {
                              setCurrency(c.code);
                              setSendError(null);
                            }}
                            className={`p-2.5 rounded-xl border text-left transition ${
                              active
                                ? 'bg-emerald-500/10 border-emerald-500 text-[#0A192F] dark:text-white'
                                : 'bg-slate-50 dark:bg-[#07111F] border-slate-200 dark:border-slate-800 hover:border-slate-300'
                            }`}
                          >
                            <div className="flex items-center gap-1.5">
                              {c.isCrypto ? (
                                <CryptoLogo code={c.code as 'USDT' | 'USDC'} size={18} />
                              ) : (
                                <span className="text-sm">{c.flag}</span>
                              )}
                              <span className="font-mono text-xs font-bold">{c.code}</span>
                            </div>
                            <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums truncate">
                              {bal.toFixed(2)}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Amount & Quick Presets */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <label className="font-medium text-slate-600 dark:text-slate-300">
                        3. Montante a enviar ({currency})
                      </label>
                      <span className="font-mono text-slate-500 tabular-nums">
                        Disponível: <strong>{availBalance.toFixed(2)} {currency}</strong>
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        value={amount}
                        onChange={(e) => {
                          setAmount(e.target.value);
                          setSendError(null);
                        }}
                        placeholder="0.00"
                        className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] font-mono text-base font-semibold tabular-nums"
                      />
                      {[25, 50, 100].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => handlePercentPreset(pct)}
                          className="px-2.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-mono font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                        >
                          {pct === 100 ? 'MAX' : `${pct}%`}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Nota / Referência (opcional)
                    </label>
                    <input
                      type="text"
                      maxLength={140}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="Ex.: Pagamento de serviço, partilha de conta..."
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-xs"
                    />
                  </div>

                  {/* Summary */}
                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 text-xs space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Taxa MONEY PAY Pay</span>
                      <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                        0.00 {currency} (Grátis)
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">O destinatário recebe</span>
                      <span className="font-mono font-bold text-[#0A192F] dark:text-white tabular-nums">
                        {(Number(amount) || 0).toFixed(2)} {currency}
                      </span>
                    </div>
                  </div>

                  {sendError && (
                    <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 text-red-500" />
                      <span>{sendError}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={sending || availBalance <= 0}
                    className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    <Send className="w-4 h-4" />
                    <span>{sending ? 'A liquidar transferência...' : `Confirmar e Enviar ${currency}`}</span>
                  </button>
                </form>
              )}
            </section>
          )}
        </div>

        {/* Right Column: Instant Pay Ledger History */}
        <div className="lg:col-span-5">
          <section className="rounded-2xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#0A192F] dark:text-white">
                Movimentos MONEY PAY Pay
              </h2>
              <span className="text-[11px] font-mono text-slate-500">Ledger Imutável</span>
            </div>

            {payLedgerHistory.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500 space-y-1">
                <p>Sem transferências MONEY PAY Pay registadas ainda.</p>
                <p className="text-[11px] text-slate-400">
                  Envios e recebimentos instantâneos aparecem aqui automaticamente.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[520px] overflow-y-auto">
                {payLedgerHistory.map((entry) => {
                  const isCredit = entry.direction === 'CREDIT';
                  const isCrypto = entry.asset === 'USDT' || entry.asset === 'USDC';
                  const formatted = isCrypto
                    ? formatCrypto(entry.amount, entry.asset as 'USDT' | 'USDC')
                    : formatFiat(entry.amount, entry.asset);
                  return (
                    <div key={entry.id} className="py-3 flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div
                          className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                            isCredit
                              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                              : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {isCredit ? (
                            <ArrowDownLeft className="w-3.5 h-3.5" />
                          ) : (
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[#0A192F] dark:text-white">
                            {isCredit ? 'Recebido (CREDIT)' : 'Enviado (DEBIT)'} · {entry.reference}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                            {entry.description}
                          </p>
                          <p className="text-[10px] text-slate-400 mt-0.5">
                            {formatDateTime(entry.createdAt)} · Canal {entry.channel || 'PAY'}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`font-mono text-xs font-bold tabular-nums shrink-0 ${
                          isCredit ? 'text-emerald-600 dark:text-emerald-400' : 'text-[#0A192F] dark:text-white'
                        }`}
                      >
                        {isCredit ? '+' : '-'}{formatted}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>

      <PinConfirmModal
        open={pinOpen}
        title="Confirmar Envio MONEY PAY Pay"
        description={`Autorize o envio instantâneo de ${(Number(amount) || 0).toFixed(2)} ${currency} para ${recipient?.maskedName || 'destinatário'}.`}
        onCancel={() => setPinOpen(false)}
        onConfirmed={executePayTransfer}
      />
    </div>
  );
};
