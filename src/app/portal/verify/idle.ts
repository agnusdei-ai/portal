// Not in actions.ts: a "use server" file may export only async functions.
import type { VerificationState } from "@/lib/types";

export interface VerificationActionState {
  ok: boolean;
  error?: string;
  fieldErrors?: Record<string, string[]>;
  /** The provisional outcome of the evaluation call. */
  outcome?: VerificationState;
  reasonCodes?: string[];
  /**
   * The DocV handoff token. Transient by design: it lives in this response and
   * in the browser's memory for one capture session, and is never persisted.
   */
  docvTransactionToken?: string;
}

export const VERIFICATION_IDLE: VerificationActionState = { ok: false };
