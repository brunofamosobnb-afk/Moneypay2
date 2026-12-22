import React, { useMemo, useState } from 'react';
import {
  CreditCard,
  Lock,
  RefreshCcw,
  ShieldCheck,
  Unlock,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { AppView } from '../../types';
import { MoneyPayDigitalCard } from '../AssetLogos';
import { formatDateTime, statusLabelPt } from '../../lib/format';

interface CardViewProps {
  onNavigate: (view: AppView) => void;
}

export const CardView: React.FC<CardViewProps> = ({ onNavigate }) => {
  const { profile, environment, transactions, updateCardAction } = useApp();
  const [busy, setBusy] = useState(false);

  const kycVerified = profile?.kycStatus === 'verified';
  const cardStatus = profile?.cardStatus || 'not_issued';
  const issuerAuthorized = Boolean(profile?.cardIssuerAuthorized);

  const cardMovements = useMemo(
    () =>
      transactions.filter(
        (tx) => tx.method === 'visa' || tx.method === 'mastercard' || tx.type === 'buy_crypto',
      ),
    [transactions],
  );

  const runAction = async (
    action: 'freeze' | 'unfreeze' | 'request_issuance' | 'request_replacement',
  ) => {
    setBusy(true);
    try {
      await updateCardAction(action);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#0A192F] dark:text-white">
          Cartão Digital MONEY PAY
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Acompanha o estado de emissão, proteção e movimentos do teu cartão digital.
        </p>
      </div>

      {!kycVerified ? (
        <div className="rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-base font-bold text-amber-900 dark:text-amber-200 flex items-center gap-2">
              <ShieldCheck className="w-5 h-5" />
              Verificação KYC necessária para o cartão digital
            </h2>
            <p className="text-sm text-amber-800/90 dark:text-amber-300/90">
              Estado atual do teu KYC: <strong>{statusLabelPt(profile?.kycStatus || 'unverified')}</strong>. O cartão digital é desbloqueado após aprovação da verificação de identidade.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('security')}
            className="px-5 py-2.5 rounded-xl bg-[#0A192F] dark:bg-emerald-500 text-white dark:text-[#07111F] text-sm font-semibold shrink-0 hover:opacity-90 transition"
          >
            Completar KYC
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-6 space-y-4">
            <MoneyPayDigitalCard
              holderName={profile?.fullName || 'Cliente MONEY PAY'}
              status={cardStatus}
              last4={profile?.cardLast4}
              expiry={profile?.cardExpiry}
              issuerAuthorized={issuerAuthorized}
              isDemo={environment === 'demo'}
            />

            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed max-w-md">
              Nota de conformidade: a MONEY PAY nunca inventa números de cartão funcionais nem códigos CVV. A bandeira Visa só é apresentada quando existe um emissor (BIN sponsor) autorizado configurado.
            </p>
          </div>

          <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A192F] p-5 sm:p-6 space-y-5 shadow-sm">
            <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div>
                <p className="text-xs text-slate-500">Estado da emissão</p>
                <p className="font-display text-lg font-bold text-[#0A192F] dark:text-white mt-0.5">
                  {cardStatus === 'active'
                    ? 'Ativo'
                    : cardStatus === 'frozen'
                    ? 'Congelado temporariamente'
                    : cardStatus === 'pending_issuance'
                    ? 'Emissão solicitada'
                    : cardStatus === 'replacement_requested'
                    ? 'Substituição solicitada'
                    : 'Pronto para solicitar'}
                </p>
              </div>
              <CreditCard className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />
            </div>

            <dl className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <dt className="text-xs text-slate-500">Titular</dt>
                <dd className="font-semibold text-[#0A192F] dark:text-white mt-0.5 truncate">
                  {profile?.fullName}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Últimos 4 dígitos</dt>
                <dd className="font-mono font-semibold text-[#0A192F] dark:text-white mt-0.5">
                  {profile?.cardLast4 ? `•••• ${profile.cardLast4}` : 'Não emitido'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Validade</dt>
                <dd className="font-mono text-[#0A192F] dark:text-white mt-0.5">
                  {profile?.cardExpiry || '— / —'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Emissor autorizado</dt>
                <dd className={`font-semibold mt-0.5 ${issuerAuthorized ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                  {issuerAuthorized ? 'Sim (Ativo)' : 'Pendente'}
                </dd>
              </div>
            </dl>

            <div className="flex flex-wrap gap-3 pt-2">
              {cardStatus === 'not_issued' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void runAction('request_issuance')}
                  className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition disabled:opacity-60"
                >
                  Solicitar emissão
                </button>
              )}

              {cardStatus === 'active' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void runAction('freeze')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0A192F] dark:bg-slate-800 hover:opacity-90 text-white text-sm font-semibold transition disabled:opacity-60"
                >
                  <Lock className="w-4 h-4" />
                  Bloquear cartão
                </button>
              )}

              {cardStatus === 'frozen' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void runAction('unfreeze')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition disabled:opacity-60"
                >
                  <Unlock className="w-4 h-4" />
                  Desbloquear cartão
                </button>
              )}

              {(cardStatus === 'active' || cardStatus === 'frozen') && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void runAction('request_replacement')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-semibold transition disabled:opacity-60"
                >
                  <RefreshCcw className="w-4 h-4" />
                  Pedir substituição
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Card movements */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A192F] p-5 sm:p-6 shadow-sm">
        <h2 className="font-display text-base font-bold text-[#0A192F] dark:text-white mb-4">
          Movimentos relacionados com cartões
        </h2>
        {cardMovements.length === 0 ? (
          <p className="text-sm text-slate-500 py-6 text-center">
            Ainda não existem movimentos de cartão registados.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500 border-b border-slate-100 dark:border-slate-800">
                  <th className="pb-2.5 pr-4">Referência</th>
                  <th className="pb-2.5 pr-4">Método</th>
                  <th className="pb-2.5 pr-4">Montante</th>
                  <th className="pb-2.5 pr-4">Estado</th>
                  <th className="pb-2.5">Data</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {cardMovements.slice(0, 12).map((tx) => (
                  <tr key={tx.id}>
                    <td className="py-3 pr-4 font-mono text-xs text-[#0A192F] dark:text-white">
                      {tx.reference}
                    </td>
                    <td className="py-3 pr-4 text-xs uppercase text-slate-600 dark:text-slate-300">
                      {tx.method}
                    </td>
                    <td className="py-3 pr-4 font-mono text-xs tabular-nums text-[#0A192F] dark:text-white">
                      {tx.amountFrom ?? tx.amountAoa} {tx.fromCurrency || 'AOA'}
                    </td>
                    <td className="py-3 pr-4 text-xs text-slate-600 dark:text-slate-300">
                      {statusLabelPt(tx.status)}
                    </td>
                    <td className="py-3 text-xs text-slate-500 whitespace-nowrap">
                      {formatDateTime(tx.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
