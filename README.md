# Doma One

### A product page for headphones that don't exist.

Doma One is a concept pair of wireless over-ear headphones I made to try out scroll-driven 3D in the browser. Turn them around, take a cup apart layer by layer, switch the noise cancelling on and change the finish.

![Doma One hero](docs/hero.jpg)

| Anatomy                           | Noise cancelling                    | Finishes                          |
| --------------------------------- | ----------------------------------- | --------------------------------- |
| ![Exploded view](docs/layers.jpg) | ![Noise cancelling](docs/sound.jpg) | ![Tide finish](docs/finishes.jpg) |

## Features

- Drag to turn the headphones; they ease back to the scripted pose when you let go.
- Scroll to take the right cup apart into seven layers, from the memory-foam cushion to the touch cap. Tap a part or its label to read about it.
- A noise cancelling demo with three environments (deep bass, room rumble, wind gusts). Flip the switch and hear the room drop away; the wave behind the product flattens with it.
- Four finishes: Graphite, Crimson, Tide and Arctic. The studio backdrop follows the finish.
- The touch cap works like the real thing: tap the wordmark to cycle finishes, hold it to toggle noise cancelling.
- Header links fade to the section instead of scrolling the headphones through every pose on the way, and links like `/#finishes` open straight on that section.
- Works on phones (the layout stacks and the exploded view fans out on a diagonal), drops to a lighter render path on slow GPUs, and respects reduced motion.

## Stack

Next.js 16, React Three Fiber + drei, three.js, GSAP ScrollTrigger, @react-three/postprocessing and the Web Audio API.

## Running it

Needs Node 20.9+.

```bash
npm install
npm run dev
```

`npm run build && npm start` for a production build.

## Notes

There are no model files, images or audio files in the site. Everything is built in code: the housings, caps, cushions and drivers are lathed from 2D profiles, the headband and its pad are tubes bent along arcs, and the textures (lathe rings, leather grain, the acoustic mesh weave, the PCB artwork, the battery label) are drawn on canvases at load. That keeps it small and means a new finish is just a set of colours.

Each section has a pose, and one GSAP timeline scrubs between them as you scroll. The render loop reads plain objects rather than React state, so scrolling doesn't cause re-renders. Each section also has an invisible `.stage-box` in its CSS grid; the timeline measures it and fits the product inside, so moving the product means editing CSS, and it never lands under the text.

The sounds are synthesised with the Web Audio API: the noise cancelling environments, the chime when it switches, and the small click as each layer seats back into the cup. Browsers only allow audio after an interaction, so nothing plays until the first tap or key press.

drei's `ContactShadows` blurs its shadow through a camera that moves with the shadow, but draws the blur at the world origin. Inside a rig that moves and scales, every blur pass shifted the shadow until it slid off the plane, leaving a grey wedge in the corner and no shadow under the product. `ContactShadow.tsx` is a copy that blurs through its own fixed camera.

The exploded-view labels are DOM, not WebGL. Every frame the scene works out each part's outline on screen, pins its label to the part's edge, and lengthens the leader until the label clears every part and every other label.

## Where things are

- `src/components/Experience.tsx`: the page, the opening sequence and the scroll animation
- `src/components/Scene.tsx`: canvas, studio lighting, the product rig and the part labels
- `src/components/Headphones.tsx`: the 3D model, its geometry and materials
- `src/components/ContactShadow.tsx`: the soft shadow under the product
- `src/components/PartsPanel.tsx`: the layer list, the part card and the label elements
- `src/components/Header.tsx`: the top bar, progress line and section links
- `src/components/Wave.tsx`: the sound wave in the noise cancelling section
- `src/lib/rig.ts`: section poses and how the product is framed into each stage box
- `src/lib/parts.ts`: the seven layers, their copy and when each one leaves the cup
- `src/lib/colorways.ts`: finishes and backdrop colours
- `src/lib/textures.ts`: the canvas-drawn textures
- `src/lib/roomNoise.ts`: the noise cancelling environments
- `src/lib/sfx.ts`: interface sounds
- `src/lib/nav.ts`: sections and the fade-to-section jump

To add a finish, add an entry to `COLORWAYS` in `colorways.ts`. Camera angles per section are in `SHOTS` in `rig.ts`; if the product spills out of its box in a pose, raise that shot's `ext`.

## License

© 2026 Doma by windyoncloud. All rights reserved.
