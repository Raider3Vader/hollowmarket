# Hollowmarket

A moody medieval assassin game that runs in the browser. Early prototype.

**Play it:** https://raider3vader.github.io/hollowmarket/ (computer with a mouse and keyboard)

**Alpha 0.1.1: movement.** An empty block of the market quarter to run, sneak, vault and climb around. No targets or guards yet.

| Action | Control |
| --- | --- |
| Move and look | WASD and mouse |
| Run | Shift |
| Jump, vault, spring up a wall | Space |
| Climb up or down, grab a ledge | E |
| Sneak, or let go of a wall | C |
| First person on or off (you can run) | V |
| Aim (slow walk) | Hold right mouse |
| Back to the gate | R |
| Frame rate and debug view | ` |

## Run it on your own computer

Install [Node.js](https://nodejs.org) 22 or newer, then in this folder run `npm install` once and `npm run dev` each time. The game opens in your browser.

To compare the character models, open `/models/index.html` on that same address. Add `?look=rook` (or `vesper`, `shade`, `magpie`) to the game address to play as one.

`npm test` checks movement, climbing and the camera.
