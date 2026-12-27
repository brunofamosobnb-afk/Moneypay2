import React, { useEffect } from 'react';
import { ArrowLeft, Loader2, RefreshCw, X } from 'lucide-react';

interface MoonPayCheckoutModalProps {
  url: string;
  environment: 'SANDBOX' | 'PRODUCTION';
  externalTransactionId?: string | null;
  confirming?: boolean;
  onClose: () => void;
  onVerifyNow: () => void;
}

export const MoonPayCheckoutModal: React.FC<MoonPayCheckoutModalProps> = ({
  url,
  environment,
  externalTransactionId,
  confirming = false,
  onClose,
  onVerifyNow,
}) => {
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col h-[100dvh] w-full bg-[#0B0E14] overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Checkout Seguro MoonPay"
    >
      <header className="shrink-0 flex items-center justify-between gap-3 px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))] border-b border-white/10 bg-[#0B0E14]">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-1.5 px-3 py-2 -ml-1 rounded-xl text-sm font-semibold text-white bg-white/10 hover:bg-white/15 active:scale-95 transition shrink-0"
          aria-label="Voltar à carteira"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Voltar</span>
        </button>

        <div className="flex items-center gap-2 min-w-0">
          <span className="font-display font-bold text-sm text-white truncate">
            Checkout MoonPay
          </span>
          {environment === 'SANDBOX' && (
            <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase bg-amber-500/15 text-amber-400 border border-amber-500/30 shrink-0">
              SANDBOX
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onClose}
          className="p-2 -mr-1 rounded-xl text-zinc-400 hover:text-white hover:bg-white/10 transition shrink-0"
          aria-label="Fechar"
        >
          <X className="w-5 h-5" />
        </button>
      </header>

      {confirming && (
        <div className="shrink-0 flex items-center justify-center gap-2 px-4 py-2.5 bg-violet-500/15 border-b border-violet-500/30 text-xs font-semibold text-violet-200">
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          <span>A validar estado oficial da ordem na MoonPay antes de creditar...</span>
        </div>
      )}

      {externalTransactionId && !confirming && (
        <div className="shrink-0 flex items-center justify-center gap-3 px-4 py-1.5 bg-white/5 border-b border-white/10 text-[10px] font-mono text-zinc-400">
          <span className="truncate max-w-[200px]">Ref: {externalTransactionId}</span>
          <button
            type="button"
            onClick={onVerifyNow}
            className="inline-flex items-center gap-1 font-sans font-semibold text-violet-300 hover:text-violet-200 underline underline-offset-2 shrink-0"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Verificar agora</span>
          </button>
        </div>
      )}

      <iframe
        src={url}
        title="Checkout MoonPay"
        allow="camera; microphone; payment; accelerometer; gyroscope; magnetometer; apple-pay"
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-top-navigation-by-user-activation"
        className="flex-1 min-h-0 w-full border-0 bg-[#0B0E14] pb-[env(safe-area-inset-bottom)]"
      />
    </div>
  );
};
