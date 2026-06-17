export const API_VERSION = "v60.0";
export const MAX_LIMIT = 2000;
export const DEFAULT_LIMIT = 200;

export type SalesforceOrg = {
  tabId: number;
  tabTitle: string;
  webOrigin: string;
  apiOrigin: string;
  hostname: string;
  apiVersion: string;
};

export type SalesforceObjectSummary = {
  name: string;
  label: string;
  labelPlural: string;
  custom: boolean;
  queryable: boolean;
  createable?: boolean;
  customSetting?: boolean;
  deprecatedAndHidden?: boolean;
  keyPrefix?: string;
  layoutable?: boolean;
  mergeable?: boolean;
  replicateable?: boolean;
  retrieveable?: boolean;
  searchable?: boolean;
  triggerable?: boolean;
  undeletable?: boolean;
  updateable?: boolean;
};

export type SalesforceField = {
  name: string;
  label: string;
  type: string;
  custom: boolean;
  nillable: boolean;
  length?: number;
  byteLength?: number;
  precision?: number;
  scale?: number;
  calculated?: boolean;
  externalId?: boolean;
  unique?: boolean;
  createable?: boolean;
  updateable?: boolean;
  sortable?: boolean;
  filterable?: boolean;
  nameField?: boolean;
  defaultedOnCreate?: boolean;
  autoNumber?: boolean;
  calculatedFormula?: string;
  defaultValue?: unknown;
  defaultValueFormula?: string;
  picklistValues?: Array<{ label?: string; value: string; active?: boolean; defaultValue?: boolean }>;
};

export type ObjectMetadataRow = {
  type: string;
  label: string;
  apiName: string;
  description: string;
  enableReports: boolean | null;
  trackActivities: boolean | null;
  allowSharing: boolean | null;
  allowBulkApi: boolean | null;
  allowStreamingApi: boolean | null;
  enableHistory: boolean | null;
  allowSearch: boolean | null;
  enableEnhancedLookup: boolean | null;
  enableLookupAutoComplete: boolean | null;
};

export type ObjectMetadataDetailPatch = Pick<
  ObjectMetadataRow,
  | "apiName"
  | "description"
  | "enableReports"
  | "trackActivities"
  | "allowSharing"
  | "allowBulkApi"
  | "allowStreamingApi"
  | "enableHistory"
  | "allowSearch"
  | "enableEnhancedLookup"
  | "enableLookupAutoComplete"
>;

export type FieldMetadataRow = {
  label: string;
  apiName: string;
  dataType: string;
  length: string;
  required: boolean | null;
  externalId: boolean | null;
  unique: boolean | null;
  picklistValues: string;
  defaultValue: string;
  autoNumberFormat: string;
  historyTracking: boolean | null;
  formula: string;
  formulaTreatBlanksAs: string;
};

export type QueryResultRow = Record<string, unknown>;

export type QueryMode = "data" | "tooling";

export type QueryHistoryEntry = {
  id: string;
  mode: QueryMode;
  soql: string;
  objectName?: string;
  updatedAt: number;
};

export type QueryResponse = {
  totalSize: number;
  done: boolean;
  nextRecordsUrl?: string;
  records: QueryResultRow[];
};

export type RecordMutationResponse = {
  id?: string;
  success: boolean;
  errors?: unknown[];
};

export type MetadataTypeSummary = {
  xmlName: string;
  label: string;
  childXmlNames: string[];
  inFolder: boolean;
  retrievalMethod: "Metadata" | "Tooling" | "SOQL";
  sourceName: string;
};

export type MetadataComponent = {
  metadataType: string;
  fullName: string;
  displayName: string;
  detailType?: string;
  componentId?: string;
};

export type MetadataComponentListResponse = {
  components: MetadataComponent[];
  unavailableMessage?: string;
};

export type ChangeSetZipResponse = {
  filename: string;
  downloadId: number;
};

export type ShowFieldApiNamesResponse = {
  action: "shown" | "hidden";
  inserted: number;
  labels: number;
  objectName: string;
};

export type AppError = {
  message: string;
  detail?: string;
};

export type ContentScriptRequest =
  | { type: "SHOW_FIELD_API_NAMES" }
  | { type: "TOGGLE_FIELD_API_NAMES" };

export type ContentScriptResponse<T> =
  | { ok: true; data: T }
  | { ok: false; error: AppError };

export type BackgroundRequest =
  | { type: "OPEN_APP" }
  | { type: "GET_ORG" }
  | { type: "LIST_OBJECTS"; org: SalesforceOrg }
  | { type: "DESCRIBE_OBJECT"; org: SalesforceOrg; objectName: string }
  | { type: "LIST_OBJECT_METADATA"; org: SalesforceOrg; forceRefresh?: boolean }
  | { type: "LIST_OBJECT_METADATA_DETAILS"; org: SalesforceOrg; objectNames: string[]; forceRefresh?: boolean }
  | { type: "LIST_FIELD_METADATA"; org: SalesforceOrg; objectName: string; forceRefresh?: boolean }
  | { type: "RUN_SOQL"; org: SalesforceOrg; soql: string; mode?: QueryMode }
  | { type: "CLEAR_QUERY_HISTORY_STORAGE" }
  | { type: "GET_RECORD"; org: SalesforceOrg; objectName: string; recordId: string }
  | { type: "UPDATE_RECORD"; org: SalesforceOrg; objectName: string; recordId: string; values: QueryResultRow }
  | { type: "DELETE_RECORD"; org: SalesforceOrg; objectName: string; recordId: string }
  | { type: "CREATE_RECORD"; org: SalesforceOrg; objectName: string; values: QueryResultRow }
  | { type: "OPEN_RECORD"; org: SalesforceOrg; objectName: string; recordId: string }
  | { type: "OPEN_OBJECT_LIST_VIEW"; org: SalesforceOrg; objectName: string }
  | { type: "OPEN_OBJECT_NEW"; org: SalesforceOrg; objectName: string }
  | { type: "LIST_METADATA_TYPES"; org: SalesforceOrg; forceRefresh?: boolean }
  | { type: "LIST_METADATA_COMPONENTS"; org: SalesforceOrg; metadataType: string; forceRefresh?: boolean }
  | { type: "RETRIEVE_CHANGE_SET_ZIP"; org: SalesforceOrg; packageName: string };

export type BackgroundResponse<T> =
  | { ok: true; data: T }
  | { ok: false; error: AppError };
