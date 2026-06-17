# Chrome Web Store Review Notes

## Single Purpose

Salesforce Helper Tools helps Salesforce administrators and developers inspect Salesforce org information, run SOQL, export results, view metadata, and streamline change set work from Salesforce pages.

## Reviewer Setup

Most features require a Salesforce account because the extension uses the browser's existing Salesforce session. The extension does not create, collect, or transmit Salesforce credentials.

Recommended review environment:

- Chrome with the unpacked or submitted extension installed.
- A Salesforce sandbox or Developer Edition org.
- A logged-in Salesforce Lightning tab.
- Optional: a Salesforce Classic outbound change set page for the change set helper.

If reviewer credentials are required, provide a temporary Salesforce sandbox account in the Chrome Web Store Developer Dashboard test instructions field. Do not include production customer credentials.

## Feature Walkthrough

1. Open a logged-in Salesforce Lightning tab.
2. Click the extension action.
3. Confirm the popup shows the Salesforce org host name.
4. Open **SOQL Editor** from the popup.
5. Run a simple safe query, such as `SELECT Id, Name FROM Account LIMIT 5`, in a sandbox or demo org.
6. Use copy/export controls to verify clipboard and download behavior.
7. Open **ObjectMetadata** from the popup and load object/field metadata.
8. Open a Lightning record detail page and run **Show Field Api Name** from the popup.
9. Optional: open a Salesforce Classic outbound change set Add Components page and verify the helper panel appears.
10. Optional: initiate change set ZIP download from the helper on a sandbox change set.

## Notes About Permissions

The extension requests Salesforce host permissions only for Salesforce domains. It uses the `cookies` permission to read the Salesforce `sid` cookie for Salesforce API authentication, `tabs` to detect the active Salesforce tab, `storage` for local preferences/cache/history, `clipboardWrite` for explicit copy actions, and `downloads` for explicit export and change set ZIP downloads.

## Remote Code Declaration

Select: **No, I am not using remote code.**

All JavaScript executed by the extension is bundled into the uploaded extension package.
