import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || 'https://fgflvtxqdlchclrfybca.supabase.co';
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_aPp971u5APMfha8SKXlC0g_a_r7LTuC';

export const supabase = createClient(supabaseUrl, supabaseKey);

// The browser reads and writes no business data here: the server API does all of it (chats, leads, bot setup).
// Since SQL 20261145 the database refuses direct browser access to those tables. Left: sign-in, Realtime channels.

interface CallRecording {
  /** Seconds. */
  duration: number;
  blob?: Blob | null;
}

/**
 * A call-link recording, kept in this browser only (a local link to play it back now).
 * It used to be uploaded to a public bucket (with the phone number in the file name) and logged into the chat
 * straight from the browser; both are gone. WhatsApp calls are recorded privately by the server (callRecordings.cjs).
 */
export async function saveCallRecording({ blob }: CallRecording): Promise<string | null> {
  if (!blob) return null;
  try {
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}
