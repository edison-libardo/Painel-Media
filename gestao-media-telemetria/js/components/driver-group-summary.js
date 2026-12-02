export const weightedRealAverage = (records) => {
  const validRecords = records.filter((record) =>
    record.real != null
    && Number.isFinite(Number(record.real))
    && Number.isFinite(Number(record.liters))
    && Number(record.liters) > 0);
  const totalLiters = validRecords.reduce((sum, record) => sum + Number(record.liters), 0);

  return totalLiters > 0
    ? validRecords.reduce((sum, record) => sum + Number(record.real) * Number(record.liters), 0) / totalLiters
    : null;
};
