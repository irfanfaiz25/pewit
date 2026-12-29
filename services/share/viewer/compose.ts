// The form in which a developer writes about a finding (D-187): one field, the name when it is not known yet, and a count
// once the end is near. It knows nothing of the service; `board.ts` sends.

import { cleanName, cleanText, MAX_SAY, textLength, type SayKind } from './answers';
import type { BoardStrings } from './board-strings';
import { node } from './findings';

/** From here on it says how much is left, and from here on it warns. */
const COUNT_FROM = 80;
const WARN_FROM = 20;

export interface ComposeOptions {
  kind: SayKind;
  text: string;
  /** Whether a name has to be asked for too. */
  needsName: boolean;
  t: BoardStrings;
  typed: (text: string) => void;
  /** Only called with a text and a name that can be sent. */
  send: (text: string, name: string | null) => void;
  cancel: () => void;
}

export interface Compose {
  form: HTMLFormElement;
  /** While it is sent nothing in it can be changed, and it keeps the focus. */
  busy: (on: boolean) => void;
  focus: () => void;
}

export function nameField(t: BoardStrings, value: string) {
  const label = node('label', undefined, t.name);
  const input = node('input');
  input.type = 'text';
  input.autocomplete = 'name';
  input.maxLength = 120;
  input.value = value;
  input.dataset['act'] = 'name';
  label.append(input);
  const hint = node('p', 'hint', t.nameHint);
  hint.id = 'name-hint';
  input.setAttribute('aria-describedby', hint.id);
  return {
    label,
    input,
    hint,
    /** The name, or null after saying that there is none. */
    given(): string | null {
      const name = cleanName(input.value);
      if (name !== '') return name;
      hint.textContent = t.nameMissing;
      input.setAttribute('aria-invalid', 'true');
      input.focus();
      return null;
    },
  };
}

export function composeForm(options: ComposeOptions): Compose {
  const { kind, t } = options;
  let sending = false;
  const form = node('form', 'say');
  const label = node('label', undefined, t.questions[kind]);
  const field = node('textarea');
  field.rows = 3;
  field.value = options.text;
  field.dataset['act'] = 'say';
  label.append(field);
  const name = options.needsName ? nameField(t, '') : null;

  const send = node('button', 'mark', t.send);
  send.dataset['act'] = 'send';
  const cancel = node('button', 'cancel', t.cancel);
  cancel.type = 'button';
  cancel.addEventListener('click', () => {
    if (!sending) options.cancel();
  });
  const left = node('span', 'left');
  left.id = 'say-left';
  field.setAttribute('aria-describedby', left.id);
  const row = node('div', 'row');
  row.append(send, cancel, left);
  form.append(label, ...(name ? [name.label, name.hint] : []), row);

  const count = () => {
    const rest = MAX_SAY - textLength(field.value);
    left.textContent = rest < 0 ? t.over(-rest) : rest <= COUNT_FROM ? t.left(rest) : '';
    left.classList.toggle('low', rest < WARN_FROM);
    field.setAttribute('aria-invalid', String(rest < 0));
    return rest;
  };
  count();
  field.addEventListener('input', () => {
    count();
    options.typed(field.value);
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (sending) return;
    const text = cleanText(field.value);
    // Too long is refused, never cut: the end of a sentence is often the point of it.
    if (text === '' || count() < 0) {
      if (text === '') left.textContent = t.sayMissing;
      field.focus();
      return;
    }
    const given = name?.given();
    if (given === null) return;
    options.send(text, given ?? null);
  });
  form.addEventListener('keydown', (event) => {
    // Escape and Enter that belong to an input method are not meant for the form.
    if (event.isComposing) return;
    if (event.key === 'Escape' && !sending) options.cancel();
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      form.requestSubmit();
    }
  });

  return {
    form,
    busy(on) {
      sending = on;
      send.textContent = on ? t.sendingText : t.send;
      // Not `disabled`: that would drop the keyboard focus.
      for (const one of [send, cancel]) one.setAttribute('aria-disabled', String(on));
      field.readOnly = on;
      if (name) name.input.readOnly = on;
    },
    focus() {
      field.focus();
      field.setSelectionRange(field.value.length, field.value.length);
    },
  };
}
