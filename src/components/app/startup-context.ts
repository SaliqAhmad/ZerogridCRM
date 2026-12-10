import { createContext, useContext } from "react";

const noop = () => {};

export const StartupContext = createContext({
  start: noop,
  finish: noop,
});

export function useStartup() {
  return useContext(StartupContext);
}
