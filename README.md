# Low Tide

A retro, top-down open-world crime game on Pelican Key, a small island off Port Meridian. It runs in the browser with Three.js and has no build step.

**Play:** https://anothrnick.github.io/low-tide/

## Controls

| Key | Action |
| --- | --- |
| W A S D | Walk or drive |
| Mouse | Aim; click to punch or shoot |
| F | Get in or out of a car (or the seaplane) |
| Space | Handbrake; drop the crate from the plane |
| Shift | Run |
| Tab (hold) | Weapon wheel; 1–4 or scroll also switch |
| E | Next line of dialogue |
| M | Full map |
| Z / T | Zoom out / speed up the clock |

## Run locally

```bash
python3 -m http.server 8765
```

Then open http://localhost:8765.

## Layout

- `index.html`: the page, start screen and import map (Three.js from a CDN)
- `js/core.js`: the renderer, materials and geometry builder
- `js/pix.js`: the procedural pixel-art sprites (people, plants, signs)
- `js/world.js`: the island, the city, the roads, the collisions and the minimap
- `js/actors.js`: cars, people, the seaplane and their AI
- `js/props.js`: breakable street furniture, windows and decals
- `js/main.js`: the game loop, the player, crime, the missions and the HUD
