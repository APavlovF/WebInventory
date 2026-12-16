import { useState, useMemo } from 'react';
import { c, alpha } from '../../inventoryui/src/theme/themes';
import { useI18n } from './i18n/useI18n';
import {
    fetchVisitorsByDateRange,
    formatDisplayDate,
    type VisitorRecord,
} from './services/visitorSync';

type SortColumn = 'arrival' | 'name' | 'visitorId' | 'rank' | 'destination' | 'departure' | 'duration';
type SortDirection = 'asc' | 'desc';
type ExportFormat = 'csv' | 'excel';

const API_ROOT = import.meta.env.VITE_API_URL ?? 'https://localhost:7045';
const EXPORT_ENDPOINTS: Record<ExportFormat, string> = {
    csv: `${API_ROOT}/api/visitor/export/csv`,
    excel: `${API_ROOT}/api/visitor/export/excel`,
};

const getDurationMinutes = (arrivalIso: string, departureTime: string): number | null => {
    if (!departureTime) return null;
    const arrivalPart = arrivalIso.split('T')[1];
    if (!arrivalPart) return null;

    const [arrH, arrM] = arrivalPart.split(':').map(Number);
    const [endH, endM] = departureTime.split(':').map(Number);

    if (Number.isNaN(arrH) || Number.isNaN(arrM) || Number.isNaN(endH) || Number.isNaN(endM)) {
        return null;
    }

    let diff = (endH * 60 + endM) - (arrH * 60 + arrM);
    if (diff < 0) diff += 24 * 60;
    return diff;
};

const formatDurationMinutes = (diff: number | null): string => {
    if (diff === null) return '—';
    const hours = Math.floor(diff / 60);
    const mins = diff % 60;
    return hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;
};

const formatDateTimeCell = (isoDateTime: string) => {
    const [datePart, timePart] = isoDateTime.split('T');
    if (!datePart) return isoDateTime;
    return `${formatDisplayDate(datePart)} ${timePart ?? ''}`.trim();
};

interface HistoryCanvasProps {
    isAuthenticated: boolean;
}

export default function HistoryCanvas({ isAuthenticated }: HistoryCanvasProps) {
    const { t } = useI18n();

    const [fromDate, setFromDate] = useState('');
    const [toDate, setToDate] = useState('');
    const [records, setRecords] = useState<VisitorRecord[]>([]);
    const [hasSearched, setHasSearched] = useState(false);
    const [isLoading, setIsLoading] = useState(false);
    const [exportingFormat, setExportingFormat] = useState<ExportFormat | null>(null);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    const [destinationFilter, setDestinationFilter] = useState('');
    const [searchFilter, setSearchFilter] = useState('');
    const [sortBy, setSortBy] = useState<SortColumn>('arrival');
    const [sortDir, setSortDir] = useState<SortDirection>('desc');

    const dateRangeError = useMemo(() => {
        if (fromDate && toDate && toDate < fromDate) {
            return 'End date must be on or after start date.';
        }
        return null;
    }, [fromDate, toDate]);

    const uniqueDestinations = useMemo(() => {
        const set = new Set<string>();
        records.forEach((r) => {
            if (r.destination && r.destination !== '—') set.add(r.destination);
        });
        return Array.from(set).sort((a, b) => a.localeCompare(b));
    }, [records]);

    const filteredAndSortedRecords = useMemo(() => {
        let list = records;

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
                    const durA = getDurationMinutes(a.arrival, a.departure) ?? -1;
                    const durB = getDurationMinutes(b.arrival, b.departure) ?? -1;
                    return (durA - durB) * dir;
                }
            }
        });
    }, [records, destinationFilter, searchFilter, sortBy, sortDir]);

    if (!isAuthenticated) {
        return (
            <div
                style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    height: '100%',
                    padding: '24px',
                    color: c.textMuted,
                    fontSize: '14px',
                    fontWeight: 500,
                }}
            >
                Disabled in demo mode
            </div>
        );
    }

    const handleLoadHistory = async (e: React.SubmitEvent<HTMLFormElement>) => {
        e.preventDefault();
        if (dateRangeError) return;

        setIsLoading(true);
        setErrorMsg(null);

        try {
            const fromIso = fromDate ? `${fromDate}T00:00:00` : undefined;
            const toIso = toDate ? `${toDate}T23:59:59` : undefined;
            const data = await fetchVisitorsByDateRange(fromIso, toIso);
            setRecords(data);
            setHasSearched(true);
        } catch (err) {
            setErrorMsg(err instanceof Error ? err.message : 'Failed to load history records.');
        } finally {
            setIsLoading(false);
        }
    };

    const handleExport = async (format: ExportFormat) => {
        if (dateRangeError) return;

        setExportingFormat(format);
        setErrorMsg(null);

        try {
            const params = new URLSearchParams();
            if (fromDate) params.append('from', `${fromDate}T00:00:00`);
            if (toDate) params.append('to', `${toDate}T23:59:59`);

            const query = params.toString();
            const url = `${EXPORT_ENDPOINTS[format]}${query ? `?${query}` : ''}`;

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
            const fallbackName = `visitors_${fromDate || 'all'}_to_${toDate || 'now'}.${format === 'csv' ? 'csv' : 'xlsx'}`;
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
        } catch (err) {
            setErrorMsg(err instanceof Error ? err.message : 'Export failed.');
        } finally {
            setExportingFormat(null);
        }
    };

    const handleSortToggle = (col: SortColumn) => {
        if (sortBy === col) {
            setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
        } else {
            setSortBy(col);
            setSortDir(col === 'arrival' || col === 'duration' ? 'desc' : 'asc');
        }
    };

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

    const isActionDisabled = isLoading || exportingFormat !== null || Boolean(dateRangeError);

    const exportBtnStyle = (format: ExportFormat): React.CSSProperties => ({
        height: CONTROL_HEIGHT,
        padding: '0 14px',
        borderRadius: '6px',
        border: `1px solid ${c.border}`,
        backgroundColor: c.bgSurface,
        color: c.textStrong,
        fontWeight: 600,
        fontSize: '12px',
        cursor: dateRangeError ? 'not-allowed' : exportingFormat !== null ? 'wait' : 'pointer',
        whiteSpace: 'nowrap',
        opacity: dateRangeError || (exportingFormat !== null && exportingFormat !== format) ? 0.55 : 1,
        boxSizing: 'border-box',
    });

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

    const hasActiveTextFilters = Boolean(destinationFilter.trim() || searchFilter.trim());
    const displayedError = dateRangeError || errorMsg;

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
            {/* 1. DATE RANGE QUERY + EXPORT BAR */}
            <form
                onSubmit={handleLoadHistory}
                style={{
                    backgroundColor: alpha('bgSurface', 0.6),
                    border: `1px solid ${c.borderSubtle}`,
                    borderRadius: '10px',
                    padding: '14px 16px',
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'end',
                    gap: '12px',
                }}
            >
                <div style={{ width: '170px' }}>
                    <label style={labelStyle}>Start Date (Optional)</label>
                    <input
                        type="date"
                        value={fromDate}
                        max={toDate || undefined}
                        onChange={(e) => {
                            setFromDate(e.target.value);
                            setErrorMsg(null);
                        }}
                        style={{
                            ...inputStyle,
                            borderColor: dateRangeError ? c.danger : c.border,
                        }}
                    />
                </div>

                <div style={{ width: '170px' }}>
                    <label style={labelStyle}>End Date (Optional)</label>
                    <input
                        type="date"
                        value={toDate}
                        min={fromDate || undefined}
                        onChange={(e) => {
                            setToDate(e.target.value);
                            setErrorMsg(null);
                        }}
                        style={{
                            ...inputStyle,
                            borderColor: dateRangeError ? c.danger : c.border,
                        }}
                    />
                </div>

                <button
                    type="submit"
                    disabled={isActionDisabled}
                    style={{
                        height: CONTROL_HEIGHT,
                        padding: '0 18px',
                        borderRadius: '6px',
                        border: 'none',
                        backgroundColor: c.accent,
                        color: c.onAccent,
                        fontWeight: 700,
                        fontSize: '13px',
                        cursor: dateRangeError ? 'not-allowed' : isLoading ? 'wait' : 'pointer',
                        whiteSpace: 'nowrap',
                        opacity: dateRangeError || isLoading ? 0.65 : 1,
                        boxSizing: 'border-box',
                    }}
                >
                    {isLoading ? 'Loading…' : 'Load Entries'}
                </button>

                {(fromDate || toDate) && (
                    <button
                        type="button"
                        onClick={() => {
                            setFromDate('');
                            setToDate('');
                            setErrorMsg(null);
                        }}
                        style={{
                            height: CONTROL_HEIGHT,
                            padding: '0 12px',
                            borderRadius: '6px',
                            border: `1px solid ${c.border}`,
                            backgroundColor: 'transparent',
                            color: c.textMuted,
                            fontSize: '12px',
                            cursor: 'pointer',
                            boxSizing: 'border-box',
                        }}
                    >
                        Clear Dates
                    </button>
                )}

                <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <button
                        type="button"
                        disabled={isActionDisabled}
                        onClick={() => void handleExport('csv')}
                        style={exportBtnStyle('csv')}
                    >
                        {exportingFormat === 'csv' ? 'Exporting CSV…' : 'Export CSV'}
                    </button>

                    <button
                        type="button"
                        disabled={isActionDisabled}
                        onClick={() => void handleExport('excel')}
                        style={exportBtnStyle('excel')}
                    >
                        {exportingFormat === 'excel' ? 'Exporting Excel…' : 'Export Excel'}
                    </button>
                </div>

                {displayedError && (
                    <div style={{ width: '100%', fontSize: '12px', color: c.danger, fontWeight: 500 }}>
                        {displayedError}
                    </div>
                )}
            </form>

            {/* 2. RESULTS HEADER + DESTINATION & TEXT SEARCH FILTERS */}
            <div
                style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '10px',
                }}
            >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: c.textStrong }}>
                        {t('nav.history')}
                    </h2>
                    {hasSearched && (
                        <span style={{ fontSize: '12px', fontFamily: 'monospace', color: c.textMuted }}>
                            ({filteredAndSortedRecords.length} {filteredAndSortedRecords.length === 1 ? 'entry' : 'entries'})
                        </span>
                    )}
                </div>

                {records.length > 0 && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <div style={{ position: 'relative', width: '180px' }}>
                            <input
                                type="text"
                                list="history-destinations-list"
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
                            <datalist id="history-destinations-list">
                                {uniqueDestinations.map((dest) => (
                                    <option key={dest} value={dest} />
                                ))}
                            </datalist>
                            {destinationFilter && (
                                <button
                                    type="button"
                                    onClick={() => setDestinationFilter('')}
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

                        {hasActiveTextFilters && (
                            <button
                                type="button"
                                onClick={() => {
                                    setDestinationFilter('');
                                    setSearchFilter('');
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
                    </div>
                )}
            </div>

            {/* 3. READ-ONLY HISTORICAL TABLE */}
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
                            {renderSortHeader('arrival', t('visitors.arrival'), '175px')}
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
                        </tr>
                    </thead>
                    <tbody>
                        {filteredAndSortedRecords.length === 0 ? (
                            <tr>
                                <td
                                    colSpan={8}
                                    style={{
                                        padding: '32px',
                                        textAlign: 'center',
                                        color: c.textMuted,
                                    }}
                                >
                                    {isLoading
                                        ? 'Loading archive entries…'
                                        : !hasSearched
                                            ? 'Enter optional start and end dates above and click "Load Entries".'
                                            : t('visitors.empty')}
                                </td>
                            </tr>
                        ) : (
                            filteredAndSortedRecords.map((rec) => {
                                const durationLabel = formatDurationMinutes(
                                    getDurationMinutes(rec.arrival, rec.departure)
                                );

                                return (
                                    <tr
                                        key={rec.id}
                                        style={{
                                            borderBottom: `1px solid ${c.borderSubtle}`,
                                        }}
                                    >
                                        <td style={{ padding: '8px 12px', fontFamily: 'monospace', color: c.textStrong }}>
                                            {formatDateTimeCell(rec.arrival)}
                                        </td>
                                        <td style={{ padding: '8px 12px', fontWeight: 600, color: c.text }}>
                                            {rec.name}
                                        </td>
                                        <td
                                            style={{
                                                padding: '8px 12px',
                                                fontFamily: 'monospace',
                                                fontSize: '12px',
                                                color: c.textMuted,
                                            }}
                                        >
                                            {rec.visitorId || '—'}
                                        </td>
                                        <td style={{ padding: '8px 12px', color: c.textMuted }}>
                                            {rec.rank || '—'}
                                        </td>
                                        <td style={{ padding: '8px 12px', color: c.text }}>
                                            {rec.destination || '—'}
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
                                            {rec.notes || '—'}
                                        </td>
                                        <td style={{ padding: '8px 12px', fontFamily: 'monospace', color: c.textMuted }}>
                                            {rec.departure || '—'}
                                        </td>
                                        <td
                                            style={{
                                                padding: '8px 12px',
                                                fontFamily: 'monospace',
                                                fontWeight: 600,
                                                color: c.textMuted,
                                            }}
                                        >
                                            {durationLabel}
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
