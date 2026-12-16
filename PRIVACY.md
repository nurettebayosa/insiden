# Privacy policy: Insiden

Last updated: 12 December 2026

Insiden is a Forge app for Jira Service Management, Confluence and Rovo. This page says what it stores and where.

## What the app stores
For each request in the incident project (the project where the queue page was first opened, or the one set under Settings), the app stores:
- the issue key and id;
- a copy of the request's summary and description text, used for the privacy check and to find similar incidents;
- the time the request was created;
- what the patient-safety team enters in the panel: incident type, grading, unit, event time, and, for paper reports, when the report arrived and when it was graded;
- the results of the privacy check: the kind of identifier found, the matched text and where it is, so the panel can point the team to it;
- the facility settings: time zone, timelines for yellow and red grading, Confluence space key, incident project key.

Issues in other projects are not stored. Before the incident project is set, the app records every new issue it sees; open the queue page once in the incident project to set it.

## Where it is stored
All of this is kept in Forge storage on Atlassian's platform, inside your Atlassian site. The app sends no data to servers outside Atlassian and calls no outside AI service.

## What the app reads and writes
- It reads Jira issues in the project to show deadlines and find similar incidents.
- It writes a Confluence page only when a team member clicks the draft button or asks the Rovo agent for a draft.
- Patient identifiers found by the privacy check are left out of the draft. When the Rovo agent mentions them, it names only the kind of detail found.

## Personal data
Incident text written by staff may contain personal data. The app warns the team when it finds a likely patient identifier, so they can remove it. The site administrator decides who can see the project and the space.

## Deleting data
Uninstalling the app removes its Forge storage. Confluence pages the app created remain until someone deletes them.

## Contact
Open an issue in this repository.
