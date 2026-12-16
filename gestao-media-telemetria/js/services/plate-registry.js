export const REGISTERED_PLATES = Object.freeze([
  "RYZ-3H41", "RLN-1668", "RYD-5A96", "RLP-8H70", "RXP-9G24", "RXO-2135",
  "RYD-4C16", "RYY-7D51", "RYE-4J30", "RYE-4H50", "RYE-4I30", "RYE-5B30",
  "RYE-2B51", "RYE-1A31", "RYN-9C87", "RYY-7E22", "RYZ-9F33", "RYG-6J44",
  "RYY-7D62", "RYG-6C64", "SXA-4J26", "RYV-4B37", "RYV-4B97", "RYE-5B80",
  "SXA-4126", "RYZ-8J06", "SXA-A176", "RYZ-8D36", "RYZ-8E16", "SXA-5A56",
  "SXA-4D76", "SXA-5B36", "SXA-5B06", "SXM-4C06", "SXM-4B96", "SXM-4A66",
  "SXD-1D18", "RXN-9C02", "SXO-4C87", "RYD-6C76", "RYN-7A67", "RYR-3J24",
  "RYN-6H47", "RYR-0H33", "RYR-0H23", "RYE-5A70", "SXA-4J86", "RYN-6137",
  "RDW-2E22", "SXB-1J44", "SXI-3F38", "SXI-3J58", "SXI-3G78", "SXI-4A98",
  "SXR-5J33", "SXR-6E23", "SXO-7H08", "TPO-9D08", "TPO-0A98", "TPM-3D08",
  "TPW-6A26", "TPM-3F38", "TQA-3D18", "RYK-0B80", "SWU-4133", "TQB-0D88",
  "SXO-0B80", "STL-7J33", "SXX-6E88", "SVL-6G88", "RYF-2C48", "SXP-0B80",
  "SUW-0A33", "RYF-2C58", "SXX-6C88", "RYF-1G18", "TPV-2H71", "TQJ-7A22",
  "TQJ-6J12", "TQJ-7B32", "TQJ-7A72", "UMP-8B34", "UMP-8D94", "UMP-7154",
  "UMP-7J44", "UMP-8E74", "UMP-9F74", "TQK-7F17", "TQK-7E37", "AST-8749",
  "MHK-2157",
]);

export const normalizePlate = (plate) =>
  String(plate ?? "").replace(/[\s-]/g, "").toUpperCase();

export const searchRegisteredPlates = (query) => {
  const search = normalizePlate(query);
  return REGISTERED_PLATES.filter((plate) => normalizePlate(plate).includes(search));
};

const registeredPlateKeys = new Set(REGISTERED_PLATES.map(normalizePlate));

export const isRegisteredPlate = (plate) =>
  normalizePlate(plate) !== "" && registeredPlateKeys.has(normalizePlate(plate));

export const validatePlate = (plate, { allowEmpty = true } = {}) => {
  const value = String(plate ?? "");
  if (!normalizePlate(value) && allowEmpty) return value;
  if (!isRegisteredPlate(value)) {
    throw new Error(`Placa inexistente no cadastro: ${value.trim()}`);
  }
  return value;
};

export const validatePlateRecords = (records, { plateField = "plate", allowEmpty = true } = {}) => {
  if (!Array.isArray(records)) throw new Error("A lista de registros para validar placas é inválida.");
  records.forEach((record) => {
    if (!record || typeof record !== "object" || Array.isArray(record)) {
      throw new Error("Registro inválido ao validar placas.");
    }
    validatePlate(record[plateField], { allowEmpty });
  });
  return records;
};

export const validatePlateRecordsBeforeWrite = (records, write) => {
  validatePlateRecords(records);
  return write();
};

export const validatePlateLocationData = (locations) => {
  if (!locations || typeof locations !== "object" || Array.isArray(locations)) {
    throw new Error("Os dados de localização para validar placas são inválidos.");
  }
  const plateEntries = locations.platesById instanceof Map
    ? Array.from(locations.platesById.values(), (plate) => ({ plate }))
    : [];
  const internalEntries = locations.internalEntries instanceof Map
    ? Array.from(locations.internalEntries.values())
    : [];
  validatePlateRecords([
    ...plateEntries,
    ...internalEntries,
    ...(Array.isArray(locations.detailedEntries) ? locations.detailedEntries : []),
    ...(Array.isArray(locations.priceEntries) ? locations.priceEntries : []),
  ]);
};

export const validateAnalysisPlateSources = ({ transactions, locations } = {}) => {
  if (transactions !== undefined && transactions !== null) validatePlateRecords(transactions);
  if (locations !== undefined && locations !== null) validatePlateLocationData(locations);
};

export const collectPlateValidationError = (errors, validate, prefix = "") => {
  try {
    validate();
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Falha ao validar placas restauradas.";
    errors.push(`${prefix}${message}`);
    return false;
  }
};

export const validateChangedPlateRecords = (nextRecords) => validatePlateRecords(nextRecords);
