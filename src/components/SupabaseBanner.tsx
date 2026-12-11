"use client";

import { AlertTriangle } from "lucide-react";
import { isSupabaseConfigured } from "@/lib/supabase";

export function SupabaseBanner() {
  if (isSupabaseConfigured) return null;

  return (
    <div className="no-print mx-auto mb-4 max-w-6xl rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-amber-900 shadow-sm">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
        <div className="text-sm">
          <p className="font-semibold">
            Supabase ainda não configurado neste ambiente
          </p>
          <p className="mt-0.5 text-amber-800">
            Crie o arquivo <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-xs">.env.local</code>{" "}
            com <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-xs">NEXT_PUBLIC_SUPABASE_URL</code> e{" "}
            <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-xs">NEXT_PUBLIC_SUPABASE_ANON_KEY</code>{" "}
            e execute <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-xs">supabase/schema.sql</code> no SQL Editor do Supabase.
          </p>
        </div>
      </div>
    </div>
  );
}

