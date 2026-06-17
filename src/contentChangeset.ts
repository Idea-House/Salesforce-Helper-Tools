import type {
  BackgroundRequest,
  BackgroundResponse,
  ChangeSetZipResponse,
  ContentScriptResponse,
  ContentScriptRequest,
  MetadataComponent,
  MetadataComponentListResponse,
  MetadataTypeSummary,
  SalesforceField,
  ShowFieldApiNamesResponse,
  SalesforceOrg
} from "./types";

type PendingStatus = "Pending" | "Added" | "Missing" | "Error";

type PendingItem = {
  metadataType: string;
  componentName: string;
  displayName: string;
  detailType?: string;
  componentId?: string;
  status: PendingStatus;
  addedAt?: number;
  message?: string;
};

type StoredState = {
  selectedMetadataType: string;
  componentQuery: string;
  visibleLimit: number;
};

const PANEL_ID = "sfdc-cs-helper";
const STYLE_ID = "sfdc-cs-helper-style";
const FIELD_API_STYLE_ID = "sfdc-field-api-style";
const FIELD_API_LINK_CLASS = "sfdc-field-api-link";
const FIELD_API_COPIED_CLASS = "sfdc-field-api-copied";
const STATE_KEY_PREFIX = "sfdcChangesetListHelperState";
const FRAME_CLAIM_REQUEST = "SFDC_CS_HELPER_CLAIM";
const FRAME_CLAIM_RESPONSE = "SFDC_CS_HELPER_CLAIM_RESULT";
const FRAME_CLAIM_TIMEOUT_MS = 150;
const INPUT_DEBOUNCE_MS = 180;
const INITIAL_VISIBLE_LIMIT = 200;
const VISIBLE_LIMIT_STEP = 200;

const TYPE_ALIASES: Record<string, string[]> = {
  ApexClass: ["ApexClass", "Apex Class", "Class", "Apex クラス"],
  ApexComponent: ["ApexComponent", "Visualforce Component", "Visualforce コンポーネント"],
  ApexPage: ["ApexPage", "Visualforce Page", "Visualforce ページ"],
  ApexTrigger: ["ApexTrigger", "Apex Trigger", "Trigger", "Apex トリガ"],
  CustomApplication: ["CustomApplication", "Custom Application", "Application", "アプリケーション"],
  CustomField: ["CustomField", "Custom Field", "Field", "カスタム項目"],
  CustomLabel: ["CustomLabel", "Custom Label", "カスタム表示ラベル"],
  CustomObject: ["CustomObject", "Custom Object", "Object", "カスタムオブジェクト"],
  CustomTab: ["CustomTab", "Custom Tab", "カスタムタブ"],
  Dashboard: ["Dashboard", "ダッシュボード"],
  EmailTemplate: ["EmailTemplate", "Email Template", "メールテンプレート"],
  Flow: ["Flow", "フロー"],
  Layout: ["Layout", "Page Layout", "ページレイアウト"],
  LightningComponentBundle: ["LightningComponentBundle", "Lightning Web Component", "LWC"],
  PermissionSet: ["PermissionSet", "Permission Set", "権限セット"],
  Profile: ["Profile", "プロファイル"],
  Report: ["Report", "レポート"],
  StaticResource: ["StaticResource", "Static Resource", "静的リソース"],
  Workflow: ["Workflow", "ワークフロー"]
};

let orgPromise: Promise<SalesforceOrg> | null = null;
let metadataTypesPromise: Promise<MetadataTypeSummary[]> | null = null;
let existingPackageComponentIdsPromise: Promise<Set<string>> | null = null;
let existingPackageComponentIds = new Set<string>();
let existingPackageComponentIdsChangeSetId = "";
const componentPromises = new Map<string, Promise<MetadataComponentListResponse>>();
const selectedComponentKeys = new Set<string>();
const frameInstanceId = makeFrameInstanceId();
let pendingItems: PendingItem[] = [];
let claimedFrameId: string | null = null;
let filterTimer: number | undefined;
let isPanelExpanded = false;
let isChangeSetZipDownloadRunning = false;
let activeLockedAction: string | null = null;

installFrameClaimBroker();
installFieldApiNameMessageListener();
void bootstrapWhenReady();

function installFieldApiNameMessageListener() {
  chrome.runtime.onMessage.addListener(
    (request: ContentScriptRequest, _sender, sendResponse: (response: ContentScriptResponse<ShowFieldApiNamesResponse>) => void) => {
      if (!request || (request.type !== "SHOW_FIELD_API_NAMES" && request.type !== "TOGGLE_FIELD_API_NAMES")) {
        return false;
      }

      toggleFieldApiNames()
        .then((data) => sendResponse({ ok: true, data }))
        .catch((error: unknown) => {
          sendResponse({
            ok: false,
            error: {
              message: error instanceof Error ? error.message : "Failed to show field API names.",
              detail: error instanceof Error ? error.stack : undefined
            }
          });
        });

      return true;
    }
  );
}

function bootstrapWhenReady() {
  const tryRender = async () => {
    if (!isClassicChangeSetAddPage()) {
      document.getElementById(PANEL_ID)?.remove();
      setEditPageVisible(true);
      return false;
    }
    if (document.getElementById(PANEL_ID)) {
      setEditPageVisible(!isPanelExpanded);
      void refreshExistingPackageComponentIdsIfNeeded();
      return true;
    }
    if (!(await claimFrameRenderSlot())) {
      return true;
    }
    injectStyles();
    await renderPanel();
    return true;
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => void tryRender(), { once: true });
  } else {
    void tryRender();
  }

  const observer = new MutationObserver(() => {
    void tryRender();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  window.setInterval(() => void tryRender(), 1000);
}

function isClassicChangeSetAddPage(): boolean {
  const url = location.href.toLowerCase();
  const hasClassicPage = Boolean(document.querySelector(".bPageBlock, .pbBody, .pbHeader, .setupTab"));
  return hasClassicPage && /addtopackage|changemgmt.*add|package.*add|changeset.*add/.test(url);
}

function installFrameClaimBroker() {
  if (!isTopFrame()) {
    return;
  }

  window.addEventListener("message", (event) => {
    const data = event.data as { type?: unknown; frameId?: unknown; href?: unknown } | undefined;
    if (!data || data.type !== FRAME_CLAIM_REQUEST || typeof data.frameId !== "string") {
      return;
    }

    const href = typeof data.href === "string" ? data.href : "";
    const allowed = !claimedFrameId || claimedFrameId === data.frameId || /addtopackage|changemgmt.*add|package.*add|changeset.*add/i.test(href);
    if (allowed) {
      claimedFrameId = data.frameId;
    }

    event.source?.postMessage(
      {
        type: FRAME_CLAIM_RESPONSE,
        frameId: data.frameId,
        href: typeof data.href === "string" ? data.href : "",
        allowed
      },
      { targetOrigin: "*" }
    );
  });
}

function claimFrameRenderSlot(): Promise<boolean> {
  if (isTopFrame()) {
    claimedFrameId = frameInstanceId;
    return Promise.resolve(true);
  }

  return new Promise((resolve) => {
    let settled = false;
    const timeout = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        window.removeEventListener("message", handleResponse);
        resolve(false);
      }
    }, FRAME_CLAIM_TIMEOUT_MS);

    const handleResponse = (event: MessageEvent) => {
      const data = event.data as { type?: unknown; frameId?: unknown; allowed?: unknown } | undefined;
      if (!data || data.type !== FRAME_CLAIM_RESPONSE || data.frameId !== frameInstanceId) {
        return;
      }

      settled = true;
      window.clearTimeout(timeout);
      window.removeEventListener("message", handleResponse);
      resolve(data.allowed === true);
    };

    window.addEventListener("message", handleResponse);
    getTopWindow().postMessage(
      {
        type: FRAME_CLAIM_REQUEST,
        frameId: frameInstanceId,
        href: location.href
      },
      "*"
    );
  });
}

function isTopFrame(): boolean {
  try {
    return window.self === window.top;
  } catch {
    return false;
  }
}

function getTopWindow(): Window {
  try {
    return window.top ?? window;
  } catch {
    return window;
  }
}

function makeFrameInstanceId(): string {
  const cryptoValue = globalThis.crypto?.randomUUID?.();
  return cryptoValue ?? `${Date.now()}:${Math.random().toString(36).slice(2)}`;
}

async function renderPanel() {
  const state = await loadState();
  pendingItems = [];
  isPanelExpanded = false;
  if (document.getElementById(PANEL_ID)) {
    return;
  }
  const panel = document.createElement("section");
  panel.id = PANEL_ID;
  panel.innerHTML = `
    <div class="sfdc-cs-header">
      <div>
        <h2>Salesforce Helper Tools - Bulk Add to Change Set</h2>
        <p data-role="status">Loading metadata...</p>
      </div>
      <button type="button" data-action="toggle-panel" aria-expanded="false">Expand</button>
    </div>

    <div class="sfdc-cs-body" data-role="panel-body" hidden>
      <div class="sfdc-cs-toolbar">
        <label>
          <span>Metadata type</span>
          <select data-role="metadata-type"></select>
        </label>
        <label>
          <span>Keyword</span>
          <input type="search" data-role="component-filter" value="${escapeAttribute(state.componentQuery)}" autocomplete="off" />
        </label>
      </div>

      <div class="sfdc-cs-actions">
        <button type="button" data-action="add-selected">Add selected to card</button>
        <button type="button" class="primary" data-action="post-card-ids">Post all card IDs</button>
        <button type="button" data-action="download-change-set-zip">Download change set ZIP</button>
        <button type="button" data-action="clear-card">Clear card</button>
      </div>

      <div data-role="component-list" class="sfdc-cs-component-list"></div>
      <div data-role="pending-card" class="sfdc-cs-pending-card">${renderPendingCard(pendingItems, state.selectedMetadataType)}</div>
    </div>
  `;

  panel.addEventListener("change", (event) => {
    void handlePanelChange(event);
  });
  panel.addEventListener("input", (event) => {
    void handlePanelInput(event);
  });
  panel.addEventListener("click", (event) => {
    void handlePanelClick(event);
  });

  insertPanel(panel);
  setPanelExpanded(false);
  await initializeExistingPackageComponentIds({ forceRefresh: true, renderAfterLoad: false });
  const selectedType = await renderTypeSelector(state.selectedMetadataType);
  await selectMetadataType(selectedType, { resetLimit: false });
  renderStatus(getScreenStatusText());
}

async function handlePanelChange(event: Event) {
  if (activeLockedAction) {
    event.preventDefault();
    return;
  }

  const target = event.target;
  if (target instanceof HTMLSelectElement && target.dataset.role === "metadata-type") {
    await selectMetadataType(target.value, { resetLimit: true });
    return;
  }

  if (target instanceof HTMLInputElement && target.type === "checkbox" && target.dataset.key) {
    target.checked ? selectedComponentKeys.add(target.dataset.key) : selectedComponentKeys.delete(target.dataset.key);
    renderStatus(`${selectedComponentKeys.size} component(s) selected.`);
  }
}

async function handlePanelInput(event: Event) {
  if (activeLockedAction) {
    event.preventDefault();
    return;
  }

  const target = event.target;
  if (target instanceof HTMLInputElement && target.dataset.role === "component-filter") {
    if (filterTimer) {
      window.clearTimeout(filterTimer);
    }
    filterTimer = window.setTimeout(() => {
      void saveStatePatch({ componentQuery: target.value, visibleLimit: INITIAL_VISIBLE_LIMIT });
      void renderComponentList({ resetSelection: false, visibleLimit: INITIAL_VISIBLE_LIMIT, componentQuery: target.value });
    }, INPUT_DEBOUNCE_MS);
  }
}

async function handlePanelClick(event: Event) {
  if (activeLockedAction) {
    event.preventDefault();
    return;
  }

  const target = event.target;
  if (!(target instanceof HTMLElement)) {
    return;
  }

  if (target.dataset.action === "toggle-panel") {
    setPanelExpanded(!isPanelExpanded);
    return;
  }

  if (target.dataset.action === "add-selected") {
    await addSelectedComponentsToCard();
    return;
  }

  if (target.dataset.action === "post-card-ids") {
    await postAllCardIdsToChangeSet();
    return;
  }

  if (target.dataset.action === "download-change-set-zip") {
    await downloadChangeSetZip(target);
    return;
  }

  if (target.dataset.action === "clear-card") {
    selectedComponentKeys.clear();
    await savePendingItems([]);
    await renderPendingCardIntoPanel();
    await renderComponentList({ resetSelection: true });
    renderStatus("Pending card cleared.");
    return;
  }

  if (target.dataset.action === "show-more") {
    const state = await loadState();
    const nextLimit = state.visibleLimit + VISIBLE_LIMIT_STEP;
    await saveStatePatch({ visibleLimit: nextLimit });
    await renderComponentList({ resetSelection: false, visibleLimit: nextLimit, componentQuery: getCurrentComponentQuery() });
    return;
  }

  if (target.dataset.action === "remove-card-item") {
    const key = target.dataset.key;
    if (key) {
      const nextItems = (await loadPendingItems()).filter((item) => pendingKey(item) !== key);
      await savePendingItems(nextItems);
      await renderPendingCardIntoPanel();
      await renderComponentList({ resetSelection: true });
      renderStatus("Removed component from pending card.");
    }
    return;
  }

  if (target.dataset.role === "component-check") {
    const input = target instanceof HTMLInputElement ? target : target.querySelector<HTMLInputElement>("input");
    const key = input?.dataset.key;
    if (key) {
      input?.checked ? selectedComponentKeys.add(key) : selectedComponentKeys.delete(key);
      renderStatus(`${selectedComponentKeys.size} component(s) selected.`);
    }
  }
}

async function downloadChangeSetZip(button: HTMLElement) {
  if (isChangeSetZipDownloadRunning || activeLockedAction) {
    renderStatus("ZIP download is already running.");
    return;
  }

  const packageName = getCurrentChangeSetName();
  if (!packageName) {
    renderStatus("Change set name was not found on this page.", true);
    return;
  }

  isChangeSetZipDownloadRunning = true;
  lockPanelControls("download-change-set-zip", "Downloading...");

  try {
    renderStatus("Downloading change set ZIP...");
    renderStatus(`Starting retrieve: ${packageName}`);
    const org = await loadOrg();
    renderStatus(`Waiting for completion: ${packageName}`);
    const result = await sendMessage<ChangeSetZipResponse>({ type: "RETRIEVE_CHANGE_SET_ZIP", org, packageName });
    renderStatus(`ZIP download completed: ${result.filename}`);
  } catch (error) {
    renderStatus(error instanceof Error ? error.message : "Failed to download change set ZIP.", true);
  } finally {
    isChangeSetZipDownloadRunning = false;
    unlockPanelControls();
  }
}

function insertPanel(panel: HTMLElement) {
  const editPage = document.querySelector<HTMLFormElement>("form#editPage");
  if (editPage) {
    editPage.insertAdjacentElement("beforebegin", panel);
    return;
  }

  const anchor = document.querySelector(".bPageBlock, .pbBody, .pbHeader, .setupBlock");
  if (anchor) {
    anchor.insertAdjacentElement("beforebegin", panel);
    return;
  }
  document.body.prepend(panel);
}

function setPanelExpanded(expanded: boolean) {
  isPanelExpanded = expanded;
  const panel = document.getElementById(PANEL_ID);
  const body = panel?.querySelector<HTMLElement>("[data-role='panel-body']");
  const button = panel?.querySelector<HTMLButtonElement>("[data-action='toggle-panel']");

  if (body) {
    body.hidden = !expanded;
  }
  if (button) {
    button.textContent = expanded ? "Collapse" : "Expand";
    button.setAttribute("aria-expanded", String(expanded));
  }

  setEditPageVisible(!expanded);
}

function setEditPageVisible(visible: boolean) {
  const editPage = document.querySelector<HTMLFormElement>("form#editPage");
  if (editPage) {
    editPage.style.display = visible ? "" : "none";
  }
}

function getCurrentComponentQuery(): string {
  return document.querySelector<HTMLInputElement>(`#${PANEL_ID} [data-role='component-filter']`)?.value ?? "";
}

function lockPanelControls(action: string, busyLabel: string) {
  activeLockedAction = action;
  const panel = document.getElementById(PANEL_ID);
  if (!panel) {
    return;
  }

  for (const control of Array.from(panel.querySelectorAll<HTMLButtonElement | HTMLInputElement | HTMLSelectElement>("button, input, select"))) {
    if (!control.dataset.previousDisabled) {
      control.dataset.previousDisabled = String(control.disabled);
    }

    if (control instanceof HTMLButtonElement && control.dataset.action === action) {
      if (!control.dataset.originalText) {
        control.dataset.originalText = control.textContent ?? "";
      }
      control.textContent = busyLabel;
    }

    control.disabled = true;
  }
}

function unlockPanelControls() {
  const panel = document.getElementById(PANEL_ID);
  activeLockedAction = null;
  if (!panel) {
    return;
  }

  for (const control of Array.from(panel.querySelectorAll<HTMLButtonElement | HTMLInputElement | HTMLSelectElement>("button, input, select"))) {
    control.disabled = control.dataset.previousDisabled === "true";
    delete control.dataset.previousDisabled;

    if (control instanceof HTMLButtonElement && control.dataset.originalText !== undefined) {
      control.textContent = control.dataset.originalText;
      delete control.dataset.originalText;
    }
  }
}

async function initializeExistingPackageComponentIds(options: { forceRefresh: boolean; renderAfterLoad: boolean }) {
  try {
    const changesetId = getCurrentChangeSetId();
    existingPackageComponentIds = await loadExistingPackageComponentIds(options.forceRefresh);
    existingPackageComponentIdsChangeSetId = changesetId;
  } catch (error) {
    existingPackageComponentIds = new Set<string>();
    existingPackageComponentIdsChangeSetId = "";
    console.warn(formatExistingComponentsError(error));
  }

  if (options.renderAfterLoad) {
    await renderComponentList({ resetSelection: true });
  }
}

async function refreshExistingPackageComponentIdsIfNeeded() {
  const changesetId = getCurrentChangeSetId();
  if (!changesetId || changesetId === existingPackageComponentIdsChangeSetId) {
    return;
  }

  await initializeExistingPackageComponentIds({ forceRefresh: true, renderAfterLoad: true });
}

async function loadExistingPackageComponentIds(forceRefresh: boolean): Promise<Set<string>> {
  if (forceRefresh) {
    existingPackageComponentIdsPromise = null;
  }

  if (existingPackageComponentIdsPromise) {
    return existingPackageComponentIdsPromise;
  }

  existingPackageComponentIdsPromise = fetchExistingPackageComponentIds();
  return existingPackageComponentIdsPromise;
}

async function fetchExistingPackageComponentIds(): Promise<Set<string>> {
  const changesetId = getCurrentChangeSetId();
  if (!changesetId) {
    throw new Error("Change set ID could not be found in the URL.");
  }

  const detailUrl = new URL(`/${changesetId}`, location.origin);
  detailUrl.searchParams.set("_", Date.now().toString());

  const response = await fetch(detailUrl.toString(), {
    method: "GET",
    credentials: "include"
  });

  if (!response.ok) {
    throw new Error(`Failed to load change set details: ${response.status} ${response.statusText}`);
  }

  return extractExistingPackageComponentIds(await response.text());
}

function getCurrentChangeSetId(): string {
  return location.href.match(/\b033[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?\b/)?.[0] ?? "";
}

function getCurrentChangeSetName(): string {
  const candidates = [
    document.querySelector<HTMLElement>(".pageDescription")?.textContent,
    document.title
  ];

  for (const candidate of candidates) {
    const normalized = normalizeChangeSetName(candidate ?? "");
    if (normalized) {
      return normalized;
    }
  }

  return "";
}

function normalizeChangeSetName(value: string): string {
  const normalized = normalizeVisibleText(value)
    .replace(/^.*?(?:変更セットに追加|Add(?:ing)?\s+(?:to\s+Change\s+Set|Components?\s+to\s+Change\s+Set))\s*[:：]\s*/i, "")
    .replace(/\s*[-|]\s*Salesforce.*$/i, "")
    .trim();
  return /^(設定|送信変更セット|変更セット|Setup|Outbound Change Sets?|Change Sets?)$/i.test(normalized) ? "" : normalized;
}

function extractExistingPackageComponentIds(html: string): Set<string> {
  const ids = new Set<string>();
  const documentFromResponse = new DOMParser().parseFromString(html, "text/html");
  const componentNameCells = Array.from(documentFromResponse.querySelectorAll<HTMLTableCellElement>("td[id$=':componentName']"));

  for (const cell of componentNameCells) {
    const idFromCell = cell.id.match(/^([a-zA-Z0-9]{15}):componentName$/)?.[1] ?? "";
    const normalized = toSalesforceId15(idFromCell);
    if (normalized) {
      ids.add(normalized);
    }
  }

  return ids;
}

function formatExistingComponentsError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (message.startsWith("Change set ID") || message.startsWith("Failed to load change set details")) {
    return message;
  }
  return `Failed to load change set details: ${message}`;
}

async function renderTypeSelector(preferredType: string): Promise<string> {
  const select = document.querySelector<HTMLSelectElement>(`#${PANEL_ID} [data-role='metadata-type']`);
  if (!select) {
    return "";
  }

  try {
    const types = await loadMetadataTypes(false);
    const currentType = resolveMetadataType(preferredType, types) || types[0]?.xmlName || "";
    select.innerHTML = types.map((type) => `
      <option value="${escapeAttribute(type.xmlName)}" ${type.xmlName === currentType ? "selected" : ""}>
        ${escapeHtml(type.label)}
      </option>
    `).join("");
    const selectedType = resolveMetadataType(select.value || currentType, types) || types[0]?.xmlName || "";
    if (selectedType) {
      select.value = selectedType;
      await saveStatePatch({ selectedMetadataType: selectedType });
    }
    return selectedType;
  } catch (error) {
    renderStatus(error instanceof Error ? error.message : "Failed to load metadata types.", true);
    return "";
  }
}

async function selectMetadataType(metadataType: string, options: { resetLimit: boolean }) {
  const types = await loadMetadataTypes(false);
  const selectedType = resolveMetadataType(metadataType, types) || types[0]?.xmlName || "";
  if (!selectedType) {
    return;
  }

  selectedComponentKeys.clear();
  await saveStatePatch({
    selectedMetadataType: selectedType,
    visibleLimit: options.resetLimit ? INITIAL_VISIBLE_LIMIT : (await loadState()).visibleLimit
  });

  const select = document.querySelector<HTMLSelectElement>(`#${PANEL_ID} [data-role='metadata-type']`);
  if (select && select.value !== selectedType) {
    select.value = selectedType;
  }

  await renderComponentList({ resetSelection: true });
  await renderPendingCardIntoPanel();
}

async function renderComponentList(options: { resetSelection: boolean; visibleLimit?: number; componentQuery?: string }) {
  const root = document.querySelector<HTMLElement>(`#${PANEL_ID} [data-role='component-list']`);
  if (!root) {
    return;
  }

  if (options.resetSelection) {
    selectedComponentKeys.clear();
  }

  const state = await loadState();
  const types = await loadMetadataTypes(false);
  const metadataType = resolveMetadataType(state.selectedMetadataType || getSelectedMetadataType(), types) || types[0]?.xmlName || "";
  if (!metadataType) {
    root.innerHTML = `<p class="sfdc-cs-note">Select a metadata type.</p>`;
    return;
  }

  const select = document.querySelector<HTMLSelectElement>(`#${PANEL_ID} [data-role='metadata-type']`);
  if (select && select.value !== metadataType) {
    select.value = metadataType;
  }
  if (state.selectedMetadataType !== metadataType) {
    await saveStatePatch({ selectedMetadataType: metadataType });
  }

  root.innerHTML = `<p class="sfdc-cs-note">Loading ${escapeHtml(metadataType)} components...</p>`;

  try {
    const componentResponse = await loadMetadataComponents(metadataType, false);
    const components = componentResponse.components;
    const pendingKeys = new Set((await loadPendingItems()).map(pendingKey));
    const availableComponents = filterAvailableComponents(components, pendingKeys);
    const filtered = filterComponents(availableComponents, options.componentQuery ?? state.componentQuery);
    const visibleLimit = options.visibleLimit ?? state.visibleLimit;
    const visible = filtered.slice(0, visibleLimit);

    root.innerHTML = `
      <div class="sfdc-cs-list-heading">
        <span>${filtered.length} match(es)</span>
      </div>
      <div class="sfdc-cs-list-rows">
        ${componentResponse.unavailableMessage
          ? `<p class="sfdc-cs-note">${escapeHtml(componentResponse.unavailableMessage)}</p>`
          : visible.map((component) => renderComponentRow(component)).join("") || `<p class="sfdc-cs-note">No components match the keyword.</p>`}
      </div>
      ${filtered.length > visible.length ? `<button type="button" data-action="show-more">Show ${Math.min(VISIBLE_LIMIT_STEP, filtered.length - visible.length)} more</button>` : ""}
    `;
    renderStatus(componentResponse.unavailableMessage ? "0 component(s) shown." : `${visible.length} of ${filtered.length} component(s) shown.`);
  } catch (error) {
    root.innerHTML = `<p class="sfdc-cs-error">${escapeHtml(error instanceof Error ? error.message : "Failed to load components.")}</p>`;
  }
}

function renderComponentRow(component: MetadataComponent): string {
  const key = componentKey(component.metadataType, component.fullName);
  const checked = selectedComponentKeys.has(key) ? "checked" : "";
  return `
    <label class="sfdc-cs-component-row" data-role="component-check">
      <input type="checkbox" data-key="${escapeAttribute(key)}" ${checked} />
      <span>
        ${component.detailType ? `<small>${escapeHtml(component.detailType)}</small>` : ""}
        <strong>${escapeHtml(component.displayName)}</strong>
        <em>${escapeHtml(component.fullName)}</em>
      </span>
    </label>
  `;
}

async function addSelectedComponentsToCard() {
  if (selectedComponentKeys.size === 0) {
    renderStatus("Select components first.", true);
    return;
  }

  const state = await loadState();
  const componentResponse = await loadMetadataComponents(state.selectedMetadataType, false);
  const components = componentResponse.components;
  const byKey = new Map(components.map((component) => [componentKey(component.metadataType, component.fullName), component]));
  const pendingItems = await loadPendingItems();
  const existingKeys = new Set(pendingItems.map(pendingKey));
  const nextItems = [...pendingItems];
  const selectedItems = Array.from(selectedComponentKeys)
    .map((key) => byKey.get(key))
    .filter((component): component is MetadataComponent => Boolean(component))
    .map((component) => metadataComponentToPendingItem(component));
  let added = 0;
  let captured = 0;

  for (const item of selectedItems) {
    const key = pendingKey(item);
    if (existingKeys.has(key)) {
      continue;
    }
    const componentId = normalizeSalesforceId(item.componentId ?? "");
    if (componentId) {
      captured += 1;
    }
    nextItems.push({
      ...item,
      componentId,
      status: componentId ? "Pending" : "Error",
      message: componentId ? undefined : "Component ID was not returned by the metadata API."
    });
    existingKeys.add(key);
    added += 1;
  }

  selectedComponentKeys.clear();
  await savePendingItems(nextItems);
  await renderComponentList({ resetSelection: true });
  await renderPendingCardIntoPanel();
  renderStatus(`Added ${added} component(s) to the pending card. ${captured} ID(s) captured.`);
}

async function postAllCardIdsToChangeSet() {
  if (activeLockedAction) {
    renderStatus("Another action is already running.");
    return;
  }

  const pendingItems = await loadPendingItems();
  const postableItems = pendingItems.filter((item) => item.status === "Pending" && item.componentId);
  if (postableItems.length === 0) {
    renderStatus("No pending card components have captured Salesforce IDs.", true);
    return;
  }

  const form = getChangeSetAddForm();
  if (!form) {
    renderStatus("Salesforce change set add form was not found.", true);
    return;
  }

  const saveButton = getSalesforceSaveButton(form);
  if (!saveButton) {
    renderStatus('Salesforce "save" button was not found in the change set form.', true);
    return;
  }

  lockPanelControls("post-card-ids", "Posting...");

  try {
    const nextItems = updatePendingItems(pendingItems, postableItems, "Added", `POST submitted with ${postableItems.length} ID(s).`);
    await savePendingItems(nextItems);
    await renderPendingCardIntoPanel();
    lockPanelControls("post-card-ids", "Posting...");
    renderStatus("Posting component IDs to the change set...");
    const postableIds = postableItems.map((item) => item.componentId).filter((id): id is string => Boolean(id));
    rememberExistingPackageComponentIds(postableIds);
    postIdsWithExistingForm(form, saveButton, postableIds);
  } catch (error) {
    unlockPanelControls();
    renderStatus(error instanceof Error ? error.message : "Failed to post component IDs to the change set.", true);
  }
}

function getChangeSetAddForm(): HTMLFormElement | null {
  return Array.from(document.querySelectorAll<HTMLFormElement>("form")).find((form) =>
    Boolean(form.querySelector("[name='save'], input[name='entityType'], input[name='_CONFIRMATIONTOKEN']"))
  ) ?? null;
}

function getSalesforceSaveButton(form: HTMLFormElement): HTMLElement | null {
  return Array.from(form.querySelectorAll<HTMLElement>("input[name='save'], button[name='save']")).find((element) => {
    if (element instanceof HTMLInputElement) {
      return /submit|button|image/i.test(element.type);
    }
    return true;
  }) ?? null;
}

function postIdsWithExistingForm(form: HTMLFormElement, saveButton: HTMLElement, ids: string[]) {
  for (const input of Array.from(form.querySelectorAll<HTMLInputElement>("input[name='ids']"))) {
    input.remove();
  }

  const appendHidden = (value: string) => {
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = "ids";
    input.value = value;
    form.append(input);
  };

  for (const id of Array.from(new Set(ids))) {
    appendHidden(id);
  }

  saveButton.click();
}

async function renderPendingCardIntoPanel() {
  const root = document.querySelector<HTMLElement>(`#${PANEL_ID} [data-role='pending-card']`);
  if (!root) {
    return;
  }
  root.innerHTML = renderPendingCard(await loadPendingItems(), getSelectedMetadataType());
}

function renderPendingCard(items: PendingItem[], currentType: string): string {
  const groups = groupPendingItems(items);
  const counts = countPendingStatuses(items);
  const visibleGroups = Array.from(groups.entries());

  return `
    <div class="sfdc-cs-card-heading">
      <h3>Pending card</h3>
      <span>Pending: ${counts.Pending}</span>
      <span>Error: ${counts.Error}</span>
    </div>
    ${items.length === 0 ? `<p class="sfdc-cs-note">No components in the card.</p>` : visibleGroups.map(([metadataType, groupItems]) => `
      <details ${normalizeMetadataType(metadataType) === normalizeMetadataType(currentType) ? "open" : ""}>
        <summary>${escapeHtml(metadataType)} (${groupItems.length})</summary>
        <div class="sfdc-cs-card-items">
          ${groupItems.slice(0, INITIAL_VISIBLE_LIMIT).map((item) => renderPendingItem(item)).join("")}
        </div>
      </details>
    `).join("")}
  `;
}

function renderPendingItem(item: PendingItem): string {
  const key = pendingKey(item);
  return `
    <div class="sfdc-cs-card-item ${item.status.toLowerCase()}">
      <span>
        <strong>${escapeHtml(item.displayName)}</strong>
        <em>${escapeHtml(item.componentName)}</em>
        ${item.componentId ? "" : `<small>ID: not captured</small>`}
        ${item.detailType ? `<small>${escapeHtml(item.detailType)}</small>` : ""}
        ${item.message ? `<small>${escapeHtml(item.message)}</small>` : ""}
      </span>
      <span>${escapeHtml(item.status)}</span>
      <button type="button" data-action="remove-card-item" data-key="${escapeAttribute(key)}">Remove</button>
    </div>
  `;
}

function getSelectedMetadataType(): string {
  return document.querySelector<HTMLSelectElement>(`#${PANEL_ID} [data-role='metadata-type']`)?.value || "";
}

async function showFieldApiNames(): Promise<ShowFieldApiNamesResponse> {
  const objectName = requireLightningRecordObjectName();

  const org = await loadOrg();
  const fields = await sendMessage<SalesforceField[]>({ type: "DESCRIBE_OBJECT", org, objectName });
  const fieldNameByLabel = makeFieldNameByLabel(fields);
  const fieldNames = new Set(fields.map((field) => field.name));
  injectFieldApiStyles();

  let inserted = 0;
  const labelElements = document.querySelectorAll<HTMLSpanElement>("span.test-id__field-label");
  for (const labelElement of labelElements) {
    const label = normalizeVisibleText(labelElement.textContent ?? "");
    const fieldName = getFieldNameFromLightningDom(labelElement, objectName, fieldNames) ?? fieldNameByLabel.get(label);
    if (!fieldName || hasFieldApiLink(labelElement)) {
      continue;
    }

    labelElement.insertAdjacentElement("afterend", createFieldApiLink(fieldName));
    inserted += 1;
  }

  return { action: "shown", inserted, labels: labelElements.length, objectName };
}

async function toggleFieldApiNames(): Promise<ShowFieldApiNamesResponse> {
  const objectName = requireLightningRecordObjectName();
  const existingLinks = document.querySelectorAll(`.${FIELD_API_LINK_CLASS}`);
  if (existingLinks.length > 0) {
    removeFieldApiNames();
    return { action: "hidden", inserted: existingLinks.length, labels: existingLinks.length, objectName };
  }

  return showFieldApiNames();
}

function requireLightningRecordObjectName(): string {
  if (!isTopFrame()) {
    throw new Error("Show Field Api Name can run only in the top Salesforce frame.");
  }

  const objectName = getLightningRecordObjectName();
  if (!objectName) {
    throw new Error("Open a Salesforce Lightning record detail page and try again.");
  }

  return objectName;
}

function removeFieldApiNames() {
  document.querySelectorAll(`.${FIELD_API_LINK_CLASS}, .${FIELD_API_COPIED_CLASS}`).forEach((element) => element.remove());
}

function getLightningRecordObjectName(): string {
  const pathParts = location.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  const lightningIndex = pathParts.findIndex((part) => part === "lightning");
  const recordIndex = pathParts.findIndex((part, index) => index > lightningIndex && part === "r");
  if (lightningIndex < 0 || recordIndex < 0) {
    return "";
  }

  const [objectName, recordId, viewMode] = pathParts.slice(recordIndex + 1, recordIndex + 4);
  const isRecordId = /^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/.test(recordId ?? "");
  return objectName && isRecordId && viewMode === "view" ? objectName : "";
}

function makeFieldNameByLabel(fields: SalesforceField[]): Map<string, string> {
  const fieldNameByLabel = new Map<string, string>();
  for (const field of fields) {
    const label = normalizeVisibleText(field.label);
    if (label && !fieldNameByLabel.has(label)) {
      fieldNameByLabel.set(label, field.name);
    }
  }
  return fieldNameByLabel;
}

function getFieldNameFromLightningDom(labelElement: HTMLElement, objectName: string, fieldNames: Set<string>): string | undefined {
  const selector = "[data-target-selection-name]";
  const targetElement = labelElement.closest<HTMLElement>(selector);
  const targetSelectionName = targetElement?.dataset.targetSelectionName;
  if (!targetSelectionName) {
    return undefined;
  }

  const fieldName = extractRecordFieldName(targetSelectionName, objectName);
  return fieldName && fieldNames.has(fieldName) ? fieldName : undefined;
}

function extractRecordFieldName(targetSelectionName: string, objectName: string): string {
  const normalizedPrefix = "sfdc:RecordField.";
  const selection = targetSelectionName.startsWith(normalizedPrefix)
    ? targetSelectionName.slice(normalizedPrefix.length)
    : targetSelectionName;
  const expectedObjectPrefix = `${objectName}.`;

  if (!selection.startsWith(expectedObjectPrefix)) {
    return "";
  }

  return selection.slice(expectedObjectPrefix.length);
}

function hasFieldApiLink(labelElement: HTMLElement): boolean {
  return labelElement.nextElementSibling?.classList.contains(FIELD_API_LINK_CLASS) ?? false;
}

function createFieldApiLink(fieldName: string): HTMLSpanElement {
  const link = document.createElement("span");
  link.className = FIELD_API_LINK_CLASS;
  link.dataset.fieldApiName = fieldName;
  link.role = "link";
  link.tabIndex = 0;
  link.title = `Copy ${fieldName}`;
  link.textContent = `(${fieldName})`;

  link.addEventListener("click", () => {
    void copyFieldApiName(link, fieldName);
  });
  link.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      void copyFieldApiName(link, fieldName);
    }
  });

  return link;
}

async function copyFieldApiName(link: HTMLElement, fieldName: string) {
  await writeClipboardText(fieldName);
  showCopiedIndicator(link);
}

async function writeClipboardText(value: string) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value);
    return;
  }

  const textarea = document.createElement("textarea");
  textarea.value = value;
  textarea.style.position = "fixed";
  textarea.style.left = "-9999px";
  document.body.append(textarea);
  textarea.select();
  document.execCommand("copy");
  textarea.remove();
}

function showCopiedIndicator(link: HTMLElement) {
  if (link.nextElementSibling?.classList.contains(FIELD_API_COPIED_CLASS)) {
    link.nextElementSibling.remove();
  }

  const copied = document.createElement("span");
  copied.className = FIELD_API_COPIED_CLASS;
  copied.textContent = "Copied";
  link.insertAdjacentElement("afterend", copied);
  window.setTimeout(() => copied.remove(), 1000);
}

async function loadOrg(): Promise<SalesforceOrg> {
  orgPromise ??= sendMessage<SalesforceOrg>({ type: "GET_ORG" });
  return orgPromise;
}

async function loadMetadataTypes(forceRefresh: boolean): Promise<MetadataTypeSummary[]> {
  if (forceRefresh) {
    metadataTypesPromise = null;
  }
  metadataTypesPromise ??= loadOrg().then((org) =>
    sendMessage<MetadataTypeSummary[]>({ type: "LIST_METADATA_TYPES", org, forceRefresh })
  );
  return metadataTypesPromise;
}

async function loadMetadataComponents(metadataType: string, forceRefresh: boolean): Promise<MetadataComponentListResponse> {
  if (forceRefresh) {
    componentPromises.delete(metadataType);
  }
  const existing = componentPromises.get(metadataType);
  if (existing) {
    return existing;
  }
  const promise = loadOrg().then((org) =>
    sendMessage<MetadataComponentListResponse>({ type: "LIST_METADATA_COMPONENTS", org, metadataType, forceRefresh })
  );
  componentPromises.set(metadataType, promise);
  return promise;
}

async function sendMessage<T>(request: BackgroundRequest): Promise<T> {
  const response = await chrome.runtime.sendMessage(request) as BackgroundResponse<T>;
  if (!response.ok) {
    throw new Error(response.error.message);
  }
  return response.data;
}

async function loadState(): Promise<StoredState> {
  const key = await getOrgStorageKey(STATE_KEY_PREFIX);
  const result = await chrome.storage.local.get(key);
  const value = result[key] as Partial<StoredState> | undefined;
  return {
    selectedMetadataType: typeof value?.selectedMetadataType === "string" ? value.selectedMetadataType : "",
    componentQuery: typeof value?.componentQuery === "string" ? value.componentQuery : "",
    visibleLimit: typeof value?.visibleLimit === "number" ? value.visibleLimit : INITIAL_VISIBLE_LIMIT
  };
}

async function saveStatePatch(patch: Partial<StoredState>) {
  const key = await getOrgStorageKey(STATE_KEY_PREFIX);
  const current = await loadState();
  await chrome.storage.local.set({ [key]: { ...current, ...patch } });
}

async function loadPendingItems(): Promise<PendingItem[]> {
  return pendingItems
    .filter((item) => item && typeof item.metadataType === "string" && typeof item.componentName === "string")
    .map((item) => ({
      metadataType: toMetadataType(item.metadataType),
      componentName: item.componentName,
      displayName: item.displayName || item.componentName,
      detailType: item.detailType,
      componentId: typeof item.componentId === "string" ? item.componentId : undefined,
      status: isPendingStatus(item.status) ? item.status : "Pending",
      addedAt: typeof item.addedAt === "number" ? item.addedAt : undefined,
      message: typeof item.message === "string" ? item.message : undefined
    }));
}

async function savePendingItems(items: PendingItem[]) {
  pendingItems = items;
}

async function getOrgStorageKey(prefix: string): Promise<string> {
  const org = await loadOrg();
  return `${prefix}:${org.hostname}:${org.apiVersion}`;
}

function updatePendingItems(items: PendingItem[], targets: PendingItem[], status: PendingStatus, message?: string): PendingItem[] {
  const keys = new Set(targets.map(pendingKey));
  return items.map((item) => {
    if (!keys.has(pendingKey(item))) {
      return item;
    }
    return {
      ...item,
      status,
      addedAt: status === "Added" ? Date.now() : item.addedAt,
      message
    };
  });
}

function metadataComponentToPendingItem(component: MetadataComponent): PendingItem {
  return {
    metadataType: component.metadataType,
    componentName: component.fullName,
    displayName: component.displayName,
    detailType: component.detailType,
    componentId: component.componentId,
    status: "Pending"
  };
}

function filterAvailableComponents(components: MetadataComponent[], pendingKeys: Set<string>): MetadataComponent[] {
  return components.filter((component) => {
    if (pendingKeys.has(componentKey(component.metadataType, component.fullName))) {
      return false;
    }

    const componentId = toSalesforceId15(component.componentId ?? "");
    return !componentId || !existingPackageComponentIds.has(componentId);
  });
}

function rememberExistingPackageComponentIds(ids: string[]) {
  for (const id of ids) {
    const id15 = toSalesforceId15(id);
    if (id15) {
      existingPackageComponentIds.add(id15);
    }
  }
  existingPackageComponentIdsPromise = null;
}

function filterComponents(components: MetadataComponent[], query: string): MetadataComponent[] {
  const normalizedQuery = normalizeComparable(query);
  if (!normalizedQuery) {
    return components;
  }
  return components.filter((component) =>
    [component.fullName, component.displayName, component.detailType ?? "", component.metadataType]
      .some((value) => normalizeComparable(value).includes(normalizedQuery))
  );
}

function groupPendingItems(items: PendingItem[]): Map<string, PendingItem[]> {
  const groups = new Map<string, PendingItem[]>();
  for (const item of items) {
    const group = groups.get(item.metadataType);
    if (group) {
      group.push(item);
    } else {
      groups.set(item.metadataType, [item]);
    }
  }
  return groups;
}

function countPendingStatuses(items: PendingItem[]): Record<PendingStatus, number> {
  return items.reduce<Record<PendingStatus, number>>((counts, item) => {
    counts[item.status] += 1;
    return counts;
  }, { Pending: 0, Added: 0, Missing: 0, Error: 0 });
}

function normalizeSalesforceId(value: string): string {
  const trimmed = value.trim();
  return /^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/.test(trimmed) ? trimmed : "";
}

function toSalesforceId15(value: string): string {
  const normalized = normalizeSalesforceId(value);
  return normalized ? normalized.slice(0, 15) : "";
}

function toMetadataType(value: string): string {
  const normalized = normalizeComparable(value);
  const entry = Object.entries(TYPE_ALIASES).find(([metadataType, aliases]) =>
    normalizeComparable(metadataType) === normalized || aliases.some((alias) => normalizeComparable(alias) === normalized)
  );
  return entry?.[0] ?? normalizeVisibleText(value);
}

function resolveMetadataType(value: string, types: MetadataTypeSummary[]): string {
  const normalized = normalizeComparable(value);
  if (!normalized) {
    return "";
  }

  const type = types.find((candidate) =>
    [candidate.xmlName, candidate.sourceName, candidate.label].some((candidateValue) =>
      normalizeComparable(candidateValue) === normalized
    )
  );
  return type?.xmlName ?? "";
}

function isPendingStatus(value: unknown): value is PendingStatus {
  return value === "Pending" || value === "Added" || value === "Missing" || value === "Error";
}

function componentKey(metadataType: string, fullName: string): string {
  return `${normalizeMetadataType(metadataType)}::${normalizeComparable(fullName)}`;
}

function pendingKey(item: Pick<PendingItem, "metadataType" | "componentName">): string {
  return componentKey(item.metadataType, item.componentName);
}

function normalizeMetadataType(value: string): string {
  return normalizeComparable(toMetadataType(value));
}

function normalizeComparable(value: string): string {
  return normalizeVisibleText(value).toLowerCase().replace(/[.\s_/\\-]+/g, "");
}

function normalizeVisibleText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function renderStatus(message: string, isError = false) {
  const status = document.querySelector<HTMLElement>(`#${PANEL_ID} [data-role='status']`);
  if (!status) {
    return;
  }
  status.textContent = message;
  status.classList.toggle("is-error", isError);
}

function getScreenStatusText(): string {
  if (!isClassicChangeSetAddPage()) {
    return "This helper can run only on the Salesforce Classic outbound change set Add Components page.";
  }
  const type = getSelectedMetadataType();
  return `Ready. Salesforce type: ${type || "Unknown"}.`;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\"", "&quot;");
}

function escapeAttribute(value: string): string {
  return escapeHtml(value);
}

function injectFieldApiStyles() {
  if (document.getElementById(FIELD_API_STYLE_ID)) {
    return;
  }

  const style = document.createElement("style");
  style.id = FIELD_API_STYLE_ID;
  style.textContent = `
    .${FIELD_API_LINK_CLASS} {
      display: inline-flex;
      align-items: center;
      min-height: 18px;
      margin-left: 6px;
      border-radius: 3px;
      background: #fff1a8;
      color: #16325c;
      cursor: pointer;
      font-size: 11px;
      font-weight: 700;
      line-height: 1.2;
      padding: 1px 5px;
      text-decoration: underline;
      text-underline-offset: 2px;
      vertical-align: baseline;
    }

    .${FIELD_API_LINK_CLASS}:hover,
    .${FIELD_API_LINK_CLASS}:focus {
      background: #ffe36b;
      color: #032d60;
      outline: 1px solid #1b96ff;
      outline-offset: 1px;
    }

    .${FIELD_API_COPIED_CLASS} {
      display: inline-flex;
      align-items: center;
      min-height: 18px;
      margin-left: 5px;
      border-radius: 3px;
      background: #d9f7be;
      color: #1f5f2e;
      font-size: 11px;
      font-weight: 700;
      line-height: 1.2;
      padding: 1px 5px;
      vertical-align: baseline;
      animation: sfdc-field-api-copied-fade 1s ease-in-out forwards;
    }

    @keyframes sfdc-field-api-copied-fade {
      0% {
        opacity: 0;
        transform: translateX(-3px);
      }
      15%,
      75% {
        opacity: 1;
        transform: translateX(0);
      }
      100% {
        opacity: 0;
        transform: translateX(3px);
      }
    }
  `;
  document.head.append(style);
}

function injectStyles() {
  if (document.getElementById(STYLE_ID)) {
    return;
  }

  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
    #${PANEL_ID} {
      margin: 10px 0;
      border: 1px solid #7f9db9;
      border-radius: 4px;
      background: #fff;
      color: #17233a;
      font: 12px Arial, Helvetica, sans-serif;
      padding: 12px;
    }

    #${PANEL_ID} .sfdc-cs-header,
    #${PANEL_ID} .sfdc-cs-toolbar,
    #${PANEL_ID} .sfdc-cs-actions,
    #${PANEL_ID} .sfdc-cs-list-heading,
    #${PANEL_ID} .sfdc-cs-card-heading {
      display: flex;
      gap: 8px;
    }

    #${PANEL_ID} .sfdc-cs-header,
    #${PANEL_ID} .sfdc-cs-list-heading {
      align-items: flex-start;
      justify-content: space-between;
    }

    #${PANEL_ID} h2,
    #${PANEL_ID} h3,
    #${PANEL_ID} p {
      margin: 0;
    }

    #${PANEL_ID} h2 { font-size: 16px; }
    #${PANEL_ID} h3 { font-size: 14px; }

    #${PANEL_ID} .sfdc-cs-toolbar {
      align-items: flex-end;
      flex-wrap: wrap;
      margin-top: 10px;
    }

    #${PANEL_ID} label {
      display: flex;
      min-width: 220px;
      flex: 1;
      flex-direction: column;
      gap: 4px;
      color: #34445d;
      font-weight: 700;
    }

    #${PANEL_ID} select,
    #${PANEL_ID} input {
      min-height: 30px;
      border: 1px solid #8aa7cc;
      border-radius: 3px;
      font: 13px Arial, Helvetica, sans-serif;
      padding: 4px 7px;
    }

    #${PANEL_ID} button {
      min-height: 28px;
      border: 1px solid #6d88ad;
      border-radius: 4px;
      background: #fff;
      color: #1c3455;
      cursor: pointer;
      font-weight: 700;
      padding: 4px 10px;
    }

    #${PANEL_ID} button.primary {
      border-color: #1f5f9f;
      background: #1f6fba;
      color: #fff;
    }

    #${PANEL_ID} .sfdc-cs-actions,
    #${PANEL_ID} .sfdc-cs-card-heading {
      align-items: center;
      flex-wrap: wrap;
      margin-top: 8px;
    }

    #${PANEL_ID} [data-role='status'] {
      margin-top: 4px;
      color: #50627a;
      font-weight: 700;
    }

    #${PANEL_ID} [data-role='status'].is-error,
    #${PANEL_ID} .sfdc-cs-error {
      color: #ad2b24;
    }

    #${PANEL_ID} .sfdc-cs-component-list,
    #${PANEL_ID} .sfdc-cs-pending-card {
      margin-top: 10px;
      border-top: 1px solid #d8e2ef;
      padding-top: 10px;
    }

    #${PANEL_ID} .sfdc-cs-list-rows {
      display: grid;
      max-height: 280px;
      overflow: auto;
      margin-top: 8px;
      border: 1px solid #d8e2ef;
      background: #fbfdff;
    }

    #${PANEL_ID} .sfdc-cs-component-row,
    #${PANEL_ID} .sfdc-cs-card-item {
      display: grid;
      grid-template-columns: 22px minmax(0, 1fr);
      gap: 8px;
      align-items: center;
      border-bottom: 1px solid #e6edf6;
      padding: 6px 8px;
    }

    #${PANEL_ID} .sfdc-cs-component-row span,
    #${PANEL_ID} .sfdc-cs-card-item span:first-child {
      display: flex;
      min-width: 0;
      flex-direction: column;
      gap: 2px;
    }

    #${PANEL_ID} small,
    #${PANEL_ID} em {
      color: #596b83;
      font-size: 11px;
      font-style: normal;
    }

    #${PANEL_ID} details {
      margin-top: 8px;
      border: 1px solid #d8e2ef;
      background: #fbfdff;
    }

    #${PANEL_ID} summary {
      cursor: pointer;
      padding: 6px 8px;
      font-weight: 700;
    }

    #${PANEL_ID} .sfdc-cs-card-items {
      max-height: 240px;
      overflow: auto;
    }

    #${PANEL_ID} .sfdc-cs-card-item {
      grid-template-columns: minmax(0, 1fr) 72px auto;
    }

    #${PANEL_ID} .sfdc-cs-card-item.added { background: #f2fbf5; }
    #${PANEL_ID} .sfdc-cs-card-item.missing,
    #${PANEL_ID} .sfdc-cs-card-item.error { background: #fff8f7; }

    #${PANEL_ID} .sfdc-cs-note {
      color: #50627a;
      padding: 6px 0;
    }
  `;
  document.head.append(style);
}
