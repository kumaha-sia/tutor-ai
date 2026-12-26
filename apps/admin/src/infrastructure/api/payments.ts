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
  paidAt?: string;
  createdAt?: string;
}

export const paymentsApi = {
  config: () => api<PaymentGatewayConfig>("/v1/admin/payment-gateway"),
  updateConfig: (body: {
    environment: string; enabled: boolean; clientKey: string;
    serverKey?: string; signatureSecret?: string;
  }) => api<PaymentGatewayConfig>("/v1/admin/payment-gateway", { method: "PUT", body }),
  list: (status = "") =>
    api<{ items: PaymentOrder[] }>(`/v1/admin/payments${status ? `?status=${encodeURIComponent(status)}` : ""}`),
  refund: (orderId: string, reason: string) =>
    api<{ ok: boolean; status: string }>(`/v1/admin/payments/${encodeURIComponent(orderId)}/refund`,
      { method: "POST", body: { reason } }),
};
