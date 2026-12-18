import { useMemo, useState } from "react";
import { Check, ChevronDown, ChevronRight, RefreshCw, Search } from "lucide-react";
import { Button, Dialog, SearchBox } from "./ui";
import { catalogPath, searchCatalog, type CatalogEntry } from "../catalog";

interface Props {
  value: string;
  onConfirm: (id: string) => void;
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
  const [syncedAt, setSyncedAt] = useState("");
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
          <Button onClick={onClose}>取消</Button>
          <Button
            variant="primary"
            disabled={!chosen}
            onClick={() => onConfirm(chosen)}
          >
            确认目录
          </Button>
        </>
      }
    >
      <div className="catalog-picker-head">
        <SearchBox
          value={query}
          onChange={setQuery}
          placeholder="搜索平台、板块、专区、领域或分类"
        />
        <Button
          icon={<RefreshCw size={14} />}
          onClick={() => setSyncedAt(new Date().toLocaleTimeString("zh-CN"))}
        >
          从下游同步目录
        </Button>
        {syncedAt ? <span className="muted">{syncedAt} 已同步</span> : null}
      </div>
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
                        ? group.entries.map((entry) => (
                            <button
                              key={entry.id}
                              className={`catalog-option ${chosen === entry.id ? "selected" : ""}`}
                              title={catalogPath(entry)}
                              onClick={() => setChosen(entry.id)}
                            >
                              <span>{leafPath(entry)}</span>
                              {chosen === entry.id ? <Check size={15} /> : null}
                            </button>
                          ))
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
