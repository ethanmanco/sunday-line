/**
 * The app's own "are you sure?" (plan 106), in place of the browser's gray box.
 * components/AskDialog.tsx draws it; this is how the rest of the app asks.
 */
export interface Question {
  text: string;
  /** The button that goes ahead: "Delete", "Leave". */
  ok: string;
  /** Can't be undone: the button is red. */
  danger?: boolean;
  /** They have to type this first (deleting a group). */
  mustType?: string;
  /** A link to copy by hand, when the browser won't copy it for them. */
  copy?: string;
}
type Asked = Question & { answer: (yes: boolean) => void };

let show: ((q: Asked) => void) | null = null;

/** The dialog signs up here while it's on the page. */
export function onAsk(fn: (q: Asked) => void) {
  show = fn;
  return () => {
    if (show === fn) show = null;
  };
}

export function ask(text: string, ok: string, more: Omit<Question, "text" | "ok"> = {}): Promise<boolean> {
  return new Promise((answer) => (show ? show({ text, ok, ...more, answer }) : answer(false)));
}

/** True once what they typed is the name, spaces at the ends aside. */
export const typedIt = (typed: string, name: string) => typed.trim() === name.trim();

export type { Asked };
