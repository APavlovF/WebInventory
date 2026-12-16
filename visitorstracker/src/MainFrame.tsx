import { useState, useEffect } from 'react';
import Sidebar, { type TabType } from './Sidebar';
import PreferencesBar from './PreferencesBar';
import VisitorsCanvas from './VisitorsCanvas';
import HistoryCanvas from './HistoryCanvas';
import {
    clearDemoVisitors,
    countPendingVisitors,
    finishUserSession,
    flushPendingVisitors,
    formatDisplayDate,
    SESSION_EXPIRED_EVENT,
} from './services/visitorSync';
import { useI18n } from './i18n/useI18n';
import type { TKey } from './i18n/en';
import { c, alpha, type ThemeName } from '../../inventoryui/src/theme/themes';
import LoginModal from '../../inventoryui/src/components/LoginModal';
import { I18nProvider as I18nProvider } from '../../inventoryui/src/i18n/I18nContext';

const SUPPORT_EMAIL = 'pavlovfontanka@gmail.com';
const DEFAULT_LOGO = './favicon.svg';

const getTodayDateStr = () => {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
};

const tabTitleKey: Record<TabType, TKey> = {
    today: 'nav.today',
    history: 'nav.history',
    settings: 'nav.settings',
};

interface MainFrameProps {
    theme: ThemeName;
    setTheme: (theme: ThemeName) => void;
}

export default function MainFrame({ theme, setTheme }: MainFrameProps) {
    const { t } = useI18n();
    const [activeTab, setActiveTab] = useState<TabType>('today');
    const [pendingSyncCount, setPendingSyncCount] = useState<number>(0);
    const [isLoginOpen, setIsLoginOpen] = useState<boolean>(false);
    const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => Boolean(localStorage.getItem('authToken')));
    const [todayDateStr, setTodayDateStr] = useState<string>(getTodayDateStr);

    useEffect(() => {
        const checkDateRollover = () => {
            const current = getTodayDateStr();
            setTodayDateStr((prev) => (prev !== current ? current : prev));
        };
        const interval = window.setInterval(checkDateRollover, 60_000);
        return () => clearInterval(interval);
    }, []);

    const footerLinkStyle: React.CSSProperties = {
        background: 'none',
        border: 'none',
        padding: 0,
        color: c.textMuted,
        textDecoration: 'underline',
        cursor: 'pointer',
        fontSize: '11px',
        fontFamily: 'inherit',
    };

    const renderViewport = () => {
        switch (activeTab) {
            case 'today':
                return (
                    <VisitorsCanvas
                        key={isAuthenticated ? 'live' : 'demo'}
                        todayDate={todayDateStr}
                        onPendingCountChange={setPendingSyncCount}
                    />
                );
            case 'history':
                return (
                    <HistoryCanvas
                        key={isAuthenticated ? 'history-live' : 'history-demo'}
                        isAuthenticated={isAuthenticated}
                    />
                );
            case 'settings':
                return <div style={{ padding: '24px', color: c.textMuted }}>Settings (coming next)</div>;
        }
    };

    const hasPending = pendingSyncCount > 0;

    // Ends the session. Order matters: finishUserSession() must run while authToken/authUser still
    // identify the user, so it can drop their synced records and keep only the pending ones.
    const signOut = () => {
        finishUserSession();
        localStorage.removeItem('authToken');
        localStorage.removeItem('authUser');
        localStorage.removeItem('session_login_time');
        setPendingSyncCount(0);
        setIsAuthenticated(false);
    };

    // Server answered 401 (session timed out): sign out automatically; pending records stay stored for this user
    useEffect(() => {
        const onUnauthorized = () => {
            if (!localStorage.getItem('authToken')) return; // already signed out
            signOut();
            setIsLoginOpen(true);
        };
        window.addEventListener(SESSION_EXPIRED_EVENT, onUnauthorized);
        return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onUnauthorized);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const handleAuthClick = async () => {
        if (!isAuthenticated) {
            setIsLoginOpen(true);
            return;
        }

        // Last attempt to push unsynced records before leaving
        if (countPendingVisitors() > 0) {
            await flushPendingVisitors(() => { });
            const stillPending = countPendingVisitors();
            if (
                stillPending > 0 &&
                !window.confirm(
                    `${stillPending} record(s) have not reached the server yet. They stay saved on this device and are sent the next time you sign in. Sign out now?`
                )
            ) {
                return;
            }
        }
        signOut();
    };

    const getTabTitle = (tab: TabType): string => {
        if (tab === 'today') {
            return formatDisplayDate(todayDateStr); // "Dec 15, 2026"
        }
        return t(tabTitleKey[tab]);
    };

    return (
        <div
            style={{
                display: 'flex',
                width: '100%',
                height: '100%',
                overflow: 'hidden',
                backgroundColor: c.bgApp,
                color: c.text,
                fontFamily: 'sans-serif',
                margin: 0,
                padding: 0,
                boxSizing: 'border-box',
            }}
        >
            <Sidebar activeTab={activeTab} setActiveTab={setActiveTab} />

            <main
                style={{
                    position: 'relative',
                    width: 'calc(100vw - 240px)',
                    height: '100%',
                    backgroundColor: c.bgMain,
                    padding: '20px 24px 12px 24px',
                    display: 'flex',
                    flexDirection: 'column',
                    boxSizing: 'border-box',
                    overflow: 'hidden',
                }}
            >
                <header
                    style={{
                        display: 'grid',
                        gridTemplateColumns: '1fr auto 1fr',
                        alignItems: 'center',
                        gap: '16px',
                        marginBottom: '16px',
                        borderBottom: `1px solid ${c.borderSubtle}`,
                        paddingBottom: '12px',
                    }}
                >
                    {/* Upper-left corner: Logo + Sync Status Pill + App Name */}
                    <div
                        style={{
                            justifySelf: 'start',
                            display: 'flex',
                            flexDirection: 'row',
                            alignItems: 'center',
                            flexWrap: 'nowrap',
                            gap: '10px',
                            minWidth: 0,
                        }}
                    >
                        <div
                            style={{
                                width: '36px',
                                height: '36px',
                                flexShrink: 0,
                                overflow: 'hidden',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                            }}
                        >
                            <img
                                src={DEFAULT_LOGO}
                                alt="Logo"
                                style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                            />
                        </div>

                        <span
                            style={{
                                fontSize: '12px',
                                fontWeight: 700,
                                fontFamily: 'monospace',
                                padding: '4px 10px',
                                borderRadius: '9999px',
                                border: `1.5px solid ${!isAuthenticated
                                        ? c.danger
                                        : alpha(hasPending ? 'warning' : 'accent', 0.4)
                                    }`,
                                color: !isAuthenticated
                                    ? c.danger
                                    : hasPending
                                        ? c.warning
                                        : c.accent,
                                backgroundColor: alpha(
                                    !isAuthenticated ? 'danger' : hasPending ? 'warning' : 'accent',
                                    !isAuthenticated ? 0.08 : 0.05
                                ),
                                whiteSpace: 'nowrap',
                            }}
                        >
                            {!isAuthenticated
                                ? 'DEMO'
                                : hasPending
                                    ? `LOCAL QUEUE (${pendingSyncCount})`
                                    : 'SYNCED'}
                        </span>

                        <span
                            style={{
                                fontSize: '14px',
                                fontWeight: 700,
                                color: c.textStrong,
                                whiteSpace: 'nowrap',
                                letterSpacing: '-0.01em',
                            }}
                        >
                            {t('app.name')}
                        </span>
                    </div>

                    {/* Horizontal center: Active Tab Title */}
                    <h1
                        style={{
                            fontSize: '20px',
                            fontWeight: 600,
                            color: c.textStrong,
                            margin: 0,
                            textAlign: 'center',
                            whiteSpace: 'nowrap',
                        }}
                    >
                        {getTabTitle(activeTab)}
                    </h1>

                    {/* Upper-right corner: Theme Switcher + Sign In */}
                    <div
                        style={{
                            justifySelf: 'end',
                            display: 'flex',
                            flexDirection: 'row',
                            alignItems: 'center',
                            flexWrap: 'nowrap',
                            gap: '12px',
                        }}
                    >
                        <PreferencesBar theme={theme} setTheme={setTheme} />

                        <span style={{ width: '1px', height: '16px', backgroundColor: c.borderSubtle }} />

                        <button
                            type="button"
                            onClick={handleAuthClick}
                            style={{
                                padding: '6px 14px',
                                backgroundColor: c.accent,
                                color: c.onAccent,
                                border: 'none',
                                borderRadius: '6px',
                                fontSize: '12px',
                                fontWeight: 'bold',
                                fontFamily: 'monospace',
                                cursor: 'pointer',
                                whiteSpace: 'nowrap',
                                boxShadow: `0 2px 8px ${alpha('accent', 0.2)}`,
                            }}
                        >
                            {isAuthenticated ? 'Sign out' : t('sidebar.signIn')}
                        </button>
                    </div>
                </header>

                {/* Main Canvas */}
                <div
                    style={{
                        position: 'relative',
                        flex: 1,
                        width: '100%',
                        borderRadius: '12px',
                        overflow: 'hidden',
                        border: `1px solid ${c.borderSubtle}`,
                        backgroundColor: alpha('bgSurface', 0.2),
                    }}
                >
                    {renderViewport()}
                </div>

                {/* Footer */}
                <footer
                    style={{
                        marginTop: '10px',
                        paddingTop: '8px',
                        borderTop: `1px solid ${c.borderSubtle}`,
                        display: 'flex',
                        flexWrap: 'wrap',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '12px',
                        fontSize: '11px',
                        color: c.textMuted,
                    }}
                >
                    <div>{t('footer.tagline')}</div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                        <button type="button" onClick={() => { }} style={footerLinkStyle}>
                            {t('legal.termsTitle')}
                        </button>
                        <span>•</span>
                        <button type="button" onClick={() => { }} style={footerLinkStyle}>
                            {t('legal.privacyTitle')}
                        </button>
                        <span>•</span>
                        <button type="button" onClick={() => { }} style={footerLinkStyle}>
                            {t('legal.refundTitle')}
                        </button>
                        <span>•</span>
                        <a href={`mailto:${SUPPORT_EMAIL}`} style={{ color: c.accent, textDecoration: 'none' }}>
                            {SUPPORT_EMAIL}
                        </a>
                    </div>
                </footer>
            </main>

            {isLoginOpen && (
                <I18nProvider>
                    <LoginModal
                        onClose={() => setIsLoginOpen(false)}
                        onSuccess={() => {
                            clearDemoVisitors(); // demo records must never reach a real account
                            setIsAuthenticated(true);
                            setIsLoginOpen(false);
                        }}
                    />
                </I18nProvider>
            )}

        </div>
    );
}
