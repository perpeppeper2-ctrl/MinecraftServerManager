# Pointer depth in the Windows app

The local Atropos 2.0.2 sources in apps/desktop/src/vendor/atropos come from the supplied atropos-master.zip. The package is MIT licensed. Settings includes the license text in the compiled app. The bundle includes the JS core directly, without a runtime CDN or an additional package installation.

The app uses a React layout effect to attach a single instance to the overview and one to each rendered catalog card. Cleanup cancels pending animation frames, removes listeners and clears transforms. The local JS schedules frames only when there are queued updates. It ignores mouse drags and leaves touch input to the app. Scrolling or resizing resets the tilt.

## Smoke test

1. Build with npm run build from the repository root. Run node apps/desktop/tests/tilt-preview.mjs and open the printed loopback URL in a temporary browser profile. The harness simulates read-only desktop data and has no access to server commands.
2. In 3D view, move toward a corner of the island. The canvas and landmarks should move together. The background scenery should move in the opposite direction. Drag and release, then use the arrow keys. The island should rotate and each landmark should remain clickable.
3. Change to Plan or Tour. The island should have no Atropos instance. Return to 3D view and check it responds to the mouse again.
4. Open Popular Mods, Resource Packs and Modpacks. Check logo offset, tilt, link focus and return to rest on pointer leave and scroll.
5. Compare the preview with ?mode=balanced, ?mode=performance and ?mode=visual&reduced. Balanced uses 55% tilt. The last two modes should have no attached Atropos instance.
6. Stop the local preview with Ctrl+C or POST /finish on the printed loopback origin.

