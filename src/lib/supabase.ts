import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const supabaseAnonKey =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
  "";

export const isSupabaseConfigured =
  Boolean(supabaseUrl) &&
  Boolean(supabaseAnonKey) &&
  !supabaseUrl.includes("seu-projeto.supabase.co");

// Fallback placeholder allows `next build` and UI preview even before .env.local is populated
const safeUrl = supabaseUrl || "https://placeholder-project.supabase.co";
const safeKey = supabaseAnonKey || "placeholder-anon-key";

export const supabase: SupabaseClient = createClient(safeUrl, safeKey, {
  realtime: {
    params: {
      eventsPerSecond: 10,
    },
  },
});

