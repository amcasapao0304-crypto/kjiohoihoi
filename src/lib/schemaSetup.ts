import schemaSql from '../../supabase/schema.sql?raw';

export const SUPABASE_SCHEMA_SQL = schemaSql;

export function isSchemaMissingError(err: unknown): boolean {
  if (!err) return false;
  const code = typeof err === 'object' && err !== null ? String((err as { code?: unknown }).code || '') : '';
  if (code.toUpperCase() === 'PGRST205') return true;
  const msg = err instanceof Error ? err.message : String((err as { message?: string })?.message || err);
  return /schema cache|could not find the table|relation .* does not exist|pgrst205/i.test(msg);
}

export async function copySupabaseSchemaToClipboard(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(SUPABASE_SCHEMA_SQL);
      return true;
    } catch {
      // Fallback below
    }
  }
  if (typeof document !== 'undefined') {
    const textarea = document.createElement('textarea');
    textarea.value = SUPABASE_SCHEMA_SQL;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    try {
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      return ok;
    } catch {
      document.body.removeChild(textarea);
    }
  }
  return false;
}
