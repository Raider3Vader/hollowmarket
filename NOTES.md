# Notes for the next session

Design source: Jake's "Assassin game handoff for Opus" (Dec 23, 2026). Build one version, then stop for feedback.

## Done: alpha 0.1, movement
- Grey-box block about 66 m square: streets, 1.2 m to 2 m alleys, 24 buildings, roofs, bell tower.
- Walk, run, sneak (never steps off a drop), jump, vault, climb up, hang, shimmy, hop between ledges, climb down, leap off walls, ladders, vines, landing roll.
- One camera for third and first person, swept from inside the body so it cannot pass a wall.
- Jake's choices: name Hollowmarket, ledges plus parkour, "weighty but responsive", public web link.

## Done: alpha 0.1.1, movement fixes from Jake's first play
- Stall trap: crouching under a low roof now ends by itself, and sneaking only refuses drops over about 1.35 m.
- New character: one skinned body, hands and feet planted on rungs and ledges, real cloth cape that collides with the body.
- V is first person at full speed. Right mouse is aim, a slow walk.
- Doors and windows no longer sit behind ladders, walls or beams.

## Done: alpha 0.1.2, realistic characters and better ledges
- Jake disliked the semi-realistic look of 0.1.1. Characters are now realistic, and the rest of the game should follow later.
- Three people in `src/character/models.ts`: Vesper (default), Rook, Shade. Jake is choosing one.
- Scanned bodies from Microsoft Rocketbox, re-posed onto our skeleton. Hoods and tunics are draped by a cloth simulation ahead of time; leather is cut from the body's own surface.
- Ledges: hangs at full arm's length with toes on the wall, pulls close, folds over the edge, knee up, then stands. Hands close on rungs.

## Done: alpha 0.1.3, Vesper's new look
- Jake's theme for the whole game: brutalism, neo-medieval, faceted industrial design, dark minimalism, futurist noir. He sent a picture of the mask and outfit; match that.
- One character only: folded black mask with a white broken line, plain long coat, one-sided cape with two white bars. The mask is hand-placed flat plates in `tools/people/mask.ts`.
- The bars are also on the back of the cape, because that is what the player sees.
- Six earlier mask ideas are in `art/masks/` on Jake's Mac only, not used. Do not make full-quality pictures of options until Jake has picked; it wastes time.

## Done: alpha 0.1.4, recorded movement and the first new street
- Jake: running knees far too high, sneaking and climbing weird, wrists stiff. Walk, jog, run and sneak now come from recordings of real people (CMU library), mixed by speed. Hands and feet are still placed exactly on ledges and rungs by code.
- Ledges follow a recording of someone climbing off a ledge, played backwards. Hands hang from hooked fingers with a straight wrist, then turn to flat palms to press up. Ladders follow a ladder recording. Climbing is a little slower to match.
- The main street, from the gate to the market, is the sample of the new look: folded concrete, dark paving, broken white light. The rest of the town waits for Jake's verdict.
- Pale edges mark what hands can hold.

## Where things are
- `src/render/brutal.ts`: the new building style. Folds are only cut into walls, never out, so collision stays the flat wall. Turn it on for a house with `brutal: true` in the map.
- `tools/motion/`: turns recordings into `src/character/clips.json`. `node tools/motion/run.mjs <folder with the .bvh files>`; originals are not in the repo.
- `tools/people/`: makes `public/people/`. `node tools/people/run.mjs <folder>` needs the Rocketbox .fbx files, their textures as 1K .jpg, and the two Poly Haven sets. These originals are not in the repo.
- `src/character/`: `person` loads and draws the people, `models` lists them and their capes, `rig` and `pose` move it, `cape` is the cloth.
- `models/`: the comparison page. Build with `npx vite build -c vite.models.config.ts`.
- `src/data/movement.ts`: every number for how moving feels. Tune here first.
- `src/maps/hollowmarket.ts`: the map as data. `compile.ts` turns it into shapes for both physics and drawing.
- `src/player/`: movement states and ledge finding. No keys and no map names in here.
- `src/camera/rig.ts`, `src/core/input.ts` (actions apart from keys), `src/render/`, `src/ui/debug.ts`.
- `tests/`: set routes, plus 40 simulated minutes of random play checking body and camera.
- In the browser console, `hm` holds the live game.

## Learned
- Rapier's character controller loses uphill movement if also pushed down. Keep ground moves flat and let it snap.

- Cloth: move the old position along with every push, turn and sudden start, or collisions fling the cape. Its clock is game time so tests repeat.
- Vitest hides `console.log` from passing tests.

## Known gaps
- On a very sharp turn a sliver of body can show at the cape's edge for a few frames.
- A lifted knee can push through the coat or cape for a moment. Everything there is black, so it is hard to see.
- Only the main street has the new look. The market, side streets and tower are still old.
- Jumps and vaults are still posed by hand, not recorded.
- Shimmying stops at corners.
- Long falls only slow you down; there is no damage yet.
- Jump (Space), V and R are additions to the handoff's controls.
- Guard sight and townsfolk routes will join the debug view when they exist.
- Not tested: Safari, Firefox, a slow laptop, 40 townsfolk on screen.

## Done: alpha 0.1.5, the mask covers the whole head
- Jake saw a black face shape inside the hood: the dark head behind the mask. The mask is now closed all the way round (crown, sides, back, jaw) with a folded throat guard that bends with the head. There is no head model under it any more.
- The coat has a dark lining at the neck, so you never look through it. The hood's shoulder cloth lies flat on the right, and the cape tucks under it on the left.
- City layout is on pause. Jake chose "The Rings" with a big, uneven citadel, and has not picked a citadel yet. Quick pictures come from `tools/concepts/`.

## Done: alpha 0.1.6, a nose and empty eyes
- Jake could not find the nose and wanted the eyes as a black void. The nose is now a ridged wedge standing off one broad lower face, as in his picture. The eyes are flat black that no light touches (`EYES` in `mask.ts`; a tint strength below zero in the shader).
- Pale worn lines are drawn only on real folds, one side at a time, so flat joins do not show.

## Next: alpha 0.2, first kill (after Jake's feedback on 0.1.6)
One target with a routine, dagger takedown, dossier, hideout.
