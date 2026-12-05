export interface ActionState {
  ok: boolean;
  error?: string;
  fieldErrors?: Record<string, string[]>;
  /** Shown once and never retrievable again. */
  licenceToken?: string;
}

export const IDLE: ActionState = { ok: false };
