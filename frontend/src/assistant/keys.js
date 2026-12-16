/* API keys for hosted models, kept in this browser and never as plain text.
 *
 * Each key is encrypted (AES-GCM) under a key the browser generates once and
 * keeps in IndexedDB as non-extractable: code in this page can use it, but no
 * one can read it out, and what localStorage holds is ciphertext. Only the last
 * four characters stay readable, so the analyst can tell which key is saved.
 * Where the browser cannot store them (some private windows), keys last for
 * this tab only.
 *
 * This keeps keys out of sight of anyone who looks at the browser's storage or
 * copies it. Code running in this page can still use them — it has to, to send
 * them with the analyst's questions. */

import { useSyncExternalStore } from "react";

const STORE = "vdagent.ai-keys";
const DATABASE = "vdagent-secrets";
const SHELF = "keys";
const LOCK = "aes-gcm";

const inTab = new Map();
const listeners = new Set();
let snapshot = null;
let lockPromise = null;

function saved() {
  try {
    return JSON.parse(window.localStorage.getItem(STORE) || "{}");
  } catch {
    return {};
  }
}

function changed() {
  snapshot = null;
  listeners.forEach((listener) => listener());
}

const hintOf = (secret) => (secret.length >= 12 ? secret.slice(-4) : "");
const toBase64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const fromBase64 = (text) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(SHELF);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/* The browser's own encryption key: made on first use, then read back. Two tabs
 * making one at once keep whichever was stored first. */
function lock() {
  lockPromise ||= (async () => {
    const fresh = await window.crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    const database = await openDatabase();
    try {
      return await new Promise((resolve, reject) => {
        const transaction = database.transaction(SHELF, "readwrite");
        const shelf = transaction.objectStore(SHELF);
        const read = shelf.get(LOCK);
        let chosen = null;
        read.onsuccess = () => {
          chosen = read.result || fresh;
          if (!read.result) shelf.put(fresh, LOCK);
        };
        transaction.oncomplete = () => resolve(chosen);
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
      });
    } finally {
      database.close();
    }
  })();
  lockPromise.catch(() => {
    lockPromise = null;
  });
  return lockPromise;
}

/* Save `secret` for `provider`. Returns "browser" when it was stored encrypted,
 * "tab" when this browser cannot store it and it lasts for this tab only. */
export async function saveKey(provider, secret) {
  const value = String(secret || "").trim();
  if (!value) {
    forgetKey(provider);
    return "removed";
  }
  try {
    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    const data = await window.crypto.subtle.encrypt({ name: "AES-GCM", iv }, await lock(), new TextEncoder().encode(value));
    const all = saved();
    all[provider] = { iv: toBase64(iv), data: toBase64(data), hint: hintOf(value) };
    window.localStorage.setItem(STORE, JSON.stringify(all));
    inTab.delete(provider);
    changed();
    return "browser";
  } catch {
    inTab.set(provider, value);
    changed();
    return "tab";
  }
}

/* The key saved for `provider`, or "" when there is none. */
export async function readKey(provider) {
  if (inTab.has(provider)) return inTab.get(provider);
  const item = saved()[provider];
  if (!item) return "";
  try {
    const plain = await window.crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(item.iv) }, await lock(), fromBase64(item.data));
    return new TextDecoder().decode(plain);
  } catch {
    // The browser's encryption key is gone (its site data was cleared): this one can no longer be read.
    forgetKey(provider);
    return "";
  }
}

export function forgetKey(provider) {
  inTab.delete(provider);
  const all = saved();
  if (provider in all) {
    delete all[provider];
    try {
      window.localStorage.setItem(STORE, JSON.stringify(all));
    } catch {
      // Nothing was stored, so there is nothing to remove.
    }
  }
  changed();
}

/* { provider: { hint, tabOnly } } for every saved key, without decrypting any. */
function keysNow() {
  if (snapshot) return snapshot;
  const keys = {};
  for (const [provider, item] of Object.entries(saved())) keys[provider] = { hint: item.hint || "", tabOnly: false };
  for (const [provider, value] of inTab) keys[provider] = { hint: hintOf(value), tabOnly: true };
  snapshot = keys;
  return keys;
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSavedKeys() {
  return useSyncExternalStore(subscribe, keysNow);
}

/* A key saved in another tab shows here too. */
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === STORE) changed();
  });
}
