import type { MasterData, StaffingRecord } from "./types";

export const storageKey = "morino-machi-clinic-staffing-v2";
export const masterStorageKey = "morino-machi-clinic-masters-v1";

const today = () => new Date().toISOString().slice(0, 10);

const option = (name: string, note = "") => ({
  id: crypto.randomUUID(),
  name,
  note,
  active: true,
  updatedAt: today()
});

export const defaultMasters: MasterData = {
  workplaces: [option("もりのまちクリニック")],
  departments: ["経営", "医師", "事務部", "看護部", "医事課", "検査課", "放射線科"].map((name) => option(name)),
  roles: [
    "理事長",
    "院長",
    "医師 小児科",
    "医師 内科",
    "医師 耳鼻科",
    "医師 皮膚科",
    "事務長",
    "副事務長",
    "人事労務",
    "総務",
    "看護師",
    "准看護師",
    "看護助手",
    "美容施術スタッフ",
    "医療事務",
    "受付",
    "レセプト担当",
    "臨床検査技師",
    "検査補助",
    "診療放射線技師",
    "放射線科補助"
  ].map((name) => option(name)),
  clinicalDepartments: ["共通", "小児科", "内科", "耳鼻科", "皮膚科", "美容皮膚科"].map((name) => option(name)),
  employmentTypes: ["正規職員", "非常勤職員", "契約職員", "派遣職員"].map((name) => option(name)),
  positionTypes: ["役員", "管理職", "部門責任者", "一般職"].map((name) => option(name))
};

export const emptyRecord: StaffingRecord = {
  id: "",
  workplace: "もりのまちクリニック",
  department: "医事課",
  role: "医療事務",
  clinicalDepartment: "共通",
  employmentType: "正規職員",
  positionType: "一般職",
  requiredCount: 1,
  currentCount: 0,
  comment: "",
  notes: "",
  updatedAt: today()
};

export const sampleRecords: StaffingRecord[] = [
  ["経営", "理事長", "共通", "正規職員", "役員", 1, 1, "経営判断体制は維持できている。", "採用対象外"],
  ["経営", "院長", "共通", "正規職員", "管理職", 1, 0, "診療統括者が不在で、意思決定速度に影響する。", "最重要ポジション"],
  ["医師", "医師 小児科", "小児科", "正規職員", "部門責任者", 3, 1, "小児科の常勤医不足により診療枠が制限される。", "外来拡大に必須"],
  ["医師", "医師 内科", "内科", "正規職員", "一般職", 3, 2, "慢性疾患フォローの予約余力が不足。", "常勤1名を検討"],
  ["医師", "医師 耳鼻科", "耳鼻科", "非常勤職員", "一般職", 2, 1, "繁忙期の待ち時間が伸びやすい。", "曜日固定の非常勤候補"],
  ["医師", "医師 皮膚科", "皮膚科", "非常勤職員", "一般職", 2, 0, "新規診療枠の立ち上げに不足。", "週2日以上を想定"],
  ["事務部", "事務長", "共通", "正規職員", "管理職", 1, 0, "採用・財務・施設管理の統括者が不足。", "早期採用"],
  ["事務部", "副事務長", "共通", "正規職員", "管理職", 1, 0, "事務長補佐と現場改善を担う人員が不足。", "管理体制強化"],
  ["事務部", "人事労務", "共通", "正規職員", "一般職", 2, 1, "採用実務と勤怠管理の兼務負荷が高い。", "採用広報も担当"],
  ["事務部", "総務", "共通", "正規職員", "一般職", 2, 2, "現状維持で運用可能。", ""],
  ["看護部", "看護師", "共通", "正規職員", "部門責任者", 8, 5, "診療介助と処置室の同時運用に不足。", "リーダー候補含む"],
  ["看護部", "准看護師", "共通", "正規職員", "一般職", 3, 2, "土曜診療の人員余力が不足。", ""],
  ["看護部", "看護助手", "共通", "非常勤職員", "一般職", 4, 2, "診療準備と片付けの負担が看護師に偏っている。", "午前パート可"],
  ["看護部", "美容施術スタッフ", "美容皮膚科", "非常勤職員", "一般職", 2, 1, "美容メニューの予約枠拡大に不足。", "経験者優先"],
  ["医事課", "医療事務", "共通", "正規職員", "一般職", 5, 3, "会計・電話対応・入力業務の待ちが発生。", "レセ経験者歓迎"],
  ["医事課", "受付", "共通", "非常勤職員", "一般職", 4, 4, "現状は充足。", "繁忙期はシフト確認"],
  ["医事課", "レセプト担当", "共通", "正規職員", "部門責任者", 2, 1, "請求締め時期の属人化が強い。", "教育担当候補"],
  ["検査課", "臨床検査技師", "共通", "正規職員", "一般職", 3, 2, "検査ピーク時の待ち時間が伸びる。", "採血対応必須"],
  ["検査課", "検査補助", "共通", "非常勤職員", "一般職", 2, 1, "案内と検体搬送の補助が不足。", ""],
  ["放射線科", "診療放射線技師", "共通", "正規職員", "部門責任者", 2, 1, "検査予約枠と安全管理の両立に不足。", "責任者候補"],
  ["放射線科", "放射線科補助", "共通", "非常勤職員", "一般職", 2, 3, "補助枠はやや余剰。配置転換を検討可能。", "超過1名"],
  ["看護部", "看護師", "美容皮膚科", "非常勤職員", "一般職", 3, 1, "美容施術日の看護配置が不足。", "皮膚科経験歓迎"],
  ["医事課", "受付", "小児科", "正規職員", "一般職", 2, 1, "小児科の問診・予約案内に不足。", ""],
  ["事務部", "総務", "共通", "非常勤職員", "一般職", 1, 1, "備品管理は安定。", ""]
].map(([department, role, clinicalDepartment, employmentType, positionType, requiredCount, currentCount, comment, notes], index) => ({
  id: `sample-${String(index + 1).padStart(3, "0")}`,
  workplace: "もりのまちクリニック",
  department: String(department),
  role: String(role),
  clinicalDepartment: String(clinicalDepartment),
  employmentType: String(employmentType),
  positionType: String(positionType),
  requiredCount: Number(requiredCount),
  currentCount: Number(currentCount),
  comment: String(comment),
  notes: String(notes),
  updatedAt: "2026-06-18"
}));
