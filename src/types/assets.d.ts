declare module '*.css';
declare module '*.module.css' {
  const classes: Record<string, string>;
  export default classes;
}
declare module '*.glb' {
  const src: number;
  export default src;
}
declare module '*.gltf' {
  const src: number;
  export default src;
}
