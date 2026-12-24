import { describe, it, expect } from "vitest";
import { referenceDimensions } from "../src/referenceTags";
import { seedState } from "../src/seed";
import { current } from "../src/model";
import { prepareWorkspace } from "../src/workflow";
import {
  comparePublicationOrder,
  findPublicationRecord,
  markPublicationOnline,
  onlinePublication,
  preparePublicationHistory,
  publicationDirectories,
  resolvePublicationPreview,
  releaseInput,
  releasePayload,
  saveReleaseBatch,
  publicationVersionNotice,
} from "../src/publication";
const future = () => new Date(Date.now() + 86400000).toISOString();
function workspace() {
  const s = prepareWorkspace(seedState());
  const a = s.assets.find((a) => a.id === "demo-page-linkage")!;
  const b = structuredClone(a);
  b.id = "batch-second";
  b.code = "CMS-09999";
  s.assets.push(b);
  return { s, a, b };
}
describe("批量发布与版本快照", () => {
  it("每份内容只生成一条记录，保留全部所选目录及问卷选项", () => {
    const { s, a, b } = workspace();
    const ids = saveReleaseBatch(
      s,
      [releaseInput(a), { ...releaseInput(b), directoryIds: ["3"], needsQuestionnaire: true }],
      future(),
      ["1", "2"],
    );
    expect(new Set(ids).size).toBe(2);
    expect(s.publications!.slice(0, 2).map((p) => [
      p.assetId,
      publicationDirectories(p).map((d) => d.id),
      p.needsQuestionnaire,
    ])).toEqual([
      [a.id, ["1", "2"], false],
      [b.id, ["3"], true],
    ]);
    expect(s.publications?.find((p) => p.id === ids[0])?.thumbnail).toBe(
      current(a).thumbnail,
    );
    expect(s.publications?.find((p) => p.id === ids[0])?.cover).not.toBe(
      current(a).thumbnail,
    );
  });
  it("缺审批和有效期可发布，保存作者与发表日期但不带页级标签", () => {
    const { s, a, b } = workspace();
    const v = current(a);
    v.approval = { mode: "pending" };
    v.expiry = undefined;
    v.author = "原作者";
    v.sourcePublished = "2026-12-18";
    current(b).expiry = undefined;
    expect(releaseInput(a)).toMatchObject({ author: "原作者", articleDate: "2026-12-18" });
    const input = { ...releaseInput(a), author: "编辑部", articleDate: "2026-12-19" };
    const plannedAt = future();
    expect(saveReleaseBatch(s, [input, releaseInput(b)], plannedAt, ["1"])).toHaveLength(2);
    const record = s.publications![0];
    expect(record).toMatchObject({ author: "编辑部", articleDate: "2026-12-19", plannedAt, status: "待发布" });
    expect(record.snapshot?.tags).toEqual(v.tags.filter((tag) => !tag.page));
    expect(v.tags.some((tag) => tag.page)).toBe(true);
    expect(releasePayload(input, s, plannedAt, "1")).toMatchObject({
      author: "编辑部",
      article_date: "2026-12-19",
      publish_time: plannedAt,
      tags: v.tags.filter((tag) => !tag.page).map((tag) => s.tags.find((t) => t.id === tag.tagId)?.name).filter(Boolean),
    });
    v.expiry = "2000-01-01";
    expect(() => saveReleaseBatch(s, [input], plannedAt, ["1"])).toThrow("已过期");
  });
  it("一份内容缺少图片时整批不提交，补默认图片后可提交", () => {
    const { s, a, b } = workspace();
    const count = s.publications!.length;
    const inputs = [
      releaseInput(a),
      { ...releaseInput(b), cover: "", thumbnail: "" },
    ];
    expect(() => saveReleaseBatch(s, inputs, future(), ["1"])).toThrow(
      "内容库补充",
    );
    expect(s.publications).toHaveLength(count);
    inputs[1].cover = "/samples/cover-1.svg";
    inputs[1].thumbnail = inputs[1].cover;
    expect(saveReleaseBatch(s, inputs, future(), ["1"])).toHaveLength(2);
  });
  it("同一内容重复提交更新同一记录，保留历次排期、目录和快照", () => {
    const { s, a } = workspace();
    const firstTime = future();
    const first = saveReleaseBatch(s, [releaseInput(a)], firstTime, ["1"])[0];
    const original = structuredClone(s.publications![0].snapshot);
    current(a).content[0] = "再次修改正文";
    const second = saveReleaseBatch(s, [releaseInput(a)], future(), ["2"])[0];
    expect(second).toBe(first);
    expect(s.publications!.filter((p) => p.assetId === a.id)).toHaveLength(1);
    const record = s.publications![0];
    expect(record.history?.[0]).toMatchObject({ plannedAt: firstTime, snapshot: original });
    expect(publicationDirectories(record.history![0]).map(({ id }) => id)).toEqual(["1"]);
    expect(publicationDirectories(record).map(({ id }) => id)).toEqual(["2"]);
    expect(publicationVersionNotice(record.history![1], a.current)).toContain("最新版本");
    expect(() => saveReleaseBatch(s, [releaseInput(a)], future(), [])).toThrow("发布目录");
  });
  it("待发布、失败和取消排期都不影响旧版，成功后同一个扫码入口指向新版", () => {
    const { s, a } = workspace();
    const old = s.publications!.find((p) => p.id === "publication-version-example")!;
    markPublicationOnline(old, "2026-12-01T00:00:00Z", "/online-old");
    const [id] = saveReleaseBatch(s, [releaseInput(a)], future(), ["1"]);
    const record = s.publications![0];
    expect(resolvePublicationPreview(record, id, "1", false)?.version).toBe(old.version);
    for (const status of ["待发布", "发布失败", "已取消排期"] as const) {
      record.status = status;
      expect(resolvePublicationPreview(record, id, "1", true)?.version).toBe(old.version);
    }
    markPublicationOnline(record, "2026-12-02T00:00:00Z", "/online-new");
    expect(onlinePublication(record)).toBe(record);
    expect(record.actualUrl).toBe("/online-old");
    expect(resolvePublicationPreview(record, id, "1", true)?.version).toBe(a.current);
    record.status = "已取消发布";
    expect(onlinePublication(record)).toBeUndefined();
    expect(resolvePublicationPreview(record, id, "1", true)).toBeUndefined();
  });
  it("合并现存重复记录，不丢历史或旧扫码入口", () => {
    const { s, a } = workspace();
    const old = s.publications!.find((p) => p.id === "publication-version-example")!;
    old.submittedAt = "2026-11-01T00:00:00Z";
    markPublicationOnline(old, "2026-11-01T10:00:00Z", "/old-qr");
    const latest = { ...old, id: "legacy-latest", submittedAt: "2026-12-01T00:00:00Z", status: "待发布" as const, actualUrl: undefined, actualAt: undefined };
    s.publications!.push(latest);
    const migrated = preparePublicationHistory(s);
    expect(migrated.publications!.filter((p) => p.assetId === a.id)).toHaveLength(1);
    const record = findPublicationRecord(migrated.publications!, old.id)!;
    expect(record.id).toBe(latest.id);
    expect(record.history?.[0]).toEqual(old);
    expect(resolvePublicationPreview(record, old.id, "1", true)).toEqual(old);
    expect(preparePublicationHistory(migrated)).toBe(migrated);
  });
  it("全部按提交时间倒序，待发布优先显示最近的拟发布时间", () => {
    const { s } = workspace();
    const template = s.publications![0];
    const older = {
      ...template,
      submittedAt: undefined,
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-03T00:00:00Z",
      plannedAt: "2026-02-01T00:00:00Z",
    };
    const newer = {
      ...template,
      submittedAt: "2026-01-02T00:00:00Z",
      updatedAt: "2026-01-02T00:00:00Z",
      plannedAt: "2026-02-02T00:00:00Z",
    };
    const unscheduled = { ...newer, plannedAt: "" };
    expect([older, newer].sort((a, b) => comparePublicationOrder(a, b, false)))
      .toEqual([newer, older]);
    expect([unscheduled, newer, older].sort((a, b) => comparePublicationOrder(a, b, true)))
      .toEqual([older, newer, unscheduled]);
  });
  it("陈旧选择必须重新核对", () => {
    const { s, a } = workspace();
    const input = releaseInput(a);
    a.current = 1;
    expect(() => saveReleaseBatch(s, [input], future(), ["1"])).toThrow(
      "已有新版本",
    );
  });
  it("CSV 维度与字段已导入，联动示例每页标签不同", () => {
    const { s, a } = workspace();
    expect(s.tags.filter((t) => !t.parentId).map((t) => t.name)).toEqual(
      expect.arrayContaining([
        "内容类型",
        "内容主题",
        "疾病领域",
        "研究药物",
        "药物分类",
        "患者特征",
        "治疗方式",
        "治疗阶段",
        "部门",
        "品牌",
        "推广性质",
        "用户可见范围",
        "目标受众",
        "内容渠道",
        "内容形式",
      ]),
    );
    for (const dimension of referenceDimensions) {
      const parent = s.tags.find(
        (t) => t.name === dimension.name && !t.parentId,
      )!;
      expect(
        s.tags.filter((t) => t.parentId === parent.id).map((t) => t.name),
      ).toEqual(
        expect.arrayContaining(
          dimension.values.map((v) => (typeof v === "string" ? v : v.name)),
        ),
      );
    }
    const v = current(a);
    expect(v.tags.filter((b) => b.page === 1).map((b) => b.tagId)).not.toEqual(
      v.tags.filter((b) => b.page === 2).map((b) => b.tagId),
    );
    expect(prepareWorkspace(s)).toBe(s);
  });
});
