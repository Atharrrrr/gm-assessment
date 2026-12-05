// Vite handles CSS imports; the type checker only needs to know they exist.
declare module '*.css';
declare module '*?url' { const url: string; export default url; }
