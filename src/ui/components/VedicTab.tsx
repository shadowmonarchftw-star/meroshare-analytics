import { useState } from 'preact/hooks';
import type { Holding, VedicProfile } from '../../shared/types';
import {
  buildVedicSummary,
  NAKSHATRAS,
  NEPAL_CITIES,
  VEDIC_RASHIS,
} from '../../vedic/jyotish';
import { maskText } from '../../shared/format';
import { Modal } from './Modal';
import { IconSparkles } from './Icons';

interface Props {
  profile: VedicProfile;
  holdings: Holding[];
  hiddenNames: boolean;
  readOnlyFamilyMode: boolean;
  onSaveProfile: (profile: VedicProfile) => void;
}

export function VedicTab({
  profile,
  holdings,
  hiddenNames,
  readOnlyFamilyMode,
  onSaveProfile,
}: Props) {
  const [editOpen, setEditOpen] = useState(false);
  const [dob, setDob] = useState(profile.dob || '');
  const [birthTime, setBirthTime] = useState(profile.birthTime || '08:00:00');
  const [birthLocation, setBirthLocation] = useState(profile.birthLocation || 'Kathmandu');
  const [manualRashi, setManualRashi] = useState(profile.manualRashi || '');
  const [manualNakshatra, setManualNakshatra] = useState(profile.manualNakshatra || '');

  const summary = buildVedicSummary(profile, holdings);

  const handleSave = () => {
    onSaveProfile({
      dob: dob || undefined,
      birthTime: birthTime || undefined,
      birthLocation: birthLocation || 'Kathmandu',
      manualRashi: manualRashi || undefined,
      manualNakshatra: manualNakshatra || undefined,
    });
    setEditOpen(false);
  };

  return (
    <div>
      <div className="ms-card" style={{ marginBottom: 20 }}>
        <div className="ms-card-title">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <IconSparkles size={16} /> Vedic Jyotish & Lunar Panchang (Opt-In)
          </span>
          {!readOnlyFamilyMode && (
            <button type="button" className="ms-btn sm accent" onClick={() => setEditOpen(true)}>
              {summary.configured ? 'Edit Birth Details' : 'Setup Birth Chart'}
            </button>
          )}
        </div>

        <div className="ms-grid three" style={{ marginBottom: 16 }}>
          <div style={{ background: 'var(--surface-2)', padding: 12, borderRadius: 10 }}>
            <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)', textTransform: 'uppercase' }}>Tithi</div>
            <div style={{ fontWeight: 800, marginTop: 4 }}>{summary.tithi.name}</div>
            <div style={{ fontSize: '0.74rem', color: 'var(--amber)' }}>{summary.tithi.paksha}</div>
          </div>
          <div style={{ background: 'var(--surface-2)', padding: 12, borderRadius: 10 }}>
            <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)', textTransform: 'uppercase' }}>Vara</div>
            <div style={{ fontWeight: 800, marginTop: 4 }}>{summary.vara.name}</div>
            <div style={{ fontSize: '0.74rem', color: 'var(--text-dim)' }}>{summary.vara.lord}</div>
          </div>
          {summary.configured && summary.luckyStock && (
            <div style={{ background: 'var(--green-soft)', padding: 12, borderRadius: 10 }}>
              <div style={{ fontSize: '0.68rem', color: 'var(--green)', textTransform: 'uppercase', fontWeight: 700 }}>
                Daily Cosmic Pick
              </div>
              <div style={{ fontWeight: 800, fontSize: '1.05rem', marginTop: 4 }}>
                {maskText(summary.luckyStock.symbol, hiddenNames)}
              </div>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>For fun only</div>
            </div>
          )}
        </div>

        {!summary.configured ? (
          <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-dim)' }}>
            Enter your birth date, time, and city (stored privately per-BOID inside extension storage)
            to compute your Rashi, Nakshatra, Lagna, and 120-year Vimshottari Dasha timeline.
          </p>
        ) : (
          <>
            <div className="ms-grid three" style={{ marginBottom: 16 }}>
              {summary.rashi && (
                <div style={{ background: 'var(--surface-2)', padding: 14, borderRadius: 12 }}>
                  <div style={{ fontSize: '0.68rem', color: 'var(--amber)', textTransform: 'uppercase', fontWeight: 700 }}>
                    Moon Rashi
                  </div>
                  <div style={{ fontSize: '1.1rem', fontWeight: 800, marginTop: 4 }}>
                    {summary.rashi.symbol} {summary.rashi.rashi} ({summary.rashi.english})
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', marginTop: 4 }}>
                    Lord: {summary.rashi.lord} • {summary.rashi.guna} • {summary.rashi.gemstone}
                  </div>
                </div>
              )}

              {summary.nakshatra && (
                <div style={{ background: 'var(--surface-2)', padding: 14, borderRadius: 12 }}>
                  <div style={{ fontSize: '0.68rem', color: 'var(--purple)', textTransform: 'uppercase', fontWeight: 700 }}>
                    Nakshatra (Pada {summary.pada})
                  </div>
                  <div style={{ fontSize: '1.1rem', fontWeight: 800, marginTop: 4 }}>
                    {summary.nakshatra.name}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', marginTop: 4 }}>
                    Lord: {summary.nakshatra.lord} • {summary.nakshatra.nature}
                  </div>
                </div>
              )}

              {summary.lagna && (
                <div style={{ background: 'var(--surface-2)', padding: 14, borderRadius: 12 }}>
                  <div style={{ fontSize: '0.68rem', color: 'var(--cyan)', textTransform: 'uppercase', fontWeight: 700 }}>
                    Lagna (Ascendant)
                  </div>
                  <div style={{ fontSize: '1.1rem', fontWeight: 800, marginTop: 4 }}>
                    {summary.lagna.symbol} {summary.lagna.rashi}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', marginTop: 4 }}>
                    Lord: {summary.lagna.lord} • {profile.birthLocation || 'Kathmandu'}
                  </div>
                </div>
              )}
            </div>

            {summary.dasha && (
              <div style={{ background: 'var(--surface-2)', padding: 14, borderRadius: 12, marginBottom: 14 }}>
                <div style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--amber)', marginBottom: 10 }}>
                  Vimshottari Mahadasha Timeline (Current: {summary.dasha.current.planet} until{' '}
                  {summary.dasha.current.end.getFullYear()})
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 8 }}>
                  {summary.dasha.timeline.map((d) => (
                    <div
                      key={d.planet}
                      style={{
                        padding: 8,
                        borderRadius: 8,
                        background: d.isCurrent ? 'var(--amber-soft)' : 'var(--surface)',
                        border: `1px solid ${d.isCurrent ? 'var(--amber)' : 'var(--border)'}`,
                        fontSize: '0.75rem',
                      }}
                    >
                      <div style={{ fontWeight: 800 }}>{d.planet}</div>
                      <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)' }}>
                        Until {d.end.getFullYear()}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {summary.rashi && (
              <p style={{ margin: 0, fontSize: '0.76rem', color: 'var(--text-dim)', textAlign: 'center', fontStyle: 'italic' }}>
                Entertainment only — not financial advice. • Beej Mantra: {summary.rashi.mantra}
              </p>
            )}
          </>
        )}
      </div>

      <Modal
        open={editOpen}
        title="Birth Details (Per-Account)"
        subtitle="Stored strictly on your device inside extension storage (never sent to any server)."
        onClose={() => setEditOpen(false)}
      >
        <div className="ms-form-row">
          <div className="ms-field">
            <label>Date of Birth</label>
            <input
              type="date"
              className="ms-input"
              value={dob}
              onInput={(e) => setDob((e.target as HTMLInputElement).value)}
            />
          </div>
          <div className="ms-field">
            <label>Birth Time (24h)</label>
            <input
              type="time"
              step="1"
              className="ms-input"
              value={birthTime}
              onInput={(e) => setBirthTime((e.target as HTMLInputElement).value)}
            />
          </div>
        </div>

        <div className="ms-field">
          <label>Birth City (Nepal)</label>
          <select
            className="ms-select"
            value={birthLocation}
            onChange={(e) => setBirthLocation((e.target as HTMLSelectElement).value)}
          >
            {NEPAL_CITIES.map((c) => (
              <option key={c.name} value={c.name}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div className="ms-form-row">
          <div className="ms-field">
            <label>Manual Rashi Override (Optional)</label>
            <select
              className="ms-select"
              value={manualRashi}
              onChange={(e) => setManualRashi((e.target as HTMLSelectElement).value)}
            >
              <option value="">Auto-calculate</option>
              {VEDIC_RASHIS.map((r) => (
                <option key={r.rashi} value={r.rashi}>
                  {r.rashi} ({r.english})
                </option>
              ))}
            </select>
          </div>
          <div className="ms-field">
            <label>Manual Nakshatra (Optional)</label>
            <select
              className="ms-select"
              value={manualNakshatra}
              onChange={(e) => setManualNakshatra((e.target as HTMLSelectElement).value)}
            >
              <option value="">Auto-calculate</option>
              {NAKSHATRAS.map((n) => (
                <option key={n.name} value={n.name}>
                  {n.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
          <button type="button" className="ms-btn" onClick={() => setEditOpen(false)}>
            Cancel
          </button>
          <button type="button" className="ms-btn accent" onClick={handleSave}>
            Save & Compute
          </button>
        </div>
      </Modal>
    </div>
  );
}
