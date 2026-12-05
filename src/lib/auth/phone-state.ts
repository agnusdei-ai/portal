export interface PhoneState {
  step: "phone" | "pin";
  /** E.164 number the PIN was sent to; shown back to the member, never stored. */
  phone?: string;
  error?: string;
}

export const PHONE_IDLE: PhoneState = { step: "phone" };
