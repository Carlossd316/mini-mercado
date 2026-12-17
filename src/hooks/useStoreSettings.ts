"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import {
  DEFAULT_STORE_SETTINGS,
  type StoreSettings,
} from "@/lib/storeSettings";

const LOCAL_STORAGE_KEY = "mini_mercado_store_settings_v1";

function mergeSettings(raw: Partial<StoreSettings> | null | undefined): StoreSettings {
  return {
    ...DEFAULT_STORE_SETTINGS,
    ...(raw || {}),
  };
}

function readLocalSettings(): StoreSettings {
  if (typeof window === "undefined") return DEFAULT_STORE_SETTINGS;
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return DEFAULT_STORE_SETTINGS;
    return mergeSettings(JSON.parse(raw) as Partial<StoreSettings>);
  } catch {
    return DEFAULT_STORE_SETTINGS;
  }
}

function writeLocalSettings(settings: StoreSettings) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Quota localStorage cheia
  }
}

export function useStoreSettings() {
  const [settings, setSettings] = useState<StoreSettings>(DEFAULT_STORE_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [cloudSynced, setCloudSynced] = useState<boolean>(false);
  const [cloudTableMissing, setCloudTableMissing] = useState<boolean>(false);

  // Carrega imediatamente do cache local e depois sincroniza do Supabase
  useEffect(() => {
    const cached = readLocalSettings();
    setSettings(cached);

    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }

    let cancelled = false;

    const loadFromCloud = async () => {
      const { data, error } = await supabase
        .from("store_settings")
        .select("settings")
        .eq("id", "default")
        .maybeSingle<{ settings: Partial<StoreSettings> }>();

      if (cancelled) return;

      if (error) {
        if (
          error.code === "42P01" ||
          error.code === "PGRST205" ||
          error.message.toLowerCase().includes("store_settings") ||
          error.message.toLowerCase().includes("does not exist") ||
          error.message.toLowerCase().includes("could not find the table")
        ) {
          setCloudTableMissing(true);
        }
        setCloudSynced(false);
        setLoading(false);
        return;
      }

      setCloudTableMissing(false);
      setCloudSynced(true);

      if (data?.settings) {
        const merged = mergeSettings(data.settings);
        setSettings(merged);
        writeLocalSettings(merged);
      } else if (typeof window !== "undefined" && localStorage.getItem(LOCAL_STORAGE_KEY)) {
        // Se a nuvem ainda está vazia mas este aparelho já tem uma personalização local, sobe automaticamente!
        const localSaved = readLocalSettings();
        await supabase.from("store_settings").upsert(
          {
            id: "default",
            settings: localSaved,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "id" }
        );
      }
      setLoading(false);
    };

    loadFromCloud();

    // Escuta atualizações em tempo real de outros aparelhos (canal único por componente)
    const channelName = `store-settings-live-${Math.random().toString(36).slice(2, 9)}`;
    const channel = supabase
      .channel(channelName)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "store_settings",
          filter: "id=eq.default",
        },
        (payload) => {
          const row = payload.new as { settings?: Partial<StoreSettings> } | null;
          if (row?.settings) {
            const merged = mergeSettings(row.settings);
            setSettings(merged);
            writeLocalSettings(merged);
          } else {
            loadFromCloud();
          }
        }
      )
      .subscribe();

    // Re-sincroniza ao voltar para a aba / acordar o tablet ou celular
    const onFocusOrVisible = () => {
      if (document.visibilityState === "visible") {
        loadFromCloud();
      }
    };
    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);

    // Sincronização entre abas no mesmo dispositivo
    const onStorage = (e: StorageEvent) => {
      if (e.key === LOCAL_STORAGE_KEY && e.newValue) {
        try {
          setSettings(mergeSettings(JSON.parse(e.newValue)));
        } catch {}
      }
    };
    window.addEventListener("storage", onStorage);

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const saveSettings = useCallback(
    async (
      next: StoreSettings
    ): Promise<{ ok: boolean; savedToCloud: boolean; tableMissing: boolean; error?: string }> => {
      const merged = mergeSettings(next);
      setSettings(merged);
      writeLocalSettings(merged);

      if (!isSupabaseConfigured) {
        return { ok: true, savedToCloud: false, tableMissing: false };
      }

      const { error } = await supabase.from("store_settings").upsert(
        {
          id: "default",
          settings: merged,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "id" }
      );

      if (error) {
        const isMissing =
          error.code === "42P01" ||
          error.message.toLowerCase().includes("store_settings") ||
          error.message.toLowerCase().includes("does not exist") ||
          error.message.toLowerCase().includes("could not find the table");
        setCloudTableMissing(isMissing);
        setCloudSynced(false);
        return {
          ok: true, // Já salvo localmente!
          savedToCloud: false,
          tableMissing: isMissing,
          error: error.message,
        };
      }

      setCloudTableMissing(false);
      setCloudSynced(true);
      return { ok: true, savedToCloud: true, tableMissing: false };
    },
    []
  );

  const resetSettings = useCallback(async () => {
    return saveSettings(DEFAULT_STORE_SETTINGS);
  }, [saveSettings]);

  return {
    settings,
    loading,
    cloudSynced,
    cloudTableMissing,
    saveSettings,
    resetSettings,
  };
}

