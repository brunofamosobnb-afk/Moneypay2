import type { VercelRequest, VercelResponse } from '@vercel/node';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { uid, email, fiatCurrency, fiatAmount, cryptoCurrency, walletAddress } = req.body;

    if (!uid || !fiatAmount || !cryptoCurrency || !walletAddress) {
      return res.status(400).json({ error: 'Parâmetros obrigatórios em falta.' });
    }

    const apiKey = process.env.VITE_TRANSAK_API_KEY;
    const apiSecret = process.env.TRANSAK_API_SECRET;
    const isProd = String(process.env.VITE_TRANSAK_ENV || 'STAGING').toUpperCase() === 'PRODUCTION';
    const apiBaseUrl = isProd ? 'https://api.transak.com' : 'https://api-stg.transak.com';
    const gatewayBaseUrl = isProd ? 'https://api-gateway.transak.com' : 'https://api-gateway-stg.transak.com';

    if (!apiKey || !apiSecret) {
      return res.status(500).json({ error: 'Credenciais Transak não configuradas no servidor.' });
    }

    const tokenRes = await fetch(`${apiBaseUrl}/partners/api/v2/refresh-token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'api-secret': apiSecret,
      },
      body: JSON.stringify({ apiKey }),
    });

    const tokenData = await tokenRes.json().catch(() => ({}));
    const accessToken = tokenData?.data?.accessToken;

    if (!tokenRes.ok || !accessToken) {
      return res.status(502).json({ error: 'Falha ao autenticar na Transak.', details: tokenData });
    }

    const normalizedFiat = fiatCurrency === 'AOA' ? 'USD' : (fiatCurrency || 'USD');
    const forwardedIp = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();

    const widgetHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      'access-token': accessToken,
      'x-api-key': apiKey,
    };
    if (forwardedIp) {
      widgetHeaders['x-user-ip'] = forwardedIp;
    }

    const widgetRes = await fetch(`${gatewayBaseUrl}/api/v2/auth/session`, {
      method: 'POST',
      headers: widgetHeaders,
      body: JSON.stringify({
        widgetParams: {
          apiKey,
          referrerDomain: 'usemoneypay.site',
          fiatCurrency: normalizedFiat,
          fiatAmount: Number(fiatAmount),
          cryptoCurrency,
          walletAddress,
          email: email || undefined,
          partnerCustomerId: uid,
          defaultPaymentMethod: 'credit_debit_card',
          themeColor: '000000',
        },
      }),
    });

    const widgetData = await widgetRes.json().catch(() => ({}));
    const widgetUrl = widgetData?.data?.widgetUrl || widgetData?.widgetUrl;

    if (!widgetRes.ok || !widgetUrl) {
      return res.status(502).json({ error: 'Falha ao gerar URL do checkout.', details: widgetData });
    }

    return res.status(200).json({ widgetUrl });
  } catch (error: any) {
    return res.status(500).json({ error: error.message || 'Erro interno no servidor.' });
  }
}
