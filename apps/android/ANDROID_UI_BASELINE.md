# ENCEP Android UI Baseline

Status: OWNER-APPROVED VISUAL BASELINE
Scope: Android application UI. This specification is the stable reference for future UI work.

## Brand assets
- Use only the exact original ENCEP logo image uploaded by the project owner as the source for the in-app header logo. Do not use search results, generated images, redraws, reconstructions, or substitute assets.
- The original image may be optimized for file size, dimensions, resolution, or file format only when its visual design remains identical.
- Never change the original logo's colors, shapes, proportions, composition, or lettering.
- Keep the existing Android launcher icon resource and manifest reference unchanged. The in-app/header logo and launcher icon are separate assets; permission to update one does not authorize changing the other.
- If the original uploaded image is unavailable or its identity cannot be verified, stop and ask the owner to upload it again. Never guess or create a replacement.

## Main screen
- Minimalist black background with ENCEP neon-green accent and restrained muted-green metadata.
- Header: compact sidebar button on the left, supplied ENCEP logo, and a circular outlined pencil icon button on the right for starting a new conversation.
- The new-conversation action starts a fresh conversation while preserving stored conversation history.
- Keep the sidebar button visually small and secondary.
- Do not show the word "COMMUNICATION" or equivalent section heading.
- Do not show offline-mode/node/offline-first explanatory labels in the header or main conversation body.
- Conversation messages use terminal-style monospace typography, with compact sender labels and timestamps. Align user messages and the “KAMU” label to the right edge; align ENCEP replies to the left. Color the “ENCEP” label dark green so assistant replies are clearly distinguished from user messages. Render messages as plain text rows without chat bubbles, filled cards, or message backgrounds. Place the conversation in the independently scrollable middle viewport; keep the header fixed above it and the attachment preview/composer fixed below it so scrolling messages never shifts either.
- Keep the composer anchored at the bottom with a more rounded pill-shaped message field. Use simple green plus/attachment and send glyphs without square or filled button backgrounds; keep both actions visually integrated with the field.
- Keep spacing, controls, and decoration simple; avoid adding panels or labels that compete with the conversation.

## Regression guardrails
- Preserve conversation send/response behavior, local persistence, history, image attachment, and task/sidebar behavior.
- Do not change application ID or signing configuration as part of visual work.
- Do not alter the existing launcher icon.
- Every future UI change must be compared against this document and the owner-approved reference screenshot. Any intentional deviation requires explicit owner approval.
- A successful build is not visual acceptance; the owner must verify the rendered screen on a physical Android device.

## Owner-approved design lock
- The owner has explicitly approved the current ENCEP Android chat-screen design represented by the latest UI preview in this project conversation.
- Treat this document and that approved preview as the permanent visual baseline. Do not redesign, restyle, rearrange, resize for aesthetic reasons, replace controls, change typography, or introduce/remove visual elements without the owner's explicit approval.
- Preserve the approved black background, original ENCEP header logo, compact left menu, circular pencil/new-conversation control on the right, plain unboxed conversation rows, monospace message text, left-aligned ENCEP replies with dark-green ENCEP label, right-aligned KAMU messages, independently scrollable middle conversation viewport, fixed header, fixed bottom attachment/composer region, rounded pill composer, and simple unboxed green plus/send glyphs.
- Functional bug fixes and accessibility/compatibility adjustments may be made only when they do not alter the approved visual appearance. If a necessary fix would visibly change the design, stop and request owner approval first.
- Any future visual change requires a new, explicit owner instruction describing the change. A general request to fix bugs, build, test, or maintain the app is not permission to alter this design.

## Final owner acceptance
- On 2026-12-15, the project owner confirmed that the built Android APK's displayed UI is good and explicitly instructed that it must not be changed.
- This confirmation accepts the rendered design on the owner's device, in addition to the specification above.
- The visual baseline is frozen. Do not make visual changes unless the owner later gives a specific, explicit instruction to change the design.

## Maintenance Check
- Non-sensitive documentation review note: Verified that visual lock guardrails remain strictly observed for the Android UI release boundary, ensuring continued compliance with offline core design specs.
