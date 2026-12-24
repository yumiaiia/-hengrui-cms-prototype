import {
  normalizePublicationStatus,
  publicationStatuses,
} from "../simplification";
import { originClass } from "../tagResults";
import { useEffect, useId, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  CircleDashed,
  ExternalLink,
  FolderTree,
  ChevronDown,
  QrCode,
  Plus,
  Send,
  X,
  XCircle,
  ChevronRight,
} from "lucide-react";
import { useCMS } from "../store";
import {
  current,
  dateLabel,
  go,
  now,
  uid,
  type Binding,
  type Publication,
  type PublicationSubmission,
  type Version,
} from "../model";
import { matchesTags, paginated, publicationProblems } from "../workflow";
import {
  cmsCode,
  releaseInput,
  saveReleaseBatch,
  comparePublicationOrder,
  findPublicationRecord,
  markPublicationOnline,
  onlinePublication,
  publicationDirectories,
  publicationSubmissions,
  resolvePublicationPreview,
  publicationVersionNotice,
  type ReleaseInput,
} from "../publication";
import { catalogPathById } from "../catalog";
import { DirectoryPicker } from "../components/DirectoryPicker";
import {
  AssetImage,
  Badge,
  Button,
  Dialog,
  Empty,
  Field,
  PageHeader,
  Pagination,
  SearchBox,
} from "../components/ui";
import { TagFilter } from "../components/TagFilter";
import { DocumentReader, PageCanvas } from "../components/DocumentReader";
import { ContentMedia, VideoPreview } from "../components/ContentMedia";
import { loadBlob } from "../storage";
export function localTime(value: string) {
  if (!value) return "";
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
    .format(new Date(value))
    .replace(" ", "T");
}
const ARTICLE_TYPES: Record<number, string> = {
  1: "图片",
  2: "视频",
  3: "图文文章",
};
function dayAt(offset: number, time: string) {
  return (
    localTime(new Date(Date.now() + offset * 86400000).toISOString()).slice(
      0,
      10,
    ) +
    "T" +
    time
  );
}
function nextMondayAt(time: string) {
  const day = new Date().getDay();
  const days = ((8 - day) % 7) || 7;
  return dayAt(days, time);
}
function itemPending(
  input: ReleaseInput,
  asset: { current: number } | undefined,
  sharedDirectoryIds: string[],
) {
  const pending: string[] = [];
  if (!(input.directoryIds ?? sharedDirectoryIds).length) pending.push("目录");
  if (!input.cover) pending.push("封面");
  if (!input.thumbnail) pending.push("缩略图");
  if (asset && asset.current !== input.version) pending.push("新版本");
  return pending;
}
const quickPicks = [
  { label: "明天 10:00", value: dayAt(1, "10:00") },
  { label: "明天 15:00", value: dayAt(1, "15:00") },
  { label: "后天 10:00", value: dayAt(2, "10:00") },
  { label: "下周一 10:00", value: nextMondayAt("10:00") },
];
function tagChips(tags: Binding[], state: ReturnType<typeof useCMS>["state"]) {
  return tags
    .filter((b) => !b.page)
    .flatMap((b) => {
      const name = state.tags.find((t) => t.id === b.tagId)?.name;
      return name ? [{ id: b.tagId, name, origin: b.origin }] : [];
    });
}
function matchesPublicationStatus(record: Publication, status: string) {
  return status === "已发布" ? !!onlinePublication(record) : record.status === status;
}

interface Props {
  embedded?: boolean;
  initialAssetIds?: string[];
  initialOpen?: string;
  assetFilter?: string;
  onClose?: () => void;
}
export default function Publishing({
  embedded = false,
  initialAssetIds,
  initialOpen,
  assetFilter,
  onClose,
}: Props = {}) {
  const { state, assets, can, update, toast } = useCMS();
  const params = new URLSearchParams(location.hash.split("?")[1]);
  const startingIds =
    initialAssetIds ||
    (!embedded && params.get("asset") && params.has("create")
      ? [params.get("asset")!]
      : []);
  const [search, setSearch] = useState("");
  const [directoryFilter, setDirectoryFilter] = useState("");
  const [directoryFilterOpen, setDirectoryFilterOpen] = useState(false);
  const [status, setStatus] = useState(
    !embedded && params.get("status")
      ? normalizePublicationStatus(params.get("status")!)
      : "",
  );
  const [selected, setSelected] = useState(
    initialOpen || (!embedded ? params.get("open") || "" : ""),
  );
  const [editing, setEditing] = useState(
    !!initialAssetIds || (!embedded && params.has("create")),
  );
  const [step, setStep] = useState(startingIds.length ? 2 : 1);
  const [inputs, setInputs] = useState<ReleaseInput[]>(() =>
    startingIds.flatMap((id) => {
      const a = assets.find((a) => a.id === id);
      return a ? [releaseInput(a)] : [];
    }),
  );
  const [sharedDirectoryIds, setSharedDirectoryIds] = useState<string[]>([]);
  const [dirTarget, setDirTarget] = useState("");
  const [activeId, setActiveId] = useState(startingIds[0] || "");
  const [planned, setPlanned] = useState("");
  const [error, setError] = useState("");
  const [qr, setQr] = useState("");
  const [pickerQuery, setPickerQuery] = useState("");
  const [pickerKind, setPickerKind] = useState("");
  const [pickerSource, setPickerSource] = useState("");
  const [pickerTags, setPickerTags] = useState<string[]>([]);
  const [onlyReady, setOnlyReady] = useState(false);
  const [snapshotRecord, setSnapshotRecord] = useState<PublicationSubmission>();
  const filterAsset = assetFilter || (!embedded ? params.get("asset") : "");
  const publications = (state.publications || []).filter(
    (p) =>
      assets.some((a) => a.id === p.assetId) &&
      (!filterAsset || p.assetId === filterAsset),
  );
  const detail = findPublicationRecord(publications, selected);
  const live = detail ? onlinePublication(detail) : undefined;
  const liveIsPrevious = !!live && live !== detail;
  const detailAsset = assets.find((a) => a.id === detail?.assetId);
  const detailVersion = detail?.snapshot ?? detailAsset?.versions.find((v) => v.number === detail?.version);
  const cancelAction = detail?.status === "待发布" ? "取消排期" : live && live === detail ? "取消发布" : null;
  const detailCancelled = detail?.status === "已取消排期" || detail?.status === "已取消发布";
  const active = inputs.find((i) => i.assetId === activeId) || inputs[0];
  const detailDirectories = detail ? publicationDirectories(detail) : [];
  const activeTags = assets.find((a) => a.id === active?.assetId)
    ?.versions.find((v) => v.number === active?.version)?.tags || [];
  const eligible = assets.filter((a) => {
    const v = current(a);
    return (
      a.lifecycle === "正常" &&
      (!pickerKind || v.kind === pickerKind) &&
      (!pickerSource || v.source === pickerSource) &&
      (!onlyReady || !publicationProblems(a, v).length) &&
      [v.title, a.code, state.users.find((u) => u.id === a.ownerId)?.name]
        .join(" ")
        .toLowerCase()
        .includes(pickerQuery.trim().toLowerCase()) &&
      matchesTags(
        v.tags.filter((b) => !b.page),
        pickerTags,
        state.tags,
      )
    );
  });
  const keyword = search.trim().toLowerCase();
  const matches = publications.filter((p) =>
    (!keyword || [p.title, p.cmsCode, assets.find((a) => a.id === p.assetId)?.code]
      .some((value) => value?.toLowerCase().includes(keyword))) &&
    (!directoryFilter || publicationDirectories(p).some(({ path }) => path === directoryFilter)),
  );
  const rows = matches
    .filter((p) => !status || matchesPublicationStatus(p, status))
    .sort((a, b) => comparePublicationOrder(a, b, status === "待发布"));
  const [page, setPage] = useState(1);
  const pagedRows = rows.slice((page - 1) * 8, page * 8);
  const counts = ["全部", ...publicationStatuses];
  function closeEditor() {
    setEditing(false);
    if (embedded && !selected) onClose?.();
  }
  function start(record?: Publication) {
    const a = record ? assets.find((a) => a.id === record.assetId) : undefined;
    // 再次发布始终带入该内容的最新版本。
    if (record && a) {
      const input = releaseInput(a);
      setInputs([{
        ...input,
        author: record.author ?? input.author,
        articleDate: record.articleDate ?? input.articleDate,
        needsQuestionnaire: record.needsQuestionnaire ?? false,
      }]);
    } else setInputs([]);
    setActiveId(a?.id || "");
    setStep(a ? 2 : 1);
    setSharedDirectoryIds(record ? publicationDirectories(record).flatMap(({ id }) => id ? [id] : []) : []);
    setPlanned("");
    setError("");
    setEditing(true);
    setPickerQuery("");
    setPickerTags([]);
    setPickerKind("");
    setPickerSource("");
  }
  function toggle(id: string) {
    const a = assets.find((a) => a.id === id);
    if (!a) return;
    setInputs((old) =>
      old.some((i) => i.assetId === id)
        ? old.filter((i) => i.assetId !== id)
        : [...old, releaseInput(a)],
    );
    setError("");
  }
  function patch(changes: Partial<ReleaseInput>) {
    if (active)
      setInputs((old) =>
        old.map((i) =>
          i.assetId === active.assetId ? { ...i, ...changes } : i,
        ),
      );
    setError("");
  }
  function save() {
    try {
      let ids: string[] = [];
      const date = planned ? new Date(`${planned}:00+08:00`).toISOString() : "";
      const ok = update(
        (s) => {
          ids = saveReleaseBatch(
            s,
            inputs,
            date,
            sharedDirectoryIds,
          );
        },
        {
          action: "提交发布",
          object: `${inputs.length} 份内容`,
          module: "发布管理",
        },
        "publish",
      );
      if (!ok) return;
      setEditing(false);
      setSelected(ids[0]);
      setPage(1);
      toast(`已提交 ${ids.length} 份内容，等待排期发布。`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "提交失败，请重试。");
    }
  }
  function cancelRelease(target: PublicationSubmission, action: "取消排期" | "取消发布") {
    if (!detail) return;
    const count = publicationDirectories(target).length;
    const scope = count > 1 ? `（全部 ${count} 个目录）` : "";
    if (!window.confirm(`确定${action}${scope}？`)) return;
    const ok = update(
      (s) => {
        const record = s.publications!.find((p) => p.id === detail.id)!;
        const entry = action === "取消发布" ? onlinePublication(record) : record;
        if (!entry || entry.id !== target.id || entry.revision !== target.revision) return;
        entry.status = action === "取消排期" ? "已取消排期" : "已取消发布";
        entry.updatedAt = now();
        record.updatedAt = entry.updatedAt;
      },
      { action, object: `${target.title}${scope}` },
      "publish",
    );
    if (ok) {
      setPage(1);
      toast(`已${action}。`);
    }
  }
  function feedback(kind: "preview" | "preview3" | "published" | "failed") {
    if (!detail || !can("publish")) return;
    const ok = update((s) => {
      const p = s.publications!.find((p) => p.id === detail.id)!;
      if (p.revision !== detail.revision) return;
      p.updatedAt = now();
      p.error = undefined;
      if (kind === "preview" || kind === "preview3") {
        const count = kind === "preview3" ? 3 : 1;
        for (let i = 0; i < count; i++)
          p.previews = [
            ...p.previews,
            {
              id: uid("preview"),
              label: `预览 ${p.previews.length + 1}`,
              url: `${location.origin}/#/publication-preview/${p.id}?revision=${p.revision}`,
              returnedAt: now(),
            },
          ];
        if (p.status === "发布失败") p.status = "待发布";
      } else if (kind === "published") {
        markPublicationOnline(p, p.updatedAt, `${location.origin}/#/publication-preview/${p.id}?published=1`);
      } else {
        p.status = "发布失败";
        p.error = "下游反馈：封面资源获取失败，请核对后重新提交。";
      }
    });
    if (ok) toast("已更新本次演示的下游回传。");
  }
  const list = (
    <section className="panel">
      <div className="publish-list-head">
        <div className="status-tabs">
          {counts.map((s) => (
            <button
              key={s}
              className={(status || "全部") === s ? "active" : ""}
              aria-pressed={(status || "全部") === s}
              onClick={() => {
                setStatus(s === "全部" ? "" : s);
                setPage(1);
              }}
            >
              {s}
              <span>
                {s === "全部"
                  ? matches.length
                  : matches.filter((p) => matchesPublicationStatus(p, s)).length}
              </span>
            </button>
          ))}
        </div>
        <div className="publish-list-tools">
          <SearchBox
            value={search}
            onChange={(value) => {
              setSearch(value);
              setPage(1);
            }}
            placeholder="搜索发布标题或 CMS 编号"
          />
          <div className="pub-directory-filter">
            <Button
              aria-haspopup="dialog"
              icon={<FolderTree size={15} />}
              title={directoryFilter || undefined}
              onClick={() => setDirectoryFilterOpen(true)}
            >
              <span>{directoryFilter ? `发布目录：${directoryFilter.split(" / ").at(-1)}` : "筛选发布目录"}</span>
              <ChevronDown size={14} />
            </Button>
            {directoryFilter ? (
              <button
                className="icon-btn"
                aria-label="清除目录筛选"
                onClick={() => {
                  setDirectoryFilter("");
                  setPage(1);
                }}
              >
                <X size={15} />
              </button>
            ) : null}
          </div>
        </div>
      </div>
      {rows.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>发布内容</th>
                <th>发布目录</th>
                <th>状态</th>
                <th>发布时间</th>
                <th>最近更新</th>
                <th>预览 / 扫码</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {pagedRows.map((p) => {
                const a = assets.find((a) => a.id === p.assetId)!;
                const online = onlinePublication(p);
                const actualAt = online?.actualAt ?? p.actualAt;
                const directories = publicationDirectories(p);
                const chips = tagChips(
                  a.versions.find((v) => v.number === p.version)?.tags || [],
                  state,
                );
                return (
                  <tr key={p.id}>
                    <td>
                      <button
                        className="title-link"
                        title="查看发布快照"
                        onClick={() => setSnapshotRecord(p)}
                      >
                        {p.title}
                      </button>
                      <small className="row-secondary">
                        {p.cmsCode || `${a.code}_${p.version}`} · V{p.version}.0
                        {p.history?.length ? (
                          <span className="pub-attempt">第 {p.history.length + 1} 次提交</span>
                        ) : null}
                        {p.version !== a.current ? (
                          <span className="version-notice-small">
                            已有 V{a.current}.0
                          </span>
                        ) : null}
                      </small>
                      {chips.length ? (
                        <span
                          className="tag-chips"
                          title={chips.map((c) => c.name).join("、")}
                        >
                          {chips.slice(0, 2).map((c) => (
                            <span
                              className={`tag-chip ${originClass(c.origin)}`}
                              key={c.id}
                            >
                              {c.name}
                            </span>
                          ))}
                          {chips.length > 2 ? (
                            <span className="tag-chip" key="more">
                              +{chips.length - 2}
                            </span>
                          ) : null}
                        </span>
                      ) : null}
                    </td>
                    <td className="pub-directory-cell">
                      <PublicationDirectoryDisclosure directories={directories} layout="compact" />
                    </td>
                    <td>
                      <Badge>{p.status}</Badge>
                      {online && online !== p ? <small className="pub-status-hint">V{online.version}.0 仍在线</small> : null}
                      {p.status === "发布失败" && p.error ? (
                        <small className="pub-status-hint" title={p.error}>
                          {p.error}
                        </small>
                      ) : null}
                    </td>
                    <td className="pub-time-cell">
                      <span className="pub-time-row">
                        <CalendarClock size={13} />
                        <small>拟发布</small>
                        <b>{p.plannedAt ? dateLabel(p.plannedAt) : "未设置"}</b>
                      </span>
                      <span
                        className={`pub-time-row ${actualAt ? "done" : ""}`}
                      >
                        {actualAt ? (
                          <CheckCircle2 size={13} />
                        ) : (
                          <CircleDashed size={13} />
                        )}
                        <small>实际发布</small>
                        <b>{actualAt ? dateLabel(actualAt) : "待回传"}</b>
                      </span>
                    </td>
                    <td>
                      <time className="pub-time-row" dateTime={p.updatedAt}>
                        {dateLabel(p.updatedAt)}
                      </time>
                    </td>
                    <td className="pub-links-cell">
                      {p.previews.length ? (
                        <button
                          className="text-link"
                          onClick={() => setSelected(p.id)}
                        >
                          查看预览{p.previews.length > 1 ? `（${p.previews.length}）` : ""} <ChevronRight size={13} />
                        </button>
                      ) : (
                        <small className="muted">预览待回传</small>
                      )}
                      {online?.actualUrl ? (
                        <button className="text-link" onClick={() => setQr(online.actualUrl!)}>
                          发布二维码 <QrCode size={13} />
                        </button>
                      ) : null}
                    </td>
                    <td>
                      <Button variant="ghost" onClick={() => setSelected(p.id)}>
                        查看详情
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : keyword || directoryFilter ? (
        <Empty
          title="没有匹配的发布记录"
          description="试试其他关键词或目录。"
          action={<Button onClick={() => {
            setSearch("");
            setDirectoryFilter("");
            setPage(1);
          }}>清除筛选</Button>}
        />
      ) : status && publications.length ? (
        <Empty title="当前状态下暂无记录" />
      ) : (
        <Empty
          title="暂无发布记录"
          description="选择内容与发布目录，填写排期后提交发布。"
          action={<Button disabled={!can("publish")} onClick={() => start()}>新建发布</Button>}
        />
      )}
      {rows.length > 8 ? (
        <Pagination
          total={rows.length}
          page={page}
          onChange={setPage}
        />
      ) : null}
    </section>
  );
  return (
    <>
      {!embedded ? (
        <div className="publishing-page">
          <PageHeader
            title="发布管理"
            action={
              <Button
                variant="primary"
                icon={<Plus size={17} />}
                disabled={!can("publish")}
                onClick={() => start()}
              >
                新建发布
              </Button>
            }
          />
          {list}
        </div>
      ) : !detail && !editing ? (
        <Dialog wide title="发布记录" onClose={() => onClose?.()}>
          {list}
        </Dialog>
      ) : null}
      {detail && !editing ? (
        <Dialog
          drawer
          title="发布详情"
          onClose={() => {
            setSelected("");
            if (embedded && !assetFilter) onClose?.();
          }}
          footer={
            <>
              <Button onClick={() => setSnapshotRecord(detail)}>
                查看发布快照
              </Button>
              {can("publish") ? (
                <>
                  {cancelAction ? (
                    <Button variant="danger" onClick={() => cancelRelease(detail, cancelAction)}>{cancelAction}</Button>
                  ) : null}
                  <Button variant="primary" onClick={() => start(detail)}>
                    再次发布
                  </Button>
                </>
              ) : null}
            </>
          }
        >
          <div className="publication-detail-heading">
            <Badge>{detail.status}</Badge>
            <h2>{detail.title}</h2>
            <p>
              {detail.cmsCode} · V{detail.version}.0
              {detail.history?.length ? ` · 第 ${detail.history.length + 1} 次提交` : ""}
            </p>
          </div>
          {detailAsset &&
          publicationVersionNotice(detail, detailAsset.current) ? (
            <div className="inline-warning">
              {publicationVersionNotice(detail, detailAsset.current)}
            </div>
          ) : null}
          {liveIsPrevious ? (
            <div className="inline-info">V{live.version}.0 仍在线，本次提交发布成功后才会替换。</div>
          ) : null}
          <dl className="pub-key-info">
            <div>
              <dt>拟发布时间（北京时间）</dt>
              <dd>{detail.plannedAt ? dateLabel(detail.plannedAt) : "尚未设置"}</dd>
            </div>
            <div>
              <dt>实际发布时间</dt>
              <dd>{detail.actualAt ? dateLabel(detail.actualAt) : detailCancelled ? "—" : "待回传"}</dd>
            </div>
            <div>
              <dt>是否需要问卷</dt>
              <dd>{detail.needsQuestionnaire ? "是" : "否"}</dd>
            </div>
          </dl>
          <section className="pub-detail-directories">
            <div className="section-heading">
              <h3>发布目录</h3>
              <small className="muted">{detailDirectories.length} 个</small>
            </div>
            <PublicationDirectoryDisclosure key={detail.id} directories={detailDirectories} layout="detail" />
          </section>
          {detail.history?.length ? (
            <details className="publication-history" key={detail.id}>
              <summary>提交历史 <span>{detail.history.length + 1} 次</span></summary>
              <ol>
                {publicationSubmissions(detail).map((entry, index, all) => (
                  <li key={`${entry.id}-${entry.revision}`}>
                    <header>
                      <strong>第 {all.length - index} 次 · V{entry.version}.0</strong>
                      <Badge tone={entry === live ? "green" : undefined}>
                        {entry === live ? "当前在线" : index && entry.status === "待发布" ? "排期已替换" : index && entry.status === "已发布" ? "曾发布" : entry.status}
                      </Badge>
                    </header>
                    <p className="muted">提交 {dateLabel(entry.submittedAt || entry.createdAt)} · 拟发布 {entry.plannedAt ? dateLabel(entry.plannedAt) : "未设置"}</p>
                    <PublicationDirectoryDisclosure directories={publicationDirectories(entry)} layout="detail" />
                    <Button variant="ghost" onClick={() => setSnapshotRecord(entry)}>查看本次快照</Button>
                  </li>
                ))}
              </ol>
            </details>
          ) : null}
          <div className="section-heading pub-detail-section-heading">
            <h3>发布进度</h3>
          </div>
          <ol className="pub-timeline">
            <li className="done">
              <CheckCircle2 size={16} />
              <div>
                <strong>提交发布</strong>
                <span>
                  {detail.submittedAt
                    ? `${dateLabel(detail.submittedAt)} · ${
                        state.users.find((u) => u.id === detail.submittedBy)
                          ?.name || "—"
                      }`
                    : "尚未提交"}
                </span>
              </div>
            </li>
            <li className={detail.previews.length ? "done" : ""}>
              {detail.previews.length ? (
                <CheckCircle2 size={16} />
              ) : (
                <CircleDashed size={16} />
              )}
              <div>
                <strong>预览链接回传</strong>
                <span>
                  {detail.previews.length
                    ? `${detail.previews.length} 条 · 最近 ${dateLabel(
                        detail.previews[detail.previews.length - 1].returnedAt,
                      )}`
                    : "下游可在正式发布前后回传"}
                </span>
              </div>
            </li>
            {detail.status !== "已取消排期" ? (
              <li className={detail.actualAt ? "done" : detail.status === "发布失败" ? "failed" : ""}>
                {detail.actualAt ? (
                  <CheckCircle2 size={16} />
                ) : detail.status === "发布失败" ? (
                  <XCircle size={16} />
                ) : (
                  <CircleDashed size={16} />
                )}
                <div>
                  <strong>{detail.status === "发布失败" ? "发布失败" : "正式发布"}</strong>
                  <span>
                    {detail.actualAt
                      ? dateLabel(detail.actualAt)
                      : detail.status === "发布失败"
                        ? detail.error || "下游回传失败"
                        : "等待下游正式发布后回传实际时间与链接"}
                  </span>
                </div>
              </li>
            ) : null}
            {detailCancelled ? (
              <li>
                <XCircle size={16} />
                <div>
                  <strong>{detail.status}</strong>
                  <span>{dateLabel(detail.updatedAt)}</span>
                </div>
              </li>
            ) : null}
          </ol>
          {detail.error ? (
            <div className="inline-warning">{detail.error}</div>
          ) : null}
          <div className="section-heading"><h3>发布预览</h3></div>
          {detail.previews.length ? (
            <InlinePublicationPreview
              key={`${detail.id}-${detail.revision}`}
              record={detail}
              version={detailVersion}
              state={state}
            />
          ) : (
            <p className="preview-awaiting">{detailCancelled ? "没有预览" : "预览尚未回传"}</p>
          )}
          <div className="section-heading"><h3>正式发布</h3></div>
          {live ? (
            <div className="publication-scan">
              {live.actualUrl ? <QRCodeSVG value={live.actualUrl} size={132} marginSize={2} title="正式发布二维码" /> : null}
              <div>
                <strong>V{live.version}.0 当前在线</strong>
                {live.actualAt ? <small>{dateLabel(live.actualAt)} 正式发布</small> : null}
                {liveIsPrevious ? (
                  <>
                    <small>{publicationDirectories(live).map(({ path }) => path).join("、")}</small>
                    {can("publish") ? <Button variant="ghost" onClick={() => cancelRelease(live, "取消发布")}>取消当前上线</Button> : null}
                  </>
                ) : null}
              </div>
            </div>
          ) : (
            <p className="preview-awaiting">{detailCancelled ? "未上线" : "待回传"}</p>
          )}
          <div className="section-heading">
            <h3>发布快照</h3>
          </div>
          <article className="pub-snapshot-card">
            <AssetImage
              src={detail.cover || detail.thumbnail || "/samples/cover-1.svg"}
              alt="发布封面"
            />
            <div>
              <strong>{detail.title}</strong>
              <small>
                {detail.cmsCode} · V{detail.version}.0 · 提交时的内容与数据
              </small>
              {(() => {
                const chips = tagChips(detail.snapshot?.tags || [], state);
                return chips.length ? (
                  <span className="tag-chips">
                    {chips.slice(0, 4).map((c) => (
                      <span
                        className={`tag-chip ${originClass(c.origin)}`}
                        key={c.id}
                      >
                        {c.name}
                      </span>
                    ))}
                    {chips.length > 4 ? (
                      <span className="tag-chip" key="more">
                        +{chips.length - 4}
                      </span>
                    ) : null}
                  </span>
                ) : null;
              })()}
              <Button
                variant="ghost"
                onClick={() => setSnapshotRecord(detail)}
              >
                查看完整快照
              </Button>
            </div>
          </article>
          {can("publish") && !detailCancelled ? (
            <details className="prototype-controls">
              <summary>模拟下游回传（原型演示）</summary>
              <div className="actions">
                <Button onClick={() => feedback("preview")}>
                  回传 1 条预览链接
                </Button>
                <Button onClick={() => feedback("preview3")}>
                  回传 3 条预览链接
                </Button>
                {detail.status === "待发布" ? (
                  <>
                    <Button onClick={() => feedback("published")}>
                      回传发布成功（时间+链接）
                    </Button>
                    <Button onClick={() => feedback("failed")}>
                      回传发布失败
                    </Button>
                  </>
                ) : null}
              </div>
            </details>
          ) : null}
        </Dialog>
      ) : null}
      {editing ? (
        <Dialog
          wide
          title="新建发布"
          onClose={closeEditor}
          footer={
            <>
              <span className="composer-footer-count">
                已选择 {inputs.length} 份内容
              </span>
              <Button onClick={closeEditor}>取消</Button>
              {step === 1 ? (
                <Button
                  variant="primary"
                  disabled={!inputs.length}
                  onClick={() => {
                    setStep(2);
                    setActiveId(inputs[0]?.assetId || "");
                    setError("");
                  }}
                >
                  下一步：目录与发布信息 <ChevronRight size={15} />
                </Button>
              ) : (
                <>
                  <Button onClick={() => setStep(1)}>返回选择</Button>
                  <Button
                    variant="primary"
                    disabled={!can("publish") || !inputs.length}
                    icon={<Send size={15} />}
                    onClick={() => save()}
                  >
                    提交发布{inputs.length > 1 ? `（${inputs.length} 份）` : ""}
                  </Button>
                </>
              )}
            </>
          }
        >
          <div className="composer-steps">
            <button
              className={step === 1 ? "active" : ""}
              onClick={() => setStep(1)}
            >
              <b>1</b>选择内容
            </button>
            <ChevronRight size={15} />
            <button
              className={step === 2 ? "active" : ""}
              disabled={!inputs.length}
              onClick={() => setStep(2)}
            >
              <b>2</b>目录、信息与排期
            </button>
          </div>
          {step === 2 && inputs.some((input) => state.publications?.some((p) => p.assetId === input.assetId)) ? (
            <div className="inline-info">再次提交会更新原记录，旧提交保留在详情中；已上线内容将在新提交发布成功后替换。</div>
          ) : null}
          {step === 1 ? (
            <>
              <div className="release-picker-filters">
                <SearchBox
                  value={pickerQuery}
                  onChange={setPickerQuery}
                  placeholder="搜索标题、内容编号或维护人"
                />
                <select
                  aria-label="发布内容类型"
                  value={pickerKind}
                  onChange={(e) => setPickerKind(e.target.value)}
                >
                  <option value="">全部类型</option>
                  {["PDF", "PPT", "Word", "图片", "视频", "网页"].map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
                <select
                  aria-label="发布内容来源"
                  value={pickerSource}
                  onChange={(e) => setPickerSource(e.target.value)}
                >
                  <option value="">全部来源</option>
                  {[...new Set(assets.map((a) => current(a).source))].map(
                    (s) => (
                      <option key={s}>{s}</option>
                    ),
                  )}
                </select>
              </div>
              <div className="release-picker-tags">
                <TagFilter
                  scope="材料标签"
                  selected={pickerTags}
                  onChange={setPickerTags}
                />
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={onlyReady}
                    onChange={(e) => setOnlyReady(e.target.checked)}
                  />
                  仅看可发布内容
                </label>
              </div>
              {pickerTags.length ? (
                <div className="applied-filters">
                  {pickerTags.map((id) => (
                    <button key={id} onClick={() => setPickerTags((old) => old.filter((t) => t !== id))}>
                      {state.tags.find((t) => t.id === id)?.name}
                      <X size={12} />
                    </button>
                  ))}
                  <button onClick={() => setPickerTags([])}>清空标签</button>
                </div>
              ) : null}
              <div className="release-picker-layout">
                <div>
                  <div className="release-picker-tools">
                    <span>{eligible.length} 份匹配内容</span>
                    <button
                      className="text-link"
                      onClick={() =>
                        setInputs((old) => [
                          ...old,
                          ...eligible
                            .filter(
                              (a) =>
                                !old.some((i) => i.assetId === a.id) &&
                                !publicationProblems(a, current(a)).length,
                            )
                            .map(releaseInput),
                        ])
                      }
                    >
                      选择全部可发布结果
                    </button>
                  </div>
                  <div className="release-picker-results">
                    {eligible.length ? (
                      eligible.map((a) => {
                        const v = current(a);
                        const problems = publicationProblems(a, v);
                        const checked = inputs.some((i) => i.assetId === a.id);
                        return (
                          <article
                            className={`release-picker-card ${checked ? "selected" : ""}`}
                            key={a.id}
                          >
                            <label className="release-pick-main">
                              <input
                                type="checkbox"
                                aria-label={`选择发布内容${a.code}`}
                                checked={checked}
                                disabled={!!problems.length}
                                onChange={() => toggle(a.id)}
                              />
                              <AssetImage
                                src={
                                  v.thumbnail ||
                                  v.cover ||
                                  "/samples/cover-1.svg"
                                }
                                alt={`${v.title}缩略图`}
                              />
                              <span>
                                <strong>{v.title}</strong>
                                <small>
                                  {a.code} · {v.kind} · V{v.number}.0
                                </small>
                                {(() => {
                                  const chips = tagChips(v.tags, state);
                                  if (!chips.length) return null;
                                  return (
                                    <span
                                      className="tag-chips"
                                      title={chips
                                        .map((c) => c.name)
                                        .join("、")}
                                    >
                                      {chips.slice(0, 3).map((c) => (
                                        <span
                                          className={`tag-chip ${originClass(c.origin)}`}
                                          key={c.id}
                                        >
                                          {c.name}
                                        </span>
                                      ))}
                                      {chips.length > 3 ? (
                                        <span className="tag-chip" key="more">
                                          +{chips.length - 3}
                                        </span>
                                      ) : null}
                                    </span>
                                  );
                                })()}
                              </span>
                            </label>
                            <div className="release-pick-actions">
                              <a
                                className="text-link"
                                href={`#/content/${a.id}?version=${v.number}`}
                                target="_blank"
                                rel="noreferrer"
                              >
                                查看内容 <ExternalLink size={12} />
                              </a>
                              {problems.length ? (
                                <small className="release-block-reason">{problems.join("；")}</small>
                              ) : (
                                <small className="release-ready">可发布</small>
                              )}
                            </div>
                          </article>
                        );
                      })
                    ) : (
                      <Empty
                        title="没有匹配的内容"
                        description="调整标签、类型或搜索条件。"
                      />
                    )}
                  </div>
                </div>
                <aside className="release-selected">
                  <h3>
                    已选内容 <Badge>{inputs.length}</Badge>
                  </h3>
                  {inputs.map((i) => (
                    <div className="release-selected-item" key={i.assetId}>
                      <AssetImage
                        src={i.thumbnail || i.cover || "/samples/cover-1.svg"}
                        alt="已选缩略图"
                      />
                      <span>
                        {i.title}
                        <small>V{i.version}.0</small>
                      </span>
                      <button
                        className="icon-btn"
                          aria-label={`移除${i.title}`}
                        onClick={() => toggle(i.assetId)}
                      >
                        <X size={14} />
                      </button>
                    </div>
                  ))}
                  {!inputs.length ? (
                    <p className="muted">未选择</p>
                  ) : null}
                </aside>
              </div>
            </>
          ) : (
            <div className="release-step-sections">
              <section className="release-step-section">
                <header>
                  <b>1</b>发布设置
                </header>
                <div className="release-setup-grid">
                  <div>
                    <Field label="拟发布时间（北京时间）" required>
                      <input
                        aria-label="拟发布时间"
                        type="datetime-local"
                        min={localTime(new Date().toISOString())}
                        value={planned}
                        onInput={(e) => {
                          setPlanned(e.currentTarget.value);
                          setError("");
                        }}
                        onChange={(e) => {
                          setPlanned(e.target.value);
                          setError("");
                        }}
                      />
                    </Field>
                    <div className="schedule-shortcuts">
                      {quickPicks.map((item) => (
                        <button
                          key={item.label}
                          className={planned === item.value ? "active" : ""}
                          onClick={() => {
                            setPlanned(item.value);
                            setError("");
                          }}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <Field label={inputs.length > 1 ? "默认发布目录" : "发布目录"}>
                      <button
                        type="button"
                        className="catalog-chosen"
                        onClick={() => setDirTarget("shared")}
                      >
                        <FolderTree size={16} />
                        <span>
                          {sharedDirectoryIds.length
                            ? `已选 ${sharedDirectoryIds.length} 个目录`
                            : "点击选择发布目录"}
                        </span>
                        <ChevronRight size={15} />
                      </button>
                    </Field>
                    {sharedDirectoryIds.length ? (
                      <ul className="directory-paths">
                        {sharedDirectoryIds.map((id) => <li key={id}>{catalogPathById(id)}</li>)}
                      </ul>
                    ) : null}
                  </div>
                </div>
                {inputs.length > 1 ? (
                  <p className="muted">
                    批次共用排期；每份内容可单独设置目录，所选目录统一发布或取消。
                  </p>
                ) : null}
              </section>
              <section className="release-step-section">
                <header>
                  <b>2</b>核对发布信息
                  {inputs.length > 1 ? `（${inputs.length} 份）` : ""}
                </header>
                {inputs.length > 1 ? (
                  (() => {
                    const pendingOf = (i: ReleaseInput) =>
                      itemPending(
                        i,
                        assets.find((a) => a.id === i.assetId),
                        sharedDirectoryIds,
                      );
                    const done = inputs.filter(
                      (i) => !pendingOf(i).length,
                    ).length;
                    const activeIndex = inputs.findIndex(
                      (i) => i.assetId === active?.assetId,
                    );
                    const nextPending = inputs.find(
                      (i, n) => n !== activeIndex && pendingOf(i).length,
                    );
                    return (
                      <div className="release-review-progress">
                        <span>
                          已完成 <b>{done}</b>/{inputs.length} 份
                        </span>
                        <Button
                          variant="ghost"
                          disabled={!nextPending}
                          onClick={() =>
                            nextPending && setActiveId(nextPending.assetId)
                          }
                        >
                          下一份待完善
                          {nextPending ? ` · ${nextPending.title}` : ""}
                        </Button>
                      </div>
                    );
                  })()
                ) : null}
                {inputs.length > 1 ? (
                  <div className="release-review-tabs" role="tablist">
                    {inputs.map((i) => {
                      const a = assets.find((a) => a.id === i.assetId);
                      const pending = itemPending(i, a, sharedDirectoryIds);
                      return (
                        <button
                          key={i.assetId}
                          role="tab"
                          className={
                            active?.assetId === i.assetId ? "active" : ""
                          }
                          onClick={() => setActiveId(i.assetId)}
                        >
                          {pending.length ? (
                            <CircleDashed size={14} className="tab-warn" />
                          ) : (
                            <CheckCircle2 size={14} className="tab-ok" />
                          )}
                          <AssetImage
                            src={
                              i.thumbnail || i.cover || "/samples/cover-1.svg"
                            }
                            alt="内容缩略图"
                          />
                          <span>
                            {i.title}
                            <small>
                              {pending.length
                                ? pending.join("、")
                                : "已完成"}
                            </small>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : null}
                {active ? (
                  <div className="release-review-fields">
                    {assets.find((a) => a.id === active.assetId)?.current !==
                    active.version ? (
                      <div className="inline-warning">
                        内容已更新至新版本。
                        <Button
                          onClick={() => {
                            const a = assets.find(
                              (a) => a.id === active.assetId,
                            );
                            if (a) patch({
                              ...releaseInput(a),
                              author: active.author,
                              articleDate: active.articleDate,
                              needsQuestionnaire: active.needsQuestionnaire,
                            });
                          }}
                        >
                          更新为新版本
                        </Button>
                      </div>
                    ) : null}
                    {(() => {
                      const pending = itemPending(
                        active,
                        assets.find((a) => a.id === active.assetId),
                        sharedDirectoryIds,
                      );
                      return (
                        <div className="release-item-status">
                          {pending.length ? (
                            <>
                              <Badge tone="amber">待处理</Badge>
                              <span className="muted">
                                待完善：{pending.join("、")}
                              </span>
                            </>
                          ) : (
                            <Badge tone="green">已完成</Badge>
                          )}
                        </div>
                      );
                    })()}
                    <div className="snapshot-meta release-item-meta">
                      <AssetImage
                        src={
                          active.thumbnail ||
                          active.cover ||
                          "/samples/cover-1.svg"
                        }
                        alt="内容缩略图"
                      />
                      <div className="snapshot-meta-main">
                        <strong>{active.title}</strong>
                        <small>
                          {cmsCode(active.assetId, active.version, state)} ·{" "}
                          V{active.version}.0
                        </small>
                      </div>
                      <div className="snapshot-meta-tags release-tags-area">
                        <h4>材料标签</h4>
                        {(() => {
                          const itemChips = tagChips(activeTags, state);
                          return itemChips.length ? (
                            <span className="tag-chips">
                              {itemChips.map((c) => (
                                <span
                                  className={`tag-chip ${originClass(c.origin)}`}
                                  key={c.id}
                                >
                                  {c.name}
                                </span>
                              ))}
                            </span>
                          ) : (
                            <span className="muted">无</span>
                          );
                        })()}
                      </div>
                    </div>
                    {inputs.length > 1 || active.directoryIds ? (
                      <div className="field">
                        <span className="field-label">发布目录</span>
                        <div className="item-directory-row">
                          <span className="item-directory-path">
                            {active.directoryIds
                              ? `已单独设置 ${active.directoryIds.length} 个目录`
                              : sharedDirectoryIds.length
                                ? `跟随默认目录（${sharedDirectoryIds.length} 个）`
                                : "未选择"}
                          </span>
                          <Button onClick={() => setDirTarget(active.assetId)}>
                            {active.directoryIds ? "更换目录" : "单独设置目录"}
                          </Button>
                          {active.directoryIds ? (
                            <button
                              className="text-link"
                              onClick={() => patch({ directoryIds: undefined })}
                            >
                              跟随默认目录
                            </button>
                          ) : null}
                        </div>
                        {active.directoryIds ? (
                          <ul className="directory-paths">
                            {active.directoryIds.map((id) => <li key={id}>{catalogPathById(id)}</li>)}
                          </ul>
                        ) : null}
                      </div>
                    ) : null}
                    <div className="release-article-fields">
                      <Field label="作者">
                        <input value={active.author} onChange={(e) => patch({ author: e.target.value })} placeholder="选填" />
                      </Field>
                      <Field label="发表时间">
                        <input
                          type="date"
                          value={active.articleDate}
                          onInput={(e) => patch({ articleDate: e.currentTarget.value })}
                          onChange={(e) => patch({ articleDate: e.target.value })}
                        />
                      </Field>
                      <Field label="是否需要问卷">
                        <select
                          value={active.needsQuestionnaire ? "yes" : "no"}
                          onChange={(e) => patch({ needsQuestionnaire: e.target.value === "yes" })}
                        >
                          <option value="no">否</option>
                          <option value="yes">是</option>
                        </select>
                      </Field>
                    </div>
                    {active.summary ? (
                      <Field label="摘要">
                        <p className="release-readonly-text">{active.summary}</p>
                      </Field>
                    ) : null}
                    <div className="release-media-row">
                      <figure>
                        <AssetImage
                          className="release-image-preview"
                          src={active.cover}
                          alt="发布封面"
                        />
                        <figcaption>
                          {active.cover ? (
                            <CheckCircle2 size={12} className="fig-ok" />
                          ) : (
                            <CircleDashed size={12} className="fig-warn" />
                          )}
                          封面
                        </figcaption>
                      </figure>
                      <figure>
                        <AssetImage
                          className="release-image-preview"
                          src={active.thumbnail}
                          alt="发布缩略图"
                        />
                        <figcaption>
                          {active.thumbnail ? (
                            <CheckCircle2 size={12} className="fig-ok" />
                          ) : (
                            <CircleDashed size={12} className="fig-warn" />
                          )}
                          缩略图
                        </figcaption>
                      </figure>
                    </div>
                  </div>
                ) : (
                  <Empty title="请先选择内容" />
                )}
              </section>
            </div>
          )}
          {error ? (
            <div className="inline-warning" role="alert">
              {error}
            </div>
          ) : null}
        </Dialog>
      ) : null}
      {dirTarget ? (
        <DirectoryPicker
          value={dirTarget === "shared" ? sharedDirectoryIds : active?.directoryIds ?? sharedDirectoryIds}
          onConfirm={(ids) => {
            if (dirTarget === "shared") setSharedDirectoryIds(ids);
            else patch({ directoryIds: ids.length ? ids : undefined });
            setDirTarget("");
            setError("");
          }}
          onClose={() => setDirTarget("")}
        />
      ) : null}
      {directoryFilterOpen ? (
        <PublicationDirectoryFilter
          paths={[...new Set(publications.flatMap((p) => publicationDirectories(p).map(({ path }) => path)))]}
          value={directoryFilter}
          onSelect={(path) => {
            setDirectoryFilter(path);
            setDirectoryFilterOpen(false);
            setPage(1);
          }}
          onClose={() => setDirectoryFilterOpen(false)}
        />
      ) : null}
      {snapshotRecord ? (
        <PublicationSnapshot key={`${snapshotRecord.id}-${snapshotRecord.revision}`} record={snapshotRecord} onClose={() => setSnapshotRecord(undefined)} />
      ) : null}
      {qr ? (
        <Dialog title="发布二维码" onClose={() => setQr("")}>
          <div className="qr-preview">
            <QRCodeSVG value={qr} size={220} marginSize={2} title="正式发布二维码" />
            <p>扫码查看发布内容</p>
          </div>
        </Dialog>
      ) : null}
    </>
  );
}

function DirectoryPathLabel({ path }: { path: string }) {
  const parts = path.split(" / ");
  const name = parts.pop();
  return (
    <span className="pub-directory-path" title={path}>
      <strong>{name}</strong>
      {parts.length ? <small>{parts.join(" / ")}</small> : null}
    </span>
  );
}

function PublicationDirectoryDisclosure({
  directories,
  layout,
}: {
  directories: ReturnType<typeof publicationDirectories>;
  layout: "compact" | "detail";
}) {
  const listId = useId();
  const [expanded, setExpanded] = useState(false);
  const remaining = directories.length - 3;
  if (!directories.length) return <span className="muted">{layout === "compact" ? "—" : "未选择目录"}</span>;
  return (
    <div className={`pub-directory-disclosure ${layout}`}>
      <ul id={listId} className="pub-directory-paths" role="list">
        {directories.slice(0, expanded ? directories.length : 3).map(({ id, path }) => (
          <li key={id || path}><DirectoryPathLabel path={path} /></li>
        ))}
      </ul>
      {remaining > 0 ? (
        <button
          type="button"
          className="text-link pub-directory-toggle"
          aria-expanded={expanded}
          aria-controls={listId}
          onClick={() => setExpanded((value) => !value)}
        >
          <ChevronDown size={14} />
          {expanded ? "收起目录" : `展开其余 ${remaining} 个`}
        </button>
      ) : null}
    </div>
  );
}

function PublicationDirectoryFilter({
  paths,
  value,
  onSelect,
  onClose,
}: {
  paths: string[];
  value: string;
  onSelect: (path: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const terms = query.trim().toLowerCase().split(/\s+/);
  const results = paths.filter((path) => terms.every((term) => path.toLowerCase().includes(term)));
  return (
    <Dialog title="筛选发布目录" onClose={onClose}>
      <SearchBox value={query} onChange={setQuery} placeholder="搜索目录名称或路径" />
      <div className="pub-directory-options" role="group" aria-label="发布目录选项">
        {results.map((path) => (
          <button key={path} type="button" aria-pressed={value === path} onClick={() => onSelect(path)}>
            <DirectoryPathLabel path={path} />
            {value === path ? <CheckCircle2 size={16} /> : null}
          </button>
        ))}
        {!results.length ? <p className="muted">{paths.length ? "没有匹配的发布目录" : "暂无可筛选的发布目录"}</p> : null}
      </div>
    </Dialog>
  );
}

function PublicationDirectoryList({
  directories,
}: {
  directories: ReturnType<typeof publicationDirectories>;
}) {
  if (!directories.length) return <span className="muted">未选择</span>;
  return (
    <ul className="directory-paths">
      {directories.map(({ id, path }) => <li key={id || path}>{path}</li>)}
    </ul>
  );
}

function InlinePublicationPreview({ record, version, state }: {
  record: Publication;
  version?: Version;
  state: ReturnType<typeof useCMS>["state"];
}) {
  const [view, setView] = useState<"cover" | "article">("cover");
  const [previewId, setPreviewId] = useState(record.previews[0].id);
  const preview = record.previews.find((item) => item.id === previewId) ?? record.previews[0];
  const category = publicationDirectories(record)[0]?.path.split(" / ").at(-1);
  return (
    <div className="publication-preview-panel">
      <div className="publication-preview-tools">
        <div className="publication-preview-switch" role="group" aria-label="预览样式">
          <button type="button" aria-pressed={view === "cover"} onClick={() => setView("cover")}>封面预览</button>
          <button type="button" aria-pressed={view === "article"} onClick={() => setView("article")}>详情预览</button>
        </div>
        {record.previews.length > 1 ? (
          <select aria-label="切换回传预览" value={preview.id} onChange={(e) => setPreviewId(e.target.value)}>
            {record.previews.map((item, index) => (
              <option key={item.id} value={item.id}>预览 {index + 1}</option>
            ))}
          </select>
        ) : null}
      </div>
      <div className="publication-preview-phone">
        <div className="publication-phone-header">瑞医空间</div>
        <div className="publication-phone-scroll" key={`${preview.id}-${view}`} tabIndex={0} role="region" aria-label={view === "cover" ? "封面预览内容" : "详情预览内容"}>
          {view === "cover" ? (
            <div className="publication-phone-feed">
              {category ? <p className="publication-feed-category">{category}</p> : null}
              <article className="publication-feed-card">
                <AssetImage src={record.cover || record.thumbnail} alt="发布封面" />
                <div>
                  <h4>{record.title}</h4>
                  {record.summary ? <p>{record.summary}</p> : null}
                  <PublicationByline record={record} version={version} />
                </div>
                <button type="button" onClick={() => setView("article")}>查看详情 <ChevronRight size={14} /></button>
              </article>
            </div>
          ) : <PublicationArticle record={record} version={version} state={state} />}
        </div>
      </div>
    </div>
  );
}

function PublicationByline({ record, version }: { record: Publication; version?: Version }) {
  const author = record.author ?? version?.author;
  const date = record.articleDate ?? version?.sourcePublished;
  if (!author && !date) return null;
  return (
    <p className="publication-byline">
      {author ? <span>{author}</span> : null}
      {date ? <time dateTime={date}>{date}</time> : null}
    </p>
  );
}

function PublicationArticle({ record, version, state }: {
  record: Publication;
  version?: Version;
  state: ReturnType<typeof useCMS>["state"];
}) {
  const chips = tagChips(version?.tags ?? [], state);
  const isVideo = version?.kind === "视频";
  return (
    <article className="publication-article">
      <h2>{record.title}</h2>
      <PublicationByline record={record} version={version} />
      {chips.length ? (
        <div className="tag-chips">
          {chips.map((chip) => <span className="tag-chip" key={chip.id}>{chip.name}</span>)}
        </div>
      ) : null}
      {record.summary ? <p>{record.summary}</p> : null}
      {isVideo ? (
        <PublicationVideo version={version} cover={record.cover} />
      ) : (
        <AssetImage className="publication-article-visual" src={version?.kind === "图片"
          ? (version.fileKey ? `local:${version.fileKey}` : version.fileUrl || record.cover)
          : record.cover || record.thumbnail} alt="发布内容配图" />
      )}
      {version?.videos?.map((video) => <VideoPreview key={video.fileKey} video={video} />)}
      {version?.content.map((text, index) => <p key={index}>{text}</p>)}
      {version && paginated(version) && !version.content.length ? <PageCanvas version={version} page={1} /> : null}
    </article>
  );
}

function PublicationVideo({ version, cover }: { version: Version; cover?: string }) {
  const [source, setSource] = useState("");
  useEffect(() => {
    if (!version.fileKey) return;
    let active = true;
    let url = "";
    void loadBlob(version.fileKey)
      .then((blob) => {
        if (!active) return;
        url = URL.createObjectURL(blob);
        setSource(url);
      })
      .catch(() => {});
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [version.fileKey]);
  const src = version.fileKey ? source : version.fileUrl;
  return src ? (
    <video className="publication-article-visual" src={src} controls playsInline preload="metadata" controlsList="nodownload" aria-label="发布视频" />
  ) : <AssetImage className="publication-article-visual" src={cover} alt="视频封面" />;
}

function PublicationSnapshot({
  record,
  onClose,
}: {
  record: Publication;
  onClose: () => void;
}) {
  const { state, assets } = useCMS();
  const asset = assets.find((a) => a.id === record.assetId);
  const v =
    record.snapshot ||
    asset?.versions.find((x) => x.number === record.version);
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(v?.pages || 0);
  const tags = v?.tags || [];
  const chips = tagChips(tags, state);
  return (
    <Dialog
      wide
      className="snapshot-dialog"
      title={`发布快照 · ${record.cmsCode}`}
      onClose={onClose}
      footer={<Button onClick={onClose}>关闭</Button>}
    >
      <div className="snapshot-meta">
        <AssetImage
          src={record.cover || record.thumbnail || "/samples/cover-1.svg"}
          alt="发布封面"
        />
        <div className="snapshot-meta-main">
          <Badge>{record.status}</Badge>
          <strong>{record.title}</strong>
          <small>
            {record.cmsCode} · V{record.version}.0
          </small>
          <div className="snapshot-meta-facts">
            <span>
              <small>拟发布时间</small>
              <b>
                {record.plannedAt ? dateLabel(record.plannedAt) : "未设置"}
              </b>
            </span>
            <div>
              <small>发布目录</small>
              <PublicationDirectoryList directories={publicationDirectories(record)} />
            </div>
            <span>
              <small>是否需要问卷</small>
              <b>{record.needsQuestionnaire ? "是" : "否"}</b>
            </span>
            <span>
              <small>有效期至</small>
              <b>{record.expiredTime || "—"}</b>
            </span>
            <span>
              <small>审批编号</small>
              <b>{record.approvalCode || "—"}</b>
            </span>
            <span>
              <small>创建部门</small>
              <b>{record.createBy || "—"}</b>
            </span>
            <span>
              <small>作者</small>
              <b>{(record.author ?? v?.author) || "—"}</b>
            </span>
            <span>
              <small>发表时间</small>
              <b>{(record.articleDate ?? v?.sourcePublished) || "—"}</b>
            </span>
            {record.actualAt ? (
              <span>
                <small>实际发布时间</small>
                <b>{dateLabel(record.actualAt)}</b>
              </span>
            ) : null}
          </div>
        </div>
        {chips.length ? (
          <div className="snapshot-meta-tags">
            <h4>材料标签</h4>
            <span className="tag-chips">
              {chips.map((c) => (
                <span className={`tag-chip ${originClass(c.origin)}`} key={c.id}>{c.name}</span>
              ))}
            </span>
          </div>
        ) : null}
      </div>
      {v && paginated(v) ? (
        <div className="reading-workspace snapshot-workspace">
          <nav className="page-rail" aria-label="文档页面导航">
            {Array.from({ length: pageCount || v.pages }, (_, i) => i + 1).map(
              (n) => (
                <button
                  key={n}
                  className={`page-rail-item ${page === n ? "active" : ""}`}
                  aria-label={`查看第 ${n} 页`}
                  aria-current={page === n ? "page" : undefined}
                  onClick={() => setPage(n)}
                >
                  <PageCanvas version={v} page={n} thumbnail />
                  <span>第 {n} 页</span>
                </button>
              ),
            )}
          </nav>
          <DocumentReader
            key={`${record.id}-${v.number}`}
            version={v}
            page={page}
            onPage={setPage}
            onCount={setPageCount}
          />
        </div>
      ) : (
        <>
          {v ? <ContentMedia value={v} /> : null}
          {v?.content.length ? (
            <div className="snapshot-body">
              {v.content.map((text, i) => (
                <p key={i}>{text}</p>
              ))}
            </div>
          ) : null}
        </>
      )}
    </Dialog>
  );
}

export function PublicationPreview({ id }: { id: string }) {
  const { state, assets } = useCMS();
  const record = findPublicationRecord(state.publications ?? [], id);
  const asset = assets.find((a) => a.id === record?.assetId);
  const params = new URLSearchParams(location.hash.split("?")[1]);
  const revision = params.get("revision");
  const published = params.has("published");
  const port = params.get("port") || "";
  if (!record || !asset) return <Empty title="链接不存在或无权访问" />;
  const p = resolvePublicationPreview(record, id, revision, published);
  if (!p) return <Empty title={published ? "此内容未发布或已下架" : "预览已失效"} />;
  const v = p.snapshot || asset.versions.find((v) => v.number === p.version);
  return (
    <div className="publication-preview-page">
      <button
        className="back-link"
        onClick={() => go(`publishing?open=${p.id}`)}
      >
        <ArrowLeft size={16} />
        返回发布详情
      </button>
      <div className="preview-port-label">
        瑞医空间 · 原型演示{port ? ` · ${port}` : ""}
        {published ? " · 实际发布页" : " · 预览页"}
      </div>
      <PublicationArticle record={p} version={v} state={state} />
    </div>
  );
}
