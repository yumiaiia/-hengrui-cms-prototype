import { moduleForPermission } from "./permissions";
export type Kind = "PDF" | "PPT" | "Word" | "图片" | "视频" | "网页";
/** 异步任务/文件解析进度。只在待归档批次与任务记录中出现；
 *  已归档的正式版本恒为「完成」，不会出现排队中、处理中或失败。 */
export type Process = "排队中" | "处理中" | "完成" | "部分失败" | "失败";
export type Permission =
  | "upload"
  | "edit"
  | "publish"
  | "exempt"
  | "tags"
  | "taxonomy"
  | "void"
  | "export"
  | "evidence"
  | "admin"
  | "audit";
export const permissionNames: Record<Permission, string> = {
  upload: "上传内容",
  edit: "编辑内容与审批",
  publish: "创建与提交发布",
  exempt: "免登记审批",
  tags: "维护内容标签",
  taxonomy: "维护标签库与推荐",
  void: "作废内容",
  export: "下载与导出",
  evidence: "查看与下载审批截图",
  admin: "用户与角色管理",
  audit: "查看操作审计",
};
export const accounts = ["自免医时空", "爱医慢时空", "爱医时空", "爱眼医时空"];
export const primaryTagId = (name: string) =>
  `primary-${encodeURIComponent(name)}`;
export interface Evidence {
  id: string;
  name: string;
  url?: string;
  fileKey?: string;
  number: string;
  title: string;
  expiry: string;
  status: "一致" | "差异" | "无法识别";
}
export interface CredentialRevision {
  revision: number;
  number: string;
  title: string;
  expiry: string;
  evidence: Evidence[];
  confirmed: boolean;
  confirmation?: string;
  updatedAt: string;
}
export interface Credential {
  id: string;
  revisions: CredentialRevision[];
  createdAt: string;
  createdBy?: string;
}
export interface Binding {
  tagId: string;
  origin: "AI" | "人工" | "规则";
  /** 命中本条取值的规则；origin 为「规则」时必填，用于追溯与统计。 */
  ruleId?: string;
  page?: number;
  name?: string;
  parentId?: string;
}
/** 排除记忆：优先按取值 ID 记录（标签改名不失效）；
 *  尚未入字典的推荐词按"名称 + 维度"记录，避免取消推荐后又被同名推荐补回。 */
export interface TagExclusion {
  valueId?: string;
  name?: string;
  parentId?: string;
  page?: number;
}
export interface Approval {
  mode: "pending" | "registered" | "exempt";
  credentialId?: string;
  snapshot?: CredentialRevision;
}
export interface SupplementaryVideo {
  fileKey: string;
  fileName: string;
  size: number;
  type: string;
}
export interface Version {
  number: number;
  title: string;
  kind: Kind;
  fileName: string;
  fileKey?: string;
  fileHash?: string;
  fileUrl?: string;
  previewUrl?: string;
  source: string;
  sourceUrl?: string;
  sourcePublished?: string;
  cover?: string;
  thumbnail?: string;
  videos?: SupplementaryVideo[];
  summary: string;
  author?: string;
  content: string[];
  pages: number;
  createdAt: string;
  uploadedAt?: string;
  confirmedAt?: string;
  confirmedBy?: string;
  archivedAt?: string;
  process: Process;
  /** 标签识别进度。待归档阶段可为 待打标 / 打标中 / 失败；
   *  归档后只保留 已完成（无待办）或 未匹配（仍有推荐标签待处理），
   *  后者是待办提示，不是处理中状态。 */
  tagStatus: "待打标" | "打标中" | "已完成" | "未匹配" | "失败";
  tags: Binding[];
  tagExclusions?: TagExclusion[];
  /** 枚举字段取值：维度 ID → 取值 ID 集合（用户可见范围 / 推广性质 / 内容渠道）。 */
  fields?: Record<string, string[]>;
  /** 人工调整过的字段维度；规则不再覆盖这些维度，可"按规则"恢复。 */
  fieldsManual?: string[];
  approval: Approval;
  expiry?: string;
  unmatched?: string;
  changeNote?: string;
  pageStates?: Record<
    number,
    {
      status: "待打标" | "打标中" | "完成" | "失败" | "人工完成";
      error?: string;
    }
  >;
}
export type PublicationStatus =
  | "待发布"
  | "已发布"
  | "发布失败"
  | "已取消排期"
  | "已取消发布";
export interface PublicationLink {
  id: string;
  url: string;
  label?: string;
  returnedAt: string;
}
export interface PublicationSubmission {
  id: string;
  assetId: string;
  version: number;
  cmsCode: string;
  title: string;
  summary: string;
  cover?: string;
  thumbnail?: string;
  snapshot?: Version;
  submittedBy?: string;
  replacesId?: string;
  directories?: { id?: string; path: string }[];
  directoryId?: string;
  directoryPath?: string;
  needsQuestionnaire?: boolean;
  author?: string;
  articleDate?: string;
  createBy?: string;
  approvalCode?: string;
  articleType?: number;
  plannedAt: string;
  expiredTime?: string;
  createdAt: string;
  updatedAt: string;
  submittedAt?: string;
  status: PublicationStatus;
  error?: string;
  revision: number;
  /** 下游平台回传的预览链接，发布前或发布后都可能回传，数量不定。 */
  previews: PublicationLink[];
  actualAt?: string;
  actualUrl?: string;
}
export interface Publication extends PublicationSubmission {
  history?: PublicationSubmission[];
}
export interface Asset {
  id: string;
  code: string;
  ownerId: string;
  current: number;
  versions: Version[];
  lifecycle: "正常" | "已作废";
  updatedAt: string;
  voidReason?: string;
}
export type DimensionKind = "taxonomy" | "enum";
export type Cardinality = "single" | "multi";
export type DimensionScope = "material" | "page" | "both";
export type AiMode = "closed" | "open" | "none";
export type MergeMode = "union" | "priority";
export interface Tag {
  id: string;
  name: string;
  /** null = 维度（标签分类 / 枚举字段）；非空 = 该维度下的取值。 */
  parentId: string | null;
  enabled: boolean;
  external: boolean;
  /** 打标别名（如产品通用名），与名称一起参与 AI 匹配。 */
  aliases?: string[];
  /** 层级：同维度内的上级取值，只允许一层（上级自己不能再有上级）。
   *  父级本身仍是可选的值；层级只驱动选择时的分组与筛选继承。 */
  parentValueId?: string;
  /** 仅由规则产生的取值：AI 与人工都不能直接打，只能被规则命中。 */
  derivedOnly?: boolean;
  /** 展示与合并顺序；枚举字段的档位也按它排（宽 → 窄）。 */
  order?: number;
  /** ↓ 维度属性，仅 parentId === null 时生效。 */
  kind?: DimensionKind;
  cardinality?: Cardinality;
  scope?: DimensionScope;
  ai?: AiMode;
  merge?: MergeMode;
  /** 所有规则都不命中时落的值（枚举字段兜底档）。 */
  fallbackId?: string;
  /** 人工能否修改规则结果；允许时人工永远优先于规则。 */
  humanEditable?: boolean;
  /** 必填：归档前该维度必须至少有一个值，否则阻断并提示补充。 */
  required?: boolean;
  /** 打标确认页上默认展开核对；关闭时只占一行标题，点开才看。 */
  expanded?: boolean;
}
/** 维度就是一棵标签树的根节点，方便沿用 parentId 结构。 */
export type Dimension = Tag & { parentId: null };
/** 可见范围字段的锚点；取值本身完全由该维度下的值决定，不写死。 */
export const VISIBILITY_FIELD = primaryTagId("用户可见范围");
/** total = 该字段启用取值的数量；只有全选时才用"All / 全部"的说法。 */
export const audienceLabel = (list: string[] = [], total = 0) => {
  if (!list.length) return "未设置";
  if (total > 0 && list.length === total)
    return total === 3 ? "All三类用户" : `全部 ${total} 类用户`;
  return list.join("、");
};
/** 列表等窄位置用的短标签，避免长集合换行。 */
export const audienceShort = (list: string[] = [], total = 0) => {
  if (!list.length) return "未设置";
  if (total > 0 && list.length === total) return "全部用户";
  return list.length === 1 ? list[0] : `${list.length} 类受众`;
};
/** 规则：整份内容命中触发起一组取值 → 产出一组取值。
 *  合并方式、兜底值在目标维度上定义；触发只有"整份并集"一种，不再分页。 */
export interface Rule {
  id: string;
  name: string;
  enabled: boolean;
  trigger: {
    dimensionId: string;
    valueIds: string[];
    match: "any" | "all";
  };
  action: { dimensionId: string; valueIds: string[] };
  priority: number;
}
export interface Suggestion {
  id: string;
  name: string;
  parentId: string;
  mentions: number;
  assetIds: string[];
  contexts?: { assetId: string; version: number; page?: number }[];
  accepted?: { assetId: string; version: number; page?: number }[];
  cancelled?: { assetId: string; version: number; page?: number }[];
  status: "待处理" | "已采纳" | "已忽略";
  resolutions?: {
    assetId: string;
    version: number;
    page?: number;
    tagId: string;
  }[];
}
export interface TaskItem {
  assetId?: string;
  version?: number;
  label: string;
  status: Process;
  error?: string;
  added?: number;
  skipped?: boolean;
}
export interface Task {
  id: string;
  name: string;
  type: "解析与打标" | "OCR" | "采集" | "导出" | "标签匹配";
  tagIds?: string[];
  batchId?: string;
  actorId?: string;
  result?: { added: number; affected: number; skipped: number };
  status: Process;
  items: TaskItem[];
  createdAt: string;
  attempts: number;
  finishAt?: number;
  artifactKey?: string;
  artifactName?: string;
  // Legacy collection-task metadata is retained for saved-data compatibility.
  collection?: {
    number: string;
    account: string;
    trigger: string;
    startedAt?: string;
    addedArticles: number;
    simulated?: boolean;
  };
}
export interface Article {
  sourceUrl?: string;
  collectedAt?: string;
  id: string;
  title: string;
  account: string;
  publishedAt: string;
  checkedAt: string;
  // Legacy values are read only for migration. New article rows must contain a body.
  status: "成功" | "失败" | "发现更新" | "未变化";
  assetId?: string;
  error?: string;
  previousVersion?: Version;
  collectedVersion?: Version;
  before?: string;
  after?: string;
  handled?: boolean;
}
export interface Role {
  id: string;
  name: string;
  permissions: Permission[];
  menus: string[];
}
export interface User {
  enabled?: boolean;
  id: string;
  name: string;
  employeeId?: string;
  /** Legacy account retained only for existing data. */
  account?: string;
  roleId: string;
  createdAt: string;
}
export interface AuditChange {
  object: string;
  objectId: string;
  version?: number;
  page?: number;
  field: string;
  before: string;
  after: string;
  route?: string;
}
export type AuditModule =
  "内容库" | "发布管理" | "标签管理" | "系统管理" | "公众号采集";
export interface Audit {
  id: string;
  at: string;
  user: string;
  action: string;
  object: string;
  detail: string;
  category: "内容" | "审批校验" | "标签" | "系统";
  module?: AuditModule;
  summary?: string;
  actorId?: string;
  employeeId?: string;
  source?: "人工" | "系统";
  initiator?: string;
  result?: "成功" | "失败" | "部分成功";
  changes?: AuditChange[];
  batchId?: string;
}
export interface Notice {
  id: string;
  title: string;
  detail: string;
  route: string;
  read: boolean;
  at: string;
  adminOnly?: boolean;
  recipientId?: string;
}
export interface StagedUploadItem {
  id: string;
  v: Version;
  targetId?: string;
  baseVersion?: number;
  revision: number;
  confirmedRevision?: number;
  confirmedBy?: string;
  confirmedAt?: string;
  noApplicableTags?: boolean;
  manualTagging?: boolean;
  finishAt?: number;
  error?: string;
  archiveError?: string;
  archived?: { assetId: string; version: number; at: string };
  cancelled?: { at: string; by: string };
  baseline?: string;
  tagSnapshot?: Tag[];
  confirmedTags?: string;
  recommendations?: {
    id: string;
    name: string;
    parentId: string;
    page?: number;
    resolved?: boolean;
    resolvedTagId?: string;
    cancelled?: boolean;
    suggestionId?: string;
  }[];
}
export interface UploadBatch {
  id: string;
  ownerId: string;
  createdAt: string;
  kind?: "tags";
  tagSnapshot?: Tag[];
  /** 批次启动时冻结的规则快照：整批按同一份规则计算。 */
  ruleSnapshot?: Rule[];
  items: StagedUploadItem[];
}
export interface State {
  schema: 2;
  reviewRevision?: number;
  uploadBatches?: UploadBatch[];
  recommendationRevision?: number;
  assets: Asset[];
  credentials: Credential[];
  tags: Tag[];
  /** 派生规则：所有"触发 → 结果"都在这一处，不分散在取值上。 */
  rules: Rule[];
  /** 层级结构对齐版本，用于旧数据一次性补齐 parentValueId。 */
  hierarchyRevision?: number;
  suggestions: Suggestion[];
  tasks: Task[];
  articles: Article[];
  users: User[];
  roles: Role[];
  audits: Audit[];
  notices: Notice[];
  userId: string | null;
  publications?: Publication[];
  workspaceRevision?: number;
  administrationRevision?: number;
  employeeIdentityRevision?: number;
  simplificationRevision?: number;
  collectionRevision?: number;
  fileProcessingRevision?: number;
}
export const now = () => new Date().toISOString();
export const uid = (prefix = "id") => `${prefix}-${crypto.randomUUID()}`;
export const current = (asset: Asset) =>
  asset.versions.find((v) => v.number === asset.current)!;
// 同接收人下同标题、同跳转路由且未读的通知自动覆盖合并说明与时间并置顶。
export function pushNotice(
  s: State,
  notice: {
    title: string;
    detail: string;
    route: string;
    recipientId?: string;
    adminOnly?: boolean;
  },
) {
  const existing = s.notices.find(
    (n) =>
      !n.read &&
      n.title === notice.title &&
      n.route === notice.route &&
      (n.recipientId || "") === (notice.recipientId || "") &&
      (n.adminOnly || false) === (notice.adminOnly || false),
  );
  if (existing) {
    existing.detail = notice.detail;
    existing.at = now();
    s.notices = [existing, ...s.notices.filter((n) => n !== existing)];
    return;
  }
  s.notices.unshift({
    id: uid("notice"),
    at: now(),
    read: false,
    ...notice,
  });
}
export const dateLabel = (value: string) => {
  const parts = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date(value));
  const get = (type: string) =>
    parts.find((part) => part.type === type)?.value || "";
  const sameYear = new Date().getFullYear() === Number(get("year"));
  const core = `${get("month")}-${get("day")} ${get("hour")}:${get("minute")}`;
  return sameYear ? core : `${get("year")}-${core}`;
};
export const today = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
export function expiryStatus(version: Version, day = today()) {
  const expiry =
    version.approval.mode === "registered"
      ? version.approval.snapshot?.expiry
      : version.expiry;
  if (!expiry) return "未设置";
  const days = Math.round(
    (Date.parse(expiry + "T00:00:00Z") - Date.parse(day + "T00:00:00Z")) /
      86400000,
  );
  return days < 0 ? "已过期" : days <= 30 ? "即将过期" : "生效中";
}
export const approvalLabel = (approval: Approval) =>
  approval.mode === "exempt"
    ? "免登记"
    : approval.mode === "pending"
      ? "待补充"
      : "已登记";
export const credentialLatest = (credential: Credential) =>
  credential.revisions[credential.revisions.length - 1];
export function ocrWarnings(revision: CredentialRevision) {
  const messages: string[] = [];
  for (const e of revision.evidence) {
    if (e.status === "无法识别" || !e.number)
      messages.push(`${e.name}：无法识别审批编号`);
    else if (e.number !== revision.number)
      messages.push(`${e.name}：识别编号与填写编号不一致`);
    if (e.expiry && e.expiry !== revision.expiry)
      messages.push(`${e.name}：识别有效期与登记值不一致`);
    if (e.title && revision.title && e.title !== revision.title)
      messages.push(`${e.name}：审批单标题需人工核对`);
  }
  if (new Set(revision.evidence.map((e) => e.number).filter(Boolean)).size > 1)
    messages.push("多张截图识别出不同编号，请检查是否混入其他凭证");
  if (new Set(revision.evidence.map((e) => e.expiry).filter(Boolean)).size > 1)
    messages.push("多张截图识别出不同有效期，请核对截图来源");
  return messages;
}
export function normalizeApprovalNumber(value: string) {
  return value.normalize("NFKC").trim();
}
// 双结构编号从右向左解析末段年月：结构 A 末两段 `-YYYY-MM`，结构 B 末段 `-YYMM`。
export function approvalExpiryFromNumber(value: string): string {
  const segments = normalizeApprovalNumber(value)
    .split("-")
    .filter((segment) => segment.length);
  if (segments.length < 2) return "";
  const last = segments[segments.length - 1];
  const second = segments[segments.length - 2];
  let year = 0,
    month = 0;
  if (/^\d{2}$/.test(last) && /^\d{4}$/.test(second)) {
    year = Number(second);
    month = Number(last);
  } else if (/^\d{4}$/.test(last)) {
    year = 2000 + Number(last.slice(0, 2));
    month = Number(last.slice(2));
  } else return "";
  if (month < 1 || month > 12 || year < 2000 || year > 2999) return "";
  const day = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
export function approvalNumberError(value: string): string {
  const normalized = normalizeApprovalNumber(value);
  if (!normalized) return "审批编号必填";
  if (normalized.length < 8 || normalized.length > 64)
    return "请填写 8~64 位有效审批编号";
  if (/[\s/()]/.test(normalized))
    return "审批编号不能包含空格、斜杠或括号";
  return "";
}
export function credentialErrors(revision: CredentialRevision) {
  return [
    approvalNumberError(revision.number),
    revision.evidence.length !== 1 &&
      (revision.evidence.length
        ? "每次只能上传一张审批截图"
        : "请上传一张审批截图"),
    (!revision.expiry ||
      !/^\d{4}-\d{2}-\d{2}$/.test(revision.expiry) ||
      Number.isNaN(Date.parse(revision.expiry))) &&
      "有效期必填",
    ocrWarnings(revision).length > 0 &&
      !revision.confirmed &&
      "请人工确认 OCR 异常",
  ].filter(Boolean) as string[];
}
export function canRole(role: Role | undefined, permission: Permission) {
  const module = moduleForPermission(permission);
  return (
    !!role?.permissions.includes(permission) &&
    !!module &&
    role.menus.includes(module.key)
  );
}
export function visibleFor(
  state: State,
  user: User | undefined,
  role: Role | undefined,
) {
  if (!user || !role) return [];
  return state.assets;
}
declare global {
  interface Window {
    cmsLeaveGuard?: () => boolean;
  }
}
export function go(route: string) {
  if (window.cmsLeaveGuard && !window.cmsLeaveGuard()) return;
  window.location.hash = "#/" + route;
}
export function kindOf(name: string, mime = ""): Kind | null {
  const ext = name.split(".").pop()?.toLowerCase();
  if (ext === "pdf") return "PDF";
  if (["ppt", "pptx"].includes(ext || "")) return "PPT";
  if (["doc", "docx"].includes(ext || "")) return "Word";
  if (["html", "htm"].includes(ext || "")) return "网页";
  if (
    mime.startsWith("image/") ||
    ["png", "jpg", "jpeg", "webp", "gif"].includes(ext || "")
  )
    return "图片";
  if (mime.startsWith("video/") || ["mp4", "mov", "webm"].includes(ext || ""))
    return "视频";
  return null;
}
export function safePublicUrl(value: string) {
  try {
    const u = new URL(value);
    return (
      ["http:", "https:"].includes(u.protocol) && !u.username && !u.password
    );
  } catch {
    return false;
  }
}
