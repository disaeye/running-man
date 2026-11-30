"use client";

import { Button } from "@shared/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@shared/ui/dialog";

interface GoalAbandonDialogProps {
  open: boolean;
  goalTitle: string;
  abandoning: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}

/**
 * 删除目标的二次确认。删除后目标离开目标列表，但历史进度、里程碑和已经
 * 完成的训练都会保留；它生成且尚未执行的课会一起退出计划。确认后有 5 秒
 * 撤销窗口（goals 页的 toast 通道），所以确认前必须过这一层。
 *
 * 请求在途时弹层不关闭：此时结果还没回来，关掉会让界面看起来像没发生。
 */
export function GoalAbandonDialog({
  open,
  goalTitle,
  abandoning,
  error,
  onCancel,
  onConfirm,
}: GoalAbandonDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (abandoning) return;
        if (!next) onCancel();
      }}
    >
      <DialogContent mobileSheet>
        <DialogHeader>
          <DialogTitle>确认移除目标？</DialogTitle>
        </DialogHeader>
        <p className="text-subheadline text-text-secondary">
          目标「{goalTitle}」将离开目标列表，历史进度、里程碑和已完成的训练会保留。
          它生成且尚未执行的训练课会同时退出计划。
        </p>
        {error ? <p role="alert" className="text-caption1 text-error">{error}</p> : null}
        <div className="flex justify-end gap-3">
          <Button
            type="button"
            variant="secondary"
            onClick={onCancel}
            disabled={abandoning}
            data-testid="abandon-goal-cancel"
          >
            取消
          </Button>
          <Button
            type="button"
            onClick={onConfirm}
            disabled={abandoning}
            data-testid="abandon-goal-confirm"
            className="bg-error text-text-inverse hover:bg-error/90"
          >
            {abandoning ? "正在移除…" : "确认移除"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
