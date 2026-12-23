import React from 'react';
import { CryptoCode, CardStatus } from '../types';
import { Lock, ShieldCheck } from 'lucide-react';

export const CryptoLogo: React.FC<{ code: CryptoCode; size?: number }> = ({ code, size = 32 }) => {
  if (code === 'USDT') {
    return (
      <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-label="USDT" className="shrink-0">
        <circle cx="20" cy="20" r="20" fill="#26A17B" />
        <path
          d="M22.2 21.3v-.01c-.13.01-.8.05-2.29.05-1.19 0-2.03-.04-2.32-.05v.01c-4.58-.2-8-1-8-1.95s3.42-1.75 8-1.96v3.12c.3.02 1.15.07 2.34.07 1.43 0 2.15-.06 2.27-.07v-3.12c4.57.2 7.98 1 7.98 1.96s-3.41 1.75-7.98 1.95zm0-4.24v-2.79h6.35V10H11.45v4.27h6.35v2.79c-5.18.24-9.08 1.26-9.08 2.49s3.9 2.25 9.08 2.49V31h4.4v-8.96c5.17-.24 9.06-1.26 9.06-2.49s-3.89-2.25-9.06-2.49z"
          fill="#FFFFFF"
        />
      </svg>
    );
  }
  if (code === 'USDC') {
    return (
      <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-label="USDC" className="shrink-0">
        <circle cx="20" cy="20" r="20" fill="#2775CA" />
        <path
          d="M20 8.5c-6.35 0-11.5 5.15-11.5 11.5S13.65 31.5 20 31.5 31.5 26.35 31.5 20 26.35 8.5 20 8.5zm0 20.6c-5.02 0-9.1-4.08-9.1-9.1 0-5.02 4.08-9.1 9.1-9.1 5.02 0 9.1 4.08 9.1 9.1 0 5.02-4.08 9.1-9.1 9.1z"
          fill="#FFFFFF"
          opacity="0.3"
        />
        <path
          d="M21.2 26.2v1.6h-2.4v-1.6c-2.2-.3-3.6-1.5-3.8-3.3h2.3c.2.9.9 1.5 2.7 1.5 1.5 0 2.4-.6 2.4-1.6 0-.8-.5-1.3-2.2-1.7l-1.3-.3c-2.4-.5-3.6-1.5-3.6-3.3 0-1.8 1.3-3 3.5-3.3v-1.6h2.4v1.6c2 .3 3.3 1.4 3.5 3.1h-2.3c-.2-.8-.9-1.4-2.4-1.4-1.4 0-2.2.6-2.2 1.5 0 .8.5 1.2 2 1.5l1.3.3c2.7.6 3.9 1.6 3.9 3.5 0 1.9-1.3 3.1-3.8 3.5z"
          fill="#FFFFFF"
        />
      </svg>
    );
  }
  if (code === 'BTC') {
    return (
      <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-label="BTC" className="shrink-0">
        <circle cx="20" cy="20" r="20" fill="#F7931A" />
        <text x="20" y="27" textAnchor="middle" fill="#FFFFFF" fontSize="22" fontWeight="700" fontFamily="sans-serif">₿</text>
      </svg>
    );
  }
  if (code === 'SOL') {
    return (
      <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-label="SOL" className="shrink-0">
        <circle cx="20" cy="20" r="20" fill="#0F172A" />
        <path d="M12 14.5h13.5l2.5-2.5H14.5L12 14.5z" fill="#14F195" />
        <path d="M12 21h13.5l2.5-2.5H14.5L12 21z" fill="#9945FF" />
        <path d="M14.5 27.5H28L25.5 25H12l2.5 2.5z" fill="#00C2FF" />
      </svg>
    );
  }
  if (code === 'BNB') {
    return (
      <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-label="BNB" className="shrink-0">
        <circle cx="20" cy="20" r="20" fill="#F3BA2F" />
        <path d="M20 10l4 4-4 4-4-4 4-4zm7 7l3 3-3 3-3-3 3-3zm-14 0l3 3-3 3-3-3 3-3zm7 5l4 4-4 4-4-4 4-4z" fill="#FFFFFF" />
      </svg>
    );
  }
  if (code === 'TRX') {
    return (
      <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-label="TRX" className="shrink-0">
        <circle cx="20" cy="20" r="20" fill="#EF0027" />
        <path d="M11 11l19 5.5-9.5 13.5L11 11zm4.5 3.8l5.5 10.6 5.2-7.4-10.7-3.2z" fill="#FFFFFF" />
      </svg>
    );
  }
  if (code === 'XRP') {
    return (
      <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-label="XRP" className="shrink-0">
        <circle cx="20" cy="20" r="20" fill="#23292F" />
        <path d="M12.5 12h3.2l4.3 4.6 4.3-4.6h3.2l-5.9 6.3a2.2 2.2 0 01-3.2 0L12.5 12zm15 16h-3.2L20 23.4 15.7 28h-3.2l5.9-6.3a2.2 2.2 0 013.2 0L27.5 28z" fill="#FFFFFF" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-label="ETH" className="shrink-0">
      <circle cx="20" cy="20" r="20" fill="#1E293B" />
      <path d="M20 7.5l-7.6 12.6L20 24.6l7.6-4.5L20 7.5z" fill="#E2E8F0" />
      <path d="M20 7.5v17.1l7.6-4.5L20 7.5z" fill="#CBD5E1" />
      <path d="M20 26.1l-7.6-4.5L20 32.5l7.6-10.9-7.6 4.5z" fill="#FFFFFF" />
      <path d="M20 26.1v6.4l7.6-10.9-7.6 4.5z" fill="#94A3B8" />
    </svg>
  );
};

interface DigitalCardProps {
  holderName: string;
  status: CardStatus;
  last4?: string;
  expiry?: string;
  panFull?: string;
  cvv?: string;
  revealSensitive?: boolean;
  cardKind?: 'virtual' | 'physical';
  kycVerified?: boolean;
  issuerAuthorized?: boolean;
  isDemo?: boolean;
  compact?: boolean;
}

export const MoneyPayDigitalCard: React.FC<DigitalCardProps> = ({
  holderName,
  status,
  last4,
  expiry,
  panFull,
  cvv,
  revealSensitive = false,
  cardKind = 'virtual',
  kycVerified = true,
  issuerAuthorized = false,
  isDemo = true,
  compact = false,
}) => {
  const isFrozen = status === 'frozen';
  const isIssued = status === 'active' || status === 'frozen';
  const effectiveLast4 = last4 || (isDemo && isIssued ? '4829' : '');
  const formattedPan =
    revealSensitive && isIssued
      ? (panFull || `4532  8910  7741  ${effectiveLast4 || '4829'}`)
      : effectiveLast4
      ? `••••  ••••  ••••  ${effectiveLast4}`
      : '••••  ••••  ••••  ••••';
  const effectiveExpiry = isIssued ? expiry || (isDemo ? '08/29' : '— / —') : '— / —';
  const effectiveCvv =
    revealSensitive && isIssued ? cvv || (isDemo ? '742' : '•••') : '•••';

  const statusTag = !kycVerified
    ? 'PENDING_KYC'
    : isFrozen
    ? 'FROZEN'
    : status === 'active'
    ? 'ACTIVE'
    : status === 'pending_issuance'
    ? 'EM EMISSÃO'
    : status === 'replacement_requested'
    ? 'SUBSTITUIÇÃO'
    : 'PRÉ-VISUALIZAÇÃO';

  return (
    <div
      className={`relative rounded-2xl overflow-hidden text-white select-none transition-transform duration-200 hover:-translate-y-0.5 ${
        compact ? 'p-5 aspect-[1.68/1]' : 'p-6 sm:p-7 aspect-[1.62/1] max-w-md w-full'
      }`}
      style={{
        background: isFrozen
          ? 'linear-gradient(135deg, #1E293B 0%, #0F172A 65%, #334155 100%)'
          : cardKind === 'physical'
          ? 'linear-gradient(135deg, #090D16 0%, #111827 55%, #064E3B 100%)'
          : 'linear-gradient(135deg, #061222 0%, #0A192F 52%, #065F46 100%)',
        boxShadow: '0 20px 44px -18px rgba(6, 18, 34, 0.75)',
      }}
    >
      <div
        aria-hidden="true"
        className="absolute -top-24 -right-24 w-64 h-64 rounded-full opacity-20"
        style={{
          background: isFrozen
            ? 'radial-gradient(circle, #94A3B8 0%, transparent 70%)'
            : 'radial-gradient(circle, #10B981 0%, transparent 70%)',
        }}
      />
      <div className="absolute inset-0 border border-white/15 rounded-2xl pointer-events-none" />

      <div className="relative h-full flex flex-col justify-between">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <svg width="24" height="24" viewBox="0 0 64 64" fill="none" aria-hidden="true">
              <rect width="64" height="64" rx="14" fill="rgba(255,255,255,0.12)" />
              <path
                d="M15 44V20L24.5 34L32 22L39.5 34L49 20V44"
                stroke="#FFFFFF"
                strokeWidth="5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path d="M24 46.5H40" stroke="#10B981" strokeWidth="4" strokeLinecap="round" />
            </svg>
            <div>
              <span className="font-display font-bold tracking-tight text-sm sm:text-base block leading-none">
                MONEY PAY
              </span>
              <span className="text-[10px] text-slate-300/80 uppercase tracking-wider">
                {cardKind === 'physical' ? 'Metal Card' : 'Virtual Card'}
              </span>
            </div>
          </div>

          <span
            className={`font-mono text-[11px] font-semibold tracking-wider ${
              statusTag === 'ACTIVE'
                ? 'text-emerald-300'
                : statusTag === 'FROZEN'
                ? 'text-sky-300'
                : 'text-amber-300'
            }`}
          >
            {statusTag}
          </span>
        </div>

        {/* Chip + Contactless + PAN */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-7 rounded-md border border-amber-200/40 bg-gradient-to-br from-amber-100/35 to-amber-300/10" />
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="text-white/70">
                <path d="M8.5 16.5a6.5 6.5 0 0 1 0-9" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                <path d="M12 19a10 10 0 0 1 0-14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                <path d="M15.5 21.5a13.5 13.5 0 0 1 0-19" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
              {isFrozen && <Lock className="w-4 h-4 text-sky-300" />}
            </div>
          </div>
          <p className="font-mono text-sm sm:text-lg tracking-[0.16em] text-white tabular-nums">
            {formattedPan}
          </p>
        </div>

        <div className="flex items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[10px] text-slate-300/80 uppercase tracking-wider">Titular</p>
            <p className="text-xs sm:text-sm font-semibold truncate">
              {holderName.toUpperCase()}
            </p>
          </div>

          <div className="flex items-end gap-4 shrink-0">
            <div className="text-right">
              <p className="text-[10px] text-slate-300/80 uppercase tracking-wider">Validade</p>
              <p className="font-mono text-xs sm:text-sm tabular-nums">{effectiveExpiry}</p>
            </div>
            {!compact && (
              <div className="text-right">
                <p className="text-[10px] text-slate-300/80 uppercase tracking-wider">CVV</p>
                <p className="font-mono text-xs sm:text-sm tabular-nums">{effectiveCvv}</p>
              </div>
            )}
            {issuerAuthorized || isDemo ? (
              <span className="font-display italic font-extrabold text-lg leading-none tracking-tight text-white">
                VISA
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[10px] text-slate-300">
                <ShieldCheck className="w-3 h-3 text-emerald-400" />
                BIN Pendente
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
