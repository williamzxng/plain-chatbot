import { useId, useRef, useState } from "react";

type Props = {
  title: string; active: boolean; disabled: boolean;
  onOpen: () => void; onRename: (title: string) => void; onDelete: () => void;
};

export default function ChatRow({title, active, disabled, onOpen, onRename, onDelete}: Props) {
  const menuId = useId();
  const menu = useRef<HTMLDivElement>(null);
  const [edit, setEdit] = useState<string | null>(null);

  if (edit !== null) return <form className="flex gap-1 p-1" onSubmit={e => {
    e.preventDefault();
    if (!disabled) onRename(edit.trim());
    setEdit(null);
  }}>
    <input autoFocus aria-label="Chat title" maxLength={100} value={edit} disabled={disabled}
      onFocus={e => e.target.select()} onChange={e => setEdit(e.target.value)}
      onKeyDown={e => { if (e.key === "Escape") setEdit(null); }}
      className="min-w-0 flex-1 rounded-md border bg-white px-2 text-sm" />
    <button disabled={disabled} className="rounded-md bg-teal-800 px-2 py-2 text-xs text-white">Save</button>
    <button type="button" aria-label="Cancel rename" onClick={() => setEdit(null)} className="px-1">×</button>
  </form>;

  return <div className={`chat-row flex items-center rounded-lg ${active ? "bg-teal-100 text-teal-950" : "hover:bg-stone-200"}`}>
    <button type="button" title={title} disabled={disabled} aria-current={active ? "page" : undefined}
      onClick={onOpen} className="min-w-0 flex-1 truncate rounded-lg px-3 py-2 text-left text-sm aria-[current=page]:font-semibold">{title}</button>
    <button type="button" aria-label={`Actions for ${title}`} disabled={disabled} popoverTarget={menuId}
      className="chat-more mr-1 grid size-9 place-items-center rounded-md font-bold hover:bg-black/10"
      onClick={e => {
        const rect = e.currentTarget.getBoundingClientRect();
        if (menu.current) {
          menu.current.style.left = Math.max(4, rect.right - 144) + "px";
          menu.current.style.top = (rect.bottom + 90 < window.innerHeight ? rect.bottom + 2 : rect.top - 86) + "px";
        }
      }}>···</button>
    <div id={menuId} ref={menu} popover="auto" className="fixed m-0 w-36 rounded-lg border border-stone-200 bg-white p-1 text-sm shadow-lg">
      <button type="button" disabled={disabled} onClick={() => { menu.current?.hidePopover(); setEdit(title); }}
        className="block w-full rounded-md px-3 py-2 text-left hover:bg-stone-100">Rename</button>
      <button type="button" disabled={disabled} onClick={() => { menu.current?.hidePopover(); onDelete(); }}
        className="block w-full rounded-md px-3 py-2 text-left text-red-700 hover:bg-red-50">Delete chat</button>
    </div>
  </div>;
}
