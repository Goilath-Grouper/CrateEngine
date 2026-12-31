# Crate Engine

A 3D game engine and editor for Windows. Drag things in, set rules or write scripts, press Play, and export one .exe.

- `src/` is the engine and editor: three.js for drawing, Rapier for physics, and Crate's own cars, tires, damage, people, rules, sounds and effects.
- The Go files are the Windows app: window, saving, export, updates, LM Studio and chat tools.
- `web/lib/` holds the starter models, made with Body Shop.

Build it: install Go and Node, then run `npm ci` and `node tools/build.mjs`.

To release, change the number in `version.go`, add notes under the same number in `NOTES.md`, and push to main. GitHub tests it on Windows and posts it, and every copy updates itself.
