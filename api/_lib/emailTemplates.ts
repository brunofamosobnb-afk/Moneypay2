import { escapeHtml, wrapInstitutionalEmailLayout } from './mailer.js';

export interface EmailTemplateOutput {
  subject: string;
  html: string;
}

export interface DepositConfirmedEmailParams {
  userName?: string;
  amount: number | string;
  currency: string;
  txId: string;
  fiatAmount?: number;
  fiatCurrency?: string;
  networkCode?: string;
}

export interface QuarantineAlertEmailParams {
  userName?: string;
  amount: number | string;
  currency: string;
  reason?: string;
}

export interface KycStatusEmailParams {
  userName?: string;
  status: 'approved' | 'rejected';
  reason?: string;
}

export interface WithdrawalCompletedEmailParams {
  userName?: string;
  amount: number | string;
  currency: string;
  destination: string;
  txHash?: string;
}

function formatDisplayName(userName?: string): string {
  const cleaned = String(userName || '').trim();
  return escapeHtml(cleaned || 'Cliente');
}

function formatAmount(amount: number | string): string {
  if (typeof amount === 'number' && Number.isFinite(amount)) {
    return escapeHtml(amount.toString());
  }
  return escapeHtml(String(amount || '0'));
}

function renderSummaryRows(rows: Array<{ label: string; value: string; mono?: boolean; highlight?: boolean }>): string {
  const items = rows
    .map((row) => {
      const valueStyle = [
        'font-size:13px',
        'font-weight:600',
        `color:${row.highlight ? '#10B981' : '#F4F4F5'}`,
        row.mono ? "font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;word-break:break-all;" : '',
      ]
        .filter(Boolean)
        .join(';');

      return `<tr>
        <td style="padding:10px 14px;border-bottom:1px solid #27272A;font-size:12px;color:#A1A1AA;white-space:nowrap;">${escapeHtml(row.label)}</td>
        <td align="right" style="padding:10px 14px;border-bottom:1px solid #27272A;${valueStyle}">${row.value}</td>
      </tr>`;
    })
    .join('');

  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:18px 0;background-color:#09090B;border:1px solid #27272A;border-radius:12px;overflow:hidden;">
    ${items}
  </table>`;
}

export function depositConfirmedEmail({
  userName,
  amount,
  currency,
  txId,
  fiatAmount,
  fiatCurrency,
  networkCode,
}: DepositConfirmedEmailParams): EmailTemplateOutput {
  const safeName = formatDisplayName(userName);
  const safeAmount = formatAmount(amount);
  const safeCurrency = escapeHtml(String(currency || '').toUpperCase());
  const safeTxId = escapeHtml(txId || 'N/D');
  const safeNetwork = escapeHtml(String(networkCode || '').trim().toUpperCase());
  const hasFiat = typeof fiatAmount === 'number' && Number.isFinite(fiatAmount) && fiatAmount > 0 && Boolean(fiatCurrency);
  const safeFiat = hasFiat ? escapeHtml(`${fiatAmount.toFixed(2)} ${String(fiatCurrency).toUpperCase()}`) : '';

  const summaryRows: Array<{ label: string; value: string; mono?: boolean; highlight?: boolean }> = [
    { label: 'Operação', value: 'Depósito Creditado', highlight: true },
    ...(safeFiat ? [{ label: 'Valor Pago', value: safeFiat, mono: true }] : []),
    { label: 'Montante Creditado', value: `${safeAmount} ${safeCurrency}`, mono: true },
    ...(safeNetwork ? [{ label: 'Rede', value: safeNetwork, mono: true }] : []),
    { label: 'ID da Transação', value: safeTxId, mono: true },
  ];

  const bodyHtml = `
    <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;color:#D4D4D8;">
      Olá, <strong style="color:#FFFFFF;">${safeName}</strong>,
    </p>
    <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;color:#D4D4D8;">
      Confirmamos que o teu depósito de <strong style="color:#10B981;">${safeAmount} ${safeCurrency}</strong>${safeNetwork ? ` (${safeNetwork})` : ''} foi processado e creditado diretamente na tua carteira MONEY PAY.
    </p>
    ${renderSummaryRows(summaryRows)}
    <p style="margin:14px 0 0 0;font-size:13px;line-height:1.6;color:#A1A1AA;">
      O saldo já se encontra disponível para transferências, câmbio e operações no mercado P2P da plataforma.
    </p>
  `;

  return {
    subject: `Depósito confirmado: +${String(amount)} ${String(currency || '').toUpperCase()} na MONEY PAY`,
    html: wrapInstitutionalEmailLayout({
      title: 'Depósito creditado na tua carteira',
      preheader: `O teu depósito de ${String(amount)} ${String(currency || '').toUpperCase()} já está disponível.`,
      badge: 'Depósito Confirmado',
      badgeTone: 'emerald',
      bodyHtml,
    }),
  };
}

export function quarantineAlertEmail({
  userName,
  amount,
  currency,
  reason,
}: QuarantineAlertEmailParams): EmailTemplateOutput {
  const safeName = formatDisplayName(userName);
  const safeAmount = formatAmount(amount);
  const safeCurrency = escapeHtml(String(currency || '').toUpperCase());
  const safeReason = escapeHtml(
    (reason || '').trim() ||
      'Verificação preventiva automática para proteção de pagamentos com cartão.',
  );

  const bodyHtml = `
    <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;color:#D4D4D8;">
      Olá, <strong style="color:#FFFFFF;">${safeName}</strong>,
    </p>
    <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;color:#D4D4D8;">
      O teu depósito por cartão no valor de <strong style="color:#FFFFFF;">${safeAmount} ${safeCurrency}</strong> foi recebido, mas entrou em <strong style="color:#FBBF24;">verificação preventiva de segurança (quarentena de 24 horas)</strong> antes da libertação definitiva para levantamento.
    </p>
    ${renderSummaryRows([
      { label: 'Estado', value: 'Quarentena Preventiva (24h)' },
      { label: 'Montante', value: `${safeAmount} ${safeCurrency}`, mono: true },
      { label: 'Motivo', value: safeReason },
    ])}
    <p style="margin:14px 0 0 0;font-size:13px;line-height:1.6;color:#A1A1AA;">
      Este procedimento automático protege a tua conta contra uso indevido de cartões. Caso tenhas alguma dúvida ou pretendas acelerar a verificação, responde ou contacta a nossa equipa através de <a href="mailto:suporte@usemoneypay.site" style="color:#10B981;text-decoration:none;font-weight:600;">suporte@usemoneypay.site</a>.
    </p>
  `;

  return {
    subject: `Alerta de segurança: depósito de ${String(amount)} ${String(currency || '').toUpperCase()} em verificação`,
    html: wrapInstitutionalEmailLayout({
      title: 'Depósito em verificação de segurança (24h)',
      preheader: `O teu depósito por cartão de ${String(amount)} ${String(currency || '').toUpperCase()} está em quarentena preventiva.`,
      badge: 'Verificação Preventiva',
      badgeTone: 'amber',
      bodyHtml,
    }),
  };
}

export function kycStatusEmail({
  userName,
  status,
  reason,
}: KycStatusEmailParams): EmailTemplateOutput {
  const safeName = formatDisplayName(userName);
  const isApproved = status === 'approved';
  const safeReason = escapeHtml(
    (reason || '').trim() ||
      'Os documentos submetidos não puderam ser validados (imagem ilegível, documento expirado ou divergência de dados).',
  );

  const bodyHtml = isApproved
    ? `
      <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;color:#D4D4D8;">
        Olá, <strong style="color:#FFFFFF;">${safeName}</strong>,
      </p>
      <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;color:#D4D4D8;">
        Temos boas notícias: a tua verificação de identidade (KYC) na <strong style="color:#FFFFFF;">MONEY PAY</strong> foi <strong style="color:#10B981;">aprovada com sucesso</strong>.
      </p>
      ${renderSummaryRows([
        { label: 'Estado KYC', value: 'Aprovado & Verificado', highlight: true },
        { label: 'Benefícios Ativos', value: 'Cartão Digital, Mercado P2P e Limites Completos' },
      ])}
      <p style="margin:14px 0 0 0;font-size:13px;line-height:1.6;color:#A1A1AA;">
        Já podes aceder à tua conta em <span style="color:#E4E4E7;">usemoneypay.site</span> para utilizar todas as funcionalidades com segurança total.
      </p>
    `
    : `
      <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;color:#D4D4D8;">
        Olá, <strong style="color:#FFFFFF;">${safeName}</strong>,
      </p>
      <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;color:#D4D4D8;">
        A tua verificação de identidade (KYC) foi analisada pela nossa equipa de conformidade e encontra-se atualmente <strong style="color:#F87171;">recusada</strong>.
      </p>
      ${renderSummaryRows([
        { label: 'Estado KYC', value: 'Recusado' },
        { label: 'Motivo', value: safeReason },
      ])}
      <p style="margin:14px 0 0 0;font-size:13px;line-height:1.6;color:#A1A1AA;">
        Podes submeter novos documentos nítidos e válidos diretamente no teu perfil na MONEY PAY ou contactar <a href="mailto:suporte@usemoneypay.site" style="color:#10B981;text-decoration:none;font-weight:600;">suporte@usemoneypay.site</a>.
      </p>
    `;

  return {
    subject: isApproved
      ? 'Verificação KYC aprovada — Conta MONEY PAY desbloqueada'
      : 'Atualização sobre a tua verificação KYC na MONEY PAY',
    html: wrapInstitutionalEmailLayout({
      title: isApproved ? 'Verificação de identidade aprovada' : 'Verificação de identidade recusada',
      preheader: isApproved
        ? 'A tua identidade foi verificada e todos os recursos estão ativos.'
        : 'É necessário reenviar os teus documentos de verificação KYC.',
      badge: isApproved ? 'KYC Aprovado' : 'KYC Recusado',
      badgeTone: isApproved ? 'emerald' : 'red',
      bodyHtml,
    }),
  };
}

export function withdrawalCompletedEmail({
  userName,
  amount,
  currency,
  destination,
  txHash,
}: WithdrawalCompletedEmailParams): EmailTemplateOutput {
  const safeName = formatDisplayName(userName);
  const safeAmount = formatAmount(amount);
  const safeCurrency = escapeHtml(String(currency || '').toUpperCase());
  const safeDestination = escapeHtml(destination || 'Conta / Carteira de destino');
  const safeTxHash = escapeHtml((txHash || '').trim() || 'Processado pelo Tesouro MONEY PAY');

  const bodyHtml = `
    <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;color:#D4D4D8;">
      Olá, <strong style="color:#FFFFFF;">${safeName}</strong>,
    </p>
    <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;color:#D4D4D8;">
      O teu pedido de saque de <strong style="color:#10B981;">${safeAmount} ${safeCurrency}</strong> foi concluído e enviado para o destino indicado.
    </p>
    ${renderSummaryRows([
      { label: 'Operação', value: 'Saque Concluído', highlight: true },
      { label: 'Montante', value: `${safeAmount} ${safeCurrency}`, mono: true },
      { label: 'Destino', value: safeDestination, mono: true },
      { label: 'Hash / Referência', value: safeTxHash, mono: true },
    ])}
    <p style="margin:14px 0 0 0;font-size:13px;line-height:1.6;color:#A1A1AA;">
      Guarda este comprovativo para os teus registos. Caso não reconheças esta operação, contacta imediatamente <a href="mailto:suporte@usemoneypay.site" style="color:#10B981;text-decoration:none;font-weight:600;">suporte@usemoneypay.site</a>.
    </p>
  `;

  return {
    subject: `Comprovativo de saque concluído: ${String(amount)} ${String(currency || '').toUpperCase()}`,
    html: wrapInstitutionalEmailLayout({
      title: 'Comprovativo de saque concluído',
      preheader: `O teu saque de ${String(amount)} ${String(currency || '').toUpperCase()} foi enviado.`,
      badge: 'Saque Concluído',
      badgeTone: 'emerald',
      bodyHtml,
    }),
  };
}
