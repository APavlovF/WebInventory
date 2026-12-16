// Same backend address the login uses (the visitor API is NOT served by the UI dev server).
// Path mirrors MainFrame's '../../inventoryui/...' import, one level deeper because this file is in /services.
import { BASE_BACKEND_URL } from '../../../inventoryui/src/api';

export interface VisitorRecord {
    id: string;           // Internal unique row ID (UUID) for React keys & local state
    dbId: number;         // C# database primary key (0 = not yet in DB)
    visitorId: string;    // Optional badge / visitor ID number
    arrival: string;      // "YYYY-MM-DDTHH:mm"
    name: string;         // Mandatory
    rank: string;         // Optional
    destination: string;  // Optional
    notes: string;        // Optional, max 250 chars
    departure: string;    // "HH:mm" or ""
    synced: boolean;      // false while waiting to reach C# backend
    updatedAt: number;
}

interface BackendVisitorDto {
    id: number;
    badge: string;
    dateIn: string;
    dateOut: string;
    destination: string;
    name: string;
    note: string;
    role: string;
}

// Demo mode keeps the legacy key. Each logged-in user gets their own key, so queues never mix.
const DEMO_STORAGE_KEY = 'gatelog_visitors_v1';

const API_BASE = `${BASE_BACKEND_URL}/api/visitor`;
// The API speaks UTC only. "Z" makes ASP.NET read it as DateTimeKind.Utc, which Npgsql requires.
const DEFAULT_CSHARP_DATE = '0001-01-01T00:00:00Z';
const REQUEST_TIMEOUT_MS = 15_000;

/** How often pending (unsynced) records are retried while the user is logged in. */
export const SYNC_RETRY_MS = 60_000;

/**
 * Single source of truth for "is this a real session or demo mode?".
 * Same key MainFrame uses. Demo mode = no network calls at all.
 */
export function isLoggedIn(): boolean {
    return Boolean(localStorage.getItem('authToken'));
}

export const SESSION_EXPIRED_EVENT = 'visitors:unauthorized';

function currentUserId(): string | null {
    if (!isLoggedIn()) return null;
    return localStorage.getItem('authUser') || 'unknown';
}

/** Storage bucket for whoever is active right now: demo, or the logged-in user. */
function storageKey(): string {
    const user = currentUserId();
    return user ? `${DEMO_STORAGE_KEY}:user:${user}` : DEMO_STORAGE_KEY;
}

export function formatDisplayDate(isoDateStr: string): string {
    const [y, m, d] = isoDateStr.split('-').map(Number);
    if (!y || !m || !d) return isoDateStr;

    return new Date(y, m - 1, d).toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
    });
}

class HttpError extends Error {
    status: number;
    constructor(status: number) {
        super(`HTTP ${status}`);
        this.status = status;
    }
}

/** Server rejected our credentials: let MainFrame sign the user out (their pending records stay stored). */
function handleUnauthorized(): void {
    window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
}

function authHeaders(): Record<string, string> {
    const token = localStorage.getItem('authToken');
    return token ? { Authorization: `Bearer ${token}` } : {};
}

/* ------------------------------------------------------------------ */
/* Time zones: UI = local time, API/DB = UTC                           */
/* ------------------------------------------------------------------ */

const pad2 = (n: number) => String(n).padStart(2, '0');

/** "YYYY-MM-DDTHH:mm" (user's local time) -> UTC ISO string like "2026-12-15T16:05:00.000Z". */
function localToUtcIso(local: string): string {
    const d = new Date(local); // date-time without offset is parsed as LOCAL time
    return (Number.isNaN(d.getTime()) ? new Date() : d).toISOString();
}

/** UTC ISO string from the server -> "YYYY-MM-DDTHH:mm" in the user's local time. */
function utcIsoToLocal(iso: string): string {
    // If the server ever sends a date without a zone, it is still UTC: add the Z so JS doesn't treat it as local
    const withZone = /[zZ]$|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`;
    const d = new Date(withZone);
    if (Number.isNaN(d.getTime())) return '';
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/* ------------------------------------------------------------------ */
/* Mapping                                                             */
/* ------------------------------------------------------------------ */

function toBackendDto(record: VisitorRecord): BackendVisitorDto {
    const datePart = record.arrival.split('T')[0]; // local date of arrival
    const dateOut =
        record.departure && datePart
            ? localToUtcIso(`${datePart}T${record.departure}`)
            : DEFAULT_CSHARP_DATE; // Matches `visitor.DateOut != default` in C#

    return {
        id: record.dbId ?? 0,
        badge: record.visitorId === '—' ? '' : record.visitorId,
        dateIn: localToUtcIso(record.arrival),
        dateOut,
        destination: record.destination === '—' ? '' : record.destination,
        name: record.name,
        note: record.notes,
        role: record.rank === '—' ? '' : record.rank,
    };
}

function fromBackendDto(dto: BackendVisitorDto, existingLocalId?: string): VisitorRecord {
    const dateIn = dto.dateIn ? utcIsoToLocal(dto.dateIn) : '';
    const isDefaultOut = !dto.dateOut || dto.dateOut.startsWith('0001-01-01');
    const dateOutTime = !isDefaultOut ? utcIsoToLocal(dto.dateOut).slice(11, 16) : '';

    return {
        id: existingLocalId ?? crypto.randomUUID(),
        dbId: dto.id,
        visitorId: dto.badge ?? '',
        arrival: dateIn,
        name: dto.name ?? '',
        rank: dto.role || '—',
        destination: dto.destination || '—',
        notes: dto.note ?? '',
        departure: dateOutTime,
        synced: true,
        updatedAt: Date.now(),
    };
}

/* ------------------------------------------------------------------ */
/* Local storage                                                       */
/* ------------------------------------------------------------------ */

export function loadLocalVisitors(key: string = storageKey()): VisitorRecord[] {
    try {
        const raw = localStorage.getItem(key);
        if (!raw) return [];
        const parsed = JSON.parse(raw) as Partial<VisitorRecord>[];
        return parsed.map((item) => ({
            id: item.id ?? crypto.randomUUID(),
            dbId: item.dbId ?? 0,
            visitorId: item.visitorId ?? '',
            arrival: item.arrival ?? '',
            name: item.name ?? '',
            rank: item.rank ?? '—',
            destination: item.destination ?? '—',
            notes: item.notes ?? '',
            departure: item.departure ?? '',
            synced: Boolean(item.synced),
            updatedAt: item.updatedAt ?? 0,
        }));
    } catch {
        return [];
    }
}

export function saveLocalVisitors(records: VisitorRecord[], key: string = storageKey()): void {
    try {
        localStorage.setItem(key, JSON.stringify(records));
    } catch {
        // Ignore storage quota errors
    }
}

/** Wipes demo-mode records. Call on login so the real user never inherits demo data. */
export function clearDemoVisitors(): void {
    try {
        localStorage.removeItem(DEMO_STORAGE_KEY);
    } catch {
        // ignore
    }
}

/**
 * Call on sign-out BEFORE removing authToken/authUser (it needs to know whose storage this is).
 * No pending records -> this user's storage is deleted. Otherwise only the pending ones are kept,
 * and they are pushed the next time this same user logs in.
 */
export function finishUserSession(): void {
    const key = storageKey();
    if (key === DEMO_STORAGE_KEY) return;
    const pending = loadLocalVisitors(key).filter((r) => !r.synced);
    try {
        if (pending.length === 0) localStorage.removeItem(key);
        else saveLocalVisitors(pending, key);
    } catch {
        // ignore
    }
}

export function countPendingVisitors(): number {
    return loadLocalVisitors().filter((r) => !r.synced).length;
}

/* ------------------------------------------------------------------ */
/* Network (all calls are serialized through one queue)                */
/* ------------------------------------------------------------------ */

/**
 * Serializing flush/pull prevents the classic duplicate-row bug: two overlapping
 * requests both POSTing the same record while its dbId is still 0.
 */
let queue: Promise<unknown> = Promise.resolve();
function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = queue.then(task, task);
    queue = run.catch(() => undefined);
    return run;
}

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
        return await fetch(url, { ...init, signal: controller.signal });
    } finally {
        clearTimeout(timer);
    }
}

/** POST /api/visitor/in — returns saved DTOs in the same order, or null on any failure. */
async function sendRecordsToBackend(records: VisitorRecord[]): Promise<BackendVisitorDto[] | null> {
    if (!isLoggedIn() || !navigator.onLine || records.length === 0) return null;
    try {
        const res = await fetchWithTimeout(`${API_BASE}/in`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...authHeaders() },
            body: JSON.stringify(records.map(toBackendDto)),
        });
        if (res.status === 401) {
            handleUnauthorized();
            return null;
        }
        if (!res.ok) return null;
        return (await res.json()) as BackendVisitorDto[];
    } catch {
        return null;
    }
}

async function flushOnce(onRecordsUpdated: (records: VisitorRecord[]) => void): Promise<void> {
    if (!isLoggedIn() || !navigator.onLine) return;

    const key = storageKey(); // whose storage this request belongs to
    const sent = loadLocalVisitors(key).filter((r) => !r.synced);
    if (sent.length === 0) return;

    const savedDtos = await sendRecordsToBackend(sent);
    if (!savedDtos) return;

    // ASP.NET preserves list order, so savedDtos[i] corresponds to sent[i]
    const sentById = new Map(sent.map((r, i) => [r.id, { snapshot: r, dbId: savedDtos[i]?.id ?? 0 }]));

    const updated = loadLocalVisitors(key).map((r) => {
        const hit = sentById.get(r.id);
        if (!hit) return r;
        return {
            ...r,
            dbId: hit.dbId || r.dbId, // always keep the DB id, even if the row was edited meanwhile
            // only mark synced if nothing changed while the request was in flight;
            // otherwise it stays queued and goes out again with the right dbId
            synced: r.updatedAt === hit.snapshot.updatedAt,
        };
    });

    if (key === storageKey()) {
        saveLocalVisitors(updated, key);
        onRecordsUpdated(updated);
    } else {
        // The user signed out while the request was running: record the result in THEIR storage
        // (so nothing gets re-sent as a duplicate), keep only what is still pending, touch no UI.
        const stillPending = updated.filter((r) => !r.synced);
        if (stillPending.length === 0) localStorage.removeItem(key);
        else saveLocalVisitors(stillPending, key);
    }
}

function todayStr(): string {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Replaces local cache with today's DB records, keeping unsynced local edits. */
async function pullTodayOnce(onRecordsUpdated: (records: VisitorRecord[]) => void): Promise<void> {
    if (!isLoggedIn() || !navigator.onLine) return;

    const key = storageKey();
    const today = todayStr();

    let remote: VisitorRecord[];
    try {
        remote = await fetchVisitorsByDateRange(`${today}T00:00:00`, `${today}T23:59:59`);
    } catch (err) {
        if (err instanceof HttpError && err.status === 401) handleUnauthorized();
        return; // offline / server down / unauthorized: keep what we have
    }
    if (key !== storageKey()) return; // user changed while we were waiting: discard

    const local = loadLocalVisitors();
    const localByDbId = new Map(local.filter((r) => r.dbId).map((r) => [r.dbId, r]));
    const pending = local.filter((r) => !r.synced);
    const pendingDbIds = new Set(pending.map((r) => r.dbId).filter(Boolean));

    const fromServer = remote
        .filter((r) => !pendingDbIds.has(r.dbId)) // a local unsynced edit wins over the server copy
        .map((r) => ({ ...r, id: localByDbId.get(r.dbId)?.id ?? r.id })); // keep stable React keys

    const merged = [...fromServer, ...pending];
    saveLocalVisitors(merged, key);
    onRecordsUpdated(merged);
}

/** Push pending records (background-safe, never throws). */
export function flushPendingVisitors(
    onRecordsUpdated: (records: VisitorRecord[]) => void
): Promise<void> {
    return enqueue(() => flushOnce(onRecordsUpdated)).catch(() => undefined);
}

/** Push pending records, then refresh today's records from the DB. Use on login / reconnect. */
export function syncWithBackend(
    onRecordsUpdated: (records: VisitorRecord[]) => void
): Promise<void> {
    return enqueue(async () => {
        await flushOnce(onRecordsUpdated);
        await pullTodayOnce(onRecordsUpdated);
    }).catch(() => undefined);
}

/* ------------------------------------------------------------------ */
/* Public write API                                                    */
/* ------------------------------------------------------------------ */

export async function upsertAndSyncVisitor(
    record: Omit<VisitorRecord, 'updatedAt' | 'dbId'> & { dbId?: number; updatedAt?: number },
    onRecordsUpdated: (records: VisitorRecord[]) => void
): Promise<void> {
    const current = loadLocalVisitors();
    const existing = current.find((r) => r.id === record.id);

    const stamped: VisitorRecord = {
        ...record,
        dbId: record.dbId || existing?.dbId || 0, // never lose a known DB id
        synced: false,
        updatedAt: Math.max(Date.now(), (existing?.updatedAt ?? 0) + 1),
    };

    const optimisticList = existing
        ? current.map((r) => (r.id === stamped.id ? stamped : r))
        : [...current, stamped];

    saveLocalVisitors(optimisticList);
    onRecordsUpdated(optimisticList);

    // Fire-and-forget from the UI's point of view (callers use `void`); no-op in demo mode.
    await flushPendingVisitors(onRecordsUpdated);
}

export async function closeDayForOpenVisitors(
    targetDate: string, // "YYYY-MM-DD"
    closingTime: string, // e.g. "18:00"
    onRecordsUpdated: (records: VisitorRecord[]) => void
): Promise<void> {
    const current = loadLocalVisitors();
    const updated = current.map((r) => {
        const isSameDay = r.arrival.startsWith(targetDate);
        const isStillInside = !r.departure;

        if (isSameDay && isStillInside) {
            return {
                ...r,
                departure: closingTime,
                synced: false,
                updatedAt: Math.max(Date.now(), r.updatedAt + 1),
            };
        }
        return r;
    });

    saveLocalVisitors(updated);
    onRecordsUpdated(updated);

    // Attempt immediate sync; if offline, it stays queued for the next retry
    await flushPendingVisitors(onRecordsUpdated);
}

export async function fetchVisitorsByDateRange(
    from?: string, // e.g. "2026-12-01T00:00:00"
    to?: string    // e.g. "2026-12-31T23:59:59"
): Promise<VisitorRecord[]> {
    const params = new URLSearchParams();
    // Callers pass LOCAL times; the API wants UTC
    if (from) params.append('from', localToUtcIso(from));
    if (to) params.append('to', localToUtcIso(to));

    const queryString = params.toString();
    const url = `${API_BASE}/get${queryString ? `?${queryString}` : ''}`;

    const res = await fetchWithTimeout(url, {
        method: 'POST',
        headers: authHeaders(),
    });

    if (!res.ok) {
        throw new HttpError(res.status);
    }

    const data = (await res.json()) as BackendVisitorDto[];
    return data.map((dto) => fromBackendDto(dto));
}

export type ExportFormat = 'csv' | 'excel';

export async function exportVisitors(
    format: ExportFormat,
    from?: string,
    to?: string
): Promise<void> {
    const params = new URLSearchParams();
    if (from) params.append('from', from);
    if (to) params.append('to', to);

    const query = params.toString();
    // Uses the exact same API_BASE as fetchVisitorsByDateRange (e.g. ".../api/visitor")
    const url = `${API_BASE}/export/${format}${query ? `?${query}` : ''}`;

    const token = localStorage.getItem('authToken');
    const headers: HeadersInit = {};
    if (token) {
        headers['Authorization'] = `Bearer ${token}`;
    }

    const res = await fetch(url, {
        method: 'POST',
        headers,
    });

    if (!res.ok) {
        throw new Error(`Export failed (${res.status})`);
    }

    const blob = await res.blob();
    const fallbackName = `visitors_${from?.slice(0, 10) || 'all'}_to_${to?.slice(0, 10) || 'now'}.${format === 'csv' ? 'csv' : 'xlsx'}`;
    const disposition = res.headers.get('content-disposition');
    const match = disposition?.match(/filename[^;=\n]*=((['"]).*?\2|[^;\n]*)/i);
    const filename = match?.[1]?.replace(/['"]/g, '') || fallbackName;

    const downloadUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(downloadUrl);
}