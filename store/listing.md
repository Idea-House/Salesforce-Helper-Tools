# Chrome Web Store Listing Draft

## Product Details

**Name:** Salesforce Helper Tools

**Short description:** Detect Salesforce orgs, run SOQL, export results, inspect metadata, and streamline change set work.

**Recommended category:** Productivity

**Language:** English

## Detailed Description

Salesforce Helper Tools is a browser extension for Salesforce administrators, developers, and implementation teams who need faster access to common Salesforce inspection and change set tasks.

The extension works only on Salesforce domains. It detects the active logged-in Salesforce org, opens a SOQL editor, helps copy or export query results, shows field API names on Lightning record pages, lists object and field metadata, saves quick links to Salesforce setup pages, and assists with outbound change set component selection and ZIP downloads.

Key features:

- Detect the active Salesforce org from an open Salesforce tab.
- Build and run SOQL queries against the logged-in org.
- Copy query results as CSV or Excel-ready tab-separated text.
- Export result sets and metadata reports as downloadable files.
- Inspect object and field metadata in a searchable interface.
- Show Salesforce field API names directly on Lightning record detail pages.
- Save and reorder quick links to frequently used Salesforce setup pages.
- Help bulk-select components on Salesforce Classic outbound change set pages.
- Retrieve an outbound change set ZIP through Salesforce Metadata API when the user initiates the download.

The extension does not provide a separate Salesforce login flow. It uses the user's existing Salesforce browser session and sends requests only to the Salesforce org that the user is already signed into.

## Support Notes

Support contact: TODO: add public support email or support page URL before submission.

Privacy policy URL: TODO: publish the privacy policy draft in `store/privacy.md` and add the public URL in the Developer Dashboard.

Known limitations for first private test:

- A logged-in Salesforce tab is required for most features.
- Change set helper features require Salesforce Classic outbound change set pages.
- Screenshots and test data must use a sandbox or demo org, not customer production data.
