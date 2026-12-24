import React, { createContext, useContext, useEffect } from 'react';
import {
  ArrowLeft,
  FileText,
  Mail,
  Scale,
  ShieldCheck,
  X,
} from 'lucide-react';
import { BrandLogo } from './BrandMark';

export type LegalDocId = 'termos' | 'privacidade' | 'aml';

export const LEGAL_DOC_ROUTES: Record<LegalDocId, string> = {
  termos: '/termos',
  privacidade: '/privacidade',
  aml: '/aml',
};

export function resolveLegalDocFromPath(pathname: string): LegalDocId | null {
  const clean = pathname.trim().toLowerCase().replace(/\/+$/, '');
  if (clean === '/termos') return 'termos';
  if (clean === '/privacidade') return 'privacidade';
  if (clean === '/aml' || clean === '/aml-kyc') return 'aml';
  return null;
}

interface LegalNavContextValue {
  openLegalDoc: (doc: LegalDocId) => void;
  closeLegalDoc: () => void;
}

const LegalNavContext = createContext<LegalNavContextValue>({
  openLegalDoc: (doc) => {
    if (typeof window !== 'undefined') {
      window.location.href = LEGAL_DOC_ROUTES[doc];
    }
  },
  closeLegalDoc: () => {},
});

export const LegalNavProvider: React.FC<{
  value: LegalNavContextValue;
  children: React.ReactNode;
}> = ({ value, children }) => (
  <LegalNavContext.Provider value={value}>{children}</LegalNavContext.Provider>
);

export function useLegalNav(): LegalNavContextValue {
  return useContext(LegalNavContext);
}

interface LegalDocSection {
  title: string;
  body: string;
  contactEmail?: string;
}

interface LegalDocDefinition {
  id: LegalDocId;
  route: string;
  shortLabel: string;
  title: string;
  subtitle: string;
  updatedAt: string;
  icon: React.ComponentType<{ className?: string }>;
  intro: string;
  sections: LegalDocSection[];
}

export const LEGAL_DOCUMENTS: Record<LegalDocId, LegalDocDefinition> = {
  termos: {
    id: 'termos',
    route: '/termos',
    shortLabel: 'Termos de Uso',
    title: 'Termos de Uso da MONEY PAY',
    subtitle:
      'Condições oficiais de utilização de usemoneypay.site: conta digital multi-moeda, Mercado P2P com Escrow, taxas da plataforma e responsabilidade do utilizador.',
    updatedAt: 'Dezembro de 2026',
    icon: FileText,
    intro:
      'Estes Termos de Uso regulam o acesso e a utilização dos serviços digitais disponibilizados através do domínio oficial usemoneypay.site e da aplicação progressiva MONEY PAY ("Plataforma"). Ao registar uma conta, iniciar sessão ou realizar operações na Plataforma, o Utilizador concorda integralmente com estes Termos, bem como com a Política de Privacidade e a Política de Prevenção à Fraude, AML & KYC.',
    sections: [
      {
        title: 'Conta Digital Multi-Moeda e Elegibilidade',
        body: 'A MONEY PAY oferece uma conta digital integrada para gestão de saldos fiduciários e digitais em múltiplas moedas (AOA, EUR, USD, USDT, USDC e BTC), câmbio interno, transferências instantâneas via MONEY PAY Pay (Pay ID de 8 dígitos) e gestão de cartões virtuais. O acesso é reservado a maiores de 18 anos com plena capacidade jurídica. É proibida a abertura de contas duplicadas ou em nome de terceiros.',
      },
      {
        title: 'Mercado P2P com Escrow Automatizado',
        body: 'No Mercado P2P de usemoneypay.site, o montante de criptomoeda negociado pelo vendedor é bloqueado de imediato em conta de garantia (Escrow) através de registo atómico no Ledger no momento da abertura da ordem. O comprador dispõe de prazo determinado para efetuar o pagamento externo e submeter o comprovativo; o vendedor deve verificar o crédito efetivo e irreversível na sua conta antes de autorizar a libertação dos fundos. Em caso de divergência ou incumprimento, qualquer das partes pode acionar disputa para mediação administrativa.',
      },
      {
        title: 'Taxas da Plataforma, Câmbio e Limites',
        body: 'Todas as taxas aplicáveis — incluindo comissões percentuais de depósito por cartão ou transferência bancária, taxas fixas de levantamento em rede blockchain (TRC20, BEP20, ERC20, Solana SPL), taxas de saque fiduciário e cotações de câmbio — são apresentadas de forma explícita e transparente ao Utilizador antes da confirmação de cada operação. As transferências internas entre utilizadores MONEY PAY via MONEY PAY Pay têm taxa zero.',
      },
      {
        title: 'Depósitos, Levantamentos e Irreversibilidade Blockchain',
        body: 'Os pedidos de depósito por transferência bancária (AOA/EUR SEPA), cartão ou cripto multi-rede são registados no Ledger e creditados após confirmação efetiva dos fundos ou validação pela equipa financeira. As transações enviadas para redes blockchain externas são definitivas e irreversíveis: cabe exclusivamente ao Utilizador confirmar o endereço de carteira e selecionar a rede correta antes de concluir qualquer levantamento.',
      },
      {
        title: 'Responsabilidade do Utilizador e Segurança da Conta',
        body: 'O Utilizador é integralmente responsável pela veracidade dos dados fornecidos, pela guarda sigilosa da sua palavra-passe, dispositivos de acesso e PIN transacional de 6 dígitos, bem como pela legitimidade e origem lícita dos fundos movimentados em usemoneypay.site. Qualquer utilização fraudulenta, partilha de credenciais ou tentativa de manipulação de comprovativos é da exclusiva responsabilidade do titular.',
      },
      {
        title: 'Suporte Oficial e Atualizações',
        body: 'O atendimento ao cliente e esclarecimentos contratuais são prestados exclusivamente através dos canais oficiais em usemoneypay.site e pelo correio eletrónico institucional:',
        contactEmail: 'suporte@usemoneypay.site',
      },
    ],
  },
  privacidade: {
    id: 'privacidade',
    route: '/privacidade',
    shortLabel: 'Política de Privacidade',
    title: 'Política de Privacidade',
    subtitle:
      'Tratamento de dados pessoais, proteção de documentos de verificação KYC e arquitetura de segurança no Firebase em usemoneypay.site.',
    updatedAt: 'Dezembro de 2026',
    icon: ShieldCheck,
    intro:
      'A MONEY PAY (usemoneypay.site) compromete-se a proteger a privacidade e a confidencialidade dos dados pessoais de todos os seus utilizadores, aplicando medidas técnicas e organizacionais rigorosas alinhadas com as melhores práticas internacionais de proteção de dados e segurança financeira.',
    sections: [
      {
        title: 'Dados Pessoais Recolhidos',
        body: 'Para operar a conta digital multi-moeda e cumprir obrigações legais de identificação, recolhemos apenas os dados estritamente necessários: nome completo, endereço de email, contacto telefónico, data de nascimento, país de residência, número de identificação civil ou passaporte, fotografias documentais para KYC (frente, verso e selfie de prova de vida) e registos imutáveis de transações financeiras. Nunca armazenamos o número completo de cartão (PAN) nem o código de segurança CVV.',
      },
      {
        title: 'Tratamento de Documentos de Verificação KYC',
        body: 'As imagens submetidas durante o processo Conheça o Seu Cliente (KYC) são utilizadas exclusivamente para confirmar a identidade real do titular, prevenir a usurpação de identidade e habilitar o acesso completo a cartões virtuais, limites alargados e Mercado P2P. O acesso aos documentos KYC é estritamente restrito ao pessoal autorizado de conformidade e auditoria.',
      },
      {
        title: 'Segurança na Infraestrutura Firebase',
        body: 'A camada de dados e autenticação de usemoneypay.site assenta na infraestrutura Google Firebase (Firebase Authentication e Cloud Firestore) com encriptação em trânsito (HTTPS/TLS) e encriptação em repouso. O acesso a coleções críticas (saldos, transações, ordens P2P e Ledger) é protegido por regras de segurança rigorosas baseadas no UID autenticado e em controlo de acesso por funções (RBAC), além de operações financeiras executadas por transações atómicas e hash SHA-256 irreversível para o PIN de segurança.',
      },
      {
        title: 'Finalidade e Partilha Controlada',
        body: 'Os dados pessoais nunca são comercializados nem cedidos para marketing de terceiros. A partilha ocorre apenas quando necessária para execução de pagamentos (ex.: liquidação bancária/cartão, custódia segura de comprovativos) ou para cumprimento de mandado legal junto de autoridades financeiras competentes.',
      },
      {
        title: 'Conservação de Registos e Direitos do Titular',
        body: 'Os registos contabilísticos do Ledger e os processos KYC são conservados durante o prazo legal mínimo de 5 anos para cumprimento de normas de auditoria e prevenção ao branqueamento de capitais. Para solicitar acesso, atualização ou esclarecimentos sobre os seus dados pessoais, contacte o nosso Encarregado de Proteção de Dados:',
        contactEmail: 'suporte@usemoneypay.site',
      },
    ],
  },
  aml: {
    id: 'aml',
    route: '/aml',
    shortLabel: 'Política AML & KYC',
    title: 'Política de Prevenção à Fraude, AML & KYC',
    subtitle:
      'Controlos obrigatórios de verificação de identidade, monitorização transacional contínua, quarentena preventiva de cartão e medidas sancionatórias.',
    updatedAt: 'Dezembro de 2026',
    icon: Scale,
    intro:
      'A MONEY PAY (usemoneypay.site) mantém uma política de Tolerância Zero contra o branqueamento de capitais (AML), o financiamento ao terrorismo e a fraude eletrónica ou documental. Todas as operações realizadas na Plataforma estão sujeitas aos mecanismos preventivos descritos nesta Política.',
    sections: [
      {
        title: 'Verificação de Identidade Obrigatória (KYC)',
        body: 'Todos os utilizadores que pretendam operar limites completos, emitir cartão virtual ou publicar anúncios no Mercado P2P devem concluir a verificação KYC através do envio da fotografia da frente e do verso do documento oficial válido, acompanhada de selfie com o documento visível. Contas com documentação ilegível, adulterada ou inconsistente são recusadas ou limitadas até regularização.',
      },
      {
        title: 'Monitorização Contínua de Transações (KYT)',
        body: 'Todas as transferências internas, depósitos bancários ou cripto, levantamentos e ordens no Mercado P2P são registadas no Ledger imutável com chave de idempotência e sujeitas a análise automatizada de risco, deteção de padrões anómalos, duplicação de hashes (TXID) e verificação de autenticidade de comprovativos.',
      },
      {
        title: 'Quarentena Preventiva de Depósitos por Cartão',
        body: 'Para proteger a Plataforma e o ecossistema contra estornos indevidos (chargebacks) e cartões utilizados sem autorização do titular, os depósitos realizados via Cartão de Crédito/Débito que atinjam o limiar de risco definido pela Administração ficam automaticamente sujeitos a um período de Quarentena Anti-Fraude configurável. Durante a quarentena, o montante correspondente permanece retido em saldo bloqueado e indisponível para saque ou transferência P2P até ao termo da janela de segurança ou libertação expressa após validação.',
      },
      {
        title: 'Bloqueio Preventivo e Confisco em Caso de Fraude Comprovada',
        body: 'Perante indícios fundados de fraude, submissão de comprovativos falsos no Mercado P2P ou em depósitos, tentativa de chargeback ilícito ou utilização de fundos de origem criminosa, a MONEY PAY reserva-se o direito de congelar preventivamente a conta (impedindo saques e negociações) e reter os valores envolvidos. Em caso de fraude comprovada após análise administrativa e documental, o saldo bloqueado ou proveniente da infração será objeto de confisco e transferência para a conta de tesouraria/cobertura de estornos da Plataforma (com registo permanente de auditoria), sem prejuízo da comunicação às autoridades competentes.',
      },
      {
        title: 'Canal de Denúncias e Conformidade',
        body: 'Para reportar atividades suspeitas, contestar uma retenção preventiva ou enviar documentação adicional à equipa de Segurança & Compliance, utilize exclusivamente o endereço oficial:',
        contactEmail: 'suporte@usemoneypay.site',
      },
    ],
  },
};

const DOC_ORDER: LegalDocId[] = ['termos', 'privacidade', 'aml'];

interface LegalDocModalProps {
  docId: LegalDocId | null;
  onSelectDoc: (doc: LegalDocId) => void;
  onClose: () => void;
}

export const LegalDocModal: React.FC<LegalDocModalProps> = ({
  docId,
  onSelectDoc,
  onClose,
}) => {
  useEffect(() => {
    if (!docId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [docId, onClose]);

  if (!docId) return null;

  const doc = LEGAL_DOCUMENTS[docId];
  const ActiveIcon = doc.icon;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/85 backdrop-blur-xs p-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="legal-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-2xl bg-[#141414] border border-[#262626] shadow-2xl overflow-hidden text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[#242424] bg-[#0B0B0B] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#1C1C1C] border border-[#2A2A2A] text-emerald-400 flex items-center justify-center shrink-0">
              <ActiveIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="legal-modal-title"
                className="font-display text-sm sm:text-base font-bold text-white truncate"
              >
                {doc.title}
              </h2>
              <p className="text-[11px] text-zinc-400">
                Atualizado em {doc.updatedAt} · usemoneypay.site
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar documento legal"
            className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-[#1E1E1E] transition shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-2.5 border-b border-[#222222] flex flex-wrap gap-1.5 bg-[#111111] shrink-0">
          {DOC_ORDER.map((id) => {
            const item = LEGAL_DOCUMENTS[id];
            const isActive = id === docId;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectDoc(id)}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold transition whitespace-nowrap ${
                  isActive
                    ? 'bg-white text-black'
                    : 'text-zinc-400 hover:text-white hover:bg-[#1D1D1D]'
                }`}
              >
                {item.shortLabel}
              </button>
            );
          })}
        </div>

        <div className="flex-1 overflow-y-auto px-5 sm:px-7 py-5 space-y-5">
          <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
            {doc.intro}
          </p>

          <div className="divide-y divide-[#222222] border-t border-[#222222]">
            {doc.sections.map((section, idx) => (
              <section key={section.title} className="py-4 last:pb-0 space-y-1.5">
                <h3 className="font-display text-sm font-semibold text-white flex items-baseline gap-2">
                  <span className="font-mono text-[11px] font-bold text-emerald-400">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <span>{section.title}</span>
                </h3>
                <p className="text-xs text-zinc-400 leading-relaxed pl-6">
                  {section.body}
                  {section.contactEmail && (
                    <>
                      {' '}
                      <a
                        href={`mailto:${section.contactEmail}`}
                        className="font-semibold text-emerald-400 hover:underline"
                      >
                        {section.contactEmail}
                      </a>
                      .
                    </>
                  )}
                </p>
              </section>
            ))}
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-[#242424] bg-[#0B0B0B] flex items-center justify-between gap-3 shrink-0">
          <span className="text-[11px] text-zinc-400 truncate">
            © {new Date().getFullYear()} MONEY PAY · suporte@usemoneypay.site
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-white text-black text-xs font-bold hover:bg-zinc-200 transition whitespace-nowrap"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
};

interface LegalDocumentsViewProps {
  activeDoc: LegalDocId;
  onSelectDoc: (doc: LegalDocId) => void;
  onBack: () => void;
}

export const LegalDocumentsView: React.FC<LegalDocumentsViewProps> = ({
  activeDoc,
  onSelectDoc,
  onBack,
}) => {
  const doc = LEGAL_DOCUMENTS[activeDoc];
  const ActiveIcon = doc.icon;

  return (
    <div className="min-h-screen flex flex-col bg-black text-white">
      {/* Public Institutional Header */}
      <header className="sticky top-0 z-30 pt-[env(safe-area-inset-top)] bg-black/95 backdrop-blur-md border-b border-[#1E1E1E]">
        <div className="max-w-5xl mx-auto h-16 px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                onBack();
              }}
              className="shrink-0"
            >
              <BrandLogo inverted />
            </a>
            <span className="hidden sm:inline-block h-5 w-px bg-[#262626]" />
            <span className="hidden sm:inline-block text-xs font-medium text-zinc-400 truncate">
              Portal Legal &amp; Conformidade · usemoneypay.site
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white text-black text-xs font-bold hover:bg-zinc-200 transition whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Voltar à plataforma
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-6 py-10 sm:py-12 space-y-8">
        {/* Document Tabs */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="inline-flex flex-wrap gap-1.5 p-1 rounded-xl border border-[#262626] bg-[#141414]">
            {DOC_ORDER.map((id) => {
              const item = LEGAL_DOCUMENTS[id];
              const Icon = item.icon;
              const isActive = id === activeDoc;
              return (
                <a
                  key={id}
                  href={item.route}
                  onClick={(e) => {
                    e.preventDefault();
                    onSelectDoc(id);
                  }}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition whitespace-nowrap ${
                    isActive
                      ? 'bg-white text-black'
                      : 'text-zinc-400 hover:text-white hover:bg-[#1E1E1E]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {item.shortLabel}
                </a>
              );
            })}
          </div>
          <span className="text-xs font-medium text-zinc-400">
            usemoneypay.site · Documentação Oficial
          </span>
        </div>

        {/* Active Legal Document Article */}
        <article className="rounded-2xl border border-[#262626] bg-[#141414] overflow-hidden shadow-xl">
          <div className="px-6 sm:px-10 py-8 border-b border-[#242424] bg-[#0D0D0D]">
            <div className="flex items-start gap-4">
              <div className="w-11 h-11 rounded-xl bg-[#1C1C1C] border border-[#2A2A2A] flex items-center justify-center text-emerald-400 shrink-0">
                <ActiveIcon className="w-5 h-5" />
              </div>
              <div className="space-y-1.5 min-w-0">
                <p className="text-xs font-semibold text-emerald-400">
                  Última atualização: {doc.updatedAt} · usemoneypay.site
                </p>
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white leading-tight">
                  {doc.title}
                </h1>
                <p className="text-sm text-zinc-400">
                  {doc.subtitle}
                </p>
              </div>
            </div>
          </div>

          <div className="px-6 sm:px-10 py-8 space-y-8">
            <p className="text-sm sm:text-base text-zinc-200 leading-relaxed">
              {doc.intro}
            </p>

            <div className="divide-y divide-[#222222] border-t border-[#222222]">
              {doc.sections.map((section, idx) => (
                <section key={section.title} className="py-6 first:pt-6 last:pb-0 space-y-2">
                  <h2 className="font-display text-base sm:text-lg font-semibold text-white flex items-baseline gap-2.5">
                    <span className="font-mono text-xs font-bold text-emerald-400">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span>{section.title}</span>
                  </h2>
                  <p className="text-sm text-zinc-400 leading-relaxed pl-7">
                    {section.body}
                    {section.contactEmail && (
                      <>
                        {' '}
                        <a
                          href={`mailto:${section.contactEmail}`}
                          className="inline-flex items-center gap-1 font-semibold text-emerald-400 hover:underline"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          {section.contactEmail}
                        </a>
                        .
                      </>
                    )}
                  </p>
                </section>
              ))}
            </div>

            <div className="pt-6 border-t border-[#242424] flex flex-wrap items-center justify-between gap-4 text-xs text-zinc-400">
              <span>
                Suporte, proteção de dados e conformidade:{' '}
                <a
                  href="mailto:suporte@usemoneypay.site"
                  className="font-semibold text-emerald-400 hover:underline"
                >
                  suporte@usemoneypay.site
                </a>
              </span>
              <span className="font-mono text-zinc-500">{doc.route}</span>
            </div>
          </div>
        </article>
      </main>

      <footer className="border-t border-[#1E1E1E] bg-black">
        <div className="max-w-5xl mx-auto px-6 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-zinc-400">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            {DOC_ORDER.map((id) => (
              <a
                key={id}
                href={LEGAL_DOC_ROUTES[id]}
                onClick={(e) => {
                  e.preventDefault();
                  onSelectDoc(id);
                }}
                className={`hover:text-white transition ${
                  id === activeDoc ? 'font-semibold text-emerald-400' : ''
                }`}
              >
                {LEGAL_DOCUMENTS[id].shortLabel}
              </a>
            ))}
          </div>
          <span>© {new Date().getFullYear()} MONEY PAY · usemoneypay.site</span>
        </div>
      </footer>
    </div>
  );
};
