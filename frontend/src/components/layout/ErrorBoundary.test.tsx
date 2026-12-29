import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErrorBoundary } from "./ErrorBoundary";

const reload = vi.fn();

const Broken = ({ error }: { error: Error }) => {
  throw error;
};

const crashWith = (error: Error) =>
  render(
    <ErrorBoundary>
      <Broken error={error} />
    </ErrorBoundary>,
  );

const failedImport = () => {
  const error = new TypeError("Failed to fetch dynamically imported module");
  window.dispatchEvent(
    Object.assign(new Event("vite:preloadError"), { payload: error }),
  );
  return error;
};

describe("ErrorBoundary", () => {
  beforeEach(() => {
    sessionStorage.clear();
    reload.mockClear();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("location", { ...window.location, reload });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("reloads when a view's file is gone after a release", () => {
    crashWith(failedImport());
    expect(reload).toHaveBeenCalledOnce();
    expect(screen.queryByText("Something went wrong")).not.toBeInTheDocument();
  });

  it("shows the error when the reload didn't help", () => {
    crashWith(failedImport()).unmount();
    crashWith(failedImport());
    expect(reload).toHaveBeenCalledOnce();
    expect(screen.getByText("Something went wrong")).toBeInTheDocument();
  });

  it("shows any other error", () => {
    crashWith(new Error("boom"));
    expect(reload).not.toHaveBeenCalled();
    expect(screen.getByText("Something went wrong")).toBeInTheDocument();
  });
});
