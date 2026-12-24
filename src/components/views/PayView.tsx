import React, { useEffect, useMemo, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  QrCode,
  Search,
  Send,
  ShieldCheck,
  Upload,
  UserCheck,
  X,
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

export const PayView: React.FC<{ onBack?: () => void }> = ({ onBack }) => {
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

  const [qrScanOpen, setQrScanOpen] = useState(false);
  const [qrScanError, setQrScanError] = useState<string | null>(null);
  const [qrScanningCam, setQrScanningCam] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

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

  const runRecipientLookup = async (rawQuery: string) => {
    const query = rawQuery.trim();
    if (!query) return;
    setLookupError(null);
    setSendError(null);
    setLastReceipt(null);
    setRecipient(null);
    setSearching(true);
    try {
      const res = await lookupPayRecipient(query);
      if (!res.ok || !res.recipient) {
        setLookupError(res.error || 'Destinatário não encontrado.');
      } else {
        setRecipient(res.recipient);
      }
    } finally {
      setSearching(false);
    }
  };

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    await runRecipientLookup(lookupInput);
  };

  const extractPayIdentifierFromQr = (rawValue: string): string => {
    const trimmed = rawValue.trim();
    const matchDigits = trimmed.match(/\b(\d{8})\b/);
    if (matchDigits) return matchDigits[1];
    return trimmed;
  };

  const stopCameraStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setQrScanningCam(false);
  };

  const handleQrDecoded = (rawValue: string) => {
    const extracted = extractPayIdentifierFromQr(rawValue);
    if (!extracted) return;
    stopCameraStream();
    setQrScanOpen(false);
    setQrScanError(null);
    setLookupInput(extracted);
    pushToast({ type: 'success', title: 'QR Code lido com sucesso', description: `Identificador: ${extracted}` });
    void runRecipientLookup(extracted);
  };

  useEffect(() => {
    if (!qrScanOpen) {
      stopCameraStream();
      return;
    }
    let cancelled = false;
    let rafId = 0;

    const startScanner = async () => {
      setQrScanError(null);
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setQrScanError('A câmara não está disponível neste navegador. Carregue a imagem do QR Code ou introduza o Pay ID manualmente.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        setQrScanningCam(true);
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }

        const BarcodeDet = (window as unknown as {
          BarcodeDetector?: new (opts: { formats: string[] }) => {
            detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
          };
        }).BarcodeDetector;

        if (!BarcodeDet) {
          setQrScanError('Leitura automática de vídeo indisponível neste navegador. Pode carregar a imagem do QR Code ou colar o Pay ID.');
          return;
        }

        const detector = new BarcodeDet({ formats: ['qr_code'] });
        const tick = async () => {
          if (cancelled || !videoRef.current) return;
          if (videoRef.current.readyState >= 2) {
            try {
              const codes = await detector.detect(videoRef.current);
              const first = codes.find((c) => c.rawValue && c.rawValue.trim());
              if (first?.rawValue) {
                handleQrDecoded(first.rawValue);
                return;
              }
            } catch {
              // ignore transient frame error
            }
          }
          rafId = requestAnimationFrame(() => {
            void tick();
          });
        };
        rafId = requestAnimationFrame(() => {
          void tick();
        });
      } catch {
        setQrScanError('Permissão da câmara recusada ou indisponível. Carregue uma imagem do QR Code ou digite o Pay ID.');
      }
    };

    void startScanner();

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      stopCameraStream();
    };
  }, [qrScanOpen]);

  const handleQrFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setQrScanError(null);
    const BarcodeDet = (window as unknown as {
      BarcodeDetector?: new (opts: { formats: string[] }) => {
        detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
      };
    }).BarcodeDetector;
    if (!BarcodeDet) {
      setQrScanError('O seu navegador não suporta descodificação nativa de imagens QR. Digite o Pay ID de 8 dígitos.');
      return;
    }
    try {
      const bitmap = await createImageBitmap(file);
      const detector = new BarcodeDet({ formats: ['qr_code'] });
      const codes = await detector.detect(bitmap);
      const first = codes.find((c) => c.rawValue && c.rawValue.trim());
      if (first?.rawValue) {
        handleQrDecoded(first.rawValue);
      } else {
        setQrScanError('Não foi encontrado nenhum QR Code válido na imagem selecionada.');
      }
    } catch {
      setQrScanError('Não foi possível ler a imagem do QR Code.');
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
      <section className="rounded-2xl bg-[#121212] text-white p-6 lg:p-7 border border-[#242424] flex flex-wrap items-center justify-between gap-5 shadow-xl">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2.5 text-zinc-400 text-xs font-semibold">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="w-8 h-8 rounded-full bg-[#1C1C1C] hover:bg-[#262626] border border-[#2E2E2E] flex items-center justify-center text-zinc-200 transition shrink-0"
                aria-label="Voltar"
                title="Voltar"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <QrCode className="w-4 h-4" />
            <span>MONEY PAY Pay · Transferência Instantânea Interna</span>
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">
            Envia e recebe sem taxas na hora
          </h1>
          <p className="text-xs sm:text-sm text-zinc-400 max-w-2xl">
            Transfere USDT, USDC, EUR, USD ou AOA para qualquer utilizador MONEY PAY usando o Pay ID de 8 dígitos ou e-mail com liquidação atómica e taxa zero.
          </p>
        </div>

        <div className="flex items-center gap-3 p-3.5 rounded-xl bg-[#181818] border border-[#2A2A2A]">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-zinc-400">O teu Pay ID</p>
            <p className="font-mono text-lg font-bold tracking-widest text-white tabular-nums">
              {myPayId}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleCopy(myPayId, 'payId')}
            disabled={!profile?.payId}
            className="px-3.5 py-2 rounded-xl bg-white text-black text-xs font-bold hover:bg-zinc-200 transition inline-flex items-center gap-1.5 disabled:opacity-50 shadow-sm"
          >
            {copiedPayId ? <Check className="w-3.5 h-3.5 text-black" /> : <Copy className="w-3.5 h-3.5 text-black" />}
            <span>{copiedPayId ? 'Copiado' : 'Copiar'}</span>
          </button>
        </div>
      </section>

      {/* Mode Switch Tabs */}
      <div className="inline-flex items-center p-1 rounded-xl bg-[#141414] border border-[#262626]">
        <button
          type="button"
          onClick={() => setMode('send')}
          className={`px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition inline-flex items-center gap-2 ${
            mode === 'send'
              ? 'bg-[#222222] text-white shadow-xs'
              : 'text-zinc-400 hover:text-white'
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
              ? 'bg-[#222222] text-white shadow-xs'
              : 'text-zinc-400 hover:text-white'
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
            <section className="rounded-2xl bg-[#121212] border border-[#242424] p-6 sm:p-8 text-center space-y-6 shadow-xl">
              <div>
                <h2 className="font-display text-lg font-bold text-white">
                  Receber via MONEY PAY Pay
                </h2>
                <p className="text-xs text-zinc-400 mt-1">
                  Partilha o teu QR Code, Pay ID ou e-mail para receber transferências instantâneas sem taxas.
                </p>
              </div>

              <div className="mx-auto w-fit p-5 rounded-2xl bg-white border border-zinc-200 shadow-xs">
                {profile?.payId ? (
                  <QRCodeSVG
                    value={profile.payId}
                    size={196}
                    level="M"
                    bgColor="#FFFFFF"
                    fgColor="#000000"
                  />
                ) : (
                  <div className="w-48 h-48 flex items-center justify-center text-xs text-zinc-400">
                    A gerar Pay ID...
                  </div>
                )}
              </div>

              <div className="max-w-md mx-auto space-y-3 text-left">
                <div className="p-3.5 rounded-xl bg-[#161616] border border-[#262626] flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[11px] text-zinc-400">Pay ID (8 dígitos)</p>
                    <p className="font-mono text-base font-bold tracking-widest text-white tabular-nums">
                      {myPayId}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopy(myPayId, 'payId')}
                    disabled={!profile?.payId}
                    className="px-3.5 py-2 rounded-xl bg-[#222222] hover:bg-[#2A2A2A] border border-[#333333] text-white text-xs font-semibold transition inline-flex items-center gap-1.5"
                  >
                    {copiedPayId ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedPayId ? 'Copiado' : 'Copiar Pay ID'}</span>
                  </button>
                </div>

                <div className="p-3.5 rounded-xl bg-[#161616] border border-[#262626] flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] text-zinc-400">E-mail registado</p>
                    <p className="text-xs sm:text-sm font-medium text-white truncate">
                      {myEmail}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopy(myEmail, 'email')}
                    disabled={!myEmail}
                    className="px-3.5 py-2 rounded-xl bg-[#222222] hover:bg-[#2A2A2A] border border-[#333333] text-white text-xs font-semibold transition inline-flex items-center gap-1.5 shrink-0"
                  >
                    {copiedEmail ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedEmail ? 'Copiado' : 'Copiar E-mail'}</span>
                  </button>
                </div>
              </div>

              <div className="inline-flex items-center gap-2 text-xs text-zinc-400 font-medium">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <span>Liquidação imediata · Custo zero para remetente e destinatário</span>
              </div>
            </section>
          ) : (
            /* SEND VIA MONEY PAY PAY */
            <section className="rounded-2xl bg-[#121212] border border-[#242424] p-6 space-y-5 shadow-xl">
              <div>
                <h2 className="font-display text-lg font-bold text-white">
                  Enviar via MONEY PAY Pay
                </h2>
                <p className="text-xs text-zinc-400 mt-1">
                  Pesquisa o destinatário pelo Pay ID de 8 dígitos ou e-mail antes de confirmar o envio.
                </p>
              </div>

              {lastReceipt && (
                <div className="p-4 rounded-xl bg-[#181818] border border-[#2A2A2A] flex items-start gap-3">
                  <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                  <div className="text-xs space-y-1">
                    <p className="font-bold text-white">
                      Transferência concluída com sucesso ({lastReceipt.reference})
                    </p>
                    <p className="text-zinc-300">
                      Enviaste <strong className="font-mono">{lastReceipt.amount} {lastReceipt.currency}</strong> para{' '}
                      <strong>{lastReceipt.recipientMaskedName}</strong> (Pay ID: {lastReceipt.recipientPayId}) com taxa 0%.
                    </p>
                  </div>
                </div>
              )}

              {/* Step 1: Lookup Recipient */}
              <form onSubmit={(e) => void handleLookup(e)} className="space-y-2.5">
                <label className="block text-xs font-medium text-zinc-300">
                  1. Pesquisar destinatário (E-mail ou Pay ID de 8 dígitos)
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      value={lookupInput}
                      onChange={(e) => setLookupInput(e.target.value)}
                      placeholder="Ex.: 48291034 ou cliente@email.com"
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-[#282828] bg-[#161616] text-white text-sm focus:outline-none focus:border-zinc-500"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setQrScanOpen(true)}
                    className="px-3.5 py-2.5 rounded-xl bg-[#1A1A1A] hover:bg-[#242424] border border-[#2C2C2C] text-white text-xs font-semibold transition inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                    title="Ler QR Code"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Ler QR</span>
                  </button>
                  <button
                    type="submit"
                    disabled={searching || !lookupInput.trim()}
                    className="px-4 py-2.5 rounded-xl bg-white hover:bg-zinc-200 text-black text-xs font-bold transition disabled:opacity-50 whitespace-nowrap shadow-sm"
                  >
                    {searching ? 'A pesquisar...' : 'Verificar Destinatário'}
                  </button>
                </div>

                {lookupError && (
                  <p className="text-xs text-rose-400 flex items-center gap-1.5 pt-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{lookupError}</span>
                  </p>
                )}
              </form>

              {/* Step 2: Masked Recipient Confirmation + Transfer Form */}
              {recipient && (
                <form onSubmit={handleSend} className="space-y-4 pt-3 border-t border-[#1E1E1E]">
                  <div className="p-3.5 rounded-xl bg-[#161616] border border-[#262626] flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-full bg-[#222222] text-white flex items-center justify-center shrink-0">
                        <UserCheck className="w-4 h-4" />
                      </div>
                      <div>
                        <p className="text-[11px] text-zinc-400 font-semibold">
                          Destinatário confirmado
                        </p>
                        <p className="text-sm font-bold text-white">
                          {recipient.maskedName}
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] text-zinc-400">Pay ID</p>
                      <p className="font-mono text-xs font-bold text-white tabular-nums">
                        {recipient.payId}
                      </p>
                    </div>
                  </div>

                  {/* Currency Picker */}
                  <div>
                    <label className="block text-xs font-medium text-zinc-300 mb-2">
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
                                ? 'bg-[#222222] border-zinc-500 text-white shadow-xs'
                                : 'bg-[#161616] border-[#262626] text-zinc-300 hover:border-zinc-500'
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
                            <p className="mt-1 font-mono text-[11px] text-zinc-400 tabular-nums truncate">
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
                      <label className="font-medium text-zinc-300">
                        3. Montante a enviar ({currency})
                      </label>
                      <span className="font-mono text-zinc-400 tabular-nums">
                        Disponível: <strong className="text-white">{availBalance.toFixed(2)} {currency}</strong>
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
                        className="flex-1 px-3.5 py-2.5 rounded-xl border border-[#282828] bg-[#161616] text-white font-mono text-base font-semibold tabular-nums focus:outline-none focus:border-zinc-500"
                      />
                      {[25, 50, 100].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => handlePercentPreset(pct)}
                          className="px-2.5 py-2.5 rounded-xl border border-[#282828] bg-[#181818] text-xs font-mono font-semibold text-zinc-300 hover:bg-[#222222] hover:text-white transition"
                        >
                          {pct === 100 ? 'MAX' : `${pct}%`}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-zinc-300 mb-1">
                      Nota / Referência (opcional)
                    </label>
                    <input
                      type="text"
                      maxLength={140}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="Ex.: Pagamento de serviço, partilha de conta..."
                      className="w-full px-3.5 py-2 rounded-xl border border-[#282828] bg-[#161616] text-white text-xs focus:outline-none focus:border-zinc-500"
                    />
                  </div>

                  {/* Summary */}
                  <div className="p-3.5 rounded-xl bg-[#161616] border border-[#242424] text-xs space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-zinc-400">Taxa MONEY PAY Pay</span>
                      <span className="font-mono font-semibold text-emerald-400">
                        0.00 {currency} (Grátis)
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-zinc-400">O destinatário recebe</span>
                      <span className="font-mono font-bold text-white tabular-nums">
                        {(Number(amount) || 0).toFixed(2)} {currency}
                      </span>
                    </div>
                  </div>

                  {sendError && (
                    <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-900/60 text-xs text-rose-300 flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                      <span>{sendError}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={sending || availBalance <= 0}
                    className="w-full py-3 rounded-xl bg-white hover:bg-zinc-200 text-black text-sm font-bold transition flex items-center justify-center gap-2 disabled:opacity-50 shadow-sm"
                  >
                    <Send className="w-4 h-4 text-black" />
                    <span>{sending ? 'A liquidar transferência...' : `Confirmar e Enviar ${currency}`}</span>
                  </button>
                </form>
              )}
            </section>
          )}
        </div>

        {/* Right Column: Instant Pay Ledger History */}
        <div className="lg:col-span-5">
          <section className="rounded-2xl bg-[#121212] border border-[#242424] p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-white">
                Movimentos MONEY PAY Pay
              </h2>
              <span className="text-[11px] font-mono text-zinc-400">Ledger Imutável</span>
            </div>

            {payLedgerHistory.length === 0 ? (
              <div className="py-10 text-center text-xs text-zinc-500 space-y-1">
                <p>Sem transferências MONEY PAY Pay registadas ainda.</p>
                <p className="text-[11px] text-zinc-500">
                  Envios e recebimentos instantâneos aparecem aqui automaticamente.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#1A1A1A] max-h-[520px] overflow-y-auto">
                {payLedgerHistory.map((entry) => {
                  const isCredit = entry.direction === 'CREDIT';
                  const isCrypto = entry.asset === 'USDT' || entry.asset === 'USDC';
                  const formatted = isCrypto
                    ? formatCrypto(entry.amount, entry.asset as 'USDT' | 'USDC')
                    : formatFiat(entry.amount, entry.asset);
                  return (
                    <div key={entry.id} className="py-3 flex items-start justify-between gap-3 hover:bg-[#161616]/60 rounded-xl px-2 transition">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div
                          className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                            isCredit
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : 'bg-[#1E1E1E] text-zinc-300'
                          }`}
                        >
                          {isCredit ? (
                            <ArrowDownLeft className="w-3.5 h-3.5" />
                          ) : (
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-white">
                            {isCredit ? 'Recebido (CREDIT)' : 'Enviado (DEBIT)'} · {entry.reference}
                          </p>
                          <p className="text-[11px] text-zinc-400 line-clamp-2">
                            {entry.description}
                          </p>
                          <p className="text-[10px] text-zinc-500 mt-0.5">
                            {formatDateTime(entry.createdAt)} · Canal {entry.channel || 'PAY'}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`font-mono text-xs font-bold tabular-nums shrink-0 ${
                          isCredit ? 'text-emerald-400' : 'text-white'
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

      {qrScanOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
          onClick={() => setQrScanOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-[#141414] border border-[#262626] p-5 space-y-4 text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#222222]">
              <div className="flex items-center gap-2">
                <QrCode className="w-5 h-5 text-white" />
                <h3 className="font-display text-sm font-bold">Ler QR Code MONEY PAY</h3>
              </div>
              <button
                type="button"
                onClick={() => setQrScanOpen(false)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-[#1E1E1E]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl overflow-hidden bg-black border border-[#262626] aspect-square max-h-72 mx-auto flex items-center justify-center relative">
              <video
                ref={videoRef}
                muted
                playsInline
                className={`w-full h-full object-cover ${qrScanningCam ? 'block' : 'hidden'}`}
              />
              {!qrScanningCam && (
                <div className="p-6 text-center text-xs text-zinc-400 space-y-2">
                  <Camera className="w-8 h-8 mx-auto text-zinc-500" />
                  <p>A iniciar câmara para leitura do QR Code...</p>
                </div>
              )}
            </div>

            {qrScanError && (
              <p className="text-xs text-amber-300 bg-amber-950/30 border border-amber-500/30 rounded-xl p-3">
                {qrScanError}
              </p>
            )}

            <div className="flex items-center justify-between gap-2 pt-1">
              <label className="flex-1 cursor-pointer px-3.5 py-2.5 rounded-xl bg-[#1C1C1C] hover:bg-[#262626] border border-[#2E2E2E] text-xs font-semibold text-white text-center inline-flex items-center justify-center gap-2">
                <Upload className="w-3.5 h-3.5" />
                <span>Carregar imagem QR</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => void handleQrFileUpload(e)}
                  className="hidden"
                />
              </label>
              <button
                type="button"
                onClick={() => setQrScanOpen(false)}
                className="px-4 py-2.5 rounded-xl border border-[#2E2E2E] text-xs font-semibold text-zinc-300 hover:text-white"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
