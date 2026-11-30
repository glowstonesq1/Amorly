/// <reference types="vite/client" />

declare module "@pack" {
  const pack: unknown;
  export default pack;
}

interface ImportMetaEnv {
  readonly VITE_MOCK?: string;
}
