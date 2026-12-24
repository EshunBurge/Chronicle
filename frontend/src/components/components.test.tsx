// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { queryClient, session } from "../lib/api";
import { listOps } from "../lib/offline";
import { useUI } from "../lib/store";
import { pickMemory } from "../pages/Home";
import type { Experience } from "../lib/types";
import LogDialog from "./LogDialog";
import { Stars } from "./media";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("rating", () => {
  it("stores five-star picks out of ten and lets them be cleared", async () => {
    const onChange = vi.fn();
    const { rerender } = render(<Stars value={null} onChange={onChange} />);
    await userEvent.click(screen.getByRole("button", { name: "Rate 4 out of 5" }));
    expect(onChange).toHaveBeenLastCalledWith(8);
    rerender(<Stars value={8} onChange={onChange} />);
    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(onChange).toHaveBeenLastCalledWith(null);
  });
  it("can be turned off", () => {
    const { container } = render(<Stars value={null} onChange={() => {}} scale="none" />);
    expect(container.innerHTML).toBe("");
  });
});

describe("logging workflow", () => {
  it("logs something by hand while offline, with no rating or review required", async () => {
    session.userId = "tester";
    useUI.setState({ online: false, log: { type: "book" } });
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("offline"));
    render(<QueryClientProvider client={queryClient}><MemoryRouter><LogDialog /></MemoryRouter></QueryClientProvider>);
    await userEvent.type(await screen.findByLabelText("Title"), "Kindred");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect(await listOps("tester")).toHaveLength(1));
    const [op] = await listOps("tester");
    expect(op.body).toMatchObject({ status: "completed", rating: null, media: { type: "book", title: "Kindred" } });
  });
});

describe("memories", () => {
  const entry = (finished_on: string) => ({ finished_on, reflections: [], media: { title: "x" } }) as unknown as Experience;
  it("prefers an anniversary and ignores very recent items", () => {
    expect(pickMemory([entry("2026-12-20"), entry("2025-12-23")], "2026-12-23")?.when).toBe("One year ago");
    expect(pickMemory([entry("2026-12-20")], "2026-12-23")).toBeNull();
  });
});
