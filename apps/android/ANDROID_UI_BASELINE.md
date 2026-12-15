# ENCEP Android UI Baseline

Status: OWNER-APPROVED VISUAL BASELINE
Scope: Android application UI. This specification is the stable reference for future UI work.

## Brand assets
- Use the owner-supplied ENCEP logo stored at `apps/android/app/src/main/assets/encep_logo.webp` for the in-app header.
- Keep the existing Android launcher icon resource and manifest reference unchanged. The supplied logo is an in-app brand asset; it must not silently replace or mutate the existing launcher icon.
- Do not redraw, recolor, or substitute the supplied logo without explicit owner approval.

## Main screen
- Minimalist black background with ENCEP neon-green accent and restrained muted-green metadata.
- Header: compact sidebar button on the left, supplied ENCEP logo, and a new-conversation icon button on the right.
- The new-conversation action starts a fresh conversation while preserving stored conversation history.
- Keep the sidebar button visually small and secondary.
- Do not show the word "COMMUNICATION" or equivalent section heading.
- Do not show offline-mode/node/offline-first explanatory labels in the header or main conversation body.
- Conversation messages use terminal-style monospace typography, with compact sender labels and timestamps.
- Keep the composer anchored at the bottom. Use compact plus/attachment and send buttons, visually integrated with the message field.
- Keep spacing, controls, and decoration simple; avoid adding panels or labels that compete with the conversation.

## Regression guardrails
- Preserve conversation send/response behavior, local persistence, history, image attachment, and task/sidebar behavior.
- Do not change application ID or signing configuration as part of visual work.
- Do not alter the existing launcher icon.
- Every future UI change must be compared against this document and the owner-approved reference screenshot. Any intentional deviation requires explicit owner approval.
- A successful build is not visual acceptance; the owner must verify the rendered screen on a physical Android device.
