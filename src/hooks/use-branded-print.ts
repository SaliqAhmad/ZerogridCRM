import { useRef, useState } from "react";

export function useBrandedPrint() {
  const [printing, setPrinting] = useState(false);
  const [printError, setPrintError] = useState("");
  const inFlight = useRef(false);
  const print = async (
    kind: "quote" | "agreement" | HTMLElement = "agreement",
    title = "ZeroGrid document",
  ) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setPrinting(true);
    setPrintError("");
    let frame: HTMLIFrameElement | undefined;
    try {
      // Print only the requested document, never the app shell or injected overlays.
      const source =
        typeof kind === "string"
          ? document.querySelector<HTMLElement>(
              kind === "quote" ? ".quote-document" : ".brand-document:not(.quote-document)",
            )
          : kind;
      if (!source) throw new Error("Document missing");
      frame = document.createElement("iframe");
      frame.className = "document-print-frame";
      frame.title = "ZeroGrid print document";
      document.body.append(frame);
      const target = frame.contentDocument;
      const printWindow = frame.contentWindow;
      if (!target || !printWindow) throw new Error("Print window unavailable");
      target.open();
      target.write(
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>ZeroGrid document</title></head><body class="document-print-body"></body></html>',
      );
      target.close();
      target.title = title;
      const styles = Array.from(document.querySelectorAll('style, link[rel="stylesheet"]')).map(
        (node) => node.cloneNode(true),
      );
      const loaded = styles.map(
        (node) =>
          new Promise<void>((resolve, reject) => {
            if (node instanceof HTMLLinkElement) {
              node.addEventListener("load", () => resolve(), { once: true });
              node.addEventListener("error", () => reject(new Error("Styles unavailable")), {
                once: true,
              });
            } else resolve();
          }),
      );
      styles.forEach((node) => target.head.append(node));
      target.body.append(source.cloneNode(true));
      await Promise.all(loaded);
      await target.fonts.ready;
      await Promise.all(Array.from(target.images).map((img) => img.decode()));
      await new Promise<void>((resolve) =>
        printWindow.requestAnimationFrame(() => printWindow.requestAnimationFrame(() => resolve())),
      );
      const printedFrame = frame;
      printWindow.addEventListener("afterprint", () => printedFrame.remove(), { once: true });
      // Some browsers do not dispatch afterprint; keep the frame alive while preview opens.
      window.setTimeout(() => printedFrame.remove(), 300_000);
      printWindow.focus();
      printWindow.print();
    } catch {
      frame?.remove();
      setPrintError("The document couldn’t be prepared. Check your connection and try again.");
    } finally {
      window.setTimeout(() => {
        inFlight.current = false;
        setPrinting(false);
      }, 800);
    }
  };
  return { print, printing, printError };
}
