import React, { useState } from 'react';
import { CheckCircle2, Loader2, Webhook, AlertCircle } from 'lucide-react';
import { auth } from '../../lib/firebase';
import { useApp } from '../../contexts/AppContext';

interface RegisterWebhookResult {
  ok: boolean;
  environment: string;
  webhookURL: string;
  status: number;
  summary: string;
  detailsText: string;
}

function toSafeString(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value.trim() || fallback;
  if (value == null) return fallback;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (typeof obj.message === 'string' && obj.message.trim()) return obj.message.trim();
    if (typeof obj.error === 'string' && obj.error.trim()) return obj.error.trim();
    if (obj.error && typeof obj.error === 'object') {
      const nestedMsg = (obj.error as Record<string, unknown>).message;
      if (typeof nestedMsg === 'string' && nestedMsg.trim()) return nestedMsg.trim();
    }
    try {
      return JSON.stringify(value);
    } catch {
      return fallback || String(value);
    }
  }
  return String(value);
}

function formatDetailsString(details: unknown, fallbackPayload: unknown): string {
  const source = details !== undefined && details !== null ? details : fallbackPayload;
  if (typeof source === 'string') {
    const trimmed = source.trim();
    if (!trimmed) return '{}';
    try {
      return JSON.stringify(JSON.parse(trimmed), null, 2);
    } catch {
      return trimmed;
    }
  }
  try {
    return JSON.stringify(source ?? {}, null, 2);
  } catch {
    return String(source ?? '');
  }
}

export const TransakWebhookPanel: React.FC = () => {
  const { user, profile, pushToast } = useApp();
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<RegisterWebhookResult | null>(null);

  const currentEnv =
    String(import.meta.env.VITE_TRANSAK_ENV || 'STAGING').toUpperCase() === 'PRODUCTION'
      ? 'PRODUCTION'
      : 'STAGING';

  const webhookURL = 'https://usemoneypay.site/api/webhooks/transak';

  const handleRegisterWebhook = async () => {
    if (loading) return;
    setLoading(true);
    setResult(null);

    try {
      const currentUser = auth.currentUser;
      const token = await currentUser?.getIdToken(true);
      if (!token) {
        const msg = 'Sessão de administrador não autenticada. Inicie sessão novamente e tente de novo.';
        setResult({
          ok: false,
          environment: currentEnv,
          webhookURL,
          status: 401,
          summary: msg,
          detailsText: JSON.stringify({ error: msg }, null, 2),
        });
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
      let payload: unknown;
      try {
        payload = rawText ? JSON.parse(rawText) : {};
      } catch {
        payload = { rawResponse: rawText || `HTTP ${res.status}` };
      }

      const payloadObj =
        payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : undefined;
      const detailsText = formatDetailsString(payloadObj?.details, payload);
      const serverMessage = toSafeString(
        payloadObj?.message !== undefined ? payloadObj.message : payloadObj?.error,
        '',
      );

      const isFailure =
        !res.ok || payloadObj?.success === false || payloadObj?.ok === false;
      if (isFailure) {
        const errMsg = toSafeString(
          serverMessage || payloadObj?.error || payload,
          `Falha ao registar webhook (HTTP ${res.status}).`,
        );
        setResult({
          ok: false,
          environment: currentEnv,
          webhookURL,
          status: res.status,
          summary: errMsg,
          detailsText,
        });
        pushToast({
          type: 'error',
          title: `Falha ao registar Webhook Transak (HTTP ${res.status})`,
          description: errMsg.length > 260 ? `${errMsg.slice(0, 260)}...` : errMsg,
        });
        return;
      }

      const okMsg = toSafeString(
        serverMessage,
        `Webhook registado com sucesso na Transak (${currentEnv} · HTTP ${res.status}).`,
      );
      setResult({
        ok: true,
        environment: currentEnv,
        webhookURL,
        status: res.status,
        summary: okMsg,
        detailsText,
      });
      pushToast({
        type: 'success',
        title: `Webhook registado na Transak (HTTP ${res.status})`,
        description: okMsg.length > 260 ? `${okMsg.slice(0, 260)}...` : okMsg,
      });
    } catch (err) {
      const msg = toSafeString(err, 'Erro de rede ao registar webhook.');
      setResult({
        ok: false,
        environment: currentEnv,
        webhookURL,
        status: 0,
        summary: msg,
        detailsText: formatDetailsString({ error: msg }, null),
      });
      pushToast({ type: 'error', title: 'Erro ao registar Webhook', description: msg });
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
            Regista o endpoint oficial <code className="font-mono text-[11px]">{webhookURL}</code> na Transak (POST <code className="font-mono text-[11px]">/api/v2/partner/update-webhook</code>) para crédito automático das compras por cartão.
          </p>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => void handleRegisterWebhook()}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition disabled:opacity-50 shrink-0"
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>A registar webhook...</span>
            </>
          ) : (
            <>
              <Webhook className="w-4 h-4" />
              <span>Registar Webhook na Transak</span>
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
          <div className="space-y-1.5 min-w-0 flex-1">
            <p className="font-bold break-words">{toSafeString(result.summary)}</p>
            <p className="font-mono text-[11px] opacity-90 break-all">
              URL: {result.webhookURL} · Ambiente: {result.environment}
              {result.status ? ` · HTTP ${result.status}` : ''}
            </p>
            <pre className="mt-1 p-2.5 rounded-lg bg-black/10 dark:bg-black/30 font-mono text-[10px] whitespace-pre-wrap break-all max-h-60 overflow-y-auto">
              {toSafeString(result.detailsText)}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};
