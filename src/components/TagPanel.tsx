import { bindingName, originClass } from "../tagResults";
import { useState } from "react";
import { Check, Plus, Sparkles, X } from "lucide-react";
import { useCMS } from "../store";
import { current, now, type Version } from "../model";
import {
  availableTag,
  bindTag,
  dimensionAllowsScope,
  removeTag,
  pendingSuggestions,
  primaryTags,
  selectableTag,
  suggestionContexts,
} from "../taxonomy";
import { Badge, Button, Dialog, SearchBox } from "./ui";
import { SuggestionSources } from "./SuggestionSources";
export function TagPanel({
  assetId,
  versionNumber,
  page,
  suppliedVersion,
  readOnly = false,
  allSuggestions = false,
}: {
  assetId: string;
  versionNumber?: number;
  page?: number;
  suppliedVersion?: Version;
  readOnly?: boolean;
  allSuggestions?: boolean;
}) {
  const { state, assets, can, update, toast } = useCMS();
  const [picking, setPicking] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const asset = assets.find((a) => a.id === assetId);
  const number = versionNumber ?? asset?.current;
  const version =
    suppliedVersion || asset?.versions.find((v) => v.number === number);
  if (!asset || !version) return <p className="muted">当前内容不可访问。</p>;
  const editable =
    !readOnly &&
    asset.current === number &&
    asset.lifecycle === "正常" &&
    can("tags");
  const roots = primaryTags(state.tags).filter((t) => t.kind !== "enum");
  const scopedRoots = roots.filter((t) =>
    dimensionAllowsScope(state.tags, t.id, page),
  );
  const bindings = version.tags.filter((b) => b.page === page);
  const suggestions = allSuggestions
    ? state.suggestions.filter((s) =>
        suggestionContexts(s, state.assets).some(
          (c) =>
            c.assetId === assetId &&
            c.version === number &&
            pendingSuggestions(state, asset, number, c.page).some(
              (pending) => pending.id === s.id,
            ),
        ),
      )
    : pendingSuggestions(state, asset, number, page);
  function toggle(id: string) {
    try {
      const ok = update(
        (s) => {
          const a = s.assets.find((a) => a.id === assetId);
          if (!a || a.current !== number || a.lifecycle !== "正常")
            throw new Error("当前内容已变化，请重新打开。");
          const v = current(a);
          if (v.tags.some((b) => b.tagId === id && b.page === page))
            removeTag(s, assetId, number!, id, page);
          else bindTag(s, assetId, number!, id, page);
          a.updatedAt = now();
        },
        {
          action: "修改内容标签",
          object: asset?.code || assetId,
          category: "标签",
          detail: page ? `第 ${page} 页` : "整份材料",
        },
        "tags",
      );
      if (ok) toast("标签已更新。");
    } catch (e) {
      toast(e instanceof Error ? e.message : "保存失败");
    }
  }
  const options = state.tags.filter(
    (t) =>
      t.parentId &&
      selectableTag(state.tags, t, page) &&
      (!category || t.parentId === category) &&
      t.name.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <div className="tag-panel compact-tag-panel">
      {bindings.length ? (
        roots.map((root) => {
          const list = bindings.filter(
            (b) =>
              (b.parentId ||
                state.tags.find((t) => t.id === b.tagId)?.parentId) === root.id,
          );
          return list.length ? (
            <section className="tag-family" key={root.id}>
              <h4>{root.name}</h4>
              <div className="tag-chips">
                {list.map((b) => {
                  const ruleName =
                    b.origin === "规则" && b.ruleId
                      ? state.rules.find((r) => r.id === b.ruleId)?.name
                      : undefined;
                  return (
                    <span
                      className={`tag-chip ${originClass(b.origin)}`}
                      key={b.tagId}
                      title={
                        b.origin === "人工"
                          ? "人工校正"
                          : b.origin === "规则"
                            ? ruleName
                              ? `规则派生：${ruleName}`
                              : "规则派生"
                            : "AI 识别"
                      }
                    >
                      {bindingName(b, state.tags)}
                      {state.tags.some(
                        (t) => t.id === b.tagId && !availableTag(state.tags, t),
                      ) ? (
                        <small>（已停用）</small>
                      ) : null}
                      {editable ? (
                        <button
                          aria-label={`移除标签${bindingName(b, state.tags)}`}
                          onClick={() => toggle(b.tagId)}
                        >
                          <X size={12} />
                        </button>
                      ) : null}
                    </span>
                  );
                })}
              </div>
            </section>
          ) : null;
        })
      ) : (
        <div className="empty-tags">
          <p>暂未添加标签</p>
        </div>
      )}
      {editable ? (
        <Button
          className="add-tags-button"
          icon={<Plus size={15} />}
          onClick={() => setPicking(true)}
        >
          添加标签
        </Button>
      ) : null}
      {suggestions.length ? (
        <section className="compact-suggestions">
          <h4>
            <Sparkles size={14} />
            推荐标签 <Badge>{suggestions.length}</Badge>
          </h4>
          {suggestions.map((s) => (
            <div className="recommendation-inline" key={s.id}>
              <div className="recommendation-inline-title">
                <strong>{s.name}</strong>
                <small>
                  {state.tags.find((t) => t.id === s.parentId)?.name}
                </small>
              </div>
              <SuggestionSources
                suggestion={s}
                scope={{
                  assetId,
                  version: number!,
                  page,
                  allPages: allSuggestions,
                }}
                readOnly={!editable}
                compact
              />
            </div>
          ))}
        </section>
      ) : null}
      {!editable ? (
        <p className="permission-note">
          {asset.current !== number
            ? "历史版本标签只读"
            : "当前内容或账号不可编辑标签"}
        </p>
      ) : null}
      {picking ? (
        <Dialog
          title={page ? `为第 ${page} 页添加标签` : "编辑材料标签"}
          onClose={() => setPicking(false)}
          footer={
            <Button variant="primary" onClick={() => setPicking(false)}>
              完成
            </Button>
          }
        >
          <SearchBox
            value={query}
            onChange={setQuery}
            placeholder="搜索标签名称"
          />
          <div className="tag-category-pills">
            <button
              className={!category ? "active" : ""}
              onClick={() => setCategory("")}
            >
              全部
            </button>
            {scopedRoots
              .filter((t) => t.enabled)
              .map((t) => (
                <button
                  className={category === t.id ? "active" : ""}
                  key={t.id}
                  onClick={() => setCategory(t.id)}
                >
                  {t.name}
                </button>
              ))}
          </div>
          {scopedRoots.map((root) => {
            const list = options.filter((t) => t.parentId === root.id);
            if (!list.length) return null;
            const chip = (t: (typeof list)[number]) => {
              const on = bindings.some((b) => b.tagId === t.id);
              return (
                <button
                  key={t.id}
                  aria-pressed={on}
                  className={on ? "selected" : ""}
                  onClick={() => toggle(t.id)}
                >
                  {on ? <Check size={13} /> : <Plus size={13} />} {t.name}
                </button>
              );
            };
            // 有层级时父级单独一行、子类缩进一行；父级自己也能选。
            const tops = list.filter((t) => !t.parentValueId);
            const nested = list.some((t) => t.parentValueId);
            return (
              <section className="tag-picker-group" key={root.id}>
                <h4>{root.name}</h4>
                {nested ? (
                  <div className="tag-picker-tree">
                    {tops.map((top) => {
                      const kids = list.filter(
                        (t) => t.parentValueId === top.id,
                      );
                      return (
                        <div className="tag-picker-node" key={top.id}>
                          <div className="tag-picker-options">{chip(top)}</div>
                          {kids.length ? (
                            <div className="tag-picker-options child">
                              {kids.map(chip)}
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="tag-picker-options">{list.map(chip)}</div>
                )}
              </section>
            );
          })}
          {!options.length ? (
            <p className="muted">没有匹配的标签，换一个关键词试试。</p>
          ) : null}
        </Dialog>
      ) : null}
    </div>
  );
}
