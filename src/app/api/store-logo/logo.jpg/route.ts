import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";

export const dynamic = "force-dynamic";

/**
 * Converte automaticamente a logo salva no Supabase (WebP, PNG, JPEG ou SVG)
 * para um JPEG nítido em fundo branco (240px de largura), 100% compatível
 * com impressoras térmicas 58mm e o app Thermer (Bluetooth Print).
 */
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

  try {
    const rawBuffer = Buffer.from(match[2], "base64");
    const thermalJpg = await sharp(rawBuffer)
      .resize({
        width: 240,
        height: 150,
        fit: "inside",
        withoutEnlargement: true,
      })
      .flatten({ background: "#ffffff" })
      .grayscale()
      .normalize()
      .jpeg({ quality: 92 })
      .toBuffer();

    return new NextResponse(new Uint8Array(thermalJpg), {
      status: 200,
      headers: {
        "Content-Type": "image/jpeg",
        "Cache-Control": "no-store, max-age=0",
        "Access-Control-Allow-Origin": "*",
      },
    });
  } catch {
    return new NextResponse("Failed to convert logo", { status: 500 });
  }
}

