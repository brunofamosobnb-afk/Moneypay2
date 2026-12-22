import React, { useEffect, useState } from 'react';
import { AlertCircle, MonitorSmartphone, ShieldCheck, Trash2, Upload, CheckCircle2 } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { LanguageCode } from '../../types';
import { formatDateTime, statusLabelPt } from '../../lib/format';
import { PWAInstallButton } from '../BrandMark';

export const AccountSecurityView: React.FC = () => {
  const {
    profile,
    user,
    sessions,
    theme,
    toggleTheme,
    updateAccountProfile,
    submitKyc,
    revokeSession,
  } = useApp();

  const [fullName, setFullName] = useState(profile?.fullName || '');
  const [phone, setPhone] = useState(profile?.phone || '');
  const [dateOfBirth, setDateOfBirth] = useState(profile?.dateOfBirth || '');
  const [country, setCountry] = useState(profile?.country || 'Angola');
  const [twoFactor, setTwoFactor] = useState(Boolean(profile?.twoFactorEnabled));
  const [preferredLang, setPreferredLang] = useState<LanguageCode>(profile?.preferredLang || 'pt');

  // KYC form (3 required image files + previews + error state)
  const [kycFullName, setKycFullName] = useState(profile?.fullName || '');
  const [kycDob, setKycDob] = useState(profile?.dateOfBirth || '');
  const [kycCountry, setKycCountry] = useState(profile?.country || 'Angola');
  const [docType, setDocType] = useState(profile?.kycDocumentType || 'Bilhete de Identidade (BI)');
  const [docNumber, setDocNumber] = useState(profile?.kycDocumentNumber || '');
  const [frontFile, setFrontFile] = useState<File | null>(null);
  const [backFile, setBackFile] = useState<File | null>(null);
  const [selfieFile, setSelfieFile] = useState<File | null>(null);

  const [frontPreview, setFrontPreview] = useState<string>(profile?.kycFrontUrl || '');
  const [backPreview, setBackPreview] = useState<string>(profile?.kycBackUrl || '');
  const [selfiePreview, setSelfiePreview] = useState<string>(profile?.kycSelfieUrl || '');

  const [selfieConfirmed, setSelfieConfirmed] = useState(Boolean(profile?.kycSelfieConfirmed));
  const [saving, setSaving] = useState(false);
  const [kycSubmitting, setKycSubmitting] = useState(false);
  const [kycProgress, setKycProgress] = useState<string | null>(null);
  const [kycError, setKycError] = useState<string | null>(null);
  const [kycSuccess, setKycSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (profile) {
      setFullName(profile.fullName);
      setPhone(profile.phone);
      setDateOfBirth(profile.dateOfBirth || '');
      setCountry(profile.country || 'Angola');
      setTwoFactor(profile.twoFactorEnabled);
      setPreferredLang(profile.preferredLang);
      setKycFullName(profile.fullName);
      if (profile.dateOfBirth) setKycDob(profile.dateOfBirth);
      if (profile.country) setKycCountry(profile.country);
      if (profile.kycDocumentType) setDocType(profile.kycDocumentType);
      if (profile.kycDocumentNumber) setDocNumber(profile.kycDocumentNumber);
      if (profile.kycFrontUrl && !frontPreview) setFrontPreview(profile.kycFrontUrl);
      if (profile.kycBackUrl && !backPreview) setBackPreview(profile.kycBackUrl);
      if (profile.kycSelfieUrl && !selfiePreview) setSelfiePreview(profile.kycSelfieUrl);
      setSelfieConfirmed(Boolean(profile.kycSelfieConfirmed));
    }
  }, [profile]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateAccountProfile({
        fullName,
        phone,
        dateOfBirth,
        country,
        twoFactorEnabled: twoFactor,
        preferredLang,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleFrontChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setFrontFile(file);
      setFrontPreview(URL.createObjectURL(file));
    }
  };

  const handleBackChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setBackFile(file);
      setBackPreview(URL.createObjectURL(file));
    }
  };

  const handleSelfieChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setSelfieFile(file);
      setSelfiePreview(URL.createObjectURL(file));
    }
  };

  const handleKyc = async (e: React.FormEvent) => {
    e.preventDefault();
    setKycError(null);
    setKycSuccess(null);

    if (!frontFile && !frontPreview) {
      setKycError('Por favor, carrega a fotografia da frente do documento.');
      return;
    }
    if (!backFile && !backPreview) {
      setKycError('Por favor, carrega a fotografia do verso do documento.');
      return;
    }
    if (!selfieFile && !selfiePreview) {
      setKycError('Por favor, carrega a selfie do titular com o documento.');
      return;
    }
    if (!selfieConfirmed) {
      setKycError('Por favor, confirma que as fotografias submetidas são genuínas.');
      return;
    }

    setKycSubmitting(true);
    setKycProgress('A preparar envio das fotografias...');
    try {
      await submitKyc({
        fullName: kycFullName,
        dateOfBirth: kycDob,
        country: kycCountry,
        docType,
        docNumber,
        frontFile,
        backFile,
        selfieFile,
        selfieConfirmed,
        onProgress: (stage) => setKycProgress(stage),
      });
      setKycSuccess('Documentos e fotografias KYC enviados com sucesso para análise.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao submeter verificação KYC.';
      setKycError(msg);
    } finally {
      setKycSubmitting(false);
      setKycProgress(null);
    }
  };

  const kycState = profile?.kycStatus || 'unverified';

  return (
    <div className="grid lg:grid-cols-12 gap-6">
      <div className="lg:col-span-7 space-y-6">
        {/* Profile Settings */}
        <section className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6">
          <h1 className="font-display text-lg font-bold text-[#0A192F] dark:text-white">
            Perfil pessoal e preferências
          </h1>
          <form onSubmit={(e) => void handleSaveProfile(e)} className="mt-5 space-y-4">
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Nome completo
                </label>
                <input
                  required
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Telefone
                </label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+244 9XX XXX XXX"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-sm"
                />
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Email (verificado: {user?.emailVerified ? 'Sim' : 'Não'})
                </label>
                <input
                  disabled
                  type="email"
                  value={profile?.email || user?.email || ''}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#050C17] text-sm text-slate-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Idioma padrão
                </label>
                <select
                  value={preferredLang}
                  onChange={(e) => setPreferredLang(e.target.value as LanguageCode)}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-sm"
                >
                  <option value="pt">Português</option>
                  <option value="en">English</option>
                </select>
              </div>
            </div>

            <label className="flex items-start gap-3 p-3.5 rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={twoFactor}
                onChange={(e) => setTwoFactor(e.target.checked)}
                className="mt-1 accent-emerald-600"
              />
              <div>
                <p className="text-sm font-medium text-[#0A192F] dark:text-white">
                  Autenticação de dois fatores (2FA)
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Ativa a sinalização de segurança reforçada na conta.
                </p>
              </div>
            </label>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2.5 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white text-sm font-semibold hover:opacity-90 transition"
              >
                {saving ? 'A guardar...' : 'Guardar alterações'}
              </button>
              <button
                type="button"
                onClick={toggleTheme}
                className="px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
              >
                Alternar para tema {theme === 'dark' ? 'claro' : 'escuro'}
              </button>
              <PWAInstallButton label="Instalar MONEY PAY" />
            </div>
          </form>
        </section>

        {/* Enhanced KYC with Cloudinary 3 Photos */}
        <section className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-emerald-600" />
              <h2 className="font-display text-base font-semibold text-[#0A192F] dark:text-white">
                Verificação de identidade (KYC / AML)
              </h2>
            </div>
            <span
              className={`text-xs font-semibold ${
                kycState === 'verified'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : kycState === 'rejected'
                  ? 'text-red-500'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              Estado: {statusLabelPt(kycState)}
            </span>
          </div>

          <p className="text-xs text-slate-500 mt-2">
            Carrega as 3 fotografias exigidas (Frente, Verso e Selfie com Documento) para desbloquear o Cartão Digital MONEY PAY.
          </p>

          {kycError && (
            <div className="mt-4 p-3 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-500" />
              <span>{kycError}</span>
            </div>
          )}

          {kycSuccess && (
            <div className="mt-4 p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300 text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-500" />
              <span>{kycSuccess}</span>
            </div>
          )}

          <form onSubmit={(e) => void handleKyc(e)} className="mt-4 grid sm:grid-cols-2 gap-3.5">
            <div className="sm:col-span-2">
              <label className="block text-xs text-slate-500 mb-1">Nome completo (conforme documento)</label>
              <input
                required
                type="text"
                value={kycFullName}
                onChange={(e) => setKycFullName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-sm"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-500 mb-1">Data de nascimento</label>
              <input
                required
                type="date"
                value={kycDob}
                onChange={(e) => setKycDob(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-sm"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-500 mb-1">País de residência</label>
              <input
                required
                type="text"
                value={kycCountry}
                onChange={(e) => setKycCountry(e.target.value)}
                placeholder="Ex: Angola"
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-sm"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-500 mb-1">Tipo de documento</label>
              <select
                value={docType}
                onChange={(e) => setDocType(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-sm"
              >
                <option>Bilhete de Identidade (BI)</option>
                <option>Passaporte</option>
                <option>Cartão de Cidadão</option>
                <option>Título de Residência</option>
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-500 mb-1">Número do documento</label>
              <input
                required
                type="text"
                value={docNumber}
                onChange={(e) => setDocNumber(e.target.value)}
                placeholder="Ex: 001234567LA012"
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-sm font-mono"
              />
            </div>

            {/* 3 Photos Upload Section */}
            <div className="sm:col-span-2 grid sm:grid-cols-3 gap-3 pt-2">
              {/* Front Photo */}
              <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07111F] space-y-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  1. Frente do Documento *
                </label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleFrontChange}
                  className="w-full text-[11px] text-slate-500 file:mr-2 file:py-1 file:px-2.5 file:rounded file:border-0 file:bg-emerald-500/10 file:text-emerald-600 file:font-semibold"
                />
                {frontPreview ? (
                  <div className="relative h-28 rounded-lg overflow-hidden border border-slate-300 dark:border-slate-700 bg-black/20">
                    <img src={frontPreview} alt="Frente do Documento" className="w-full h-full object-cover" />
                  </div>
                ) : (
                  <div className="h-28 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 flex items-center justify-center text-xs text-slate-400">
                    Sem imagem
                  </div>
                )}
              </div>

              {/* Back Photo */}
              <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07111F] space-y-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  2. Verso do Documento *
                </label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleBackChange}
                  className="w-full text-[11px] text-slate-500 file:mr-2 file:py-1 file:px-2.5 file:rounded file:border-0 file:bg-emerald-500/10 file:text-emerald-600 file:font-semibold"
                />
                {backPreview ? (
                  <div className="relative h-28 rounded-lg overflow-hidden border border-slate-300 dark:border-slate-700 bg-black/20">
                    <img src={backPreview} alt="Verso do Documento" className="w-full h-full object-cover" />
                  </div>
                ) : (
                  <div className="h-28 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 flex items-center justify-center text-xs text-slate-400">
                    Sem imagem
                  </div>
                )}
              </div>

              {/* Selfie with Document */}
              <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07111F] space-y-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  3. Selfie c/ Documento *
                </label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleSelfieChange}
                  className="w-full text-[11px] text-slate-500 file:mr-2 file:py-1 file:px-2.5 file:rounded file:border-0 file:bg-emerald-500/10 file:text-emerald-600 file:font-semibold"
                />
                {selfiePreview ? (
                  <div className="relative h-28 rounded-lg overflow-hidden border border-slate-300 dark:border-slate-700 bg-black/20">
                    <img src={selfiePreview} alt="Selfie com Documento" className="w-full h-full object-cover" />
                  </div>
                ) : (
                  <div className="h-28 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 flex items-center justify-center text-xs text-slate-400">
                    Sem imagem
                  </div>
                )}
              </div>
            </div>

            <label className="sm:col-span-2 flex items-start gap-2.5 p-3 rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 cursor-pointer text-xs mt-2">
              <input
                type="checkbox"
                checked={selfieConfirmed}
                onChange={(e) => setSelfieConfirmed(e.target.checked)}
                className="mt-0.5 accent-emerald-600"
              />
              <span className="text-slate-600 dark:text-slate-300">
                Confirmo que as fotografias submetidas são genuínas, legíveis e pertencem ao titular da conta MONEY PAY.
              </span>
            </label>

            <button
              type="submit"
              disabled={kycSubmitting}
              className="sm:col-span-2 py-3 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white text-sm font-semibold hover:opacity-90 transition flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {kycSubmitting ? (
                <>
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  <span>{kycProgress || 'A enviar fotografias para o Cloudinary...'}</span>
                </>
              ) : (
                <>
                  <Upload className="w-4 h-4" />
                  <span>Submeter verificação KYC com 3 fotos</span>
                </>
              )}
            </button>
          </form>
        </section>
      </div>

      {/* Active Sessions */}
      <div className="lg:col-span-5">
        <section className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6">
          <div className="flex items-center gap-2 mb-4">
            <MonitorSmartphone className="w-4 h-4 text-emerald-600" />
            <h2 className="font-display text-base font-semibold text-[#0A192F] dark:text-white">
              Dispositivos e sessões ativas
            </h2>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {sessions.length === 0 ? (
              <p className="text-xs text-slate-500">Nenhuma sessão adicional registada.</p>
            ) : (
              sessions.map((s) => (
                <div key={s.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-[#0A192F] dark:text-white">
                      {s.device} · {s.browser}
                    </p>
                    <p className="text-xs text-slate-500">
                      {formatDateTime(s.lastActiveAt || s.createdAt)} · {s.environment}
                    </p>
                  </div>
                  <button
                    onClick={() => void revokeSession(s.id)}
                    aria-label="Encerrar sessão"
                    className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 transition"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
