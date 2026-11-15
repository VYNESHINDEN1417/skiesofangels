# Skiesofangels

BUILD A MOBILE 3D AIRPLANE FLIGHT GAME



Create a functional, lightweight, mobile-first 3D airplane flight game using the airplane model and flight physics assets I will upload.



The goal is to create an immersive free-flight experience with responsive aircraft controls, believable aerodynamics, aerobatic maneuvers, and a large stylized low-poly world.



IMPORTANT DEVELOPMENT RULE: Inspect all uploaded assets before implementation. If a flight physics module already exists, integrate and reuse it instead of unnecessarily rebuilding the physics system.



1. AIRCRAFT MODEL INTEGRATION



- Load and display the uploaded airplane 3D model.

- Preserve its original geometry, proportions, textures, and materials.

- Properly configure its orientation, scale, and pivot point.

- Ensure the aircraft rotates around its correct center of gravity.

- Reuse uploaded textures and materials.

- Do not replace the supplied airplane with a generic model.



2. FLIGHT PHYSICS



Implement or integrate a physics-driven flight system.



The aircraft must support:



- Pitch: Nose up and nose down.

- Roll: Banking left and right.

- Yaw: Directional rotation around the aircraft's vertical axis.

- Throttle: Engine power and acceleration.

- Lift: Generated according to airspeed, wing characteristics, and angle of attack.

- Drag: Air resistance affecting aircraft movement.

- Gravity: Natural downward acceleration.

- Stall: Loss of lift when exceeding the critical angle of attack.

- Recovery: Allow the pilot to regain control by reducing angle of attack and restoring airspeed.

- Landing: Natural descent, ground contact, and runway landing.



Use delta-time-based physics calculations to maintain consistent behavior across different frame rates.



Avoid arcade-style canned animations. Aircraft movement must respond to actual flight inputs and simulated forces.



3. ADVANCED FLIGHT MANEUVERS



Support aerobatic maneuvers without artificially restricting aircraft movement.



Barrel Rolls



- Allow complete 360-degree rolling maneuvers.

- Combine roll and pitch to create a proper barrel-shaped flight path.

- Preserve forward momentum throughout the maneuver.

- Allow the pilot to control the aircraft throughout the roll.

- Do not automatically force the aircraft upright.



Inverted Flight



- Allow sustained inverted flight when sufficient airspeed and control authority are available.

- Maintain correct aircraft orientation and aerodynamic behavior while upside down.



Coordinated Turns



- Allow natural banking turns.

- Coordinate roll and rudder inputs through aerodynamic behavior.

- Implement adverse yaw and sideslip where appropriate.

- Rudder must help coordinate turns rather than arbitrarily override the pilot.



Other Maneuvers



- Steep turns.

- Loops.

- Immelmann turns where physically achievable.

- Split-S maneuvers.

- Controlled dives and climbs.



Do not hardcode these maneuvers as animations. They must emerge from aircraft physics and player inputs.



4. COORDINATED FLIGHT CONTROLS



Pitch, roll, and yaw must work together without fighting each other.



- All three axes must remain independently responsive.

- Rolling must not be automatically canceled by yaw.

- Yaw must not automatically straighten the aircraft.

- Pitch must remain responsive regardless of bank angle.

- Rudder should influence directional movement naturally.

- Avoid hardcoded automatic stabilization that overrides player inputs.

- Use aircraft-local coordinate transformations.

- Use quaternions for aircraft orientation to prevent Euler-angle gimbal lock.

- Apply aerodynamic damping without making controls sluggish.



Include optional stabilization assistance that can be disabled completely.



The aircraft must remain controllable during inverted flight, steep banking, and continuous rolling.



5. THIRD-PERSON CAMERA SYSTEM



STRICT REQUIREMENT: THIRD-PERSON EXTERNAL AIRCRAFT VIEW ONLY.



The player's airplane must always be visible during gameplay.



Camera Position



- Position the camera behind and slightly above the aircraft.

- Show the airplane's fuselage, wings, and tail clearly.

- Maintain a comfortable viewing distance.

- Keep the aircraft reasonably centered while showing the surrounding landscape.

- Avoid obstructing the aircraft with HUD elements.



Camera Movement



- Smoothly follow the aircraft's position and rotation.

- Introduce subtle camera lag to create a natural sense of momentum.

- Follow the aircraft during barrel rolls, loops, inverted flight, dives, and climbs.

- Allow the camera to naturally track the aircraft's orientation during aerobatic maneuvers.

- Prevent sudden camera snapping.

- Adjust framing when necessary to keep the airplane visible.



Camera Restrictions



- No first-person camera.

- No cockpit view.

- No pilot POV.

- No automatic camera switching.

- No alternative camera modes.

- No cinematic camera cuts.



The third-person chase camera is the only camera perspective throughout the entire game.



Important: The gyroscope controls the aircraft, never the camera. The camera follows the aircraft independently.



6. MOBILE GYROSCOPE FLIGHT CONTROLS



The physical gyroscope/orientation sensor of the mobile device must serve as the primary pitch and roll control system.



Gyroscope Mapping



- Tilt phone forward and backward to control aircraft pitch.

- Tilt phone left and right to control aircraft roll.

- Use calibrated neutral orientation as the control center.

- Support simultaneous pitch and roll inputs.



Sensor Processing



- Use the browser's supported Device Orientation API.

- Convert relative device orientation into aircraft control inputs.

- Apply proper sensor coordinate transformations.

- Implement smooth filtering to eliminate sensor jitter.

- Maintain responsiveness without excessive input lag.

- Prevent sudden aircraft rotation when the sensor initializes.

- Avoid confusing absolute device orientation with relative control movement.



Gyroscope Calibration



Provide calibration inside the settings screen.



- Allow the player to hold the phone in their preferred neutral position.

- Capture the current device orientation as the neutral reference.

- Reset the reference whenever the player requests recalibration.

- Provide a clear calibration confirmation.

- Include adjustable sensitivity.

- Include an adjustable dead zone.

- Allow gyroscope controls to be enabled or disabled.



Request sensor permissions when required by the browser.



If gyroscope access is unavailable, clearly communicate that the sensor is unavailable rather than pretending it works.



7. MOBILE AIRCRAFT CONTROL LAYOUT



Design the entire interface specifically for mobile portrait gameplay.



No traditional virtual joystick. The gyroscope handles pitch and roll.



A. Yaw Pedals



Position two separate pedal buttons near the bottom corners of the screen.



- Left pedal: Apply left rudder.

- Right pedal: Apply right rudder.

- Holding a pedal continuously applies rudder.

- Releasing a pedal smoothly returns rudder to neutral.

- Both pedals must remain independently responsive.

- Support simultaneous throttle and rudder inputs.

- Use aviation-inspired pedal graphics.



B. Throttle Control



Position a vertical throttle slider on the left side of the screen.



- Bottom represents minimum throttle.

- Top represents maximum throttle.

- Smooth and continuous adjustment.

- Retain the selected throttle position when released.



C. Airspeed Indicator



Place a speed indicator immediately beside the throttle.



- Display current airspeed numerically.

- Update continuously using actual aircraft velocity.

- Use knots as the default aviation unit.

- Keep the readout clearly visible.



D. Gun Button



Place a dedicated gun button on the right side of the screen.



- Clearly recognizable gun/fire icon.

- Large enough for comfortable touchscreen operation.

- Responsive to touch.

- Support holding the button if continuous firing is implemented.



For the initial version, the button can function as a placeholder if weapon functionality is not implemented.



E. Altitude Indicator



Place the altitude indicator immediately beside the gun button.



- Display current aircraft altitude.

- Update continuously based on aircraft position.

- Use meters.

- Keep the numerical readout clearly visible.



F. HUD Positioning



- Keep controls anchored to their intended screen positions.

- Prevent controls from overlapping the airplane or important flight information.

- Respect mobile safe areas and screen edges.

- Ensure controls remain accessible across different phone aspect ratios.

- Keep the game in portrait orientation.

- Desktop testing must retain a centered mobile-portrait game viewport rather than introducing a separate widescreen interface.



8. PAUSE AND SETTINGS INTERFACE



NO MAIN MENU. NO LOADING SCREEN.



The game should enter the playable flight environment immediately.



Pause Button



- Place a small, clearly visible pause button at the top center of the screen.

- Pause aircraft physics when activated.

- Freeze aircraft movement and gameplay updates as appropriate.

- Preserve aircraft position, orientation, throttle, and flight state.

- Resume gameplay when the player exits the pause screen.



Settings Screen



Access settings through the pause interface.



Keep the settings screen simple and lightweight.



Gyroscope Settings



- Calibrate gyroscope.

- Reset calibration.

- Adjust sensitivity.

- Adjust dead zone.

- Enable or disable gyroscope controls.



Graphics Settings



- Low graphics.

- Medium graphics.

- High graphics.

- Adjustable render quality or resolution scale where practical.

- Shadows on/off.

- Cloud detail settings.

- Terrain detail settings.



Graphics settings must actually change rendering quality and performance.



Do not add unnecessary menus, account systems, tutorials, or decorative interface screens.



9. LOW-POLY 3D WORLD AND ENVIRONMENT



Create a large, visually appealing low-poly 3D world designed specifically for airplane flight.



The environment must feel like a stylized miniature world with recognizable terrain, forests, mountains, and open skies.



A. Mountains and Terrain



- Generate multiple large mountain ranges.

- Use low-poly geometric mountain shapes with visible angular faces.

- Include varied mountain heights, sharp peaks, ridges, and valleys.

- Create rolling hills and flatter terrain between mountain ranges.

- Use natural colors such as green, earthy brown, grey, and muted rock tones.

- Add subtle elevation variation.

- Make mountains large enough to fly around and between.



B. Low-Poly Trees and Forests



Create stylized low-poly trees throughout the landscape.



- Include coniferous trees, pine trees, and simple broadleaf trees.

- Use recognizable geometric tree shapes.

- Build foliage using layered polygonal meshes.

- Include simple tree trunks.

- Vary tree heights, shapes, and sizes.

- Distribute trees naturally across mountainsides, valleys, hills, and forests.

- Create dense forest areas and sparse tree coverage elsewhere.

- Avoid repetitive grid-like tree placement.

- Use instanced meshes for efficient rendering.

- Ensure forests remain recognizable from high altitudes.



C. Additional Landscape Features



Include:



- Rivers flowing through valleys.

- Lakes surrounded by mountains.

- Open grasslands and fields.

- Small low-poly settlements.

- Scattered buildings and structures.

- A runway in a suitable open area.

- Forest clearings and mountain passes.



All environmental objects must follow the same low-poly visual style.



D. Sky and Atmosphere



- Create a blue sky with atmospheric gradients.

- Add simple low-poly clouds at different altitudes.

- Use directional sunlight.

- Add atmospheric fog to make distant mountains fade naturally.

- Maintain visual depth between nearby terrain and distant mountain ranges.

- Use soft shadows where performance allows.



E. World Scale and Exploration



- Create a large world suitable for extended free-flight exploration.

- Provide multiple mountain ranges, valleys, forests, and open areas.

- Ensure sufficient clearance for flying between mountain peaks.

- Keep terrain visually continuous as the aircraft travels.

- Avoid obvious world boundaries.

- Use terrain chunking, level of detail (LOD), and instancing where appropriate.

- Avoid excessive polygon counts.



F. Visual Direction



Maintain a consistent low-poly aesthetic throughout the world.



Think of a stylized 3D miniature landscape with geometric mountains, polygonal forests, colorful terrain, and expansive skies.



Prioritize visual depth and recognizable environmental features over photorealism.



10. PERFORMANCE AND ARCHITECTURE



- Prioritize mobile browser compatibility.

- Reuse existing project dependencies.

- Avoid unnecessary libraries and heavy assets.

- Keep physics calculations separate from rendering.

- Avoid unnecessary component re-renders.

- Use efficient 3D rendering and asset loading.

- Use instanced meshes for repeated trees and environmental objects.

- Implement LOD for distant mountains, trees, and terrain.

- Keep systems modular and isolated.

- Ensure errors in one system do not crash the entire game.

- Avoid unnecessary background calculations.

- Make graphics settings affect actual rendering quality.

- Optimize the game for stable mobile frame rates.



11. DEVELOPMENT INSTRUCTIONS



Before implementation:



1. Inspect all uploaded files.

2. Identify the airplane model, textures, materials, and physics modules.

3. Determine which systems are already functional.

4. Reuse existing implementations wherever possible.

5. Only develop missing functionality.

6. Test gyroscope input and calibration.

7. Test simultaneous pitch, roll, and yaw.

8. Test aerobatic maneuvers and flight physics.

9. Test touchscreen controls and HUD positioning.

10. Test graphics settings and mobile performance.

11. Verify that the third-person camera remains active during every flight maneuver.



Build the smallest functional version first.



Do not add multiplayer, missions, complicated menus, or unrelated features.



Do not waste credits rewriting working systems or introducing unnecessary dependencies.



FINAL OBJECTIVE



Deliver a playable mobile-first 3D airplane flight game.



The player must immediately enter the world and see their airplane from a third-person chase camera.



Aircraft Controls



- Physical gyroscope for pitch and roll.

- Left and right touchscreen rudder pedals for yaw.

- Left-side vertical throttle slider.

- Airspeed indicator beside throttle.

- Right-side gun button.

- Altitude indicator beside the gun button.



Interface



- Top-center pause button.

- Settings screen accessible through pause.

- Gyroscope calibration and sensitivity settings.

- Graphics quality settings.

- No main menu.

- No loading screen.

- No first-person or cockpit camera.



Flight Experience



- Takeoff and landing.

- Coordinated turns.

- Barrel rolls.

- Inverted flight.

- Loops and other aerobatic maneuvers.

- Stalls and recovery.

- Mountain flying and exploration.



Environment



- Expansive low-poly mountains.

- Geometric forests and low-poly trees.

- Rivers and lakes.

- Valleys and grasslands.

- Small settlements.

- Low-poly clouds.

- Runway and surrounding landscape.



The final experience should feel like piloting an actual airplane through a beautiful, expansive low-poly world, using intuitive physical gyroscope controls and a permanently third-person external camera.

The game must be landscape oriented only

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://skiesofangels.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/7f97d7ad-cbce-40a2-8b72-a60c5220e671).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
