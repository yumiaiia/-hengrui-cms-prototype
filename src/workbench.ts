import { current, expiryStatus, type Asset } from "./model";
/** 已归档内容只存在三类待办：审批待补充、有效期到期、推荐标签待处理。
 *  解析中/解析失败属于待归档批次，不进入正式内容待办。 */
export type AttentionCategory = "approval" | "recommendation" | "expiry";
export function contentAttention(assets: Asset[]) {
  return assets
    .filter((a) => a.lifecycle === "正常")
    .flatMap((a) => {
      const v = current(a),
        issues: {
          category: AttentionCategory;
          label: string;
          route: string;
          priority: number;
        }[] = [];
      if (v.tagStatus === "未匹配")
        issues.push({
          category: "recommendation",
          label: "推荐标签待处理",
          route: `content/${a.id}`,
          priority: 2,
        });
      if (v.approval.mode === "pending")
        issues.push({
          category: "approval",
          label: "审批信息待补充",
          route: `content/${a.id}?tab=approval`,
          priority: 1,
        });
      const expiry = expiryStatus(v);
      if (expiry === "已过期" || expiry === "即将过期")
        issues.push({
          category: "expiry",
          label: expiry,
          route: `content/${a.id}?tab=approval`,
          priority: expiry === "已过期" ? 0 : 3,
        });
      return issues.length
        ? [{ asset: a, issues: issues.sort((x, y) => x.priority - y.priority) }]
        : [];
    })
    .sort(
      (a, b) =>
        a.issues[0].priority - b.issues[0].priority ||
        b.asset.updatedAt.localeCompare(a.asset.updatedAt),
    );
}
