export interface VisitorRecord {
    id: string;           // Internal unique row ID (UUID)
    visitorId: string;    // Optional badge / visitor ID number entered by user
    arrival: string;      // "YYYY-MM-DDTHH:mm"
    name: string;         // Mandatory
    rank: string;         // Optional
    destination: string;  // Optional
    notes: string;        // Optional, max 250 chars
    departure: string;    // "HH:mm" or ""
    synced: boolean;      // false while waiting to reach C# backend
    updatedAt: number;
}

const STORAGE_KEY = 'gatelog_visitors_v1';
const API_BASE = '/api/visitors';

export function loadLocalVisitors(): VisitorRecord[] {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw) as Partial<VisitorRecord>[];
        return parsed.map((item) => ({
            id: item.id ?? crypto.randomUUID(),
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

export function saveLocalVisitors(records: VisitorRecord[]): void {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
    } catch {
        // Ignore storage quota errors
    }
}

async function sendRecordToBackend(record: VisitorRecord): Promise<boolean> {
    if (!navigator.onLine) return false;
    try {
        const res = await fetch(`${API_BASE}/sync`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(record),
        });
        return res.ok;
    } catch {
        return false;
    }
}

export async function upsertAndSyncVisitor(
    record: Omit<VisitorRecord, 'updatedAt'> & { updatedAt?: number },
    onRecordsUpdated: (records: VisitorRecord[]) => void
): Promise<void> {
    const stamped: VisitorRecord = {
        ...record,
        synced: false,
        updatedAt: Date.now(),
    };

    const current = loadLocalVisitors();
    const exists = current.some((r) => r.id === stamped.id);
    const optimisticList = exists
        ? current.map((r) => (r.id === stamped.id ? stamped : r))
        : [...current, stamped];

    saveLocalVisitors(optimisticList);
    onRecordsUpdated(optimisticList);

    const ok = await sendRecordToBackend(stamped);
    if (ok) {
        const confirmedList = loadLocalVisitors().map((r) =>
            r.id === stamped.id && r.updatedAt === stamped.updatedAt
                ? { ...r, synced: true }
                : r
        );
        saveLocalVisitors(confirmedList);
        onRecordsUpdated(confirmedList);
    }
}

export async function flushPendingVisitors(
    onRecordsUpdated: (records: VisitorRecord[]) => void
): Promise<void> {
    if (!navigator.onLine) return;

    const current = loadLocalVisitors();
    const pending = current.filter((r) => !r.synced);
    if (pending.length === 0) return;

    const syncedIds = new Set<string>();
    for (const item of pending) {
        const ok = await sendRecordToBackend(item);
        if (ok) syncedIds.add(item.id);
    }

    if (syncedIds.size > 0) {
        const updated = loadLocalVisitors().map((r) =>
            syncedIds.has(r.id) ? { ...r, synced: true } : r
        );
        saveLocalVisitors(updated);
        onRecordsUpdated(updated);
    }
}
