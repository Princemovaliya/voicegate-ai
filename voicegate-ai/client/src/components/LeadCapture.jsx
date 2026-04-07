import React from 'react';
import './LeadCapture.css';

const FIELDS = [
  { key: 'name',              label: 'name',              icon: '👤' },
  { key: 'company',           label: 'company',           icon: '🏢' },
  { key: 'useCase',           label: 'useCase',           icon: '💡' },
  { key: 'budget',            label: 'budget',            icon: '💰' },
  { key: 'timeline',          label: 'timeline',          icon: '📅' },
  { key: 'teamSize',          label: 'teamSize',          icon: '👥' },
  { key: 'decisionMaker',     label: 'decisionMaker',     icon: '✅' },
  { key: 'qualificationScore',label: 'qualScore (0-10)',  icon: '⭐' },
];

export default function LeadCapture({ leadData, sessionId }) {
  const score = leadData?.qualificationScore || 0;
  const filledCount = FIELDS.filter(f => leadData?.[f.key] && leadData[f.key] !== '' && leadData[f.key] !== 0).length;
  const completeness = Math.round((filledCount / FIELDS.length) * 100);

  return (
    <div className="lc-wrap">
      <div className="lc-header">
        <div className="lc-title">
          <span className="lc-icon">⬡</span>
          LEAD CAPTURE
        </div>
        <div className="lc-meta">
          {sessionId ? (
            <span className="lc-session">{sessionId.slice(0, 8)}…</span>
          ) : null}
          <div className={`lc-score ${score >= 7 ? 'lc-score--hot' : score >= 4 ? 'lc-score--warm' : 'lc-score--cold'}`}>
            {score}/10
          </div>
        </div>
      </div>

      <div className="lc-progress-bar">
        <div className="lc-progress-fill" style={{ width: `${completeness}%` }} />
      </div>
      <div className="lc-progress-label">{completeness}% complete</div>

      <div className="lc-fields">
        {FIELDS.map(field => {
          const value = leadData?.[field.key];
          const haValue = value && value !== '' && value !== 0;
          return (
            <div key={field.key} className={`lc-field ${haValue ? 'lc-field--filled' : ''}`}>
              <span className="lc-key">"{field.label}":</span>
              <span className={`lc-val ${haValue ? 'lc-val--filled' : 'lc-val--empty'}`}>
                {haValue ? `"${value}"` : '""'}
              </span>
              {haValue && <span className="lc-check">✓</span>}
            </div>
          );
        })}
      </div>

      {filledCount >= 3 && (
        <div className="lc-qualified">
          <span>✓</span> Lead qualified — ready for CRM export
        </div>
      )}
    </div>
  );
}
