import React, { useState } from 'react';
import { CheckCircle2, Loader2, Webhook, AlertCircle } from 'lucide-react';
import { auth } from '../../lib/firebase';
import { useApp } from '../../contexts/AppContext';

interface RegisterWebhookResponse {
  ok?: boolean;
  environment?: string;
  webhookURL?: string;
  transakStatus?: number;
  methodUsed?: string;
  message?: string;
  error?: string;
  transakResponse?: unknown;
}

export const TransakWebhookPanel: React.FC = () => {
  const { user, profile, pushToast } = useApp();
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<RegisterWebhookResponse | null>(null);

  const currentEnv =
    String(import.meta.env.VITE_TRANSAK_ENV || 'STAGING').toUpperCase() === 'PRODUCTION'
      ? 'PRODUCTION'
      : 'STAGING';

  const handleActivateWebhook = async () => {
    if (loading) return;
    setLoading(true);
    setResult(null);

    try {
      const currentUser = auth.currentUser;
      const token = await currentUser?.getIdToken(true);
      if (!token) {
        const msg = 'Sessão de administrador não autenticada. Inicie sessão novamente e tente de novo.';
        setResult({ ok: false, error: msg });
        pushToast({ type: 'error', title: 'Erro de autenticação', description: msg });
        return;
      }

      const res = await fetch('/api/transak/register-webhook', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          environment: currentEnv,
          uid: currentUser?.uid || user?.uid || undefined,
          email: currentUser?.email || user?.email || profile?.email || undefined,
        }),
      });

      const rawText = await res.text();
      let payload: RegisterWebhookResponse = {};
      try {
        payload = rawText ? (JSON.parse(rawText) as RegisterWebhookResponse) : {};
      } catch {
        payload = { error: rawText || `Resposta inesperada (HTTP ${res.status})` };
      }

      if (!res.ok || !payload.ok) {
        const errMsg = payload.error || `Falha ao ativar webhook (HTTP ${res.status}).`;
        setResult({
          ok: false,
          environment: payload.environment || currentEnv,
          webhookURL: payload.webhookURL,
          transakStatus: payload.transakStatus ?? res.status,
          methodUsed: payload.methodUsed,
          error: errMsg,
          transakResponse: payload.transakResponse,
        });
        pushToast({
          type: 'error',
          title: 'Falha ao ativar Webhook Transak',
          description: errMsg,
        });
        return;
      }

      setResult({
        ok: true,
        environment: payload.environment || currentEnv,
        webhookURL: payload.webhookURL || 'https://usemoneypay.site/api/webhooks/transak',
        transakStatus: payload.transakStatus ?? res.status,
        methodUsed: payload.methodUsed,
        message: payload.message || 'Webhook Transak ativado com sucesso.',
      });
      pushToast({
        type: 'success',
        title: 'Webhook Transak ativado!',
        description: `${payload.webhookURL || 'https://usemoneypay.site/api/webhooks/transak'} (${payload.environment || currentEnv})`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro de rede ao ativar webhook.';
      setResult({ ok: false, error: msg });
      pushToast({ type: 'error', title: 'Erro ao ativar Webhook', description: msg });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Webhook className="w-4 h-4 text-emerald-600 shrink-0" />
            <h3 className="font-display text-sm font-bold text-[#0A192F] dark:text-white">
              Webhook Transak (Checkout Cartão)
            </h3>
            <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
              {currentEnv}
            </span>
          </div>
          <p className="text-xs text-slate-500">
            Regista o endpoint oficial <code className="font-mono text-[11px]">https://usemoneypay.site/api/webhooks/transak</code> na Transak Partner API v2 para crédito automático das compras por cartão.
          </p>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => void handleActivateWebhook()}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition disabled:opacity-50 shrink-0"
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>A ativar webhook...</span>
            </>
          ) : (
            <>
              <Webhook className="w-4 h-4" />
              <span>Ativar Webhook Transak</span>
            </>
          )}
        </button>
      </div>

      {result && (
        <div
          role="status"
          className={`rounded-xl p-3.5 text-xs border flex items-start gap-2.5 ${
            result.ok
              ? 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
              : 'bg-red-50 dark:bg-red-950/35 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
          }`}
        >
          {result.ok ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
          )}
          <div className="space-y-1 min-w-0 flex-1">
            <p className="font-bold break-words">
              {result.ok ? result.message : result.error}
            </p>
            {result.webhookURL && (
              <p className="font-mono text-[11px] opacity-90 break-all">
                URL: {result.webhookURL} · Ambiente: {result.environment || currentEnv}
                {result.transakStatus ? ` · HTTP ${result.transakStatus}` : ''}
                {result.methodUsed ? ` (${result.methodUsed})` : ''}
              </p>
            )}
            {!result.ok && result.transakResponse != null && (
              <pre className="mt-1 p-2 rounded-lg bg-black/10 dark:bg-black/30 font-mono text-[10px] whitespace-pre-wrap break-all">
                {typeof result.transakResponse === 'string'
                  ? result.transakResponse
                  : JSON.stringify(result.transakResponse, null, 2)}
              </pre>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
