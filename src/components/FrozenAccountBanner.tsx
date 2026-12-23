import React from 'react';
import { LifeBuoy, ShieldAlert } from 'lucide-react';

interface FrozenAccountBannerProps {
  reason?: string;
  onContactSupport?: () => void;
}

export const FrozenAccountBanner: React.FC<FrozenAccountBannerProps> = ({
  reason,
  onContactSupport,
}) => {
  return (
    <div
      role="alert"
      className="rounded-xl border border-red-300 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 p-4 flex flex-wrap items-start justify-between gap-3 text-xs"
    >
      <div className="flex items-start gap-3 min-w-0">
        <div className="w-8 h-8 rounded-lg bg-red-100 dark:bg-red-900/50 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
          <ShieldAlert className="w-4 h-4" />
        </div>
        <div className="space-y-0.5 min-w-0">
          <p className="font-bold text-red-800 dark:text-red-300">
            Conta temporariamente congelada por segurança
          </p>
          <p className="text-red-700/90 dark:text-red-300/90 leading-relaxed">
            Levantamentos, envios MONEY PAY Pay, ordens P2P e gastos no cartão estão temporariamente bloqueados.
            {reason ? ` Motivo registado: ${reason}.` : ''}{' '}
            Contacte o Suporte IA ou um Especialista Humano para resolver esta situação.
          </p>
        </div>
      </div>

      {onContactSupport && (
        <button
          type="button"
          onClick={onContactSupport}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white font-semibold shrink-0 transition"
        >
          <LifeBuoy className="w-3.5 h-3.5" />
          <span>Contactar Suporte</span>
        </button>
      )}
    </div>
  );
};
