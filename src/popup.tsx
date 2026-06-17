import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { sendMessage } from "./chromeClient";
import type {
  ContentScriptRequest,
  ContentScriptResponse,
  SalesforceOrg,
  ShowFieldApiNamesResponse
} from "./types";
import "./popup.css";

type PopupActionType = "inline" | "tab";
type PopupActionId = "show-field-api-name" | "soql-editor" | "object-metadata";
type PopupStatus = {
  tone: "idle" | "info" | "error";
  message: string;
};
type PopupTab = "quick-links" | "tools";
type QuickPanelView = "links" | "search" | "current-tab";
type PopupAction = {
  id: PopupActionId;
  label: string;
  icon: string;
  type: PopupActionType;
  targetUrl?: string;
};
type QuickLinkSource = "builtin" | "current-tab";
type QuickLink = {
  id: string;
  label: string;
  url: string;
  categoryPath: string;
  source: QuickLinkSource;
  order: number;
};
type BuiltInCandidate = {
  id: string;
  label: string;
  urlTemplate: string;
  categoryPath: string;
  keywords: string[];
};
type QuickLinksExportFile = {
  version: 1;
  exportedAt: string;
  quickLinks: QuickLink[];
};

const QUICK_LINK_STORAGE_KEY = "quickLinks:v1";
const TAB_ORDER_STORAGE_KEY = "popupTabOrder:v1";
const SEARCH_RESULT_LIMIT = 12;
const DEFAULT_TAB_ORDER: PopupTab[] = ["tools", "quick-links"];
const SALESFORCE_HOST_PATTERNS = [
  ".lightning.force.com",
  ".my.salesforce.com",
  ".salesforce.com",
  ".force.com",
  ".salesforce-setup.com"
];

const POPUP_ACTIONS: PopupAction[] = [
  {
    id: "show-field-api-name",
    label: "Show Field Api Name",
    icon: "i",
    type: "inline"
  },
  {
    id: "soql-editor",
    label: "SOQL Editor",
    icon: "Q",
    type: "tab",
    targetUrl: "index.html"
  },
  {
    id: "object-metadata",
    label: "ObjectMetadata",
    icon: "O",
    type: "tab",
    targetUrl: "index.html?view=metadata"
  }
];

const BUILT_IN_CANDIDATES: BuiltInCandidate[] = [
  {
    id: "apex-classes",
    label: "Apex Classes",
    categoryPath: "Code > Custom Code > Apex Classes",
    urlTemplate: "/lightning/setup/ApexClasses/home",
    keywords: ["apex", "class", "classes", "code", "custom code"]
  },
  {
    id: "apex-test-execution",
    label: "Apex Test Execution",
    categoryPath: "Code > Custom Code > Apex Test Execution",
    urlTemplate: "/lightning/setup/ApexTestQueue/home",
    keywords: ["apex", "test", "execution", "queue", "unit test"]
  },
  {
    id: "apex-hammer-test-results",
    label: "Apex Hammer Test Results",
    categoryPath: "Code > Custom Code > Apex Hammer Test Results",
    urlTemplate: "/lightning/setup/ApexTestQueue/home",
    keywords: ["apex", "hammer", "test", "results", "test queue"]
  },
  {
    id: "apex-settings",
    label: "Apex Settings",
    categoryPath: "Code > Custom Code > Apex Settings",
    urlTemplate: "/lightning/setup/ApexSettings/home",
    keywords: ["apex", "settings", "code", "custom code"]
  },
  {
    id: "apex-triggers",
    label: "Apex Triggers",
    categoryPath: "Code > Custom Code > Apex Triggers",
    urlTemplate: "/lightning/setup/ApexTriggers/home",
    keywords: ["apex", "trigger", "triggers", "code"]
  },
  {
    id: "visualforce-pages",
    label: "Visualforce Pages",
    categoryPath: "Code > Visualforce > Visualforce Pages",
    urlTemplate: "/lightning/setup/ApexPages/home",
    keywords: ["visualforce", "vf", "page", "pages", "apex page"]
  },
  {
    id: "visualforce-components",
    label: "Visualforce Components",
    categoryPath: "Code > Visualforce > Visualforce Components",
    urlTemplate: "/lightning/setup/ApexComponents/home",
    keywords: ["visualforce", "vf", "component", "components"]
  },
  {
    id: "static-resources",
    label: "Static Resources",
    categoryPath: "Code > Custom Code > Static Resources",
    urlTemplate: "/lightning/setup/StaticResources/home",
    keywords: ["static", "resource", "resources", "files", "code"]
  },
  {
    id: "platform-cache",
    label: "Platform Cache",
    categoryPath: "Code > Platform Cache > Platform Cache",
    urlTemplate: "/lightning/setup/PlatformCache/home",
    keywords: ["platform cache", "cache", "partition"]
  },
  {
    id: "custom-objects",
    label: "Object Manager",
    categoryPath: "Objects and Fields > Object Manager",
    urlTemplate: "/lightning/setup/ObjectManager/home",
    keywords: ["object", "objects", "fields", "custom object", "object manager"]
  },
  {
    id: "schema-builder",
    label: "Schema Builder",
    categoryPath: "Objects and Fields > Schema Builder",
    urlTemplate: "/lightning/setup/SchemaBuilder/home",
    keywords: ["schema", "schema builder", "object", "field", "relationship"]
  },
  {
    id: "tabs",
    label: "Tabs",
    categoryPath: "User Interface > Tabs",
    urlTemplate: "/lightning/setup/CustomTabs/home",
    keywords: ["tab", "tabs", "custom tab", "object tab"]
  },
  {
    id: "global-picklist",
    label: "Picklist Value Sets",
    categoryPath: "Objects and Fields > Picklist Value Sets",
    urlTemplate: "/lightning/setup/Picklists/home",
    keywords: ["picklist", "global picklist", "value set", "global value set"]
  },
  {
    id: "custom-labels",
    label: "Custom Labels",
    categoryPath: "User Interface > Custom Labels",
    urlTemplate: "/lightning/setup/ExternalStrings/home",
    keywords: ["custom label", "labels", "translation", "external string"]
  },
  {
    id: "translation-settings",
    label: "Translation Settings",
    categoryPath: "User Interface > Translation Workbench > Translation Settings",
    urlTemplate: "/lightning/setup/LanguageSettings/home",
    keywords: ["translation", "translate", "language", "workbench"]
  },
  {
    id: "validation-rules",
    label: "Validation Rules",
    categoryPath: "Objects and Fields > Validation Rules",
    urlTemplate: "/lightning/setup/ObjectManager/home",
    keywords: ["validation", "validation rule", "rules", "object"]
  },
  {
    id: "flows",
    label: "Flows",
    categoryPath: "Process Automation > Flows",
    urlTemplate: "/lightning/setup/Flows/home",
    keywords: ["flow", "flows", "process", "automation"]
  },
  {
    id: "approval-processes",
    label: "Approval Processes",
    categoryPath: "Process Automation > Approval Processes",
    urlTemplate: "/lightning/setup/ApprovalProcesses/home",
    keywords: ["approval", "approval process", "process automation"]
  },
  {
    id: "workflow-rules",
    label: "Workflow Rules",
    categoryPath: "Process Automation > Workflow Rules",
    urlTemplate: "/lightning/setup/WorkflowRules/home",
    keywords: ["workflow", "workflow rule", "rules", "process automation"]
  },
  {
    id: "process-builder",
    label: "Process Builder",
    categoryPath: "Process Automation > Process Builder",
    urlTemplate: "/lightning/setup/ProcessAutomation/home",
    keywords: ["process builder", "process", "automation"]
  },
  {
    id: "paused-flow-interviews",
    label: "Paused Flow Interviews",
    categoryPath: "Process Automation > Paused Flow Interviews",
    urlTemplate: "/lightning/setup/Pausedflows/home",
    keywords: ["paused", "flow", "interview", "paused flow"]
  },
  {
    id: "duplicate-rules",
    label: "Duplicate Rules",
    categoryPath: "Data > Duplicate Management > Duplicate Rules",
    urlTemplate: "/lightning/setup/DuplicateRules/home",
    keywords: ["duplicate", "duplicate rule", "matching", "data quality"]
  },
  {
    id: "matching-rules",
    label: "Matching Rules",
    categoryPath: "Data > Duplicate Management > Matching Rules",
    urlTemplate: "/lightning/setup/MatchingRules/home",
    keywords: ["matching", "matching rule", "duplicate", "data quality"]
  },
  {
    id: "debug-logs",
    label: "Debug Logs",
    categoryPath: "Environments > Logs > Debug Logs",
    urlTemplate: "/lightning/setup/ApexDebugLogs/home",
    keywords: ["debug", "logs", "apex log", "trace"]
  },
  {
    id: "deployment-status",
    label: "Deployment Status",
    categoryPath: "Environments > Deploy > Deployment Status",
    urlTemplate: "/lightning/setup/DeployStatus/home",
    keywords: ["deployment", "deploy", "status", "metadata"]
  },
  {
    id: "outbound-change-sets",
    label: "Outbound Change Sets",
    categoryPath: "Environments > Change Sets > Outbound Change Sets",
    urlTemplate: "/lightning/setup/OutboundChangeSet/home",
    keywords: ["change set", "changeset", "outbound", "deploy"]
  },
  {
    id: "inbound-change-sets",
    label: "Inbound Change Sets",
    categoryPath: "Environments > Change Sets > Inbound Change Sets",
    urlTemplate: "/lightning/setup/InboundChangeSet/home",
    keywords: ["change set", "changeset", "inbound", "deploy"]
  },
  {
    id: "setup-audit-trail",
    label: "Setup Audit Trail",
    categoryPath: "Security > View Setup Audit Trail",
    urlTemplate: "/lightning/setup/SetupAuditTrail/home",
    keywords: ["setup audit", "audit trail", "security", "history"]
  },
  {
    id: "login-history",
    label: "Login History",
    categoryPath: "Users > Login History",
    urlTemplate: "/lightning/setup/LoginHistory/home",
    keywords: ["login", "history", "user", "security"]
  },
  {
    id: "company-information",
    label: "Company Information",
    categoryPath: "Company Settings > Company Information",
    urlTemplate: "/lightning/setup/CompanyProfileInfo/home",
    keywords: ["company", "information", "org", "license", "profile"]
  },
  {
    id: "fiscal-year",
    label: "Fiscal Year",
    categoryPath: "Company Settings > Fiscal Year",
    urlTemplate: "/lightning/setup/Forecasting3Settings/home",
    keywords: ["fiscal", "year", "company", "settings"]
  },
  {
    id: "business-hours",
    label: "Business Hours",
    categoryPath: "Company Settings > Business Hours",
    urlTemplate: "/lightning/setup/BusinessHours/home",
    keywords: ["business hours", "hours", "calendar", "company"]
  },
  {
    id: "holidays",
    label: "Holidays",
    categoryPath: "Company Settings > Holidays",
    urlTemplate: "/lightning/setup/Holiday/home",
    keywords: ["holiday", "holidays", "calendar", "company"]
  },
  {
    id: "users",
    label: "Users",
    categoryPath: "Administration > Users > Users",
    urlTemplate: "/lightning/setup/ManageUsers/home",
    keywords: ["user", "users", "manage users", "administration"]
  },
  {
    id: "roles",
    label: "Roles",
    categoryPath: "Administration > Users > Roles",
    urlTemplate: "/lightning/setup/Roles/home",
    keywords: ["role", "roles", "hierarchy", "users"]
  },
  {
    id: "public-groups",
    label: "Public Groups",
    categoryPath: "Administration > Users > Public Groups",
    urlTemplate: "/lightning/setup/PublicGroups/home",
    keywords: ["public group", "groups", "users", "sharing"]
  },
  {
    id: "queues",
    label: "Queues",
    categoryPath: "Administration > Users > Queues",
    urlTemplate: "/lightning/setup/Queues/home",
    keywords: ["queue", "queues", "users", "case", "lead"]
  },
  {
    id: "profiles",
    label: "Profiles",
    categoryPath: "Administration > Users > Profiles",
    urlTemplate: "/lightning/setup/EnhancedProfiles/home",
    keywords: ["profile", "profiles", "permissions", "users"]
  },
  {
    id: "permission-sets",
    label: "Permission Sets",
    categoryPath: "Administration > Users > Permission Sets",
    urlTemplate: "/lightning/setup/PermSets/home",
    keywords: ["permission", "permissions", "permset", "permission sets"]
  },
  {
    id: "permission-set-groups",
    label: "Permission Set Groups",
    categoryPath: "Administration > Users > Permission Set Groups",
    urlTemplate: "/lightning/setup/PermSetGroups/home",
    keywords: ["permission set group", "permission", "permset", "groups"]
  },
  {
    id: "sharing-settings",
    label: "Sharing Settings",
    categoryPath: "Security > Sharing Settings",
    urlTemplate: "/lightning/setup/SecuritySharing/home",
    keywords: ["sharing", "sharing settings", "owd", "security"]
  },
  {
    id: "session-settings",
    label: "Session Settings",
    categoryPath: "Security > Session Settings",
    urlTemplate: "/lightning/setup/SecuritySession/home",
    keywords: ["session", "session settings", "security", "timeout"]
  },
  {
    id: "password-policies",
    label: "Password Policies",
    categoryPath: "Security > Password Policies",
    urlTemplate: "/lightning/setup/SecurityPolicies/home",
    keywords: ["password", "policy", "policies", "security"]
  },
  {
    id: "network-access",
    label: "Network Access",
    categoryPath: "Security > Network Access",
    urlTemplate: "/lightning/setup/NetworkAccess/home",
    keywords: ["network", "access", "ip", "trusted ip", "security"]
  },
  {
    id: "certificate-key-management",
    label: "Certificate and Key Management",
    categoryPath: "Security > Certificate and Key Management",
    urlTemplate: "/lightning/setup/CertificateAndKeyManagement/home",
    keywords: ["certificate", "key", "cert", "security"]
  },
  {
    id: "auth-providers",
    label: "Auth. Providers",
    categoryPath: "Identity > Auth. Providers",
    urlTemplate: "/lightning/setup/AuthProviders/home",
    keywords: ["auth", "provider", "authentication", "identity", "oauth"]
  },
  {
    id: "single-sign-on",
    label: "Single Sign-On Settings",
    categoryPath: "Identity > Single Sign-On Settings",
    urlTemplate: "/lightning/setup/SingleSignOn/home",
    keywords: ["sso", "single sign on", "saml", "identity"]
  },
  {
    id: "my-domain",
    label: "My Domain",
    categoryPath: "Company Settings > My Domain",
    urlTemplate: "/lightning/setup/OrgDomain/home",
    keywords: ["my domain", "domain", "login", "company"]
  },
  {
    id: "custom-metadata-types",
    label: "Custom Metadata Types",
    categoryPath: "Custom Code > Custom Metadata Types",
    urlTemplate: "/lightning/setup/CustomMetadata/home",
    keywords: ["custom metadata", "metadata", "mdt", "custom code"]
  },
  {
    id: "custom-settings",
    label: "Custom Settings",
    categoryPath: "Custom Code > Custom Settings",
    urlTemplate: "/lightning/setup/CustomSettings/home",
    keywords: ["custom settings", "settings", "list setting", "hierarchy"]
  },
  {
    id: "named-credentials",
    label: "Named Credentials",
    categoryPath: "Security > Named Credentials",
    urlTemplate: "/lightning/setup/NamedCredential/home",
    keywords: ["named credential", "named credentials", "callout", "security"]
  },
  {
    id: "remote-site-settings",
    label: "Remote Site Settings",
    categoryPath: "Security > Remote Site Settings",
    urlTemplate: "/lightning/setup/SecurityRemoteProxy/home",
    keywords: ["remote site", "remote site settings", "callout", "security"]
  },
  {
    id: "cors",
    label: "CORS",
    categoryPath: "Security > CORS",
    urlTemplate: "/lightning/setup/CorsWhitelistEntries/home",
    keywords: ["cors", "whitelist", "origin", "security"]
  },
  {
    id: "csp-trusted-sites",
    label: "CSP Trusted Sites",
    categoryPath: "Security > CSP Trusted Sites",
    urlTemplate: "/lightning/setup/CspTrustedSites/home",
    keywords: ["csp", "trusted site", "content security", "security"]
  },
  {
    id: "data-export",
    label: "Data Export",
    categoryPath: "Data > Data Export",
    urlTemplate: "/lightning/setup/DataExport/home",
    keywords: ["data export", "export", "backup", "data"]
  },
  {
    id: "data-import-wizard",
    label: "Data Import Wizard",
    categoryPath: "Data > Data Import Wizard",
    urlTemplate: "/lightning/setup/DataImporter/home",
    keywords: ["data import", "import", "wizard", "data"]
  },
  {
    id: "data-loader",
    label: "Data Loader",
    categoryPath: "Data > Data Loader",
    urlTemplate: "/lightning/setup/DataLoader/home",
    keywords: ["data loader", "loader", "import", "export", "data"]
  },
  {
    id: "storage-usage",
    label: "Storage Usage",
    categoryPath: "Data > Storage Usage",
    urlTemplate: "/lightning/setup/CompanyResourceDisk/home",
    keywords: ["storage", "usage", "data storage", "file storage"]
  },
  {
    id: "app-manager",
    label: "App Manager",
    categoryPath: "Apps > App Manager",
    urlTemplate: "/lightning/setup/AppMenu/home",
    keywords: ["app", "apps", "app manager", "lightning app"]
  },
  {
    id: "lightning-app-builder",
    label: "Lightning App Builder",
    categoryPath: "User Interface > Lightning App Builder",
    urlTemplate: "/lightning/setup/FlexiPageList/home",
    keywords: ["lightning app builder", "app builder", "page", "flexipage"]
  },
  {
    id: "themes-branding",
    label: "Themes and Branding",
    categoryPath: "User Interface > Themes and Branding",
    urlTemplate: "/lightning/setup/ThemingAndBranding/home",
    keywords: ["theme", "themes", "branding", "ui"]
  },
  {
    id: "compact-layouts",
    label: "Compact Layouts",
    categoryPath: "Objects and Fields > Compact Layouts",
    urlTemplate: "/lightning/setup/ObjectManager/home",
    keywords: ["compact layout", "layout", "object", "fields"]
  },
  {
    id: "email-deliverability",
    label: "Deliverability",
    categoryPath: "Email > Deliverability",
    urlTemplate: "/lightning/setup/OrgEmailSettings/home",
    keywords: ["email", "deliverability", "mail"]
  },
  {
    id: "email-templates",
    label: "Classic Email Templates",
    categoryPath: "Email > Classic Email Templates",
    urlTemplate: "/lightning/setup/EmailTemplates/home",
    keywords: ["email template", "templates", "classic email", "mail"]
  },
  {
    id: "lightning-email-templates",
    label: "Lightning Email Templates",
    categoryPath: "Email > Lightning Email Templates",
    urlTemplate: "/lightning/setup/LightningEmailTemplates/home",
    keywords: ["lightning email", "email template", "templates", "mail"]
  },
  {
    id: "org-wide-email-addresses",
    label: "Organization-Wide Addresses",
    categoryPath: "Email > Organization-Wide Addresses",
    urlTemplate: "/lightning/setup/OrgWideEmailAddresses/home",
    keywords: ["org wide", "organization wide", "email", "address", "mail"]
  },
  {
    id: "email-relay",
    label: "Email Relay",
    categoryPath: "Email > Email Relay",
    urlTemplate: "/lightning/setup/EmailRelay/home",
    keywords: ["email relay", "relay", "smtp", "mail"]
  },
  {
    id: "reports-dashboards-settings",
    label: "Reports and Dashboards Settings",
    categoryPath: "Analytics > Reports and Dashboards Settings",
    urlTemplate: "/lightning/setup/ReportsAndDashboardsSettings/home",
    keywords: ["report", "reports", "dashboard", "dashboards", "settings"]
  },
  {
    id: "report-types",
    label: "Report Types",
    categoryPath: "Analytics > Report Types",
    urlTemplate: "/lightning/setup/CustomReportTypes/home",
    keywords: ["report type", "report types", "reports", "analytics"]
  },
  {
    id: "dashboards",
    label: "Dashboards",
    categoryPath: "Analytics > Dashboards",
    urlTemplate: "/lightning/setup/Dashboards/home",
    keywords: ["dashboard", "dashboards", "analytics"]
  },
  {
    id: "forecast-settings",
    label: "Forecasts Settings",
    categoryPath: "Feature Settings > Sales > Forecasts Settings",
    urlTemplate: "/lightning/setup/Forecasting3Settings/home",
    keywords: ["forecast", "forecasts", "sales", "settings"]
  },
  {
    id: "lead-settings",
    label: "Lead Settings",
    categoryPath: "Feature Settings > Sales > Lead Settings",
    urlTemplate: "/lightning/setup/LeadSettings/home",
    keywords: ["lead", "leads", "sales", "settings"]
  },
  {
    id: "case-support-settings",
    label: "Support Settings",
    categoryPath: "Feature Settings > Service > Support Settings",
    urlTemplate: "/lightning/setup/CaseSettings/home",
    keywords: ["case", "support", "service", "settings"]
  },
  {
    id: "knowledge-settings",
    label: "Knowledge Settings",
    categoryPath: "Feature Settings > Service > Knowledge Settings",
    urlTemplate: "/lightning/setup/KnowledgeSettings/home",
    keywords: ["knowledge", "article", "service", "settings"]
  }
];

function PopupApp() {
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [status, setStatus] = useState<PopupStatus>({
    tone: "idle",
    message: "Loading Salesforce context."
  });
  const [org, setOrg] = useState<SalesforceOrg | null>(null);
  const [activeTab, setActiveTab] = useState<chrome.tabs.Tab | null>(null);
  const [quickLinks, setQuickLinks] = useState<QuickLink[]>([]);
  const [query, setQuery] = useState("");
  const [currentTabLabel, setCurrentTabLabel] = useState("");
  const [draggingLinkId, setDraggingLinkId] = useState<string | null>(null);
  const [activeTabName, setActiveTabName] = useState<PopupTab>(DEFAULT_TAB_ORDER[0]);
  const [tabOrder, setTabOrder] = useState<PopupTab[]>(DEFAULT_TAB_ORDER);
  const [draggingTabName, setDraggingTabName] = useState<PopupTab | null>(null);
  const [quickPanelView, setQuickPanelView] = useState<QuickPanelView>("links");

  useEffect(() => {
    void initializePopup();
  }, []);

  const sortedQuickLinks = useMemo(
    () => [...quickLinks].sort((a, b) => a.order - b.order || a.label.localeCompare(b.label, "ja")),
    [quickLinks]
  );
  const addedLightningPaths = useMemo(() => new Set(quickLinks.map((link) => link.url)), [quickLinks]);
  const canUseSalesforceActions = Boolean(org);
  const currentTabUrl = activeTab?.url ?? "";
  const currentTabLightningPath = extractLightningPath(currentTabUrl);
  const canAddCurrentTab = Boolean(org && currentTabLightningPath && !addedLightningPaths.has(currentTabLightningPath));
  const searchResults = useMemo(
    () => filterCandidates(query, BUILT_IN_CANDIDATES).slice(0, SEARCH_RESULT_LIMIT),
    [query]
  );

  async function initializePopup() {
    const [savedLinks, savedTabOrder, tab] = await Promise.all([loadQuickLinks(), loadTabOrder(), getActiveTab()]);
    setQuickLinks(savedLinks);
    setTabOrder(savedTabOrder);
    setActiveTabName(savedTabOrder[0]);
    setActiveTab(tab);
    setCurrentTabLabel(makeCurrentTabLabel(tab));

    try {
      const nextOrg = await sendMessage<SalesforceOrg>({ type: "GET_ORG" });
      setOrg(nextOrg);
      setStatus({ tone: "info", message: `Ready in ${nextOrg.hostname}.` });
    } catch (error) {
      setOrg(null);
      setStatus({
        tone: "error",
        message: error instanceof Error ? error.message : "Salesforce tab was not found."
      });
    }
  }

  async function runAction(action: PopupAction) {
    try {
      if (action.type === "inline") {
        const result = await runInlineAction(action);
        setStatus({ tone: "info", message: result });
        return;
      }

      if (!action.targetUrl) {
        throw new Error(`${action.label} does not have a target URL.`);
      }

      await chrome.tabs.create({ url: chrome.runtime.getURL(action.targetUrl) });
      window.close();
    } catch (error) {
      setStatus({
        tone: "error",
        message: error instanceof Error ? error.message : "Failed to run the selected action."
      });
    }
  }

  async function addBuiltInLink(candidate: BuiltInCandidate) {
    if (!org) {
      return;
    }

    const url = candidate.urlTemplate;
    if (addedLightningPaths.has(url)) {
      return;
    }

    await updateQuickLinks([
      ...sortedQuickLinks,
      {
        id: makeId("builtin"),
        label: candidate.label,
        url,
        categoryPath: candidate.categoryPath,
        source: "builtin",
        order: sortedQuickLinks.length
      }
    ]);
    setStatus({ tone: "info", message: `Added ${candidate.label}.` });
    setQuickPanelView("links");
  }

  async function openBuiltInCandidate(candidate: BuiltInCandidate) {
    if (!org) {
      return;
    }

    await openLink(resolveSalesforceUrl(org, candidate.urlTemplate));
  }

  async function addCurrentTabLink() {
    if (!currentTabLightningPath || !canAddCurrentTab) {
      return;
    }

    const label = currentTabLabel.trim() || makeCurrentTabLabel(activeTab);
    await updateQuickLinks([
      ...sortedQuickLinks,
      {
        id: makeId("tab"),
        label,
        url: currentTabLightningPath,
        categoryPath: "Current Tab",
        source: "current-tab",
        order: sortedQuickLinks.length
      }
    ]);
    setStatus({ tone: "info", message: `Added ${label}.` });
    setQuickPanelView("links");
  }

  async function removeQuickLink(linkId: string) {
    await updateQuickLinks(sortedQuickLinks.filter((link) => link.id !== linkId));
  }

  async function moveQuickLink(sourceId: string, targetId: string) {
    if (sourceId === targetId) {
      return;
    }

    const sourceIndex = sortedQuickLinks.findIndex((link) => link.id === sourceId);
    const targetIndex = sortedQuickLinks.findIndex((link) => link.id === targetId);
    if (sourceIndex < 0 || targetIndex < 0) {
      return;
    }

    const nextLinks = [...sortedQuickLinks];
    const [source] = nextLinks.splice(sourceIndex, 1);
    nextLinks.splice(targetIndex, 0, source);
    await updateQuickLinks(nextLinks);
  }

  async function updateQuickLinks(nextLinks: QuickLink[]) {
    const orderedLinks = nextLinks.map((link, index) => ({ ...link, order: index }));
    setQuickLinks(orderedLinks);
    await saveQuickLinks(orderedLinks);
  }

  function exportQuickLinks() {
    const exportFile: QuickLinksExportFile = {
      version: 1,
      exportedAt: new Date().toISOString(),
      quickLinks: sortedQuickLinks
    };

    downloadJsonFile(makeQuickLinksExportFilename(new Date()), exportFile);
    setStatus({ tone: "info", message: `Exported ${sortedQuickLinks.length} quick links.` });
  }

  async function importQuickLinks(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }

    try {
      const content = await file.text();
      const importedLinks = parseQuickLinksImport(content);
      await updateQuickLinks(importedLinks);
      setQuickPanelView("links");
      setStatus({ tone: "info", message: `Imported ${importedLinks.length} quick links.` });
    } catch (error) {
      setStatus({
        tone: "error",
        message: error instanceof Error ? error.message : "Failed to import quick links."
      });
    }
  }

  async function movePopupTab(sourceTab: PopupTab, targetTab: PopupTab) {
    if (sourceTab === targetTab) {
      return;
    }

    const sourceIndex = tabOrder.indexOf(sourceTab);
    const targetIndex = tabOrder.indexOf(targetTab);
    if (sourceIndex < 0 || targetIndex < 0) {
      return;
    }

    const nextOrder = [...tabOrder];
    const [source] = nextOrder.splice(sourceIndex, 1);
    nextOrder.splice(targetIndex, 0, source);
    setTabOrder(nextOrder);
    await saveTabOrder(nextOrder);
  }

  return (
    <main className="popup-shell">
      <header className="popup-header">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">SF</span>
          <h1>Salesforce Helper Tools</h1>
        </div>
        <div className="header-actions" aria-label="Toolbar">
          <button type="button" title="Refresh" aria-label="Refresh" onClick={() => void initializePopup()}>
            <span className="refresh-icon" aria-hidden="true">R</span>
          </button>
        </div>
      </header>

      <section className="popup-content">
        <section className="info-card" aria-label="Current Salesforce context">
          <div>
            <span>Org:</span>
            <strong>{org?.hostname ?? "No Salesforce tab"}</strong>
          </div>
          <p className={`status-note ${status.tone}`} aria-live="polite">
            {status.message}
          </p>
        </section>

        <section className="tab-card">
          <div className="top-tabs" role="tablist" aria-label="Popup sections">
            {tabOrder.map((tabName) => (
              <button
                className={draggingTabName === tabName ? "dragging-tab" : ""}
                draggable
                key={tabName}
                type="button"
                role="tab"
                aria-selected={activeTabName === tabName}
                onClick={() => setActiveTabName(tabName)}
                onDragEnd={() => setDraggingTabName(null)}
                onDragOver={(event) => event.preventDefault()}
                onDragStart={() => setDraggingTabName(tabName)}
                onDrop={() => {
                  if (draggingTabName) {
                    void movePopupTab(draggingTabName, tabName);
                  }
                  setDraggingTabName(null);
                }}
              >
                {formatPopupTabLabel(tabName)}
              </button>
            ))}
          </div>

          {activeTabName === "quick-links" ? (
            <section className="tab-panel" role="tabpanel" aria-label="Quick links">
              <div className="section-heading inline-heading">
                <div className="section-actions" aria-label="Quick link actions">
                  <div className="section-action-group">
                    {quickPanelView !== "links" ? (
                      <button type="button" title="Back to quick links" aria-label="Back to quick links" onClick={() => setQuickPanelView("links")}>
                        Back
                      </button>
                    ) : null}
                    <button
                      type="button"
                      title="Add setup link"
                      aria-label="Add setup link"
                      aria-pressed={quickPanelView === "search"}
                      onClick={() => setQuickPanelView("search")}
                    >
                      add
                    </button>
                    <button
                      type="button"
                      title="Add current tab"
                      aria-label="Add current tab"
                      aria-pressed={quickPanelView === "current-tab"}
                      onClick={() => setQuickPanelView("current-tab")}
                    >
                      tab
                    </button>
                  </div>
                  <div className="section-action-group">
                    <button type="button" title="Export quick links" aria-label="Export quick links" onClick={exportQuickLinks}>
                      export
                    </button>
                    <button type="button" title="Import quick links" aria-label="Import quick links" onClick={() => importInputRef.current?.click()}>
                      import
                    </button>
                  </div>
                </div>
                <input
                  ref={importInputRef}
                  aria-label="Import quick links file"
                  type="file"
                  accept="application/json,.json"
                  style={{ display: "none" }}
                  onChange={(event) => void importQuickLinks(event)}
                />
              </div>
              <QuickLinksPanel
                addedLightningPaths={addedLightningPaths}
                canAddCurrentTab={canAddCurrentTab}
                canUseSalesforceActions={canUseSalesforceActions}
                currentTabLabel={currentTabLabel}
                draggingLinkId={draggingLinkId}
                query={query}
                quickPanelView={quickPanelView}
                searchResults={searchResults}
                sortedQuickLinks={sortedQuickLinks}
                onAddBuiltInLink={addBuiltInLink}
                onAddCurrentTabLink={addCurrentTabLink}
                onCurrentTabLabelChange={setCurrentTabLabel}
                onDragEnd={() => setDraggingLinkId(null)}
                onDragStart={setDraggingLinkId}
                onDrop={(targetId) => {
                  if (draggingLinkId) {
                    void moveQuickLink(draggingLinkId, targetId);
                  }
                  setDraggingLinkId(null);
                }}
                onOpenLink={(lightningPath) => (org ? openLink(resolveSalesforceUrl(org, lightningPath)) : Promise.resolve())}
                onOpenBuiltInCandidate={openBuiltInCandidate}
                onQueryChange={setQuery}
                onRemoveQuickLink={removeQuickLink}
              />
            </section>
          ) : (
            <section className="tab-panel" role="tabpanel" aria-label="Tools">
              <div className="menu-list">
                {POPUP_ACTIONS.map((action) => (
                  <MenuButton key={action.id} action={action} onRun={runAction} />
                ))}
              </div>
            </section>
          )}
        </section>
      </section>

      <footer className="popup-footer">
        <span aria-label="Information">i</span>
        <span>v0.1.0</span>
      </footer>
    </main>
  );
}

function QuickLinksPanel({
  addedLightningPaths,
  canAddCurrentTab,
  canUseSalesforceActions,
  currentTabLabel,
  draggingLinkId,
  query,
  quickPanelView,
  searchResults,
  sortedQuickLinks,
  onAddBuiltInLink,
  onAddCurrentTabLink,
  onCurrentTabLabelChange,
  onDragEnd,
  onDragStart,
  onDrop,
  onOpenBuiltInCandidate,
  onOpenLink,
  onQueryChange,
  onRemoveQuickLink
}: {
  addedLightningPaths: Set<string>;
  canAddCurrentTab: boolean;
  canUseSalesforceActions: boolean;
  currentTabLabel: string;
  draggingLinkId: string | null;
  query: string;
  quickPanelView: QuickPanelView;
  searchResults: BuiltInCandidate[];
  sortedQuickLinks: QuickLink[];
  onAddBuiltInLink: (candidate: BuiltInCandidate) => Promise<void>;
  onAddCurrentTabLink: () => Promise<void>;
  onCurrentTabLabelChange: (label: string) => void;
  onDragEnd: () => void;
  onDragStart: (linkId: string) => void;
  onDrop: (targetId: string) => void;
  onOpenBuiltInCandidate: (candidate: BuiltInCandidate) => Promise<void>;
  onOpenLink: (url: string) => Promise<void>;
  onQueryChange: (query: string) => void;
  onRemoveQuickLink: (linkId: string) => Promise<void>;
}) {
  if (quickPanelView === "search") {
    return (
      <div className="quick-search">
        <input
          aria-label="Search Salesforce setup links"
          disabled={!canUseSalesforceActions}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder="Search Salesforce setup links"
          type="search"
          value={query}
        />
        <div className="candidate-list" aria-live="polite">
          {!canUseSalesforceActions ? (
            <p className="empty">Open a logged-in Salesforce tab to add setup links.</p>
          ) : searchResults.length > 0 ? (
            searchResults.map((candidate) => {
              const added = addedLightningPaths.has(candidate.urlTemplate);
              return (
                <div className="candidate-row" key={candidate.id}>
                  <button
                    type="button"
                    className="candidate-main"
                    onClick={() => void onOpenBuiltInCandidate(candidate)}
                  >
                    <strong>{candidate.categoryPath}</strong>
                    <span>{candidate.label}</span>
                  </button>
                  <button
                    type="button"
                    className="add-button"
                    disabled={added}
                    onClick={() => void onAddBuiltInLink(candidate)}
                  >
                    {added ? "added" : "add"}
                  </button>
                </div>
              );
            })
          ) : (
            <p className="empty">No matching setup links.</p>
          )}
        </div>
      </div>
    );
  }

  if (quickPanelView === "current-tab") {
    return (
      <>
        <div className="current-tab-add">
          <input
            aria-label="Current tab quick link label"
            disabled={!canAddCurrentTab}
            onChange={(event) => onCurrentTabLabelChange(event.target.value)}
            type="text"
            value={currentTabLabel}
          />
          <button type="button" disabled={!canAddCurrentTab} onClick={() => void onAddCurrentTabLink()}>
            add
          </button>
        </div>
        <p className="helper-text">
          {canAddCurrentTab
            ? "Save the active Salesforce page as a quick link."
            : "Current tab is not a new Salesforce link."}
        </p>
      </>
    );
  }

  return (
    <div className="quick-link-list">
      {sortedQuickLinks.length > 0 ? (
        sortedQuickLinks.map((link) => (
          <QuickLinkRow
            dragging={draggingLinkId === link.id}
            key={link.id}
            link={link}
            onDragEnd={onDragEnd}
            onDragStart={() => onDragStart(link.id)}
            onDrop={onDrop}
            onOpen={() => void onOpenLink(link.url)}
            onRemove={() => void onRemoveQuickLink(link.id)}
          />
        ))
      ) : (
        <p className="empty">Use add to search setup links or tab to save the current Salesforce page.</p>
      )}
    </div>
  );
}

function QuickLinkRow({
  dragging,
  link,
  onDragEnd,
  onDragStart,
  onDrop,
  onOpen,
  onRemove
}: {
  dragging: boolean;
  link: QuickLink;
  onDragEnd: () => void;
  onDragStart: () => void;
  onDrop: (targetId: string) => void;
  onOpen: () => void;
  onRemove: () => void;
}) {
  return (
    <div
      className={`quick-link-row${dragging ? " dragging" : ""}`}
      draggable
      onDragEnd={onDragEnd}
      onDragOver={(event) => event.preventDefault()}
      onDragStart={onDragStart}
      onDrop={() => onDrop(link.id)}
    >
      <span className="drag-handle" aria-label="Drag to reorder" title="Drag to reorder">::</span>
      <button type="button" className="quick-link-main" onClick={onOpen}>
        <strong>{link.label}</strong>
        <span>{link.categoryPath}</span>
      </button>
      <button type="button" className="remove-button" aria-label={`Remove ${link.label}`} onClick={onRemove}>
        x
      </button>
    </div>
  );
}

async function runInlineAction(action: PopupAction): Promise<string> {
  if (action.id !== "show-field-api-name") {
    throw new Error(`${action.label} is not supported.`);
  }

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    throw new Error("Active tab was not found.");
  }

  const response = await chrome.tabs.sendMessage<ContentScriptRequest, ContentScriptResponse<ShowFieldApiNamesResponse>>(
    tab.id,
    { type: "TOGGLE_FIELD_API_NAMES" },
    { frameId: 0 }
  );
  if (!response.ok) {
    throw new Error(response.error.message);
  }

  if (response.data.action === "hidden") {
    return `Hidden ${response.data.inserted} field API names for ${response.data.objectName}.`;
  }

  return `Inserted ${response.data.inserted} of ${response.data.labels} field API names for ${response.data.objectName}.`;
}

function MenuSection({ title, actions, children }: { title: string; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="menu-section">
      <div className="section-heading">
        <h2>{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

function MenuButton({ action, onRun }: { action: PopupAction; onRun: (action: PopupAction) => void }) {
  return (
    <button type="button" className="menu-row" onClick={() => onRun(action)}>
      <span className="menu-icon" aria-hidden="true">{action.icon}</span>
      <span>{action.label}</span>
      <span className="menu-chevron" aria-hidden="true">&gt;</span>
    </button>
  );
}

function formatPopupTabLabel(tabName: PopupTab): string {
  return tabName === "tools" ? "TOOLS" : "QUICK LINKS";
}

function filterCandidates(query: string, candidates: BuiltInCandidate[]): BuiltInCandidate[] {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) {
    return candidates.slice(0, SEARCH_RESULT_LIMIT);
  }

  return candidates.filter((candidate) => {
    const haystack = [candidate.label, candidate.categoryPath, ...candidate.keywords].join(" ").toLowerCase();
    return tokens.every((token) => haystack.includes(token));
  });
}

function resolveSalesforceUrl(org: SalesforceOrg, lightningPath: string): string {
  return `${org.webOrigin}${lightningPath}`;
}

function extractLightningPath(urlValue?: string): string | null {
  if (!urlValue) {
    return null;
  }

  try {
    const url = new URL(urlValue);
    if (url.protocol !== "https:" || !SALESFORCE_HOST_PATTERNS.some((pattern) => url.hostname.endsWith(pattern))) {
      return null;
    }

    const lightningMatch = /\/lightning(?:\/|$)/.exec(url.pathname);
    if (!lightningMatch || lightningMatch.index === undefined) {
      return null;
    }

    return `${url.pathname.slice(lightningMatch.index)}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}

function makeCurrentTabLabel(tab: chrome.tabs.Tab | null): string {
  const title = tab?.title?.trim();
  if (title) {
    return title.replace(/\s+-\s+Salesforce$/i, "").slice(0, 60);
  }

  if (tab?.url) {
    try {
      return new URL(tab.url).pathname.split("/").filter(Boolean).at(-1) ?? "Current Salesforce Tab";
    } catch {
      return "Current Salesforce Tab";
    }
  }

  return "Current Salesforce Tab";
}

function makeId(prefix: string): string {
  return `${prefix}:${Date.now()}:${Math.random().toString(36).slice(2)}`;
}

async function getActiveTab(): Promise<chrome.tabs.Tab | null> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab ?? null;
}

async function openLink(url: string): Promise<void> {
  await chrome.tabs.create({ url });
  window.close();
}

function downloadJsonFile(filename: string, value: unknown): void {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function makeQuickLinksExportFilename(date: Date): string {
  const pad = (value: number) => value.toString().padStart(2, "0");
  const timestamp = [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    "-",
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds())
  ].join("");
  return `quick-links-${timestamp}.json`;
}

function parseQuickLinksImport(content: string): QuickLink[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error("Invalid JSON file.");
  }

  if (!parsed || typeof parsed !== "object" || !Array.isArray((parsed as Partial<QuickLinksExportFile>).quickLinks)) {
    throw new Error("Import file must contain a quickLinks array.");
  }

  const links = (parsed as Partial<QuickLinksExportFile>).quickLinks;
  if (!links || links.length === 0) {
    throw new Error("Import file does not contain any quick links.");
  }

  return links.map((link, index) => normalizeImportedQuickLink(link, index));
}

function normalizeImportedQuickLink(value: unknown, index: number): QuickLink {
  if (!value || typeof value !== "object") {
    throw new Error(`Invalid quick link at item ${index + 1}.`);
  }

  const candidate = value as Partial<QuickLink>;
  if (
    typeof candidate.label !== "string" ||
    typeof candidate.url !== "string" ||
    typeof candidate.categoryPath !== "string" ||
    !isQuickLinkSource(candidate.source)
  ) {
    throw new Error(`Invalid quick link fields at item ${index + 1}.`);
  }

  const url = normalizeQuickLinkUrl(candidate.url);
  if (!url) {
    throw new Error(`Invalid Salesforce URL at item ${index + 1}.`);
  }

  return {
    id: typeof candidate.id === "string" && candidate.id.trim() ? candidate.id : makeId("import"),
    label: candidate.label.trim(),
    url,
    categoryPath: candidate.categoryPath.trim(),
    source: candidate.source,
    order: index
  };
}

async function loadQuickLinks(): Promise<QuickLink[]> {
  const result = await chrome.storage.local.get(QUICK_LINK_STORAGE_KEY);
  const value = result[QUICK_LINK_STORAGE_KEY];
  if (!Array.isArray(value)) {
    return [];
  }

  const savedLinks = value.filter(isQuickLink);
  const normalizedLinks = savedLinks
    .map((link, index) => ({
      ...link,
      url: normalizeQuickLinkUrl(link.url),
      order: Number.isFinite(link.order) ? link.order : index
    }))
    .filter((link) => Boolean(link.url));

  if (JSON.stringify(savedLinks) !== JSON.stringify(normalizedLinks)) {
    await saveQuickLinks(normalizedLinks);
  }

  return normalizedLinks;
}

async function saveQuickLinks(links: QuickLink[]): Promise<void> {
  await chrome.storage.local.set({ [QUICK_LINK_STORAGE_KEY]: links });
}

async function loadTabOrder(): Promise<PopupTab[]> {
  const result = await chrome.storage.local.get(TAB_ORDER_STORAGE_KEY);
  const value = result[TAB_ORDER_STORAGE_KEY];
  if (!Array.isArray(value)) {
    return DEFAULT_TAB_ORDER;
  }

  const tabs = value.filter(isPopupTab);
  const mergedTabs = [...tabs, ...DEFAULT_TAB_ORDER.filter((tabName) => !tabs.includes(tabName))];
  return mergedTabs.slice(0, DEFAULT_TAB_ORDER.length);
}

async function saveTabOrder(order: PopupTab[]): Promise<void> {
  await chrome.storage.local.set({ [TAB_ORDER_STORAGE_KEY]: order });
}

function isQuickLink(value: unknown): value is QuickLink {
  if (!value || typeof value !== "object") {
    return false;
  }
  const candidate = value as Partial<QuickLink>;
  return (
    typeof candidate.id === "string" &&
    typeof candidate.label === "string" &&
    typeof candidate.url === "string" &&
    typeof candidate.categoryPath === "string" &&
    (candidate.source === "builtin" || candidate.source === "current-tab")
  );
}

function normalizeQuickLinkUrl(urlValue: string): string {
  if (urlValue.startsWith("/lightning")) {
    return urlValue;
  }

  return extractLightningPath(urlValue) ?? "";
}

function isQuickLinkSource(value: unknown): value is QuickLinkSource {
  return value === "builtin" || value === "current-tab";
}

function isPopupTab(value: unknown): value is PopupTab {
  return value === "quick-links" || value === "tools";
}

createRoot(document.getElementById("popup-root")!).render(
  <React.StrictMode>
    <PopupApp />
  </React.StrictMode>
);
