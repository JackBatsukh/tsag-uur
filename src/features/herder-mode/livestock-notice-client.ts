"use client";

import { useSyncExternalStore } from "react";

import type { NoticeProgress, NoticeView } from "./livestock-notice";

/**
 * The browser side of missing-livestock notices. The owner's secret stays on
 * this phone; only it can mark the animals as found.
 */
const NOTICE_KEY = "tsag-uur-herder-v2-notice";
const CHANGE_EVENT = "tsag-uur-notice-change";
const TOKEN_HEADER = "X-Notice-Token";

export interface OwnNotice {
  readonly id: string;
  readonly token: string;
  /** The estimate it was sent for; another key means the zone changed. */
  readonly zoneKey: string;
  readonly phone: string;
  /** Animals found or notice ended; only the phone is kept for next time. */
  readonly closed: boolean;
}

let cachedRaw: string | null = null;
let cachedValue: OwnNotice | null = null;

function read(): OwnNotice | null {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(NOTICE_KEY);
  } catch {
    return cachedValue;
  }
  if (raw === cachedRaw) return cachedValue;
  cachedRaw = raw;
  try {
    const value = JSON.parse(raw ?? "null") as Partial<OwnNotice> | null;
    cachedValue = value && typeof value.id === "string" && typeof value.token === "string"
      ? { id: value.id, token: value.token, zoneKey: String(value.zoneKey ?? ""), phone: String(value.phone ?? ""), closed: value.closed === true }
      : null;
  } catch {
    cachedValue = null;
  }
  return cachedValue;
}

export function saveOwnNotice(notice: OwnNotice): void {
  try {
    window.localStorage.setItem(NOTICE_KEY, JSON.stringify(notice));
  } catch {
    // Storage blocked: usable until the page closes.
    cachedValue = notice;
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(callback: () => void): () => void {
  window.addEventListener("storage", callback);
  window.addEventListener(CHANGE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(CHANGE_EVENT, callback);
  };
}

export function useOwnNotice(): OwnNotice | null {
  return useSyncExternalStore(subscribe, read, () => null);
}

async function answer<Body>(response: Response): Promise<Body> {
  const body = await response.json().catch(() => ({})) as Body & { error?: string };
  if (!response.ok) throw new Error(body.error ?? "Илгээж чадсангүй. Дараа дахин оролдоно уу.");
  return body;
}

/** This phone's own push address, so the owner is not told about their own animals. */
async function ownEndpoint(): Promise<string | undefined> {
  try {
    const registration = await navigator.serviceWorker?.getRegistration("/");
    return (await registration?.pushManager?.getSubscription())?.endpoint;
  } catch {
    return undefined;
  }
}

export async function sendNotice(body: Record<string, unknown>): Promise<{ id: string; token: string }> {
  return answer(await fetch("/api/livestock-notice", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, endpoint: await ownEndpoint() }),
  }));
}

export async function closeOwnNotice(notice: OwnNotice): Promise<void> {
  await answer(await fetch("/api/livestock-notice", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: notice.id, token: notice.token }),
  }));
}

export async function fetchProgress(notice: OwnNotice, signal: AbortSignal): Promise<NoticeProgress> {
  return answer(await fetch(`/api/livestock-notice?id=${notice.id}`, { headers: { [TOKEN_HEADER]: notice.token }, cache: "no-store", signal }));
}

export async function fetchNotice(id: string, signal: AbortSignal): Promise<NoticeView> {
  return answer(await fetch(`/api/livestock-notice?id=${encodeURIComponent(id)}`, { cache: "no-store", signal }));
}

/** Searches near this phone it was told about and that are still going on. */
export async function fetchReceivedNotices(signal: AbortSignal): Promise<readonly { id: string; createdAt: string }[]> {
  const endpoint = await ownEndpoint();
  if (!endpoint) return [];
  const body = await answer<{ notices?: { id: string; createdAt: string }[] }>(await fetch("/api/livestock-notice/received", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ endpoint }),
    signal,
  }));
  return body.notices ?? [];
}
