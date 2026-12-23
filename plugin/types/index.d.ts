// What the plugin keeps in the engine for the life of a session's process.
export type IsLoaded = boolean

declare module 'claude-code' {
  interface PluginState {
    ccpoint: { isLoaded: IsLoaded }
  }
}
