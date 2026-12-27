import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  Bell,
  CreditCard,
  Gift,
  HelpCircle,
  Home,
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
import { formatDateTime, statusLabelPt } from '../lib/format';
import { ASSETS } from '../lib/constants';

interface DashboardLayoutProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  onBack?: () => void;
  canGoBack?: boolean;
  children: React.ReactNode;
}

export const DashboardLayout: React.FC<DashboardLayoutProps> = ({
  activeView,
  onSelectView,
  onBack,
  canGoBack,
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
    setSelectedNotificationId,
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
    { id: 'notifications', label: t('navNotifications'), icon: Bell },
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
    <div className="min-h-screen flex bg-black text-white">
      {/* Desktop Sidebar (Pure Dark Fintech #0A0A0A) */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-[#0A0A0A] text-zinc-300 border-r border-[#1E1E1E] z-30">
        <div className="h-16 px-6 flex items-center justify-between border-b border-[#1E1E1E]">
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
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition whitespace-nowrap ${
                  active
                    ? 'bg-white/10 text-white border border-white/20 shadow-xs'
                    : 'text-zinc-400 hover:text-white hover:bg-white/5'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : ''}`} />
                <span>{item.label}</span>
                {item.id === 'notifications' && unreadCount > 0 && (
                  <span className="ml-auto px-1.5 py-0.5 rounded-full bg-[#E11D48] text-[10px] font-bold text-white tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>
            );
          })}

          {/* Admin Panel Access restricted to Super Admin and active staff */}
          {isAdmin && (
            <div className="pt-4 mt-4 border-t border-[#1E1E1E]">
              <div className="px-3.5 pb-2 flex items-center justify-between">
                <span className="text-[10px] uppercase font-bold tracking-wider text-zinc-400">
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
                </span>
                <span className="w-1.5 h-1.5 rounded-full bg-white" />
              </div>
              <button
                onClick={() => handleNav('admin')}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-bold transition whitespace-nowrap ${
                  activeView === 'admin'
                    ? 'bg-white text-black shadow-lg shadow-white/10'
                    : 'bg-[#141414] text-zinc-200 hover:bg-[#1E1E1E] border border-[#2E2E2E]'
                }`}
              >
                <Shield className="w-4 h-4 shrink-0" />
                <span>{t('navAdmin')}</span>
              </button>
            </div>
          )}
        </nav>

        <InstallAppBanner variant="sidebar" />

        <div className="p-3 mx-3 mb-2 rounded-xl bg-[#121212] border border-[#222222] space-y-2">
          <p className="text-[11px] font-semibold text-white flex items-center gap-1.5">
            <HelpCircle className="w-3.5 h-3.5 text-[#E11D48]" />
            <span>Precisa de ajuda?</span>
          </p>
          <button
            type="button"
            onClick={() => handleNav('support')}
            className="w-full py-1.5 px-2.5 rounded-lg bg-[#1A1A1A] hover:bg-[#252525] border border-[#2B2B2B] text-white text-xs font-semibold transition text-center"
          >
            Conversar com o Suporte
          </button>
        </div>

        <div className="p-4 border-t border-[#1E1E1E] space-y-3">
          <div className="flex items-center gap-3">
            <img
              src={isAdmin ? ASSETS.adminAvatar : (user?.photoURL || ASSETS.adminAvatar)}
              alt={profile?.fullName || 'Utilizador'}
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-full object-cover border border-[#2E2E2E] bg-[#141414] shrink-0"
            />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white truncate">
                {profile?.fullName || user?.displayName || 'Cliente MONEY PAY'}
              </p>
              <p className="text-[11px] text-zinc-500 truncate">
                {profile?.email || user?.email}
              </p>
            </div>
          </div>
          <button
            onClick={() => void logout()}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-zinc-400 hover:text-white hover:bg-white/10 transition"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{t('signOut')}</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/70 backdrop-blur-xs" onClick={() => setMobileOpen(false)} />
          <div className="relative w-72 max-w-[82vw] bg-[#0A0A0A] text-zinc-200 flex flex-col h-full border-r border-[#1E1E1E]">
            <div className="pt-[env(safe-area-inset-top)] border-b border-[#1E1E1E]">
              <div className="h-16 px-5 flex items-center justify-between">
                <BrandLogo inverted />
                <button onClick={() => setMobileOpen(false)} aria-label="Fechar menu" className="p-2 text-zinc-400 hover:text-white">
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeView === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => handleNav(item.id)}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition ${
                      active ? 'bg-white/10 text-white border border-white/20' : 'text-zinc-300 hover:bg-white/5'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                    {item.id === 'notifications' && unreadCount > 0 && (
                      <span className="ml-auto px-1.5 py-0.5 rounded-full bg-[#E11D48] text-[10px] font-bold text-white tabular-nums">
                        {unreadCount}
                      </span>
                    )}
                  </button>
                );
              })}
              {isAdmin && (
                <button
                  onClick={() => handleNav('admin')}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-bold transition mt-3 ${
                    activeView === 'admin'
                      ? 'bg-white text-black shadow-sm'
                      : 'bg-[#141414] text-zinc-200 border border-[#2E2E2E] hover:bg-[#1E1E1E]'
                  }`}
                >
                  <Shield className="w-4 h-4 shrink-0" />
                  <span>{t('navAdmin')}</span>
                </button>
              )}
            </nav>
            <InstallAppBanner variant="sidebar" />
            <div className="p-4 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-[#1E1E1E]">
              <button
                onClick={() => void logout()}
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl border border-white/10 text-xs font-semibold text-white hover:bg-white/5 transition"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{t('signOut')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0 bg-black">
        {/* Compact single-row Top Header with iPhone Notch / Dynamic Island Safe Area */}
        <header className="sticky top-0 z-20 pt-[env(safe-area-inset-top)] bg-black/90 backdrop-blur-md border-b border-[#1E1E1E]">
          <div className="h-16 px-4 lg:px-8 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="Abrir menu"
                className="lg:hidden p-2 rounded-lg text-zinc-300 hover:text-white hover:bg-[#161616] shrink-0"
              >
                <Menu className="w-5 h-5" />
              </button>
              {(canGoBack || activeView !== 'overview') && (
                <button
                  type="button"
                  onClick={() => (onBack ? onBack() : onSelectView('overview'))}
                  aria-label="Voltar"
                  title="Voltar"
                  className="w-9 h-9 rounded-full bg-[#141414] hover:bg-[#1E1E1E] border border-[#2A2A2A] flex items-center justify-center text-zinc-200 hover:text-white transition shrink-0"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              )}
              <span className="text-sm font-display font-bold text-white truncate">
                {viewTitle}
              </span>
            </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Quick Admin Badge for authorized users */}
            {isAdmin && (
              <button
                type="button"
                onClick={() => handleNav('admin')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold transition shadow-xs active:scale-95 ${
                  activeView === 'admin'
                    ? 'bg-white text-black shadow-sm'
                    : 'bg-[#181818] text-zinc-200 border border-[#2E2E2E] hover:bg-[#222222]'
                }`}
                title="Aceder ao Painel Master Admin"
              >
                <Shield className="w-3.5 h-3.5 shrink-0" />
                <span>Painel Admin</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => handleNav('support')}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#161616] hover:bg-[#202020] border border-[#282828] text-white text-xs font-semibold transition"
              title="Conversar com o Suporte"
            >
              <HelpCircle className="w-3.5 h-3.5 shrink-0 text-zinc-400" />
              <span>Suporte</span>
            </button>

            {/* Language toggle PT/EN */}
            <button
              onClick={() => setLang(lang === 'pt' ? 'en' : 'pt')}
              className="px-2.5 py-1.5 rounded-full border border-[#242424] bg-[#121212] text-xs font-bold text-zinc-300 hover:text-white hover:bg-[#1A1A1A] transition"
            >
              {lang === 'pt' ? 'EN' : 'PT'}
            </button>

            {/* Notification Bell */}
            <div className="relative">
              <button
                onClick={() => setNotifOpen((prev) => !prev)}
                aria-label="Notificações"
                className="relative p-2 rounded-full border border-[#242424] bg-[#121212] text-zinc-300 hover:text-white hover:bg-[#1A1A1A] transition"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-[#E11D48] text-[10px] font-bold text-white flex items-center justify-center tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[90vw] rounded-2xl bg-[#121212] border border-[#242424] shadow-2xl z-40 overflow-hidden">
                  <div className="px-4 py-3 border-b border-[#1E1E1E] flex items-center justify-between">
                    <span className="text-xs font-bold text-white">Notificações</span>
                    {unreadCount > 0 && (
                      <button
                        onClick={() => void markAllNotificationsRead()}
                        className="text-xs text-[#E11D48] hover:underline"
                      >
                        Marcar lidas
                      </button>
                    )}
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-[#1C1C1C]">
                    {notifications.length === 0 ? (
                      <p className="p-5 text-xs text-zinc-500 text-center">
                        Sem notificações de momento.
                      </p>
                    ) : (
                      notifications.slice(0, 10).map((n) => (
                        <button
                          key={n.id}
                          onClick={() => {
                            void markNotificationRead(n.id);
                            setSelectedNotificationId(n.id);
                            setNotifOpen(false);
                            handleNav('notifications');
                          }}
                          className={`w-full text-left px-4 py-3 hover:bg-[#181818] transition ${
                            !n.read ? 'bg-[#181818]/60' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              {!n.read && <span className="w-1.5 h-1.5 rounded-full bg-[#E11D48] shrink-0" />}
                              <p className="text-xs font-semibold text-white truncate">{n.title || 'Notificação'}</p>
                            </div>
                            {n.status && (
                              <span className="px-1.5 py-0.5 rounded bg-[#1E1E1E] text-[10px] font-semibold text-zinc-300 shrink-0">
                                {statusLabelPt(n.status)}
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-zinc-400 leading-relaxed line-clamp-2">{n.message}</p>
                          <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-zinc-500">
                            <span>{formatDateTime(n.createdAt)}</span>
                            {(n.transactionId || n.orderId) && (
                              <span className="font-mono text-[10px] truncate max-w-[120px]">
                                {n.transactionId || n.orderId}
                              </span>
                            )}
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                  <div className="p-2.5 border-t border-[#1E1E1E] bg-[#0E0E0E]">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedNotificationId(null);
                        setNotifOpen(false);
                        handleNav('notifications');
                      }}
                      className="w-full py-2 rounded-xl bg-[#1A1A1A] hover:bg-[#242424] border border-[#2A2A2A] text-xs font-semibold text-white transition text-center"
                    >
                      Abrir Centro de notificações
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
          </div>
        </header>

        {/* Content Container (padded bottom for fixed bottom bar) */}
        <main className="flex-1 px-4 lg:px-8 py-6 max-w-7xl w-full mx-auto pb-28 lg:pb-8">
          {children}
        </main>

        {/* Footer */}
        <footer className="border-t border-[#1C1C1C] bg-black/80 px-4 lg:px-8 py-4 pb-28 lg:pb-4 text-[11px] text-zinc-500">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
            <nav aria-label="Documentos legais" className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <a
                href={LEGAL_DOC_ROUTES.termos}
                onClick={(e) => {
                  e.preventDefault();
                  openLegalDoc('termos');
                }}
                className="hover:text-white transition"
              >
                Termos de Uso
              </a>
              <a
                href={LEGAL_DOC_ROUTES.privacidade}
                onClick={(e) => {
                  e.preventDefault();
                  openLegalDoc('privacidade');
                }}
                className="hover:text-white transition"
              >
                Política de Privacidade
              </a>
              <a
                href={LEGAL_DOC_ROUTES.aml}
                onClick={(e) => {
                  e.preventDefault();
                  openLegalDoc('aml');
                }}
                className="hover:text-white transition"
              >
                Política Anti-Fraude, AML &amp; KYC
              </a>
            </nav>
            <div className="flex flex-wrap items-center gap-3">
              <InstallAppBanner variant="footer" />
              <a href="mailto:suporte@usemoneypay.site" className="hover:text-white transition">
                suporte@usemoneypay.site
              </a>
              <span>© {new Date().getFullYear()} MONEY PAY · usemoneypay.site</span>
            </div>
          </div>
        </footer>
      </div>

      <InstallAppBanner variant="mobile-banner" />

      {/* 3. BARRA DE NAVEGAÇÃO INFERIOR FIXA (MOBILE-FIRST - 5 ABAS COM BLUR) */}
      <nav
        aria-label="Navegação móvel"
        className="fixed bottom-0 inset-x-0 z-40 bg-[#0A0A0A]/95 backdrop-blur-md border-t border-[#1F1F1F] pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] px-2"
      >
        <div className="max-w-md mx-auto grid grid-cols-5 items-center">
          {/* Tab 1: Início */}
          <button
            type="button"
            onClick={() => handleNav('overview')}
            className={`flex flex-col items-center justify-center py-1 transition group ${
              activeView === 'overview' ? 'text-white' : 'text-[#737373] hover:text-white'
            }`}
          >
            <div className="relative">
              <LayoutDashboard
                className={`w-5 h-5 transition-transform ${
                  activeView === 'overview' ? 'scale-110 text-white' : 'text-[#737373] group-hover:text-white'
                }`}
              />
              {activeView === 'overview' && (
                <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-white" />
              )}
            </div>
            <span className="text-[10px] font-medium tracking-tight mt-1">Início</span>
          </button>

          {/* Tab 2: Cartão */}
          <button
            type="button"
            onClick={() => handleNav('card')}
            className={`flex flex-col items-center justify-center py-1 transition group ${
              activeView === 'card' ? 'text-white' : 'text-[#737373] hover:text-white'
            }`}
          >
            <div className="relative">
              <CreditCard
                className={`w-5 h-5 transition-transform ${
                  activeView === 'card' ? 'scale-110 text-white' : 'text-[#737373] group-hover:text-white'
                }`}
              />
              {activeView === 'card' && (
                <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-white" />
              )}
            </div>
            <span className="text-[10px] font-medium tracking-tight mt-1">Cartão</span>
          </button>

          {/* Tab 3: Destinatários (contactos / payId) */}
          <button
            type="button"
            onClick={() => handleNav('pay')}
            className={`flex flex-col items-center justify-center py-1 transition group ${
              activeView === 'pay' ? 'text-white' : 'text-[#737373] hover:text-white'
            }`}
          >
            <div className="relative">
              <Users
                className={`w-5 h-5 transition-transform ${
                  activeView === 'pay' ? 'scale-110 text-white' : 'text-[#737373] group-hover:text-white'
                }`}
              />
              {activeView === 'pay' && (
                <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-white" />
              )}
            </div>
            <span className="text-[10px] font-medium tracking-tight mt-1">Destinatários</span>
          </button>

          {/* Tab 4: Ativos (saldos detalhados das 6 moedas) */}
          <button
            type="button"
            onClick={() => handleNav('wallets')}
            className={`flex flex-col items-center justify-center py-1 transition group ${
              activeView === 'wallets' ? 'text-white' : 'text-[#737373] hover:text-white'
            }`}
          >
            <div className="relative">
              <Wallet
                className={`w-5 h-5 transition-transform ${
                  activeView === 'wallets' ? 'scale-110 text-white' : 'text-[#737373] group-hover:text-white'
                }`}
              />
              {activeView === 'wallets' && (
                <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-white" />
              )}
            </div>
            <span className="text-[10px] font-medium tracking-tight mt-1">Ativos</span>
          </button>

          {/* Tab 5: Trade (P2P & Intercâmbio) */}
          <button
            type="button"
            onClick={() => {
              if (activeView === 'converter') {
                handleNav('p2p');
              } else {
                handleNav('converter');
              }
            }}
            className={`flex flex-col items-center justify-center py-1 transition group ${
              activeView === 'converter' || activeView === 'p2p'
                ? 'text-white'
                : 'text-[#737373] hover:text-white'
            }`}
          >
            <div className="relative">
              <ArrowLeftRight
                className={`w-5 h-5 transition-transform ${
                  activeView === 'converter' || activeView === 'p2p'
                    ? 'scale-110 text-white'
                    : 'text-[#737373] group-hover:text-white'
                }`}
              />
              {(activeView === 'converter' || activeView === 'p2p') && (
                <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-white" />
              )}
            </div>
            <span className="text-[10px] font-medium tracking-tight mt-1">Trade</span>
          </button>
        </div>
      </nav>
    </div>
  );
};
