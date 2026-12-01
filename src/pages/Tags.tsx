import { captureBindingNames } from "../tagResults";
import { useTagCheck } from "../components/TagSimilarity";
import { requireTagCheck } from "../tagSimilarity";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Pencil,
  Plus,
  Power,
  PowerOff,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import {
  priorityConflict,
  recalcRules,
  validateRuleDraft,
} from "../ruleImpact";
import { SyncTagsDialog } from "../components/SyncTagsDialog";
import {
  applyTagImport,
  previewTagImport,
  readTagWorkbook,
  writeTagWorkbook,
  type TagImportPreview,
} from "../tagTransfer";
import { download } from "../storage";
import { useCMS } from "../store";
import {
  uid,
  go,
  current,
  VISIBILITY_FIELD,
  type Rule,
  type Tag,
} from "../model";
import { applyRules, dimensionOf } from "../tagResults";
import { validateTag } from "../taxonomy";
import {
  referenceDimensionHints,
  referenceDimensionOrder,
} from "../referenceTags";
import {
  childrenOf,
  descendantIds,
  hasHierarchy,
  parentValueError,
  topValuesOf,
} from "../hierarchy";
import {
  Badge,
  Button,
  Dialog,
  Empty,
  Field,
  PageHeader,
  SearchBox,
  Tabs,
} from "../components/ui";

import { RecommendedTags } from "../components/RecommendedTags";

type Editor =
  | { kind: "dimension"; draft: Tag; id?: string }
  | { kind: "value"; draft: Tag; id?: string };

const parseAliases = (value: string) =>
  [
    ...new Set(
      value
        .split(/[\n,，、;；]/)
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  ];
const dimensionName = (tags: Tag[], id: string) =>
  tags.find((t) => t.id === id)?.name || "已删除维度";


function Segmented<T extends string>({
  options,
  value,
  onChange,
  disabled = false,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <div className="segmented" role="group">
      {options.map((option) => (
        <button
          type="button"
          key={option.value}
          disabled={disabled}
          className={option.value === value ? "on" : ""}
          aria-pressed={option.value === value}
          onClick={() => !disabled && onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** 列表行的一句话说明：优先用字典里写好的业务描述，没有就按配置生成。 */
function dimensionHint(dim: Tag) {
  const known = referenceDimensionHints[dim.name];
  if (known) return known;
  const count = dim.cardinality === "single" ? "只能选 1 个" : "可以多选";
  const scope =
    dim.kind === "enum"
      ? "一份文件一套"
      : dim.scope === "page"
        ? "标到具体页"
        : dim.scope === "both"
          ? "可标到任意页"
          : "标在整份文件上";
  return `${count}，${scope}`;
}
/** 详情页顶部的一行配置摘要：用分隔符代替一堆标签。 */
function detailMeta(dim: Tag, tags: Tag[]) {
  const count = dim.cardinality === "single" ? "单选" : "多选";
  if (dim.kind === "enum") return `${count} · 一份内容一套`;
  const scope =
    dim.scope === "page"
      ? "按页标注"
      : dim.scope === "both"
        ? "整份内容或按页"
        : "整份内容";
  const depth = hasHierarchy(tags, dim.id) ? " · 2 层" : "";
  return `${count} · ${scope}${depth} · ${aiText(dim)}`;
}
/** 这一组标签怎么用 AI：仅匹配已有 / 可发现新词 / 不参与。 */
function aiText(dim: Tag) {
  if (dim.kind === "enum" || dim.ai === "none") return "AI 不参与";
  if (dim.ai === "open") return "AI 可发现新词";
  return "AI 仅匹配已有";
}

/** 维度选择器：标签组与字典分开列，选之前就知道自己在哪一类里挑。 */
/** 维度选择器：搜索优先、常用置顶、标签组与字典分组，每项标出取值数量。 */
function DimensionPicker({
  title,
  dimensions,
  currentId,
  countOf,
  usage,
  blocked,
  onPick,
  onClose,
}: {
  title: string;
  dimensions: Tag[];
  currentId: string;
  countOf: (id: string) => number;
  usage: Record<string, number>;
  blocked?: (dimension: Tag) => string | undefined;
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const keyword = query.trim().toLowerCase();
  const matched = dimensions.filter(
    (dim) => !keyword || dim.name.toLowerCase().includes(keyword),
  );
  const favourites = [...dimensions]
    .filter((dim) => usage[dim.id])
    .sort((a, b) => usage[b.id] - usage[a.id])
    .slice(0, 3);
  const groups = [
    { key: "tag", label: "标签组", list: matched.filter((d) => d.kind !== "enum") },
    { key: "dict", label: "字典", list: matched.filter((d) => d.kind === "enum") },
  ].filter((group) => group.list.length);
  const row = (dim: Tag) => {
    const reason = blocked?.(dim);
    return (
      <button
        type="button"
        key={dim.id}
        className={`picker-item ${dim.id === currentId ? "on" : ""}`}
        disabled={!!reason}
        title={reason}
        onClick={() => onPick(dim.id)}
      >
        <span className="picker-item-name">{dim.name}</span>
        {reason ? <span className="picker-item-note">{reason}</span> : null}
        <span className="picker-item-count">{countOf(dim.id)}</span>
      </button>
    );
  };
  return (
    <section className="rule-picker" aria-label={title}>
      <header className="rule-picker-head">
        <strong>{title}</strong>
        <button type="button" className="text-link" onClick={onClose}>
          收起
        </button>
      </header>
      <div className="rule-picker-search">
        <SearchBox value={query} onChange={setQuery} placeholder="搜索标签组或字典" />
      </div>
      <div className="rule-picker-list">
        {!keyword && favourites.length ? (
          <>
            <p className="picker-group">常用</p>
            {favourites.map(row)}
          </>
        ) : null}
        {groups.map((group) => (
          <div key={group.key}>
            <p className="picker-group">
              {group.label} · {group.list.length}
            </p>
            {group.list.map(row)}
          </div>
        ))}
        {!matched.length ? (
          <p className="picker-empty">没有匹配的标签组或字典</p>
        ) : null}
      </div>
    </section>
  );
}

/** 取值选择器：树形展示层级，父级本身可选，可搜索名称与别名。 */
function ValueTreePicker({
  title,
  dimension,
  values,
  selected,
  single,
  blocked,
  onChange,
  onClose,
}: {
  title: string;
  dimension: Tag | undefined;
  values: Tag[];
  selected: string[];
  single: boolean;
  blocked?: (value: Tag) => string | undefined;
  onChange: (ids: string[]) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    for (const value of values)
      if (value.parentValueId && selected.includes(value.id))
        init[value.parentValueId] = true;
    return init;
  });
  const keyword = query.trim().toLowerCase();
  const enabled = values.filter((value) => value.enabled);
  const matches = (value: Tag) =>
    !keyword ||
    value.name.toLowerCase().includes(keyword) ||
    (value.aliases || []).some((alias) => alias.toLowerCase().includes(keyword));
  const rows: { tag: Tag; depth: number }[] = [];
  if (keyword) {
    for (const value of enabled.filter(matches)) rows.push({ tag: value, depth: 0 });
  } else {
    for (const top of enabled.filter((v) => !v.parentValueId)) {
      rows.push({ tag: top, depth: 0 });
      const kids = enabled.filter((v) => v.parentValueId === top.id);
      if (kids.length && expanded[top.id])
        for (const kid of kids) rows.push({ tag: kid, depth: 1 });
    }
  }
  const toggle = (tag: Tag) => {
    if (selected.includes(tag.id))
      onChange(selected.filter((id) => id !== tag.id));
    else onChange(single ? [tag.id] : [...selected, tag.id]);
  };
  return (
    <section className="rule-picker" aria-label={title}>
      <header className="rule-picker-head">
        <strong>
          {title}
          {dimension ? ` · ${dimension.name}` : ""}
        </strong>
        <span className="rule-picker-meta">已选 {selected.length}</span>
        <button type="button" className="text-link" onClick={onClose}>
          收起
        </button>
      </header>
      <div className="rule-picker-search">
        <SearchBox
          value={query}
          onChange={setQuery}
          placeholder="搜索名称或别名"
        />
      </div>
      <div className="rule-picker-list">
        {rows.map(({ tag, depth }) => {
          const kids = enabled.filter((v) => v.parentValueId === tag.id);
          const reason = blocked?.(tag);
          const checked = selected.includes(tag.id);
          return (
            <div
              key={tag.id}
              className={`picker-row ${depth ? "child" : ""} ${checked ? "on" : ""}`}
            >
              {kids.length && !keyword ? (
                <button
                  type="button"
                  className="value-fold"
                  aria-expanded={!!expanded[tag.id]}
                  aria-label={`${expanded[tag.id] ? "收起" : "展开"}${tag.name}的下级`}
                  onClick={() =>
                    setExpanded((prev) => ({
                      ...prev,
                      [tag.id]: !prev[tag.id],
                    }))
                  }
                >
                  <span className={`tri ${expanded[tag.id] ? "open" : ""}`} />
                </button>
              ) : (
                <span className="value-gutter" aria-hidden="true" />
              )}
              <button
                type="button"
                role={single ? "radio" : "checkbox"}
                aria-checked={checked}
                className={`picker-check ${single ? "round" : ""} ${checked ? "on" : ""}`}
                disabled={!!reason}
                title={reason}
                onClick={() => toggle(tag)}
              >
                {checked ? <span className="picker-check-mark" /> : null}
              </button>
              <button
                type="button"
                className="picker-row-main"
                disabled={!!reason}
                title={reason}
                onClick={() => toggle(tag)}
              >
                <span className="picker-row-name">{tag.name}</span>
                {tag.aliases?.length ? (
                  <span className="picker-row-alias">
                    别名：{tag.aliases.join("、")}
                  </span>
                ) : null}
              </button>
              {kids.length && !keyword ? (
                <span className="picker-row-count">{kids.length}</span>
              ) : null}
            </div>
          );
        })}
        {!rows.length ? (
          <p className="picker-empty">
            {values.length ? "没有匹配的取值" : "该维度下还没有取值"}
          </p>
        ) : null}
      </div>
      <footer className="rule-picker-foot">
        <button
          type="button"
          className="text-link"
          onClick={() => onChange([])}
          disabled={!selected.length}
        >
          清空
        </button>
        <button type="button" className="text-link" onClick={onClose}>
          完成
        </button>
      </footer>
    </section>
  );
}

function RuleTrial({
  rule,
  state,
}: {
  rule: Rule;
  state: ReturnType<typeof useCMS>["state"];
}) {
  const [assetId, setAssetId] = useState("");
  const target = state.tags.find((t) => t.id === rule.action.dimensionId);
  const triggerName =
    state.tags.find((t) => t.id === rule.trigger.dimensionId)?.name || "触发条件";
  const valueName = (id: string) =>
    state.tags.find((t) => t.id === id)?.name || id;
  /** 这份内容当前已有的值（不含规则产物），用来判断触发是否成立。 */
  const presentIds = (asset: (typeof state.assets)[number]) => {
    const version = current(asset);
    const ids = new Set(
      version.tags.filter((b) => b.origin !== "规则").map((b) => b.tagId),
    );
    for (const [dim, list] of Object.entries(version.fields || {}))
      if ((version.fieldsManual || []).includes(dim))
        for (const id of list) ids.add(id);
    return ids;
  };
  /** 只保留会被命中的内容：试算的对象必须是能算出结果的。 */
  const hits = state.assets
    .map((asset) => {
      const ids = presentIds(asset);
      const hit = rule.trigger.valueIds.filter((id) => ids.has(id));
      const matched =
        rule.enabled &&
        rule.trigger.valueIds.length > 0 &&
        (rule.trigger.match === "all"
          ? hit.length === rule.trigger.valueIds.length
          : hit.length > 0);
      return { asset, matched, hit };
    })
    .filter((row) => row.matched);
  const picked = hits.find((row) => row.asset.id === assetId);
  const result = (() => {
    if (!picked || !target) return undefined;
    const version = structuredClone(current(picked.asset));
    version.tags = version.tags.filter((b) => b.origin !== "规则");
    applyRules(version, state.tags, [
      ...state.rules.filter((item) => item.id !== rule.id),
      rule,
    ]);
    const values =
      target.kind === "enum"
        ? (version.fields?.[target.id] || []).map(valueName)
        : version.tags
            .filter(
              (b) =>
                b.origin === "规则" &&
                !b.page &&
                dimensionOf(b, state.tags) === target.id,
            )
            .map((b) => valueName(b.tagId));
    /** 人工值优先于规则，出现了就说明这条规则写不进去。 */
    const manual =
      target.kind === "enum"
        ? (version.fieldsManual || []).includes(target.id)
        : version.tags.some(
            (b) =>
              b.origin === "人工" &&
              !b.page &&
              dimensionOf(b, state.tags) === target.id,
          );
    return { values, manual };
  })();
  if (!rule.trigger.valueIds.length)
    return (
      <section className="trial trial-blank">
        <p>选择触发值后，这里会列出会被这条规则命中的内容</p>
        <p className="trial-blank-sub">保存前可先确认命中范围是否符合预期</p>
      </section>
    );
  return (
    <section className="trial">
      <div className="trial-head">
        <strong>试算</strong>
        <span className="trial-count">
          {hits.length} 份内容命中该规则
        </span>
      </div>
      {picked && result ? (
        <div className="trial-result">
          <div className="trial-line">
            <span className="trial-label">触发</span>
            <strong>{triggerName}</strong>
            <span className="trial-values">
              {picked.hit.map((id) => (
                <i key={id}>{valueName(id)}</i>
              ))}
            </span>
          </div>
          <div className="trial-line">
            <span className="trial-label">写入</span>
            <strong>{target?.name}</strong>
            <span className="trial-values">
              {result.values.length ? (
                result.values.map((name) => <i key={name}>{name}</i>)
              ) : (
                <em>无</em>
              )}
            </span>
            {result.manual ? (
              <span className="trial-warn">人工值优先，本规则未写入</span>
            ) : null}
          </div>
        </div>
      ) : null}
      <div className={`trial-list ${hits.length ? "" : "empty"}`}>
        {hits.map(({ asset }) => (
          <button
            key={asset.id}
            type="button"
            className={`trial-row ${asset.id === assetId ? "on" : ""}`}
            onClick={() => setAssetId(asset.id)}
          >
            <span className="trial-code">{asset.code}</span>
            <span className="trial-title">{current(asset).title}</span>
          </button>
        ))}
        {!hits.length ? (
          <p className="trial-empty">暂无内容命中该规则</p>
        ) : null}
      </div>
    </section>
  );
}

function RuleEditor({
  rule,
  onClose,
  onSave,
}: {
  rule: Rule;
  onClose: () => void;
  onSave: (rule: Rule) => void;
}) {
  const { state } = useCMS();
  const [draft, setDraft] = useState<Rule>(rule);
  /** 同一时间只展开一个选择面板：维度或取值。 */
  const [slot, setSlot] = useState<
    "triggerDim" | "triggerValues" | "actionDim" | "actionValues"
  >();
  const dimensions = state.tags.filter((tag) => !tag.parentId && tag.enabled);
  const usage: Record<string, number> = {};
  for (const item of state.rules)
    for (const id of [item.trigger.dimensionId, item.action.dimensionId])
      if (id) usage[id] = (usage[id] || 0) + 1;
  const valuesOf = (id: string) => state.tags.filter((tag) => tag.parentId === id);
  const triggerValues = valuesOf(draft.trigger.dimensionId);
  const actionDim = dimensions.find((t) => t.id === draft.action.dimensionId);
  const triggerDim = dimensions.find(
    (t) => t.id === draft.trigger.dimensionId,
  );
  /** 触发维度是否也被别的规则当作结果写：是则说明这条规则只在人工确认后才生效。 */
  const writtenByRule = state.rules.some(
    (item) =>
      item.id !== draft.id &&
      item.enabled &&
      item.action.dimensionId === draft.trigger.dimensionId,
  );
  // 规则结果只落材料级：页级分类维度不能作为结果维度（字段恒为材料级）。
  const actionDimensions = dimensions.filter(
    (dim) => dim.kind === "enum" || dim.scope !== "page",
  );
  const actionValues = valuesOf(draft.action.dimensionId);
  const ruleError = validateRuleDraft(state.tags, state.rules, draft);
  const invalid = !!ruleError;
  const label = (id: string) =>
    !id ? "" : state.tags.find((t) => t.id === id)?.name || "已删除";
  const names = (ids: string[]) =>
    ids.map((id) => label(id)).filter(Boolean).join("、");
  /** 规则不再由人起名：名称就是这条规则的句式摘要，供审计与追溯使用。 */
  const sentence = () =>
    `${label(draft.trigger.dimensionId)} =（${names(draft.trigger.valueIds)}）→ ${label(draft.action.dimensionId)} =（${names(draft.action.valueIds)}）`;
  const submit = () => {
    if (!invalid) onSave({ ...draft, name: sentence() });
  };
  /** 保存按钮的禁用原因：按未完成的步骤表述，与校验文案保持同一套术语。 */
  const saveHint = !draft.trigger.dimensionId
    ? "请选择触发维度"
    : !draft.trigger.valueIds.length
      ? "请至少选择 1 个触发值"
      : !draft.action.dimensionId
        ? "请选择结果维度"
        : !draft.action.valueIds.length
          ? "请至少选择 1 个结果值"
          : ruleError;
  const valueCount = (id: string) =>
    state.tags.filter((tag) => tag.parentId === id).length;
  return (
    <Dialog
      wide
      className="rule-dialog"
      title={
        state.rules.some((item) => item.id === rule.id) ? "编辑规则" : "新建规则"
      }
      onClose={onClose}
      footer={
        <>
          {saveHint ? <span className="rule-save-hint">{saveHint}</span> : null}
          <Button onClick={onClose}>取消</Button>
          <span className="save-wrap" title={invalid ? saveHint : undefined}>
            <Button variant="primary" disabled={invalid} onClick={submit}>
              保存规则
            </Button>
          </span>
        </>
      }
    >
      <form
        className="rule-form"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <div className="rule-editor">
          <div className="rule-main">
            <div className="rule-formula">
              <div className="sentence-row">
                <span className="sentence-word">当</span>
                <button
                  type="button"
                  className={`sentence-pick ${draft.trigger.dimensionId ? "" : "empty"}`}
                  aria-expanded={slot === "triggerDim"}
                  onClick={() =>
                    setSlot(slot === "triggerDim" ? undefined : "triggerDim")
                  }
                >
                  {triggerDim?.name || "选择标签组或字典"}
                  <span className="sentence-caret">▾</span>
                </button>
                <Segmented
                  value={draft.trigger.match}
                  options={[
                    { value: "any", label: "任一" },
                    { value: "all", label: "全部" },
                  ]}
                  onChange={(match) =>
                    setDraft({ ...draft, trigger: { ...draft.trigger, match } })
                  }
                />
                <span className="sentence-word">是</span>
                {draft.trigger.valueIds.length ? (
                  <span className="sentence-values">
                    {draft.trigger.valueIds.slice(0, 3).map((id) => (
                      <button
                        type="button"
                        key={id}
                        className="sentence-value"
                        title="移除"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            trigger: {
                              ...draft.trigger,
                              valueIds: draft.trigger.valueIds.filter(
                                (item) => item !== id,
                              ),
                            },
                          })
                        }
                      >
                        {label(id)}
                        <X size={11} />
                      </button>
                    ))}
                    {draft.trigger.valueIds.length > 3 ? (
                      <span className="sentence-more">
                        +{draft.trigger.valueIds.length - 3}
                      </span>
                    ) : null}
                  </span>
                ) : (
                  <span className="sentence-empty">未选择</span>
                )}
                <button
                  type="button"
                  className="sentence-add"
                  disabled={!draft.trigger.dimensionId}
                  onClick={() => setSlot("triggerValues")}
                >
                  {draft.trigger.valueIds.length ? "改选" : "选择值"}
                </button>
              </div>

              <div className="sentence-row">
                <span className="sentence-word">则</span>
                <button
                  type="button"
                  className={`sentence-pick ${draft.action.dimensionId ? "" : "empty"}`}
                  aria-expanded={slot === "actionDim"}
                  onClick={() =>
                    setSlot(slot === "actionDim" ? undefined : "actionDim")
                  }
                >
                  {actionDim?.name || "选择标签组或字典"}
                  <span className="sentence-caret">▾</span>
                </button>
                <span className="sentence-word">设为</span>
                {draft.action.valueIds.length ? (
                  <span className="sentence-values">
                    {draft.action.valueIds.slice(0, 3).map((id) => (
                      <button
                        type="button"
                        key={id}
                        className="sentence-value"
                        title="移除"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            action: {
                              ...draft.action,
                              valueIds: draft.action.valueIds.filter(
                                (item) => item !== id,
                              ),
                            },
                          })
                        }
                      >
                        {label(id)}
                        <X size={11} />
                      </button>
                    ))}
                    {draft.action.valueIds.length > 3 ? (
                      <span className="sentence-more">
                        +{draft.action.valueIds.length - 3}
                      </span>
                    ) : null}
                  </span>
                ) : (
                  <span className="sentence-empty">未选择</span>
                )}
                <button
                  type="button"
                  className="sentence-add"
                  disabled={!draft.action.dimensionId}
                  onClick={() => setSlot("actionValues")}
                >
                  {draft.action.valueIds.length ? "改选" : "选择值"}
                </button>
                <span className="sentence-badges">
                  <i>材料级</i>
                  {actionDim?.cardinality === "single" ? <i>单选</i> : null}
                </span>
              </div>
            </div>

            {writtenByRule ? (
              <p className="rule-note">
                <strong>规则不级联</strong>
                「{label(draft.trigger.dimensionId)}
                」同时是其他规则的结果维度：
                {triggerDim?.kind === "enum"
                  ? "其他规则派生的值不触发本规则，人工填写的值可正常触发，未填写时的默认值不触发。"
                  : "其他规则派生的值不触发本规则，AI 识别值与人工打标值可正常触发。"}
              </p>
            ) : null}

            <RuleTrial rule={draft} state={state} />
          </div>

          <aside className="rule-side" aria-label="配置面板">
            {slot === "triggerDim" || slot === "actionDim" ? (
              <DimensionPicker
                title={slot === "triggerDim" ? "选择触发维度" : "选择结果维度"}
                dimensions={slot === "triggerDim" ? dimensions : actionDimensions}
                currentId={
                  slot === "triggerDim"
                    ? draft.trigger.dimensionId
                    : draft.action.dimensionId
                }
                countOf={valueCount}
                usage={usage}
                blocked={(dim) =>
                  slot === "actionDim" && dim.id === draft.trigger.dimensionId
                    ? "已是触发维度"
                    : undefined
                }
                onPick={(dimensionId) => {
                  setSlot(undefined);
                  if (slot === "triggerDim") {
                    setDraft({
                      ...draft,
                      trigger: { ...draft.trigger, dimensionId, valueIds: [] },
                      ...(dimensionId === draft.action.dimensionId
                        ? { action: { dimensionId: "", valueIds: [] } }
                        : {}),
                    });
                    return;
                  }
                  setDraft({
                    ...draft,
                    action: { dimensionId, valueIds: [] },
                    priority:
                      Math.max(
                        0,
                        ...state.rules
                          .filter(
                            (item) =>
                              item.action.dimensionId === dimensionId &&
                              item.id !== draft.id,
                          )
                          .map((item) => item.priority),
                      ) + 10,
                  });
                }}
                onClose={() => setSlot(undefined)}
              />
            ) : null}

            {slot === "triggerValues" ? (
              <ValueTreePicker
                title="选择触发值"
                dimension={triggerDim}
                values={triggerValues}
                selected={draft.trigger.valueIds}
                single={false}
                blocked={(value) =>
                  value.derivedOnly
                    ? "仅由规则生成，不能作为触发条件"
                    : undefined
                }
                onChange={(ids) =>
                  setDraft({
                    ...draft,
                    trigger: { ...draft.trigger, valueIds: ids },
                  })
                }
                onClose={() => setSlot(undefined)}
              />
            ) : null}

            {slot === "actionValues" ? (
              <ValueTreePicker
                title="选择结果值"
                dimension={actionDim}
                values={actionValues}
                selected={draft.action.valueIds}
                single={actionDim?.cardinality === "single"}
                onChange={(ids) =>
                  setDraft({
                    ...draft,
                    action: { ...draft.action, valueIds: ids },
                  })
                }
                onClose={() => setSlot(undefined)}
              />
            ) : null}

            {!slot ? (
              <div className="rule-side-hint">
                <p>
                  {draft.trigger.dimensionId
                    ? "点句子里的位置可以继续调整"
                    : "点击句子里的位置开始设置"}
                </p>
                <div className="rule-side-quick">
                  <span>常用</span>
                  {[...dimensions]
                    .sort((a, b) => (usage[b.id] || 0) - (usage[a.id] || 0))
                    .slice(0, 4)
                    .map((dim) => (
                      <button
                        type="button"
                        key={dim.id}
                        onClick={() => {
                          setDraft({
                            ...draft,
                            trigger: {
                              ...draft.trigger,
                              dimensionId: dim.id,
                              valueIds: [],
                            },
                          });
                          setSlot("triggerValues");
                        }}
                      >
                        {dim.name}
                      </button>
                    ))}
                </div>
              </div>
            ) : null}
          </aside>
        </div>
      </form>
    </Dialog>
  );
}

export default function Tags() {
  const { state, user, can, update, toast } = useCMS();
  const { checkTag, similarityDialog } = useTagCheck();
  const [tab, setTab] = useState("taxonomy");
  const [search, setSearch] = useState("");
  const [dimensionId, setDimensionId] = useState("");
  const [editor, setEditor] = useState<Editor>();
  const [error, setError] = useState("");
  const [matching, setMatching] = useState(false);
  const [transfer, setTransfer] = useState<TagImportPreview>();
  const [busy, setBusy] = useState(false);
  const [ruleDraft, setRuleDraft] = useState<Rule>();
  /** 层级为两级：默认只看一级，按需展开，避免一屏 70 多行。 */
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  /** 待停用的标签值：先看影响面，再决定。 */
  const [retiring, setRetiring] = useState<Tag>();
  const fileInput = useRef<HTMLInputElement>(null);
  const activeBatch = state.uploadBatches?.find(
    (b) =>
      b.kind === "tags" && b.items.some((i) => !i.archived && !i.cancelled),
  );
  const previous = state.tags.find((t) => t.id === editor?.id);

  const rank = (name: string) => {
    const index = referenceDimensionOrder.indexOf(name);
    return index < 0 ? 99 : index;
  };
  const dimensions = state.tags
    .filter((t) => !t.parentId)
    .sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));
  const taxonomyDimensions = dimensions.filter((t) => t.kind !== "enum");
  const attributeDimensions = dimensions.filter((t) => t.kind === "enum");
  const valuesOf = (id: string) => state.tags.filter((t) => t.parentId === id);
  const rulesOf = (id: string) =>
    state.rules.filter(
      (r) => r.trigger.dimensionId === id || r.action.dimensionId === id,
    );
  const pendingOf = (id: string) =>
    state.suggestions.filter((s) => s.parentId === id && s.status !== "已忽略")
      .length;
  /** 当前页签的分组（标签组 / 字典），选中项为空时落到第一个。 */
  const paneList =
    tab === "attributes" ? attributeDimensions : taxonomyDimensions;
  const selected =
    paneList.find((t) => t.id === dimensionId) || paneList[0];
  const values = selected ? valuesOf(selected.id) : [];
  const query = search.trim().toLowerCase();
  const shownValues = values.filter(
    (t) =>
      !query ||
      t.name.toLowerCase().includes(query) ||
      (t.aliases || []).some((a) => a.toLowerCase().includes(query)),
  );
  /** 列表页搜索同时命中分类名与其下的标签值名。 */
  const listMatches = (dimension: Tag) =>
    !query ||
    dimension.name.toLowerCase().includes(query) ||
    valuesOf(dimension.id).some(
      (t) =>
        t.name.toLowerCase().includes(query) ||
        (t.aliases || []).some((a) => a.toLowerCase().includes(query)),
    );
  const rulesUsing = selected ? rulesOf(selected.id) : [];
  /** 规则按"写到哪个分类/属性"分组：同一目标内部才有先后顺序。 */
  const ruleGroups = [
    ...new Set(state.rules.map((r) => r.action.dimensionId)),
  ].map((id) => ({
    id,
    name: dimensionName(state.tags, id),
    rules: state.rules
      .filter((r) => r.action.dimensionId === id)
      .sort((a, b) => a.priority - b.priority),
  }));
  // 取值列表按层级铺平：搜索时直接平铺命中项，不搜索时按上级分组、折叠子类。
  const treeMode = !!selected && !query && hasHierarchy(state.tags, selected.id);
  const rows: { tag: Tag; depth: number; count: number }[] = [];
  if (treeMode && selected) {
    const seen = new Set<string>();
    for (const root of topValuesOf(state.tags, selected.id)) {
      const kids = childrenOf(state.tags, root.id);
      rows.push({ tag: root, depth: 0, count: kids.length });
      seen.add(root.id);
      if (kids.length && expanded[root.id])
        for (const kid of kids) {
          rows.push({ tag: kid, depth: 1, count: 0 });
          seen.add(kid.id);
        }
    }
    // 上级已不存在的孤立子值仍然要能看见，否则数据会"消失"。
    for (const value of values)
      if (
        !seen.has(value.id) &&
        (!value.parentValueId ||
          !values.some((item) => item.id === value.parentValueId))
      )
        rows.push({ tag: value, depth: 0, count: 0 });
  } else {
    for (const value of shownValues)
      rows.push({ tag: value, depth: 0, count: 0 });
  }

  useEffect(() => {
    setEditor(undefined);
    setTransfer(undefined);
    setMatching(false);
    setRuleDraft(undefined);
  }, [user?.id]);

  async function exportTags(template = false) {
    if (template ? !can("taxonomy") : !can("export")) return;
    setBusy(true);
    try {
      download(
        await writeTagWorkbook(state.tags, state.rules, template),
        template ? "标签导入模板.xlsx" : "标签库.xlsx",
      );
    } catch {
      toast("Excel 文件生成失败");
    } finally {
      setBusy(false);
    }
  }
  async function importTags(file?: File) {
    if (!file || !can("taxonomy")) return;
    setBusy(true);
    try {
      if (!file.name.endsWith(".xlsx")) throw new Error("请选择 .xlsx 文件");
      setTransfer(
        previewTagImport(
          state,
          await readTagWorkbook(await file.arrayBuffer()),
        ),
      );
    } catch (e) {
      toast(e instanceof Error ? e.message : "Excel 文件读取失败");
    } finally {
      setBusy(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  function openDimension(tag?: Tag, kind?: "taxonomy" | "enum") {
    if (!can("taxonomy")) return;
    setError("");
    setEditor({
      kind: "dimension",
      id: tag?.id,
      draft: tag
        ? { ...tag }
        : {
            id: "",
            name: "",
            parentId: null,
            enabled: true,
            external: false,
            kind: kind || "taxonomy",
            cardinality: kind === "enum" ? "single" : "multi",
            scope: kind === "enum" ? "material" : "material",
            ai: kind === "enum" ? "none" : "closed",
            merge: kind === "enum" ? "priority" : "union",
          },
    });
  }
  function openValue(tag?: Tag, parentValueId?: string) {
    if (!selected || !can("taxonomy")) return;
    setError("");
    setEditor({
      kind: "value",
      id: tag?.id,
      draft: tag
        ? { ...tag }
        : {
            id: "",
            name: "",
            parentId: selected.id,
            parentValueId,
            enabled: true,
            external: false,
            order: values.length + 1,
          },
    });
  }

  function persist(editor: Editor, receipt?: string) {
    const tag: Tag = {
      ...editor.draft,
      id: editor.id || uid("tag"),
      name: editor.draft.name.trim(),
      aliases:
        editor.kind === "value" && editor.draft.aliases?.length
          ? parseAliases(editor.draft.aliases.join("\n"))
          : undefined,
    };
    if (!tag.name) return setError("请输入名称");
    if (editor.kind === "value" && !tag.parentId)
      return setError("请选择所属维度。");
    if (editor.kind === "dimension" && editor.draft.kind === "enum")
      editor = {
        ...editor,
        draft: { ...editor.draft, ai: "none", scope: "material" },
      };
    if (editor.kind === "value") {
      const message =
        parentValueError(state.tags, tag, tag.parentValueId) ||
        validateTag(state.tags, tag);
      if (message) return setError(message);
    }
    try {
      const ok = update(
        (s) => {
          const old = s.tags.find((item) => item.id === tag.id);
          if (editor.id && !old) throw new Error("记录已不存在，请重新选择。");
          if (old && (old.parentId === null) !== (tag.parentId === null))
            throw new Error("不能改变维度与取值的层级。");
          if (
            tag.parentId &&
            (!old || old.name !== tag.name || old.parentId !== tag.parentId)
          )
            requireTagCheck(s.tags, tag, receipt);
          if (old && (old.name !== tag.name || old.parentId !== tag.parentId))
            captureBindingNames(s);
          if (old) Object.assign(old, tag);
          else s.tags.push(tag);
        },
        {
          action: editor.id
            ? editor.kind === "dimension"
              ? "编辑维度"
              : "编辑取值"
            : editor.kind === "dimension"
              ? "新增维度"
              : "新增取值",
          object:
            editor.kind === "dimension"
              ? tag.name
              : `${dimensionName(state.tags, tag.parentId || "")} / ${tag.name}`,
          category: "标签",
          module: "标签管理",
        },
        "taxonomy",
      );
      if (ok) {
        setEditor(undefined);
        setDimensionId(tag.parentId || tag.id);
        toast(editor.kind === "dimension" ? "设置已保存" : "已保存");
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "保存失败。");
    }
  }
  function saveTag() {
    if (!editor || !can("taxonomy")) return;
    // 字段固定不参与 AI、只作用于材料级，界面上不暴露这两个开关。
    const current: Editor =
      editor.kind === "dimension" && editor.draft.kind === "enum"
        ? {
            ...editor,
            draft: { ...editor.draft, ai: "none", scope: "material" },
          }
        : editor;
    if (current.kind === "value") {
      const draft = current.draft;
      if (
        previous &&
        previous.name === draft.name.trim() &&
        previous.parentId === draft.parentId
      ) {
        persist(current);
        return;
      }
      try {
        checkTag(
          { ...draft, name: draft.name.trim() },
          (choice) => persist(current, choice.receipt),
        );
      } catch (e) {
        setError(e instanceof Error ? e.message : "检查失败");
      }
      return;
    }
    persist(current);
  }

  function saveRule(rule: Rule) {
    if (!can("taxonomy")) return;
    const next = { ...rule, id: rule.id || uid("rule") };
    const message = validateRuleDraft(state.tags, state.rules, next);
    if (message) {
      toast(message);
      return;
    }
    let changed = 0;
    const ok = update(
      (s) => {
        const old = s.rules.find((r) => r.id === next.id);
        if (old) Object.assign(old, next);
        else s.rules.push(next);
        changed = recalcRules(s);
      },
      {
        action: state.rules.some((r) => r.id === next.id)
          ? "编辑规则"
          : "新增规则",
        object: next.name,
        category: "标签",
        module: "标签管理",
        detail: `${dimensionName(state.tags, next.trigger.dimensionId)} → ${dimensionName(state.tags, next.action.dimensionId)}`,
      },
      "taxonomy",
    );
    if (ok) {
      setRuleDraft(undefined);
      toast(changed ? `规则已保存，重算 ${changed} 份内容` : "规则已保存");
    }
  }
  function toggleRule(rule: Rule) {
    let changed = 0;
    const ok = update(
      (s) => {
        const target = s.rules.find((r) => r.id === rule.id);
        if (target) target.enabled = !target.enabled;
        changed = recalcRules(s);
      },
      {
        action: rule.enabled ? "停用规则" : "启用规则",
        object: rule.name,
        category: "标签",
        module: "标签管理",
      },
      "taxonomy",
    );
    if (ok && changed) toast(`已重算 ${changed} 份内容`);
  }
  function removeRule(rule: Rule) {
    if (
      !window.confirm(
        `删除规则「${rule.name}」？将立即重算正式内容当前版本，自动撤销该规则产物（人工值保留）。`,
      )
    )
      return;
    let changed = 0;
    const ok = update(
      (s) => {
        s.rules = s.rules.filter((r) => r.id !== rule.id);
        changed = recalcRules(s);
      },
      {
        action: "删除规则",
        object: rule.name,
        category: "标签",
        module: "标签管理",
      },
      "taxonomy",
    );
    if (ok && changed) toast(`已重算 ${changed} 份内容`);
  }
  function toggleValue(tag: Tag) {
    let changed = 0;
    const ok = update(
      (s) => {
        const target = s.tags.find((t) => t.id === tag.id);
        if (target) target.enabled = !target.enabled;
        changed = recalcRules(s);
      },
      {
        action: tag.enabled ? "停用取值" : "启用取值",
        object: tag.name,
        category: "标签",
        module: "标签管理",
      },
      "taxonomy",
    );
    if (ok)
      toast(
        `${tag.enabled ? "已停用" : "已启用"}${changed ? `，重算 ${changed} 份内容` : ""}`,
      );
  }

  /** 设为默认值：同一字典只有一个，点已选中的那一个即取消。 */
  function setDefault(dim: Tag, valueId?: string) {
    if (!can("taxonomy")) return;
    const target = valueId
      ? state.tags.find((t) => t.id === valueId)
      : undefined;
    if (valueId && !target) return;
    const ok = update(
      (s) => {
        const root = s.tags.find((t) => t.id === dim.id);
        if (root) root.fallbackId = target?.id;
      },
      {
        action: target ? "设置默认值" : "取消默认值",
        object: target ? `${dim.name} · ${target.name}` : dim.name,
        category: "标签",
        module: "标签管理",
      },
      "taxonomy",
    );
    if (ok) toast(target ? `默认值已设为「${target.name}」` : "已取消默认值");
  }

  /** 顺序即优先级：与同目标的上/下一条交换优先级，再重算。 */
  function moveRule(rule: Rule, direction: -1 | 1) {
    if (!can("taxonomy")) return;
    const group = state.rules
      .filter((r) => r.action.dimensionId === rule.action.dimensionId)
      .sort((a, b) => a.priority - b.priority);
    const index = group.findIndex((r) => r.id === rule.id);
    const other = group[index + direction];
    if (!other) return;
    const ok = update(
      (s) => {
        const a = s.rules.find((r) => r.id === rule.id);
        const b = s.rules.find((r) => r.id === other.id);
        if (!a || !b) return;
        const swap = a.priority;
        a.priority = b.priority;
        b.priority = swap;
        recalcRules(s);
      },
      {
        action: "调整规则顺序",
        object: rule.name,
        category: "标签",
        module: "标签管理",
      },
      "taxonomy",
    );
    if (ok) toast(direction < 0 ? "已提高优先级" : "已降低优先级");
  }

  return (
    <div>
      <PageHeader
        title="标签管理"
        action={
          <>
            <Button
              disabled={!can("taxonomy") || !can("tags")}
              onClick={() => {
                if (activeBatch) go(`upload/${activeBatch.id}`);
                else setMatching(true);
              }}
            >
              批量打标
            </Button>
            <Button
              disabled={!can("taxonomy") || busy}
              onClick={() => fileInput.current?.click()}
            >
              导入
            </Button>
            <Button
              disabled={!can("export") || busy}
              onClick={() => void exportTags()}
            >
              导出
            </Button>
            <Button
              disabled={!can("taxonomy") || busy}
              onClick={() => void exportTags(true)}
            >
              模板
            </Button>
          </>
        }
      />
      <input
        ref={fileInput}
        type="file"
        accept=".xlsx"
        hidden
        aria-label="导入标签文件"
        onChange={(e) => void importTags(e.target.files?.[0])}
      />
      {activeBatch ? (
        <section className="panel match-result">
          <div className="section-heading">
            <div>
              <strong>有一批标签同步正在处理</strong>
              <p className="muted">完成后查看结果，确认后更新。</p>
            </div>
            <Button
              variant="primary"
              onClick={() => go(`upload/${activeBatch.id}`)}
            >
              继续查看结果
            </Button>
          </div>
        </section>
      ) : null}
      <Tabs
        items={[
          { key: "taxonomy", label: "标签", count: taxonomyDimensions.length },
          { key: "attributes", label: "字典", count: attributeDimensions.length },
          { key: "rules", label: "规则", count: state.rules.length },
          {
            key: "suggested",
            label: "推荐标签",
            count: state.suggestions.filter((s) => s.status !== "已忽略")
              .length,
          },
        ]}
        value={tab}
        onChange={(key) => {
          setTab(key);
          setDimensionId("");
          setSearch("");
        }}
      />
      {tab === "suggested" ? (
        <RecommendedTags key={user?.id} />
      ) : tab === "rules" ? (
        <>
          <section className="panel">
            <div className="list-toolbar">
              <h2>规则</h2>
              <Button
                variant="primary"
                icon={<Plus size={16} />}
                disabled={!can("taxonomy")}
                onClick={() =>
                  setRuleDraft({
                    id: "",
                    name: "",
                    enabled: true,
                    priority:
                      Math.max(
                        0,
                        ...state.rules
                          .filter(
                            (r) => r.action.dimensionId === VISIBILITY_FIELD,
                          )
                          .map((r) => r.priority),
                      ) + 10,
                    trigger: {
                      dimensionId: dimensions[0]?.id || "",
                      valueIds: [],
                      match: "any",
                    },
                    action: {
                      dimensionId: VISIBILITY_FIELD,
                      valueIds: [],
                    },
                  })
                }
              >
                新建规则
              </Button>
            </div>
            {state.rules.length ? (
              <div className="rule-groups">
                {ruleGroups.map((group) => (
                  <section className="rule-group" key={group.id}>
                    <div className="rule-group-head">
                      <span>→ {group.name}</span>
                    </div>
                    {group.rules.map((rule, index) => {
                      const partial = rule.action.valueIds.some(
                        (id) => !state.tags.find((t) => t.id === id)?.enabled,
                      );
                      const chips = (ids: string[]) =>
                        ids.slice(0, 3).map((id) => (
                          <span className="flow-chip" key={id}>
                            {state.tags.find((t) => t.id === id)?.name ||
                              "已删除"}
                          </span>
                        ));
                      return (
                        <article
                          className={`rule-sentence ${rule.enabled ? "" : "off"}`}
                          key={rule.id}
                        >
                          <div className="rule-sentence-body">
                            <p className="rule-sentence-text">
                              <span className="rule-word">当</span>
                              <span className="rule-slot">
                                {dimensionName(
                                  state.tags,
                                  rule.trigger.dimensionId,
                                )}
                              </span>
                              <span className="rule-word">
                                {rule.trigger.match === "all"
                                  ? "同时是"
                                  : "是"}
                              </span>
                              <span className="rule-chips">
                                {chips(rule.trigger.valueIds)}
                                {rule.trigger.valueIds.length > 3 ? (
                                  <span className="flow-more">
                                    +{rule.trigger.valueIds.length - 3}
                                  </span>
                                ) : null}
                              </span>
                              <span className="rule-word">时，把</span>
                              <span className="rule-slot">
                                {dimensionName(
                                  state.tags,
                                  rule.action.dimensionId,
                                )}
                              </span>
                              <span className="rule-word">设为</span>
                              <span className="rule-chips">
                                {chips(rule.action.valueIds)}
                                {rule.action.valueIds.length > 3 ? (
                                  <span className="flow-more">
                                    +{rule.action.valueIds.length - 3}
                                  </span>
                                ) : null}
                              </span>
                              {!rule.enabled ? (
                                <span className="rule-tag off">已停用</span>
                              ) : null}
                              {partial ? (
                                <span className="rule-tag off">结果不可用</span>
                              ) : null}
                              {state.tags.find(
                                (t) => t.id === rule.action.dimensionId,
                              )?.cardinality === "single" &&
                              rule.action.valueIds.length > 1 ? (
                                <span className="rule-tag off">
                                  单值目标 · 只用第 1 个
                                </span>
                              ) : null}
                            </p>
                          </div>
                          <div className="rule-sentence-side">
                            <button
                              type="button"
                              className="icon-btn"
                              aria-label={`上移规则 ${rule.name}`}
                              title="上移"
                              disabled={!can("taxonomy") || index === 0}
                              onClick={() => moveRule(rule, -1)}
                            >
                              <ArrowUp size={15} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn"
                              aria-label={`下移规则 ${rule.name}`}
                              title="下移"
                              disabled={
                                !can("taxonomy") ||
                                index === group.rules.length - 1
                              }
                              onClick={() => moveRule(rule, 1)}
                            >
                              <ArrowDown size={15} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn"
                              aria-label={`${rule.enabled ? "停用" : "启用"}规则 ${rule.name}`}
                              title={rule.enabled ? "停用" : "启用"}
                              disabled={!can("taxonomy")}
                              onClick={() => toggleRule(rule)}
                            >
                              {rule.enabled ? (
                                <PowerOff size={15} />
                              ) : (
                                <Power size={15} />
                              )}
                            </button>
                            <button
                              type="button"
                              className="icon-btn"
                              aria-label={`编辑规则 ${rule.name}`}
                              title="编辑"
                              disabled={!can("taxonomy")}
                              onClick={() =>
                                setRuleDraft(structuredClone(rule))
                              }
                            >
                              <Pencil size={15} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn danger"
                              aria-label={`删除规则 ${rule.name}`}
                              title="删除"
                              disabled={!can("taxonomy")}
                              onClick={() => removeRule(rule)}
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </section>
                ))}
              </div>
            ) : (
              <Empty
                title="还没有派生规则"
                description="规则用来「满足条件就自动填」。例：当内容类型是「指南共识」时，把用户可见范围设为「全部三类用户」。"
              />
            )}
          </section>
        </>
      ) : (
        <div className="tag-split">
          <aside
            className="group-pane"
            aria-label={tab === "attributes" ? "字典" : "标签组"}
          >
            {paneList.filter(listMatches).map((dim) => (
              <button
                key={dim.id}
                type="button"
                className={`group-item ${selected?.id === dim.id ? "on" : ""}`}
                aria-current={selected?.id === dim.id ? "true" : undefined}
                title={dimensionHint(dim)}
                onClick={() => setDimensionId(dim.id)}
              >
                <span>{dim.name}</span>
                <i>{valuesOf(dim.id).length}</i>
              </button>
            ))}
            {!paneList.filter(listMatches).length ? (
              <p className="group-empty">没有匹配项</p>
            ) : null}
            <button
              type="button"
              className="group-add"
              disabled={!can("taxonomy")}
              onClick={() =>
                openDimension(
                  undefined,
                  tab === "attributes" ? "enum" : "taxonomy",
                )
              }
            >
              ＋ 新建{tab === "attributes" ? "字典" : "分类"}
            </button>
          </aside>
          <section className="value-pane">
            {selected ? (
              <>
                <div className="pane-head">
                  <div className="pane-title">
                    <h2>{selected.name}</h2>
                    <p>
                      {detailMeta(selected, state.tags)}
                      {rulesUsing.length
                        ? ` · 被 ${rulesUsing.length} 条规则引用`
                        : ""}
                    </p>
                  </div>
                  <div className="pane-actions">
                    <Button
                      icon={<SlidersHorizontal size={15} />}
                      disabled={!can("taxonomy")}
                      onClick={() => openDimension(selected)}
                    >
                      设置
                    </Button>
                    <Button
                      variant="primary"
                      icon={<Plus size={16} />}
                      disabled={!can("taxonomy")}
                      onClick={() => openValue()}
                    >
                      {selected.kind === "enum" ? "新增字典项" : "新增标签"}
                    </Button>
                  </div>
                </div>
                <div className="pane-toolbar">
                  <span className="pane-count">
                    {values.length} 个
                    {selected.kind === "enum" ? "字典项" : "标签"}
                  </span>
                  <SearchBox
                    value={search}
                    onChange={setSearch}
                    placeholder="搜索名称或别名"
                  />
                </div>
                <table className="data-table dense value-table">
                  <colgroup>
                    <col />
                    <col
                      style={{ width: selected.kind === "enum" ? 72 : 170 }}
                    />
                    <col style={{ width: 72 }} />
                    <col style={{ width: 84 }} />
                  </colgroup>
                  <thead>
                    <tr>
                      <th>名称</th>
                      <th>{selected.kind === "enum" ? "默认" : "别名"}</th>
                      <th>状态</th>
                      <th className="ops-col">
                        <span className="sr-only">操作</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(({ tag, depth, count }) => (
                      <tr key={tag.id} className={depth ? "child" : ""}>
                        <td>
                          <div className="value-cell">
                            {!count && treeMode ? (
                              <span
                                className="value-gutter"
                                aria-hidden="true"
                              />
                            ) : null}
                            {count ? (
                              <button
                                type="button"
                                className="value-fold"
                                aria-expanded={!!expanded[tag.id]}
                                aria-label={`${expanded[tag.id] ? "收起" : "展开"}${tag.name}`}
                                onClick={() =>
                                  setExpanded((prev) => ({
                                    ...prev,
                                    [tag.id]: !prev[tag.id],
                                  }))
                                }
                              >
                                <span
                                  className={`tri ${expanded[tag.id] ? "open" : ""}`}
                                />
                              </button>
                            ) : null}
                            <span className="value-name">{tag.name}</span>
                            {count ? (
                              <i className="flag-count">{count}</i>
                            ) : null}
                            {tag.derivedOnly ? (
                              <i className="flag-auto">自动</i>
                            ) : null}
                          </div>
                        </td>
                        <td className="def-cell">
                          {selected.kind === "enum" ? (
                            selected.fallbackId === tag.id ? (
                              <button
                                type="button"
                                className="def-on"
                                aria-label={`取消默认值 ${tag.name}`}
                                title="取消默认值"
                                disabled={!can("taxonomy")}
                                onClick={() => setDefault(selected)}
                              >
                                默认
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="def-set"
                                aria-label={`把 ${tag.name} 设为默认值`}
                                disabled={!can("taxonomy")}
                                onClick={() => setDefault(selected, tag.id)}
                              >
                                设为默认
                              </button>
                            )
                          ) : (
                            tag.aliases?.join("、") || "—"
                          )}
                        </td>
                        <td className="muted">
                          {tag.enabled ? "启用" : "已停用"}
                        </td>
                        <td className="ops-col">
                          <div className="row-ops">
                            {selected.kind !== "enum" && depth === 0 ? (
                              <button
                                type="button"
                                className="icon-btn"
                                aria-label={`在 ${tag.name} 下新增标签`}
                                title="新增子标签"
                                disabled={!can("taxonomy")}
                                onClick={() => {
                                  setExpanded((prev) => ({
                                    ...prev,
                                    [tag.id]: true,
                                  }));
                                  openValue(undefined, tag.id);
                                }}
                              >
                                <Plus size={15} />
                              </button>
                            ) : null}
                            <button
                              type="button"
                              className="icon-btn"
                              aria-label={`${tag.enabled ? "停用" : "启用"} ${tag.name}`}
                              title={tag.enabled ? "停用" : "启用"}
                              disabled={!can("taxonomy")}
                              onClick={() =>
                                tag.enabled
                                  ? setRetiring(tag)
                                  : toggleValue(tag)
                              }
                            >
                              {tag.enabled ? (
                                <PowerOff size={15} />
                              ) : (
                                <Power size={15} />
                              )}
                            </button>
                            <button
                              type="button"
                              className="icon-btn"
                              aria-label={`编辑 ${tag.name}`}
                              title="编辑"
                              disabled={!can("taxonomy")}
                              onClick={() => openValue(tag)}
                            >
                              <Pencil size={15} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!rows.length ? (
                  <p className="table-empty">还没有值</p>
                ) : null}
              </>
            ) : (
              <p className="table-empty">
                还没有{tab === "attributes" ? "字典" : "标签组"}
              </p>
            )}
          </section>
        </div>
      )}
      {matching ? <SyncTagsDialog onClose={() => setMatching(false)} /> : null}
      {retiring ? (
        <Dialog
          title={`停用「${retiring.name}」`}
          onClose={() => setRetiring(undefined)}
          footer={
            <>
              <Button onClick={() => setRetiring(undefined)}>取消</Button>
              <Button
                variant="danger"
                onClick={() => {
                  const target = retiring;
                  setRetiring(undefined);
                  toggleValue(target);
                }}
              >
                仍要停用
              </Button>
            </>
          }
        >
          <ul className="retire-list">
            <li>
              <strong>
                {
                  state.rules.filter(
                    (r) =>
                      r.enabled &&
                      (r.trigger.valueIds.includes(retiring.id) ||
                        r.action.valueIds.includes(retiring.id)),
                  ).length
                }
              </strong>{" "}
              条启用规则在用这个值，停用后不再由它触发或产出
            </li>
            <li>
              <strong>
                {
                  state.assets.filter((asset) =>
                    asset.versions.some(
                      (version) =>
                        version.tags.some(
                          (binding) => binding.tagId === retiring.id,
                        ) ||
                        Object.values(version.fields || {}).some((list) =>
                          list.includes(retiring.id),
                        ),
                    ),
                  ).length
                }
              </strong>{" "}
              份内容已有这个标注，标注会保留并标记「已停用」，不会被删除
            </li>
            <li>
              AI 与人工都不会再选中它；重新启用后可以恢复
            </li>
            {state.tags.find((t) => !t.parentId && t.fallbackId === retiring.id)
              ? (() => {
                  const owner = state.tags.find(
                    (t) => !t.parentId && t.fallbackId === retiring.id,
                  )!;
                  return (
                    <li className="warn-text">
                      它正作为「{owner.name}」的默认值，停用后该属性会留空
                    </li>
                  );
                })()
              : null}
          </ul>
        </Dialog>
      ) : null}
      {transfer ? (
        <Dialog
          wide
          title="标签与规则导入预览"
          onClose={() => setTransfer(undefined)}
          footer={
            <>
              <Button onClick={() => setTransfer(undefined)}>取消</Button>
              <Button
                variant="primary"
                disabled={
                  !can("taxonomy") ||
                  transfer.rows.some(
                    (r) =>
                      r.error || (!!r.similar?.length && r.decision !== "keep"),
                  ) ||
                  !(transfer.added + transfer.updated)
                }
                onClick={() => {
                  try {
                    if (
                      update(
                        (s) => applyTagImport(s, transfer),
                        {
                          action: "导入标签",
                          object: `新增 ${transfer.added} 个，更新 ${transfer.updated} 个标签`,
                          category: "标签",
                          module: "标签管理",
                        },
                        "taxonomy",
                      )
                    ) {
                      setTransfer(undefined);
                      toast("标签已导入");
                    }
                  } catch (e) {
                    toast(e instanceof Error ? e.message : "导入失败");
                  }
                }}
              >
                确认导入
              </Button>
            </>
          }
        >
          <p>
            新增 {transfer.added} · 更新 {transfer.updated} · 无变化{" "}
            {transfer.unchanged} · 错误{" "}
            {transfer.rows.filter((r) => r.error).length} · 影响{" "}
            {transfer.affected} 个文件
          </p>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>位置</th>
                  <th>名称</th>
                  <th>变更</th>
                  <th>影响</th>
                  <th>相似检查 / 处理</th>
                  <th>错误</th>
                </tr>
              </thead>
              <tbody>
                {transfer.rows.map((r, i) => (
                  <tr key={i}>
                    <td>
                      {r.sheet} 第 {r.row} 行
                    </td>
                    <td>{r.name}</td>
                    <td>{r.action}</td>
                    <td>{r.changes || "—"}</td>
                    <td className="tag-import-choice">
                      {r.similar?.length ? (
                        <>
                          <small>
                            {r.similar
                              .map(
                                (t) =>
                                  `${t.name}（${transfer.tags.find((p) => p.id === t.parentId)?.name || "维度"}${t.enabled ? "" : " / 停用"}）`,
                              )
                              .join("、")}
                          </small>
                          <select
                            aria-label={`${r.name}相似处理`}
                            value={r.decision || ""}
                            onChange={(e) =>
                              setTransfer(
                                previewTagImport(state, transfer.input, {
                                  ...transfer.decisions,
                                  [`${r.sheet}-${r.row}`]: e.target.value as
                                    | "keep"
                                    | "skip",
                                }),
                              )
                            }
                          >
                            <option value="">请选择</option>
                            <option value="keep">仍然入库</option>
                            <option value="skip">跳过该行</option>
                          </select>
                        </>
                      ) : r.decision === "skip" ? (
                        <Button
                          onClick={() => {
                            const decisions = { ...transfer.decisions };
                            delete decisions[`${r.sheet}-${r.row}`];
                            setTransfer(
                              previewTagImport(
                                state,
                                transfer.input,
                                decisions,
                              ),
                            );
                          }}
                        >
                          恢复该行
                        </Button>
                      ) : (
                        "无相似命中"
                      )}
                    </td>
                    <td className="error-text">{r.error || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Dialog>
      ) : null}
      {editor ? (
        <Dialog
          drawer
          title={
            editor.kind === "dimension"
              ? `${editor.id ? "" : "新建"}${editor.draft.kind === "enum" ? "字典" : "标签组"}${editor.id ? "设置" : ""}`
              : `${editor.id ? "编辑" : "新增"}${editor.draft.parentId && state.tags.find((t) => t.id === editor.draft.parentId)?.kind === "enum" ? "字典项" : "标签"}`
          }
          onClose={() => setEditor(undefined)}
          footer={
            <>
              <Button onClick={() => setEditor(undefined)}>取消</Button>
              <Button
                variant="primary"
                disabled={!can("taxonomy")}
                onClick={saveTag}
              >
                保存
              </Button>
            </>
          }
        >
          <form
            className="form-grid"
            onSubmit={(event) => {
              event.preventDefault();
              saveTag();
            }}
          >
            <Field label="名称" required error={error}>
              <input
                className="input"
                autoFocus
                value={editor.draft.name}
                onChange={(event) => {
                  setEditor({
                    ...editor,
                    draft: { ...editor.draft, name: event.target.value },
                  });
                  setError("");
                }}
              />
            </Field>
            {editor.kind === "value" ? (
              <>
                {state.tags.find((t) => t.id === editor.draft.parentId)?.kind ===
                "enum" ? null : (
                  <Field label="别名">
                    <textarea
                      className="input"
                      rows={3}
                      value={(editor.draft.aliases || []).join("\n")}
                      placeholder={"如：艾瑞卡\n艾坦"}
                      onChange={(event) =>
                        setEditor({
                          ...editor,
                          draft: {
                            ...editor.draft,
                            aliases: parseAliases(event.target.value),
                          },
                        })
                      }
                    />
                  </Field>
                )}
                {state.tags.find(
                  (t) => t.id === editor.draft.parentId,
                )?.kind === "enum" ? null : (
                <Field label="上级标签">
                  <select
                    className="select"
                    value={editor.draft.parentValueId || ""}
                    onChange={(event) =>
                      setEditor({
                        ...editor,
                        draft: {
                          ...editor.draft,
                          parentValueId: event.target.value || undefined,
                        },
                      })
                    }
                  >
                    <option value="">不挂上级（作为一级）</option>
                    {values
                      .filter(
                        (v) =>
                          v.id !== editor.id &&
                          !v.parentValueId &&
                          !descendantIds(state.tags, editor.id || "").includes(
                            v.id,
                          ),
                      )
                      .map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name}
                        </option>
                      ))}
                  </select>
                </Field>
                )}
                <label className="actions">
                  <input
                    type="checkbox"
                    checked={!!editor.draft.derivedOnly}
                    onChange={(event) =>
                      setEditor({
                        ...editor,
                        draft: {
                          ...editor.draft,
                          derivedOnly: event.target.checked || undefined,
                        },
                      })
                    }
                  />
                  仅由规则生成
                </label>
                {editor.draft.derivedOnly ? (
                  <small className="muted" style={{ marginTop: -8 }}>
                    AI 与人工都不能直接选，只能由规则写入。
                  </small>
                ) : null}
              </>
            ) : (
              <>
                <Field label="必填">
                  <Segmented
                    value={editor.draft.required ? "yes" : "no"}
                    options={[
                      { value: "no", label: "否" },
                      { value: "yes", label: "是" },
                    ]}
                    onChange={(value) =>
                      setEditor({
                        ...editor,
                        draft: {
                          ...editor.draft,
                          required: value === "yes" || undefined,
                          expanded: undefined,
                        },
                      })
                    }
                  />
                </Field>
                <Field label="确认打标时">
                  <span
                    title={
                      editor.draft.required
                        ? "必填项在确认页固定展开，这一项不生效"
                        : undefined
                    }
                    style={{ display: "block" }}
                  >
                  <Segmented
                    disabled={!!editor.draft.required}
                    value={
                      editor.draft.required
                        ? "open"
                        : editor.draft.expanded === false
                          ? "folded"
                          : "open"
                    }
                      options={[
                        { value: "open", label: "展开核对" },
                        { value: "folded", label: "收起" },
                      ]}
                    onChange={(value) =>
                      setEditor({
                        ...editor,
                        draft: {
                          ...editor.draft,
                          expanded: value === "open",
                        },
                      })
                    }
                  />
                  </span>
                </Field>
                <Field label="选择方式">
                  <Segmented
                    value={editor.draft.cardinality || "multi"}
                    options={[
                      { value: "single", label: "单选" },
                      { value: "multi", label: "多选" },
                    ]}
                    onChange={(cardinality) =>
                      setEditor({
                        ...editor,
                        draft: {
                          ...editor.draft,
                          cardinality,
                          merge:
                            cardinality === "single"
                              ? "priority"
                              : editor.draft.merge,
                        },
                      })
                    }
                  />
                  {previous?.cardinality === "multi" &&
                  editor.draft.cardinality === "single" ? (
                    <small className="muted">
                      {rulesUsing.length
                        ? `会收紧 ${rulesUsing.length} 条相关规则：结果存在多个值时只取第一个。`
                        : "旧文件已有的多个值不会自动删，下次编辑或重算时才收敛。"}
                    </small>
                  ) : null}
                </Field>
                {editor.draft.kind === "enum" ? null : (
                  <Field label="标注位置">
                    <Segmented
                      value={editor.draft.scope || "material"}
                      options={[
                        { value: "material", label: "整份内容" },
                        { value: "page", label: "按页" },
                        { value: "both", label: "两者" },
                      ]}
                      onChange={(scope) =>
                        setEditor({
                          ...editor,
                          draft: { ...editor.draft, scope },
                        })
                      }
                    />
                  </Field>
                )}
                {editor.draft.kind === "enum" ? null : (
                  <Field label="AI 打标">
                    <Segmented
                      value={editor.draft.ai || "closed"}
                      options={[
                        { value: "closed", label: "仅匹配已有" },
                        { value: "open", label: "可发现新词" },
                        { value: "none", label: "关闭" },
                      ]}
                      onChange={(ai) =>
                        setEditor({ ...editor, draft: { ...editor.draft, ai } })
                      }
                    />
                  </Field>
                )}
              </>
            )}
            {editor.kind === "value" ? (
              <>
                <label className="actions">
                  <input
                    type="checkbox"
                    checked={editor.draft.enabled}
                    onChange={(event) =>
                      setEditor({
                        ...editor,
                        draft: {
                          ...editor.draft,
                          enabled: event.target.checked,
                        },
                      })
                    }
                  />
                  启用
                </label>
                <label className="actions">
                  <input
                    type="checkbox"
                    checked={editor.draft.external}
                    onChange={(event) =>
                      setEditor({
                        ...editor,
                        draft: {
                          ...editor.draft,
                          external: event.target.checked,
                        },
                      })
                    }
                  />
                  允许对外展示
                </label>
              </>
            ) : null}
            <button type="submit" hidden />
          </form>
        </Dialog>
      ) : null}
      {ruleDraft ? (
        <RuleEditor
          rule={ruleDraft}
          onClose={() => setRuleDraft(undefined)}
          onSave={saveRule}
        />
      ) : null}
      {similarityDialog}
    </div>
  );
}
