# Permission Justifications

Use these explanations in the Chrome Web Store Privacy practices tab.

## `tabs`

Required to find the active Salesforce tab, read its URL and title, determine the current Salesforce org context, and open extension pages or Salesforce setup links requested by the user.

## `cookies`

Required to read the Salesforce `sid` session cookie for the Salesforce domain where the user is already logged in. The session value is used only to authenticate Salesforce REST, Tooling, and Metadata API calls made to that same Salesforce org.

## `storage`

Required to save user preferences and local-only extension data, including quick links, popup tab order, SOQL history, and short-lived Salesforce metadata cache.

## `clipboardWrite`

Required for user-initiated copy actions, including copying field API names, CSV output, and Excel-ready tab-separated query or metadata results.

## `downloads`

Required for user-initiated downloads, including exported CSV/XLSX files and Salesforce change set ZIP retrievals.

## Salesforce Host Permissions

Required so the extension can run only on Salesforce pages and send Salesforce API requests to the active Salesforce org:

- `https://*.salesforce.com/*`
- `https://*.force.com/*`
- `https://*.lightning.force.com/*`
- `https://*.my.salesforce.com/*`
- `https://*.salesforce-setup.com/*`

These host permissions are limited to Salesforce domains and are necessary for detecting Salesforce context, injecting the change set helper/content script, reading Salesforce page state, and calling Salesforce APIs selected by the user.
