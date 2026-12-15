import { useCallback, useRef, useState } from "react";

export interface Notice {
  id: number;
  kind: "success" | "error";
  text: string;
}

export function useNotices(visibleForMs = 6000) {
  const [notices, setNotices] = useState<Notice[]>([]);
  const lastId = useRef(0);

  const dismiss = useCallback((id: number) => setNotices((all) => all.filter((notice) => notice.id !== id)), []);

  const notify = useCallback(
    (kind: Notice["kind"], text: string) => {
      const id = ++lastId.current;
      setNotices((all) => [...all.slice(-3), { id, kind, text }]);
      setTimeout(() => dismiss(id), visibleForMs);
    },
    [dismiss, visibleForMs],
  );

  return { notices, notify, dismiss };
}

export function Notices({ notices, onDismiss }: { notices: readonly Notice[]; onDismiss: (id: number) => void }) {
  return (
    <div className="notices">
      {notices.map((notice) => (
        <div key={notice.id} className={`notice ${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"}>
          <span>{notice.text}</span>
          <button type="button" aria-label="Dismiss" onClick={() => onDismiss(notice.id)}>
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
