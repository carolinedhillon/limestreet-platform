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

Limestreet uses warm paper surfaces, navy navigation, and compact typography for a desktop enterprise workspace. Headings, spacing, and tonal changes separate content and controls.

## Colors

- Navy frames navigation and the application header. Muted blue marks links and primary actions.
- Warm paper is the main surface. The darker control tone identifies fields, secondary actions, and the active sidebar item.
- Status colours distinguish healthy, unavailable, blocked, pending, and neutral states. Pair every status with text.

## Typography

System UI serves headings, controls, and body copy. The landing headline can reach 2rem on desktop. Workspace titles use a compact responsive clamp, with the desktop maximum recorded above. Descriptions sit under titles in muted body text. Use the bundled Material Icons Outlined font for navigation and heading icons.

## Layout

The brand sits left, workspace search sits centred, and account controls sit right. Desktop workspace navigation sits beside a flexible main column. Use open, vertically spaced sections. Keep paragraphs to a readable measure, as in the Plan & progress overview.

## Elevation & Depth

The workspace uses flat tonal surfaces. Dividers and spacing provide separation. Menus, dialogs, and focus outlines indicate interaction state.

## Shapes

Controls have small rounded corners. Navigation and search use slightly softer corners. Keep hit areas comfortably sized, with icon actions using a 2.75rem target.

## Components

- **Actions.** Use blue for the primary action and the control tone for secondary actions. Give icon-only actions a descriptive accessible name and a tooltip.
- **Fields.** Put persistent labels above inputs. Place field guidance close to its input and validation feedback near the actions.
- **Workspace navigation.** Use outlined icons and text labels. The current destination uses a warmer background and heavier text.
- **Workspace search.** Use a lighter navy field within the dark header. Suggestions open beneath the field with visible keyboard focus.

## Do's and Don'ts

- Use the gold Limestreet mark on navy and write Limestreet as one word.
- Pair each page title with an outlined icon and a sentence explaining the page.
- Keep desktop workspace search centred and give keyboard focus a visible outline.
- Avoid raised cards for routine workspace sections.
- Avoid relying on colour alone for status.
