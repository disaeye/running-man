import { Button } from "@shared/ui/button";

interface KnowledgeSourceParserPanelProps {
  readonly sourceInput: string;
  readonly parsing: boolean;
  readonly busy: boolean;
  readonly parseError: string;
  readonly parseNotes: ReadonlyArray<string>;
  readonly onSourceChange: (value: string) => void;
  readonly onParse: () => void;
}

export function KnowledgeSourceParserPanel({
  sourceInput,
  parsing,
  busy,
  parseError,
  parseNotes,
  onSourceChange,
  onParse,
}: KnowledgeSourceParserPanelProps) {
  return (
    <div className="space-y-2 rounded-xl border border-border-default bg-surface-subtle p-3">
      <label className="flex flex-col gap-1.5 text-caption1 text-text-secondary">
        <span>来源链接、DOI、PubMed ID 或粘贴的文献文本</span>
        <textarea
          className="focus-ring min-h-20 w-full rounded-lg border border-border-default bg-surface-card px-3 py-2 text-base text-text-primary placeholder:text-text-muted md:text-subheadline"
          placeholder="粘贴 DOI / PubMed 链接 / 文章 URL / 文献文本；也可上传本地文本文件"
          value={sourceInput}
          onChange={(event) => onSourceChange(event.target.value)}
          disabled={parsing || busy}
        />
      </label>
      <div className="flex items-center justify-between gap-3">
        <span className="text-caption2 text-text-muted">自动提取元数据并建议分类，入库前仍可逐项修改。</span>
        <Button type="button" variant="outline" disabled={!sourceInput.trim() || parsing || busy} onClick={onParse}>
          {parsing ? "解析中…" : "智能解析并预填"}
        </Button>
      </div>
      {parseError ? <p role="alert" className="text-caption2 text-danger">{parseError}</p> : null}
      {parseNotes.length ? (
        <ul className="list-disc space-y-1 pl-5 text-caption2 text-text-secondary">
          {parseNotes.map((note, index) => <li key={`${index}-${note}`}>{note}</li>)}
        </ul>
      ) : null}
    </div>
  );
}
