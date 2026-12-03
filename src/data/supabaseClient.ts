import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** True when both Supabase env vars are set. Otherwise the app runs in local demo mode. */
export const isSupabaseMode = Boolean(url && anonKey);

/** Supabase client, or null in local mode. Only data/ and auth/ should import this. */
export const supabase: SupabaseClient | null = isSupabaseMode ? createClient(url!, anonKey!) : null;
