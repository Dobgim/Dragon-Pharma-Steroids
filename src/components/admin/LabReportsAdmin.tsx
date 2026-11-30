import { useEffect, useMemo, useState } from 'react';
import { Plus, Search, Pencil, Trash2, X, Upload, FlaskConical, Loader2 } from 'lucide-react';
import type { Product } from '../../lib/products-data';
import {
  fetchLabReports, saveLabReport, deleteLabReport, uploadLabReportImage,
  type LabReport, type LabReportInput,
} from '../../lib/lab-reports';

// Same dark look as the rest of the admin dashboard
const S = {
  card: { background: '#161b27', border: '1px solid rgba(255,255,255,0.07)', borderRadius: '16px' } as React.CSSProperties,
  input: {
    width: '100%', padding: '10px 14px', background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.1)',
    borderRadius: '10px', color: '#e2e8f0', fontSize: '14px', outline: 'none', boxSizing: 'border-box',
  } as React.CSSProperties,
  label: {
    display: 'block', fontSize: '12px', fontWeight: 600, color: '#64748b', letterSpacing: '0.04em',
    textTransform: 'uppercase', marginBottom: '6px',
  } as React.CSSProperties,
  th: {
    textAlign: 'left', padding: '10px 14px', color: '#64748b', fontWeight: 600, fontSize: '11px',
    textTransform: 'uppercase', letterSpacing: '0.05em', borderBottom: '1px solid rgba(255,255,255,0.06)', whiteSpace: 'nowrap',
  } as React.CSSProperties,
  td: { padding: '12px 14px', borderBottom: '1px solid rgba(255,255,255,0.04)', color: '#cbd5e1', verticalAlign: 'middle' } as React.CSSProperties,
  btn: (v: 'primary' | 'secondary' | 'danger') => ({
    display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '8px 16px', borderRadius: '10px', fontSize: '13px',
    fontWeight: 600, cursor: 'pointer', border: 'none',
    ...(v === 'primary'
      ? { background: 'linear-gradient(135deg, #dc2626, #b91c1c)', color: '#fff' }
      : v === 'danger'
        ? { background: 'rgba(239,68,68,0.1)', color: '#ef4444', border: '1px solid rgba(239,68,68,0.2)' }
        : { background: 'rgba(255,255,255,0.06)', color: '#94a3b8', border: '1px solid rgba(255,255,255,0.08)' }),
  } as React.CSSProperties),
};

const EMPTY: LabReportInput = {
  product: '', productId: null, testDate: new Date().toISOString().slice(0, 10),
  labelClaim: '', verified: '', labName: '', image: '',
};

function ReportModal({ report, products, onClose, onSaved, showToast }: {
  report: LabReport | null;
  products: Product[];
  onClose: () => void;
  onSaved: () => void;
  showToast: (msg: string, type?: 'success' | 'error') => void;
}) {
  const [form, setForm] = useState<LabReportInput>(report ? { ...report } : EMPTY);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string>(report?.image || '');
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof LabReportInput>(k: K, v: LabReportInput[K]) => setForm(f => ({ ...f, [k]: v }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.product.trim()) return showToast('Please enter the product name.', 'error');
    setSaving(true);
    try {
      const image = file ? await uploadLabReportImage(file) : form.image;
      await saveLabReport({ ...form, image }, report?.id);
      showToast(report ? 'Lab report updated — the Lab Tested page now shows the changes.' : 'Lab report added to the Lab Tested page.');
      onSaved();
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save the lab report.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 100, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
      <form onSubmit={submit} style={{ ...S.card, width: '100%', maxWidth: '560px', maxHeight: '90vh', overflowY: 'auto', padding: '24px', display: 'grid', gap: '16px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ margin: 0, fontSize: '17px', color: '#f1f5f9' }}>{report ? 'Edit Lab Report' : 'Add Lab Report'}</h3>
          <button type="button" onClick={onClose} style={{ ...S.btn('secondary'), padding: '6px' }} aria-label="Close"><X size={16} /></button>
        </div>

        <div>
          <label style={S.label}>Link to product (optional)</label>
          <select
            style={{ ...S.input, appearance: 'none' }}
            value={form.productId ?? ''}
            onChange={e => {
              const id = e.target.value ? Number(e.target.value) : null;
              const p = products.find(x => x.id === id);
              setForm(f => ({ ...f, productId: id, product: p && !f.product ? p.name : f.product }));
            }}
          >
            <option value="" style={{ background: '#1e293b' }}>— Not linked —</option>
            {products.map(p => <option key={p.id} value={p.id} style={{ background: '#1e293b' }}>{p.name} ({p.brand})</option>)}
          </select>
        </div>

        <div>
          <label style={S.label}>Product name shown *</label>
          <input style={S.input} value={form.product} onChange={e => set('product', e.target.value)} placeholder="e.g. Anavar 10" required />
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
          <div>
            <label style={S.label}>Label claim</label>
            <input style={S.input} value={form.labelClaim} onChange={e => set('labelClaim', e.target.value)} placeholder="e.g. 10.00 mg" />
          </div>
          <div>
            <label style={S.label}>Lab verified result</label>
            <input style={S.input} value={form.verified} onChange={e => set('verified', e.target.value)} placeholder="e.g. 9.08 mg" />
          </div>
          <div>
            <label style={S.label}>Test date</label>
            <input type="date" style={S.input} value={form.testDate} onChange={e => set('testDate', e.target.value)} />
          </div>
          <div>
            <label style={S.label}>Laboratory (optional)</label>
            <input style={S.input} value={form.labName} onChange={e => set('labName', e.target.value)} placeholder="e.g. Janoshik Analytical" />
          </div>
        </div>

        <div>
          <label style={S.label}>Lab report / certificate image</label>
          <label style={{ ...S.input, display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer' }}>
            <Upload size={16} />
            <span style={{ fontSize: '13px', color: '#94a3b8' }}>{file ? file.name : preview ? 'Replace image…' : 'Upload image (JPG, PNG, WEBP)'}</span>
            <input
              type="file" accept="image/*" style={{ display: 'none' }}
              onChange={e => {
                const f = e.target.files?.[0] || null;
                setFile(f);
                if (f) setPreview(URL.createObjectURL(f));
              }}
            />
          </label>
          {preview && (
            <div style={{ marginTop: '10px', display: 'flex', alignItems: 'center', gap: '10px' }}>
              <img src={preview} alt="" style={{ width: '90px', height: '90px', objectFit: 'contain', borderRadius: '8px', background: '#fff' }} />
              <button type="button" style={S.btn('danger')} onClick={() => { setFile(null); setPreview(''); set('image', ''); }}>Remove image</button>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
          <button type="button" style={S.btn('secondary')} onClick={onClose}>Cancel</button>
          <button type="submit" style={S.btn('primary')} disabled={saving}>
            {saving ? <><Loader2 size={14} className="animate-spin" /> Saving…</> : report ? 'Save changes' : 'Add report'}
          </button>
        </div>
      </form>
    </div>
  );
}

export default function LabReportsAdmin({ products, showToast }: {
  products: Product[];
  showToast: (msg: string, type?: 'success' | 'error') => void;
}) {
  const [reports, setReports] = useState<LabReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<LabReport | 'new' | null>(null);

  const load = () => fetchLabReports()
    .then(setReports)
    .catch(err => showToast(err.message, 'error'))
    .finally(() => setLoading(false));

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? reports.filter(r => r.product.toLowerCase().includes(q)) : reports;
  }, [reports, search]);

  const remove = async (r: LabReport) => {
    if (!confirm(`Delete the lab report for "${r.product}"?`)) return;
    try {
      await deleteLabReport(r.id);
      showToast('Lab report deleted from the website.');
      load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete the report.', 'error');
    }
  };

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px', flexWrap: 'wrap' }}>
        <div style={{ position: 'relative', flex: 1, minWidth: '200px' }}>
          <Search size={15} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#64748b' }} />
          <input style={{ ...S.input, paddingLeft: '36px' }} placeholder="Search lab reports..." value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        <button style={S.btn('primary')} onClick={() => setEditing('new')}><Plus size={14} /> Add Lab Report</button>
      </div>

      <div style={{ ...S.card, padding: 0, overflow: 'auto' }}>
        {loading ? (
          <div style={{ padding: '40px', textAlign: 'center', color: '#64748b' }}><Loader2 className="animate-spin" /></div>
        ) : filtered.length === 0 ? (
          <div style={{ padding: '40px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>
            <FlaskConical size={28} style={{ marginBottom: '8px' }} />
            <p style={{ margin: 0 }}>No lab reports yet. Click “Add Lab Report” to publish one on the Lab Tested page.</p>
          </div>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
            <thead>
              <tr>
                <th style={S.th}>Report</th>
                <th style={S.th}>Label claim</th>
                <th style={S.th}>Verified</th>
                <th style={S.th}>Test date</th>
                <th style={S.th}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(r => (
                <tr key={r.id}>
                  <td style={S.td}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      {r.image
                        ? <img src={r.image} alt="" style={{ width: '40px', height: '40px', objectFit: 'contain', borderRadius: '8px', background: '#fff' }} />
                        : <div style={{ width: '40px', height: '40px', borderRadius: '8px', background: 'rgba(255,255,255,0.05)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><FlaskConical size={16} /></div>}
                      <div>
                        <p style={{ margin: 0, fontWeight: 600, color: '#e2e8f0' }}>{r.product}</p>
                        <p style={{ margin: 0, fontSize: '11px', color: '#64748b' }}>
                          {r.labName || 'Lab not specified'}{r.productId ? ' · linked to product' : ''}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td style={S.td}>{r.labelClaim || '—'}</td>
                  <td style={{ ...S.td, color: '#22c55e', fontWeight: 600 }}>{r.verified || '—'}</td>
                  <td style={S.td}><span style={{ fontSize: '12px', color: '#64748b' }}>{r.testDate}</span></td>
                  <td style={S.td}>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <button style={{ ...S.btn('secondary'), padding: '6px 10px' }} onClick={() => setEditing(r)}><Pencil size={13} /> Edit</button>
                      <button style={{ ...S.btn('danger'), padding: '6px 10px' }} onClick={() => remove(r)}><Trash2 size={13} /> Delete</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {editing && (
        <ReportModal
          report={editing === 'new' ? null : editing}
          products={products}
          onClose={() => setEditing(null)}
          onSaved={load}
          showToast={showToast}
        />
      )}
    </div>
  );
}
