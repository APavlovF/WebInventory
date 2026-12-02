import { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { c, alpha } from '../../inventoryui/src/theme/themes';
import { useI18n } from './i18n/useI18n';
import {
    loadLocalVisitors,
    upsertAndSyncVisitor,
    flushPendingVisitors,
    type VisitorRecord,
} from './services/visitorSync';

type FilterMode = 'all' | 'in' | 'out';

const MAX_NOTES_LENGTH = 250;
const CONTROL_HEIGHT = '36px';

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

const formatDuration = (arrivalIso: string, departureTime: string, nowMs: number): string => {
    const arrivalDate = new Date(arrivalIso);
    if (Number.isNaN(arrivalDate.getTime())) return '—';

    let endMs = nowMs;
    if (departureTime) {
        const [hh, mm] = departureTime.split(':').map(Number);
        if (!Number.isNaN(hh) && !Number.isNaN(mm)) {
            const depDate = new Date(arrivalDate);
            depDate.setHours(hh, mm, 0, 0);
            if (depDate.getTime() < arrivalDate.getTime()) {
                depDate.setDate(depDate.getDate() + 1);
            }
            endMs = depDate.getTime();
        }
    }

    const diffMins = Math.max(0, Math.floor((endMs - arrivalDate.getTime()) / 60_000));
    const hours = Math.floor(diffMins / 60);
    const mins = diffMins % 60;
    return hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;
};

interface VisitorsCanvasProps {
    onPendingCountChange?: (count: number) => void;
}

export default function VisitorsCanvas({ onPendingCountChange }: VisitorsCanvasProps) {
    const { t } = useI18n();

    const [records, setRecords] = useState<VisitorRecord[]>(loadLocalVisitors);
    const [filter, setFilter] = useState<FilterMode>('all');
    const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine);
    const [nowMs, setNowMs] = useState<number>(() => Date.now());

    // Entry form state (only Name is mandatory)
    const [visitorId, setVisitorId] = useState('');
    const [arrival, setArrival] = useState<string>(getCurrentDateTimeLocal);
    const [name, setName] = useState('');
    const [rank, setRank] = useState('');
    const [destination, setDestination] = useState('');
    const [notes, setNotes] = useState('');

    // Departure combobox state
    const [depSearch, setDepSearch] = useState('');
    const [depDropdownOpen, setDepDropdownOpen] = useState(false);
    const [selectedVisitorId, setSelectedVisitorId] = useState<string | null>(null);
    const comboboxRef = useRef<HTMLDivElement | null>(null);

    // Inline row edit state
    const [editingId, setEditingId] = useState<string | null>(null);
    const [editDraft, setEditDraft] = useState({
        visitorId: '',
        arrival: '',
        name: '',
        rank: '',
        destination: '',
        notes: '',
        departure: '',
    });

    // Tick every minute for live Duration updates
    useEffect(() => {
        const updateClock = () => setNowMs(Date.now());
        const msUntilNextMinute = 60_000 - (Date.now() % 60_000);
        let intervalId: ReturnType<typeof setInterval> | null = null;

        const timeoutId = setTimeout(() => {
            updateClock();
            intervalId = setInterval(updateClock, 60_000);
        }, msUntilNextMinute);

        return () => {
            clearTimeout(timeoutId);
            if (intervalId) clearInterval(intervalId);
        };
    }, []);

    // Close & clear search when clicking outside the departure combobox
    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (comboboxRef.current && !comboboxRef.current.contains(e.target as Node)) {
                setDepDropdownOpen(false);
                setDepSearch('');
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const syncNow = useCallback(() => {
        void flushPendingVisitors(setRecords);
    }, []);

    useEffect(() => {
        const handleOnline = () => {
            setIsOnline(true);
            syncNow();
        };
        const handleOffline = () => setIsOnline(false);

        window.addEventListener('online', handleOnline);
        window.addEventListener('offline', handleOffline);

        syncNow();
        const interval = setInterval(syncNow, 30_000);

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

    // Log Entry (only Name is required; all other fields are optional)
    const handleAddVisitor = (e: React.FormEvent) => {
        e.preventDefault();
        if (!name.trim()) return;

        const newEntry = {
            id: crypto.randomUUID(),
            visitorId: visitorId.trim(),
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
    };

    const todaysRecords = useMemo(() => {
        const today = getTodayDateStr();
        return records
            .filter((r) => r.arrival.startsWith(today))
            .sort((a, b) => a.arrival.localeCompare(b.arrival));
    }, [records]);

    const activeVisitors = useMemo(
        () => todaysRecords.filter((r) => !r.departure),
        [todaysRecords]
    );

    const matchingActiveVisitors = useMemo(() => {
        const q = depSearch.trim().toLowerCase();
        if (!q) return activeVisitors;
        return activeVisitors.filter(
            (v) =>
                v.visitorId.toLowerCase().includes(q) ||
                v.name.toLowerCase().includes(q) ||
                v.rank.toLowerCase().includes(q) ||
                v.destination.toLowerCase().includes(q) ||
                v.notes.toLowerCase().includes(q)
        );
    }, [activeVisitors, depSearch]);

    const selectedVisitor = useMemo(
        () => activeVisitors.find((v) => v.id === selectedVisitorId) ?? null,
        [activeVisitors, selectedVisitorId]
    );

    const handleSelectForDeparture = (rec: VisitorRecord) => {
        setSelectedVisitorId(rec.id);
        setDepSearch('');
        setDepDropdownOpen(false);
    };

    const handleCancelDepartureSelection = () => {
        setSelectedVisitorId(null);
        setDepSearch('');
        setDepDropdownOpen(false);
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
        setDepSearch('');
    };

    const startEditing = (rec: VisitorRecord) => {
        setEditingId(rec.id);
        setEditDraft({
            visitorId: rec.visitorId,
            arrival: rec.arrival,
            name: rec.name,
            rank: rec.rank === '—' ? '' : rec.rank,
            destination: rec.destination === '—' ? '' : rec.destination,
            notes: rec.notes,
            departure: rec.departure,
        });
    };

    const saveEditing = (rec: VisitorRecord) => {
        if (!editDraft.name.trim()) return;
        const updated = {
            ...rec,
            visitorId: editDraft.visitorId.trim(),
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

    const counts = useMemo(() => {
        const onSite = activeVisitors.length;
        return {
            all: todaysRecords.length,
            in: onSite,
            out: todaysRecords.length - onSite,
        };
    }, [todaysRecords.length, activeVisitors.length]);

    const filteredRecords = useMemo(() => {
        if (filter === 'in') return todaysRecords.filter((r) => !r.departure);
        if (filter === 'out') return todaysRecords.filter((r) => Boolean(r.departure));
        return todaysRecords;
    }, [todaysRecords, filter]);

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
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        fontSize: '11px',
        fontWeight: 600,
        color: c.textMuted,
        marginBottom: '5px',
        textTransform: 'uppercase',
        letterSpacing: '0.03em',
        whiteSpace: 'nowrap',
    };

    const formatTime = (isoDateTime: string) => {
        const parts = isoDateTime.split('T');
        return parts[1] ?? isoDateTime;
    };

    return (
        <div
            style={{
                display: 'flex',
                flexDirection: 'column',
                height: '100%',
                padding: '16px 20px',
                gap: '14px',
                overflow: 'hidden',
                boxSizing: 'border-box',
            }}
        >
            {/* 1. Log Entry Form (Only Name is mandatory) */}
            <form
                onSubmit={handleAddVisitor}
                style={{
                    backgroundColor: alpha('bgSurface', 0.6),
                    border: `1px solid ${c.borderSubtle}`,
                    borderRadius: '10px',
                    padding: '14px 16px',
                    display: 'grid',
                    gridTemplateColumns: '175px minmax(140px, 1.1fr) 100px  minmax(120px, 0.9fr) minmax(140px, 1.1fr) minmax(150px, 1.2fr) auto',
                    gap: '10px',
                    alignItems: 'end',
                }}
            >                
                <div style={{ minWidth: 0 }}>
                    <label style={labelStyle}>{t('visitors.arrival')}</label>
                    <input
                        type="datetime-local"
                        value={arrival}
                        onChange={(e) => setArrival(e.target.value)}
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

                <div style={{ minWidth: 0 }}>
                    <label style={labelStyle}>
                        <span>Notes</span>
                        <span style={{ fontFamily: 'monospace', fontSize: '10px', opacity: 0.75 }}>
                            {notes.length}/{MAX_NOTES_LENGTH}
                        </span>
                    </label>
                    <input
                        type="text"
                        maxLength={MAX_NOTES_LENGTH}
                        placeholder="Max 250 chars"
                        value={notes}
                        onChange={(e) => setNotes(e.target.value.slice(0, MAX_NOTES_LENGTH))}
                        style={inputStyle}
                    />
                </div>

                <button
                    type="submit"
                    style={{
                        height: CONTROL_HEIGHT,
                        padding: '0 16px',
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
            </form>

            {/* 2. Departure Search Combobox & Read-Only Visitor Card */}
            <div
                style={{
                    backgroundColor: alpha('bgSurface', 0.45),
                    border: `1px solid ${selectedVisitor ? alpha('warning', 0.45) : c.borderSubtle}`,
                    borderRadius: '10px',
                    padding: '14px 16px',
                    display: 'grid',
                    gridTemplateColumns: '240px 80px minmax(130px, 1fr) 90px minmax(110px, 0.85fr) minmax(130px, 1fr) minmax(130px, 1fr) auto',
                    gap: '10px',
                    alignItems: 'end',
                }}
            >
                {/* Searchable Combobox */}
                <div ref={comboboxRef} style={{ position: 'relative', minWidth: 0 }}>
                    <label style={labelStyle}>
                        Log Departure ({activeVisitors.length})
                    </label>
                    <div style={{ position: 'relative', height: CONTROL_HEIGHT }}>
                        <input
                            type="text"
                            placeholder={
                                activeVisitors.length === 0
                                    ? t('visitors.noActiveVisitors')
                                    : t('visitors.departureSearchPlaceholder')
                            }
                            disabled={activeVisitors.length === 0}
                            value={depSearch}
                            onFocus={() => setDepDropdownOpen(true)}
                            onBlur={() => {
                                setTimeout(() => {
                                    if (
                                        comboboxRef.current &&
                                        !comboboxRef.current.contains(document.activeElement)
                                    ) {
                                        setDepDropdownOpen(false);
                                        setDepSearch('');
                                    }
                                }, 120);
                            }}
                            onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                    setDepDropdownOpen(false);
                                    setDepSearch('');
                                    e.currentTarget.blur();
                                }
                            }}
                            onChange={(e) => {
                                setDepSearch(e.target.value);
                                setDepDropdownOpen(true);
                            }}
                            style={{
                                ...inputStyle,
                                paddingRight: depSearch ? '28px' : '10px',
                            }}
                        />
                        {depSearch && (
                            <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => setDepSearch('')}
                                title="Clear search"
                                style={{
                                    position: 'absolute',
                                    right: '6px',
                                    top: '50%',
                                    transform: 'translateY(-50%)',
                                    background: 'none',
                                    border: 'none',
                                    color: c.textMuted,
                                    cursor: 'pointer',
                                    fontSize: '12px',
                                    padding: '2px 4px',
                                    lineHeight: 1,
                                }}
                            >
                                ✕
                            </button>
                        )}
                    </div>

                    {/* Dropdown Results */}
                    {depDropdownOpen && activeVisitors.length > 0 && (
                        <div
                            style={{
                                position: 'absolute',
                                top: 'calc(100% + 4px)',
                                left: 0,
                                width: '440px',
                                maxHeight: '220px',
                                overflowY: 'auto',
                                backgroundColor: c.bgSurface,
                                border: `1px solid ${c.border}`,
                                borderRadius: '8px',
                                boxShadow: `0 10px 25px ${alpha('overlay', 0.45)}`,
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
                                        onClick={() => handleSelectForDeparture(v)}
                                        style={{
                                            width: '100%',
                                            textAlign: 'left',
                                            padding: '9px 12px',
                                            border: 'none',
                                            borderBottom: `1px solid ${c.borderSubtle}`,
                                            backgroundColor:
                                                v.id === selectedVisitorId
                                                    ? alpha('accent', 0.15)
                                                    : 'transparent',
                                            color: c.text,
                                            cursor: 'pointer',
                                            display: 'flex',
                                            justifyContent: 'space-between',
                                            alignItems: 'center',
                                            gap: '8px',
                                            fontSize: '13px',
                                        }}
                                        onMouseEnter={(e) => {
                                            e.currentTarget.style.backgroundColor = alpha('accent', 0.12);
                                        }}
                                        onMouseLeave={(e) => {
                                            e.currentTarget.style.backgroundColor =
                                                v.id === selectedVisitorId
                                                    ? alpha('accent', 0.15)
                                                    : 'transparent';
                                        }}
                                    >
                                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                            {v.visitorId && (
                                                <span style={{ fontFamily: 'monospace', fontSize: '11px', color: c.accent, marginRight: '6px' }}>
                                                    [{v.visitorId}]
                                                </span>
                                            )}
                                            <strong>{v.name}</strong>
                                            <span style={{ color: c.textMuted }}>
                                                {' '}• {v.rank} • {v.destination}
                                            </span>
                                        </span>
                                        <span
                                            style={{
                                                fontFamily: 'monospace',
                                                fontSize: '11px',
                                                color: c.accent,
                                                flexShrink: 0,
                                            }}
                                        >
                                            {formatTime(v.arrival)}
                                        </span>
                                    </button>
                                ))
                            )}
                        </div>
                    )}
                </div>

                {/* Read-only Visitor Fields */}                
                <div style={{ minWidth: 0 }}>
                    <label style={labelStyle}>In</label>
                    <div style={{ ...readonlyFieldStyle, fontFamily: 'monospace', color: c.textMuted }}>
                        {selectedVisitor ? formatTime(selectedVisitor.arrival) : '—'}
                    </div>
                </div>

                <div style={{ minWidth: 0 }}>
                    <label style={labelStyle}>{t('visitors.name')}</label>
                    <div style={{ ...readonlyFieldStyle, fontWeight: selectedVisitor ? 600 : 400 }}>
                        {selectedVisitor ? selectedVisitor.name : '—'}
                    </div>
                </div>

                <div style={{ minWidth: 0 }}>
                    <label style={labelStyle}>Id</label>
                    <div style={{ ...readonlyFieldStyle, fontFamily: 'monospace', color: c.textMuted }}>
                        {selectedVisitor ? selectedVisitor.visitorId || '—' : '—'}
                    </div>
                </div>

                <div style={{ minWidth: 0 }}>
                    <label style={labelStyle}>{t('visitors.rank')}</label>
                    <div style={{ ...readonlyFieldStyle, color: c.textMuted }}>
                        {selectedVisitor ? selectedVisitor.rank : '—'}
                    </div>
                </div>

                <div style={{ minWidth: 0 }}>
                    <label style={labelStyle}>{t('visitors.destination')}</label>
                    <div style={readonlyFieldStyle}>
                        {selectedVisitor ? selectedVisitor.destination : '—'}
                    </div>
                </div>

                <div style={{ minWidth: 0 }}>
                    <label style={labelStyle}>Notes</label>
                    <div style={{ ...readonlyFieldStyle, color: c.textMuted }} title={selectedVisitor?.notes || ''}>
                        {selectedVisitor ? selectedVisitor.notes || '—' : '—'}
                    </div>
                </div>

                {/* Check Out + Cancel Actions */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <button
                        type="button"
                        disabled={!selectedVisitor}
                        onClick={handleConfirmDeparture}
                        style={{
                            height: CONTROL_HEIGHT,
                            padding: '0 14px',
                            borderRadius: '6px',
                            border: `1px solid ${selectedVisitor ? alpha('warning', 0.6) : c.borderSubtle}`,
                            backgroundColor: selectedVisitor ? alpha('warning', 0.16) : alpha('bgSurface', 0.4),
                            color: selectedVisitor ? c.warning : c.textMuted,
                            fontWeight: 700,
                            fontSize: '12px',
                            cursor: selectedVisitor ? 'pointer' : 'not-allowed',
                            whiteSpace: 'nowrap',
                            boxSizing: 'border-box',
                        }}
                    >
                        {t('visitors.checkOutBtn')} ({getCurrentTimeStr()})
                    </button>

                    {selectedVisitor && (
                        <button
                            type="button"
                            onClick={handleCancelDepartureSelection}
                            title="Cancel departure selection"
                            style={{
                                height: CONTROL_HEIGHT,
                                padding: '0 10px',
                                borderRadius: '6px',
                                border: `1px solid ${c.border}`,
                                backgroundColor: 'transparent',
                                color: c.textMuted,
                                fontSize: '12px',
                                fontWeight: 600,
                                cursor: 'pointer',
                                whiteSpace: 'nowrap',
                                boxSizing: 'border-box',
                            }}
                        >
                            {t('visitors.cancelBtn')}
                        </button>
                    )}
                </div>
            </div>

            {/* 3. Summary Header & Filter Pills */}
            <div
                style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '12px',
                }}
            >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: c.textStrong }}>
                        {t('visitors.todayTitle')}
                    </h2>
                    <span style={{ fontSize: '12px', fontFamily: 'monospace', color: c.textMuted }}>
                        ({getTodayDateStr()})
                    </span>

                    {pendingCount > 0 && (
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
                                    padding: '6px 12px',
                                    borderRadius: '9999px',
                                    border: `1px solid ${active ? alpha('accent', 0.5) : c.borderSubtle}`,
                                    backgroundColor: active ? alpha('accent', 0.15) : c.bgSurface,
                                    color: active ? c.accent : c.textMuted,
                                    fontSize: '12px',
                                    fontWeight: active ? 700 : 500,
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '6px',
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

            {/* 4. Chronological Table */}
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
                                color: c.textMuted,
                                fontSize: '11px',
                                textTransform: 'uppercase',
                                letterSpacing: '0.04em',
                                zIndex: 5,
                            }}
                        >
                            <th style={{ padding: '10px 12px', width: '95px' }}>Id</th>
                            <th style={{ padding: '10px 12px', width: '95px' }}>{t('visitors.arrival')}</th>
                            <th style={{ padding: '10px 12px' }}>{t('visitors.name')}</th>
                            <th style={{ padding: '10px 12px' }}>{t('visitors.rank')}</th>
                            <th style={{ padding: '10px 12px' }}>{t('visitors.destination')}</th>
                            <th style={{ padding: '10px 12px', maxWidth: '220px' }}>Notes</th>
                            <th style={{ padding: '10px 12px', width: '95px' }}>{t('visitors.departure')}</th>
                            <th style={{ padding: '10px 12px', width: '95px' }}>{t('visitors.duration')}</th>
                            <th style={{ padding: '10px 12px', width: '165px', textAlign: 'right' }}>Status / Edit</th>
                        </tr>
                    </thead>
                    <tbody>
                        {filteredRecords.length === 0 ? (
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
                            filteredRecords.map((rec) => {
                                const isOnSite = !rec.departure;
                                const isEditing = editingId === rec.id;
                                const durationStr = formatDuration(
                                    isEditing ? editDraft.arrival : rec.arrival,
                                    isEditing ? editDraft.departure : rec.departure,
                                    nowMs
                                );

                                const cellInputStyle: React.CSSProperties = {
                                    ...inputStyle,
                                    height: '30px',
                                    padding: '0 8px',
                                    fontSize: '12px',
                                };

                                return (
                                    <tr
                                        key={rec.id}
                                        style={{
                                            borderBottom: `1px solid ${c.borderSubtle}`,
                                            backgroundColor: isOnSite ? alpha('accent', 0.03) : 'transparent',
                                        }}
                                    >
                                        <td style={{ padding: '8px 12px', fontFamily: 'monospace', fontSize: '12px', color: c.textMuted }}>
                                            {isEditing ? (
                                                <input
                                                    type="text"
                                                    value={editDraft.visitorId}
                                                    onChange={(e) => setEditDraft({ ...editDraft, visitorId: e.target.value })}
                                                    style={cellInputStyle}
                                                />
                                            ) : (
                                                rec.visitorId || '—'
                                            )}
                                        </td>

                                        <td style={{ padding: '8px 12px', fontFamily: 'monospace', color: c.textStrong }}>
                                            {isEditing ? (
                                                <input
                                                    type="datetime-local"
                                                    value={editDraft.arrival}
                                                    onChange={(e) => setEditDraft({ ...editDraft, arrival: e.target.value })}
                                                    style={{ ...cellInputStyle, width: '165px' }}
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
                                                    onChange={(e) => setEditDraft({ ...editDraft, name: e.target.value })}
                                                    style={cellInputStyle}
                                                />
                                            ) : (
                                                rec.name
                                            )}
                                        </td>

                                        <td style={{ padding: '8px 12px', color: c.textMuted }}>
                                            {isEditing ? (
                                                <input
                                                    type="text"
                                                    value={editDraft.rank}
                                                    onChange={(e) => setEditDraft({ ...editDraft, rank: e.target.value })}
                                                    style={cellInputStyle}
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
                                                    onChange={(e) => setEditDraft({ ...editDraft, destination: e.target.value })}
                                                    style={cellInputStyle}
                                                />
                                            ) : (
                                                rec.destination
                                            )}
                                        </td>

                                        <td
                                            style={{
                                                padding: '8px 12px',
                                                color: c.textMuted,
                                                fontSize: '12px',
                                                maxWidth: '220px',
                                                overflow: 'hidden',
                                                textOverflow: 'ellipsis',
                                                whiteSpace: 'nowrap',
                                            }}
                                            title={rec.notes}
                                        >
                                            {isEditing ? (
                                                <input
                                                    type="text"
                                                    maxLength={MAX_NOTES_LENGTH}
                                                    value={editDraft.notes}
                                                    onChange={(e) =>
                                                        setEditDraft({
                                                            ...editDraft,
                                                            notes: e.target.value.slice(0, MAX_NOTES_LENGTH),
                                                        })
                                                    }
                                                    style={cellInputStyle}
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
                                                    onChange={(e) => setEditDraft({ ...editDraft, departure: e.target.value })}
                                                    style={{ ...cellInputStyle, width: '100px' }}
                                                />
                                            ) : (
                                                rec.departure || '—'
                                            )}
                                        </td>

                                        <td
                                            style={{
                                                padding: '8px 12px',
                                                fontFamily: 'monospace',
                                                fontWeight: isOnSite ? 600 : 400,
                                                color: isOnSite ? c.accentBright : c.textMuted,
                                            }}
                                        >
                                            {durationStr}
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
                                                                padding: '4px 9px',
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
                                                                fontSize: '11px',
                                                                fontFamily: 'monospace',
                                                                padding: '3px 7px',
                                                                borderRadius: '9999px',
                                                                backgroundColor: isOnSite
                                                                    ? alpha('accent', 0.14)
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
                                                                padding: '4px 9px',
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
