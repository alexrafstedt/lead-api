// Commas (formerly Fanbasis) API client

type CheckoutSessionParams = {
  title: string;
  amountCents: number;
  successUrl: string;
  cancelUrl?: string;
  webhookUrl: string;
  metadata?: Record<string, string>;
};

type CheckoutSession = {
  id: string;
  payment_link: string;
};

export async function createCheckoutSession(
  apiKey: string,
  apiUrl: string,
  params: CheckoutSessionParams
): Promise<CheckoutSession> {
  const res = await fetch(`${apiUrl}/checkout-sessions`, {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      product: { title: params.title },
      amount_cents: params.amountCents,
      type: 'onetime_non_reusable',
      success_url: params.successUrl,
      cancel_url: params.cancelUrl,
      webhook_url: params.webhookUrl,
      metadata: params.metadata,
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Commas API error ${res.status}: ${text}`);
  }

  const json = await res.json() as any;
  const data = json.data || json;
  return {
    id: data.checkout_session_id || data.id,
    payment_link: data.payment_link || data.checkout_url,
  };
}
