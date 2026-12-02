import { Plus, Spline } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AddNodeMenu, type AddableKind } from "./AddNodeMenu";

/** 鼠标从 + 移到面板途中会经过空隙：留一段宽限期，避免面板提前消失 */
const CLOSE_DELAY_MS = 150;

/** 画布左侧浮动栏：+ 添加节点（hover 弹出类型面板）、连线工具（本期置灰） */
export function NodePalette({ onPick }: { onPick: (kind: AddableKind) => void }) {
  const [open, setOpen] = useState(false);
  const closeTimer = useRef<number | null>(null);

  function openMenu() {
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
    setOpen(true);
  }

  function scheduleClose() {
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = null;
      setOpen(false);
    }, CLOSE_DELAY_MS);
  }

  useEffect(() => {
    return () => {
      if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    };
  }, []);

  return (
    <div className="absolute top-1/2 left-6 z-20 -translate-y-1/2">
      <div className="relative" onMouseEnter={openMenu} onMouseLeave={scheduleClose}>
        <button
          type="button"
          aria-label="添加节点"
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen(true)}
          className="grid h-10 w-10 place-items-center rounded-full border border-[#2a2b2f] bg-[#1b1b1d] text-zinc-300 shadow-lg transition-colors hover:border-[#3a3b3f] hover:text-white"
        >
          <Plus size={18} />
        </button>
        {open ? (
          // pl-3 而不是 ml-3：让 12px 空隙也算在面板的命中区域里，
          // 鼠标斜向移入时不会先触发外层 mouseleave 把面板关掉
          <div className="absolute top-0 left-full pl-3">
            <AddNodeMenu
              onPick={(kind) => {
                onPick(kind);
                setOpen(false);
              }}
            />
          </div>
        ) : null}
      </div>

      <button
        type="button"
        disabled
        title="连线工具（即将上线）"
        className="mt-3 grid h-10 w-10 cursor-not-allowed place-items-center rounded-full border border-[#2a2b2f] bg-[#1b1b1d] text-zinc-600"
      >
        <Spline size={16} />
      </button>
    </div>
  );
}
