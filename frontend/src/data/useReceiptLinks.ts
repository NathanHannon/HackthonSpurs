import { useCallback, useEffect, useRef, useState } from "react";
import { getDocumentInventory } from "../api/documentInventory";
import { isReceiptId } from "./receiptRoutes";

const limit = 20;
const excludedLimit = 100;

export interface LocalSavedChecks {
  ids: string[];
  include: (receipt: string) => void;
  forget: (receipt: string) => void;
}

/** Load only well-formed receipt bookmarks from the verified account's own storage key. */
function readLinks(key: string, max = limit): string[] {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(key) ?? "[]");
    return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === "string" && isReceiptId(id)).map(id => id.toLowerCase()).slice(0, max) : [];
  } catch {
    return [];
  }
}

/** Remember verified receipt IDs per account for navigation only. No filenames, content or decisions are stored. */
export function useReceiptLinks(actorId: string, enabled: boolean) {
  const key = "origin-vault:receipt-links:" + actorId;
  const excludedKey = "origin-vault:excluded-receipt-links:" + actorId;
  const [excluded, setExcluded] = useState(() => enabled ? readLinks(excludedKey, excludedLimit) : []);
  const [ids, setIds] = useState(() => enabled ? readLinks(key) : []);
  useEffect(() => {
    // An empty list is saved too, so removing the last receipt survives a reload.
    if (!enabled) return;
    try {
      window.localStorage.setItem(key, JSON.stringify(ids));
      window.localStorage.setItem(excludedKey, JSON.stringify(excluded));
    } catch { /* in-memory navigation still works */ }
  }, [enabled, excluded, excludedKey, ids, key]);
  const recent = useRecentReceipts(enabled && ids.length === 0);
  // An account with nothing saved yet (a new reviewer, a judge) starts from the workspace's latest
  // completed readings instead of an empty page. Receipts this user removed stay out.
  const fallback = recent.filter((id) => !excluded.includes(id));
  const fallbackRef = useRef(fallback);
  fallbackRef.current = fallback;
  /** Explicitly include a verified receipt and clear any earlier local exclusion. */
  const include = useCallback((receipt: string) => {
    if (!isReceiptId(receipt)) return;
    const id = receipt.toLowerCase();
    setExcluded(current => current.includes(id) ? current.filter(entry => entry !== id) : current);
    // The first saved receipt keeps the fallback list beside it, so the page does not shrink to one row.
    setIds(current => {
      const base = current.length ? current : fallbackRef.current;
      return base[0] === id ? base : [id, ...base.filter(entry => entry !== id)].slice(0, limit);
    });
  }, []);
  /** Remember a verified receipt unless the user previously removed it from local checks. */
  const remember = useCallback((receipt: string) => {
    if (!excluded.includes(receipt.toLowerCase())) include(receipt);
  }, [excluded, include]);
  /** Drop a receipt from this browser's list. The server keeps the document; it can be added back. */
  const forget = useCallback((receipt: string) => {
    if (!isReceiptId(receipt)) return;
    const id = receipt.toLowerCase();
    setExcluded(current => [id, ...current.filter(entry => entry !== id)].slice(0, excludedLimit));
    setIds((current) => current.filter((entry) => entry !== id));
  }, []);
  return { ids: ids.length ? ids : fallback, include, remember, forget };
}

/**
 * Load the newest completed receipts in the workspace, used only while the account's own list is empty.
 * @param active - True when a fallback is needed; nothing is requested otherwise.
 */
function useRecentReceipts(active: boolean) {
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    getDocumentInventory(undefined, controller.signal).then((page) => {
      setRecent(page.items.filter((item) => item.state === "Completed" && isReceiptId(item.id))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((item) => item.id.toLowerCase()).slice(0, limit));
    }).catch(() => { /* The page keeps its empty state when the inventory cannot be read. */ });
    return () => controller.abort();
  }, [active]);
  return recent;
}
