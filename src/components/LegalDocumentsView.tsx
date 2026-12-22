import React, { createContext, useContext } from 'react';
import {
  ArrowLeft,
  FileText,
  Mail,
  Moon,
  Scale,
  ShieldCheck,
  Sun,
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
  footerNote?: string;
}

export const LEGAL_DOCUMENTS: Record<LegalDocId, LegalDocDefinition> = {
  termos: {
    id: 'termos',
    route: '/termos',
    shortLabel: 'Termos e Condições',
    title: 'Termos e Condições de Uso',
    subtitle: 'Regras de utilização, elegibilidade, verificação KYC e responsabilidades operacionais.',
    updatedAt: 'Dezembro de 2026',
    icon: FileText,
    intro:
      'A MONEY PAY ("Plataforma") é uma plataforma tecnológica de serviços financeiros digitais e gestão de carteiras multi-moeda que permite aos utilizadores elegíveis gerir saldos, realizar conversões cambiais e efetuar liquidações digitais utilizando moedas fiduciárias (AOA, USD, EUR) e ativos virtuais suportados (incluindo stablecoins como USDT, USDC e criptoativos nas redes blockchain disponibilizadas na Plataforma, tais como TRON TRC20, Solana SPL, BNB Smart Chain BEP20, Ethereum ERC20 e Bitcoin, conforme disponibilidade técnica e regulatória).',
    sections: [
      {
        title: 'Elegibilidade',
        body: 'O Utilizador deve ter pelo menos 18 anos de idade e plena capacidade jurídica. É proibida a criação de contas anónimas ou em nome de terceiros.',
      },
      {
        title: 'Verificação KYC',
        body: 'O acesso às funcionalidades de depósito, carregamento por cartão Visa/Mastercard, conversão e levantamento está condicionado à aprovação da verificação documental e biométrica (KYC).',
      },
      {
        title: 'Operações e Irreversibilidade',
        body: 'As taxas de câmbio e comissões são exibidas de forma transparente antes da confirmação. As transferências em blockchain são irreversíveis; o Utilizador é responsável por verificar o endereço de destino e a rede selecionada antes de confirmar qualquer envio.',
      },
      {
        title: 'Atividades Proibidas',
        body: 'É proibido utilizar a Plataforma para branqueamento de capitais, financiamento ao terrorismo, fraude financeira ou evasão de sanções. A violação resulta no bloqueio imediato da conta e comunicação às autoridades competentes.',
      },
      {
        title: 'Lei Aplicável',
        body: 'Regido pelas leis da República de Angola, com foro eleito na comarca de Benguela / Luanda.',
      },
    ],
  },
  privacidade: {
    id: 'privacidade',
    route: '/privacidade',
    shortLabel: 'Política de Privacidade',
    title: 'Política de Privacidade e Proteção de Dados',
    subtitle: 'Tratamento de dados pessoais, segurança de cartões e retenção legal conforme a Lei n.º 22/11.',
    updatedAt: 'Dezembro de 2026',
    icon: ShieldCheck,
    intro:
      'A MONEY PAY trata os dados pessoais em estrita conformidade com a Lei de Proteção de Dados Pessoais de Angola (Lei n.º 22/11) e padrões internacionais de segurança.',
    sections: [
      {
        title: 'Dados Recolhidos',
        body: 'Dados de identificação (nome, data de nascimento, nacionalidade, BI/Passaporte, NIF, contacto), dados biométricos/documentais para verificação KYC, histórico transacional, endereços blockchain e metadados não sensíveis de cartão (bandeira e últimos 4 dígitos — nunca armazenamos números completos de cartão PAN ou CVV).',
      },
      {
        title: 'Finalidade e Partilha',
        body: 'Utilizados exclusivamente para execução dos serviços, prevenção de fraudes e cumprimento de obrigações legais AML/CFT. Partilhados apenas com parceiros licenciados de KYC, custódia institucional (BitGo), processadores de pagamento (PSPs) e autoridades regulatórias mediante obrigação legal.',
      },
      {
        title: 'Retenção e Direitos',
        body: 'Os registos de identificação e transações são conservados pelo período legal mínimo de 5 a 7 anos. Contacto do encarregado de dados:',
        contactEmail: 'compliance@moneypay.ao',
      },
    ],
  },
  aml: {
    id: 'aml',
    route: '/aml',
    shortLabel: 'Política AML / KYC',
    title: 'Política de Prevenção ao Branqueamento de Capitais (AML / CFT & KYC)',
    subtitle: 'Política de Tolerância Zero alinhada com a Lei n.º 5/20 de Angola e recomendações GAFI/FATF.',
    updatedAt: 'Dezembro de 2026',
    icon: Scale,
    intro:
      'A MONEY PAY adota uma política de Tolerância Zero contra o branqueamento de capitais e o financiamento ao terrorismo, alinhada com a Lei n.º 5/20 de Angola e as recomendações do GAFI/FATF.',
    sections: [
      {
        title: 'Conheça o Seu Cliente (KYC)',
        body: 'Verificação documental e prova de vida biométrica obrigatórias antes de movimentar fundos, com limites transacionais escalonados por nível de verificação.',
      },
      {
        title: 'Rastreio de Sanções e PEP',
        body: 'Verificação contínua contra listas internacionais de sanções (OFAC, ONU, UE) e bases de Pessoas Politicamente Expostas (PEP).',
      },
      {
        title: 'Monitorização Transacional (KYT)',
        body: 'Monitorização automatizada de operações suspeitas, com bloqueio preventivo e comunicação obrigatória às autoridades competentes (UIF).',
      },
      {
        title: 'Contacto de Compliance',
        body: 'Para comunicações oficiais, pedidos de auditoria de parceiros PSP ou esclarecimentos de conformidade regulatória, contacte a equipa dedicada:',
        contactEmail: 'compliance@moneypay.ao',
      },
    ],
  },
};

const DOC_ORDER: LegalDocId[] = ['termos', 'privacidade', 'aml'];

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
