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
import { NotificationsView } from './components/views/NotificationsView';

function AppShell() {
  const { authReady, user, isAdmin, toasts, dismissToast, t } = useApp();
  const [activeView, setActiveView] = useState<AppView>('overview');
  const [viewHistory, setViewHistory] = useState<AppView[]>([]);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register'>('login');
  const [activeLegalDoc, setActiveLegalDoc] = useState<LegalDocId | null>(() =>
    typeof window !== 'undefined' ? resolveLegalDocFromPath(window.location.pathname) : null,
  );

  // Immediately kick unauthorized users out of admin view (e.g. account switch, sign-out, or revoked permissions).
  useEffect(() => {
    if (!user || !user.emailVerified || !isAdmin) {
      setActiveView((prev) => (prev === 'admin' ? 'overview' : prev));
      setViewHistory((hist) => hist.filter((v) => v !== 'admin'));
    }
  }, [user, isAdmin]);

  const navigateTo = useCallback(
    (nextView: AppView) => {
      if (nextView === 'admin' && !isAdmin) {
        setActiveView('overview');
        return;
      }
      setActiveView((prev) => {
        if (prev === nextView) return prev;
        setViewHistory((hist) => [...hist.slice(-15), prev]);
        return nextView;
      });
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0 });
      }
    },
    [isAdmin],
  );

  const goBack = useCallback(() => {
    setViewHistory((hist) => {
      if (hist.length > 0) {
        const safeHist = isAdmin ? hist : hist.filter((v) => v !== 'admin');
        const target = safeHist[safeHist.length - 1] || 'overview';
        setActiveView(target);
        return safeHist.slice(0, -1);
      }
      setActiveView('overview');
      return [];
    });
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0 });
    }
  }, [isAdmin]);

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
        <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#07111F] p-6 pt-[max(1.5rem,env(safe-area-inset-top))]">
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
        <DashboardLayout
          activeView={activeView === 'admin' && !isAdmin ? 'overview' : activeView}
          onSelectView={navigateTo}
          onBack={goBack}
          canGoBack={activeView !== 'overview' || viewHistory.length > 0}
        >
          {(activeView === 'overview' || (activeView === 'admin' && !isAdmin)) && (
            <OverviewView onNavigate={navigateTo} />
          )}
          {activeView === 'pay' && <PayView onBack={goBack} />}
          {activeView === 'p2p' && <P2PMarketView onBack={goBack} />}
          {activeView === 'lifestyle' && <LifestyleView onBack={goBack} />}
          {activeView === 'earn' && <EarnCreditView onBack={goBack} />}
          {activeView === 'referrals' && <ReferralsView onBack={goBack} />}
          {activeView === 'buy' && <DepositView onNavigate={navigateTo} onBack={goBack} />}
          {activeView === 'sell' && <SellCryptoView onBack={goBack} />}
          {activeView === 'converter' && <ConverterView onNavigate={navigateTo} onBack={goBack} />}
          {activeView === 'wallets' && <WalletsView onNavigate={navigateTo} onBack={goBack} />}
          {activeView === 'card' && <CardView onNavigate={navigateTo} onBack={goBack} />}
          {activeView === 'deposit' && <DepositView onNavigate={navigateTo} onBack={goBack} />}
          {activeView === 'withdraw' && <WithdrawView onBack={goBack} />}
          {activeView === 'security' && <AccountSecurityView onNavigate={navigateTo} onBack={goBack} />}
          {activeView === 'notifications' && <NotificationsView onNavigate={navigateTo} onBack={goBack} />}
          {activeView === 'support' && <SupportView onBack={goBack} />}
          {activeView === 'admin' && isAdmin && <AdminView onBack={goBack} />}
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
