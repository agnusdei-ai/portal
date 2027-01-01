// Not in actions.ts: a "use server" file may export only async functions.
export interface ActionState {
  ok: boolean;
  error?: string;
  fieldErrors?: Record<string, string[]>;
  /** A seat word that may identify the child, echoed so the parent can keep or change it. */
  seatWarning?: { word: string; message: string };
  /** Shown once and never retrievable again. */
  licenceToken?: string;
}

export const IDLE: ActionState = { ok: false };
