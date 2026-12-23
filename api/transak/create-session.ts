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
    const isProd = process.env.VITE_TRANSAK_ENV === 'PRODUCTION';
    const baseUrl = isProd ? 'https://transak.com' : 'https://transak.com';

    if (!apiKey || !apiSecret) {
      return res.status(500).json({ error: 'Credenciais Transak não configuradas na Vercel.' });
    }

    const tokenRes = await fetch(`${baseUrl}/partners/api/v2/refresh-token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'api-secret': apiSecret,
      },
      body: JSON.stringify({ apiKey }),
    });

    const tokenData = await tokenRes.json();
    const accessToken = tokenData?.data?.accessToken;

    if (!accessToken) {
      return res.status(502).json({ error: 'Falha ao autenticar na Transak.', details: tokenData });
    }

    const normalizedFiat = fiatCurrency === 'AOA' ? 'USD' : (fiatCurrency || 'USD');

    const widgetRes = await fetch(`${baseUrl}/api/v2/gateway/create-widget-url`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'access-token': accessToken,
      },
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

    const widgetData = await widgetRes.json();
    const widgetUrl = widgetData?.data?.widgetUrl || widgetData?.widgetUrl;

    if (!widgetUrl) {
      return res.status(502).json({ error: 'Falha ao gerar URL do checkout.', details: widgetData });
    }

    return res.status(200).json({ widgetUrl });
  } catch (error: any) {
    return res.status(500).json({ error: error.message || 'Erro interno no servidor.' });
  }
}
