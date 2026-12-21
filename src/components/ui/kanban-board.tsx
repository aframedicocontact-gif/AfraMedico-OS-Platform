import { useEffect, useRef, useState, type HTMLAttributes, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "../../lib/utils";

const SCROLLBAR_CLASSES =
  "[scrollbar-color:theme(colors.emerald.700)_theme(colors.emerald.50)] [scrollbar-width:thin]";

// Board with a second horizontal scrollbar above the columns, kept in sync with
// the bottom one, plus left/right buttons and a hint when more columns are off-screen.
export function KanbanBoard({ className, children, ...props }: HTMLAttributes<HTMLDivElement>) {
  const topRef = useRef<HTMLDivElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const driver = useRef<HTMLDivElement | null>(null);
  const driverTimer = useRef<number | undefined>(undefined);
  const [contentWidth, setContentWidth] = useState(0);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  function updateState() {
    const board = boardRef.current;
    if (!board) return;
    // Match the top bar's scroll range to the board's, even though the top bar is narrower.
    const topWidth = topRef.current?.clientWidth ?? board.clientWidth;
    setContentWidth(board.scrollWidth - board.clientWidth + topWidth);
    setCanLeft(board.scrollLeft > 4);
    setCanRight(board.scrollLeft + board.clientWidth < board.scrollWidth - 4);
  }

  useEffect(() => {
    const board = boardRef.current;
    if (!board) return;
    updateState();
    const observer = new ResizeObserver(updateState);
    observer.observe(board);
    if (board.firstElementChild) observer.observe(board.firstElementChild);
    return () => observer.disconnect();
  }, []);

  const overflowing = canLeft || canRight;

  // The top bar only mounts once overflow is detected; re-measure so its range matches.
  useEffect(() => {
    if (overflowing) updateState();
  }, [overflowing]);

  function mirror(from: HTMLDivElement | null, to: HTMLDivElement | null) {
    if (!from || !to) return;
    // Only the element the user (or a button) is scrolling drives the other one;
    // echo events from the mirrored element are ignored so smooth scrolling isn't cancelled.
    if (driver.current && driver.current !== from) return;
    driver.current = from;
    window.clearTimeout(driverTimer.current);
    driverTimer.current = window.setTimeout(() => {
      driver.current = null;
    }, 150);
    to.scrollLeft = from.scrollLeft;
    updateState();
  }

  function scrollByPage(direction: 1 | -1) {
    const board = boardRef.current;
    if (!board) return;
    driver.current = board;
    board.scrollBy({ left: direction * Math.max(300, board.clientWidth * 0.8), behavior: "smooth" });
  }

  return (
    <div className="space-y-2">
      {overflowing ? (
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="Scroll left"
            disabled={!canLeft}
            onClick={() => scrollByPage(-1)}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-emerald-200 bg-white text-emerald-800 shadow-sm disabled:opacity-30"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <div
            ref={topRef}
            onScroll={() => mirror(topRef.current, boardRef.current)}
            className={cn("h-4 flex-1 overflow-x-auto overflow-y-hidden", SCROLLBAR_CLASSES)}
          >
            <div style={{ width: contentWidth, height: 1 }} />
          </div>
          <button
            type="button"
            aria-label="Scroll right"
            disabled={!canRight}
            onClick={() => scrollByPage(1)}
            className="flex h-7 shrink-0 items-center gap-1 rounded-full border border-emerald-200 bg-white px-2 text-xs font-medium text-emerald-800 shadow-sm disabled:opacity-30"
          >
            {canRight ? <span>More stages</span> : null}
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      ) : null}
      <div
        ref={boardRef}
        onScroll={() => mirror(boardRef.current, topRef.current)}
        className={cn("overflow-x-auto overflow-y-hidden pb-4", SCROLLBAR_CLASSES, className)}
        {...props}
      >
        {children}
      </div>
    </div>
  );
}

export function KanbanColumns({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("flex min-w-max items-start gap-4 pr-4", className)}
      {...props}
    />
  );
}

export function KanbanColumn({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={cn("w-[280px] shrink-0 sm:w-[300px]", className)}>{children}</div>;
}
