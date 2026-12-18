import { describe, it, expect } from "vitest";
import { referenceDimensions } from "../src/referenceTags";
import { seedState } from "../src/seed";
import { current, type State } from "../src/model";
import { prepareWorkspace } from "../src/workflow";
import {
  releaseInput,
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
  it("每份内容生成独立记录，带入不同的封面与缩略图", () => {
    const { s, a, b } = workspace();
    const ids = saveReleaseBatch(
      s,
      [releaseInput(a), releaseInput(b)],
      future(),
      "1",
    );
    expect(new Set(ids).size).toBe(2);
    expect(s.publications?.find((p) => p.id === ids[0])?.thumbnail).toBe(
      current(a).thumbnail,
    );
    expect(s.publications?.find((p) => p.id === ids[0])?.cover).not.toBe(
      current(a).thumbnail,
    );
  });
  it("一份内容缺少图片时整批不提交，补默认图片后可提交", () => {
    const { s, a, b } = workspace();
    const count = s.publications!.length;
    const inputs = [
      releaseInput(a),
      { ...releaseInput(b), cover: "", thumbnail: "" },
    ];
    expect(() => saveReleaseBatch(s, inputs, future(), "1")).toThrow(
      "内容库补充",
    );
    expect(s.publications).toHaveLength(count);
    inputs[1].cover = "/samples/cover-1.svg";
    inputs[1].thumbnail = inputs[1].cover;
    expect(saveReleaseBatch(s, inputs, future(), "1")).toHaveLength(2);
  });
  it("同一版本可多次提交发布，未选目录整批拦截", () => {
    const { s, a } = workspace();
    const first = saveReleaseBatch(s, [releaseInput(a)], future(), "1")[0];
    const second = saveReleaseBatch(s, [releaseInput(a)], future(), "2")[0];
    expect(second).not.toBe(first);
    expect(
      s.publications!.filter(
        (p) => p.assetId === a.id && p.version === current(a).number,
      ),
    ).toHaveLength(2);
    expect(
      s.publications!.find((p) => p.id === first)?.directoryPath,
    ).toBeTruthy();
    expect(() =>
      saveReleaseBatch(s, [releaseInput(a)], future(), ""),
    ).toThrow("发布目录");
  });
  it("内容更新不改变历史发布快照、预览与状态，新发布另建记录", () => {
    const { s, a } = workspace();
    const old = s.publications!.find(
      (p) => p.id === "publication-version-example",
    )!;
    const saved = structuredClone(old);
    const id = saveReleaseBatch(
      s,
      [releaseInput(a)],
      future(),
      "1",
      old.id,
    )[0];
    current(a).content[0] = "再次修改正文";
    current(a).tags = [];
    expect(old).toEqual(saved);
    expect(
      s.publications!.find((p) => p.id === id)?.snapshot?.content[0],
    ).not.toBe("再次修改正文");
    expect(s.publications!.find((p) => p.id === id)?.replacesId).toBe(old.id);
    expect(publicationVersionNotice(old, a.current)).toContain("最新版本");
  });
  it("陈旧选择必须重新核对", () => {
    const { s, a } = workspace();
    const input = releaseInput(a);
    a.current = 1;
    expect(() => saveReleaseBatch(s, [input], future(), "1")).toThrow(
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
