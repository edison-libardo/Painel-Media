export const FLEET_SAVE_DEBOUNCE_MS = 10_000;

export const createDebouncer = (scheduler = globalThis) => {
  const timers = new Map();

  const cancel = (key) => {
    const timer = timers.get(key);
    if (timer !== undefined) {
      scheduler.clearTimeout(timer);
      timers.delete(key);
    }
  };

  const schedule = (key, task, delay = FLEET_SAVE_DEBOUNCE_MS) => {
    cancel(key);
    const timer = scheduler.setTimeout(() => {
      timers.delete(key);
      task();
    }, delay);
    timers.set(key, timer);
  };

  return { schedule, cancel, has: (key) => timers.has(key) };
};
