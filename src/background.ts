import {
  API_VERSION,
  type BackgroundRequest,
  type BackgroundResponse,
  type ChangeSetZipResponse,
  type FieldMetadataRow,
  type MetadataComponent,
  type MetadataComponentListResponse,
  type MetadataTypeSummary,
  type ObjectMetadataDetailPatch,
  type ObjectMetadataRow,
  type QueryMode,
  type QueryResponse,
  type QueryResultRow,
  type RecordMutationResponse,
  type SalesforceField,
  type SalesforceObjectSummary,
  type SalesforceOrg
} from "./types";

type SalesforceObjectsResponse = {
  sobjects: SalesforceObjectSummary[];
};

type SalesforceDescribeResponse = {
  label: string;
  name: string;
  custom: boolean;
  customSetting?: boolean;
  fields: SalesforceField[];
};

type SalesforceFieldDescribeResponse = {
  fields: SalesforceField[];
};

type SalesforceDescribeField = {
  name: string;
  sortable?: boolean;
};

type ObjectMetadataDetails = Partial<{
  fullName: string;
  description: string;
  deploymentStatus: string;
  enableActivities: string;
  enableBulkApi: string;
  enableEnhancedLookup: string;
  enableFeeds: string;
  enableHistory: string;
  enableReports: string;
  enableSearch: string;
  enableSharing: string;
  enableStreamingApi: string;
  externalSharingModel: string;
  lookupAutoComplete: string;
  masterLabel: string;
  sharingModel: string;
}>;

type FieldMetadataDetails = Partial<{
  fullName: string;
  defaultValue: string;
  displayFormat: string;
  externalId: string;
  formula: string;
  formulaTreatBlanksAs: string;
  label: string;
  required: string;
  trackHistory: string;
  type: string;
  unique: string;
}>;

type SalesforceSobjectDescribeResponse = {
  fields: SalesforceDescribeField[];
};

type RetrievalMethod = MetadataTypeSummary["retrievalMethod"];

type MetadataCatalogEntry = {
  xmlName: string;
  label: string;
  retrievalMethod: RetrievalMethod;
  sourceName: string;
  whereClause?: string;
};

type MetadataListItem = {
  id?: string;
  fullName: string;
  type?: string;
  detailType?: string;
};

type SalesforceQueryRecordsResponse = {
  done: boolean;
  nextRecordsUrl?: string;
  records: Record<string, unknown>[];
};

type RetrieveStatus = {
  done: boolean;
  state: string;
  status?: string;
  zipFile?: string;
  errorMessage?: string;
  problem?: string;
};

const SALESFORCE_HOST_PATTERNS = [
  ".lightning.force.com",
  ".my.salesforce.com",
  ".salesforce.com",
  ".force.com"
];

const METADATA_CACHE_TTL_MS = 10 * 60 * 1000;
const METADATA_CACHE_SCHEMA_VERSION = "v3";
const RETRIEVE_STATUS_POLL_INTERVAL_MS = 5000;
const RETRIEVE_STATUS_MAX_ATTEMPTS = 60;

const FOLDER_TYPE_BY_METADATA_TYPE: Record<string, string> = {
  Dashboard: "DashboardFolder",
  Document: "DocumentFolder",
  EmailTemplate: "EmailFolder",
  Report: "ReportFolder"
};

const DISPLAY_FIELD_CANDIDATES = ["DeveloperName", "Name", "MasterLabel", "Label", "Title"];
const DETAIL_FIELD_CANDIDATES = [
  "FolderName",
  "TableEnumOrId",
  "EntityDefinition.QualifiedApiName",
  "EntityDefinitionId",
  "QualifiedApiName",
  "NamespacePrefix",
  "Type"
];

const METADATA_CATALOG: MetadataCatalogEntry[] = [
  { xmlName: "Action", label: "Action", retrievalMethod: "Tooling", sourceName: "QuickActionDefinition" },
  { xmlName: "ActionLinkGroupTemplate", label: "Action Link Group Template", retrievalMethod: "Metadata", sourceName: "ActionLinkGroupTemplate" },
  { xmlName: "ApexClass", label: "Apex Class", retrievalMethod: "Metadata", sourceName: "ApexClass" },
  { xmlName: "SharingReason", label: "Apex Sharing Reason", retrievalMethod: "Metadata", sourceName: "SharingReason" },
  { xmlName: "ApexTrigger", label: "Apex Trigger", retrievalMethod: "Metadata", sourceName: "ApexTrigger" },
  { xmlName: "CustomApplication", label: "App", retrievalMethod: "Metadata", sourceName: "CustomApplication" },
  { xmlName: "ApprovalProcess", label: "Approval Process", retrievalMethod: "Metadata", sourceName: "ApprovalProcess" },
  { xmlName: "ContentAsset", label: "Asset File", retrievalMethod: "Metadata", sourceName: "ContentAsset" },
  { xmlName: "AssignmentRule", label: "Assignment Rule", retrievalMethod: "Tooling", sourceName: "AssignmentRule" },
  { xmlName: "AuthProvider", label: "Auth. Provider", retrievalMethod: "Metadata", sourceName: "AuthProvider" },
  { xmlName: "AutoResponseRule", label: "Auto-Response Rule", retrievalMethod: "Tooling", sourceName: "AutoResponseRule" },
  { xmlName: "WebLink", label: "Button or Link", retrievalMethod: "Tooling", sourceName: "WebLink" },
  { xmlName: "CorsWhitelistEntry", label: "CORS Whitelist Origin", retrievalMethod: "SOQL", sourceName: "CorsWhitelistEntry" },
  { xmlName: "CallCenter", label: "Call Center", retrievalMethod: "Metadata", sourceName: "CallCenter" },
  { xmlName: "ChatterExtension", label: "Chatter Extension", retrievalMethod: "Metadata", sourceName: "ChatterExtension" },
  { xmlName: "CompactLayout", label: "Compact Layout", retrievalMethod: "Tooling", sourceName: "CompactLayout" },
  { xmlName: "CspTrustedSiteTooling", label: "Content Security Policy Trusted Site", retrievalMethod: "Tooling", sourceName: "CspTrustedSite" },
  { xmlName: "CustomApplicationComponent", label: "Custom Console Component", retrievalMethod: "Metadata", sourceName: "CustomApplicationComponent" },
  { xmlName: "CustomField", label: "Custom Field", retrievalMethod: "Metadata", sourceName: "CustomField" },
  { xmlName: "ExternalString", label: "Custom Label", retrievalMethod: "Tooling", sourceName: "ExternalString" },
  { xmlName: "CustomMetadataType", label: "Custom Metadata Type", retrievalMethod: "Tooling", sourceName: "EntityDefinition", whereClause: "QualifiedApiName LIKE '%__mdt'" },
  { xmlName: "CustomObject", label: "Custom Object", retrievalMethod: "Metadata", sourceName: "CustomObject" },
  { xmlName: "ArticleType", label: "Article Type", retrievalMethod: "Tooling", sourceName: "EntityDefinition", whereClause: "QualifiedApiName LIKE '%__kav'" },
  { xmlName: "CustomPermission", label: "Custom Permission", retrievalMethod: "Metadata", sourceName: "CustomPermission" },
  { xmlName: "ReportType", label: "Custom Report Type", retrievalMethod: "Metadata", sourceName: "ReportType" },
  { xmlName: "CustomSetting", label: "Custom Setting", retrievalMethod: "Tooling", sourceName: "EntityDefinition", whereClause: "IsCustomSetting = true" },
  { xmlName: "Dashboard", label: "Dashboard", retrievalMethod: "SOQL", sourceName: "Dashboard" },
  { xmlName: "CleanDataService", label: "Data Service", retrievalMethod: "Tooling", sourceName: "CleanDataService" },
  { xmlName: "Document", label: "Document", retrievalMethod: "Tooling", sourceName: "Document" },
  { xmlName: "DuplicateRule", label: "Duplicate Rule", retrievalMethod: "Metadata", sourceName: "DuplicateRule" },
  { xmlName: "EmailTemplate", label: "Email Template", retrievalMethod: "SOQL", sourceName: "EmailTemplate" },
  { xmlName: "EntitlementTemplate", label: "Entitlement Template", retrievalMethod: "Metadata", sourceName: "EntitlementTemplate" },
  { xmlName: "EntitlementProcess", label: "Entitlement Process", retrievalMethod: "Metadata", sourceName: "EntitlementProcess" },
  { xmlName: "ExternalDataSource", label: "External Data Source", retrievalMethod: "SOQL", sourceName: "ExternalDataSource" },
  { xmlName: "ExternalServiceRegistration", label: "External Service Registration", retrievalMethod: "Tooling", sourceName: "ExternalServiceRegistration" },
  { xmlName: "CustomFeedFilter", label: "Feed Filter", retrievalMethod: "Metadata", sourceName: "CustomFeedFilter" },
  { xmlName: "FieldMapping", label: "Field Mapping", retrievalMethod: "Tooling", sourceName: "FieldMapping" },
  { xmlName: "FieldSet", label: "Field Set", retrievalMethod: "Tooling", sourceName: "FieldSet" },
  { xmlName: "FlowDefinition", label: "Flow Definition", retrievalMethod: "Tooling", sourceName: "FlowDefinition" },
  { xmlName: "Folder", label: "Folder", retrievalMethod: "SOQL", sourceName: "Folder" },
  { xmlName: "GlobalValueSet", label: "Global Value Set", retrievalMethod: "Metadata", sourceName: "GlobalValueSet" },
  { xmlName: "Group", label: "Group", retrievalMethod: "Metadata", sourceName: "Group" },
  { xmlName: "HomePageComponent", label: "Home Page Component", retrievalMethod: "Metadata", sourceName: "HomePageComponent" },
  { xmlName: "HomePageLayout", label: "Home Page Layout", retrievalMethod: "Metadata", sourceName: "HomePageLayout" },
  { xmlName: "Translations", label: "Language Translation", retrievalMethod: "Metadata", sourceName: "Translations" },
  { xmlName: "Letterhead", label: "Letterhead", retrievalMethod: "Metadata", sourceName: "Letterhead" },
  { xmlName: "CommunityTemplateDefinition", label: "Lightning Bolt Solution", retrievalMethod: "Tooling", sourceName: "CommunityTemplateDefinition" },
  { xmlName: "AuraDefinitionBundle", label: "Lightning Component Bundle", retrievalMethod: "Tooling", sourceName: "AuraDefinitionBundle" },
  { xmlName: "FlexiPage", label: "Lightning Page", retrievalMethod: "Tooling", sourceName: "FlexiPage" },
  { xmlName: "ListView", label: "List View", retrievalMethod: "Metadata", sourceName: "ListView" },
  { xmlName: "MatchingRule", label: "Matching Rule", retrievalMethod: "Metadata", sourceName: "MatchingRule" },
  { xmlName: "MilestoneType", label: "Milestone", retrievalMethod: "SOQL", sourceName: "MilestoneType" },
  { xmlName: "NamedCredential", label: "Named Credential", retrievalMethod: "SOQL", sourceName: "NamedCredential" },
  { xmlName: "Network", label: "Network", retrievalMethod: "SOQL", sourceName: "Network" },
  { xmlName: "Layout", label: "Page Layout", retrievalMethod: "Tooling", sourceName: "Layout" },
  { xmlName: "PathAssistant", label: "Path Assistant", retrievalMethod: "Tooling", sourceName: "PathAssistant" },
  { xmlName: "PermissionSet", label: "Permission Set", retrievalMethod: "Tooling", sourceName: "PermissionSet" },
  { xmlName: "PlatformCachePartition", label: "Platform Cache Partition", retrievalMethod: "Tooling", sourceName: "PlatformCachePartition" },
  { xmlName: "PostTemplate", label: "Post Template", retrievalMethod: "Metadata", sourceName: "PostTemplate" },
  { xmlName: "Queue", label: "Queue", retrievalMethod: "Metadata", sourceName: "Queue" },
  { xmlName: "RecordType", label: "Record Type", retrievalMethod: "SOQL", sourceName: "RecordType" },
  { xmlName: "RemoteSiteSetting", label: "Remote Site", retrievalMethod: "Metadata", sourceName: "RemoteSiteSetting" },
  { xmlName: "Report", label: "Report", retrievalMethod: "SOQL", sourceName: "Report" },
  { xmlName: "AnalyticSnapshot", label: "Reporting Snapshot", retrievalMethod: "Metadata", sourceName: "AnalyticSnapshot" },
  { xmlName: "UserRole", label: "Role", retrievalMethod: "SOQL", sourceName: "UserRole" },
  { xmlName: "Scontrol", label: "S-Control", retrievalMethod: "Tooling", sourceName: "Scontrol" },
  { xmlName: "SharingSet", label: "Sharing Set", retrievalMethod: "Metadata", sourceName: "SharingSet" },
  { xmlName: "SiteDotCom", label: "Site.com", retrievalMethod: "Metadata", sourceName: "SiteDotCom" },
  { xmlName: "StaticResource", label: "Static Resource", retrievalMethod: "Tooling", sourceName: "StaticResource" },
  { xmlName: "CustomTab", label: "Tab", retrievalMethod: "Metadata", sourceName: "CustomTab" },
  { xmlName: "TransactionSecurityPolicy", label: "Transaction Security Policy", retrievalMethod: "Tooling", sourceName: "TransactionSecurityPolicy" },
  { xmlName: "UserProvisioningConfig", label: "User Provisioning Config", retrievalMethod: "Tooling", sourceName: "UserProvisioningConfig" },
  { xmlName: "ValidationRule", label: "Validation Rule", retrievalMethod: "Tooling", sourceName: "ValidationRule" },
  { xmlName: "ApexComponent", label: "Visualforce Component", retrievalMethod: "Metadata", sourceName: "ApexComponent" },
  { xmlName: "ApexPage", label: "Visualforce Page", retrievalMethod: "Metadata", sourceName: "ApexPage" },
  { xmlName: "WorkflowAlert", label: "Workflow Email Alert", retrievalMethod: "Metadata", sourceName: "WorkflowAlert" },
  { xmlName: "WorkflowFieldUpdate", label: "Workflow Field Update", retrievalMethod: "Metadata", sourceName: "WorkflowFieldUpdate" },
  { xmlName: "WorkflowOutboundMessage", label: "Workflow Outbound Message", retrievalMethod: "Metadata", sourceName: "WorkflowOutboundMessage" },
  { xmlName: "WorkflowRule", label: "Workflow Rule", retrievalMethod: "Tooling", sourceName: "WorkflowRule" },
  { xmlName: "WorkflowTask", label: "Workflow Task", retrievalMethod: "Metadata", sourceName: "WorkflowTask" },
  { xmlName: "Community", label: "Zone", retrievalMethod: "Metadata", sourceName: "Community" }
];

chrome.runtime.onMessage.addListener(
  (request: BackgroundRequest, _sender, sendResponse: (response: BackgroundResponse<unknown>) => void) => {
    handleMessage(request)
      .then((data) => sendResponse({ ok: true, data }))
      .catch((error: unknown) => {
        sendResponse({
          ok: false,
          error: {
            message: error instanceof Error ? error.message : "Unexpected error.",
            detail: error instanceof Error ? error.stack : undefined
          }
        });
      });

    return true;
  }
);

async function handleMessage(request: BackgroundRequest): Promise<unknown> {
  switch (request.type) {
    case "OPEN_APP":
      return chrome.tabs.create({ url: chrome.runtime.getURL("index.html") });
    case "GET_ORG":
      return getCurrentOrg();
    case "LIST_OBJECTS":
      return listObjects(request.org);
    case "DESCRIBE_OBJECT":
      return describeObject(request.org, request.objectName);
    case "LIST_OBJECT_METADATA":
      return listObjectMetadata(request.org, Boolean(request.forceRefresh));
    case "LIST_OBJECT_METADATA_DETAILS":
      return listObjectMetadataDetails(request.org, request.objectNames, Boolean(request.forceRefresh));
    case "LIST_FIELD_METADATA":
      return listFieldMetadata(request.org, request.objectName, Boolean(request.forceRefresh));
    case "RUN_SOQL":
      return runSoql(request.org, request.soql, request.mode ?? "data");
    case "CLEAR_QUERY_HISTORY_STORAGE":
      return clearQueryHistoryStorage();
    case "GET_RECORD":
      return getRecord(request.org, request.objectName, request.recordId);
    case "UPDATE_RECORD":
      return updateRecord(request.org, request.objectName, request.recordId, request.values);
    case "DELETE_RECORD":
      return deleteRecord(request.org, request.objectName, request.recordId);
    case "CREATE_RECORD":
      return createRecord(request.org, request.objectName, request.values);
    case "OPEN_RECORD":
      return openRecord(request.org, request.objectName, request.recordId);
    case "OPEN_OBJECT_LIST_VIEW":
      return openObjectListView(request.org, request.objectName);
    case "OPEN_OBJECT_NEW":
      return openObjectNew(request.org, request.objectName);
    case "LIST_METADATA_TYPES":
      return listMetadataTypes(request.org, Boolean(request.forceRefresh));
    case "LIST_METADATA_COMPONENTS":
      return listMetadataComponents(request.org, request.metadataType, Boolean(request.forceRefresh));
    case "RETRIEVE_CHANGE_SET_ZIP":
      return retrieveChangeSetZip(request.org, request.packageName);
    default:
      throw new Error("Unsupported request.");
  }
}

async function getCurrentOrg(): Promise<SalesforceOrg> {
  const tabs = await chrome.tabs.query({ currentWindow: true });
  const activeSalesforceTab = tabs.find((tab) => tab.active && isSalesforceUrl(tab.url));
  const fallbackSalesforceTab = tabs.find((tab) => isSalesforceUrl(tab.url));
  const tab = activeSalesforceTab ?? fallbackSalesforceTab;

  if (!tab?.id || !tab.url) {
    throw new Error("Salesforce tab was not found. Open a logged-in Salesforce page and try again.");
  }

  const url = new URL(tab.url);
  const webOrigin = url.origin;
  const apiOrigin = toApiOrigin(url);
  const sid = await getSessionId(webOrigin, apiOrigin);

  await fetchSalesforce(apiOrigin, sid, `/services/data/${API_VERSION}/`);

  return {
    tabId: tab.id,
    tabTitle: tab.title ?? url.hostname,
    webOrigin,
    apiOrigin,
    hostname: url.hostname,
    apiVersion: API_VERSION
  };
}

async function listObjects(org: SalesforceOrg): Promise<SalesforceObjectSummary[]> {
  const sid = await getSessionId(org.webOrigin, org.apiOrigin);
  const data = await fetchSalesforce<SalesforceObjectsResponse>(org.apiOrigin, sid, `/services/data/${org.apiVersion}/sobjects`);

  return data.sobjects
    .filter((object) => object.queryable)
    .sort((a, b) => a.name.localeCompare(b.name, "en") || a.label.localeCompare(b.label, "ja"));
}

async function describeObject(org: SalesforceOrg, objectName: string): Promise<SalesforceField[]> {
  const sid = await getSessionId(org.webOrigin, org.apiOrigin);
  const data = await fetchSalesforce<SalesforceDescribeResponse>(
    org.apiOrigin,
    sid,
    `/services/data/${org.apiVersion}/sobjects/${encodeURIComponent(objectName)}/describe`
  );

  return data.fields.sort((a, b) => a.label.localeCompare(b.label, "ja"));
}

async function listObjectMetadata(org: SalesforceOrg, forceRefresh: boolean): Promise<ObjectMetadataRow[]> {
  const cacheKey = makeMetadataCacheKey(org, "object-metadata-base:v2");
  if (!forceRefresh) {
    const cached = await readCache<ObjectMetadataRow[]>(cacheKey);
    if (cached) {
      return cached;
    }
  }

  const sid = await getSessionId(org.webOrigin, org.apiOrigin);
  const objectsResponse = await fetchSalesforce<SalesforceObjectsResponse>(org.apiOrigin, sid, `/services/data/${org.apiVersion}/sobjects`);
  const objects = objectsResponse.sobjects
    .filter((object) => !object.deprecatedAndHidden)
    .sort((a, b) => a.name.localeCompare(b.name, "en") || a.label.localeCompare(b.label, "ja"));
  const entityDetails = await listEntityDefinitionDetails(org, sid, objects.map((object) => object.name));

  const rows = objects.map((object) => {
    const entity = entityDetails.get(object.name);
    return {
      type: getObjectType(object, entity),
      label: object.label,
      apiName: formatMetadataValue(entity?.QualifiedApiName) || object.name,
      description: "",
      enableReports: null,
      trackActivities: null,
      allowSharing: null,
      allowBulkApi: null,
      allowStreamingApi: null,
      enableHistory: null,
      allowSearch: toNullableBoolean(object.searchable),
      enableEnhancedLookup: null,
      enableLookupAutoComplete: null
    } satisfies ObjectMetadataRow;
  });

  await writeCache(cacheKey, rows);
  return rows;
}

async function listObjectMetadataDetails(
  org: SalesforceOrg,
  objectNames: string[],
  forceRefresh: boolean
): Promise<ObjectMetadataDetailPatch[]> {
  const normalizedObjectNames = Array.from(new Set(objectNames.map((name) => name.trim()).filter(Boolean))).slice(0, 100);
  const cacheKey = makeMetadataCacheKey(org, `object-metadata-details:v2:${normalizedObjectNames.join(",")}`);
  if (!forceRefresh) {
    const cached = await readCache<ObjectMetadataDetailPatch[]>(cacheKey);
    if (cached) {
      return cached;
    }
  }
  if (normalizedObjectNames.length === 0) {
    return [];
  }

  const sid = await getSessionId(org.webOrigin, org.apiOrigin);
  const customObjectMetadata = await readCustomObjectMetadata(org, sid, normalizedObjectNames);
  const rows = normalizedObjectNames.map((objectName) => {
    const metadata = customObjectMetadata.objects.get(objectName);
    return {
      apiName: objectName,
      description: metadata?.description ?? "",
      enableReports: parseNullableBoolean(metadata?.enableReports),
      trackActivities: parseNullableBoolean(metadata?.enableActivities),
      allowSharing: parseNullableBoolean(metadata?.enableSharing ?? metadata?.sharingModel ?? metadata?.externalSharingModel),
      allowBulkApi: parseNullableBoolean(metadata?.enableBulkApi),
      allowStreamingApi: parseNullableBoolean(metadata?.enableStreamingApi),
      enableHistory: parseNullableBoolean(metadata?.enableHistory),
      allowSearch: parseNullableBoolean(metadata?.enableSearch),
      enableEnhancedLookup: parseNullableBoolean(metadata?.enableEnhancedLookup),
      enableLookupAutoComplete: parseNullableBoolean(metadata?.lookupAutoComplete)
    } satisfies ObjectMetadataDetailPatch;
  });

  await writeCache(cacheKey, rows);
  return rows;
}

async function listFieldMetadata(org: SalesforceOrg, objectName: string, forceRefresh: boolean): Promise<FieldMetadataRow[]> {
  const normalizedObjectName = objectName.trim();
  if (!normalizedObjectName) {
    throw new Error("Object name is required.");
  }

  const cacheKey = makeMetadataCacheKey(org, `field-metadata:${normalizedObjectName}`);
  if (!forceRefresh) {
    const cached = await readCache<FieldMetadataRow[]>(cacheKey);
    if (cached) {
      return cached;
    }
  }

  const sid = await getSessionId(org.webOrigin, org.apiOrigin);
  const describe = await fetchSalesforce<SalesforceDescribeResponse>(
    org.apiOrigin,
    sid,
    `/services/data/${org.apiVersion}/sobjects/${encodeURIComponent(normalizedObjectName)}/describe`
  );
  const fieldDefinitions = await listFieldDefinitionDetails(org, sid, normalizedObjectName);
  const customObjectMetadata = await readCustomObjectMetadata(org, sid, [normalizedObjectName]);
  const metadataByFieldName = customObjectMetadata.fields.get(normalizedObjectName) ?? new Map<string, FieldMetadataDetails>();

  const rows = describe.fields
    .sort((a, b) => a.label.localeCompare(b.label, "ja") || a.name.localeCompare(b.name, "en"))
    .map((field) => {
      const definition = fieldDefinitions.get(field.name);
      const metadata = metadataByFieldName.get(field.name);
      return {
        label: field.label,
        apiName: field.name,
        dataType: formatMetadataValue(definition?.DataType) || field.type,
        length: formatFieldLength(field, definition),
        required: typeof field.nillable === "boolean" ? !field.nillable : parseNullableBoolean(metadata?.required),
        externalId: toNullableBoolean(field.externalId) ?? parseNullableBoolean(metadata?.externalId),
        unique: toNullableBoolean(field.unique) ?? parseNullableBoolean(metadata?.unique),
        picklistValues: formatPicklistValues(field),
        defaultValue: formatDefaultValue(field, metadata),
        autoNumberFormat: metadata?.displayFormat ?? "",
        historyTracking: parseNullableBoolean(metadata?.trackHistory) ?? toNullableBoolean(definition?.IsFieldHistoryTracked),
        formula: field.calculatedFormula ?? metadata?.formula ?? "",
        formulaTreatBlanksAs: metadata?.formulaTreatBlanksAs ?? ""
      } satisfies FieldMetadataRow;
    });

  await writeCache(cacheKey, rows);
  return rows;
}

async function runSoql(org: SalesforceOrg, soql: string, mode: QueryMode): Promise<QueryResponse> {
  const sid = await getSessionId(org.webOrigin, org.apiOrigin);
  const queryPath = mode === "tooling" ? "tooling/query" : "query";
  const path = `/services/data/${org.apiVersion}/${queryPath}?q=${encodeURIComponent(soql)}`;
  return fetchSalesforce<QueryResponse>(org.apiOrigin, sid, path);
}

async function listEntityDefinitionDetails(
  org: SalesforceOrg,
  sid: string,
  objectNames: string[]
): Promise<Map<string, Record<string, string | boolean | number>>> {
  const fields = await describeToolingFields(org, sid, "EntityDefinition");
  const selectedFields = selectExistingFields(fields, [
    "DurableId",
    "QualifiedApiName",
    "DeveloperName",
    "Label",
    "NamespacePrefix",
    "KeyPrefix",
    "IsCustomSetting"
  ]);
  if (!selectedFields.includes("QualifiedApiName")) {
    return new Map();
  }
  const uniqueObjectNames = Array.from(new Set(objectNames.filter(Boolean)));
  if (uniqueObjectNames.length === 0) {
    return new Map();
  }

  const result = new Map<string, Record<string, string | boolean | number>>();
  try {
    for (const chunk of chunkArray(uniqueObjectNames, 100)) {
      const names = chunk.map((name) => `'${escapeSoqlString(name)}'`).join(", ");
      const records = await queryToolingAll(
        org,
        sid,
        `SELECT ${selectedFields.join(", ")} FROM EntityDefinition WHERE QualifiedApiName IN (${names}) ORDER BY QualifiedApiName`
      );
      for (const record of records) {
        result.set(String(record.QualifiedApiName), record as Record<string, string | boolean | number>);
      }
    }
    return result;
  } catch {
    return new Map();
  }
}

async function listFieldDefinitionDetails(org: SalesforceOrg, sid: string, objectName: string): Promise<Map<string, Record<string, string | boolean | number>>> {
  const fields = await describeToolingFields(org, sid, "FieldDefinition");
  const selectedFields = selectExistingFields(fields, [
    "DurableId",
    "QualifiedApiName",
    "Label",
    "DataType",
    "Length",
    "Precision",
    "Scale",
    "IsNillable",
    "IsCalculated",
    "IsFieldHistoryTracked"
  ]);
  if (!selectedFields.includes("QualifiedApiName")) {
    return new Map();
  }

  try {
    const soql = `SELECT ${selectedFields.join(", ")} FROM FieldDefinition WHERE EntityDefinition.QualifiedApiName = '${escapeSoqlString(objectName)}' ORDER BY QualifiedApiName`;
    const records = await queryToolingAll(org, sid, soql);
    return new Map(records.map((record) => [String(record.QualifiedApiName), record as Record<string, string | boolean | number>]));
  } catch {
    return new Map();
  }
}

async function describeToolingFields(org: SalesforceOrg, sid: string, objectName: string): Promise<Map<string, SalesforceDescribeField>> {
  try {
    const describe = await fetchSalesforce<SalesforceSobjectDescribeResponse>(
      org.apiOrigin,
      sid,
      `/services/data/${org.apiVersion}/tooling/sobjects/${encodeURIComponent(objectName)}/describe`
    );
    return new Map(describe.fields.map((field) => [field.name, field]));
  } catch {
    return new Map();
  }
}

function selectExistingFields(fields: Map<string, SalesforceDescribeField>, candidates: string[]): string[] {
  return candidates.filter((field) => canSelectField(fields, field));
}

async function queryToolingAll(org: SalesforceOrg, sid: string, soql: string): Promise<Record<string, unknown>[]> {
  return fetchQueryRecords(
    org.apiOrigin,
    sid,
    `/services/data/${org.apiVersion}/tooling/query?q=${encodeURIComponent(soql)}`
  );
}

async function readCustomObjectMetadata(
  org: SalesforceOrg,
  sid: string,
  objectNames: string[]
): Promise<{ objects: Map<string, ObjectMetadataDetails>; fields: Map<string, Map<string, FieldMetadataDetails>> }> {
  const version = normalizeMetadataVersion(org.apiVersion);
  const objects = new Map<string, ObjectMetadataDetails>();
  const fields = new Map<string, Map<string, FieldMetadataDetails>>();
  const uniqueObjectNames = Array.from(new Set(objectNames.filter(Boolean)));

  for (const chunk of chunkArray(uniqueObjectNames, 10)) {
    try {
      const xml = await fetchMetadataSoap(
        org.apiOrigin,
        sid,
        version,
        `<readMetadata xmlns="http://soap.sforce.com/2006/04/metadata"><type>CustomObject</type>${chunk.map((name) => `<fullNames>${escapeXml(name)}</fullNames>`).join("")}</readMetadata>`
      );
      mergeCustomObjectMetadata(xml, objects, fields);
    } catch {
      // Metadata API details are additive; keep REST/Tooling data if this org cannot read a chunk.
    }
  }

  return { objects, fields };
}

function mergeCustomObjectMetadata(
  xml: string,
  objects: Map<string, ObjectMetadataDetails>,
  fields: Map<string, Map<string, FieldMetadataDetails>>
): void {
  for (const block of extractXmlBlocks(xml, "records")) {
    const objectOnlyBlock = removeXmlBlocks(block, "fields");
    const objectName = extractXmlTag(objectOnlyBlock, "fullName");
    if (!objectName) {
      continue;
    }
    objects.set(objectName, {
      fullName: objectName,
      description: extractXmlTag(objectOnlyBlock, "description") || undefined,
      deploymentStatus: extractXmlTag(objectOnlyBlock, "deploymentStatus") || undefined,
      enableActivities: extractXmlTag(objectOnlyBlock, "enableActivities") || undefined,
      enableBulkApi: extractXmlTag(objectOnlyBlock, "enableBulkApi") || undefined,
      enableEnhancedLookup: extractXmlTag(objectOnlyBlock, "enableEnhancedLookup") || undefined,
      enableFeeds: extractXmlTag(objectOnlyBlock, "enableFeeds") || undefined,
      enableHistory: extractXmlTag(objectOnlyBlock, "enableHistory") || undefined,
      enableReports: extractXmlTag(objectOnlyBlock, "enableReports") || undefined,
      enableSearch: extractXmlTag(objectOnlyBlock, "enableSearch") || undefined,
      enableSharing: extractXmlTag(objectOnlyBlock, "enableSharing") || undefined,
      enableStreamingApi: extractXmlTag(objectOnlyBlock, "enableStreamingApi") || undefined,
      externalSharingModel: extractXmlTag(objectOnlyBlock, "externalSharingModel") || undefined,
      lookupAutoComplete: extractXmlTag(objectOnlyBlock, "lookupAutoComplete") || undefined,
      masterLabel: extractXmlTag(objectOnlyBlock, "masterLabel") || undefined,
      sharingModel: extractXmlTag(objectOnlyBlock, "sharingModel") || undefined
    });

    const fieldMap = fields.get(objectName) ?? new Map<string, FieldMetadataDetails>();
    for (const fieldBlock of extractXmlBlocks(block, "fields")) {
      const fieldName = extractXmlTag(fieldBlock, "fullName");
      if (!fieldName) {
        continue;
      }
      fieldMap.set(fieldName, {
        fullName: fieldName,
        defaultValue: extractXmlTag(fieldBlock, "defaultValue") || undefined,
        displayFormat: extractXmlTag(fieldBlock, "displayFormat") || undefined,
        externalId: extractXmlTag(fieldBlock, "externalId") || undefined,
        formula: extractXmlTag(fieldBlock, "formula") || undefined,
        formulaTreatBlanksAs: extractXmlTag(fieldBlock, "formulaTreatBlanksAs") || undefined,
        label: extractXmlTag(fieldBlock, "label") || undefined,
        required: extractXmlTag(fieldBlock, "required") || undefined,
        trackHistory: extractXmlTag(fieldBlock, "trackHistory") || undefined,
        type: extractXmlTag(fieldBlock, "type") || undefined,
        unique: extractXmlTag(fieldBlock, "unique") || undefined
      });
    }
    fields.set(objectName, fieldMap);
  }
}

async function clearQueryHistoryStorage(): Promise<{ removed: number }> {
  const result = await chrome.storage.local.get(null);
  const historyKeys = Object.keys(result).filter((key) => key.startsWith("soqlHistory:"));
  if (historyKeys.length > 0) {
    await chrome.storage.local.remove(historyKeys);
  }
  return { removed: historyKeys.length };
}

async function getRecord(org: SalesforceOrg, objectName: string, recordId: string): Promise<QueryResultRow> {
  const sid = await getSessionId(org.webOrigin, org.apiOrigin);
  return fetchSalesforce<QueryResultRow>(
    org.apiOrigin,
    sid,
    `/services/data/${org.apiVersion}/sobjects/${encodeURIComponent(objectName)}/${encodeURIComponent(recordId)}`
  );
}

async function updateRecord(
  org: SalesforceOrg,
  objectName: string,
  recordId: string,
  values: QueryResultRow
): Promise<RecordMutationResponse> {
  const sid = await getSessionId(org.webOrigin, org.apiOrigin);
  await fetchSalesforceNoContent(
    org.apiOrigin,
    sid,
    `/services/data/${org.apiVersion}/sobjects/${encodeURIComponent(objectName)}/${encodeURIComponent(recordId)}`,
    "PATCH",
    values
  );
  return { success: true, id: recordId };
}

async function deleteRecord(org: SalesforceOrg, objectName: string, recordId: string): Promise<RecordMutationResponse> {
  const sid = await getSessionId(org.webOrigin, org.apiOrigin);
  await fetchSalesforceNoContent(
    org.apiOrigin,
    sid,
    `/services/data/${org.apiVersion}/sobjects/${encodeURIComponent(objectName)}/${encodeURIComponent(recordId)}`,
    "DELETE"
  );
  return { success: true, id: recordId };
}

async function createRecord(org: SalesforceOrg, objectName: string, values: QueryResultRow): Promise<RecordMutationResponse> {
  const sid = await getSessionId(org.webOrigin, org.apiOrigin);
  return fetchSalesforce<RecordMutationResponse>(
    org.apiOrigin,
    sid,
    `/services/data/${org.apiVersion}/sobjects/${encodeURIComponent(objectName)}`,
    "POST",
    values
  );
}

async function openRecord(org: SalesforceOrg, objectName: string, recordId: string): Promise<chrome.tabs.Tab> {
  return chrome.tabs.create({
    url: `${org.webOrigin}/lightning/r/${encodeURIComponent(objectName)}/${encodeURIComponent(recordId)}/view`
  });
}

async function openObjectListView(org: SalesforceOrg, objectName: string): Promise<chrome.tabs.Tab> {
  return chrome.tabs.create({
    url: `${org.webOrigin}/lightning/o/${encodeURIComponent(objectName)}/list?filterName=Recent`
  });
}

async function openObjectNew(org: SalesforceOrg, objectName: string): Promise<chrome.tabs.Tab> {
  return chrome.tabs.create({
    url: `${org.webOrigin}/lightning/o/${encodeURIComponent(objectName)}/new`
  });
}

async function listMetadataTypes(_org: SalesforceOrg, _forceRefresh: boolean): Promise<MetadataTypeSummary[]> {
  return METADATA_CATALOG
    .map((entry) => ({
      xmlName: entry.xmlName,
      label: entry.label,
      childXmlNames: [],
      inFolder: Boolean(FOLDER_TYPE_BY_METADATA_TYPE[entry.sourceName]),
      retrievalMethod: entry.retrievalMethod,
      sourceName: entry.sourceName
    }))
    .sort((a, b) => a.label.localeCompare(b.label, "ja") || a.xmlName.localeCompare(b.xmlName));
}

async function listMetadataComponents(org: SalesforceOrg, metadataType: string, forceRefresh: boolean): Promise<MetadataComponentListResponse> {
  const catalogEntry = findCatalogEntry(metadataType);
  if (!catalogEntry) {
    throw new Error(`Metadata type is not configured: ${metadataType}`);
  }

  const cacheKey = makeMetadataCacheKey(org, `components:${catalogEntry.xmlName}:${catalogEntry.retrievalMethod}:${catalogEntry.sourceName}:${catalogEntry.whereClause ?? ""}`);
  if (!forceRefresh) {
    const cached = await readCache<MetadataComponentListResponse>(cacheKey);
    if (cached) {
      return cached;
    }
  }

  const sid = await getSessionId(org.webOrigin, org.apiOrigin);
  const version = normalizeMetadataVersion(org.apiVersion);
  let response: MetadataComponentListResponse;

  try {
    const items = await listCatalogItems(org, sid, version, catalogEntry);
    response = {
      components: normalizeMetadataComponents(catalogEntry.xmlName, catalogEntry.sourceName, items)
    };
  } catch (error) {
    const unavailableMessage = getUnavailableMessage(error, catalogEntry);
    if (!unavailableMessage) {
      throw error;
    }
    response = { components: [], unavailableMessage };
  }

  await writeCache(cacheKey, response);
  return response;
}

async function retrieveChangeSetZip(org: SalesforceOrg, packageName: string): Promise<ChangeSetZipResponse> {
  const normalizedPackageName = packageName.trim();
  if (!normalizedPackageName) {
    throw new Error("Change set name was not found.");
  }

  const sid = await getSessionId(org.webOrigin, org.apiOrigin);
  const version = normalizeMetadataVersion(org.apiVersion);
  const retrieveXml = await fetchMetadataSoap(
    org.apiOrigin,
    sid,
    version,
    `<retrieve xmlns="http://soap.sforce.com/2006/04/metadata"><retrieveRequest><apiVersion>${escapeXml(version)}</apiVersion><packageNames>${escapeXml(normalizedPackageName)}</packageNames><singlePackage>1</singlePackage></retrieveRequest></retrieve>`
  );
  const asyncProcessId = extractXmlTag(retrieveXml, "id");
  if (!asyncProcessId) {
    throw new Error("Metadata retrieve did not return an async process ID.");
  }

  await waitForRetrieveStatus(org.apiOrigin, sid, version, asyncProcessId);
  const status = await fetchRetrieveStatus(org.apiOrigin, sid, version, asyncProcessId, true);
  assertRetrieveStatusSucceeded(status);
  const zipFile = status.zipFile?.trim();
  if (!zipFile) {
    throw new Error("Metadata retrieve completed, but no zip file was returned.");
  }

  const filename = `${sanitizeFilename(normalizedPackageName)}.zip`;
  const downloadId = await downloadBase64Zip(zipFile, filename);
  return { filename, downloadId };
}

async function downloadBase64Zip(base64Zip: string, filename: string): Promise<number> {
  const downloadId = await chrome.downloads.download({
    url: `data:application/zip;base64,${base64Zip}`,
    filename,
    saveAs: true,
    conflictAction: "uniquify"
  });

  if (typeof downloadId !== "number") {
    throw new Error("Chrome download did not return a download ID.");
  }

  return downloadId;
}

async function waitForRetrieveStatus(apiOrigin: string, sid: string, version: string, asyncProcessId: string): Promise<RetrieveStatus> {
  for (let attempt = 1; attempt <= RETRIEVE_STATUS_MAX_ATTEMPTS; attempt += 1) {
    const status = await fetchRetrieveStatus(apiOrigin, sid, version, asyncProcessId, false);
    assertRetrieveStatusSucceeded(status);

    if (status.done) {
      return status;
    }

    await delay(RETRIEVE_STATUS_POLL_INTERVAL_MS);
  }

  throw new Error("Metadata retrieve did not finish before the timeout.");
}

async function fetchRetrieveStatus(
  apiOrigin: string,
  sid: string,
  version: string,
  asyncProcessId: string,
  includeZip: boolean
): Promise<RetrieveStatus> {
  const xml = await fetchMetadataSoap(
    apiOrigin,
    sid,
    version,
    `<checkRetrieveStatus xmlns="http://soap.sforce.com/2006/04/metadata"><asyncProcessId>${escapeXml(asyncProcessId)}</asyncProcessId><includeZip>${includeZip ? "true" : "false"}</includeZip></checkRetrieveStatus>`
  );
  return parseRetrieveStatus(xml);
}

function assertRetrieveStatusSucceeded(status: RetrieveStatus): void {
  if (status.state === "Error") {
    throw new Error(`Metadata retrieve failed: ${status.errorMessage || status.problem || status.status || "Unknown error."}`);
  }
}

function parseRetrieveStatus(xml: string): RetrieveStatus {
  return {
    done: /^true$/i.test(extractXmlTag(xml, "done")),
    state: extractXmlTag(xml, "state"),
    status: extractXmlTag(xml, "status") || undefined,
    zipFile: extractXmlTag(xml, "zipFile") || undefined,
    errorMessage: extractXmlTag(xml, "errorMessage") || undefined,
    problem: extractXmlTag(xml, "problem") || undefined
  };
}

function getObjectType(object: SalesforceObjectSummary, entity?: Record<string, string | boolean | number>): string {
  if (object.customSetting || entity?.IsCustomSetting === true) {
    return "Custom Setting";
  }
  if (object.name.endsWith("__mdt")) {
    return "Custom Metadata";
  }
  return object.custom ? "Custom" : "Standard";
}

function parseNullableBoolean(value: unknown): boolean | null {
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value !== "string") {
    return null;
  }
  if (/^true$/i.test(value.trim())) {
    return true;
  }
  if (/^false$/i.test(value.trim())) {
    return false;
  }
  return null;
}

function toNullableBoolean(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

function formatFieldLength(field: SalesforceField, definition?: Record<string, string | boolean | number>): string {
  const definitionLength = toOptionalNumber(definition?.Length);
  const definitionPrecision = toOptionalNumber(definition?.Precision);
  const definitionScale = toOptionalNumber(definition?.Scale);

  if (typeof field.length === "number" && field.length > 0) {
    return String(field.length);
  }
  if (definitionLength !== undefined && definitionLength > 0) {
    return String(definitionLength);
  }
  if (typeof field.precision === "number" && field.precision > 0) {
    return typeof field.scale === "number" && field.scale > 0 ? `${field.precision}.${field.scale}` : String(field.precision);
  }
  if (definitionPrecision !== undefined && definitionPrecision > 0) {
    return definitionScale !== undefined && definitionScale > 0 ? `${definitionPrecision}.${definitionScale}` : String(definitionPrecision);
  }
  return "";
}

function toOptionalNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function formatPicklistValues(field: SalesforceField): string {
  return (field.picklistValues ?? [])
    .filter((value) => value.active !== false)
    .map((value) => value.value || value.label || "")
    .filter(Boolean)
    .join("; ");
}

function formatDefaultValue(field: SalesforceField, metadata?: FieldMetadataDetails): string {
  if (field.defaultValue !== undefined && field.defaultValue !== null) {
    return formatMetadataValue(field.defaultValue);
  }
  return metadata?.defaultValue ?? field.defaultValueFormula ?? "";
}

function formatMetadataValue(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (value === null || value === undefined) {
    return "";
  }
  return JSON.stringify(value);
}

function escapeSoqlString(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll("'", "\\'");
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

async function listCatalogItems(
  org: SalesforceOrg,
  sid: string,
  version: string,
  catalogEntry: MetadataCatalogEntry
): Promise<MetadataListItem[]> {
  if (catalogEntry.retrievalMethod === "Metadata") {
    return FOLDER_TYPE_BY_METADATA_TYPE[catalogEntry.sourceName]
      ? listFolderMetadata(org.apiOrigin, sid, version, catalogEntry.sourceName)
      : listSingleMetadataType(org.apiOrigin, sid, version, catalogEntry.sourceName);
  }

  return listQueryBackedComponents(org, sid, catalogEntry);
}

async function listQueryBackedComponents(
  org: SalesforceOrg,
  sid: string,
  catalogEntry: MetadataCatalogEntry
): Promise<MetadataListItem[]> {
  const tooling = catalogEntry.retrievalMethod === "Tooling";
  const describePath = tooling
    ? `/services/data/${org.apiVersion}/tooling/sobjects/${encodeURIComponent(catalogEntry.sourceName)}/describe`
    : `/services/data/${org.apiVersion}/sobjects/${encodeURIComponent(catalogEntry.sourceName)}/describe`;
  const describe = await fetchSalesforce<SalesforceSobjectDescribeResponse>(org.apiOrigin, sid, describePath);
  const fields = new Map(describe.fields.map((field) => [field.name, field]));
  const selectedFields = buildQueryFields(fields);
  const displayField = DISPLAY_FIELD_CANDIDATES.find((field) => selectedFields.includes(field)) ?? "Id";
  const orderBy = fields.get(displayField)?.sortable ? ` ORDER BY ${displayField}` : "";
  const whereClause = catalogEntry.whereClause ? ` WHERE ${catalogEntry.whereClause}` : "";
  const soql = `SELECT ${selectedFields.join(", ")} FROM ${catalogEntry.sourceName}${whereClause}${orderBy} LIMIT 2000`;
  const pathPrefix = tooling ? `/services/data/${org.apiVersion}/tooling/query` : `/services/data/${org.apiVersion}/query`;
  const records = await fetchQueryRecords(org.apiOrigin, sid, `${pathPrefix}?q=${encodeURIComponent(soql)}`);

  return records
    .map((record) => recordToMetadataListItem(record, catalogEntry.sourceName, selectedFields))
    .filter((item): item is MetadataListItem => Boolean(item));
}

function buildQueryFields(fields: Map<string, SalesforceDescribeField>): string[] {
  const selected = new Set<string>(["Id"]);

  for (const fieldName of [...DISPLAY_FIELD_CANDIDATES, ...DETAIL_FIELD_CANDIDATES]) {
    if (canSelectField(fields, fieldName)) {
      selected.add(fieldName);
    }
  }

  return Array.from(selected);
}

function canSelectField(fields: Map<string, SalesforceDescribeField>, fieldName: string): boolean {
  if (!fieldName.includes(".")) {
    return fields.has(fieldName);
  }

  const relationshipName = fieldName.split(".")[0];
  return fields.has(relationshipName) || fields.has(`${relationshipName}Id`);
}

async function fetchQueryRecords(apiOrigin: string, sid: string, initialPath: string): Promise<Record<string, unknown>[]> {
  const records: Record<string, unknown>[] = [];
  let path: string | undefined = initialPath;

  while (path) {
    const currentPath = path;
    const result: SalesforceQueryRecordsResponse = await fetchSalesforce<SalesforceQueryRecordsResponse>(apiOrigin, sid, currentPath);
    records.push(...result.records);
    path = result.done ? undefined : result.nextRecordsUrl;
  }

  return records;
}

function recordToMetadataListItem(
  record: Record<string, unknown>,
  sourceName: string,
  selectedFields: string[]
): MetadataListItem | null {
  const id = getRecordStringValue(record, "Id");
  const fullName = firstRecordStringValue(record, DISPLAY_FIELD_CANDIDATES.filter((field) => selectedFields.includes(field))) ?? id;
  if (!fullName) {
    return null;
  }

  const detailValues = DETAIL_FIELD_CANDIDATES
    .filter((field) => selectedFields.includes(field))
    .map((field) => getRecordStringValue(record, field))
    .filter((value): value is string => Boolean(value));

  return {
    id,
    fullName,
    type: sourceName,
    detailType: Array.from(new Set(detailValues)).join(" / ") || undefined
  };
}

function firstRecordStringValue(record: Record<string, unknown>, fieldNames: string[]): string | undefined {
  for (const fieldName of fieldNames) {
    const value = getRecordStringValue(record, fieldName);
    if (value) {
      return value;
    }
  }
  return undefined;
}

function getRecordStringValue(record: Record<string, unknown>, fieldName: string): string | undefined {
  const value = fieldName.split(".").reduce<unknown>((current, segment) => {
    if (current && typeof current === "object" && segment in current) {
      return (current as Record<string, unknown>)[segment];
    }
    return undefined;
  }, record);

  if (typeof value === "string") {
    return value.trim() || undefined;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return undefined;
}

async function listFolderMetadata(apiOrigin: string, sid: string, version: string, metadataType: string): Promise<MetadataListItem[]> {
  const folderType = FOLDER_TYPE_BY_METADATA_TYPE[metadataType];
  if (!folderType) {
    return listSingleMetadataType(apiOrigin, sid, version, metadataType);
  }

  const folders = await listSingleMetadataType(apiOrigin, sid, version, folderType);
  const results: MetadataListItem[] = [];

  for (const folder of folders) {
    const folderItems = await listSingleMetadataType(apiOrigin, sid, version, metadataType, folder.fullName);
    results.push(...folderItems);
  }

  return results;
}

async function listSingleMetadataType(
  apiOrigin: string,
  sid: string,
  version: string,
  metadataType: string,
  folder?: string
): Promise<MetadataListItem[]> {
  const folderXml = folder ? `<folder>${escapeXml(folder)}</folder>` : "";
  const xml = await fetchMetadataSoap(
    apiOrigin,
    sid,
    version,
    `<listMetadata xmlns="http://soap.sforce.com/2006/04/metadata"><queries><type>${escapeXml(metadataType)}</type>${folderXml}</queries><asOfVersion>${escapeXml(version)}</asOfVersion></listMetadata>`
  );

  return parseListMetadata(xml);
}

async function fetchSalesforce<T>(
  apiOrigin: string,
  sid: string,
  path: string,
  method = "GET",
  body?: unknown
): Promise<T> {
  const response = await fetch(`${apiOrigin}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${sid}`,
      Accept: "application/json",
      ...(body === undefined ? {} : { "Content-Type": "application/json" })
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Salesforce API error: ${response.status} ${response.statusText}${body ? ` - ${summarizeApiError(body)}` : ""}`);
  }

  return response.json() as Promise<T>;
}

async function fetchSalesforceNoContent(
  apiOrigin: string,
  sid: string,
  path: string,
  method: "PATCH" | "DELETE",
  body?: unknown
): Promise<void> {
  const response = await fetch(`${apiOrigin}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${sid}`,
      Accept: "application/json",
      ...(body === undefined ? {} : { "Content-Type": "application/json" })
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Salesforce API error: ${response.status} ${response.statusText}${text ? ` - ${summarizeApiError(text)}` : ""}`);
  }
}

async function fetchMetadataSoap(apiOrigin: string, sid: string, version: string, body: string): Promise<string> {
  const response = await fetch(`${apiOrigin}/services/Soap/m/${version}`, {
    method: "POST",
    headers: {
      "Content-Type": "text/xml; charset=UTF-8",
      SOAPAction: "\"\""
    },
    body: `<?xml version="1.0" encoding="UTF-8"?>
<env:Envelope xmlns:env="http://schemas.xmlsoap.org/soap/envelope/">
  <env:Header>
    <SessionHeader xmlns="http://soap.sforce.com/2006/04/metadata">
      <sessionId>${escapeXml(sid)}</sessionId>
    </SessionHeader>
  </env:Header>
  <env:Body>${body}</env:Body>
</env:Envelope>`
  });

  const text = await response.text();
  if (!response.ok || /<faultstring>/i.test(text)) {
    throw new Error(`Salesforce Metadata API error: ${response.status} ${response.statusText}${text ? ` - ${extractXmlTag(text, "faultstring") || text}` : ""}`);
  }

  return text;
}

async function getSessionId(webOrigin: string, apiOrigin: string): Promise<string> {
  const candidateUrls = Array.from(new Set([apiOrigin, webOrigin]));

  for (const url of candidateUrls) {
    const cookie = await chrome.cookies.get({ url, name: "sid" });
    if (cookie?.value) {
      return cookie.value;
    }
  }

  throw new Error("Salesforce session cookie was not found. Make sure you are logged in to Salesforce.");
}

function parseListMetadata(xml: string): MetadataListItem[] {
  return extractXmlBlocks(xml, "result")
    .map((block) => ({
      id: extractXmlTag(block, "id") || undefined,
      fullName: extractXmlTag(block, "fullName"),
      type: extractXmlTag(block, "type") || undefined
    }))
    .filter((item) => item.fullName);
}

function normalizeMetadataComponents(metadataType: string, sourceName: string, items: MetadataListItem[]): MetadataComponent[] {
  const seen = new Set<string>();
  const result: MetadataComponent[] = [];

  for (const item of items) {
    const fullName = item.fullName.trim();
    if (!fullName || seen.has(fullName)) {
      continue;
    }
    seen.add(fullName);
    result.push({
      metadataType,
      fullName,
      componentId: normalizeMetadataComponentId(item.id),
      ...splitMetadataName(sourceName, fullName, item.detailType)
    });
  }

  return result.sort((a, b) =>
    (a.detailType ?? "").localeCompare(b.detailType ?? "", "ja") || a.displayName.localeCompare(b.displayName, "ja")
  );
}

function splitMetadataName(metadataType: string, fullName: string, detailType?: string): Pick<MetadataComponent, "displayName" | "detailType"> {
  if (detailType) {
    return { detailType, displayName: fullName };
  }

  if (["CustomField", "WebLink", "BusinessProcess", "RecordType", "ValidationRule"].includes(metadataType) && fullName.includes(".")) {
    const [nextDetailType, ...rest] = fullName.split(".");
    return { detailType: nextDetailType, displayName: rest.join(".") || fullName };
  }

  if (fullName.includes("/")) {
    const [nextDetailType, ...rest] = fullName.split("/");
    return { detailType: nextDetailType, displayName: rest.join("/") || fullName };
  }

  return { displayName: fullName };
}

function findCatalogEntry(metadataType: string): MetadataCatalogEntry | undefined {
  return METADATA_CATALOG.find((entry) => entry.xmlName === metadataType || entry.sourceName === metadataType);
}

function getUnavailableMessage(error: unknown, catalogEntry: MetadataCatalogEntry): string | null {
  const message = error instanceof Error ? error.message : String(error);
  const isKnownUnavailable =
    /INVALID_TYPE:\s*Unknown type/i.test(message) ||
    /INVALID_TYPE:\s*Cannot use:?.* in this organization/i.test(message) ||
    /Salesforce API error:\s*404\b/i.test(message) ||
    /"errorCode"\s*:\s*"NOT_FOUND"/i.test(message);

  if (!isKnownUnavailable) {
    return null;
  }

  return `${catalogEntry.label} (${catalogEntry.retrievalMethod}: ${catalogEntry.sourceName}) is not available in this org.`;
}

function extractXmlTag(xml: string, tagName: string): string {
  const escapedTagName = escapeRegExp(tagName);
  const match = xml.match(new RegExp(`<(?:[^:>]+:)?${escapedTagName}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[^:>]+:)?${escapedTagName}>`, "i"));
  return match ? unescapeXml(match[1].trim()) : "";
}

function extractXmlBlocks(xml: string, tagName: string): string[] {
  const escapedTagName = escapeRegExp(tagName);
  return Array.from(xml.matchAll(new RegExp(`<(?:[^:>]+:)?${escapedTagName}(?:\\s[^>]*)?>[\\s\\S]*?</(?:[^:>]+:)?${escapedTagName}>`, "gi")))
    .map((match) => match[0]);
}

function removeXmlBlocks(xml: string, tagName: string): string {
  const escapedTagName = escapeRegExp(tagName);
  return xml.replace(new RegExp(`<(?:[^:>]+:)?${escapedTagName}(?:\\s[^>]*)?>[\\s\\S]*?</(?:[^:>]+:)?${escapedTagName}>`, "gi"), "");
}

function isSalesforceUrl(urlValue?: string): boolean {
  if (!urlValue) {
    return false;
  }

  try {
    const url = new URL(urlValue);
    return url.protocol === "https:" && SALESFORCE_HOST_PATTERNS.some((pattern) => url.hostname.endsWith(pattern));
  } catch {
    return false;
  }
}

function toApiOrigin(url: URL): string {
  if (url.hostname.endsWith(".lightning.force.com")) {
    return `https://${url.hostname.replace(".lightning.force.com", ".my.salesforce.com")}`;
  }

  if (url.hostname.endsWith(".my.salesforce-setup.com")) {
    return `https://${url.hostname.replace(".my.salesforce-setup.com", ".my.salesforce.com")}`;
  }

  if (url.hostname.endsWith(".salesforce-setup.com")) {
    return `https://${url.hostname.replace(".salesforce-setup.com", ".my.salesforce.com")}`;
  }

  return url.origin;
}

function normalizeMetadataVersion(apiVersion: string): string {
  return apiVersion.replace(/^v/i, "");
}

function normalizeMetadataComponentId(value?: string): string | undefined {
  if (!value) {
    return undefined;
  }
  const trimmed = value.trim();
  return /^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/.test(trimmed) ? trimmed : undefined;
}

function makeMetadataCacheKey(org: SalesforceOrg, key: string): string {
  return `metadataApi:${METADATA_CACHE_SCHEMA_VERSION}:${org.hostname}:${org.apiVersion}:${key}`;
}

function summarizeApiError(text: string): string {
  try {
    const parsed = JSON.parse(text) as unknown;
    if (Array.isArray(parsed)) {
      return parsed
        .map((item) => item && typeof item === "object" && "message" in item ? String(item.message) : JSON.stringify(item))
        .join("; ");
    }
    if (parsed && typeof parsed === "object" && "message" in parsed) {
      return String(parsed.message);
    }
  } catch {
    // Fall through to trimmed text.
  }
  return text.length > 500 ? `${text.slice(0, 500)}...` : text;
}

function sanitizeFilename(value: string): string {
  const sanitized = value
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .replace(/\s+/g, " ")
    .replace(/[. ]+$/g, "")
    .trim();
  return sanitized || "change-set";
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function readCache<T>(key: string): Promise<T | null> {
  const result = await chrome.storage.local.get(key);
  const value = result[key] as { createdAt?: number; data?: T } | undefined;
  if (!value?.createdAt || Date.now() - value.createdAt > METADATA_CACHE_TTL_MS) {
    return null;
  }
  return value.data ?? null;
}

async function writeCache<T>(key: string, data: T): Promise<void> {
  await chrome.storage.local.set({ [key]: { createdAt: Date.now(), data } });
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\"", "&quot;")
    .replaceAll("'", "&apos;");
}

function unescapeXml(value: string): string {
  return value
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", "\"")
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
