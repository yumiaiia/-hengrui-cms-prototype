import {
  normalizePublicationStatus,
  publicationStatuses,
} from "../simplification";
import { originClass } from "../tagResults";
import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  ArrowLeft,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  CircleDashed,
  Copy,
  ExternalLink,
  FolderTree,
  Image as ImageIcon,
  Link as LinkIcon,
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
} from "../model";
import { matchesTags, paginated, publicationProblems } from "../workflow";
import {
  cmsCode,
  releaseInput,
  saveReleaseBatch,
  publicationAttempt,
  publicationVersionNotice,
  type ReleaseInput,
} from "../publication";
import { catalogPathById, findCatalogEntry } from "../catalog";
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
import { ApprovalEditor } from "../components/ApprovalEditor";
import { DocumentReader, PageCanvas } from "../components/DocumentReader";
import { ContentMedia } from "../components/ContentMedia";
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
  sharedDirId: string,
) {
  const pending: string[] = [];
  if (!(input.directoryId || sharedDirId)) pending.push("目录");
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
  const [sharedDir, setSharedDir] = useState("");
  const [dirTarget, setDirTarget] = useState("");
  const [activeId, setActiveId] = useState(startingIds[0] || "");
  const [replacesId, setReplacesId] = useState("");
  const [planned, setPlanned] = useState("");
  const [error, setError] = useState("");
  const [qr, setQr] = useState("");
  const [pickerQuery, setPickerQuery] = useState("");
  const [pickerKind, setPickerKind] = useState("");
  const [pickerSource, setPickerSource] = useState("");
  const [pickerTags, setPickerTags] = useState<string[]>([]);
  const [pickerPageTags, setPickerPageTags] = useState<string[]>([]);
  const [onlyReady, setOnlyReady] = useState(false);
  const [approvalId, setApprovalId] = useState("");
  const [snapshotId, setSnapshotId] = useState("");
  const filterAsset = assetFilter || (!embedded ? params.get("asset") : "");
  const publications = (state.publications || []).filter(
    (p) =>
      assets.some((a) => a.id === p.assetId) &&
      (!filterAsset || p.assetId === filterAsset),
  );
  const detail =
    publications.find((p) => p.id === selected) ||
    (state.publications || []).find(
      (p) => p.id === selected && assets.some((a) => a.id === p.assetId),
    );
  const detailAsset = assets.find((a) => a.id === detail?.assetId);
  const snapshotRecord = publications.find((p) => p.id === snapshotId);
  const active = inputs.find((i) => i.assetId === activeId) || inputs[0];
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
      ) &&
      (!pickerPageTags.length ||
        Array.from({ length: v.pages }, (_, i) => i + 1).some((page) =>
          matchesTags(
            v.tags.filter((b) => b.page === page),
            pickerPageTags,
            state.tags,
          ),
        ))
    );
  });
  const rows = publications
    .filter(
      (p) =>
        (!status || p.status === status) &&
        [
          p.title,
          p.cmsCode,
          assets.find((a) => a.id === p.assetId)?.code,
          p.directoryPath || "",
          state.users.find((u) => u.id === p.submittedBy)?.name,
        ]
          .join(" ")
          .toLowerCase()
          .includes(search.trim().toLowerCase()),
    )
    .sort((a, b) => {
      const av = a.plannedAt || "9999";
      const bv = b.plannedAt || "9999";
      return av.localeCompare(bv);
    });
  const [page, setPage] = useState(1);
  const pagedRows = rows.slice((page - 1) * 8, page * 8);
  const counts = ["全部", ...publicationStatuses];
  function closeEditor() {
    setEditing(false);
    if (embedded && !selected) onClose?.();
  }
  function start(record?: Publication) {
    const a = record ? assets.find((a) => a.id === record.assetId) : undefined;
    setReplacesId(record ? record.id : "");
    // 再次发布始终带入该内容的最新版本。
    setInputs(record && a ? [releaseInput(a)] : []);
    setActiveId(a?.id || "");
    setStep(a ? 2 : 1);
    setSharedDir(record?.directoryId || "");
    setPlanned("");
    setError("");
    setEditing(true);
    setPickerQuery("");
    setPickerTags([]);
    setPickerPageTags([]);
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
            sharedDir,
            replacesId || undefined,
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
      toast(`已提交 ${ids.length} 份内容，各自生成发布记录。`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "提交失败，请重试。");
    }
  }
  function feedback(kind: "preview" | "preview3" | "published" | "failed") {
    if (!detail || !can("publish")) return;
    const ok = update((s) => {
      const p = s.publications!.find((p) => p.id === detail.id)!;
      p.updatedAt = now();
      p.error = undefined;
      if (kind === "preview" || kind === "preview3") {
        const count = kind === "preview3" ? 3 : 1;
        const platform =
          findCatalogEntry(p.directoryId)?.platform || "下游平台";
        for (let i = 0; i < count; i++)
          p.previews = [
            ...p.previews,
            {
              id: uid("preview"),
              label: `${platform} · 预览 ${p.previews.length + 1}`,
              url: `${location.origin}/#/publication-preview/${p.id}?revision=${p.revision}`,
              returnedAt: now(),
            },
          ];
        if (p.status === "发布失败") p.status = "待发布";
      } else if (kind === "published") {
        p.status = "已发布";
        p.actualAt = now();
        p.actualUrl = `${location.origin}/#/publication-preview/${p.id}?published=1&revision=${p.revision}`;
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
              className={
                status === s || (!status && s === "全部") ? "active" : ""
              }
              onClick={() => {
                setStatus(s === "全部" ? "" : s);
                setPage(1);
              }}
            >
              {s}
              <span>
                {s === "全部"
                  ? publications.length
                  : publications.filter((p) => p.status === s).length}
              </span>
            </button>
          ))}
        </div>
        <SearchBox
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          placeholder="搜索发布标题、CMS 编号、目录或发布人"
        />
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
                <th>链接</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {pagedRows.map((p) => {
                const a = assets.find((a) => a.id === p.assetId)!;
                const attempt = publicationAttempt(p, state);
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
                        onClick={() => setSnapshotId(p.id)}
                      >
                        {p.title}
                      </button>
                      <small className="row-secondary">
                        {p.cmsCode || `${a.code}_${p.version}`} · V{p.version}.0
                        {attempt > 1 ? (
                          <span className="pub-attempt">第 {attempt} 次提交</span>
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
                      {(() => {
                        const entry = findCatalogEntry(p.directoryId);
                        const segments = (p.directoryPath || "").split(" / ");
                        return p.directoryPath ? (
                          <span
                            className="pub-directory-brief"
                            title={p.directoryPath}
                          >
                            <small className="pub-platform">
                              {entry?.platform || segments[0]}
                            </small>
                            <span>
                              {segments.slice(-2).join(" / ")}
                            </span>
                          </span>
                        ) : (
                          <span className="muted">—</span>
                        );
                      })()}
                    </td>
                    <td>
                      <Badge>{p.status}</Badge>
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
                        className={`pub-time-row ${p.actualAt ? "done" : ""}`}
                      >
                        {p.actualAt ? (
                          <CheckCircle2 size={13} />
                        ) : (
                          <CircleDashed size={13} />
                        )}
                        <small>实际发布</small>
                        <b>{p.actualAt ? dateLabel(p.actualAt) : "待回传"}</b>
                      </span>
                    </td>
                    <td className="pub-links-cell">
                      {p.previews.length ? (
                        <button
                          className="text-link"
                          onClick={() => setSelected(p.id)}
                        >
                          预览 {p.previews.length} 条 <ArrowUpRight size={13} />
                        </button>
                      ) : (
                        <small className="muted">预览待回传</small>
                      )}
                      {p.actualUrl ? (
                        <a
                          className="text-link"
                          href={p.actualUrl}
                          target="_blank"
                          rel="noreferrer"
                        >
                          正式链接 <ExternalLink size={13} />
                        </a>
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
      ) : (
        <Empty
          title="暂无发布记录"
          description="选择内容与发布目录，填写排期后提交发布。"
          action={<Button onClick={() => start()}>新建发布</Button>}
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
              <Button onClick={() => setSnapshotId(detail.id)}>
                查看发布快照
              </Button>
              {can("publish") ? (
                <Button variant="primary" onClick={() => start(detail)}>
                  再次发布
                </Button>
              ) : null}
            </>
          }
        >
          <div className="publication-detail-heading">
            <Badge>{detail.status}</Badge>
            <h2>{detail.title}</h2>
            <p>
              {detail.cmsCode} · V{detail.version}.0
              {publicationAttempt(detail, state) > 1
                ? ` · 第 ${publicationAttempt(detail, state)} 次提交`
                : ""}
            </p>
          </div>
          {detailAsset &&
          publicationVersionNotice(detail, detailAsset.current) ? (
            <div className="inline-warning">
              {publicationVersionNotice(detail, detailAsset.current)}
            </div>
          ) : null}
          {detail.replacesId ? (
            <p className="muted">
              由再次发布创建 ·{" "}
              <button
                className="text-link"
                onClick={() => setSelected(detail.replacesId!)}
              >
                查看原发布记录
              </button>
            </p>
          ) : null}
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
            <li
              className={
                detail.status === "已发布"
                  ? "done"
                  : detail.status === "发布失败"
                    ? "failed"
                    : ""
              }
            >
              {detail.status === "已发布" ? (
                <CheckCircle2 size={16} />
              ) : detail.status === "发布失败" ? (
                <XCircle size={16} />
              ) : (
                <CircleDashed size={16} />
              )}
              <div>
                <strong>
                  {detail.status === "发布失败" ? "发布失败" : "正式发布"}
                </strong>
                <span>
                  {detail.status === "已发布"
                    ? dateLabel(detail.actualAt!)
                    : detail.status === "发布失败"
                      ? detail.error || "下游回传失败"
                      : "等待下游正式发布后回传实际时间与链接"}
                </span>
              </div>
            </li>
          </ol>
          <div className="pub-key-info">
            <div>
              <small>拟发布时间 · 北京时间</small>
              <strong>
                {detail.plannedAt
                  ? new Date(detail.plannedAt).toLocaleString("zh-CN", {
                      timeZone: "Asia/Shanghai",
                      hour12: false,
                    })
                  : "尚未设置"}
              </strong>
            </div>
            <div>
              <small>发布目录</small>
              <strong>{detail.directoryPath || "未选择"}</strong>
            </div>
            <div>
              <small>实际发布时间</small>
              <strong>{detail.actualAt ? dateLabel(detail.actualAt) : "待回传"}</strong>
            </div>
          </div>
          {detail.error ? (
            <div className="inline-warning">{detail.error}</div>
          ) : null}
          <div className="section-heading">
            <h3>发布链接</h3>
          </div>
          {detail.previews.length ? (
            detail.previews.map((p) => (
              <article className="preview-link-card" key={p.id}>
                <div className="section-heading">
                  <strong>
                    <LinkIcon size={15} />
                    预览链接{p.label ? ` · ${p.label}` : ""}
                  </strong>
                  <small>{dateLabel(p.returnedAt)} 回传</small>
                </div>
                <div className="preview-link-actions">
                  <a
                    className="btn btn-secondary"
                    href={p.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    查看预览 <ExternalLink size={14} />
                  </a>
                  <Button
                    icon={<Copy size={14} />}
                    onClick={() => {
                      void navigator.clipboard
                        .writeText(p.url)
                        .then(() => toast("预览链接已复制"))
                        .catch(() => toast("复制失败，请手动复制链接。"));
                    }}
                  >
                    复制链接
                  </Button>
                  <Button onClick={() => setQr(p.url)}>二维码</Button>
                </div>
                <a
                  className="preview-url"
                  href={p.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  {p.url}
                </a>
              </article>
            ))
          ) : (
            <div className="preview-awaiting">
              <ImageIcon size={28} />
              <strong>等待下游回传预览链接</strong>
              <p>下游可在正式发布前或发布后回传预览链接。</p>
            </div>
          )}
          {detail.actualUrl ? (
            <article className="preview-link-card pub-actual-card">
              <div className="section-heading">
                <strong>
                  <CheckCircle2 size={15} />
                  实际发布链接
                </strong>
                <small>{dateLabel(detail.actualAt!)} 正式发布</small>
              </div>
              <div className="preview-link-actions">
                <a
                  className="btn btn-secondary"
                  href={detail.actualUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  查看发布页 <ExternalLink size={14} />
                </a>
                <Button
                  icon={<Copy size={14} />}
                  onClick={() => {
                    void navigator.clipboard
                      .writeText(detail.actualUrl!)
                      .then(() => toast("发布链接已复制"))
                      .catch(() => toast("复制失败，请手动复制链接。"));
                  }}
                >
                  复制链接
                </Button>
                <Button onClick={() => setQr(detail.actualUrl!)}>二维码</Button>
              </div>
              <a
                className="preview-url"
                href={detail.actualUrl}
                target="_blank"
                rel="noreferrer"
              >
                {detail.actualUrl}
              </a>
            </article>
          ) : null}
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
                onClick={() => setSnapshotId(detail.id)}
              >
                查看完整快照
              </Button>
            </div>
          </article>
          {can("publish") ? (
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
          {replacesId ? (
            <div className="inline-info">
              本次将新建发布记录；原记录的版本、回传信息和发布状态会保留。
            </div>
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
                <TagFilter
                  scope="页级标签"
                  selected={pickerPageTags}
                  onChange={setPickerPageTags}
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
              {pickerTags.length || pickerPageTags.length ? (
                <div className="applied-filters">
                  {[...pickerTags, ...pickerPageTags].map((id) => (
                    <button
                      key={id}
                      onClick={() => {
                        setPickerTags((old) => old.filter((t) => t !== id));
                        setPickerPageTags((old) => old.filter((t) => t !== id));
                      }}
                    >
                      {state.tags.find((t) => t.id === id)?.name}
                      <X size={12} />
                    </button>
                  ))}
                  <button
                    onClick={() => {
                      setPickerTags([]);
                      setPickerPageTags([]);
                    }}
                  >
                    清空标签
                  </button>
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
                            <PageTagBlock tags={v.tags} state={state} />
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
                                <>
                                  <small className="release-block-reason">
                                    {problems.join("；")}
                                  </small>
                                  {v.approval.mode === "pending" ? (
                                    <button
                                      className="text-link"
                                      disabled={!can("edit")}
                                      onClick={() => setApprovalId(a.id)}
                                    >
                                      补充审批信息
                                    </button>
                                  ) : null}
                                </>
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
                    <Field label="发布目录" required>
                      <button
                        type="button"
                        className="catalog-chosen"
                        onClick={() => setDirTarget("shared")}
                      >
                        <FolderTree size={16} />
                        <span>
                          {sharedDir
                            ? catalogPathById(sharedDir)
                            : "点击选择发布目录"}
                        </span>
                        <ChevronRight size={15} />
                      </button>
                    </Field>
                  </div>
                </div>
                {inputs.length > 1 ? (
                  <p className="muted">
                    所选内容使用同一排期；单份内容可在下方核对时单独设置目录。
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
                        sharedDir,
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
                      const pending = itemPending(i, a, sharedDir);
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
                            if (a) patch(releaseInput(a));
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
                        sharedDir,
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
                          const version =
                            assets
                              .find((a) => a.id === active.assetId)
                              ?.versions.find((x) => x.number === active.version);
                          const itemChips = tagChips(version?.tags || [], state);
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
                        {(() => {
                          const version =
                            assets
                              .find((a) => a.id === active.assetId)
                              ?.versions.find((x) => x.number === active.version);
                          const groups = pageTagGroups(version?.tags || [], state);
                          if (!groups.size) return null;
                          return (
                            <div className="meta-page-tags">
                              <h4>
                                页级标签 · {groups.size} 页
                              </h4>
                              <div className="page-tag-rows">
                                {[...groups.entries()]
                                  .sort((a, b) => a[0] - b[0])
                                  .map(([pageNum, list]) => (
                                    <span key={pageNum}>
                                      <b>P{pageNum}</b>
                                      {list.map((t) => (
                                        <span
                                          className={`tag-chip ${originClass(t.origin)}`}
                                          key={t.id}
                                        >
                                          {t.name}
                                        </span>
                                      ))}
                                    </span>
                                  ))}
                              </div>
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                    <Field label="发布目录" required>
                      <div className="item-directory-row">
                        <span
                          className={`item-directory-path ${active.directoryId || sharedDir ? "ok" : "warn"}`}
                        >
                          {active.directoryId
                            ? catalogPathById(active.directoryId)
                            : sharedDir
                              ? `跟随默认目录：${catalogPathById(sharedDir)}`
                              : "未选择"}
                        </span>
                        <Button onClick={() => setDirTarget(active.assetId)}>
                          {active.directoryId ? "更换目录" : "单独设置目录"}
                        </Button>
                        {active.directoryId ? (
                          <button
                            className="text-link"
                            onClick={() => patch({ directoryId: "" })}
                          >
                            跟随默认目录
                          </button>
                        ) : null}
                      </div>
                    </Field>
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
      {approvalId ? (
        <ApprovalEditor
          assetIds={[approvalId]}
          onClose={() => setApprovalId("")}
        />
      ) : null}
      {dirTarget ? (
        <DirectoryPicker
          value={
            dirTarget === "shared"
              ? sharedDir
              : inputs.find((i) => i.assetId === dirTarget)?.directoryId || ""
          }
          onConfirm={(id) => {
            if (dirTarget === "shared") setSharedDir(id);
            else patch({ directoryId: id });
            setDirTarget("");
            setError("");
          }}
          onClose={() => setDirTarget("")}
        />
      ) : null}
      {snapshotRecord ? (
        <PublicationSnapshot record={snapshotRecord} onClose={() => setSnapshotId("")} />
      ) : null}
      {qr ? (
        <Dialog title="扫码查看发布链接" onClose={() => setQr("")}>
          <div className="qr-preview">
            <QRCodeSVG value={qr} size={220} />
            <p>使用手机扫描二维码查看链接内容。</p>
          </div>
        </Dialog>
      ) : null}
    </>
  );
}

function pageTagGroups(
  tags: Binding[],
  state: ReturnType<typeof useCMS>["state"],
) {
  const groups = new Map<
    number,
    { id: string; name: string; origin: Binding["origin"] }[]
  >();
  for (const b of tags) {
    if (!b.page) continue;
    const name = state.tags.find((t) => t.id === b.tagId)?.name;
    if (!name) continue;
    const list = groups.get(b.page) || [];
    list.push({ id: b.tagId, name, origin: b.origin });
    groups.set(b.page, list);
  }
  return groups;
}
function PageTagBlock({
  tags,
  state,
  defaultOpen = false,
}: {
  tags: Binding[];
  state: ReturnType<typeof useCMS>["state"];
  defaultOpen?: boolean;
}) {
  const groups = pageTagGroups(tags, state);
  if (!groups.size) return null;
  const total = [...groups.values()].reduce((n, list) => n + list.length, 0);
  return (
    <details className="page-tag-block" open={defaultOpen || undefined}>
      <summary>
        页级标签 · {groups.size} 页 · 共 {total} 个
      </summary>
      <div className="page-tag-rows">
        {[...groups.entries()]
          .sort((a, b) => a[0] - b[0])
          .map(([pageNum, list]) => (
            <span key={pageNum}>
              <b>P{pageNum}</b>
              {list.map((t) => (
                <span className={`tag-chip ${originClass(t.origin)}`} key={t.id}>
                  {t.name}
                </span>
              ))}
            </span>
          ))}
      </div>
    </details>
  );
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
  const chips = tagChips(record.snapshot?.tags || [], state);
  const pageTags = (record.snapshot?.tags || []).filter(
    (b) => b.page === page && state.tags.some((t) => t.id === b.tagId),
  );
  const attempt = publicationAttempt(record, state);
  const tagName = (id: string) =>
    state.tags.find((t) => t.id === id)?.name || "";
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
            {attempt > 1 ? ` · 第 ${attempt} 次提交` : ""}
          </small>
          <div className="snapshot-meta-facts">
            <span>
              <small>拟发布时间</small>
              <b>
                {record.plannedAt ? dateLabel(record.plannedAt) : "未设置"}
              </b>
            </span>
            <span>
              <small>发布目录</small>
              <b>{record.directoryPath || "未选择"}</b>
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
              <b>{record.author || "—"}</b>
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
                <span
                  className={`tag-chip ${originClass(c.origin)}`}
                  key={c.id}
                >
                  {c.name}
                </span>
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
                  <div className="page-rail-tags">
                    {(record.snapshot?.tags || [])
                      .filter((b) => b.page === n)
                      .map((b) => ({ id: b.tagId, name: tagName(b.tagId) }))
                      .filter((b) => b.name)
                      .slice(0, 2)
                      .map((b) => (
                        <small key={b.id}>{b.name}</small>
                      ))}
                  </div>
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
          <aside className="page-tags-panel panel">
            <div className="page-tag-heading">
              <div>
                <span className="eyebrow">页级标签</span>
                <h2>第 {page} 页</h2>
              </div>
            </div>
            {pageTags.length ? (
              <span className="tag-chips">
                {pageTags.map((b) => (
                  <span
                    className={`tag-chip ${originClass(b.origin)}`}
                    key={b.tagId}
                  >
                    {tagName(b.tagId)}
                  </span>
                ))}
              </span>
            ) : (
              <p className="muted">本页没有页级标签</p>
            )}
          </aside>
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
  const p = state.publications?.find(
    (p) => p.id === id && assets.some((a) => a.id === p.assetId),
  );
  const params = new URLSearchParams(location.hash.split("?")[1]);
  const revision = params.get("revision");
  const published = params.has("published");
  const port = params.get("port") || "";
  if (!p) return <Empty title="链接不存在或无权访问" />;
  if (revision && Number(revision) !== p.revision)
    return (
      <Empty
        title="此链接已更新"
        description="请从发布详情打开最新的链接。"
        action={
          <Button onClick={() => go(`publishing?open=${p.id}`)}>
            查看发布详情
          </Button>
        }
      />
    );
  const v =
    p.snapshot ||
    assets
      .find((a) => a.id === p.assetId)
      ?.versions.find((v) => v.number === p.version);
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
      <article>
        <AssetImage src={p.cover} alt="发布封面" />
        <h1>{p.title}</h1>
        <p className="muted">
          {p.cmsCode} · V{p.version}.0 · {p.directoryPath || ""}
        </p>
        {p.actualAt && published ? (
          <p className="muted">实际发布时间：{dateLabel(p.actualAt)}</p>
        ) : null}
        {v?.content.map((text, i) => (
          <p key={i}>{text}</p>
        ))}
      </article>
    </div>
  );
}
