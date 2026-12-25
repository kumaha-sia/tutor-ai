import { api } from "./client";
import type {
  ProvidersResponse, SetApiKeyResponse, UpdateProviderBody, UpdateProviderResponse,
} from "../../domain/types";

export const providersApi = {
  list: () => api<ProvidersResponse>("/v1/admin/providers"),
  update: (capability: string, providerKey: string, body: UpdateProviderBody) =>
    api<UpdateProviderResponse>(
      `/v1/admin/providers/${encodeURIComponent(capability)}/${encodeURIComponent(providerKey)}`,
      { method: "PUT", body },
    ),
  setApiKey: (capability: string, providerKey: string, apiKey: string) =>
    api<SetApiKeyResponse>(
      `/v1/admin/providers/${encodeURIComponent(capability)}/${encodeURIComponent(providerKey)}/api-key`,
      { method: "PUT", body: { apiKey } },
    ),
};
