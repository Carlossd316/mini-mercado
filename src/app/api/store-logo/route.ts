import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

export async function GET() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const supabaseKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    "";

  if (!supabaseUrl || !supabaseKey) {
    return new NextResponse("Supabase not configured", { status: 404 });
  }

  const supabase = createClient(supabaseUrl, supabaseKey);
  const { data } = await supabase
    .from("store_settings")
    .select("settings")
    .eq("id", "default")
    .maybeSingle<{ settings?: { logo_data_url?: string | null } }>();

  const dataUrl = data?.settings?.logo_data_url;
  if (!dataUrl || !dataUrl.startsWith("data:image/")) {
    return new NextResponse("Logo not found", { status: 404 });
  }

  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) {
    return new NextResponse("Invalid logo format", { status: 400 });
  }

  const mimeType = match[1];
  const buffer = Buffer.from(match[2], "base64");

  return new NextResponse(buffer, {
    status: 200,
    headers: {
      "Content-Type": mimeType,
      "Cache-Control": "no-store, max-age=0",
      "Access-Control-Allow-Origin": "*",
    },
  });
}

