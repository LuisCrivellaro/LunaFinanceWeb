export class ApiError extends Error {
  constructor(public status: number, message: string, public field?: string) {
    super(message);
  }
}

/** Cliente da API. Cookies de sessão são httpOnly — o JS nunca vê o token. */
export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const method = init.method ?? "GET";
  const headers: Record<string, string> = { accept: "application/json" };
  if (method !== "GET") headers["x-luna-client"] = "web"; // proteção CSRF exigida pelo servidor
  if (init.body !== undefined) headers["content-type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers,
      credentials: "same-origin",
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    throw new ApiError(0, "Sem conexão com o servidor. Verifique sua internet.");
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    // sem corpo JSON = quem respondeu não foi a API do Luna (API desligada atrás do
    // proxy do Vite, ou o site aberto por outro servidor que não tem /api)
    const unreachable = !data?.error;
    const msg =
      data?.error?.message ??
      (unreachable
        ? import.meta.env.DEV
          ? `Não foi possível falar com o servidor (HTTP ${res.status}): a API (porta 3000) não está ligada. Feche tudo e rode iniciar-luna.cmd ou npm run demo:local.`
          : "Não foi possível falar com o servidor. Tente novamente em instantes."
        : "Algo deu errado. Tente novamente.");
    throw new ApiError(res.status, msg, data?.error?.details?.field);
  }
  return data as T;
}

export const get = <T>(p: string) => api<T>(p);
export const post = <T>(p: string, body?: unknown) => api<T>(p, { method: "POST", body: body ?? {} });
export const patch = <T>(p: string, body: unknown) => api<T>(p, { method: "PATCH", body });
export const put = <T>(p: string, body: unknown) => api<T>(p, { method: "PUT", body });
export const del = <T>(p: string) => api<T>(p, { method: "DELETE" });

export function qs(params: Record<string, string | number | undefined | null | false>) {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "" && v !== false) s.set(k, String(v));
  const out = s.toString();
  return out ? `?${out}` : "";
}
