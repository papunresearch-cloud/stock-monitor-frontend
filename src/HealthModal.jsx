import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';

const FIREBASE_DB_URL = 'https://stock-dashboard-5c25c-default-rtdb.asia-southeast1.firebasedatabase.app';

// 2026 Default NSE Exchange Holidays Fallback
const NSE_HOLIDAYS_2026 = {
  "2026-01-15": "Municipal Corporation Election",
  "2026-01-26": "Republic Day",
  "2026-03-03": "Holi",
  "2026-03-26": "Shri Ram Navami",
  "2026-03-31": "Shri Mahavir Jayanti",
  "2026-04-03": "Good Friday",
  "2026-04-14": "Dr. Baba Saheb Ambedkar Jayanti",
  "2026-05-01": "Maharashtra Day",
  "2026-05-28": "Bakri Id",
  "2026-06-26": "Muharram",
  "2026-09-14": "Ganesh Chaturthi",
  "2026-10-02": "Mahatma Gandhi Jayanti",
  "2026-10-20": "Dussehra",
  "2026-11-08": "Diwali Laxmi Pujan (Muhurat Trading)",
  "2026-11-10": "Diwali-Balipratipada",
  "2026-11-24": "Gurunanak Jayanti",
  "2026-12-25": "Christmas"
};

export default function HealthModal({ 
  isOpen, 
  onClose, 
  healthData, 
  firebasePing, 
  frontendStatus 
}) {
  const [currentIstTime, setCurrentIstTime] = useState('');
  const [nowEpoch, setNowEpoch] = useState(() => Date.now() / 1000);
  const [calendarHolidays, setCalendarHolidays] = useState(NSE_HOLIDAYS_2026);
  const [stocksData, setStocksData] = useState(null);
  const [nseiParamTime, setNseiParamTime] = useState('Fetching...');
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [searchFilter, setSearchFilter] = useState('');

  // 1. Live Clock Tracker: DD.MM.YY || HH:MM:SS (Asia/Kolkata)
  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: '2-digit',
        year: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
      }).formatToParts(now);

      const d = parts.find(p => p.type === 'day')?.value || '00';
      const m = parts.find(p => p.type === 'month')?.value || '00';
      const y = parts.find(p => p.type === 'year')?.value || '00';
      const hh = parts.find(p => p.type === 'hour')?.value || '00';
      const mm = parts.find(p => p.type === 'minute')?.value || '00';
      const ss = parts.find(p => p.type === 'second')?.value || '00';

      setCurrentIstTime(`${d}.${m}.${y} || ${hh}:${mm}:${ss}`);
      setNowEpoch(now.getTime() / 1000);
    };

    updateClock();
    const interval = setInterval(updateClock, 1000);
    return () => clearInterval(interval);
  }, []);

  // 2. Fetch Detailed Data on Open (Holidays, Stocks, and Robust ^NSEI Param Fetch)
  useEffect(() => {
    if (!isOpen) return;

    let isMounted = true;
    const fetchModalDetails = async () => {
      setLoadingDetails(true);
      try {
        const timestamp = Date.now();

        // Query Holidays, Stocks, and Param node with fallback
        const [calRes, stocksRes, nseiDirectRes, paramRootRes] = await Promise.all([
          fetch(`${FIREBASE_DB_URL}/config/nse_calendar/holidays.json?_=${timestamp}`).catch(() => null),
          fetch(`${FIREBASE_DB_URL}/stocks.json?_=${timestamp}`).catch(() => null),
          fetch(`${FIREBASE_DB_URL}/param/%5ENSEI.json?_=${timestamp}`).catch(() => null),
          fetch(`${FIREBASE_DB_URL}/param.json?shallow=false&_=${timestamp}`).catch(() => null)
        ]);

        if (calRes && calRes.ok) {
          const calData = await calRes.json();
          if (calData && typeof calData === 'object' && isMounted) {
            setCalendarHolidays(prev => ({ ...prev, ...calData }));
          }
        }

        if (stocksRes && stocksRes.ok) {
          const sData = await stocksRes.json();
          if (isMounted) setStocksData(sData);
        }

        // Resolve ^NSEI parameter timestamp reliably
        let resolvedNseiData = null;

        if (nseiDirectRes && nseiDirectRes.ok) {
          const p = await nseiDirectRes.json();
          if (p && typeof p === 'object') resolvedNseiData = p;
        }

        if (!resolvedNseiData && paramRootRes && paramRootRes.ok) {
          const allParams = await paramRootRes.json();
          if (allParams && typeof allParams === 'object') {
            resolvedNseiData = allParams['^NSEI'] || allParams['%5ENSEI'] || allParams['NIFTY50'] || allParams['NIFTY_50'] || Object.values(allParams)[0];
          }
        }

        if (isMounted) {
          if (resolvedNseiData) {
            const dateStr = resolvedNseiData.DATE || resolvedNseiData.date || '';
            const timeStr = resolvedNseiData.TIME || resolvedNseiData.time || '';
            const updated = resolvedNseiData.updated_at || resolvedNseiData.timestamp || resolvedNseiData.last_calc_time || '';

            if (dateStr && timeStr) {
              setNseiParamTime(`${dateStr} || ${timeStr}`);
            } else if (updated) {
              setNseiParamTime(updated);
            } else if (dateStr) {
              setNseiParamTime(dateStr);
            } else {
              setNseiParamTime('Updated (No time key)');
            }
          } else {
            setNseiParamTime('No record');
          }
        }
      } catch (err) {
        console.error("Error fetching telemetry details:", err);
        if (isMounted) setNseiParamTime('Error');
      } finally {
        if (isMounted) setLoadingDetails(false);
      }
    };

    fetchModalDetails();
    return () => { isMounted = false; };
  }, [isOpen]);

  // 3. Heartbeat Pulse & Lag Calculations
  const sys = healthData || {};
  const sync = sys.sync_data || {};
  const screenerSync = sys.screener_sync || {};

  let lagSeconds = null;
  let isBackendAlive = false;
  if (sys.heartbeat_epoch) {
    lagSeconds = Math.max(0, Math.round(nowEpoch - parseFloat(sys.heartbeat_epoch)));
    isBackendAlive = lagSeconds <= 360;
  }

  // Render Server Lifecycle Telemetry (Start, Stop, Running Hours)
  const lastStartTime = sys.last_start_time || 'No record';
  const lastStopTime = sys.last_stop_time || 'No record';
  const startEpochVal = sys.start_epoch ? parseFloat(sys.start_epoch) : null;
  const stopEpochVal = sys.stop_epoch ? parseFloat(sys.stop_epoch) : null;
  const isActiveSession = Boolean(
    startEpochVal && (
      isBackendAlive ||
      (sys.backend_power === 'RUNNING' && (!stopEpochVal || startEpochVal >= stopEpochVal))
    )
  );

  let runningHoursValue = '0.00';
  let runningHoursLabel = 'No session recorded';
  if (isActiveSession) {
    runningHoursValue = Math.max(0, (nowEpoch - startEpochVal) / 3600).toFixed(2);
    runningHoursLabel = 'Active Session Uptime';
  } else if (sys.last_running_hours !== undefined && sys.last_running_hours !== null) {
    runningHoursValue = Math.max(0, parseFloat(sys.last_running_hours) || 0).toFixed(2);
    runningHoursLabel = 'Last Completed Session';
  } else if (startEpochVal && stopEpochVal && stopEpochVal >= startEpochVal) {
    runningHoursValue = ((stopEpochVal - startEpochVal) / 3600).toFixed(2);
    runningHoursLabel = 'Last Completed Session';
  }

  // Screener Database details resolution
  const screenerDbDate = screenerSync['Date of database data'] || 'N/A';
  const screenerRunTime = screenerSync.last_updated || screenerSync.sync_triggered_at || 'Never';

  // 4. Market Live, Today's Status & Next Day Evaluation
  const marketAnalysis = useMemo(() => {
    const now = new Date();
    const istParts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).formatToParts(now);

    const year = parseInt(istParts.find(p => p.type === 'year')?.value || '2026', 10);
    const month = parseInt(istParts.find(p => p.type === 'month')?.value || '1', 10);
    const day = parseInt(istParts.find(p => p.type === 'day')?.value || '1', 10);
    const hour = parseInt(istParts.find(p => p.type === 'hour')?.value || '0', 10);
    const minute = parseInt(istParts.find(p => p.type === 'minute')?.value || '0', 10);

    const todayDateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const todayDayOfWeek = new Date(Date.UTC(year, month - 1, day)).getUTCDay();

    const isWeekend = (todayDayOfWeek === 0 || todayDayOfWeek === 6);
    const isTodayHoliday = Boolean(calendarHolidays[todayDateStr]);
    
    let todayStatus = 'Trading day';
    let todayDetail = 'Regular Session (09:15 - 15:30)';

    if (isWeekend) {
      todayStatus = 'Holiday';
      todayDetail = `Weekend (${todayDayOfWeek === 6 ? 'Saturday' : 'Sunday'})`;
    } else if (isTodayHoliday) {
      todayStatus = 'Holiday';
      todayDetail = calendarHolidays[todayDateStr];
    }

    const isMarketHours = (hour > 9 || (hour === 9 && minute >= 15)) && (hour < 15 || (hour === 15 && minute <= 30));
    let isLive = false;
    let liveReason = 'Outside Market Hours';

    if (isWeekend || isTodayHoliday) {
      liveReason = todayDetail;
    } else if (isMarketHours) {
      isLive = true;
      liveReason = 'Regular Trading Hours (09:15 - 15:30 IST)';
    }

    const nextDateObj = new Date(Date.UTC(year, month - 1, day + 1));
    const nextY = nextDateObj.getUTCFullYear();
    const nextM = String(nextDateObj.getUTCMonth() + 1).padStart(2, '0');
    const nextD = String(nextDateObj.getUTCDate()).padStart(2, '0');
    const nextDateStr = `${nextY}-${nextM}-${nextD}`;
    const nextDayOfWeek = nextDateObj.getUTCDay();

    let nextDayStatus = 'Trading day';
    let nextDayDetail = nextDateStr;

    if (nextDateStr === '2026-11-08') {
      nextDayStatus = 'Special Trading day';
      nextDayDetail = 'Diwali Laxmi Pujan (Muhurat Trading)';
    } else if (nextDayOfWeek === 0 || nextDayOfWeek === 6) {
      nextDayStatus = 'Holiday';
      nextDayDetail = `Weekend (${nextDayOfWeek === 6 ? 'Saturday' : 'Sunday'})`;
    } else if (calendarHolidays[nextDateStr]) {
      nextDayStatus = 'Holiday';
      nextDayDetail = calendarHolidays[nextDateStr];
    }

    return {
      isLive,
      liveReason,
      todayStatus,
      todayDetail,
      nextDayStatus,
      nextDayDetail
    };
  }, [calendarHolidays]);

  // 5. Parse Stocks & Indices Table with Time Stamp for Index-0 & Index-1
  const parsedLedger = useMemo(() => {
    if (!stocksData || typeof stocksData !== 'object') return [];

    const rows = [];
    for (const [symbol, candles] of Object.entries(stocksData)) {
      if (!candles || typeof candles !== 'object') continue;

      const keys = Object.keys(candles)
        .map(k => parseInt(k, 10))
        .filter(n => !isNaN(n))
        .sort((a, b) => a - b);

      if (keys.length === 0) continue;

      const c0 = candles['0'] || candles[0];
      let index0Display = 'None / Cleared';
      if (c0 && c0.date) {
        index0Display = c0.time ? `${c0.date} || ${c0.time}` : c0.date;
      }

      const c1 = candles['1'] || candles[1];
      let index1Display = 'N/A';
      if (c1 && c1.date) {
        index1Display = c1.time ? `${c1.date} || ${c1.time}` : `${c1.date} || 15:30:00`;
      }

      const maxKey = keys[keys.length - 1];
      const lastIndexDate = candles[String(maxKey)]?.date || 'N/A';
      const totalBars = keys.length;

      rows.push({
        symbol,
        index0Display,
        index1Display,
        lastIndexDate,
        maxKey,
        totalBars
      });
    }

    rows.sort((a, b) => {
      if (a.symbol.startsWith('^') && !b.symbol.startsWith('^')) return -1;
      if (!a.symbol.startsWith('^') && b.symbol.startsWith('^')) return 1;
      return a.symbol.localeCompare(b.symbol);
    });

    return rows;
  }, [stocksData]);

  const filteredLedger = useMemo(() => {
    if (!searchFilter.trim()) return parsedLedger;
    const term = searchFilter.toUpperCase().trim();
    return parsedLedger.filter(row => row.symbol.toUpperCase().includes(term));
  }, [parsedLedger, searchFilter]);

  if (!isOpen) return null;

  const modalNode = (
    <div style={{
      position: 'fixed',
      top: 0, 
      left: 0, 
      right: 0, 
      bottom: 0,
      width: '100vw',
      height: '100vh',
      backgroundColor: 'rgba(0, 0, 0, 0.85)',
      backdropFilter: 'blur(5px)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 99999,
      padding: '10px',
      pointerEvents: 'auto',
      boxSizing: 'border-box'
    }}>
      <div style={{
        backgroundColor: '#0a0d14',
        border: '2px solid #00BCD4',
        borderRadius: '12px',
        width: '98%',
        maxWidth: '1280px',
        maxHeight: '92vh',
        display: 'flex',
        flexDirection: 'column',
        boxShadow: '0 0 35px rgba(0, 188, 212, 0.35)',
        color: '#f0f0f0',
        overflow: 'hidden',
        fontFamily: 'Segoe UI, Roboto, sans-serif'
      }}>

        {/* ========================================================================= */}
        {/* HEADER & CLOCK & SQUARE CLOSE BUTTON */}
        {/* ========================================================================= */}
        <div style={{
          padding: '12px 20px',
          borderBottom: '1px solid #1a2332',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          backgroundColor: '#0f172a'
        }}>
          <div>
            <h2 style={{ margin: 0, color: '#00BCD4', fontSize: '18px', letterSpacing: '1.5px', textTransform: 'uppercase' }}>
              DATABASE INTEGRITY & TELEMETRY
            </h2>
            <div style={{ color: '#00E676', fontSize: '13px', fontWeight: 'bold', marginTop: '3px', letterSpacing: '1px', fontFamily: 'monospace' }}>
              {currentIstTime || '00.00.00 || 00:00:00'} (IST)
            </div>
          </div>
          <button 
            type="button"
            onClick={onClose}
            title="Close"
            style={{
              background: 'rgba(239, 68, 68, 0.1)',
              border: '1px solid #ef4444',
              color: '#ef4444',
              borderRadius: '6px',
              width: '32px',
              height: '32px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              fontWeight: '900',
              fontSize: '16px',
              lineHeight: 1,
              transition: 'all 0.2s ease-in-out'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = '#ef4444';
              e.currentTarget.style.color = '#ffffff';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = 'rgba(239, 68, 68, 0.1)';
              e.currentTarget.style.color = '#ef4444';
            }}
          >
            ✕
          </button>
        </div>

        {/* ========================================================================= */}
        {/* MODAL BODY */}
        {/* ========================================================================= */}
        <div style={{ padding: '16px 20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>

          {/* ========================================================================= */}
          {/* SECTION 1: TWO EXACT ROWS (3 ITEMS PER ROW, ZERO DEAD SPACE) */}
          {/* ========================================================================= */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            
            {/* ROW 1: BACKEND, FIREBASE PIPE, HEARTBEAT */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px' }}>
              
              {/* Render Backend Server */}
              <div style={{ backgroundColor: '#111827', padding: '14px 16px', borderRadius: '8px', border: '1px solid #1f2937' }}>
                <div style={{ color: '#9ca3af', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Render Backend Server</div>
                <div style={{ fontSize: '16px', fontWeight: 'bold', marginTop: '4px', color: sys.backend_power === 'RUNNING' ? '#22c55e' : '#ef4444' }}>
                  {sys.backend_power || 'OFFLINE'}
                </div>
                <div style={{ fontSize: '11px', color: '#6b7280', marginTop: '4px' }}>
                  Container: <span style={{ color: isBackendAlive ? '#00E676' : '#f59e0b', fontWeight: 'bold' }}>{isBackendAlive ? 'ONLINE / AWAKE' : 'SLEEPING / INACTIVE'}</span>
                </div>
              </div>

              {/* Firebase Realtime Pipe */}
              <div style={{ backgroundColor: '#111827', padding: '14px 16px', borderRadius: '8px', border: '1px solid #1f2937' }}>
                <div style={{ color: '#9ca3af', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Firebase Realtime Pipe</div>
                <div style={{ fontSize: '16px', fontWeight: 'bold', marginTop: '4px', color: firebasePing ? '#22c55e' : '#ef4444' }}>
                  {firebasePing ? 'CONNECTED' : 'DISCONNECTED'}
                </div>
                <div style={{ fontSize: '11px', color: '#6b7280', marginTop: '4px' }}>
                  Frontend View: <span style={{ color: '#38bdf8' }}>{frontendStatus}</span>
                </div>
              </div>

              {/* Last Heartbeat Pulse */}
              <div style={{ backgroundColor: '#111827', padding: '14px 16px', borderRadius: '8px', border: '1px solid #1f2937' }}>
                <div style={{ color: '#9ca3af', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Last Heartbeat Pulse</div>
                <div style={{ fontSize: '14px', fontWeight: 'bold', marginTop: '4px', color: '#00BCD4', fontFamily: 'monospace' }}>
                  {sys.last_heartbeat || 'No record'}
                </div>
                <div style={{ fontSize: '11px', color: '#6b7280', marginTop: '4px' }}>
                  Pulse Lag: <span style={{ color: isBackendAlive ? '#22c55e' : '#f97316', fontWeight: 'bold' }}>{lagSeconds !== null ? `${lagSeconds}s ago` : 'N/A'}</span>
                </div>
              </div>

            </div>

            {/* ROW 2: PARAM CALC, SYNC TIME, SCREENER DB */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px' }}>
              
              {/* Last Param Calc Date & Time */}
              <div style={{ backgroundColor: '#111827', padding: '14px 16px', borderRadius: '8px', border: '1px solid #1f2937' }}>
                <div style={{ color: '#9ca3af', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Last Param Calc Date & Time</div>
                <div style={{ fontSize: '14px', fontWeight: 'bold', marginTop: '4px', color: '#38bdf8', fontFamily: 'monospace' }}>
                  {nseiParamTime}
                </div>
                <div style={{ fontSize: '11px', color: '#6b7280', marginTop: '4px' }}>
                  Benchmark Ref: <span style={{ color: '#38bdf8', fontWeight: 'bold' }}>^NSEI (param)</span>
                </div>
              </div>

              {/* Last Sync Date & Time */}
              <div style={{ backgroundColor: '#111827', padding: '14px 16px', borderRadius: '8px', border: '1px solid #1f2937' }}>
                <div style={{ color: '#9ca3af', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Last Sync Date & Time</div>
                <div style={{ fontSize: '14px', fontWeight: 'bold', marginTop: '4px', color: '#facc15', fontFamily: 'monospace' }}>
                  {sync.last_sync_time || 'Never'}
                </div>
                <div style={{ fontSize: '11px', color: '#6b7280', marginTop: '4px' }}>
                  Sync Engine: <span style={{ color: sync.status === 'VERIFIED' ? '#22c55e' : '#38bdf8' }}>{sync.status || 'IDLE'}</span>
                </div>
              </div>

              {/* Last Screener DB Update */}
              <div style={{ backgroundColor: '#111827', padding: '14px 16px', borderRadius: '8px', border: '1px solid #1f2937' }}>
                <div style={{ color: '#9ca3af', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Last Screener DB Update</div>
                <div style={{ fontSize: '14px', fontWeight: 'bold', marginTop: '4px', color: '#a855f7', fontFamily: 'monospace' }}>
                  {screenerRunTime}
                </div>
                <div style={{ fontSize: '11px', color: '#6b7280', marginTop: '4px' }}>
                  DB Data Date: <span style={{ color: '#c084fc', fontWeight: 'bold' }}>{screenerDbDate}</span>
                </div>
              </div>

            </div>

            {/* ROW 3: RENDER LIFECYCLE (LAST START, LAST STOP, RUNNING HOURS) */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px' }}>

              {/* Last Server Start Time */}
              <div style={{ backgroundColor: '#111827', padding: '14px 16px', borderRadius: '8px', border: '1px solid #1f2937' }}>
                <div style={{ color: '#9ca3af', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Last Render Start Time</div>
                <div style={{ fontSize: '14px', fontWeight: 'bold', marginTop: '4px', color: '#22c55e', fontFamily: 'monospace' }}>
                  {lastStartTime}
                </div>
                <div style={{ fontSize: '11px', color: '#6b7280', marginTop: '4px' }}>
                  Lifecycle: <span style={{ color: isActiveSession ? '#22c55e' : '#9ca3af', fontWeight: 'bold' }}>{isActiveSession ? 'CURRENTLY ACTIVE' : 'LAST BOOT'}</span>
                </div>
              </div>

              {/* Last Server Stop Time */}
              <div style={{ backgroundColor: '#111827', padding: '14px 16px', borderRadius: '8px', border: '1px solid #1f2937' }}>
                <div style={{ color: '#9ca3af', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Last Render Stop Time</div>
                <div style={{ fontSize: '14px', fontWeight: 'bold', marginTop: '4px', color: '#f87171', fontFamily: 'monospace' }}>
                  {lastStopTime}
                </div>
                <div style={{ fontSize: '11px', color: '#6b7280', marginTop: '4px' }}>
                  Shutdown: <span style={{ color: '#fca5a5', fontWeight: 'bold' }}>SIGTERM / IDLE</span>
                </div>
              </div>

              {/* Server Running Hours */}
              <div style={{ backgroundColor: '#111827', padding: '14px 16px', borderRadius: '8px', border: '1px solid #1f2937' }}>
                <div style={{ color: '#9ca3af', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Render Running Hours</div>
                <div style={{ fontSize: '16px', fontWeight: 'bold', marginTop: '4px', color: '#00E676', fontFamily: 'monospace' }}>
                  {runningHoursValue} hrs
                </div>
                <div style={{ fontSize: '11px', color: '#6b7280', marginTop: '4px' }}>
                  Duration: <span style={{ color: isActiveSession ? '#00E676' : '#f59e0b', fontWeight: 'bold' }}>{runningHoursLabel}</span>
                </div>
              </div>

            </div>

          </div>

          {/* ========================================================================= */}
          {/* SECTION 2: MARKET SCHEDULE (TODAY, LIVE, NEXT DAY) */}
          {/* ========================================================================= */}
          <div style={{
            backgroundColor: '#0f172a',
            border: '1px solid #1e293b',
            borderRadius: '8px',
            padding: '14px'
          }}>
            <div style={{ color: '#f59e0b', fontSize: '13px', fontWeight: 'bold', letterSpacing: '1px', textTransform: 'uppercase', marginBottom: '10px' }}>
              Exchange Schedule Telemetry
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px' }}>
              
              {/* Today Status */}
              <div style={{ backgroundColor: '#1e293b', padding: '10px 14px', borderRadius: '6px' }}>
                <div style={{ fontSize: '11px', color: '#94a3b8', textTransform: 'uppercase' }}>Today Status</div>
                <div style={{
                  fontSize: '15px',
                  fontWeight: 'bold',
                  marginTop: '4px',
                  color: marketAnalysis.todayStatus === 'Trading day' ? '#38bdf8' : '#f59e0b'
                }}>
                  {marketAnalysis.todayStatus.toUpperCase()}
                </div>
                <div style={{ fontSize: '11px', color: '#cbd5e1', marginTop: '3px' }}>
                  {marketAnalysis.todayDetail}
                </div>
              </div>

              {/* Market Current Status */}
              <div style={{ backgroundColor: '#1e293b', padding: '10px 14px', borderRadius: '6px' }}>
                <div style={{ fontSize: '11px', color: '#94a3b8', textTransform: 'uppercase' }}>Market Current Status</div>
                <div style={{
                  fontSize: '15px',
                  fontWeight: 'bold',
                  marginTop: '4px',
                  color: marketAnalysis.isLive ? '#22c55e' : '#ef4444'
                }}>
                  {marketAnalysis.isLive ? '● LIVE' : '○ CLOSED'}
                </div>
                <div style={{ fontSize: '11px', color: '#cbd5e1', marginTop: '3px' }}>
                  {marketAnalysis.liveReason}
                </div>
              </div>

              {/* Next Day Status */}
              <div style={{ backgroundColor: '#1e293b', padding: '10px 14px', borderRadius: '6px' }}>
                <div style={{ fontSize: '11px', color: '#94a3b8', textTransform: 'uppercase' }}>Next Day Status</div>
                <div style={{
                  fontSize: '15px',
                  fontWeight: 'bold',
                  marginTop: '4px',
                  color: marketAnalysis.nextDayStatus === 'Trading day' ? '#38bdf8' : (marketAnalysis.nextDayStatus === 'Holiday' ? '#f59e0b' : '#a855f7')
                }}>
                  {marketAnalysis.nextDayStatus.toUpperCase()}
                </div>
                <div style={{ fontSize: '11px', color: '#cbd5e1', marginTop: '3px' }}>
                  {marketAnalysis.nextDayDetail}
                </div>
              </div>

            </div>
          </div>

          {/* ========================================================================= */}
          {/* SECTION 3: SCRIPT & INDEX CONTINUITY LEDGER */}
          {/* ========================================================================= */}
          <div style={{
            backgroundColor: '#0f172a',
            border: '1px solid #1e293b',
            borderRadius: '8px',
            padding: '14px',
            display: 'flex',
            flexDirection: 'column'
          }}>
            <div style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '10px',
              marginBottom: '12px'
            }}>
              <div>
                <span style={{ color: '#00BCD4', fontSize: '14px', fontWeight: 'bold', letterSpacing: '1px', textTransform: 'uppercase' }}>
                  Script & Index Continuity Ledger
                </span>
                <span style={{ color: '#94a3b8', fontSize: '12px', marginLeft: '10px' }}>
                  ({filteredLedger.length} registered entries)
                </span>
              </div>
              <input 
                type="text"
                placeholder="Search symbol (e.g., ^NSEI, TCS, RELIANCE)..."
                value={searchFilter}
                onChange={(e) => setSearchFilter(e.target.value)}
                style={{
                  backgroundColor: '#1e293b',
                  border: '1px solid #334155',
                  borderRadius: '6px',
                  color: '#fff',
                  padding: '6px 12px',
                  fontSize: '12px',
                  minWidth: '260px',
                  outline: 'none'
                }}
              />
            </div>

            {/* Scrollable Table */}
            <div style={{
              maxHeight: '340px',
              overflowY: 'auto',
              border: '1px solid #334155',
              borderRadius: '6px',
              backgroundColor: '#020617'
            }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', textAlign: 'left', fontFamily: 'monospace' }}>
                <thead style={{ position: 'sticky', top: 0, backgroundColor: '#1e293b', zIndex: 10 }}>
                  <tr style={{ color: '#38bdf8', borderBottom: '2px solid #334155' }}>
                    <th style={{ padding: '8px 12px' }}>SYMBOL / INDEX</th>
                    <th style={{ padding: '8px 12px' }}>INDEX-0 (DATE || TIME)</th>
                    <th style={{ padding: '8px 12px' }}>INDEX-1 (DATE || TIME)</th>
                    <th style={{ padding: '8px 12px' }}>LAST INDEX DATE</th>
                    <th style={{ padding: '8px 12px', textAlign: 'center' }}>TOTAL BARS</th>
                    <th style={{ padding: '8px 12px', textAlign: 'center' }}>STATUS</th>
                  </tr>
                </thead>
                <tbody>
                  {loadingDetails ? (
                    <tr>
                      <td colSpan={6} style={{ textAlign: 'center', padding: '30px', color: '#94a3b8' }}>
                        Loading real-time dataset ledger from Firebase...
                      </td>
                    </tr>
                  ) : filteredLedger.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ textAlign: 'center', padding: '30px', color: '#64748b' }}>
                        No records match the filter query.
                      </td>
                    </tr>
                  ) : (
                    filteredLedger.map((row) => {
                      const isIndex = row.symbol.startsWith('^');
                      const isFullDepth = row.totalBars >= 250;
                      return (
                        <tr 
                          key={row.symbol} 
                          style={{
                            borderBottom: '1px solid #1e293b',
                            backgroundColor: isIndex ? 'rgba(56, 189, 248, 0.05)' : 'transparent'
                          }}
                        >
                          <td style={{ padding: '7px 12px', fontWeight: 'bold', color: isIndex ? '#38bdf8' : '#e2e8f0' }}>
                            {row.symbol}
                          </td>
                          <td style={{ padding: '7px 12px', color: row.index0Display.includes('None') ? '#64748b' : '#22c55e' }}>
                            {row.index0Display}
                          </td>
                          <td style={{ padding: '7px 12px', color: '#facc15' }}>
                            {row.index1Display}
                          </td>
                          <td style={{ padding: '7px 12px', color: '#94a3b8' }}>
                            {row.lastIndexDate} (key {row.maxKey})
                          </td>
                          <td style={{ padding: '7px 12px', textAlign: 'center', color: isFullDepth ? '#22c55e' : '#f97316', fontWeight: 'bold' }}>
                            {row.totalBars}
                          </td>
                          <td style={{ padding: '7px 12px', textAlign: 'center' }}>
                            <span style={{
                              padding: '2px 6px',
                              borderRadius: '4px',
                              fontSize: '10px',
                              fontWeight: 'bold',
                              backgroundColor: isFullDepth ? 'rgba(34, 197, 94, 0.15)' : 'rgba(249, 115, 22, 0.15)',
                              color: isFullDepth ? '#22c55e' : '#f97316'
                            }}>
                              {isFullDepth ? 'HEALTHY' : 'PARTIAL'}
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

        </div>

      </div>
    </div>
  );

  // Mount via portal to escape parent stacking context
  if (typeof document !== 'undefined') {
    return createPortal(modalNode, document.body);
  }

  return modalNode;
}