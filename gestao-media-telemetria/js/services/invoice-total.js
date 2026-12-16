const TOTAL_LABEL = /VALOR\s+TOTAL\s+(?:DA\s+)?(?:NOTA(?:\s+FISCAL)?|NF[\s-]*E|NFE)/g;
const REDE_HG_TOTAL_LABEL = /VALOR\s+TOTAL\s+DA\s+NOTA\b/g;
const MONEY_PATTERN = /(?:R\$\s*)?((?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{1,2})?)/g;

const normalizeWithOffsets = (value) => {
  let normalized = "";
  const sourceEnds = [];

  for (let index = 0; index < value.length;) {
    const character = String.fromCodePoint(value.codePointAt(index));
    const end = index + character.length;
    const normalizedCharacter = character
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleUpperCase("pt-BR");

    for (const outputCharacter of normalizedCharacter) {
      normalized += outputCharacter;
      sourceEnds.push(end);
    }
    index = end;
  }

  return { normalized, sourceEnds };
};

const parseCurrencyToken = (token) => {
  const value = token.trim().replace(/^R\$\s*/i, "");
  if (!/^(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{1,2})?$/.test(value)) return null;

  const [whole, fraction = ""] = value.replace(/\./g, "").split(",");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : null;
};

export const parseBrazilianCurrency = (value) => {
  const normalized = String(value ?? "").trim();
  if (!normalized) return null;
  return parseCurrencyToken(normalized);
};

const groupPdfLines = (items) => {
  const sorted = items
    .filter((item) => item.str && item.str.trim())
    .map((item) => ({
      text: item.str.trim(),
      x: item.transform[4],
      y: item.transform[5],
      width: item.width || 0,
    }))
    .sort((left, right) => right.y - left.y || left.x - right.x);
  const lines = [];

  sorted.forEach((item) => {
    let line = lines.find((candidate) => Math.abs(candidate.y - item.y) <= 3);
    if (!line) {
      line = { y: item.y, items: [] };
      lines.push(line);
    }
    line.items.push(item);
    line.y = line.items.reduce((sum, entry) => sum + entry.y, 0) / line.items.length;
  });

  return lines.map((line) => {
    line.items.sort((left, right) => left.x - right.x);
    return {
      ...line,
      text: line.items.map((item) => item.text).join(" "),
    };
  }).sort((left, right) => right.y - left.y);
};

const findCurrencyTokens = (value) => {
  const matches = [];
  let match;
  while ((match = MONEY_PATTERN.exec(value))) {
    const cents = parseCurrencyToken(match[1]);
    if (cents !== null) matches.push({ cents, index: match.index });
  }
  MONEY_PATTERN.lastIndex = 0;
  return matches;
};

export const extractInvoiceTotal = (pages) => {
  const candidates = [];

  pages.forEach((items) => {
    const lines = groupPdfLines(items);
    const normalizedPage = normalizeWithOffsets(items.map((item) => item.str).join(" ")).normalized;
    const isRedeHg = /\bREDE\s+HG\s+COMBUSTIVEIS\b/.test(normalizedPage);
    const totalLabel = isRedeHg ? REDE_HG_TOTAL_LABEL : TOTAL_LABEL;

    lines.forEach((line, lineIndex) => {
      let labelSource = line.text;
      let { normalized, sourceEnds } = normalizeWithOffsets(labelSource);
      const firstLineLength = normalized.length;
      totalLabel.lastIndex = 0;
      let label = totalLabel.exec(normalized);

      if (!label && isRedeHg) {
        for (let offset = 1; offset <= 2 && lineIndex + offset < lines.length; offset += 1) {
          labelSource += ` ${lines[lineIndex + offset].text}`;
          ({ normalized, sourceEnds } = normalizeWithOffsets(labelSource));
          totalLabel.lastIndex = 0;
          label = totalLabel.exec(normalized);
          if (label) break;
        }
      }

      if (label && label.index >= firstLineLength) label = null;
      if (!label) return;
      const sourceEnd = sourceEnds[label.index + label[0].length - 1];
      const sameLineAmounts = sourceEnd <= line.text.length
        ? findCurrencyTokens(line.text.slice(sourceEnd))
        : [];
      if (sameLineAmounts.length) {
        candidates.push(sameLineAmounts[sameLineAmounts.length - 1].cents);
        return;
      }

      for (const nearbyLine of lines.slice(lineIndex + 1)) {
        const distance = line.y - nearbyLine.y;
        if (distance > (isRedeHg ? 60 : 30)) break;
        if (distance <= 0) continue;

        const amounts = nearbyLine.items.flatMap((item) =>
          findCurrencyTokens(item.text).map((amount) => ({
            ...amount,
            x: item.x + amount.index,
          })));
        if (!amounts.length) continue;
        amounts.sort((left, right) => right.x - left.x);
        candidates.push(amounts[0].cents);
        break;
      }
    });
  });

  const uniqueCandidates = [...new Set(candidates)];
  return {
    amountCents: uniqueCandidates.length === 1 ? uniqueCandidates[0] : null,
    candidateAmounts: uniqueCandidates,
  };
};

export const extractInvoiceMetadata = (items) => {
  const lines = groupPdfLines(items);
  let number = null;
  let series = null;
  let issueDate = null;

  for (const line of lines) {
    const text = line.text.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

    if (!number) {
      const numberMatch = text.match(/\b(?:N.?|NUMERO)\s*[:.]?\s*(\d{4,})\b/i);
      if (numberMatch) number = numberMatch[1];
    }

    if (!series) {
      const seriesMatch = text.match(/\bSERIE\s*[:.]?\s*(\d{1,4})\b/i);
      if (seriesMatch) series = seriesMatch[1];
    }

    if (!issueDate) {
      const dateMatch = text.match(/\b(\d{2}\/\d{2}\/\d{4})\b/);
      if (dateMatch) issueDate = dateMatch[1];
    }
  }

  return { number, series, issueDate };
};

export const extractInvoicesFromPages = (pages) => pages.map((items, index) => ({
  pageNumber: index + 1,
  ...extractInvoiceMetadata(items),
  ...extractInvoiceTotal([items]),
}));
