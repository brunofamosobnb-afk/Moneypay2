import React, { createContext, useContext, useEffect } from 'react';
import {
  ArrowLeft,
  FileText,
  Mail,
  Moon,
  Scale,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react';
import { BrandLogo } from './BrandMark';
import { useApp } from '../contexts/AppContext';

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
    shortLabel: 'Termos e Condições de Uso',
    title: 'Termos e Condições de Uso',
    subtitle:
      'Condições oficiais de utilização da plataforma digital MONEY PAY, câmbio multimoeda, cartões, criptoativos e Mercado P2P.',
    updatedAt: 'Dezembro de 2026',
    icon: FileText,
    intro:
      'Estes Termos e Condições de Uso regem o acesso e a utilização da plataforma MONEY PAY ("Plataforma"). Ao criar conta, iniciar sessão ou utilizar qualquer funcionalidade, o Utilizador declara ter lido, compreendido e aceite integralmente as presentes cláusulas, bem como a Política de Privacidade & KYC/AML.',
    sections: [
      {
        title: 'Natureza do Serviço',
        body: 'A MONEY PAY é uma plataforma tecnológica digital de gestão multimoeda (AOA, USD, EUR, USDT, USDC e BTC), câmbio, liquidação de pagamentos, emissão e gestão de cartões virtuais e físicos, transferências internas (MONEY PAY Pay) e intermediação P2P com mecanismo de escrow automatizado. A disponibilidade de determinados produtos, redes ou limites pode variar consoante a jurisdição, o nível de verificação KYC e os parceiros financeiros licenciados.',
      },
      {
        title: 'Elegibilidade, Conta e Segurança',
        body: 'O Utilizador deve ter pelo menos 18 anos de idade e plena capacidade jurídica. É estritamente proibida a criação de contas anónimas, múltiplas contas para contornar limites ou contas em nome de terceiros. O Utilizador é responsável pela confidencialidade das suas credenciais, dispositivo, autenticação de dois fatores (2FA) e PIN transacional de 6 dígitos.',
      },
      {
        title: 'Verificação de Identidade (KYC) e Análise AML',
        body: 'O acesso completo a depósitos, carregamento por cartão Visa/Mastercard/PayPal, transferências, levantamentos, emissão de cartão e publicação no Mercado P2P está sujeito à aprovação prévia do processo KYC/AML. Os documentos submetidos (frente, verso e selfie com documento) são analisados pela equipa de conformidade num prazo estimado de até 24 horas úteis, podendo ser solicitados documentos adicionais em caso de ilegibilidade ou análise reforçada.',
      },
      {
        title: 'Regras de Transações Cripto e Irreversibilidade',
        body: 'As transferências em blockchain são definitivas e tecnicamente irreversíveis após transmissão para a rede. O Utilizador é o único e exclusivo responsável por conferir o endereço de destino, eventuais tags/memos e selecionar corretamente a rede compatível antes de confirmar qualquer depósito ou levantamento (nomeadamente TRC20 — Tron, BEP20 — BNB Smart Chain, ERC20 — Ethereum ou Solana SPL). Envios efetuados para redes incompatíveis ou endereços incorretos podem resultar na perda permanente dos ativos.',
      },
      {
        title: 'Mercado P2P com Escrow e Resolução de Disputas',
        body: 'No Mercado P2P da MONEY PAY, o valor em criptoativos do vendedor é automaticamente bloqueado em escrow (saldo bloqueado) no momento da abertura da ordem. O comprador deve efetuar o pagamento fiduciário fora da plataforma (ex.: Multicaixa Express, Transferência Bancária AOA, SEPA EUR ou Wise) dentro do prazo indicado no cronómetro e marcar a ordem como paga. O vendedor só deve libertar o cripto após confirmar o crédito efetivo e irreversível na sua conta bancária. Em caso de divergência ou comprovativo inválido, qualquer das partes pode abrir disputa através do Suporte; a equipa de moderação analisará os registos do chat da ordem e comprovativos oficiais antes de determinar a libertação ou devolução do valor retido em escrow.',
      },
      {
        title: 'Taxas, Câmbio e Limites Operacionais',
        body: 'As cotações de câmbio, spreads, taxas de rede blockchain (TRC20, BEP20, ERC20, Solana) e comissões percentuais fiduciárias (como SEPA) são apresentadas de forma transparente antes da confirmação de cada operação. Os limites diários e por transação do cartão virtual ou físico são definidos pelo Utilizador e sujeitos aos tetos globais de conformidade da Plataforma.',
      },
      {
        title: 'Atividades Proibidas e Suspensão Preventiva',
        body: 'É expressamente proibido utilizar a MONEY PAY para branqueamento de capitais, financiamento ao terrorismo, fraude financeira, burla, evasão de sanções internacionais, comércio de bens ilícitos ou ataques informáticos. A deteção de indícios fundados pode resultar no bloqueio preventivo imediato da conta, retenção cautelar de operações suspeitas e comunicação às autoridades competentes.',
      },
      {
        title: 'Limitação de Responsabilidade e Lei Aplicável',
        body: 'A MONEY PAY não responde por falhas externas de redes blockchain congestionadas, indisponibilidade de bancos terceiros, variações de mercado ou perdas decorrentes de erro do Utilizador. Estes Termos são regidos pelas leis da República de Angola, elegendo-se o foro competente da comarca de Benguela / Luanda para dirimir eventuais litígios, sem prejuízo de normas imperativas aplicáveis ao utilizador.',
      },
    ],
  },
  privacidade: {
    id: 'privacidade',
    route: '/privacidade',
    shortLabel: 'Política de Privacidade & KYC/AML',
    title: 'Política de Privacidade & KYC/AML',
    subtitle:
      'Proteção de dados pessoais, tratamento encriptado de documentos KYC, conformidade AML/CFT e direitos do titular.',
    updatedAt: 'Dezembro de 2026',
    icon: ShieldCheck,
    intro:
      'A MONEY PAY trata os dados pessoais dos seus utilizadores em estrita conformidade com a Lei de Proteção de Dados Pessoais de Angola (Lei n.º 22/11), a Lei de Prevenção e Combate ao Branqueamento de Capitais (Lei n.º 5/20) e padrões internacionais de segurança da informação e recomendações do GAFI/FATF.',
    sections: [
      {
        title: 'Dados Pessoais e Documentos Recolhidos',
        body: 'Recolhemos apenas os dados necessários para prestar e proteger o serviço: identificação civil (nome completo, data de nascimento, nacionalidade, país de residência, tipo e número de documento BI/Passaporte), contactos (email e telefone), registos biométricos/documentais para KYC (frente, verso e selfie com documento), histórico de transações no ledger imutável, endereços blockchain e metadados não sensíveis de cartão (bandeira e últimos 4 dígitos — nunca armazenamos PAN completo ou CVV em texto simples).',
      },
      {
        title: 'Encriptação e Segurança de Documentos KYC',
        body: 'Todas as comunicações entre o dispositivo do Utilizador, os servidores e o armazenamento documental são protegidas por encriptação em trânsito (HTTPS/TLS). Os documentos KYC enviados para validação são armazenados em infraestrutura dedicada com controlo de acesso restrito exclusivamente à equipa autorizada de conformidade. O PIN de segurança de 6 dígitos é armazenado unicamente sob a forma de hash criptográfico irreversível (SHA-256).',
      },
      {
        title: 'Processo KYC e Prazo de Análise (até 24 horas)',
        body: 'A validação documental e de prova de vida é efetuada para confirmar a identidade do titular, prevenir fraude documental e cumprir exigências regulamentares antes da ativação integral da carteira, cartão e Mercado P2P. A análise é normalmente concluída num prazo de até 24 horas após a submissão de imagens legíveis e completas.',
      },
      {
        title: 'Prevenção ao Branqueamento de Capitais (AML / CFT & KYT)',
        body: 'A MONEY PAY aplica uma política de Tolerância Zero contra o branqueamento de capitais e o financiamento ao terrorismo. Efetuamos rastreio contínuo contra listas internacionais de sanções (OFAC, ONU, UE), verificação de Pessoas Politicamente Expostas (PEP) e monitorização transacional automatizada (KYT) em transferências fiduciárias, cripto e ordens P2P.',
      },
      {
        title: 'Finalidade e Partilha Controlada',
        body: 'Os dados pessoais nunca são vendidos a terceiros. A partilha ocorre exclusivamente quando indispensável para a execução de operações financeiras, verificação de identidade, processamento de pagamentos junto de parceiros licenciados (PSPs), infraestrutura cloud/armazenamento seguro ou cumprimento de ordem judicial e obrigações legais perante a Unidade de Informação Financeira (UIF) e demais autoridades.',
      },
      {
        title: 'Retenção Legal e Direitos do Titular',
        body: 'Nos termos da legislação AML/CFT, os registos de identificação, documentos KYC e histórico transacional são conservados pelo período legal mínimo de 5 a 7 anos após o encerramento da conta. O Utilizador pode solicitar acesso, retificação ou esclarecimentos sobre os seus dados através do encarregado de proteção de dados:',
        contactEmail: 'compliance@moneypay.ao',
      },
    ],
  },
  aml: {
    id: 'aml',
    route: '/aml',
    shortLabel: 'Anexo AML / CFT',
    title: 'Anexo de Prevenção ao Branqueamento de Capitais (AML / CFT)',
    subtitle: 'Política de Tolerância Zero alinhada com a Lei n.º 5/20 de Angola e recomendações GAFI/FATF.',
    updatedAt: 'Dezembro de 2026',
    icon: Scale,
    intro:
      'Este anexo complementa a Política de Privacidade & KYC/AML da MONEY PAY, detalhando os controlos de conformidade aplicados a todas as operações multimoeda, cartões, transferências blockchain e ordens P2P.',
    sections: [
      {
        title: 'Conheça o Seu Cliente (KYC)',
        body: 'Verificação documental e selfie de prova de vida obrigatórias antes de movimentar fundos ou publicar ofertas P2P, com prazo médio de análise até 24 horas e limites escalonados por perfil de risco.',
      },
      {
        title: 'Rastreio de Sanções e PEP',
        body: 'Verificação contínua contra listas internacionais de sanções (OFAC, ONU, UE) e bases de Pessoas Politicamente Expostas (PEP).',
      },
      {
        title: 'Monitorização Transacional (KYT) e P2P',
        body: 'Monitorização automatizada de operações suspeitas, incluindo tentativas de fraude com comprovativos falsos no Mercado P2P ou interações com endereços blockchain sancionados, com bloqueio preventivo e comunicação obrigatória às autoridades competentes (UIF).',
      },
      {
        title: 'Contacto de Compliance',
        body: 'Para comunicações oficiais, pedidos de auditoria ou esclarecimentos de conformidade regulatória, contacte a equipa dedicada:',
        contactEmail: 'compliance@moneypay.ao',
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
      className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/75 backdrop-blur-xs p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="legal-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-2xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden text-slate-900 dark:text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#07111F] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <ActiveIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="legal-modal-title"
                className="font-display text-sm sm:text-base font-bold text-[#0A192F] dark:text-white truncate"
              >
                {doc.title}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Atualizado em {doc.updatedAt}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar documento legal"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 transition shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-2.5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap gap-1.5 bg-white dark:bg-[#0A192F] shrink-0">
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
                    ? 'bg-[#0A192F] text-white dark:bg-emerald-600'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {item.shortLabel}
              </button>
            );
          })}
        </div>

        <div className="flex-1 overflow-y-auto px-5 sm:px-7 py-5 space-y-5">
          <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
            {doc.intro}
          </p>

          <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800">
            {doc.sections.map((section, idx) => (
              <section key={section.title} className="py-4 last:pb-0 space-y-1.5">
                <h3 className="font-display text-sm font-semibold text-[#0A192F] dark:text-white flex items-baseline gap-2">
                  <span className="font-mono text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <span>{section.title}</span>
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed pl-6">
                  {section.body}
                  {section.contactEmail && (
                    <>
                      {' '}
                      <a
                        href={`mailto:${section.contactEmail}`}
                        className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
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

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#07111F] flex items-center justify-between gap-3 shrink-0">
          <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            © {new Date().getFullYear()} MONEY PAY · compliance@moneypay.ao
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white text-xs font-semibold hover:opacity-90 transition whitespace-nowrap"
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
  const { theme, toggleTheme } = useApp();
  const doc = LEGAL_DOCUMENTS[activeDoc];
  const ActiveIcon = doc.icon;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#07111F] text-slate-900 dark:text-slate-100">
      {/* Public Institutional Header */}
      <header className="sticky top-0 z-30 h-16 bg-white/95 dark:bg-[#07111F]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-5xl mx-auto h-full px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                onBack();
              }}
              className="shrink-0"
            >
              <BrandLogo />
            </a>
            <span className="hidden sm:inline-block h-5 w-px bg-slate-200 dark:bg-slate-800" />
            <span className="hidden sm:inline-block text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
              Portal Legal & Conformidade
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Alternar tema"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white text-xs font-semibold hover:opacity-90 transition whitespace-nowrap"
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
          <div className="inline-flex flex-wrap gap-1.5 p-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A192F]">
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
                      ? 'bg-[#0A192F] text-white dark:bg-emerald-600'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {item.shortLabel}
                </a>
              );
            })}
          </div>
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Acesso público aberto · Sem início de sessão
          </span>
        </div>

        {/* Active Legal Document Article */}
        <article className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A192F] overflow-hidden shadow-xs">
          <div className="px-6 sm:px-10 py-8 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#07111F]/60">
            <div className="flex items-start gap-4">
              <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-900 flex items-center justify-center text-emerald-700 dark:text-emerald-400 shrink-0">
                <ActiveIcon className="w-5 h-5" />
              </div>
              <div className="space-y-1.5 min-w-0">
                <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  Última atualização: {doc.updatedAt}
                </p>
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#0A192F] dark:text-white leading-tight">
                  {doc.title}
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  {doc.subtitle}
                </p>
              </div>
            </div>
          </div>

          <div className="px-6 sm:px-10 py-8 space-y-8">
            <p className="text-sm sm:text-base text-slate-700 dark:text-slate-200 leading-relaxed">
              {doc.intro}
            </p>

            <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800">
              {doc.sections.map((section, idx) => (
                <section key={section.title} className="py-6 first:pt-6 last:pb-0 space-y-2">
                  <h2 className="font-display text-base sm:text-lg font-semibold text-[#0A192F] dark:text-white flex items-baseline gap-2.5">
                    <span className="font-mono text-xs font-bold text-emerald-600 dark:text-emerald-400">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span>{section.title}</span>
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed pl-7">
                    {section.body}
                    {section.contactEmail && (
                      <>
                        {' '}
                        <a
                          href={`mailto:${section.contactEmail}`}
                          className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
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

            <div className="pt-6 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
              <span>
                Dúvidas sobre conformidade ou proteção de dados:{' '}
                <a
                  href="mailto:compliance@moneypay.ao"
                  className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                >
                  compliance@moneypay.ao
                </a>
              </span>
              <span className="font-mono">{doc.route}</span>
            </div>
          </div>
        </article>
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#050C17]">
        <div className="max-w-5xl mx-auto px-6 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            {DOC_ORDER.map((id) => (
              <a
                key={id}
                href={LEGAL_DOC_ROUTES[id]}
                onClick={(e) => {
                  e.preventDefault();
                  onSelectDoc(id);
                }}
                className={`hover:text-[#0A192F] dark:hover:text-white transition ${
                  id === activeDoc ? 'font-semibold text-emerald-700 dark:text-emerald-400' : ''
                }`}
              >
                {LEGAL_DOCUMENTS[id].shortLabel}
              </a>
            ))}
          </div>
          <span>© {new Date().getFullYear()} MONEY PAY</span>
        </div>
      </footer>
    </div>
  );
};
