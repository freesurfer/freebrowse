"use client"

import * as React from "react"
import { X } from "lucide-react"
import { cn } from "@/lib/utils"

interface DialogProps {
  open?: boolean
  onOpenChange?: (open: boolean) => void
  children: React.ReactNode
}

function isElementVisible(el: HTMLElement): boolean {
  for (let cur: HTMLElement | null = el; cur; cur = cur.parentElement) {
    if (
      cur.hidden ||
      cur.getAttribute("aria-hidden") === "true" ||
      cur.classList.contains("lm-mod-hidden")
    ) {
      return false;
    }
    const cs = getComputedStyle(cur);
    if (cs.display === "none" || cs.visibility === "hidden") {
      return false;
    }
  }
  return true;
}

const Dialog = ({ open = false, onOpenChange, children }: DialogProps) => {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const contentWrapperRef = React.useRef<HTMLDivElement>(null);
  const onOpenChangeRef = React.useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;

  React.useEffect(() => {
    if (!open) return;

    const previouslyFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const overlayEl = containerRef.current;
    if (
      overlayEl &&
      isElementVisible(overlayEl) &&
      (!previouslyFocused || !overlayEl.contains(previouslyFocused))
    ) {
      contentWrapperRef.current?.focus({ preventScroll: true });
    }

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const overlay = containerRef.current;
      if (!overlay || !isElementVisible(overlay)) return;

      const root = overlay.closest(".freebrowse-root");
      const active = document.activeElement;
      const visibleDialogs = Array.from(
        document.querySelectorAll<HTMLElement>("[data-freebrowse-dialog='true']"),
      ).filter(isElementVisible);

      if (active && overlay.contains(active)) {
        // Focus is inside this dialog: close only if it is the topmost open
        // dialog within its viewer root (LIFO for stacked dialogs).
        const sameRoot = root
          ? visibleDialogs.filter((d) => d.closest(".freebrowse-root") === root)
          : visibleDialogs;
        if (sameRoot.length > 0 && sameRoot[sameRoot.length - 1] !== overlay) {
          return;
        }
      } else if (root && active && active !== document.body) {
        // Allow focus elsewhere inside this viewer OR on a direct ancestor
        // wrapper (e.g. JupyterLab's `.jp-FreeBrowseWidget`), but when a
        // shared ancestor contains multiple visible viewers, close only the
        // topmost visible dialog under that focused ancestor.
        if (!root.contains(active) && !active.contains(root)) {
          return;
        }
        const underActive = visibleDialogs.filter((d) => {
          const dRoot = d.closest(".freebrowse-root");
          return dRoot ? dRoot.contains(active) || active.contains(dRoot) : false;
        });
        if (underActive.length > 0 && underActive[underActive.length - 1] !== overlay) {
          return;
        }
      } else if (active === document.body) {
        // When focus is on body with multiple visible viewers open, close only
        // the topmost (last in DOM order) visible FreeBrowse dialog.
        if (visibleDialogs.length > 0 && visibleDialogs[visibleDialogs.length - 1] !== overlay) {
          return;
        }
      }

      e.stopPropagation();
      e.stopImmediatePropagation();
      onOpenChangeRef.current?.(false);
    };

    // Escape closes while open. No body-scroll lock: the overlay is confined to
    // the viewer (absolute within `.freebrowse-root`), so the host page's
    // scrolling is none of our business.
    document.addEventListener("keydown", handleEscape);

    return () => {
      document.removeEventListener("keydown", handleEscape);
      if (
        previouslyFocused &&
        previouslyFocused.isConnected &&
        previouslyFocused !== document.body &&
        (!document.activeElement ||
          document.activeElement === document.body ||
          overlayEl?.contains(document.activeElement))
      ) {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      ref={containerRef}
      data-freebrowse-dialog="true"
      className="absolute inset-0 z-50 flex items-center justify-center"
    >
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/50"
        onClick={() => onOpenChange?.(false)}
      />
      {/* Dialog content */}
      <div ref={contentWrapperRef} tabIndex={-1} className="relative outline-none">
        {children}
      </div>
    </div>
  )
}

const DialogContent = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement> & {
    onClose?: () => void
  }
>(({ className, children, onClose, ...props }, ref) => (
  <div
    ref={ref}
    className={cn(
      "relative bg-background border rounded-lg shadow-lg p-6 w-full max-w-lg mx-4",
      "animate-in fade-in-0 zoom-in-95",
      className
    )}
    {...props}
  >
    {onClose && (
      <button
        onClick={onClose}
        className="absolute right-4 top-4 rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
      >
        <X className="h-4 w-4" />
      </button>
    )}
    {children}
  </div>
))
DialogContent.displayName = "DialogContent"

const DialogHeader = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn("flex flex-col space-y-1.5 text-center sm:text-left mb-4", className)}
    {...props}
  />
)

const DialogTitle = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLHeadingElement>
>(({ className, ...props }, ref) => (
  <h2
    ref={ref}
    className={cn("text-lg font-semibold leading-none tracking-tight", className)}
    {...props}
  />
))
DialogTitle.displayName = "DialogTitle"

const DialogDescription = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className, ...props }, ref) => (
  <p
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
))
DialogDescription.displayName = "DialogDescription"

const DialogFooter = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn("flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2 mt-6", className)}
    {...props}
  />
)

export {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
}