import React, { useEffect, useState } from 'react';
import {
  ArrowUp,
  CheckCircle2,
  Download,
  PlusSquare,
  Share,
  Smartphone,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export type InstallAppBannerVariant = 'sidebar' | 'account' | 'mobile-banner';

interface InstallAppBannerProps {
  variant?: InstallAppBannerVariant;
  className?: string;
}

const DISMISS_STORAGE_KEY = 'moneypay_install_banner_dismissed_v1';

export const InstallAppBanner: React.FC<InstallAppBannerProps> = ({
  variant = 'sidebar',
  className = '',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [guideMode, setGuideMode] = useState<'ios' | 'browser'>('ios');
  const [dismissed, setDismissed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(DISMISS_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowGuide(false);
    };
    if (showGuide) {
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }
  }, [showGuide]);

  // Never display once the app is already running installed (standalone mode)
  if (isInstalled) return null;

  const handleDismissMobile = () => {
    setDismissed(true);
    try {
      window.localStorage.setItem(DISMISS_STORAGE_KEY, '1');
    } catch {
      // ignore storage errors
    }
  };

  const handleInstallClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    if (isIOS) {
      setGuideMode('ios');
      setShowGuide(true);
      return;
    }
    setGuideMode('browser');
    setShowGuide(true);
  };

  const guideModal = showGuide ? (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="install-guide-title"
      onClick={() => setShowGuide(false)}
    >
      <div
        className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-700 p-6 shadow-2xl space-y-5 text-slate-900 dark:text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <img
              src="/pwa-192x192.png"
              alt="MONEY PAY"
              className="w-10 h-10 rounded-xl border border-slate-200 dark:border-slate-700 shrink-0"
            />
            <div>
              <h3
                id="install-guide-title"
                className="font-display text-base font-bold text-[#0A192F] dark:text-white leading-snug"
              >
                {guideMode === 'ios' ? 'Instalar no iPhone / iPad' : 'Instalar App MONEY PAY'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Acesso rápido em ecrã inteiro
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowGuide(false)}
            aria-label="Fechar guia"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {guideMode === 'ios' ? (
          <div className="space-y-3">
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              No Safari, siga estes 2 passos simples:
            </p>
            <div className="flex items-start gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800">
              <div className="w-8 h-8 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Share className="w-4 h-4" />
              </div>
              <div className="text-xs leading-relaxed">
                <p className="font-semibold text-[#0A192F] dark:text-white">
                  1. Toque em Partilhar{' '}
                  <span aria-hidden="true" className="inline-flex items-center align-middle">
                    <ArrowUp className="w-3.5 h-3.5 text-emerald-500" />
                  </span>
                </p>
                <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                  Ícone na barra inferior (iPhone) ou superior (iPad) do Safari.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800">
              <div className="w-8 h-8 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <PlusSquare className="w-4 h-4" />
              </div>
              <div className="text-xs leading-relaxed">
                <p className="font-semibold text-[#0A192F] dark:text-white">
                  2. Selecione &ldquo;Adicionar ao Ecrã Principal&rdquo;
                </p>
                <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                  Confirme em &ldquo;Adicionar&rdquo; para criar o atalho da app MONEY PAY.
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            <p>
              Para instalar a <strong>MONEY PAY</strong> com 1 clique, abra esta página no{' '}
              <strong>Google Chrome</strong>, <strong>Microsoft Edge</strong> ou{' '}
              <strong>Safari (iPhone/iPad)</strong>.
            </p>
            <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800">
              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
              <span>
                No Chrome/Edge pode também usar o ícone de instalação na barra de endereços ou o menu <strong>&ldquo;Instalar aplicação&rdquo;</strong>.
              </span>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={() => setShowGuide(false)}
          className="w-full py-2.5 rounded-xl bg-[#0A192F] dark:bg-emerald-600 text-white text-xs font-semibold hover:opacity-90 transition"
        >
          Compreendi
        </button>
      </div>
    </div>
  ) : null;

  if (variant === 'mobile-banner') {
    if (dismissed || (!isInstallable && !isIOS)) return null;

    return (
      <>
        <div
          className={`lg:hidden fixed bottom-3 inset-x-3 z-40 rounded-2xl bg-[#0A192F] text-white border border-slate-700/90 shadow-2xl p-3 flex items-center gap-3 ${className}`}
        >
          <img
            src="/pwa-192x192.png"
            alt="MONEY PAY"
            className="w-10 h-10 rounded-xl border border-white/15 shrink-0"
          />
          <div className="flex-1 min-w-0">
            <p className="font-display text-xs font-bold text-white truncate">
              App MONEY PAY
            </p>
            <p className="text-[11px] text-slate-300 truncate">
              {isIOS
                ? 'Adicione ao ecrã principal no Safari'
                : 'Acesso rápido e seguro no telemóvel'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleInstallClick()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#050C17] text-[11px] font-bold transition whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>Instalar App MONEY PAY</span>
          </button>
          <button
            type="button"
            onClick={handleDismissMobile}
            aria-label="Dispensar aviso de instalação"
            className="p-1 rounded-lg text-slate-400 hover:text-white transition shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {guideModal}
      </>
    );
  }

  if (variant === 'account') {
    return (
      <>
        <section
          className={`rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${className}`}
        >
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-[#0A192F] dark:bg-emerald-500/15 border border-slate-200 dark:border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
              <Smartphone className="w-5 h-5" />
            </div>
            <div className="space-y-1 min-w-0">
              <h2 className="font-display text-base font-semibold text-[#0A192F] dark:text-white">
                Instalar no telemóvel ou computador
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed max-w-md">
                {isIOS
                  ? 'No iPhone ou iPad, siga o guia de 2 passos no Safari para adicionar a MONEY PAY ao ecrã principal.'
                  : 'Instale a MONEY PAY como aplicação independente (ecrã inteiro, acesso instantâneo e suporte offline).'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleInstallClick()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#0A192F] dark:bg-emerald-600 hover:opacity-90 text-white text-xs font-semibold transition whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>Instalar App MONEY PAY</span>
          </button>
        </section>
        {guideModal}
      </>
    );
  }

  // Default: 'sidebar'
  return (
    <>
      <div
        className={`p-3 mx-3 mb-2 rounded-xl bg-white/5 border border-white/10 space-y-2 ${className}`}
      >
        <p className="text-[11px] font-semibold text-white flex items-center gap-1.5">
          <Smartphone className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="truncate">Leve a app no telemóvel</span>
        </p>
        <button
          type="button"
          onClick={() => void handleInstallClick()}
          className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/10 text-white text-[11px] font-semibold transition whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="truncate">Instalar App MONEY PAY</span>
        </button>
      </div>
      {guideModal}
    </>
  );
};
