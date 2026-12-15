// Side-effect CSS imports (`import './Button.css'`) are bundled by Vite; TypeScript 7 checks side-effect imports,
// so declare the module shape for plain `tsc -p packages/ui` runs (merges with the identical charts declaration).
declare module '*.css';
