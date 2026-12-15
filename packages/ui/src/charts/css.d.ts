// Side-effect CSS imports (`import './charts.css'`) are bundled by Vite. TypeScript 7 checks side-effect
// imports by default, so declare the module shape for plain `tsc -p packages/ui` runs.
declare module '*.css';
