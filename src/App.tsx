import { useCallback, useEffect, useState } from 'react';
import { AppProvider, useApp } from './contexts/AppContext';
import { AppView } from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LandingView } from './components/LandingView';
import { AuthModal } from './components/AuthModal';
import { DashboardLayout } from './components/DashboardLayout';
import { OfflineIndicator, ToastContainer } from './components/BrandMark';
import {
  LEGAL_DOC_ROUTES,
  LegalDocId,
  LegalDocumentsView,
  LegalNavProvider,
  resolveLegalDocFromPath,
} from './components/LegalDocumentsView';
import { OverviewView } from './components/views/OverviewView';
import { SellCryptoView } from './components/views/SellCryptoView';
import { ConverterView } from './components/views/ConverterView';
import { WalletsView } from './components/views/WalletsView';
import { CardView } from './components/views/CardView';
import { DepositView } from './components/views/DepositView';
import { WithdrawView } from './components/views/WithdrawView';
import { AccountSecurityView } from './components/views/AccountSecurityView';
import { SupportView } from './components/views/SupportView';
import { AdminView } from './components/views/AdminView';
import { P2PMarketView } from './components/views/P2PMarketView';
import { PayView } from './components/views/PayView';
import { LifestyleView } from './components/views/LifestyleView';
import { EarnCreditView } from './components/views/EarnCreditView';
import { ReferralsView } from './components/views/ReferralsView';

function AppShell() {
  const { authReady, user, toasts, dismissToast, t } = useApp();
  const [activeView, setActiveView] = useState<AppView>('overview');
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register'>('login');
  const [activeLegalDoc, setActiveLegalDoc] = useState<LegalDocId | null>(() =>
    typeof window !== 'undefined' ? resolveLegalDocFromPath(window.location.pathname) : null,
  );

  useEffect(() => {
    const onPopState = () => {
      setActiveLegalDoc(resolveLegalDocFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const openLegalDoc = useCallback((doc: LegalDocId) => {
    setActiveLegalDoc(doc);
    setAuthModalOpen(false);
    const target = LEGAL_DOC_ROUTES[doc];
    if (typeof window !== 'undefined' && window.location.pathname !== target) {
      window.history.pushState({ legalDoc: doc }, '', target);
    }
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0 });
    }
  }, []);

  const closeLegalDoc = useCallback(() => {
    setActiveLegalDoc(null);
    if (typeof window !== 'undefined' && resolveLegalDocFromPath(window.location.pathname)) {
      window.history.pushState({}, '', '/');
    }
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0 });
    }
  }, []);

  const openAuth = (mode: 'login' | 'register') => {
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  };

  if (activeLegalDoc) {
    return (
      <LegalNavProvider value={{ openLegalDoc, closeLegalDoc }}>
        <LegalDocumentsView
          activeDoc={activeLegalDoc}
          onSelectDoc={openLegalDoc}
          onBack={closeLegalDoc}
        />
        <OfflineIndicator message={t('offlineNotice')} />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </LegalNavProvider>
    );
  }

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#07111F]">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 mx-auto rounded-full border-2 border-[#0A192F] dark:border-emerald-400 border-t-transparent animate-spin" />
          <p className="text-xs font-medium text-slate-500">A iniciar MONEY PAY...</p>
        </div>
      </div>
    );
  }

  return (
    <LegalNavProvider value={{ openLegalDoc, closeLegalDoc }}>
      {!user ? (
        <LandingView onOpenAuth={openAuth} />
      ) : !user.emailVerified ? (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#07111F] p-6">
          <div className="max-w-md w-full rounded-2xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-8 text-center space-y-4">
            <h1 className="font-display text-xl font-bold text-[#0A192F] dark:text-white">
              Confirma o teu email
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Enviámos uma ligação de verificação para <strong>{user.email}</strong>. Por segurança financeira, valida o email antes de aceder às tuas carteiras e recarrega a página.
            </p>
            <button
              onClick={() => window.location.reload()}
              className="w-full py-2.5 rounded-lg bg-[#0A192F] dark:bg-emerald-600 text-white text-sm font-semibold"
            >
              Já verifiquei o email
            </button>
          </div>
        </div>
      ) : (
        <DashboardLayout activeView={activeView} onSelectView={setActiveView}>
          {activeView === 'overview' && <OverviewView onNavigate={setActiveView} />}
          {activeView === 'pay' && <PayView />}
          {activeView === 'p2p' && <P2PMarketView />}
          {activeView === 'lifestyle' && <LifestyleView />}
          {activeView === 'earn' && <EarnCreditView />}
          {activeView === 'referrals' && <ReferralsView />}
          {activeView === 'buy' && <DepositView onNavigate={setActiveView} />}
          {activeView === 'sell' && <SellCryptoView />}
          {activeView === 'converter' && <ConverterView onNavigate={setActiveView} />}
          {activeView === 'wallets' && <WalletsView onNavigate={setActiveView} />}
          {activeView === 'card' && <CardView onNavigate={setActiveView} />}
          {activeView === 'deposit' && <DepositView onNavigate={setActiveView} />}
          {activeView === 'withdraw' && <WithdrawView />}
          {activeView === 'security' && <AccountSecurityView onNavigate={setActiveView} />}
          {activeView === 'support' && <SupportView />}
          {activeView === 'admin' && <AdminView />}
        </DashboardLayout>
      )}

      <AuthModal
        open={authModalOpen}
        initialMode={authModalMode}
        onClose={() => setAuthModalOpen(false)}
      />
      <OfflineIndicator message={t('offlineNotice')} />
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </LegalNavProvider>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <AppShell />
      </AppProvider>
    </ErrorBoundary>
  );
}
