import { api } from "./client";

export interface PaymentGatewayConfig {
  provider: string;
  environment: "sandbox" | "production";
  enabled: boolean;
  clientKey: string;
  serverKeyMasked: string;
  signatureSecretMasked: string;
  configured: boolean;
  webhookUrl: string;
}

export interface PaymentOrder {
  orderId: string;
  userId: string;
  email: string;
  planId: string;
  providerOrderId: string;
  amountMinor: number;
  currency: string;
  status: string;
  paymentType: string;
  refundAmountMinor?: number;
  paidAt?: string;
  refundedAt?: string;
  refundRequestedAt?: string;
  createdAt?: string;
}

export interface PaymentList {
  items: PaymentOrder[];
  total: number;
  limit: number;
  offset: number;
}

export const paymentsApi = {
  config: () => api<PaymentGatewayConfig>("/v1/admin/payment-gateway"),
  updateConfig: (body: {
    environment: string; enabled: boolean; clientKey: string;
    serverKey?: string; signatureSecret?: string;
  }) => api<PaymentGatewayConfig>("/v1/admin/payment-gateway", { method: "PUT", body }),
  list: (params: { status?: string; q?: string; limit?: number; offset?: number } = {}) => {
    const query = new URLSearchParams();
    if (params.status) query.set("status", params.status);
    if (params.q) query.set("q", params.q);
    if (params.limit !== undefined) query.set("limit", String(params.limit));
    if (params.offset !== undefined) query.set("offset", String(params.offset));
    const suffix = query.toString();
    return api<PaymentList>(`/v1/admin/payments${suffix ? `?${suffix}` : ""}`);
  },
  refund: (orderId: string, reason: string) =>
    api<{ ok: boolean; status: string }>(`/v1/admin/payments/${encodeURIComponent(orderId)}/refund`,
      { method: "POST", body: { reason } }),
};
