# Privacy Policy Draft

Effective date: June 17, 2026

Salesforce Helper Tools is designed to help Salesforce administrators and developers inspect Salesforce metadata, run SOQL queries, copy/export results, and streamline change set workflows from the browser.

## Data Access

The extension works only on Salesforce domains declared in the extension manifest. It may access the following data when the user chooses to use a feature:

- Salesforce session cookie (`sid`) for the active Salesforce org, used to authenticate Salesforce API requests from the extension.
- Salesforce org host name and tab title, used to identify the active org and open related Salesforce pages.
- Salesforce object, field, record, metadata, and change set data returned by Salesforce REST, Tooling, and Metadata APIs.
- SOQL text entered by the user and query results returned by Salesforce.
- Quick links and UI preferences saved by the user.

## How Data Is Used

Data is used only to provide extension features:

- Authenticate requests to the Salesforce org where the user is already logged in.
- Run user-initiated Salesforce API requests.
- Display Salesforce metadata and query results in the extension UI.
- Copy or export data when the user clicks a copy, export, or download action.
- Cache metadata and save quick links locally to improve usability.

## Local Storage

The extension uses Chrome local storage for:

- Quick links saved by the user.
- Popup tab order and UI preferences.
- SOQL history and metadata cache scoped to Salesforce org host names.

This data remains in the user's browser storage unless the user clears it, removes the extension, or uses a feature that clears related history.

## Clipboard and Downloads

The extension writes to the clipboard only when the user clicks a copy action. It starts downloads only when the user clicks an export or ZIP download action.

## Data Sharing

The extension does not sell user data. The extension does not send Salesforce data to the developer, analytics services, advertising networks, or other third parties. Salesforce data is sent only to the Salesforce org endpoints required for the selected feature.

## Remote Code

The extension does not execute remotely hosted code. All executable extension code is included in the submitted extension package.

## User Control

Users can remove locally stored extension data by clearing Chrome extension storage, removing the extension, or using built-in clear-history controls where available.

## Contact

engineer.hr9999@gmail.com
