import { describe, it, expect } from "vitest";
import { seedState } from "../src/seed";
import { matchesTags, prepareWorkspace } from "../src/workflow";
import { prepareHierarchy } from "../src/migration";
import { refDimensionId, refValueId, referenceTags } from "../src/referenceTags";
import type { Tag } from "../src/model";
import {
  childCount,
  childrenOf,
  descendantIds,
  expandIds,
  hasHierarchy,
  parentValueError,
  topValuesOf,
} from "../src/hierarchy";
import {
  readTagWorkbook,
  writeTagWorkbook,
} from "../src/tagTransfer";

const tags = () => referenceTags;
const disease = refDimensionId("疾病领域");
const value = (name: string) => refValueId("疾病领域", name);

describe("疾病领域的两级结构", () => {
  it("适应症挂在治疗领域下，领域本身没有上级", () => {
    const list = tags();
    expect(hasHierarchy(list, disease)).toBe(true);
    const nsclc = list.find((t) => t.id === value("非小细胞肺癌"))!;
    expect(nsclc.parentValueId).toBe(value("胸部肿瘤"));
    const chest = list.find((t) => t.id === value("胸部肿瘤"))!;
    expect(chest.parentValueId).toBeUndefined();
    expect(chest.parentId).toBe(disease);
  });

  it("一级取值 23 个，子类合计 50 个", () => {
    const list = tags();
    const tops = topValuesOf(list, disease);
    expect(tops).toHaveLength(23);
    const children = list.filter(
      (t) => t.parentId === disease && t.parentValueId,
    );
    expect(children).toHaveLength(50);
    expect(childCount(list, value("胸部肿瘤"))).toBe(3);
  });

  it("每个子类的上级都是一个一级取值，没有两层以上", () => {
    const list = tags();
    for (const item of list) {
      if (!item.parentValueId) continue;
      const parent = list.find((t) => t.id === item.parentValueId)!;
      expect(parent).toBeTruthy();
      expect(parent.parentId).toBe(item.parentId);
      expect(parent.parentValueId).toBeUndefined();
    }
  });
});

describe("层级驱动的筛选继承", () => {
  it("展开父级得到全部子类", () => {
    const list = tags();
    expect(expandIds(list, [value("胸部肿瘤")]).sort()).toEqual(
      [value("胸部肿瘤"), value("肺癌"), value("非小细胞肺癌"), value("小细胞肺癌")].sort(),
    );
    expect(descendantIds(list, value("小细胞肺癌"))).toEqual([]);
  });

  it("筛胸部肿瘤能命中打了非小细胞肺癌的内容", () => {
    const list = tags();
    const bindings = [{ tagId: value("非小细胞肺癌"), origin: "AI" as const }];
    expect(matchesTags(bindings, [value("胸部肿瘤")], list)).toBe(true);
    expect(matchesTags(bindings, [value("消化肿瘤")], list)).toBe(false);
  });

  it("筛子类不会命中只打了父级的内容", () => {
    const list = tags();
    const bindings = [{ tagId: value("胸部肿瘤"), origin: "AI" as const }];
    expect(matchesTags(bindings, [value("非小细胞肺癌")], list)).toBe(false);
  });
});

describe("上级取值的合法性校验", () => {
  const list: Tag[] = [
    { id: "d", name: "维度", parentId: null, enabled: true, external: false },
    { id: "a", name: "A", parentId: "d", enabled: true, external: false },
    {
      id: "b",
      name: "B",
      parentId: "d",
      parentValueId: "a",
      enabled: true,
      external: false,
    },
    { id: "c", name: "C", parentId: "d", enabled: true, external: false },
    { id: "x", name: "X", parentId: null, enabled: true, external: false },
  ];
  it("允许挂到同维度的一级取值下", () => {
    expect(parentValueError(list, { id: "c", parentId: "d" }, "a")).toBeUndefined();
  });
  it("跨维度、自挂、两层都不允许", () => {
    expect(parentValueError(list, { id: "c", parentId: "d" }, "x")).toMatch(
      "同一维度",
    );
    expect(parentValueError(list, { id: "a", parentId: "d" }, "a")).toMatch(
      "自己",
    );
    expect(parentValueError(list, { id: "a", parentId: "d" }, "b")).toMatch(
      "下级",
    );
    expect(parentValueError(list, { id: "c", parentId: "d" }, "b")).toMatch(
      "只支持一层",
    );
  });
});

describe("旧数据补齐层级", () => {
  it("已存在的取值补上父级，缺失的取值按字典补齐", () => {
    const s = prepareWorkspace(seedState());
    for (const t of s.tags) delete t.parentValueId;
    s.tags = s.tags.filter((t) => t.id !== value("胸部肿瘤"));
    const next = prepareHierarchy(s);
    const nsclc = next.tags.find((t) => t.id === value("非小细胞肺癌"))!;
    expect(nsclc.parentValueId).toBe(value("胸部肿瘤"));
    expect(next.tags.some((t) => t.id === value("胸部肿瘤"))).toBe(true);
    // 幂等：再跑一次不再变化
    expect(prepareHierarchy(next).tags).toEqual(next.tags);
  });
});

describe("导入导出保留层级", () => {
  it("上级列可原样往返", async () => {
    const s = prepareWorkspace(seedState());
    const rows = await readTagWorkbook(
      await (await writeTagWorkbook(s.tags, s.rules)).arrayBuffer(),
    );
    const row = rows.find(
      (r) => r.sheet === "取值" && r.name === "非小细胞肺癌",
    );
    expect(row?.parentValueName).toBe("胸部肿瘤");
    const chest = rows.find((r) => r.sheet === "取值" && r.name === "胸部肿瘤");
    expect(chest?.parentValueName).toBeUndefined();
  });
});
