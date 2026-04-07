import * as XLSX from "xlsx";

// --- File parsing utilities ---

const getFileExtension = (fileName) => {
  const parts = fileName.toLowerCase().split(".");
  return parts[parts.length - 1];
};

const stripBom = (text) => text.replace(/^\uFEFF/, "");

const parseDelimitedLine = (line, delimiter) => {
  const result = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    const nextChar = line[i + 1];
    if (char === '"') {
      if (inQuotes && nextChar === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === delimiter && !inQuotes) {
      result.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  result.push(current);
  return result;
};

const parseDelimitedText = (text, delimiter) =>
  stripBom(text)
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => parseDelimitedLine(line, delimiter));

const rowsToObjects = (rows) => {
  if (rows.length === 0) return [];
  const headers = rows[0].map((h, i) => {
    const clean = String(h ?? "").trim();
    return clean === "" ? `column_${i}` : clean;
  });
  return rows.slice(1).map((row) => {
    const obj = {};
    headers.forEach((header, i) => { obj[header] = row[i] ?? ""; });
    return obj;
  });
};

const readFirstSheetAsJson = async (file) => {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: "array" });
  const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
  return XLSX.utils.sheet_to_json(firstSheet, { defval: "" });
};

const getFieldValue = (row, possibleNames) => {
  const normalized = possibleNames.map((n) => n.toLowerCase());
  for (const key of Object.keys(row)) {
    if (normalized.includes(key.trim().toLowerCase())) return row[key];
  }
  return undefined;
};

const parseInteger = (value) => {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (text === "") return null;
  const number = Number(text);
  if (Number.isNaN(number)) return null;
  return Math.trunc(number);
};

const parseNodeId = (value) => {
  const parsed = parseInteger(value);
  return parsed === null ? null : String(parsed);
};

export const makeEdgeKey = (invoker, invoked) => {
  const source = invoker === null || invoker === undefined ? "null" : String(invoker);
  const target = invoked === null || invoked === undefined ? "null" : String(invoked);
  return `${source}->${target}`;
};

export const getDisplayNodeId = (nodeId) =>
  nodeId === null || nodeId === undefined ? "Nulo" : String(nodeId);

const calculateMean = (values) => {
  if (!values.length) return 0;
  return Math.round(values.reduce((a, b) => a + b, 0) / values.length);
};

const calculateMedian = (values) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Math.round((sorted[mid - 1] + sorted[mid]) / 2)
    : sorted[mid];
};

// --- File reading ---

export const readRowsFromFile = async (file, csvDelimiter = null) => {
  const ext = getFileExtension(file.name);
  if (ext === "csv") {
    const text = await file.text();
    let delimiter = csvDelimiter;
    if (!delimiter) {
      const firstLine = stripBom(text).replace(/\r\n/g, "\n").replace(/\r/g, "\n")
        .split("\n").find((l) => l.trim() !== "");
      delimiter = (firstLine?.split(";").length || 0) > (firstLine?.split(",").length || 0) ? ";" : ",";
    }
    return rowsToObjects(parseDelimitedText(text, delimiter));
  }
  return readFirstSheetAsJson(file);
};

// --- Cleaning presets ---

export const CLEANING_PRESETS = {
  rapido: {
    nullStrategy: "zero", highTimeStrategy: "cap", highTimeThreshold: 150,
    negativeOneStrategy: "to_null", invalidRowStrategy: "drop_warn",
  },
  conservador: {
    nullStrategy: "keep_null", highTimeStrategy: "none", highTimeThreshold: 150,
    negativeOneStrategy: "keep", invalidRowStrategy: "stop_error",
  },
  presentacion: {
    nullStrategy: "zero", highTimeStrategy: "cap", highTimeThreshold: 150,
    negativeOneStrategy: "to_null", invalidRowStrategy: "drop_warn",
  },
};

export const DEFAULT_SETTINGS = { ...CLEANING_PRESETS.rapido };

// --- Cleaning functions ---

export const cleanNodesRows = (rows, settings) => {
  let invalidDropped = 0;
  const cleaned = [];
  rows.forEach((row, index) => {
    const node = parseNodeId(getFieldValue(row, ["node"]));
    const architecture = String(getFieldValue(row, ["architecture"]) || "on-prem").trim();
    const component = String(getFieldValue(row, ["component"]) || "").trim();
    if (node === null || component === "") {
      invalidDropped += 1;
      if (settings.invalidRowStrategy === "stop_error")
        throw new Error(`Nodes: fila inválida en la posición ${index + 1}. Falta node o component.`);
      return;
    }
    cleaned.push({ node, architecture, component });
  });
  return { data: cleaned, summary: { originalRows: rows.length, finalRows: cleaned.length, invalidDropped } };
};

export const cleanPathsRows = (rows, settings) => {
  let emptyFullPathRows = 0, expandedPairs = 0, invalidDropped = 0;
  let negativeOneOccurrences = 0, negativeOneConverted = 0, negativeOneRowsDropped = 0;
  const cleaned = [];
  let globalPos = 1;

  rows.forEach((row, index) => {
    const fullPathValue = getFieldValue(row, ["full_path"]) ?? Object.values(row)[0] ?? "";
    const cleanFullPath = String(fullPathValue).trim().replace(/\[/g, "").replace(/\]/g, "");
    if (cleanFullPath === "") {
      emptyFullPathRows += 1;
      if (settings.invalidRowStrategy === "stop_error")
        throw new Error(`Paths: full_path vacío en la fila ${index + 1}.`);
      return;
    }
    cleanFullPath.split("), (").forEach((pair) => {
      const currentPos = globalPos++;
      expandedPairs += 1;
      const cleanPair = pair.replace(/\(/g, "").replace(/\)/g, "").trim();
      const [rawInvoker, rawInvoked] = cleanPair.split(",");
      const invokerNum = parseInteger(rawInvoker);
      const invokedNum = parseInteger(rawInvoked);
      if (invokerNum === null || invokedNum === null) {
        invalidDropped += 1;
        if (settings.invalidRowStrategy === "stop_error")
          throw new Error(`Paths: par inválido "${cleanPair}" en path ${index + 1}.`);
        return;
      }
      let finalInvoker = invokerNum, finalInvoked = invokedNum;
      if (invokerNum === -1) negativeOneOccurrences++;
      if (invokedNum === -1) negativeOneOccurrences++;
      if (settings.negativeOneStrategy === "to_null") {
        if (finalInvoker === -1) { finalInvoker = null; negativeOneConverted++; }
        if (finalInvoked === -1) { finalInvoked = null; negativeOneConverted++; }
      }
      if (settings.negativeOneStrategy === "drop") {
        if (finalInvoker === -1 || finalInvoked === -1) { negativeOneRowsDropped++; return; }
      }
      cleaned.push({ path_id: String(index + 1), pos: currentPos, invoker: finalInvoker, invoked: finalInvoked });
    });
  });

  return {
    data: cleaned,
    summary: { originalRows: rows.length, expandedPairs, finalRows: cleaned.length,
      emptyFullPathRows, invalidDropped, negativeOneOccurrences, negativeOneConverted, negativeOneRowsDropped },
  };
};

export const cleanEdgesRows = (rows, settings) => {
  const parsedRows = rows.map((row, index) => ({
    rowNumber: index + 1,
    invoker: parseInteger(getFieldValue(row, ["invoker"])),
    invoked: parseInteger(getFieldValue(row, ["invoked"])),
    avg_time: parseInteger(getFieldValue(row, ["avg_time"])),
  }));

  const validAvg = parsedRows.map((r) => r.avg_time).filter((v) => v !== null);
  const meanValue = calculateMean(validAvg);
  const medianValue = calculateMedian(validAvg);

  let invalidDropped = 0, nullFound = 0, nullReplaced = 0, nullKept = 0, nullDropped = 0;
  let highDetected = 0, highCapped = 0, highDropped = 0;
  const cleaned = [];

  parsedRows.forEach((row) => {
    if (row.invoker === null || row.invoked === null) {
      invalidDropped++;
      if (settings.invalidRowStrategy === "stop_error")
        throw new Error(`Edges: fila inválida en la posición ${row.rowNumber}.`);
      return;
    }
    let avgTime = row.avg_time;
    if (avgTime === null) {
      nullFound++;
      if (settings.nullStrategy === "zero") { avgTime = 0; nullReplaced++; }
      else if (settings.nullStrategy === "mean") { avgTime = meanValue; nullReplaced++; }
      else if (settings.nullStrategy === "median") { avgTime = medianValue; nullReplaced++; }
      else if (settings.nullStrategy === "keep_null") { avgTime = null; nullKept++; }
      else if (settings.nullStrategy === "drop_row") { nullDropped++; return; }
    }
    if (avgTime !== null && avgTime > settings.highTimeThreshold) {
      highDetected++;
      if (settings.highTimeStrategy === "cap") { avgTime = settings.highTimeThreshold; highCapped++; }
      else if (settings.highTimeStrategy === "drop_row") { highDropped++; return; }
    }
    cleaned.push({ invoker: row.invoker, invoked: row.invoked, avg_time: avgTime });
  });

  return {
    data: cleaned,
    summary: { originalRows: rows.length, finalRows: cleaned.length, invalidDropped,
      nullFound, nullReplaced, nullKept, nullDropped, highDetected, highCapped, highDropped, meanValue, medianValue },
  };
};
