# Notes for the next session

Design source: Jake's "Assassin game handoff for Opus" (Dec 23, 2026). Build one version, then stop for feedback.

## Done: alpha 0.1, movement
- Grey-box block about 66 m square: streets, 1.2 m to 2 m alleys, 24 buildings, roofs, bell tower.
- Walk, run, sneak (never steps off a drop), jump, vault, climb up, hang, shimmy, hop between ledges, climb down, leap off walls, ladders, vines, landing roll.
- One camera for third and first person, swept from inside the body so it cannot pass a wall.
- Jake's choices: name Hollowmarket, ledges plus parkour, "weighty but responsive", public web link.

## Where things are
- `src/data/movement.ts`: every number for how moving feels. Tune here first.
- `src/maps/hollowmarket.ts`: the map as data. `compile.ts` turns it into shapes for both physics and drawing.
- `src/player/`: movement states and ledge finding. No keys and no map names in here.
- `src/camera/rig.ts`, `src/core/input.ts` (actions apart from keys), `src/render/`, `src/ui/debug.ts`.
- `tests/`: set routes, plus 40 simulated minutes of random play checking body and camera.
- In the browser console, `hm` holds the live game.

## Learned
- Rapier's character controller loses uphill movement if also pushed down. Keep ground moves flat and let it snap.

## Known gaps
- Shimmying stops at corners.
- Long falls only slow you down; there is no damage yet.
- Jump (Space), V and R are additions to the handoff's controls.
- Guard sight and townsfolk routes will join the debug view when they exist.
- Not tested: Safari, Firefox, a slow laptop, 40 townsfolk on screen.

## Next: alpha 0.2, first kill (after Jake's feedback on 0.1)
One target with a routine, dagger takedown, dossier, hideout.
