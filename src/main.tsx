import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { formatCellValue, getCellValue, stringifyCellValue, stripSalesforceAttributes as stripCellSalesforceAttributes } from "./cellValues";
import { sendMessage } from "./chromeClient";
import { downloadXlsx, toCsv, toLabeledTsv, toTsv, type WorkbookSheet } from "./exporters";
import {
  DEFAULT_LIMIT,
  type FieldMetadataRow,
  MAX_LIMIT,
  type ObjectMetadataDetailPatch,
  type ObjectMetadataRow,
  type QueryHistoryEntry,
  type QueryMode,
  type QueryResponse,
  type QueryResultRow,
  type RecordMutationResponse,
  type SalesforceField,
  type SalesforceObjectSummary,
  type SalesforceOrg
} from "./types";
import "./styles.css";

type LoadState = "idle" | "loading" | "ready" | "error";
type CopyMode = "csv" | "tsv";
type AppView = "soql" | "metadata";
type MetadataView = "objects" | "fields";
type SortState = { field: string; direction: "asc" | "desc" } | null;
type MetadataSortState = { field: string; direction: "asc" | "desc" } | null;
type RecordPanelState = {
  objectName: string;
  recordId: string;
  record: QueryResultRow | null;
  status: LoadState;
  filter: string;
  edits: Record<string, string>;
};
type Suggestion = {
  value: string;
  label: string;
  detail: string;
  kind: "keyword" | "object" | "field";
  fieldType?: string;
};
type SoqlClauses = {
  selectIndex: number;
  fromIndex: number;
  whereIndex?: number;
  groupByIndex?: number;
  orderByIndex?: number;
  limitIndex?: number;
};
type UpsertableSoqlClause = "WHERE" | "GROUP BY" | "ORDER BY" | "LIMIT";
type SoqlFallbackParts = {
  objectName: string;
  fieldNames: string[];
  whereClause: string;
  groupByClause: string;
  orderByClause: string;
  limit: number;
};
type MetadataColumn<T> = {
  key: string;
  label: string;
  value: (row: T, index: number) => string;
};

const SOQL_KEYWORDS = [
  "SELECT",
  "FROM",
  "WHERE",
  "AND",
  "OR",
  "ORDER BY",
  "GROUP BY",
  "LIMIT",
  "OFFSET",
  "LIKE",
  "IN",
  "NOT",
  "NULLS FIRST",
  "NULLS LAST"
];
const AUDIT_FIELDS = new Set(["Id", "CreatedById", "CreatedDate", "LastModifiedById", "LastModifiedDate", "SystemModstamp"]);
const RECORD_ID_SORT_FIELD = "__recordId";
const DEFAULT_PAGE_SIZE = 100;
const PAGE_SIZE_OPTIONS = [50, 100, 200, 500];
const DEFAULT_METADATA_PAGE_SIZE = 15;
const METADATA_PAGE_SIZE_OPTIONS = [15, 50, 100];
const QUERY_HISTORY_LIMIT = 50;
const OBJECT_METADATA_COLUMNS: MetadataColumn<ObjectMetadataRow>[] = [
  { key: "no", label: "No", value: (_row, index) => String(index + 1) },
  { key: "type", label: "Type", value: (row) => row.type },
  { key: "label", label: "Label", value: (row) => row.label },
  { key: "apiName", label: "API Name", value: (row) => row.apiName },
  { key: "description", label: "Description", value: (row) => row.description },
  { key: "enableReports", label: "Allow Reports", value: (row) => formatNullableBoolean(row.enableReports) },
  { key: "trackActivities", label: "Track Activities", value: (row) => formatNullableBoolean(row.trackActivities) },
  { key: "allowSharing", label: "Allow Sharing", value: (row) => formatNullableBoolean(row.allowSharing) },
  { key: "allowBulkApi", label: "Allow Bulk API Access", value: (row) => formatNullableBoolean(row.allowBulkApi) },
  { key: "allowStreamingApi", label: "Allow Streaming API Access", value: (row) => formatNullableBoolean(row.allowStreamingApi) },
  { key: "enableHistory", label: "Track Field History", value: (row) => formatNullableBoolean(row.enableHistory) },
  { key: "allowSearch", label: "Allow Search", value: (row) => formatNullableBoolean(row.allowSearch) },
  { key: "enableEnhancedLookup", label: "Enhanced Lookup", value: (row) => formatNullableBoolean(row.enableEnhancedLookup) },
  { key: "enableLookupAutoComplete", label: "Lookup Auto-Complete", value: (row) => formatNullableBoolean(row.enableLookupAutoComplete) }
];
const FIELD_METADATA_COLUMNS: MetadataColumn<FieldMetadataRow>[] = [
  { key: "no", label: "No", value: (_row, index) => String(index + 1) },
  { key: "label", label: "Field Label", value: (row) => row.label },
  { key: "apiName", label: "Field Name", value: (row) => row.apiName },
  { key: "dataType", label: "Data Type", value: (row) => row.dataType },
  { key: "length", label: "Length", value: (row) => row.length },
  { key: "required", label: "Required", value: (row) => formatNullableBoolean(row.required) },
  { key: "externalId", label: "External ID", value: (row) => formatNullableBoolean(row.externalId) },
  { key: "unique", label: "Unique", value: (row) => formatNullableBoolean(row.unique) },
  { key: "picklistValues", label: "Picklist Values", value: (row) => row.picklistValues },
  { key: "defaultValue", label: "Default Value", value: (row) => row.defaultValue },
  { key: "historyTracking", label: "Track History", value: (row) => formatNullableBoolean(row.historyTracking) },
  { key: "formula", label: "Formula", value: (row) => row.formula },
  { key: "formulaTreatBlanksAs", label: "Treat Blank Fields As", value: (row) => row.formulaTreatBlanksAs }
];

function getInitialAppView(): AppView {
  return new URLSearchParams(window.location.search).get("view") === "metadata" ? "metadata" : "soql";
}

function App() {
  const [activeAppView, setActiveAppView] = useState<AppView>(getInitialAppView);
  const [metadataView, setMetadataView] = useState<MetadataView>("objects");
  const [org, setOrg] = useState<SalesforceOrg | null>(null);
  const [objects, setObjects] = useState<SalesforceObjectSummary[]>([]);
  const [fields, setFields] = useState<SalesforceField[]>([]);
  const [objectMetadata, setObjectMetadata] = useState<ObjectMetadataRow[]>([]);
  const [fieldMetadata, setFieldMetadata] = useState<FieldMetadataRow[]>([]);
  const [selectedMetadataObject, setSelectedMetadataObject] = useState("");
  const [selectedMetadataObjectNames, setSelectedMetadataObjectNames] = useState<string[]>([]);
  const [objectMetadataStatus, setObjectMetadataStatus] = useState<LoadState>("idle");
  const [objectMetadataDetailsStatus, setObjectMetadataDetailsStatus] = useState<LoadState>("idle");
  const [fieldMetadataStatus, setFieldMetadataStatus] = useState<LoadState>("idle");
  const [objectMetadataSearchText, setObjectMetadataSearchText] = useState("");
  const [objectMetadataFilter, setObjectMetadataFilter] = useState("");
  const [fieldMetadataFilter, setFieldMetadataFilter] = useState("");
  const [objectMetadataSort, setObjectMetadataSort] = useState<MetadataSortState>(null);
  const [fieldMetadataSort, setFieldMetadataSort] = useState<MetadataSortState>(null);
  const [objectMetadataPage, setObjectMetadataPage] = useState(1);
  const [objectMetadataPageSize, setObjectMetadataPageSize] = useState(DEFAULT_METADATA_PAGE_SIZE);
  const [fieldMetadataPage, setFieldMetadataPage] = useState(1);
  const [fieldMetadataPageSize, setFieldMetadataPageSize] = useState(DEFAULT_METADATA_PAGE_SIZE);
  const [objectMetadataDetailKeys, setObjectMetadataDetailKeys] = useState<string[]>([]);
  const [suggestionFields, setSuggestionFields] = useState<SalesforceField[]>([]);
  const [selectedObject, setSelectedObject] = useState("");
  const [selectedFields, setSelectedFields] = useState<string[]>([]);
  const [objectFilter, setObjectFilter] = useState("");
  const [fieldFilter, setFieldFilter] = useState("");
  const [whereClause, setWhereClause] = useState("");
  const [groupByClause, setGroupByClause] = useState("");
  const [orderByClause, setOrderByClause] = useState("");
  const [limit, setLimit] = useState(DEFAULT_LIMIT);
  const [queryText, setQueryText] = useState("");
  const [queryCursorPosition, setQueryCursorPosition] = useState(0);
  const [queryMode, setQueryMode] = useState<QueryMode>("data");
  const [history, setHistory] = useState<QueryHistoryEntry[]>([]);
  const [result, setResult] = useState<QueryResponse | null>(null);
  const [status, setStatus] = useState<LoadState>("idle");
  const [queryStatus, setQueryStatus] = useState<LoadState>("idle");
  const [message, setMessage] = useState("");
  const [copyMessage, setCopyMessage] = useState("");
  const [metadataExportStatus, setMetadataExportStatus] = useState<LoadState>("idle");
  const [metadataExportMessage, setMetadataExportMessage] = useState("");
  const [mutationError, setMutationError] = useState("");
  const [deleteProgress, setDeleteProgress] = useState("");
  const [showResultLabels, setShowResultLabels] = useState(false);
  const [resultFilter, setResultFilter] = useState("");
  const [sortState, setSortState] = useState<SortState>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [selectedRowIds, setSelectedRowIds] = useState<string[]>([]);
  const [recordPanel, setRecordPanel] = useState<RecordPanelState | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const selectAllRowsRef = useRef<HTMLInputElement | null>(null);
  const recordPanelRef = useRef<HTMLElement | null>(null);
  const queryObjectName = useMemo(() => extractSimpleFromObject(queryText), [queryText]);
  const visibleHistory = useMemo(
    () => history
      .filter((entry) => entry.mode === queryMode)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, QUERY_HISTORY_LIMIT),
    [history, queryMode]
  );

  useEffect(() => {
    void connectOrg();
  }, []);

  useEffect(() => {
    if (org && activeAppView === "metadata" && objectMetadataStatus === "idle") {
      void loadObjectMetadata(org);
    }
  }, [activeAppView, objectMetadataStatus, org]);

  useEffect(() => {
    if (!org || !selectedMetadataObject || metadataView !== "fields") {
      setFieldMetadata([]);
      return;
    }
    void loadFieldMetadata(org, selectedMetadataObject);
  }, [metadataView, org, selectedMetadataObject]);

  useEffect(() => {
    if (!org || !selectedObject) {
      setFields([]);
      setSelectedFields([]);
      return;
    }
    void loadFields(org, selectedObject);
  }, [org, selectedObject]);

  useEffect(() => {
    if (!org) {
      setSuggestionFields([]);
      return;
    }

    const suggestionObjectName = queryObjectName ?? selectedObject;
    if (!suggestionObjectName) {
      setSuggestionFields([]);
      return;
    }

    if (suggestionObjectName === selectedObject) {
      setSuggestionFields(fields);
      return;
    }

    let active = true;
    void loadSuggestionFields(org, suggestionObjectName).then((nextFields) => {
      if (active) {
        setSuggestionFields(nextFields);
      }
    });
    return () => {
      active = false;
    };
  }, [fields, org, queryObjectName, selectedObject]);

  const filteredObjects = useMemo(() => {
    const filter = objectFilter.trim().toLowerCase();
    return filter
      ? objects.filter((object) =>
          [object.name, object.label, object.labelPlural].some((value) => value.toLowerCase().includes(filter))
        )
      : objects;
  }, [objectFilter, objects]);

  const filteredFields = useMemo(() => {
    const filter = fieldFilter.trim().toLowerCase();
    const nextFields = filter
      ? fields.filter((field) =>
          [field.name, field.label, field.type].some((value) => value.toLowerCase().includes(filter))
        )
      : fields;
    return orderFieldsForPicker(nextFields);
  }, [fieldFilter, fields]);
  const filteredObjectMetadata = useMemo(
    () => filterAndSortMetadataRows(objectMetadata, OBJECT_METADATA_COLUMNS, objectMetadataFilter, objectMetadataSort),
    [objectMetadata, objectMetadataFilter, objectMetadataSort]
  );
  const objectMetadataPageCount = Math.max(1, Math.ceil(filteredObjectMetadata.length / objectMetadataPageSize));
  const clampedObjectMetadataPage = Math.min(objectMetadataPage, objectMetadataPageCount);
  const objectMetadataPageStartIndex = (clampedObjectMetadataPage - 1) * objectMetadataPageSize;
  const visibleObjectMetadata = useMemo(
    () => filteredObjectMetadata.slice(objectMetadataPageStartIndex, objectMetadataPageStartIndex + objectMetadataPageSize),
    [filteredObjectMetadata, objectMetadataPageSize, objectMetadataPageStartIndex]
  );
  const visibleObjectMetadataKey = useMemo(
    () => visibleObjectMetadata.map((row) => row.apiName).join("\u001f"),
    [visibleObjectMetadata]
  );
  const selectedMetadataObjectNameSet = useMemo(() => new Set(selectedMetadataObjectNames), [selectedMetadataObjectNames]);
  const visibleObjectMetadataNames = useMemo(() => visibleObjectMetadata.map((row) => row.apiName).filter(Boolean), [visibleObjectMetadata]);
  const allVisibleObjectMetadataSelected = visibleObjectMetadataNames.length > 0 && visibleObjectMetadataNames.every((apiName) => selectedMetadataObjectNameSet.has(apiName));
  const someVisibleObjectMetadataSelected = visibleObjectMetadataNames.some((apiName) => selectedMetadataObjectNameSet.has(apiName));
  const filteredFieldMetadata = useMemo(
    () => filterAndSortMetadataRows(fieldMetadata, FIELD_METADATA_COLUMNS, fieldMetadataFilter, fieldMetadataSort),
    [fieldMetadata, fieldMetadataFilter, fieldMetadataSort]
  );
  const fieldMetadataPageCount = Math.max(1, Math.ceil(filteredFieldMetadata.length / fieldMetadataPageSize));
  const clampedFieldMetadataPage = Math.min(fieldMetadataPage, fieldMetadataPageCount);
  const fieldMetadataPageStartIndex = (clampedFieldMetadataPage - 1) * fieldMetadataPageSize;
  const visibleFieldMetadata = useMemo(
    () => filteredFieldMetadata.slice(fieldMetadataPageStartIndex, fieldMetadataPageStartIndex + fieldMetadataPageSize),
    [fieldMetadataPageSize, fieldMetadataPageStartIndex, filteredFieldMetadata]
  );

  useEffect(() => {
    if (!org || activeAppView !== "metadata" || metadataView !== "objects" || visibleObjectMetadata.length === 0) {
      return;
    }
    void loadObjectMetadataDetailsForRows(org, visibleObjectMetadata);
  }, [activeAppView, metadataView, objectMetadataDetailKeys, org, visibleObjectMetadataKey]);

  const querySelectedColumns = useMemo(() => extractTopLevelSelectFields(queryText), [queryText]);
  const resultRows = useMemo(() => (result?.records ?? []).map(stripSalesforceAttributes), [result]);
  const resultColumns = useMemo(() => {
    if (querySelectedColumns.length > 0 && querySelectedColumns.every((field) => resultRows.some((row) => getCellValue(row, field) !== undefined))) {
      return querySelectedColumns;
    }
    if (selectedFields.length > 0 && selectedFields.every((field) => resultRows.some((row) => getCellValue(row, field) !== undefined))) {
      return selectedFields;
    }
    const columns = new Set<string>();
    for (const row of resultRows) {
      for (const key of Object.keys(row)) {
        columns.add(key);
      }
    }
    return Array.from(columns);
  }, [querySelectedColumns, resultRows, selectedFields]);

  const recordActionsAvailable = queryMode === "data" && Boolean(queryObjectName) && !isAggregateQuery(queryText);
  const showRecordIdColumn = recordActionsAvailable && resultRows.some((row) => Boolean(getRecordId(row)));
  const visibleResultColumns = useMemo(
    () => showRecordIdColumn ? resultColumns.filter((field) => !isIdFieldName(field)) : resultColumns,
    [resultColumns, showRecordIdColumn]
  );
  const pageCount = Math.max(1, Math.ceil(resultRows.length / pageSize));
  const clampedCurrentPage = Math.min(currentPage, pageCount);
  const pageStartIndex = (clampedCurrentPage - 1) * pageSize;
  const pagedRows = useMemo(
    () => resultRows.slice(pageStartIndex, pageStartIndex + pageSize),
    [pageSize, pageStartIndex, resultRows]
  );
  const filterResultRows = (rows: QueryResultRow[]) => {
    const filter = resultFilter.trim().toLowerCase();
    return filter
      ? rows.filter((row) =>
          [...visibleResultColumns, ...(showRecordIdColumn ? ["Id"] : [])].some((field) =>
            formatCellValue(row, field).toLowerCase().includes(filter)
          )
        )
      : rows;
  };
  const filteredResultRows = useMemo(() => filterResultRows(resultRows), [resultFilter, resultRows, showRecordIdColumn, visibleResultColumns]);
  const visibleRows = useMemo(() => {
    const filtered = filterResultRows(pagedRows);
    const effectiveSortState = sortState ?? (showRecordIdColumn ? { field: RECORD_ID_SORT_FIELD, direction: "desc" as const } : null);

    if (!effectiveSortState) {
      return filtered;
    }

    return [...filtered].sort((a, b) => {
      const left = normalizeSortValue(effectiveSortState.field === RECORD_ID_SORT_FIELD ? getRecordId(a) : getCellValue(a, effectiveSortState.field));
      const right = normalizeSortValue(effectiveSortState.field === RECORD_ID_SORT_FIELD ? getRecordId(b) : getCellValue(b, effectiveSortState.field));
      const order = left.localeCompare(right, undefined, { numeric: true, sensitivity: "base" });
      return effectiveSortState.direction === "asc" ? order : -order;
    });
  }, [pagedRows, resultFilter, showRecordIdColumn, sortState, visibleResultColumns]);

  const suggestions = useMemo(() => buildSuggestions(queryText, queryCursorPosition, objects, suggestionFields), [objects, queryCursorPosition, queryText, suggestionFields]);
  const selectedRowSet = useMemo(() => new Set(selectedRowIds), [selectedRowIds]);
  const isMetadataExporting = metadataExportStatus === "loading";
  const objectLabelsByApiName = useMemo(() => {
    const labels = new Map<string, string>();
    for (const object of objects) {
      labels.set(object.name, object.label);
    }
    for (const row of objectMetadata) {
      labels.set(row.apiName, row.label);
    }
    return labels;
  }, [objectMetadata, objects]);
  const visibleSelectableRowIds = useMemo(() => {
    if (!recordActionsAvailable) {
      return [];
    }
    return Array.from(new Set(filteredResultRows.map((row) => getRecordId(row)).filter((recordId): recordId is string => Boolean(recordId))));
  }, [filteredResultRows, recordActionsAvailable]);
  const allVisibleRowsSelected = visibleSelectableRowIds.length > 0 && visibleSelectableRowIds.every((recordId) => selectedRowSet.has(recordId));
  const someVisibleRowsSelected = visibleSelectableRowIds.some((recordId) => selectedRowSet.has(recordId));
  const fieldsByName = useMemo(() => new Map(fields.map((field) => [field.name, field])), [fields]);
  const resultFieldLabelsByApiName = useMemo(() => {
    const labels = new Map<string, string>();
    for (const field of [...fields, ...suggestionFields]) {
      labels.set(field.name, field.label);
    }
    for (const row of fieldMetadata) {
      labels.set(row.apiName, row.label);
    }
    return labels;
  }, [fieldMetadata, fields, suggestionFields]);
  const resultColumnLabels = useMemo(
    () => resultColumns.map((field) => resultFieldLabelsByApiName.get(field) || field),
    [resultColumns, resultFieldLabelsByApiName]
  );
  const queryObjectDisplayName = queryObjectName ? formatObjectDisplay(queryObjectName, objectLabelsByApiName) : "";
  const selectedMetadataObjectDisplayName = selectedMetadataObject ? formatObjectDisplay(selectedMetadataObject, objectLabelsByApiName) : "";
  const recordFields = useMemo(() => {
    if (!recordPanel?.record) {
      return [];
    }
    const filter = recordPanel.filter.trim().toLowerCase();
    return fields.filter((field) => {
      const value = formatCell(recordPanel.record?.[field.name]);
      return !filter || [field.name, field.label, field.type, value].some((item) => item.toLowerCase().includes(filter));
    });
  }, [fields, recordPanel]);

  useEffect(() => {
    if (selectAllRowsRef.current) {
      selectAllRowsRef.current.indeterminate = someVisibleRowsSelected && !allVisibleRowsSelected;
    }
  }, [allVisibleRowsSelected, someVisibleRowsSelected]);

  useEffect(() => {
    if (currentPage > pageCount) {
      setCurrentPage(pageCount);
    }
  }, [currentPage, pageCount]);

  useEffect(() => {
    if (objectMetadataPage > objectMetadataPageCount) {
      setObjectMetadataPage(objectMetadataPageCount);
    }
  }, [objectMetadataPage, objectMetadataPageCount]);

  useEffect(() => {
    if (fieldMetadataPage > fieldMetadataPageCount) {
      setFieldMetadataPage(fieldMetadataPageCount);
    }
  }, [fieldMetadataPage, fieldMetadataPageCount]);

  async function connectOrg() {
    setStatus("loading");
    setMessage("");
    setCopyMessage("");
    setMutationError("");
    setDeleteProgress("");

    try {
      const nextOrg = await sendMessage<SalesforceOrg>({ type: "GET_ORG" });
      const nextObjects = await sendMessage<SalesforceObjectSummary[]>({ type: "LIST_OBJECTS", org: nextOrg });
      setOrg(nextOrg);
      setObjects(nextObjects);
      setStatus("ready");
      setMessage(`Loaded ${nextObjects.length.toLocaleString()} queryable objects.`);
      await sendMessage({ type: "CLEAR_QUERY_HISTORY_STORAGE" });
    } catch (error) {
      setStatus("error");
      setMessage(error instanceof Error ? error.message : "Failed to connect to Salesforce.");
    }
  }

  async function loadFields(currentOrg: SalesforceOrg, objectName: string) {
    setFields([]);
    setSelectedFields([]);
    setResult(null);
    setRecordPanel(null);
    setSelectedRowIds([]);
    setQueryStatus("loading");
    setCopyMessage("");
    setMutationError("");

    try {
      const nextFields = await sendMessage<SalesforceField[]>({
        type: "DESCRIBE_OBJECT",
        org: currentOrg,
        objectName
      });
      setFields(nextFields);
      setSelectedFields(getRequiredSelectedFields(nextFields));
      setQueryText(buildBaseSoql(objectName, getRequiredSelectedFields(nextFields), whereClause, groupByClause, orderByClause, limit));
      setQueryStatus("idle");
    } catch (error) {
      setQueryStatus("error");
      setMessage(error instanceof Error ? error.message : "Failed to describe fields.");
    }
  }

  async function loadSuggestionFields(currentOrg: SalesforceOrg, objectName: string): Promise<SalesforceField[]> {
    try {
      return await sendMessage<SalesforceField[]>({
        type: "DESCRIBE_OBJECT",
        org: currentOrg,
        objectName
      });
    } catch {
      return [];
    }
  }

  async function loadObjectMetadata(currentOrg: SalesforceOrg, forceRefresh = false) {
    setObjectMetadataStatus("loading");
    setObjectMetadataDetailsStatus("idle");
    setObjectMetadataPage(1);
    setMessage("");
    setCopyMessage("");
    if (forceRefresh) {
      setObjectMetadataDetailKeys([]);
    }

    try {
      const rows = await sendMessage<ObjectMetadataRow[]>({
        type: "LIST_OBJECT_METADATA",
        org: currentOrg,
        forceRefresh
      });
      setObjectMetadata(rows);
      setObjectMetadataStatus("ready");
      setMessage(`Loaded ${rows.length.toLocaleString()} object metadata rows.`);
    } catch (error) {
      setObjectMetadataStatus("error");
      setMessage(error instanceof Error ? error.message : "Failed to load object metadata.");
    }
  }

  async function loadObjectMetadataDetailsForRows(currentOrg: SalesforceOrg, rows: ObjectMetadataRow[]) {
    const loadedKeys = new Set(objectMetadataDetailKeys);
    const objectNames = rows
      .map((row) => row.apiName)
      .filter((apiName) => apiName && !loadedKeys.has(apiName));
    if (objectNames.length === 0) {
      setObjectMetadataDetailsStatus("idle");
      return;
    }

    try {
      setObjectMetadataDetailsStatus("loading");
      const detailRows = await sendMessage<ObjectMetadataDetailPatch[]>({
        type: "LIST_OBJECT_METADATA_DETAILS",
        org: currentOrg,
        objectNames
      });
      setObjectMetadata((current) => mergeObjectMetadataDetails(current, detailRows));
      setObjectMetadataDetailKeys((current) => Array.from(new Set([...current, ...objectNames])));
      setObjectMetadataDetailsStatus("ready");
      setMessage(`Loaded Metadata API details for ${objectNames.length.toLocaleString()} visible object rows.`);
    } catch (detailError) {
      setObjectMetadataDetailsStatus("error");
      setMessage(detailError instanceof Error ? `Metadata API details failed: ${detailError.message}` : "Metadata API details failed.");
    }
  }

  async function loadFieldMetadata(currentOrg: SalesforceOrg, objectName: string, forceRefresh = false) {
    setFieldMetadataStatus("loading");
    setFieldMetadata([]);
    setFieldMetadataFilter("");
    setFieldMetadataSort(null);
    setFieldMetadataPage(1);
    setCopyMessage("");

    try {
      const rows = await sendMessage<FieldMetadataRow[]>({
        type: "LIST_FIELD_METADATA",
        org: currentOrg,
        objectName,
        forceRefresh
      });
      setFieldMetadata(rows);
      setFieldMetadataStatus("ready");
    } catch (error) {
      setFieldMetadataStatus("error");
      setMessage(error instanceof Error ? error.message : "Failed to load field metadata.");
    }
  }

  async function runQuery() {
    const soql = queryText.trim();
    if (!org || !soql) {
      return;
    }

    setQueryStatus("loading");
    setMessage("");
    setCopyMessage("");
    setMutationError("");
    setDeleteProgress("");
    setResult(null);
    setRecordPanel(null);
    setSelectedRowIds([]);
    setCurrentPage(1);

    try {
      const nextResult = await sendMessage<QueryResponse>({ type: "RUN_SOQL", org, soql, mode: queryMode });
      setResult(nextResult);
      setQueryStatus("ready");
      setMessage(`Fetched ${nextResult.records.length.toLocaleString()} records.`);
      saveHistoryEntry(queryMode, soql, queryObjectName);
    } catch (error) {
      setQueryStatus("error");
      setMessage(error instanceof Error ? error.message : "Failed to run SOQL.");
    }
  }

  function saveHistoryEntry(mode: QueryMode, soql: string, objectName?: string) {
    const trimmed = soql.trim();
    if (!trimmed) {
      return;
    }

    const normalized = normalizeHistorySoql(trimmed);
    const now = Date.now();
    const nextEntry: QueryHistoryEntry = {
      id: `${mode}:${now}:${Math.random().toString(36).slice(2)}`,
      mode,
      soql: trimmed,
      objectName,
      updatedAt: now
    };

    setHistory((current) => [
      nextEntry,
      ...current.filter((entry) => !(entry.mode === mode && normalizeHistorySoql(entry.soql) === normalized))
    ]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, QUERY_HISTORY_LIMIT));
  }

  async function copyResult(mode: CopyMode) {
    if (resultColumns.length === 0 || resultRows.length === 0) {
      return;
    }
    const text = mode === "csv"
      ? toCsv(resultColumns, resultRows)
      : showResultLabels
        ? toLabeledTsv(resultColumnLabels, resultColumns, resultRows)
        : toTsv(resultColumns, resultRows);
    await navigator.clipboard.writeText(text);
    setCopyMessage(mode === "csv" ? "Copied CSV to clipboard." : "Copied Excel-ready text to clipboard.");
  }

  async function copyMetadataTsv<T>(columns: MetadataColumn<T>[], rows: T[], filenameBase: string) {
    const exportRows = rowsToExportRecords(columns, rows);
    await navigator.clipboard.writeText(toTsv(columns.map((column) => column.label), exportRows));
    setCopyMessage(`Copied ${filenameBase} Excel-ready text to clipboard.`);
  }

  async function copyMetadataCsv<T>(columns: MetadataColumn<T>[], rows: T[], filenameBase: string) {
    const exportRows = rowsToExportRecords(columns, rows);
    await navigator.clipboard.writeText(toCsv(columns.map((column) => column.label), exportRows));
    setCopyMessage(`Copied ${filenameBase} CSV to clipboard.`);
  }

  function downloadMetadata<T>(mode: CopyMode, columns: MetadataColumn<T>[], rows: T[], filenameBase: string) {
    const headers = columns.map((column) => column.label);
    const exportRows = rowsToExportRecords(columns, rows);
    const text = mode === "csv" ? toCsv(headers, exportRows) : toTsv(headers, exportRows);
    downloadTextFile(text, `${filenameBase}.${mode === "csv" ? "csv" : "tsv"}`, mode === "csv" ? "text/csv" : "text/tab-separated-values");
    setCopyMessage(`Downloaded ${filenameBase}.${mode === "csv" ? "csv" : "tsv"}.`);
  }

  async function copyObjectValue(value: string, label: string) {
    await navigator.clipboard.writeText(value);
    setCopyMessage(`Copied ${label}.`);
  }

  async function openObjectListView(objectName: string) {
    if (!org) {
      return;
    }
    await sendMessage({ type: "OPEN_OBJECT_LIST_VIEW", org, objectName });
  }

  async function openObjectNew() {
    if (!org || !queryObjectName) {
      return;
    }
    await sendMessage({ type: "OPEN_OBJECT_NEW", org, objectName: queryObjectName });
  }

  async function exportObjectMetadataWorkbook(objectNames: string[]) {
    if (!org || objectNames.length === 0) {
      setMetadataExportStatus("error");
      setMetadataExportMessage("Select object metadata rows before exporting.");
      return;
    }

    const uniqueObjectNames = Array.from(new Set(objectNames.filter(Boolean)));
    setMetadataExportStatus("loading");
    setMetadataExportMessage(`Preparing metadata export 0 / ${uniqueObjectNames.length}...`);
    setCopyMessage("");
    try {
      const objectDetails = await fetchObjectMetadataDetailsForExport(org, uniqueObjectNames);
      const baseObjectRows = uniqueObjectNames.map((objectName) =>
        objectMetadata.find((row) => row.apiName === objectName) ?? makeFallbackObjectMetadataRow(objectName, objectLabelsByApiName.get(objectName))
      );
      const objectRows = mergeObjectMetadataDetails(baseObjectRows, objectDetails);
      const sheets: WorkbookSheet[] = [
        { name: "Object List", ...metadataSheetFromRows(OBJECT_METADATA_COLUMNS, objectRows) }
      ];

      for (let index = 0; index < uniqueObjectNames.length; index += 1) {
        const objectName = uniqueObjectNames[index];
        setMetadataExportMessage(`Preparing metadata export ${index + 1} / ${uniqueObjectNames.length}: ${objectName}`);
        const fieldRows = await sendMessage<FieldMetadataRow[]>({
          type: "LIST_FIELD_METADATA",
          org,
          objectName
        });
        if (uniqueObjectNames.length === 1 && objectName === selectedMetadataObject) {
          setFieldMetadata(fieldRows);
          setFieldMetadataStatus("ready");
        }
        sheets.push({ name: makeFieldMetadataSheetName(objectName, sheets.map((sheet) => sheet.name)), ...metadataSheetFromRows(FIELD_METADATA_COLUMNS, fieldRows) });
      }

      const filename = uniqueObjectNames.length === 1
        ? `${sanitizeDownloadName(uniqueObjectNames[0])}-metadata.xlsx`
        : "object-metadata-export.xlsx";
      downloadXlsx(filename, sheets);
      setMetadataExportStatus("ready");
      setMetadataExportMessage(`Downloaded metadata export for ${uniqueObjectNames.length} object(s).`);
    } catch (error) {
      setMetadataExportStatus("error");
      setMetadataExportMessage(error instanceof Error ? error.message : "Failed to export object metadata.");
    }
  }

  async function fetchObjectMetadataDetailsForExport(currentOrg: SalesforceOrg, objectNames: string[]): Promise<ObjectMetadataDetailPatch[]> {
    const details: ObjectMetadataDetailPatch[] = [];
    for (const chunk of chunkItems(objectNames, 100)) {
      details.push(...await sendMessage<ObjectMetadataDetailPatch[]>({
        type: "LIST_OBJECT_METADATA_DETAILS",
        org: currentOrg,
        objectNames: chunk
      }));
    }
    return details;
  }

  async function openRecordDetail(row: QueryResultRow) {
    const recordId = getRecordId(row);
    if (!org || !queryObjectName || !recordId) {
      return;
    }
    setRecordPanel({ objectName: queryObjectName, recordId, record: null, status: "loading", filter: "", edits: {} });
    requestAnimationFrame(() => recordPanelRef.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
    try {
      const record = await sendMessage<QueryResultRow>({
        type: "GET_RECORD",
        org,
        objectName: queryObjectName,
        recordId
      });
      setRecordPanel({ objectName: queryObjectName, recordId, record: stripSalesforceAttributes(record), status: "ready", filter: "", edits: {} });
      requestAnimationFrame(() => recordPanelRef.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
    } catch (error) {
      setRecordPanel((current) => current ? { ...current, status: "error" } : current);
      setMessage(error instanceof Error ? error.message : "Failed to load record.");
    }
  }

  async function openSalesforceRecord(row: QueryResultRow) {
    const recordId = getRecordId(row);
    if (!org || !queryObjectName || !recordId) {
      return;
    }
    await sendMessage({ type: "OPEN_RECORD", org, objectName: queryObjectName, recordId });
  }

  async function saveRecordEdits() {
    if (!org || !recordPanel || !recordPanel.record) {
      return;
    }
    const values = buildMutationValues(recordPanel.edits, fieldsByName, recordPanel.record);
    if (Object.keys(values).length === 0) {
      setMessage("No editable changes to save.");
      return;
    }
    if (!window.confirm(`Save ${Object.keys(values).length} changed field(s)?`)) {
      return;
    }
    try {
      setMutationError("");
      await sendMessage<RecordMutationResponse>({
        type: "UPDATE_RECORD",
        org,
        objectName: recordPanel.objectName,
        recordId: recordPanel.recordId,
        values
      });
      setMessage("Record updated.");
      await openRecordDetail({ Id: recordPanel.recordId });
      await rerunAfterMutation();
    } catch (error) {
      setMutationError(getErrorMessage(error, "Failed to update record."));
    }
  }

  async function deleteOne(row: QueryResultRow) {
    const recordId = getRecordId(row);
    if (!org || !queryObjectName || !recordId) {
      return;
    }
    if (!window.confirm(`Delete ${queryObjectName} record ${recordId}?`)) {
      return;
    }
    try {
      setMutationError("");
      await sendMessage<RecordMutationResponse>({ type: "DELETE_RECORD", org, objectName: queryObjectName, recordId });
      setMessage("Record deleted.");
      setRecordPanel(null);
      await rerunAfterMutation();
    } catch (error) {
      setMutationError(getErrorMessage(error, "Failed to delete record."));
    }
  }

  async function deleteSelected() {
    if (!org || !queryObjectName || selectedRowIds.length === 0) {
      return;
    }
    if (!window.confirm(`Delete ${selectedRowIds.length} selected record(s)?`)) {
      return;
    }
    const idsToDelete = [...selectedRowIds];
    let completedDeletes = 0;
    try {
      setMutationError("");
      setDeleteProgress(`Deleting 0 / ${idsToDelete.length}...`);
      for (let index = 0; index < idsToDelete.length; index += 1) {
        const recordId = idsToDelete[index];
        setDeleteProgress(`Deleting ${index + 1} / ${idsToDelete.length}...`);
        await sendMessage<RecordMutationResponse>({ type: "DELETE_RECORD", org, objectName: queryObjectName, recordId });
        completedDeletes = index + 1;
      }
      setSelectedRowIds([]);
      setRecordPanel(null);
      setDeleteProgress(`Deleted ${idsToDelete.length} record(s).`);
      setMessage(`Deleted ${idsToDelete.length} record(s).`);
      await rerunAfterMutation();
    } catch (error) {
      setMutationError(`Deleting ${completedDeletes + 1} / ${idsToDelete.length} failed. ${getErrorMessage(error, "Failed to delete selected records.")}`);
    }
  }

  async function cloneRecord() {
    if (!org || !recordPanel?.record) {
      return;
    }
    const values = buildCloneValues(recordPanel.record, fields);
    if (!window.confirm(`Clone this ${recordPanel.objectName} record?`)) {
      return;
    }
    const response = await sendMessage<RecordMutationResponse>({
      type: "CREATE_RECORD",
      org,
      objectName: recordPanel.objectName,
      values
    });
    setMessage(response.id ? `Cloned record ${response.id}.` : "Record cloned.");
    if (response.id) {
      await openRecordDetail({ Id: response.id });
    }
    await rerunAfterMutation();
  }

  async function cloneRow(row: QueryResultRow) {
    if (!org || !queryObjectName) {
      return;
    }
    const recordId = getRecordId(row);
    if (!window.confirm(`Clone ${queryObjectName}${recordId ? ` record ${recordId}` : " record"}?`)) {
      return;
    }
    try {
      setMutationError("");
      const sourceRecord = await sendMessage<QueryResultRow>({
        type: "GET_RECORD",
        org,
        objectName: queryObjectName,
        recordId: recordId ?? ""
      });
      const values = buildCloneValues(stripSalesforceAttributes(sourceRecord), fields.length > 0 ? fields : suggestionFields);
      const response = await sendMessage<RecordMutationResponse>({
        type: "CREATE_RECORD",
        org,
        objectName: queryObjectName,
        values
      });
      setMessage(response.id ? `Cloned record ${response.id}.` : "Record cloned.");
      await rerunAfterMutation();
    } catch (error) {
      setMutationError(getErrorMessage(error, "Failed to clone record."));
    }
  }

  async function rerunAfterMutation() {
    const soql = queryText.trim();
    if (!org || !soql) {
      return;
    }
    try {
      const nextResult = await sendMessage<QueryResponse>({ type: "RUN_SOQL", org, soql, mode: queryMode });
      setResult(nextResult);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Failed to refresh results.");
    }
  }

  function toggleField(fieldName: string) {
    if (isIdFieldName(fieldName)) {
      return;
    }
    setSelectedFields((current) => {
      const shouldSelect = !current.includes(fieldName);
      const nextFields = shouldSelect ? [...current, fieldName] : current.filter((name) => name !== fieldName);
      updateSelectedFieldInQuery(fieldName, shouldSelect, nextFields);
      return nextFields;
    });
  }

  function selectVisibleFields() {
    setSelectedFields((current) => {
      const nextFields = withRequiredSelectedFields([...current, ...filteredFields.map((field) => field.name)], fields);
      updateSelectedFieldsInQuery(filteredFields.map((field) => field.name), true, nextFields);
      return nextFields;
    });
  }

  function clearSelectedFields() {
    const nextFields = getRequiredSelectedFields(fields);
    const fieldsToRemove = selectedFields.filter((field) => !nextFields.includes(field));
    setSelectedFields(nextFields);
    updateSelectedFieldsInQuery(fieldsToRemove, false, nextFields);
  }

  function changeWhereClause(nextWhereClause: string) {
    setWhereClause(nextWhereClause);
    setQueryText((current) =>
      upsertSoqlClause(current, "WHERE", nextWhereClause, { objectName: selectedObject, fieldNames: selectedFields, whereClause: nextWhereClause, groupByClause, orderByClause, limit })
    );
  }

  function changeGroupByClause(nextGroupByClause: string) {
    setGroupByClause(nextGroupByClause);
    updateQueryOutsideWhere((query) =>
      upsertSoqlClause(query, "GROUP BY", nextGroupByClause, { objectName: selectedObject, fieldNames: selectedFields, whereClause, groupByClause: nextGroupByClause, orderByClause, limit })
    );
  }

  function changeOrderByClause(nextOrderByClause: string) {
    setOrderByClause(nextOrderByClause);
    updateQueryOutsideWhere((query) =>
      upsertSoqlClause(query, "ORDER BY", nextOrderByClause, { objectName: selectedObject, fieldNames: selectedFields, whereClause, groupByClause, orderByClause: nextOrderByClause, limit })
    );
  }

  function changeLimit(nextLimit: number) {
    const clampedLimit = clampLimit(nextLimit);
    setLimit(clampedLimit);
    updateQueryOutsideWhere((query) =>
      upsertSoqlClause(query, "LIMIT", String(clampedLimit), { objectName: selectedObject, fieldNames: selectedFields, whereClause, groupByClause, orderByClause, limit: clampedLimit })
    );
  }

  function updateSelectedFieldInQuery(fieldName: string, shouldSelect: boolean, nextSelectedFields: string[]) {
    updateQueryOutsideWhere((query) => updateSelectField(query, fieldName, shouldSelect, selectedObject, nextSelectedFields, whereClause, groupByClause, orderByClause, limit));
  }

  function updateSelectedFieldsInQuery(fieldNames: string[], shouldSelect: boolean, nextSelectedFields: string[]) {
    updateQueryOutsideWhere((query) =>
      fieldNames.reduce(
        (nextQuery, fieldName) => updateSelectField(nextQuery, fieldName, shouldSelect, selectedObject, nextSelectedFields, whereClause, groupByClause, orderByClause, limit),
        query
      )
    );
  }

  function updateQueryOutsideWhere(transform: (query: string) => string) {
    setQueryText((current) => transform(current));
  }

  function toggleSort(field: string) {
    setCurrentPage(1);
    setSortState((current) => {
      if (!current || current.field !== field) {
        return { field, direction: "asc" };
      }
      if (current.direction === "asc") {
        return { field, direction: "desc" };
      }
      return null;
    });
  }

  function toggleObjectMetadataSort(field: string) {
    setObjectMetadataPage(1);
    setObjectMetadataSort((current) => nextMetadataSort(current, field));
  }

  function toggleFieldMetadataSort(field: string) {
    setFieldMetadataPage(1);
    setFieldMetadataSort((current) => nextMetadataSort(current, field));
  }

  function applyObjectMetadataSearch() {
    setObjectMetadataPage(1);
    setObjectMetadataFilter(objectMetadataSearchText);
  }

  function openFieldMetadata(objectName: string) {
    setSelectedMetadataObject(objectName);
    setFieldMetadataPage(1);
    setMetadataView("fields");
  }

  function backToObjectMetadata() {
    setMetadataView("objects");
  }

  function toggleMetadataObjectSelection(objectName: string) {
    setSelectedMetadataObjectNames((current) =>
      current.includes(objectName) ? current.filter((name) => name !== objectName) : [...current, objectName]
    );
  }

  function toggleVisibleMetadataObjects() {
    if (visibleObjectMetadataNames.length === 0) {
      return;
    }
    setSelectedMetadataObjectNames((current) => {
      const nextNames = new Set(current);
      const shouldSelectAll = !visibleObjectMetadataNames.every((name) => nextNames.has(name));
      for (const name of visibleObjectMetadataNames) {
        if (shouldSelectAll) {
          nextNames.add(name);
        } else {
          nextNames.delete(name);
        }
      }
      return Array.from(nextNames);
    });
  }

  function changeResultFilter(nextFilter: string) {
    setResultFilter(nextFilter);
    setCurrentPage(1);
  }

  function changePageSize(nextPageSize: number) {
    setPageSize(nextPageSize);
    setCurrentPage(1);
  }

  function changeFieldMetadataFilter(nextFilter: string) {
    setFieldMetadataFilter(nextFilter);
    setFieldMetadataPage(1);
  }

  function changeObjectMetadataPageSize(nextPageSize: number) {
    setObjectMetadataPageSize(nextPageSize);
    setObjectMetadataPage(1);
  }

  function changeFieldMetadataPageSize(nextPageSize: number) {
    setFieldMetadataPageSize(nextPageSize);
    setFieldMetadataPage(1);
  }

  function toggleRow(row: QueryResultRow) {
    const recordId = getRecordId(row);
    if (!recordId) {
      return;
    }
    setSelectedRowIds((current) => current.includes(recordId) ? current.filter((id) => id !== recordId) : [...current, recordId]);
  }

  function toggleVisibleRows() {
    if (visibleSelectableRowIds.length === 0) {
      return;
    }

    setSelectedRowIds((current) => {
      const nextIds = new Set(current);
      const shouldSelectAll = !visibleSelectableRowIds.every((recordId) => nextIds.has(recordId));
      for (const recordId of visibleSelectableRowIds) {
        if (shouldSelectAll) {
          nextIds.add(recordId);
        } else {
          nextIds.delete(recordId);
        }
      }
      return Array.from(nextIds);
    });
  }

  function applySuggestion(value: string) {
    const textarea = textareaRef.current;
    const position = textarea?.selectionStart ?? queryText.length;
    const nextText = replaceCurrentToken(queryText, value, position);
    const nextPosition = getCursorAfterTokenReplacement(queryText, value, position);
    setQueryText(nextText);
    setQueryCursorPosition(nextPosition);
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(nextPosition, nextPosition);
    });
  }

  function updateQueryCursorPosition() {
    setQueryCursorPosition(textareaRef.current?.selectionStart ?? queryText.length);
  }

  return (
    <main className="shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">SF</span>
          <div>
            <h1>Salesforce Helper Tools</h1>
            <p>Build, run, inspect, edit, delete, and clone Salesforce records from the active logged-in org.</p>
          </div>
        </div>
        <div className="header-actions" aria-label="Toolbar">
          <button className="secondary" type="button" onClick={connectOrg} disabled={status === "loading"}>
            Reconnect
          </button>
        </div>
      </header>

      <section className="status-band" aria-live="polite">
        <div>
          <span className={`status-dot ${status}`} />
          <strong>{org ? org.hostname : "Salesforce org not connected"}</strong>
        </div>
        <span>{message || "Open a logged-in Salesforce tab, then use this helper."}</span>
      </section>

      <nav className="app-tabs" role="tablist" aria-label="Application views">
        <button className={activeAppView === "soql" ? "selected" : "secondary"} type="button" role="tab" aria-selected={activeAppView === "soql"} onClick={() => setActiveAppView("soql")}>
          SOQL
        </button>
        <button className={activeAppView === "metadata" ? "selected" : "secondary"} type="button" role="tab" aria-selected={activeAppView === "metadata"} onClick={() => setActiveAppView("metadata")}>
          Metadata
        </button>
      </nav>

      {activeAppView === "soql" ? (
      <section className="workspace">
        <aside className="panel object-panel">
          <div className="panel-heading">
            <h2>Objects</h2>
            <span>{filteredObjects.length.toLocaleString()}</span>
          </div>
          <input
            value={objectFilter}
            onChange={(event) => setObjectFilter(event.target.value)}
            placeholder="Filter by name or label"
            type="search"
          />
          <div className="object-list">
            {filteredObjects.map((object) => (
              <div className={object.name === selectedObject ? "object-row selected" : "object-row"} key={object.name}>
                <button className="object-main" type="button" onClick={() => setSelectedObject(object.name)}>
                  <span>{object.label}</span>
                  <small>{object.name}</small>
                </button>
                <div className="object-actions" aria-label={`${object.name} actions`}>
                  <button type="button" className="icon-button" onClick={() => void openObjectListView(object.name)} title="Open recent list view" aria-label={`Open ${object.name} recent list view`}>
                    <ListViewIcon />
                  </button>
                  <button type="button" className="icon-button" onClick={() => void copyObjectValue(object.name, "API name")} title="Copy API name" aria-label={`Copy ${object.name} API name`}>
                    <CopyApiIcon />
                  </button>
                  <button type="button" className="icon-button" onClick={() => void copyObjectValue(object.label, "object label")} title="Copy object label" aria-label={`Copy ${object.name} object label`}>
                    <CopyLabelIcon />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </aside>

        <section className="panel query-panel">
          <div className="panel-heading">
            <h2>SOQL</h2>
            <span>{selectedFields.length} fields selected</span>
          </div>

          <div className="mode-switch" role="group" aria-label="Query API mode">
            <button className={queryMode === "data" ? "selected" : "secondary"} type="button" onClick={() => setQueryMode("data")}>
              Data API
            </button>
            <button className={queryMode === "tooling" ? "selected" : "secondary"} type="button" onClick={() => setQueryMode("tooling")}>
              Tooling API
            </button>
          </div>

          <div className="field-history-layout">
            <section className="field-column" aria-label="Field picker">
              <div className="field-tools">
                <input
                  value={fieldFilter}
                  onChange={(event) => setFieldFilter(event.target.value)}
                  placeholder="Filter fields by name, label, or type"
                  type="search"
                  disabled={!selectedObject}
                />
                <button type="button" className="secondary" onClick={selectVisibleFields} disabled={filteredFields.length === 0}>
                  Select visible
                </button>
                <button type="button" className="secondary" onClick={clearSelectedFields} disabled={selectedFields.length === 0}>
                  Clear
                </button>
              </div>

              <div className="field-list" aria-label="Field list">
                {filteredFields.map((field) => (
                  <label className="field-row" key={field.name}>
                    <input
                      checked={selectedFields.includes(field.name)}
                      disabled={isIdFieldName(field.name)}
                      onChange={() => toggleField(field.name)}
                      type="checkbox"
                    />
                    <span className="field-summary">
                      <strong>
                        {field.label}<span className="api-name">（{field.name}）</span>
                      </strong>
                      <FieldBadge field={field} />
                    </span>
                  </label>
                ))}
                {selectedObject && queryStatus === "loading" && fields.length === 0 ? <p className="empty">Loading fields...</p> : null}
                {!selectedObject ? <p className="empty">Select an object from the left list.</p> : null}
              </div>
            </section>

            <section className="history-strip" aria-label="Query history">
              <div className="panel-heading">
                <h2>History</h2>
                <span>{visibleHistory.length}</span>
              </div>
              <div className="history-list">
                {visibleHistory.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className="history-item"
                    onClick={() => {
                      setQueryText(entry.soql);
                      setQueryCursorPosition(entry.soql.length);
                    }}
                  >
                    <strong>{entry.objectName || entry.mode}</strong>
                    <span className="history-soql">{entry.soql}</span>
                  </button>
                ))}
                {visibleHistory.length === 0 ? <p className="empty">Run a query to keep history in this window.</p> : null}
              </div>
            </section>
          </div>

          <div className="query-controls">
            <label>
              WHERE
              <input value={whereClause} onChange={(event) => changeWhereClause(event.target.value)} placeholder="Name LIKE '%test%'" type="text" />
            </label>
            <label>
              GROUP BY
              <input value={groupByClause} onChange={(event) => changeGroupByClause(event.target.value)} placeholder="OwnerId" type="text" />
            </label>
            <label>
              ORDER BY
              <input value={orderByClause} onChange={(event) => changeOrderByClause(event.target.value)} placeholder="CreatedDate DESC" type="text" />
            </label>
            <label>
              LIMIT
              <input value={limit} min={1} max={MAX_LIMIT} onChange={(event) => changeLimit(Number(event.target.value))} type="number" />
            </label>
          </div>

          <div className="query-editor">
            <textarea
              ref={textareaRef}
              className="soql-preview"
              value={queryText}
              onChange={(event) => {
                setQueryText(event.target.value);
                setQueryCursorPosition(event.target.selectionStart);
              }}
              onClick={updateQueryCursorPosition}
              onKeyUp={updateQueryCursorPosition}
              onSelect={updateQueryCursorPosition}
              placeholder="SELECT ... FROM ..."
              rows={4}
            />
            {suggestions.length > 0 ? (
              <div className="suggestion-list">
                {suggestions.map((suggestion) => (
                  <button key={`${suggestion.kind}:${suggestion.value}`} type="button" className="suggestion" onClick={() => applySuggestion(suggestion.value)}>
                    <span className={`suggestion-kind ${suggestion.kind}`}>{suggestion.fieldType ? fieldIcon(suggestion.fieldType) : suggestion.kind[0].toUpperCase()}</span>
                    <span>
                      <strong>{suggestion.label}</strong>
                      <small>{suggestion.detail}</small>
                    </span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <div className="actions">
            <button type="button" onClick={runQuery} disabled={!queryText.trim() || queryStatus === "loading"}>
              Run SOQL
            </button>
            <button type="button" className="secondary" onClick={() => copyResult("csv")} disabled={resultRows.length === 0 || resultColumns.length === 0}>
              Copy CSV
            </button>
            <button type="button" className="secondary" onClick={() => copyResult("tsv")} disabled={resultRows.length === 0 || resultColumns.length === 0}>
              Copy Excel
            </button>
          </div>
          {copyMessage ? <p className="copy-message">{copyMessage}</p> : null}

          <section className="results-panel inline-results">
            <div className="panel-heading">
              <h2>Results</h2>
              <span>
                {result
                  ? `${visibleRows.length.toLocaleString()} shown / ${pagedRows.length.toLocaleString()} on page / ${resultRows.length.toLocaleString()} fetched`
                  : "Not run"}
              </span>
            </div>
            <div className="result-toolbar">
              <input value={resultFilter} onChange={(event) => changeResultFilter(event.target.value)} placeholder="Filter result values" type="search" />
              <button
                type="button"
                className={showResultLabels ? "label-toggle selected" : "label-toggle secondary"}
                aria-pressed={showResultLabels}
                onClick={() => setShowResultLabels((current) => !current)}
              >
                Show labels
              </button>
              <div className="result-toolbar-actions">
                <button type="button" className="secondary" onClick={() => void openObjectNew()} disabled={!recordActionsAvailable}>
                  Add
                </button>
                <button type="button" className="secondary" onClick={deleteSelected} disabled={!recordActionsAvailable || selectedRowIds.length === 0}>
                  Delete selected
                </button>
                <span>{recordActionsAvailable ? `${queryObjectDisplayName} actions enabled` : "Record actions unavailable for this query"}</span>
                <div className="pagination-tools">
                  <button type="button" className="secondary" onClick={() => setCurrentPage((page) => Math.max(1, page - 1))} disabled={!result || clampedCurrentPage <= 1}>
                    Prev
                  </button>
                  <span>Page {result ? clampedCurrentPage.toLocaleString() : 0} / {result ? pageCount.toLocaleString() : 0}</span>
                  <button type="button" className="secondary" onClick={() => setCurrentPage((page) => Math.min(pageCount, page + 1))} disabled={!result || clampedCurrentPage >= pageCount}>
                    Next
                  </button>
                  <label>
                    Rows
                    <select value={pageSize} onChange={(event) => changePageSize(Number(event.target.value))}>
                      {PAGE_SIZE_OPTIONS.map((option) => (
                        <option key={option} value={option}>{option}</option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
            </div>
            {mutationError ? <p className="result-error" role="alert">{mutationError}</p> : null}
            {deleteProgress ? <p className="metadata-progress">{deleteProgress}</p> : null}
            {recordPanel ? (
              <section ref={recordPanelRef} className="record-panel">
                <div className="panel-heading">
                  <h2>Record Detail</h2>
                  <span>{recordPanel.objectName} / {recordPanel.recordId}</span>
                </div>
                <div className="record-tools">
                  <input
                    value={recordPanel.filter}
                    onChange={(event) => setRecordPanel((current) => current ? { ...current, filter: event.target.value } : current)}
                    placeholder="Filter fields or values"
                    type="search"
                  />
                  <button type="button" onClick={saveRecordEdits} disabled={recordPanel.status !== "ready" || Object.keys(recordPanel.edits).length === 0}>Save edits</button>
                  <button type="button" className="secondary" onClick={cloneRecord} disabled={recordPanel.status !== "ready"}>Clone</button>
                  <button type="button" className="secondary" onClick={() => setRecordPanel(null)}>Close</button>
                </div>
                <div className="field-detail-list">
                  {recordPanel.status === "loading" ? <p className="empty">Loading record...</p> : null}
                  {recordPanel.status === "ready" && recordPanel.record ? recordFields.map((field) => (
                    <div className="field-detail-row" key={field.name}>
                      <div>
                        <strong>{field.label}</strong>
                        <small>{field.name} / {field.type}{formatLength(field)}{field.nillable ? "" : " / required"}{field.calculated ? " / formula" : ""}{field.externalId ? " / external id" : ""}{field.unique ? " / unique" : ""}</small>
                      </div>
                      <input
                        value={recordPanel.edits[field.name] ?? formatCell(recordPanel.record?.[field.name])}
                        disabled={!isEditableField(field)}
                        onChange={(event) => setRecordPanel((current) => current ? { ...current, edits: { ...current.edits, [field.name]: event.target.value } } : current)}
                      />
                    </div>
                  )) : null}
                </div>
              </section>
            ) : null}
            <div className="table-wrap">
              {visibleRows.length > 0 && (visibleResultColumns.length > 0 || showRecordIdColumn) ? (
                <table>
                  <thead>
                    <tr>
                      <th className="select-col">
                        <input
                          ref={selectAllRowsRef}
                          aria-label={allVisibleRowsSelected ? "Clear filtered row selection" : "Select all filtered rows"}
                          checked={allVisibleRowsSelected}
                          disabled={visibleSelectableRowIds.length === 0}
                          onChange={toggleVisibleRows}
                          title={allVisibleRowsSelected ? "Clear filtered selection" : "Select all filtered rows"}
                          type="checkbox"
                        />
                      </th>
                      <th className="action-col">Actions</th>
                      {showRecordIdColumn ? (
                        <th className="record-id-col">
                          <button type="button" className="table-sort" onClick={() => toggleSort(RECORD_ID_SORT_FIELD)}>
                            Record ID{formatSortIcon(sortState, RECORD_ID_SORT_FIELD)}
                          </button>
                        </th>
                      ) : null}
                      {visibleResultColumns.map((field) => (
                        <th key={field}>
                          <button type="button" className="table-sort" onClick={() => toggleSort(field)}>
                            <span className="result-header-name">{field}{formatSortIcon(sortState, field)}</span>
                            {showResultLabels ? <span className="result-header-label">{resultFieldLabelsByApiName.get(field) || field}</span> : null}
                          </button>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRows.map((row, rowIndex) => {
                      const recordId = getRecordId(row);
                      const canAct = recordActionsAvailable && Boolean(recordId);
                      return (
                        <tr key={recordId || rowIndex}>
                          <td className="select-col">
                            <input checked={recordId ? selectedRowSet.has(recordId) : false} disabled={!canAct} onChange={() => toggleRow(row)} type="checkbox" />
                          </td>
                          <td className="row-actions">
                            <button type="button" className="mini" disabled={!canAct} onClick={() => openRecordDetail(row)}>Edit</button>
                            <button type="button" className="mini" disabled={!canAct} onClick={() => void cloneRow(row)}>Clone</button>
                            <button type="button" className="mini danger" disabled={!canAct} onClick={() => deleteOne(row)}>Del</button>
                          </td>
                          {showRecordIdColumn ? (
                            <td className="record-id-col">
                              {recordId ? (
                                <button type="button" className="record-id-link" onClick={() => openSalesforceRecord(row)}>
                                  {recordId}
                                </button>
                              ) : null}
                            </td>
                          ) : null}
                          {visibleResultColumns.map((field) => {
                            const value = formatCellValue(row, field);
                            return (
                              <td key={field} title={value || undefined}>
                                <span className="cell-tooltip" data-tooltip={value || undefined}>{value}</span>
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ) : (
                <p className="empty">{result ? "No records match the current filter." : "Run SOQL to show results."}</p>
              )}
            </div>
          </section>
        </section>
      </section>
      ) : (
        <MetaInfoView
          fieldColumns={FIELD_METADATA_COLUMNS}
          fieldFilter={fieldMetadataFilter}
          fieldRows={visibleFieldMetadata}
          fieldAllRows={filteredFieldMetadata}
          fieldPage={clampedFieldMetadataPage}
          fieldPageCount={fieldMetadataPageCount}
          fieldPageSize={fieldMetadataPageSize}
          fieldPageStartIndex={fieldMetadataPageStartIndex}
          fieldSort={fieldMetadataSort}
          fieldStatus={fieldMetadataStatus}
          objectColumns={OBJECT_METADATA_COLUMNS}
          objectDetailsStatus={objectMetadataDetailsStatus}
          objectFilter={objectMetadataSearchText}
          objectMatchedCount={filteredObjectMetadata.length}
          objectRows={visibleObjectMetadata}
          objectAllRows={filteredObjectMetadata}
          objectPage={clampedObjectMetadataPage}
          objectPageCount={objectMetadataPageCount}
          objectPageSize={objectMetadataPageSize}
          objectPageStartIndex={objectMetadataPageStartIndex}
          objectSort={objectMetadataSort}
          objectStatus={objectMetadataStatus}
          org={org}
          isExporting={isMetadataExporting}
          exportMessage={metadataExportMessage}
          rawFieldRows={fieldMetadata}
          rawObjectRows={objectMetadata}
          selectedObjectCount={selectedMetadataObjectNames.length}
          selectedObject={selectedMetadataObject}
          selectedObjectDisplay={selectedMetadataObjectDisplayName}
          selectedObjectNames={selectedMetadataObjectNameSet}
          allObjectsSelected={allVisibleObjectMetadataSelected}
          someObjectsSelected={someVisibleObjectMetadataSelected}
          view={metadataView}
          onBackToObjects={backToObjectMetadata}
          onCopyFieldTsv={() => void copyMetadataTsv(FIELD_METADATA_COLUMNS, filteredFieldMetadata, `${selectedMetadataObject || "fields"}-metadata`)}
          onCopyObjectTsv={() => void copyMetadataTsv(OBJECT_METADATA_COLUMNS, filteredObjectMetadata, "object-metadata")}
          onCopyFieldCsv={() => void copyMetadataCsv(FIELD_METADATA_COLUMNS, filteredFieldMetadata, `${selectedMetadataObject || "fields"}-metadata`)}
          onCopyObjectCsv={() => void copyMetadataCsv(OBJECT_METADATA_COLUMNS, filteredObjectMetadata, "object-metadata")}
          onExportObjectWorkbook={() => void exportObjectMetadataWorkbook(metadataView === "fields" ? [selectedMetadataObject] : selectedMetadataObjectNames)}
          onFieldFilterChange={changeFieldMetadataFilter}
          onObjectFilterChange={setObjectMetadataSearchText}
          onObjectSearch={applyObjectMetadataSearch}
          onFieldPageChange={setFieldMetadataPage}
          onFieldPageSizeChange={changeFieldMetadataPageSize}
          onObjectPageChange={setObjectMetadataPage}
          onObjectPageSizeChange={changeObjectMetadataPageSize}
          onRefreshFields={() => {
            if (org && selectedMetadataObject) {
              void loadFieldMetadata(org, selectedMetadataObject, true);
            }
          }}
          onRefreshObjects={() => {
            if (org) {
              void loadObjectMetadata(org, true);
            }
          }}
          onSelectObject={openFieldMetadata}
          onToggleObjectSelection={toggleMetadataObjectSelection}
          onToggleAllObjects={toggleVisibleMetadataObjects}
          onSortFields={toggleFieldMetadataSort}
          onSortObjects={toggleObjectMetadataSort}
        />
      )}
    </main>
  );
}

function MetaInfoView({
  fieldColumns,
  fieldFilter,
  fieldRows,
  fieldAllRows,
  fieldPage,
  fieldPageCount,
  fieldPageSize,
  fieldPageStartIndex,
  fieldSort,
  fieldStatus,
  objectColumns,
  objectDetailsStatus,
  objectFilter,
  objectMatchedCount,
  objectRows,
  objectAllRows,
  objectPage,
  objectPageCount,
  objectPageSize,
  objectPageStartIndex,
  objectSort,
  objectStatus,
  org,
  isExporting,
  exportMessage,
  rawFieldRows,
  rawObjectRows,
  selectedObjectCount,
  selectedObject,
  selectedObjectDisplay,
  selectedObjectNames,
  allObjectsSelected,
  someObjectsSelected,
  view,
  onBackToObjects,
  onCopyFieldTsv,
  onCopyObjectTsv,
  onCopyFieldCsv,
  onCopyObjectCsv,
  onExportObjectWorkbook,
  onFieldFilterChange,
  onFieldPageChange,
  onFieldPageSizeChange,
  onObjectFilterChange,
  onObjectSearch,
  onObjectPageChange,
  onObjectPageSizeChange,
  onRefreshFields,
  onRefreshObjects,
  onSelectObject,
  onToggleObjectSelection,
  onToggleAllObjects,
  onSortFields,
  onSortObjects
}: {
  fieldColumns: MetadataColumn<FieldMetadataRow>[];
  fieldFilter: string;
  fieldRows: FieldMetadataRow[];
  fieldAllRows: FieldMetadataRow[];
  fieldPage: number;
  fieldPageCount: number;
  fieldPageSize: number;
  fieldPageStartIndex: number;
  fieldSort: MetadataSortState;
  fieldStatus: LoadState;
  objectColumns: MetadataColumn<ObjectMetadataRow>[];
  objectDetailsStatus: LoadState;
  objectFilter: string;
  objectMatchedCount: number;
  objectRows: ObjectMetadataRow[];
  objectAllRows: ObjectMetadataRow[];
  objectPage: number;
  objectPageCount: number;
  objectPageSize: number;
  objectPageStartIndex: number;
  objectSort: MetadataSortState;
  objectStatus: LoadState;
  org: SalesforceOrg | null;
  isExporting: boolean;
  exportMessage: string;
  rawFieldRows: FieldMetadataRow[];
  rawObjectRows: ObjectMetadataRow[];
  selectedObjectCount: number;
  selectedObject: string;
  selectedObjectDisplay: string;
  selectedObjectNames: Set<string>;
  allObjectsSelected: boolean;
  someObjectsSelected: boolean;
  view: MetadataView;
  onBackToObjects: () => void;
  onCopyFieldTsv: () => void;
  onCopyObjectTsv: () => void;
  onCopyFieldCsv: () => void;
  onCopyObjectCsv: () => void;
  onExportObjectWorkbook: () => void;
  onFieldFilterChange: (value: string) => void;
  onFieldPageChange: (page: number) => void;
  onFieldPageSizeChange: (pageSize: number) => void;
  onObjectFilterChange: (value: string) => void;
  onObjectSearch: () => void;
  onObjectPageChange: (page: number) => void;
  onObjectPageSizeChange: (pageSize: number) => void;
  onRefreshFields: () => void;
  onRefreshObjects: () => void;
  onSelectObject: (value: string) => void;
  onToggleObjectSelection: (value: string) => void;
  onToggleAllObjects: () => void;
  onSortFields: (field: string) => void;
  onSortObjects: (field: string) => void;
}) {
  if (view === "fields") {
    return (
      <section className="metadata-workspace single">
        <section className="panel metadata-panel">
          <div className="panel-heading">
            <h2>Field Metadata</h2>
            <span>{selectedObjectDisplay ? `${selectedObjectDisplay} / ` : ""}{fieldRows.length.toLocaleString()} shown / {fieldAllRows.length.toLocaleString()} matched / {rawFieldRows.length.toLocaleString()} loaded</span>
          </div>
          <div className="metadata-toolbar-row">
            <div className="result-tools">
              <button type="button" className="secondary" onClick={onBackToObjects} disabled={isExporting}>Back</button>
              <input className="metadata-filter-input" value={fieldFilter} onChange={(event) => onFieldFilterChange(event.target.value)} placeholder="Filter field metadata" type="search" disabled={!selectedObject || isExporting} />
              <button type="button" className="secondary" onClick={onRefreshFields} disabled={!selectedObject || fieldStatus === "loading" || isExporting}>Refresh</button>
              <button type="button" className="secondary" onClick={onCopyFieldCsv} disabled={fieldAllRows.length === 0 || isExporting}>Copy CSV</button>
              <button type="button" className="secondary" onClick={onCopyFieldTsv} disabled={fieldAllRows.length === 0 || isExporting}>Copy Excel</button>
              <button type="button" className="secondary" onClick={onExportObjectWorkbook} disabled={!selectedObject || fieldStatus === "loading" || isExporting}>Export</button>
            </div>
            <MetadataPagination
              currentPage={fieldPage}
              pageCount={fieldPageCount}
              pageSize={fieldPageSize}
              totalRows={fieldAllRows.length}
              disabled={isExporting}
              onPageChange={onFieldPageChange}
              onPageSizeChange={onFieldPageSizeChange}
            />
          </div>
          {exportMessage ? <p className={isExporting ? "metadata-progress" : "copy-message"}>{exportMessage}</p> : null}
          <MetadataTable
            columns={fieldColumns}
            emptyText={fieldStatus === "loading" ? "Loading field metadata..." : selectedObject ? "No field metadata matches the current filter." : "Select an object to load field metadata."}
            getRowKey={(row) => row.apiName}
            rowIndexOffset={fieldPageStartIndex}
            rows={fieldRows}
            disabled={isExporting}
            sort={fieldSort}
            onSort={onSortFields}
          />
        </section>
      </section>
    );
  }

  return (
    <section className="metadata-workspace single">
      <section className="panel metadata-panel">
        <div className="panel-heading">
          <h2>Object Metadata</h2>
          <span>{selectedObjectDisplay ? `${selectedObjectDisplay} selected / ` : ""}{objectRows.length.toLocaleString()} shown / {objectMatchedCount.toLocaleString()} matched / {rawObjectRows.length.toLocaleString()} loaded</span>
        </div>
        <div className="metadata-toolbar-row">
          <div className="result-tools">
            <input
              className="metadata-filter-input"
              value={objectFilter}
              onChange={(event) => onObjectFilterChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  onObjectSearch();
                }
              }}
              placeholder="Filter object metadata"
              type="search"
              disabled={!org || isExporting}
            />
            <button type="button" onClick={onObjectSearch} disabled={!org || objectStatus === "loading" || isExporting}>Search</button>
            <button type="button" className="secondary" onClick={onRefreshObjects} disabled={!org || objectStatus === "loading" || isExporting}>Refresh</button>
            <button type="button" className="secondary" onClick={onCopyObjectCsv} disabled={objectAllRows.length === 0 || objectDetailsStatus === "loading" || isExporting}>Copy CSV</button>
            <button type="button" className="secondary" onClick={onCopyObjectTsv} disabled={objectAllRows.length === 0 || objectDetailsStatus === "loading" || isExporting}>Copy Excel</button>
            <button type="button" className="secondary" onClick={onExportObjectWorkbook} disabled={selectedObjectCount === 0 || objectDetailsStatus === "loading" || isExporting}>Export</button>
            <span className="metadata-selection-count">{selectedObjectCount.toLocaleString()} selected</span>
          </div>
          <MetadataPagination
            currentPage={objectPage}
            pageCount={objectPageCount}
            pageSize={objectPageSize}
            totalRows={objectAllRows.length}
            disabled={isExporting}
            onPageChange={onObjectPageChange}
            onPageSizeChange={onObjectPageSizeChange}
          />
        </div>
        {exportMessage ? <p className={isExporting ? "metadata-progress" : "copy-message"}>{exportMessage}</p> : null}
        {objectDetailsStatus === "loading" ? <p className="metadata-progress">Loading metadata...</p> : null}
        {objectDetailsStatus === "error" ? <p className="result-error" role="alert">Metadata API details failed. Basic object metadata is still shown.</p> : null}
        {objectDetailsStatus !== "loading" ? (
          <MetadataTable
            columns={objectColumns}
            emptyText={objectStatus === "loading" ? "Loading object metadata..." : org ? "No object metadata matches the current filter." : "Connect to Salesforce to load metadata."}
            getRowKey={(row) => row.apiName}
            rowIndexOffset={objectPageStartIndex}
            rows={objectRows}
            selectedKey={selectedObject}
            selectedRowKeys={selectedObjectNames}
            allRowsSelected={allObjectsSelected}
            someRowsSelected={someObjectsSelected}
            disabled={isExporting}
            sort={objectSort}
            onRowClick={(row) => onSelectObject(row.apiName)}
            onToggleRowSelection={(row) => onToggleObjectSelection(row.apiName)}
            onToggleAllRows={onToggleAllObjects}
            onSort={onSortObjects}
          />
        ) : null}
      </section>
    </section>
  );
}

function MetadataPagination({
  currentPage,
  disabled = false,
  pageCount,
  pageSize,
  totalRows,
  onPageChange,
  onPageSizeChange
}: {
  currentPage: number;
  disabled?: boolean;
  pageCount: number;
  pageSize: number;
  totalRows: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
}) {
  return (
    <div className="pagination-tools">
      <button type="button" className="secondary" onClick={() => onPageChange(Math.max(1, currentPage - 1))} disabled={disabled || totalRows === 0 || currentPage <= 1}>
        Prev
      </button>
      <span>Page {totalRows > 0 ? currentPage.toLocaleString() : 0} / {totalRows > 0 ? pageCount.toLocaleString() : 0}</span>
      <button type="button" className="secondary" onClick={() => onPageChange(Math.min(pageCount, currentPage + 1))} disabled={disabled || totalRows === 0 || currentPage >= pageCount}>
        Next
      </button>
      <label>
        Rows
        <select value={pageSize} onChange={(event) => onPageSizeChange(Number(event.target.value))} disabled={disabled}>
          {METADATA_PAGE_SIZE_OPTIONS.map((option) => (
            <option key={option} value={option}>{option}</option>
          ))}
        </select>
      </label>
    </div>
  );
}

function MetadataTable<T>({
  columns,
  emptyText,
  getRowKey,
  rowIndexOffset = 0,
  rows,
  selectedKey,
  selectedRowKeys,
  allRowsSelected = false,
  someRowsSelected = false,
  disabled = false,
  sort,
  onRowClick,
  onToggleRowSelection,
  onToggleAllRows,
  onSort
}: {
  columns: MetadataColumn<T>[];
  emptyText: string;
  getRowKey: (row: T) => string;
  rowIndexOffset?: number;
  rows: T[];
  selectedKey?: string;
  selectedRowKeys?: Set<string>;
  allRowsSelected?: boolean;
  someRowsSelected?: boolean;
  disabled?: boolean;
  sort: MetadataSortState;
  onRowClick?: (row: T) => void;
  onToggleRowSelection?: (row: T) => void;
  onToggleAllRows?: () => void;
  onSort: (field: string) => void;
}) {
  const selectAllRef = useRef<HTMLInputElement | null>(null);
  const selectable = Boolean(selectedRowKeys && onToggleRowSelection && onToggleAllRows);

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someRowsSelected && !allRowsSelected;
    }
  }, [allRowsSelected, someRowsSelected]);

  return (
    <div className="table-wrap metadata-table-wrap">
      {rows.length > 0 ? (
        <table>
          <thead>
            <tr>
              {selectable ? (
                <th className="select-col">
                  <input
                    ref={selectAllRef}
                    aria-label={allRowsSelected ? "Clear selected object metadata rows" : "Select filtered object metadata rows"}
                    checked={allRowsSelected}
                    disabled={disabled}
                    onChange={onToggleAllRows}
                    title={allRowsSelected ? "Clear filtered selection" : "Select filtered rows"}
                    type="checkbox"
                  />
                </th>
              ) : null}
              {columns.map((column) => (
                <th key={column.key}>
                  <button type="button" className="table-sort" onClick={() => onSort(column.key)} disabled={disabled}>
                    {column.label}{formatMetadataSortIcon(sort, column.key)}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => {
              const rowKey = getRowKey(row);
              const clickable = Boolean(onRowClick);
              return (
                <tr key={rowKey} className={selectedKey === rowKey ? "selected-row" : ""}>
                  {selectable ? (
                    <td className="select-col">
                      <input
                        aria-label={`Select ${rowKey}`}
                        checked={selectedRowKeys?.has(rowKey) ?? false}
                        disabled={disabled}
                        onChange={() => onToggleRowSelection?.(row)}
                        type="checkbox"
                      />
                    </td>
                  ) : null}
                  {columns.map((column) => {
                    const cellValue = column.value(row, rowIndexOffset + rowIndex);
                    return (
                      <td key={column.key} title={cellValue || undefined}>
                        {clickable && column.key === "label" ? (
                          <button type="button" className="metadata-row-link" onClick={() => onRowClick?.(row)} title={cellValue || undefined} disabled={disabled}>
                            {cellValue}
                          </button>
                        ) : cellValue}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <p className="empty">{emptyText}</p>
      )}
    </div>
  );
}

function FieldBadge({ field }: { field: SalesforceField }) {
  return <span className={`field-badge type-${field.type}`}>{fieldIcon(field.type)} {field.type}</span>;
}

function ListViewIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" focusable="false">
      <path d="M5 7h9" />
      <path d="M5 12h8" />
      <path d="M5 17h9" />
      <path d="M16 5h3v3" />
      <path d="M13.5 10.5 19 5" />
    </svg>
  );
}

function CopyApiIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" focusable="false">
      <rect x="5" y="7" width="10" height="10" rx="2" />
      <path d="M9 5h8a2 2 0 0 1 2 2v8" />
      <path d="M7.5 14h5" />
      <path d="M8 11.5h4" />
      <text x="12" y="21" textAnchor="middle">API</text>
    </svg>
  );
}

function CopyLabelIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" focusable="false">
      <rect x="4.5" y="7" width="10" height="10" rx="2" />
      <path d="M8.5 5h8a2 2 0 0 1 2 2v8" />
      <path d="m13 10 5 0 2 2.5-2 2.5h-5z" />
      <path d="M16.4 12.5h.1" />
    </svg>
  );
}

function formatNullableBoolean(value: boolean | null): string {
  if (value === true) {
    return "Yes";
  }
  if (value === false) {
    return "No";
  }
  return "";
}

function mergeObjectMetadataDetails(rows: ObjectMetadataRow[], details: ObjectMetadataDetailPatch[]): ObjectMetadataRow[] {
  const detailsByApiName = new Map(details.map((detail) => [detail.apiName, detail]));
  return rows.map((row) => {
    const detail = detailsByApiName.get(row.apiName);
    if (!detail) {
      return row;
    }
    return {
      ...row,
      description: detail.description,
      enableReports: detail.enableReports,
      trackActivities: detail.trackActivities,
      allowSharing: detail.allowSharing,
      allowBulkApi: detail.allowBulkApi,
      allowStreamingApi: detail.allowStreamingApi,
      enableHistory: detail.enableHistory,
      allowSearch: detail.allowSearch ?? row.allowSearch,
      enableEnhancedLookup: detail.enableEnhancedLookup,
      enableLookupAutoComplete: detail.enableLookupAutoComplete
    };
  });
}

function filterAndSortMetadataRows<T>(
  rows: T[],
  columns: MetadataColumn<T>[],
  filter: string,
  sort: MetadataSortState
): T[] {
  const normalizedFilter = filter.trim().toLowerCase();
  const filtered = normalizedFilter
    ? rows.filter((row) => columns.some((column, index) => column.value(row, index).toLowerCase().includes(normalizedFilter)))
    : rows;

  if (!sort) {
    return filtered;
  }

  const sortColumn = columns.find((column) => column.key === sort.field);
  if (!sortColumn) {
    return filtered;
  }

  return [...filtered].sort((a, b) => {
    const left = sortColumn.value(a, filtered.indexOf(a));
    const right = sortColumn.value(b, filtered.indexOf(b));
    const order = left.localeCompare(right, undefined, { numeric: true, sensitivity: "base" });
    return sort.direction === "asc" ? order : -order;
  });
}

function nextMetadataSort(current: MetadataSortState, field: string): MetadataSortState {
  if (!current || current.field !== field) {
    return { field, direction: "asc" };
  }
  if (current.direction === "asc") {
    return { field, direction: "desc" };
  }
  return null;
}

function formatMetadataSortIcon(sort: MetadataSortState, field: string): string {
  if (sort?.field !== field) {
    return "";
  }
  return sort.direction === "asc" ? " ASC" : " DESC";
}

function rowsToExportRecords<T>(columns: MetadataColumn<T>[], rows: T[]): QueryResultRow[] {
  return rows.map((row, rowIndex) => Object.fromEntries(columns.map((column) => [column.label, column.value(row, rowIndex)])));
}

function metadataSheetFromRows<T>(columns: MetadataColumn<T>[], rows: T[]): Pick<WorkbookSheet, "headers" | "rows"> {
  return {
    headers: columns.map((column) => column.label),
    rows: rows.map((row, rowIndex) => columns.map((column) => column.value(row, rowIndex)))
  };
}

function formatObjectDisplay(apiName: string, labelsByApiName: Map<string, string>): string {
  const label = labelsByApiName.get(apiName);
  return label && label !== apiName ? `${label} (${apiName})` : apiName;
}

function makeFallbackObjectMetadataRow(apiName: string, label?: string): ObjectMetadataRow {
  return {
    type: "",
    label: label || apiName,
    apiName,
    description: "",
    enableReports: null,
    trackActivities: null,
    allowSharing: null,
    allowBulkApi: null,
    allowStreamingApi: null,
    enableHistory: null,
    allowSearch: null,
    enableEnhancedLookup: null,
    enableLookupAutoComplete: null
  };
}

function sanitizeDownloadName(value: string): string {
  return value.replace(/[\\/:*?"<>|]+/g, "_").trim() || "object";
}

function makeFieldMetadataSheetName(objectName: string, existingNames: string[]): string {
  const baseName = `${objectName} Fields`.replace(/[\\/?*:[\]]/g, " ").trim() || "Fields";
  const existing = new Set(existingNames.map((name) => name.toLowerCase()));
  const trimmedBase = baseName.slice(0, 31);
  if (!existing.has(trimmedBase.toLowerCase())) {
    return trimmedBase;
  }

  for (let index = 2; index < 1000; index += 1) {
    const suffix = ` ${index}`;
    const candidate = `${baseName.slice(0, 31 - suffix.length)}${suffix}`;
    if (!existing.has(candidate.toLowerCase())) {
      return candidate;
    }
  }
  return `${baseName.slice(0, 27)} ${Date.now().toString().slice(-3)}`;
}

function chunkItems<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

function downloadTextFile(text: string, filename: string, mimeType: string): void {
  const blob = new Blob([`\uFEFF${text}`], { type: `${mimeType};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function clampLimit(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_LIMIT;
  }
  return Math.min(MAX_LIMIT, Math.max(1, Math.trunc(value)));
}

function stripSalesforceAttributes(record: QueryResultRow): QueryResultRow {
  return stripCellSalesforceAttributes(record) as QueryResultRow;
}

function formatCell(value: unknown): string {
  return stringifyCellValue(value);
}

function normalizeSortValue(value: unknown): string {
  return stringifyCellValue(value);
}

function normalizeHistorySoql(soql: string): string {
  return soql.replace(/\s+/g, " ").toLowerCase();
}

function buildBaseSoql(
  objectName: string,
  fieldNames: string[],
  whereClause: string,
  groupByClause: string,
  orderByClause: string,
  limit: number
): string {
  if (!objectName || fieldNames.length === 0) {
    return "";
  }

  const parts = [`SELECT ${fieldNames.join(", ")}`, `FROM ${objectName}`];
  if (whereClause.trim()) {
    parts.push(`WHERE ${whereClause.trim()}`);
  }
  if (groupByClause.trim()) {
    parts.push(`GROUP BY ${groupByClause.trim()}`);
  }
  if (orderByClause.trim()) {
    parts.push(`ORDER BY ${orderByClause.trim()}`);
  }
  parts.push(`LIMIT ${clampLimit(limit)}`);
  return parts.join(" ");
}

function updateSelectField(
  soql: string,
  fieldName: string,
  shouldSelect: boolean,
  objectName: string,
  fallbackFieldNames: string[],
  whereClause: string,
  groupByClause: string,
  orderByClause: string,
  limit: number
): string {
  const trimmedFieldName = fieldName.trim();
  if (!trimmedFieldName) {
    return soql;
  }

  const trimmedSoql = soql.trim();
  if (!trimmedSoql) {
    return buildBaseSoql(objectName, fallbackFieldNames, whereClause, groupByClause, orderByClause, limit);
  }

  const clauses = findTopLevelClauses(trimmedSoql);
  if (!clauses) {
    return trimmedSoql;
  }

  const selectPrefix = trimmedSoql.slice(0, clauses.selectIndex + "SELECT".length).trimEnd();
  const fromAndAfter = trimmedSoql.slice(clauses.fromIndex).trimStart();
  const currentFields = splitTopLevelCommaList(trimmedSoql.slice(clauses.selectIndex + "SELECT".length, clauses.fromIndex))
    .map((field) => field.trim())
    .filter(Boolean);
  const fieldExists = currentFields.includes(trimmedFieldName);

  if (shouldSelect && fieldExists) {
    return trimmedSoql;
  }
  if (!shouldSelect && !fieldExists) {
    return trimmedSoql;
  }

  const nextFields = shouldSelect
    ? [...currentFields, trimmedFieldName]
    : currentFields.filter((field) => field !== trimmedFieldName);
  if (nextFields.length === 0) {
    return trimmedSoql;
  }

  return `${selectPrefix} ${nextFields.join(", ")} ${fromAndAfter}`;
}

function upsertSoqlClause(soql: string, clauseName: UpsertableSoqlClause, clauseValue: string, fallback: SoqlFallbackParts): string {
  const trimmedSoql = soql.trim();
  const normalizedValue = clauseName === "LIMIT" && clauseValue.trim()
    ? String(clampLimit(Number(clauseValue)))
    : clauseValue.trim();

  if (!trimmedSoql) {
    return buildBaseSoql(
      fallback.objectName,
      fallback.fieldNames,
      clauseName === "WHERE" ? normalizedValue : fallback.whereClause,
      clauseName === "GROUP BY" ? normalizedValue : fallback.groupByClause,
      clauseName === "ORDER BY" ? normalizedValue : fallback.orderByClause,
      clauseName === "LIMIT" ? clampLimit(Number(normalizedValue)) : fallback.limit
    );
  }

  const withoutClause = removeSoqlClause(trimmedSoql, clauseName);
  if (!normalizedValue && clauseName !== "LIMIT") {
    return withoutClause;
  }

  const clauses = findTopLevelClauses(withoutClause);
  if (!clauses) {
    return withoutClause;
  }

  const insertIndex = findClauseInsertIndex(withoutClause, clauses, clauseName);
  return `${withoutClause.slice(0, insertIndex).trimEnd()} ${clauseName} ${normalizedValue} ${withoutClause.slice(insertIndex).trimStart()}`.trim();
}

function removeSoqlClause(soql: string, clauseName: UpsertableSoqlClause): string {
  const clauses = findTopLevelClauses(soql);
  if (!clauses) {
    return soql;
  }

  const clauseIndex = getClauseIndex(clauses, clauseName);
  if (clauseIndex === undefined) {
    return soql;
  }

  const clauseEnd = findClauseEnd(soql, clauses, clauseName);
  return `${soql.slice(0, clauseIndex).trimEnd()} ${soql.slice(clauseEnd).trimStart()}`.trim();
}

function getClauseIndex(clauses: SoqlClauses, clauseName: UpsertableSoqlClause): number | undefined {
  if (clauseName === "WHERE") {
    return clauses.whereIndex;
  }
  if (clauseName === "GROUP BY") {
    return clauses.groupByIndex;
  }
  if (clauseName === "ORDER BY") {
    return clauses.orderByIndex;
  }
  return clauses.limitIndex;
}

function findClauseEnd(soql: string, clauses: SoqlClauses, clauseName: UpsertableSoqlClause): number {
  const start = getClauseIndex(clauses, clauseName);
  if (start === undefined) {
    return soql.length;
  }

  const candidates = [clauses.whereIndex, clauses.groupByIndex, clauses.orderByIndex, clauses.limitIndex]
    .filter((index): index is number => index !== undefined && index > start);
  return candidates.length > 0 ? Math.min(...candidates) : soql.length;
}

function findClauseInsertIndex(soql: string, clauses: SoqlClauses, clauseName: UpsertableSoqlClause): number {
  if (clauseName === "WHERE") {
    const candidates = [clauses.groupByIndex, clauses.orderByIndex, clauses.limitIndex].filter((index): index is number => index !== undefined);
    return candidates.length > 0 ? Math.min(...candidates) : soql.length;
  }
  if (clauseName === "GROUP BY") {
    const candidates = [clauses.orderByIndex, clauses.limitIndex].filter((index): index is number => index !== undefined);
    return candidates.length > 0 ? Math.min(...candidates) : soql.length;
  }
  if (clauseName === "ORDER BY") {
    return clauses.limitIndex ?? soql.length;
  }
  return soql.length;
}

function findTopLevelClauses(soql: string): SoqlClauses | null {
  const positions: Partial<SoqlClauses> = {};
  let depth = 0;
  let inString = false;

  for (let index = 0; index < soql.length; index += 1) {
    const char = soql[index];
    if (char === "'" && soql[index - 1] !== "\\") {
      inString = !inString;
      continue;
    }
    if (inString) {
      continue;
    }
    if (char === "(") {
      depth += 1;
      continue;
    }
    if (char === ")") {
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (depth !== 0) {
      continue;
    }

    if (positions.selectIndex === undefined && matchesKeywordAt(soql, index, "SELECT")) {
      positions.selectIndex = index;
    } else if (positions.fromIndex === undefined && matchesKeywordAt(soql, index, "FROM")) {
      positions.fromIndex = index;
    } else if (positions.whereIndex === undefined && matchesKeywordAt(soql, index, "WHERE")) {
      positions.whereIndex = index;
    } else if (positions.groupByIndex === undefined && matchesKeywordAt(soql, index, "GROUP BY")) {
      positions.groupByIndex = index;
    } else if (positions.orderByIndex === undefined && matchesKeywordAt(soql, index, "ORDER BY")) {
      positions.orderByIndex = index;
    } else if (positions.limitIndex === undefined && matchesKeywordAt(soql, index, "LIMIT")) {
      positions.limitIndex = index;
    }
  }

  if (positions.selectIndex === undefined || positions.fromIndex === undefined) {
    return null;
  }
  return positions as SoqlClauses;
}

function matchesKeywordAt(soql: string, index: number, keyword: string): boolean {
  if (index > 0 && /[a-zA-Z0-9_.]/.test(soql[index - 1])) {
    return false;
  }

  const pattern = new RegExp(`^${keyword.replace(" ", "\\s+")}\\b`, "i");
  return pattern.test(soql.slice(index));
}

function extractSimpleFromObject(soql: string): string | undefined {
  const cleaned = soql.replace(/\([^()]*\)/g, " ");
  const match = cleaned.match(/\bfrom\s+([a-zA-Z_][\w.]*)\b/i);
  if (!match || match[1].includes(".")) {
    return undefined;
  }
  const after = cleaned.slice(match.index ?? 0);
  if ((after.match(/\bfrom\b/gi) ?? []).length > 1) {
    return undefined;
  }
  return match[1];
}

function extractTopLevelSelectFields(soql: string): string[] {
  const clauses = findTopLevelClauses(soql.trim());
  if (!clauses) {
    return [];
  }
  return splitTopLevelCommaList(soql.slice(clauses.selectIndex + "SELECT".length, clauses.fromIndex))
    .map((field) => field.trim())
    .filter(Boolean);
}

function splitTopLevelCommaList(value: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let inString = false;
  let start = 0;

  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];
    if (char === "'" && value[index - 1] !== "\\") {
      inString = !inString;
      continue;
    }
    if (inString) {
      continue;
    }
    if (char === "(") {
      depth += 1;
      continue;
    }
    if (char === ")") {
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (char === "," && depth === 0) {
      parts.push(value.slice(start, index));
      start = index + 1;
    }
  }

  parts.push(value.slice(start));
  return parts;
}

function isAggregateQuery(soql: string): boolean {
  return /\b(count|sum|avg|min|max|count_distinct)\s*\(/i.test(soql) || /\bgroup\s+by\b/i.test(soql);
}

function getRecordId(row: QueryResultRow): string | undefined {
  const value = row.Id ?? row.id;
  return typeof value === "string" && value ? value : undefined;
}

function isIdFieldName(fieldName: string): boolean {
  return fieldName.toLowerCase() === "id";
}

function getRequiredSelectedFields(fields: SalesforceField[]): string[] {
  return fields.some((field) => isIdFieldName(field.name)) ? ["Id"] : [];
}

function withRequiredSelectedFields(fieldNames: string[], fields: SalesforceField[]): string[] {
  return Array.from(new Set([...getRequiredSelectedFields(fields), ...fieldNames]));
}

function orderFieldsForPicker(fields: SalesforceField[]): SalesforceField[] {
  return [...fields].sort((a, b) => {
    if (a.name === "Id") {
      return -1;
    }
    if (b.name === "Id") {
      return 1;
    }
    return 0;
  });
}

function formatSortIcon(sortState: SortState, field: string): string {
  if (!sortState && field === RECORD_ID_SORT_FIELD) {
    return " DESC";
  }
  if (sortState?.field !== field) {
    return "";
  }
  return sortState.direction === "asc" ? " ASC" : " DESC";
}

function buildSuggestions(queryText: string, cursorPosition: number, objects: SalesforceObjectSummary[], fields: SalesforceField[]): Suggestion[] {
  const token = getCurrentToken(queryText, cursorPosition).toLowerCase();
  if (token.length < 1) {
    return [];
  }

  if (isFromObjectPosition(queryText, cursorPosition)) {
    return objects
      .filter((object) => object.name.toLowerCase().includes(token) || object.label.toLowerCase().includes(token))
      .slice(0, 12)
      .map((object) => ({ value: object.name, label: object.name, detail: object.label, kind: "object" as const }));
  }

  const keywordSuggestions = SOQL_KEYWORDS
    .filter((keyword) => keyword.toLowerCase().startsWith(token))
    .map((keyword) => ({ value: keyword, label: keyword, detail: "SOQL keyword", kind: "keyword" as const }));
  const fieldSuggestions = fields
    .filter((field) => field.name.toLowerCase().includes(token) || field.label.toLowerCase().includes(token))
    .slice(0, 10)
    .map((field) => ({ value: field.name, label: field.name, detail: field.label, kind: "field" as const, fieldType: field.type }));
  return [...keywordSuggestions, ...fieldSuggestions].slice(0, 12);
}

function getCurrentToken(text: string, position = text.length): string {
  const match = text.slice(0, position).match(/([a-zA-Z_][\w]*)$/);
  return match?.[1] ?? "";
}

function replaceCurrentToken(text: string, value: string, position: number): string {
  const before = text.slice(0, position);
  const after = text.slice(position);
  const match = before.match(/([a-zA-Z_][\w]*)$/);
  if (!match || match.index === undefined) {
    return `${before}${value}${after}`;
  }
  return `${before.slice(0, match.index)}${value}${after}`;
}

function getCursorAfterTokenReplacement(text: string, value: string, position: number): number {
  const before = text.slice(0, position);
  const match = before.match(/([a-zA-Z_][\w]*)$/);
  return (match?.index ?? before.length) + value.length;
}

function isFromObjectPosition(soql: string, position: number): boolean {
  const beforeCursor = soql.slice(0, position);
  const clauses = findTopLevelClauses(beforeCursor);
  if (!clauses || clauses.fromIndex === undefined) {
    return false;
  }

  const laterClauses = [clauses.whereIndex, clauses.groupByIndex, clauses.orderByIndex, clauses.limitIndex]
    .filter((index): index is number => index !== undefined && index > clauses.fromIndex);
  if (laterClauses.length > 0) {
    return false;
  }

  const afterFrom = beforeCursor.slice(clauses.fromIndex + "FROM".length);
  return /^\s*[a-zA-Z_][\w.]*$/.test(afterFrom);
}

function fieldIcon(type: string): string {
  if (["string", "textarea", "phone", "email", "url", "picklist", "multipicklist", "id", "reference"].includes(type)) {
    return "T";
  }
  if (["double", "int", "currency", "percent"].includes(type)) {
    return "#";
  }
  if (["date", "datetime", "time"].includes(type)) {
    return "D";
  }
  if (type === "boolean") {
    return "?";
  }
  return "*";
}

function formatLength(field: SalesforceField): string {
  if (typeof field.length === "number" && field.length > 0) {
    return ` / len ${field.length}`;
  }
  if (typeof field.precision === "number") {
    if (field.precision === 0) {
      return " / -";
    }
    return ` / ${field.precision}${typeof field.scale === "number" ? `.${field.scale}` : ""}`;
  }
  return "";
}

function isEditableField(field: SalesforceField): boolean {
  return Boolean(field.updateable) && !field.calculated && !AUDIT_FIELDS.has(field.name);
}

function isCloneableField(field: SalesforceField): boolean {
  return Boolean(field.createable) && !field.calculated && !AUDIT_FIELDS.has(field.name);
}

function buildMutationValues(edits: Record<string, string>, fieldsByName: Map<string, SalesforceField>, record: QueryResultRow): QueryResultRow {
  const values: QueryResultRow = {};
  for (const [fieldName, value] of Object.entries(edits)) {
    const field = fieldsByName.get(fieldName);
    if (!field || !isEditableField(field)) {
      continue;
    }
    const parsed = parseFieldValue(value, field);
    if (parsed !== record[fieldName]) {
      values[fieldName] = parsed;
    }
  }
  return values;
}

function buildCloneValues(record: QueryResultRow, fields: SalesforceField[]): QueryResultRow {
  const values: QueryResultRow = {};
  for (const field of fields) {
    if (isCloneableField(field) && record[field.name] !== undefined) {
      values[field.name] = record[field.name];
    }
  }
  return values;
}

function parseFieldValue(value: string, field: SalesforceField): unknown {
  if (value === "") {
    return null;
  }
  if (["double", "int", "currency", "percent"].includes(field.type)) {
    const numberValue = Number(value);
    return Number.isFinite(numberValue) ? numberValue : value;
  }
  if (field.type === "boolean") {
    return value.toLowerCase() === "true";
  }
  return value;
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }
  if (typeof error === "string" && error.trim()) {
    return error;
  }
  return fallback;
}

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
