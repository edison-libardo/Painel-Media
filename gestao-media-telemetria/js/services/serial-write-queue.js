export const mergeWriteChanges = (...changeSets) =>
  Object.assign({}, ...changeSets.filter(Boolean));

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
