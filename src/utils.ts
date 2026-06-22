import type { CalculatedRecord, MasterCategory, MasterData, MasterOption, Priority, StaffingRecord } from "./types";

const criticalRoles = ["医師", "院長", "事務長", "副事務長"];

export const masterLabels: Record<MasterCategory, string> = {
  workplaces: "事業所",
  departments: "部門",
  roles: "職種",
  clinicalDepartments: "診療科",
  employmentTypes: "雇用区分",
  positionTypes: "役職区分"
};

export const recordFieldByMaster: Record<MasterCategory, keyof StaffingRecord> = {
  workplaces: "workplace",
  departments: "department",
  roles: "role",
  clinicalDepartments: "clinicalDepartment",
  employmentTypes: "employmentType",
  positionTypes: "positionType"
};

export const formatNumber = (value: number) => value.toLocaleString("ja-JP");

export function activeNames(items: MasterOption[]) {
  return items.filter((item) => item.active).map((item) => item.name);
}

export function calculateRecord(record: StaffingRecord): CalculatedRecord {
  const balance = record.requiredCount - record.currentCount;
  const hiringNeed = Math.max(balance, 0);
  const isCriticalRole = criticalRoles.some((keyword) => record.role.includes(keyword));
  const isDepartmentLead = record.positionType.includes("部門責任者");
  const isRegularShortage = record.employmentType.includes("正規") && hiringNeed > 0;
  let priority: Priority = "低";

  if (hiringNeed > 0 && (isCriticalRole || isDepartmentLead || hiringNeed >= 3)) {
    priority = "最優先";
  } else if (hiringNeed === 2 || isRegularShortage) {
    priority = "高";
  } else if (hiringNeed === 1) {
    priority = "中";
  }

  const status = balance > 0 ? "不足" : balance === 0 ? "充足" : "超過";
  const autoComment =
    status === "不足"
      ? `${record.role}が${hiringNeed}名不足しています。採用優先度は「${priority}」です。`
      : status === "充足"
        ? `${record.role}は必要定数を満たしています。`
        : `${record.role}は${Math.abs(balance)}名超過しています。配置や兼務を確認してください。`;

  return { ...record, balance, hiringNeed, priority, status, autoComment };
}

export function summarizeBy(records: CalculatedRecord[], key: keyof CalculatedRecord) {
  const grouped = new Map<string, number>();
  records.forEach((record) => {
    const label = String(record[key] || "未設定");
    grouped.set(label, (grouped.get(label) || 0) + record.hiringNeed);
  });
  return Array.from(grouped.entries())
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value);
}

export function countBy(records: CalculatedRecord[], key: keyof CalculatedRecord) {
  const grouped = new Map<string, number>();
  records.forEach((record) => {
    const label = String(record[key] || "未設定");
    grouped.set(label, (grouped.get(label) || 0) + 1);
  });
  return Array.from(grouped.entries()).map(([name, value]) => ({ name, value }));
}

export function physicianShortageByClinicalDepartment(records: CalculatedRecord[]) {
  return summarizeBy(
    records.filter((record) => record.department === "医師" || record.role.includes("医師")),
    "clinicalDepartment"
  );
}

export function mergeMasters(base: MasterData, saved: unknown): MasterData {
  if (!saved || typeof saved !== "object") return base;
  const next = { ...base };
  (Object.keys(base) as MasterCategory[]).forEach((key) => {
    const value = (saved as Partial<MasterData>)[key];
    if (Array.isArray(value)) {
      const byName = new Map<string, MasterOption>();
      [...base[key], ...value].forEach((item) => {
        if (item?.name) byName.set(item.name, { ...item, active: item.active !== false });
      });
      next[key] = Array.from(byName.values());
    }
  });
  return next;
}

export function toCsv(records: StaffingRecord[]) {
  const labels = [
    "事業所名",
    "部門",
    "職種",
    "診療科",
    "雇用区分",
    "役職区分",
    "必要定数",
    "現状職員数",
    "差引人数",
    "採用必要人数",
    "採用優先度",
    "採用判断コメント",
    "備考",
    "更新日"
  ];
  const escape = (value: unknown) => `"${String(value ?? "").replaceAll('"', '""')}"`;
  const body = records.map((record) => {
    const calculated = calculateRecord(record);
    return [
      record.workplace,
      record.department,
      record.role,
      record.clinicalDepartment,
      record.employmentType,
      record.positionType,
      record.requiredCount,
      record.currentCount,
      calculated.balance,
      calculated.hiringNeed,
      calculated.priority,
      record.comment || calculated.autoComment,
      record.notes,
      record.updatedAt
    ]
      .map(escape)
      .join(",");
  });
  return [labels.map(escape).join(","), ...body].join("\n");
}

export function parseCsv(text: string): StaffingRecord[] {
  const rows = parseRows(text.replace(/^\uFEFF/, "")).filter((row) => row.some((cell) => cell.trim()));
  if (rows.length < 2) return [];

  return rows.slice(1).map((row, index) => {
    const hasCalculatedColumns = row.length >= 14;
    return {
      id: `csv-${Date.now()}-${index}`,
      workplace: row[0] || "もりのまちクリニック",
      department: row[1] || "未設定",
      role: row[2] || "未設定",
      clinicalDepartment: row[3] || "共通",
      employmentType: row[4] || "正規職員",
      positionType: row[5] || "一般職",
      requiredCount: Number(row[6]) || 0,
      currentCount: Number(row[7]) || 0,
      comment: hasCalculatedColumns ? row[11] || "" : row[8] || "",
      notes: hasCalculatedColumns ? row[12] || "" : row[9] || "",
      updatedAt: hasCalculatedColumns ? row[13] || new Date().toISOString().slice(0, 10) : row[10] || new Date().toISOString().slice(0, 10)
    };
  });
}

function parseRows(text: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    const next = text[i + 1];
    if (char === '"' && quoted && next === '"') {
      cell += '"';
      i += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === "," && !quoted) {
      row.push(cell);
      cell = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && next === "\n") i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }

  row.push(cell);
  rows.push(row);
  return rows;
}
