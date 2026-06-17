import type { QueryResultRow } from "./types";

export function getCellValue(row: QueryResultRow, fieldName: string): unknown {
  if (Object.prototype.hasOwnProperty.call(row, fieldName)) {
    return stripSalesforceAttributes(row[fieldName]);
  }

  if (!fieldName.includes(".")) {
    return stripSalesforceAttributes(row[fieldName]);
  }

  const value = fieldName.split(".").reduce<unknown>((current, segment) => {
    if (!current || typeof current !== "object") {
      return undefined;
    }
    return (current as Record<string, unknown>)[segment];
  }, row);

  return stripSalesforceAttributes(value);
}

export function formatCellValue(row: QueryResultRow, fieldName: string): string {
  return stringifyCellValue(getCellValue(row, fieldName));
}

export function stringifyCellValue(value: unknown): string {
  if (value === null || value === undefined) {
    return "";
  }

  if (typeof value !== "object") {
    return String(value);
  }

  const cleaned = stripSalesforceAttributes(value);
  if (!cleaned || typeof cleaned !== "object") {
    return stringifyCellValue(cleaned);
  }

  const objectValue = cleaned as Record<string, unknown>;
  if (isPrimitiveDisplayValue(objectValue.Name)) {
    return String(objectValue.Name);
  }
  if (isPrimitiveDisplayValue(objectValue.Id)) {
    return String(objectValue.Id);
  }

  return JSON.stringify(objectValue);
}

export function stripSalesforceAttributes(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stripSalesforceAttributes);
  }

  if (!value || typeof value !== "object") {
    return value;
  }

  const cleaned: Record<string, unknown> = {};
  for (const [key, nestedValue] of Object.entries(value)) {
    if (key !== "attributes") {
      cleaned[key] = stripSalesforceAttributes(nestedValue);
    }
  }
  return cleaned;
}

function isPrimitiveDisplayValue(value: unknown): boolean {
  return ["string", "number", "boolean"].includes(typeof value);
}
