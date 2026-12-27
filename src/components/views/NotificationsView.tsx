import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Bell,
  CheckCheck,
  CheckCircle2,
  Clock,
  RefreshCw,
  Search,
  ShieldAlert,
  Wallet,
  XCircle,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { AppNotification, AppView } from '../../types';
import { formatDateTime, statusLabelPt } from '../../lib/format';

interface NotificationsViewProps {
  onNavigate?: (view: AppView) => void;
  onBack?: () => void;
}

type NotifFilter = 'all' | 'unread' | 'deposit' | 'rejected';

function isRejectedNotification(n: AppNotification): boolean {
  const st = (n.status || '').toLowerCase();
  if (st === 'failed' || st === 'cancelled' || st === 'expired' || st === 'refunded' || st === 'rejected') {
    return true;
  }
  const titleLower = (n.title || '').toLowerCase();
  return (
    titleLower.includes('recusad') ||
    titleLower.includes('falhou') ||
    titleLower.includes('cancelad') ||
    titleLower.includes('expirad') ||
    titleLower.includes('bloquead')
  );
}

function getStatusBadgeStyle(status?: string): { bg: string; text: string; border: string } {
  const st = (status || '').toLowerCase();
  if (st === 'completed' || st === 'approved') {
    return {
      bg: 'bg-emerald-500/15',
      text: 'text-emerald-300',
      border: 'border-emerald-500/30',
    };
  }
  if (st === 'under_review' || st === 'processing' || st === 'pending') {
    return {
      bg: 'bg-amber-500/15',
      text: 'text-amber-300',
      border: 'border-amber-500/30',
    };
  }
  if (st === 'failed' || st === 'cancelled' || st === 'expired' || st === 'refunded' || st === 'rejected') {
    return {
      bg: 'bg-rose-500/15',
      text: 'text-rose-300',
      border: 'border-rose-500/30',
    };
  }
  return {
    bg: 'bg-zinc-500/15',
    text: 'text-zinc-300',
    border: 'border-zinc-500/30',
  };
}

export const NotificationsView: React.FC<NotificationsViewProps> = ({ onNavigate, onBack }) => {
  const { notifications, markNotificationRead, markAllNotificationsRead } = useApp();
  const [filter, setFilter] = useState<NotifFilter>('all');
  const [search, setSearch] = useState('');

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications],
  );

  const rejectedCount = useMemo(
    () => notifications.filter((n) => isRejectedNotification(n)).length,
    [notifications],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return notifications.filter((n) => {
      if (filter === 'unread' && n.read) return false;
      if (filter === 'deposit' && n.category !== 'deposit') return false;
      if (filter === 'rejected' && !isRejectedNotification(n)) return false;

      if (!q) return true;
      return (
        n.title.toLowerCase().includes(q) ||
        n.message.toLowerCase().includes(q) ||
        (n.transactionId || '').toLowerCase().includes(q) ||
        (n.orderId || '').toLowerCase().includes(q) ||
        (n.asset || '').toLowerCase().includes(q) ||
        (n.failureReason || '').toLowerCase().includes(q)
      );
    });
  }, [notifications, filter, search]);

  return (
    <div className="max-w-3xl mx-auto space-y-6 pb-20 text-white">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => (onBack ? onBack() : onNavigate ? onNavigate('overview') : window.history.back())}
            className="w-10 h-10 rounded-full bg-[#141414] hover:bg-[#1C1C1C] border border-[#262626] flex items-center justify-center text-zinc-300 transition shrink-0"
            aria-label="Voltar"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-display text-lg font-bold text-white tracking-tight">
                Centro de Notificações
              </h1>
              {unreadCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-[#E11D48] text-[11px] font-bold text-white tabular-nums">
                  {unreadCount} {unreadCount === 1 ? 'nova' : 'novas'}
                </span>
              )}
            </div>
            <p className="text-xs text-zinc-400">
              Histórico completo de pagamentos com cartão, depósitos, validações e alertas de segurança.
            </p>
          </div>
        </div>

        {unreadCount > 0 && (
          <button
            type="button"
            onClick={() => void markAllNotificationsRead()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#141414] hover:bg-[#1E1E1E] border border-[#2A2A2A] text-xs font-semibold text-white transition active:scale-95"
          >
            <CheckCheck className="w-4 h-4 text-emerald-400" />
            <span>Marcar todas como lidas</span>
          </button>
        )}
      </div>

      {/* Filters & Search */}
      <div className="rounded-2xl bg-[#121212] border border-[#222222] p-4 space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Pesquisar por ID da transação, ordem Transak, moeda ou motivo..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#181818] border border-[#2A2A2A] text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-zinc-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: 'all' as const, label: `Todas (${notifications.length})` },
            { id: 'unread' as const, label: `Não lidas (${unreadCount})` },
            { id: 'deposit' as const, label: 'Depósitos & Cartão' },
            { id: 'rejected' as const, label: `Recusadas / Alertas (${rejectedCount})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                filter === tab.id
                  ? 'bg-white text-black border-white'
                  : 'bg-[#181818] text-zinc-400 border-[#282828] hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Notification List */}
      {filtered.length === 0 ? (
        <div className="rounded-3xl bg-[#121212] border border-[#222222] p-12 text-center space-y-3">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-[#1A1A1A] border border-[#2A2A2A] flex items-center justify-center text-zinc-500">
            <Bell className="w-5 h-5" />
          </div>
          <p className="text-sm font-semibold text-white">Sem notificações nesta categoria</p>
          <p className="text-xs text-zinc-500">
            Todas as atualizações de pagamentos aprovados, recusados, cancelados ou expirados aparecem aqui automaticamente.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((n) => {
            const st = (n.status || '').toLowerCase();
            const rejected = isRejectedNotification(n);
            const badgeStyle = getStatusBadgeStyle(n.status);
            const hasTxMeta = Boolean(
              n.transactionId ||
                n.orderId ||
                (typeof n.fiatAmount === 'number' && n.fiatAmount > 0) ||
                (typeof n.cryptoAmount === 'number' && n.cryptoAmount > 0),
            );

            return (
              <div
                key={n.id}
                onClick={() => {
                  if (!n.read) void markNotificationRead(n.id);
                }}
                className={`rounded-2xl border p-4 transition cursor-pointer ${
                  !n.read
                    ? 'bg-[#161616] border-white/25 shadow-lg'
                    : 'bg-[#121212] border-[#222222] hover:border-[#333333]'
                }`}
              >
                <div className="flex items-start gap-3.5">
                  <div
                    className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${
                      st === 'completed'
                        ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                        : st === 'under_review'
                        ? 'bg-amber-500/15 border-amber-500/30 text-amber-400'
                        : st === 'processing' || st === 'pending'
                        ? 'bg-sky-500/15 border-sky-500/30 text-sky-400'
                        : rejected
                        ? 'bg-rose-500/15 border-rose-500/30 text-rose-400'
                        : 'bg-[#1A1A1A] border-[#2C2C2C] text-zinc-300'
                    }`}
                  >
                    {st === 'completed' ? (
                      <CheckCircle2 className="w-5 h-5" />
                    ) : st === 'under_review' ? (
                      <ShieldAlert className="w-5 h-5" />
                    ) : st === 'processing' || st === 'pending' ? (
                      <Clock className="w-5 h-5" />
                    ) : rejected ? (
                      <XCircle className="w-5 h-5" />
                    ) : (
                      <AlertCircle className="w-5 h-5" />
                    )}
                  </div>

                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {!n.read && (
                          <span
                            className="w-2 h-2 rounded-full bg-[#E11D48] shrink-0"
                            title="Não lida"
                          />
                        )}
                        <h3 className="text-sm font-bold text-white truncate">{n.title}</h3>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {n.status && (
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border ${badgeStyle.bg} ${badgeStyle.text} ${badgeStyle.border}`}
                          >
                            {statusLabelPt(n.status)}
                          </span>
                        )}
                        <span className="text-[11px] text-zinc-500">
                          {formatDateTime(n.createdAt)}
                        </span>
                      </div>
                    </div>

                    <p className="text-xs text-zinc-300 leading-relaxed">{n.message}</p>

                    {hasTxMeta && (
                      <div className="rounded-xl bg-[#0D0D0D] border border-[#222222] px-3 py-2.5 grid sm:grid-cols-2 gap-x-4 gap-y-1.5 text-[11px]">
                        {typeof n.fiatAmount === 'number' && n.fiatAmount > 0 && n.fiatCurrency && (
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-zinc-500">Valor pago</span>
                            <span className="font-mono font-semibold text-white">
                              {n.fiatAmount.toFixed(2)} {n.fiatCurrency}
                            </span>
                          </div>
                        )}
                        {typeof n.cryptoAmount === 'number' && n.cryptoAmount > 0 && n.asset && (
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-zinc-500">
                              {st === 'completed' ? 'Creditado' : 'Cripto / Rede'}
                            </span>
                            <span className="font-mono font-semibold text-white">
                              {n.cryptoAmount} {n.asset}
                              {n.networkCode ? ` · ${n.networkCode}` : ''}
                            </span>
                          </div>
                        )}
                        {(n.transactionId || n.orderId) && (
                          <div className="flex items-center justify-between gap-2 sm:col-span-2">
                            <span className="text-zinc-500 shrink-0">ID Transação</span>
                            <span className="font-mono text-zinc-300 truncate">
                              {n.transactionId || n.orderId}
                            </span>
                          </div>
                        )}
                        {n.failureReason && (
                          <div className="flex items-center justify-between gap-2 sm:col-span-2">
                            <span className="text-zinc-500 shrink-0">Motivo</span>
                            <span className="text-rose-300 font-medium text-right break-words">
                              {n.failureReason}
                            </span>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      {!n.read && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void markNotificationRead(n.id);
                          }}
                          className="text-[11px] font-semibold text-zinc-300 hover:text-white underline underline-offset-2"
                        >
                          Marcar como lida
                        </button>
                      )}
                      {n.category === 'deposit' && onNavigate && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!n.read) void markNotificationRead(n.id);
                            onNavigate('wallets');
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-zinc-300 hover:text-white"
                        >
                          <Wallet className="w-3 h-3" />
                          <span>Ver Histórico / Carteiras</span>
                        </button>
                      )}
                      {rejected && n.provider === 'TRANSAK' && onNavigate && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!n.read) void markNotificationRead(n.id);
                            onNavigate('deposit');
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-white hover:text-zinc-200 underline underline-offset-2"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>Tentar novamente</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
