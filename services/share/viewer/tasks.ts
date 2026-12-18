// Ticking a task on the shared page (D-078): the boxes of a task list can be ticked by the reader. The choice is
// kept only in this browser (localStorage, under this page's id), never sent anywhere, and it does not change the
// shared doc. A task is matched by its place and its text, so an update that rewrites a task starts it afresh; a
// task that names itself (`data-tick`, the items of a shared list, 13E) is matched by that name alone.

const PREFIX = 'pewit.share.ticks.';
/** A link lives 30 days at most, so what was kept for it is forgotten a little after. */
const KEEP_MS = 32 * 24 * 60 * 60 * 1000;

interface Saved {
  /** When it was last used, to forget old links. */
  t: number;
  /** Task key to ticked or not, only where it differs from the doc. */
  o: Record<string, boolean>;
}

/** FNV-1a: a short fingerprint of a task's text, only to tell tasks apart. */
function fingerprint(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

function read(storage: Storage | null, id: string): Saved {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(PREFIX + id) ?? 'null');
    if (typeof parsed === 'object' && parsed !== null) {
      const { t, o } = parsed as Partial<Saved>;
      if (typeof t === 'number' && typeof o === 'object' && o !== null) {
        const clean: Record<string, boolean> = {};
        for (const [key, value] of Object.entries(o))
          if (typeof value === 'boolean') clean[key] = value;
        return { t, o: clean };
      }
    }
  } catch {
    // Unreadable or no storage: start from the doc.
  }
  return { t: 0, o: {} };
}

function write(storage: Storage | null, id: string, saved: Saved): void {
  try {
    if (Object.keys(saved.o).length === 0) storage?.removeItem(PREFIX + id);
    else storage?.setItem(PREFIX + id, JSON.stringify(saved));
  } catch {
    // Private mode or a full disk: the ticks last until the page closes.
  }
}

/** Forgets what was kept for links that are long gone. */
export function forgetOld(storage: Storage | null, now: number): void {
  try {
    if (!storage) return;
    const names: string[] = [];
    for (let i = 0; i < storage.length; i += 1) names.push(storage.key(i) ?? '');
    for (const name of names) {
      if (!name.startsWith(PREFIX)) continue;
      const saved = read(storage, name.slice(PREFIX.length));
      if (now - saved.t > KEEP_MS) storage.removeItem(name);
    }
  } catch {
    // Nothing to forget.
  }
}

/** The words of a task, without the screen-reader prefix. */
function taskText(item: Element): string {
  const clone = item.cloneNode(true) as Element;
  // Nested lists are other tasks; an aside (a list item's time or star) is not part of its name.
  clone.querySelectorAll('ul, ol, .sr, .aside').forEach((node) => node.remove());
  return (clone.textContent ?? '').trim();
}

/** A list with fewer tasks than this shows no count: "1 of 1 done" says nothing. */
export const MIN_TASKS_FOR_PROGRESS = 2;

/** The words of the count above a list, in the page's language. */
export interface TaskStrings {
  progress: (done: number, total: number) => string;
}

/**
 * Where the counts go: `lists` puts "3 of 7 done" above each list of tasks (not above a list inside another); `all`
 * puts one count for every task of `root` at its top (a shared list, whose groups are one checklist).
 */
export type ProgressFor = 'lists' | 'all';

/** Adds the counts and keeps them in step with the ticks. */
function addProgress(root: ParentNode, strings: TaskStrings, where: ProgressFor): () => void {
  if (where === 'all') {
    const boxes = root.querySelectorAll<HTMLElement>('.box');
    if (boxes.length < MIN_TASKS_FOR_PROGRESS) return () => undefined;
    const line = document.createElement('p');
    line.className = 'progress';
    line.setAttribute('role', 'status');
    root.prepend(line);
    const update = () => {
      line.textContent = strings.progress(root.querySelectorAll('.box.done').length, boxes.length);
    };
    update();
    return update;
  }
  const lists = [...root.querySelectorAll<HTMLElement>('.tasks')].filter(
    (list) => list.parentElement?.closest('.tasks') == null,
  );
  const updaters = lists.flatMap((list) => {
    const boxes = list.querySelectorAll<HTMLElement>('.box');
    if (boxes.length < MIN_TASKS_FOR_PROGRESS) return [];
    const line = document.createElement('p');
    line.className = 'progress';
    line.setAttribute('role', 'status');
    list.before(line);
    return [
      () => {
        const done = list.querySelectorAll('.box.done').length;
        line.textContent = strings.progress(done, boxes.length);
      },
    ];
  });
  const update = () => updaters.forEach((run) => run());
  update();
  return update;
}

/** Makes the task boxes inside `root` tickable, restoring what this browser kept for `id`. */
export function enhanceTasks(
  root: ParentNode,
  id: string,
  storage: Storage | null,
  strings: TaskStrings,
  now: number = Date.now(),
  progressFor: ProgressFor = 'lists',
): void {
  forgetOld(storage, now);
  const saved = read(storage, id);
  const boxes = [...root.querySelectorAll<HTMLElement>('li.task > .box, li.task > p > .box')];

  // Set once the boxes carry their state; a tick calls it.
  let refresh: () => void = () => undefined;

  boxes.forEach((box, index) => {
    const item = box.closest('li');
    if (!item) return;
    const text = taskText(item);
    const key = item.dataset['tick'] ?? `${index}:${fingerprint(text)}`;
    const fromDoc = box.classList.contains('done');

    const set = (ticked: boolean) => {
      box.classList.toggle('done', ticked);
      box.setAttribute('aria-checked', String(ticked));
    };
    // The state is now said by the box itself.
    item.querySelectorAll(':scope > .sr, :scope > p > .sr').forEach((node) => node.remove());
    box.setAttribute('role', 'checkbox');
    box.setAttribute('tabindex', '0');
    box.setAttribute('aria-label', text);
    set(saved.o[key] ?? fromDoc);

    const toggle = () => {
      const ticked = !box.classList.contains('done');
      set(ticked);
      if (ticked === fromDoc) delete saved.o[key];
      else saved.o[key] = ticked;
      saved.t = now;
      write(storage, id, saved);
      refresh();
    };
    box.addEventListener('click', toggle);
    box.addEventListener('keydown', (event) => {
      if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        toggle();
      }
    });
  });
  refresh = addProgress(root, strings, progressFor);
}
