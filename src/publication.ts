import {
  canRole,
  current,
  now,
  uid,
  visibleFor,
  type Publication,
  type PublicationSubmission,
  type State,
} from "./model";
import { publicationProblems } from "./workflow";
import { catalogPathById } from "./catalog";
export interface ReleaseInput {
  assetId: string;
  version: number;
  title: string;
  summary: string;
  cover: string;
  thumbnail: string;
  author: string;
  articleDate: string;
  directoryIds?: string[];
  needsQuestionnaire: boolean;
}
export function releaseInput(asset: State["assets"][number]): ReleaseInput {
  const v = current(asset);
  return {
    assetId: asset.id,
    version: v.number,
    title: v.title,
    summary: v.summary,
    cover: v.cover || v.thumbnail || "",
    thumbnail: v.thumbnail || v.cover || "",
    author: v.author || "",
    articleDate: v.sourcePublished?.slice(0, 10) || "",
    needsQuestionnaire: false,
  };
}
export function cmsCode(assetId: string, version: number, state: State) {
  const asset = state.assets.find((a) => a.id === assetId);
  return asset ? `${asset.code}_${version}` : "";
}
/** 演示口径：1 图片 / 2 视频 / 3 图文文章，真实 article_type 待联调对齐。 */
export function articleType(kind: string) {
  if (kind === "图片") return 1;
  if (kind === "视频") return 2;
  return 3;
}
export interface ReleasePayload {
  cms_code: string;
  article_type: number;
  version: number;
  content_title: string;
  create_by: string;
  author: string;
  article_date: string;
  approval_code: string;
  tags: string[];
  publish_time: string;
  expired_time: string;
  directory: string;
  content_text: string;
  external_url: string | null;
  attachments: string[];
}
export function releasePayload(
  input: ReleaseInput,
  state: State,
  plannedAt: string,
  directoryId: string,
): ReleasePayload {
  const asset = state.assets.find((a) => a.id === input.assetId)!;
  const v =
    asset.versions.find((v) => v.number === input.version) || current(asset);
  const directory = catalogPathById(directoryId);
  return {
    cms_code: cmsCode(input.assetId, input.version, state),
    article_type: articleType(v.kind),
    version: input.version,
    content_title: input.title,
    create_by: assetOwnerDepartment(state, asset.ownerId),
    author: input.author.trim(),
    article_date: input.articleDate,
    approval_code: v.approval.snapshot?.number || "",
    tags: v.tags
      .filter((b) => !b.page)
      .flatMap((b) => {
        const name = state.tags.find((t) => t.id === b.tagId)?.name;
        return name ? [name] : [];
      }),
    publish_time: plannedAt,
    expired_time: v.approval.snapshot?.expiry || v.expiry || "",
    directory,
    content_text: v.content.join("\n"),
    external_url: v.sourceUrl || null,
    attachments: [input.cover, input.thumbnail].filter(Boolean),
  };
}
export function assetOwnerDepartment(state: State, ownerId: string) {
  const user = state.users.find((u) => u.id === ownerId);
  const role = state.roles.find((r) => r.id === user?.roleId);
  return role?.name || user?.name || "";
}
export function publicationVersionNotice(
  p: Publication,
  currentVersion: number,
) {
  if (p.version === currentVersion) return "";
  return `本记录发布的是 V${p.version}.0 快照；内容当前为 V${currentVersion}.0，再次发布将使用最新版本。`;
}
export function publicationDirectories(p: Publication) {
  if (p.directories) return p.directories;
  const path = p.directoryPath || catalogPathById(p.directoryId || "");
  return path ? [{ id: p.directoryId, path }] : [];
}

function submissionTime(p: Publication) {
  return p.submittedAt || p.createdAt;
}

export function comparePublicationOrder(a: Publication, b: Publication, bySchedule: boolean) {
  if (bySchedule) {
    const scheduledOrder = (a.plannedAt || "9999").localeCompare(b.plannedAt || "9999");
    if (scheduledOrder) return scheduledOrder;
  }
  return submissionTime(b).localeCompare(submissionTime(a));
}

export function publicationSubmissions(record: Publication): PublicationSubmission[] {
  return [record, ...(record.history ?? [])];
}

export function findPublicationRecord(records: Publication[], id: string) {
  return records.find((record) => record.id === id || record.history?.some((entry) => entry.id === id));
}

export function onlinePublication(record: Publication) {
  let latest: PublicationSubmission | undefined;
  for (const entry of publicationSubmissions(record)) {
    if (entry.status !== "已发布" && entry.status !== "已取消发布") continue;
    if (!latest || (entry.actualAt || entry.updatedAt) > (latest.actualAt || latest.updatedAt)) latest = entry;
  }
  return latest?.status === "已发布" ? latest : undefined;
}

export function preparePublicationHistory(state: State): State {
  const records = state.publications ?? [];
  const groups = new Map<string, Publication[]>();
  for (const record of records) {
    const group = groups.get(record.assetId);
    if (group) group.push(record);
    else groups.set(record.assetId, [record]);
  }
  if (groups.size === records.length) return state;
  return {
    ...state,
    publications: [...groups.values()].map((group) => {
      if (group.length === 1) return group[0];
      const [latest, ...older] = group.sort((a, b) => comparePublicationOrder(a, b, false));
      const history = [...(latest.history ?? []), ...older.flatMap(({ history, ...entry }) => [entry, ...(history ?? [])])];
      history.sort((a, b) => submissionTime(b).localeCompare(submissionTime(a)));
      return { ...latest, history };
    }),
  };
}

export function markPublicationOnline(record: Publication, at: string, url: string) {
  record.actualUrl = onlinePublication(record)?.actualUrl || url;
  record.status = "已发布";
  record.actualAt = at;
}

export function resolvePublicationPreview(record: Publication, id: string, revision: string | null, published: boolean) {
  const submissions = publicationSubmissions(record);
  if (published) {
    return submissions.some((entry) => entry.id === id && entry.actualUrl) ? onlinePublication(record) : undefined;
  }
  return submissions.find((entry) => entry.id === id && (!revision || entry.revision === Number(revision)));
}
// Validate the whole selection before writing any record: no partial batch submission.
export function saveReleaseBatch(
  state: State,
  inputs: ReleaseInput[],
  plannedAt: string,
  sharedDirectoryIds: string[],
) {
  const actor = state.users.find((u) => u.id === state.userId);
  const role = state.roles.find((r) => r.id === actor?.roleId);
  if (!canRole(role, "publish")) throw new Error("当前账号不能提交发布。");
  const allowed = visibleFor(state, actor, role);
  if (!inputs.length) throw new Error("请至少选择一份内容。");
  if (new Set(inputs.map((i) => i.assetId)).size !== inputs.length)
    throw new Error("不能在同一次提交中重复选择同一份内容。");
  if (!plannedAt || Number.isNaN(Date.parse(plannedAt)))
    throw new Error("请填写有效的拟发布时间。");
  if (Date.parse(plannedAt) <= Date.now())
    throw new Error("请选择未来的拟发布时间（北京时间）。");
  const directoriesFor = (input: ReleaseInput) =>
    input.directoryIds ?? sharedDirectoryIds;
  if (inputs.some((i) => !directoriesFor(i).length))
    throw new Error("请为每份内容选择发布目录。");
  const checked = inputs.map((input) => {
    const a = allowed.find((a) => a.id === input.assetId);
    if (!a || a.lifecycle !== "正常")
      throw new Error("所选内容已作废或不可访问，请重新选择。");
    const v = current(a);
    if (v.number !== input.version)
      throw new Error(`《${input.title}》已有新版本，请重新选择并核对。`);
    if (!input.title.trim()) throw new Error(`《${v.title}》缺少发布标题。`);
    const problems = publicationProblems(a, v);
    if (!input.cover) problems.push("内容缺少封面，请先在内容库补充");
    if (!input.thumbnail) problems.push("内容缺少缩略图，请先在内容库补充");
    const expiry = v.approval.snapshot?.expiry || v.expiry;
    const plannedDay = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(plannedAt));
    if (expiry && plannedDay > expiry)
      problems.push("拟发布时间超过内容有效期");
    if (problems.length)
      throw new Error(`《${input.title}》：${problems.join("；")}`);
    return { input, v };
  });
  const submittedAt = now();
  const previous = preparePublicationHistory(state).publications ?? [];
  const byAsset = new Map(previous.map((record) => [record.assetId, record]));
  const records = checked.map(({ input, v }): Publication => {
    const existing = byAsset.get(input.assetId);
    const history: PublicationSubmission[] = [];
    if (existing) {
      const { history: older, ...prior } = existing;
      history.push(prior, ...(older ?? []));
      byAsset.delete(input.assetId);
    }
    return {
      id: existing?.id ?? uid("publication"),
      assetId: input.assetId,
      version: input.version,
      cmsCode: cmsCode(input.assetId, input.version, state),
      title: input.title.trim(),
      summary: input.summary,
      cover: input.cover,
      thumbnail: input.thumbnail,
      snapshot: structuredClone({ ...v, tags: v.tags.filter((b) => !b.page) }),
      submittedBy: actor!.id,
      directories: directoriesFor(input).map((id) => ({ id, path: catalogPathById(id) })),
      needsQuestionnaire: input.needsQuestionnaire,
      author: input.author.trim(),
      articleDate: input.articleDate,
      createBy: assetOwnerDepartment(
        state,
        state.assets.find((a) => a.id === input.assetId)!.ownerId,
      ),
      approvalCode: v.approval.snapshot?.number,
      articleType: articleType(v.kind),
      plannedAt,
      expiredTime: v.approval.snapshot?.expiry || v.expiry,
      status: "待发布",
      submittedAt,
      createdAt: submittedAt,
      updatedAt: submittedAt,
      revision: (existing?.revision ?? 0) + 1,
      previews: [],
      history,
    };
  });
  state.publications = [...records, ...byAsset.values()];
  return records.map((p) => p.id);
}
