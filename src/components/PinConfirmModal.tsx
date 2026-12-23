import React, { useState } from 'react';
import { AlertCircle, KeyRound, Lock, X } from 'lucide-react';
import { useApp } from '../contexts/AppContext';

interface PinConfirmModalProps {
  open: boolean;
  title?: string;
  description?: string;
  onCancel: () => void;
  onConfirmed: () => void | Promise<void>;
}

export const PinConfirmModal: React.FC<PinConfirmModalProps> = ({
  open,
  title = 'Confirmar com PIN de Segurança',
  description = 'Introduza o seu PIN numérico de 6 dígitos para autorizar esta operação.',
  onCancel,
  onConfirmed,
}) => {
  const { profile, verifyTransactionPin, setTransactionPin } = useApp();
  const [pin, setPin] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const hasPin = Boolean(profile?.pinHash);

  const handleClose = () => {
    setPin('');
    setPinConfirm('');
    setError(null);
    onCancel();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!/^[0-9]{6}$/.test(pin)) {
      setError('O PIN deve ter exatamente 6 dígitos numéricos.');
      return;
    }

    setBusy(true);
    try {
      if (!hasPin) {
        if (pin !== pinConfirm) {
          setError('Os dois PINs não coincidem.');
          return;
        }
        const res = await setTransactionPin(pin);
        if (!res.ok) {
          setError(res.error || 'Erro ao criar PIN.');
          return;
        }
      } else {
        const ok = await verifyTransactionPin(pin);
        if (!ok) {
          setError('PIN incorreto. Tente novamente.');
          return;
        }
      }

      setPin('');
      setPinConfirm('');
      await onConfirmed();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-4"
      onClick={handleClose}
    >
      <div
        className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-700 p-6 space-y-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              {hasPin ? <Lock className="w-4 h-4" /> : <KeyRound className="w-4 h-4" />}
            </div>
            <div>
              <h3 className="font-display text-base font-bold text-[#0A192F] dark:text-white">
                {hasPin ? title : 'Criar PIN de 6 dígitos'}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {hasPin ? 'Proteção de transações MONEY PAY' : 'Configure uma vez para continuar'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          {hasPin
            ? description
            : 'Ainda não tem um PIN de segurança configurado. Crie um PIN de 6 dígitos agora para proteger envios, levantamentos, compras e a visualização do CVV.'}
        </p>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              {hasPin ? 'PIN de 6 dígitos' : 'Novo PIN (6 dígitos)'}
            </label>
            <input
              type="password"
              inputMode="numeric"
              autoFocus
              maxLength={6}
              pattern="[0-9]{6}"
              required
              value={pin}
              onChange={(e) => {
                setPin(e.target.value.replace(/\D/g, '').slice(0, 6));
                setError(null);
              }}
              placeholder="••••••"
              className="w-full px-4 py-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono text-center text-xl tracking-[0.5em] text-[#0A192F] dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          {!hasPin && (
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Confirmar PIN
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                pattern="[0-9]{6}"
                required
                value={pinConfirm}
                onChange={(e) => {
                  setPinConfirm(e.target.value.replace(/\D/g, '').slice(0, 6));
                  setError(null);
                }}
                placeholder="••••••"
                className="w-full px-4 py-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono text-center text-xl tracking-[0.5em] text-[#0A192F] dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          )}

          {error && (
            <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleClose}
              className="flex-1 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={busy || pin.length !== 6 || (!hasPin && pinConfirm.length !== 6)}
              className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold disabled:opacity-50 transition"
            >
              {busy ? 'A validar...' : hasPin ? 'Confirmar' : 'Guardar e Autorizar'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
