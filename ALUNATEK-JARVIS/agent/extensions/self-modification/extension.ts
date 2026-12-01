import selfModification from "eve/extensions/self-modification/local";

/** Keep Eve's bundled development self-modification extension disabled. */
export default selfModification({
  local: { enabled: false },
});
