// Saving the student's ticks on to-dos. A click shows at once; saves for one form go one at a time, in click order;
// once the last click's save is answered, the screen shows what the board holds, so a failed save never leaves a
// tick (or its time) the board doesn't have.

export const JUST_NOW = "just now";

/** Saves one tick or untick; true if the board kept it. */
export type SendDone = (key: string, done: boolean) => Promise<boolean>;
/** Shows a form as ticked at `when`, or unticked when undefined. */
export type ShowDone = (key: string, when: string | undefined) => void;

export function createDoneSaver(initial: [key: string, when: string][], send: SendDone, show: ShowDone) {
  const held = new Map(initial); // what the board has, as far as its answers tell
  const queue = new Map<string, Promise<unknown>>();
  const clicks = new Map<string, number>();

  return async function toggle(key: string, done: boolean): Promise<void> {
    const click = (clicks.get(key) ?? 0) + 1;
    clicks.set(key, click);
    show(key, done ? JUST_NOW : undefined);
    const saved = (queue.get(key) ?? Promise.resolve()).then(() => send(key, done).catch(() => false));
    queue.set(key, saved);
    if (await saved) {
      // The board keeps the first time a form was ticked, so a tick on a tick it still had keeps that time.
      if (done) held.set(key, held.get(key) ?? JUST_NOW);
      else held.delete(key);
    }
    if (clicks.get(key) === click) show(key, held.get(key));
  };
}
