<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Keep cinematic motion primitives in `src/components/cine/motion.tsx`, with repeatable viewport reveals, focus-safe visibility and reduced-motion support, and isolate decorative scroll choreography from readable content; this keeps movement reusable without blocking navigation.
- Keep business identity and contact information in `src/config/barbearia.ts`; a single source prevents inconsistent branding and booking destinations.
- Keep real-photo assignments and framing metadata in `src/config/photography.ts` and the editorial gallery in its own cinematic component; asset pointers and a single photo inventory preserve faithful imagery and accessible inspection.
