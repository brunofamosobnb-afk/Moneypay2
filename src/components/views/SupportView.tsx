import React, { useEffect, useMemo, useRef, useState } from 'react';
import { collection, onSnapshot, orderBy, query } from 'firebase/firestore';
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  ChevronDown,
  HelpCircle,
  LifeBuoy,
  Loader2,
  MessageSquare,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  User,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { auth, db } from '../../lib/firebase';
import { SupportChatMessage, SupportTicket, TicketCategory } from '../../types';
import { FAQ_ITEMS } from '../../lib/constants';
import { formatDateTime, statusLabelPt } from '../../lib/format';

interface AiSupportMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  time: string;
}

const AI_QUICK_QUESTIONS: string[] = [
  'Quanto tempo demora a aprovação do KYC e que fotos preciso enviar?',
  'Quais redes cripto (TRC20, BEP20, ERC20, Solana) são aceites e quais os cuidados?',
  'Como funcionam os depósitos via Multicaixa Express, IBAN Angola e SEPA Europa?',
  'Como funciona o MONEY PAY Pay, o P2P Escrow e o Simple Earn?',
];

interface ChatBubble {
  id: string;
  sender: 'customer' | 'support';
  senderLabel: string;
  text: string;
  time?: string;
}

function parseLegacyTicketThread(ticket: SupportTicket): ChatBubble[] {
  const bubbles: ChatBubble[] = [];
  const rawMsg = ticket.message || '';
  const custSplits = rawMsg.split(/\n\n\[Cliente\s*—?\s*([^\]]+)\]:\s*/);

  if (custSplits[0]?.trim()) {
    bubbles.push({
      id: 'cust-0',
      sender: 'customer',
      senderLabel: ticket.ownerName || 'Você',
      text: custSplits[0].trim(),
      time: ticket.createdAt ? formatDateTime(ticket.createdAt) : undefined,
    });
  }

  for (let i = 1; i < custSplits.length; i += 2) {
    const time = custSplits[i];
    const text = custSplits[i + 1];
    if (text?.trim()) {
      bubbles.push({
        id: `cust-${i}`,
        sender: 'customer',
        senderLabel: ticket.ownerName || 'Você',
        text: text.trim(),
        time,
      });
    }
  }

  const rawReply = ticket.adminReply || '';
  if (rawReply.trim()) {
    const adminSplits = rawReply.split(/\n\n\[Suporte\s*—?\s*([^\]]+)\]:\s*/);
    if (adminSplits[0]?.trim()) {
      bubbles.push({
        id: 'admin-0',
        sender: 'support',
        senderLabel: 'Suporte MONEY PAY',
        text: adminSplits[0].trim(),
        time: ticket.updatedAt ? formatDateTime(ticket.updatedAt) : undefined,
      });
    }
    for (let i = 1; i < adminSplits.length; i += 2) {
      const time = adminSplits[i];
      const text = adminSplits[i + 1];
      if (text?.trim()) {
        bubbles.push({
          id: `admin-${i}`,
          sender: 'support',
          senderLabel: 'Suporte MONEY PAY',
          text: text.trim(),
          time,
        });
      }
    }
  }

  return bubbles;
}

export const SupportView: React.FC = () => {
  const { profile, tickets, createSupportTicket, replyToSupportTicket } = useApp();

  const [supportTab, setSupportTab] = useState<'ai' | 'human'>('ai');

  // 24/7 AI Assistant state
  const [aiMessages, setAiMessages] = useState<AiSupportMessage[]>([
    {
      id: 'ai-welcome',
      role: 'assistant',
      text: 'Olá! Sou o Assistente Virtual IA 24/7 da MONEY PAY. Posso ajudar imediatamente com dúvidas sobre KYC (até 24h), redes cripto (TRC20, BEP20, ERC20, Solana), depósitos Multicaixa Express / IBAN Angola / SEPA Europa, Cartão Cripto, MONEY PAY Pay sem taxas, P2P Escrow ou Simple Earn.',
      time: new Date().toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' }),
    },
  ]);
  const [aiInput, setAiInput] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const aiEndRef = useRef<HTMLDivElement>(null);

  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [isCreatingNew, setIsCreatingNew] = useState(false);

  // Form states for new ticket
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState<TicketCategory>('kyc');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  // Live subcollection messages
  const [liveMessages, setLiveMessages] = useState<SupportChatMessage[]>([]);

  // Chat reply state
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Auto-select latest ticket if available and not creating new
  useEffect(() => {
    if (tickets.length > 0 && !selectedTicketId && !isCreatingNew) {
      setSelectedTicketId(tickets[0].id);
    } else if (tickets.length === 0) {
      setIsCreatingNew(true);
    }
  }, [tickets, selectedTicketId, isCreatingNew]);

  const activeTicket = useMemo(() => {
    return tickets.find((t) => t.id === selectedTicketId) || null;
  }, [tickets, selectedTicketId]);

  // Real-time onSnapshot listener on supportTickets/{ticketId}/messages
  useEffect(() => {
    if (!activeTicket?.id) {
      setLiveMessages([]);
      return;
    }
    const msgsQuery = query(
      collection(db, 'supportTickets', activeTicket.id, 'messages'),
      orderBy('timestamp', 'asc'),
    );
    const unsub = onSnapshot(
      msgsQuery,
      (snap) => {
        setLiveMessages(snap.docs.map((d) => d.data() as SupportChatMessage));
      },
      (err) => {
        console.warn('Support chat listener:', err);
        setLiveMessages([]);
      },
    );
    return () => unsub();
  }, [activeTicket?.id]);

  const chatBubbles = useMemo<ChatBubble[]>(() => {
    if (!activeTicket) return [];
    if (liveMessages.length > 0) {
      return liveMessages.map((m) => ({
        id: m.id,
        sender: m.sender === 'admin' ? 'support' : 'customer',
        senderLabel: m.sender === 'admin' ? 'Suporte MONEY PAY' : activeTicket.ownerName || 'Você',
        text: m.text,
        time: m.timestamp ? formatDateTime(m.timestamp) : undefined,
      }));
    }
    return parseLegacyTicketThread(activeTicket);
  }, [activeTicket, liveMessages]);

  // Scroll to bottom of chat when bubbles change
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatBubbles]);

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !message.trim()) return;
    setBusy(true);
    try {
      const createdId = await createSupportTicket({
        subject: subject.trim(),
        category,
        message: message.trim(),
      });
      if (createdId) {
        setSubject('');
        setMessage('');
        setSelectedTicketId(createdId);
        setIsCreatingNew(false);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTicket || !replyText.trim()) return;
    setSendingReply(true);
    try {
      const ok = await replyToSupportTicket(activeTicket.id, replyText.trim());
      if (ok) {
        setReplyText('');
      }
    } finally {
      setSendingReply(false);
    }
  };

  const handleQuickSubject = (s: string, c: TicketCategory) => {
    setSubject(s);
    setCategory(c);
  };

  // Scroll AI chat to bottom when new message arrives
  useEffect(() => {
    if (supportTab === 'ai') {
      aiEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [aiMessages, aiLoading, supportTab]);

  const handleAskAi = async (question: string) => {
    const clean = question.trim();
    if (!clean || aiLoading) return;

    setAiError(null);
    const now = new Date().toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
    const userTurn: AiSupportMessage = {
      id: `ai-u-${Date.now()}`,
      role: 'user',
      text: clean,
      time: now,
    };
    const nextTurns = [...aiMessages, userTurn];
    setAiMessages(nextTurns);
    setAiInput('');
    setAiLoading(true);

    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) {
        setAiError('Sessão inválida. Inicie sessão novamente para usar o Assistente IA.');
        return;
      }

      const res = await fetch('/api/ai/support', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          message: clean,
          history: nextTurns
            .filter((m) => m.id !== 'ai-welcome')
            .slice(-8)
            .map((m) => ({ role: m.role, text: m.text })),
          userContext: {
            displayName: profile?.fullName,
            kycStatus: profile?.kycStatus,
            cardStatus: profile?.cardStatus,
          },
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        reply?: string;
        error?: string;
      };

      if (!res.ok || !data.ok || !data.reply) {
        setAiError(data.error || 'Não foi possível responder agora. Pode abrir um ticket com o suporte humano.');
        return;
      }

      setAiMessages((prev) => [
        ...prev,
        {
          id: `ai-a-${Date.now()}`,
          role: 'assistant',
          text: data.reply!,
          time: new Date().toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } catch {
      setAiError('Erro de ligação ao Assistente IA. Tente novamente ou fale com um especialista humano.');
    } finally {
      setAiLoading(false);
    }
  };

  const openHumanSupport = () => {
    setSupportTab('human');
    if (tickets.length === 0) {
      setIsCreatingNew(true);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top 2-Tab Switcher: Assistente IA 24/7 vs Atendimento Humano */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex flex-wrap gap-1.5 p-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A192F]">
          <button
            type="button"
            onClick={() => setSupportTab('ai')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition whitespace-nowrap ${
              supportTab === 'ai'
                ? 'bg-[#0A192F] text-white dark:bg-emerald-600'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Assistente IA MONEY PAY (24/7)</span>
          </button>
          <button
            type="button"
            onClick={openHumanSupport}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition whitespace-nowrap ${
              supportTab === 'human'
                ? 'bg-[#0A192F] text-white dark:bg-emerald-600'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <LifeBuoy className="w-3.5 h-3.5" />
            <span>Atendimento Humano (Ticket Admin)</span>
          </button>
        </div>

        {supportTab === 'ai' && (
          <button
            type="button"
            onClick={openHumanSupport}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-xs transition whitespace-nowrap"
          >
            <LifeBuoy className="w-3.5 h-3.5" />
            <span>Falar com Especialista Humano</span>
          </button>
        )}
      </div>

      {supportTab === 'ai' ? (
        <div className="grid lg:grid-cols-12 gap-6">
          {/* Quick Questions & Escalation Card */}
          <div className="lg:col-span-4 space-y-4">
            <section className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Bot className="w-5 h-5 text-emerald-600" />
                <h1 className="font-display text-sm font-bold text-[#0A192F] dark:text-white">
                  Perguntas rápidas
                </h1>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                Toque numa das opções para obter resposta imediata sobre as regras da MONEY PAY.
              </p>
              <div className="flex flex-col gap-2">
                {AI_QUICK_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={aiLoading}
                    onClick={() => void handleAskAi(q)}
                    className="w-full text-left px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07111F] text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-emerald-500 hover:text-emerald-600 dark:hover:text-emerald-400 transition disabled:opacity-50 leading-snug"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </section>

            <section className="rounded-xl bg-[#0A192F] text-white border border-slate-800 p-5 space-y-3">
              <h2 className="font-display text-sm font-bold flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <span>Precisa de análise manual?</span>
              </h2>
              <p className="text-[11px] text-slate-300 leading-relaxed">
                Para validação de comprovativos, disputas P2P ou aprovação KYC superior a 24h, fale diretamente com a nossa equipa através do ticket em tempo real.
              </p>
              <button
                type="button"
                onClick={openHumanSupport}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#050C17] text-xs font-bold transition"
              >
                <LifeBuoy className="w-3.5 h-3.5" />
                <span>Falar com Especialista Humano</span>
              </button>
            </section>
          </div>

          {/* Interactive 24/7 AI Chat */}
          <div className="lg:col-span-8">
            <section className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 flex flex-col h-[600px] overflow-hidden">
              <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07111F]/60 flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-full bg-[#0A192F] dark:bg-emerald-600 text-emerald-400 dark:text-white flex items-center justify-center shrink-0">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-display text-sm font-bold text-[#0A192F] dark:text-white truncate">
                      Assistente IA MONEY PAY (24/7)
                    </h2>
                    <p className="text-[11px] text-slate-500 truncate">
                      Respostas instantâneas sobre KYC, redes cripto, depósitos, cartão e P2P
                    </p>
                  </div>
                </div>
                <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 whitespace-nowrap shrink-0">
                  Online 24/7
                </span>
              </div>

              <div className="flex-1 p-4 overflow-y-auto space-y-3 bg-slate-50/50 dark:bg-[#07111F]/30">
                {aiMessages.map((msg) => {
                  const isUser = msg.role === 'user';
                  return (
                    <div
                      key={msg.id}
                      className={`flex gap-2.5 max-w-[88%] ${isUser ? 'ml-auto flex-row-reverse' : 'mr-auto'}`}
                    >
                      <div
                        className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                          isUser
                            ? 'bg-emerald-600 text-white'
                            : 'bg-[#0A192F] text-emerald-400 border border-emerald-500/30'
                        }`}
                      >
                        {isUser ? <User className="w-3.5 h-3.5" /> : <Bot className="w-3.5 h-3.5" />}
                      </div>

                      <div className="space-y-1 min-w-0">
                        <div
                          className={`p-3.5 rounded-2xl text-xs leading-relaxed whitespace-pre-wrap ${
                            isUser
                              ? 'bg-emerald-600 text-white rounded-tr-none'
                              : 'bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 rounded-tl-none shadow-xs'
                          }`}
                        >
                          <p className="font-semibold text-[10px] opacity-75 mb-1">
                            {isUser ? profile?.fullName || 'Você' : 'Assistente IA MONEY PAY'}
                          </p>
                          <p>{msg.text}</p>
                        </div>
                        <p className={`text-[9px] text-slate-400 px-1 ${isUser ? 'text-right' : 'text-left'}`}>
                          {msg.time}
                        </p>
                      </div>
                    </div>
                  );
                })}

                {aiLoading && (
                  <div className="flex items-center gap-2 text-xs text-slate-500 px-2">
                    <Loader2 className="w-4 h-4 animate-spin text-emerald-500" />
                    <span>A preparar resposta...</span>
                  </div>
                )}

                {aiError && (
                  <div className="p-3 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 text-xs flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{aiError}</span>
                  </div>
                )}

                <div ref={aiEndRef} />
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleAskAi(aiInput);
                }}
                className="p-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A192F] shrink-0"
              >
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={aiInput}
                    onChange={(e) => setAiInput(e.target.value)}
                    placeholder="Escreva a sua dúvida sobre a MONEY PAY..."
                    className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] text-xs focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                  <button
                    type="submit"
                    disabled={aiLoading || !aiInput.trim()}
                    className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition disabled:opacity-50 inline-flex items-center gap-1.5 shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Enviar</span>
                  </button>
                </div>
              </form>
            </section>
          </div>
        </div>
      ) : (
        <div className="grid lg:grid-cols-12 gap-6">
          {/* Left Column: Tickets List & FAQ */}
          <div className="lg:col-span-5 space-y-6">
        <section className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <LifeBuoy className="w-5 h-5 text-emerald-600" />
              <h1 className="font-display text-base font-bold text-[#0A192F] dark:text-white">
                Os meus atendimentos
              </h1>
            </div>
            <button
              type="button"
              onClick={() => {
                setIsCreatingNew(true);
                setSelectedTicketId(null);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-xs transition"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Novo Atendimento</span>
            </button>
          </div>

          <div className="space-y-2 max-h-[480px] overflow-y-auto pr-1">
            {tickets.length === 0 ? (
              <div className="p-6 text-center rounded-lg bg-slate-50 dark:bg-[#07111F] border border-slate-200 dark:border-slate-800 space-y-2">
                <MessageSquare className="w-8 h-8 text-slate-400 mx-auto" />
                <p className="text-xs text-slate-500 font-medium">Nenhum atendimento anterior registado.</p>
                <p className="text-[11px] text-slate-400">
                  Clica em &quot;Novo Atendimento&quot; para conversar com o suporte.
                </p>
              </div>
            ) : (
              tickets.map((t) => {
                const isSelected = t.id === selectedTicketId && !isCreatingNew;
                const isResolved = t.status === 'resolved' || t.status === 'closed';
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setSelectedTicketId(t.id);
                      setIsCreatingNew(false);
                    }}
                    className={`w-full text-left p-3.5 rounded-xl border transition space-y-2 ${
                      isSelected
                        ? 'bg-emerald-500/10 dark:bg-emerald-500/15 border-emerald-500/40 text-emerald-950 dark:text-emerald-100'
                        : 'bg-slate-50 dark:bg-[#07111F] border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-bold text-[#0A192F] dark:text-white line-clamp-1">
                        {t.subject}
                      </p>
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap shrink-0 ${
                          isResolved
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                            : t.status === 'in_progress'
                            ? 'bg-blue-100 text-blue-800 dark:bg-blue-950/50 dark:text-blue-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                        }`}
                      >
                        {statusLabelPt(t.status)}
                      </span>
                    </div>

                    <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                      {t.adminReply ? `Suporte: ${t.adminReply}` : t.message}
                    </p>

                    <div className="flex items-center justify-between text-[10px] text-slate-400 pt-1">
                      <span className="capitalize">{t.category}</span>
                      <span>{formatDateTime(t.createdAt)}</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* FAQ Accordion */}
        <section className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center gap-2 mb-3">
            <HelpCircle className="w-4 h-4 text-emerald-600" />
            <h2 className="font-display text-sm font-semibold text-[#0A192F] dark:text-white">
              Perguntas frequentes
            </h2>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {FAQ_ITEMS.map((item, idx) => (
              <div key={item.q}>
                <button
                  type="button"
                  onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                  className="w-full py-3 flex items-center justify-between gap-3 text-left text-xs font-medium text-[#0A192F] dark:text-white"
                >
                  <span>{item.q}</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform ${
                      openFaq === idx ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {openFaq === idx && (
                  <p className="pb-3 text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                    {item.a}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Right Column: Active Chat or New Ticket Form */}
      <div className="lg:col-span-7 space-y-6">
        {isCreatingNew || !activeTicket ? (
          /* FORM: Novo Atendimento */
          <section className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 p-6 space-y-5">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <LifeBuoy className="w-5 h-5 text-emerald-600" />
                <h2 className="font-display text-lg font-bold text-[#0A192F] dark:text-white">
                  Iniciar novo atendimento
                </h2>
              </div>
              <p className="text-xs text-slate-500">
                A equipa de suporte e conformidade da MONEY PAY responde diretamente no chat abaixo.
              </p>
            </div>

            {/* Quick chips */}
            <div>
              <p className="text-[11px] font-medium text-slate-500 mb-2">Sugestões rápidas de assunto:</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleQuickSubject('Dúvida sobre verificação KYC e fotografias', 'kyc')}
                  className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07111F] text-slate-700 dark:text-slate-300 hover:border-emerald-500 hover:text-emerald-600 transition"
                >
                  Verificação KYC pendente
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickSubject('Comprovativo de depósito bancário em Kwanzas', 'pagamento')}
                  className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07111F] text-slate-700 dark:text-slate-300 hover:border-emerald-500 hover:text-emerald-600 transition"
                >
                  Depósito em Kwanzas
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickSubject('Pedido de ativação do Cartão Digital', 'outro')}
                  className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07111F] text-slate-700 dark:text-slate-300 hover:border-emerald-500 hover:text-emerald-600 transition"
                >
                  Cartão Digital MONEY PAY
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickSubject('Dúvida sobre taxa de conversão AOA para USDT', 'conversao')}
                  className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07111F] text-slate-700 dark:text-slate-300 hover:border-emerald-500 hover:text-emerald-600 transition"
                >
                  Câmbio / Conversão USDT
                </button>
              </div>
            </div>

            <form onSubmit={(e) => void handleCreateTicket(e)} className="space-y-4">
              <div className="grid sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Assunto do atendimento *
                  </label>
                  <input
                    required
                    type="text"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="Ex.: Confirmação de documentos KYC..."
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Categoria *
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as TicketCategory)}
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-sm"
                  >
                    <option value="kyc">KYC / Verificação</option>
                    <option value="pagamento">Depósitos e Pagamentos</option>
                    <option value="conversao">Conversão e Criptomoedas</option>
                    <option value="envio_usdt">Levantamento USDT</option>
                    <option value="outro">Cartão Digital / Outro</option>
                    <option value="reembolso">Reembolso / Estorno</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Mensagem detalhada *
                </label>
                <textarea
                  required
                  rows={5}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Descreve detalhadamente a tua questão, dúvida ou pedido de assistência..."
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#07111F] text-sm"
                />
              </div>

              <div className="flex items-center justify-between pt-2">
                {tickets.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsCreatingNew(false);
                      setSelectedTicketId(tickets[0].id);
                    }}
                    className="text-xs text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                  >
                    Cancelar e voltar aos atendimentos
                  </button>
                )}
                <button
                  type="submit"
                  disabled={busy}
                  className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-xs transition disabled:opacity-50 ml-auto flex items-center gap-2"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{busy ? 'A iniciar...' : 'Iniciar Atendimento'}</span>
                </button>
              </div>
            </form>
          </section>
        ) : (
          /* CHAT VIEW: Atendimento Selecionado */
          <section className="rounded-xl bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 flex flex-col h-[640px] overflow-hidden">
            {/* Chat Header */}
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07111F]/60 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="space-y-0.5 min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-sm font-bold text-[#0A192F] dark:text-white truncate">
                    {activeTicket.subject}
                  </h2>
                  <span
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${
                      activeTicket.status === 'resolved' || activeTicket.status === 'closed'
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : activeTicket.status === 'in_progress'
                        ? 'bg-blue-100 text-blue-800 dark:bg-blue-950/50 dark:text-blue-300'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                    }`}
                  >
                    {statusLabelPt(activeTicket.status)}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500">
                  Categoria: <span className="capitalize font-medium">{activeTicket.category}</span> · Criado em {formatDateTime(activeTicket.createdAt)}
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  setIsCreatingNew(true);
                  setSelectedTicketId(null);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Novo</span>
              </button>
            </div>

            {/* Chat Messages Area */}
            <div className="flex-1 p-4 overflow-y-auto space-y-3 bg-slate-50/50 dark:bg-[#07111F]/30">
              <div className="text-center py-2">
                <span className="text-[10px] font-medium px-3 py-1 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                  Canal encriptado e monitorizado pela conformidade MONEY PAY
                </span>
              </div>

              {chatBubbles.map((bubble) => {
                const isCustomer = bubble.sender === 'customer';
                return (
                  <div
                    key={bubble.id}
                    className={`flex gap-2.5 max-w-[85%] ${isCustomer ? 'ml-auto flex-row-reverse' : 'mr-auto'}`}
                  >
                    <div
                      className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-xs font-bold ${
                        isCustomer
                          ? 'bg-emerald-600 text-white'
                          : 'bg-[#0A192F] text-emerald-400 border border-emerald-500/30'
                      }`}
                    >
                      {isCustomer ? <User className="w-3.5 h-3.5" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                    </div>

                    <div className="space-y-1">
                      <div
                        className={`p-3.5 rounded-2xl text-xs leading-relaxed whitespace-pre-wrap ${
                          isCustomer
                            ? 'bg-emerald-600 text-white rounded-tr-none'
                            : 'bg-white dark:bg-[#0A192F] border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 rounded-tl-none shadow-xs'
                        }`}
                      >
                        <p className="font-semibold text-[10px] opacity-75 mb-1">
                          {bubble.senderLabel}
                        </p>
                        <p>{bubble.text}</p>
                      </div>

                      {bubble.time && (
                        <p
                          className={`text-[9px] text-slate-400 px-1 ${
                            isCustomer ? 'text-right' : 'text-left'
                          }`}
                        >
                          {bubble.time}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}

              {activeTicket.status === 'resolved' && (
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-900 dark:text-emerald-200 text-xs flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    Este atendimento foi marcado como resolvido. Podes enviar uma nova mensagem abaixo para reabrir caso ainda precises de suporte.
                  </span>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {/* Chat Input Area */}
            <form onSubmit={(e) => void handleSendReply(e)} className="p-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A192F] shrink-0">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Escreve uma mensagem para a equipa de suporte..."
                  className="flex-1 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07111F] text-xs focus:outline-none focus:ring-1 focus:ring-emerald-500"
                />
                <button
                  type="submit"
                  disabled={sendingReply || !replyText.trim()}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition disabled:opacity-50 flex items-center gap-1.5 shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{sendingReply ? 'A enviar...' : 'Enviar'}</span>
                </button>
              </div>
            </form>
          </section>
        )}
      </div>
    </div>
      )}
    </div>
  );
};
