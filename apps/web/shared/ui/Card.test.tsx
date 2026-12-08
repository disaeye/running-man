// @vitest-environment jsdom
// pyright: reportMissingImports=false
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Card, PageCard } from "./Card";

describe("B5 Card accent and indicatorTone", () => {
  it("applies semantic border hairlines only for warn and error accents", () => {
    const { container } = render(
      <>
        <Card data-testid="c-warn" accent="warn">warn</Card>
        <Card data-testid="c-error" accent="error">error</Card>
        <Card data-testid="c-accent" accent="accent">accent</Card>
        <Card data-testid="c-none" accent="none">none</Card>
      </>,
    );

    const warn = container.querySelector('[data-testid="c-warn"]');
    const error = container.querySelector('[data-testid="c-error"]');
    const accent = container.querySelector('[data-testid="c-accent"]');
    const none = container.querySelector('[data-testid="c-none"]');

    expect(warn).toHaveAttribute("data-accent", "warn");
    expect(warn?.className).toContain("border-domain-warm/55");
    expect(error).toHaveAttribute("data-accent", "error");
    expect(error?.className).toContain("border-error/55");

    expect(accent).toHaveAttribute("data-accent", "accent");
    expect(accent?.className).not.toContain("border-primary");
    expect(accent?.className).not.toContain("border-domain-warm");
    expect(none).not.toHaveAttribute("data-accent");
  });

  it("renders a tinted domain dot before the PageCard title when indicatorTone is set", () => {
    render(<PageCard title="负荷趋势" indicatorTone="strain">body</PageCard>);
    const heading = screen.getByRole("heading", { name: "负荷趋势" });
    const dot = heading.querySelector("span.rounded-full.bg-chart-load");
    expect(dot).not.toBeNull();
  });

  it("wires PageCard hero to the focal card atmosphere", () => {
    render(<PageCard testId="hero-card" title="主角" hero>body</PageCard>);
    const section = screen.getByTestId("hero-card");
    expect(section.className).toContain("hero-focal-card");
  });
});
