import { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { c, alpha } from '../../inventoryui/src/theme/themes';
import { useI18n } from './i18n/useI18n';
import {
    loadLocalVisitors,
    upsertAndSyncVisitor,
    flushPendingVisitors,
    syncWithBackend,
    isLoggedIn,
    formatDisplayDate,
    SYNC_RETRY_MS,
    type VisitorRecord,
} from './services/visitorSync';

type FilterMode = 'all' | 'in' | 'out';
type SortColumn = 'arrival' | 'name' | 'visitorId' | 'rank' | 'destination' | 'departure' | 'duration';
type SortDirection = 'asc' | 'desc';

const MAX_NOTES_LENGTH = 250;

const getTodayDateStr = () => {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
};

const getCurrentDateTimeLocal = () => {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${getTodayDateStr()}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
};

const getCurrentTimeStr = () => {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(now.getHours())}:${pad(now.getMinutes())}`;
};

const getDurationMinutes = (arrivalIso: string, departureTime: string, nowTime: string): number => {
    const arrivalPart = arrivalIso.split('T')[1];
    if (!arrivalPart) return 0;

    const [arrH, arrM] = arrivalPart.split(':').map(Number);
    const endStr = departureTime || nowTime;
    const [endH, endM] = endStr.split(':').map(Number);

    if (Number.isNaN(arrH) || Number.isNaN(arrM) || Number.isNaN(endH) || Number.isNaN(endM)) {
        return 0;
    }

    let diff = (endH * 60 + endM) - (arrH * 60 + arrM);
    if (diff < 0) diff += 24 * 60;
    return diff;
};

const formatDurationMinutes = (diff: number): string => {
    const hours = Math.floor(diff / 60);
    const mins = diff % 60;
    return hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;
};

interface EditDraft {
    visitorId: string;
    arrival: string;
    name: string;
    rank: string;
    destination: string;
    notes: string;
    departure: string;
}

interface VisitorsCanvasProps {
    todayDate: string;
    onPendingCountChange?: (count: number) => void;
}

export default function VisitorsCanvas({ todayDate, onPendingCountChange }: VisitorsCanvasProps) {
    const { t } = useI18n();

    const [records, setRecords] = useState<VisitorRecord[]>(loadLocalVisitors);
    const [filter, setFilter] = useState<FilterMode>('all');
    const [destinationFilter, setDestinationFilter] = useState('');
    const [searchFilter, setSearchFilter] = useState('');
    const [sortBy, setSortBy] = useState<SortColumn>('arrival');
    const [sortDir, setSortDir] = useState<SortDirection>('desc');
    const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine);
    const [nowTime, setNowTime] = useState<string>(getCurrentTimeStr);

    // Entry form state (only Name is required)
    const [arrival, setArrival] = useState<string>(getCurrentDateTimeLocal);
    const [isArrivalManual, setIsArrivalManual] = useState(false);
    const [name, setName] = useState('');
    const [visitorId, setVisitorId] = useState('');
    const [rank, setRank] = useState('');
    const [destination, setDestination] = useState('');
    const [notes, setNotes] = useState('');

    // Departure combobox state
    const [departureQuery, setDepartureQuery] = useState('');
    const [isDepartureOpen, setIsDepartureOpen] = useState(false);
    const [selectedVisitorId, setSelectedVisitorId] = useState<string | null>(null);
    const departureBoxRef = useRef<HTMLDivElement | null>(null);

    // Inline table edit state
    const [editingId, setEditingId] = useState<string | null>(null);
    const [editDraft, setEditDraft] = useState<EditDraft>({
        visitorId: '',
        arrival: '',
        name: '',
        rank: '',
        destination: '',
        notes: '',
        departure: '',
    });

    // Tick every minute so active Duration cells stay live
    useEffect(() => {
        const updateClock = () => {
            setNowTime(getCurrentTimeStr());
            if (!isArrivalManual) {
                setArrival(getCurrentDateTimeLocal());
            }
        };
        const msUntilNextMinute = (60 - new Date().getSeconds()) * 1000;

        let intervalId: number | undefined;
        const timeoutId = window.setTimeout(() => {
            updateClock();
            intervalId = window.setInterval(updateClock, 60_000);
        }, msUntilNextMinute);

        return () => {
            clearTimeout(timeoutId);
            if (intervalId !== undefined) clearInterval(intervalId);
        };
    }, [isArrivalManual]);

    // Close and clear departure dropdown when clicking outside
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (departureBoxRef.current && !departureBoxRef.current.contains(event.target as Node)) {
                setIsDepartureOpen(false);
                setDepartureQuery('');
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    // Full sync (push pending, then pull today's records). No-op in demo mode.
    const syncNow = useCallback(() => {
        void syncWithBackend(setRecords);
    }, []);

    useEffect(() => {
        const handleOnline = () => {
            setIsOnline(true);
            syncNow();
        };
        const handleOffline = () => setIsOnline(false);

        window.addEventListener('online', handleOnline);
        window.addEventListener('offline', handleOffline);

        // On mount (= right after login or page reload): push anything pending, pull today's records.
        // In demo mode these calls return immediately and never touch the network.
        syncNow();

        // Background retry for queued records; does nothing when there is nothing pending.
        const interval = setInterval(() => {
            if (isLoggedIn()) void flushPendingVisitors(setRecords);
        }, SYNC_RETRY_MS);

        return () => {
            window.removeEventListener('online', handleOnline);
            window.removeEventListener('offline', handleOffline);
            clearInterval(interval);
        };
    }, [syncNow]);

    const pendingCount = useMemo(
        () => records.filter((r) => !r.synced).length,
        [records]
    );

    useEffect(() => {
        onPendingCountChange?.(pendingCount);
    }, [pendingCount, onPendingCountChange]);

    // Today's records (newest first by default)
    const todaysRecords = useMemo(() => {        
        return records
            .filter((r) => r.arrival.startsWith(todayDate))
            .sort((a, b) => b.arrival.localeCompare(a.arrival));
    }, [records, todayDate]);

    // Active (on-site) visitors for Departure combobox
    const activeVisitors = useMemo(
        () => todaysRecords.filter((r) => !r.departure),
        [todaysRecords]
    );

    const matchingActiveVisitors = useMemo(() => {
        const q = departureQuery.trim().toLowerCase();
        if (!q) return activeVisitors;
        return activeVisitors.filter(
            (v) =>
                v.name.toLowerCase().includes(q) ||
                (v.visitorId || '').toLowerCase().includes(q) ||
                v.rank.toLowerCase().includes(q) ||
                v.destination.toLowerCase().includes(q) ||
                (v.notes || '').toLowerCase().includes(q)
        );
    }, [activeVisitors, departureQuery]);

    const selectedVisitor = useMemo(
        () => activeVisitors.find((v) => v.id === selectedVisitorId) ?? null,
        [activeVisitors, selectedVisitorId]
    );

    // Unique destinations visited today for quick autocomplete
    const uniqueDestinations = useMemo(() => {
        const set = new Set<string>();
        todaysRecords.forEach((r) => {
            if (r.destination && r.destination !== '—') set.add(r.destination);
        });
        return Array.from(set).sort((a, b) => a.localeCompare(b));
    }, [todaysRecords]);

    const handleAddVisitor = (e: React.SubmitEvent<HTMLFormElement>) => {
        e.preventDefault();
        if (!name.trim()) return;

        const newEntry = {
            id: crypto.randomUUID(),
            visitorId: visitorId.trim() || '—',
            arrival: arrival || getCurrentDateTimeLocal(),
            name: name.trim(),
            rank: rank.trim() || '—',
            destination: destination.trim() || '—',
            notes: notes.trim().slice(0, MAX_NOTES_LENGTH),
            departure: '',
            synced: false,
        };

        void upsertAndSyncVisitor(newEntry, setRecords);

        setVisitorId('');
        setName('');
        setRank('');
        setDestination('');
        setNotes('');
        setArrival(getCurrentDateTimeLocal());
        setIsArrivalManual(false);
    };

    const handleConfirmDeparture = () => {
        if (!selectedVisitor) return;
        const updated = {
            ...selectedVisitor,
            departure: getCurrentTimeStr(),
            synced: false,
        };
        void upsertAndSyncVisitor(updated, setRecords);
        setSelectedVisitorId(null);
        setDepartureQuery('');
    };

    const handleCancelDepartureSelection = () => {
        setSelectedVisitorId(null);
        setDepartureQuery('');
        setIsDepartureOpen(false);
    };

    const startEditing = (rec: VisitorRecord) => {
        setEditingId(rec.id);
        setEditDraft({
            visitorId: rec.visitorId === '—' ? '' : (rec.visitorId || ''),
            arrival: rec.arrival,
            name: rec.name,
            rank: rec.rank === '—' ? '' : rec.rank,
            destination: rec.destination === '—' ? '' : rec.destination,
            notes: rec.notes || '',
            departure: rec.departure,
        });
    };

    const saveEditing = (rec: VisitorRecord) => {
        if (!editDraft.name.trim()) return;
        const updated = {
            ...rec,
            visitorId: editDraft.visitorId.trim() || '—',
            arrival: editDraft.arrival || rec.arrival,
            name: editDraft.name.trim(),
            rank: editDraft.rank.trim() || '—',
            destination: editDraft.destination.trim() || '—',
            notes: editDraft.notes.trim().slice(0, MAX_NOTES_LENGTH),
            departure: editDraft.departure.trim(),
            synced: false,
        };
        void upsertAndSyncVisitor(updated, setRecords);
        setEditingId(null);
    };

    const handleSortToggle = (col: SortColumn) => {
        if (sortBy === col) {
            setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
        } else {
            setSortBy(col);
            setSortDir(col === 'arrival' || col === 'duration' ? 'desc' : 'asc');
        }
    };

    const counts = useMemo(() => {
        const onSite = todaysRecords.filter((r) => !r.departure).length;
        return {
            all: todaysRecords.length,
            in: onSite,
            out: todaysRecords.length - onSite,
        };
    }, [todaysRecords]);

    const filteredAndSortedRecords = useMemo(() => {
        let list = todaysRecords;

        if (filter === 'in') list = list.filter((r) => !r.departure);
        else if (filter === 'out') list = list.filter((r) => Boolean(r.departure));

        const destQ = destinationFilter.trim().toLowerCase();
        if (destQ) {
            list = list.filter((r) => r.destination.toLowerCase().includes(destQ));
        }

        const q = searchFilter.trim().toLowerCase();
        if (q) {
            list = list.filter(
                (r) =>
                    r.name.toLowerCase().includes(q) ||
                    (r.visitorId || '').toLowerCase().includes(q) ||
                    r.rank.toLowerCase().includes(q) ||
                    r.destination.toLowerCase().includes(q) ||
                    (r.notes || '').toLowerCase().includes(q)
            );
        }

        const dir = sortDir === 'asc' ? 1 : -1;
        return [...list].sort((a, b) => {
            switch (sortBy) {
                case 'arrival':
                    return a.arrival.localeCompare(b.arrival) * dir;
                case 'name':
                    return a.name.localeCompare(b.name) * dir;
                case 'visitorId':
                    return (a.visitorId || '').localeCompare(b.visitorId || '') * dir;
                case 'rank':
                    return a.rank.localeCompare(b.rank) * dir;
                case 'destination':
                    return a.destination.localeCompare(b.destination) * dir;
                case 'departure':
                    return (a.departure || '99:99').localeCompare(b.departure || '99:99') * dir;
                case 'duration': {
                    const durA = getDurationMinutes(a.arrival, a.departure, nowTime);
                    const durB = getDurationMinutes(b.arrival, b.departure, nowTime);
                    return (durA - durB) * dir;
                }
            }
        });
    }, [todaysRecords, filter, destinationFilter, searchFilter, sortBy, sortDir, nowTime]);

    const CONTROL_HEIGHT = '36px';

    const inputStyle: React.CSSProperties = {
        width: '100%',
        height: CONTROL_HEIGHT,
        padding: '0 10px',
        borderRadius: '6px',
        border: `1px solid ${c.border}`,
        backgroundColor: c.bgSurface,
        color: c.text,
        fontSize: '13px',
        fontFamily: 'inherit',
        outline: 'none',
        boxSizing: 'border-box',
    };

    const readonlyFieldStyle: React.CSSProperties = {
        width: '100%',
        height: CONTROL_HEIGHT,
        padding: '0 10px',
        borderRadius: '6px',
        border: `1px solid ${c.borderSubtle}`,
        backgroundColor: alpha('bgApp', 0.65),
        color: c.textStrong,
        fontSize: '13px',
        display: 'flex',
        alignItems: 'center',
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        boxSizing: 'border-box',
    };

    const labelStyle: React.CSSProperties = {
        display: 'block',
        fontSize: '11px',
        fontWeight: 600,
        color: c.textMuted,
        marginBottom: '5px',
        textTransform: 'uppercase',
        letterSpacing: '0.03em',
        lineHeight: 1,
    };

    const formatTime = (isoDateTime: string) => {
        const parts = isoDateTime.split('T');
        return parts[1] ?? isoDateTime;
    };

    const renderSortHeader = (col: SortColumn, label: string, width?: string) => {
        const isActive = sortBy === col;
        return (
            <th style={{ padding: '10px 12px', width, userSelect: 'none' }}>
                <button
                    type="button"
                    onClick={() => handleSortToggle(col)}
                    style={{
                        background: 'none',
                        border: 'none',
                        padding: 0,
                        margin: 0,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        color: isActive ? c.accent : c.textMuted,
                        fontSize: '11px',
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        letterSpacing: '0.04em',
                        cursor: 'pointer',
                        fontFamily: 'inherit',
                    }}
                >
                    <span>{label}</span>
                    <span style={{ fontSize: '10px', opacity: isActive ? 1 : 0.45 }}>
                        {isActive ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}
                    </span>
                </button>
            </th>
        );
    };

    const hasActiveFilters = Boolean(destinationFilter.trim() || searchFilter.trim() || filter !== 'all');

    return (
        <div
            style={{
                display: 'flex',
                flexDirection: 'column',
                height: '100%',
                padding: '18px 20px',
                gap: '14px',
                overflow: 'hidden',
                boxSizing: 'border-box',
            }}
        >
            {/* 1. ENTRY FORM (Only Name is required; Id placed after Name) */}
            <form
                onSubmit={handleAddVisitor}
                style={{
                    backgroundColor: alpha('bgSurface', 0.6),
                    border: `1px solid ${c.borderSubtle}`,
                    borderRadius: '10px',
                    padding: '14px 16px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                }}
            >
                <div
                    style={{
                        display: 'grid',
                        gridTemplateColumns: '185px 1.2fr 110px 1fr 1.3fr auto',
                        gap: '12px',
                        alignItems: 'end',
                    }}
                >
                    <div style={{ minWidth: 0 }}>
                        <label style={labelStyle}>{t('visitors.arrival')}</label>
                        <input
                            type="datetime-local"
                            value={arrival}
                            onChange={(e) => {
                                setArrival(e.target.value);
                                setIsArrivalManual(true);
                            }}
                            style={inputStyle}
                        />
                    </div>

                    <div style={{ minWidth: 0 }}>
                        <label style={labelStyle}>{t('visitors.name')}</label>
                        <input
                            type="text"
                            placeholder={t('visitors.namePlaceholder')}
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            required
                            style={inputStyle}
                        />
                    </div>

                    <div style={{ minWidth: 0 }}>
                        <label style={labelStyle}>Id</label>
                        <input
                            type="text"
                            placeholder="Badge / ID"
                            value={visitorId}
                            onChange={(e) => setVisitorId(e.target.value)}
                            style={inputStyle}
                        />
                    </div>

                    <div style={{ minWidth: 0 }}>
                        <label style={labelStyle}>{t('visitors.rank')}</label>
                        <input
                            type="text"
                            placeholder={t('visitors.rankPlaceholder')}
                            value={rank}
                            onChange={(e) => setRank(e.target.value)}
                            style={inputStyle}
                        />
                    </div>

                    <div style={{ minWidth: 0 }}>
                        <label style={labelStyle}>{t('visitors.destination')}</label>
                        <input
                            type="text"
                            placeholder={t('visitors.destinationPlaceholder')}
                            value={destination}
                            onChange={(e) => setDestination(e.target.value)}
                            style={inputStyle}
                        />
                    </div>

                    <button
                        type="submit"
                        style={{
                            height: CONTROL_HEIGHT,
                            padding: '0 18px',
                            borderRadius: '6px',
                            border: 'none',
                            backgroundColor: c.accent,
                            color: c.onAccent,
                            fontWeight: 700,
                            fontSize: '13px',
                            cursor: 'pointer',
                            whiteSpace: 'nowrap',
                            boxSizing: 'border-box',
                        }}
                    >
                        + {t('visitors.addBtn')}
                    </button>
                </div>

                {/* Notes Row (250 char limit) */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <label style={{ ...labelStyle, marginBottom: 0, width: '48px', flexShrink: 0 }}>
                        Notes
                    </label>
                    <input
                        type="text"
                        maxLength={MAX_NOTES_LENGTH}
                        placeholder="Notes (max 250 characters)..."
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        style={{ ...inputStyle, flex: 1 }}
                    />
                    <span
                        style={{
                            fontSize: '11px',
                            fontFamily: 'monospace',
                            color: notes.length >= MAX_NOTES_LENGTH ? c.warning : c.textMuted,
                            whiteSpace: 'nowrap',
                        }}
                    >
                        {notes.length}/{MAX_NOTES_LENGTH}
                    </span>
                </div>
            </form>

            {/* 2. DEPARTURE SEARCH COMBOBOX + READONLY VISITOR CARD */}
            <div
                ref={departureBoxRef}
                style={{
                    backgroundColor: alpha('bgSurface', 0.45),
                    border: `1px solid ${selectedVisitor ? alpha('accent', 0.45) : c.borderSubtle}`,
                    borderRadius: '10px',
                    padding: '14px 16px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '12px',
                }}
            >
                <div style={{ position: 'relative' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '5px' }}>
                        <label style={{ ...labelStyle, marginBottom: 0 }}>
                            {t('visitors.departureSearchLabel')}
                        </label>
                        <span style={{ fontSize: '11px', fontFamily: 'monospace', color: c.textMuted }}>
                            {activeVisitors.length} on-site
                        </span>
                    </div>

                    <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                        <input
                            type="text"
                            placeholder={
                                activeVisitors.length === 0
                                    ? t('visitors.noActiveVisitors')
                                    : t('visitors.departureSearchPlaceholder')
                            }
                            disabled={activeVisitors.length === 0}
                            value={departureQuery}
                            onFocus={() => setIsDepartureOpen(true)}
                            onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                    setIsDepartureOpen(false);
                                    setDepartureQuery('');
                                    (e.target as HTMLInputElement).blur();
                                }
                            }}
                            onChange={(e) => {
                                setDepartureQuery(e.target.value);
                                setIsDepartureOpen(true);
                                if (selectedVisitorId) setSelectedVisitorId(null);
                            }}
                            style={{
                                ...inputStyle,
                                paddingRight: departureQuery ? '34px' : '10px',
                            }}
                        />

                        {departureQuery && (
                            <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => {
                                    setDepartureQuery('');
                                    setIsDepartureOpen(false);
                                }}
                                title="Clear search"
                                style={{
                                    position: 'absolute',
                                    right: '8px',
                                    background: 'none',
                                    border: 'none',
                                    color: c.textMuted,
                                    cursor: 'pointer',
                                    fontSize: '14px',
                                    padding: '2px 6px',
                                }}
                            >
                                ✕
                            </button>
                        )}
                    </div>

                    {isDepartureOpen && activeVisitors.length > 0 && (
                        <div
                            style={{
                                position: 'absolute',
                                top: '100%',
                                left: 0,
                                right: 0,
                                marginTop: '4px',
                                maxHeight: '200px',
                                overflowY: 'auto',
                                backgroundColor: c.bgSurface,
                                border: `1px solid ${c.border}`,
                                borderRadius: '8px',
                                boxShadow: `0 10px 25px -5px ${alpha('overlay', 0.6)}`,
                                zIndex: 30,
                            }}
                        >
                            {matchingActiveVisitors.length === 0 ? (
                                <div style={{ padding: '10px 12px', fontSize: '12px', color: c.textMuted }}>
                                    {t('visitors.noMatch')}
                                </div>
                            ) : (
                                matchingActiveVisitors.map((v) => (
                                    <button
                                        key={v.id}
                                        type="button"
                                        onMouseDown={(e) => e.preventDefault()}
                                        onClick={() => {
                                            setSelectedVisitorId(v.id);
                                            setDepartureQuery('');
                                            setIsDepartureOpen(false);
                                        }}
                                        style={{
                                            width: '100%',
                                            textAlign: 'left',
                                            padding: '9px 12px',
                                            background: 'transparent',
                                            border: 'none',
                                            borderBottom: `1px solid ${c.borderSubtle}`,
                                            color: c.text,
                                            cursor: 'pointer',
                                            display: 'flex',
                                            justifyContent: 'space-between',
                                            alignItems: 'center',
                                            fontSize: '13px',
                                        }}
                                        onMouseEnter={(e) =>
                                            (e.currentTarget.style.backgroundColor = alpha('accent', 0.12))
                                        }
                                        onMouseLeave={(e) =>
                                            (e.currentTarget.style.backgroundColor = 'transparent')
                                        }
                                    >
                                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                                            <strong>{v.name}</strong>
                                            {v.visitorId && v.visitorId !== '—' && (
                                                <span
                                                    style={{
                                                        fontFamily: 'monospace',
                                                        fontSize: '11px',
                                                        color: c.accent,
                                                        padding: '1px 6px',
                                                        borderRadius: '4px',
                                                        backgroundColor: alpha('accent', 0.1),
                                                    }}
                                                >
                                                    {v.visitorId}
                                                </span>
                                            )}
                                            <span style={{ color: c.textMuted }}>
                                                • {v.rank} • {v.destination}
                                            </span>
                                        </span>
                                        <span style={{ fontFamily: 'monospace', fontSize: '12px', color: c.accent }}>
                                            In: {formatTime(v.arrival)}
                                        </span>
                                    </button>
                                ))
                            )}
                        </div>
                    )}
                </div>

                {/* Read-only preview of selected visitor + Check Out & Cancel actions */}
                {selectedVisitor && (
                    <div
                        style={{
                            display: 'grid',
                            gridTemplateColumns: '110px 1.2fr 110px 1fr 1.3fr auto',
                            gap: '12px',
                            alignItems: 'end',
                            paddingTop: '10px',
                            borderTop: `1px solid ${c.borderSubtle}`,
                        }}
                    >
                        <div style={{ minWidth: 0 }}>
                            <span style={labelStyle}>{t('visitors.arrival')}</span>
                            <div style={{ ...readonlyFieldStyle, fontFamily: 'monospace' }}>
                                {formatTime(selectedVisitor.arrival)}
                            </div>
                        </div>

                        <div style={{ minWidth: 0 }}>
                            <span style={labelStyle}>{t('visitors.name')}</span>
                            <div style={{ ...readonlyFieldStyle, fontWeight: 600 }}>
                                {selectedVisitor.name}
                            </div>
                        </div>

                        <div style={{ minWidth: 0 }}>
                            <span style={labelStyle}>Id</span>
                            <div style={{ ...readonlyFieldStyle, fontFamily: 'monospace', color: c.textMuted }}>
                                {selectedVisitor.visitorId || '—'}
                            </div>
                        </div>

                        <div style={{ minWidth: 0 }}>
                            <span style={labelStyle}>{t('visitors.rank')}</span>
                            <div style={{ ...readonlyFieldStyle, color: c.textMuted }}>
                                {selectedVisitor.rank}
                            </div>
                        </div>

                        <div style={{ minWidth: 0 }}>
                            <span style={labelStyle}>{t('visitors.destination')}</span>
                            <div style={readonlyFieldStyle}>{selectedVisitor.destination}</div>
                        </div>

                        <div style={{ display: 'flex', gap: '6px' }}>
                            <button
                                type="button"
                                onClick={handleConfirmDeparture}
                                style={{
                                    height: CONTROL_HEIGHT,
                                    padding: '0 14px',
                                    borderRadius: '6px',
                                    border: `1px solid ${alpha('accent', 0.6)}`,
                                    backgroundColor: c.accent,
                                    color: c.onAccent,
                                    fontWeight: 700,
                                    fontSize: '13px',
                                    cursor: 'pointer',
                                    whiteSpace: 'nowrap',
                                    boxSizing: 'border-box',
                                }}
                            >
                                {t('visitors.checkOutBtn')} ({nowTime})
                            </button>

                            <button
                                type="button"
                                onClick={handleCancelDepartureSelection}
                                style={{
                                    height: CONTROL_HEIGHT,
                                    padding: '0 12px',
                                    borderRadius: '6px',
                                    border: `1px solid ${c.border}`,
                                    backgroundColor: 'transparent',
                                    color: c.textMuted,
                                    fontWeight: 600,
                                    fontSize: '12px',
                                    cursor: 'pointer',
                                    whiteSpace: 'nowrap',
                                    boxSizing: 'border-box',
                                }}
                            >
                                {t('visitors.cancelBtn')}
                            </button>
                        </div>
                    </div>
                )}
            </div>

            {/* 3. SUMMARY HEADER + DESTINATION & SEARCH FILTERS + STATUS PILLS */}
            <div
                style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '10px',
                }}
            >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: c.textStrong }}>
                        {t('visitors.todayTitle')}
                    </h2>
                    <span style={{ fontSize: '12px', fontFamily: 'monospace', color: c.textMuted }}>
                        ({formatDisplayDate(todayDate)})
                    </span>

                    {pendingCount > 0 && isLoggedIn() && (
                        <button
                            type="button"
                            onClick={syncNow}
                            title={isOnline ? 'Click to retry sync now' : 'Offline — queued in localStorage'}
                            style={{
                                fontSize: '11px',
                                fontFamily: 'monospace',
                                padding: '3px 8px',
                                borderRadius: '9999px',
                                border: `1px solid ${alpha('warning', 0.45)}`,
                                backgroundColor: alpha('warning', 0.12),
                                color: c.warning,
                                cursor: 'pointer',
                            }}
                        >
                            {isOnline ? `Syncing (${pendingCount})…` : `Offline • ${pendingCount} queued`}
                        </button>
                    )}
                </div>

                {/* Filters Row: Destination filter + General search + Status pills */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    {/* Destination Filter */}
                    <div style={{ position: 'relative', width: '180px' }}>
                        <input
                            type="text"
                            list="today-destinations-list"
                            placeholder="Filter destination..."
                            value={destinationFilter}
                            onChange={(e) => setDestinationFilter(e.target.value)}
                            style={{
                                ...inputStyle,
                                height: '30px',
                                fontSize: '12px',
                                paddingRight: destinationFilter ? '24px' : '8px',
                            }}
                        />
                        <datalist id="today-destinations-list">
                            {uniqueDestinations.map((dest) => (
                                <option key={dest} value={dest} />
                            ))}
                        </datalist>
                        {destinationFilter && (
                            <button
                                type="button"
                                onClick={() => setDestinationFilter('')}
                                title="Clear destination filter"
                                style={{
                                    position: 'absolute',
                                    right: '4px',
                                    top: '50%',
                                    transform: 'translateY(-50%)',
                                    background: 'none',
                                    border: 'none',
                                    color: c.textMuted,
                                    cursor: 'pointer',
                                    fontSize: '12px',
                                }}
                            >
                                ✕
                            </button>
                        )}
                    </div>

                    {/* General Search Filter */}
                    <div style={{ position: 'relative', width: '185px' }}>
                        <input
                            type="text"
                            placeholder="Filter name, id, notes..."
                            value={searchFilter}
                            onChange={(e) => setSearchFilter(e.target.value)}
                            style={{
                                ...inputStyle,
                                height: '30px',
                                fontSize: '12px',
                                paddingRight: searchFilter ? '24px' : '8px',
                            }}
                        />
                        {searchFilter && (
                            <button
                                type="button"
                                onClick={() => setSearchFilter('')}
                                title="Clear search filter"
                                style={{
                                    position: 'absolute',
                                    right: '4px',
                                    top: '50%',
                                    transform: 'translateY(-50%)',
                                    background: 'none',
                                    border: 'none',
                                    color: c.textMuted,
                                    cursor: 'pointer',
                                    fontSize: '12px',
                                }}
                            >
                                ✕
                            </button>
                        )}
                    </div>

                    {hasActiveFilters && (
                        <button
                            type="button"
                            onClick={() => {
                                setDestinationFilter('');
                                setSearchFilter('');
                                setFilter('all');
                            }}
                            style={{
                                height: '30px',
                                padding: '0 10px',
                                borderRadius: '6px',
                                border: `1px solid ${c.border}`,
                                backgroundColor: 'transparent',
                                color: c.textMuted,
                                fontSize: '11px',
                                cursor: 'pointer',
                            }}
                        >
                            Reset
                        </button>
                    )}

                    {/* Status Filter Pills */}
                    <div style={{ display: 'flex', gap: '6px' }}>
                        {(
                            [
                                { id: 'all', label: t('visitors.filterAll'), count: counts.all },
                                { id: 'in', label: t('visitors.filterIn'), count: counts.in },
                                { id: 'out', label: t('visitors.filterOut'), count: counts.out },
                            ] as const
                        ).map((tab) => {
                            const active = filter === tab.id;
                            return (
                                <button
                                    key={tab.id}
                                    type="button"
                                    onClick={() => setFilter(tab.id)}
                                    style={{
                                        height: '30px',
                                        padding: '0 10px',
                                        borderRadius: '9999px',
                                        border: `1px solid ${active ? alpha('accent', 0.5) : c.borderSubtle}`,
                                        backgroundColor: active ? alpha('accent', 0.15) : c.bgSurface,
                                        color: active ? c.accent : c.textMuted,
                                        fontSize: '12px',
                                        fontWeight: active ? 700 : 500,
                                        cursor: 'pointer',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '5px',
                                    }}
                                >
                                    <span>{tab.label}</span>
                                    <span
                                        style={{
                                            fontFamily: 'monospace',
                                            fontSize: '11px',
                                            padding: '1px 6px',
                                            borderRadius: '9999px',
                                            backgroundColor: active ? alpha('accent', 0.25) : alpha('border', 0.5),
                                            color: active ? c.accentBright : c.text,
                                        }}
                                    >
                                        {tab.count}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                </div>
            </div>

            {/* 4. SORTABLE CHRONOLOGICAL TABLE (Id right after Name) */}
            <div
                style={{
                    flex: 1,
                    overflowY: 'auto',
                    borderRadius: '10px',
                    border: `1px solid ${c.borderSubtle}`,
                    backgroundColor: alpha('bgApp', 0.5),
                }}
            >
                <table
                    style={{
                        width: '100%',
                        borderCollapse: 'collapse',
                        fontSize: '13px',
                        textAlign: 'left',
                    }}
                >
                    <thead>
                        <tr
                            style={{
                                position: 'sticky',
                                top: 0,
                                backgroundColor: c.bgSurface,
                                borderBottom: `1px solid ${c.border}`,
                                zIndex: 5,
                            }}
                        >
                            {renderSortHeader('arrival', t('visitors.arrival'), '115px')}
                            {renderSortHeader('name', t('visitors.name'))}
                            {renderSortHeader('visitorId', 'Id', '100px')}
                            {renderSortHeader('rank', t('visitors.rank'))}
                            {renderSortHeader('destination', t('visitors.destination'))}
                            <th
                                style={{
                                    padding: '10px 12px',
                                    color: c.textMuted,
                                    fontSize: '11px',
                                    fontWeight: 700,
                                    textTransform: 'uppercase',
                                    letterSpacing: '0.04em',
                                }}
                            >
                                Notes
                            </th>
                            {renderSortHeader('departure', t('visitors.departure'), '105px')}
                            {renderSortHeader('duration', t('visitors.duration'), '95px')}
                            <th
                                style={{
                                    padding: '10px 12px',
                                    width: '165px',
                                    textAlign: 'right',
                                    color: c.textMuted,
                                    fontSize: '11px',
                                    fontWeight: 700,
                                    textTransform: 'uppercase',
                                    letterSpacing: '0.04em',
                                }}
                            >
                                Status / Edit
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {filteredAndSortedRecords.length === 0 ? (
                            <tr>
                                <td
                                    colSpan={9}
                                    style={{
                                        padding: '32px',
                                        textAlign: 'center',
                                        color: c.textMuted,
                                    }}
                                >
                                    {t('visitors.empty')}
                                </td>
                            </tr>
                        ) : (
                            filteredAndSortedRecords.map((rec) => {
                                const isOnSite = !rec.departure;
                                const isEditing = editingId === rec.id;
                                const durationLabel = formatDurationMinutes(
                                    getDurationMinutes(rec.arrival, rec.departure, nowTime)
                                );

                                return (
                                    <tr
                                        key={rec.id}
                                        style={{
                                            borderBottom: `1px solid ${c.borderSubtle}`,
                                            backgroundColor: isOnSite ? alpha('accent', 0.03) : 'transparent',
                                        }}
                                    >
                                        <td style={{ padding: '8px 12px', fontFamily: 'monospace', color: c.textStrong }}>
                                            {isEditing ? (
                                                <input
                                                    type="datetime-local"
                                                    value={editDraft.arrival}
                                                    onChange={(e) =>
                                                        setEditDraft((d) => ({ ...d, arrival: e.target.value }))
                                                    }
                                                    style={{ ...inputStyle, height: '30px', fontSize: '12px' }}
                                                />
                                            ) : (
                                                formatTime(rec.arrival)
                                            )}
                                        </td>

                                        <td style={{ padding: '8px 12px', fontWeight: 600, color: c.text }}>
                                            {isEditing ? (
                                                <input
                                                    type="text"
                                                    value={editDraft.name}
                                                    onChange={(e) =>
                                                        setEditDraft((d) => ({ ...d, name: e.target.value }))
                                                    }
                                                    style={{ ...inputStyle, height: '30px', fontSize: '12px' }}
                                                />
                                            ) : (
                                                rec.name
                                            )}
                                        </td>

                                        <td
                                            style={{
                                                padding: '8px 12px',
                                                fontFamily: 'monospace',
                                                fontSize: '12px',
                                                color: c.textMuted,
                                            }}
                                        >
                                            {isEditing ? (
                                                <input
                                                    type="text"
                                                    value={editDraft.visitorId}
                                                    onChange={(e) =>
                                                        setEditDraft((d) => ({ ...d, visitorId: e.target.value }))
                                                    }
                                                    style={{ ...inputStyle, height: '30px', fontSize: '12px' }}
                                                />
                                            ) : (
                                                rec.visitorId || '—'
                                            )}
                                        </td>

                                        <td style={{ padding: '8px 12px', color: c.textMuted }}>
                                            {isEditing ? (
                                                <input
                                                    type="text"
                                                    value={editDraft.rank}
                                                    onChange={(e) =>
                                                        setEditDraft((d) => ({ ...d, rank: e.target.value }))
                                                    }
                                                    style={{ ...inputStyle, height: '30px', fontSize: '12px' }}
                                                />
                                            ) : (
                                                rec.rank
                                            )}
                                        </td>

                                        <td style={{ padding: '8px 12px', color: c.text }}>
                                            {isEditing ? (
                                                <input
                                                    type="text"
                                                    value={editDraft.destination}
                                                    onChange={(e) =>
                                                        setEditDraft((d) => ({ ...d, destination: e.target.value }))
                                                    }
                                                    style={{ ...inputStyle, height: '30px', fontSize: '12px' }}
                                                />
                                            ) : (
                                                rec.destination
                                            )}
                                        </td>

                                        <td
                                            title={rec.notes}
                                            style={{
                                                padding: '8px 12px',
                                                color: c.textMuted,
                                                maxWidth: '220px',
                                                whiteSpace: 'nowrap',
                                                overflow: 'hidden',
                                                textOverflow: 'ellipsis',
                                            }}
                                        >
                                            {isEditing ? (
                                                <input
                                                    type="text"
                                                    maxLength={MAX_NOTES_LENGTH}
                                                    value={editDraft.notes}
                                                    onChange={(e) =>
                                                        setEditDraft((d) => ({ ...d, notes: e.target.value }))
                                                    }
                                                    style={{ ...inputStyle, height: '30px', fontSize: '12px' }}
                                                />
                                            ) : (
                                                rec.notes || '—'
                                            )}
                                        </td>

                                        <td style={{ padding: '8px 12px', fontFamily: 'monospace', color: c.textMuted }}>
                                            {isEditing ? (
                                                <input
                                                    type="time"
                                                    value={editDraft.departure}
                                                    onChange={(e) =>
                                                        setEditDraft((d) => ({ ...d, departure: e.target.value }))
                                                    }
                                                    style={{ ...inputStyle, height: '30px', fontSize: '12px' }}
                                                />
                                            ) : (
                                                rec.departure || '—'
                                            )}
                                        </td>

                                        <td
                                            style={{
                                                padding: '8px 12px',
                                                fontFamily: 'monospace',
                                                fontWeight: 600,
                                                color: isOnSite ? c.accent : c.textMuted,
                                            }}
                                        >
                                            {durationLabel}
                                        </td>

                                        <td style={{ padding: '8px 12px', textAlign: 'right' }}>
                                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                                {!rec.synced && (
                                                    <span
                                                        title="Saved locally, waiting for backend sync"
                                                        style={{
                                                            width: '7px',
                                                            height: '7px',
                                                            borderRadius: '50%',
                                                            backgroundColor: c.warning,
                                                            display: 'inline-block',
                                                        }}
                                                    />
                                                )}

                                                {isEditing ? (
                                                    <>
                                                        <button
                                                            type="button"
                                                            onClick={() => saveEditing(rec)}
                                                            style={{
                                                                padding: '4px 8px',
                                                                borderRadius: '5px',
                                                                border: 'none',
                                                                backgroundColor: c.accent,
                                                                color: c.onAccent,
                                                                fontSize: '11px',
                                                                fontWeight: 700,
                                                                cursor: 'pointer',
                                                            }}
                                                        >
                                                            {t('visitors.saveBtn')}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => setEditingId(null)}
                                                            style={{
                                                                padding: '4px 8px',
                                                                borderRadius: '5px',
                                                                border: `1px solid ${c.border}`,
                                                                backgroundColor: 'transparent',
                                                                color: c.textMuted,
                                                                fontSize: '11px',
                                                                cursor: 'pointer',
                                                            }}
                                                        >
                                                            {t('visitors.cancelBtn')}
                                                        </button>
                                                    </>
                                                ) : (
                                                    <>
                                                        <span
                                                            style={{
                                                                fontSize: '10px',
                                                                fontFamily: 'monospace',
                                                                padding: '3px 7px',
                                                                borderRadius: '9999px',
                                                                backgroundColor: isOnSite
                                                                    ? alpha('accent', 0.15)
                                                                    : alpha('border', 0.4),
                                                                color: isOnSite ? c.accent : c.textMuted,
                                                            }}
                                                        >
                                                            {isOnSite ? t('visitors.statusIn') : t('visitors.statusOut')}
                                                        </span>

                                                        <button
                                                            type="button"
                                                            onClick={() => startEditing(rec)}
                                                            style={{
                                                                padding: '4px 8px',
                                                                borderRadius: '5px',
                                                                border: `1px solid ${c.border}`,
                                                                backgroundColor: c.bgSurface,
                                                                color: c.textStrong,
                                                                fontSize: '11px',
                                                                cursor: 'pointer',
                                                            }}
                                                        >
                                                            {t('visitors.editBtn')}
                                                        </button>
                                                    </>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })
                        )}
                    </tbody>
                </table>
            </div>
        </div>
    );
}
