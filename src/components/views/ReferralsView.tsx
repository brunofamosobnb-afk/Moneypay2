import React, { useState } from 'react';
import { Check, Copy, Gift, Share2, Users } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { formatDateTime } from '../../lib/format';

export const ReferralsView: React.FC = () => {
  const { profile, referrals, pushToast } = useApp();
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const code = profile?.referralCode || 'MP-PENDING';
  const baseUrl =
    typeof window !== 'undefined' && window.location.origin.includes('http')
      ? window.location.origin
      : 'https://money-pay-three.vercel.app';
  const inviteLink = `${baseUrl}/?ref=${code}`;

  const copyValue = async (val: string, kind: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(val);
      if (kind === 'code') {
        setCopiedCode(true);
        setTimeout(() => setCopiedCode(false), 1800);
      } else {
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 1800);
      }
      pushToast({
        type: 'success',
        title: kind === 'code' ? 'Código de convite copiado.' : 'Link de convite copiado.',
      });
    } catch {
      pushToast({ type: 'error', title: 'Não foi possível copiar automaticamente.' });
    }
  };

  const totalRewardsUsd = referrals.reduce((acc, r) => acc + Number(r.rewardUsd || 0), 0);

  return (
    <div className="space-y-6">
      {/* Banner */}
      <section className="rounded-2xl bg-[#0A192F] text-white p-6 lg:p-8 border border-slate-800 flex flex-wrap items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <div className="flex items-center gap-2 text-emerald-400 text-xs font-semibold">
            <Gift className="w-4 h-4" />
            <span>Programa de Afiliados MONEY PAY</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
            Indique amigos e ganhe bónus
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            Partilhe o seu código ou link exclusivo com amigos e familiares. Acompanhe em tempo real todas as contas criadas através da sua indicação.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 min-w-[240px]">
          <div className="p-4 rounded-xl bg-white/5 border border-white/10">
            <p className="text-[11px] uppercase tracking-wider text-slate-400">Total Indicados</p>
            <p className="font-mono text-2xl font-bold text-white tabular-nums mt-0.5">
              {referrals.length}
            </p>
          </div>
          <div className="p-4 rounded-xl bg-white/5 border border-white/10">
            <p className="text-[11px] uppercase tracking-wider text-slate-400">Bónus Acumulado</p>
            <p className="font-mono text-2xl font-bold text-emerald-300 tabular-nums mt-0.5">
              ${totalRewardsUsd.toFixed(2)}
            </p>
          </div>
        </div>
      </section>

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Share Card */}
        <section className="lg:col-span-6 rounded-2xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 space-y-5">
          <h2 className="font-display text-lg font-bold text-[#0A192F] dark:text-white flex items-center gap-2">
            <Share2 className="w-4 h-4 text-emerald-600" />
            O meu link de convite
          </h2>

          <div className="space-y-3">
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div>
                <p className="text-[11px] text-slate-500 uppercase tracking-wider">Código exclusivo</p>
                <p className="font-mono text-lg font-bold tracking-widest text-[#0A192F] dark:text-white mt-0.5">
                  {code}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void copyValue(code, 'code')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white text-xs font-semibold hover:opacity-90 transition"
              >
                {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedCode ? 'Copiado' : 'Copiar código'}</span>
              </button>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 space-y-2.5">
              <p className="text-[11px] text-slate-500 uppercase tracking-wider">Link de registo direto</p>
              <p className="font-mono text-xs break-all text-[#0A192F] dark:text-slate-200 bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 select-all">
                {inviteLink}
              </p>
              <button
                type="button"
                onClick={() => void copyValue(inviteLink, 'link')}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition"
              >
                {copiedLink ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copiedLink ? 'Link copiado!' : 'Copiar link de convite'}</span>
              </button>
            </div>
          </div>
        </section>

        {/* Invited List */}
        <section className="lg:col-span-6 rounded-2xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 space-y-4">
          <h2 className="font-display text-lg font-bold text-[#0A192F] dark:text-white flex items-center gap-2">
            <Users className="w-4 h-4 text-emerald-600" />
            Utilizadores indicados ({referrals.length})
          </h2>

          {referrals.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl space-y-1">
              <p className="font-medium text-slate-600 dark:text-slate-300">
                Ainda não tem amigos registados pelo seu link.
              </p>
              <p>Partilhe o seu código {code} para começar a construir a sua rede.</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {referrals.map((ref) => (
                <div key={ref.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <p className="font-semibold text-[#0A192F] dark:text-white">
                      {ref.referredMaskedName}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500">
                      {ref.referredEmailMasked} · {formatDateTime(ref.createdAt)}
                    </p>
                  </div>
                  <div className="text-right">
                    <span
                      className={`font-semibold block ${
                        ref.status === 'verified'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {ref.status === 'verified' ? 'Verificado' : 'Registado'}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">
                      +${Number(ref.rewardUsd || 0).toFixed(2)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
