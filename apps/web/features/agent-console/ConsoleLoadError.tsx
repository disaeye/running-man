import { AlertCircle } from "lucide-react";
import Link from "next/link";
import { ApiError, apiErrorMessage } from "@shared/lib/api";
import { Button } from "@shared/ui/button";
import { PageCard } from "@shared/ui/Card";
import { EmptyState } from "@shared/ui/EmptyState";

export function ConsoleLoadError({ error, onRetry, retrying }: {
  readonly error: unknown;
  readonly onRetry: () => void;
  readonly retrying: boolean;
}) {
  const signedOut = error instanceof ApiError && error.status === 401;
  const forbidden = error instanceof ApiError && error.status === 403;
  const title = signedOut ? "登录状态已失效" : forbidden ? "无权加载控制台数据" : "控制台数据加载失败";
  return (
    <PageCard>
      <EmptyState
        role="alert"
        variant="inline"
        icon={<AlertCircle aria-hidden="true" />}
        title={title}
        description={forbidden ? "当前账号没有管理员权限。" : apiErrorMessage(error, "请检查网络连接后重试。")}
        action={signedOut ? (
          <Button asChild variant="outline"><Link href="/login">重新登录</Link></Button>
        ) : (
          <Button type="button" variant="outline" disabled={retrying} onClick={onRetry}>重试加载</Button>
        )}
      />
    </PageCard>
  );
}
