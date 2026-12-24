import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  FileText,
  KeyRound,
  LifeBuoy,
  Lock,
  MonitorSmartphone,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { AppView, LanguageCode } from '../../types';
import { formatDateTime, statusLabelPt } from '../../lib/format';
import { InstallAppBanner } from '../InstallAppBanner';
import { useLegalNav } from '../LegalDocumentsView';

interface AccountSecurityViewProps {
  onNavigate?: (view: AppView) => void;
  onBack?: () => void;
}

export const AccountSecurityView: React.FC<AccountSecurityViewProps> = ({ onNavigate, onBack }) => {
  const {
    profile,
    user,
    sessions,
    theme,
    toggleTheme,
    updateAccountProfile,
    submitKyc,
    revokeSession,
    setTransactionPin,
  } = useApp();
  const { openLegalDoc } = useLegalNav();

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

  // 6-digit Transaction PIN state
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [pinSaving, setPinSaving] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinSaved, setPinSaved] = useState(false);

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

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError(null);
    setPinSaved(false);
    if (!/^[0-9]{6}$/.test(newPin)) {
      setPinError('O PIN deve conter exatamente 6 dígitos numéricos.');
      return;
    }
    if (newPin !== confirmPin) {
      setPinError('Os dois PINs não coincidem.');
      return;
    }
    setPinSaving(true);
    try {
      const res = await setTransactionPin(newPin);
      if (!res.ok) {
        setPinError(res.error || 'Erro ao guardar PIN.');
      } else {
        setNewPin('');
        setConfirmPin('');
        setPinSaved(true);
      }
    } finally {
      setPinSaving(false);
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

  useEffect(() => {
    if (kycState === 'rejected' || kycState === 'additional_docs' || kycState === 'unverified') {
      setKycSuccess(null);
    }
  }, [kycState]);

  const isKycPending = kycState === 'pending' || (Boolean(kycSuccess) && kycState !== 'rejected' && kycState !== 'additional_docs');
  const isKycApproved = kycState === 'verified' || kycState === 'approved';

  return (
    <div className="grid lg:grid-cols-12 gap-6">
      <div className="lg:col-span-7 space-y-6">
        {/* Profile Settings */}
        <section className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6">
          <div className="flex items-center gap-3">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="w-9 h-9 rounded-full bg-slate-100 dark:bg-[#141414] hover:bg-slate-200 dark:hover:bg-[#1E1E1E] border border-slate-200 dark:border-[#2A2A2A] flex items-center justify-center text-slate-700 dark:text-zinc-200 transition shrink-0"
                aria-label="Voltar"
                title="Voltar"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <h1 className="font-display text-lg font-bold text-[#0A192F] dark:text-white">
              Perfil pessoal e preferências
            </h1>
          </div>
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
            </div>
          </form>
        </section>

        <InstallAppBanner variant="account" />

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
                isKycApproved
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : kycState === 'rejected'
                  ? 'text-red-500'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              Estado: {statusLabelPt(kycState)}
            </span>
          </div>

          {kycError && (
            <div className="mt-4 p-3 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-500" />
              <span>{kycError}</span>
            </div>
          )}

          {/* 1. KYC PENDENTE (Formulário e uploads totalmente ocultos) */}
          {isKycPending ? (
            <div className="mt-5 p-6 rounded-2xl bg-amber-500/5 dark:bg-amber-950/20 border border-amber-500/30 text-center space-y-4">
              <div className="w-14 h-14 mx-auto rounded-full bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-600 dark:text-amber-400">
                <Clock className="w-7 h-7" />
              </div>
              <div className="space-y-1.5">
                <h3 className="font-display text-lg font-bold text-[#0A192F] dark:text-white">
                  Documentos em Análise
                </h3>
                <p className="text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 max-w-md mx-auto leading-relaxed">
                  Documentos enviados — A processar. Aguarde a aprovação dentro de 24 horas.
                </p>
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate?.('support')}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-xs transition"
                >
                  <LifeBuoy className="w-4 h-4" />
                  <span>Conversar com o Suporte</span>
                </button>
              </div>
            </div>
          ) : isKycApproved ? (
            /* 2. KYC APROVADO / VERIFICADO (Selo de conta verificada, formulário oculto) */
            <div className="mt-5 p-6 rounded-2xl bg-emerald-500/5 dark:bg-emerald-950/20 border border-emerald-500/30 text-center space-y-4">
              <div className="w-14 h-14 mx-auto rounded-full bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <div className="space-y-2">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-semibold">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Conta Verificada
                </span>
                <h3 className="font-display text-lg font-bold text-[#0A192F] dark:text-white">
                  Identidade verificada com sucesso
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto leading-relaxed">
                  A tua identidade está aprovada. Todos os serviços, transferências e o Cartão Digital MONEY PAY estão ativos.
                </p>
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate?.('card')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0A192F] dark:bg-emerald-600 text-white text-xs font-semibold hover:opacity-90 transition"
                >
                  <span>Ver Cartão Digital</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate?.('support')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                >
                  <LifeBuoy className="w-4 h-4 text-emerald-600" />
                  <span>Conversar com o Suporte</span>
                </button>
              </div>
            </div>
          ) : (
            /* 3. KYC NÃO VERIFICADO, REJEITADO OU DOCUMENTOS ADICIONAIS (Formulário aberto para envio) */
            <>
              {(kycState === 'rejected' || kycState === 'additional_docs') && (
                <div className="mt-4 p-4 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-xs space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 font-semibold">
                      <AlertCircle className="w-4 h-4 shrink-0 text-red-500" />
                      <span>Documentos {kycState === 'rejected' ? 'recusados' : 'adicionais solicitados'}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate?.('support')}
                      className="underline font-semibold text-emerald-700 dark:text-emerald-400 hover:opacity-90"
                    >
                      Conversar com o Suporte
                    </button>
                  </div>
                  <p>Por favor, carrega novas fotografias mais nítidas e legíveis para nova análise da equipa.</p>
                </div>
              )}

              <p className="text-xs text-slate-500 mt-2">
                Carrega as 3 fotografias exigidas (Frente, Verso e Selfie com Documento) para desbloquear o Cartão Digital MONEY PAY.
              </p>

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
            </>
          )}
        </section>
      </div>

      {/* Security PIN + Active Sessions */}
      <div className="lg:col-span-5 space-y-6">
        <section className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-emerald-600 shrink-0" />
              <h2 className="font-display text-base font-semibold text-[#0A192F] dark:text-white">
                PIN de Segurança (6 dígitos)
              </h2>
            </div>
            <span
              className={`text-[11px] font-semibold shrink-0 ${
                profile?.pinHash
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {profile?.pinHash ? 'Ativo' : 'Não definido'}
            </span>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Protege transferências MONEY PAY Pay, levantamentos, compras na Loja Lifestyle e a revelação do CVV do cartão. O PIN é armazenado exclusivamente como hash SHA-256 seguro.
          </p>

          <form onSubmit={(e) => void handleSavePin(e)} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {profile?.pinHash ? 'Novo PIN' : 'Definir PIN'}
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  pattern="[0-9]{6}"
                  required
                  value={newPin}
                  onChange={(e) => {
                    setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6));
                    setPinError(null);
                    setPinSaved(false);
                  }}
                  placeholder="••••••"
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono text-center tracking-[0.35em] text-sm"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Confirmar PIN
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  pattern="[0-9]{6}"
                  required
                  value={confirmPin}
                  onChange={(e) => {
                    setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 6));
                    setPinError(null);
                    setPinSaved(false);
                  }}
                  placeholder="••••••"
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] font-mono text-center tracking-[0.35em] text-sm"
                />
              </div>
            </div>

            {pinError && (
              <p className="text-xs text-red-600 dark:text-red-400 flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{pinError}</span>
              </p>
            )}
            {pinSaved && (
              <p className="text-xs text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>PIN de segurança atualizado com sucesso.</span>
              </p>
            )}

            <button
              type="submit"
              disabled={pinSaving || newPin.length !== 6 || confirmPin.length !== 6}
              className="w-full py-2.5 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50 transition inline-flex items-center justify-center gap-2"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>{pinSaving ? 'A guardar...' : profile?.pinHash ? 'Atualizar PIN' : 'Ativar PIN de 6 dígitos'}</span>
            </button>
          </form>
        </section>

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

        <section className="rounded-2xl bg-[#141414] border border-[#262626] p-6 space-y-3">
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-emerald-400" />
            <h2 className="font-display text-base font-semibold text-white">
              Termos Legais, Privacidade &amp; AML
            </h2>
          </div>
          <p className="text-xs text-zinc-400 leading-relaxed">
            Consulte as políticas oficiais de <strong className="text-white">usemoneypay.site</strong> sobre conta multimoeda, P2P Escrow, proteção de dados no Firebase, quarentena de cartão e conformidade AML/KYC.
          </p>
          <div className="grid sm:grid-cols-3 gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => openLegalDoc('termos')}
              className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl border border-[#262626] bg-[#1C1C1C] text-xs font-semibold text-white hover:bg-[#242424] transition"
            >
              <FileText className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>Termos de Uso</span>
            </button>
            <button
              type="button"
              onClick={() => openLegalDoc('privacidade')}
              className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl border border-[#262626] bg-[#1C1C1C] text-xs font-semibold text-white hover:bg-[#242424] transition"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>Política de Privacidade</span>
            </button>
            <button
              type="button"
              onClick={() => openLegalDoc('aml')}
              className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl border border-[#262626] bg-[#1C1C1C] text-xs font-semibold text-white hover:bg-[#242424] transition"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>Política AML &amp; KYC</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
