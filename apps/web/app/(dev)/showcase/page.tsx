"use client";

import { useState } from "react";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@shared/ui/tabs";
import { ThemeToggle } from "@shared/ui/ThemeToggle";
import { ButtonGallery } from "./ButtonGallery";
import { CardsGallery } from "./CardsGallery";
import { InputsGallery } from "./InputsGallery";
import { FeedbackGallery } from "./FeedbackGallery";
import { LayoutGallery } from "./LayoutGallery";
import { OverlayGallery } from "./OverlayGallery";

const TABS = [
  { value: "buttons", label: "Buttons" },
  { value: "cards", label: "Cards" },
  { value: "inputs", label: "Inputs" },
  { value: "feedback", label: "Feedback" },
  { value: "layout", label: "Layout" },
  { value: "overlays", label: "Overlays" },
] as const;

export default function PrimitiveShowcasePage() {
  const [tab, setTab] = useState("buttons");

  return (
    <main className="w-full max-w-none overflow-x-hidden px-5 py-6 md:px-8">
      <div className="mb-6 rounded-lg border border-warning/30 bg-warning/10 p-4">
        <p className="text-subheadline font-medium text-warning">Dev/Test Only — Design System 3.0 Primitives</p>
        <p className="mt-1 text-caption1 text-text-muted">
          Precision Instrument Workbench tokens from <code className="rounded-lg bg-surface-overlay px-1">globals.css</code>.
        </p>
      </div>

      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-display-sm font-semibold text-text-primary">Primitive Showcase</h1>
          <p className="mt-1 text-subheadline text-text-muted">
            Design System 3.0 primitives — Light-first Daylight Instrument &amp; Night Telemetry tokens.
          </p>
        </div>
        <ThemeToggle />
      </div>

      <Tabs value={tab} onValueChange={setTab} className="mt-6">
        <TabsList>
          {TABS.map((t) => (
            <TabsTrigger key={t.value} value={t.value}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="buttons" className="mt-4"><ButtonGallery /></TabsContent>
        <TabsContent value="cards" className="mt-4"><CardsGallery /></TabsContent>
        <TabsContent value="inputs" className="mt-4"><InputsGallery /></TabsContent>
        <TabsContent value="feedback" className="mt-4"><FeedbackGallery /></TabsContent>
        <TabsContent value="layout" className="mt-4"><LayoutGallery /></TabsContent>
        <TabsContent value="overlays" className="mt-4"><OverlayGallery /></TabsContent>
      </Tabs>
    </main>
  );
}
