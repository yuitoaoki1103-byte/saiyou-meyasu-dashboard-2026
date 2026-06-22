import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactElement, RefObject } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import { defaultMasters, emptyRecord, masterStorageKey, sampleRecords, storageKey } from "./data";
import type { CalculatedRecord, MasterCategory, MasterData, MasterOption, Priority, StaffingRecord } from "./types";
import {
  activeNames,
  calculateRecord,
  countBy,
  formatNumber,
  masterLabels,
  mergeMasters,
  parseCsv,
  physicianShortageByClinicalDepartment,
  recordFieldByMaster,
  summarizeBy,
  toCsv
} from "./utils";
import {
  fetchChangeHistory,
  fetchRemoteSnapshot,
  getCurrentUser,
  isRemoteSyncConfigured,
  onAuthChange,
  saveRemoteSnapshot,
  signInWithEmail,
  signOut,
  subscribeRemoteSnapshot,
  supabase,
  type RemoteSnapshot
} from "./syncService";

type Tab = "dashboard" | "charts" | "all" | "shortage" | "priority" | "editor" | "masters";
type SaveStatus = "loading" | "dirty" | "saving" | "saved" | "error" | "conflict" | "local";
type HistoryItem = { version: number; changed_by: string; summary: string; created_at: string };

const tabs: { id: Tab; label: string }[] = [
  { id: "dashboard", label: "ダッシュボード" },
  { id: "charts", label: "グラフ分析" },
  { id: "all", label: "全体一覧" },
  { id: "shortage", label: "不足職種一覧" },
  { id: "priority", label: "採用優先リスト" },
  { id: "editor", label: "データ編集・CSV" },
  { id: "masters", label: "マスタ管理" }
];

const masterOrder: MasterCategory[] = ["workplaces", "departments", "roles", "clinicalDepartments", "employmentTypes", "positionTypes"];

const priorityOrder: Record<Priority, number> = { 最優先: 0, 高: 1, 中: 2, 低: 3 };
const priorityColors: Record<Priority, string> = { 最優先: "#dc2626", 高: "#f97316", 中: "#eab308", 低: "#16a34a" };
const chartColors = ["#dc2626", "#f97316", "#eab308", "#2563eb", "#7c3aed", "#0891b2", "#16a34a", "#64748b"];

const newId = () => crypto.randomUUID();
const today = () => new Date().toISOString().slice(0, 10);

function App() {
  const [tab, setTab] = useState<Tab>("dashboard");
  const [records, setRecords] = useState<StaffingRecord[]>(() => loadRecords());
  const [masters, setMasters] = useState<MasterData>(() => loadMasters());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<StaffingRecord>({ ...emptyRecord, id: newId() });
  const [saveStatus, setSaveStatus] = useState<SaveStatus>(isRemoteSyncConfigured ? "loading" : "local");
  const [saveError, setSaveError] = useState("");
  const [remoteVersion, setRemoteVersion] = useState(1);
  const [lastUpdatedBy, setLastUpdatedBy] = useState("ローカル");
  const [lastUpdatedAt, setLastUpdatedAt] = useState("");
  const [dirty, setDirty] = useState(false);
  const [changeSummary, setChangeSummary] = useState("データ更新");
  const [operatorName, setOperatorName] = useState(() => localStorage.getItem("morino-machi-operator-name") || "");
  const [currentUserEmail, setCurrentUserEmail] = useState("");
  const [loginEmail, setLoginEmail] = useState("");
  const [authMessage, setAuthMessage] = useState("");
  const [history, setHistory] = useState<HistoryItem[]>(() => loadLocalHistory());
  const fileRef = useRef<HTMLInputElement | null>(null);
  const dirtyRef = useRef(false);
  const versionRef = useRef(1);

  const calculated = useMemo(() => records.map(calculateRecord), [records]);
  const shortageRecords = useMemo(() => calculated.filter((record) => record.hiringNeed > 0), [calculated]);
  const priorityRecords = useMemo(
    () =>
      [...shortageRecords].sort((a, b) => {
        const priorityDiff = priorityOrder[a.priority] - priorityOrder[b.priority];
        return priorityDiff || b.hiringNeed - a.hiringNeed || a.department.localeCompare(b.department, "ja");
      }),
    [shortageRecords]
  );

  const stats = useMemo(() => {
    const sum = (items: CalculatedRecord[]) => items.reduce((total, record) => total + record.hiringNeed, 0);
    return {
      totalShortage: sum(shortageRecords),
      regularShortage: sum(shortageRecords.filter((record) => record.employmentType.includes("正規"))),
      partTimeShortage: sum(shortageRecords.filter((record) => record.employmentType.includes("非常勤"))),
      managerShortage: sum(
        shortageRecords.filter((record) => record.positionType.includes("管理職") || record.positionType.includes("責任者") || record.positionType.includes("役員"))
      ),
      doctorShortage: sum(shortageRecords.filter((record) => record.department === "医師" || record.role.includes("医師"))),
      nursingShortage: sum(shortageRecords.filter((record) => record.department === "看護部")),
      medicalOfficeShortage: sum(shortageRecords.filter((record) => record.department === "医事課")),
      urgentCount: shortageRecords.filter((record) => record.priority === "最優先").length,
      highCount: shortageRecords.filter((record) => record.priority === "高").length
    };
  }, [shortageRecords]);

  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);

  useEffect(() => {
    versionRef.current = remoteVersion;
  }, [remoteVersion]);

  useEffect(() => {
    localStorage.setItem("morino-machi-operator-name", operatorName);
  }, [operatorName]);

  useEffect(() => {
    let active = true;

    async function bootRemoteSync() {
      if (!isRemoteSyncConfigured) {
        setSaveStatus("local");
        setLastUpdatedAt(localStorage.getItem("morino-machi-last-updated-at") || "");
        setLastUpdatedBy(localStorage.getItem("morino-machi-last-updated-by") || "ローカル");
        return;
      }

      try {
        const user = await getCurrentUser();
        if (!active) return;
        setCurrentUserEmail(user?.email || "");

        const snapshot = await fetchRemoteSnapshot({ records, masters });
        if (!active) return;
        applyRemoteSnapshot(snapshot);
        setSaveStatus("saved");
        await refreshHistory();
      } catch (error) {
        setSaveStatus("error");
        setSaveError(error instanceof Error ? error.message : "初回同期に失敗しました。");
      }
    }

    const unsubscribeAuth = onAuthChange((user) => {
      setCurrentUserEmail(user?.email || "");
    });

    const channel = subscribeRemoteSnapshot(
      (snapshot) => {
        if (snapshot.version <= versionRef.current) return;
        if (dirtyRef.current) {
          setSaveStatus("conflict");
          setSaveError("他の担当者の更新があります。現在の未保存入力を確認してから再保存してください。");
          return;
        }
        applyRemoteSnapshot(snapshot);
        setSaveStatus("saved");
        void refreshHistory();
      },
      (message) => {
        setSaveStatus("error");
        setSaveError(message);
      }
    );

    void bootRemoteSync();

    return () => {
      active = false;
      unsubscribeAuth();
      if (channel && supabase) void supabase.removeChannel(channel);
    };
  }, []);

  useEffect(() => {
    if (!dirty) return;
    setSaveStatus(isRemoteSyncConfigured ? "dirty" : "local");
    const timer = window.setTimeout(() => {
      void saveNow();
    }, 1400);
    return () => window.clearTimeout(timer);
  }, [dirty, records, masters, operatorName, currentUserEmail, remoteVersion, changeSummary]);

  function markDirty(summary: string) {
    setChangeSummary(summary);
    setDirty(true);
    setSaveError("");
  }

  function applyRemoteSnapshot(snapshot: RemoteSnapshot) {
    setRecords(snapshot.records);
    setMasters(snapshot.masters);
    setRemoteVersion(snapshot.version);
    setLastUpdatedBy(snapshot.updatedBy);
    setLastUpdatedAt(snapshot.updatedAt);
    setDirty(false);
    localStorage.setItem(storageKey, JSON.stringify(snapshot.records));
    localStorage.setItem(masterStorageKey, JSON.stringify(snapshot.masters));
    localStorage.setItem("morino-machi-last-updated-by", snapshot.updatedBy);
    localStorage.setItem("morino-machi-last-updated-at", snapshot.updatedAt);
  }

  async function refreshHistory() {
    if (!isRemoteSyncConfigured) return;
    try {
      setHistory(await fetchChangeHistory());
    } catch {
      // 履歴取得に失敗しても、入力・保存の本体は止めない。
    }
  }

  function appendLocalHistory(summary: string, changedBy: string, changedAt: string) {
    const nextHistory = [
      { version: remoteVersion, changed_by: changedBy, summary, created_at: changedAt },
      ...history
    ].slice(0, 12);
    setHistory(nextHistory);
    localStorage.setItem("morino-machi-change-history", JSON.stringify(nextHistory));
  }

  async function saveNow() {
    if (!dirtyRef.current) return;
    const changedBy = currentUserEmail || operatorName.trim() || "担当者未設定";
    const changedAt = new Date().toISOString();

    localStorage.setItem(storageKey, JSON.stringify(records));
    localStorage.setItem(masterStorageKey, JSON.stringify(masters));
    localStorage.setItem("morino-machi-last-updated-by", changedBy);
    localStorage.setItem("morino-machi-last-updated-at", changedAt);

    if (!isRemoteSyncConfigured) {
      setLastUpdatedBy(changedBy);
      setLastUpdatedAt(changedAt);
      appendLocalHistory(changeSummary, changedBy, changedAt);
      setDirty(false);
      setSaveStatus("local");
      return;
    }

    if (!currentUserEmail) {
      setSaveStatus("error");
      setSaveError("共有保存にはSupabaseログインが必要です。メールでログインしてください。");
      return;
    }

    setSaveStatus("saving");
    const result = await saveRemoteSnapshot({ records, masters }, versionRef.current, changedBy, changeSummary);

    if (result.ok) {
      applyRemoteSnapshot(result.snapshot);
      setSaveStatus("saved");
      setSaveError("");
      await refreshHistory();
      return;
    }

    if (result.conflict) {
      setSaveStatus("conflict");
      setSaveError("他の担当者の保存と重なりました。画面内容を確認してから、もう一度編集してください。");
      if (result.snapshot && !dirtyRef.current) applyRemoteSnapshot(result.snapshot);
      return;
    }

    setSaveStatus("error");
    setSaveError(result.message);
  }

  function persistRecords(nextRecords: StaffingRecord[], summary = "データ更新") {
    setRecords(nextRecords);
    localStorage.setItem(storageKey, JSON.stringify(nextRecords));
    markDirty(summary);
  }

  function persistMasters(nextMasters: MasterData, summary = "マスタ更新") {
    setMasters(nextMasters);
    localStorage.setItem(masterStorageKey, JSON.stringify(nextMasters));
    markDirty(summary);
  }

  function saveRecord() {
    const normalized = {
      ...form,
      requiredCount: Number(form.requiredCount),
      currentCount: Number(form.currentCount),
      updatedAt: form.updatedAt || today()
    };
    const nextRecords = editingId
      ? records.map((record) => (record.id === editingId ? normalized : record))
      : [{ ...normalized, id: newId() }, ...records];
    persistRecords(nextRecords);
    clearForm();
    setTab("all");
  }

  function editRecord(record: StaffingRecord) {
    setEditingId(record.id);
    setForm(record);
    setTab("editor");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function deleteRecord(id: string) {
    const target = records.find((record) => record.id === id);
    if (!target) return;
    if (confirm(`${target.department} / ${target.role} を削除しますか？`)) {
      persistRecords(records.filter((record) => record.id !== id));
    }
  }

  function updateRecordNumber(id: string, field: "requiredCount" | "currentCount", value: number) {
    const normalized = Number.isFinite(value) ? Math.max(0, value) : 0;
    persistRecords(
      records.map((record) =>
        record.id === id
          ? {
              ...record,
              [field]: normalized,
              updatedAt: today()
            }
          : record
      )
    );
  }

  function updateRecordField(id: string, field: "employmentType", value: string) {
    persistRecords(
      records.map((record) =>
        record.id === id
          ? {
              ...record,
              [field]: value,
              updatedAt: today()
            }
          : record
      )
    );
  }

  function clearForm() {
    setEditingId(null);
    setForm({ ...emptyRecord, id: newId(), updatedAt: today() });
  }

  function resetSamples() {
    if (confirm("現在のデータとマスタを初期サンプルに戻しますか？")) {
      persistRecords(sampleRecords);
      persistMasters(defaultMasters);
      clearForm();
    }
  }

  function exportCsv() {
    const blob = new Blob([`\uFEFF${toCsv(records)}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "morino-machi-clinic-recruitment.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  async function importCsv(file: File | undefined) {
    if (!file) return;
    const imported = parseCsv(await file.text());
    if (imported.length === 0) {
      alert("取り込めるデータが見つかりませんでした。");
      return;
    }
    persistRecords(imported);
    clearForm();
    alert(`${imported.length}件を取り込みました。`);
    if (fileRef.current) fileRef.current.value = "";
  }

  function addMaster(category: MasterCategory, name: string, note: string) {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (masters[category].some((item) => item.name === trimmed)) {
      alert("同じ名称がすでに登録されています。");
      return;
    }
    persistMasters({
      ...masters,
      [category]: [{ id: newId(), name: trimmed, note, active: true, updatedAt: today() }, ...masters[category]]
    });
  }

  function updateMaster(category: MasterCategory, id: string, patch: Partial<MasterOption>) {
    const target = masters[category].find((item) => item.id === id);
    if (!target) return;
    const nextName = patch.name?.trim();
    if (nextName && nextName !== target.name && masters[category].some((item) => item.id !== id && item.name === nextName)) {
      alert("同じ名称がすでに登録されています。");
      return;
    }

    const nextMasters = {
      ...masters,
      [category]: masters[category].map((item) => (item.id === id ? { ...item, ...patch, name: nextName || item.name, updatedAt: today() } : item))
    };
    persistMasters(nextMasters);

    if (nextName && nextName !== target.name) {
      const field = recordFieldByMaster[category];
      persistRecords(records.map((record) => (record[field] === target.name ? { ...record, [field]: nextName, updatedAt: today() } : record)));
      if (form[field] === target.name) setForm({ ...form, [field]: nextName });
    }
  }

  function deleteMaster(category: MasterCategory, id: string) {
    const target = masters[category].find((item) => item.id === id);
    if (!target) return;
    const field = recordFieldByMaster[category];
    const usedCount = records.filter((record) => record[field] === target.name).length;
    if (usedCount > 0) {
      alert(`${masterLabels[category]}「${target.name}」は${usedCount}件のデータで使用中です。削除ではなく無効化してください。`);
      return;
    }
    if (confirm(`${masterLabels[category]}「${target.name}」を削除しますか？`)) {
      persistMasters({ ...masters, [category]: masters[category].filter((item) => item.id !== id) });
    }
  }

  async function handleLogin() {
    try {
      setAuthMessage("");
      await signInWithEmail(loginEmail.trim());
      setAuthMessage("確認メールを送信しました。メール内のリンクを開くと共有保存が有効になります。");
    } catch (error) {
      setAuthMessage(error instanceof Error ? error.message : "ログインメールの送信に失敗しました。");
    }
  }

  async function handleLogout() {
    await signOut();
    setCurrentUserEmail("");
  }

  const visibleRecords = tab === "shortage" ? shortageRecords : tab === "priority" ? priorityRecords : calculated;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-sm font-semibold text-emerald-700">もりのまちクリニック</p>
            <h1 className="mt-1 text-2xl font-bold tracking-normal text-slate-950 md:text-3xl">採用必要性ダッシュボード</h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
              必要定数と現状職員数を比較し、不足人数、採用優先度、マスタ変更を採用会議で確認できます。
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
            <Pill label="総不足" value={`${stats.totalShortage}名`} tone="danger" />
            <Pill label="最優先" value={`${stats.urgentCount}件`} tone="danger" />
            <Pill label="高" value={`${stats.highCount}件`} tone="warning" />
            <Pill label="マスタ" value={`${Object.values(masters).flat().length}件`} tone="neutral" />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6">
        <nav className="sticky top-0 z-20 -mx-4 border-b border-slate-200 bg-slate-50/95 px-4 py-3 backdrop-blur">
          <div className="flex gap-2 overflow-x-auto">
            {tabs.map((item) => (
              <button
                key={item.id}
                className={`shrink-0 rounded-md px-4 py-2 text-sm font-semibold transition ${
                  tab === item.id ? "bg-slate-950 text-white shadow-soft" : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100"
                }`}
                onClick={() => setTab(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </nav>

        <SyncPanel
          configured={isRemoteSyncConfigured}
          status={saveStatus}
          error={saveError}
          lastUpdatedBy={lastUpdatedBy}
          lastUpdatedAt={lastUpdatedAt}
          operatorName={operatorName}
          onOperatorNameChange={setOperatorName}
          currentUserEmail={currentUserEmail}
          loginEmail={loginEmail}
          onLoginEmailChange={setLoginEmail}
          onLogin={handleLogin}
          onLogout={handleLogout}
          authMessage={authMessage}
          history={history}
          onSaveNow={saveNow}
        />

        {tab === "dashboard" && <Dashboard stats={stats} records={calculated} priorityRecords={priorityRecords} />}
        {tab === "charts" && <Charts records={calculated} />}
        {(tab === "all" || tab === "shortage" || tab === "priority") && (
          <RecordsTable
            title={tabs.find((item) => item.id === tab)?.label || "一覧"}
            records={visibleRecords}
            masters={masters}
            onEdit={editRecord}
            onDelete={deleteRecord}
            onUpdateNumber={updateRecordNumber}
            onUpdateField={updateRecordField}
          />
        )}
        {tab === "editor" && (
          <Editor
            form={form}
            masters={masters}
            editing={Boolean(editingId)}
            onChange={setForm}
            onSave={saveRecord}
            onClear={clearForm}
            onExport={exportCsv}
            onImport={importCsv}
            onReset={resetSamples}
            fileRef={fileRef}
          />
        )}
        {tab === "masters" && (
          <MasterManager
            masters={masters}
            records={records}
            onAdd={addMaster}
            onUpdate={updateMaster}
            onDelete={deleteMaster}
            onReset={resetSamples}
          />
        )}
      </main>
    </div>
  );
}

function loadRecords() {
  try {
    const saved = localStorage.getItem(storageKey);
    if (!saved) return sampleRecords;
    const parsed = JSON.parse(saved) as StaffingRecord[];
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : sampleRecords;
  } catch {
    return sampleRecords;
  }
}

function loadMasters() {
  try {
    return mergeMasters(defaultMasters, JSON.parse(localStorage.getItem(masterStorageKey) || "null"));
  } catch {
    return defaultMasters;
  }
}

function loadLocalHistory(): HistoryItem[] {
  try {
    const parsed = JSON.parse(localStorage.getItem("morino-machi-change-history") || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function Pill({ label, value, tone }: { label: string; value: string; tone: "danger" | "warning" | "neutral" }) {
  const className =
    tone === "danger"
      ? "bg-red-50 text-red-700 ring-red-200"
      : tone === "warning"
        ? "bg-orange-50 text-orange-700 ring-orange-200"
        : "bg-slate-50 text-slate-700 ring-slate-200";
  return (
    <div className={`rounded-md px-3 py-2 text-right ring-1 ${className}`}>
      <div className="text-xs font-semibold">{label}</div>
      <div className="text-lg font-bold">{value}</div>
    </div>
  );
}

function SyncPanel({
  configured,
  status,
  error,
  lastUpdatedBy,
  lastUpdatedAt,
  operatorName,
  onOperatorNameChange,
  currentUserEmail,
  loginEmail,
  onLoginEmailChange,
  onLogin,
  onLogout,
  authMessage,
  history,
  onSaveNow
}: {
  configured: boolean;
  status: SaveStatus;
  error: string;
  lastUpdatedBy: string;
  lastUpdatedAt: string;
  operatorName: string;
  onOperatorNameChange: (value: string) => void;
  currentUserEmail: string;
  loginEmail: string;
  onLoginEmailChange: (value: string) => void;
  onLogin: () => void;
  onLogout: () => void;
  authMessage: string;
  history: HistoryItem[];
  onSaveNow: () => void;
}) {
  const statusMap: Record<SaveStatus, { label: string; className: string }> = {
    loading: { label: "読み込み中", className: "bg-slate-100 text-slate-700 ring-slate-200" },
    dirty: { label: "未保存変更あり", className: "bg-yellow-50 text-yellow-800 ring-yellow-200" },
    saving: { label: "保存中", className: "bg-blue-50 text-blue-700 ring-blue-200" },
    saved: { label: "保存済み", className: "bg-green-50 text-green-700 ring-green-200" },
    error: { label: "保存失敗", className: "bg-red-50 text-red-700 ring-red-200" },
    conflict: { label: "同時編集の確認が必要", className: "bg-orange-50 text-orange-700 ring-orange-200" },
    local: { label: configured ? "ローカル保存" : "ローカル保存のみ", className: "bg-slate-100 text-slate-700 ring-slate-200" }
  };
  const statusStyle = statusMap[status];

  return (
    <section className="mt-5 rounded-md bg-white p-4 shadow-soft ring-1 ring-slate-200">
      <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-md px-3 py-1 text-sm font-bold ring-1 ${statusStyle.className}`}>{statusStyle.label}</span>
            <button className="rounded-md bg-slate-950 px-3 py-1.5 text-xs font-bold text-white" onClick={onSaveNow}>
              今すぐ保存
            </button>
          </div>
          <div className="mt-3 grid gap-2 text-sm text-slate-700 sm:grid-cols-2">
            <div>最終更新者: <span className="font-semibold">{lastUpdatedBy || "未保存"}</span></div>
            <div>最終更新日時: <span className="font-semibold">{formatDateTime(lastUpdatedAt)}</span></div>
          </div>
          {error && <div className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm font-semibold text-red-700 ring-1 ring-red-200">{error}</div>}
          {!configured && (
            <div className="mt-3 rounded-md bg-yellow-50 px-3 py-2 text-sm text-yellow-900 ring-1 ring-yellow-200">
              Supabase未設定のため、この端末内だけに保存されています。複数人で共有するには環境変数とデータベース設定が必要です。
            </div>
          )}
        </div>

        <div className="grid gap-3">
          <label className="grid gap-1 text-sm font-semibold text-slate-700">
            担当者名
            <input className="rounded-md border border-slate-200 px-3 py-2" value={operatorName} onChange={(event) => onOperatorNameChange(event.target.value)} placeholder="例: 事務長 田中" />
          </label>
          {configured && (
            <div className="rounded-md bg-slate-50 p-3 ring-1 ring-slate-200">
              {currentUserEmail ? (
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span>ログイン中: <span className="font-semibold">{currentUserEmail}</span></span>
                  <button className="rounded-md bg-white px-3 py-1.5 text-xs font-bold text-slate-700 ring-1 ring-slate-200" onClick={onLogout}>ログアウト</button>
                </div>
              ) : (
                <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                  <input className="rounded-md border border-slate-200 px-3 py-2 text-sm" value={loginEmail} onChange={(event) => onLoginEmailChange(event.target.value)} placeholder="メールアドレスでログイン" />
                  <button className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-bold text-white" onClick={onLogin}>メール送信</button>
                </div>
              )}
              {authMessage && <div className="mt-2 text-sm text-slate-600">{authMessage}</div>}
            </div>
          )}
        </div>
      </div>

      <details className="mt-4">
        <summary className="cursor-pointer text-sm font-bold text-slate-700">変更履歴を表示</summary>
        <div className="mt-3 grid gap-2">
          {history.length === 0 ? (
            <div className="text-sm text-slate-500">変更履歴はまだありません。</div>
          ) : (
            history.map((item, index) => (
              <div key={`${item.version}-${item.created_at}-${index}`} className="rounded-md bg-slate-50 px-3 py-2 text-sm text-slate-700 ring-1 ring-slate-200">
                <span className="font-semibold">v{item.version}</span> / {item.changed_by || "不明"} / {formatDateTime(item.created_at)} / {item.summary}
              </div>
            ))
          )}
        </div>
      </details>
    </section>
  );
}

function formatDateTime(value: string) {
  if (!value) return "未保存";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("ja-JP", {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(date);
}

function Dashboard({ stats, records, priorityRecords }: { stats: Record<string, number>; records: CalculatedRecord[]; priorityRecords: CalculatedRecord[] }) {
  const departmentData = summarizeBy(records, "department").slice(0, 7);
  const urgent = priorityRecords.slice(0, 6);

  return (
    <section className="space-y-6 pt-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <Metric label="総不足人数" value={stats.totalShortage} unit="名" tone="danger" />
        <Metric label="正規職員不足人数" value={stats.regularShortage} unit="名" tone="danger" />
        <Metric label="非常勤職員不足人数" value={stats.partTimeShortage} unit="名" tone="warning" />
        <Metric label="管理職・役職者不足人数" value={stats.managerShortage} unit="名" tone="danger" />
        <Metric label="医師不足人数" value={stats.doctorShortage} unit="名" tone="danger" />
        <Metric label="看護部不足人数" value={stats.nursingShortage} unit="名" tone="warning" />
        <Metric label="医事課不足人数" value={stats.medicalOfficeShortage} unit="名" tone="warning" />
        <Metric label="最優先の件数" value={stats.urgentCount} unit="件" tone="danger" />
        <Metric label="高の件数" value={stats.highCount} unit="件" tone="warning" />
        <Metric label="登録データ" value={records.length} unit="件" tone="neutral" />
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.1fr_0.9fr]">
        <section className="rounded-md bg-white p-5 shadow-soft ring-1 ring-slate-200">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-lg font-bold">部門別不足人数</h2>
            <span className="rounded-md bg-red-50 px-3 py-1 text-sm font-semibold text-red-700 ring-1 ring-red-200">不足が大きい順</span>
          </div>
          <ChartFrame height={340}>
            <BarChart data={departmentData} margin={{ top: 12, right: 16, bottom: 36, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="name" angle={-20} textAnchor="end" height={70} interval={0} />
              <YAxis allowDecimals={false} />
              <Tooltip />
              <Bar dataKey="value" name="不足人数" radius={[4, 4, 0, 0]}>
                {departmentData.map((_, index) => <Cell key={index} fill={chartColors[index % chartColors.length]} />)}
              </Bar>
            </BarChart>
          </ChartFrame>
        </section>

        <section className="rounded-md bg-white p-5 shadow-soft ring-1 ring-slate-200">
          <h2 className="mb-4 text-lg font-bold">最優先で確認する採用枠</h2>
          <div className="space-y-3">
            {urgent.map((record) => (
              <div key={record.id} className="rounded-md border border-red-100 bg-red-50 p-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-red-800">{record.department}</div>
                    <div className="text-base font-bold text-slate-950">{record.role}</div>
                  </div>
                  <PriorityBadge priority={record.priority} />
                </div>
                <div className="mt-2 text-sm text-slate-700">
                  不足 {record.hiringNeed}名 / {record.employmentType} / {record.positionType}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </section>
  );
}

function Metric({ label, value, unit, tone }: { label: string; value: number; unit: string; tone: "danger" | "warning" | "neutral" }) {
  const toneClass =
    tone === "danger"
      ? "border-red-200 bg-red-50 text-red-700"
      : tone === "warning"
        ? "border-orange-200 bg-orange-50 text-orange-700"
        : "border-slate-200 bg-white text-slate-700";
  return (
    <div className={`rounded-md border p-4 ${toneClass}`}>
      <div className="text-sm font-semibold">{label}</div>
      <div className="mt-2 flex items-end gap-1">
        <span className="text-3xl font-bold">{formatNumber(value)}</span>
        <span className="pb-1 text-sm font-semibold">{unit}</span>
      </div>
    </div>
  );
}

function Charts({ records }: { records: CalculatedRecord[] }) {
  const charts = [
    { title: "部門別不足人数", data: summarizeBy(records, "department") },
    { title: "職種別不足人数", data: summarizeBy(records, "role").slice(0, 12) },
    { title: "雇用区分別不足人数", data: summarizeBy(records, "employmentType") },
    { title: "役職区分別不足人数", data: summarizeBy(records, "positionType") },
    { title: "採用優先度別件数", data: countBy(records, "priority"), pie: true },
    { title: "診療科別医師不足人数", data: physicianShortageByClinicalDepartment(records) }
  ];

  return (
    <section className="grid gap-5 pt-6 lg:grid-cols-2">
      {charts.map((chart) => (
        <section key={chart.title} className="rounded-md bg-white p-5 shadow-soft ring-1 ring-slate-200">
          <h2 className="mb-4 text-lg font-bold">{chart.title}</h2>
          <ChartFrame height={320}>
            {chart.pie ? (
              <PieChart>
                <Tooltip />
                <Legend />
                <Pie data={chart.data} dataKey="value" nameKey="name" innerRadius={62} outerRadius={106} paddingAngle={3}>
                  {chart.data.map((entry, index) => (
                    <Cell key={entry.name} fill={priorityColors[entry.name as Priority] || chartColors[index % chartColors.length]} />
                  ))}
                </Pie>
              </PieChart>
            ) : (
              <BarChart data={chart.data} margin={{ top: 12, right: 16, bottom: 56, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="name" angle={-25} textAnchor="end" height={84} interval={0} />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="value" name="不足人数" radius={[4, 4, 0, 0]}>
                  {chart.data.map((_, index) => <Cell key={index} fill={chartColors[index % chartColors.length]} />)}
                </Bar>
              </BarChart>
            )}
          </ChartFrame>
        </section>
      ))}
    </section>
  );
}

function ChartFrame({ children, height }: { children: ReactElement; height: number }) {
  return (
    <div style={{ width: "100%", height }}>
      <ResponsiveContainer>{children}</ResponsiveContainer>
    </div>
  );
}

function RecordsTable({
  title,
  records,
  masters,
  onEdit,
  onDelete,
  onUpdateNumber,
  onUpdateField
}: {
  title: string;
  records: CalculatedRecord[];
  masters: MasterData;
  onEdit: (record: StaffingRecord) => void;
  onDelete: (id: string) => void;
  onUpdateNumber: (id: string, field: "requiredCount" | "currentCount", value: number) => void;
  onUpdateField: (id: string, field: "employmentType", value: string) => void;
}) {
  return (
    <section className="pt-6">
      <div className="mb-4">
        <h2 className="text-xl font-bold">{title}</h2>
        <p className="mt-1 text-sm text-slate-600">{records.length}件を表示中</p>
      </div>
      <div className="overflow-hidden rounded-md bg-white shadow-soft ring-1 ring-slate-200">
        <div className="overflow-x-auto">
          <table className="min-w-[1280px] text-left text-sm">
            <thead className="bg-slate-100 text-xs font-bold text-slate-600">
              <tr>
                {["部門", "職種", "診療科", "雇用区分", "役職区分", "必要", "現状", "差引", "採用必要", "優先度", "判断コメント", "更新日", "操作"].map((header) => (
                  <th key={header} className="px-3 py-3">{header}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {records.map((record) => (
                <tr key={record.id} className="hover:bg-slate-50">
                  <td className="px-3 py-3 font-semibold">{record.department}</td>
                  <td className="px-3 py-3">{record.role}</td>
                  <td className="px-3 py-3">{record.clinicalDepartment}</td>
                  <td className="px-3 py-3">
                    <InlineSelect
                      label={`${record.role}の雇用区分`}
                      value={record.employmentType}
                      options={activeNames(masters.employmentTypes)}
                      onChange={(value) => onUpdateField(record.id, "employmentType", value)}
                    />
                  </td>
                  <td className="px-3 py-3">{record.positionType}</td>
                  <td className="px-3 py-3">
                    <InlineNumberInput
                      label={`${record.role}の必要定数`}
                      value={record.requiredCount}
                      onChange={(value) => onUpdateNumber(record.id, "requiredCount", value)}
                    />
                  </td>
                  <td className="px-3 py-3">
                    <InlineNumberInput
                      label={`${record.role}の現状職員数`}
                      value={record.currentCount}
                      onChange={(value) => onUpdateNumber(record.id, "currentCount", value)}
                    />
                  </td>
                  <td className="px-3 py-3"><StatusBadge record={record} /></td>
                  <td className="px-3 py-3 font-bold tabular-nums text-red-700">{record.hiringNeed}</td>
                  <td className="px-3 py-3"><PriorityBadge priority={record.priority} /></td>
                  <td className="max-w-sm px-3 py-3 text-slate-700">{record.comment || record.autoComment}</td>
                  <td className="px-3 py-3">{record.updatedAt}</td>
                  <td className="px-3 py-3">
                    <div className="flex gap-2">
                      <button className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white" onClick={() => onEdit(record)}>編集</button>
                      <button className="rounded-md bg-white px-3 py-1.5 text-xs font-semibold text-red-700 ring-1 ring-red-200" onClick={() => onDelete(record.id)}>削除</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

function StatusBadge({ record }: { record: CalculatedRecord }) {
  const className =
    record.status === "不足"
      ? "bg-red-50 text-red-700 ring-red-200"
      : record.status === "充足"
        ? "bg-green-50 text-green-700 ring-green-200"
        : "bg-violet-50 text-violet-700 ring-violet-200";
  const label = record.balance > 0 ? `+${record.balance}` : String(record.balance);
  return <span className={`inline-flex min-w-16 justify-center rounded-md px-2 py-1 font-bold ring-1 ${className}`}>{label}</span>;
}

function PriorityBadge({ priority }: { priority: Priority }) {
  const className =
    priority === "最優先"
      ? "bg-red-600 text-white"
      : priority === "高"
        ? "bg-orange-500 text-white"
        : priority === "中"
          ? "bg-yellow-300 text-yellow-950"
          : "bg-green-600 text-white";
  return <span className={`inline-flex rounded-md px-2.5 py-1 text-xs font-bold ${className}`}>{priority}</span>;
}

function InlineNumberInput({
  label,
  value,
  onChange
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <input
      aria-label={label}
      className="h-9 w-20 rounded-md border border-slate-200 bg-white px-2 text-right font-semibold tabular-nums text-slate-950 outline-none transition focus:border-slate-500"
      type="number"
      min={0}
      step={1}
      value={value}
      onChange={(event) => onChange(Number(event.target.value))}
    />
  );
}

function InlineSelect({
  label,
  value,
  options,
  onChange
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
}) {
  const merged = value && !options.includes(value) ? [value, ...options] : options;
  return (
    <select
      aria-label={label}
      className="h-9 w-32 rounded-md border border-slate-200 bg-white px-2 text-sm font-semibold text-slate-950 outline-none transition focus:border-slate-500"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {merged.map((option) => (
        <option key={option} value={option}>
          {option}
        </option>
      ))}
    </select>
  );
}

function Editor({
  form,
  masters,
  editing,
  onChange,
  onSave,
  onClear,
  onExport,
  onImport,
  onReset,
  fileRef
}: {
  form: StaffingRecord;
  masters: MasterData;
  editing: boolean;
  onChange: (record: StaffingRecord) => void;
  onSave: () => void;
  onClear: () => void;
  onExport: () => void;
  onImport: (file: File | undefined) => void;
  onReset: () => void;
  fileRef: RefObject<HTMLInputElement | null>;
}) {
  const preview = calculateRecord(form);
  const set = (key: keyof StaffingRecord, value: string | number) => onChange({ ...form, [key]: value });

  return (
    <section className="grid gap-5 pt-6 lg:grid-cols-[1fr_360px]">
      <div className="rounded-md bg-white p-5 shadow-soft ring-1 ring-slate-200">
        <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-xl font-bold">{editing ? "データ編集" : "データ追加"}</h2>
          <button className="rounded-md bg-slate-100 px-4 py-2 text-sm font-semibold text-slate-700 ring-1 ring-slate-200" onClick={onClear}>新規入力</button>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <SelectField label="事業所名" value={form.workplace} options={activeNames(masters.workplaces)} onChange={(value) => set("workplace", value)} />
          <SelectField label="部門" value={form.department} options={activeNames(masters.departments)} onChange={(value) => set("department", value)} />
          <SelectField label="職種" value={form.role} options={activeNames(masters.roles)} onChange={(value) => set("role", value)} />
          <SelectField label="診療科" value={form.clinicalDepartment} options={activeNames(masters.clinicalDepartments)} onChange={(value) => set("clinicalDepartment", value)} />
          <SelectField label="雇用区分" value={form.employmentType} options={activeNames(masters.employmentTypes)} onChange={(value) => set("employmentType", value)} />
          <SelectField label="役職区分" value={form.positionType} options={activeNames(masters.positionTypes)} onChange={(value) => set("positionType", value)} />
          <Field label="必要定数" value={form.requiredCount} type="number" onChange={(value) => set("requiredCount", Number(value))} />
          <Field label="現状職員数" value={form.currentCount} type="number" onChange={(value) => set("currentCount", Number(value))} />
          <Field label="更新日" value={form.updatedAt} type="date" onChange={(value) => set("updatedAt", value)} />
          <div className="grid grid-cols-3 gap-2 rounded-md bg-slate-50 p-3 ring-1 ring-slate-200">
            <MiniResult label="差引人数" value={preview.balance} />
            <MiniResult label="採用必要" value={preview.hiringNeed} />
            <div>
              <div className="mb-2 text-xs font-bold text-slate-500">採用優先度</div>
              <PriorityBadge priority={preview.priority} />
            </div>
          </div>
          <TextArea label="採用判断コメント" value={form.comment} onChange={(value) => set("comment", value)} />
          <TextArea label="備考" value={form.notes} onChange={(value) => set("notes", value)} />
        </div>

        <div className="mt-5 flex flex-wrap gap-3">
          <button className="rounded-md bg-slate-950 px-5 py-2.5 text-sm font-bold text-white" onClick={onSave}>保存</button>
          <button className="rounded-md bg-white px-5 py-2.5 text-sm font-bold text-slate-700 ring-1 ring-slate-200" onClick={onClear}>クリア</button>
        </div>
      </div>

      <aside className="space-y-5">
        <div className="rounded-md bg-white p-5 shadow-soft ring-1 ring-slate-200">
          <h3 className="text-lg font-bold">CSVインポート・エクスポート</h3>
          <div className="mt-4 grid gap-3">
            <button className="rounded-md bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white" onClick={onExport}>CSVエクスポート</button>
            <input ref={fileRef} type="file" accept=".csv,text/csv" className="text-sm" onChange={(event) => onImport(event.target.files?.[0])} />
            <button className="rounded-md bg-white px-4 py-2.5 text-sm font-bold text-slate-700 ring-1 ring-slate-200" onClick={onReset}>サンプルデータに戻す</button>
          </div>
        </div>
        <div className="rounded-md bg-slate-900 p-5 text-white shadow-soft">
          <h3 className="text-lg font-bold">現在の判定</h3>
          <div className="mt-4 space-y-2 text-sm">
            <div>状態: {preview.status}</div>
            <div>差引人数: {preview.balance}</div>
            <div>採用必要人数: {preview.hiringNeed}</div>
            <div>{preview.autoComment}</div>
          </div>
        </div>
      </aside>
    </section>
  );
}

function MasterManager({
  masters,
  records,
  onAdd,
  onUpdate,
  onDelete,
  onReset
}: {
  masters: MasterData;
  records: StaffingRecord[];
  onAdd: (category: MasterCategory, name: string, note: string) => void;
  onUpdate: (category: MasterCategory, id: string, patch: Partial<MasterOption>) => void;
  onDelete: (category: MasterCategory, id: string) => void;
  onReset: () => void;
}) {
  const [category, setCategory] = useState<MasterCategory>("roles");
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const field = recordFieldByMaster[category];
  const items = masters[category];

  function submit() {
    onAdd(category, name, note);
    setName("");
    setNote("");
  }

  return (
    <section className="grid gap-5 pt-6 lg:grid-cols-[280px_1fr]">
      <aside className="rounded-md bg-white p-4 shadow-soft ring-1 ring-slate-200">
        <h2 className="text-lg font-bold">マスタ管理</h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">職種や役職を増やしたい場合はここで登録します。名称変更は既存データにも反映されます。</p>
        <div className="mt-4 grid gap-2">
          {masterOrder.map((key) => (
            <button
              key={key}
              className={`rounded-md px-3 py-2 text-left text-sm font-semibold ring-1 ${
                category === key ? "bg-slate-950 text-white ring-slate-950" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50"
              }`}
              onClick={() => setCategory(key)}
            >
              {masterLabels[key]} <span className="float-right opacity-80">{masters[key].length}</span>
            </button>
          ))}
        </div>
        <button className="mt-5 w-full rounded-md bg-white px-4 py-2 text-sm font-bold text-red-700 ring-1 ring-red-200" onClick={onReset}>
          初期状態に戻す
        </button>
      </aside>

      <div className="space-y-5">
        <section className="rounded-md bg-white p-5 shadow-soft ring-1 ring-slate-200">
          <h3 className="text-xl font-bold">{masterLabels[category]}の追加</h3>
          <div className="mt-4 grid gap-3 md:grid-cols-[1fr_1fr_auto]">
            <Field label="名称" value={name} onChange={setName} />
            <Field label="メモ" value={note} onChange={setNote} />
            <button className="self-end rounded-md bg-slate-950 px-5 py-2.5 text-sm font-bold text-white" onClick={submit}>追加</button>
          </div>
        </section>

        <section className="overflow-hidden rounded-md bg-white shadow-soft ring-1 ring-slate-200">
          <div className="border-b border-slate-200 px-5 py-4">
            <h3 className="text-xl font-bold">{masterLabels[category]}一覧</h3>
            <p className="mt-1 text-sm text-slate-600">使用中の項目は削除できません。使わない項目は無効化できます。</p>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-[900px] text-left text-sm">
              <thead className="bg-slate-100 text-xs font-bold text-slate-600">
                <tr>
                  <th className="px-3 py-3">名称</th>
                  <th className="px-3 py-3">メモ</th>
                  <th className="px-3 py-3">状態</th>
                  <th className="px-3 py-3">使用件数</th>
                  <th className="px-3 py-3">更新日</th>
                  <th className="px-3 py-3">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((item) => {
                  const usedCount = records.filter((record) => record[field] === item.name).length;
                  return (
                    <tr key={item.id}>
                      <td className="px-3 py-3">
                        <input
                          className="w-full rounded-md border border-slate-200 px-3 py-2"
                          value={item.name}
                          onChange={(event) => onUpdate(category, item.id, { name: event.target.value })}
                        />
                      </td>
                      <td className="px-3 py-3">
                        <input
                          className="w-full rounded-md border border-slate-200 px-3 py-2"
                          value={item.note}
                          onChange={(event) => onUpdate(category, item.id, { note: event.target.value })}
                        />
                      </td>
                      <td className="px-3 py-3">
                        <button
                          className={`rounded-md px-3 py-1.5 text-xs font-bold ${item.active ? "bg-green-50 text-green-700 ring-1 ring-green-200" : "bg-slate-100 text-slate-600 ring-1 ring-slate-200"}`}
                          onClick={() => onUpdate(category, item.id, { active: !item.active })}
                        >
                          {item.active ? "有効" : "無効"}
                        </button>
                      </td>
                      <td className="px-3 py-3 font-semibold tabular-nums">{usedCount}件</td>
                      <td className="px-3 py-3">{item.updatedAt}</td>
                      <td className="px-3 py-3">
                        <button className="rounded-md bg-white px-3 py-1.5 text-xs font-semibold text-red-700 ring-1 ring-red-200" onClick={() => onDelete(category, item.id)}>
                          削除
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </section>
  );
}

function Field({ label, value, type = "text", onChange }: { label: string; value: string | number; type?: string; onChange: (value: string) => void }) {
  return (
    <label className="grid gap-1.5 text-sm font-semibold text-slate-700">
      {label}
      <input
        className="rounded-md border border-slate-200 bg-white px-3 py-2 text-slate-950 outline-none ring-0 transition focus:border-slate-500"
        type={type}
        value={value}
        min={type === "number" ? 0 : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

function SelectField({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (value: string) => void }) {
  const merged = value && !options.includes(value) ? [value, ...options] : options;
  return (
    <label className="grid gap-1.5 text-sm font-semibold text-slate-700">
      {label}
      <select className="rounded-md border border-slate-200 bg-white px-3 py-2 text-slate-950 outline-none transition focus:border-slate-500" value={value} onChange={(event) => onChange(event.target.value)}>
        {merged.map((option) => <option key={option} value={option}>{option}</option>)}
      </select>
    </label>
  );
}

function TextArea({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="grid gap-1.5 text-sm font-semibold text-slate-700 md:col-span-2">
      {label}
      <textarea className="min-h-24 rounded-md border border-slate-200 bg-white px-3 py-2 text-slate-950 outline-none transition focus:border-slate-500" value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

function MiniResult({ label, value }: { label: string; value: number }) {
  const className = value > 0 ? "text-red-700" : value === 0 ? "text-green-700" : "text-violet-700";
  return (
    <div>
      <div className="text-xs font-bold text-slate-500">{label}</div>
      <div className={`mt-1 text-2xl font-bold ${className}`}>{value}</div>
    </div>
  );
}

export default App;
