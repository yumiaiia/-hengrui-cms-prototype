import type { Tag } from "./model";

/** 取值的展示顺序：先按 order，再按名称。 */
const byOrder = (a: Tag, b: Tag) =>
  (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER) ||
  a.name.localeCompare(b.name, "zh");

/** 某维度下的直接子值。父级自己也是可选的值，不是文件夹。 */
export const childrenOf = (tags: Tag[], valueId: string) =>
  tags.filter((t) => t.parentValueId === valueId).sort(byOrder);

/** 某维度下所有"顶级"取值（没有上级的）。 */
export const topValuesOf = (tags: Tag[], dimensionId: string) =>
  tags
    .filter((t) => t.parentId === dimensionId && !t.parentValueId)
    .sort(byOrder);

/** 这个维度是否存在层级（有任意一个值挂了上级）。 */
export const hasHierarchy = (tags: Tag[], dimensionId: string) =>
  tags.some((t) => t.parentId === dimensionId && t.parentValueId);

/** 一个值及其全部下级（只一层，但用递归写，避免将来加层要改调用方）。 */
export function descendantIds(tags: Tag[], valueId: string): string[] {
  const out: string[] = [];
  const walk = (id: string) => {
    for (const child of tags.filter((t) => t.parentValueId === id)) {
      if (out.includes(child.id)) continue;
      out.push(child.id);
      walk(child.id);
    }
  };
  walk(valueId);
  return out;
}

/** 把一组取值 ID 展开成"它自己 + 全部下级"，用于筛选与统计的继承。 */
export const expandIds = (tags: Tag[], ids: string[]) => {
  const out = new Set(ids);
  for (const id of ids) for (const child of descendantIds(tags, id)) out.add(child);
  return [...out];
};

/** 判定能否挂到某父级下：只允许一层，且不能挂到自己或自己的下级。 */
export function parentValueError(
  tags: Tag[],
  value: { id: string; parentId: string | null; parentValueId?: string },
  parentValueId?: string,
): string | undefined {
  if (!parentValueId) return;
  const parent = tags.find((t) => t.id === parentValueId);
  if (!parent) return "上级取值不存在。";
  if (parent.parentId !== value.parentId) return "上级取值必须属于同一维度。";
  if (parentValueId === value.id) return "不能把取值挂到自己下面。";
  if (descendantIds(tags, value.id).includes(parentValueId))
    return "不能把取值挂到自己的下级下面。";
  if (parent.parentValueId) return "层级只支持一层，请选择没有上级的取值。";
}

/** 维度内还有多少个子类，用于"含 N 个子类"的展示。 */
export const childCount = (tags: Tag[], valueId: string) =>
  tags.filter((t) => t.parentValueId === valueId).length;
