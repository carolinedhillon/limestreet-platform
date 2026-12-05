---
name: Limestreet Hub
description: Desktop workspace for managing enterprise applications
colors:
  workspace-divider: "#cfcdc9"
  paper: "#eee8de"
  control: "#dcd3c5"
  ink: "#172438"
  muted: "#515863"
  nav: "#152238"
  nav-text: "#efe6d8"
  nav-muted: "#c5c1be"
  nav-current: "#2d3a50"
  accent: "#26466e"
  accent-hover: "#1a3557"
  focus: "#315991"
  status-positive: "#184375"
  status-negative: "#8c3030"
  status-warning: "#74440e"
  status-progress: "#554084"
  status-neutral: "#515863"
typography:
  display:
    fontFamily: "system-ui, sans-serif"
    fontSize: "2rem"
    lineHeight: 1.2
  headline:
    fontFamily: "system-ui, sans-serif"
    fontSize: "1.575rem"
    lineHeight: 1.2
    letterSpacing: "-.025em"
  title:
    fontFamily: "system-ui, sans-serif"
    fontSize: "1.25rem"
    lineHeight: 1.4
  body:
    fontFamily: "system-ui, sans-serif"
    fontSize: "1rem"
    lineHeight: 1.55
  label:
    fontSize: ".875rem"
    fontWeight: 650
rounded:
  control: ".25rem"
  navigation: ".375rem"
  search-results: ".5rem"
spacing:
  section: "2.25rem"
  field: "1rem"
  action-gap: ".75rem"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.nav-text}"
    rounded: "{rounded.control}"
    height: "2.75rem"
  button-secondary:
    backgroundColor: "{colors.control}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    height: "2.75rem"
  field:
    backgroundColor: "{colors.control}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: ".45rem .625rem"
  workspace-search:
    backgroundColor: "{colors.nav-current}"
    textColor: "{colors.nav-text}"
    rounded: "{rounded.navigation}"
---

# Design System: Limestreet Hub

## Overview

**Creative North Star: "The Quiet Ledger"**

Limestreet uses warm paper surfaces, navy navigation, compact typography, and quiet tonal changes for a desktop enterprise workspace. The system favors flat hierarchy, visible content, and familiar controls over ornament. Dense tools become usable through stable spacing and clear grouping rather than cards, shadows, or decorative effects.

The minimal direction is most visible in public logo strips and management overlays: remove repeated headings and labels when the content already identifies itself, use one primary action per task, and keep secondary operations in an expandable disclosure.

**Key Characteristics:**
- Flat paper and control surfaces separated by lines and spacing.
- Familiar system typography and compact 36px page actions with 18px icons.
- Icon-only actions only when the icon and tooltip communicate the action clearly.
- One primary action per batch or upload workflow.

## Colors

- Navy frames navigation and the application header. Muted blue marks links and primary actions.
- Warm paper is the main surface. The darker control tone identifies fields, secondary actions, and the active sidebar item.
- Status colours distinguish healthy, unavailable, blocked, pending, and neutral states. Pair every status with text.
Minimalism is a use of color, not a lack of contrast: the navy accent remains sparse and reserved for primary actions, links, and selected state.

## Typography

System UI serves headings, controls, and body copy. The landing headline can reach 2rem on desktop. Workspace titles use a compact responsive clamp, with the desktop maximum recorded above. Descriptions sit under titles in muted body text. Use the bundled Material Icons Outlined font for navigation and heading icons.

**The Quiet Text Rule.** Use the smallest type scale that preserves hierarchy. Repeated headings, labels, and explanatory copy are omitted when the surrounding structure already makes the task clear.

## Layout

The brand sits left, workspace search sits centred, and account controls sit right. Desktop workspace navigation sits beside a flexible main column. Use open, vertically spaced sections. Keep paragraphs to a readable measure, as in the Plan & progress overview.

The client-logo strip uses one restrained row on wide desktop layouts: seven equal columns at wide widths, reflowing to two columns below 700px. It has no public heading or company-name text. The manage control sits at the edge of the strip rather than consuming a separate heading row.

Workspace management keeps a single icon action in the page-title row, aligned right of the title. The page has no decorative heading icon and no explanatory subtitle. The primary action uses a compact 36px icon button with an 18px icon and tooltip. Logo records use a single borderless card grid: logos carry the visual weight, company names use a small 13px medium-weight label, and edit/remove actions appear only on hover or keyboard focus. The list-view switch is omitted; it adds no value for this inventory.

Dialogs remain task-focused: connected logo management starts with a batch section, shows a compact review grid, and places one-off uploads in a collapsed disclosure. Avoid placing separate fetch, edit, reconnect, and save controls at the same level.

## Elevation & Depth

The workspace uses flat tonal surfaces. Dividers and spacing provide separation. Menus, dialogs, and focus outlines indicate interaction state.

**The Flat Surface Rule.** Routine sections do not need cards or shadows. Dialogs use a divider-backed paper surface and one backdrop; state is conveyed through text, borders, and the primary action.

## Shapes

Controls have small rounded corners. Navigation and search use slightly softer corners. Keep hit areas comfortably sized, with icon actions using a 2.75rem target.

The public logo strip is borderless and uses image containers only when an image is present. The single-company editor remains flat and compact rather than becoming a grid of promotional cards.

## Components

- **Actions.** Use blue for the primary action and the control tone for secondary actions. Give icon-only actions a descriptive accessible name and a tooltip.
- **Fields.** Put persistent labels above inputs. Place field guidance close to its input and validation feedback near the actions.
- **Workspace navigation.** Use outlined icons and text labels. The current destination uses a warmer background and heavier text.
- **Workspace search.** Use a lighter navy field within the dark header. Suggestions open beneath the field with visible keyboard focus.
- **Logo strip.** A seven-column desktop grid of logos with no heading or name labels. The only public control is an icon-only Manage logos action positioned at the strip edge.
- **Single-company editor.** A company selector, one Fetch assets action and a collapsed upload disclosure form. Existing assets are represented only in the public strip until a batch manager is implemented.
- **Logo record cards.** Borderless open cells with a compact logo preview and a small company label. Edit and remove actions are icon-only and reveal on hover or focus. Do not add a card background, repeated status text, or visible URL copy.
- **Upload disclosure.** One collapsed `<details>` pattern for selecting a company and uploading its full logo or favicon. Keep the save action inside the disclosure and disable it until a company name and at least one asset are available.

## Do's and Don'ts

- **Do** keep the public client strip visually quiet: logos only, with generous but equal spacing.
- **Do** use icon-only controls only for familiar actions and pair them with a tooltip and accessible name.
- **Do** collapse secondary one-off controls until they are needed.
- **Do** show one clear primary action for the current task.
- Use the gold Limestreet mark on navy and write Limestreet as one word.
- Pair each page title with an outlined icon and a sentence explaining the page.
- Keep desktop workspace search centred and give keyboard focus a visible outline.
- Avoid raised cards for routine workspace sections.
- Avoid relying on colour alone for status.
- **Don't** add a public heading or repeat company names when logos already communicate the company.
- **Don't** place fetch, reconnect, edit, and save controls together at the same level.
