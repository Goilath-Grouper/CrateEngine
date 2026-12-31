// Builds everything: the two web bundles, the Windows program, and its icon and details.
import { build } from 'esbuild'; import { execFileSync } from 'child_process'; import fs from 'fs'; import { NtExecutable, NtExecutableResource, Data, Resource } from 'resedit';
const V = /version = "(.+?)"/.exec(fs.readFileSync('version.go', 'utf8'))[1];
await build({ entryPoints: { game: 'src/play.js', editor: 'src/editor.js' }, bundle: true, minify: true, format: 'iife', outdir: 'web', logLevel: 'warning' }); if (process.argv.includes('--web')) process.exit();
execFileSync('go', ['build', '-trimpath', '-ldflags', '-s -w -H windowsgui', '-o', 'CrateEngine.exe', '.'], { stdio: 'inherit', env: { ...process.env, GOOS: 'windows', GOARCH: 'amd64', CGO_ENABLED: '0' } });
const exe = NtExecutable.from(fs.readFileSync('CrateEngine.exe')), res = NtExecutableResource.from(exe), ico = Data.IconFile.from(fs.readFileSync('tools/icon.ico')); Resource.IconGroupEntry.replaceIconsForResource(res.entries, 1, 1033, ico.icons.map(i => i.data));
const vi = Resource.VersionInfo.createEmpty(), n = V.split('.').map(Number); vi.setFileVersion(n[0], n[1], n[2], 0, 1033); vi.setProductVersion(n[0], n[1], n[2], 0, 1033); vi.setStringValues({ lang: 1033, codepage: 1200 }, { FileDescription: 'Crate Engine', ProductName: 'Crate Engine', FileVersion: V, ProductVersion: V, OriginalFilename: 'CrateEngine.exe' }); vi.outputToResourceEntries(res.entries); res.outputResource(exe);
fs.writeFileSync('CrateEngine.exe', Buffer.from(exe.generate())); console.log('CrateEngine.exe', V, fs.statSync('CrateEngine.exe').size);
