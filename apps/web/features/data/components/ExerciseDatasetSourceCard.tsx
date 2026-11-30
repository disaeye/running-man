"use client";

import { useState } from "react";
import useSWR from "swr";
import { Database, Download, Trash2 } from "lucide-react";
import { apiErrorMessage, apiFetch } from "@shared/lib/api";
import { PageCard } from "@shared/ui/Card";
import { Button } from "@shared/ui/button";
import { Checkbox } from "@shared/ui/Checkbox";
import { Input } from "@shared/ui/input";
import { SegmentedTabs } from "@shared/ui/SegmentedTabs";
import { Badge } from "@shared/ui/Badge";

export interface DatasetStatusDTO {
  readonly total_exercises: number;
  readonly runner_exercises: number;
  readonly dataset_exercises: number;
  readonly with_media_count: number;
  readonly cached_media_files: number;
  readonly cached_media_bytes: number;
  readonly import_state: string;
  readonly last_imported_count: number;
  readonly last_media_synced_count: number;
  readonly last_error: string | null;
  readonly attribution: string;
}

interface DatasetImportResponseDTO {
  readonly state: string;
  readonly imported_count: number;
  readonly media_synced_count: number;
  readonly error: string | null;
  readonly status: DatasetStatusDTO;
}

function formatMb(bytes: number): string {
  if (bytes <= 0) return "0 MB";
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ExerciseDatasetSourceCard({ compact = false }: { readonly compact?: boolean }) {
  const { data: status, mutate } = useSWR<DatasetStatusDTO>(
    "/strength/dataset/status",
    { fetcher: (url: string) => apiFetch<DatasetStatusDTO>(url) },
  );
  const [source, setSource] = useState<"github" | "local">("github");
  const [localPath, setLocalPath] = useState("");
  const [includeMedia, setIncludeMedia] = useState(false);
  const [busy, setBusy] = useState<"import" | "clear" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runImport = async () => {
    setBusy("import");
    setError(null);
    setMessage(null);
    try {
      const res = await apiFetch<DatasetImportResponseDTO>("/strength/dataset/import", {
        method: "POST",
        body: JSON.stringify({
          source,
          local_path: source === "local" ? localPath.trim() : null,
          include_media: includeMedia,
          run_async: false,
        }),
      });
      await mutate(res.status, false);
      if (res.state === "failed") {
        setError(res.error ?? "动作库导入失败");
      } else {
        setMessage(
          `已导入 ${res.imported_count} 个动作` +
            (res.media_synced_count > 0 ? `，同步 ${res.media_synced_count} 个本地媒体文件` : "（未下载动图媒体）"),
        );
      }
    } catch (caught) {
      setError(apiErrorMessage(caught, "导入力量动作库失败"));
    } finally {
      setBusy(null);
    }
  };

  const clearMedia = async () => {
    setBusy("clear");
    setError(null);
    setMessage(null);
    try {
      const next = await apiFetch<DatasetStatusDTO>("/strength/dataset/media", { method: "DELETE" });
      await mutate(next, false);
      setMessage("已清理本地动作缩略图与 GIF 缓存");
    } catch (caught) {
      setError(apiErrorMessage(caught, "清理缓存失败"));
    } finally {
      setBusy(null);
    }
  };

  const busyNow = busy !== null;
  const hasMedia = (status?.cached_media_files ?? 0) > 0 || (status?.with_media_count ?? 0) > 0;

  return (
    <PageCard
      title="力量动作库数据源"
      testId="exercise-dataset-card"
      action={
        <Badge variant={(status?.dataset_exercises ?? 0) > 0 ? "success" : "outline"}>
          {status ? `${status.total_exercises} 动作` : "加载中"}
        </Badge>
      }
    >
      <div className="space-y-3">
        <div className="num flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-caption1 text-text-secondary">
          <span>跑者精选 {status?.runner_exercises ?? 0}</span>
          <span>外部导入 {status?.dataset_exercises ?? 0}</span>
          <span>动图缓存 {status ? formatMb(status.cached_media_bytes) : "0 MB"}</span>
        </div>

        {!compact ? (
          <>
            <SegmentedTabs
              ariaLabel="动作库数据源"
              options={[
                { value: "github" as const, label: "GitHub 在线源" },
                { value: "local" as const, label: "本地目录 / JSON" },
              ]}
              value={source}
              onChange={setSource}
            />

            {source === "local" ? (
              <Input
                value={localPath}
                onChange={(e) => setLocalPath(e.target.value)}
                placeholder="/path/to/exercises-dataset"
                aria-label="本地数据集目录或 JSON 路径"
              />
            ) : null}

            <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg bg-surface-overlay px-3 py-2 text-caption1 text-text-primary">
              <Checkbox
                checked={includeMedia}
                onChange={setIncludeMedia}
                ariaLabel="同步缩略图与 GIF 动图演示"
              />
              <span>同步缩略图与 GIF 动图演示（180×180）</span>
            </label>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={busyNow || (source === "local" && !localPath.trim())}
                  onClick={() => void runImport()}
                  data-testid="dataset-import-button"
                >
                  {source === "github" ? <Download className="size-3.5" aria-hidden="true" /> : <Database className="size-3.5" aria-hidden="true" />}
                  {busy === "import" ? "正在导入…" : "同步 exercises-dataset"}
                </Button>
                {hasMedia ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busyNow}
                    onClick={() => void clearMedia()}
                    data-testid="dataset-clear-media-button"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                    清理本地动图缓存
                  </Button>
                ) : null}
              </div>
              <span className="text-caption1 text-text-muted">
                {status?.attribution ?? "© Gym visual (hasaneyldrm/exercises-dataset)"}
              </span>
            </div>
          </>
        ) : null}

        {error ? <p role="alert" className="text-caption1 text-error">{error}</p> : null}
        {message ? <p role="status" className="text-caption1 text-accent-strong">{message}</p> : null}
      </div>
    </PageCard>
  );
}
