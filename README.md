# Crate Engine

A 3D game engine and editor for Windows. Drag things in, set rules or write scripts, press Play, and share it as one .exe, as a web page, or on itch.io.

- `src/` is the engine and editor: three.js for drawing, Rapier for physics, and Crate's own cars, tires, damage, people, traffic, police, weather, drag racing, career, stories, screens, replays, rules, sounds and effects.
- The Go files are the Windows app: window, saving, export, updates, LM Studio and chat tools.
- `web/lib/` holds the starter models, made with Body Shop.

**People get it through `Crate-Engine-Setup.exe` only**, on the Releases page. It installs for one person without an administrator, adds Microsoft WebView2 if the PC doesn't have it, and offers LM Studio for Ask AI. Updates run the same installer quietly.

Build it: install Go, Node and NSIS, put Microsoft's WebView2 bootstrapper in `tools/`, then run `npm ci`, `node tools/build.mjs` and `makensis -DVERSION=1.6.0 tools/setup.nsi`.

To release, change the number in `version.go`, add notes under the same number in `NOTES.md`, and push to main. GitHub tests it on Windows and posts it, and every copy updates itself.
