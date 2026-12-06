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

## Game architecture (Mustang Skies)

- `src/game/sim/` is pure TypeScript (no React/three): flight model, terrain height, gyro maths, scatter, bullets. Keeps physics testable and separate from rendering.
- The flight model is a 6-DOF force/moment sim with quaternion orientation stepped at a fixed 240 Hz in the single stepper (`src/game/scene/Stepper.tsx`); manoeuvres must emerge from it, never from canned animation. Tune the named constants in `AIRFRAME`/`GEAR`, not the equations.
- Physics ground (`groundHeight`) interpolates the same 30 m triangle grid the near terrain LOD draws, so wheels sit on the visible surface; change both together.
- Per-frame state lives in `src/game/runtime.ts` (mutable, outside React); zustand (`settings.ts`) holds only UI/settings, so HUD numbers are written to the DOM directly.
- The chase camera in the stepper is the only camera; tilt input drives the aircraft, never the camera. Swipe-orbit (`OrbitPad` → `runtime.orbit`, maths in `sim/orbit.ts`) only rotates that same chase offset around the aircraft; it is not a separate camera mode.
- The P-51 GLB was converted from the user's `.blend` with Blender; bones (elevators, ailerons, rudder, spinner) are driven from sim surface positions. Credit north.star (CC BY 3.0) must stay visible.
- Each world system is wrapped in `SafeBoundary` so one failure cannot take the game down.
- Dev hooks (dev only): `window.__game` with `state`, `sim(seconds, controls)`, `air(alt)`, `place(x,z,alt,heading)`, `renderInfo()`; URL `?spawn=air&alt=700` starts airborne.
- Flight/tilt rules are covered by `src/game/sim/flight.test.ts`; run `bunx vitest run` after changing physics or gyro maths.

- The hangar menu is a state of the one scene (`useGameUi.inMenu`), not a separate route or camera system: the Stepper skips the sim, parks the aircraft (`parkInHangar`) and drives the camera from `runtime.menuCam`; Play resets to the runway spawn. Keeps one model, one camera owner.
- Selectable aircraft are profiles in `src/game/sim/airframes.ts`: `applyAirframe` overrides `AIRFRAME` and swaps `WHEELS`/`CRASH_POINTS` in place, so one flight model flies every plane; `GameCanvas` applies it and swaps the model together. The J7W is a procedural low-poly model (`scene/Shinden.tsx`) in sim body axes, rigged through the same `runtime.rig`.

- Post-crash replay is another state of the one scene (`useGameUi.replay`): the sim records a 30 Hz tape (`sim/replay.ts`), the Stepper hands off to `scene/replayCamera.ts` for pose + replay cameras, and `scene/videoRender.ts` renders the clean MP4 offline by switching R3F to `frameloop="never"` and calling `advance()` per frame (WebCodecs + mp4-muxer). Offline stepping keeps output at a true 60 fps on slow phones; overlays like the flight-path ribbon must hide when `runtime.replay.rendering` is set.

- Sound lives in `src/game/audio/sound.ts` (Web Audio, unlocked on first touch/key) and is driven once per frame from the Stepper; engine loops crossfade idle→flight and pitch up with the spooled throttle, the gun loop plays only while the trigger is held.
- Tracers (`scene/Tracers.tsx`) deposit smoke pieces in world space from each round's muzzle `origin`; ripples, widening and age fade run in the vertex shader so the CPU only writes a ring of piece endpoints.
- Combat advances once in the Stepper after player physics; resetAircraft clears combat, and fixed AiAircraft slots draw independently rigged pristine model copies, so AI never mutates the player's rig or survives a new flight. Menu/replay freeze combat and hide AI models; replay currently records only the player.
- Dev-only `__game.combat` exposes live combat and `combatSim(seconds)` accelerates the same combat step with a cautious player pilot for takeoff-to-battle checks.
- AI G-load recovery lives in the pure pilot helpers with per-aircraft timers and elevator feedback at each physics tick; terrain escape takes priority so recovery never replaces physics or sacrifices ground clearance.
- Clouds use the original static low-poly field in `scene/Atmosphere.tsx`; only add carving or dissolution when explicitly requested.
- Road routes and terrain-aware placement belong in pure `sim/roads.ts`; `scene/Roads.tsx` renders their instanced roadside infrastructure.
