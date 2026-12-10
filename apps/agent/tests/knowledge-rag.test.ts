import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import { chunkMarkdown } from "../src/capabilities/knowledge-chunker.js";
import { ingestMarkdownSource, reindexAllActiveChunks } from "../src/capabilities/knowledge-ingest.js";
import { searchKnowledgeBase } from "../src/capabilities/rag-search.js";
import { KNOWLEDGE_FUSION } from "../src/generated/knowledge.js";
import { listChunksBySource, withdrawSource } from "../src/store/knowledge.js";
import type { ResolvedModelBinding } from "../src/store/types.js";
import { createMockPgPool } from "./helpers/mock-pg.js";

function makeEmbeddingBinding(modelId: string, dims: number): ResolvedModelBinding {
  return {
    purpose: "embedding",
    provider_id: randomUUID(),
    provider_name: "embed-test",
    protocol: "openai",
    base_url: "https://embed.invalid/v1",
    api_key: "test-key",
    model_id: modelId,
    dimensions: dims,
    enabled: true,
  };
}

test("chunkMarkdown preserves heading tree, ignores code blocks, merges thin sections, and disambiguates duplicates", () => {
  const md = [
    "前言简介段落内容。",
    "",
    "# 耐力生理基础",
    "```markdown",
    "## 代码块内的假标题不应切分",
    "```",
    "",
    "## 最大摄氧量",
    "最大摄氧量反映了有氧供能系统的上限水平，也是衡量耐力运动员核心有氧能力的重要生理参考指标。",
    "",
    "### 简注",
    "过短小节应并入前段。",
    "",
    "## 重复标题",
    "第一段重复标题包含充足文字，用于验证同一文档内同名章节不会在入库唯一键上冲突。",
    "",
    "## 重复标题",
    "第二段重复标题同样包含充足文字，用来验证自动追加序号消歧后的完整路径是否稳定。",
  ].join("\n");

  const chunks = chunkMarkdown(md);
  expect(chunks[0]?.sectionPath).toBe("");
  expect(chunks.some((c) => c.sectionPath.includes("假标题"))).toBe(false);
  const vo2Chunk = chunks.find((c) => c.sectionPath === "耐力生理基础 > 最大摄氧量");
  expect(vo2Chunk?.content).toContain("过短小节应并入前段");
  expect(chunks.some((c) => c.sectionPath === "耐力生理基础 > 重复标题")).toBe(true);
  expect(chunks.some((c) => c.sectionPath === "耐力生理基础 > 重复标题 (2)")).toBe(true);
});

test("ingestMarkdownSource diffs by sha256, removes orphans, auto-indexes, and supports shadow-table reindex", async () => {
  const { pool } = createMockPgPool();
  const embedV1 = makeEmbeddingBinding("text-embed-v1", 4);
  const embed4 = (text: string): Promise<number[]> => Promise.resolve(text.includes("髂胫束") ? [1, 0, 0, 0] : [0, 1, 0, 0]);

  const first = await ingestMarkdownSource(
    { pool, embeddingBinding: embedV1, embedText: embed4 },
    {
      slug: "itb-guide",
      title: "髂胫束综合征跑步管理指南",
      markdown: [
        "## 病理机制",
        "髂胫束紧张与髋外展肌群力量不足容易在膝关节外侧产生反复摩擦与压迫感。",
        "",
        "## 急性期处理",
        "急性期应当暂停下坡跑与高强度间歇，降低单周跑量并记录次日上下楼梯与跑后痛感变化情况。",
      ].join("\n"),
      evidenceLevel: 1,
      sportType: "running",
      topic: "injury_prevention",
      injuryTag: "it_band",
      doi: "10.1000/itb.1",
      importedBy: "admin@running.man",
    },
  );
  expect(first.ingest).toMatchObject({ inserted: 2, updated: 0, unchanged: 0, removed: 0 });
  expect(first.activeProfile?.dimensions).toBe(4);
  expect(first.activeProfile?.vector_count).toBe(2);
  expect(first.reindexRequired).toBe(false);

  const second = await ingestMarkdownSource(
    { pool, embeddingBinding: embedV1, embedText: embed4 },
    {
      slug: "itb-guide",
      title: "髂胫束综合征跑步管理指南",
      markdown: "## 病理机制\n髂胫束紧张与髋外展肌群力量不足容易在膝关节外侧产生反复摩擦与压迫，已补充最新机制。",
      evidenceLevel: 1,
      sportType: "running",
      topic: "injury_prevention",
      injuryTag: "it_band",
      importedBy: "admin@running.man",
    },
  );
  expect(second.ingest).toMatchObject({ inserted: 0, updated: 1, unchanged: 0, removed: 1 });
  expect((await listChunksBySource(pool, first.ingest.sourceId))).toHaveLength(1);

  const embedV2 = makeEmbeddingBinding("gemini-embed-v2", 3);
  const embed3 = (text: string): Promise<number[]> => Promise.resolve(text.includes("髂胫束") ? [1, 0, 0] : [0, 1, 0]);
  const mismatch = await ingestMarkdownSource(
    { pool, embeddingBinding: embedV2, embedText: embed3 },
    {
      slug: "carb-fueling",
      title: "耐力赛事碳水补给共识",
      markdown: "## 长时间赛中补给\n超过九十分钟的耐力运动推荐每小时摄入六十至九十克多通路碳水化合物以维持血糖稳定。",
      evidenceLevel: 2,
      sportType: "running",
      topic: "nutrition",
      injuryTag: "none",
      importedBy: "admin@running.man",
    },
  );
  expect(mismatch.reindexRequired).toBe(true);
  expect(mismatch.activeProfile?.dimensions).toBe(4);

  const reindexed = await reindexAllActiveChunks({ pool, embeddingBinding: embedV2, embedText: embed3 }, "admin@running.man");
  expect(reindexed.chunkCount).toBe(2);
  expect(reindexed.profile.dimensions).toBe(3);
  expect(reindexed.profile.model_id).toBe("gemini-embed-v2");
  expect(reindexed.profile.is_active).toBe(true);
});

test("searchKnowledgeBase executes hybrid cosine+trgm fusion, respects facet filters, and excludes withdrawn sources", async () => {
  const { pool } = createMockPgPool();
  const embedV1 = makeEmbeddingBinding("embed-hybrid", 3);
  const embedFn = (text: string): Promise<number[]> => Promise.resolve(text.includes("跟腱") ? [1, 0, 0] : [0, 0, 1]);

  const achilles = await ingestMarkdownSource(
    { pool, embeddingBinding: embedV1, embedText: embedFn },
    {
      slug: "achilles-loading",
      title: "跟腱病渐进离心负荷指南",
      markdown: "## 离心与等长收缩负荷\n针对跟腱痛跑者，建议采用循序渐进的提踵与重负荷慢速抗阻训练，并监控次日晨起僵硬评分。",
      evidenceLevel: 1,
      sportType: "running",
      topic: "rehabilitation",
      injuryTag: "achilles",
      doi: "10.1000/achilles",
      importedBy: "admin@running.man",
    },
  );
  await ingestMarkdownSource(
    { pool, embeddingBinding: embedV1, embedText: embedFn },
    {
      slug: "pop-hydration",
      title: "大众电解质补水科普",
      markdown: "## 日常补水\n天气炎热跑步出汗较多时可以适当补充含钠电解质饮品避免抽筋。",
      evidenceLevel: 3,
      sportType: "running",
      topic: "nutrition",
      injuryTag: "none",
      importedBy: "admin@running.man",
    },
  );

  const search = await searchKnowledgeBase(
    { pool, embedText: embedFn },
    { query: "跟腱痛如何做离心训练负荷", injuryTag: "achilles", maxEvidenceLevel: 1, topK: 4 },
  );
  expect(search.mode).toBe("hybrid");
  expect(search.hits).toHaveLength(1);
  const hit = search.hits[0]!;
  expect(hit.fusedScore).toBeCloseTo(KNOWLEDGE_FUSION.vectorWeight * hit.vectorScore + KNOWLEDGE_FUSION.keywordWeight * hit.keywordScore, 6);
  expect(search.sourcesCard?.kind).toBe("sources");
  expect(search.sourcesCard?.sources?.[0]?.doi).toBe("10.1000/achilles");

  expect(await withdrawSource(pool, achilles.ingest.sourceId)).toBe(true);
  const afterWithdraw = await searchKnowledgeBase({ pool, embedText: embedFn }, { query: "跟腱痛如何做离心训练负荷" });
  expect(afterWithdraw.hits.some((h) => h.sourceId === achilles.ingest.sourceId)).toBe(false);
});
