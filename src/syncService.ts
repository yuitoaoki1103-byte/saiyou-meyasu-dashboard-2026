import { createClient, type RealtimeChannel, type User } from "@supabase/supabase-js";
import type { MasterData, StaffingRecord } from "./types";

export type RemoteSnapshot = {
  records: StaffingRecord[];
  masters: MasterData;
  version: number;
  updatedBy: string;
  updatedAt: string;
};

export type SaveResult =
  | { ok: true; snapshot: RemoteSnapshot }
  | { ok: false; conflict: true; snapshot: RemoteSnapshot | null }
  | { ok: false; conflict: false; message: string };

const documentTable = "clinic_staffing_documents";
const historyTable = "clinic_staffing_change_history";
const documentId = "morino-machi-clinic-main";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isRemoteSyncConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase = isRemoteSyncConfigured ? createClient(supabaseUrl!, supabaseAnonKey!) : null;

export async function getCurrentUser(): Promise<User | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getUser();
  return data.user;
}

export function onAuthChange(callback: (user: User | null) => void) {
  if (!supabase) return () => undefined;
  const { data } = supabase.auth.onAuthStateChange((_event: string, session: { user?: User } | null) => callback(session?.user ?? null));
  return () => data.subscription.unsubscribe();
}

export async function signInWithEmail(email: string) {
  if (!supabase) throw new Error("Supabaseが未設定です。");
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      emailRedirectTo: window.location.origin
    }
  });
  if (error) throw error;
}

export async function signOut() {
  if (!supabase) return;
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export async function fetchRemoteSnapshot(fallback: Pick<RemoteSnapshot, "records" | "masters">): Promise<RemoteSnapshot> {
  if (!supabase) return toLocalSnapshot(fallback);

  const { data, error } = await supabase.from(documentTable).select("*").eq("id", documentId).maybeSingle();
  if (error) throw error;

  if (!data) {
    const initial = {
      id: documentId,
      records: fallback.records,
      masters: fallback.masters,
      version: 1,
      updated_by: "初期データ",
      updated_at: new Date().toISOString()
    };
    const { data: inserted, error: insertError } = await supabase.from(documentTable).insert(initial).select("*").single();
    if (insertError) throw insertError;
    return normalizeSnapshot(inserted);
  }

  return normalizeSnapshot(data);
}

export async function saveRemoteSnapshot(
  snapshot: Pick<RemoteSnapshot, "records" | "masters">,
  expectedVersion: number,
  updatedBy: string,
  summary: string
): Promise<SaveResult> {
  if (!supabase) {
    return { ok: true, snapshot: { ...snapshot, version: expectedVersion, updatedBy, updatedAt: new Date().toISOString() } };
  }

  const nextVersion = expectedVersion + 1;
  const payload = {
    records: snapshot.records,
    masters: snapshot.masters,
    version: nextVersion,
    updated_by: updatedBy,
    updated_at: new Date().toISOString()
  };

  const { data, error } = await supabase
    .from(documentTable)
    .update(payload)
    .eq("id", documentId)
    .eq("version", expectedVersion)
    .select("*")
    .maybeSingle();

  if (error) return { ok: false, conflict: false, message: error.message };
  if (!data) {
    const latest = await fetchRemoteSnapshot(snapshot).catch(() => null);
    return { ok: false, conflict: true, snapshot: latest };
  }

  const saved = normalizeSnapshot(data);
  await supabase.from(historyTable).insert({
    document_id: documentId,
    version: saved.version,
    changed_by: updatedBy,
    summary,
    records: snapshot.records,
    masters: snapshot.masters
  });

  return { ok: true, snapshot: saved };
}

export function subscribeRemoteSnapshot(
  onChange: (snapshot: RemoteSnapshot) => void,
  onError: (message: string) => void
): RealtimeChannel | null {
  if (!supabase) return null;

  return supabase
    .channel("clinic-staffing-document-sync")
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: documentTable, filter: `id=eq.${documentId}` },
      (payload: { new?: unknown }) => {
        if (payload.new) onChange(normalizeSnapshot(payload.new));
      }
    )
    .subscribe((status: string, error?: { message?: string }) => {
      if (error) onError(error.message || "リアルタイム更新の接続に失敗しました。");
      if (status === "CHANNEL_ERROR") onError("リアルタイム更新の接続に失敗しました。");
    });
}

export async function fetchChangeHistory() {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from(historyTable)
    .select("version, changed_by, summary, created_at")
    .eq("document_id", documentId)
    .order("created_at", { ascending: false })
    .limit(12);
  if (error) throw error;
  return data ?? [];
}

function normalizeSnapshot(data: any): RemoteSnapshot {
  return {
    records: Array.isArray(data.records) ? data.records : [],
    masters: data.masters,
    version: Number(data.version || 1),
    updatedBy: data.updated_by || "不明",
    updatedAt: data.updated_at || new Date().toISOString()
  };
}

function toLocalSnapshot(fallback: Pick<RemoteSnapshot, "records" | "masters">): RemoteSnapshot {
  return {
    ...fallback,
    version: 1,
    updatedBy: "ローカル",
    updatedAt: new Date().toISOString()
  };
}
