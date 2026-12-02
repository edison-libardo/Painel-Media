const sourceKey = (source = {}) => `${source.fuelIndex}:${source.telemetryIndex}`;

const remapIndex = (index, removedIndexes) => {
  if (!Number.isInteger(index) || index < 0) return index;
  return index - [...removedIndexes].filter((removedIndex) => removedIndex < index).length;
};

export const removeHistorySampleRows = (state, sourceRows) => {
  if (!state || !Array.isArray(state.fuel) || !Array.isArray(state.telemetry)) {
    throw new Error("Os dados do histórico estão inválidos.");
  }
  if (!Array.isArray(sourceRows)) throw new Error("As linhas selecionadas para exclusão são inválidas.");

  const removedSources = sourceRows
    .map((source) => {
      if (!source || typeof source !== "object") {
        throw new Error("Uma das linhas selecionadas para exclusão é inválida.");
      }
      const { fuelIndex, telemetryIndex } = source;
      return {
        fuelIndex: Number.isInteger(fuelIndex) ? fuelIndex : -1,
        telemetryIndex: Number.isInteger(telemetryIndex) ? telemetryIndex : -1,
      };
    })
    .filter(({ fuelIndex, telemetryIndex }) => fuelIndex >= 0 || telemetryIndex >= 0);
  if (!removedSources.length) throw new Error("Não foi possível localizar os dados desta linha para exclusão.");

  const removedFuelIndexes = new Set(removedSources.map(({ fuelIndex }) => fuelIndex).filter((index) => index >= 0));
  const removedTelemetryIndexes = new Set(removedSources.map(({ telemetryIndex }) => telemetryIndex).filter((index) => index >= 0));
  const removedSourceKeys = new Set(removedSources.map(sourceKey));

  const sampleOverrides = Array.isArray(state.sampleOverrides)
    ? state.sampleOverrides
      .filter((override) =>
        override
        && !removedSourceKeys.has(sourceKey(override))
        && !removedFuelIndexes.has(override.fuelIndex)
        && !removedTelemetryIndexes.has(override.telemetryIndex))
      .map((override) => ({
        ...override,
        fuelIndex: remapIndex(override.fuelIndex, removedFuelIndexes),
        telemetryIndex: remapIndex(override.telemetryIndex, removedTelemetryIndexes),
      }))
    : state.sampleOverrides;

  return {
    ...state,
    fuel: state.fuel.filter((_, index) => !removedFuelIndexes.has(index)),
    telemetry: state.telemetry.filter((_, index) => !removedTelemetryIndexes.has(index)),
    sampleOverrides,
  };
};
