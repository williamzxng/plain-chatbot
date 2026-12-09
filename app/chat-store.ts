import {automaticTitle} from "./chat-title";
import {savedModel} from "./model-settings";
export const prefix = "plain-chat.v1.chat.";
export type ChatItem = {id:string; title:string; modifiedAt:number};
export function readChat(id:string) {
  const chat = JSON.parse(localStorage.getItem(prefix + id) ?? "null");
  if (!chat || !Array.isArray(chat.turns) || !savedModel(chat.model)) throw new Error("Invalid saved chat.");
  return chat;
}

let snapshot: {list:ChatItem[]; notice:string} = {list:[], notice:""};
const listeners = new Set<() => void>();
export function refreshChats(notice = "") {
  const list: ChatItem[] = [];
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix)) continue;
      try {
        const id = key.slice(prefix.length);
        const chat = readChat(id);
        list.push({id, title:chat.customTitle || automaticTitle(chat.turns), modifiedAt:Number(chat.modifiedAt) || 0});
      } catch { continue; }
    }
  } catch { notice = "Browser storage is unavailable."; }
  list.sort((a,b) => b.modifiedAt-a.modifiedAt || a.id.localeCompare(b.id));
  snapshot = {list,notice};
  for (const fn of listeners) fn();
}
export function getChats() { return snapshot; }
export function subscribeChats(fn:() => void) {
  listeners.add(fn);
  const onStorage = (event:StorageEvent) => { if (!event.key || event.key.startsWith(prefix)) refreshChats(); };
  window.addEventListener("storage",onStorage);
  return () => { listeners.delete(fn); window.removeEventListener("storage",onStorage); };
}
export function initialChat() {
  try {
    const active = localStorage.getItem("plain-chat.v1.active");
    const id = active && localStorage.getItem(prefix+active) ? active :
      Object.keys(localStorage).find(key => key.startsWith(prefix))?.slice(prefix.length);
    if (id) return {id, chat:readChat(id)};
  } catch { /* Start an in-memory chat when storage is unavailable. */ }
  return {id:crypto.randomUUID(), chat:null};
}

export function renameSavedChat(id: string, name: string) {
  const chat = readChat(id);
  localStorage.setItem(prefix + id, JSON.stringify({...chat, customTitle:name,
    title:name || automaticTitle(chat.turns), modifiedAt:Date.now()}));
  refreshChats();
}
