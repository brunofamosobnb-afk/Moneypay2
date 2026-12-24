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

export type InstallAppBannerVariant = 'sidebar' | 'account' | 'mobile-banner' | 'footer';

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
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="install-guide-title"
      onClick={() => setShowGuide(false)}
    >
      <div
        className="w-full max-w-sm rounded-2xl bg-[#141414] border border-[#262626] p-6 shadow-2xl space-y-5 text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <img
              src="/icon-192.png"
              alt="MONEY PAY"
              className="w-10 h-10 rounded-xl border border-[#262626] bg-black shrink-0"
            />
            <div>
              <h3
                id="install-guide-title"
                className="font-display text-base font-bold text-white leading-snug"
              >
                {guideMode === 'ios' ? 'Instalar no iPhone / iPad' : 'Instalar App MONEY PAY'}
              </h3>
              <p className="text-xs text-zinc-400">
                Acesso rápido em ecrã inteiro
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowGuide(false)}
            aria-label="Fechar guia"
            className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-[#1E1E1E] transition min-h-[40px] min-w-[40px] flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {guideMode === 'ios' ? (
          <div className="space-y-3">
            <p className="text-xs text-zinc-300 leading-relaxed">
              No iOS Safari, siga estes 2 passos rápidos:
            </p>
            <div className="flex items-start gap-3 p-3.5 rounded-xl bg-[#0C0C0C] border border-[#262626]">
              <div className="w-8 h-8 rounded-lg bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
                <Share className="w-4 h-4" />
              </div>
              <div className="text-xs leading-relaxed">
                <p className="font-semibold text-white">
                  1. Toque em Partilhar{' '}
                  <span aria-hidden="true" className="inline-flex items-center align-middle">
                    <ArrowUp className="w-3.5 h-3.5 text-emerald-400" />
                  </span>
                </p>
                <p className="text-zinc-400 mt-0.5">
                  Ícone na barra inferior (iPhone) ou superior (iPad) do Safari.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3 p-3.5 rounded-xl bg-[#0C0C0C] border border-[#262626]">
              <div className="w-8 h-8 rounded-lg bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
                <PlusSquare className="w-4 h-4" />
              </div>
              <div className="text-xs leading-relaxed">
                <p className="font-semibold text-white">
                  2. Toque em &ldquo;Adicionar ao Ecrã Principal&rdquo;
                </p>
                <p className="text-zinc-400 mt-0.5">
                  Confirme em &ldquo;Adicionar&rdquo; para instalar o ícone oficial MONEY PAY.
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-3 text-xs text-zinc-300 leading-relaxed">
            <p>
              Para instalar a <strong className="text-white">MONEY PAY</strong> no seu dispositivo, utilize o{' '}
              <strong className="text-white">Google Chrome</strong>,{' '}
              <strong className="text-white">Microsoft Edge</strong> ou{' '}
              <strong className="text-white">Safari (iPhone/iPad)</strong>.
            </p>
            <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[#0C0C0C] border border-[#262626]">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>
                No Chrome/Edge toque no menu do navegador e selecione{' '}
                <strong className="text-white">&ldquo;Instalar aplicação&rdquo;</strong> ou{' '}
                <strong className="text-white">&ldquo;Adicionar ao ecrã principal&rdquo;</strong>.
              </span>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={() => setShowGuide(false)}
          className="w-full py-2.5 rounded-xl bg-white text-black text-xs font-bold hover:bg-zinc-200 transition"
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
          className={`lg:hidden fixed bottom-18 inset-x-3 z-30 rounded-2xl bg-[#141414]/95 backdrop-blur-md text-white border border-[#262626] shadow-2xl p-3 flex items-center gap-3 ${className}`}
        >
          <img
            src="/icon-192.png"
            alt="MONEY PAY"
            className="w-10 h-10 rounded-xl border border-[#262626] bg-black shrink-0"
          />
          <div className="flex-1 min-w-0">
            <p className="font-display text-xs font-bold text-white truncate">
              App MONEY PAY
            </p>
            <p className="text-[11px] text-zinc-400 truncate">
              {isIOS
                ? 'Adicionar ao ecrã principal no Safari'
                : 'Acesso rápido e seguro no telemóvel'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleInstallClick()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-zinc-200 text-black text-[11px] font-bold transition whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>Instalar App MONEY PAY</span>
          </button>
          <button
            type="button"
            onClick={handleDismissMobile}
            aria-label="Dispensar aviso de instalação"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white transition shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {guideModal}
      </>
    );
  }

  if (variant === 'footer') {
    return (
      <>
        <button
          type="button"
          onClick={() => void handleInstallClick()}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#141414] hover:bg-[#1C1C1C] border border-[#262626] text-zinc-200 hover:text-white text-[11px] font-semibold transition whitespace-nowrap shrink-0 ${className}`}
        >
          <Download className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>Instalar App MONEY PAY</span>
        </button>
        {guideModal}
      </>
    );
  }

  if (variant === 'account') {
    return (
      <>
        <section
          className={`rounded-2xl bg-[#141414] border border-[#262626] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${className}`}
        >
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-[#1C1C1C] border border-[#262626] flex items-center justify-center text-emerald-400 shrink-0">
              <Smartphone className="w-5 h-5" />
            </div>
            <div className="space-y-1 min-w-0">
              <h2 className="font-display text-base font-semibold text-white">
                Instalar App MONEY PAY no telemóvel
              </h2>
              <p className="text-xs text-zinc-400 leading-relaxed max-w-md">
                {isIOS
                  ? 'No iPhone ou iPad, toque para abrir as instruções de 2 passos no Safari ("Adicionar ao Ecrã Principal").'
                  : 'Instale a MONEY PAY no Android ou computador como app nativa em ecrã inteiro com abertura instantânea.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleInstallClick()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white hover:bg-zinc-200 text-black text-xs font-bold transition whitespace-nowrap shrink-0"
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
        className={`p-3 mx-3 mb-2 rounded-xl bg-[#141414] border border-[#262626] space-y-2 ${className}`}
      >
        <p className="text-[11px] font-semibold text-white flex items-center gap-1.5">
          <Smartphone className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="truncate">Leve a app no telemóvel</span>
        </p>
        <button
          type="button"
          onClick={() => void handleInstallClick()}
          className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg bg-[#1C1C1C] hover:bg-[#262626] border border-[#262626] text-white text-[11px] font-semibold transition whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="truncate">Instalar App MONEY PAY</span>
        </button>
      </div>
      {guideModal}
    </>
  );
};
