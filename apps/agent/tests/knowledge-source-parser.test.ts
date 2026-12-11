import { parseKnowledgeSource } from "../src/capabilities/knowledge-source-parser.js";
import { expect, test } from "vitest";

function response(body: string, status = 200): Response {
  return new Response(body, { status, headers: { "content-type": "text/html" } });
}

test("parses DOI metadata into editable source fields without persisting it", async () => {
  const fetchFn: typeof fetch = () => Promise.resolve(new Response(JSON.stringify({
    message: {
      title: ["Consensus on Running Training"],
      author: [{ given: "Jane", family: "Smith" }],
      published: { "date-parts": [[2024]] },
      abstract: "Consensus guideline on marathon pacing and endurance training.",
      URL: "https://publisher.example/articles/42",
      DOI: "10.1234/run.2024",
    },
  }), { status: 200, headers: { "content-type": "application/json" } }));
  const parsed = await parseKnowledgeSource("10.1234/run.2024", "auto", fetchFn);
  expect(parsed).toMatchObject({
    title: "Consensus on Running Training", doi: "10.1234/run.2024", url: "https://publisher.example/articles/42",
    evidence_level: 2, sport_type: "running", topic: "pacing_race", content_available: true,
  });
  expect(parsed.markdown).toContain("Jane Smith");
  expect(parsed.slug).toMatch(/^[a-z0-9-]+$/);
});

test("parses PubMed identifiers and metadata", async () => {
  const fetchFn: typeof fetch = (input) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.includes("esummary.fcgi")) {
      return Promise.resolve(new Response(JSON.stringify({ result: { 123456: { title: "Running injury prevention consensus", authors: [{ name: "Doe A" }], pubdate: "2023", elocationid: "10.5678/run.2023" } } }), { status: 200 }));
    }
    return Promise.resolve(response('<meta name="citation_abstract" content="Consensus guideline for running injury prevention and training load." />'));
  };
  const parsed = await parseKnowledgeSource("PMID: 123456", "auto", fetchFn);
  expect(parsed).toMatchObject({
    title: "Running injury prevention consensus", doi: "10.5678/run.2023", evidence_level: 2,
    topic: "injury_prevention", url: "https://pubmed.ncbi.nlm.nih.gov/123456/",
  });
  expect(parsed.markdown).toContain("Doe A");
});

test("extracts WeChat article title, author, date, and readable body from public article HTML", async () => {
  const html = `
    <meta property="og:title" content="跑步训练中的阈值课">
    <meta name="author" content="跑者研究所">
    <meta property="article:published_time" content="2025-04-02">
    <div id="js_content" class="rich_media_content">
      <section><p>阈值训练应当根据个人能力设定，而不是照搬配速。</p>
      <p>训练后应观察疲劳恢复，逐步调整训练负荷。</p>
      <script>this should not appear</script></section>
    </div>
  `;
  const fetchFn: typeof fetch = () => Promise.resolve(response(html));
  const parsed = await parseKnowledgeSource("https://mp.weixin.qq.com/s/example", "auto", fetchFn);
  expect(parsed).toMatchObject({
    title: "跑步训练中的阈值课",
    url: "https://mp.weixin.qq.com/s/example",
    sport_type: "running",
    content_available: true,
  });
  expect(parsed.markdown).toContain("跑者研究所");
  expect(parsed.markdown).toContain("阈值训练应当根据个人能力设定");
  expect(parsed.markdown).not.toContain("this should not appear");
  expect(parsed.parse_notes.join(" ")).toContain("微信公众号");
});

test("returns a manual-copy note when WeChat article HTML has no extractable body", async () => {
  const fetchFn: typeof fetch = () => Promise.resolve(response('<meta property="og:title" content="仅有标题">'));
  const parsed = await parseKnowledgeSource("https://mp.weixin.qq.com/s/empty", "url", fetchFn);
  expect(parsed.title).toBe("仅有标题");
  expect(parsed.content_available).toBe(false);
  expect(parsed.parse_notes.join(" ")).toContain("可复制正文粘贴");
});

test("parses pasted text and refuses local network URLs", async () => {
  const text = await parseKnowledgeSource("# 10K race pacing\n\nA structured threshold training plan for marathon runners.");
  expect(text.title).toBe("10K race pacing");
  expect(text.topic).toBe("pacing_race");
  const fetchFn: typeof fetch = () => Promise.resolve(response("no"));
  await expect(parseKnowledgeSource("http://127.0.0.1/private", "url", fetchFn)).rejects.toThrow("仅允许读取公网 HTTP/HTTPS 来源");
});
