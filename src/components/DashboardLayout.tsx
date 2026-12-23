import React, { useState } from 'react';
import {
  ArrowLeftRight,
  Bell,
  CreditCard,
  Gift,
  HelpCircle,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PlusCircle,
  QrCode,
  Send,
  Shield,
  ShoppingBag,
  Sun,
  TrendingDown,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { AppView } from '../types';
import { BrandLogo, PWAInstallButton } from './BrandMark';
import { InstallAppBanner } from './InstallAppBanner';
import { LEGAL_DOC_ROUTES, useLegalNav } from './LegalDocumentsView';
import { formatDateTime } from '../lib/format';
import { ASSETS } from '../lib/constants';

interface DashboardLayoutProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  children: React.ReactNode;
}

export const DashboardLayout: React.FC<DashboardLayoutProps> = ({
  activeView,
  onSelectView,
  children,
}) => {
  const {
    profile,
    user,
    isAdmin,
    isSuperAdmin,
    staffRole,
    theme,
    toggleTheme,
    lang,
    setLang,
    t,
    environment,
    setEnvironment,
    notifications,
    markNotificationRead,
    markAllNotificationsRead,
    logout,
  } = useApp();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const { openLegalDoc } = useLegalNav();

  const unreadCount = notifications.filter((n) => !n.read).length;

  const navItems: { id: AppView; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'overview', label: t('navOverview'), icon: LayoutDashboard },
    { id: 'pay', label: t('navPay'), icon: QrCode },
    { id: 'p2p', label: t('navP2P'), icon: Users },
    { id: 'earn', label: t('navEarn'), icon: Landmark },
    { id: 'lifestyle', label: t('navLifestyle'), icon: ShoppingBag },
    { id: 'deposit', label: t('navDeposit'), icon: PlusCircle },
    { id: 'sell', label: t('navSell'), icon: TrendingDown },
    { id: 'converter', label: t('navConverter'), icon: ArrowLeftRight },
    { id: 'wallets', label: t('navWallets'), icon: Wallet },
    { id: 'card', label: t('navCard'), icon: CreditCard },
    { id: 'withdraw', label: t('navWithdraw'), icon: Send },
    { id: 'referrals', label: t('navReferrals'), icon: Gift },
    { id: 'security', label: t('navSecurity'), icon: UserCheck },
    { id: 'support', label: t('navSupport'), icon: HelpCircle },
  ];

  const handleNav = (id: AppView) => {
    onSelectView(id);
    setMobileOpen(false);
  };

  const viewTitle =
    activeView === 'admin'
      ? t('navAdmin')
      : navItems.find((i) => i.id === activeView)?.label || t('navOverview');

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-[#07111F] text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-[#0A192F] text-slate-200 border-r border-slate-800/80 z-30">
        <div className="h-16 px-6 flex items-center border-b border-white/10">
          <BrandLogo inverted />
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                onClick={() => handleNav(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition whitespace-nowrap ${
                  active
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'text-slate-300 hover:text-white hover:bg-white/5'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}

          {isAdmin && (
            <div className="pt-4 mt-4 border-t border-white/10">
              <p className="px-3.5 pb-2 text-xs text-slate-400">
                {isSuperAdmin
                  ? 'Super Admin'
                  : staffRole === 'admin'
                  ? 'Administrador'
                  : staffRole === 'finance_manager'
                  ? 'Gestor Financeiro'
                  : staffRole === 'kyc_verifier'
                  ? 'Verificador KYC'
                  : staffRole === 'auditor'
                  ? 'Auditor'
                  : 'Suporte'}
              </p>
              <button
                onClick={() => handleNav('admin')}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition whitespace-nowrap ${
                  activeView === 'admin'
                    ? 'bg-emerald-500 text-[#050C17] font-semibold'
                    : 'text-emerald-300 hover:bg-white/5'
                }`}
              >
                <Shield className="w-4 h-4 shrink-0" />
                <span>{t('navAdmin')}</span>
              </button>
            </div>
          )}
        </nav>

        <InstallAppBanner variant="sidebar" />

        <div className="p-3 mx-3 mb-2 rounded-xl bg-white/5 border border-white/10 space-y-2">
          <p className="text-[11px] font-semibold text-white flex items-center gap-1.5">
            <HelpCircle className="w-3.5 h-3.5 text-emerald-400" />
            <span>Precisa de ajuda?</span>
          </p>
          <button
            type="button"
            onClick={() => handleNav('support')}
            className="w-full py-1.5 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition text-center"
          >
            Conversar com o Suporte
          </button>
        </div>

        <div className="p-4 border-t border-white/10 space-y-3">
          <div className="flex items-center gap-3">
            <img
              src={isAdmin ? ASSETS.adminAvatar : (user?.photoURL || ASSETS.adminAvatar)}
              alt={profile?.fullName || 'Utilizador'}
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-full object-cover border border-white/20 shrink-0"
            />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white truncate">
                {profile?.fullName || user?.displayName || 'Cliente MONEY PAY'}
              </p>
              <p className="text-xs text-slate-400 truncate">
                {profile?.email || user?.email}
              </p>
            </div>
          </div>
          <button
            onClick={() => void logout()}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-white/10 transition"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{t('signOut')}</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/60" onClick={() => setMobileOpen(false)} />
          <div className="relative w-72 max-w-[82vw] bg-[#0A192F] text-slate-200 flex flex-col h-full">
            <div className="h-16 px-5 flex items-center justify-between border-b border-white/10">
              <BrandLogo inverted />
              <button onClick={() => setMobileOpen(false)} aria-label="Fechar menu" className="p-1.5 text-slate-300">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeView === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => handleNav(item.id)}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition ${
                      active ? 'bg-emerald-500/15 text-emerald-300' : 'text-slate-300 hover:bg-white/5'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
              {isAdmin && (
                <button
                  onClick={() => handleNav('admin')}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition mt-3 ${
                    activeView === 'admin' ? 'bg-emerald-500 text-[#050C17]' : 'text-emerald-300 hover:bg-white/5'
                  }`}
                >
                  <Shield className="w-4 h-4 shrink-0" />
                  <span>{t('navAdmin')}</span>
                </button>
              )}
            </nav>
            <InstallAppBanner variant="sidebar" />
            <div className="p-4 border-t border-white/10">
              <button
                onClick={() => void logout()}
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg border border-white/15 text-xs font-medium text-white"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{t('signOut')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Compact single-row Top Header */}
        <header className="sticky top-0 z-20 h-16 bg-white/95 dark:bg-[#07111F]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-4 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              aria-label="Abrir menu"
              className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-sm font-display font-semibold text-[#0A192F] dark:text-white truncate">
              {viewTitle}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleNav('support')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-xs transition"
              title="Conversar com o Suporte"
            >
              <HelpCircle className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Conversar com o Suporte</span>
              <span className="sm:hidden">Suporte</span>
            </button>

            {/* Environment switch visible only for unauthenticated demo visitors */}
            {!user && (
              <div className="hidden sm:flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800">
                <button
                  onClick={() => setEnvironment('demo')}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition whitespace-nowrap ${
                    environment === 'demo'
                      ? 'bg-white dark:bg-emerald-600 text-[#0A192F] dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {t('demoMode')}
                </button>
                <button
                  onClick={() => setEnvironment('production')}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition whitespace-nowrap ${
                    environment === 'production'
                      ? 'bg-amber-600 text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {t('prodMode')}
                </button>
              </div>
            )}

            <div className="hidden md:block">
              <PWAInstallButton label={t('installApp')} compact />
            </div>

            <button
              onClick={() => setLang(lang === 'pt' ? 'en' : 'pt')}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              {lang === 'pt' ? 'EN' : 'PT'}
            </button>

            <button
              onClick={toggleTheme}
              aria-label="Alternar tema"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <div className="relative">
              <button
                onClick={() => setNotifOpen((prev) => !prev)}
                aria-label="Notificações"
                className="relative p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-emerald-600 text-[10px] font-semibold text-white flex items-center justify-center tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[90vw] rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-700 shadow-xl z-40 overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-900 dark:text-white">
                      Notificações
                    </span>
                    {unreadCount > 0 && (
                      <button
                        onClick={() => void markAllNotificationsRead()}
                        className="text-xs text-emerald-700 dark:text-emerald-400 hover:underline"
                      >
                        Marcar lidas
                      </button>
                    )}
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {notifications.length === 0 ? (
                      <p className="p-5 text-xs text-slate-500 text-center">
                        Sem notificações de momento.
                      </p>
                    ) : (
                      notifications.slice(0, 10).map((n) => (
                        <button
                          key={n.id}
                          onClick={() => void markNotificationRead(n.id)}
                          className={`w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition ${
                            !n.read ? 'bg-emerald-50/60 dark:bg-emerald-950/20' : ''
                          }`}
                        >
                          <p className="text-xs font-semibold text-slate-900 dark:text-white">
                            {n.title}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                            {n.message}
                          </p>
                          <p className="mt-1 text-[11px] text-slate-400">
                            {formatDateTime(n.createdAt)}
                          </p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 px-4 lg:px-8 py-6 max-w-7xl w-full mx-auto">{children}</main>

        <footer className="border-t border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-[#050C17]/70 px-4 lg:px-8 py-4 pb-24 lg:pb-4">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-500 dark:text-slate-400">
            <nav aria-label="Documentos legais" className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <a
                href={LEGAL_DOC_ROUTES.termos}
                onClick={(e) => {
                  e.preventDefault();
                  openLegalDoc('termos');
                }}
                className="hover:text-[#0A192F] dark:hover:text-white transition"
              >
                Termos e Condições de Uso
              </a>
              <a
                href={LEGAL_DOC_ROUTES.privacidade}
                onClick={(e) => {
                  e.preventDefault();
                  openLegalDoc('privacidade');
                }}
                className="hover:text-[#0A192F] dark:hover:text-white transition"
              >
                Política de Privacidade &amp; KYC/AML
              </a>
              <a
                href={LEGAL_DOC_ROUTES.aml}
                onClick={(e) => {
                  e.preventDefault();
                  openLegalDoc('aml');
                }}
                className="hover:text-[#0A192F] dark:hover:text-white transition"
              >
                Anexo AML / CFT
              </a>
            </nav>
            <span>© {new Date().getFullYear()} MONEY PAY</span>
          </div>
        </footer>
      </div>

      <InstallAppBanner variant="mobile-banner" />
    </div>
  );
};
