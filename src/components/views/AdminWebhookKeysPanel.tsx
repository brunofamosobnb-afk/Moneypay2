import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Loader2,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';

interface WebhookKeyStatusResponse {
  ok: boolean;
  environment?: string;
  apiBaseOrigin?: string;
  jwks?: {
    ok: boolean;
    url: string;
    fetchedAt?: string;
    keys: Array<{ kid?: string; kty?: string; crv?: string; alg?: string; use?: string }>;
    error?: string;
  };
  localKey?: {
    configured: boolean;
    source: string;
    keyId?: string;
    expectedKeyId?: string;
    keyName?: string;
    fingerprintSha256?: string | null;
    keyPairMatchVerified?: boolean;
    publicJwks?: { keys: Array<Record<string, unknown>> } | null;
    envVarConfigured?: boolean;
  };
  remote?: {
    ok: boolean;
    endpoint: string;
    legacyEndpointNote?: string;
    keys: Array<Record<string, unknown>>;
    total: number;
    settings?: Record<string, unknown> | null;
    error?: string;
  };
  error?: string;
}

interface CryptoSelfTestReport {
  ok: boolean;
  testedAt: string;
  bitgoJwks: { ok: boolean; url: string; keyCount: number; kids: string[]; error?: string };
  localKey: { configured: boolean; keyId: string; source: string };
  tests: Array<{ id: string; label: string; ok: boolean; detail: string }>;
}

export const AdminWebhookKeysPanel: React.FC = () => {
  const { user, isSuperAdmin, hasPermission } = useApp();
  const canManage = isSuperAdmin || hasPermission('manage_custody') || hasPermission('manage_integrations');

  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<WebhookKeyStatusResponse | null>(null);
  const [selfTest, setSelfTest] = useState<CryptoSelfTestReport | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  // Admin OTP strictly in component state (cleared immediately after request, NEVER persisted)
  const [otpInput, setOtpInput] = useState('');
  const [newRotateKeyId, setNewRotateKeyId] = useState('');
  const [confirmReplacementId, setConfirmReplacementId] = useState('');

  const authHeaders = async () => {
    if (!user) throw new Error('Sessão não iniciada.');
    const token = await user.getIdToken();
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    };
  };

  const handleLoadStatus = async () => {
    setLoading(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/custody/bitgo/webhook-keys/status', {
        method: 'GET',
        headers: await authHeaders(),
      });
      const data = (await res.json()) as WebhookKeyStatusResponse;
      setStatus(data);
    } catch {
      setFeedback({ ok: false, message: 'Não foi possível consultar o estado das Webhook Signing Keys no servidor.' });
    } finally {
      setLoading(false);
    }
  };

  const handleGenerateKey = async () => {
    if (!canManage) return;
    setLoading(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/custody/bitgo/webhook-keys/generate', {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify({
          keyId: 'money-pay-webhook-v1',
          keyName: 'MONEY PAY Test Webhook Key',
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        keyId?: string;
        fingerprintSha256?: string;
        persistenceWarning?: string;
        error?: string;
      };
      if (data.ok) {
        setFeedback({
          ok: true,
          message: `Par Ed25519 gerado no servidor (kid: ${data.keyId}, fingerprint: ${data.fingerprintSha256}). ${data.persistenceWarning || ''}`,
        });
        await handleLoadStatus();
      } else {
        setFeedback({ ok: false, message: data.error || 'Falha ao gerar chave Ed25519.' });
      }
    } catch {
      setFeedback({ ok: false, message: 'Erro de comunicação ao gerar chave Ed25519.' });
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async () => {
    if (!canManage) return;
    const otp = otpInput.trim();
    if (!otp) {
      setFeedback({ ok: false, message: 'Introduz o código temporário X-BitGo-OTP para registar a chave na BitGo Test.' });
      return;
    }
    setLoading(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/custody/bitgo/webhook-keys/register', {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify({ otp, keyName: 'MONEY PAY Test Webhook Key' }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      setOtpInput(''); // Clear OTP immediately
      if (data.ok) {
        setFeedback({ ok: true, message: 'Chave pública registada com sucesso na BitGo Test.' });
        await handleLoadStatus();
      } else {
        setFeedback({ ok: false, message: data.error || 'BitGo Test recusou o registo da chave.' });
      }
    } catch {
      setOtpInput('');
      setFeedback({ ok: false, message: 'Erro de rede ao registar chave na BitGo Test.' });
    } finally {
      setLoading(false);
    }
  };

  const handleSetSigningEnabled = async (nextEnabled: boolean) => {
    if (!canManage) return;
    setLoading(true);
    setFeedback(null);
    try {
      const otp = otpInput.trim();
      const res = await fetch('/api/custody/bitgo/webhook-keys/settings', {
        method: 'PUT',
        headers: await authHeaders(),
        body: JSON.stringify({ signingEnabled: nextEnabled, otp: otp || undefined }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        settings?: Record<string, unknown> | null;
        error?: string;
      };
      setOtpInput('');
      if (data.ok) {
        setFeedback({
          ok: true,
          message: `signingEnabled atualizado para ${nextEnabled ? 'ENABLED' : 'DISABLED'} na BitGo Test.`,
        });
        await handleLoadStatus();
      } else {
        setFeedback({
          ok: false,
          message: data.error || 'BitGo Test recusou a alteração de signingEnabled.',
        });
      }
    } catch {
      setOtpInput('');
      setFeedback({ ok: false, message: 'Erro de rede ao atualizar signingEnabled.' });
    } finally {
      setLoading(false);
    }
  };

  const handleRotate = async () => {
    if (!canManage) return;
    const otp = otpInput.trim();
    if (!otp) {
      setFeedback({ ok: false, message: 'Introduz o código X-BitGo-OTP para rodar a chave.' });
      return;
    }
    setLoading(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/custody/bitgo/webhook-keys/rotate', {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify({
          otp,
          newKeyId: newRotateKeyId.trim() || undefined,
          keyName: 'MONEY PAY Test Webhook Key',
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        rotatedToKeyId?: string;
        registration?: { error?: string };
        error?: string;
      };
      setOtpInput('');
      if (data.ok) {
        setNewRotateKeyId('');
        setFeedback({
          ok: true,
          message: `Nova chave ${data.rotatedToKeyId} registada. A chave anterior permanece ativa até confirmação.`,
        });
        await handleLoadStatus();
      } else {
        setFeedback({
          ok: false,
          message: data.registration?.error || data.error || 'Falha ao rodar chave na BitGo Test.',
        });
      }
    } catch {
      setOtpInput('');
      setFeedback({ ok: false, message: 'Erro ao rodar chave na BitGo Test.' });
    } finally {
      setLoading(false);
    }
  };

  const handleRevoke = async (oldKeyId: string) => {
    if (!canManage) return;
    const otp = otpInput.trim();
    if (!otp || !confirmReplacementId.trim()) {
      setFeedback({
        ok: false,
        message: 'Para revogar uma chave antiga, indique o ID da nova chave ativa confirmada e o código X-BitGo-OTP.',
      });
      return;
    }
    setLoading(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/custody/bitgo/webhook-keys/${encodeURIComponent(oldKeyId)}`, {
        method: 'DELETE',
        headers: await authHeaders(),
        body: JSON.stringify({ otp, confirmNewKeyId: confirmReplacementId.trim() }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      setOtpInput('');
      if (data.ok) {
        setFeedback({ ok: true, message: `Chave antiga ${oldKeyId} revogada na BitGo Test.` });
        await handleLoadStatus();
      } else {
        setFeedback({ ok: false, message: data.error || 'Revogação recusada.' });
      }
    } catch {
      setOtpInput('');
      setFeedback({ ok: false, message: 'Erro ao revogar chave na BitGo Test.' });
    } finally {
      setLoading(false);
    }
  };

  const handleSelfTest = async () => {
    setLoading(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/custody/bitgo/webhook-keys/verify-self-test', {
        method: 'POST',
        headers: await authHeaders(),
      });
      const data = (await res.json()) as CryptoSelfTestReport;
      setSelfTest(data);
    } catch {
      setFeedback({ ok: false, message: 'Erro ao executar teste criptográfico no backend.' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h3 className="font-display text-base font-bold flex items-center gap-2 text-[#0A192F] dark:text-white">
            <KeyRound className="w-5 h-5 text-emerald-600" />
            Webhook Signing Keys (BitGo Test — Ed25519 / JWKS)
          </h3>
          <p className="text-xs text-slate-500 mt-1 max-w-2xl leading-relaxed">
            Assinatura assimétrica para <strong>Policy Webhooks</strong> exclusivamente em{' '}
            <span className="font-mono">https://app.bitgo-test.com</span> (distinta de <em>Webhook Secrets</em> HMAC-SHA256).
            A chave privada Ed25519 nunca sai do servidor nem é enviada ao browser ou Firestore.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => void handleLoadStatus()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            Consultar estado
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void handleSelfTest()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Testar JWT / SHA-256
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-lg border p-3 text-xs flex items-start gap-2 ${
            feedback.ok
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-900 dark:text-emerald-200'
              : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-900 dark:text-red-200'
          }`}
        >
          {feedback.ok ? <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" /> : <XCircle className="w-4 h-4 shrink-0 mt-0.5" />}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Status Cards */}
      {status && (
        <div className="grid md:grid-cols-3 gap-3 text-xs">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07111F] p-3.5 space-y-1">
            <p className="font-semibold text-[#0A192F] dark:text-white">JWKS oficial BitGo Test</p>
            <p className={status.jwks?.ok ? 'text-emerald-600 font-bold' : 'text-red-600 font-bold'}>
              {status.jwks?.ok ? `Ativo (${status.jwks.keys.length} chave)` : 'Erro ao obter'}
            </p>
            <p className="font-mono text-[10px] text-slate-500 break-all">{status.jwks?.url}</p>
            {status.jwks?.keys?.[0] && (
              <p className="font-mono text-[10px] text-slate-500">
                kid: {status.jwks.keys[0].kid} ({status.jwks.keys[0].alg})
              </p>
            )}
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07111F] p-3.5 space-y-1">
            <p className="font-semibold text-[#0A192F] dark:text-white">Chave Ed25519 MONEY PAY</p>
            <p className={status.localKey?.configured ? 'text-emerald-600 font-bold' : 'text-amber-600 font-bold'}>
              {status.localKey?.configured
                ? `Configurada (${status.localKey.source === 'env' ? 'Secret ENV' : 'Memória do servidor'})`
                : 'Ainda não gerada'}
            </p>
            <p className="font-mono text-[10px] text-slate-500">
              kid: {status.localKey?.keyId || status.localKey?.expectedKeyId}
            </p>
            {status.localKey?.fingerprintSha256 && (
              <p className="font-mono text-[10px] text-slate-500">
                fp: {status.localKey.fingerprintSha256}
              </p>
            )}
            {status.localKey?.configured && (
              <p className={`text-[10px] font-semibold ${status.localKey.keyPairMatchVerified ? 'text-emerald-600' : 'text-red-600'}`}>
                Par privado/JWKS: {status.localKey.keyPairMatchVerified ? 'Correspondência confirmada' : 'Falha na validação'}
              </p>
            )}
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07111F] p-3.5 space-y-1">
            <p className="font-semibold text-[#0A192F] dark:text-white">Registo BitGo Policy API</p>
            <p className={status.remote?.ok ? 'text-emerald-600 font-bold' : 'text-red-600 font-bold'}>
              {status.remote?.ok ? `${status.remote.total} chave(s) registada(s)` : 'Erro de consulta'}
            </p>
            <p className="text-[11px] text-slate-500">
              Signing:{' '}
              <strong>
                {status.remote?.settings ? String((status.remote.settings as { status?: string }).status || 'DESCONHECIDO') : '—'}
              </strong>{' '}
              (signingEnabled:{' '}
              <strong>
                {status.remote?.settings ? String(Boolean((status.remote.settings as { signingEnabled?: boolean }).signingEnabled)) : '—'}
              </strong>)
            </p>
            <p className="font-mono text-[10px] text-slate-500 break-all">
              /api/policy/v1/enterprises/.../webhooks/keys
            </p>
          </div>
        </div>
      )}

      {status?.remote?.legacyEndpointNote && (
        <div className="rounded-lg bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-300 flex items-start gap-2">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{status.remote.legacyEndpointNote}</span>
        </div>
      )}

      {/* Key Generation, Registration, Rotation & Revocation Controls */}
      {canManage && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => void handleGenerateKey()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold disabled:opacity-50"
            >
              <KeyRound className="w-3.5 h-3.5" />
              Gerar chave Ed25519 (money-pay-webhook-v1)
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void handleSetSigningEnabled(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-emerald-400 text-emerald-800 dark:text-emerald-300 font-semibold hover:bg-emerald-50 dark:hover:bg-emerald-950/30 disabled:opacity-50"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Ativar signingEnabled
            </button>
          </div>

          <div className="grid sm:grid-cols-12 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <input
              type="password"
              autoComplete="one-time-code"
              value={otpInput}
              onChange={(e) => setOtpInput(e.target.value)}
              placeholder="X-BitGo-OTP (6 dígitos — nunca guardado)"
              className="sm:col-span-4 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono"
            />
            <button
              type="button"
              disabled={loading || !otpInput.trim()}
              onClick={() => void handleRegister()}
              className="sm:col-span-3 px-3 py-2 rounded-lg bg-[#0A192F] dark:bg-sky-600 text-white font-semibold disabled:opacity-50"
            >
              Registar na BitGo Test
            </button>
            <input
              type="text"
              value={newRotateKeyId}
              onChange={(e) => setNewRotateKeyId(e.target.value)}
              placeholder="Novo keyId para rotação (opcional)"
              className="sm:col-span-3 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono"
            />
            <button
              type="button"
              disabled={loading || !otpInput.trim()}
              onClick={() => void handleRotate()}
              className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg border border-amber-400 text-amber-800 dark:text-amber-300 font-semibold hover:bg-amber-50 dark:hover:bg-amber-950/30 disabled:opacity-50"
            >
              <RotateCw className="w-3.5 h-3.5" />
              Rodar
            </button>
          </div>

          {status?.remote?.keys && status.remote.keys.length > 0 && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-[#0A192F] dark:text-white">Chaves registadas na BitGo Test</p>
                <input
                  type="text"
                  value={confirmReplacementId}
                  onChange={(e) => setConfirmReplacementId(e.target.value)}
                  placeholder="ID da nova chave ativa p/ revogar antiga"
                  className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono text-[11px]"
                />
              </div>
              {status.remote.keys.map((k, idx) => {
                const kid = String(k.id || k.keyId || k.kid || `key-${idx}`);
                return (
                  <div key={kid} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 dark:bg-[#07111F] px-3 py-2">
                    <div className="min-w-0 font-mono text-[11px]">
                      <span className="font-bold text-[#0A192F] dark:text-white">{kid}</span> · {String(k.keyName || '—')} ·{' '}
                      <span className="text-emerald-600">{String(k.status || 'ACTIVE')}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRevoke(kid)}
                      disabled={loading || !otpInput.trim() || !confirmReplacementId.trim()}
                      className="p-1.5 rounded text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-40"
                      title="Revogar chave antiga (exige nova chave confirmada + OTP)"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Crypto Self-Test Report */}
      {selfTest && (
        <div className="space-y-2 text-xs">
          <p className="font-semibold text-[#0A192F] dark:text-white">
            Relatório de validação criptográfica ({selfTest.ok ? 'APROVADO' : 'ATENÇÃO'})
          </p>
          <div className="grid sm:grid-cols-2 gap-1.5">
            <div className="rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 px-3 py-2 flex items-start gap-2">
              {selfTest.bitgoJwks.ok ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <XCircle className="w-3.5 h-3.5 text-red-600 shrink-0 mt-0.5" />
              )}
              <div>
                <p className="font-semibold">JWKS oficial BitGo Test</p>
                <p className="text-[11px] text-slate-500">
                  {selfTest.bitgoJwks.ok
                    ? `${selfTest.bitgoJwks.keyCount} chave(s) pública(s): ${selfTest.bitgoJwks.kids.join(', ')}`
                    : selfTest.bitgoJwks.error}
                </p>
              </div>
            </div>
            {selfTest.tests.map((t) => (
              <div
                key={t.id}
                className="rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 px-3 py-2 flex items-start gap-2"
              >
                {t.ok ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="w-3.5 h-3.5 text-red-600 shrink-0 mt-0.5" />
                )}
                <div>
                  <p className="font-semibold">{t.label}</p>
                  <p className="text-[11px] text-slate-500">{t.detail}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
