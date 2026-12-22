import React, { useState } from 'react';
import { ChevronDown, LifeBuoy } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { TicketCategory } from '../../types';
import { FAQ_ITEMS } from '../../lib/constants';
import { formatDateTime, statusLabelPt } from '../../lib/format';

export const SupportView: React.FC = () => {
  const { tickets, createSupportTicket } = useApp();
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState<TicketCategory>('pagamento');
  const [message, setMessage] = useState('');
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const ok = await createSupportTicket({ subject, category, message });
      if (ok) {
        setSubject('');
        setMessage('');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid lg:grid-cols-12 gap-6">
      <div className="lg:col-span-7 space-y-6">
        <section className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6">
          <div className="flex items-center gap-2 mb-1">
            <LifeBuoy className="w-5 h-5 text-emerald-600" />
            <h1 className="font-display text-lg font-bold text-[#0A192F] dark:text-white">
              Abrir pedido de suporte ou reclamação
            </h1>
          </div>
          <p className="text-xs text-slate-500 mb-5">
            A equipa MONEY PAY responde diretamente no teu histórico abaixo.
          </p>

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div className="grid sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Assunto
                </label>
                <input
                  required
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Ex.: Dúvida sobre transferência bancária"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Categoria
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as TicketCategory)}
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-sm"
                >
                  <option value="pagamento">Pagamento</option>
                  <option value="conversao">Conversão</option>
                  <option value="envio_usdt">Envio USDT</option>
                  <option value="reembolso">Reembolso</option>
                  <option value="kyc">KYC</option>
                  <option value="outro">Outro</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Descrição
              </label>
              <textarea
                required
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Descreve o pedido com a referência da operação se aplicável..."
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2.5 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white text-sm font-semibold hover:opacity-90 transition disabled:opacity-50"
            >
              {busy ? 'A enviar...' : 'Enviar pedido'}
            </button>
          </form>
        </section>

        <section className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6">
          <h2 className="font-display text-base font-semibold text-[#0A192F] dark:text-white mb-4">
            Histórico de pedidos
          </h2>
          {tickets.length === 0 ? (
            <p className="text-xs text-slate-500">Sem pedidos registados.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 space-y-4">
              {tickets.map((t) => (
                <div key={t.id} className="pt-4 first:pt-0 space-y-1.5">
                  <div className="flex items-center justify-between gap-4">
                    <p className="text-sm font-semibold text-[#0A192F] dark:text-white">{t.subject}</p>
                    <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                      {statusLabelPt(t.status)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">{t.category} · {formatDateTime(t.createdAt)}</p>
                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">{t.message}</p>
                  {t.adminReply && (
                    <div className="mt-2 rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 p-3 text-xs">
                      <p className="font-semibold text-[#0A192F] dark:text-white">Resposta da MONEY PAY:</p>
                      <p className="mt-1 text-slate-600 dark:text-slate-300">{t.adminReply}</p>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <div className="lg:col-span-5">
        <section className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6">
          <h2 className="font-display text-base font-semibold text-[#0A192F] dark:text-white mb-4">
            Perguntas frequentes
          </h2>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {FAQ_ITEMS.map((item, idx) => (
              <div key={item.q}>
                <button
                  type="button"
                  onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                  className="w-full py-3.5 flex items-center justify-between gap-3 text-left text-sm font-medium text-[#0A192F] dark:text-white"
                >
                  <span>{item.q}</span>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
                      openFaq === idx ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {openFaq === idx && (
                  <p className="pb-3.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {item.a}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
