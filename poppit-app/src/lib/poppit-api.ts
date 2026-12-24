import { supabase } from './supabase';

type ApiResponse<T> = { data: T };

export const api = {
  async post<T = Record<string, unknown>>(action: string, body: Record<string, unknown> = {}): Promise<ApiResponse<T>> {
    const payload = Object.fromEntries(Object.entries(body).filter(([key]) => key !== 'accessToken'));
    const { data, error } = await supabase.functions.invoke('poppit-api', { body: { ...payload, action } });
    if (error) {
      let message = error.message || 'POPPIT service unavailable.';
      const context = (error as { context?: unknown }).context;
      if (context instanceof Response) {
        try { const details = await context.json(); if (typeof details?.error === 'string') message = details.error; } catch { /* retain transport error */ }
      }
      throw new Error(message);
    }
    if (data?.error) throw new Error(String(data.error));
    return { data: data as T };
  },
};
