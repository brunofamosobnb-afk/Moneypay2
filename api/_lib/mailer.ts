const RESEND_API_URL = 'https://api.resend.com/emails';
const DEFAULT_FROM_ADDRESS = 'MONEY PAY <noreply@usemoneypay.site>';
const VALID_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface SendTransactionalEmailParams {
  to: string;
  subject: string;
  html: string;
}

export interface SendTransactionalEmailResult {
  ok: boolean;
  id?: string;
  skipped?: boolean;
  error?: string;
}

export interface InstitutionalEmailLayoutParams {
  title: string;
  preheader?: string;
  badge?: string;
  badgeTone?: 'emerald' | 'amber' | 'red' | 'zinc';
  bodyHtml: string;
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function wrapInstitutionalEmailLayout({
  title,
  preheader,
  badge,
  badgeTone = 'emerald',
  bodyHtml,
}: InstitutionalEmailLayoutParams): string {
  const safeTitle = escapeHtml(title);
  const safePreheader = preheader ? escapeHtml(preheader) : safeTitle;
  const safeBadge = badge ? escapeHtml(badge) : '';

  const badgeColors: Record<NonNullable<InstitutionalEmailLayoutParams['badgeTone']>, { bg: string; border: string; text: string }> = {
    emerald: { bg: '#052E22', border: '#10B981', text: '#34D399' },
    amber: { bg: '#2B1F06', border: '#F59E0B', text: '#FBBF24' },
    red: { bg: '#2B0B0E', border: '#EF4444', text: '#F87171' },
    zinc: { bg: '#27272A', border: '#3F3F46', text: '#E4E4E7' },
  };
  const palette = badgeColors[badgeTone];

  const badgeBlock = safeBadge
    ? `<div style="display:inline-block;margin-bottom:14px;padding:5px 12px;border-radius:9999px;background-color:${palette.bg};border:1px solid ${palette.border};color:${palette.text};font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;">${safeBadge}</div>`
    : '';

  return `<!DOCTYPE html>
<html lang="pt">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="dark" />
  <title>${safeTitle}</title>
</head>
<body style="margin:0;padding:0;background-color:#09090B;color:#F4F4F5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${safePreheader}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#09090B;width:100%;margin:0;padding:28px 14px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:580px;width:100%;background-color:#18181B;border:1px solid #27272A;border-radius:16px;overflow:hidden;">
          <!-- Header / Brand -->
          <tr>
            <td style="padding:26px 28px 20px 28px;border-bottom:1px solid #27272A;background-color:#18181B;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td align="left" style="vertical-align:middle;">
                    <span style="display:inline-block;font-size:20px;font-weight:800;letter-spacing:0.12em;color:#FFFFFF;text-transform:uppercase;">MONEY PAY</span>
                    <div style="width:36px;height:3px;background-color:#10B981;border-radius:2px;margin-top:6px;"></div>
                  </td>
                  <td align="right" style="vertical-align:middle;">
                    <span style="font-size:11px;color:#A1A1AA;letter-spacing:0.04em;">usemoneypay.site</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Content -->
          <tr>
            <td style="padding:28px 28px 24px 28px;">
              ${badgeBlock}
              <h1 style="margin:0 0 16px 0;font-size:21px;line-height:1.35;font-weight:700;color:#FFFFFF;">${safeTitle}</h1>
              ${bodyHtml}
            </td>
          </tr>

          <!-- Security Footer -->
          <tr>
            <td style="padding:20px 28px 26px 28px;border-top:1px solid #27272A;background-color:#111114;">
              <p style="margin:0 0 10px 0;font-size:12px;line-height:1.55;color:#A1A1AA;">
                <strong style="color:#10B981;">Aviso de Segurança:</strong> A MONEY PAY nunca solicita a sua palavra-passe, PIN de segurança ou códigos de autenticação por e-mail, telefone ou mensagens. Verifique sempre se acede através de <span style="color:#E4E4E7;">usemoneypay.site</span>.
              </p>
              <p style="margin:0;font-size:12px;line-height:1.55;color:#71717A;">
                Precisa de ajuda? Contacte a nossa equipa oficial em
                <a href="mailto:suporte@usemoneypay.site" style="color:#10B981;text-decoration:none;font-weight:600;">suporte@usemoneypay.site</a>.
              </p>
              <p style="margin:12px 0 0 0;font-size:11px;color:#52525B;">
                © ${new Date().getUTCFullYear()} MONEY PAY · Plataforma Digital Multi-Moeda &amp; Cripto
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export async function sendTransactionalEmail({
  to,
  subject,
  html,
}: SendTransactionalEmailParams): Promise<SendTransactionalEmailResult> {
  try {
    const recipient = String(to || '').trim();
    const cleanSubject = String(subject || '').trim();
    if (!recipient || !VALID_EMAIL_RE.test(recipient)) {
      console.error('[MAILER] Endereço de e-mail destinatário inválido ou em falta; envio ignorado.');
      return { ok: false, skipped: true, error: 'Destinatário inválido.' };
    }
    if (!cleanSubject || !html) {
      console.error('[MAILER] Assunto ou conteúdo HTML em falta; envio ignorado.');
      return { ok: false, skipped: true, error: 'Assunto ou HTML em falta.' };
    }

    const apiKey = process.env.RESEND_API_KEY?.trim();
    if (!apiKey) {
      console.error('[MAILER] RESEND_API_KEY não configurada no servidor; envio ignorado sem bloquear operação.');
      return { ok: false, skipped: true, error: 'RESEND_API_KEY não configurada.' };
    }

    const response = await fetch(RESEND_API_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: DEFAULT_FROM_ADDRESS,
        to: [recipient],
        subject: cleanSubject,
        html,
      }),
    });

    const rawText = await response.text().catch(() => '');
    let parsed: { id?: string; message?: string; name?: string } = {};
    try {
      parsed = rawText ? (JSON.parse(rawText) as { id?: string; message?: string; name?: string }) : {};
    } catch {
      parsed = {};
    }

    if (!response.ok) {
      const errMsg = parsed?.message || rawText || response.statusText || `HTTP ${response.status}`;
      console.error(`[MAILER] Falha na API Resend (HTTP ${response.status}): ${errMsg}`);
      return { ok: false, error: `HTTP ${response.status}: ${errMsg}` };
    }

    return { ok: true, id: parsed?.id };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[MAILER] Erro inesperado ao enviar e-mail transacional:', message);
    return { ok: false, error: message };
  }
}
