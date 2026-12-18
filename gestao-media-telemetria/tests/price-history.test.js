import assert from "node:assert/strict";
import test from "node:test";
import {
  priceChangesByStation,
  sortPriceChanges,
} from "../public/torre/Painel_CNPJ/price-history.js";

const analyticalEntry = (day, price, station = "POSTO MIME") => ({
  date: new Date(2026, 11, day, 9),
  station,
  stationKey: station.toLocaleLowerCase("pt-BR"),
  location: { city: "Santos", uf: "SP" },
  fuel: "diesel",
  fuelName: "Diesel S10",
  price,
  line: day,
});

test("price history retains the latest analytical transaction from December 17 and 18", () => {
  const changes = priceChangesByStation([
    analyticalEntry(16, 6.22),
    analyticalEntry(17, 6.49),
    analyticalEntry(18, 6.33),
  ]);

  assert.equal(changes.length, 1);
  assert.equal(changes[0].previousPrice, 6.49);
  assert.equal(changes[0].currentPrice, 6.33);
  assert.equal(changes[0].previousTransaction.getDate(), 17);
  assert.equal(changes[0].lastTransaction.getDate(), 18);
});

test("price changes are ordered newest first by default", () => {
  const older = {
    station: "POSTO ANTIGO",
    delta: -0.3,
    lastTransaction: new Date(2026, 11, 16),
  };
  const newer = {
    station: "POSTO NOVO",
    delta: -0.05,
    lastTransaction: new Date(2026, 11, 18),
  };
  const middle = {
    station: "POSTO DO MEIO",
    delta: 0.1,
    lastTransaction: new Date(2026, 11, 17),
  };

  assert.deepEqual(
    sortPriceChanges([older, newer, middle]).map(({ station }) => station),
    ["POSTO NOVO", "POSTO DO MEIO", "POSTO ANTIGO"],
  );
  assert.deepEqual(
    sortPriceChanges([older, newer], { sortMode: "variation" }).map(({ station }) => station),
    ["POSTO ANTIGO", "POSTO NOVO"],
  );
});
