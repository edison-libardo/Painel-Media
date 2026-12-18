function normalize(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLocaleLowerCase("pt-BR");
}

export function priceChangeDirection(delta) {
  if (delta < -0.00001) return "reduction";
  if (delta > 0.00001) return "increase";
  return "same";
}

export function sortPriceChanges(
  changes,
  { sortMode = "date", dateOrder = "newest-first", colorOrder = "green-red" } = {},
) {
  const colorRank = colorOrder === "green-red"
    ? { reduction: 0, increase: 1, same: 2 }
    : { increase: 0, reduction: 1, same: 2 };

  return [...changes].sort((first, second) => {
    if (sortMode === "date") {
      const firstIsUnchanged = priceChangeDirection(first.delta) === "same";
      const secondIsUnchanged = priceChangeDirection(second.delta) === "same";
      if (firstIsUnchanged !== secondIsUnchanged) return firstIsUnchanged ? 1 : -1;
      const dateComparison = first.lastTransaction.getTime() - second.lastTransaction.getTime();
      return (dateOrder === "newest-first" ? -dateComparison : dateComparison) ||
        first.station.localeCompare(second.station, "pt-BR");
    }

    const directionComparison = colorRank[priceChangeDirection(first.delta)] -
      colorRank[priceChangeDirection(second.delta)];
    return directionComparison ||
      Math.abs(second.delta) - Math.abs(first.delta) ||
      first.station.localeCompare(second.station, "pt-BR");
  });
}

export function priceChangesByStation(entries) {
  const histories = new Map();
  entries.forEach((entry) => {
    if (!(entry.date instanceof Date) || !Number.isFinite(entry.date.getTime())) return;
    const key = [
      entry.stationKey,
      normalize(entry.location.city),
      normalize(entry.location.uf),
      entry.fuel,
      normalize(entry.fuelName),
    ].join("|");
    const history = histories.get(key) ?? [];
    history.push(entry);
    histories.set(key, history);
  });

  return Array.from(histories.values(), (history) => {
    history.sort((first, second) =>
      first.date.getTime() - second.date.getTime() || first.line - second.line);
    const current = history.at(-1);
    let previous = null;
    for (let index = history.length - 2; index >= 0; index -= 1) {
      if (Math.abs(current.price - history[index].price) > 0.00001) {
        previous = history[index];
        break;
      }
    }
    if (!previous) return null;
    return {
      key: `${current.stationKey}|${current.fuel}|${normalize(current.fuelName)}|${normalize(current.location.city)}|${normalize(current.location.uf)}`,
      station: current.station,
      fuelName: current.fuelName,
      city: current.location.city,
      uf: current.location.uf,
      previousPrice: previous.price,
      currentPrice: current.price,
      previousTransaction: previous.date,
      lastTransaction: current.date,
      delta: current.price - previous.price,
    };
  }).filter(Boolean);
}
