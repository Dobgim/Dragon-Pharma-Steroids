// Lab reports shown on the "Lab Tested" page. Stored in the Supabase
// `lab_reports` table and managed from the admin dashboard.

import { supabase } from './supabase-client';

export interface LabReport {
  id: string;
  product: string;
  productId: number | null;
  testDate: string;      // YYYY-MM-DD
  labelClaim: string;
  verified: string;
  labName: string;
  image: string;
}

export type LabReportInput = Omit<LabReport, 'id'>;

// deno/eslint: rows from the DB are untyped
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function fromDb(r: Record<string, any>): LabReport {
  return {
    id: r.id,
    product: r.product ?? '',
    productId: r.product_id ?? null,
    testDate: r.test_date ?? '',
    labelClaim: r.label_claim ?? '',
    verified: r.verified ?? '',
    labName: r.lab_name ?? '',
    image: r.image ?? '',
  };
}

function toDb(r: LabReportInput) {
  return {
    product: r.product.trim(),
    product_id: r.productId ?? null,
    test_date: r.testDate || new Date().toISOString().slice(0, 10),
    label_claim: r.labelClaim.trim() || null,
    verified: r.verified.trim() || null,
    lab_name: r.labName.trim() || null,
    image: r.image || null,
  };
}

const NOT_SAVED = 'Not saved — your admin session may have expired. Please sign out and sign in again.';

export async function fetchLabReports(): Promise<LabReport[]> {
  const { data, error } = await supabase.from('lab_reports').select('*').order('test_date', { ascending: false });
  if (error) throw new Error(error.message);
  return (data || []).map(fromDb);
}

export async function uploadLabReportImage(file: File): Promise<string> {
  const ext = (file.name.split('.').pop() || 'png').toLowerCase();
  const path = `report-${Date.now()}.${ext}`;
  const { error } = await supabase.storage.from('lab-test-images').upload(path, file, { upsert: true });
  if (error) throw new Error(error.message);
  return supabase.storage.from('lab-test-images').getPublicUrl(path).data.publicUrl;
}

export async function saveLabReport(input: LabReportInput, id?: string): Promise<LabReport> {
  const row = toDb(input);
  const q = id
    ? supabase.from('lab_reports').update(row).eq('id', id).select()
    : supabase.from('lab_reports').insert([row]).select();
  const { data, error } = await q;
  if (error) throw new Error(error.message.includes('row-level security') ? NOT_SAVED : error.message);
  if (!data || data.length === 0) throw new Error(NOT_SAVED);
  return fromDb(data[0]);
}

export async function deleteLabReport(id: string): Promise<void> {
  const { data, error } = await supabase.from('lab_reports').delete().eq('id', id).select('id');
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) throw new Error(NOT_SAVED);
}

/** Calls `onChange` whenever lab reports are added, edited or deleted. */
export function subscribeLabReports(onChange: () => void): () => void {
  const channel = supabase
    .channel('lab-reports-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'lab_reports' }, onChange)
    .subscribe();
  return () => { supabase.removeChannel(channel); };
}
