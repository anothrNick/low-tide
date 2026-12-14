# Low Tide

A retro, top-down open-world crime game on Pelican Key, a small island off Port Meridian. It runs in the browser with Three.js and has no build step.

**Play:** https://sjostrom.io/low-tide/

## The map

Meridian County wraps round a bay. Pelican Key sits in the middle, joined by bridges to Port Meridian in the east and to the mainland in the west. The Bayshore Highway runs along the north shore and links the two.

- **Sawgrass Bayou** (west): swamp ponds, cypress, an airboat dock, a fish camp
- **Hollis Farms and the orange groves** (north-west): fields, barns, silos, a packing house
- **Wrenfield** (north): a small town on Lake Wren, with a river running down to the bay
- **Pine Hollow Forest** (north-east): pine woods, a campground, a fire tower, a sawmill, the airfield
- **Pelican Point** (bay shore): a lighthouse, a crab shack, a fishing pier, an RV park and a beach nearby
- **Northport** (north coast): a fishing harbour with a cannery, piers, trawlers and a breakwater light
- **Palmetto Beach** (head of the bay): hotels, shops, a beach and an amusement pier with a big wheel and a carousel
- **Cypress Landing** (in the bayou): a swamp town with a trailer park and Gator World up the road
- **Out of town**: a dirt-track speedway, the Starlite drive-in and a salvage yard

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
| Z / T | Zoom in or out / speed up the clock |

On a phone or tablet the game switches to touch controls. Sideways works best.

| Touch | Does |
| --- | --- |
| Left thumb, drag | Walk (push all the way to run). In a car, point where you want to go |
| Right thumb, drag | Aim; push far to punch or shoot |
| GET IN / GET OUT | Get in or out of a car or the seaplane |
| BRAKE | Handbrake; drops the crate from the plane |
| WEAPON | Switch weapon |
| MAP / ZOOM | Full map (drag to pan, pinch to zoom) / zoom the view |
| Tap | Next line of dialogue |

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
- `js/mainland.js`: the mainland round the bay: its coastline, lake, river, swamp, towns and country roads
- `js/actors.js`: cars, people, the seaplane and their AI
- `js/props.js`: breakable street furniture, windows and decals
- `js/main.js`: the game loop, the player, crime, the missions and the HUD
