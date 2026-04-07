import React, { useState, useEffect, useCallback } from 'react';
import { format } from 'date-fns';
import './Dashboard.css';

const API = process.env.REACT_APP_API_URL || 'http://localhost:5000';

export default function Dashboard() {
  const [sessions, setSessions] = useState([]);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [statusFilter, setStatusFilter] = useState('');

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [sessRes, statsRes] = await Promise.all([
        fetch(`${API}/api/sessions?page=${page}&limit=15${statusFilter ? '&status=' + statusFilter : ''}`),
        fetch(`${API}/api/sessions/stats`),
      ]);

      const sessJson = await sessRes.json();
      const statsJson = await statsRes.json();

      if (sessJson.success) {
        setSessions(sessJson.data);
        setTotalPages(sessJson.pagination.pages);
      }
      if (statsJson.success) setStats(statsJson.stats);
    } catch (err) {
      console.error('Dashboard fetch error:', err);
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const fetchDetail = async (sessionId) => {
    try {
      const res = await fetch(`${API}/api/sessions/${sessionId}`);
      const json = await res.json();
      if (json.success) setSelected(json.data);
    } catch (err) {
      console.error('Detail fetch error:', err);
    }
  };

  const deleteSession = async (sessionId) => {
    if (!window.confirm('Delete this session?')) return;
    await fetch(`${API}/api/sessions/${sessionId}`, { method: 'DELETE' });
    setSessions(s => s.filter(x => x.sessionId !== sessionId));
    if (selected?.sessionId === sessionId) setSelected(null);
  };

  const scoreColor = (score) => {
    if (!score) return '#475569';
    if (score >= 7) return '#10b981';
    if (score >= 4) return '#fbbf24';
    return '#ef4444';
  };

  const statusColor = {
    completed: '#10b981',
    active: '#00e5ff',
    abandoned: '#fbbf24',
    error: '#ef4444',
  };

  return (
    <div className="db-page">
      <header className="db-header">
        <div className="db-logo">VOICE<span>GATE</span> AI</div>
        <div className="db-header-nav">
          <a href="/" className="db-nav-link">← Voice Agent</a>
          <span className="db-title">Leads Dashboard</span>
        </div>
      </header>

      {/* ── Stats row ─────────────────────────────────────────────────────── */}
      {stats && (
        <div className="db-stats">
          <div className="db-stat">
            <div className="db-stat-val">{stats.totalSessions}</div>
            <div className="db-stat-label">Total Sessions</div>
          </div>
          <div className="db-stat">
            <div className="db-stat-val db-stat-val--green">{stats.qualifiedLeads}</div>
            <div className="db-stat-label">Qualified Leads</div>
          </div>
          <div className="db-stat">
            <div className="db-stat-val">{stats.conversionRate}%</div>
            <div className="db-stat-label">Conversion Rate</div>
          </div>
          <div className="db-stat">
            <div className="db-stat-val db-stat-val--cyan">{stats.avgLatencyMs || '—'}ms</div>
            <div className="db-stat-label">Avg Latency</div>
          </div>
        </div>
      )}

      <div className="db-content">
        {/* ── Sessions table ──────────────────────────────────────────────── */}
        <div className="db-table-wrap">
          <div className="db-table-header">
            <div className="db-table-title">Sessions</div>
            <div className="db-filters">
              <select
                value={statusFilter}
                onChange={e => { setStatusFilter(e.target.value); setPage(1); }}
                className="db-select"
              >
                <option value="">All status</option>
                <option value="completed">Completed</option>
                <option value="active">Active</option>
                <option value="abandoned">Abandoned</option>
              </select>
              <button className="db-refresh" onClick={fetchData}>↺</button>
            </div>
          </div>

          {loading ? (
            <div className="db-loading">
              <div className="db-spinner" />
            </div>
          ) : (
            <table className="db-table">
              <thead>
                <tr>
                  <th>Session</th>
                  <th>Name</th>
                  <th>Budget</th>
                  <th>Timeline</th>
                  <th>Score</th>
                  <th>Status</th>
                  <th>Latency</th>
                  <th>Date</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {sessions.map(s => (
                  <tr
                    key={s.sessionId}
                    className={`db-row ${selected?.sessionId === s.sessionId ? 'db-row--selected' : ''}`}
                    onClick={() => fetchDetail(s.sessionId)}
                  >
                    <td className="db-mono">{s.sessionId.slice(0, 8)}…</td>
                    <td>{s.leadData?.name || <span className="db-empty">—</span>}</td>
                    <td>{s.leadData?.budget || <span className="db-empty">—</span>}</td>
                    <td>{s.leadData?.timeline || <span className="db-empty">—</span>}</td>
                    <td>
                      <span
                        className="db-score"
                        style={{ color: scoreColor(s.leadData?.qualificationScore), borderColor: scoreColor(s.leadData?.qualificationScore) }}
                      >
                        {s.leadData?.qualificationScore || '—'}
                      </span>
                    </td>
                    <td>
                      <span className="db-badge" style={{ color: statusColor[s.status], borderColor: statusColor[s.status] }}>
                        {s.status}
                      </span>
                    </td>
                    <td className="db-mono">{s.metrics?.avgLatencyMs ? s.metrics.avgLatencyMs + 'ms' : '—'}</td>
                    <td className="db-mono db-date">
                      {s.createdAt ? format(new Date(s.createdAt), 'MMM d, HH:mm') : '—'}
                    </td>
                    <td>
                      <button
                        className="db-del"
                        onClick={e => { e.stopPropagation(); deleteSession(s.sessionId); }}
                        title="Delete"
                      >
                        ×
                      </button>
                    </td>
                  </tr>
                ))}
                {sessions.length === 0 && (
                  <tr>
                    <td colSpan={9} className="db-no-data">No sessions found</td>
                  </tr>
                )}
              </tbody>
            </table>
          )}

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="db-pagination">
              <button disabled={page <= 1} onClick={() => setPage(p => p - 1)} className="db-page-btn">‹</button>
              <span className="db-page-info">Page {page} of {totalPages}</span>
              <button disabled={page >= totalPages} onClick={() => setPage(p => p + 1)} className="db-page-btn">›</button>
            </div>
          )}
        </div>

        {/* ── Detail panel ────────────────────────────────────────────────── */}
        {selected && (
          <div className="db-detail">
            <div className="db-detail-header">
              <div className="db-detail-title">Session Detail</div>
              <button className="db-close" onClick={() => setSelected(null)}>×</button>
            </div>

            <div className="db-detail-section">
              <div className="db-detail-label">LEAD DATA</div>
              <div className="db-lead-grid">
                {Object.entries(selected.leadData || {}).map(([k, v]) =>
                  v && v !== '' && v !== 0 ? (
                    <div key={k} className="db-lead-field">
                      <span className="db-lead-key">{k}</span>
                      <span className="db-lead-val">{String(v)}</span>
                    </div>
                  ) : null
                )}
              </div>
            </div>

            <div className="db-detail-section">
              <div className="db-detail-label">TRANSCRIPT</div>
              <div className="db-transcript">
                {(selected.transcript || []).map((t, i) => (
                  <div key={i} className={`db-turn db-turn--${t.role}`}>
                    <div className="db-turn-role">{t.role === 'user' ? '▶ USER' : '◈ AI'}</div>
                    <div className="db-turn-text">{t.text}</div>
                    {t.latencyMs && <div className="db-turn-ms">{t.latencyMs}ms</div>}
                  </div>
                ))}
              </div>
            </div>

            <div className="db-detail-section">
              <div className="db-detail-label">METRICS</div>
              <div className="db-metrics-grid">
                {[
                  ['Avg Latency', (selected.metrics?.avgLatencyMs || 0) + 'ms'],
                  ['Min Latency', (selected.metrics?.minLatencyMs || 0) + 'ms'],
                  ['Max Latency', (selected.metrics?.maxLatencyMs || 0) + 'ms'],
                  ['Total Turns', selected.metrics?.totalTurns || 0],
                  ['Duration', selected.durationMs ? Math.round(selected.durationMs / 1000) + 's' : '—'],
                  ['Status', selected.status],
                ].map(([label, value]) => (
                  <div key={label} className="db-metric-cell">
                    <div className="db-metric-val">{value}</div>
                    <div className="db-metric-label">{label}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
