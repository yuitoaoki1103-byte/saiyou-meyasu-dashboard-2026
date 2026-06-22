export type Priority = "最優先" | "高" | "中" | "低";

export type StaffingRecord = {
  id: string;
  workplace: string;
  department: string;
  role: string;
  clinicalDepartment: string;
  employmentType: string;
  positionType: string;
  requiredCount: number;
  currentCount: number;
  comment: string;
  notes: string;
  updatedAt: string;
};

export type CalculatedRecord = StaffingRecord & {
  balance: number;
  hiringNeed: number;
  priority: Priority;
  status: "不足" | "充足" | "超過";
  autoComment: string;
};

export type MasterCategory =
  | "workplaces"
  | "departments"
  | "roles"
  | "clinicalDepartments"
  | "employmentTypes"
  | "positionTypes";

export type MasterOption = {
  id: string;
  name: string;
  note: string;
  active: boolean;
  updatedAt: string;
};

export type MasterData = Record<MasterCategory, MasterOption[]>;
