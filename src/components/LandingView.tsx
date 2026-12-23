import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  Building2,
  ChevronDown,
  CreditCard,
  Globe,
  ShieldCheck,
  Smartphone,
  Wallet,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { CryptoCode } from '../types';
import { ASSETS, FAQ_ITEMS, RECEIVE_CRYPTOS, WALLET_PROVIDERS } from '../lib/constants';
import { findCurrency } from '../lib/isoCurrencies';
import { formatCrypto, formatFiat, getCryptoPriceInFiat } from '../lib/format';
import { BrandLogo, PWAInstallButton } from './BrandMark';
import { InstallAppBanner } from './InstallAppBanner';
import { LEGAL_DOC_ROUTES, useLegalNav } from './LegalDocumentsView';
import { CryptoReceiveSelector, FiatCurrencySelector } from './CurrencySelector';
import { MoneyPayDigitalCard } from './AssetLogos';

interface LandingViewProps {
  onOpenAuth: (mode: 'login' | 'register') => void;
}

export const LandingView: React.FC<LandingViewProps> = ({ onOpenAuth }) => {
  const { exchangeConfig, networks, theme, toggleTheme, lang, setLang, t } = useApp();
  const { openLegalDoc } = useLegalNav();
  const [fiatCode, setFiatCode] = useState<string>('AOA');
  const [cryptoCode, setCryptoCode] = useState<CryptoCode>('USDT');
  const [amountInput, setAmountInput] = useState('100000');
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const fiatInfo = useMemo(() => findCurrency(fiatCode), [fiatCode]);
  const unitPrice = useMemo(
    () => getCryptoPriceInFiat(cryptoCode, fiatCode, exchangeConfig, 'buy'),
    [cryptoCode, fiatCode, exchangeConfig],
  );

  const calc = useMemo(() => {
    const fiat = Math.max(0, Number(amountInput.replace(/[^\d.]/g, '')) || 0);
    const gross = unitPrice > 0 ? fiat / unitPrice : 0;
    const fee = gross * (exchangeConfig.conversionFeePct / 100);
    const net = Math.max(0, gross - fee);
    return { fiat, gross, fee, net };
  }, [amountInput, unitPrice, exchangeConfig.conversionFeePct]);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#07111F] text-slate-900 dark:text-slate-100 transition-colors">
      {/* Top Bar */}
      <header className="sticky top-0 z-40 bg-white/95 dark:bg-[#07111F]/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800/80">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a href="#top" className="whitespace-nowrap shrink-0">
            <BrandLogo />
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a href="#como-funciona" className="hover:text-[#0A192F] dark:hover:text-white transition whitespace-nowrap shrink-0">
              {t('navHow')}
            </a>
            <a href="#pagamentos" className="hover:text-[#0A192F] dark:hover:text-white transition whitespace-nowrap shrink-0">
              {t('navMethods')}
            </a>
            <a href="#redes" className="hover:text-[#0A192F] dark:hover:text-white transition whitespace-nowrap shrink-0">
              {t('navNetworks')}
            </a>
            <a href="#faq" className="hover:text-[#0A192F] dark:hover:text-white transition whitespace-nowrap shrink-0">
              {t('navFaq')}
            </a>
          </nav>

          <button
            onClick={() => onOpenAuth('register')}
            className="px-4 py-2 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white text-xs font-semibold hover:bg-[#112645] dark:hover:bg-emerald-500 transition whitespace-nowrap shrink-0"
          >
            {t('ctaStart')}
          </button>
        </div>
      </header>

      <main id="top">
        {/* Hero Split Section */}
        <section className="max-w-7xl mx-auto px-6 pt-12 pb-16 lg:pt-16 lg:pb-24">
          <div className="grid lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400 tracking-wide mb-3">
                {t('tagline')}
              </p>
              <h1
                className="font-display font-bold tracking-tight text-[#0A192F] dark:text-white leading-[1.08]"
                style={{ fontSize: 'clamp(2.15rem, 4vw, 3.4rem)', textWrap: 'balance' }}
              >
                {t('heroTitle')}
              </h1>
              <p className="mt-5 text-base lg:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                {t('heroSubtitle')}
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <button
                  onClick={() => onOpenAuth('register')}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white text-sm font-semibold hover:bg-[#112645] dark:hover:bg-emerald-500 transition whitespace-nowrap"
                >
                  {t('ctaStart')}
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  onClick={() => onOpenAuth('login')}
                  className="px-6 py-3 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition whitespace-nowrap"
                >
                  {t('ctaSignIn')}
                </button>
                <PWAInstallButton label={t('installApp')} />
              </div>

              <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-500 dark:text-slate-400 font-mono">
                <span>1 {cryptoCode} ≈ {formatFiat(unitPrice, fiatCode)}</span>
                <span aria-hidden="true">·</span>
                <span>Taxa de compra {exchangeConfig.feePurchasePct ?? 3}%</span>
                <span aria-hidden="true">·</span>
                <span>EUR 8–15.000 · AOA 8.000–15M</span>
              </div>
            </div>

            {/* Interactive COMPRAR CRIPTOMOEDAS Preview Card */}
            <div className="lg:col-span-6 flex flex-col">
              <div className="relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-[#0A192F] flex-1 flex flex-col justify-between min-h-[440px]">
                <img
                  src={ASSETS.heroSkyline}
                  alt="Centro financeiro internacional ao entardecer"
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 w-full h-full object-cover opacity-40"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#050C17] via-[#07111F]/85 to-[#0A192F]/65" />

                <div className="relative p-6 lg:p-7 flex items-center justify-between gap-4 border-b border-white/10">
                  <div>
                    <p className="text-xs font-medium text-emerald-300">COMPRAR CRIPTOMOEDAS</p>
                    <h2 className="text-lg font-display font-semibold text-white mt-0.5">
                      Simulador global ISO 4217
                    </h2>
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] text-slate-300">Referência</p>
                    <p className="font-mono text-xs sm:text-sm font-semibold text-white tabular-nums">
                      1 {cryptoCode} = {formatFiat(unitPrice, fiatCode)}
                    </p>
                  </div>
                </div>

                <div className="relative p-6 lg:p-7 space-y-3">
                  {/* VOCÊ PAGA */}
                  <div className="rounded-xl bg-white/95 dark:bg-[#0A192F]/95 border border-white/20 p-4 text-slate-900 dark:text-white">
                    <div className="flex items-center justify-between text-[11px] text-slate-500 mb-2">
                      <span className="font-bold tracking-wider uppercase">{t('youPay')}</span>
                      <span className="truncate max-w-[180px]">{fiatInfo.regions}</span>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <input
                        type="number"
                        min={0}
                        value={amountInput}
                        onChange={(e) => setAmountInput(e.target.value)}
                        className="w-full bg-transparent text-2xl font-mono font-bold tabular-nums focus:outline-none min-w-0"
                      />
                      <FiatCurrencySelector value={fiatCode} onChange={setFiatCode} label="Moeda de pagamento" />
                    </div>
                  </div>

                  <div className="flex justify-center -my-2 relative z-10">
                    <div className="w-8 h-8 rounded-full bg-emerald-500 text-[#050C17] flex items-center justify-center shadow-md">
                      <ArrowDown className="w-4 h-4" />
                    </div>
                  </div>

                  {/* VOCÊ RECEBE (Exclusivamente USDT, USDC, ETH) */}
                  <div className="rounded-xl bg-white/95 dark:bg-[#0A192F]/95 border border-white/20 p-4 text-slate-900 dark:text-white">
                    <div className="flex items-center justify-between text-[11px] text-slate-500 mb-2">
                      <span className="font-bold tracking-wider uppercase">{t('youReceive')}</span>
                      <span>USDT · USDC · ETH</span>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-2xl font-mono font-bold tabular-nums text-emerald-600 dark:text-emerald-400 truncate">
                        {cryptoCode === 'ETH' ? calc.net.toFixed(6) : calc.net.toFixed(2)}
                      </p>
                      <CryptoReceiveSelector
                        value={cryptoCode}
                        onChange={setCryptoCode}
                        label="Criptomoeda a receber"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs text-slate-300 pt-2">
                    <span>Comissão ({exchangeConfig.conversionFeePct}%)</span>
                    <span className="font-mono tabular-nums">
                      − {formatCrypto(calc.fee, cryptoCode)}
                    </span>
                  </div>

                  <button
                    onClick={() => onOpenAuth('register')}
                    className="w-full py-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#050C17] text-sm font-semibold transition flex items-center justify-center gap-2"
                  >
                    Continuar para comprar {cryptoCode}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* 4-column institutional strip */}
          <div className="mt-12 pt-8 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 lg:grid-cols-4 gap-6">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Moedas em VOCÊ PAGA</p>
              <p className="mt-1 font-display text-lg font-semibold text-[#0A192F] dark:text-white">
                Catálogo ISO 4217
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Ativos em VOCÊ RECEBE</p>
              <p className="mt-1 font-display text-lg font-semibold text-[#0A192F] dark:text-white">
                {RECEIVE_CRYPTOS.map((c) => c.code).join(' · ')}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Redes preparadas</p>
              <p className="mt-1 font-display text-lg font-semibold text-[#0A192F] dark:text-white tabular-nums">
                {networks.filter((n) => n.enabled).length} redes blockchain
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Segurança e controlo</p>
              <p className="mt-1 font-display text-lg font-semibold text-[#0A192F] dark:text-white">
                KYC · PCI · 2FA
              </p>
            </div>
          </div>
        </section>

        {/* How it works + Digital Card Preview */}
        <section id="como-funciona" className="bg-white dark:bg-[#0A192F] border-y border-slate-200 dark:border-slate-800 py-20">
          <div className="max-w-7xl mx-auto px-6 space-y-16">
            <div>
              <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">Fluxo transparente</p>
              <h2 className="mt-2 font-display text-3xl font-bold text-[#0A192F] dark:text-white tracking-tight">
                Uma conta multi-moeda pronta para crescer internacionalmente
              </h2>

              <div className="mt-12 grid md:grid-cols-2 lg:grid-cols-4 gap-8">
                {[
                  {
                    step: '01. Escolhe a moeda',
                    desc: 'Seleciona qualquer divisa mundial ISO 4217 com pesquisa, favoritas e moedas recentes em VOCÊ PAGA.',
                    icon: Globe,
                  },
                  {
                    step: '02. Adiciona fundos',
                    desc: 'Paga por Visa, Mastercard, transferência bancária (incl. SEPA EUR) ou depósito cripto multi-rede por QR Code.',
                    icon: CreditCard,
                  },
                  {
                    step: '03. Carteira por moeda',
                    desc: 'Consulta uma moeda de cada vez via «Selecionar moeda» com saldos disponíveis, reservados e comprovativos separados.',
                    icon: Wallet,
                  },
                  {
                    step: '04. Cartão e levantamentos',
                    desc: 'Após aprovação KYC desbloqueia o cartão digital MONEY PAY e efetua levantamentos de 8 a 15.000 em USDT, USDC ou EUR.',
                    icon: ShieldCheck,
                  },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <div key={item.step} className="pt-6 border-t border-slate-200 dark:border-slate-700/80">
                      <Icon className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                      <h3 className="mt-4 font-display text-base font-semibold text-[#0A192F] dark:text-white">
                        {item.step}
                      </h3>
                      <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                        {item.desc}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="grid lg:grid-cols-12 gap-8 items-center pt-6 border-t border-slate-100 dark:border-slate-800">
              <div className="lg:col-span-6 space-y-4">
                <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  Cartão Digital MONEY PAY
                </p>
                <h3 className="font-display text-2xl sm:text-3xl font-bold text-[#0A192F] dark:text-white tracking-tight">
                  Apresentação premium após verificação KYC
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-lg">
                  Visualiza o estado do teu cartão digital, bloqueia ou desbloqueia em segundos e acompanha os movimentos. A emissão real de número, CVV e bandeira Visa depende sempre de um emissor (BIN sponsor) autorizado.
                </p>
              </div>
              <div className="lg:col-span-6 flex justify-center lg:justify-end">
                <MoneyPayDigitalCard
                  holderName="CLIENTE MONEY PAY"
                  status="not_issued"
                  isDemo
                  issuerAuthorized={false}
                />
              </div>
            </div>
          </div>
        </section>

        {/* Payment Methods */}
        <section id="pagamentos" className="max-w-7xl mx-auto px-6 py-20">
          <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">Métodos de pagamento</p>
          <h2 className="mt-2 font-display text-3xl font-bold text-[#0A192F] dark:text-white tracking-tight">
            Cartões, transferências bancárias e preparação SEPA
          </h2>

          <div className="mt-10 grid md:grid-cols-2 gap-6">
            <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A192F]">
              <div className="aspect-[16/9] bg-[#0A192F] overflow-hidden">
                <img
                  src={ASSETS.visaCard}
                  alt="Cartão Visa em metal azul-escuro"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-6">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-lg font-semibold text-[#0A192F] dark:text-white">
                    Cartões Visa
                  </h3>
                  <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    Taxa {exchangeConfig.feeVisaPct}%
                  </span>
                </div>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Formulário seguro com formatação automática, validação Luhn e preparação para 3D Secure via gateway PCI-DSS tokenizado.
                </p>
              </div>
            </div>

            <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A192F]">
              <div className="aspect-[16/9] bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <img
                  src={ASSETS.mastercardCard}
                  alt="Cartão Mastercard minimalista"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-6">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-lg font-semibold text-[#0A192F] dark:text-white">
                    Cartões Mastercard
                  </h3>
                  <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    Taxa {exchangeConfig.feeMastercardPct}%
                  </span>
                </div>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Compatível com cartões nacionais e internacionais. Nunca guardamos o número completo, validade nem CVV na base de dados.
                </p>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A192F] p-6 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <Building2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                    <h3 className="font-display text-lg font-semibold text-[#0A192F] dark:text-white">
                      Transferência Bancária & SEPA
                    </h3>
                  </div>
                  <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    SEPA {exchangeConfig.feeSepaPct ?? 0.5}%
                  </span>
                </div>
                <p className="mt-3 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Três modalidades dedicadas: Nacional, Internacional e SEPA (EUR). Nenhum IBAN fictício é apresentado e o saldo só é creditado após confirmação real ou validação administrativa.
                </p>
              </div>
              <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
                Levantamentos SEPA em EUR de 8 EUR a 15.000 EUR por operação.
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A192F] p-6 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <Smartphone className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                    <h3 className="font-display text-lg font-semibold text-[#0A192F] dark:text-white">
                      Depósitos Cripto Multi-Rede
                    </h3>
                  </div>
                  <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                    On-Chain · QR Code
                  </span>
                </div>
                <p className="mt-3 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Suporta USDT, USDC, BTC, ETH, SOL, BNB, TRX e XRP através de TRC20, BEP20, SPL, ERC20, Polygon, Arbitrum, BTC e XRP Ledger. Endereços reais configurados pelo Painel Master.
                </p>
              </div>
              <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
                Taxa única de serviço de 3% nas compras (não aplicada às vendas).
              </p>
            </div>
          </div>
        </section>

        {/* Networks & Wallets Matrix */}
        <section id="redes" className="bg-white dark:bg-[#0A192F] border-y border-slate-200 dark:border-slate-800 py-20">
          <div className="max-w-7xl mx-auto px-6">
            <div className="grid lg:grid-cols-12 gap-12">
              <div className="lg:col-span-5">
                <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  Carteiras e redes blockchain
                </p>
                <h2 className="mt-2 font-display text-3xl font-bold text-[#0A192F] dark:text-white tracking-tight">
                  Envio segregado por ativo e rede
                </h2>
                <p className="mt-3 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Suporte dedicado para USDT, USDC, BTC, ETH, SOL, BNB, TRX e XRP através das redes TRC20, BEP20, SPL, ERC20, Polygon, Arbitrum, Bitcoin e XRP Ledger.
                </p>

                <div className="mt-8 space-y-4">
                  {WALLET_PROVIDERS.slice(0, 4).map((w) => (
                    <div
                      key={w.id}
                      className="pb-4 border-b border-slate-100 dark:border-slate-800 flex items-baseline justify-between gap-4"
                    >
                      <span className="font-display text-sm font-semibold text-[#0A192F] dark:text-white">
                        {w.label}
                      </span>
                      <span className="text-xs text-slate-500 dark:text-slate-400 text-right font-mono">
                        {w.networks.join(' · ')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-7 overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                      <th className="py-3 pr-4">Rede</th>
                      <th className="py-3 px-4">Ativos</th>
                      <th className="py-3 px-4">Tempo estimado</th>
                      <th className="py-3 pl-4 text-right">Taxa base</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
                    {networks.map((net) => (
                      <tr key={net.id} className="hover:bg-slate-50 dark:hover:bg-[#07111F]/60 transition">
                        <td className="py-3.5 pr-4 font-medium text-[#0A192F] dark:text-white">
                          {net.name} <span className="font-mono text-xs text-slate-400">({net.code})</span>
                        </td>
                        <td className="py-3.5 px-4 font-mono text-xs text-slate-600 dark:text-slate-300">
                          {(net.supportedAssets || ['USDT']).join(' · ')}
                        </td>
                        <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300">
                          {net.estimatedTime}
                        </td>
                        <td className="py-3.5 pl-4 text-right font-mono tabular-nums font-medium text-[#0A192F] dark:text-white">
                          {net.supportedAssets?.includes('USDT')
                            ? `${net.feeUsdt.toFixed(2)} USDT`
                            : `${(net.feeUsdc ?? 0.35).toFixed(2)} USDC`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="max-w-4xl mx-auto px-6 py-20">
          <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">Esclarecimentos</p>
          <h2 className="mt-2 font-display text-3xl font-bold text-[#0A192F] dark:text-white tracking-tight">
            Perguntas frequentes
          </h2>

          <div className="mt-8 divide-y divide-slate-200 dark:divide-slate-800 border-y border-slate-200 dark:border-slate-800">
            {FAQ_ITEMS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q}>
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="w-full py-5 flex items-center justify-between gap-4 text-left"
                  >
                    <span className="font-display text-base font-medium text-[#0A192F] dark:text-white">
                      {item.q}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-slate-500 shrink-0 transition-transform ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <p className="pb-5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-3xl">
                      {item.a}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#050C17]">
        <div className="max-w-7xl mx-auto px-6 py-10 space-y-6">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
            <div>
              <BrandLogo />
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 max-w-md">
                {t('tagline')} Operações financeiras reais dependem de contratos, licenciamento aplicável e integrações autorizadas.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <button
                onClick={toggleTheme}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                {theme === 'dark' ? 'Tema claro' : 'Tema escuro'}
              </button>
              <button
                onClick={() => setLang(lang === 'pt' ? 'en' : 'pt')}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                {lang === 'pt' ? 'EN' : 'PT'}
              </button>
              <span className="text-slate-500 dark:text-slate-400">© {new Date().getFullYear()} MONEY PAY</span>
            </div>
          </div>

          <div className="pt-5 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
            <nav aria-label="Documentos legais" className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <a
                href={LEGAL_DOC_ROUTES.termos}
                onClick={(e) => {
                  e.preventDefault();
                  openLegalDoc('termos');
                }}
                className="hover:text-[#0A192F] dark:hover:text-white transition"
              >
                Termos e Condições de Uso
              </a>
              <a
                href={LEGAL_DOC_ROUTES.privacidade}
                onClick={(e) => {
                  e.preventDefault();
                  openLegalDoc('privacidade');
                }}
                className="hover:text-[#0A192F] dark:hover:text-white transition"
              >
                Política de Privacidade &amp; KYC/AML
              </a>
              <a
                href={LEGAL_DOC_ROUTES.aml}
                onClick={(e) => {
                  e.preventDefault();
                  openLegalDoc('aml');
                }}
                className="hover:text-[#0A192F] dark:hover:text-white transition"
              >
                Anexo AML / CFT
              </a>
            </nav>
            <a href="mailto:compliance@moneypay.ao" className="hover:text-emerald-600 dark:hover:text-emerald-400 transition">
              compliance@moneypay.ao
            </a>
          </div>
        </div>
      </footer>

      <InstallAppBanner variant="mobile-banner" />
    </div>
  );
};
