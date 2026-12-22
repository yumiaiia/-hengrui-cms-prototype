import { useMemo, useState } from "react";
import { Check, ChevronDown, ChevronRight, Search, Square } from "lucide-react";
import { Button, Dialog, SearchBox } from "./ui";
import { catalogPath, searchCatalog, type CatalogEntry } from "../catalog";

interface Props {
  value: string[];
  onConfirm: (ids: string[]) => void;
  onClose: () => void;
}
function leafPath(entry: CatalogEntry) {
  return [
    entry.domain1,
    entry.domain2,
    entry.category1,
    entry.category2,
    entry.category3,
  ]
    .filter(Boolean)
    .join(" / ");
}
export function DirectoryPicker({ value, onConfirm, onClose }: Props) {
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState(value);
  function toggleChoice(id: string) {
    setChosen((ids) => ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id]);
  }
  const [openKeys, setOpenKeys] = useState<string[]>(() => {
    const first = searchCatalog("")[0];
    return first ? [`p:${first.platform}`, `g:${first.platform}:${first.section}:${first.zone}`] : [];
  });
  const searching = query.trim().length > 0;
  const tree = useMemo(() => {
    const results = searchCatalog(query);
    const platforms = new Map<
      string,
      Map<string, { key: string; label: string; entries: CatalogEntry[] }>
    >();
    for (const entry of results) {
      if (!platforms.has(entry.platform))
        platforms.set(entry.platform, new Map());
      const groups = platforms.get(entry.platform)!;
      const groupKey = `g:${entry.platform}:${entry.section}:${entry.zone}`;
      const label = [entry.section, entry.zone].filter(Boolean).join(" · ");
      if (!groups.has(groupKey)) groups.set(groupKey, { key: groupKey, label, entries: [] });
      groups.get(groupKey)!.entries.push(entry);
    }
    return [...platforms.entries()].map(([platform, groups]) => ({
      key: `p:${platform}`,
      platform,
      groups: [...groups.values()],
    }));
  }, [query]);
  function toggle(key: string) {
    setOpenKeys((old) =>
      old.includes(key) ? old.filter((k) => k !== key) : [...old, key],
    );
  }
  const expanded = (key: string) => searching || openKeys.includes(key);
  return (
    <Dialog
      wide
      title="选择发布目录"
      onClose={onClose}
      footer={
        <>
          <span className="composer-footer-count" aria-live="polite">已选 {chosen.length} 个目录</span>
          <Button onClick={onClose}>取消</Button>
          <Button variant="primary" onClick={() => onConfirm(chosen)}>
            确认目录
          </Button>
        </>
      }
    >
      <SearchBox
        value={query}
        onChange={setQuery}
        placeholder="搜索平台、板块、专区、领域或分类"
      />
      <div className="catalog-tree">
        {tree.length ? (
          tree.map((platform) => (
            <section key={platform.key}>
              <button
                className="catalog-node"
                aria-expanded={expanded(platform.key)}
                onClick={() => toggle(platform.key)}
              >
                {expanded(platform.key) ? (
                  <ChevronDown size={15} />
                ) : (
                  <ChevronRight size={15} />
                )}
                <b>{platform.platform}</b>
                <span>{platform.groups.length} 个板块</span>
              </button>
              {expanded(platform.key)
                ? platform.groups.map((group) => (
                    <div key={group.key}>
                      <button
                        className="catalog-node sub"
                        aria-expanded={expanded(group.key)}
                        onClick={() => toggle(group.key)}
                      >
                        {expanded(group.key) ? (
                          <ChevronDown size={14} />
                        ) : (
                          <ChevronRight size={14} />
                        )}
                        <b>{group.label}</b>
                        <span>{group.entries.length} 条目录</span>
                      </button>
                      {expanded(group.key)
                        ? group.entries.map((entry) => {
                            const selected = chosen.includes(entry.id);
                            return (
                              <button
                                key={entry.id}
                                className={`catalog-option ${selected ? "selected" : ""}`}
                                aria-pressed={selected}
                                title={catalogPath(entry)}
                                onClick={() => toggleChoice(entry.id)}
                              >
                                <span>{leafPath(entry)}</span>
                                {selected ? <Check size={15} /> : <Square size={15} />}
                              </button>
                            );
                          })
                        : null}
                    </div>
                  ))
                : null}
            </section>
          ))
        ) : (
          <p className="catalog-tree-empty">
            <Search size={18} />
            没有匹配的目录
          </p>
        )}
      </div>
    </Dialog>
  );
}
