import React, { useEffect, useState } from 'react';
import { CreditCard, Lock, ShieldCheck } from 'lucide-react';
import {
  detectCardBrand,
  formatCardNumberInput,
  formatExpiryInput,
  validateCardLuhn,
  validateExpiry,
} from '../lib/format';
import { LEGAL_DOC_ROUTES, useLegalNav } from './LegalDocumentsView';

export interface TokenizedCardMeta {
  brand: 'Visa' | 'Mastercard';
  last4: string;
}

interface CardPaymentFormProps {
  expectedBrand?: 'visa' | 'mastercard';
  onValidityChange: (valid: boolean, meta: TokenizedCardMeta | null) => void;
  clearSignal?: number;
}

/**
 * PCI-safe card input form containing strictly 3 fields:
 * (1) Número do cartão
 * (2) MM/AA
 * (3) CVV
 * Raw card data lives strictly in local component memory and is never persisted.
 */
export const CardPaymentForm: React.FC<CardPaymentFormProps> = ({
  expectedBrand,
  onValidityChange,
  clearSignal = 0,
}) => {
  const [cardNumber, setCardNumber] = useState('');
  const [expiry, setExpiry] = useState('');
  const [cvv, setCvv] = useState('');
  const { openLegalDoc } = useLegalNav();

  useEffect(() => {
    if (clearSignal > 0) {
      setCardNumber('');
      setExpiry('');
      setCvv('');
    }
  }, [clearSignal]);

  const digits = cardNumber.replace(/\D/g, '');
  const detectedBrand = detectCardBrand(digits);
  const numberLenOk = digits.length >= 13 && digits.length <= 16;
  const luhnOk = numberLenOk && validateCardLuhn(digits);
  const brandMatches =
    !expectedBrand ||
    (expectedBrand === 'visa' && detectedBrand === 'Visa') ||
    (expectedBrand === 'mastercard' && detectedBrand === 'Mastercard');
  const brandKnown = detectedBrand === 'Visa' || detectedBrand === 'Mastercard';
  const expiryOk = validateExpiry(expiry);
  const cvvOk = /^\d{3,4}$/.test(cvv);

  const isValid = luhnOk && brandKnown && brandMatches && expiryOk && cvvOk;

  useEffect(() => {
    if (isValid && (detectedBrand === 'Visa' || detectedBrand === 'Mastercard')) {
      onValidityChange(true, { brand: detectedBrand, last4: digits.slice(-4) });
    } else {
      onValidityChange(false, null);
    }
  }, [isValid, detectedBrand, digits, onValidityChange]);

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#07111F] p-4 sm:p-5 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CreditCard className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          <span className="text-sm font-semibold text-[#0A192F] dark:text-white">
            Cartão {expectedBrand === 'mastercard' ? 'Mastercard' : expectedBrand === 'visa' ? 'Visa' : 'Visa / Mastercard'}
          </span>
        </div>
        <span className="text-xs font-mono font-bold text-slate-600 dark:text-slate-300">
          {detectedBrand !== 'Desconhecido' ? detectedBrand.toUpperCase() : 'VISA · MC'}
        </span>
      </div>

      <div className="space-y-3">
        <div>
          <label
            htmlFor="mp-card-number"
            className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
          >
            Número do cartão
          </label>
          <div className="relative">
            <input
              id="mp-card-number"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              maxLength={19}
              value={cardNumber}
              onChange={(e) => setCardNumber(formatCardNumberInput(e.target.value))}
              placeholder="0000 0000 0000 0000"
              className={`w-full px-3.5 py-2.5 pr-16 rounded-xl border bg-white dark:bg-[#0A192F] font-mono text-sm tracking-wider tabular-nums text-[#0A192F] dark:text-white focus:outline-none focus:ring-2 ${
                cardNumber && (!luhnOk || !brandMatches)
                  ? 'border-red-400 focus:ring-red-400'
                  : luhnOk && brandMatches
                  ? 'border-emerald-500 focus:ring-emerald-500'
                  : 'border-slate-300 dark:border-slate-700 focus:ring-emerald-500'
              }`}
            />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-mono font-bold text-slate-500">
              {detectedBrand === 'Visa' ? 'VISA' : detectedBrand === 'Mastercard' ? 'MC' : ''}
            </span>
          </div>
          {cardNumber && digits.length >= 13 && !luhnOk && (
            <p className="text-[11px] text-red-500 mt-1">
              Número de cartão inválido (verificação Luhn falhou).
            </p>
          )}
          {cardNumber && brandKnown && !brandMatches && expectedBrand && (
            <p className="text-[11px] text-amber-600 dark:text-amber-400 mt-1">
              Este número pertence à rede {detectedBrand}. Seleciona o método correspondente.
            </p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="mp-card-expiry"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
            >
              MM/AA
            </label>
            <input
              id="mp-card-expiry"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              maxLength={5}
              value={expiry}
              onChange={(e) => setExpiry(formatExpiryInput(e.target.value))}
              placeholder="08/29"
              className={`w-full px-3.5 py-2.5 rounded-xl border bg-white dark:bg-[#0A192F] font-mono text-sm tabular-nums text-[#0A192F] dark:text-white focus:outline-none focus:ring-2 ${
                expiry.length === 5 && !expiryOk
                  ? 'border-red-400 focus:ring-red-400'
                  : 'border-slate-300 dark:border-slate-700 focus:ring-emerald-500'
              }`}
            />
            {expiry.length === 5 && !expiryOk && (
              <p className="text-[11px] text-red-500 mt-1">Data inválida ou expirada.</p>
            )}
          </div>

          <div>
            <label
              htmlFor="mp-card-cvv"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
            >
              CVV
            </label>
            <div className="relative">
              <input
                id="mp-card-cvv"
                type="password"
                inputMode="numeric"
                autoComplete="off"
                maxLength={4}
                value={cvv}
                onChange={(e) => setCvv(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="•••"
                className="w-full px-3.5 py-2.5 pr-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0A192F] font-mono text-sm tabular-nums text-[#0A192F] dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <Lock className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
            </div>
          </div>
        </div>
      </div>

      <div className="flex items-start gap-2 pt-1 text-[11px] text-slate-500 dark:text-slate-400">
        <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
        <div className="space-y-1.5">
          <p>
            Dados validados apenas no navegador. O número completo, MM/AA e CVV nunca são armazenados na base de dados nem em registos locais.
          </p>
          <p className="text-[11px]">
            Ao carregar por cartão, aplica-se:{' '}
            <a
              href={LEGAL_DOC_ROUTES.termos}
              onClick={(e) => {
                e.preventDefault();
                openLegalDoc('termos');
              }}
              className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
            >
              Termos e Condições
            </a>
            {' · '}
            <a
              href={LEGAL_DOC_ROUTES.privacidade}
              onClick={(e) => {
                e.preventDefault();
                openLegalDoc('privacidade');
              }}
              className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
            >
              Privacidade
            </a>
            {' · '}
            <a
              href={LEGAL_DOC_ROUTES.aml}
              onClick={(e) => {
                e.preventDefault();
                openLegalDoc('aml');
              }}
              className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
            >
              AML / KYC
            </a>
          </p>
        </div>
      </div>
    </div>
  );
};
