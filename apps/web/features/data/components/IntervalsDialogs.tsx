"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { DialogSkeleton } from "@shared/ui/DialogSkeleton";

const IntervalsConnectDialog = dynamic(
  () => import("./IntervalsConnectDialog").then((m) => m.IntervalsConnectDialog),
  { ssr: false, loading: () => <DialogSkeleton /> },
);
const BackfillDialog = dynamic(
  () => import("./BackfillDialog").then((m) => m.BackfillDialog),
  { ssr: false, loading: () => <DialogSkeleton /> },
);
const ResyncDialog = dynamic(
  () => import("./ResyncDialog").then((m) => m.ResyncDialog),
  { ssr: false, loading: () => <DialogSkeleton /> },
);
const DisconnectConfirmDialog = dynamic(
  () => import("./DisconnectConfirmDialog").then((m) => m.DisconnectConfirmDialog),
  { ssr: false, loading: () => <DialogSkeleton /> },
);

interface IntervalsDialogsProps {
  readonly dialogOpen: boolean;
  readonly onCloseConnect: () => void;
  readonly athleteId: string;
  readonly setAthleteId: (value: string) => void;
  readonly apiKey: string;
  readonly setApiKey: (value: string) => void;
  readonly connectError: string | null;
  readonly busy: string | null;
  readonly onConnect: () => void;
  readonly backfillOpen: boolean;
  readonly onCloseBackfill: () => void;
  readonly onStartBackfill: (fromDate: string) => Promise<boolean | void>;
  readonly resyncOpen: boolean;
  readonly onCloseResync: () => void;
  readonly onConfirmResync: () => Promise<boolean | void>;
  readonly disconnectOpen: boolean;
  readonly onCloseDisconnect: () => void;
  readonly onConfirmDisconnect: (clearData: boolean) => Promise<boolean | void>;
}

export function IntervalsDialogs(props: IntervalsDialogsProps) {
  const [connectMounted, setConnectMounted] = useState(props.dialogOpen);
  const [backfillMounted, setBackfillMounted] = useState(props.backfillOpen);
  const [resyncMounted, setResyncMounted] = useState(props.resyncOpen);
  const [disconnectMounted, setDisconnectMounted] = useState(props.disconnectOpen);

  if (props.dialogOpen && !connectMounted) setConnectMounted(true);
  if (props.backfillOpen && !backfillMounted) setBackfillMounted(true);
  if (props.resyncOpen && !resyncMounted) setResyncMounted(true);
  if (props.disconnectOpen && !disconnectMounted) setDisconnectMounted(true);

  return (
    <>
      {connectMounted ? (
        <IntervalsConnectDialog
          open={props.dialogOpen}
          onClose={props.onCloseConnect}
          athleteId={props.athleteId}
          setAthleteId={props.setAthleteId}
          apiKey={props.apiKey}
          setApiKey={props.setApiKey}
          error={props.connectError}
          isBusy={props.busy}
          onConnect={props.onConnect}
        />
      ) : null}
      {backfillMounted ? (
        <BackfillDialog
          open={props.backfillOpen}
          onClose={props.onCloseBackfill}
          onStartBackfill={props.onStartBackfill}
          isBusy={props.busy === "backfill"}
        />
      ) : null}
      {resyncMounted ? (
        <ResyncDialog
          open={props.resyncOpen}
          onClose={props.onCloseResync}
          onConfirm={props.onConfirmResync}
          isBusy={props.busy === "resync"}
        />
      ) : null}
      {disconnectMounted ? (
        <DisconnectConfirmDialog
          open={props.disconnectOpen}
          onClose={props.onCloseDisconnect}
          onConfirm={props.onConfirmDisconnect}
          isBusy={props.busy === "disconnect"}
        />
      ) : null}
    </>
  );
}
