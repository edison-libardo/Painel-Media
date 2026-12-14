export const mergeWriteChanges = (...changeSets) =>
  Object.assign({}, ...changeSets.filter(Boolean));

export const takeQueuedWriteChanges = (queuedChanges, key) => {
  const payload = { ...(queuedChanges.get(key) || {}) };
  queuedChanges.delete(key);
  return payload;
};

export const enqueueSerialWrite = (queues, key, task) => {
  const previous = queues.get(key) || Promise.resolve();
  const current = previous.catch(() => {}).then(task);
  queues.set(key, current);

  const clearCompletedQueue = () => {
    if (queues.get(key) === current) queues.delete(key);
  };
  current.then(clearCompletedQueue, clearCompletedQueue);
  return current;
};

export const enqueueSerialWriteWithRetries = (
  queues,
  key,
  payload,
  retryChanges,
  task,
) => enqueueSerialWrite(queues, key, async () => {
  const retries = { ...(retryChanges.get(key) || {}) };
  retryChanges.delete(key);
  const nextPayload = mergeWriteChanges(retries, payload);
  if (!Object.keys(nextPayload).length) return;

  try {
    await task(nextPayload);
  } catch (error) {
    retryChanges.set(key, mergeWriteChanges(
      nextPayload,
      retryChanges.get(key),
    ));
    throw error;
  }
});
