import { useState } from "react";
import { useReactFlow } from "@xyflow/react";
import { toPng } from "html-to-image";
import { toast } from "sonner";
import { create } from "zustand";
import { mediaLoaded } from "@/services/mediaCache";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import i18n from "@/i18n/i18n";
import { computeNodesBounds } from "@/utils/flowFit";

const EXPORT_PADDING_PX = 40;
const EXPORT_PIXEL_RATIO = 2;
const EXPORT_MAX_DIM = 4000;
const RENDER_TIMEOUT_MS = 15_000;

/**
 * The canvas normally draws only what is on screen. While `active`, it draws
 * everyone, because the export copies what is drawn.
 */
export const useFullCanvasRender = create<{ active: boolean }>(() => ({
  active: false,
}));

const nextFrame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

// Presentation attributes that CSS classes can set on SVG elements but that
// html-to-image does NOT inline (it deep-clones SVG subtrees without processing
// their children). Pre-inlining them ensures the export canvas renders strokes
// and fills even after the page stylesheet is no longer available.
const SVG_INLINE_PROPS = [
  "stroke",
  "stroke-width",
  "stroke-dasharray",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-opacity",
  "fill",
  "fill-opacity",
  "opacity",
  "marker-end",
  "marker-start",
] as const;

function inlineSvgStyles(container: HTMLElement): () => void {
  const elements = Array.from(container.querySelectorAll<SVGElement>("svg *"));
  const saved = elements.map((el) => {
    const oldStyle = el.getAttribute("style") ?? "";
    const computed = window.getComputedStyle(el);
    SVG_INLINE_PROPS.forEach((prop) => {
      const value = computed.getPropertyValue(prop);
      if (value) el.style.setProperty(prop, value);
    });
    return { el, oldStyle };
  });

  return () => {
    saved.forEach(({ el, oldStyle }) => {
      if (oldStyle) {
        el.setAttribute("style", oldStyle);
      } else {
        el.removeAttribute("style");
      }
    });
  };
}

export function useTreeExport() {
  const [isExporting, setIsExporting] = useState(false);
  const { getNodes, getInternalNode } = useReactFlow();
  const workspaceName = useWorkspaceStore((s) => s.selectedTree?.name);

  /**
   * Waits until every card is drawn and measured (its connections appear only
   * then) and the portraits that came with them are loaded.
   */
  async function fullCanvasDrawn() {
    const deadline = Date.now() + RENDER_TIMEOUT_MS;
    const isDrawn = () =>
      getNodes().every(
        (node) =>
          node.hidden || getInternalNode(node.id)?.internals.handleBounds,
      );
    do await nextFrame();
    while (!isDrawn() && Date.now() < deadline);
    await Promise.race([
      mediaLoaded(),
      new Promise((resolve) => setTimeout(resolve, RENDER_TIMEOUT_MS)),
    ]);
    // One frame to commit the connections and portraits, one to paint them.
    await nextFrame();
    await nextFrame();
  }

  async function exportImage() {
    const viewport = document.querySelector<HTMLElement>(
      ".react-flow__viewport",
    );
    if (!viewport || getNodes().length === 0) return;

    setIsExporting(true);
    useFullCanvasRender.setState({ active: true });
    try {
      await fullCanvasDrawn();
      await captureViewport(viewport);
    } catch (error) {
      console.error(error);
      toast.error(i18n.t("tree-view.controls.export-image-error"));
    } finally {
      useFullCanvasRender.setState({ active: false });
      setIsExporting(false);
    }
  }

  async function captureViewport(viewport: HTMLElement) {
    const bounds = computeNodesBounds(getNodes());
    if (!bounds) return;

    const rawWidth = bounds.width + EXPORT_PADDING_PX * 2;
    const rawHeight = bounds.height + EXPORT_PADDING_PX * 2;
    const dimScale = Math.min(
      1,
      EXPORT_MAX_DIM / Math.max(rawWidth, rawHeight),
    );
    const imageWidth = Math.round(rawWidth * dimScale);
    const imageHeight = Math.round(rawHeight * dimScale);

    const tx = (-bounds.x + EXPORT_PADDING_PX) * dimScale;
    const ty = (-bounds.y + EXPORT_PADDING_PX) * dimScale;

    const backgroundColor = window.getComputedStyle(
      document.body,
    ).backgroundColor;

    // Pre-inline SVG presentation styles — html-to-image clones SVG subtrees
    // with cloneNode(true) but skips style decoration on SVG children, so
    // CSS-class-driven stroke/fill would be lost in the canvas render.
    const restoreSvgStyles = inlineSvgStyles(viewport);

    try {
      const dataUrl = await toPng(viewport, {
        width: imageWidth,
        height: imageHeight,
        pixelRatio: EXPORT_PIXEL_RATIO,
        backgroundColor,
        filter: (node) => {
          if (node instanceof Element) {
            // Drop the background dot grid — it tiles relative to the live viewport
            // transform and would appear misaligned with our export transform.
            if (
              node instanceof SVGElement &&
              node.classList.contains("react-flow__background")
            )
              return false;
            // Drop elements explicitly tagged as export-only chrome (fast-mode buttons).
            if (node.hasAttribute("data-export-hide")) return false;
          }
          return true;
        },
        style: {
          width: `${imageWidth}px`,
          height: `${imageHeight}px`,
          transform: `translate(${tx}px, ${ty}px) scale(${dimScale})`,
          transformOrigin: "top left",
        },
      });

      const a = document.createElement("a");
      a.setAttribute("download", `${workspaceName ?? "family-tree"}.png`);
      a.setAttribute("href", dataUrl);
      a.click();
    } finally {
      restoreSvgStyles();
    }
  }

  return { exportImage, isExporting };
}
