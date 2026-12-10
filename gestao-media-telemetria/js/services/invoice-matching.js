export const findInvoiceCombinations = (
  invoices,
  targetCents,
  { maxCombinations = 12, maxVisitedNodes = 50000 } = {},
) => {
  if (!Number.isSafeInteger(targetCents) || targetCents <= 0) {
    return { combinations: [], truncated: false };
  }

  const entries = invoices
    .filter((invoice) => Number.isSafeInteger(invoice.amountCents) && invoice.amountCents > 0)
    .map((invoice, index) => ({ ...invoice, originalIndex: index }))
    .sort((left, right) => right.amountCents - left.amountCents || left.originalIndex - right.originalIndex);
  const remainingTotals = Array(entries.length + 1).fill(0);
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    remainingTotals[index] = remainingTotals[index + 1] + entries[index].amountCents;
  }

  const combinations = [];
  const selected = [];
  let visitedNodes = 0;
  let truncated = false;

  const search = (startIndex, remainingCents) => {
    if (remainingCents === 0) {
      if (combinations.length === maxCombinations) {
        truncated = true;
        return;
      }
      combinations.push(selected
        .map((invoice) => ({ ...invoice }))
        .sort((left, right) => left.originalIndex - right.originalIndex)
        .map(({ originalIndex, ...invoice }) => invoice));
      return;
    }
    if (startIndex >= entries.length || remainingCents > remainingTotals[startIndex]) return;

    visitedNodes += 1;
    if (visitedNodes > maxVisitedNodes) {
      truncated = true;
      return;
    }

    for (let index = startIndex; index < entries.length; index += 1) {
      const invoice = entries[index];
      if (invoice.amountCents > remainingCents) continue;
      selected.push(invoice);
      search(index + 1, remainingCents - invoice.amountCents);
      selected.pop();
      if (truncated) return;
    }
  };

  search(0, targetCents);
  return {
    combinations,
    truncated,
  };
};
