# Fledge

A 3D platformer for the browser. You are a young puffin on the way to a lighthouse, and ringing a bell moves the tide: rocks drown, rafts and boats rise.

![A puffin on grass-topped basalt columns, with a lighthouse far out at sea](screenshot.jpg)

There are five places, three hidden feathers in each, and a short flight at the end. It runs on phones and computers.

## Controls

| | Touch | Keyboard | Gamepad |
| --- | --- | --- | --- |
| Walk | drag on the left | W A S D or arrows | left stick |
| Jump, then flap in the air | Jump | Space | A |
| Glide | hold Jump | hold Space | hold A |
| Slide, or dive in the air | Slide | Shift | X |
| Look around | drag on the right | drag the mouse | right stick |
| Pause | top right | Esc | Start |

## Put it on GitHub Pages

1. Copy everything in this folder to the root of a repository.
2. Open Settings, then Pages. Under "Build and deployment" choose "Deploy from a branch", then `main` and `/ (root)`.
3. After a minute or two the game is at `https://your-name.github.io/your-repository/`.

There is nothing to build. To run it on your own computer, start a web server in this folder, for example `python3 -m http.server`, and open the address it prints. Opening `index.html` as a file does not work, because browsers block modules there.

## Files

- `js/levels.js` lays out the five places
- `js/player.js`, `js/physics.js` and `js/world.js` are the game itself, with no graphics in them
- `js/models.js` builds every model, `js/view.js` draws a level, `js/gfx.js` holds the light and the sea
- `js/audio.js` makes the music and sound
- `js/main.js` has the controls, camera and menus

Best times and feathers are kept in the browser's local storage.

## Other people's work

- [three.js](https://threejs.org) 0.180.0, MIT licence, in `lib`
- [Cabin](https://github.com/impallari/Cabin) typeface, SIL Open Font Licence, in `fonts`
